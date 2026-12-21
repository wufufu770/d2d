    // ══════════ view.flows.js — P2-2 桑基流量表 tab: from→to×count 表格(新 tab, 不进 viz tab) ══════════
    // 数据面: GET /d2d/api/transition-flows?days=(host 半 readTransitionFlows, 500ms 微缓存)。
    // 取数一次(family=all) + 家族过滤全在 client 侧(桑基 SankeyCard 同款 FLOW_FAMILIES),
    // 切家族不重取; 行点击 → navigate('findings', {state: to}) 跨页过滤(仅漏洞家族且 to 为 finding 态,
    // FINDING_STATES 白名单在 view.findings.js; 经验/前沿行不可点, 不造非法过滤)。
    // ORDER 语义: 本片段在 view.viz.js 之后, 复用其顶层 FLOW_FAMILIES/FLOW_FAMILY_LABEL/
    // VIZ_WINDOWS(不 import、不改 view.viz.js 本身); 在 view.main.js/router.js 之前, 供 MAIN_TABS 与 tab 注册引用。
    const FLOWS_POLL_MS = 5000 // viz/audit 同档低频轮询(流量按历史事件聚合, 变化频率低)
    const FLOWS_WINDOW_KEY = 'd2d-flows-window-days'

    /** 流量取数: visible 门控 + setTimeout 链式(不堆积) + AbortSignal; days 变化才重取, 家族切换不重取。 */
    function useFlows(visible, days) {
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      useEffect(() => {
        if (!visible) return
        const ac = new AbortController()
        let alive = true
        let t = null
        const tick = async () => {
          try {
            const j = await fetchApi(`transition-flows?days=${encodeURIComponent(days)}`, { signal: ac.signal })
            if (alive) { setData(j?.flows ?? null); setErr(null) }
          } catch (e) {
            if (alive && e?.name !== 'AbortError') setErr(e)
          } finally {
            if (alive && !ac.signal.aborted) t = setTimeout(tick, FLOWS_POLL_MS)
          }
        }
        void tick()
        return () => { alive = false; ac.abort(); if (t) clearTimeout(t) }
      }, [visible, days])
      return { flows: data, err }
    }

    /** 家族过滤(纯函数): 同窗口同家族的桑基边数 = 表行数; 按 count 降序(与 host 聚合序一致, 防御性再排)。 */
    function filterFlowsByFamily(links, family) {
      const rows = (links ?? []).filter((l) => family === 'all' || l.family === family)
      return rows.slice().sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
    }

    /** 流量表行(grid: 1fr 来源 | 1fr 去向 | 64px 次数 | 76px 家族)。
     *  仅漏洞家族且 to 为 finding 态才可点(跨页过滤 findings state); 其余行仅展示
     *  (title 写明原因, 不造非法过滤 — 前沿 proposed→accepted 的 accepted 与 finding 态重名但语义不同)。 */
    function FlowsRow({ link, onPick }) {
      const clickable = link.family === 'finding' && typeof FINDING_STATES !== 'undefined' && FINDING_STATES.includes(link.to)
      const row = h('div', {
        className: clickable ? 'd2d-tablerow' : undefined,
        onClick: clickable ? () => onPick?.(link) : undefined,
        title: clickable ? `查看 findings · ${link.to} 态` : '仅漏洞家族行可跨页过滤 findings',
        style: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) 64px 76px', gap: '8px', alignItems: 'center',
          padding: '5px 8px', borderRadius: '6px', minWidth: 0, cursor: clickable ? 'pointer' : 'default' } },
        h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, link.from),
        h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, link.to),
        h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', fontWeight: 600, textAlign: 'right' } }, String(link.count ?? 0)),
        h('span', { ...panel.muted(0.6), style: { fontSize: '10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, FLOW_FAMILY_LABEL[link.family] ?? link.family))
      return row
    }

    /** 流量表(纯渲染): 行数 = 同窗口同家族的桑基边数; 空态直说, 不造数据。 */
    function FlowsTable({ flows, family, onRowClick }) {
      const rows = filterFlowsByFamily(flows?.links, family)
      const total = rows.reduce((s, l) => s + (l.count ?? 0), 0)
      return h('div', null,
        h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) 64px 76px', gap: '8px', padding: '6px 8px', borderBottom: '1px solid var(--d2d-line)', color: 'var(--d2d-text-lo)', fontSize: '10px' } },
          h('span', null, '来源'), h('span', null, '去向'), h('span', { style: { textAlign: 'right' } }, '次数'), h('span', null, '家族')),
        h('div', { className: 'd2d-rows', style: { display: 'flex', flexDirection: 'column', gap: '1px', maxHeight: '420px', overflowY: 'auto', paddingRight: '2px' } },
          rows.length
            ? rows.map((l, i) => h(FlowsRow, { key: `${l.family}:${l.from}→${l.to}:${i}`, link: l, onPick: onRowClick }))
            : h(EmptyState, { title: `${flows?.windowDays ?? '?'} 天窗口内无迁移事件`, hint: '转态事件产生后按 from → to 聚合出现在这里' })),
        h('div', { ...panel.muted(0.45), style: { marginTop: '4px' } }, `${flows?.windowDays ?? '?'} 天 · 边 ${rows.length} · 共 ${total} 次迁移`))
    }

    /** 流量表 tab 容器: 家族 chips(client 侧过滤, 不重取) + 时间窗 chips(localStorage 记忆; 服务端钳位 1..90 天)。
     *  行点击 → navigate('findings', {state: to})(仅 finding 态行; navigate 缺席如侧栏直挂时行仅展示不抛)。 */
    function FlowsView({ visible, navigate }) {
      const [family, setFamily] = useState('all')
      const [days, setDays] = useState(() => {
        try { return VIZ_WINDOWS.includes(Number(localStorage.getItem(FLOWS_WINDOW_KEY))) ? Number(localStorage.getItem(FLOWS_WINDOW_KEY)) : 14 } catch { return 14 }
      })
      const { flows, err } = useFlows(visible, days)
      const onRowClick = (link) => { if (navigate && link.family === 'finding' && FINDING_STATES.includes(link.to)) navigate('findings', { state: link.to }) }
      const onWindow = (d) => { try { localStorage.setItem(FLOWS_WINDOW_KEY, String(d)) } catch { /* 已记因: localStorage 不可用时窗口仅内存态生效 */ } setDays(d) }
      return h('div', panel.root, Style(),
        h(Card, {
          title: '流量表', icon: 'chart',
          extra: err
            ? h('span', { ...panel.muted(0.5), style: { color: 'var(--d2d-sev-high)', fontSize: '10px' } }, '不可用')
            : h('span', panel.muted(0.45), `${flows?.links?.length ?? 0} 边`),
        },
          h('div', { style: { display: 'flex', gap: '5px', marginBottom: '6px', flexWrap: 'wrap', alignItems: 'center' } },
            FLOW_FAMILIES.map((f) => h('button', {
              key: f, ...panel.btn(family === f ? { borderColor: 'var(--d2d-brand)', color: 'var(--d2d-brand)' } : {}),
              onClick: () => setFamily(f),
            }, FLOW_FAMILY_LABEL[f])),
            h('span', { ...panel.muted(0.55), style: { fontSize: '10px', marginLeft: '8px' } }, '时间窗'),
            VIZ_WINDOWS.map((d) => h('button', {
              key: d, ...panel.btn(days === d ? { borderColor: 'var(--d2d-brand)' } : {}),
              onClick: () => onWindow(d),
            }, `${d}d`))),
          (flows?.degraded ?? []).map((d, i) => h('span', { key: i, ...panel.chip({ borderColor: 'var(--d2d-warn)' }) }, d)),
          err
            ? h('div', panel.muted(0.45), '拉取失败')
            : h(FlowsTable, { flows, family, onRowClick })))
    }
