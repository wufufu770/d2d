#!/usr/bin/env node
import { resolveEndpoints } from '../../config/endpoints.mjs'
const _EP = resolveEndpoints(process.env)
// doctor.mjs — d2d 运行环境自检(借鉴 openclaude doctor:runtime)
// 用法: node scripts/ops/doctor.mjs [--fix]
// 检查: graphd 健康+生命周期列 / 令牌 / 模型策略+余额探针 / 暂停开关 / 守护单元 / 知识脑包 / 学习队列
//   §8 安装预检(2.1): model-policies 占位 + 对应 apiKeyEnv 缺失 + cordis.patch.yml 前缀一致性
//   + start-all.sh key 缺失 — 逐项输出统一格式「缺：X — 改：文件 — 改成：示例值」，拒绝含糊启动。
// 0905 教训: 额度 402、Engagement 缺列、E2BIG、token 失效——任何一个都能让整轮白跑, doctor 一次全查。
// 守卫: 本文件可被测试 import(只取 §8 纯函数 + runPreflight); 直跑主流程由 import.meta.url
//   守卫包住, import 时不执行(AGENTS.md 先例 10)。环境依赖读取带 env seam(D2D_DATA_DIR/
//   DSH_HOME/DOCTOR_START_ALL, 缺省回落真实文件); 吞错必须记因——§8 的读失败都落成
//   finding(带原因), 不静默。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  parseDshModelConfig, isPlaceholderModel, pickModelPrimary, pickModelBackup,
} from '../../plugin/pentest-dsh/domain/model-source.mjs'

const REPO = process.env.D2D ?? path.resolve(import.meta.dirname ?? '.', '../..')
const DATA_DIR = process.env.D2D_DATA_DIR ?? `${os.homedir()}/.d2d-data`
const GRAPH = _EP.graphdUrl

export const DOCTOR_ROLES = ['discovery', 'deep', 'creative', 'verify', 'study']

/** 统一错误提示格式(与 README「5 分钟上手」同源): 缺什么 — 在哪改 — 改成什么。 */
export function formatFinding(f) {
  return `缺：${f.what} — 改：${f.file} — 改成：${f.example}`
}

/**
 * §8 预检路径解析(env seam): D2D_DATA_DIR / DSH_HOME / D2D 缺省回落真实文件;
 * DOCTOR_START_ALL 覆盖 start-all.sh 位置(缺省=仓库 ops/start-all.sh, 即 install.sh 生成的
 * live 启动脚本)。测试传显式 paths 即可, 不必设 env。
 */
export function resolveDoctorPaths(env = process.env) {
  const dataDir = env.D2D_DATA_DIR ?? path.join(os.homedir(), '.d2d-data')
  const dshHome = env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
  const repo = env.D2D ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  return {
    dataDir,
    dshHome,
    repo,
    policiesPath: path.join(dataDir, 'config', 'model-policies.json'),
    webPatch: path.join(dshHome, 'profiles', 'web', 'cordis.patch.yml'),
    headlessPatch: path.join(dshHome, 'profiles', 'headless', 'cordis.patch.yml'),
    startAllPath: env.DOCTOR_START_ALL ?? path.join(repo, 'ops', 'start-all.sh'),
    credentialsPath: path.join(dshHome, '.credentials.yaml'),
  }
}

function _escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * §8 安装预检(纯函数, 可注入): 读 model-policies + web/headless cordis.patch.yml +
 * start-all.sh + .credentials.yaml(只查凭据名在不在, 不读值、不回显), 返回 findings。
 * 每项 finding = { code, what(缺什么), file(在哪改), example(改成什么) }。
 * 读失败/解析失败都落成 finding(带「原因：…」), 不静默吞错。零真实 key、零 LLM 调用。
 * @param {object} opts
 * @param {object} opts.paths resolveDoctorPaths() 的返回值
 * @param {object} [opts.env=process.env] 凭据存在性只查 env(不读值以外来源)
 * @param {function} [opts.readFile] 读文件 seam(缺省 fs.readFileSync; 测试可注入 fixture)
 */
export function runPreflight({ paths, env = process.env, readFile = (p) => fs.readFileSync(p, 'utf8') } = {}) {
  const findings = []
  const push = (code, what, file, example) => findings.push({ code, what, file, example })

  const tryRead = (p) => {
    try {
      return { ok: true, text: readFile(p) }
    } catch (e) {
      return { ok: false, reason: e?.message ?? String(e) }
    }
  }

  // ---- ① model-policies: 读不到/解析失败/逐角色占位 ----
  const polRead = tryRead(paths.policiesPath)
  let policies = null
  if (!polRead.ok) {
    push('model-policies-不可读',
      `model-policies.json 不可读（原因：${polRead.reason}）`,
      paths.policiesPath,
      `cp config/model-policies.example.json ${paths.policiesPath} 后填五角色 primary，形如 roles.deep.primary=<provider>/<model>`)
  } else {
    try {
      policies = JSON.parse(polRead.text)
    } catch (e) {
      push('model-policies-解析失败',
        `model-policies.json 解析失败（原因：${e?.message ?? String(e)}）`,
        paths.policiesPath,
        '对照 config/model-policies.example.json 修好 JSON 后重跑')
    }
  }
  if (policies) {
    for (const r of DOCTOR_ROLES) {
      const m = String(policies.roles?.[r]?.primary ?? policies.default?.primary ?? '').trim()
      if (isPlaceholderModel(m)) {
        push(`model-占位-${r}`,
          `角色 ${r} 的 primary 仍是占位符（${m || '空'}）`,
          paths.policiesPath,
          `把 roles.${r}.primary 改成 <provider>/<model>（provider 前缀须与 cordis.patch.yml 的 providers 名一致）`)
      }
    }
    const xp = String(policies.roles?.xring?.primary ?? '').trim()
    if (isPlaceholderModel(xp)) {
      push('model-占位-xring',
        `xring 的 primary 仍是占位符（${xp || '空'}），回退 default 语义`,
        paths.policiesPath,
        '把 roles.xring.primary 改成 <provider>/<model>，或保持占位走 default 回退（须先填 default）')
    }
    const allow = policies.roles?.xring?.allowlist ?? []
    const phAllow = allow.filter((m) => isPlaceholderModel(String(m ?? '')))
    if (phAllow.length) {
      push('xring-allowlist-占位',
        `xring allowlist 仍有 ${phAllow.length} 条占位（${phAllow.join(', ')}），--model 会拒绝启动`,
        paths.policiesPath,
        '把 roles.xring.allowlist 改成已接入的前沿模型 id，形如 <provider>/<model>（内容归用户维护）')
    }
  }

  // ---- ② cordis.patch.yml: 解析 + 前缀一致性 ----
  const parsePatch = (p, label) => {
    const r = tryRead(p)
    if (!r.ok) {
      push(`cordis-${label}-不可读`,
        `${label} cordis.patch.yml 不可读（原因：${r.reason}）`,
        p,
        '重跑 install.sh 生成该 profile 的 cordis.patch.yml，或手工补 llm-pi-ai 与 agent-default-model 两段')
      return null
    }
    const parsed = parseDshModelConfig(r.text)
    if (!parsed) {
      push(`cordis-${label}-无默认模型段`,
        `${label} cordis.patch.yml 解析不到 agent-default-model 段（无默认模型）`,
        p,
        '在 patch 的 agent-default-model 段填 provider 与 model，形如 provider: <provider> / model: <model>')
      return null
    }
    return parsed
  }
  const web = parsePatch(paths.webPatch, 'web')
  const headless = parsePatch(paths.headlessPatch, 'headless')
  if (web?.defaultModel) {
    const prov = web.defaultModel.slice(0, web.defaultModel.indexOf('/'))
    if (!web.providers.some((x) => x.name === prov)) {
      push('cordis-前缀-默认模型',
        `agent-default-model 用 ${prov}/…，但 llm-pi-ai providers 里没有 ${prov}`,
        paths.webPatch,
        `把 agent-default-model.provider 改成 providers 已有的厂商名，或在 providers 下补 ${prov} 一节（含 apiKeyEnv 与 models）`)
    }
    for (const x of web.providers) {
      if (!x.models?.length) {
        push(`cordis-厂商无模型-${x.name}`,
          `厂商 ${x.name} 在 llm-pi-ai providers 里声明了但 models 为空`,
          paths.webPatch,
          `在 providers.${x.name}.models 下加一个模型 id，形如 - id: <model>（须与该厂商 API 的模型标识一致）`)
      }
    }
  }
  if (web?.defaultModel && headless?.defaultModel && web.defaultModel !== headless.defaultModel) {
    push('cordis-web/headless-不一致',
      `web 默认模型 ${web.defaultModel} 与 headless 默认模型 ${headless.defaultModel} 不一致`,
      paths.headlessPatch,
      `把 headless 的 agent-default-model 改成与 web 一致（${web.defaultModel}），或重跑 install.sh / bash ops/start-all.sh 触发同步`)
  }
  if (policies && web) {
    for (const r of DOCTOR_ROLES) {
      const m = String(policies.roles?.[r]?.primary ?? policies.default?.primary ?? '').trim()
      if (isPlaceholderModel(m)) continue
      const prov = m.slice(0, m.indexOf('/'))
      if (!web.providers.some((x) => x.name === prov)) {
        push(`前缀-角色-${r}`,
          `角色 ${r} 的 primary 用 ${prov}/…，但 cordis.patch.yml 的 providers 只有 [${web.providers.map((x) => x.name).join(', ') || '空'}]`,
          paths.policiesPath,
          `把 roles.${r}.primary 的 provider 前缀改成 providers 已有的厂商名，或在 cordis.patch.yml 的 providers 下补 ${prov} 一节`)
      }
    }
  }

  // ---- ③ start-all.sh + 凭据: key 缺失 ----
  const saRead = tryRead(paths.startAllPath)
  if (!saRead.ok) {
    push('start-all-缺失',
      `ops/start-all.sh 不存在（原因：${saRead.reason}）`,
      paths.startAllPath,
      '重跑 install.sh 生成 ops/start-all.sh')
  }
  const credRead = tryRead(paths.credentialsPath)
  const credNote = credRead.ok ? '' : `；凭证文件不可读（原因：${credRead.reason}）`
  const hasUncommentedExport = (text, name) =>
    Boolean(text) && new RegExp(`^\\s*export\\s+${_escapeRegExp(name)}=\\s*\\S+`, 'm').test(text)
  const hasCredential = (name) =>
    credRead.ok && new RegExp(`^${_escapeRegExp(name)}\\s*:`, 'm').test(credRead.text)

  if (web) {
    const needed = new Map() // apiKeyEnv → { providers: Set, roles: Set }
    const need = (model, role) => {
      if (!model || isPlaceholderModel(model)) return
      const prov = model.slice(0, model.indexOf('/'))
      const p = web.providers.find((x) => x.name === prov)
      if (!p) return // 前缀不一致已在 ② 登记
      // 解析器会把 `apiKeyEnv: ` 尾空格原样捕获为空格串(真值)，此处 trim 后判定；
      // model-source.mjs 本体不改（E40-A1 已落地）。
      const keyEnv = String(p.apiKeyEnv ?? '').trim()
      if (!keyEnv) {
        push(`apiKeyEnv-未声明-${prov}`,
          `厂商 ${prov} 在 cordis.patch.yml 未声明 apiKeyEnv`,
          paths.webPatch,
          `在 providers.${prov} 下加 apiKeyEnv: <PROVIDER>_API_KEY（须与 dsh web UI Models 页存的凭据引用名逐字一致）`)
        return
      }
      if (!needed.has(keyEnv)) needed.set(keyEnv, { providers: new Set(), roles: new Set() })
      const ent = needed.get(keyEnv)
      ent.providers.add(prov)
      ent.roles.add(role)
    }
    for (const r of DOCTOR_ROLES) {
      need(pickModelPrimary(policies, web, r), `${r}/primary`)
      need(pickModelBackup(policies, web, r), `${r}/backup`)
    }
    for (const [apiKeyEnv, ent] of needed) {
      const inEnv = Boolean(String(env[apiKeyEnv] ?? '').trim())
      const inCred = hasCredential(apiKeyEnv)
      const inStartAll = saRead.ok && hasUncommentedExport(saRead.text, apiKeyEnv)
      if (!inEnv && !inCred && !inStartAll) {
        push(`key-缺失-${apiKeyEnv}`,
          `${apiKeyEnv} 未设置（角色 ${[...ent.roles].join('、')} 经 ${[...ent.providers].join('/')} 调用模型；三处均无：shell 环境 / ~/.dsh/.credentials.yaml${credNote} / ops/start-all.sh 仍是注释行）`,
          paths.startAllPath,
          `在 ops/start-all.sh 取消注释 export ${apiKeyEnv}=<你的 key>（勿提交入库），或在 dsh web UI Models 页存入同名凭据`)
      }
    }
  }

  return { findings }
}

async function main() {
  const rows = []
  const check = (name, ok, detail = '') => rows.push({ name, ok, detail })
  // WARN 级检查(T2-2b-1): 提示问题但不计入阻断(exit 0) — 照 doctor 现有 check 风格, 仅多 warn 标记
  const checkWarn = (name, ok, detail = '') => rows.push({ name, ok, warn: true, detail })

  // 1. graphd 健康
  let graphdOk = false
  try {
    const r = await fetch(`${GRAPH}/health`, { signal: AbortSignal.timeout(4000) })
    graphdOk = (await r.json()).ok === true
  } catch { /* 已记因: 另面留痕——探活失败折算为检查项失败, 在 doctor 报告中留痕 */ }
  check('graphd 健康', graphdOk, GRAPH)

  // 2. host token + 生命周期列(0905 实证: 缺列时栅栏/租约/取消整体静默失效)
  let tok = ''
  try { tok = fs.readFileSync(`${os.homedir()}/.config/d2d/host-token`, 'utf8').trim() } catch { /* 已记因: 另面留痕——token 不可读折算为检查项失败, 在 doctor 报告中留痕 */ }
  check('host-token 可读', Boolean(tok))
  const q = async (cypher) => {
    const r = await fetch(`${GRAPH}/query`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth': tok },
      body: JSON.stringify({ cypher }), signal: AbortSignal.timeout(6000),
    })
    return r.json()
  }
  if (tok && graphdOk) {
    try {
      const res = await q("MATCH (e:Engagement) RETURN e.cancel AS c LIMIT 1")
      check('Engagement 生命周期列(cancel/leased_by/lease_at)', res.ok === true, res.ok ? '' : JSON.stringify(res.error ?? '').slice(0, 80))
    } catch (e) { check('Engagement 生命周期列', false, e.message) }
    try {
      const a = await q("MATCH (e:Engagement) WHERE e.status='active' RETURN count(e) AS c")
      check('无僵尸 active engagement', Number(a.rows?.[0]?.c ?? 0) === 0, `active=${a.rows?.[0]?.c}`)
    } catch (e) { check('engagement 状态查询', false, e.message) }
  }

  // 3. 全局暂停开关状态
  const paused = (() => { try { return JSON.parse(fs.readFileSync(`${DATA_DIR}/config/paused.json`, 'utf8')).paused } catch { return false } })()
  check('写通道暂停开关', !paused, paused ? 'paused.json 存在 — 新 engagement 启动时自动解除' : '')

  // 3.5 TLS/企业代理兜底(M6): 代理可达 / CA bundle 可解析 / 放宽开关污染 / NO_PROXY 保护区
  // 原则(业界共识: Claude Code network-config / gh CLI): 默认严格 + 注入 CA, 不做全局放宽
  {
    const ca = String(process.env.D2D_CA_BUNDLE ?? '').trim()
    if (ca) {
      let pemOk = false, count = 0
      try {
        const text = fs.readFileSync(ca, 'utf8')
        count = (text.match(/-----BEGIN CERTIFICATE-----/g) ?? []).length
        pemOk = count > 0
      } catch { /* 已记因: 另面留痕——CA 包不可读折算为检查项失败, 在 doctor 报告中留痕 */ }
      check('D2D_CA_BUNDLE 证书包可解析', pemOk, pemOk ? `${count} 张证书` : '文件缺失或非 PEM — curl --cacert 会全量拒连')
    }
    const relaxed = String(process.env.NODE_TLS_REJECT_UNAUTHORIZED ?? '') === '0'
    check('NODE_TLS_REJECT_UNAUTHORIZED 未被放宽', !relaxed, relaxed ? '=0 会全局放行 MITM — 删除该 env, 用 D2D_CA_BUNDLE/NODE_EXTRA_CA_CERTS 注入企业根证书' : '')
    const px = String(process.env.HTTPS_PROXY ?? process.env.https_proxy ?? process.env.D2D_UPSTREAM_PROXY ?? '').trim()
    if (px) {
      const reachable = await new Promise((resolve) => {
        const m = px.replace(/^https?:\/\//i, '').match(/^([^:]+)(?::(\d+))?$/)
        if (!m) return resolve(false)
        import('node:net').then(({ default: net }) => {
          const s = net.connect(Number(m[2] ?? 8080), m[1], () => { s.destroy(); resolve(true) })
          s.on('error', () => resolve(false))
          s.setTimeout(3000, () => { s.destroy(); resolve(false) })
        })
      })
      check('企业代理可达', reachable, `${px}(TCP 连不上时 worker 出网全失败 — 查代理地址/VPN)`)
    }
    const noproxy = String(process.env.NO_PROXY ?? process.env.no_proxy ?? '')
    check('NO_PROXY 保护区含回环', noproxy === '' || /127\.0\.0\.1|localhost/.test(noproxy), noproxy ? (noproxy.includes('127.0.0.1') ? 'OK' : '缺 127.0.0.1 — graphd/CDP 写通道会被推进代理') : '未配置(worker 侧由 adapter 默认注入, 无需处理)')
  }

  // 3.6 T2-2b-1 网关解密面证书(WARN 级, 不阻断): D2D_EGRESS_MITM=1 时解密 CA 就绪性 + worker 注入条件
  {
    const mitmOn = String(process.env.D2D_EGRESS_MITM ?? '') === '1'
    const caDir = path.join(DATA_DIR, 'mitm')
    const caCrt = path.join(caDir, 'ca.crt'), caKey = path.join(caDir, 'ca.key')
    if (mitmOn) {
      const crtOk = fs.existsSync(caCrt)
      const key0600 = (() => { try { return (fs.statSync(caKey).mode & 0o777) === 0o600 } catch { return false } })()
      checkWarn('egress 解密面 CA(D2D_EGRESS_MITM=1)', crtOk && key0600, !crtOk
        ? `缺 ${caCrt} — 解密面按 SNI 签叶子会失败回退直通; 先跑 tls-intercept 的 ensureCA(共享模块 scripts/gateway/tls-intercept.mjs, 需 openssl 在 PATH)自动生成`
        : !key0600 ? `ca.key 权限非 0600 — 私钥过宽, chmod 600 ${caKey}` : `${caCrt} 在, ca.key 0600`)
      const nxa = String(process.env.NODE_EXTRA_CA_CERTS ?? '').trim()
      checkWarn('worker 证书注入条件(NODE_EXTRA_CA_CERTS)', true, crtOk
        ? (nxa ? `宿主 env 已设 ${nxa}; adapter-dsh 另按 ${caCrt} 存在性向 worker 进程自动注入 NODE_EXTRA_CA_CERTS 与 CURL_CA_BUNDLE 合并`
          : `ca.crt 在 — adapter-dsh 启动 worker 时自动注入; 宿主侧手动跑 Node 客户端需自行 export NODE_EXTRA_CA_CERTS=${caCrt}`)
        : `缺 ${caCrt} — worker 不注入网关 CA, D2D_EGRESS_MITM=1 下 TLS 校验将失败; 先跑 tls-intercept ensureCA 生成`)
    } else {
      checkWarn('egress 解密面 CA', true, 'D2D_EGRESS_MITM 未启用(CONNECT 直通, 默认) — 解密面检查跳过')
    }
  }

  // 4. 模型策略: 占位符/空值检测(#3) + study 角色可达
  const pol = (() => { try { return JSON.parse(fs.readFileSync(`${DATA_DIR}/config/model-policies.json`, 'utf8')) } catch { return null } })()
  check('model-policies.json 存在', Boolean(pol))
  const placeholder = pol ? ['discovery', 'deep', 'creative', 'verify', 'study'].map((r) => pol.roles?.[r]?.primary ?? pol.default?.primary ?? '').filter((m) => !m || m.includes('<') || !m.includes('/')) : ['(文件缺失)']
  check('模型策略无占位符', placeholder.length === 0, placeholder.join(', '))

  // 5. 主模型余额探针(可选): 默认不内置任何厂商端点 — 配置以下 env 才启用探针
  //    DOCTOR_PROBE_URL (OpenAI 兼容 chat/completions 地址) / DOCTOR_PROBE_KEY / DOCTOR_PROBE_MODEL
  const probeUrl = process.env.DOCTOR_PROBE_URL ?? ''
  const probeKey = process.env.DOCTOR_PROBE_KEY ?? ''
  const probeModel = process.env.DOCTOR_PROBE_MODEL ?? ''
  if (probeUrl && probeKey && probeModel) {
    try {
      const r = await fetch(probeUrl, {
        method: 'POST', headers: { Authorization: `Bearer ${probeKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: probeModel, messages: [{ role: 'user', content: 'hi' }], max_tokens: 4 }),
        signal: AbortSignal.timeout(15000),
      })
      const j = await r.json()
      const dead = j?.error && (String(j.error.http_code ?? '') === '402' || /insufficient|balance|余额/i.test(JSON.stringify(j.error)))
      check(`主模型余额探针(${probeModel})`, !dead, dead ? '402 无余额 — 建议切槽或充值' : 'OK')
    } catch (e) { check('主模型余额探针', false, e.message.slice(0, 60)) }
  } else check('主模型余额探针', true, '未配置 DOCTOR_PROBE_* — 跳过(可选)')

  // 6. systemd 守护单元
  for (const u of ['d2d-graphd', 'd2d-dsh-web', 'd2d-egress', 'd2d-oast']) {
    try {
      const s = execFileSync('systemctl', ['--user', 'is-active', u], { encoding: 'utf8' }).trim()
      check(`单元 ${u}`, s === 'active', s)
    } catch { check(`单元 ${u}`, false, '未安装/非 active — 建议装 systemd 单元') }
  }

  // 7. 知识脑三层可解析 + 学习队列
  for (const d of ['current', 'staged', 'shadow']) {
    try {
      const n = JSON.parse(fs.readFileSync(`${DATA_DIR}/brain/${d}/techniques.json`, 'utf8')).cards.length
      check(`知识脑 ${d} 包可解析`, true, `${n} 卡`)
    } catch (e) { check(`知识脑 ${d} 包可解析`, false, e.message.slice(0, 50)) }
  }
  let inboxN = 0
  try { inboxN = fs.readdirSync(`${DATA_DIR}/knowledge/inbox`).filter((f) => /\.(md|txt|markdown)$/i.test(f)).length } catch { /* 已记因: 降级路径——inbox 目录缺失时按空队列报告, 不作为异常项 */ }
  check('学习队列状态', true, inboxN ? `inbox 待蒸馏 ${inboxN} 篇(下次 auto-study 消化)` : 'inbox 空(已消化)')

  // 8. 安装预检(2.1): 模型占位 + 对应 apiKeyEnv 缺失 + cordis 前缀一致性 + start-all.sh key 缺失。
  //    每项都是阻塞项(进 bad, exit 1): 拒绝含糊启动, 按「缺什么/在哪改/改成什么」逐项改完再启动。
  const pre = runPreflight({ paths: resolveDoctorPaths() })
  if (pre.findings.length === 0) check('安装预检（模型/key/前缀一致性）', true, '五角色+key+cordis 前缀全对齐')
  else for (const f of pre.findings) check(`安装预检 ${f.code}`, false, formatFinding(f))

  // ---- 汇总 ----
  const bad = rows.filter((r) => !r.ok && !r.warn) // WARN 级不阻断
  for (const r of rows) console.log(`${r.ok ? '✓' : r.warn ? '⚠' : '✗'} ${r.name}${r.detail ? ' — ' + r.detail : ''}`)
  console.log(`\n${rows.length - rows.filter((r) => !r.ok).length}/${rows.length} 项通过${bad.length ? `；${bad.length} 项异常需处理` : '，全部健康'}${rows.some((r) => !r.ok && r.warn) ? '（另有 WARN 提示项, 不阻断）' : ''}`)
  process.exit(bad.length ? 1 : 0)
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) await main()
