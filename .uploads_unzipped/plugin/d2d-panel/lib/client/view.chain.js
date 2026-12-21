    // ══════════ view.chain.js — T3-3-2 探索链路 tab: 三列链路图 + Task 看板(/pentest-tasks 对等) ══════════
    // 数据面: GET /d2d/api/chain(vizRoute 家族, graphd 不可达 503 fail-closed)。
    // CONFIRMS 稀疏注记(拍板 3): 边仅 W3 修复后 verified 闭环逐条补建(scheduler/gates.mjs 唯一写点),
    // 历史存量恒 0 — 视觉稀疏是历史真相不是缺陷, 不造数据不硬凑视觉。
    // P2-1: 左图右详情(LangGraph Studio 借鉴)+图下转态时间线(方案 A: 纯 client,
    //   再调既有 audit?limit=500&kind=transition, 按链路节点 id 集合过滤; transition-log
    //   无 eng 列, 按 id 归属近似 + 空态诚实说明, 开放项 O-4, 不补 eng 列)。
    const CHAIN_POLL_MS = 5000
    const CHAIN_TASK_STATE = { pending: '待认领', claimed: '进行中', done: '完成', failed: '失败', cancelled: '取消' }
    const CHAIN_RENDER = { workers: 30, signals: 60, endpoints: 40, findings: 30, edges: 300 }
    const CHAIN_TIMELINE_LIMIT = 500
    const CHAIN_TIMELINE_OPEN_KEY = 'd2d-chain-timeline-open'
    const CHAIN_NODE_KIND = { w: '工作环', s: '信号', e: '端点', f: '漏洞' }
    // 默认展开的转态组: 失败/待人工节点 — finding 当前态 rejected/needs-scope,
    // 或组内最新一条转态落点为 rejected/needs-scope, 或关联任务 failed。
    const CHAIN_ATTENTION_STATES = ['rejected', 'needs-scope']

    function useChain(visible) {
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      const [audit, setAudit] = useState(null)
      const [auditErr, setAuditErr] = useState(null)
      const [rev, setRev] = useState(0)
      useEffect(() => {
        if (!visible) return undefined
        // E40-C1: setTimeout 链式(不堆积) + AbortSignal — 与 useSnapshot/useViz 同形态
        const ac = new AbortController()
        let alive = true
        let t = null
        const tick = async () => {
          try {
            const j = await fetchApi('chain', { signal: ac.signal })
            if (alive) { setData(j); setErr(null) }
          } catch (e) {
            if (alive && e?.name !== 'AbortError') setErr(e)
          }
          try {
            const a = await fetchApi(`audit?limit=${CHAIN_TIMELINE_LIMIT}&kind=transition`, { signal: ac.signal })
            if (alive) { setAudit(a?.audit ?? null); setAuditErr(null) }
          } catch (e) {
            if (alive && e?.name !== 'AbortError') setAuditErr(e)
          } finally {
            if (alive && !ac.signal.aborted) t = setTimeout(tick, CHAIN_POLL_MS)
          }
        }
        void tick()
        return () => { alive = false; ac.abort(); if (t) clearTimeout(t) }
      }, [visible, rev])
      return { chain: data?.chain ?? null, eng: data?.eng ?? '', err, audit, auditErr, refresh: () => setRev((r) => r + 1) }
    }

    /** 链路节点 id 全集(worker_id + 信号/端点/漏洞 id) — 时间线按此集合过滤 audit 事件。 */
    function chainNodeIds(chain) {
      const ids = new Set()
      for (const w of chain?.workers ?? []) if (w?.worker_id) ids.add(String(w.worker_id))
      for (const s of chain?.signals ?? []) if (s?.id) ids.add(String(s.id))
      for (const e of chain?.endpoints ?? []) if (e?.id) ids.add(String(e.id))
      for (const f of chain?.findings ?? []) if (f?.id) ids.add(String(f.id))
      return ids
    }

    /** 时间线过滤(纯函数): 只留 detail.node_id 落在当前链路节点 id 集内的转态事件;
     *  与 audit tab 同一事件逐字段一致(ts/source/kind/detail 原样透传, 不改写)。 */
    function chainTimelineEvents(chain, auditEvents) {
      const ids = chainNodeIds(chain)
      if (!ids.size) return []
      return (auditEvents ?? []).filter((e) => ids.has(String(e?.detail?.node_id ?? '')))
    }

    /** 按节点分组(纯函数): 保持 audit 降序(先见=最新在前); 组内事件同序。 */
    function groupChainTimeline(events) {
      const groups = []
      const index = new Map()
      for (const e of events ?? []) {
        const id = String(e?.detail?.node_id ?? '')
        if (!id) continue
        let g = index.get(id)
        if (!g) { g = { nodeId: id, events: [] }; index.set(id, g); groups.push(g) }
        g.events.push(e)
      }
      return groups
    }

    /** 选中节点详情(纯函数): 只取 chain payload 已有字段 — 节点属性 + 关联边 + 关联任务。 */
    function chainNodeDetail(chain, sel) {
      if (!chain || !sel?.kind || !sel?.id) return null
      const id = String(sel.id)
      let title = ''
      let rows = []
      if (sel.kind === 'w') {
        const w = (chain.workers ?? []).find((x) => String(x?.worker_id ?? '') === id)
        if (!w) return null
        title = `工作环 ${w.worker_id}`
        rows = [['worker_id', w.worker_id], ['ring', w.ring || '—'], ['chain', w.chain || '—'], ['status', w.status || '—']]
      } else if (sel.kind === 's') {
        const s = (chain.signals ?? []).find((x) => String(x?.id ?? '') === id)
        if (!s) return null
        title = `信号 ${s.id}`
        rows = [['id', s.id], ['type', s.type || '—'], ['host', s.host || '(无 host)'], ['weight', String(s.weight ?? '—')], ['ts', s.ts || '—']]
      } else if (sel.kind === 'e') {
        const e = (chain.endpoints ?? []).find((x) => String(x?.id ?? '') === id)
        if (!e) return null
        title = `端点 ${e.id}`
        rows = [['id', e.id], ['method', (e.method || '?').toUpperCase()], ['url', e.url || '—']]
      } else if (sel.kind === 'f') {
        const f = (chain.findings ?? []).find((x) => String(x?.id ?? '') === id)
        if (!f) return null
        title = `漏洞 ${f.title || f.id}`
        rows = [['id', f.id], ['title', f.title || '—'], ['severity', f.severity || '—'], ['state', f.state || '—']]
      } else return null
      const edges = []
      const fam = { derived: 'DERIVED_FROM', at: 'AT', confirms: 'CONFIRMS', suggests: 'SUGGESTS' }
      for (const [key, label] of Object.entries(fam)) {
        for (const e of chain.edges?.[key] ?? []) {
          if (String(e?.a ?? '') === id || String(e?.b ?? '') === id) edges.push(`${label} ${e.a} → ${e.b}`)
        }
      }
      // 关联任务: link_id 锚到本节点, 或工作环认领的任务(claimed_by=worker_id)。
      const tasks = (chain.tasks ?? []).filter((t) =>
        String(t?.link_id ?? '') === id || (sel.kind === 'w' && String(t?.claimed_by ?? '') === id))
      return { kind: sel.kind, kindLabel: CHAIN_NODE_KIND[sel.kind] ?? sel.kind, id, title, rows, edges, tasks }
    }

    /** 链路图(自绘 SVG 纯函数): 三列 工作环→信号→产出(端点+漏洞), 边=三次贝塞尔。
     *  布局确定性: 列 x 固定, 行序=输入序(host 侧已按 ts 降序), y 等距 — 无随机无 useRef。
     *  P2-1: 节点可点(点击/Enter/空格选中 → 右侧详情卡); 选中节点描边加粗。 */
    function ChainChart({ chain, selected, onSelect }) {
      if (!chain) return h('div', panel.muted(0.45), 'chain 数据不可用')
      const col = {
        w: chain.workers.slice(0, CHAIN_RENDER.workers),
        s: chain.signals.slice(0, CHAIN_RENDER.signals),
        e: chain.endpoints.slice(0, CHAIN_RENDER.endpoints),
        f: chain.findings.slice(0, CHAIN_RENDER.findings),
      }
      const rows = Math.max(col.w.length, col.s.length, col.e.length + col.f.length, 1)
      const height = rows * 24 + 30
      const ROW = 24
      const posOf = (kind, id) => {
        if (kind === 'w') { const i = col.w.findIndex((x) => x.worker_id === id); return i < 0 ? null : { x: 8, y: 18 + i * ROW } }
        if (kind === 's') { const i = col.s.findIndex((x) => x.id === id); return i < 0 ? null : { x: 230, y: 18 + i * ROW } }
        if (kind === 'e') { const i = col.e.findIndex((x) => x.id === id); return i < 0 ? null : { x: 462, y: 18 + i * ROW } }
        const i = col.f.findIndex((x) => x.id === id)
        return i < 0 ? null : { x: 462, y: 18 + (col.e.length + i) * ROW }
      }
      const edge = (a, b, color, key) => {
        const p = posOf(a[0], a[1])
        const q = posOf(b[0], b[1])
        if (!p || !q) return null
        const y1 = p.y + 9
        const y2 = q.y + 9
        const x1 = p.x === 8 ? 142 : p.x === 230 ? 364 : 594
        const x2 = q.x === 230 ? 230 : q.x === 462 ? 462 : 594
        return h('path', { key, d: `M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`, stroke: color, strokeWidth: '1.4', fill: 'none', opacity: '0.55' })
      }
      const nodeBox = (label, p, color, title, kind, id) => {
        const isSel = selected?.kind === kind && String(selected?.id ?? '') === String(id ?? '')
        const pick = () => onSelect?.({ kind, id: String(id) })
        return h('g', {
          key: `${p.x}:${p.y}`, className: 'd2d-chain-node',
          ...(onSelect ? {
            role: 'button', tabIndex: 0, 'aria-label': title, style: { cursor: 'pointer', outline: 'none' },
            onClick: pick,
            onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick() } },
          } : {}),
        },
        h('rect', { x: p.x, y: p.y, width: '134', height: '18', rx: '4', fill: color, opacity: isSel ? '0.3' : '0.14', stroke: color, strokeWidth: isSel ? '2' : '1' }),
        h('text', { x: p.x + 6, y: p.y + 13, fontSize: '10px', fontWeight: 600, fill: 'var(--d2d-text-hi)', style: { fontFamily: 'var(--d2d-font-mono)' } }, label),
        h('title', null, title))
      }
      const edges = [
        ...chain.edges.derived.slice(0, CHAIN_RENDER.edges).map((e, i) => edge(['s', e.a], ['s', e.b], 'var(--d2d-ring-discovery)', `d${i}`)),
        ...chain.edges.at.slice(0, CHAIN_RENDER.edges).map((e, i) => edge(['s', e.a], ['e', e.b], 'var(--d2d-line-strong)', `a${i}`)),
        ...chain.edges.confirms.slice(0, CHAIN_RENDER.edges).map((e, i) => edge(['s', e.b], ['f', e.a], 'var(--d2d-ok)', `c${i}`)),
        // SUGGESTS(假设→端点)不画: 图内无假设列, 计数在脚注(不硬凑不造节点)
      ].filter(Boolean)
      const sevDot = (s) => sevColor(s)
      return h('div', null,
        h('svg', { viewBox: `0 0 606 ${height}`, width: '100%', style: { maxHeight: '440px', border: '1px solid var(--d2d-line)', borderRadius: '6px', background: 'var(--d2d-bg-0)' } },
          edges,
          col.w.map((w, i) => nodeBox(String(w.worker_id ?? '').slice(0, 20), { x: 8, y: 18 + i * ROW }, 'var(--d2d-ring-verify)', `worker ${w.worker_id} · ring ${w.ring} · ${w.status}`, 'w', w.worker_id)),
          col.s.map((s, i) => nodeBox(`${s.type || '?'}·${String(s.id).slice(0, 14)}`, { x: 230, y: 18 + i * ROW }, 'var(--d2d-ring-discovery)', `信号 ${s.id} · ${s.host || '(无 host)'} · w=${s.weight}`, 's', s.id)),
          col.e.map((e, i) => nodeBox(`${(e.method || '?').toUpperCase()} ${String(e.url || '').replace(/^https?:\/\//, '').slice(0, 18)}`, { x: 462, y: 18 + i * ROW }, 'var(--d2d-line-strong)', `端点 ${e.url || e.id}`, 'e', e.id)),
          col.f.map((f, i) => nodeBox(`⚠ ${String(f.title || f.id).slice(0, 20)}`, { x: 462, y: 18 + (col.e.length + i) * ROW }, sevDot(f.severity), `${f.severity} · ${f.state} · ${f.title || f.id}`, 'f', f.id))),
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' } },
          h('span', { ...panel.muted(0.45) }, `worker ${col.w.length} · 信号 ${col.s.length} · 端点 ${col.e.length} · 漏洞 ${col.f.length} · 边 ${edges.length}`),
          chain.edges.suggests.length ? h('span', { ...panel.muted(0.45) }, `SUGGESTS ${chain.edges.suggests.length}`) : null))
    }

    /** 右侧详情卡(P2-1: 复用 Card, 不新造抽屉): 选中节点属性 + 关联边 + 关联任务。
     *  任务行点击 → 跳 Task 看板(高亮该行, onJumpTask 由容器接线)。 */
    function ChainDetailCard({ chain, sel, onClear, onJumpTask }) {
      const d = chainNodeDetail(chain, sel)
      return h(Card, {
        title: '节点详情',
        icon: 'filecheck',
        extra: d ? h('button', { ...panel.btn(), onClick: onClear }, '清除') : null,
      },
      !sel
        ? h(EmptyState, { title: '未选中节点', hint: '点击链路图中的节点查看详情，或用 Tab 键聚焦后按 Enter' })
        : !d
          ? h('div', panel.muted(0.45), '该节点已不在当前链路内（轮询刷新后可能已移出取数集）')
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
            h('div', { style: { fontSize: '12px', fontWeight: 600, wordBreak: 'break-all' } }, d.title),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
              h('span', panel.chip(), d.kindLabel),
              d.rows.map(([k, v]) => h('div', { key: k, style: { display: 'flex', gap: '6px', fontSize: '11px', minWidth: 0 } },
                h('span', { ...panel.muted(0.5), style: { ...panel.muted(0.5).style, flex: '0 0 64px' } }, k),
                h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: String(v) }, String(v))))),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
              h('span', panel.muted(0.5), `关联边 ${d.edges.length}`),
              d.edges.length
                ? d.edges.map((e, i) => h('div', { key: i, ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, e))
                : h('div', panel.muted(0.45), '无关联边（CONFIRMS 历史稀疏是真相，不造边）')),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
              h('span', panel.muted(0.5), `关联任务 ${d.tasks.length}`),
              d.tasks.length
                ? d.tasks.map((t) => h('button', {
                  key: t.id, className: 'd2d-btn', ...panel.btn(),
                  style: { ...panel.btn().style, display: 'flex', gap: '6px', alignItems: 'baseline', textAlign: 'left', minWidth: 0 },
                  title: `${t.id} · link ${t.link_id || '—'} — 点击跳到 Task 看板`,
                  onClick: () => onJumpTask?.(t.id),
                },
                  h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, `${t.id} → ${t.link_id || '—'}`),
                  h('span', panel.muted(0.5), CHAIN_TASK_STATE[t.status] ?? t.status)))
                : h('div', panel.muted(0.45), '无关联任务'))))
    }

    /** 图下转态时间线(方案 A 纯 client): 事件与 audit tab 同源同字段(时间+节点+from→to+actor+reason),
     *  按链路节点 id 集合过滤; 按节点分组, 默认只展开失败/待人工组, 其余折叠(展开偏好进 localStorage)。 */
    function ChainTimeline({ chain, events, fetched, err, degraded }) {
      const [overrides, setOverrides] = useState(() => {
        try {
          if (typeof localStorage === 'undefined') return {}
          return JSON.parse(localStorage.getItem(CHAIN_TIMELINE_OPEN_KEY) ?? '{}') ?? {}
        } catch { return {} }
      })
      const groups = groupChainTimeline(events ?? [])
      const findingState = new Map((chain?.findings ?? []).map((f) => [String(f?.id ?? ''), String(f?.state ?? '')]))
      const failedTaskNodes = new Set((chain?.tasks ?? []).filter((t) => t?.status === 'failed').map((t) => String(t?.link_id ?? '')).filter(Boolean))
      const isAttention = (g) => {
        const st = findingState.get(g.nodeId)
        if (st && CHAIN_ATTENTION_STATES.includes(st)) return true
        if (failedTaskNodes.has(g.nodeId)) return true
        const latest = g.events[0]?.detail ?? {}
        return CHAIN_ATTENTION_STATES.includes(String(latest.to_status ?? ''))
      }
      const isOpen = (g) => (g.nodeId in overrides ? Boolean(overrides[g.nodeId]) : isAttention(g))
      const toggle = (g) => {
        const next = { ...overrides, [g.nodeId]: !isOpen(g) }
        setOverrides(next)
        try { if (typeof localStorage !== 'undefined') localStorage.setItem(CHAIN_TIMELINE_OPEN_KEY, JSON.stringify(next)) } catch { /* 已记因: 偏好仅内存态生效 */ }
      }
      const emptyCopy = err
        ? '时间线拉取失败（审计源不可用，不影响链路图）'
        : (fetched ?? 0) === 0
          ? '窗口内无转态事件（最近 500 条 transition 事件为空）'
          : '当前链路内无转态事件 — transition-log 无 eng 列，按节点 id 归属近似过滤（开放项 O-4），窗口外事件不在此列'
      return h(Card, {
        title: '转态时间线',
        icon: 'history',
        extra: h('span', panel.muted(0.45), `${events?.length ?? 0}/${fetched ?? 0}`),
      },
      (degraded ?? []).map((d, i) => h('div', { key: i, ...panel.chip({ borderColor: 'var(--d2d-warn)' }) }, d)),
      groups.length
        ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '320px', overflowY: 'auto', paddingRight: '2px' } },
          groups.map((g) => h('div', { key: g.nodeId },
            h('div', {
              className: 'd2d-chain-timeline-group d2d-chain-tlgroup',
              role: 'button', tabIndex: 0,
              'aria-expanded': isOpen(g) ? 'true' : 'false',
              onClick: () => toggle(g),
              onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(g) } },
              style: { display: 'flex', gap: '6px', alignItems: 'baseline', padding: '5px 6px', borderRadius: '6px', cursor: 'pointer' },
            },
              h('span', { style: { fontSize: '11px', color: 'var(--d2d-text-lo)' } }, isOpen(g) ? '▾' : '▸'),
              h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, g.nodeId),
              findingState.get(g.nodeId) ? h('span', panel.chip(), findingState.get(g.nodeId)) : null,
              h('span', panel.muted(0.5), `${g.events.length} 条`)),
            isOpen(g) ? g.events.map((e, i) => {
              const d = e?.detail ?? {}
              const line = `${d.from_status || '?'} → ${d.to_status || '?'}${d.actor ? ` · by ${d.actor}` : ''}${d.reason ? ` · ${d.reason}` : ''}`
              return h('div', { key: `${e.ts}:${i}`, className: 'd2d-chain-timeline-row d2d-chain-tlrow', title: line,
                style: { display: 'grid', gridTemplateColumns: '132px minmax(0,1fr)', gap: '8px', alignItems: 'center', padding: '4px 8px 4px 24px', minWidth: 0 } },
                h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', color: 'var(--d2d-text-mid)' } }, String(e.ts ?? '').slice(5, 19).replace('T', ' ')),
                h('span', { style: { fontSize: '11px', color: 'var(--d2d-text-mid)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, line))
            }) : null)))
        : h(EmptyState, { title: '暂无转态事件', hint: emptyCopy }))
    }

    /** Task 看板(对等 /pentest-tasks): 状态/kind/认领人/链路锚点(link_id)。
     *  highlightTaskId: 详情卡跳入的任务行描边高亮。 */
    function ChainTaskBoard({ chain, highlightTaskId }) {
      const tasks = chain?.tasks ?? []
      return h(Card, { title: '任务看板', icon: 'box' },
        tasks.length
          ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '260px', overflowY: 'auto', paddingRight: '2px' } },
            tasks.map((t) => {
              const hl = highlightTaskId && String(t.id) === String(highlightTaskId)
              return h('div', { key: t.id, style: { display: 'flex', gap: '6px', alignItems: 'baseline', minWidth: 0, ...(hl ? { border: '1px solid var(--d2d-brand)', borderRadius: '6px', padding: '3px 6px', background: 'color-mix(in srgb, var(--d2d-brand) 8%, transparent)' } : {}) } },
                h('span', panel.chip({ ...(t.status === 'claimed' ? { borderColor: 'var(--d2d-brand)', color: 'var(--d2d-brand)' } : {}) }) , CHAIN_TASK_STATE[t.status] ?? t.status),
                h('span', panel.chip(), t.kind || '?'),
                h('span', { ...panel.mono, style: { ...panel.mono.style, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }, title: `${t.id} · link ${t.link_id || '—'}` }, `${t.id} → ${t.link_id || '—'}`),
                h('span', panel.muted(0.5), t.claimed_by || '未认领'),
                hl ? h('span', { ...panel.muted(0.5), style: { color: 'var(--d2d-brand)', fontSize: '10px' } }, '已定位') : null)
            }))
          : h(EmptyState, { title: '当前 engagement 无任务记录', hint: '任务由调度环派发后出现在这里' }))
    }

    /** 探索链路 tab 容器: 左图右详情 + 图下转态时间线 + Task 看板。 */
    function ChainView({ visible }) {
      const { chain, eng, err, audit, auditErr, refresh } = useChain(visible)
      const [selected, setSelected] = useState(null)
      const [jumpTaskId, setJumpTaskId] = useState(null)
      if (err && !chain) return h(FailClosedBanner, { err, onRetry: refresh })
      const events = chainTimelineEvents(chain, audit?.events ?? [])
      const onSelect = (sel) => { setSelected(sel); setJumpTaskId(null) }
      return h('div', panel.root, Style(),
        h('div', { style: { display: 'flex', gap: '8px', alignItems: 'flex-start', flexWrap: 'wrap' } },
          h('div', { style: { flex: '1 1 420px', minWidth: 0 } },
            h(Card, {
              title: '探索链路',
              icon: 'merge',
              extra: err
                ? h('span', { ...panel.muted(0.5), style: { color: 'var(--d2d-sev-high)', fontSize: '10px' } }, '不可用')
                : h('span', panel.muted(0.45), eng || '—'),
            },
              err && !chain ? h('div', panel.muted(0.45), '图服务不可达') : h(ChainChart, { chain, selected, onSelect }))),
          h('div', { style: { flex: '0 1 300px', minWidth: '260px' } },
            h(ChainDetailCard, { chain, sel: selected, onClear: () => setSelected(null), onJumpTask: setJumpTaskId }))),
        h(ChainTimeline, { chain, events, fetched: audit?.total ?? audit?.events?.length ?? 0, err: auditErr, degraded: audit?.degraded ?? [] }),
        h(ChainTaskBoard, { chain, highlightTaskId: jumpTaskId }))
    }
