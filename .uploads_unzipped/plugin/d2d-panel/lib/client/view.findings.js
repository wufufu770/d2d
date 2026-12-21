    // ══════════ view.findings.js — d2d:findings tab(七态看板 · 筛选 + 人工裁决) ══════════
    const STEPS = ['candidate', 'triaged', 'verified', 'reported', 'accepted'] // 主链; isolated/rejected/needs-scope 走分支
    const COLUMNS = [
      { key: 'active', label: '活跃', states: ['candidate', 'triaged'] },
      { key: 'verified', label: '已验证', states: ['verified', 'isolated'] },
      { key: 'delivered', label: '已交付', states: ['reported', 'accepted'] },
      { key: 'needs-scope', label: '边界待澄清', states: ['needs-scope'] },
      { key: 'rejected', label: '已驳回', states: ['rejected'] },
    ]
    // 与 graphd/app.py FINDING_TRANSITIONS 同口径(镜像, 门在服务端)
    const TRANSITIONS = {
      candidate: ['triaged', 'verified', 'isolated', 'rejected', 'needs-scope'],
      triaged: ['verified', 'isolated', 'rejected', 'needs-scope'],
      verified: ['reported', 'isolated'],
      isolated: ['candidate', 'rejected'],
      'needs-scope': ['candidate', 'triaged', 'verified', 'rejected'],
      reported: ['accepted', 'rejected'],
      accepted: [],
      rejected: [],
    }

    // P0 芯片过滤: severity/state 过滤条件进 URL(#d2d?tab=findings&state=..&sev=a,b, 可分享)。
    // 纯函数(与渲染解耦, 供单测直驱): 非法值丢弃不报错, sev 去重保序。
    const SEV_LEVELS = ['critical', 'high', 'medium', 'low', 'info']
    const FINDING_STATES = ['candidate', 'triaged', 'verified', 'isolated', 'reported', 'accepted', 'rejected', 'needs-scope']
    function parseFindingsFilterParams(params = {}) {
      const state = FINDING_STATES.includes(params?.state) ? params.state : null
      const sev = [...new Set(String(params?.sev ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => SEV_LEVELS.includes(s)))]
      return { state, sev }
    }
    function buildFindingsFilterParams(filter = {}) {
      const out = {}
      if (filter.state) out.state = filter.state
      if (filter.sev?.length) out.sev = [...filter.sev].join(',')
      return out
    }
    function applyFindingsFilter(list, filter = {}) {
      return (list ?? []).filter((f) => {
        if (filter.state && f.state !== filter.state) return false
        if (filter.sev?.length && !filter.sev.includes(String(f.severity ?? '').toLowerCase())) return false
        return true
      })
    }
    /** 保存视图校验: 非法 state/sev 值逐项丢弃并列入 dropped(调用方提示, 不静默丢筛选)。 */
    function validateFindingsViewParams(params = {}) {
      const parsed = parseFindingsFilterParams(params)
      const dropped = []
      if (params?.state != null && params.state !== '' && parsed.state == null) dropped.push(`state=${params.state}`)
      const rawSev = String(params?.sev ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
      for (const s of rawSev) if (!parsed.sev.includes(s)) dropped.push(`sev=${s}`)
      return { params: parsed, dropped }
    }

    function stepChip(s, n, opts = {}) {
      const has = (n ?? 0) > 0
      return h('button', {
        className: 'd2d-stepchip',
        onClick: opts.onClick,
        disabled: !opts.onClick,
        style: { display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: '8px',
          border: `1px solid ${has ? 'var(--d2d-line-strong)' : 'var(--d2d-line)'}`,
          background: has ? 'var(--d2d-bg-1)' : 'color-mix(in srgb, var(--d2d-bg-0) 40%, transparent)',
          color: has ? 'var(--d2d-text-hi)' : 'var(--d2d-text-lo)',
          cursor: opts.onClick ? 'pointer' : 'default', minWidth: 0,
          ...(opts.active ? { borderColor: 'var(--d2d-ok)', color: 'var(--d2d-text-hi)' } : {}) },
      },
        h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px' } }, s),
        h('span', { style: { padding: '0 5px', borderRadius: '4px', fontSize: '10px', fontWeight: 700,
          background: has ? 'rgba(16,185,129,.2)' : 'var(--d2d-bg-2)',
          color: has ? 'var(--d2d-ok)' : 'var(--d2d-text-lo)' } }, String(n ?? 0)))
    }

    // B10 步骤间实线 chevron(mockup 风格)
    function StepArrow() {
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', color: 'var(--d2d-text-lo)', flex: '0 0 auto' } }, h(IconChevron, { size: 14 }))
    }

    function Stepper({ byState, filter, setFilter }) {
      const chain = STEPS.map((s, i) => h('span', { key: s, style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
        i > 0 ? h(StepArrow, null) : null,
        stepChip(s, byState[s], { active: filter === s, strong: byState[s] > 0, onClick: () => setFilter(filter === s ? null : s) })))
      const branch = h('span', { style: { display: 'inline-flex', gap: '4px', marginLeft: '6px' } },
        stepChip('isolated', byState.isolated, { active: filter === 'isolated', strong: byState.isolated > 0, onClick: () => setFilter(filter === 'isolated' ? null : 'isolated') }),
        stepChip('rejected', byState.rejected, { active: filter === 'rejected', strong: byState.rejected > 0, onClick: () => setFilter(filter === 'rejected' ? null : 'rejected') }))
      return h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' } }, chain, branch)
    }

    /** WRAP-2 回灌两路(verified 专用, 拍板 1): 显式两步确认(arm→confirm 防误触)→
     *  POST /d2d/api/adjudicate(kind=finding; 后端分流 revoke|false_positive;
     *  host-only+审计+既有门在 graphd 校验)。revoke=隔离待裁(可重开);
     *  false_positive=拒真终态不可逆。
     *  FIX-1 A1 仲裁分支: dual_sign='disputed' 行(双签不一致留人工)显示
     *  disputed_confirm(人工确认维持第一签→signed+verified)/disputed_reject(人工否决→
     *  rejected 终态)两钮 — 同组件同审计形态, 只扩入口不重设计; 门与审计在 graphd。 */
    function AdjudicateOps({ f, refresh }) {
      const [reason, setReason] = useState('')
      const [arm, setArm] = useState(null)
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState(null)
      const [done, setDone] = useState(null)
      const disputed = f.dual_sign === 'disputed'
      if (f.state !== 'verified' && !disputed) return null
      const go = async (action) => {
        setBusy(true); setErr(null)
        try {
          const fallback = action === 'revoke' ? 'panel 撤销: 复验未复现, 隔离待裁'
            : action === 'false_positive' ? 'panel 标假阳性: 鉴权档位/证据复核不成立'
            : action === 'disputed_confirm' ? 'panel 仲裁确认: 双签争议人工复核, 维持第一签结论'
            : 'panel 仲裁否决: 双签争议人工复核, 第一签结论不成立'
          await postJson('adjudicate', { kind: 'finding', action, id: f.id, operator: 'panel', reason: (reason.trim() || fallback).slice(0, 80) })
          setDone(action); setArm(null); setReason('')
          refresh()
        } catch (e) { setErr(String(e?.message ?? e)) } finally { setBusy(false) }
      }
      const btn = (action, label, warn) => h('button', {
        ...panel.btn({ borderColor: warn ? 'var(--d2d-sev-high)' : 'var(--d2d-warn)', color: warn ? 'var(--d2d-sev-high)' : 'var(--d2d-warn)' }),
        disabled: busy,
        onClick: () => (arm === action ? go(action) : setArm(action)),
      }, arm === action ? `确认${label}?(再点一次)` : label)
      const doneMsg = done === 'revoke' ? '已回灌(撤销→isolated 可重开)'
        : done === 'false_positive' ? '已回灌(假阳性→rejected 终态)'
        : done === 'disputed_confirm' ? '已仲裁(确认→signed+verified 维持结论)'
        : done === 'disputed_reject' ? '已仲裁(否决→rejected 终态)' : null
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', borderTop: '1px dashed var(--d2d-line)', paddingTop: '4px' } },
        h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } },
          disputed
            ? [btn('disputed_confirm', '仲裁确认', false),
               btn('disputed_reject', '仲裁否决', true)]
            : [btn('revoke', '撤销', false),
               btn('false_positive', '标假阳性', true)]),
        h('input', {
          ...panel.input({ flex: 1 }),
          placeholder: '裁决理由',
          value: reason,
          disabled: busy,
          onChange: (ev) => setReason(ev.target.value),
        }),
        err ? h('div', { style: { fontSize: '10px', color: 'var(--d2d-sev-high)', wordBreak: 'break-all' } }, err) : null,
        done ? h('div', { style: { fontSize: '10px', color: 'var(--d2d-ok)' } }, doneMsg) : null)
    }

    /** 人工裁决: 合法转移按钮 + reason 输入 → POST /d2d/api/transition(actor=panel)。 */
    function TransitionOps({ f, refresh }) {
      const [reason, setReason] = useState('')
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState(null)
      const [okTo, setOkTo] = useState(null)
      const legal = TRANSITIONS[f.state] ?? []
      if (!legal.length) return h('div', panel.muted(0.45), '终态')
      const go = async (to) => {
        setBusy(true); setErr(null); setOkTo(null)
        try {
          await postJson('transition', { id: f.id, to, actor: 'panel', reason: reason.trim() || `panel 推动到 ${to}` })
          setOkTo(to)
          setReason('')
          refresh()
        } catch (e) { setErr(String(e?.message ?? e)) } finally { setBusy(false) }
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
          legal.map((to) => h('button', { key: to, ...panel.btn({ borderColor: 'var(--d2d-brand)', color: 'var(--d2d-brand)' }), disabled: busy, onClick: () => go(to) },
            `→ ${to}${busy ? ' …' : ''}`))),
        h('input', {
          ...panel.input({ flex: 1 }),
          placeholder: '裁决理由',
          value: reason,
          disabled: busy,
          onChange: (ev) => setReason(ev.target.value),
        }),
        err ? h('div', { style: { fontSize: '10px', color: 'var(--d2d-sev-high)', wordBreak: 'break-all' } }, err) : null,
        okTo ? h('div', { style: { fontSize: '10px', color: 'var(--d2d-ok)' } }, `已转移 → ${okTo}`) : null)
    }

    function parseTraj(s) {
      try { return JSON.parse(s) } catch { return null }
    }

    /** P2-3/P3 键盘导航: navIndex/navCount 在位时卡片可聚焦(tabIndex=0 + d2d-focusable 描边 +
     *  aria-label 三通道) — j/k 在同列内移焦点、Enter 开合详情; rejected 卡不可点亦不可聚焦。
     *  nav 缺席时保持旧形态(无 tabIndex, 兼容旧调用)。Esc 关详情复用 DetailSheet(抽屉形态)。 */
    function FindingCard({ f, expanded, onToggle, refresh, navIndex, navCount }) {
      const dead = f.state === 'rejected'
      const traj = parseTraj(f.last_transition)
      const navigable = typeof navIndex === 'number' && typeof navCount === 'number' && !dead
      const onKeyDown = navigable ? (ev) => handleRovingKey(ev, { index: navIndex, count: navCount, onOpen: onToggle }) : undefined
      return h('div', {
        className: 'd2d-findcard',
        ...(navigable ? {
          tabIndex: 0, className: 'd2d-findcard d2d-focusable', 'data-d2d-nav': true, role: 'button',
          'aria-label': `${f.title || f.id} · ${f.severity ?? 'info'} · ${f.state}`,
          onKeyDown,
        } : {}),
        onClick: dead ? undefined : onToggle,
        style: {
          border: '1px solid var(--d2d-line)', borderLeft: `3px solid ${sevColor(f.severity)}`,
          borderRadius: '6px', padding: '6px 8px', cursor: dead ? 'default' : 'pointer',
          opacity: dead ? 0.64 : 1, // rejected 不可点: 垃圾清单门在工作的证明(§4.4)
          display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0,
        },
      },
        h('div', { style: { display: 'flex', gap: '6px', alignItems: 'baseline', minWidth: 0 } },
          h('span', { style: { fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, f.title || f.id),
          f.cvss > 0 ? h('span', { ...panel.mono, style: { ...panel.mono.style, color: sevColor(f.severity), fontWeight: 600 } }, f.cvss.toFixed(1)) : null),
        h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' } },
          h(SevBadge, { sev: f.severity, small: true, title: `severity ${f.severity ?? 'info'}` }),
          h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '10px', color: 'var(--d2d-text-mid)' } }, f.state),
          f.category ? h('span', { style: { fontSize: '10px', color: 'var(--d2d-text-lo)' } }, f.category) : null,
          // E46-2: 可修复性三分类显示(E46-2 写入接线后的读面; 旧行 repairability='' 不渲染)
          f.repairability ? h('span', { style: { fontSize: '10px', color: 'var(--d2d-text-mid)', border: '1px solid var(--d2d-line)', borderRadius: '3px', padding: '0 4px' }, title: { cfg_one_click: '可修复性: 配置一键修复', code_change: '可修复性: 代码修复', arch_change: '可修复性: 架构改造' }[f.repairability] ?? f.repairability }, f.repairability) : null),
        expanded ? h('div', {
          onClick: (ev) => ev.stopPropagation(),
          style: { display: 'flex', flexDirection: 'column', gap: '5px', borderTop: '1px solid var(--d2d-line)', paddingTop: '5px' },
        },
          h('div', panel.muted(0.55), `id: ${f.id} · ts: ${f.ts || '?'}`),
          f.verified_at ? h('div', panel.muted(0.55), `verified_at: ${f.verified_at}`) : null,
          traj ? h('div', panel.muted(0.55),
            `上次转移: ${traj.from}→${traj.to} · ${traj.actor} · ${String(traj.reason ?? '')}`) : null,
          h(TransitionOps, { f, refresh }),
          h(AdjudicateOps, { f, refresh }),
          h(RetestAnchorOps, { f, refresh })) : null)
    }

    // ══════════ E38+: 复测/锚定动作组(前端↔后端功能对齐——/write/verification kind=retest
    // 全链与 /write/anchors 双图锚点写面在 UI 的点击入口) ══════════
    function RetestAnchorOps({ f, refresh }) {
      const [msg, setMsg] = useState(null)
      const [busy, setBusy] = useState('')
      const [assetId, setAssetId] = useState('')
      // E39-B5-1: 已锚定资产反查(mount+动作后刷新——backlinks 路由 GET ?ref=)
      const [assets, setAssets] = useState(null)
      useEffect(() => {
        let alive = true
        fetchApi('backlinks?ref=' + encodeURIComponent(f.id))
          .then((j) => { if (alive) setAssets(j.assets ?? []) })
          .catch(() => { if (alive) setAssets([]) })
        return () => { alive = false }
      }, [f.id, msg])
      const retest = async () => {
        setBusy('retest'); setMsg(null)
        try {
          await postJson('workitems', { action: 'create', kind: 'retest', title: `复测: ${f.title || f.id}`, externalId: f.id, payload: {} })
          setMsg(`复测工单已建(F-链路: ${f.id}) → 「待人工」页放行后自动执行`)
          refresh?.()
        } catch (e) { setMsg(`复测建单失败: ${e.message}`) }
        setBusy('')
      }
      const anchor = async () => {
        if (!assetId.trim()) { setMsg('锚定资产: 请输入 Asset id'); return }
        setBusy('anchor'); setMsg(null)
        try {
          await postJson('anchors', { anchor: 'finding', from_ref: f.id, asset_id: assetId.trim() })
          setMsg(`已锚定 ${f.id} → ${assetId.trim()}(资产反查立即可用)`)
          setAssetId('')
        } catch (e) { setMsg(`锚定失败: ${e.message}`) }
        setBusy('')
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', borderTop: '1px dashed var(--d2d-line)', paddingTop: '5px' } },
        (assets ?? []).length
          ? h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } },
            h('span', panel.muted(0.5), '已锚定资产:'),
            assets.map((a) => h('span', { key: a.asset, ...panel.chip({ borderColor: 'var(--d2d-brand)' }), title: a.ident ?? '' }, a.asset)))
          : h('div', panel.muted(0.4), '未锚定资产'),
        h('div', { style: { display: 'flex', gap: '5px', alignItems: 'center', flexWrap: 'wrap' } },
          h('button', { ...panel.btn(), style: { ...panel.btn().style, borderColor: 'var(--d2d-ring-verify)', color: 'var(--d2d-ring-verify)' }, disabled: busy === 'retest', onClick: retest }, busy === 'retest' ? '建单中…' : '发起复测'),
          h('span', panel.muted(0.5), '资产锚定:'),
          h('input', { ...panel.input(), style: { ...panel.input().style, width: '150px' }, placeholder: 'Asset id', value: assetId, onChange: (ev) => setAssetId(ev.target.value) }),
          h('button', { ...panel.btn(), disabled: busy === 'anchor' || !assetId.trim(), onClick: anchor }, busy === 'anchor' ? '锚定中…' : '锚定')),
        msg ? h('div', panel.muted(0.65), msg) : null)
    }

    function FindingsView(props) {
      const { visible, routeParams, navigate } = props
      const { snap, err, refresh } = useSnapshot(visible)
      const [openId, setOpenId] = useState(null)
      // B12: 路由参数初值(hash #d2d?tab=findings&state=xxx — 桑基节点点击跨页带入);
      // 二次跨页(navigate 同页带新 state)时 effect 跟随更新。
      // P0: severity 过滤同款进 URL(sev=a,b, 可多选可分享); navigate 缺席(侧栏 tab 直挂)
      // 时只改本地态, 不写 URL。
      const [filter, setFilter] = useState(() => (routeParams?.state != null ? routeParams.state : null))
      const [sevFilter, setSevFilter] = useState(() => parseFindingsFilterParams(routeParams).sev)
      useEffect(() => {
        if (routeParams?.state != null) setFilter(routeParams.state)
        if (routeParams?.sev != null) setSevFilter(parseFindingsFilterParams(routeParams).sev)
      }, [routeParams?.state, routeParams?.sev])
      const pushFilter = (next) => {
        if (typeof navigate === 'function') navigate('findings', buildFindingsFilterParams(next))
      }
      const setStateFilter = (s) => { setFilter(s); pushFilter({ state: s, sev: sevFilter }) }
      const toggleSev = (s) => {
        const next = sevFilter.includes(s) ? sevFilter.filter((x) => x !== s) : [...sevFilter, s]
        setSevFilter(next); pushFilter({ state: filter, sev: next })
      }
      const clearAll = () => { setFilter(null); setSevFilter([]); pushFilter({ state: null, sev: [] }) }
      // P2-3/P3: 保存视图 = 命名了的 hash 参数组合(state/sev 终态 key 直接复用);
      // 应用即跨 tab 恢复(navigate 写 hash, 本页 effect 跟随; 侧栏 tab 下只改本地态)。
      const { views, saveView, deleteView } = useSavedViews('findings')
      const [viewNotice, setViewNotice] = useState(null)
      const applyView = (view) => {
        if (!view) return
        if (view.tab && view.tab !== 'findings') {
          if (typeof navigate === 'function') navigate(view.tab, view.params ?? {})
          else setViewNotice(`视图「${view.name}」属于 ${view.tab} 页，侧栏 tab 下无法跨页跳转`)
          return
        }
        const { params: parsed, dropped } = validateFindingsViewParams(view.params ?? {})
        setFilter(parsed.state)
        setSevFilter(parsed.sev)
        setViewNotice(dropped.length ? `视图「${view.name}」部分筛选已失效(${dropped.join('、')})，其余已应用` : null)
        if (typeof navigate === 'function') navigate('findings', buildFindingsFilterParams(parsed))
      }
      const saveCurrentView = (name) => saveView(name, 'findings', buildFindingsFilterParams({ state: filter, sev: sevFilter }))
      if (err && !snap) return h(FailClosedBanner, { err, onRetry: refresh })
      if (!snap) return h(Skeleton, { rows: 6 })
      const { byState, macro, list } = snap.findings
      const shown = applyFindingsFilter(list, { state: filter, sev: sevFilter })
      const sevCounts = {}
      for (const f of list ?? []) {
        const s = String(f.severity ?? 'info').toLowerCase()
        sevCounts[s] = (sevCounts[s] ?? 0) + 1
      }
      const activeLabel = [filter, ...sevFilter].filter(Boolean).join(' × ')
      return h('div', panel.root, Style(), h(FocusStyle, null),
        h(Card, {
          title: '管线',
          icon: 'activity',
          extra: h('span', panel.muted(0.5), `${snap.counts.findings}`),
        },
          h(Stepper, { byState, filter, setFilter: setStateFilter })),
        h(Card, {
          title: '筛选',
          icon: 'filter',
          extra: (filter || sevFilter.length)
            ? h('button', { ...panel.btn(), onClick: clearAll }, '清除全部')
            : null,
        },
          h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' } },
            SEV_LEVELS.map((s) => h(SevBadge, {
              key: s, sev: s, count: sevCounts[s] ?? 0, active: sevFilter.includes(s),
              onClick: (sevCounts[s] ?? 0) > 0 ? () => toggleSev(s) : undefined,
              title: `按 severity ${s} 过滤(${(sevCounts[s] ?? 0)} 条) — 可多选, 条件进 URL`,
            })),
            (filter || sevFilter.length)
              ? h('span', panel.muted(0.55), `已选 ${activeLabel} · ${shown.length} 条`)
              : h('span', panel.muted(0.45), '点 severity 徽标过滤, 可多选; 条件进 URL, 可分享')),
          h(SavedViewsBar, {
            scope: 'findings', views,
            onSave: saveCurrentView,
            onApply: applyView,
            onDelete: (name, tab) => deleteView(name, tab),
          }),
          viewNotice ? h('div', { ...panel.chip({ borderColor: 'var(--d2d-warn)' }) }, viewNotice) : null),
        (filter || sevFilter.length) ? h(Card, { title: `筛选结果 · ${shown.length}`, extra: h('button', { ...panel.btn(), onClick: clearAll }, '清除筛选') },
          shown.length
            ? h('div', { 'data-d2d-navlist': true, style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '360px', overflowY: 'auto', paddingRight: '2px' } },
              shown.map((f, i) =>
                h(FindingCard, { key: f.id, f, expanded: openId === f.id, onToggle: () => setOpenId(openId === f.id ? null : f.id), refresh, navIndex: i, navCount: shown.length })))
            : h(EmptyState, { title: '该状态无记录', hint: '换个状态或清除 severity 过滤试试' })) : null,
        h(Card, {
          title: '幻觉抽检',
          icon: 'shield',
        },
          (snap.quarantine ?? []).length
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '180px', overflowY: 'auto', paddingRight: '2px' } },
              snap.quarantine.map((xq) => h('div', { key: xq.id, style: { display: 'flex', gap: '6px', alignItems: 'baseline', minWidth: 0 } },
                h('span', panel.chip({ borderColor: 'var(--d2d-warn)' }), 'quarantined'),
                h('span', { style: { fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }, title: xq.id }, xq.title || xq.id),
                h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '9px', opacity: '.5', flex: '0 0 auto' } }, String(xq.created_at ?? '').slice(0, 10)))))
            : h(EmptyState, { title: '隔离池空', hint: '幻觉抽检命中的 finding 会先隔离到这里' })),
        h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', // 窄面板自适应(§4.8 容器查询降级)
            gap: '8px', alignItems: 'start',
          },
        }, COLUMNS.map((col) => {
          const items = shown.filter((f) => col.states.includes(f.state))
          return h('div', { key: col.key, ...panel.card, style: { ...panel.card.style, background: 'transparent', display: 'flex', flexDirection: 'column', minWidth: 0 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' } },
              h('span', panel.cardTitle, col.label),
              h('b', { style: { fontSize: '12px' } }, String(macro[col.key] ?? 0))),
            // R5: 列体固定高度 + 列内滚动 —— 115 条 candidate 不再把页面顶出三屏
            items.length
              ? h('div', { 'data-d2d-navlist': true, style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '360px', overflowY: 'auto', paddingRight: '2px' } },
                items.map((f, i) =>
                  h(FindingCard, { key: f.id, f, expanded: openId === f.id, onToggle: () => setOpenId(openId === f.id ? null : f.id), refresh, navIndex: i, navCount: items.length })))
              : h(EmptyState, { title: '空', hint: '该列暂无 finding' }))
        })))
    }
