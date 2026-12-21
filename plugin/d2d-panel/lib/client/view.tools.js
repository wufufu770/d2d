    // ══════════ view.tools.js — T3-3-2 工具调用明细 tab: run-log 全事件投影 + per-worker 工具量 ══════════
    // 数据面: GET /d2d/api/toolcalls(fail-soft 文件面; eng 缺省=selected)。kind 过滤/limit 走服务端
    // 钳位(1..600); 坏行 host 侧跳过。轮询 3s(调度事件是活跃面)。
    const TOOLS_POLL_MS = 3000
    const TOOLS_LIMITS = [100, 200, 400]
    const TOOLS_KIND_WARN = ['tool-gate-deny', 'scope-denied-terminal', 'quota-fail-stop', 'crash', 'tool-output-truncated']

    function useToolCalls(visible, kind, limit) {
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      const [rev, setRev] = useState(0)
      useEffect(() => {
        if (!visible) return undefined
        // E40-C1: setTimeout 链式(不堆积) + AbortSignal
        const ac = new AbortController()
        let alive = true
        let t = null
        const tick = async () => {
          try {
            const j = await fetchApi(`toolcalls?limit=${encodeURIComponent(limit)}${kind ? `&kind=${encodeURIComponent(kind)}` : ''}`, { signal: ac.signal })
            if (alive) { setData(j); setErr(null) }
          } catch (e) {
            if (alive && e?.name !== 'AbortError') setErr(e)
          } finally {
            if (alive && !ac.signal.aborted) t = setTimeout(tick, TOOLS_POLL_MS)
          }
        }
        void tick()
        return () => { alive = false; ac.abort(); if (t) clearTimeout(t) }
      }, [visible, kind, limit, rev])
      return { tc: data?.toolcalls ?? null, err, refresh: () => setRev((r) => r + 1) }
    }

    // ── P2-3/P3: tools 列定义 + 保存视图参数(纯函数, 供单测直驱) ──
    const TOOLS_COLUMNS = [
      { key: 'time', label: 'Time', width: '100px', defaultVisible: true },
      { key: 'action', label: 'Action', width: '190px', defaultVisible: true },
      { key: 'worker', label: 'Worker', width: '140px', defaultVisible: true },
      { key: 'data', label: 'Data', width: 'minmax(0,1fr)', defaultVisible: true },
    ]
    // 保存视图参数 = {kind?, limit, q?}(字符串形态, 与 hash 参数同构); limit 非法值回落 200。
    function parseToolsViewParams(params = {}) {
      const kind = typeof params?.kind === 'string' ? params.kind : ''
      const limit = TOOLS_LIMITS.includes(Number(params?.limit)) ? Number(params.limit) : 200
      const q = typeof params?.q === 'string' ? params.q : ''
      return { kind, limit, q }
    }
    function buildToolsViewParams({ kind, limit, q } = {}) {
      const out = {}
      if (kind) out.kind = kind
      if (limit != null) out.limit = String(limit)
      if (q) out.q = q
      return out
    }
    /** kind 失效降级(不静默丢筛选): 词表内保留, 词表外回落全部并给提示。 */
    function validateToolsKind(kind, kinds) {
      if (!kind) return { kind: '', notice: null }
      if ((kinds ?? []).includes(kind)) return { kind, notice: null }
      return { kind: '', notice: `kind「${kind}」已失效，已显示全部` }
    }

    /** B10 事件行(结构化表格 grid 按可见列重算; 整行点击 → DetailSheet)。
     *  cols 缺省全列(旧调用兼容); rowProps=useRovingNav 行属性(roving tabindex + j/k/Enter)。 */
    function ToolEventRow({ e, onOpen, cols, rowProps }) {
      const warn = TOOLS_KIND_WARN.some((k) => String(e.kind).includes(k))
      const detail = [e.reason, e.tool, e.command, e.extra].filter(Boolean).join(' · ')
      const visible = cols ?? TOOLS_COLUMNS
      const cells = {
        time: h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', color: 'var(--d2d-text-lo)' } }, fmtClock(e.ts)),
        action: h('span', panel.chipTone(warn ? 'danger' : 'neutral'), e.kind),
        worker: h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--d2d-text-mid)' }, title: `${e.worker} · ring ${e.ring} · ${e.model}` }, e.worker || '—'),
        data: h('span', { style: { fontSize: '11px', color: 'var(--d2d-text-mid)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, detail || '—'),
      }
      return h('div', {
        className: 'd2d-tablerow d2d-focusable', ...(rowProps ?? {}),
        onClick: () => onOpen?.(e), title: detail,
        'aria-label': `${e.kind} · ${e.worker || '—'}`,
        style: {
          display: 'grid', gridTemplateColumns: visible.map((c) => c.width).join(' ') || '100px 190px 140px minmax(0,1fr)',
          gap: '8px', alignItems: 'center', padding: '5px 8px', borderRadius: '6px', minWidth: 0,
        },
      }, visible.map((c) => cells[c.key]))
    }

    /** 工具调用明细 tab 容器: 搜索+kind chips(服务端词表)+limit+结构化表格+DetailSheet+工具量榜。
     *  P2-3/P3: 保存视图(kind/limit/q 命名组合; kind 失效降级为全部并提示; 应用/保存时同步进 hash) +
     *  列选择(tools 表) + 键盘导航(useRovingNav; Esc 关详情复用 DetailSheet)。
     *  注意: hooks 全在 early return 之前(hook 序稳定)。 */
    function ToolsView({ visible, routeParams, navigate }) {
      const initial = parseToolsViewParams(routeParams ?? {})
      // kind 初值走 pendingKind: 词表未到前不拿可疑 kind 问服务端, 词表到达后校验再落。
      const [kind, setKind] = useState('')
      const [pendingKind, setPendingKind] = useState(initial.kind || null)
      const [limit, setLimit] = useState(initial.limit)
      const [q, setQ] = useState(initial.q)
      const [sheet, setSheet] = useState(null)
      const [notice, setNotice] = useState(null)
      const { tc, err, refresh } = useToolCalls(visible, kind, limit)
      const { views, saveView, deleteView } = useSavedViews('tools')
      const colPrefs = useColumnPrefs('tools', TOOLS_COLUMNS)
      useEffect(() => {
        if (pendingKind == null) return
        const kinds = tc?.kinds ?? []
        if (!kinds.length) return
        const v = validateToolsKind(pendingKind, kinds)
        setKind(v.kind)
        if (v.notice) setNotice(v.notice)
        setPendingKind(null)
      }, [pendingKind, tc?.kinds])
      const pickKind = (k) => { setKind(kind === k ? '' : k); setPendingKind(null); setNotice(null) }
      const applyView = (view) => {
        if (!view) return
        if (view.tab && view.tab !== 'tools') {
          if (typeof navigate === 'function') navigate(view.tab, view.params ?? {})
          else setNotice(`视图「${view.name}」属于 ${view.tab} 页，侧栏 tab 下无法跨页跳转`)
          return
        }
        const p = parseToolsViewParams(view.params ?? {})
        setLimit(p.limit)
        setQ(p.q)
        setNotice(null)
        const kinds = tc?.kinds ?? []
        if (kinds.length) {
          const v = validateToolsKind(p.kind, kinds)
          setKind(v.kind)
          if (v.notice) setNotice(v.notice)
          setPendingKind(null)
          if (typeof navigate === 'function') navigate('tools', buildToolsViewParams({ kind: v.kind, limit: p.limit, q: p.q }))
        } else {
          setKind('')
          setPendingKind(p.kind || null)
          if (typeof navigate === 'function') navigate('tools', buildToolsViewParams(p))
        }
      }
      const events = (tc?.events ?? []).filter((e) => {
        if (!q.trim()) return true
        const blob = `${e.kind} ${e.worker} ${e.tool} ${e.reason} ${e.command} ${e.extra}`.toLowerCase()
        return q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => blob.includes(t))
      })
      const nav = useRovingNav(events.length, (i) => setSheet(events[i]))
      if (err && !tc) return h(FailClosedBanner, { err, onRetry: refresh })
      return h('div', panel.root, Style(), h(FocusStyle, null),
        h(Card, {
          title: '工具调用', icon: 'terminal',
          extra: err
            ? h('span', { ...panel.muted(0.5), style: { color: 'var(--d2d-sev-high)', fontSize: '10px' } }, '不可用')
            : h('span', panel.muted(0.45), `${tc?.events?.length ?? 0}`),
        },
          h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
            h('div', { style: { position: 'relative', display: 'inline-flex', alignItems: 'center', flex: '1 1 180px', minWidth: '150px' } },
              h('span', { style: { position: 'absolute', left: '8px', display: 'inline-flex', color: 'var(--d2d-text-lo)', pointerEvents: 'none' } }, h(IconSearch, { size: 13 })),
              h('input', { ...panel.input({ flex: 1 }), style: { ...panel.input({ flex: 1 }).style, paddingLeft: '28px' },
                placeholder: '搜索 Tool / Worker / Reason', value: q, onChange: (ev) => setQ(ev.target.value) })),
            h('span', { ...panel.muted(0.5), style: { marginLeft: 'auto', flex: '0 0 auto' } }, '行数'),
            TOOLS_LIMITS.map((n) => h('button', {
              key: n, ...panel.btn(limit === n ? { borderColor: 'var(--d2d-ok)', color: 'var(--d2d-ok)' } : {}),
              onClick: () => setLimit(n),
            }, String(n)))),
          h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } },
            h('button', { ...panel.btn(!kind ? { borderColor: 'var(--d2d-ok)', color: 'var(--d2d-ok)' } : {}), onClick: () => pickKind('') }, '全部'),
            (tc?.kinds ?? []).slice(0, 12).map((k) => h('button', {
              key: k, ...panel.btn(kind === k ? { borderColor: 'var(--d2d-ok)', color: 'var(--d2d-ok)' } : {}),
              onClick: () => pickKind(k),
            }, k))),
          h(SavedViewsBar, {
            scope: 'tools', views,
            onSave: (name) => saveView(name, 'tools', buildToolsViewParams({ kind, limit, q })),
            onApply: applyView,
            onDelete: (name, tab) => deleteView(name, tab),
          }),
          h(ColumnPicker, { columns: TOOLS_COLUMNS, prefs: colPrefs.prefs, onToggle: colPrefs.toggle, onReset: colPrefs.reset }),
          notice ? h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
            h('div', { ...panel.chip({ borderColor: 'var(--d2d-warn)' }) }, notice),
            h('button', { ...panel.btn(), onClick: () => setNotice(null) }, '知道了')) : null,
          (tc?.degraded ?? []).map((d, i) => h('div', { key: i, ...panel.chip({ borderColor: 'var(--d2d-warn)' }) }, d)),
          h('div', { style: { display: 'grid', gridTemplateColumns: colPrefs.gridTemplate, gap: '8px', padding: '6px 8px', borderBottom: '1px solid var(--d2d-line)', color: 'var(--d2d-text-lo)', fontSize: '10px' } },
            colPrefs.visible.map((c) => h('span', { key: c.key }, c.label))),
          h('div', { 'data-d2d-navlist': true, style: { display: 'flex', flexDirection: 'column', gap: '1px', maxHeight: '360px', overflowY: 'auto', paddingRight: '2px' } },
            events.length
              ? events.map((e, i) => h(ToolEventRow, { key: `${e.ts}:${i}`, e, onOpen: setSheet, cols: colPrefs.visible, rowProps: nav.rowProps(i) }))
              : h('div', panel.muted(0.45), err ? '拉取失败' : '无事件')),
          h(DetailSheet, { item: sheet, onClose: () => setSheet(null), title: 'Tool Execution Detail' })),
        h(Card, { title: '工具量榜', icon: 'chart' },
          (tc?.toolTotals ?? []).length
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
              tc.toolTotals.map((t) => h('div', { key: t.worker, style: { display: 'flex', gap: '6px', alignItems: 'baseline', minWidth: 0 } },
                h('span', { ...panel.mono, style: { ...panel.mono.style, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, t.worker),
                h('span', panel.muted(0.55), `${t.terminals} 终态`),
                h('span', { ...panel.mono, style: { ...panel.mono.style, fontWeight: 600 } }, `${t.tools} 次工具`))))
            : h('div', panel.muted(0.45), '暂无数据')))
    }
