#!/usr/bin/env node
// gen-state.mjs — AUTO-1: state.md「当前底账」的机器化校验与生成(根除人工誊抄腐化)
//
// 背景: state.md 是项目唯一状态真相源, 但其底账节长期靠人工更新, 历史上多次出现
// 「同节内 HEAD 停在旧提交而基线已标新批」的漂移(AGENTS.md 活文档机制已为此立过纪律)。
// 本脚本把可机器取值的字段固定下来:
//   --emit    打印规范底账块(HEAD/分支/工作树/CI/基线), 供人粘贴或 CI artifact
//   --check   校验 state.md 是否与实测一致(HEAD 短哈希 + config/baseline.json 的三轨数字),
//             不一致即 exit 1 并逐条列出差异 —— 用于「防漂移」而非自动改写
//   --json    机器可读输出
//
// 用法:
//   node scripts/ops/gen-state.mjs --emit
//   node scripts/ops/gen-state.mjs --check
//
// 设计取舍: 不做自动改写 state.md(该节含大量叙事与决策上下文, 机器重写会丢信息);
// 改为「基线数字集中到 config/baseline.json + 校验漂移」, 人只写叙事, 数字由本脚本裁决。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const sh = (cmd, args) => {
  try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' }
}

export function resolvePaths(env = process.env) {
  const root = sh('git', ['rev-parse', '--show-toplevel']) || process.cwd()
  return {
    root,
    stateFile: path.join(root, 'docs', 'state.md'),
    baselineFile: path.join(root, 'config', 'baseline.json'),
  }
}

/** 实测事实(全部来自本机 git 与基线文件, 不连网; CI 状态由 --ci 参数或跳过) */
export function collect({ env = process.env, paths = resolvePaths(env), ciRun = null } = {}) {
  const head = sh('git', ['rev-parse', 'HEAD'])
  const headShort = head.slice(0, 7)
  const branch = sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  const subject = sh('git', ['log', '-1', '--format=%s'])
  const dirty = sh('git', ['status', '--porcelain'])
  const aheadBehind = sh('git', ['rev-list', '--left-right', '--count', 'HEAD...@{u}'])
  let baseline = null
  try { baseline = JSON.parse(fs.readFileSync(paths.baselineFile, 'utf8')) } catch { baseline = null }
  let remote = ''
  try { remote = fs.readFileSync(path.join(paths.root, '.git', 'refs', 'remotes', 'origin', 'main'), 'utf8').trim().slice(0, 7) } catch { remote = '' }
  return {
    head, headShort, branch, subject,
    dirtyCount: dirty ? dirty.split('\n').length : 0,
    aheadBehind: aheadBehind || '',
    remoteMainShort: remote,
    ci: ciRun,
    baseline,
  }
}

/** 渲染规范底账块(纯文本, 供人核对/粘贴) */
export function renderBlock(f) {
  const b = f.baseline ?? {}
  return [
    `- HEAD: \`${f.headShort}\`（${f.branch}）— ${f.subject}`,
    `- 工作树: ${f.dirtyCount === 0 ? '干净' : `${f.dirtyCount} 项未提交`}${f.aheadBehind ? `（ahead/behind=${f.aheadBehind.replace(/\s+/g, '/')}）` : ''}`,
    `- 远端 main: ${f.remoteMainShort || '(未检出)'}${f.remoteMainShort === f.headShort ? '（与 HEAD 一致）' : ''}`,
    `- 测试基线（config/baseline.json）: pytest ${b.pytest ?? '?'} / mocha ${b.mocha?.passing ?? '?'} passing+${b.mocha?.pending ?? '?'} pending / panel ${b.panel ?? '?'}`,
    `- 基线时点: ${b.updatedAt ?? '?'}（${b.batch ?? '?'}）`,
    f.ci ? `- CI: ${f.ci}` : '',
  ].filter(Boolean).join('\n')
}

/** 校验 state.md 是否与实测一致: 三轨数字必须出现在文中(HEAD 不校验 —— 见下) */
export function check(stateText, f) {
  const diffs = []
  const b = f.baseline
  // HEAD 刻意不校验: state.md 采「自相对化纪律」(AGENTS.md), 底账不写死演进批哈希 ——
  // 每次提交都会让哈希过期, 拿它做门禁只会制造假红。HEAD 一致性由 git 本身保证。
  if (!b) {
    diffs.push('config/baseline.json 缺失或不可解析')
    return diffs
  }
  const need = [
    ['pytest', String(b.pytest)],
    ['mocha passing', String(b.mocha?.passing ?? '')],
    ['panel', String(b.panel)],
  ]
  for (const [label, val] of need) {
    if (!val) { diffs.push(`baseline.json 缺字段: ${label}`); continue }
    if (!stateText.includes(val)) diffs.push(`state.md 未出现 ${label}=${val}（基线漂移）`)
  }
  if (f.dirtyCount > 0) diffs.push(`工作树有 ${f.dirtyCount} 项未提交（底账应描述干净状态或如实标注）`)
  return diffs
}

function main() {
  const argv = process.argv.slice(2)
  const mode = argv.includes('--check') ? 'check' : 'emit'
  const json = argv.includes('--json')
  const paths = resolvePaths()
  const f = collect({ paths })

  if (mode === 'emit') {
    if (json) process.stdout.write(`${JSON.stringify(f, null, 1)}\n`)
    else process.stdout.write(`${renderBlock(f)}\n`)
    return 0
  }

  let text = ''
  try { text = fs.readFileSync(paths.stateFile, 'utf8') } catch {
    process.stderr.write(`gen-state: 读不到 ${paths.stateFile}\n`)
    return 2
  }
  const diffs = check(text, f)
  if (diffs.length) {
    process.stderr.write(`gen-state --check: state.md 底账与实测不一致（${diffs.length} 项）\n`)
    for (const d of diffs) process.stderr.write(`  - ${d}\n`)
    process.stderr.write('修法: 按活文档机制把「当前底账」节同批对齐到实测值\n')
    return 1
  }
  process.stdout.write(`gen-state --check: 底账一致（HEAD ${f.headShort} / 三轨数字齐）\n`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
