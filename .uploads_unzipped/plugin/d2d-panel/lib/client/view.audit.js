    // ══════════ view.audit.js — T3-3-2 审计时间线 tab: audit.log + transition-log 双源合流 ══════════
    // 数据面: GET /d2d/api/audit(fail-soft 文件面)。非法迁移只进 audit.log(transition-illegal 等),
    // 转态成功进 transition-log — 合流才是完整审计面; detail 经 host 侧脱敏/reason 截尾。
    const AUDIT_POLL_MS = 5000
    const AUDIT_KIND_WARN = ['auth-fail', 'transition-illegal', 'denylist-hit', 'injection-block', 'frontier-reject']

    function useAudit(visible, kind, limit) {
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      useEffect(() => {
        if (!visible) return
        // E40-C1: setTimeout 链式(不堆积) + AbortSignal
        const ac = new AbortController()
        let alive = true
        let t = null
        const tick = async () => {
          try {
            const j = await fetchApi(`audit?limit=${encodeURIComponent(limit)}${kind ? `&kind=${encodeURIComponent(kind)}` : ''}`, { signal: ac.signal })
            if (alive) { setData(j); setErr(null) }
          } catch (e) {
            if (alive && e?.name !== 'AbortError') setErr(e)
          } finally {
            if (alive && !ac.signal.aborted) t = setTimeout(tick, AUDIT_POLL_MS)
          }
        }
        void tick()
        return () => { alive = false; ac.abort(); if (t) clearTimeout(t) }
      }, [visible, kind, limit])
      return { audit: data?.audit ?? null, err }
    }

    /** detail 摘要(纯文本渲染 — 全部经 React 文本节点, 无 HTML 注入面):
     *  transition 源出语义化摘要, audit 源出 detail JSON 截尾。 */
    function auditDetailOf(e) {
      if (e?.source === 'transition') {
        const d = e?.detail ?? {}
        return [`${d.from_status || '?'} → ${d.to_status || '?'}`, d.node_id, d.actor ? `by ${d.actor}` : '', d.reason].filter(Boolean).join(' · ')
      }
      const s = JSON.stringify(e?.detail ?? {})
      return s === '{}' || s === 'null' ? '—' : s.slice(0, 160)
    }

    // B10 kind → tone 映射(mockup: fail/illegal=danger, write 族=ok, warn 词表=danger 兜底, 默认 neutral)
    function auditToneOf(e) {
      const k = String(e?.kind ?? '')
      if (AUDIT_KIND_WARN.some((w) => k.includes(w))) return 'danger'
      if (k.includes('write') || k.includes('verification')) return 'ok'
      if (e?.source === 'transition') return 'info'
      return 'neutral'
    }

    // ── P2-3/P3: audit 列定义 + 保存视图参数(纯函数, 供单测直驱) ──
    const AUDIT_COLUMNS = [
      { key: 'time', label: 'Time', width: '132px', defaultVisible: true },
      { key: 'action', label: 'Action', width: '150px', defaultVisible: true },
      { key: 'payload', label: 'Payload', width: 'minmax(0,1fr)', defaultVisible: true },
    ]
    const AUDIT_LIMITS = [100, 200, 500]
    // 保存视图参数 = {kind?, limit, q?}(字符串形态, 与 hash 参数同构); limit 非法值回落 200。
    function parseAuditViewParams(params = {}) {
      const kind = typeof params?.kind === 'string' ? params.kind : ''
      const limit = AUDIT_LIMITS.includes(Number(params?.limit)) ? Number(params.limit) : 200
      const q = typeof params?.q === 'string' ? params.q : ''
      return { kind, limit, q }
    }
    function buildAuditViewParams({ kind, limit, q } = {}) {
      const out = {}
      if (kind) out.kind = kind
      if (limit != null) out.limit = String(limit)
      if (q) out.q = q
      return out
    }
    /** kind 失效降级(不静默丢筛选): 词表内保留, 词表外回落全部并给提示。 */
    function validateAuditKind(kind, kinds) {
      if (!kind) return { kind: '', notice: null }
      if ((kinds ?? []).includes(kind)) return { kind, notice: null }
      return { kind: '', notice: `kind「${kind}」已失效，已显示全部` }
    }

    /** B10 结构化表格行(grid 按可见列重算; 整行点击 → DetailSheet(打开时刻快照))。
     *  cols 缺省全列(旧调用兼容); rowProps=useRovingNav 行属性(roving tabindex + j/k/Enter)。 */
    function AuditRow({ e, onOpen, cols, rowProps }) {
      const visible = cols ?? AUDIT_COLUMNS
      const cells = {
        time: h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', color: 'var(--d2d-text-mid)' } }, String(e.ts ?? '').slice(5, 19).replace('T', ' ')),
        action: h('span', panel.chipTone(auditToneOf(e)), e.kind),
        payload: h('span', { style: { fontSize: '11px', color: 'var(--d2d-text-mid)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, auditDetailOf(e)),
      }
      return h('div', {
        className: 'd2d-tablerow d2d-focusable', ...(rowProps ?? {}),
        onClick: () => onOpen?.(e), title: auditDetailOf(e),
        'aria-label': `${e.kind} · ${String(e.ts ?? '').slice(5, 19).replace('T', ' ')}`,
        style: {
          display: 'grid', gridTemplateColumns: visible.map((c) => c.width).join(' ') || '132px 150px minmax(0,1fr)',
          gap: '8px', alignItems: 'center', padding: '5px 8px', borderRadius: '6px', minWidth: 0,
        },
      }, visible.map((c) => cells[c.key]))
    }

    /** 审计时间线 tab 容器: 搜索+kind chips(双源词表)+limit+结构化表格+DetailSheet。
     *  P2-3/P3: 保存视图(预设 chips 行 + 保存/删除; kind 失效降级为全部并提示, 不静默丢筛选;
     *  应用/保存时同步进 hash, route.js 已有参数通道; 侧栏 tab 下 navigate 缺席时只改本地态) +
     *  列选择(audit 表) + 键盘导航(useRovingNav; Esc 关详情复用 DetailSheet)。 */
    function AuditView({ visible, routeParams, navigate }) {
      const initial = parseAuditViewParams(routeParams ?? {})
      // kind 初值走 pendingKind: 词表未到前不拿可疑 kind 问服务端, 词表到达后校验再落(失效→全部+提示)。
      const [kind, setKind] = useState('')
      const [pendingKind, setPendingKind] = useState(initial.kind || null)
      const [limit, setLimit] = useState(initial.limit)
      const [q, setQ] = useState(initial.q)
      const [sheet, setSheet] = useState(null)
      const [notice, setNotice] = useState(null)
      const { audit, err } = useAudit(visible, kind, limit)
      const { views, saveView, deleteView } = useSavedViews('audit')
      const colPrefs = useColumnPrefs('audit', AUDIT_COLUMNS)
      useEffect(() => {
        if (pendingKind == null) return
        const kinds = audit?.kinds ?? []
        if (!kinds.length) return
        const v = validateAuditKind(pendingKind, kinds)
        setKind(v.kind)
        if (v.notice) setNotice(v.notice)
        setPendingKind(null)
      }, [pendingKind, audit?.kinds])
      const pickKind = (k) => { setKind(kind === k ? '' : k); setPendingKind(null); setNotice(null) }
      const applyView = (view) => {
        if (!view) return
        if (view.tab && view.tab !== 'audit') {
          if (typeof navigate === 'function') navigate(view.tab, view.params ?? {})
          else setNotice(`视图「${view.name}」属于 ${view.tab} 页，侧栏 tab 下无法跨页跳转`)
          return
        }
        const p = parseAuditViewParams(view.params ?? {})
        setLimit(p.limit)
        setQ(p.q)
        setNotice(null)
        const kinds = audit?.kinds ?? []
        if (kinds.length) {
          const v = validateAuditKind(p.kind, kinds)
          setKind(v.kind)
          if (v.notice) setNotice(v.notice)
          setPendingKind(null)
          if (typeof navigate === 'function') navigate('audit', buildAuditViewParams({ kind: v.kind, limit: p.limit, q: p.q }))
        } else {
          setKind('')
          setPendingKind(p.kind || null)
          if (typeof navigate === 'function') navigate('audit', buildAuditViewParams(p))
        }
      }
      const events = (audit?.events ?? []).filter((e) => {
        if (!q.trim()) return true
        const blob = `${e.kind} ${e.source} ${auditDetailOf(e)}`.toLowerCase()
        return q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => blob.includes(t))
      })
      const nav = useRovingNav(events.length, (i) => setSheet(events[i]))
      return h('div', panel.root, Style(), h(FocusStyle, null),
        h(Card, {
          title: '审计', icon: 'history',
          extra: err
            ? h('span', { ...panel.muted(0.5), style: { color: 'var(--d2d-sev-high)', fontSize: '10px' } }, '不可用')
            : h('span', panel.muted(0.45), `${audit?.events?.length ?? 0}/${audit?.total ?? 0}`),
        },
          h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
            h('div', { style: { position: 'relative', display: 'inline-flex', alignItems: 'center', flex: '1 1 180px', minWidth: '150px' } },
              h('span', { style: { position: 'absolute', left: '8px', display: 'inline-flex', color: 'var(--d2d-text-lo)', pointerEvents: 'none' } }, h(IconSearch, { size: 13 })),
              h('input', { ...panel.input({ flex: 1 }), style: { ...panel.input({ flex: 1 }).style, paddingLeft: '28px' },
                placeholder: '搜索 Event / Payload', value: q, onChange: (ev) => setQ(ev.target.value) })),
            h('span', { ...panel.muted(0.5), style: { marginLeft: 'auto', flex: '0 0 auto' } }, '行数'),
            AUDIT_LIMITS.map((n) => h('button', {
              key: n, ...panel.btn(limit === n ? { borderColor: 'var(--d2d-ok)', color: 'var(--d2d-ok)' } : {}),
              onClick: () => setLimit(n),
            }, String(n)))),
          h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } },
            h('button', { ...panel.btn(!kind ? { borderColor: 'var(--d2d-ok)', color: 'var(--d2d-ok)' } : {}), onClick: () => pickKind('') }, '全部'),
            (audit?.kinds ?? []).slice(0, 14).map((k) => h('button', {
              key: k, ...panel.btn(kind === k ? { borderColor: 'var(--d2d-ok)', color: 'var(--d2d-ok)' } : {}),
              onClick: () => pickKind(k),
            }, k))),
          h(SavedViewsBar, {
            scope: 'audit', views,
            onSave: (name) => saveView(name, 'audit', buildAuditViewParams({ kind, limit, q })),
            onApply: applyView,
            onDelete: (name, tab) => deleteView(name, tab),
          }),
          h(ColumnPicker, { columns: AUDIT_COLUMNS, prefs: colPrefs.prefs, onToggle: colPrefs.toggle, onReset: colPrefs.reset }),
          notice ? h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
            h('div', { ...panel.chip({ borderColor: 'var(--d2d-warn)' }) }, notice),
            h('button', { ...panel.btn(), onClick: () => setNotice(null) }, '知道了')) : null,
          (audit?.degraded ?? []).map((d, i) => h('div', { key: i, ...panel.chip({ borderColor: 'var(--d2d-warn)' }) }, d)),
          // 表头(mockup: 11px lo 色, 底 border; 列按可见列重算)
          h('div', { style: { display: 'grid', gridTemplateColumns: colPrefs.gridTemplate, gap: '8px', padding: '6px 8px', borderBottom: '1px solid var(--d2d-line)', color: 'var(--d2d-text-lo)', fontSize: '10px' } },
            colPrefs.visible.map((c) => h('span', { key: c.key }, c.label))),
          h('div', { className: 'd2d-rows', 'data-d2d-navlist': true, style: { display: 'flex', flexDirection: 'column', gap: '1px', maxHeight: '420px', overflowY: 'auto', paddingRight: '2px' } },
            events.length
              ? events.map((e, i) => h(AuditRow, { key: `${e.ts}:${i}`, e, onOpen: setSheet, cols: colPrefs.visible, rowProps: nav.rowProps(i) }))
              : h(EmptyState, { title: err ? '拉取失败' : '无审计事件', hint: err ? '审计源不可用，稍后重试' : '审计事件产生后按时间倒序出现在这里' })),
          h(DetailSheet, { item: sheet, onClose: () => setSheet(null), title: 'Audit Event Detail' })))
    }
