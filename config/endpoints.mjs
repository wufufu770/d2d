// config/resolve.mjs — CFG-1: 端口/端点/数据目录的**唯一缺省处**(2026-12-21 拍板「端口收纳」)
//
// 现状问题(审计实证): 8766 在代码面散落 99 处/54 文件、18888 24 处、8893 25 处、8890 15 处,
// ~/.d2d-data 73 处。任何端口调整都要 sed 全仓, 且 graphd-preflight 遇占用会换口, 换口后
// 各处字面量缺省全部失配。
//
// 本模块的契约:
//   优先级 = 显式配置参数 > D2D_* env > P2P_* 历史 env > 内置缺省(本文件是唯一字面量出处)
//   返回**已规范化**的 URL(无尾斜杠)与端口号, 调用方不再自行拼字符串。
//
// 迁移纪律: 只迁「代码面缺省」; 测试里作为输入向量/契约锚点的字面量保留(见 AGENTS.md 先例 14
// 的判别口径)。
//
// 用法:
//   import { resolveEndpoints } from './config/resolve.mjs'
//   const ep = resolveEndpoints(process.env, config)
//   ep.graphdUrl // 'http://127.0.0.1:8766'
import os from 'node:os'
import path from 'node:path'

/** 内置缺省 —— 全仓端口/路径字面量的唯一出处 */
export const DEFAULTS = Object.freeze({
  graphdHost: '127.0.0.1',
  graphdPort: 8766,
  egressHost: '127.0.0.1',
  egressPort: 18888,
  cdpHost: '127.0.0.1',
  cdpPort: 8893,
  oastHost: '127.0.0.1',
  oastPort: 8890,
  panelPort: 8899,
})

const trimSlash = (s) => String(s ?? '').replace(/\/+$/, '')
const firstNonEmpty = (...xs) => xs.map((x) => (typeof x === 'string' ? x.trim() : x)).find((x) => x !== undefined && x !== null && x !== '')

/** 从 URL 取端口(非法/缺省协议端口时回落 fallback) */
export function portOf(url, fallback) {
  try {
    const u = new URL(url)
    const p = Number(u.port)
    if (Number.isFinite(p) && p > 0) return p
    return u.protocol === 'https:' ? 443 : u.protocol === 'http:' ? 80 : fallback
  } catch {
    return fallback
  }
}

/** 以 host:port 拼 URL(协议缺省 http) */
function urlOf(url, host, port) {
  const u = String(url ?? '').trim()
  if (u) return trimSlash(u)
  return `http://${host}:${port}`
}

/**
 * 解析全部端点。参数优先级最高的 config 为 dsh 插件 Config 对象(可为 undefined)。
 * 返回冻结对象, 便于断言「调用方不得就地改写」。
 */
export function resolveEndpoints(env = process.env, config = undefined) {
  const c = config ?? {}
  const dataDir = firstNonEmpty(c.dataDir, env.D2D_DATA_DIR, path.join(os.homedir(), '.d2d-data'))
  const runsBase = firstNonEmpty(c.runsBase, env.D2D_RUNS_DIR, env.P2P_RUNS_DIR, `${dataDir}/runs`)

  const graphdUrl = urlOf(
    firstNonEmpty(c.graphdUrl, env.D2D_GRAPHD, env.P2P_GRAPHD),
    DEFAULTS.graphdHost,
    firstNonEmpty(c.graphdPort, env.D2D_GRAPH_PORT, env.P2P_GRAPH_PORT, DEFAULTS.graphdPort),
  )
  const egressUrl = urlOf(
    firstNonEmpty(c.egressUrl, env.D2D_PROXY_URL, env.P2P_PROXY_URL),
    DEFAULTS.egressHost,
    firstNonEmpty(c.egressPort, env.D2D_PROXY_PORT, env.P2P_PROXY_PORT, DEFAULTS.egressPort),
  )
  const cdpProxyUrl = urlOf(
    firstNonEmpty(c.cdpProxyUrl, env.D2D_CDP_PROXY_URL, env.P2P_CDP_PROXY_URL),
    DEFAULTS.cdpHost,
    firstNonEmpty(c.cdpPort, env.D2D_CDP_PROXY_PORT, env.P2P_CDP_PROXY_PORT, DEFAULTS.cdpPort),
  )
  const oastUrl = urlOf(
    firstNonEmpty(c.oastUrl, env.D2D_OAST_URL, env.P2P_OAST_URL),
    DEFAULTS.oastHost,
    firstNonEmpty(c.oastPort, env.D2D_OAST_PORT, env.P2P_OAST_PORT, DEFAULTS.oastPort),
  )
  const panelUrl = urlOf(
    firstNonEmpty(c.panelUrl, env.D2D_PANEL_URL),
    DEFAULTS.graphdHost,
    firstNonEmpty(c.panelPort, env.D2D_PANEL_PORT, DEFAULTS.panelPort),
  )

  return Object.freeze({
    dataDir: trimSlash(dataDir),
    runsBase: trimSlash(runsBase),
    graphdUrl,
    graphdPort: portOf(graphdUrl, DEFAULTS.graphdPort),
    egressUrl,
    egressPort: portOf(egressUrl, DEFAULTS.egressPort),
    cdpProxyUrl,
    cdpProxyPort: portOf(cdpProxyUrl, DEFAULTS.cdpPort),
    oastUrl,
    oastPort: portOf(oastUrl, DEFAULTS.oastPort),
    panelUrl,
    panelPort: portOf(panelUrl, DEFAULTS.panelPort),
  })
}

export default resolveEndpoints
