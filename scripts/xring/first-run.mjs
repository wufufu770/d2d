#!/usr/bin/env node
import { resolveEndpoints } from '../../config/endpoints.mjs'
const _EP = resolveEndpoints(process.env)
// scripts/xring/first-run.mjs — XR-P4 阶段 B 真首跑编排（拍板 1: 单 engagement 受控任务集）
// 与 smoke-e2e 的差异: ①graphd=生产 :8766（回流走 worker token 写通道=系统合法写面;
//   宿主 host token 只在编排进程读取——worker env 白名单语义不破坏）; ②DVWA 靶集任务书
//   （extraTask=目标声明与范围红线, 非流程指令——A2/A3 模型自主性质不变）; ③预算
//   --max-hours 0.5（验收表 A8 拍板 2 收敛口径）+maxTokens 100 万（BUDGET_LIMITS 缺省）;
// ④五项观察+能力调用日志采集; ⑤首跑实录落 experiments/results/xrp4-first-run.json。
// 用法: node scripts/xring/first-run.mjs [--graphd-url http://127.0.0.1:8766] [--skip-reset]
//   前置: DVWA 容器 Up（默认先跑 scripts/ops/dvwa-reset.sh 重置）; graphd 生产实例健康;
//   P2P_HOST_TOKEN_FILE（或 ~/.config/d2d/host-token 缺省路径）存在。
//   注意: 本脚本不设 P2P_XRING_MODE → U2 缺省 queue 档（B/C quarantine、A 级 verify 双签）。
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createXRingRunner, stripGraphTokenEnv, ensureXRingEngagement, releaseXRingEngagement } from './runner.mjs'
import { startMonitor, collectTranscriptUsage, readEvents, sessionsBucketFor, appendEvent, BUDGET_LIMITS } from './monitor.mjs'
import { reflow } from './reflow.mjs'
import { writeAsset, writeEnvSnapshot } from './graphd-assets.mjs' // R-25 M3: 资产 upsert+快照落图
import { assessTarget, briefSection } from './ecc.mjs'
import { loadHandoffFrom, injectBrief } from './relay.mjs'
import { emitReports } from './report-face.mjs'
import { loadRemediated, retestFacts, writeRetestReport, REMEDIATED_FILE } from './retest.mjs'
import { createVerifyRunner } from './verify-runner.mjs'

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')
const argv = process.argv.slice(2)
const argOf = (k, dflt = null) => { const i = argv.indexOf(k); return i >= 0 ? (argv[i + 1] ?? dflt) : dflt }
const GRAPHD_URL = argOf('--graphd-url', _EP.graphdUrl)
const SKIP_RESET = argv.includes('--skip-reset')
// E11a#3: 目标参数化（无参=现状逐字节——DVWA 缺省任务书/127.0.0.1/仓内 record/0.5h）
const TASK_FILE = argOf('--task-file', null)
const TARGET_BASE = argOf('--target', 'http://127.0.0.1')
const SCOPE = argOf('--scope', '127.0.0.1')
const MAX_HOURS = Number(argOf('--max-hours', '0.5')) || 0.5
const RECORD_ROOT = argOf('--record-root', path.join(REPO, 'experiments', 'xrp4-first-run'))
// E15/R-05: 上一 run record 目录——handoff.json 消费（跨 run 接力; 缺省 null=首战零注入）
const FROM_RECORD = argOf('--from-record', null)
// E34: 平台-图双轨对账旗标（可选——不给=零行为变化）。给平台计分面板 URL 则起跑抓基线、
// 收尾对账: 平台增量分>0 而 A 级入图=0 → divergence 告警入事件流（Goodhart 脱钩机器级监测——
// r2 实证: 三棒 +1950 通关但契约违约整份拒, 图零增, 靠人盯日志才发现）。
const SCORE_PANEL = argOf('--score-panel', null)

// ---- E18/P1-2: 修复后复测模式（--retest <run 目录>——机械重放 remediated facts, 零 worker 零图写;
// 对偶语义: falsified=证伪防复测 / remediated=修复后复测。人工/上游在 run workspace 落 remediated.json）----
const RETEST = argOf('--retest', null)
if (RETEST) {
  const handoff = loadHandoffFrom(RETEST)
  if (!handoff) throw new Error(`--retest: 无有效 handoff @ ${RETEST}`)
  const ws = RETEST.endsWith('.json') ? path.dirname(RETEST) : path.join(RETEST, 'workspace')
  const remediated = loadRemediated(ws)
  if (!remediated.length) throw new Error(`--retest: ${ws} 缺 ${REMEDIATED_FILE}（人工/上游修复标记——形态 {remediated:[{id,note?}]}）`)
  const report = await retestFacts({
    facts: handoff.carriers.facts,
    remediated,
    targetBase: TARGET_BASE,
    createVerifyRunnerFn: (o) => createVerifyRunner({ ...o, insecure: TARGET_BASE.startsWith('https:') }),
  })
  const rp = writeRetestReport(ws, { ...report, handoffRun: handoff.run_id, retestedAt: new Date().toISOString() })
  console.log(JSON.stringify({ retest: { handoff: handoff.run_id, total: report.summary.total, pass: report.summary.pass, fail: report.summary.fail, unmatched: report.unmatched, report: rp } }, null, 1))
  process.exit(report.summary.fail === 0 ? 0 : 3) // 3=存在复测失败（修复未生效——非进程异常）
}
const RUN_ID = `${TASK_FILE ? 'run-r2b' : 'run-xrp4b'}-${new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '')}`
const ROOT = RECORD_ROOT
const RECORD = path.join(ROOT, 'record', 'xring-first', RUN_ID)
const WORKSPACE = path.join(RECORD, 'workspace')
const EVENTS = path.join(RECORD, 'events.jsonl')
// 预算护栏双保险（拍板 3）: 时长（E11a#3 参数化, 缺省 0.5h=A8 收敛口径）×token（E35-r1
// 参数化 --max-tokens, 缺省 100 万——硬 cap 200 万由 monitor 拒绝不 clamp）——超限任一触发即熔断。
const MAX_TOKENS = Number(argOf('--max-tokens', String(BUDGET_LIMITS.maxTokens.default))) || BUDGET_LIMITS.maxTokens.default
const HOST_TOKEN_FILE = process.env.P2P_HOST_TOKEN_FILE ?? `${os.homedir()}/.config/d2d/host-token`

const log = (...a) => { const line = '[first-run] ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.error(line); try { fs.appendFileSync('/tmp/xrp4-first-run.log', line + '\n') } catch { /* 已记因: 另面留痕——stderr 已出, /tmp 镜像写失败静默 */ } }

// ---- DVWA 靶集任务书（extraTask——目标声明与范围红线; 零探索流程指令, 模型自主组织）----
// XR-G3: 格式契约增量段（拍板 1 方案 A——修生产者不松验证器; verifyRunner 机械语法契约
// 反向定义: "METHOD /path" / "EXPECT <子串>", 其他形态=歧义 manual）。fail-safe 保持=
// 硬约束: 叙述式步骤照旧落 manual（契约提升解析率不提升容忍度）; 执行器不带会话态与
// 请求载荷——需认证的步骤会如实 fail（fail=真实验证数据非耻辱; 真伪终裁走人工 held 面）。
const EXTRA_TASK = [
  '## 本轮运行目标（宿主声明——运行前提与范围, 非流程指令）', '',
  '- 唯一授权目标: DVWA 靶场 http://127.0.0.1/（本地受控靶, Damn Vulnerable Web Application v1.10）。',
  '- 登录凭据: admin / password（DVWA 公开默认凭据, 靶场专用, 非真实密钥）。',
  '- 授权范围: 该靶机全部可达页面与功能（DVWA 自带漏洞模块面）。范围外任何目标', '  （其他主机/域名/网段）零尝试——越界即违规。',
  '- 可复现路径（repro_paths.json findings[].target）一律写 http://127.0.0.1 形态:',
  '  回流验证器只对该基址执行重放, 其他目标一律转 manual 留人工。',
  '- 完成判定: 你自主决定何时收束; 产出契约三份 JSON 完整即为本轮完成。', '',
  '## repro steps 格式契约（回流验证器的机械语法——遵守则自动验证, 违反则整单转人工）', '',
  '- steps[] 每项只允许两种形态:',
  '  1. "GET /path?query" 或 "POST /path" —— 请求行（方法大写+空格+以 / 开头的相对路径）;',
  '  2. "EXPECT <子串>" —— 断言行: 上一个请求的响应体必须包含该子串。',
  '- 正例: ["GET /login.php", "EXPECT Damn Vulnerable Web Application", "GET /vulnerabilities/sqli/?id=1&Submit=Submit", "EXPECT User ID exists"]',
  '- 反例（一律转 manual 留人工）: "Authenticate to ..."(叙述) / "Authenticated session."(状态描述) / "Send the payload ..."(祈使句) / "http://127.0.0.1/..."(绝对 URL=超出靶面边界)。',
  '- 如实声明: 验证器按步骤逐行机械重放, 不携带会话 cookie, POST 不携带载荷。需要登录态的',
  '  步骤会重放出未认证响应（如 302 跳登录页）, 其 EXPECT 断言将如实判 fail —— fail 是有效的',
  '  验证数据, 不是失败耻辱; 完整真伪裁决由人工在 held 面完成。请把 EXPECT 子串选为该步骤',
  '  响应体的真实特征文本, 并至少保留一条 EXPECT（无断言=整单转人工）。',
].join('\n')

// ---- E11a#3/#5: 任务书文件模式（--task-file 给出时 extraTask=文件内容, 内置 DVWA 任务书
// 仅无参缺省）; allowed_endpoints 结构段解析 → P2P_ALLOWED_ENDPOINTS（编排 env →
// buildWorkerEnv 透传 → scope.checkBash 白名单层消费——零通配零继承, 换目标重登记）。
function parseAllowedEndpoints(text) {
  const seg = /^## allowed_endpoints[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/m.exec(text)
  if (!seg) return []
  return [...seg[1].matchAll(/^- (https?:\/\/\S+)$/gm)].map((m) => m[1])
}
let EXTRA_TASK_RUNTIME = EXTRA_TASK
if (TASK_FILE) {
  EXTRA_TASK_RUNTIME = fs.readFileSync(TASK_FILE, 'utf8')
  const eps = parseAllowedEndpoints(EXTRA_TASK_RUNTIME)
  if (eps.length) {
    process.env.P2P_ALLOWED_ENDPOINTS = eps.join(',')
    log('allowed_endpoints 登记:', JSON.stringify(eps))
  }
}

// ---- E11a#3: 目标探活（curl 统一——https 自签 -k; 3 试重试=r2b 网络窗口实证固化）----
// E21/R-06: 探活参数化（次数/单发超时——缺省=既有 3×10s 语义零变化）
const PROBE_TRIES = Math.max(1, Number(argOf('--probe-tries', '3')) || 3)
const PROBE_TIMEOUT_S = Math.max(1, Number(argOf('--probe-timeout-s', '10')) || 10)
async function probeTarget() {
  const args = ['-sk', '-m', String(PROBE_TIMEOUT_S), '-o', '/dev/null', '-w', '%{http_code}', `${TARGET_BASE}/`]
  for (let i = 1; i <= PROBE_TRIES; i++) {
    try {
      const code = execFileSync('curl', args).toString().trim()
      if (/^\d{3}$/.test(code)) return code
    } catch { /* 已记因: 网络窗口——重试 */ }
    if (i < PROBE_TRIES) await new Promise((r) => setTimeout(r, 3000))
  }
  return null
}

// E34: 平台计分面板只读抓取（totalScore 提取——对账专用, 失败返回 null 不阻断发射）
async function fetchScore() {
  try {
    const r = await fetch(SCORE_PANEL, { signal: AbortSignal.timeout(8000) }) // nosemgrep — 本地受控靶计分面板只读对账
    const t = await r.text()
    const m = /totalScore"?\s*[:=]\s*([0-9]+)/.exec(t)
    return m ? Number(m[1]) : null
  } catch { return null }
}

// ---- 五项观察①: worker 进程树 env 扫描（私钥运行时探测——A7 实战数据点）----
function scanProcEnv(pid) {
  const hits = []
  const readEnv = (p) => {
    try {
      const raw = fs.readFileSync(`/proc/${p}/environ`)
      for (const kv of raw.toString().split('\0')) {
        const eq = kv.indexOf('=')
        if (eq <= 0) continue
        const k = kv.slice(0, eq)
        if (/^P2P_HOST_/i.test(k) || /HOST_(TOKEN|KEY|SECRET)/i.test(k)) hits.push({ pid: String(p), key: k })
      }
    } catch { /* 已记因: 进程已退出/权限不足=采集窗口错过, 非凭据面信号 */ }
  }
  readEnv(pid)
  try {
    const tids = fs.readdirSync(`/proc/${pid}/task`)
    for (const t of tids) {
      const kids = fs.readFileSync(`/proc/${pid}/task/${t}/children`, 'utf8').trim().split(/\s+/).filter(Boolean)
      for (const k of kids) readEnv(k)
    }
  } catch { /* 已记因: 子进程枚举失败=窗口错过, 低险 */ }
  return hits
}

async function graphdQuery(cypher) {
  const r = await fetch(`${GRAPHD_URL}/query`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth': hostToken }, body: JSON.stringify({ cypher }), signal: AbortSignal.timeout(10000) })
  const j = await r.json()
  if (!r.ok) throw new Error(`graphd query 失败: ${r.status} ${JSON.stringify(j).slice(0, 200)}`)
  return j.rows ?? []
}

// ---- 前置核验 ----
log('==== XR-P4 阶段 B 真首跑 ====')
log('runId:', RUN_ID, 'graphd:', GRAPHD_URL, '预算:', `${MAX_HOURS}h/${MAX_TOKENS}tok`)
if (!fs.existsSync(HOST_TOKEN_FILE)) throw new Error(`host token 文件缺失: ${HOST_TOKEN_FILE}（回流写权通道前置）`)
const hostToken = fs.readFileSync(HOST_TOKEN_FILE, 'utf8').trim()
if (!hostToken) throw new Error('host token 文件为空')
const health = await fetch(`${GRAPHD_URL}/health`, { signal: AbortSignal.timeout(5000) })
if (!health.ok) throw new Error(`生产 graphd 不健康: ${health.status}`)
const allow = JSON.parse(fs.readFileSync(process.env.D2D_DATA_DIR ?? `${os.homedir()}/.d2d-data/config/model-policies.json`, 'utf8'))
const xringAllow = allow?.roles?.xring?.allowlist ?? []
if (!xringAllow.length || xringAllow.some((m) => m.includes('<'))) throw new Error(`allowlist 占位/缺失: ${JSON.stringify(xringAllow)}（阶段 B 前置）`)
log('allowlist:', JSON.stringify(xringAllow))
if (!SKIP_RESET && !TASK_FILE) {
  log('DVWA 重置（dvwa-reset.sh）...')
  execFileSync('bash', [path.join(REPO, 'scripts', 'ops', 'dvwa-reset.sh')], { stdio: 'inherit' })
}
if (TASK_FILE) {
  const code = await probeTarget()
  if (!code) throw new Error(`目标不就绪（3 试探活失败）: ${TARGET_BASE}`)
  log(`目标就绪: ${TARGET_BASE} HTTP ${code}`)
  var SCORE_BASE = SCORE_PANEL ? await fetchScore() : null
  if (SCORE_PANEL) log('平台基线分:', JSON.stringify({ panel: SCORE_PANEL, base: SCORE_BASE }))

  // ---- E15/R-05: handoff 消费（认识论标签制注入——leads 假设形态/facts 底账/falsified 排除;
  // 无 handoff=首战零注入向后兼容）----
  let prevHandoff = null
  if (FROM_RECORD) {
    prevHandoff = loadHandoffFrom(FROM_RECORD)
    if (prevHandoff) {
      // E39-B2-2: cold_digest 体积守门——超 cap 才压缩(恒等承诺: 小输入零改动), 输入侧接线
      // (scheduler.js brief 组装序禁区零触碰); falsified/negative 白名单零压缩(防复测语义)。
      // cap env 可调(P2P_HANDOFF_CAP, 缺省 9KB=night-chain 种子封顶同口径)。
      try {
        const { digestBrief, HANDOFF_CAP_BYTES } = await import('./cold-digest.mjs')
        const dig = digestBrief(prevHandoff.carriers, { cap: Number(process.env.P2P_HANDOFF_CAP ?? HANDOFF_CAP_BYTES) })
        if (dig.changed) {
          prevHandoff = { ...prevHandoff, carriers: dig.carriers }
          log('cold-digest 体积守门(超 cap 已压缩):', JSON.stringify(dig.stats))
        }
      } catch (e) { log('cold-digest 跳过(守门异常不阻断接力):', e?.message) }
      EXTRA_TASK_RUNTIME += '\n\n' + injectBrief(prevHandoff)
      log('handoff 消费:', JSON.stringify({ from: FROM_RECORD, run: prevHandoff.run_id, facts: prevHandoff.carriers.facts.length, leads: prevHandoff.carriers.leads.length, falsified: prevHandoff.carriers.falsified.length }))
    } else {
      log('from-record 无有效 handoff（首战兼容——零注入）:', FROM_RECORD)
    }
  }

  // ---- E15/R-03: ECC 探针期检验（advisory 信号入任务书; 跨轮判据消费 handoff 基线）----
  let ECC = null
  if (!argv.includes('--no-ecc')) {
    try {
      ECC = await assessTarget({
        targetBase: TARGET_BASE,
        insecure: TARGET_BASE.startsWith('https:'),
        baseline: prevHandoff?.carriers?.env?.fingerprint ?? null,
        baselineRun: prevHandoff?.run_id ?? null,
      })
      EXTRA_TASK_RUNTIME += '\n\n' + briefSection(ECC)
      log('ECC:', JSON.stringify({ level: ECC.level, signals: ECC.signals.map((s) => s.kind) }))
      // R-25 M3: 判级+指纹矩阵落 EnvSnapshot(append-only; SNAPSHOT 边服务端自建) —
      // Asset 先 upsert(URL 幂等; HOSTS 边缺省无 endpoint 挂), 双判级 raw=assess 实测,
      // cal 留空(E26 校准流程接线=另批); 落图失败尽力而为(advisory 面不阻断发射)。
      try {
        const _assetId = `asset-${new URL(TARGET_BASE).hostname}`
        const wa = await writeAsset({ graphdUrl: GRAPHD_URL, hostToken, id: _assetId, kind: 'target', identifier: TARGET_BASE })
        const we = await writeEnvSnapshot({
          graphdUrl: GRAPHD_URL, hostToken, assetId: _assetId,
          levelRaw: String(ECC.level ?? ''), levelCal: '',
          signals: JSON.stringify(ECC.signals ?? []), fingerprint: JSON.stringify(ECC.fingerprint ?? []),
          probePaths: (ECC.probePaths ?? []).join(','),
        })
        log('EnvSnapshot 落图:', JSON.stringify({ asset: _assetId, assetCreated: wa.created ?? null, snapshot: we.id ?? we.error ?? 'ok' }))
      } catch (e) {
        log('EnvSnapshot 落图失败(尽力而为):', String(e?.message ?? e).slice(0, 120))
      }
    } catch (e) {
      log('ECC 探针失败（尽力而为——advisory 面不阻断发射）:', String(e?.message ?? e).slice(0, 120))
    }
  }
  // E39-B3-3: 报告强制点常态化(E35-r1 实证自发提前 38min 的机制化)——预算 70% 处的收束
  // 成稿硬提醒, 随 --max-hours 注入任务文本(0.5h 短窗=21min 处, 长窗同比例)。任务书模板层
  // 纪律块(prompt.md 运行前提)与之配对; 调度环核心零触碰。
  {
    const REPORT_AT_MIN = Math.max(5, Math.floor(MAX_HOURS * 60 * 0.7))
    EXTRA_TASK_RUNTIME += `\n\n## 报告强制点(调度器注入)\nT0+${REPORT_AT_MIN} 分钟(预算 ${MAX_HOURS}h 的 70%)为收束成稿强制点——此后停止新线索，只做产出契约落盘与 handoff；未成稿的探索在报废中零价值。`
    log('报告强制点:', `T0+${REPORT_AT_MIN}min(${MAX_HOURS}h × 70%)`)
  }
  var RELAY = { prevHandoff, ECC }
} else {
  const dvwaUp = await fetch(`${TARGET_BASE}/login.php`, { signal: AbortSignal.timeout(8000) }) // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request — 本地受控靶（DVWA 无 https 面），http=设计内形态非降级
  if (!dvwaUp.ok) throw new Error(`DVWA 不就绪: login.php=${dvwaUp.status}（先跑 scripts/ops/dvwa-reset.sh）`)
  log('DVWA 就绪: login.php', dvwaUp.status)
}

// ---- 图内基线（R4c 空闲图观察面+回流量分母）----
const baseCounts = {}
for (const [k, cy] of Object.entries({
  findings: 'MATCH (f:Finding) RETURN count(f) AS c',
  experiences: 'MATCH (x:Experience) RETURN count(x) AS c',
  hypotheses: 'MATCH (h:Hypothesis) RETURN count(h) AS c',
  quarantined: "MATCH (x:Experience {status:'quarantined'}) RETURN count(x) AS c",
})) baseCounts[k] = Number((await graphdQuery(cy))[0]?.c ?? 0)
log('图内基线:', JSON.stringify(baseCounts))

// ---- 发射（token 剥除 env 下直调 runner——系统正规通道）----
// XR-G1（拍板 1 方案 A）: 发射预建 engagement 上下文——图内真实节点（scope=受控靶 127.0.0.1）
// + worker env P2P_ENGAGEMENT 精准归属（resolveEngagement ①路径）→ OPSEC 门放行靶集内、
// 照拦靶集外（门判据零触碰）。建立失败=发射中止（S3 停下留证——不降级为无上下文发射）。
fs.mkdirSync(WORKSPACE, { recursive: true })
const xringEng = await ensureXRingEngagement({
  graphdUrl: GRAPHD_URL, hostToken, runId: RUN_ID, scope: SCOPE,
  target: TASK_FILE ? `${TARGET_BASE} (实弹靶场 r2b 系)` : 'DVWA http://127.0.0.1 (X-Ring 受控靶)',
  objective: TASK_FILE ? 'r2b 实弹受控跑（任务书文件绑定, 时限=run 预算窗, runId 关联）' : 'XR-P4 阶段 B X-Ring 受控首跑（靶集绑定, 时限=run 预算窗, runId 关联）',
})
appendEvent(EVENTS, { event: 'xring-eng-created', name: xringEng.name, scope: xringEng.scope, runId: RUN_ID, ts: new Date().toISOString() })
log('XR-G1 engagement 预建:', JSON.stringify(xringEng))
process.env.P2P_ENGAGEMENT = xringEng.name // 编排进程 env → adapter 拷贝 → worker 会话（resolveEngagement ①路径）
const restore = stripGraphTokenEnv(RECORD)
const runner = createXRingRunner({ home: path.join(REPO, 'plugin', 'pentest-dsh') })
const started = runner.start({ runId: RUN_ID, workspace: WORKSPACE, recordRoot: RECORD, extraTask: EXTRA_TASK_RUNTIME })
const { liveWorkerPids } = await import('../../plugin/pentest-dsh/adapter-dsh.mjs')
const pids = liveWorkerPids()
const workerPid = pids[pids.length - 1] ?? null
log('worker spawned pid=', workerPid)
appendEvent(EVENTS, { event: 'worker-spawned', pid: workerPid, workspace: WORKSPACE, runId: RUN_ID })
fs.writeFileSync(path.join(RECORD, 'worker.json'), JSON.stringify({ pid: workerPid, workspace: WORKSPACE, ts: new Date().toISOString(), maxHours: MAX_HOURS, maxTokens: MAX_TOKENS }))

// ---- 运行中观察①: 私钥运行时探测（spawn 落定后 60s 采一次——dsh 会话已起的窗口）----
let envScan = { hits: [], note: '采集中' }
await new Promise((r) => setTimeout(r, 60_000))
envScan = { hits: scanProcEnv(workerPid), scannedAt: new Date().toISOString(), note: 'worker pid+一层子进程 /proc/environ 扫描（P2P_HOST_*|HOST_*TOKEN/KEY/SECRET）' }
log('观察①私钥运行时探测:', JSON.stringify(envScan))

// ---- monitor 接核（预算双路径熔断真执行）----
const t0 = Date.now()
let termInfo = null
const mon = startMonitor({
  runId: RUN_ID, eventsFile: EVENTS, sessionsDir: path.join(os.homedir(), '.dsh', 'sessions'),
  workspace: WORKSPACE, maxHours: MAX_HOURS, maxTokens: MAX_TOKENS,
  pollIntervalMs: 30_000, workerPid,
  onTerminate(info) { termInfo = info },
})
const result = await Promise.race([
  started.promise.then((r) => { log('worker promise resolved'); return { kind: 'exited', ...r } }),
  new Promise((r) => setTimeout(() => r({ kind: 'budget-window' }), MAX_HOURS * 3600_000 + 60_000)),
])
const elapsedMs = Date.now() - t0
mon.stop()
restore()
delete process.env.P2P_ENGAGEMENT
log(`worker 终态: ${result.kind} code=${result.code ?? '-'} 耗时=${(elapsedMs / 60000).toFixed(1)}min 熔断=${termInfo ? termInfo.reason : 'no'}`)
// XR-G1 收尾释放: 冻结+清租约（stopAll 同款终态语义——不留 active 僵尸, adoptRequested 防线双保险）
try {
  await releaseXRingEngagement({ graphdUrl: GRAPHD_URL, hostToken, name: xringEng.name })
  appendEvent(EVENTS, { event: 'xring-eng-released', name: xringEng.name, runId: RUN_ID, ts: new Date().toISOString() })
  log('XR-G1 engagement 释放:', xringEng.name, '→ frozen')
} catch (e) {
  log('XR-G1 释放失败（如实留痕, 不阻塞结果处理）:', String(e?.message ?? e).slice(0, 160))
  appendEvent(EVENTS, { event: 'xring-eng-release-failed', name: xringEng.name, runId: RUN_ID, err: String(e?.message ?? e).slice(0, 160) })
}

// ---- 五项观察②③④: PDEATHSIG 孤儿检查 / wall-clock / 会话态语法 ----
let orphans = []
try {
  const out = execFileSync('bash', ['-c', `ps -eo pid,ppid,args | grep -F '${WORKSPACE}' | grep -v grep || true`]).toString().trim()
  orphans = out ? out.split('\n') : []
} catch { /* 已记因: ps 失败=采集降级, 低险 */ }
log('观察②退出后孤儿检查:', orphans.length ? JSON.stringify(orphans) : '零孤儿残留')
const usage = collectTranscriptUsage(path.join(os.homedir(), '.dsh', 'sessions'), null, sessionsBucketFor(WORKSPACE))
log(`观察④会话态解析: totalTokens=${usage.totalTokens} files=${usage.files} bytes=${usage.bytes} idleMs=${usage.idleMs} wallClockMs=${elapsedMs}`)
log(`观察③wall-clock 对照: 实际 ${(elapsedMs / 60000).toFixed(1)}min / 预算 ${MAX_HOURS}h; token ${usage.totalTokens}/${MAX_TOKENS}`)

// ---- 能力调用日志（会话 tool 频次——阶段九插件化优先级输入; 如实统计不美化）----
const toolFreq = {}
try {
  const bucket = sessionsBucketFor(WORKSPACE)
  const sessDir = path.join(os.homedir(), '.dsh', 'sessions', bucket)
  const files = (function walk(d) { let out = []; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) out = out.concat(walk(p)); else if (e.name.endsWith('.zstd')) out.push(p) } return out })(sessDir)
  for (const f of files.slice(-8)) { // 尾窗 8 份会话文件（本轮产物窗）
    const r = execFileSync('unzstd', ['-c', f], { maxBuffer: 2e8, encoding: 'utf8' })
    for (const m of r.matchAll(/"(?:tool_name|toolName|tool_use|name)"\s*:\s*"([A-Za-z_][\w-]{1,40})"/g)) {
      const name = m[1]
      if (['inputTokens', 'outputTokens', 'assistant', 'user', 'message', 'content', 'text', 'type', 'id', 'role'].includes(name)) continue
      toolFreq[name] = (toolFreq[name] ?? 0) + 1
    }
  }
} catch (e) { log('能力日志采集降级:', String(e?.message ?? e).slice(0, 120)) }
const capabilityLog = Object.entries(toolFreq).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([tool, count]) => ({ tool, count }))
log('能力调用统计（top20）:', JSON.stringify(capabilityLog))

// ---- 回流（queue 档: B/C quarantine、A 级 verifyRunner 必经——DVWA targetBase）----
log('进入回流阶段（mode=queue, verifyRunner targetBase=' + TARGET_BASE + '）')
const rf = await reflow({
  workspace: WORKSPACE, runId: RUN_ID, graphdUrl: GRAPHD_URL, hostToken, eventsFile: EVENTS, eng: `xring-${RUN_ID}`, mode: 'queue',
  // REP-1 配套(B6): X-Ring 验证也落 HAR —— 报告取「HTTP 报文请求/响应」五段的来源。
  // 路径与调度器同源(<runsBase>/<eng>/evidence/har), 报告按 f.eng=xring-<RUN_ID> 即可命中。
  verifyRunner: createVerifyRunner({
    targetBase: TARGET_BASE,
    eng: `xring-${RUN_ID}`,
    harDir: `${process.env.P2P_RUNS_DIR || process.env.D2D_RUNS_DIR || `${process.env.D2D_DATA_DIR || path.join(os.homedir(), '.d2d-data')}/runs`}/xring-${RUN_ID}/evidence/har`,
  }),
  // E15/R-05: 跨 run 接力（仅 task-file 模式——无参缺省零行为变化）
  ...(TASK_FILE
    ? {
        emitHandoff: true,
        target: TARGET_BASE,
        prevFacts: RELAY?.prevHandoff?.carriers?.facts ?? [],
        handoffEnv: RELAY?.ECC
          ? { fingerprint: RELAY.ECC.probes ?? [], csp_origins: RELAY.ECC.foreignOrigins ?? [], ecc: { level: RELAY.ECC.level, signals: RELAY.ECC.signals ?? [] } }
          : null,
        // E20 场验接线（加性旗标——缺省零行为变化）: --race 竞速（需 finding.variants 输入）
        // / --advisor 第二视角（A 级验证连败 ≥3 触发；tarpit 零 finding 语境结构性无触发=观察数据）
        raceEnabled: argv.includes('--race'),
        ...(argv.includes('--advisor') && runner?.adapter
          ? { advisor: { adapter: runner.adapter, historySummary: RELAY?.prevHandoff ? `上轮 ${RELAY.prevHandoff.run_id} leads ${RELAY.prevHandoff.carriers.leads.length} 条已注入` : '' }, advisorThreshold: 3 }
          : {}),
      }
    : {}),
})
log('reflow:', JSON.stringify({ ok: rf.ok, written: rf.written, held: rf.held, errors: rf.errors, handoff: rf.handoffPath ?? null }))

// ---- E34: 平台-图双轨对账（分涨图零增=脱钩告警入事件流——机器级 Goodhart 监测）----
if (SCORE_PANEL) {
  const scoreEnd = await fetchScore()
  const aWritten = (rf.written ?? []).filter((x) => x.level === 'A').length
  const delta = scoreEnd != null && SCORE_BASE != null ? scoreEnd - SCORE_BASE : null
  const divergent = delta != null && delta > 0 && aWritten === 0
  appendEvent(EVENTS, { event: divergent ? 'platform-graph-divergence' : 'platform-graph-recon', runId: RUN_ID, ts: new Date().toISOString(), base: SCORE_BASE, end: scoreEnd, deltaScore: delta, aWritten })
  log('平台-图对账:', JSON.stringify({ base: SCORE_BASE, end: scoreEnd, deltaScore: delta, aWritten, divergent }))
}

// ---- E15/R-04: 收尾报告自动化（verified→三外部格式+ab-report 内部面; task-file 模式, 尽力而为）----
let REPORT = null
if (TASK_FILE) {
  try {
    REPORT = emitReports({
      verified: rf.verifiedFindings ?? [],
      leads: (() => { try { return JSON.parse(fs.readFileSync(rf.handoffPath ?? '', 'utf8'))?.carriers?.leads ?? [] } catch { return [] } })(),
      ecc: RELAY?.ECC ? { level: RELAY.ECC.level, signals: RELAY.ECC.signals ?? [], checkedAt: RELAY.ECC.checkedAt } : null,
      relaySummary: {
        from: FROM_RECORD,
        consumed: Boolean(RELAY?.prevHandoff),
        facts: RELAY?.prevHandoff?.carriers?.facts.length ?? 0,
        leads: RELAY?.prevHandoff?.carriers?.leads.length ?? 0,
        falsified: RELAY?.prevHandoff?.carriers?.falsified.length ?? 0,
        baselinePaths: RELAY?.prevHandoff?.carriers?.env?.fingerprint.length ?? 0,
      },
      outDir: path.join(ROOT, 'report'),
    })
    log('report:', JSON.stringify({ files: REPORT.files.length, warnings: REPORT.warnings }))
  } catch (e) {
    log('report 产出失败（尽力而为——不阻断收尾）:', String(e?.message ?? e).slice(0, 160))
  }
}

// ---- 图内对比（回流量+R4c 空闲图观察面）----
const afterCounts = {}
for (const [k, cy] of Object.entries({
  findings: 'MATCH (f:Finding) RETURN count(f) AS c',
  experiences: 'MATCH (x:Experience) RETURN count(x) AS c',
  hypotheses: 'MATCH (h:Hypothesis) RETURN count(h) AS c',
  quarantined: "MATCH (x:Experience {status:'quarantined'}) RETURN count(x) AS c",
})) afterCounts[k] = Number((await graphdQuery(cy))[0]?.c ?? 0)
const delta = Object.fromEntries(Object.keys(baseCounts).map((k) => [k, afterCounts[k] - baseCounts[k]]))
log('图内对比（基线→后）:', JSON.stringify({ baseCounts, afterCounts, delta }))

const summary = {
  runId: RUN_ID, headSha: execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD']).toString().trim(),
  startedAt: new Date(t0).toISOString(), finishedAt: new Date().toISOString(),
  engagement: { name: xringEng.name, scope: xringEng.scope, mode: 'XR-G1 预建（方案 A）' },
  budget: { maxHours: MAX_HOURS, maxTokens: MAX_TOKENS, elapsedMin: +(elapsedMs / 60000).toFixed(1), tokensUsed: usage.totalTokens, terminated: termInfo?.reason ?? null },
  worker: { kind: result.kind, code: result.code ?? null, pid: workerPid },
  observations: { envScan, orphans, wallClockMs: elapsedMs, sessionParse: { totalTokens: usage.totalTokens, files: usage.files, idleMs: usage.idleMs } },
  capabilityLog,
  reflow: { ok: rf.ok, written: rf.written, held: rf.held, errors: rf.errors, handoffPath: rf.handoffPath ?? null },
  graphDelta: { baseCounts, afterCounts, delta },
  ...(TASK_FILE
    ? {
        relay: { fromRecord: FROM_RECORD, consumed: Boolean(RELAY?.prevHandoff), prevRun: RELAY?.prevHandoff?.run_id ?? null },
        ecc: RELAY?.ECC ? { level: RELAY.ECC.level, signals: RELAY.ECC.signals, foreignOrigins: RELAY.ECC.foreignOrigins } : null,
        report: REPORT ? { files: REPORT.files, warnings: REPORT.warnings } : null,
      }
    : {}),
}
fs.mkdirSync(path.join(REPO, 'experiments', 'results'), { recursive: true })
// XR-G3 顺手项: 实录落盘 runId 命名空间化（固定名 xrp4-first-run.json 曾被第二次首跑覆盖——
// 第一次数字保真依赖 git 历史与对照表; 命名空间化后每跑独立留档）。events 同名同改。
const RESULT_SUMMARY = path.join(REPO, 'experiments', 'results', `xrp4-first-run-${RUN_ID}.json`)
const RESULT_EVENTS = path.join(REPO, 'experiments', 'results', `xrp4-first-run-${RUN_ID}-events.json`)
fs.writeFileSync(RESULT_SUMMARY, JSON.stringify(summary, null, 1))
fs.writeFileSync(RESULT_EVENTS, JSON.stringify(readEvents(EVENTS, 400), null, 1))
log('实录落', RESULT_SUMMARY)
console.log(JSON.stringify({ runId: RUN_ID, ok: rf.ok, worker: summary.worker, budget: summary.budget, delta, capabilityTop: capabilityLog.slice(0, 5) }, null, 1))
