#!/usr/bin/env node
// mocha-summary.mjs — AUTO-1: mocha JSON reporter 的汇总器(把基线数字从人工誊抄变为机器输出)
//
// 用法: npx mocha ... --reporter json --reporter-option output=f.json
//       node scripts/ops/mocha-summary.mjs --in f.json [--out summary.json]
//   也支持 stdin 管道(| node scripts/ops/mocha-summary.mjs), 但被测代码可能往 stdout 打印
//   (实测有 ▶ 前缀输出污染 JSON), 故**推荐 --in 读文件**(mocha 的 output 选项把 JSON 直写文件)。
//   退出码: 有 failing → 1(保持 CI fail 语义); 解析失败 → 2。
//
// 动机: state.md 的测试基线长期靠人工誊抄(历史上多次出现「数字与实测不符」)。
//   本脚本输出固定 schema, 供 gen-state 与 CI artifact 直接消费。
import fs from 'node:fs'

function readInput() {
  const argv = process.argv.slice(2)
  const ii = argv.indexOf('--in')
  if (ii !== -1 && argv[ii + 1]) {
    try { return fs.readFileSync(argv[ii + 1], 'utf8') } catch { return '' }
  }
  try { return fs.readFileSync(0, 'utf8') } catch { return '' }
}

const argv = process.argv.slice(2)
const oi = argv.indexOf('--out')
const OUT = oi !== -1 ? argv[oi + 1] : ''

const raw = readInput()

/** 容错解析: 优先整体 JSON; 失败则截取首个 '{' 到末个 '}' 再试(stdout 混入日志时兜底) */
function parseJsonLoose(text) {
  try { return JSON.parse(text) } catch { /* 继续尝试截取 */ }
  const a = text.indexOf('{')
  const b = text.lastIndexOf('}')
  if (a !== -1 && b > a) {
    try { return JSON.parse(text.slice(a, b + 1)) } catch { return null }
  }
  return null
}

const j = parseJsonLoose(raw)
if (!j) {
  process.stderr.write('mocha-summary: 无法解析 mocha JSON(建议用 --in 指向 --reporter-option output= 的文件)\n')
  process.exit(2)
}

const stats = j?.stats ?? {}
const summary = {
  passing: Number(stats.passes ?? 0),
  failing: Number(stats.failures ?? 0),
  pending: Number(stats.pending ?? 0),
  tests: Number(stats.tests ?? 0),
  durationMs: Number(stats.duration ?? 0),
  start: stats.start ? new Date(stats.start).toISOString() : null,
  failures: (j?.failures ?? []).map((f) => ({ title: f.fullTitle ?? f.title ?? '', err: String(f.err?.message ?? '').slice(0, 200) })),
}

if (OUT) {
  try { fs.writeFileSync(OUT, `${JSON.stringify(summary, null, 1)}\n`) } catch (e) { process.stderr.write(`mocha-summary: 写 ${OUT} 失败: ${String(e?.message ?? e).slice(0, 120)}\n`) }
}

process.stdout.write(`mocha: ${summary.passing} passing, ${summary.failing} failing, ${summary.pending} pending (${Math.round(summary.durationMs / 1000)}s)\n`)
process.stdout.write(`mocha-summary-json: ${JSON.stringify({ passing: summary.passing, failing: summary.failing, pending: summary.pending, tests: summary.tests })}\n`)
for (const f of summary.failures) process.stdout.write(`  ✗ ${f.title}: ${f.err}\n`)

process.exit(summary.failing > 0 ? 1 : 0)
