#!/usr/bin/env node
// pool-janitor.mjs — POOL-1 运行数据池的唯一清理者(2026-12-21 用户拍板)
//
// 拍板口径:
//   ① 存储有上限: 总量软 2GB / 硬 4GB, 单 engagement 软 512MB(先到者触发);
//   ② TTL: 非 pin 项超过 14 天清理;
//   ③ 报告永不清理 —— runs/<eng>/reports/ 与 handoff 交付物一律 pin, 任何阈值都不删;
//   ④ 池子由独立进程专管, 其他 agent 不得插手 —— 删除权唯一集中在本脚本(独占锁),
//      且 backup-graph.sh 的旧 7 天 find -delete 已废除(POOL-1 同批)。
//
// 用法:
//   node scripts/ops/pool-janitor.mjs                 只报告(dry-run, 默认)
//   node scripts/ops/pool-janitor.mjs --apply         执行删除
//   node scripts/ops/pool-janitor.mjs --json          机器可读输出
//   node scripts/ops/pool-janitor.mjs --data-dir DIR  指定数据根(缺省 D2D_DATA_DIR 或 ~/.d2d-data)
//
// env seam(CI 无真实目录时按缺省自洽): D2D_DATA_DIR / D2D_POOL_TTL_DAYS /
//   D2D_POOL_SOFT_BYTES / D2D_POOL_HARD_BYTES / D2D_POOL_ENG_SOFT_BYTES
//
// 设计取舍: 本脚本不清 backups/(备份自有 14 份滚动)、不清 models/ 与 spa-profile/(可再生但重建昂贵,
// 属配置资产非运行产物)、不清 brain/ 与 knowledge/(学习环数据)。可清理面只有运行产物四类:
// runs / evidence / xring / logs。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const DAY = 86_400_000

/** 可清理子树(相对 DATA_DIR)。其余一律不动 —— 白名单而非黑名单, 新增目录默认受保护。 */
export const CLEANABLE = ['runs', 'evidence', 'xring', 'logs']

/** 永不清理的路径片段(相对 DATA_DIR) —— 报告与交接物 pin(拍板 ③) */
export const PINNED_SEGMENTS = ['/reports/', '\\reports\\']
export const PINNED_BASENAMES = new Set(['handoff.md'])

export function resolvePoolPaths(env = process.env) {
  const dataDir = env.D2D_DATA_DIR || path.join(os.homedir(), '.d2d-data')
  const num = (k, d) => {
    const n = Number(env[k])
    return Number.isFinite(n) && n > 0 ? n : d
  }
  return {
    dataDir,
    poolDir: path.join(dataDir, 'pool'),
    pinsFile: path.join(dataDir, 'pool', 'pins.jsonl'),
    lockFile: path.join(dataDir, 'pool', '.janitor.lock'),
    ttlMs: num('D2D_POOL_TTL_DAYS', 14) * DAY,
    softBytes: num('D2D_POOL_SOFT_BYTES', 2 * 1024 ** 3),
    hardBytes: num('D2D_POOL_HARD_BYTES', 4 * 1024 ** 3),
    engSoftBytes: num('D2D_POOL_ENG_SOFT_BYTES', 512 * 1024 ** 2),
  }
}

/** pins.jsonl 逐行 {path} 或纯路径行; 坏行忽略(记因由调用方统计) */
export function readPins(file, fsLike = fs) {
  const set = new Set()
  let raw = ''
  try { raw = fsLike.readFileSync(file, 'utf8') } catch { return { pins: set, bad: 0 } }
  let bad = 0
  for (const line of raw.split('\n')) {
    const s = line.trim()
    if (!s) continue
    try {
      const j = JSON.parse(s)
      const p = typeof j === 'string' ? j : j?.path
      if (p) set.add(path.resolve(String(p)))
      else bad++
    } catch {
      if (s.startsWith('#')) continue
      set.add(path.resolve(s)) // 纯路径行
    }
  }
  return { pins: set, bad }
}

/** pin 判定: 报告目录 / handoff / pins.jsonl 显式登记 */
export function isPinned(relPath, absPath, pins) {
  const rel = `/${String(relPath).replace(/\\/g, '/')}/`
  if (PINNED_SEGMENTS.some((s) => rel.includes(s.replace(/\\/g, '/')))) return true
  if (PINNED_BASENAMES.has(path.basename(absPath))) return true
  return pins.has(path.resolve(absPath))
}

/** 递归收集文件(不跟符号链接, 防逃逸) */
export function walkFiles(root, fsLike = fs) {
  const out = []
  const stack = [root]
  while (stack.length) {
    const cur = stack.pop()
    let ents = []
    try { ents = fsLike.readdirSync(cur, { withFileTypes: true }) } catch { continue }
    for (const e of ents) {
      const full = path.join(cur, e.name)
      if (e.isSymbolicLink()) continue // 不跟随: 池外目标不纳入统计也不删
      if (e.isDirectory()) stack.push(full)
      else if (e.isFile()) {
        let st = null
        try { st = fsLike.statSync(full) } catch { continue }
        out.push({ path: full, size: Number(st.size) || 0, mtimeMs: Number(st.mtimeMs) || 0 })
      }
    }
  }
  return out
}

/** engagement 归属: runs/<eng>/... 或 evidence/<eng>/... 的第三段; 其余归 '' */
export function engOf(relPath) {
  const segs = String(relPath).split('/').filter(Boolean)
  if (segs.length >= 2 && (segs[0] === 'runs' || segs[0] === 'evidence' || segs[0] === 'xring')) return segs[1]
  return ''
}

/**
 * 扫描 + 制定清理计划(纯决策, 不删)。返回 { files, totals, plan }。
 * 决策序: ① TTL 过期且非 pin(最旧优先) → 删; ② 若仍超硬阈值, 继续删非 pin(最旧优先)
 * 直到回落到软阈值以下; ③ 超单 engagement 软阈值时只报告不删(避免误伤单项目证据链)。
 */
export function buildPlan(paths, { now = Date.now(), fsLike = fs, log } = {}) {
  const { pins, bad } = readPins(paths.pinsFile, fsLike)
  if (bad) log?.(`pins.jsonl 有 ${bad} 条无 path 的 JSON 行(已跳过)`)
  const files = []
  for (const sub of CLEANABLE) {
    const root = path.join(paths.dataDir, sub)
    for (const f of walkFiles(root, fsLike)) {
      const rel = path.relative(paths.dataDir, f.path).split(path.sep).join('/')
      files.push({ ...f, rel, eng: engOf(rel), pinned: isPinned(rel, f.path, pins) })
    }
  }
  const totalBytes = files.reduce((a, f) => a + f.size, 0)
  const pinnedBytes = files.filter((f) => f.pinned).reduce((a, f) => a + f.size, 0)
  const byEng = new Map()
  for (const f of files) byEng.set(f.eng, (byEng.get(f.eng) ?? 0) + f.size)
  const engOver = [...byEng.entries()].filter(([e, b]) => e && b > paths.engSoftBytes).map(([e, b]) => ({ eng: e, bytes: b }))

  const candidates = files.filter((f) => !f.pinned).sort((a, b) => a.mtimeMs - b.mtimeMs)
  const plan = []
  let after = totalBytes
  const push = (f, why) => { plan.push({ path: f.path, rel: f.rel, size: f.size, why }); after -= f.size }

  for (const f of candidates) {
    if (now - f.mtimeMs > paths.ttlMs) push(f, 'ttl')
  }
  const hardDelete = candidates.filter((f) => !plan.some((p) => p.path === f.path))
  for (const f of hardDelete) {
    if (after <= paths.softBytes) break
    push(f, 'quota')
  }

  return {
    files,
    totals: {
      files: files.length, totalBytes, pinnedBytes, deletableBytes: after,
      engOver,
      overSoft: totalBytes > paths.softBytes, overHard: totalBytes > paths.hardBytes,
      ttlMs: paths.ttlMs, softBytes: paths.softBytes, hardBytes: paths.hardBytes, engSoftBytes: paths.engSoftBytes,
    },
    plan,
  }
}

/** 独占锁: 池子的唯一清理者语义 —— 同刻只允许一个 janitor(其他 agent 无删除权) */
export function acquireLock(lockFile, { fsLike = fs, pid = process.pid } = {}) {
  try {
    fsLike.mkdirSync(path.dirname(lockFile), { recursive: true })
    const fd = fsLike.openSync(lockFile, 'wx') // wx = O_CREAT|O_EXCL
    fsLike.writeSync(fd, JSON.stringify({ pid, at: new Date().toISOString() }))
    fsLike.closeSync(fd)
    return { ok: true, release: () => { try { fsLike.unlinkSync(lockFile) } catch { /* 记因: 释放失败不抛, 锁随进程退出可人工清理 */ } } }
  } catch (e) {
    if (e?.code === 'EEXIST') return { ok: false, reason: 'lock-held' }
    return { ok: false, reason: String(e?.code ?? e) }
  }
}

export function formatBytes(n) {
  const b = Number(n) || 0
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)}GB`
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)}MB`
  if (b >= 1024) return `${(b / 1024).toFixed(0)}KB`
  return `${b}B`
}

function main() {
  const argv = process.argv.slice(2)
  const apply = argv.includes('--apply')
  const json = argv.includes('--json')
  const di = argv.indexOf('--data-dir')
  const env = { ...process.env }
  if (di !== -1 && argv[di + 1]) env.D2D_DATA_DIR = argv[di + 1]

  const paths = resolvePoolPaths(env)
  const log = (m) => { if (!json) process.stderr.write(`${m}\n`) }

  let lock = { ok: true, release() {} }
  if (apply) {
    lock = acquireLock(paths.lockFile)
    if (!lock.ok) {
      const msg = `pool-janitor: 已有实例在跑(${lock.reason}) — 池子清理互斥, 本次跳过`
      if (json) process.stdout.write(`${JSON.stringify({ ok: false, reason: lock.reason })}\n`)
      else process.stderr.write(`${msg}\n`)
      process.exit(lock.reason === 'lock-held' ? 0 : 1)
    }
  }

  try {
    const { totals, plan } = buildPlan(paths, { log })
    let freed = 0
    const done = []
    for (const p of plan) {
      if (apply) {
        try { fs.unlinkSync(p.path); freed += p.size; done.push(p) } catch (e) { log(`删除失败(已记因): ${p.rel}: ${e?.code ?? e}`) }
      }
    }
    const summary = {
      ok: true, mode: apply ? 'apply' : 'dry-run', dataDir: paths.dataDir,
      ...totals,
      planned: plan.length, plannedBytes: plan.reduce((a, p) => a + p.size, 0),
      deleted: done.length, freedBytes: freed,
      report: '报告与 handoff 已 pin, 永不清理',
    }
    if (json) {
      process.stdout.write(`${JSON.stringify({ ...summary, items: apply ? done : plan }, null, 1)}\n`)
    } else {
      process.stdout.write([
        `池概况(${summary.mode}): ${paths.dataDir}`,
        `- 文件 ${totals.files} 个, 合计 ${formatBytes(totals.totalBytes)}(pin ${formatBytes(totals.pinnedBytes)})`,
        `- 阈值: TTL ${Math.round(totals.ttlMs / DAY)}天 / 软 ${formatBytes(totals.softBytes)} / 硬 ${formatBytes(totals.hardBytes)} / 单 eng 软 ${formatBytes(totals.engSoftBytes)}`,
        `- 水位: ${totals.overHard ? '超硬阈值' : totals.overSoft ? '超软阈值' : '正常'}`,
        ...(totals.engOver.length ? [`- 单 eng 超软阈值(只报告不删): ${totals.engOver.map((x) => `${x.eng} ${formatBytes(x.bytes)}`).join(', ')}`] : []),
        `- ${apply ? '已删除' : '待删'}: ${apply ? done.length : plan.length} 个, ${formatBytes(apply ? freed : summary.plannedBytes)}`,
        '- 报告与 handoff 已 pin, 永不清理',
      ].join('\n') + '\n')
    }
  } finally {
    lock.release()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main() } catch (e) { process.stderr.write(`pool-janitor failed: ${e?.message ?? e}\n`); process.exit(1) }
}
