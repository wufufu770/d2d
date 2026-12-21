// 测试范围: 浏览器半 bundle 拼接防漂移 + 假 window 注册/装配链路(产物 gitignore, 测试自建)
// test/client.test.mjs — 浏览器半(lib/client.js)冒烟: 片段拼接防漂移 + 假 window 下注册/装配链路
// 不依赖 react / DOM: factory 顶层只有声明, tab 注册只调 ctx.betterSidebar.registerTab, 全部可用假对象驱动。
import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'
import { buildClient, FRAG_DIR, ORDER, OUT } from '../scripts/build-client.mjs'

// 0913 仓库治理: lib/client.js 是构建产物(已 gitignore) — 测试自行构建一次再读
if (!fs.existsSync(OUT)) fs.writeFileSync(OUT, buildClient())
const bundle = fs.readFileSync(OUT, 'utf8')

/** 在隔离 vm 上下文里执行 bundle, 捕获 __ModuleLoader__.load 注册, 返回 {loaded, materialize}。 */
function loadBundle() {
  const loaded = []
  // B13: vendored echarts factory 探测 DOM 面 — vm 桩补 navigator/document(window 已有)
  const sandbox = { window: { __ModuleLoader__: { load: (m) => loaded.push(m) } }, navigator: { userAgent: 'node-test' }, document: { createElement: () => ({ getContext: () => null, style: {} }), documentElement: { style: {} } } }
  vm.runInNewContext(bundle, sandbox, { filename: 'd2d-panel/lib/client.js' })
  const requested = []
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState() {}, useEffect() {}, useMemo() {}, useCallback() {},
  }
  const fakeRequire = (id) => { requested.push(id); if (id === 'react') return fakeReact; throw new Error(`unexpected require: ${id}`) }
  return { loaded, requested, materialize: () => loaded[0].factory(fakeRequire) }
}

/** 假宿主 ctx: better-sidebar 服务(svc)可缺席; slots/locale 宿主核心服务缺省在(0.2.2 宿主
 *  client-ui 注入面提供 — superagent 同款), 供主面板注册断言; 无服务形态由独立用例覆盖。 */
function fakeCtx(svc) {
  const tabs = []
  const effects = []
  const logs = []
  const ctx = {
    log: (...a) => logs.push(a.join(' ')),
    effect: (fn, label) => { effects.push(label); return fn() },
  }
  if (svc !== undefined) ctx.betterSidebar = svc === null ? null : { ...svc, registerTab: (t) => { tabs.push(t); return () => {} } }
  const slotCalls = []
  const slotProducts = []
  ctx.slots = {
    injectCalls: slotCalls,
    inject: (name, reg) => { slotCalls.push(name); const r = reg(); slotProducts.push({ name, r }); return r },
    register: (cfg, comp) => ({ cfg, comp }),
  }
  ctx.locale = {
    register: () => {},
    bind: () => (k) => k,
  }
  return { ctx, tabs, effects, logs, slotCalls, slotProducts }
}

test('client: lib/client.js 与 lib/client/*.js 片段拼接结果逐字节一致(防漂移; 改片段后须 npm run build)', () => {
  assert.equal(bundle, buildClient(), 'lib/client.js 已漂移 — 运行 npm run build 重新生成')
  assert.equal(new Set(ORDER).size, ORDER.length, 'ORDER 不应有重复片段')
  assert.deepEqual(fs.readdirSync(FRAG_DIR).filter((f) => f.endsWith('.js')).sort(), [...ORDER].sort(), '片段目录与 ORDER 不一致')
})

test('client: 每个片段独立可解析(factory 体声明), 整包无相对路径 require(dsh 每包只投递单文件)', () => {
  for (const f of ORDER) {
    const src = fs.readFileSync(path.join(FRAG_DIR, f), 'utf8')
    assert.doesNotThrow(() => new vm.Script(src, { filename: `lib/client/${f}` }), `${f} 语法错误`)
    assert.match(src.split('\n')[0], /^ {4}\/\/ ══/, `${f} 首行应为 4 空格缩进的区块 banner`)
    assert.doesNotMatch(src, /^\s*(import|export)\s/m, `${f} 不得含 ESM import/export(它是 factory 体片段)`)
  }
  assert.doesNotMatch(bundle, /require\(\s*['"]\.{1,2}\//, 'bundle 含相对路径 require — dsh 运行时无法解析')
  assert.equal((bundle.match(/^window\.__ModuleLoader__\.load\(/gm) ?? []).length, 1, '应恰好一次顶层 __ModuleLoader__.load 调用')
})

test('client: bundle 执行仅注册 factory(零副作用); materialize 只 require react, 导出 {apply, inject}', () => {
  const { loaded, requested, materialize } = loadBundle()
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].id, 'd2d-panel')
  assert.equal(typeof loaded[0].factory, 'function')
  assert.deepEqual(requested, [], '执行 bundle 不应触发任何 require(lazy-CJS)')
  const exp = materialize()
  assert.deepEqual(requested, ['react'], 'factory 顶层应只 require react(其余由 ctx 注入)')
  assert.deepEqual([...exp.inject], ['betterSidebar', 'slots', 'locale'])
  assert.equal(typeof exp.apply, 'function')
  assert.deepEqual(Object.keys(exp).sort(), ['apply', 'inject'])
})

test('client: apply 注册 10 个 single tab(60-69), badge 能力探测通过时挂 badge, component 装配到对应视图', () => {
  const { materialize } = loadBundle()
  const { apply } = materialize()
  const { ctx, tabs, effects } = fakeCtx({ features: ['badge'] })
  apply(ctx)
  assert.deepEqual(effects, [
    'd2d-panel: ops tab', 'd2d-panel: findings tab', 'd2d-panel: viz tab',
    'd2d-panel: approval tab', 'd2d-panel: chain tab', 'd2d-panel: tools tab', 'd2d-panel: audit tab', 'd2d-panel: config tab',
    'd2d-panel: xring tab', 'd2d-panel: flows tab',
    // 1.6.0 Phase C: 主面板槽位注册(applyMain — 与 better-sidebar tabs 同一 apply 顺序)
    'd2d-panel: locale dict', 'd2d-panel: main page', 'd2d-panel: main icon',
    // E39: 图谱独立页(第二 main/panellist 配对 — VizView 直开全页)
    'd2d-panel: graph page', 'd2d-panel: graph icon',
  ], 'XR-P2: X-Ring tab 注册(九 tab) + P2-2: 流量表 tab + 主面板/图谱页注册(Phase C + E39)')
  assert.deepEqual(tabs.map((t) => t.id), ['d2d:ops', 'd2d:findings', 'd2d:viz', 'd2d:approval', 'd2d:chain', 'd2d:tools', 'd2d:audit', 'd2d:config', 'd2d:xring', 'd2d:flows'])
  assert.deepEqual(tabs.map((t) => t.order), [60, 61, 62, 63, 64, 65, 66, 67, 68, 69])
  assert.deepEqual(tabs.map((t) => t.single), [true, true, true, true, true, true, true, true, true, true])
  assert.deepEqual(tabs.map((t) => t.title()), ['d2d', 'd2d Findings', 'd2d Viz', 'd2d Approval', 'd2d Chain', 'd2d Tools', 'd2d Audit', 'd2d Config', 'd2d XRing', 'd2d Flows'])
  assert.deepEqual(tabs.slice(0, 2).map((t) => t.badge()), [null, null], '未拉取快照前 badge 为 null(同步缓存读, 不发请求)')
  assert.equal(tabs[3].badge(), null, 'T3-3-2: approval tab badge=待决数(快照 approvals.pending, 缺席→null)')
  for (const i of [2, 4, 5, 6, 7, 8, 9]) assert.equal('badge' in tabs[i], false, `tab#${i} 无 badge 语义`)
  const props = { visible: true }
  const [ops, findings, viz, approval, chain, tools, audit, config, xring, flows] = tabs.map((t) => t.component(props))
  assert.equal(ops.type.name, 'OpsView')
  assert.equal(findings.type.name, 'FindingsView')
  assert.equal(viz.type.name, 'VizView', 'T3-3-1: viz tab 装配 VizView')
  assert.equal(approval.type.name, 'ApprovalView', 'T3-3-2: approval tab 装配 ApprovalView')
  assert.equal(chain.type.name, 'ChainView', 'T3-3-2: chain tab 装配 ChainView')
  assert.equal(tools.type.name, 'ToolsView', 'T3-3-2: tools tab 装配 ToolsView')
  assert.equal(audit.type.name, 'AuditView', 'T3-3-2: audit tab 装配 AuditView')
  assert.equal(config.type.name, 'ConfigView', 'T3-3-2: config tab 装配 ConfigView')
  assert.equal(xring.type.name, 'XRingView', 'XR-P2: xring tab 装配 XRingView')
  assert.equal(flows.type.name, 'FlowsView', 'P2-2: flows tab 装配 FlowsView(流量表新 tab, 不进 viz tab)')
  assert.equal(ops.props, props, 'props 原样透传给视图')
})

test('client: 老版本 better-sidebar(无 features 数组)仍挂 badge; features 不含 badge 则不挂', () => {
  const { materialize } = loadBundle()
  const { apply } = materialize()
  const legacy = fakeCtx({})
  apply(legacy.ctx)
  // badge 挂点: ops/findings(既有) + approval(T3-3-2); viz/chain/tools/audit/config/xring/flows 无 badge 语义
  assert.deepEqual(legacy.tabs.map((t) => typeof t.badge), ['function', 'function', 'undefined', 'function', 'undefined', 'undefined', 'undefined', 'undefined', 'undefined', 'undefined'])
  const noBadge = fakeCtx({ features: ['something-else'] })
  apply(noBadge.ctx)
  assert.deepEqual(noBadge.tabs.map((t) => 'badge' in t), [false, false, false, false, false, false, false, false, false, false])
})

test('client: betterSidebar 服务缺失 → tabs 跳过但主面板仍注册(1.6.0: 主面板不依赖侧栏插件)', () => {
  const { materialize } = loadBundle()
  const { apply } = materialize()
  for (const svc of [undefined, null]) {
    const { ctx, tabs, effects, logs, slotCalls } = fakeCtx(svc)
    assert.doesNotThrow(() => apply(ctx))
    assert.deepEqual(tabs, [])
    assert.deepEqual(effects, ['d2d-panel: locale dict', 'd2d-panel: main page', 'd2d-panel: main icon', 'd2d-panel: graph page', 'd2d-panel: graph icon'])
    assert.deepEqual(slotCalls, ['main', 'sidebar.panellist', 'main', 'sidebar.panellist'])
    assert.deepEqual(logs, ['d2d-panel: betterSidebar 服务不可用, tab 注册跳过'])
  }
})

test('client: 主面板槽位注册形态(1.6.0 Phase C — superagent panel 同机制)', () => {
  const { materialize } = loadBundle()
  const { apply } = materialize()
  const { ctx, slotCalls, slotProducts } = fakeCtx({ features: [] })
  apply(ctx)
  assert.deepEqual(slotCalls, ['main', 'sidebar.panellist', 'main', 'sidebar.panellist'])
  const main = slotProducts[0]
  assert.equal(main.name, 'main')
  assert.equal(main.r.cfg.name, 'main')
  assert.equal(main.r.cfg.key, 'd2d-main', '主面板 key=MAIN_PANEL_ID(与 panellist id 配对切换)')
  assert.equal(main.r.cfg.locale, 'd2dPanel')
  assert.equal(typeof main.r.cfg.inject, 'function')
  const pageEl = main.r.comp()
  assert.equal(pageEl.type.name, 'MainPanelView', 'main 槽位装配 MainPanelView 全页')
  const icon = slotProducts[1]
  assert.equal(icon.r.cfg.name, 'sidebar.panellist')
  assert.equal(icon.r.cfg.id, 'd2d-main', 'panellist id 与 main key 配对')
  assert.equal(icon.r.cfg.order, 10)
  assert.equal(icon.r.cfg.label(), 'panel', 'locale 绑定回落静态文案')
  assert.equal(typeof icon.r.comp, 'function', 'panellist 子件=图标组件')
})

test('client: 图谱独立页槽位注册(E39 — VizView 直开全页, 第二 main/panellist 配对)', () => {
  const { materialize } = loadBundle()
  const { apply } = materialize()
  const { ctx, slotProducts } = fakeCtx({ features: [] })
  apply(ctx)
  const gpage = slotProducts[2]
  assert.equal(gpage.r.cfg.name, 'main')
  assert.equal(gpage.r.cfg.key, 'd2d-graph', '图谱页 key=GRAPH_PANEL_ID')
  assert.equal(gpage.r.cfg.locale, 'd2dPanel')
  const gpageEl = gpage.r.comp()
  assert.equal(gpageEl.type.name, 'GraphPageView', '图谱槽位装配 GraphPageView 全页')
  const gicon = slotProducts[3]
  assert.equal(gicon.r.cfg.name, 'sidebar.panellist')
  assert.equal(gicon.r.cfg.id, 'd2d-graph', 'panellist id 与图谱 main key 配对')
  assert.equal(gicon.r.cfg.order, 11)
  assert.equal(gicon.r.cfg.label(), 'graph', 'locale 绑定回落静态文案')
  assert.equal(typeof gicon.r.comp, 'function', 'panellist 子件=图标组件')
})

// ══════════ bug 回归: 片段级行为探针 — 片段放进隔离 vm, 工厂作用域依赖(h/useState/panel/…)打桩后直接驱动组件 ══════════

/** 把 lib/client/<frag> 片段源码放进隔离 vm 上下文(sloppy 模式, 顶层函数声明落全局),
 *  sandbox 预置组件引用的工厂作用域符号桩; 返回上下文(可取 ctx.<组件函数>)。 */
function loadFragment(frag, stubs) {
  const src = fs.readFileSync(path.join(FRAG_DIR, frag), 'utf8')
  const ctx = vm.createContext({ ...stubs })
  // 黑色主题: 视图片段引用 ui.js 的 EmptyState 共享空态; 隔离探针缺省给同形态桩
  // (标题+提示双文本, 与真组件渲染文案一致; ui.js 本片段的同名函数声明会覆盖此桩)
  if (typeof stubs?.h === 'function' && !('EmptyState' in ctx)) {
    ctx.EmptyState = (p) => stubs.h('div', { className: 'd2d-empty' }, p?.title ?? '', p?.hint ?? '')
  }
  vm.runInContext(src, ctx, { filename: `lib/client/${frag}` })
  return ctx
}

/** h 桩: 记录每个创建的元素 {type, props, children}, 供渲染树断言。 */
function makeH() {
  const els = []
  const h = (type, props, ...children) => {
    const el = { type, props: props ?? {}, children }
    els.push(el)
    return el
  }
  return { h, els }
}

function panelStubs() {
  return {
    panel: { muted: () => ({ style: {} }), chip: () => ({}), btn: () => ({}), input: () => ({}), mono: { style: {} }, root: {}, card: { style: {} }, cardTitle: { style: {} } },
  }
}

test('client(bug回归): OpsView 策略库卡 — 模块开启且有数据才渲染, 关闭或无数据隐藏(旧版条件反转: 开启反而隐藏)', () => {
  const snap = { findings: { byState: {}, list: [] }, gaps: [], experience: [], counts: { signals_open: 0 }, signals: [], strategies: [{ id: 's1', title: 'T' }] }
  const offBox = { set: new Set() }
  const { h, els } = makeH()
  const ctx = loadFragment('view.ops.js', {
    h, useState: (init) => [init, () => {}],
    useEffect: () => {}, // T3-3-2: useFrontier(FrontierPoolCard)在探针下不真轮询
    fetchApi: async () => ({ ok: true, frontier: { pool: [], byStatus: {} } }),
    postJson: async () => ({ ok: true }), // T3-3-2: 评审动作探针下不出网
    useSnapshot: () => ({ snap, err: null, now: 0, refresh: () => {} }),
    useModules: () => ({ off: offBox.set, toggle: () => {} }),
    Card: function Card() {}, Style: () => null, FailClosedBanner: function F() {}, Skeleton: function S() {},
    EngagementCard: function E() {}, DenylistCard: function D() {}, CapsCard: function C() {},
    FleetCard: function F() {}, UsageCard: function U() {}, CostCard: function CO() {},
    ConversionCard: function CV() {}, // T2-1-2: 转化率卡(view.ops.js 新增工厂作用域依赖)
    WorkersCard: function W() {}, FunnelCard: function FU() {}, GapsCard: function G() {},
    ExperienceCard: function EX() {}, StrategiesCard: function ST() {}, MODULES: [],
    ...panelStubs(),
  })
  const OpsView = ctx.OpsView
  const rendered = () => els.some((e) => e.type === ctx.StrategiesCard)
  offBox.set = new Set()
  els.length = 0
  OpsView({ visible: true })
  assert.ok(rendered(), '模块开启 + 有数据 → 策略库卡应渲染(旧版 !off.has 反转: 开启反而 null)')
  offBox.set = new Set(['strategies'])
  els.length = 0
  OpsView({ visible: true })
  assert.ok(!rendered(), '模块关闭 → 隐藏')
  offBox.set = new Set()
  snap.strategies = []
  els.length = 0
  OpsView({ visible: true })
  assert.ok(!rendered(), '模块开启但无数据 → 隐藏(空态守卫保留)')
})

test('client(bug回归): FleetCard.saveCredential — 成功路径不再引用未定义 setCredMsg(旧版 ReferenceError 且 refresh 不执行); 失败路径提示且不抛未处理拒绝', async () => {
  const states = []
  const stateInit = { 0: 'coder/primary' } // 第 0 个 useState(open) 初值覆盖 → 渲染出 picker 才能摘到 onCredential
  let idx = 0
  const useState = (init) => {
    const k = idx++
    const st = { value: k in stateInit ? stateInit[k] : init, set: (v) => { st.value = v } }
    states.push(st)
    return [st.value, st.set]
  }
  const posts = []
  const refreshed = []
  let respond = () => ({ ok: true })
  const { h, els } = makeH()
  const ctx = loadFragment('cards.ops.js', {
    h, useState,
    postJson: async (ep, body) => { posts.push([ep, body]); return respond() },
    Card: function Card() {}, FleetModelPicker: function FM() {}, shortModel: (m) => String(m ?? '').split('/').pop(),
    ...panelStubs(),
  })
  const FleetCard = ctx.FleetCard
  const fleet = { roles: { coder: { primary: 'p/a', backup: '' } }, models: [], catalog: [] }
  FleetCard({ fleet, run: {}, refresh: () => refreshed.push('r') })
  const picker = els.find((e) => e.type === ctx.FleetModelPicker)
  assert.ok(picker, 'open 槽应渲染 FleetModelPicker(onCredential 经 props 透出)')
  const saveCredential = picker.props.onCredential
  // 成功路径: 不抛错、写 credential、给出提示、refresh() 必须执行
  await assert.doesNotReject(() => saveCredential('acme', 'sk-secret'))
  assert.equal(posts.length, 1)
  assert.equal(posts[0][0], 'credential')
  assert.equal(posts[0][1].provider, 'acme') // vm 侧对象跨 realm, 不用 deepStrictEqual 比原型
  assert.equal(posts[0][1].key, 'sk-secret')
  assert.equal(refreshed.length, 1, '成功后必须 refresh()(旧版 setCredMsg ReferenceError 中断)')
  const credState = states.find((s) => typeof s.value === 'string' && s.value.includes('acme'))
  assert.ok(credState?.value.includes('凭据'), '成功提示置入本组件 credMsg state')
  // 失败路径: 不再向调用方抛未处理拒绝(picker onClick 无 catch), 错误置入本组件 err state
  posts.length = 0
  respond = () => { throw new Error('boom') }
  await assert.doesNotReject(() => saveCredential('acme', 'sk-2'))
  assert.equal(posts.length, 1)
  assert.equal(posts[0][0], 'credential')
  assert.equal(posts[0][1].provider, 'acme')
  assert.equal(posts[0][1].key, 'sk-2')
  assert.equal(refreshed.length, 1, '失败不触发 refresh')
  assert.equal(states[2].value, 'boom', '失败提示置入本组件 err state')
})

test('client(fleet): E44-F5 占位符行显示实际生效模型(run.resolved) — policies 模板不再裸奔', () => {
  const states = []
  const useState = (v) => { const st = { value: v, set: () => {} }; states.push(st); return [st.value, st.set] }
  const mk = () => {
    const { h, els } = makeH()
    const ctx = loadFragment('cards.ops.js', {
      h, useState,
      postJson: async () => ({ ok: true }),
      Card: function Card() {}, FleetModelPicker: function FM() {}, shortModel: (m) => String(m ?? '').split('/').pop(),
      ...panelStubs(),
    })
    return { ctx, els }
  }
  const { ctx, els } = mk()
  const fleet = { roles: { deep: { primary: '<provider>/<model>', backup: '' } }, models: [], catalog: [] }
  ctx.FleetCard({ fleet, run: { resolved: { deep: 'minimax-cn/MiniMax-M3.1-Flash' } }, refresh: () => {} })
  const text = JSON.stringify(els)
  assert.ok(text.includes('MiniMax-M3.1-Flash'), '占位符行显示实际生效模型')
  assert.ok(text.includes('生效 MiniMax-M3.1-Flash'), '生效徽标在位(chip 文本=生效+短模型名)')
  // 有真实配置(policies 非占位) → 原样显示, 不画生效徽标
  const { ctx: ctx2, els: els2 } = mk()
  ctx2.FleetCard({ fleet: { roles: { deep: { primary: 'minimax-cn/MiniMax-M3.1-Flash', backup: '' } } }, run: { resolved: { deep: 'minimax-cn/MiniMax-M3.1-Flash' } }, refresh: () => {} })
  assert.equal(JSON.stringify(els2).includes('生效 MiniMax-M3.1-Flash'), false, '非占位配置不画生效徽标(title 里的"实际生效:"不撞 chip 文本)')
})

test('client(engagement): E44-F6 卡体口径明示 — 覆盖/活跃/开放信号 tooltip 锚在位', () => {
  // 源级锚(卡体组装单行模板, vm 全量驱动成本高): 三条口径 tip 文案逐字在源
  const engSrc = fs.readFileSync(path.join(FRAG_DIR, 'cards.engagement.js'), 'utf8')
  assert.ok(engSrc.includes('coverage_votes≥2 或 exhausted 计为 covered'), '覆盖口径 title')
  assert.ok(engSrc.includes('candidate+triaged'), '活跃 findings 口径 title')
  assert.ok(engSrc.includes('两种口径'), '双口径区分说明')
})

// ══════════ T3-3-1 可视化组件探针: view.viz.js 片段 vm 驱动 — 数据进 vnode 出(纯函数护栏) ══════════

/** view.viz.js 片段加载桩: h 记录器 + 工厂作用域依赖(Card/Style/panel/hooks/localStorage)。 */
function loadVizFragment() {
  const { h, els } = makeH()
  const ctx = loadFragment('view.viz.js', {
    h,
    panel: { muted: () => ({ style: {} }), chip: (e) => ({ style: e ?? {} }), chipTone: (tone, e) => ({ style: { background: `var(--d2d-${tone}-bg)`, border: `1px solid var(--d2d-${tone}-line)`, color: `var(--d2d-${tone})`, ...(e ?? {}) } }), btn: (e) => ({ style: e ?? {} }), input: (e) => ({ style: e ?? {} }), mono: { style: {} }, root: { className: 'd2d-panel' }, dot: () => ({ style: {} }) },
    Card: (p, ...children) => h('card', { title: p?.title, extra: p?.extra, icon: p?.icon }, ...(children ?? [])),
    Style: () => h('style'),
    useState: (v) => [v, () => {}],
    useEffect: () => {},
    useCallback: (f) => f,
    localStorage: { getItem: () => null, setItem: () => {} },
    EChart: () => ({ type: 'div', props: {} }), // B13: echarts 组件桩(canvas 挂载在真浏览器)
  })
  return { ctx, els }
}
const mkNodes = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, type: 'asset-perimeter', weight: 1, ts: '2026-10-01', host: 'a.com' }))

test('client(viz): StarMapChart 渲染护栏 — E44 双层图: 500 节点输入 series data ≤200 + 截断提示', () => {
  const { ctx, els } = loadVizFragment()
  const el = ctx.StarMapChart({ starmap: { nodes: mkNodes(500), edges: [], total: 500, truncated: true, candidates: [] } })
  assert.equal(el.type, 'div')
  const echartVnode = els.find((e) => e.type === ctx.EChart)
  assert.ok(echartVnode, 'EChart 组件 vnode 在位(echarts 重绘)')
  const graphData = echartVnode?.props?.option?.series?.[0]?.data ?? []
  assert.ok(graphData.length <= 200 && graphData.length > 0, `graph 节点渲染上限(${graphData.length})`)
  assert.ok(JSON.stringify(els).includes('已截断'), '超限截断提示')
})

test('client(viz): StarMapChart E44 双层图 — 端点/聚合/信号三类节点 label+富 tooltip+点击 onPick 透传', () => {
  const { ctx, els } = loadVizFragment()
  const picks = []
  const starmap = {
    nodes: [
      { kind: 'endpoint', id: 'ep1', url: 'http://a.com/login', label: 'a.com/login', host: 'a.com', tech: 'spring', chain: 'auth', votes: 3, exhausted: false },
      { kind: 'signal', id: 's-xyz', type: 'sqli', weight: 3.5, tries: 2, ts: 't1', host: 'a.com', evHead: 'union select 命中' },
      { kind: 'group', id: 'grp-recon', type: 'recon', count: 7, sample: { id: 's-low' } },
    ],
    edges: [{ a: 's-xyz', b: 'ep1', kind: 'at' }, { a: 'ep1', b: 'grp-recon', kind: 'at' }],
    total: 9, epTotal: 1, folded: 8, candidates: [],
  }
  ctx.StarMapChart({ starmap, onPick: (n) => picks.push(n) })
  const vnode = els.find((e) => e.type === ctx.EChart)
  const data = vnode?.props?.option?.series?.[0]?.data ?? []
  assert.equal(data.length, 3, '三类节点全渲染')
  assert.ok(data.every((d) => d.label?.show === true), '全部节点带 label(E44: 告别匿名彩点)')
  const ep = data.find((d) => d.id === 'ep1')
  assert.equal(ep.label.formatter, 'a.com/login', '端点 label=短标签')
  assert.ok(String(ep.tooltip.formatter).includes('覆盖票'), '端点富 tooltip(口径可读)')
  const sig = data.find((d) => d.id === 's-xyz')
  assert.ok(String(sig.tooltip.formatter).includes('union select'), '信号 tooltip 带 evidence 头')
  // 点击透传: click 事件 → node dataType → onPick(完整 payload)
  const onEvents = vnode?.props?.onEvents
  assert.equal(typeof onEvents?.click, 'function', 'click 事件在位')
  onEvents.click({ dataType: 'node', data: { __pick: starmap.nodes[0] } })
  assert.deepEqual(picks[0].kind, 'endpoint', '点击端点 → onPick(payload)')
  onEvents.click({ dataType: 'edge', data: {} })
  assert.equal(picks.length, 1, '边点击不触发')
  const text = JSON.stringify(els)
  for (const frag of ['端点', '高权重信号', '低权重聚合', '意图链边', '折叠 8']) assert.ok(text.includes(frag), `图例/统计含「${frag}」`)
})
test('client(viz): StarMapChart 空态与候选连线 chip', () => {
  const { ctx, els } = loadVizFragment()
  ctx.StarMapChart({ starmap: { nodes: [], edges: [], total: 0, truncated: false, candidates: [] } })
  assert.ok(JSON.stringify(els).includes('星图空'), '空态文案')
  const { ctx: ctx2, els: els2 } = loadVizFragment()
  ctx2.StarMapChart({ starmap: { nodes: mkNodes(2), edges: [], total: 2, truncated: false, candidates: [{ a: 's0', aType: 't1', b: 's1', bType: 't2', host: 'h' }] } })
  assert.ok(JSON.stringify(els2).includes('t1~t2@h'), '候选连线提示 chip')
})
test('client(viz): CoverageHeat — B13 echarts heatmap: 21 格全量进 option(零格也渲染)', () => {
  const { ctx, els } = loadVizFragment()
  const coverage = {
    surfaces: ['request', 'response', 'js', 'business', 'flow', 'apk', 'mini'],
    boundaries: ['outer', 'inner', 'cross'],
    cells: Array.from({ length: 21 }, (_, i) => ({ su: ['request', 'response', 'js', 'business', 'flow', 'apk', 'mini'][Math.floor(i / 3)], bo: ['outer', 'inner', 'cross'][i % 3], n: i })),
    total: 210,
  }
  ctx.CoverageHeat({ coverage })
  const echartVnode = els.find((e) => e.type === ctx.EChart)
  const heatData = echartVnode?.props?.option?.series?.[0]?.data ?? []
  assert.equal(heatData.length, 21, '21 格全量进 heatmap data(含零格)')
  assert.ok(heatData.every((d) => Array.isArray(d) && d.length === 3), 'heatmap data 形态 [bo, su, n]')
})
test('client(viz): HypLaneSwim — 生命周期五列 + 时间窗 chips(localStorage 记忆)', () => {
  const { ctx, els } = loadVizFragment()
  ctx.HypLaneSwim({ hypotheses: { byStatus: { open: 2, claimed: 1, confirmed: 0, refuted: 0, suspected: 0 }, items: [{ id: 'h1', text: '假设甲', strategy: 's', status: 'open', ts: 't' }], windowDays: 14 } })
  const blob = JSON.stringify(els)
  for (const label of ['Open', 'Claimed', 'Confirmed', 'Refuted', 'Suspected']) assert.ok(blob.includes(label), `泳道列 ${label}`)
  assert.ok(blob.includes('3d') && blob.includes('30d'), '时间窗 chips(3/7/14/30)')
})
test('client(viz): CapabilityCard — 形态计数 chips + 导出清单 + degraded 展示', () => {
  const { ctx, els } = loadVizFragment()
  ctx.CapabilityCard({ capability: { manifestValid: true, manifest: { generated: 'g', exports: [{ form: 'tool', id: 'browser_form_fuzzer', status: 'live', impl: 'a.mjs', note: '表单模糊' }] }, baselines: { version: 'v1', keys: 62, tools: ['p2p_status'] }, degraded: ['baselines: x'] } })
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('live 1'), 'live 计数')
  assert.ok(blob.includes('基线 62 键'), '基线键数')
  assert.ok(blob.includes('browser_form_fuzzer'), '导出清单')
  assert.ok(blob.includes('降级: baselines: x'), 'degraded 记因展示')
})
test('client(viz): VizView 容器 — visible 驱动 useViz, 数据未达时五卡全渲染不可用态(单卡降级不炸 tab)', () => {
  const { ctx, els } = loadVizFragment()
  ctx.VizView({ visible: true })
  const cards = els.filter((e) => e.type === ctx.Card)
  assert.equal(cards.length, 4, 'card() 直渲染四卡(热力/泳道/星图/能力)')
  assert.ok(els.some((e) => e.type === ctx.SankeyCard), '桑基卡 vnode 在位(makeH 不展开子组件) — T3-3-2 桑基入 viz tab')
  const blob = JSON.stringify(els)
  for (const t of ['覆盖热力', '假设泳道', '信号星图', '能力看板']) assert.ok(blob.includes(t), `卡标题 ${t}`)
  // makeH 不展开子组件 — 图组件 vnode 在位且收到 undefined 数据(路由失败单卡降级, 各图组件自渲染不可用态)
  const comps = els.filter((e) => [ctx.CoverageHeat, ctx.HypLaneSwim, ctx.StarMapChart, ctx.CapabilityCard].includes(e.type))
  assert.equal(comps.length, 4, '四图组件 vnode 在位')
  for (const c of comps) {
    const p = Object.values(c.props ?? {})[0]
    assert.equal(p, undefined, `${c.type.name} 数据 undefined(降级态)`)
  }
  const sk = els.find((e) => e.type === ctx.SankeyCard)
  assert.equal(sk.props.flows, undefined, '桑基卡降级态(flows undefined — transition-flows 路由失败单卡降级)')
})

// ══════════ T3-3-2 收官批: 桑基纯函数护栏 + 五新 tab 片段探针 + 禁区 grep ══════════

/** view.viz.js 探针(与 loadVizFragment 同桩, 便于取 SankeyCard 的家族 chips)。 */
function loadNewFragment(frag, extra = {}) {
  const { h, els } = makeH()
  const ctx = loadFragment(frag, {
    h,
    panel: { muted: () => ({ style: {} }), chip: (e) => ({ style: e ?? {} }), btn: (e) => ({ style: e ?? {} }), input: (e) => ({ style: e ?? {} }), mono: { style: {} }, root: { className: 'd2d-panel' }, dot: () => ({ style: {} }),
      // B10: chipTone 桩(五态对色对齐真源形态——探针断言 kind badge 消费)
      chipTone: (tone, e) => ({ style: { background: `var(--d2d-${tone}-bg)`, border: `1px solid var(--d2d-${tone}-line)`, color: `var(--d2d-${tone})`, ...(e ?? {}) } }) },
    Card: (p, ...children) => h('card', { title: p?.title, extra: p?.extra, icon: p?.icon }, ...(children ?? [])),
    DetailSheet: function DS() {}, // B10: 抽屉桩(容器装配断言 vnode 在位)
    EChart: () => ({ type: 'div', props: {} }), // B13: echarts 组件桩(canvas 挂载在真浏览器)
    echartsApi: () => null, // B13: 懒执行桩(探针不触发真渲染)
    IconSearch: () => h('i'), IconCopy: () => h('i'), IconJson: () => h('i'), IconX: () => h('i'), IconChevron: () => h('i'), IconSave: () => h('i'), IconTrash: () => h('i'), TabIcon: () => h('i'),
    Style: () => h('style'),
    useState: (v) => [v, () => {}],
    useEffect: () => {},
    useCallback: (f) => f,
    sevColor: () => 'var(--x)', // ui.js 语义色(view.chain/view.tools 引用)
    fmtClock: () => '03:00', // ui.js 时间格式化(view.tools 行渲染)
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    // P2-3/P3 共享 helper 桩(views 渲染 SavedViewsBar/ColumnPicker/FocusStyle/roving 行属性;
    // 真实现由 ui.js 探针与跨片段集成测试覆盖, 此处只保容器壳可渲染)
    useSavedViews: () => ({ views: [], scopedViews: [], saveView: () => true, deleteView: () => false }),
    SavedViewsBar: function SVB() {},
    useColumnPrefs: (key, cols) => ({ prefs: {}, visible: cols ?? [], toggle: () => false, reset: () => {}, gridTemplate: (cols ?? []).map((c) => c.width).join(' ') }),
    ColumnPicker: function CP() {},
    FocusStyle: function FS() {},
    useRovingNav: (count, onOpen) => ({ activeIndex: 0, setActiveIndex: () => {}, rowProps: (i) => ({ tabIndex: i === 0 ? 0 : -1, 'data-d2d-nav': true, onFocus: () => {}, onKeyDown: () => {} }) }),
    handleRovingKey: () => false,
    ...extra,
  })
  return { ctx, els }
}
const mkFlows = () => ({
  links: [
    { family: 'finding', from: 'candidate', to: 'verified', count: 8 },
    { family: 'frontier', from: 'proposed', to: 'accepted', count: 3 },
  ],
  windowDays: 7, linesRead: 100, matched: 11, degraded: [],
})

test('client(sankey): SankeyChart — B13 echarts sankey: 节点/links 全量进 option + 家族过滤 + 渐变缎带', () => {
  const { ctx, els } = loadNewFragment('view.viz.js')
  ctx.SankeyChart({ flows: mkFlows(), family: 'all' })
  const echartVnode = els.find((e) => e.type === ctx.EChart)
  assert.ok(echartVnode, 'EChart 组件 vnode 在位(echarts 重绘)')
  const series = echartVnode?.props?.option?.series?.[0] ?? {}
  assert.equal(series.type, 'sankey', 'sankey 系列在位')
  assert.equal(series.data?.length, 4, '去重后节点全量(proposed/verified/accepted/confirmed+)')
  assert.equal(series.links?.length, 2, '两条迁移缎带')
  assert.equal(series.lineStyle?.color, 'gradient', '渐变缎带(源→汇)')
  assert.ok(els.some((e) => e.type === 'linearGradient') === false, '不再自绘 SVG defs(echarts 原生)')
  const { ctx: c2, els: e2 } = loadNewFragment('view.viz.js')
  c2.SankeyChart({ flows: mkFlows(), family: 'finding' })
  const s2 = e2.find((e) => e.type === c2.EChart)?.props?.option?.series?.[0]
  assert.equal(s2?.links?.length, 1, 'family=finding 只剩漏洞缎带')
  const { ctx: c3, els: e3 } = loadNewFragment('view.viz.js')
  c3.SankeyChart({ flows: mkFlows(), family: 'experience' })
  assert.ok(JSON.stringify(e3).includes('无迁移事件'), '过滤后空族 → 显式空态')
})

test('client(sankey): 空数据/降级注记 + SankeyCard 家族 chips + 侧标注(E39 降噪: 布局即图例)', () => {
  const { ctx, els } = loadNewFragment('view.viz.js')
  ctx.SankeyChart({ flows: { links: [], windowDays: 7, linesRead: 0, matched: 0, degraded: [] }, family: 'all' })
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('无迁移事件'), '空态注记')
  const { ctx: c2, els: e2 } = loadNewFragment('view.viz.js')
  c2.SankeyChart({ flows: { ...mkFlows(), degraded: ['transition-log 不可读: ENOENT'] }, family: 'all' })
  assert.ok(JSON.stringify(e2).includes('transition-log 不可读'), 'degraded 记因进 UI')
  const { ctx: c3, els: e3 } = loadNewFragment('view.viz.js')
  c3.SankeyCard({ flows: mkFlows(), errs: {} })
  const b3 = JSON.stringify(e3)
  for (const f of ['全部', '漏洞', '经验', '前沿']) assert.ok(b3.includes(f), `家族 chip ${f}`)
  const { els: e5 } = (() => { const c5 = loadNewFragment('view.viz.js'); c5.ctx.SankeyChart({ flows: mkFlows(), family: 'all' }); return c5 })()
  assert.ok(JSON.stringify(e5).includes('sankey'), 'B13 echarts sankey 系列在位(布局即图例——节点标签原生)')
  const { ctx: c4, els: e4 } = loadNewFragment('view.viz.js')
  c4.SankeyCard({ flows: mkFlows(), errs: { 'transition-flows': new Error('HTTP 503') } })
  assert.ok(JSON.stringify(e4).includes('不可用'), '路由错误单卡降级提示')
})

// ══════════ P2-2 桑基流量表 tab: view.flows.js 片段探针 ══════════

/** view.flows.js 片段探针桩: 复用 view.viz.js 的顶层常量(FLOW_FAMILIES/FLOW_FAMILY_LABEL/
 *  VIZ_WINDOWS)与 view.findings.js 的 FINDING_STATES — ORDER 语义(flows 在 viz 之后),
 *  隔离 vm 下以桩代之(真 bundle 内为同一 factory 作用域的共享声明)。 */
function loadFlowsFragment(extra = {}) {
  return loadNewFragment('view.flows.js', {
    fetchApi: async () => ({ ok: true, flows: mkFlows() }),
    FLOW_FAMILIES: ['all', 'finding', 'experience', 'frontier'],
    FLOW_FAMILY_LABEL: { all: '全部', finding: '漏洞', experience: '经验', frontier: '前沿', other: '其他' },
    VIZ_WINDOWS: [3, 7, 14, 30],
    FINDING_STATES: ['candidate', 'triaged', 'verified', 'isolated', 'reported', 'accepted', 'rejected', 'needs-scope'],
    localStorage: { getItem: () => null, setItem: () => {} },
    ...extra,
  })
}

test('client(flows): filterFlowsByFamily — 表行数 = 同窗口同家族的桑基边数(降序保序)', () => {
  const { ctx } = loadFlowsFragment()
  const links = mkFlows().links
  assert.equal(ctx.filterFlowsByFamily(links, 'all').length, 2, '全部=桑基边数')
  assert.equal(ctx.filterFlowsByFamily(links, 'finding').length, 1, '漏洞族 1 边')
  assert.equal(ctx.filterFlowsByFamily(links, 'frontier').length, 1, '前沿族 1 边')
  assert.equal(ctx.filterFlowsByFamily(links, 'experience').length, 0, '空族 0 边')
  assert.equal(ctx.filterFlowsByFamily(links, 'all')[0].count, 8, '降序: 大流量在前')
  assert.equal(ctx.filterFlowsByFamily(links, 'all').map((l) => l.from).join(','), 'candidate,proposed', '保序(与 host 聚合序一致)')
})

test('client(flows): FlowsTable — 行数=同家族边数 + 漏洞行点击透传, 前沿行不可点(不造误导过滤)', () => {
  const { ctx, els } = loadFlowsFragment()
  ctx.FlowsTable({ flows: mkFlows(), family: 'all', onRowClick: () => {} })
  assert.equal(els.filter((e) => e.type === ctx.FlowsRow).length, 2, '全部 2 行')
  const { ctx: c2, els: e2 } = loadFlowsFragment()
  c2.FlowsTable({ flows: mkFlows(), family: 'finding', onRowClick: () => {} })
  assert.equal(e2.filter((e) => e.type === c2.FlowsRow).length, 1, '漏洞族 1 行')
  assert.ok(JSON.stringify(e2).includes('共 8 次迁移'), '合计=过滤后 count 求和')
  const { ctx: c3, els: e3 } = loadFlowsFragment()
  c3.FlowsTable({ flows: mkFlows(), family: 'experience', onRowClick: () => {} })
  assert.equal(e3.filter((e) => e.type === c3.FlowsRow).length, 0, '空族 0 行')
  assert.ok(JSON.stringify(e3).includes('无迁移事件'), '空族显式空态')
  // 行直驱: 漏洞行可点 → onPick(link); 前沿行(to=accepted 与 finding 态重名)不可点
  const picked = []
  const { ctx: c4, els: e4 } = loadFlowsFragment()
  c4.FlowsRow({ link: mkFlows().links[0], onPick: (l) => picked.push(l) })
  const row = e4.find((e) => e.props.className === 'd2d-tablerow')
  assert.ok(row, '漏洞行带 d2d-tablerow hover 类')
  row.props.onClick()
  assert.equal(picked.length, 1, '漏洞行点击透传 link')
  assert.equal(picked[0].to, 'verified')
  const { ctx: c5, els: e5 } = loadFlowsFragment()
  c5.FlowsRow({ link: mkFlows().links[1], onPick: () => picked.push('bad') })
  assert.equal(e5.filter((e) => e.props.className === 'd2d-tablerow').length, 0, '前沿行无 hover 类')
  assert.equal(e5.find((e) => e.type === 'div')?.props?.onClick, undefined, '前沿行无 onClick')
  assert.equal(picked.length, 1, '前沿行点不到 onPick')
})

test('client(flows): FlowsView — 家族切换不重取(同窗口一次取数) + 时间窗 chips + 降级注记 + 行点击跨页', async () => {
  // 有状态 hook 探针(xring 表单同款): 家族 set 后重渲染可见; useEffect 仅挂载跑一次(真 React deps=[visible,days] 不变不重跑)
  const hookStore = new Map()
  let hookIdx = 0
  const statefulUseState = (init) => {
    const k = hookIdx++
    if (!hookStore.has(k)) hookStore.set(k, typeof init === 'function' ? init() : init)
    return [hookStore.get(k), (v) => hookStore.set(k, typeof v === 'function' ? v(hookStore.get(k)) : v)]
  }
  const fetchCalls = []
  const degradedFlows = { ...mkFlows(), degraded: ['transition-log 不可读: ENOENT'] }
  let mounted = false
  const cleanups = []
  const { h, els } = makeH()
  const ctx = loadFragment('view.flows.js', {
    h,
    panel: { muted: () => ({ style: {} }), chip: (e) => ({ style: e ?? {} }), btn: (e) => ({ style: e ?? {} }), input: (e) => ({ style: e ?? {} }), mono: { style: {} }, root: { className: 'd2d-panel' }, dot: () => ({ style: {} }) },
    Card: (p, ...children) => h('card', { title: p?.title, extra: p?.extra, icon: p?.icon }, ...(children ?? [])),
    Style: () => h('style'),
    useState: statefulUseState,
    useEffect: (fn) => { if (!mounted) { mounted = true; const c = fn(); if (typeof c === 'function') cleanups.push(c) } },
    useCallback: (f) => f,
    AbortController, setTimeout, clearTimeout, // vm 沙箱无 Node 全局 — 真实现用宿主同名全局, 探针显式注入
    fetchApi: async (m) => { fetchCalls.push(m); return { ok: true, flows: degradedFlows } },
    FLOW_FAMILIES: ['all', 'finding', 'experience', 'frontier'],
    FLOW_FAMILY_LABEL: { all: '全部', finding: '漏洞', experience: '经验', frontier: '前沿', other: '其他' },
    VIZ_WINDOWS: [3, 7, 14, 30],
    FINDING_STATES: ['candidate', 'triaged', 'verified', 'isolated', 'reported', 'accepted', 'rejected', 'needs-scope'],
    localStorage: { getItem: () => null, setItem: () => {} },
  })
  const nav = []
  const render = () => { hookIdx = 0; els.length = 0; ctx.FlowsView({ visible: true, navigate: (...a) => nav.push(a) }) }
  try {
    render()
    await new Promise((r) => setTimeout(r, 0))
    render()
    assert.equal(fetchCalls.length, 1, '挂载取数恰一次')
    assert.equal(fetchCalls[0], 'transition-flows?days=14', '取数走现成 transition-flows 路由(缺省 14 天窗)')
    const table = els.find((e) => e.type === ctx.FlowsTable)
    assert.ok(table, 'FlowsTable vnode 在位')
    assert.equal(table.props.family, 'all', '初值全部族')
    assert.equal(table.props.flows, degradedFlows, '取数落地进表(有状态 hook)')
    let blob = JSON.stringify(els)
    assert.ok(blob.includes('流量表'), '卡标题在位')
    assert.ok(blob.includes('3d') && blob.includes('30d'), '时间窗 chips(3/7/14/30)')
    for (const f of ['全部', '漏洞', '经验', '前沿']) assert.ok(blob.includes(f), `家族 chip ${f}`)
    assert.ok(blob.includes('transition-log 不可读'), 'degraded 记因进 UI')
    // 切家族 → 重渲染后取数仍 1 次, 表 family 已切(行数断言见 FlowsTable 直驱)
    const expChip = els.filter((e) => e.type === 'button').find((b) => JSON.stringify(b).includes('经验'))
    assert.ok(expChip, '经验 chip 在位')
    expChip.props.onClick()
    render()
    assert.equal(fetchCalls.length, 1, '家族切换不重取(同窗口一次取数, 过滤在 client 侧)')
    assert.equal(els.find((e) => e.type === ctx.FlowsTable).props.family, 'experience', '表 family 已切经验')
    // 行点击接线: 漏洞行 → navigate('findings', {state: to}); 前沿行 → 不导航
    const onRowClick = els.find((e) => e.type === ctx.FlowsTable).props.onRowClick
    onRowClick(mkFlows().links[0])
    assert.equal(JSON.stringify(nav), JSON.stringify([['findings', { state: 'verified' }]]), '漏洞行点击跨页过滤 findings state=verified(vm 跨 realm 用 JSON 比对)')
    onRowClick(mkFlows().links[1])
    assert.equal(nav.length, 1, '前沿行点击不导航(不造误导过滤)')
  } finally {
    cleanups.forEach((c) => c()) // 停轮询链, 不留 5s 定时器挂住测试进程
  }
})

test('client(flows): 主面板 MAIN_TABS — 流量表在系统组 audit 旁(与 audit 同源 transition-log 数据), 三组分组不变', () => {
  const src = fs.readFileSync(path.join(FRAG_DIR, 'view.main.js'), 'utf8')
  assert.ok(src.includes("{ id: 'flows', label: '流量表', comp: FlowsView, icon: 'chart', group: 'system' }"), 'MAIN_TABS 流量表项(系统组)')
  assert.ok(src.indexOf("id: 'flows'") > src.indexOf("id: 'audit'") && src.indexOf("id: 'flows'") < src.indexOf("id: 'config'"), '落点=audit 旁(config 之前)')
  const groups = [...src.matchAll(/group: '(\w+)'/g)].map((m) => m[1])
  assert.deepEqual([...new Set(groups)].sort(), ['ops', 'system', 'triage'], '导航分组保持现有三组(不改四组)')
})

const mkChain = () => ({
  tasks: [{ id: 'task-1', kind: 'probe', status: 'claimed', link_id: 'sig-1', claimed_by: 'w1', created_at: 't' }],
  workers: [{ worker_id: 'w1', ring: 'deep', chain: '', status: 'running' }],
  signals: [{ id: 'sig-1', type: 'asset-perimeter', weight: 1, ts: '', host: 'a.com' }],
  endpoints: [{ id: 'ep-1', url: 'https://a.com/x', method: 'GET' }],
  findings: [{ id: 'fnd-1', title: 'XSS in search', severity: 'high', state: 'verified' }],
  edges: { derived: [{ a: 'sig-1', b: 'sig-0' }], at: [{ a: 'sig-1', b: 'ep-1' }], confirms: [{ a: 'fnd-1', b: 'sig-1' }], suggests: [] },
  caps: { tasks: 50, findings: 100, endpoints: 200, edges: 300 },
})

test('client(chain): ChainChart 三列节点+边两端在列内才画 + 未画族条件披露(E39 降噪)', () => {
  const { ctx, els } = loadNewFragment('view.chain.js')
  ctx.ChainChart({ chain: { ...mkChain(), edges: { ...mkChain().edges, suggests: [{ a: 'sig-1', b: 'ep-1' }] } } })
  assert.ok(els.some((e) => e.type === 'svg'), '自绘 SVG 在位')
  assert.equal(els.filter((e) => e.type === 'path').length, 2, 'AT+CONFIRMS 各一条; DERIVED_FROM 末端 sig-0 不在列内被滤')
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('SUGGESTS 1'), '未画族非零才披露')
  const { ctx: c0, els: e0 } = loadNewFragment('view.chain.js')
  c0.ChainChart({ chain: mkChain() })
  assert.ok(!JSON.stringify(e0).includes('SUGGESTS'), 'suggests=0 不渲染计数(零噪音)')
  const { ctx: c2, els: e2 } = loadNewFragment('view.chain.js')
  c2.ChainChart({ chain: null })
  assert.ok(JSON.stringify(e2).includes('不可用'), '数据不可用态')
})

test('client(chain): ChainTaskBoard 状态/kind/认领人 + 空态; ChainView 双卡装配(vnode 在位口径)', () => {
  const { ctx, els } = loadNewFragment('view.chain.js')
  ctx.ChainTaskBoard({ chain: mkChain() })
  let blob = JSON.stringify(els)
  assert.ok(blob.includes('任务看板') && blob.includes('进行中') && blob.includes('sig-1'), '任务行渲染(link_id 锚点)')
  const { ctx: c2, els: e2 } = loadNewFragment('view.chain.js')
  c2.ChainTaskBoard({ chain: { tasks: [] } })
  assert.ok(JSON.stringify(e2).includes('无任务记录'), '空态')
  const { ctx: c3, els: e3 } = loadNewFragment('view.chain.js', { fetchApi: async () => ({ ok: true, eng: 'eng-a', chain: mkChain() }) })
  c3.ChainView({ visible: true })
  blob = JSON.stringify(e3)
  assert.ok(blob.includes('探索链路'), '链路卡直渲染(Card 在 ChainView 体内)')
  const comps = e3.filter((e) => [c3.ChainChart, c3.ChainTaskBoard].includes(e.type))
  assert.equal(comps.length, 2, '图+看板组件 vnode 在位(makeH 不展开子组件; 须用同源上下文函数比对)')
})

test('client(chain P2-1): chainNodeDetail 只取 chain payload 字段 — 节点属性+关联边+关联任务; 未命中 null', () => {
  const { ctx } = loadNewFragment('view.chain.js')
  const d = ctx.chainNodeDetail(mkChain(), { kind: 's', id: 'sig-1' })
  assert.equal(d.title, '信号 sig-1', '信号标题')
  assert.equal(d.rows.map(([k]) => k).join(','), 'id,type,host,weight,ts', '信号行只取 payload 字段')
  assert.ok(d.rows.some(([k, v]) => k === 'host' && v === 'a.com'), 'host 在位')
  assert.ok(d.edges.includes('AT sig-1 → ep-1'), '关联边 AT')
  assert.ok(d.edges.includes('CONFIRMS fnd-1 → sig-1'), '关联边 CONFIRMS')
  assert.equal(d.tasks.length, 1, 'link_id=sig-1 的任务关联')
  assert.equal(d.tasks[0].id, 'task-1', '关联任务 id')
  const w = ctx.chainNodeDetail(mkChain(), { kind: 'w', id: 'w1' })
  assert.ok(w.rows.some(([k, v]) => k === 'status' && v === 'running'), '工作环 status')
  assert.equal(w.tasks.length, 1, 'claimed_by=w1 的任务关联')
  const f = ctx.chainNodeDetail(mkChain(), { kind: 'f', id: 'fnd-1' })
  assert.ok(f.rows.some(([k, v]) => k === 'severity' && v === 'high'), '漏洞 severity/state')
  assert.equal(ctx.chainNodeDetail(mkChain(), { kind: 's', id: 'sig-missing' }), null, '不在链内 → null')
  assert.equal(ctx.chainNodeDetail(null, { kind: 's', id: 'sig-1' }), null, '无 chain → null')
})

test('client(chain P2-1): ChainChart 节点键盘可达+点击选中; 选中描边加粗', () => {
  const { ctx, els } = loadNewFragment('view.chain.js')
  let picked = null
  ctx.ChainChart({ chain: mkChain(), selected: null, onSelect: (s) => { picked = s } })
  const nodes = els.filter((e) => e.type === 'g' && e.props.role === 'button')
  assert.equal(nodes.length, 4, '四节点均可达(worker+信号+端点+漏洞)')
  assert.ok(nodes.every((n) => n.props.tabIndex === 0 && typeof n.props.onKeyDown === 'function'), 'tabIndex+键盘回调')
  nodes.find((n) => String(n.props['aria-label'] ?? '').startsWith('信号')).props.onClick()
  assert.equal(JSON.stringify(picked), JSON.stringify({ kind: 's', id: 'sig-1' }), '点击信号节点选中')
  const { ctx: c2, els: e2 } = loadNewFragment('view.chain.js')
  c2.ChainChart({ chain: mkChain(), selected: { kind: 's', id: 'sig-1' }, onSelect: () => {} })
  assert.equal(e2.filter((e) => e.type === 'rect' && e.props.strokeWidth === '2').length, 1, '仅选中节点描边加粗')
  const { ctx: c3, els: e3 } = loadNewFragment('view.chain.js')
  c3.ChainChart({ chain: mkChain() })
  assert.equal(e3.filter((e) => e.type === 'g' && e.props.role === 'button').length, 0, '无 onSelect 时节点不可点(旧调用方零回归)')
})

test('client(chain P2-1): ChainDetailCard 未选提示/详情渲染/任务行跳看板回调', () => {
  const { ctx, els } = loadNewFragment('view.chain.js')
  ctx.ChainDetailCard({ chain: mkChain(), sel: null, onClear: () => {}, onJumpTask: () => {} })
  assert.ok(JSON.stringify(els).includes('点击链路图中的节点查看详情'), '未选提示')
  const { ctx: c2, els: e2 } = loadNewFragment('view.chain.js')
  let jumped = null
  c2.ChainDetailCard({ chain: mkChain(), sel: { kind: 's', id: 'sig-1' }, onClear: () => {}, onJumpTask: (id) => { jumped = id } })
  const b2 = JSON.stringify(e2)
  assert.ok(b2.includes('节点详情') && b2.includes('信号 sig-1') && b2.includes('a.com'), '详情卡标题+属性')
  assert.ok(b2.includes('AT sig-1 → ep-1') && b2.includes('DERIVED_FROM sig-1 → sig-0') && b2.includes('关联边 3'), '关联边')
  assert.ok(b2.includes('关联任务 1') && b2.includes('task-1 → sig-1'), '关联任务行')
  const taskBtn = e2.filter((e) => e.type === 'button').find((b) => JSON.stringify(b).includes('task-1'))
  assert.ok(taskBtn, '任务行是按钮')
  taskBtn.props.onClick()
  assert.equal(jumped, 'task-1', '点击任务行 → 跳 Task 看板回调')
  const { ctx: c3, els: e3 } = loadNewFragment('view.chain.js')
  c3.ChainDetailCard({ chain: mkChain(), sel: { kind: 's', id: 'sig-gone' }, onClear: () => {}, onJumpTask: () => {} })
  assert.ok(JSON.stringify(e3).includes('已不在当前链路内'), '过期选中诚实空态')
})

const mkTrans = (nodeId, from, to, ts = '2026-11-22T08:00:00Z') => ({
  ts, source: 'transition', kind: 'transition',
  detail: { node_id: nodeId, from_status: from, to_status: to, actor: 'host', reason: '复核通过' },
})

test('client(chain P2-1): 时间线按链路节点 id 过滤 + 与 audit 同字段 + 分组默认只展开失败/待人工', () => {
  const { ctx } = loadNewFragment('view.chain.js')
  const evs = [mkTrans('fnd-1', 'candidate', 'verified'), mkTrans('exp-9', 'a', 'b'), mkTrans('sig-1', 'candidate', 'verified', '2026-11-22T09:00:00Z')]
  const kept = ctx.chainTimelineEvents(mkChain(), evs)
  assert.equal(kept.length, 2, '链外 exp-9 被滤; 链内 fnd-1/sig-1 保留')
  assert.equal(kept[0], evs[0], '事件原样透传(与 audit tab 同字段, 不改写)')
  assert.equal(ctx.groupChainTimeline(kept).map((g) => g.nodeId).join(','), 'fnd-1,sig-1', '按节点分组, 降序先见在前')
  assert.equal(ctx.chainTimelineEvents(mkChain(), []).length, 0, '无事件 → 空数组')
  assert.equal(ctx.chainTimelineEvents(null, evs).length, 0, '无 chain → 空数组(不造数据)')
  // 默认展开: rejected 漏洞组展开、verified 组折叠
  const chainAtt = { ...mkChain(), findings: [{ id: 'fnd-9', title: 'T', severity: 'high', state: 'rejected' }] }
  const evs2 = [mkTrans('fnd-9', 'triaged', 'rejected'), mkTrans('fnd-1', 'candidate', 'verified')]
  const { ctx: c2, els: e2 } = loadNewFragment('view.chain.js')
  c2.ChainTimeline({ chain: { ...chainAtt, findings: [...chainAtt.findings, { id: 'fnd-1', title: 'X', severity: 'high', state: 'verified' }] }, events: evs2, fetched: 2, err: null, degraded: [] })
  const b2 = JSON.stringify(e2)
  assert.ok(b2.includes('triaged → verified') === false && b2.includes('triaged → rejected'), 'rejected 组默认展开、verified 组折叠')
  assert.ok(b2.includes('fnd-9') && b2.includes('rejected'), '组头节点 id+态 chip')
})

test('client(chain P2-1): 时间线空态诚实文案(O-4) + 拉取失败 fail-soft + Task 看板高亮定位', () => {
  const { ctx, els } = loadNewFragment('view.chain.js')
  ctx.ChainTimeline({ chain: mkChain(), events: [], fetched: 12, err: null, degraded: [] })
  const b = JSON.stringify(els)
  assert.ok(b.includes('当前链路内无转态事件') && b.includes('O-4'), '过滤后空态: 近似过滤诚实说明, 不造数据')
  assert.ok(b.includes('0/12'), '计数头: 链内 0 / 窗口 12')
  const { ctx: c2, els: e2 } = loadNewFragment('view.chain.js')
  c2.ChainTimeline({ chain: mkChain(), events: [], fetched: 0, err: null, degraded: [] })
  assert.ok(JSON.stringify(e2).includes('窗口内无转态事件'), '窗口本身为空的空态')
  const { ctx: c3, els: e3 } = loadNewFragment('view.chain.js')
  c3.ChainTimeline({ chain: mkChain(), events: [], fetched: 0, err: new Error('HTTP 503'), degraded: [] })
  assert.ok(JSON.stringify(e3).includes('时间线拉取失败'), '审计源失败只降级时间线, 不遮链路图')
  const { ctx: c4, els: e4 } = loadNewFragment('view.chain.js')
  c4.ChainTaskBoard({ chain: mkChain(), highlightTaskId: 'task-1' })
  assert.ok(JSON.stringify(e4).includes('已定位'), '详情卡跳入的任务行高亮')
  const { ctx: c5, els: e5 } = loadNewFragment('view.chain.js')
  c5.ChainTaskBoard({ chain: mkChain(), highlightTaskId: null })
  assert.ok(!JSON.stringify(e5).includes('已定位'), '无跳入时不高亮')
})

test('client(chain P2-1): ChainView 装配左图右详情+时间线+看板', () => {
  const { ctx, els } = loadNewFragment('view.chain.js', { fetchApi: async (m) => (String(m).startsWith('audit') ? { ok: true, audit: { events: [mkTrans('fnd-1', 'candidate', 'verified')], total: 1, kinds: ['transition'], degraded: [] } } : { ok: true, eng: 'eng-a', chain: mkChain() }) })
  ctx.ChainView({ visible: true })
  const comps = els.filter((e) => [ctx.ChainChart, ctx.ChainDetailCard, ctx.ChainTimeline, ctx.ChainTaskBoard].includes(e.type))
  assert.equal(comps.length, 4, '图+详情+时间线+看板四组件 vnode 在位')
})

test('client(approval): ApprovalTicket 通过/驳回按钮回调携带 (id, decision); ApprovalView 空队列与模式 chip', () => {
  const { ctx, els } = loadNewFragment('view.approval.js')
  let decided = null
  ctx.ApprovalTicket({
    t: { id: 'tid-1', tier: 'high', command: 'bash -c curl evil', context: { eng: 'eng-a', gate_summary: 'tier:high', proposer_reason: '需要出网' }, proposer: 'w1', created_at: '2026-10-01T09:00:00Z', expiry_at: '2026-10-01T09:15:00Z' },
    onDecide: (id, d) => { decided = [id, d] },
    busyId: '',
  })
  const btns = els.filter((e) => e.type === 'button')
  assert.equal(btns.length, 2, '通过+驳回')
  btns[0].props.onClick()
  assert.deepEqual(decided, ['tid-1', 'approved'])
  btns[1].props.onClick()
  assert.deepEqual(decided, ['tid-1', 'rejected'])
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('高危') && blob.includes('tier:high'), 'tier chip+门摘要在位')
  const { ctx: c2, els: e2 } = loadNewFragment('view.approval.js', { fetchApi: async () => ({ ok: true, mode: 'queue', count: 0, approvals: [] }) })
  c2.ApprovalView({ visible: true })
  const b2 = JSON.stringify(e2)
  assert.ok(b2.includes('审批队列') && b2.includes('队列为空'), '空队列态(探针 useState 不承接异步取数 — 数据路径由 host 测试覆盖; 模式 chip 数据路径由 host 侧覆盖)')
})

test('client(tools/audit): ToolEventRow/AuditRow 直驱 + 容器壳降级态', () => {
  const { ctx, els } = loadNewFragment('view.tools.js')
  ctx.ToolEventRow({ e: { ts: '2026-10-02T03:00:00Z', kind: 'tool-gate-deny', worker: 'w1', ring: 'deep', role: '', model: '', code: null, quota: '', reason: 'scope 外', tool: 'web_fetch', command: '', extra: '' } })
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('tool-gate-deny') && blob.includes('scope 外') && blob.includes('web_fetch'), '事件行 kind+reason+tool')
  const { ctx: c2, els: e2 } = loadNewFragment('view.tools.js')
  c2.ToolsView({ visible: true })
  const b2 = JSON.stringify(e2)
  assert.ok(b2.includes('工具调用') && b2.includes('工具量榜'), '双卡标题')
  assert.ok(b2.includes('无事件') && b2.includes('暂无数据'), '取数未达空态(探针 useState 不承接异步)')
  const { ctx: c3, els: e3 } = loadNewFragment('view.audit.js')
  c3.AuditRow({ e: { ts: '2026-10-02T03:00:00Z', source: 'transition', kind: 'transition', detail: { node_id: 'f-1', from_status: 'candidate', to_status: 'verified', actor: 'host', reason: 'r' } } })
  c3.AuditRow({ e: { ts: '2026-10-02T02:00:00Z', source: 'audit', kind: 'transition-illegal', detail: { id: 'f-9' } } })
  const b3 = JSON.stringify(e3)
  assert.ok(b3.includes('candidate → verified'), 'transition 源语义化摘要')
  assert.ok(b3.includes('transition-illegal'), 'audit 源 kind')
  const { ctx: c4, els: e4 } = loadNewFragment('view.audit.js')
  c4.AuditView({ visible: true })
  const b4 = JSON.stringify(e4)
  assert.ok(b4.includes('审计') && b4.includes('无审计事件'), '容器壳+空态')
})

test('client(config): ConfigView 只读总览(探针降级态) + 写面卡集中装配(vnode 在位)', () => {
  const { ctx, els } = loadNewFragment('view.config.js', {
    useSnapshot: () => ({ snap: { approvals: { mode: 'off', pending: 0 }, fleet: { roles: {} }, run: {}, denylist: { domains: [], cidr_prefix: [] } }, err: null, now: 0, refresh: () => {} }),
    FailClosedBanner: function F() {}, Skeleton: function S() {},
    DenylistCard: function D() {}, CapsCard: function C() {}, FleetCard: function FL() {},
  })
  ctx.ConfigView({ visible: true })
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('总览'), '只读总览卡')
  assert.ok(blob.includes('未配置'), 'configx 取数未达 → 未配置降级态(探针 useState 不承接异步)')
  assert.ok(blob.includes('暂停 0'), '暂停清单空态')
  assert.ok(blob.includes('off'), '模式 chip(来自 useSnapshot 桩)')
  const comps = els.filter((e) => [ctx.DenylistCard, ctx.CapsCard, ctx.FleetCard].includes(e.type))
  assert.equal(comps.length, 3, '三个既有写面卡集中(复用不重写, vnode 在位)')
})

test('client(xring): XRingView 投影 — 当前 run/预算/工件/事件尾窗 + 启动表单(E46-XR 新契约: 启动唯一写面)', async () => {
  // E46-XR 新契约(用户拍板 2026-11-18 打破 M6 只读): 写面仅 postJson('xring-start')(启动);
  // 停止仍 CLI。源码级: postJson 调用恰一次且目标为 xring-start; 停止 CLI 文案在位。
  const src = fs.readFileSync(path.join(FRAG_DIR, 'view.xring.js'), 'utf8')
  const postCalls = src.match(/await postJson\('([^']+)'/g) ?? []
  assert.deepEqual(postCalls, ["await postJson('xring-start'"], '写面恰一处且目标=xring-start(注释行不计)')
  assert.match(src, /cli\.mjs stop/, 'CLI 停止文案在位')
  // 空/缺记录面 → 启动表单 + 空态文案; 表单默认值跟随选中 engagement
  const posts = []
  const { ctx, els } = loadNewFragment('view.xring.js', {
    useSnapshot: () => ({ snap: { engagement: { name: 'eng-x', target: 'http://t.com', scope: 't.com' }, xring: { available: false, base: '/d2d/xring', activeCount: 0, runs: [], degraded: [] } }, err: null, refresh: () => {} }),
    FailClosedBanner: function F() {}, Skeleton: function S() {},
    postJson: async (ep, body) => { posts.push([ep, body]); return { ok: true, note: '已拉起 X-Ring 编排' } },
  })
  ctx.XRingView({ visible: true })
  let blob = JSON.stringify(els)
  assert.ok(blob.includes('无 run 记录'), '空态文案在位')
  assert.ok(blob.includes('X-Ring'), '卡题在位')
  assert.ok(blob.includes('手动启动旁路探索'), '空态带启动入口(E46-XR)')
  // 表单直驱(makeH 不展开子组件 — XRingRunRow 同款口径); 有状态 hook(msg 落地可见)。
  // 桩 hook 计数器每帧复位(真 React 每帧重置 hook 序——跨渲染不复位会让第二帧拿全 null)。
  const hookStore = new Map()
  const hookState = { idx: 0 }
  const statefulUseState = (init) => {
    const k = hookState.idx++
    if (!hookStore.has(k)) hookStore.set(k, init)
    return [hookStore.get(k), (v) => hookStore.set(k, v)]
  }
  const renderForm = () => { hookState.idx = 0; sctx.XRingStartForm({ snap: { engagement: { name: 'eng-x', target: 'http://t.com', scope: 't.com' } }, refresh: () => {} }) }
  const { h: h2, els: sels } = makeH()
  const sctx = loadFragment('view.xring.js', {
    h: h2,
    panel: { muted: () => ({ style: {} }), chip: (e) => ({ style: e ?? {} }), btn: (e) => ({ style: e ?? {} }), input: (e) => ({ style: e ?? {} }), mono: { style: {} }, root: { className: 'd2d-panel' }, dot: () => ({ style: {} }) },
    useState: statefulUseState,
    postJson: async (ep, body) => { posts.push([ep, body]); return { ok: true, note: '已拉起 X-Ring 编排' } },
  })
  renderForm()
  const inputs = sels.filter((e) => e.type === 'input')
  assert.equal(inputs.filter((i) => i.props.value === 'http://t.com').length, 1, 'target 默认值=选中项目')
  assert.equal(inputs.filter((i) => i.props.value === 't.com').length, 1, 'scope 默认值=选中项目')
  // 提交路径: 启动按钮 onClick(异步) → postJson('xring-start', {target, scope, maxHours}) → 成功提示
  const btn = sels.find((e) => e.type === 'button' && String(e.props?.title ?? '').includes('手动启动'))
  assert.ok(btn, '启动按钮在位')
  await btn.props.onClick()
  assert.equal(posts.length, 1)
  assert.equal(posts[0][0], 'xring-start')
  assert.equal(posts[0][1].target, 'http://t.com')
  assert.equal(posts[0][1].scope, 't.com')
  assert.equal(posts[0][1].maxHours, 1)
  renderForm() // 提交后二次渲染(msg 落地)
  assert.ok(JSON.stringify(sels).includes('已拉起 X-Ring 编排'), '成功提示(有状态 hook 落地)')
  // 有 run 数据 → 状态/预算/工件/事件尾窗/degraded(activeCount=1 → 表单隐藏, 零按钮)
  const snap = { xring: { available: true, base: '/d2d/xring', activeCount: 1, degraded: ['eng-x/run-2: events.jsonl 不可读(ENOENT)'], runs: [
    { eng: 'eng-x', runId: 'run-1', status: 'running', stopReason: null, startedAt: '2026-10-06T01:00:00.000Z', elapsedSec: 125, mode: 'queue', budget: { maxHours: 3, maxTokens: 1000000 }, lastTick: { ok: true, detail: '0.03h/3h, 12590/1000000 tokens', tokens: 12590, idleMs: 42000 }, artifacts: null, events: [
      { ts: '2026-10-06T01:01:40.000Z', event: 'budget-tick', ok: true, detail: '0.03h/3h, 0/1000000 tokens' },
      { ts: '2026-10-06T01:00:00.000Z', event: 'monitor-start', maxHours: 3, maxTokens: 1000000 },
    ] },
    { eng: 'eng-x', runId: 'run-0', status: 'stopped', stopReason: 'budget', startedAt: '2026-10-05T09:00:00.000Z', elapsedSec: 10800.5, mode: 'bypass', budget: { maxHours: 3, maxTokens: 1000000 }, lastTick: null, artifacts: { A: 1, B: 2, C: 1, reflow: { written: 2, held: 1, errors: 0 } }, events: [] },
  ] } }
  const { ctx: c2, els: e2 } = loadNewFragment('view.xring.js', {
    useSnapshot: () => ({ snap, err: null, refresh: () => {} }),
    FailClosedBanner: function F() {}, Skeleton: function S() {},
  })
  c2.XRingView({ visible: true })
  // 行组件直驱(makeH 不展开子组件 — ChainTaskBoard/AuditRow 同款口径): 状态/计数叶子在行内
  c2.XRingRunRow({ r: snap.xring.runs[1] })
  c2.XRingRunRow({ r: snap.xring.runs[0] })
  const b2 = JSON.stringify(e2)
  assert.ok(b2.includes('活跃 run 1') && b2.includes('历史 2'), '活跃/历史计数 chips')
  assert.ok(b2.includes('running') && b2.includes('stopped·budget'), '状态 chip(含停止原因)')
  assert.ok(b2.includes('预算 3h') && b2.includes('1,000,000'), '预算行')
  assert.ok(b2.includes('档位 queue'), 'U2 档位显示')
  assert.ok(b2.includes('token 12,590'), '运行中 token 值')
  assert.ok(b2.includes('转录静默 42s'), '停滞遥测显示')
  assert.ok(b2.includes('A:? B:? C:?') || b2.includes('—'), '未回流=计数不可得(不造 0)')
  assert.ok(b2.includes('budget-tick') && b2.includes('0.03h/3h'), '事件尾窗渲染')
  assert.ok(b2.includes('eng-x/run-2: events.jsonl 不可读'), 'degraded 记因进 UI')
  assert.ok(b2.includes('A:1 B:2 C:1'), '历史行工件三级计数')
  const rows = e2.filter((e) => e.type === c2.XRingRunRow)
  assert.ok(rows.length >= 2, '当前+历史 run 行 vnode 在位(容器装配)')
  assert.equal(e2.filter((e) => e.type === 'button').length, 0, '零按钮(渲染层)')
  // cur 已回流形态 → 回流账目行(与"待回流"互斥, 独立上下文)
  const { ctx: c4, els: e4 } = loadNewFragment('view.xring.js', {
    useSnapshot: () => ({ snap: { xring: { available: true, base: '/d2d/xring', activeCount: 0, degraded: [], runs: [
      { eng: 'eng-x', runId: 'run-1', status: 'stopped', stopReason: 'user', startedAt: '2026-10-06T01:00:00.000Z', elapsedSec: 36.5, budget: { maxHours: 3, maxTokens: 1000000 }, lastTick: null, artifacts: { A: 1, B: 2, C: 1, reflow: { written: 2, held: 1, errors: 0 } }, events: [] },
    ] } }, err: null, refresh: () => {} }),
    FailClosedBanner: function F() {}, Skeleton: function S() {},
  })
  c4.XRingView({ visible: true })
  assert.ok(JSON.stringify(e4).includes('回流 2 / 留验 1 / 错误 0'), '回流账目行(已回流形态)')
  // err 且无 snap → fail-closed banner(standalone 同构)
  const { ctx: c3, els: e3 } = loadNewFragment('view.xring.js', {
    useSnapshot: () => ({ snap: null, err: new Error('HTTP 503'), refresh: () => {} }),
    FailClosedBanner: function F() {}, Skeleton: function S() {},
  })
  c3.XRingView({ visible: true })
  assert.ok(e3.some((e) => e.type === c3.FailClosedBanner), 'fail-closed banner(快照整体不可达)')
})

test('client(wrap2): 回灌双按钮两步确认(verified 专用) — arm 态零出网, 确认后恰一次(裁决=设计内动作面)', async () => {
  const posts = []
  // 有状态 hook 探针(FleetCard saveCredential 同款): arm set 后重渲染可见
  const hookStore = new Map()
  let hookIdx = 0
  const useState = (init) => {
    const k = hookIdx++
    if (!hookStore.has(k)) hookStore.set(k, init)
    return [hookStore.get(k), (v) => hookStore.set(k, v)]
  }
  const { h, els } = makeH()
  const ctx = loadFragment('view.findings.js', {
    h, useState,
    postJson: async (ep, body) => { posts.push([ep, body]); return { ok: true } },
    sevColor: () => 'var(--x)', fmtClock: () => '03:00',
    ...panelStubs(),
  })
  const render = () => { hookIdx = 0; ctx.AdjudicateOps({ f: { id: 'f-v', state: 'verified' }, refresh: () => {} }) }
  // 非 verified → 零按钮(裁决入口只收 verified)
  hookIdx = 0
  ctx.AdjudicateOps({ f: { id: 'f-t', state: 'triaged' }, refresh: () => {} })
  const triagedBtns = els.filter((e) => e.type === 'button').length
  render()
  let btns = els.filter((e) => e.type === 'button')
  assert.equal(triagedBtns, 0, 'triaged 零回灌按钮')
  assert.equal(btns.length, 2, '撤销+标假阳性双按钮')
  btns[0].props.onClick() // 第一击=arm
  assert.equal(posts.length, 0, 'arm 态零出网(防误触)')
  render()
  btns = els.filter((e) => e.type === 'button').slice(-2)
  assert.ok(JSON.stringify(btns).includes('再点一次'), 'arm 态文案=确认提示')
  btns[0].props.onClick() // 第二击=执行
  await Promise.resolve()
  assert.equal(posts.length, 1, '两步确认后恰一次出网')
  assert.equal(posts[0][0], 'adjudicate')
  assert.equal(posts[0][1].kind, 'finding')
  assert.equal(posts[0][1].action, 'revoke')
  assert.equal(posts[0][1].operator, 'panel')
  assert.ok(posts[0][1].reason.length > 0 && posts[0][1].reason.length <= 80, 'reason 缺省自动填(1-80)')
})

test('T3-3-2 禁区 grep: 授权契约链/tier-approval 零出现于 panel 面; approvals.mjs import 仅既有单一消费点', () => {
  const libDir = path.dirname(FRAG_DIR)
  const files = []
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else files.push(p)
  })
  walk(libDir)
  const hits = (needle) => files.filter((f) => fs.readFileSync(f, 'utf8').includes(needle))
  assert.deepEqual(hits('auth-contract'), [], '授权契约链(T3-3-3 增量)零出现 — panel 不 import 不消费')
  assert.deepEqual(hits('tier-approval'), [], 'tier-approval.mjs 本体零出现')
  // import 语义形态(带引号的模块路径)只允许既有两处消费(审批路由 + 快照计数), 均先于本批存在
  // (E40-D1: 快照侧消费点随 snapshot 拆分移至 snapshot/graphd-client.mjs — barrel re-export 面不变)
  const imports = hits("scheduler/approvals.mjs'")
  assert.deepEqual(imports.sort(), [path.join(libDir, 'host', 'index.mjs'), path.join(libDir, 'host', 'snapshot', 'graphd-client.mjs')].sort(), 'approvals.mjs import 消费点仅既有两处(消费不改动 — 拍板 4)')
  const clientHits = hits('approvals.mjs').filter((f) => f.includes(`${path.sep}client${path.sep}`) || f.endsWith(`${path.sep}client.js`))
  assert.deepEqual(clientHits, [], 'client 半零 approvals 模块引用(纯路由名消费)')
})

test('client(ui): B10-A 令牌层与形态原语 — chipTone 五态对色/行为类注入/深色令牌钉死/内联图标', () => {
  // ui.js 的 panel/SEMANTIC_CSS 为顶层 const(vm 不落 context 全局) — 结构面走源码文本断言(禁区 grep 同模式)
  const src = fs.readFileSync(path.join(FRAG_DIR, 'ui.js'), 'utf8')
  const cssBlock = src.slice(src.indexOf('const SEMANTIC_CSS'), src.indexOf('@keyframes d2d-pulse'))
  for (const v of ['--d2d-bg-0', '--d2d-bg-1', '--d2d-bg-2', '--d2d-text-hi', '--d2d-text-mid', '--d2d-text-lo',
    '--d2d-ok-bg', '--d2d-warn-bg', '--d2d-danger-bg', '--d2d-info-bg']) {
    assert.ok(cssBlock.includes(v), `令牌 ${v} 桥接在位`)
  }
  // 黑色主题(O-2 结构性修复): 颜色令牌=面板自有深色字面量, 不再经 DSW alias 跟随宿主浅色
  assert.ok(cssBlock.includes('--d2d-bg-0:#09090b') && cssBlock.includes('--d2d-bg-1:#131316') && cssBlock.includes('--d2d-bg-2:#1b1b1f'), '底色=面板自有深色字面量(zinc 三层, 不跟随宿主)')
  assert.ok(!cssBlock.includes('var(--dsw-alias-'), '颜色令牌零 DSW alias(宿主浅色不再漏入)')
  assert.ok(cssBlock.includes('--d2d-warn:#fbbf24') && cssBlock.includes('--d2d-danger:#fb7185'), 'warn/danger=面板自有字面量')
  for (const cls of ['.d2d-formrow:hover', '.d2d-iconbtn[disabled]', '.d2d-tablerow:hover', '.d2d-codeid']) {
    assert.ok(src.includes(cls), `行为类 ${cls} 注入`)
  }
  assert.ok(src.includes('chipTone: (tone, extra = {})'), 'chipTone 原语定义在位')
  assert.ok(src.includes("['--d2d-danger-bg', '--d2d-danger-line', '--d2d-danger']"), 'danger 三元对色')
  assert.ok(src.includes("?? ['--d2d-bg-2', '--d2d-line', '--d2d-text-mid']"), '未知 tone 回落 neutral 深底(B11 修复: 不再 var(var())')
  assert.ok(src.includes("background: 'var(--d2d-bg-1)'") || src.includes("background: 'var(--d2d-bg-1)',"), '卡片深底升级')
  // 函数声明落 sloppy 全局 — 图标渲染面可直驱
  const { ctx, els } = loadNewFragment('ui.js')
  const save = ctx.IconSave({ size: 13 })
  assert.equal(save.type, 'svg', 'IconSave 内联 SVG(零依赖图标纪律)')
  assert.equal(ctx.IconTrash({}).type, 'svg', 'IconTrash 同壳')
  assert.equal(ctx.IconSearch({}).type, 'svg', 'IconSearch 同壳')
  assert.equal(ctx.IconCopy({}).type, 'svg', 'IconCopy 同壳')
  assert.ok(els.length >= 0, '探针执行无抛')
})

test('client(dark): 黑色主题 — 自有深色令牌/根节点深底/焦点环/动效三档/空态/图表深色', () => {
  const uiSrc = fs.readFileSync(path.join(FRAG_DIR, 'ui.js'), 'utf8')
  // 整段 SEMANTIC_CSS 数组(含 keyframes/媒体查询; 旧 cssBlock 截到 @keyframes 即停, 够不到 reduce 块)
  const cssStart = uiSrc.indexOf('const SEMANTIC_CSS')
  const cssBlock = uiSrc.slice(cssStart, uiSrc.indexOf('].join', cssStart))
  // 1) 根节点与全页壳走面板自有深底深字, 不跟随宿主浅色
  assert.ok(uiSrc.includes("background: 'var(--d2d-bg-1)'") && uiSrc.includes("color: 'var(--d2d-text-hi)'"), '面板根节点=自有深底+高对比文字')
  const mainSrc = fs.readFileSync(path.join(FRAG_DIR, 'view.main.js'), 'utf8')
  assert.ok(!mainSrc.includes('dsw-alias-bg-') && !mainSrc.includes('dsw-alias-label-'), '主面板壳零 DSW alias 底色/文字(宿主浅色不漏入)')
  assert.ok(mainSrc.includes("background: 'var(--d2d-bg-0)'"), '画布=最深底 #09090b')
  assert.ok(!mainSrc.includes('--2d-danger-line'), 'badge 边框变量 typo 已修(--2d- → --d2d-)')
  const workersSrc = fs.readFileSync(path.join(FRAG_DIR, 'cards.workers.js'), 'utf8')
  assert.ok(!workersSrc.includes('dsw-alias-'), 'Workers 抽屉零 DSW alias')
  // bundle 级: 颜色类 alias 全清(字体栈 --dsw-font-* 回落除外, 那不是颜色)
  assert.ok(!bundle.includes('var(--dsw-alias-bg-') && !bundle.includes('var(--dsw-alias-label-')
    && !bundle.includes('var(--dsw-alias-state-') && !bundle.includes('var(--dsw-alias-border-'), 'bundle 零颜色类 DSW alias')
  // 2) 辅助文字实色分级(旧 opacity 叠加对比度只剩 ~2:1); 辅助三级 lo=#8b8b93(5.5:1)
  const mutedLine = uiSrc.slice(uiSrc.indexOf('muted: (o = 0.65)'), uiSrc.indexOf('muted: (o = 0.65)') + 200)
  assert.ok(mutedLine.includes('var(--d2d-text-mid)') && mutedLine.includes('var(--d2d-text-lo)') && !mutedLine.includes('opacity'), 'muted=实色分级, 不再 opacity 叠加')
  assert.ok(cssBlock.includes('--d2d-text-lo:#8b8b93'), 'lo 三级 #8b8b93(AA 5.5:1, 非 mockup #6b6b74 的 3.5:1)')
  // 3) 字体: 统一字栈 + 四档字号令牌; mono 走 --d2d-font-mono
  assert.ok(cssBlock.includes('--d2d-font-sans:') && cssBlock.includes('--d2d-font-mono:'), '统一字栈令牌在位')
  assert.ok(cssBlock.includes('--d2d-fs-title:13px') && cssBlock.includes('--d2d-fs-body:12px')
    && cssBlock.includes('--d2d-fs-aux:11px') && cssBlock.includes('--d2d-fs-badge:10px'), '字号四档 13/12/11/10')
  // 4) 交互: 全局焦点环 + 按钮 hover/active/disabled + 行 hover + 斑马纹 + 空态类
  for (const cls of ['.d2d-panel :focus-visible{outline:2px solid var(--d2d-brand);outline-offset:2px}',
    '.d2d-btn:hover', '.d2d-btn:active', '.d2d-btn[disabled]', '.d2d-findcard:hover', '.d2d-wirow:hover',
    '.d2d-maintab:hover', '.d2d-stepchip:hover', '.d2d-chain-node:hover rect',
    '.d2d-rows>.d2d-tablerow:nth-child(even)', '.d2d-empty{', '.d2d-empty-title{']) {
    assert.ok(cssBlock.includes(cls), `交互类 ${cls} 注入`)
  }
  assert.ok(cssBlock.includes('@media (prefers-reduced-motion: reduce)'), '减动效全包(reduce 门)')
  const durations = [...cssBlock.matchAll(/transition:([^}]+)/g)]
    .flatMap((m) => [...m[1].matchAll(/(\d*\.?\d+)s/g)].map((x) => x[1]))
  assert.ok(durations.length > 0, '过渡动效在位')
  for (const d of durations) assert.ok(['.12', '.15', '.2'].includes(d), `动效时长 ${d}s 只许 120/150/200ms 三档`)
  // 5) 空态组件: 真组件渲染 + 六页全接入
  const { ctx, els } = loadNewFragment('ui.js')
  ctx.EmptyState({ title: '空标题', hint: '空提示' })
  const emptyBlob = JSON.stringify(els)
  assert.ok(emptyBlob.includes('d2d-empty') && emptyBlob.includes('空标题') && emptyBlob.includes('空提示'), 'EmptyState 渲染(虚线框+标题+提示)')
  for (const f of ['view.findings.js', 'view.chain.js', 'view.flows.js', 'view.audit.js', 'view.workitems.js', 'view.ops.js']) {
    assert.ok(fs.readFileSync(path.join(FRAG_DIR, f), 'utf8').includes('h(EmptyState,'), `${f} 空态走共享 EmptyState`)
  }
  // 6) SevBadge 着色底(12% 混色)+600 字重, 不再透明底细字
  const badge = ctx.SevBadge({ sev: 'critical', count: 2 })
  assert.ok(String(badge.props.style.background).includes('color-mix'), 'SevBadge 着色底')
  assert.equal(badge.props.style.fontWeight, 600, 'SevBadge 字重 600')
  // 7) ECharts 深色主题(chart.js, view.viz.js 零改动)
  const chartSrc = fs.readFileSync(path.join(FRAG_DIR, 'chart.js'), 'utf8')
  assert.ok(chartSrc.includes('D2D_DARK_THEME') && chartSrc.includes('ec.init(boxRef.current, D2D_DARK_THEME'), 'EChart 以深色主题初始化')
  assert.ok(chartSrc.includes("backgroundColor: '#1b1b1f'") && chartSrc.includes("color: '#a1a1aa'"), '图表提示框/文字走深色')
  // 8) KPI 条回归: 裸样式对象不得直传 h() props(深色下黑字不可见, 1.30:1)——须包 {style: …}
  assert.ok(!mainSrc.includes("h('span', WB.kpiIconBox(") && !mainSrc.includes("h('span', WB.kpiNum(")
    && !mainSrc.includes("h('span', WB.kpiLabel,"), 'KPI 三处裸样式对象不得直传 h() props')
  assert.ok(mainSrc.includes("{ style: WB.kpiIconBox(k.tone) }") && mainSrc.includes("{ style: WB.kpiNum(k.tone) }")
    && mainSrc.includes("{ style: WB.kpiLabel }"), 'KPI 三处样式走 {style: …}')
})

test('client(ui): B10 DetailSheet — fixed 抽屉/快照冻结/Esc 关闭/零 portal 依赖', () => {
  const uiSrc = fs.readFileSync(path.join(FRAG_DIR, 'ui.js'), 'utf8')
  assert.ok(uiSrc.includes("position: 'fixed', inset: '0'"), '抽屉 fixed 全屏遮罩(不依赖 portal/react-dom)')
  assert.ok(uiSrc.includes('createPortal') === false, '零 createPortal(react-dom 依赖纪律)')
  assert.ok(uiSrc.includes("ev.key === 'Escape'"), 'Esc 关闭在位')
  assert.ok(uiSrc.includes('animation: \'d2d-fade-in') && uiSrc.includes('animation: \'d2d-slide-in'), '进出场动画(SEMANTIC_CSS keyframes)')
  const { ctx, els } = loadNewFragment('ui.js')
  ctx.DetailSheet({ item: { ts: '2026-11-14', kind: 'auth-fail', detail: { path: '/query' } }, onClose: () => {} })
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('Copy JSON'), 'Copy JSON 在位')
  assert.ok(blob.includes('关闭 (Esc)'), 'footer 关闭钮在位')
  assert.ok(blob.includes('auth-fail'), '快照对象渲染(item 引用冻结)')
  const els2 = loadNewFragment('ui.js')
  els2.ctx.DetailSheet({ item: null, onClose: () => {} })
  assert.equal(els2.els.length, 0, 'item=null 渲染 null(不占 DOM)')
})

test('client(audit/tools): B10 结构化表格+搜索过滤+sheet 接线 — 行 grid/tone badge/词表映射', () => {
  const { ctx, els } = loadNewFragment('view.audit.js')
  ctx.AuditRow({ e: { ts: '2026-11-14T13:22:34', source: 'audit', kind: 'auth-fail', detail: { path: '/write/x', status: 403 } }, onOpen: () => {} })
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('--d2d-danger-bg'), 'auth-fail → danger tone(词表映射)')
  assert.ok(blob.includes('d2d-tablerow'), '表格行 hover 类在位')
  const { ctx: c2, els: e2 } = loadNewFragment('view.audit.js')
  c2.AuditRow({ e: { ts: '2026-11-14T13:22:34', source: 'transition', kind: 'transition', detail: { from_status: 'candidate', to_status: 'verified' } }, onOpen: () => {} })
  assert.ok(JSON.stringify(e2).includes('--d2d-info-bg'), 'transition → info tone')
  const { ctx: c3, els: e3 } = loadNewFragment('view.tools.js')
  c3.ToolEventRow({ e: { ts: '2026-11-14T03:22:00', kind: 'dispatch', worker: 'w1', ring: 'deep', tool: 'curl', reason: '', command: '', extra: '' }, onOpen: () => {} })
  assert.ok(JSON.stringify(e3).includes('--d2d-neutral-bg') || JSON.stringify(e3).includes('var(--d2d-bg-2)'), '工具行 neutral tone')
  const { ctx: c4, els: e4 } = loadNewFragment('view.audit.js', { useAudit: () => ({ audit: { events: [{ ts: '2026-11-14T13:22:34', source: 'audit', kind: 'auth-fail', detail: {} }], total: 1, kinds: ['auth-fail'] }, err: null }) })
  c4.AuditView({ visible: true })
  const b4 = JSON.stringify(e4)
  assert.ok(b4.includes('搜索 Event / Payload'), '审计搜索框在位')
  assert.ok(b4.includes('"Time"') && b4.includes('"Action"') && b4.includes('"Payload"'), '表头列在位(grid 132/150/1fr)')
  assert.ok(b4.includes('DetailSheet') || e4.some((e) => e.type === c4.DetailSheet), 'Sheet 接线(vnode 在位)')
  const { ctx: c5, els: e5 } = loadNewFragment('view.tools.js', { useToolCalls: () => ({ tc: { events: [{ ts: '2026-11-14T03:22:00', kind: 'dispatch', worker: 'w1', ring: 'deep', tool: 'curl', reason: '', command: '', extra: '' }], total: 1, kinds: ['dispatch'], toolTotals: [] }, err: null }) })
  c5.ToolsView({ visible: true })
  const b5 = JSON.stringify(e5)
  assert.ok(b5.includes('搜索 Tool / Worker / Reason'), '工具搜索框在位')
  assert.ok(b5.includes('"Worker"') && b5.includes('"Data"'), '工具表头 Worker/Data 列在位')
})

// ══════════ P0 混搭视觉语言 + KPI 钻取 + findings 芯片过滤 ══════════

test('client(p0): 混搭 token 层 — B 卡片形态(16px/20px/柔和阴影)+A 密度(12px/mono tabular-nums)', () => {
  const src = fs.readFileSync(path.join(FRAG_DIR, 'ui.js'), 'utf8')
  for (const t of ['--d2d-radius-card:16px', '--d2d-card-pad:20px',
    '--d2d-shadow:0 1px 2px rgba(0,0,0,.35),0 4px 16px rgba(0,0,0,.25)', '--d2d-gap:12px']) {
    assert.ok(src.includes(t), `混搭令牌 ${t} 在位`)
  }
  assert.ok(src.includes("borderRadius: 'var(--d2d-radius-card)'"), '卡片圆角走令牌(16px)')
  assert.ok(src.includes("padding: 'var(--d2d-card-pad)'"), '卡片内边距走令牌(20px)')
  assert.ok(src.includes("boxShadow: 'var(--d2d-shadow)'"), '卡片柔和阴影(深色底黑影, 非 B 浅色影)')
  assert.ok(src.includes("fontSize: '12px'"), '根 12px 正文密度(A)')
  assert.ok(src.includes("fontVariantNumeric: 'tabular-nums'"), 'mono 数字 tabular-nums(A)')
  for (const cls of ['.d2d-kpi:hover', '.d2d-kpi:focus-visible', '.d2d-filterchip[aria-pressed="true"]', '.d2d-sevbadge:hover']) {
    assert.ok(src.includes(cls), `行为类 ${cls} 注入`)
  }
  // 混搭教训(.sel 冲突): 全片段 className 字面量一律 d2d- 前缀
  for (const f of ORDER) {
    const s = fs.readFileSync(path.join(FRAG_DIR, f), 'utf8')
    for (const m of s.matchAll(/className: '([^']+)'/g)) {
      assert.ok(m[1].split(' ').every((c) => c.startsWith('d2d-')), `${f}: className '${m[1]}' 缺 d2d- 前缀`)
    }
  }
})

test('client(p0): SevBadge 三通道徽标 — 圆点+文字+边框色, 可点击形态带 role/aria-pressed/键盘触发', () => {
  const { ctx, els } = loadNewFragment('ui.js')
  const badge = ctx.SevBadge({ sev: 'critical', count: 2 })
  assert.equal(badge.type, 'span')
  assert.ok(badge.props.className.includes('d2d-sevbadge'), 'd2d- 前缀类名')
  assert.equal(badge.props.role, undefined, '不可点击形态无 role(静态徽标)')
  assert.equal(badge.props.style.color, 'var(--d2d-sev-critical, var(--d2d-sev-info))', '边框/文字走 severity 语义色')
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('critical 2'), '文字通道=severity 名+计数(不单靠颜色)')
  assert.ok(blob.includes('var(--d2d-sev-critical'), '圆点通道=severity 色')
  let clicked = 0
  const { ctx: c2 } = loadNewFragment('ui.js')
  const b2 = c2.SevBadge({ sev: 'high', count: 5, active: true, onClick: () => { clicked++ } })
  assert.equal(b2.props.role, 'button', '可点击形态 role=button')
  assert.equal(b2.props['aria-pressed'], 'true', '按下态 aria-pressed')
  assert.equal(b2.props.tabIndex, 0, '键盘可达')
  b2.props.onClick()
  assert.equal(clicked, 1, '点击触发')
  b2.props.onKeyDown({ key: 'Enter', preventDefault: () => {} })
  assert.equal(clicked, 2, 'Enter 触发')
  b2.props.onKeyDown({ key: ' ', preventDefault: () => {} })
  assert.equal(clicked, 3, '空格触发')
  const { ctx: c3 } = loadNewFragment('ui.js')
  assert.equal(c3.SevBadge({ sev: 'low', small: true }).props.style.fontSize, '9px', 'small 变体(卡片行内)')
})

test('client(p0): KPI 钻取 — 点卡跳对应 tab, Findings 卡带 state=verified 过滤视图', () => {
  const calls = []
  const { h, els } = makeH()
  const ctx = loadFragment('view.main.js', {
    h,
    useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
    useEffect: () => {},
    useCallback: (f) => f,
    useD2dRoute: () => ({ tab: 'ops', params: {}, navigate: (...a) => calls.push(a) }),
    useWiSummary: () => ({ summary: { needs_human: 5 }, err: null }),
    subscribeBadges: () => () => {},
    badgeState: { workers: 3, verified: 12, approvals: 2 },
    Style: () => null,
    TabIcon: function TabIcon() {}, IconGithub: function IconGithub() {},
    OpsView: function OpsView() {}, WorkItemsView: function WorkItemsView() {}, FindingsView: function FindingsView() {},
    VizView: function VizView() {}, ApprovalView: function ApprovalView() {}, ChainView: function ChainView() {},
    ToolsView: function ToolsView() {}, AuditView: function AuditView() {}, ConfigView: function ConfigView() {},
    XRingView: function XRingView() {}, FlowsView: function FlowsView() {},
    panel: { muted: () => ({ style: {} }), chip: () => ({}), btn: (e) => ({ style: e ?? {} }), input: () => ({}), mono: { style: {} }, root: {}, chipTone: (t, e) => ({ style: { ...(e ?? {}) } }) },
  })
  ctx.MainPanelView()
  const kpis = els.filter((e) => e.type === 'button' && e.props.className === 'd2d-kpi')
  assert.equal(kpis.length, 4, '顶部 4 张 KPI 卡(d2d-kpi 行为类)')
  for (const k of kpis) {
    assert.ok(String(k.props['aria-label'] ?? '').startsWith('钻取:'), '钻取 aria-label 在位')
    assert.ok(String(k.props.title ?? '').includes('点击钻取'), '钻取 title 提示在位')
  }
  assert.ok(JSON.stringify(kpis).includes('›'), '钻取 chevron 提示在位')
  kpis.forEach((k) => k.props.onClick())
  assert.equal(calls.length, 4, '四卡各一次导航')
  assert.equal(calls[0][0], 'ops')
  assert.deepEqual(Object.keys(calls[0][1]), [], '在办卡只切 tab 不带过滤')
  assert.equal(calls[1][0], 'workitems')
  assert.equal(calls[2][0], 'findings')
  assert.equal(calls[2][1].state, 'verified', 'Findings 卡值=已验证数 → 钻取 verified 过滤视图')
  assert.equal(calls[3][0], 'approval')
})

test('client(p0): findings 过滤纯函数 — parse/build/apply(非法值丢弃/sev 去重/双维叠加)', () => {
  const { h } = makeH()
  const ctx = loadFragment('view.findings.js', {
    h, useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect: () => {},
    postJson: async () => ({}), fetchApi: async () => ({}),
    sevColor: () => 'var(--x)', fmtClock: () => '03:00',
    ...panelStubs(),
  })
  const p = ctx.parseFindingsFilterParams({ state: 'verified', sev: 'critical,high,critical' })
  assert.equal(p.state, 'verified')
  assert.equal(p.sev.join(','), 'critical,high', 'sev 去重保序')
  const bad = ctx.parseFindingsFilterParams({ state: 'bogus', sev: 'critical,,nope,LOW' })
  assert.equal(bad.state, null, '非法 state 丢弃')
  assert.equal(bad.sev.join(','), 'critical,low', '非法 sev 丢弃, 大小写归一')
  assert.equal(ctx.parseFindingsFilterParams({}).sev.join(','), '', '空参数 → 空过滤')
  const built = ctx.buildFindingsFilterParams({ state: null, sev: [] })
  assert.equal(Object.keys(built).length, 0, '空过滤不进 URL(无冗余参数)')
  assert.equal(ctx.buildFindingsFilterParams({ state: 'triaged', sev: ['low', 'info'] }).sev, 'low,info', 'sev 逗号拼接进 URL')
  const list = [
    { id: 'f1', severity: 'critical', state: 'candidate' },
    { id: 'f2', severity: 'low', state: 'candidate' },
    { id: 'f3', severity: 'critical', state: 'verified' },
  ]
  assert.equal(ctx.applyFindingsFilter(list, { state: null, sev: [] }).length, 3, '无过滤全量')
  assert.equal(ctx.applyFindingsFilter(list, { state: 'candidate', sev: [] }).map((f) => f.id).join(','), 'f1,f2', '单维 state')
  assert.equal(ctx.applyFindingsFilter(list, { state: null, sev: ['critical'] }).map((f) => f.id).join(','), 'f1,f3', '单维 sev')
  assert.equal(ctx.applyFindingsFilter(list, { state: 'candidate', sev: ['critical'] }).map((f) => f.id).join(','), 'f1', '双维叠加(state × sev)')
})

test('client(p0): FindingsView 芯片过滤栏 — severity 徽标带计数, 点 chip 写 URL, Stepper 同步 URL', () => {
  const snap = {
    findings: {
      byState: { candidate: 2, triaged: 0, verified: 1, isolated: 0, reported: 0, accepted: 0, rejected: 0, 'needs-scope': 0 },
      macro: { active: 2, verified: 1, delivered: 0, 'needs-scope': 0, rejected: 0 },
      list: [
        { id: 'f1', title: 'A', severity: 'critical', state: 'candidate', cvss: 9.8 },
        { id: 'f2', title: 'B', severity: 'low', state: 'candidate', cvss: 2.0 },
        { id: 'f3', title: 'C', severity: 'critical', state: 'verified', cvss: 7.5 },
      ],
    },
    counts: { findings: 3, signals_open: 0 }, quarantine: [],
  }
  const nav = []
  const { h, els } = makeH()
  const ctx = loadFragment('view.findings.js', {
    h, useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect: () => {},
    useSnapshot: () => ({ snap, err: null, refresh: () => {} }),
    postJson: async () => ({}), fetchApi: async () => ({}),
    sevColor: () => 'var(--x)', fmtClock: () => '03:00',
    Card: function Card() {}, Style: () => null, SevBadge: function SevBadge() {},
    useSavedViews: () => ({ views: [], scopedViews: [], saveView: () => true, deleteView: () => false }),
    SavedViewsBar: function SavedViewsBar() {}, FocusStyle: () => null, handleRovingKey: () => false,
    ...panelStubs(),
  })
  ctx.FindingsView({ visible: true, routeParams: {}, navigate: (...a) => nav.push(a) })
  const barBadges = els.filter((e) => e.type === ctx.SevBadge && e.props.count != null)
  assert.equal(barBadges.length, 5, '过滤栏 5 枚 severity 徽标')
  assert.equal(barBadges.find((b) => b.props.sev === 'critical').props.count, 2, 'critical 计数 2')
  assert.equal(barBadges.find((b) => b.props.sev === 'low').props.count, 1, 'low 计数 1')
  assert.equal(barBadges.find((b) => b.props.sev === 'high').props.count, 0, 'high 计数 0')
  // makeH 不展开子组件 — FindingCard 直驱(未展开态)才落卡片行徽标
  for (const f of snap.findings.list) ctx.FindingCard({ f, expanded: false, onToggle: () => {}, refresh: () => {} })
  const cardBadges = els.filter((e) => e.type === ctx.SevBadge && e.props.count == null)
  assert.equal(cardBadges.length, 3, '卡片行 3 枚 severity 徽标带文字(small)')
  assert.ok(cardBadges.every((b) => b.props.small === true), '卡片行徽标 small 变体')
  assert.ok(els.some((e) => e.type === ctx.Card && e.props.title === '筛选'), '筛选卡在位')
  assert.ok(!JSON.stringify(els).includes('清除全部'), '无过滤时无清除按钮')
  // 点 critical chip → URL 写 sev=critical
  barBadges.find((b) => b.props.sev === 'critical').props.onClick()
  assert.equal(nav.length, 1)
  assert.equal(nav[0][0], 'findings')
  assert.equal(nav[0][1].sev, 'critical', 'severity 过滤条件进 URL')
  assert.equal(barBadges.find((b) => b.props.sev === 'high').props.onClick, undefined, '0 条徽标不可点')
  // Stepper 不展开 — 调其 vnode 的 setFilter(即 FindingsView 内联的 setStateFilter 闭包)
  const stepper = els.find((e) => e.type === ctx.Stepper)
  assert.ok(stepper, '管线 Stepper vnode 在位')
  assert.equal(stepper.props.filter, null, '初值无 state 过滤')
  stepper.props.setFilter('verified')
  assert.equal(nav.length, 2)
  assert.equal(nav[1][0], 'findings')
  assert.equal(nav[1][1].state, 'verified', 'state 过滤条件进 URL')
  // 带过滤初值进入 → 清除全部写空 URL
  const { h: h2, els: els2 } = makeH()
  const ctx2 = loadFragment('view.findings.js', {
    h: h2, useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect: () => {},
    useSnapshot: () => ({ snap, err: null, refresh: () => {} }),
    postJson: async () => ({}), fetchApi: async () => ({}),
    sevColor: () => 'var(--x)', fmtClock: () => '03:00',
    Card: function Card() {}, Style: () => null, SevBadge: function SevBadge() {},
    useSavedViews: () => ({ views: [], scopedViews: [], saveView: () => true, deleteView: () => false }),
    SavedViewsBar: function SavedViewsBar() {}, FocusStyle: () => null, handleRovingKey: () => false,
    ...panelStubs(),
  })
  ctx2.FindingsView({ visible: true, routeParams: { state: 'verified' }, navigate: (...a) => nav.push(a) })
  const clearBtn = els2.filter((e) => e.type === 'button').find((b) => JSON.stringify(b).includes('清除全部'))
  assert.ok(clearBtn, '带过滤初值 → 清除全部在位')
  clearBtn.props.onClick()
  assert.equal(nav.length, 3)
  assert.equal(nav[2][0], 'findings')
  assert.equal(Object.keys(nav[2][1]).length, 0, '清除后 URL 无过滤参数')
})

test('client(p0): FunnelCard severity 钻取 — 点徽标跳 findings 页 sev 过滤视图, 0 条不可点', () => {
  const nav = []
  const snap = {
    findings: {
      byState: { candidate: 2, verified: 1 },
      list: [
        { id: 'f1', title: 'A', severity: 'critical', state: 'candidate', cvss: 9.8 },
        { id: 'f2', title: 'B', severity: 'low', state: 'candidate', cvss: 2.0 },
      ],
    },
  }
  const { h, els } = makeH()
  const ctx = loadFragment('view.ops.js', {
    h, useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect: () => {},
    fetchApi: async () => ({ ok: true, frontier: { pool: [], byStatus: {} } }),
    postJson: async () => ({ ok: true }),
    sevColor: () => 'var(--x)',
    SEV_ORDER: ['critical', 'high', 'medium', 'low', 'info'],
    Card: function Card() {}, Style: () => null, SevBadge: function SevBadge() {},
    ...panelStubs(),
  })
  ctx.FunnelCard({ snap, navigate: (...a) => nav.push(a) })
  const badges = els.filter((e) => e.type === ctx.SevBadge)
  assert.equal(badges.length, 5, '漏斗 severity 行 5 枚徽标')
  const crit = badges.find((b) => b.props.sev === 'critical')
  assert.equal(crit.props.count, 1)
  assert.equal(typeof crit.props.onClick, 'function', '有记录可钻取')
  crit.props.onClick()
  assert.equal(nav.length, 1)
  assert.equal(nav[0][0], 'findings')
  assert.equal(nav[0][1].sev, 'critical', '钻取带 sev 过滤参数')
  const info = badges.find((b) => b.props.sev === 'info')
  assert.equal(info.props.count, 0)
  assert.equal(info.props.onClick, undefined, '0 条不可点')
  // navigate 缺席(侧栏 tab 直挂) → 徽标仅展示, 点击不抛
  const { h: h2, els: els2 } = makeH()
  const ctx2 = loadFragment('view.ops.js', {
    h: h2, useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect: () => {},
    fetchApi: async () => ({ ok: true, frontier: { pool: [], byStatus: {} } }),
    postJson: async () => ({ ok: true }),
    sevColor: () => 'var(--x)',
    SEV_ORDER: ['critical', 'high', 'medium', 'low', 'info'],
    Card: function Card() {}, Style: () => null, SevBadge: function SevBadge() {},
    ...panelStubs(),
  })
  ctx2.FunnelCard({ snap })
  const badges2 = els2.filter((e) => e.type === ctx2.SevBadge)
  assert.equal(badges2.length, 5, '无 navigate 仍渲染 5 枚徽标')
  assert.equal(badges2.find((b) => b.props.sev === 'critical').props.onClick, undefined, '无 navigate 不可点(不抛错)')
})

// ══════════ P1 workitems 左右分栏 + 批量栏 + toast/确认弹窗 ══════════

/** view.workitems.js 片段探针桩: 工厂作用域依赖(h/hooks/api/panel/Card/Style/抽屉/toast 件)。 */
function loadWorkitemsFragment(extra = {}) {
  const { h, els } = makeH()
  const ctx = loadFragment('view.workitems.js', {
    h,
    useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
    useEffect: () => {},
    useCallback: (f) => f,
    fetchApi: async () => ({}),
    postJson: async () => ({}),
    panel: { muted: () => ({ style: {} }), chip: (e) => ({ style: e ?? {} }), chipTone: (tone, e) => ({ style: { ...(e ?? {}) } }), btn: (e) => ({ style: e ?? {} }), input: (e) => ({ style: e ?? {} }), mono: { style: {} }, root: {}, card: { style: {} }, cardTitle: { style: {} } },
    Card: function Card() {}, Style: () => null, FailClosedBanner: function F() {}, Skeleton: function S() {},
    IconCopy: () => h('i'),
    useToasts: () => ({ toasts: [], pushToast: () => {}, dismissToast: () => {} }),
    ToastStack: function TS() {}, ConfirmModal: function CM() {},
    ...extra,
  })
  return { ctx, els }
}
const WI_T0 = Date.parse('2026-11-22T16:00:00Z')
const mkWi = (over = {}) => ({
  id: 'wi-1', title: '复测 SQLi', status: 'needs_human', source: 'github', kind: 'retest',
  createdAt: new Date(WI_T0 - 90 * 60000).toISOString(), updatedAt: new Date(WI_T0 - 90 * 60000).toISOString(),
  history: [{ at: new Date(WI_T0 - 90 * 60000).toISOString(), status: 'needs_human', actor: 'eval-gate', note: '需人工判级' }],
  disposition: { reason: '需人工判级' }, url: '', externalId: 'f-1',
  ...over,
})

test('client(p1): workItemWait — 等待分钟/SLA 剩余/超时变色 + 进入当前态时刻取 history', () => {
  const { ctx } = loadWorkitemsFragment()
  const w = ctx.workItemWait(mkWi(), WI_T0)
  assert.equal(w.waitLabel, '已等待 90 分钟', 'history 同态进入时刻起算')
  assert.equal(w.overdue, true, '90 分钟 > SLA 60 分钟 → 超时')
  assert.equal(w.slaLabel, 'SLA 已超时 30 分钟', '超时文案')
  const fresh = ctx.workItemWait(mkWi({ createdAt: new Date(WI_T0 - 10 * 60000).toISOString(), updatedAt: new Date(WI_T0 - 10 * 60000).toISOString(), history: [] }), WI_T0)
  assert.equal(fresh.waitLabel, '已等待 10 分钟', '无 history 回落 updatedAt')
  assert.equal(fresh.overdue, false)
  assert.equal(fresh.slaLabel, 'SLA 剩余 50 分钟', '剩余文案')
  const custom = ctx.workItemWait(mkWi(), WI_T0, 120)
  assert.equal(custom.overdue, false, 'SLA 阈值可注入(120 分钟未超时)')
  assert.equal(custom.slaLabel, 'SLA 剩余 30 分钟')
  const instant = ctx.workItemWait(mkWi(), WI_T0 - 90 * 60000 + 30000)
  assert.equal(instant.waitLabel, '已等待不到 1 分钟', '不足 1 分钟文案')
})

test('client(p1): detailActionsFor — 详情四钮映射(通过/驳回/转派/标误报)与非法态禁用', () => {
  const { ctx } = loadWorkitemsFragment()
  const byKey = (list) => Object.fromEntries(list.map((a) => [a.key, a]))
  const nh = byKey(ctx.detailActionsFor('needs_human'))
  assert.equal(nh.approve.to, 'assigned', '需人工通过→assigned')
  assert.equal(nh.reject.to, 'rejected', '驳回→rejected 终态')
  assert.equal(nh.reject.destructive, true, '驳回=不可逆')
  assert.equal(nh.reassign.to, 'assigned', '转派→assigned')
  assert.equal(nh.false_positive.to, 'rejected', '标误报同落 rejected 但理由不同')
  assert.equal(nh.false_positive.note, '面板标误报')
  assert.notEqual(nh.reject.note, nh.false_positive.note, '驳回/标误报理由区分')
  const sh = byKey(ctx.detailActionsFor('eval_shadowed'))
  assert.equal(sh.approve.to, 'accepted', '影子通过→accepted')
  assert.equal(sh.reassign.disabled, true, '影子单无 assigned 直达: 转派禁用不造迁移')
  assert.ok(String(sh.reassign.disabledReason).includes('须先通过'), '禁用原因可读')
  const as = byKey(ctx.detailActionsFor('assigned'))
  assert.equal(as.approve.to, 'done', '在办通过→done')
  assert.equal(as.reject.disabled, true, '在办不可驳回')
  const done = ctx.detailActionsFor('done')
  assert.ok(done.every((a) => a.disabled), '终态四钮全禁用')
  assert.equal(ctx.detailActionsFor('needs_human').length, 4, '四钮齐全')
})

test('client(p1): nextWorkItemId — 通过/驳回后自动跳下一条(末条回上一条/单条 null)', () => {
  const { ctx } = loadWorkitemsFragment()
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.equal(ctx.nextWorkItemId(list, 'a'), 'b', '首条→下一条')
  assert.equal(ctx.nextWorkItemId(list, 'b'), 'c', '中条→下一条')
  assert.equal(ctx.nextWorkItemId(list, 'c'), 'b', '末条→回上一条')
  assert.equal(ctx.nextWorkItemId(list, 'zzz'), 'a', '不在列→首条')
  assert.equal(ctx.nextWorkItemId([{ id: 'a' }], 'a'), null, '单条无处可跳')
  assert.equal(ctx.nextWorkItemId([], 'a'), null, '空列 null')
})

test('client(p1): bulkPlan/buildWorkItemsExport — 批量计划跳过不可操作项/导出 JSON 字段', () => {
  const { ctx } = loadWorkitemsFragment()
  const items = [mkWi({ id: 'w1' }), mkWi({ id: 'w2', status: 'eval_shadowed' }), mkWi({ id: 'w3', status: 'done' }), mkWi({ id: 'w4', status: 'accepted' })]
  const ap = ctx.bulkPlan(items, ['w1', 'w2', 'w3', 'w4'], 'approve')
  assert.equal(JSON.stringify(ap.targets), JSON.stringify([{ id: 'w1', to: 'assigned' }, { id: 'w2', to: 'accepted' }, { id: 'w4', to: 'assigned' }]), '通过目标态随源态而定(vm 跨 realm 用 JSON 比对)')
  assert.equal(ap.skipped, 1, 'done 跳过计数(不静默谎报)')
  const rj = ctx.bulkPlan(items, ['w1', 'w2', 'w3'], 'reject')
  assert.equal(rj.targets.map((t) => t.id).join(','), 'w1,w2', '驳回只收可驳回态')
  assert.equal(rj.skipped, 1)
  assert.equal(JSON.stringify(ctx.bulkPlan(items, [], 'approve')), JSON.stringify({ targets: [], skipped: 0 }), '空选空计划')
  const json = JSON.parse(ctx.buildWorkItemsExport([mkWi({ id: 'w1' }), mkWi({ id: 'w2' })]))
  assert.equal(json.count, 2, '导出计数')
  assert.deepEqual(Object.keys(json.items[0]).sort(), ['createdAt', 'id', 'kind', 'source', 'status', 'title', 'updatedAt'], '导出字段子集(不带 payload/history)')
  assert.equal(typeof json.exportedAt, 'string', '导出时间戳')
})

test('client(p1): WorkItemDetail — 详情(wait/SLA 行/转移审计/底部四钮)+驳回走确认', () => {
  const { ctx, els } = loadWorkitemsFragment()
  const acted = []
  const destructive = []
  ctx.WorkItemDetail({ w: mkWi(), nowMs: WI_T0, busy: null, onAct: (w, to, note) => acted.push([w.id, to, note]), onRequestDestructive: (w, a, note) => destructive.push([w.id, a.key, note]) })
  const blob = JSON.stringify(els)
  assert.ok(blob.includes('已等待 90 分钟') && blob.includes('SLA 已超时 30 分钟'), '待人工项等待+SLA 行在位')
  assert.ok(blob.includes('--d2d-danger'), '超时变色(danger)')
  assert.ok(blob.includes('转移审计') && blob.includes('需人工判级'), '转移审计时间线在位')
  assert.ok(blob.includes('外部 id: f-1'), '外部 id 行')
  const btns = els.filter((e) => e.type === 'button')
  assert.equal(btns.length, 4, '底部操作栏四钮(通过/驳回/转派/标误报)')
  btns[0].props.onClick()
  assert.deepEqual(acted, [['wi-1', 'assigned', '面板通过']], '通过直接执行(无确认)')
  btns[1].props.onClick()
  assert.deepEqual(destructive, [['wi-1', 'reject', '面板驳回']], '驳回走二次确认(不直接出网)')
  assert.equal(acted.length, 1, '驳回未直接执行')
  btns[2].props.onClick()
  assert.deepEqual(acted[1], ['wi-1', 'assigned', '面板转派'], '转派直接执行')
  btns[3].props.onClick()
  assert.deepEqual(destructive[1], ['wi-1', 'false_positive', '面板标误报'], '标误报走二次确认')
  // 影子单转派禁用(不造迁移)
  const { ctx: c2, els: e2 } = loadWorkitemsFragment()
  c2.WorkItemDetail({ w: mkWi({ status: 'eval_shadowed' }), nowMs: WI_T0, busy: null, onAct: () => {}, onRequestDestructive: () => {} })
  const b2 = e2.filter((e) => e.type === 'button')
  assert.equal(b2[2].props.disabled, true, '影子单转派按钮禁用')
  assert.ok(String(b2[2].props.title).includes('须先通过'), '禁用原因进 title')
  // 无选中项 → 占位文案(不炸)
  const { ctx: c3, els: e3 } = loadWorkitemsFragment()
  c3.WorkItemDetail({ w: null, nowMs: WI_T0, busy: null, onAct: () => {}, onRequestDestructive: () => {} })
  assert.ok(JSON.stringify(e3).includes('从左侧选择一条工单查看详情'), '未选中占位文案')
})

test('client(p1): WorkItemRow — 点行选中/复选框多选/行内按钮不触发选中 + 超时 SLA 行', () => {
  const { ctx, els } = loadWorkitemsFragment()
  const selected = []
  const toggled = []
  const acted = []
  ctx.WorkItemRow({ w: mkWi(), onAct: (w, to) => acted.push(to), busy: null, selected: true, checked: false, onToggleCheck: (id) => toggled.push(id), onSelect: (id) => selected.push(id), wait: ctx.workItemWait(mkWi(), WI_T0) })
  const row = els.find((e) => e.props.role === 'button')
  assert.ok(row, '行 role=button 可选中')
  assert.ok(String(row.props.style.border).includes('var(--d2d-brand)'), '选中行品牌边框')
  row.props.onClick()
  assert.deepEqual(selected, ['wi-1'], '点行选中')
  row.props.onKeyDown({ key: 'Enter', preventDefault: () => {} })
  assert.deepEqual(selected, ['wi-1', 'wi-1'], 'Enter 选中(键盘可达)')
  const box = els.find((e) => e.type === 'input' && e.props.type === 'checkbox')
  assert.ok(box, '多选复选框在位')
  box.props.onChange()
  assert.deepEqual(toggled, ['wi-1'], '复选框切换多选')
  const actBtns = els.filter((e) => e.type === 'button')
  assert.equal(actBtns.length, 2, '行内放行/否决两钮')
  actBtns[0].props.onClick()
  assert.deepEqual(acted, ['assigned'], '行内放行直达 assigned')
  assert.ok(JSON.stringify(els).includes('SLA 已超时 30 分钟'), '行内 SLA 行(超时变色由 wait.overdue 驱动)')
})

test('client(p1): BulkBar — 浮动批量栏(计数+通过/驳回/导出/清除)+忙态文案', () => {
  const { ctx, els } = loadWorkitemsFragment()
  const calls = []
  ctx.BulkBar({ selectedCount: 2, totalCount: 5, busy: null, onApprove: () => calls.push('approve'), onReject: () => calls.push('reject'), onExport: () => calls.push('export'), onClear: () => calls.push('clear') })
  assert.ok(JSON.stringify(els).includes('已选 2 / 5 条'), '已选计数')
  const bar = els.find((e) => e.props.style?.position === 'sticky' && e.props.style?.bottom === '8px')
  assert.ok(bar, '浮动栏 sticky 贴底')
  const btns = els.filter((e) => e.type === 'button')
  assert.equal(btns.length, 4, '通过/驳回/导出/清除选择四钮')
  btns.forEach((b) => b.props.onClick())
  assert.deepEqual(calls, ['approve', 'reject', 'export', 'clear'], '四钮回调各一')
  const { ctx: c2, els: e2 } = loadWorkitemsFragment()
  c2.BulkBar({ selectedCount: 3, totalCount: 9, busy: 'bulk-approve', onApprove: () => {}, onReject: () => {}, onExport: () => {}, onClear: () => {} })
  assert.ok(JSON.stringify(e2).includes('通过中…'), '批量忙态文案')
  assert.ok(e2.filter((e) => e.type === 'button').every((b) => b.props.disabled === true), '忙态全钮禁用')
})

test('client(p1): useToasts/ToastStack/ConfirmModal — toast 撤销回调 + 确认弹窗确认/取消', () => {
  // useToasts: push 上限 3 条(新顶旧出) + dismiss
  const hookStore = new Map()
  let hookIdx = 0
  const statefulUseState = (init) => {
    const k = hookIdx++
    if (!hookStore.has(k)) hookStore.set(k, typeof init === 'function' ? init() : init)
    return [hookStore.get(k), (v) => hookStore.set(k, typeof v === 'function' ? v(hookStore.get(k)) : v)]
  }
  const { h } = makeH()
  const uctx = loadFragment('ui.js', { h, useState: statefulUseState, useEffect: () => {}, useCallback: (f) => f })
  hookIdx = 0
  const t1 = uctx.useToasts()
  t1.pushToast({ kind: 'ok', text: 'a' })
  t1.pushToast({ kind: 'ok', text: 'b' })
  t1.pushToast({ kind: 'ok', text: 'c' })
  t1.pushToast({ kind: 'ok', text: 'd' })
  hookIdx = 0
  const t2 = uctx.useToasts()
  assert.equal(t2.toasts.length, 3, 'toast 上限 3 条')
  assert.equal(t2.toasts.map((t) => t.text).join(','), 'b,c,d', '新顶旧出保序(vm 跨 realm 用 join 比对)')
  t2.dismissToast(t2.toasts[0].id)
  hookIdx = 0
  assert.equal(uctx.useToasts().toasts.length, 2, 'dismiss 减一')
  // ToastItem: 撤销按钮 → onAction + onDismiss; 关闭 × → onDismiss
  const { ctx, els } = loadNewFragment('ui.js')
  let acted = null
  let dismissed = null
  const toast = { id: 't1', kind: 'warn', text: '将在 5 秒后驳回 2 条', actionLabel: '撤销', timeoutMs: 5000 }
  ctx.ToastItem({ toast, onDismiss: (id) => { dismissed = id }, onAction: (t) => { acted = t.id }, onExpire: () => {} })
  const btns = els.filter((e) => e.type === 'button')
  assert.equal(btns.length, 2, '撤销 + 关闭两钮')
  btns[0].props.onClick()
  assert.equal(acted, 't1', '撤销回调带 toast')
  assert.equal(dismissed, 't1', '撤销后 dismiss(卸载清 timer, onExpire 不触发)')
  // ToastStack: 空 → null; 非空 → ToastItem vnode 在位
  const { ctx: c2, els: e2 } = loadNewFragment('ui.js')
  assert.equal(c2.ToastStack({ toasts: [], onDismiss: () => {}, onAction: () => {}, onExpire: () => {} }), null, '空栈 null')
  c2.ToastStack({ toasts: [toast], onDismiss: () => {}, onAction: () => {}, onExpire: () => {} })
  assert.ok(e2.some((e) => e.type === c2.ToastItem), 'ToastItem vnode 在位')
  // ConfirmModal: 确认/取消回调; 关闭态 null
  const { ctx: c3, els: e3 } = loadNewFragment('ui.js')
  let confirmed = 0
  let cancelled = 0
  c3.ConfirmModal({ open: true, title: '批量驳回确认', body: '将驳回 2 条', confirmLabel: '确认驳回', danger: true, busy: false, onConfirm: () => { confirmed++ }, onCancel: () => { cancelled++ } })
  assert.ok(JSON.stringify(e3).includes('批量驳回确认') && JSON.stringify(e3).includes('确认驳回'), '标题+确认钮文案')
  assert.ok(e3.some((e) => e.props.role === 'alertdialog'), 'role=alertdialog')
  const cbtns = e3.filter((e) => e.type === 'button')
  assert.equal(cbtns.length, 2, '取消+确认两钮')
  cbtns[1].props.onClick()
  assert.equal(confirmed, 1, '确认回调')
  cbtns[0].props.onClick()
  assert.equal(cancelled, 1, '取消回调')
  const { ctx: c4, els: e4 } = loadNewFragment('ui.js')
  c4.ConfirmModal({ open: false, onConfirm: () => {}, onCancel: () => {} })
  assert.equal(e4.length, 0, '关闭态渲染 null')
})

test('client(p1): WorkItemsView 接线 — 加载骨架/分栏/批量栏/toast/确认弹窗/自动跳下一条均在位', () => {
  // 加载态: 数据未达 → Skeleton(零假数据, spec §4.7)
  const { ctx, els } = loadWorkitemsFragment()
  ctx.WorkItemsView({ visible: true })
  assert.ok(els.some((e) => e.type === ctx.Skeleton), '加载态=等高骨架屏')
  // 容器接线走源码断言(探针 useState 不承接异步取数 — FindingsView/ApprovalView 同款口径)
  const src = fs.readFileSync(path.join(FRAG_DIR, 'view.workitems.js'), 'utf8')
  for (const anchor of ['h(WorkItemDetail', 'h(BulkBar', 'h(ToastStack', 'h(ConfirmModal',
    "flex: '1 1 240px'", "flex: '2 1 320px'", "position: 'sticky', bottom: 0",
    "position: 'sticky', bottom: '8px'", 'nextWorkItemId(pri, w.id)', 'scheduleBulkReject',
    '三环产出后自动入列', '暂无待人工事项', "title: '待人工队列不可达'",
    "onKeyDown: (ev) => onListKeyDown(ev, priority)", "fetchApi('workitems'"]) {
    assert.ok(src.includes(anchor), `WorkItemsView 接线锚 ${anchor} 在位`)
  }
  assert.equal((src.match(/postJson\('workitems'/g) ?? []).length, 3, '写面仍只走 workitems 路由(建单/单条/批量同端点, 零新路由)')
  assert.ok(!src.includes('view.viz'), '不碰 viz 面')
  // ui.js 共享件源码锚: toast 延时执行 + 撤销清 timer + 确认弹窗 Esc
  const uiSrc = fs.readFileSync(path.join(FRAG_DIR, 'ui.js'), 'utf8')
  for (const anchor of ['function useToasts', 'function ToastStack', 'function ToastItem', 'function ConfirmModal',
    "role: 'alertdialog'", 'timeoutMs: t.timeoutMs ?? 5000', 'setTimeout(() => { if (typeof onExpire', 'return () => clearTimeout(timer)']) {
    assert.ok(uiSrc.includes(anchor), `ui.js 共享件锚 ${anchor} 在位`)
  }
})

// ══════════ P2-3/P3: 共享 helper + 保存视图 + 列选择 + 键盘导航 ══════════

/** 有状态 hook 探针(ui.js 直驱用): 每 render() 复位 hook 序, 跨渲染保值。 */
function makeStatefulHooks() {
  const hookStore = new Map()
  let hookIdx = 0
  const useState = (init) => {
    const k = hookIdx++
    if (!hookStore.has(k)) hookStore.set(k, typeof init === 'function' ? init() : init)
    return [hookStore.get(k), (v) => hookStore.set(k, typeof v === 'function' ? v(hookStore.get(k)) : v)]
  }
  return { useState, reset: () => { hookIdx = 0 } }
}

/** P2-3 跨片段共享探针: ui.js 真 helper 与视图片段共用同一 h/同一 stateful useState/
 *  同一 fake localStorage, 并用“立即执行版”useEffect(探针内 useAudit/useToolCalls/
 *  useSnapshot 均已桩化, effect 内无真 fetch, 可同步验证 pendingKind 降级路径)。
 *  seed: 预置 localStorage 内容({key: value}), 供“刷新/重建后记忆”类断言。 */
function loadP23Fragments(viewFrag, viewExtra = {}, seed = {}) {
  const { h, els } = makeH()
  const store = new Map(Object.entries(seed))
  const ls = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  }
  const { useState, reset } = makeStatefulHooks()
  const useEffect = (fn) => { try { fn() } catch { /* 探针 effect 不抛 */ } }
  const render = (fn) => { reset(); els.length = 0; return fn() }
  // 注: view.audit.js/view.tools.js 内声明的 useAudit/useToolCalls 会遮蔽同名桩(既有测试同款
  //  latent 形态) — 真 hook 在探针内跑, 故补 AbortController + 假 setTimeout(不断链),
  //  fetchApi 桩按视图返回真实数据形态({audit}/{toolcalls}), 测试侧 await flush 后重渲染取数。
  const vmGlobals = { AbortController, setTimeout: () => 0, clearTimeout: () => {} }
  const ui = loadFragment('ui.js', { h, useState, useEffect, useCallback: (f) => f, localStorage: ls, ...vmGlobals })
  const view = loadFragment(viewFrag, {
    h, useState, useEffect, useCallback: (f) => f, localStorage: ls, ...vmGlobals,
    panel: { muted: () => ({ style: {} }), chip: (e) => ({ style: e ?? {} }), btn: (e) => ({ style: e ?? {} }), input: (e) => ({ style: e ?? {} }), mono: { style: {} }, root: { className: 'd2d-panel' }, dot: () => ({ style: {} }), card: { style: {} }, cardTitle: { style: {} },
      chipTone: (tone, e) => ({ style: { background: `var(--d2d-${tone}-bg)`, border: `1px solid var(--d2d-${tone}-line)`, color: `var(--d2d-${tone})`, ...(e ?? {}) } }) },
    Card: (p, ...children) => h('card', { title: p?.title, extra: p?.extra, icon: p?.icon }, ...(children ?? [])),
    DetailSheet: function DS() {},
    FailClosedBanner: function F() {}, Skeleton: function S() {},
    IconSearch: () => h('i'), IconCopy: () => h('i'), IconJson: () => h('i'), IconX: () => h('i'), IconChevron: () => h('i'), IconSave: () => h('i'), IconTrash: () => h('i'), TabIcon: () => h('i'),
    Style: () => h('style'),
    sevColor: () => 'var(--x)',
    fmtClock: () => '03:00',
    fetchApi: async () => ({}),
    postJson: async () => ({}),
    useSavedViews: ui.useSavedViews,
    SavedViewsBar: ui.SavedViewsBar,
    useColumnPrefs: ui.useColumnPrefs,
    ColumnPicker: ui.ColumnPicker,
    FocusStyle: ui.FocusStyle,
    useRovingNav: ui.useRovingNav,
    handleRovingKey: ui.handleRovingKey,
    ...viewExtra,
  })
  return { ui, view, els, ls, store, render }
}

test('client(p2-3): useSavedViews 纯函数 — 解析/校验/读写(坏项丢弃/损坏 JSON/上限/存储不可用不抛)', () => {
  const store = new Map()
  const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
  const { h } = makeH()
  const ctx = loadFragment('ui.js', { h, useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (f) => f, localStorage: ls })
  // 注: vm 片段返回的数组/对象与测试 realm 原型不同, 跨 realm 一律用 JSON 串比对(既有测试同款避法)
  const j = (v) => JSON.stringify(v)
  assert.equal(j(ctx.parseSavedViews('not json')), '[]', '损坏 JSON → []')
  assert.equal(j(ctx.parseSavedViews('{"a":1}')), '[]', '非数组 → []')
  const mixed = JSON.stringify([
    { name: '高危待验', tab: 'findings', params: { state: 'verified', sev: 'critical' } },
    { name: '', tab: 'findings', params: {} },
    { name: '坏', tab: 'tools', params: { limit: 100 } },
    { name: '工具拒绝', tab: 'tools', params: { kind: 'tool-gate-deny' } },
    'junk',
  ])
  const parsed = ctx.parseSavedViews(mixed)
  assert.equal(parsed.length, 2, '只留合法视图(名/tab/params 值全字符串)')
  assert.equal(parsed[0].name, '高危待验')
  assert.equal(j(ctx.readSavedViews(ls)), '[]', '空存储读 []')
  assert.equal(ctx.writeSavedViews(ls, parsed), true)
  assert.equal(j(ctx.readSavedViews(ls)), j(parsed), '写后读回 round-trip')
  const many = Array.from({ length: 60 }, (_, i) => ({ name: `v${i}`, tab: 'audit', params: {} }))
  ctx.writeSavedViews(ls, many)
  assert.equal(ctx.readSavedViews(ls).length, 50, '上限 50 条')
  const dead = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
  assert.equal(j(ctx.readSavedViews(dead)), '[]', '存储不可读 → [] 不抛')
  assert.equal(ctx.writeSavedViews(dead, parsed), false, '存储不可写 → false 不抛')
})

test('client(p2-3): useSavedViews hook — 保存同名覆盖/删除/跨 scope 过滤/localStorage 持久化', () => {
  const { useState, reset } = makeStatefulHooks()
  const store = new Map()
  const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
  const { h } = makeH()
  const ctx = loadFragment('ui.js', { h, useState, useEffect: () => {}, useCallback: (f) => f, localStorage: ls })
  const render = () => { reset(); return ctx.useSavedViews('findings') }
  let hook = render()
  assert.equal(hook.views.length, 0)
  assert.equal(hook.saveView('', 'findings', {}), false, '空名不保存')
  assert.equal(hook.saveView('高危待验', 'findings', { state: 'verified', sev: 'critical' }), true)
  hook = render()
  assert.equal(hook.views.length, 1)
  assert.equal(hook.scopedViews.length, 1, '本 tab 可见')
  assert.equal(hook.saveView('高危待验', 'findings', { state: 'triaged' }), true, '同名同 tab 覆盖')
  hook = render()
  assert.equal(hook.views.length, 1, '覆盖不增条')
  assert.equal(hook.views[0].params.state, 'triaged')
  assert.equal(hook.saveView('工具拒绝', 'tools', { kind: 'tool-gate-deny' }), true)
  hook = render()
  assert.equal(hook.views.length, 2)
  assert.equal(hook.scopedViews.length, 1, '跨 tab 视图不在本 scope 内')
  assert.equal(JSON.parse(store.get('d2d-saved-views')).length, 2, 'localStorage 持久化(d2d- 前缀 key)')
  assert.equal(hook.deleteView('不存在', 'findings'), false)
  assert.equal(hook.deleteView('工具拒绝', 'tools'), true)
  hook = render()
  assert.equal(hook.views.length, 1)
})

test('client(p2-3): useColumnPrefs — 解析/可见列/grid 模板/全隐保一列/刷新记忆', () => {
  const cols = [
    { key: 'time', label: 'Time', width: '132px', defaultVisible: true },
    { key: 'action', label: 'Action', width: '150px', defaultVisible: true },
    { key: 'payload', label: 'Payload', width: 'minmax(0,1fr)', defaultVisible: false },
  ]
  const store = new Map()
  const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
  const { h } = makeH()
  const ctx = loadFragment('ui.js', { h, useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (f) => f, localStorage: ls })
  // 注: vm 片段返回的对象与测试 realm 原型不同, 跨 realm 一律用 JSON 串比对(既有测试同款避法)
  const j = (v) => JSON.stringify(v)
  assert.equal(j(ctx.parseColumnPrefs('{"time":false,"bogus":true,"payload":"x"}', cols)), '{"time":false,"action":true,"payload":false}', '未知键丢弃/非法值回落默认')
  assert.equal(j(ctx.parseColumnPrefs('broken', cols)), '{"time":true,"action":true,"payload":false}', '损坏 JSON 回落默认')
  assert.equal(ctx.buildGridTemplate(cols, { time: true, action: true, payload: false }), '132px 150px', 'grid 模板按可见列重算')
  assert.equal(ctx.buildGridTemplate(cols, { time: false, action: false, payload: true }), 'minmax(0,1fr)')
  const kept = ctx.toggleColumnPref({ time: true, action: false, payload: false }, cols, 'time')
  assert.equal(j(kept), '{"time":true,"action":false,"payload":false}', '隐藏最后一列可见列 → 原样返回')
  assert.equal(j(ctx.toggleColumnPref({ time: true, action: true, payload: false }, cols, 'time')), '{"time":false,"action":true,"payload":false}')
  assert.equal(j(ctx.toggleColumnPref({ time: true, action: false, payload: false }, cols, 'nope')), '{"time":true,"action":false,"payload":false}', '未知列不动')
  // hook: toggle 写 localStorage, 重建 hook(刷新)后记忆仍在
  const { useState, reset } = makeStatefulHooks()
  const { h: h2 } = makeH()
  const ctx2 = loadFragment('ui.js', { h: h2, useState, useEffect: () => {}, useCallback: (f) => f, localStorage: ls })
  const render = () => { reset(); return ctx2.useColumnPrefs('audit', cols) }
  const keysOf = (cp) => cp.visible.map((c) => c.key).join(',')
  let cp = render()
  assert.equal(keysOf(cp), 'time,action', '默认列(payload 默认隐藏)')
  assert.equal(cp.toggle('payload'), true)
  cp = render()
  assert.equal(keysOf(cp), 'time,action,payload')
  assert.equal(JSON.parse(store.get('d2d-cols-audit')).payload, true, '列偏好进 localStorage(d2d-cols- 前缀)')
  assert.equal(cp.toggle('time'), true)
  cp = render()
  assert.equal(cp.toggle('action'), true, '每次 toggle 都取最新渲染的闭包(过期闭包会丢上一次切换)')
  cp = render()
  assert.equal(keysOf(cp), 'payload', '逐列隐藏直至最后一列')
  assert.equal(cp.toggle('payload'), false, '最后一列拒绝隐藏')
  cp.reset()
  cp = render()
  assert.equal(keysOf(cp), 'time,action', '重置回默认')
  // 刷新记忆: 全新 hook 实例读同一存储
  const { useState: useState3, reset: reset3 } = makeStatefulHooks()
  const { h: h3 } = makeH()
  const ctx3 = loadFragment('ui.js', { h: h3, useState: useState3, useEffect: () => {}, useCallback: (f) => f, localStorage: ls })
  reset3()
  assert.equal(ctx3.useColumnPrefs('audit', cols).visible.map((c) => c.key).join(','), 'time,action', '重建后读存储=重置后默认')
})

test('client(p2-3): 键盘导航纯函数 — rovingTargetIndex/panelKeyAllowed/handleRovingKey', () => {
  const { h } = makeH()
  const ctx = loadFragment('ui.js', { h, useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (f) => f })
  const R = ctx.rovingTargetIndex
  assert.equal(R('j', 0, 5), 1)
  assert.equal(R('ArrowDown', 4, 5), 4, '末行钳位')
  assert.equal(R('k', 0, 5), 0, '首行钳位')
  assert.equal(R('ArrowUp', 3, 5), 2)
  assert.equal(R('Home', 3, 5), 0)
  assert.equal(R('End', 0, 5), 4)
  assert.equal(R('x', 2, 5), null)
  assert.equal(R('j', 0, 0), null, '空列表无目标')
  assert.equal(ctx.panelKeyAllowed({ key: 'j', target: { tagName: 'DIV' } }), true)
  assert.equal(ctx.panelKeyAllowed({ key: 'j', target: { tagName: 'INPUT' } }), false, '输入框内不接管 j')
  assert.equal(ctx.panelKeyAllowed({ key: 'j', target: { tagName: 'TEXTAREA' } }), false)
  assert.equal(ctx.panelKeyAllowed({ key: 'j', target: { tagName: 'DIV', isContentEditable: true } }), false)
  assert.equal(ctx.panelKeyAllowed({ key: 'j', metaKey: true, target: { tagName: 'DIV' } }), false, '修饰键不接管')
  let opened = 0
  const ev = (key, extra = {}) => ({ key, target: { tagName: 'DIV' }, currentTarget: { closest: () => null }, preventDefault: () => {}, ...extra })
  assert.equal(ctx.handleRovingKey(ev('Enter'), { index: 1, count: 5, onOpen: () => { opened++ } }), true)
  assert.equal(opened, 1)
  assert.equal(ctx.handleRovingKey(ev('Enter'), { index: 1, count: 5 }), false, '无 onOpen 不吞 Enter')
  const focused = []
  const nodes = [{ focus: () => focused.push(0) }, { focus: () => focused.push(1) }, { focus: () => focused.push(2) }]
  const evJ = ev('j', { currentTarget: { closest: () => ({ querySelectorAll: () => nodes }) } })
  assert.equal(ctx.handleRovingKey(evJ, { index: 0, count: 3, onOpen: () => {} }), true)
  assert.deepEqual(focused, [1], 'j 聚焦下一行')
  assert.equal(ctx.handleRovingKey(ev('k', { currentTarget: { closest: () => ({ querySelectorAll: () => nodes }) } }), { index: 0, count: 3, onOpen: () => {} }), false, '首行 k 不移动')
  assert.deepEqual(focused, [1])
  assert.equal(ctx.handleRovingKey({ key: 'j', target: { tagName: 'INPUT' }, currentTarget: null, preventDefault: () => {} }, { index: 0, count: 3, onOpen: () => {} }), false, '输入框内 j 不接管')
})

test('client(p2-3): useRovingNav — roving tabindex 0/-1 + Enter 开行 + j 移焦点', () => {
  const { useState, reset } = makeStatefulHooks()
  const { h } = makeH()
  const ctx = loadFragment('ui.js', { h, useState, useEffect: () => {}, useCallback: (f) => f })
  const opened = []
  const render = () => { reset(); return ctx.useRovingNav(3, (i) => opened.push(i)) }
  let nav = render()
  assert.equal(nav.activeIndex, 0)
  assert.equal(nav.rowProps(0).tabIndex, 0, '焦点行 tabIndex=0')
  assert.equal(nav.rowProps(1).tabIndex, -1, '其余行 tabIndex=-1')
  assert.equal(nav.rowProps(2)['data-d2d-nav'], true)
  nav.rowProps(1).onKeyDown({ key: 'Enter', target: { tagName: 'DIV' }, currentTarget: null, preventDefault: () => {} })
  assert.deepEqual(opened, [1], 'Enter 开第 1 行')
  nav.rowProps(1).onFocus()
  nav = render()
  assert.equal(nav.activeIndex, 1, 'onFocus 跟随焦点行')
  assert.equal(nav.rowProps(1).tabIndex, 0)
  const focused = []
  const nodes = [{ focus: () => focused.push(0) }, { focus: () => focused.push(1) }, { focus: () => focused.push(2) }]
  nav.rowProps(1).onKeyDown({ key: 'j', target: { tagName: 'DIV' }, currentTarget: { closest: () => ({ querySelectorAll: () => nodes }) }, preventDefault: () => {} })
  assert.deepEqual(focused, [2], 'j 移到下一行并聚焦')
})

test('client(p2-3): SavedViewsBar — 命名保存/应用 chip/删除/跨 tab 分组/空名提示', () => {
  const { useState, reset } = makeStatefulHooks()
  const { h, els } = makeH()
  const ctx = loadFragment('ui.js', { h, useState, useEffect: () => {}, useCallback: (f) => f })
  const views = [
    { name: '高危待验', tab: 'findings', params: { state: 'verified' } },
    { name: '工具拒绝', tab: 'tools', params: { kind: 'tool-gate-deny' } },
  ]
  const saved = [], applied = [], deleted = []
  const props = { scope: 'findings', views, onSave: (n) => { saved.push(n); return true }, onApply: (v) => applied.push(v), onDelete: (n, t) => { deleted.push([n, t]); return true } }
  const render = () => { reset(); els.length = 0; ctx.SavedViewsBar(props) }
  render()
  assert.ok(JSON.stringify(els).includes('保存视图'), '保存按钮在位')
  assert.ok(JSON.stringify(els).includes('高危待验'), '本 tab 预设 chip')
  assert.ok(JSON.stringify(els).includes('tools · 工具拒绝'), '跨 tab 预设带 tab 前缀')
  assert.ok(!JSON.stringify(els).includes('暂无保存的视图'), '有视图时无空态文案')
  const saveBtn = els.filter((e) => e.type === 'button').find((b) => JSON.stringify(b).includes('保存视图'))
  saveBtn.props.onClick()
  assert.equal(saved.length, 0, '空名不保存')
  render()
  assert.ok(JSON.stringify(els).includes('先给视图起个名字'), '空名提示')
  const input = els.find((e) => e.type === 'input')
  input.props.onChange({ target: { value: '待复核' } })
  render()
  assert.equal(els.find((e) => e.type === 'input').props.value, '待复核', '输入态落地')
  els.filter((e) => e.type === 'button').find((b) => JSON.stringify(b).includes('保存视图')).props.onClick()
  assert.deepEqual(saved, ['待复核'])
  render()
  assert.ok(JSON.stringify(els).includes('已保存「待复核」'), '保存成功提示')
  const applyBtn = els.filter((e) => e.type === 'button').find((b) => b.props.title === '应用视图「高危待验」')
  applyBtn.props.onClick()
  assert.deepEqual(applied.map((v) => v.name), ['高危待验'])
  const delBtn = els.filter((e) => e.type === 'button').find((b) => b.props['aria-label'] === '删除视图 高危待验')
  delBtn.props.onClick()
  assert.deepEqual(deleted, [['高危待验', 'findings']])
  const crossBtn = els.filter((e) => e.type === 'button').find((b) => b.props.title === '跳到 tools 页并应用该视图')
  crossBtn.props.onClick()
  assert.equal(applied[1].tab, 'tools', '跨 tab chip 应用原视图')
  reset(); els.length = 0
  ctx.SavedViewsBar({ scope: 'audit', views: [], onSave: () => true, onApply: () => {}, onDelete: () => true })
  assert.ok(JSON.stringify(els).includes('暂无保存的视图'), '空列表空态文案')
})

test('client(p2-3): ColumnPicker — 列开关 aria-pressed + 隐藏/显示文案 + 重置', () => {
  const { h, els } = makeH()
  const ctx = loadFragment('ui.js', { h, useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (f) => f })
  const cols = [
    { key: 'time', label: 'Time', width: '132px', defaultVisible: true },
    { key: 'action', label: 'Action', width: '150px', defaultVisible: true },
    { key: 'payload', label: 'Payload', width: 'minmax(0,1fr)', defaultVisible: true },
  ]
  const toggled = []
  let resetCalled = 0
  ctx.ColumnPicker({ columns: cols, prefs: { time: true, action: false, payload: true }, onToggle: (k) => toggled.push(k), onReset: () => { resetCalled++ } })
  const btns = els.filter((e) => e.type === 'button')
  assert.equal(btns.length, 4, '3 列开关 + 重置')
  assert.equal(btns[0].props['aria-pressed'], 'true')
  assert.equal(btns[1].props['aria-pressed'], 'false', '隐藏列 aria-pressed=false')
  assert.ok(JSON.stringify(btns[1]).includes('Action') && !JSON.stringify(btns[1]).includes('✓'), '隐藏列无 ✓ 前缀')
  assert.ok(JSON.stringify(btns[0]).includes('✓'), '可见列 ✓ 前缀')
  btns[1].props.onClick()
  assert.deepEqual(toggled, ['action'], '点开关回调带列 key')
  btns[3].props.onClick()
  assert.equal(resetCalled, 1, '重置回调')
})

test('client(p2-3): audit 保存视图 — 保存落盘/应用/非法 kind 降级提示/hash 同步 + 列选择记忆', async () => {
  const auditData = { events: [
    { ts: '2026-11-14T13:22:34', source: 'audit', kind: 'auth-fail', detail: { path: '/write/x', status: 403 } },
    { ts: '2026-11-14T13:00:00', source: 'transition', kind: 'transition', detail: { node_id: 'f-1', from_status: 'candidate', to_status: 'verified', actor: 'host', reason: 'r' } },
  ], total: 2, kinds: ['auth-fail', 'transition'] }
  const nav = []
  // 真 useAudit 跑(片段内声明遮蔽同名桩) — fetchApi 返 {audit} 形态, flush 后重渲染取数
  const flush = async () => { for (let i = 0; i < 3; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)) }
  // 实例 A: 保存当前视图
  const a = loadP23Fragments('view.audit.js', { fetchApi: async () => ({ audit: auditData }) })
  a.render(() => a.view.AuditView({ visible: true, routeParams: {}, navigate: (...x) => nav.push(x) }))
  await flush()
  a.render(() => a.view.AuditView({ visible: true, routeParams: {}, navigate: (...x) => nav.push(x) }))
  const barA = a.els.find((e) => e.type === a.ui.SavedViewsBar)
  assert.ok(barA, '保存视图栏 vnode 在位')
  assert.equal(barA.props.scope, 'audit')
  assert.equal(barA.props.views.length, 0, '初次无保存视图')
  assert.equal(barA.props.onSave('高危'), true)
  assert.equal(JSON.parse(a.store.get('d2d-saved-views')).length, 1)
  assert.equal(JSON.parse(a.store.get('d2d-saved-views'))[0].tab, 'audit')
  assert.equal(JSON.parse(a.store.get('d2d-saved-views'))[0].params.limit, '200', 'limit 进保存参数')
  // 实例 B: 预置非法 + 合法 kind 视图, 应用/列选择/roving
  const b = loadP23Fragments('view.audit.js', { fetchApi: async () => ({ audit: auditData }) }, {
    'd2d-saved-views': JSON.stringify([
      { name: '旧 kind', tab: 'audit', params: { kind: 'gone-kind', limit: '100' } },
      { name: '鉴权失败', tab: 'audit', params: { kind: 'auth-fail', limit: '500', q: 'write' } },
    ]),
  })
  const renderB = async (routeParams = {}) => { b.render(() => b.view.AuditView({ visible: true, routeParams, navigate: (...x) => nav.push(x) })); await flush(); b.render(() => b.view.AuditView({ visible: true, routeParams, navigate: (...x) => nav.push(x) })) }
  await renderB()
  const barB = b.els.find((e) => e.type === b.ui.SavedViewsBar)
  assert.equal(barB.props.views.length, 2, '预置视图读入')
  const navBefore = nav.length
  barB.props.onApply({ name: '旧 kind', tab: 'audit', params: { kind: 'gone-kind', limit: '100' } })
  await renderB()
  assert.ok(JSON.stringify(b.els).includes('kind「gone-kind」已失效，已显示全部'), '非法 kind 降级为全部并提示, 不静默丢筛选')
  assert.equal(JSON.stringify(nav[nav.length - 1]), JSON.stringify(['audit', { limit: '100' }]), 'hash 同步用校验后参数(失效 kind 不进 hash)')
  assert.ok(nav.length > navBefore, '应用写 hash')
  barB.props.onApply({ name: '鉴权失败', tab: 'audit', params: { kind: 'auth-fail', limit: '500', q: 'write' } })
  await renderB()
  assert.ok(!JSON.stringify(b.els).includes('已失效'), '合法 kind 应用无降级提示')
  assert.equal(JSON.stringify(nav[nav.length - 1]), JSON.stringify(['audit', { kind: 'auth-fail', limit: '500', q: 'write' }]), '合法视图全参数进 hash')
  const kindBtn = b.els.filter((e) => e.type === 'button').find((x) => JSON.stringify(x).includes('auth-fail'))
  assert.equal(kindBtn.props.style.borderColor, 'var(--d2d-ok)', '应用后 kind chip 高亮')
  // 列选择: 隐藏 Payload → 表头只剩 Time/Action, 且行 cols 跟随
  let picker = b.els.find((e) => e.type === b.ui.ColumnPicker)
  assert.ok(picker, '列选择器 vnode 在位')
  assert.equal(picker.props.onToggle('payload'), true)
  await renderB()
  const headerB = b.els.find((e) => e.type === 'div' && e.props.style?.gridTemplateColumns)
  assert.equal(headerB.props.style.gridTemplateColumns, '132px 150px', 'grid 模板按可见列重算')
  assert.ok(!JSON.stringify(headerB).includes('Payload') && JSON.stringify(headerB).includes('Time') && JSON.stringify(headerB).includes('Action'), '隐藏 Payload 后表头只剩 Time/Action')
  assert.deepEqual(JSON.parse(b.store.get('d2d-cols-audit')), { time: true, action: true, payload: false }, '列偏好记忆进 localStorage')
  picker = b.els.find((e) => e.type === b.ui.ColumnPicker)
  assert.equal(picker.props.onToggle('time'), true)
  await renderB()
  picker = b.els.find((e) => e.type === b.ui.ColumnPicker)
  assert.equal(picker.props.onToggle('action'), false, '最后一列拒绝隐藏')
  await renderB()
  const headerB2 = b.els.find((e) => e.type === 'div' && e.props.style?.gridTemplateColumns)
  assert.equal(headerB2.props.style.gridTemplateColumns, '150px', '守卫后仍剩 Action 列')
  // 清空搜索 → 回到 2 行, 再验 roving 非焦点行 -1
  const search = b.els.find((e) => e.type === 'input' && e.props.placeholder === '搜索 Event / Payload')
  search.props.onChange({ target: { value: '' } })
  await renderB()
  // roving: 首行 tabIndex=0, 次行 -1; Enter 开抽屉
  const rows = b.els.filter((e) => e.type === b.view.AuditRow)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].props.rowProps.tabIndex, 0, '焦点行 tabIndex=0')
  assert.equal(rows[1].props.rowProps.tabIndex, -1, '其余行 tabIndex=-1')
  rows[0].props.rowProps.onKeyDown({ key: 'Enter', target: { tagName: 'DIV' }, currentTarget: null, preventDefault: () => {} })
  await renderB()
  const sheet = b.els.find((e) => e.type === b.view.DetailSheet)
  assert.equal(sheet.props.item.kind, 'auth-fail', 'Enter 开首行抽屉(Esc 关复用 DetailSheet)')
  // 实例 C: hash 带入失效 kind → 词表到达后降级提示
  const c = loadP23Fragments('view.audit.js', { fetchApi: async () => ({ audit: auditData }) })
  c.render(() => c.view.AuditView({ visible: true, routeParams: { kind: 'gone-kind', limit: '100' }, navigate: () => {} }))
  await flush()
  c.render(() => c.view.AuditView({ visible: true, routeParams: { kind: 'gone-kind', limit: '100' }, navigate: () => {} }))
  await flush()
  c.render(() => c.view.AuditView({ visible: true, routeParams: { kind: 'gone-kind', limit: '100' }, navigate: () => {} }))
  assert.ok(JSON.stringify(c.els).includes('kind「gone-kind」已失效，已显示全部'), 'hash 深链失效 kind 同样降级提示')
})

test('client(p2-3): tools 保存视图 — 应用/跨 tab 跳转 + 列选择 + 行键盘导航', async () => {
  const tcData = { events: [
    { ts: '2026-11-14T03:22:00', kind: 'tool-gate-deny', worker: 'w1', ring: 'deep', tool: 'curl', reason: 'scope 外', command: '', extra: '' },
    { ts: '2026-11-14T03:23:00', kind: 'dispatch', worker: 'w2', ring: 'deep', tool: 'bash', reason: '', command: '', extra: '' },
  ], kinds: ['tool-gate-deny', 'dispatch'], toolTotals: [] }
  const nav = []
  // 真 useToolCalls 跑(片段内声明遮蔽同名桩) — fetchApi 返 {toolcalls} 形态, flush 后重渲染取数
  const flush = async () => { for (let i = 0; i < 3; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)) }
  const { ui, view, els, store, render } = loadP23Fragments('view.tools.js', {
    fetchApi: async () => ({ toolcalls: tcData }),
  }, {
    'd2d-saved-views': JSON.stringify([
      { name: '工具拒绝', tab: 'tools', params: { kind: 'tool-gate-deny', limit: '100', q: 'scope' } },
      { name: '高危待验', tab: 'findings', params: { state: 'verified' } },
    ]),
  })
  const renderTools = async (routeParams = {}) => { render(() => view.ToolsView({ visible: true, routeParams, navigate: (...x) => nav.push(x) })); await flush(); render(() => view.ToolsView({ visible: true, routeParams, navigate: (...x) => nav.push(x) })) }
  await renderTools()
  const bar = els.find((e) => e.type === ui.SavedViewsBar)
  assert.ok(bar, '保存视图栏 vnode 在位')
  assert.equal(bar.props.views.length, 2, '跨 tab 视图同栏可见')
  bar.props.onApply({ name: '工具拒绝', tab: 'tools', params: { kind: 'tool-gate-deny', limit: '100', q: 'scope' } })
  await renderTools()
  assert.equal(JSON.stringify(nav[nav.length - 1]), JSON.stringify(['tools', { kind: 'tool-gate-deny', limit: '100', q: 'scope' }]), '应用写 hash')
  const kindBtn = els.filter((e) => e.type === 'button').find((x) => JSON.stringify(x).includes('tool-gate-deny'))
  assert.equal(kindBtn.props.style.borderColor, 'var(--d2d-ok)', '应用后 kind chip 高亮')
  // 跨 tab: 应用 findings 视图 → 跳 findings(不改本页态)
  bar.props.onApply({ name: '高危待验', tab: 'findings', params: { state: 'verified' } })
  assert.equal(JSON.stringify(nav[nav.length - 1]), JSON.stringify(['findings', { state: 'verified' }]), '跨 tab 恢复走 navigate')
  // 列选择: 隐藏 Worker → 表头与 grid 模板跟随
  let picker = els.find((e) => e.type === ui.ColumnPicker)
  assert.equal(picker.props.onToggle('worker'), true)
  await renderTools()
  const header = els.find((e) => e.type === 'div' && e.props.style?.gridTemplateColumns?.includes('minmax(0,1fr)'))
  assert.equal(header.props.style.gridTemplateColumns, '100px 190px minmax(0,1fr)', 'grid 模板按可见列重算')
  assert.ok(!JSON.stringify(header).includes('Worker'), '隐藏 Worker 后表头无该列')
  assert.equal(JSON.parse(store.get('d2d-cols-tools')).worker, false, '列偏好记忆进 localStorage')
  // roving + Enter 开抽屉(q=scope 过滤后剩 1 行)
  const rows = els.filter((e) => e.type === view.ToolEventRow)
  assert.equal(rows.length, 1, 'q=scope 过滤后剩 1 行')
  assert.equal(rows[0].props.rowProps.tabIndex, 0)
  rows[0].props.rowProps.onKeyDown({ key: 'Enter', target: { tagName: 'DIV' }, currentTarget: null, preventDefault: () => {} })
  await renderTools()
  const sheet = els.find((e) => e.type === view.DetailSheet)
  assert.equal(sheet.props.item.kind, 'tool-gate-deny', 'Enter 开行抽屉')
  // hash 带入失效 kind → 降级提示
  const c = loadP23Fragments('view.tools.js', { fetchApi: async () => ({ toolcalls: tcData }) })
  c.render(() => c.view.ToolsView({ visible: true, routeParams: { kind: 'gone-kind' }, navigate: () => {} }))
  await flush()
  c.render(() => c.view.ToolsView({ visible: true, routeParams: { kind: 'gone-kind' }, navigate: () => {} }))
  await flush()
  c.render(() => c.view.ToolsView({ visible: true, routeParams: { kind: 'gone-kind' }, navigate: () => {} }))
  assert.ok(JSON.stringify(c.els).includes('kind「gone-kind」已失效，已显示全部'), 'hash 深链失效 kind 同样降级提示')
})

test('client(p2-3): findings 保存视图 — 跨 tab 恢复 + 非法值降级提示 + 卡片键盘属性', () => {
  const snap = {
    findings: {
      byState: { candidate: 1, triaged: 0, verified: 1, isolated: 0, reported: 0, accepted: 0, rejected: 1, 'needs-scope': 0 },
      macro: { active: 1, verified: 1, delivered: 0, 'needs-scope': 0, rejected: 1 },
      list: [
        { id: 'f1', title: 'SQLi', severity: 'critical', state: 'verified', cvss: 9.8 },
        { id: 'f2', title: 'XSS', severity: 'high', state: 'candidate', cvss: 6.1 },
        { id: 'f3', title: 'Info leak', severity: 'low', state: 'rejected', cvss: 2.0 },
      ],
    },
    counts: { findings: 3 }, quarantine: [],
  }
  const nav = []
  const { ui, view, els, store, render } = loadP23Fragments('view.findings.js', {
    useSnapshot: () => ({ snap, err: null, refresh: () => {} }),
    SevBadge: function SevBadge() {},
  }, {
    'd2d-saved-views': JSON.stringify([
      { name: '高危待验', tab: 'findings', params: { state: 'verified', sev: 'critical,high' } },
      { name: '工具拒绝', tab: 'tools', params: { kind: 'tool-gate-deny' } },
    ]),
  })
  const renderFindings = (routeParams = {}) => render(() => view.FindingsView({ visible: true, routeParams, navigate: (...x) => nav.push(x) }))
  renderFindings()
  const bar = els.find((e) => e.type === ui.SavedViewsBar)
  assert.ok(bar, '保存视图栏在位')
  assert.equal(bar.props.views.length, 2, '跨 tab 视图同栏可见')
  bar.props.onApply({ name: '高危待验', tab: 'findings', params: { state: 'verified', sev: 'critical,high' } })
  renderFindings()
  assert.equal(JSON.stringify(nav[nav.length - 1]), JSON.stringify(['findings', { state: 'verified', sev: 'critical,high' }]), '应用即写 hash(state/sev 终态 key 直接复用)')
  assert.ok(JSON.stringify(els).includes('已选 verified × critical × high'), '筛选态落地')
  const cards = els.filter((e) => e.type === view.FindingCard)
  assert.ok(cards.length >= 2, '筛选结果 + 看板列均有卡片 vnode')
  assert.ok(cards.every((c) => typeof c.props.navIndex === 'number' && typeof c.props.navCount === 'number'), '卡片均带同列内导航序号')
  bar.props.onApply({ name: '坏视图', tab: 'findings', params: { state: 'bogus', sev: 'critical,nope' } })
  renderFindings()
  assert.ok(JSON.stringify(els).includes('state=bogus') && JSON.stringify(els).includes('sev=nope'), '非法值逐项提示, 不静默丢筛选')
  assert.ok(JSON.stringify(els).includes('已选 critical'), '合法部分仍应用')
  assert.equal(JSON.stringify(nav[nav.length - 1]), JSON.stringify(['findings', { sev: 'critical' }]), '非法值不进 hash')
  bar.props.onApply({ name: '工具拒绝', tab: 'tools', params: { kind: 'tool-gate-deny' } })
  assert.equal(JSON.stringify(nav[nav.length - 1]), JSON.stringify(['tools', { kind: 'tool-gate-deny' }]), '跨 tab 恢复走 navigate')
  renderFindings()
  const bar2 = els.find((e) => e.type === ui.SavedViewsBar)
  assert.equal(bar2.props.onSave('待复核'), true, '保存当前视图')
  const saved = JSON.parse(store.get('d2d-saved-views'))
  assert.ok(saved.some((v) => v.name === '待复核' && v.tab === 'findings' && v.params.sev === 'critical'), '保存=命名了的 hash 参数组合')
})

test('client(p2-3): FindingCard 键盘导航 — tabIndex/aria-label/j/k/Enter, rejected 卡不可聚焦', () => {
  const { h: h2 } = makeH()
  const ui = loadFragment('ui.js', { h: h2, useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (f) => f })
  const { h, els } = makeH()
  const ctx = loadFragment('view.findings.js', {
    h, useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect: () => {},
    postJson: async () => ({}), fetchApi: async () => ({}),
    sevColor: () => 'var(--x)', fmtClock: () => '03:00',
    Card: function Card() {}, Style: () => null, SevBadge: function SevBadge() {},
    ...panelStubs(),
    handleRovingKey: ui.handleRovingKey,
  })
  let toggled = 0
  const f = { id: 'f1', title: 'SQLi in /login', severity: 'critical', state: 'verified', cvss: 9.8 }
  ctx.FindingCard({ f, expanded: false, onToggle: () => { toggled++ }, refresh: () => {}, navIndex: 0, navCount: 3 })
  const card = els[els.length - 1]
  assert.equal(card.props.tabIndex, 0, '卡片 tabIndex=0')
  assert.ok(String(card.props.className ?? '').includes('d2d-focusable'), '焦点描边类')
  assert.equal(card.props.role, 'button')
  assert.ok(String(card.props['aria-label']).includes('SQLi in /login') && String(card.props['aria-label']).includes('critical') && String(card.props['aria-label']).includes('verified'), 'aria-label=标题·severity·state')
  assert.equal(typeof card.props.onKeyDown, 'function')
  card.props.onKeyDown({ key: 'Enter', target: { tagName: 'DIV' }, currentTarget: null, preventDefault: () => {} })
  assert.equal(toggled, 1, 'Enter 开合')
  const focused = []
  const nodes = [{ focus: () => focused.push(0) }, { focus: () => focused.push(1) }]
  card.props.onKeyDown({ key: 'j', target: { tagName: 'DIV' }, currentTarget: { closest: () => ({ querySelectorAll: () => nodes }) }, preventDefault: () => {} })
  assert.deepEqual(focused, [1], 'j 移到同列下一卡')
  els.length = 0
  ctx.FindingCard({ f, expanded: false, onToggle: () => {}, refresh: () => {} })
  assert.equal(els[els.length - 1].props.tabIndex, undefined, '无 nav 时不加 tabIndex(兼容旧调用)')
  assert.equal(els[els.length - 1].props.onKeyDown, undefined)
  els.length = 0
  ctx.FindingCard({ f: { ...f, state: 'rejected' }, expanded: false, onToggle: () => {}, refresh: () => {}, navIndex: 0, navCount: 1 })
  assert.equal(els[els.length - 1].props.tabIndex, undefined, 'rejected 卡不进 Tab 序')
  assert.equal(els[els.length - 1].props.onClick, undefined, 'rejected 卡不可点')
})

test('client(p2-3): audit/tools 行键盘导航 — roving 属性透传 + aria-label + Enter 开抽屉', () => {
  const panelStub = { muted: () => ({ style: {} }), chip: (e) => ({ style: e ?? {} }), btn: (e) => ({ style: e ?? {} }), input: (e) => ({ style: e ?? {} }), mono: { style: {} }, root: {}, card: { style: {} }, cardTitle: { style: {} }, chipTone: (tone, e) => ({ style: { ...(e ?? {}) } }) }
  const { h, els } = makeH()
  const ctx = loadFragment('view.audit.js', {
    h, useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (f) => f, panel: panelStub,
  })
  let opened = null
  const rowProps = { tabIndex: 0, 'data-d2d-nav': true, onFocus: () => {}, onKeyDown: (ev) => { if (ev.key === 'Enter') opened = 'audit' } }
  ctx.AuditRow({ e: { ts: '2026-11-14T13:22:34', source: 'audit', kind: 'auth-fail', detail: {} }, onOpen: (e) => { opened = e.kind }, rowProps })
  const root = els[els.length - 1]
  assert.equal(root.props.tabIndex, 0, 'roving tabIndex 透传')
  assert.equal(root.props['data-d2d-nav'], true)
  assert.ok(String(root.props['aria-label']).includes('auth-fail'), '行 aria-label 带 kind')
  assert.ok(String(root.props.className).includes('d2d-focusable'))
  root.props.onKeyDown({ key: 'Enter' })
  assert.equal(opened, 'audit', '行 Enter 回调透传')
  els.length = 0
  ctx.AuditRow({ e: { ts: '2026-11-14T13:22:34', source: 'audit', kind: 'auth-fail', detail: {} }, onOpen: () => {} })
  assert.equal(els[els.length - 1].props.tabIndex, undefined, '无 rowProps 时不加 tabIndex(兼容旧调用)')
  const { h: h2, els: els2 } = makeH()
  const c2 = loadFragment('view.tools.js', {
    h: h2, useState: (v) => [v, () => {}], useEffect: () => {}, useCallback: (f) => f, panel: panelStub, fmtClock: () => '03:00',
  })
  c2.ToolEventRow({ e: { ts: '2026-11-14T03:22:00', kind: 'tool-gate-deny', worker: 'w1', ring: 'deep', tool: 'curl', reason: '', command: '', extra: '' }, onOpen: () => {}, rowProps: { tabIndex: -1, 'data-d2d-nav': true, onKeyDown: () => {} } })
  const root2 = els2[els2.length - 1]
  assert.equal(root2.props.tabIndex, -1, '非焦点行 tabIndex=-1')
  assert.ok(String(root2.props['aria-label']).includes('tool-gate-deny'), '工具行 aria-label 带 kind')
})

test('client(p2-3): 约定 grep — 共享 helper key 全 d2d- 前缀/焦点描边走 --d2d-brand/视图不直读 localStorage', () => {
  const uiSrc = fs.readFileSync(path.join(FRAG_DIR, 'ui.js'), 'utf8')
  const tail = uiSrc.slice(uiSrc.indexOf('── P2-3/P3 共享 helper'))
  assert.ok(tail.includes("const SAVED_VIEWS_KEY = 'd2d-saved-views'"), '保存视图 key d2d- 前缀')
  assert.ok(tail.includes('`d2d-cols-${viewKey}`'), '列偏好 key d2d- 前缀')
  assert.ok(tail.includes('.d2d-focusable:focus-visible{outline:2px solid var(--d2d-brand);outline-offset:2px}'), '焦点描边=--d2d-brand')
  assert.ok(!/animation:[^;]*\b(0?\.\d+s|\d+ms)\b/.test(tail), '共享 helper 节零新增动效时长(只用 120/150/200ms 三档, 本节不引入新时长)')
  for (const f of ['view.audit.js', 'view.tools.js', 'view.findings.js']) {
    const src = fs.readFileSync(path.join(FRAG_DIR, f), 'utf8')
    assert.ok(!src.includes('localStorage'), `${f} 不直读 localStorage(走 ui.js 共享 hook)`)
  }
  for (const fn of ['function useSavedViews', 'function SavedViewsBar', 'function useColumnPrefs', 'function ColumnPicker', 'function useRovingNav', 'function handleRovingKey', 'function FocusStyle']) {
    assert.ok(uiSrc.includes(fn), `共享 helper ${fn} 在 ui.js 尾部`)
  }
  for (const f of ['view.audit.js', 'view.tools.js']) {
    const src = fs.readFileSync(path.join(FRAG_DIR, f), 'utf8')
    assert.ok(src.includes('useSavedViews(') && src.includes('useColumnPrefs(') && src.includes('useRovingNav('), `${f} 接入三共享 hook`)
    assert.ok(src.includes('h(SavedViewsBar') && src.includes('h(ColumnPicker') && src.includes('h(FocusStyle'), `${f} 渲染共享栏/选择器/焦点样式`)
  }
  const fSrc = fs.readFileSync(path.join(FRAG_DIR, 'view.findings.js'), 'utf8')
  assert.ok(fSrc.includes('useSavedViews(') && fSrc.includes('h(SavedViewsBar') && fSrc.includes('handleRovingKey('), 'findings 接入保存视图 + 键盘导航')
})
