    // ══════════ view.workitems.js — 待人工队列(1.6.0 Phase B: superagent 机制移植的处置面) ══════════
    // 数据: /d2d/api/workitems(GET 列表+摘要 / POST 人工迁移 — host 半同文件单一事实源)。
    // 影子态(eval_shadowed)与需人工(needs_human)置顶分列: 放行/否决两动作, 迁移表校验在 host。
    // 注意力规则呈现: 只显示需要人的事项在前, 健康态(assigned/done)折叠为计数行。
    // P1(HackerOne Inbox 形态): 左列表右详情 inline 打开, 详情底部 sticky 操作栏
    // (通过/驳回/转派/标误报), 通过或驳回后自动跳下一条; 多选浮动批量栏(改状态/导出),
    // 批量驳回=终态不可逆 → 确认弹窗 + 5 秒内 toast 可撤销(延时执行)。
    const WI_STATUS_LABEL = {
      trigger_received: '已接收', eval_queued: '待评', accepted: '已受理', eval_shadowed: '影子',
      rejected: '已否决', assigned: '在办', needs_human: '需人工', done: '已完成', expired: '已过期',
    }
    const WI_ACTIONS = {
      eval_shadowed: [{ to: 'accepted', label: '放行', tone: 'ok' }, { to: 'rejected', label: '否决', tone: 'warn' }],
      needs_human: [{ to: 'assigned', label: '放行派发', tone: 'ok' }, { to: 'rejected', label: '否决', tone: 'warn' }],
    }
    // B10-A 状态 badge tone 化(小圆点+半透明底); TONE_DOT 为圆点色值映射
    const WI_TONE = { needs_human: 'danger', eval_shadowed: 'warn', done: 'ok', assigned: 'info', accepted: 'info', expired: 'neutral', rejected: 'neutral', eval_queued: 'neutral', trigger_received: 'neutral' }
    const TONE_DOT = { ok: 'var(--d2d-ok)', warn: 'var(--d2d-warn)', danger: 'var(--d2d-danger)', info: 'var(--d2d-info)', neutral: 'var(--d2d-text-lo)' }

    // P1 SLA 展示口径: 仓库无 SLA 定义, 待人工超时阈值取 60 分钟(面板展示用, 待 Marie 确认)。
    const WI_SLA_MINUTES = 60
    // 待人工等待时长: 自进入当前状态起算(history 末条同态记录, 回落 updatedAt/createdAt)。
    // 纯函数(与渲染解耦, 供单测直驱)。
    function workItemWait(w, nowMs, slaMinutes = WI_SLA_MINUTES) {
      const now = Number(nowMs) || Date.now()
      let since = Date.parse(w?.updatedAt ?? '') || Date.parse(w?.createdAt ?? '') || now
      const hist = Array.isArray(w?.history) ? w.history : []
      for (let i = hist.length - 1; i >= 0; i--) {
        const at = Date.parse(hist[i]?.at ?? '')
        if (hist[i]?.status === w.status && at) { since = at; break }
      }
      const waitMs = Math.max(0, now - since)
      const waitMin = Math.floor(waitMs / 60000)
      const slaMs = slaMinutes * 60000
      const remainingMs = slaMs - waitMs
      const overdue = remainingMs < 0
      return {
        waitMs,
        waitLabel: waitMin < 1 ? '已等待不到 1 分钟' : `已等待 ${waitMin} 分钟`,
        slaRemainingMs: remainingMs,
        slaLabel: overdue ? `SLA 已超时 ${Math.floor(-remainingMs / 60000)} 分钟` : `SLA 剩余 ${Math.max(0, Math.floor(remainingMs / 60000))} 分钟`,
        overdue,
      }
    }

    // P1 详情底部操作栏四钮映射(SOC: 通过/驳回/转派/标误报; 目标态以 workitems.mjs
    // TRANSITIONS 为准, 驳回与标误报同落 rejected 终态但理由不同; 非法目标返回 disabled
    // 而非造一个不存在的迁移)。纯函数。
    function detailActionsFor(status) {
      const a = (key, label, to, note, tone, destructive, disabledReason) => ({ key, label, to, note, tone, destructive: !!destructive, disabled: to == null, disabledReason: disabledReason ?? null })
      if (status === 'eval_shadowed') return [
        a('approve', '通过', 'accepted', '面板通过', 'ok', false),
        a('reject', '驳回', 'rejected', '面板驳回', 'warn', true),
        a('reassign', '转派', null, '', 'info', false, '影子单须先通过才能转派'),
        a('false_positive', '标误报', 'rejected', '面板标误报', 'warn', true),
      ]
      if (status === 'needs_human' || status === 'accepted') return [
        a('approve', '通过', 'assigned', '面板通过', 'ok', false),
        a('reject', '驳回', 'rejected', '面板驳回', 'warn', true),
        a('reassign', '转派', 'assigned', '面板转派', 'info', false),
        a('false_positive', '标误报', 'rejected', '面板标误报', 'warn', true),
      ]
      if (status === 'assigned') return [
        a('approve', '通过', 'done', '面板标记完成', 'ok', false),
        a('reject', '驳回', null, '', 'warn', true, '在办单不可驳回'),
        a('reassign', '转派', 'needs_human', '面板转回待人工', 'info', false),
        a('false_positive', '标误报', null, '', 'warn', true, '在办单不可标误报'),
      ]
      return [
        a('approve', '通过', null, '', 'ok', false, '当前状态不可执行'),
        a('reject', '驳回', null, '', 'warn', true, '当前状态不可执行'),
        a('reassign', '转派', null, '', 'info', false, '当前状态不可执行'),
        a('false_positive', '标误报', null, '', 'warn', true, '当前状态不可执行'),
      ]
    }

    // P1 通过/驳回后自动跳下一条: 取列表中当前项的下一条, 末条回上一条, 单条/不在列返回 null。
    function nextWorkItemId(items, currentId) {
      const list = items ?? []
      if (list.length <= 1) return null
      const i = list.findIndex((w) => w.id === currentId)
      if (i === -1) return list[0].id
      if (i < list.length - 1) return list[i + 1].id
      return list[i - 1].id
    }

    // P1 批量计划: 批量通过目标态随源态而定(影子→accepted, 需人工/已受理→assigned);
    // 批量驳回只收 eval_shadowed/needs_human/accepted(余者跳过计数, 不静默谎报)。
    function bulkApproveTarget(w) {
      if (w.status === 'eval_shadowed') return 'accepted'
      if (w.status === 'needs_human' || w.status === 'accepted') return 'assigned'
      return null
    }
    function bulkPlan(items, ids, op) {
      const sel = new Set(ids ?? [])
      const targets = []
      let skipped = 0
      for (const w of items ?? []) {
        if (!sel.has(w.id)) continue
        const to = op === 'approve' ? bulkApproveTarget(w)
          : op === 'reject' ? (['eval_shadowed', 'needs_human', 'accepted'].includes(w.status) ? 'rejected' : null) : null
        if (to) targets.push({ id: w.id, to })
        else skipped++
      }
      return { targets, skipped }
    }

    // P1 批量导出: 选中项 JSON(脱敏字段子集, 不带 payload 全文/ history)。
    function buildWorkItemsExport(items) {
      return JSON.stringify({
        exportedAt: new Date().toISOString(), count: (items ?? []).length,
        items: (items ?? []).map((w) => ({ id: w.id, title: w.title ?? '', status: w.status, source: w.source ?? '', kind: w.kind ?? '', createdAt: w.createdAt ?? '', updatedAt: w.updatedAt ?? '' })),
      }, null, 2)
    }
    function downloadWorkItemsExport(items) {
      try {
        if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false
        const blob = new Blob([buildWorkItemsExport(items)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `d2d-workitems-${new Date().toISOString().slice(0, 10)}.json`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        return true
      } catch { return false }
    }

    /** E38+: 面板建单表单(创建也是"点击可用"的功能面——手动触发/复测请求不经文件投递)。
     *  action='create' 走 intake+eval 门全链(影子语义与插件侧一致): 建单后落在
     *  eval_shadowed(影子)或 needs_human/accepted, 视策略。 */
    function WorkItemCreateForm({ onDone }) {
      const [kind, setKind] = useState('manual')
      const [title, setTitle] = useState('')
      const [ext, setExt] = useState('')
      const [replay, setReplay] = useState('')
      const [msg, setMsg] = useState(null)
      const [busy, setBusy] = useState(false)
      const submit = async () => {
        if (!title.trim()) { setMsg('标题必填'); return }
        if (kind === 'retest' && !ext.trim()) { setMsg('复测工单须填 Finding id'); return }
        setBusy(true); setMsg(null)
        try {
          const j = await postJson('workitems', {
            action: 'create', kind, title: title.trim(), externalId: ext.trim(),
            payload: { replay_result: replay },
          })
          setMsg(`已建单 ${j.item?.id ?? ''}${j.duplicate ? ' · 去重命中' : ''}`)
          setTitle(''); setExt(''); setReplay('')
          onDone?.()
        } catch (e) { setMsg(`建单失败: ${e.message}`) }
        setBusy(false)
      }
      return h('div', { style: { display: 'flex', gap: '5px', alignItems: 'center', flexWrap: 'wrap', padding: '6px 8px', border: '1px dashed var(--d2d-line)', borderRadius: '8px' } },
        h('select', { ...panel.input(), value: kind, onChange: (ev) => setKind(ev.target.value) },
          h('option', { value: 'manual' }, '手动任务'),
          h('option', { value: 'retest' }, '漏洞复测'),
          h('option', { value: 'general' }, '通用')),
        h('input', { ...panel.input(), style: { ...panel.input().style, flex: 1, minWidth: '140px' }, placeholder: kind === 'retest' ? '复测标题(如: 复测 F-1 SQLi)' : '任务标题', value: title, onChange: (ev) => setTitle(ev.target.value) }),
        kind === 'retest' ? h('input', { ...panel.input(), style: { ...panel.input().style, width: '130px' }, placeholder: 'Finding id', value: ext, onChange: (ev) => setExt(ev.target.value) }) : null,
        kind === 'retest' ? h('select', { ...panel.input(), value: replay, onChange: (ev) => setReplay(ev.target.value), title: '外部执行器重放结论(缺省 manual=无法确认)' },
          h('option', { value: '' }, '结论: 无法确认'),
          h('option', { value: 'pass' }, '重放命中(仍可复现)'),
          h('option', { value: 'fail' }, '重放失败(已修复)')) : null,
        h('button', { ...panel.btn(), disabled: busy, onClick: submit }, busy ? '建单中…' : '建单'),
        msg ? h('span', panel.muted(0.65), msg) : null)
    }

    // P1 左列表行: 点行选中进右侧详情(j/k 移动由列表容器 onKeyDown 接); 复选框进多选;
    // 行内放行/否决按钮 stopPropagation(不触发选中); 待人工行带等待+SLA 行, 超时变色。
    function WorkItemRow({ w, onAct, busy, selected, checked, onToggleCheck, onSelect, wait }) {
      const acts = WI_ACTIONS[w.status] ?? []
      const [copied, setCopied] = useState(false)
      const copyId = () => { try { navigator.clipboard?.writeText(w.id).catch(() => { /* 剪贴板拒绝静默 */ }) } catch { /* 无 clipboard API 静默 */ } setCopied(true); setTimeout(() => setCopied(false), 1200) }
      const tone = WI_TONE[w.status] ?? 'neutral'
      const actionable = ['needs_human', 'eval_shadowed'].includes(w.status)
      return h('div', {
        className: 'd2d-wirow', role: 'button', tabIndex: 0, 'aria-label': `${w.title || w.id}(${WI_STATUS_LABEL[w.status] ?? w.status})`,
        onClick: () => onSelect?.(w.id),
        onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onSelect?.(w.id) } },
        style: { display: 'flex', gap: '8px', alignItems: 'flex-start', padding: '7px 8px', border: `1px solid ${selected ? 'var(--d2d-brand)' : 'var(--d2d-line)'}`, borderRadius: '8px', minWidth: 0, cursor: 'pointer',
          background: selected ? 'color-mix(in srgb, var(--d2d-brand) 8%, transparent)' : 'transparent' },
      },
        h('input', { type: 'checkbox', 'aria-label': `选择 ${w.id}`, checked: !!checked,
          onClick: (ev) => ev.stopPropagation(),
          onChange: () => onToggleCheck?.(w.id),
          style: { flex: '0 0 auto', marginTop: '3px', accentColor: 'var(--d2d-brand)' } }),
        h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' } },
          h('div', { style: { display: 'flex', gap: '6px', alignItems: 'baseline', minWidth: 0 } },
            h('span', { className: 'd2d-codeid', title: '点击复制工单 ID', onClick: (ev) => { ev.stopPropagation(); copyId() } },
              copied ? '已复制 ✓' : [w.id, h(IconCopy, { size: 10 })]),
            h('span', panel.chipTone(tone),
              h('span', { style: { width: '6px', height: '6px', borderRadius: '50%', background: TONE_DOT[tone], flex: '0 0 auto' } }),
              WI_STATUS_LABEL[w.status] ?? w.status),
            h('span', panel.chip(), `${w.source}/${w.kind}`)),
          h('div', { style: { fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: w.title }, w.title || '(无标题)'),
          actionable && wait ? h('div', { style: { fontSize: '11px', color: wait.overdue ? 'var(--d2d-danger)' : 'var(--d2d-text-mid)' } }, `${wait.waitLabel} · ${wait.slaLabel}`) : null,
          w.disposition?.reason ? h('div', panel.muted(0.55), `判词: ${w.disposition.reason}`) : null,
          w.url ? h('div', panel.muted(0.5), w.url) : null),
        h('div', { style: { display: 'flex', gap: '5px', flex: '0 0 auto', alignSelf: 'center' }, onClick: (ev) => ev.stopPropagation() },
          acts.length
            ? acts.map((a) => h('button', {
                key: a.to, style: { ...panel.btn().style, ...(a.tone === 'ok' ? { borderColor: 'var(--d2d-ok)', color: 'var(--d2d-ok)' } : {}) },
                disabled: busy === w.id, onClick: () => onAct(w, a.to),
              }, busy === w.id ? '…' : a.label))
            : h('span', panel.muted(0.4), '—')))
    }

    // P1 右详情: 全量字段 + 转移审计时间线 + 底部 sticky 操作栏(通过/驳回/转派/标误报)。
    // 驳回与标误报为终态不可逆 → 走 onRequestDestructive(父级 ConfirmModal 二次确认);
    // 通过/转派直接 onAct。reason 为空时用动作缺省 note。
    function WorkItemDetail({ w, nowMs, busy, onAct, onRequestDestructive }) {
      const [reason, setReason] = useState('')
      if (!w) return h('div', panel.card, h(EmptyState, { title: '未选中工单', hint: '从左侧选择一条工单查看详情' }))
      const wait = workItemWait(w, nowMs)
      const actions = detailActionsFor(w.status)
      const tone = WI_TONE[w.status] ?? 'neutral'
      const hist = Array.isArray(w.history) ? w.history : []
      return h('div', { ...panel.card, style: { ...panel.card.style, padding: 0, overflow: 'hidden', minHeight: 0 } },
        h('div', { style: { flex: 1, minHeight: 0, maxHeight: '380px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', padding: 'var(--d2d-card-pad)', paddingBottom: '8px' } },
          h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
            h('span', { ...panel.mono, style: { ...panel.mono.style, fontWeight: 600 } }, w.id),
            h('span', panel.chipTone(tone),
              h('span', { style: { width: '6px', height: '6px', borderRadius: '50%', background: TONE_DOT[tone], flex: '0 0 auto' } }),
              WI_STATUS_LABEL[w.status] ?? w.status),
            h('span', panel.chip(), `${w.source}/${w.kind}`)),
          h('div', { style: { fontSize: '13px', fontWeight: 600, lineHeight: 1.5, wordBreak: 'break-word' } }, w.title || '(无标题)'),
          h('div', { style: { fontSize: '11px', color: wait.overdue ? 'var(--d2d-danger)' : 'var(--d2d-text-mid)' } }, `${wait.waitLabel} · ${wait.slaLabel}`),
          w.disposition?.reason ? h('div', panel.muted(0.65), `判词: ${w.disposition.reason}`) : null,
          w.url ? h('div', panel.muted(0.55), w.url) : null,
          h('div', panel.muted(0.55), `创建: ${w.createdAt ?? '?'} · 更新: ${w.updatedAt ?? '?'}`),
          w.externalId ? h('div', panel.muted(0.55), `外部 id: ${w.externalId}`) : null,
          hist.length
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', borderTop: '1px solid var(--d2d-line)', paddingTop: '8px' } },
              h('div', panel.muted(0.65), '转移审计'),
              hist.map((hh, i) => h('div', { key: `${hh.at ?? ''}-${i}`, style: { display: 'flex', gap: '6px', alignItems: 'baseline', fontSize: '11px', minWidth: 0 } },
                h('span', { ...panel.mono, style: { ...panel.mono.style, fontSize: '10px', color: 'var(--d2d-text-lo)', flex: '0 0 auto' } }, String(hh.at ?? '').slice(0, 19).replace('T', ' ')),
                h('span', { style: { flex: '0 0 auto' } }, WI_STATUS_LABEL[hh.status] ?? hh.status),
                h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: '.7' } }, `${hh.actor ?? ''}${hh.note ? ` · ${hh.note}` : ''}`))))
            : h('div', panel.muted(0.4), '无转移记录'),
          h('div', { style: { position: 'sticky', bottom: 0, background: 'var(--d2d-bg-1)', borderTop: '1px solid var(--d2d-line)', margin: '8px calc(var(--d2d-card-pad) * -1) calc(var(--d2d-card-pad) * -1)', padding: '10px var(--d2d-card-pad)', display: 'flex', flexDirection: 'column', gap: '6px' } },
            h('input', { ...panel.input({ flex: 1 }), placeholder: '处置理由(可空, 缺省用动作说明)', value: reason, disabled: !!busy, onChange: (ev) => setReason(ev.target.value) }),
            h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
              actions.map((a) => h('button', {
                key: a.key, className: 'd2d-btn',
                ...panel.btn({
                  borderColor: a.tone === 'ok' ? 'var(--d2d-ok)' : a.destructive ? 'var(--d2d-danger)' : 'var(--d2d-line)',
                  color: a.tone === 'ok' ? 'var(--d2d-ok)' : a.destructive ? 'var(--d2d-danger)' : 'var(--d2d-text-mid)',
                }),
                disabled: !!busy || a.disabled,
                title: a.disabled ? (a.disabledReason ?? '当前状态不可执行') : a.label,
                onClick: () => {
                  const note = reason.trim() || a.note
                  if (a.destructive) onRequestDestructive?.(w, a, note)
                  else onAct(w, a.to, note)
                },
              }, a.label))))))
    }

    // P1 多选浮动批量栏(Pentest-Tools 形态): 仅多选时出现, sticky 贴底; 改状态(通过/
    // 驳回)/导出/清除选择。驳回=终态不可逆, 父级先 ConfirmModal 再延时执行。
    function BulkBar({ selectedCount, totalCount, busy, onApprove, onReject, onExport, onClear }) {
      return h('div', { style: { position: 'sticky', bottom: '8px', zIndex: 10, display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', background: 'var(--d2d-bg-1)', border: '1px solid var(--d2d-brand)', borderRadius: '10px', padding: '8px 10px', boxShadow: 'var(--d2d-shadow)' } },
        h('span', { style: { fontSize: '11px', fontWeight: 600, flex: 1, minWidth: '80px' } }, `已选 ${selectedCount} / ${totalCount} 条`),
        h('button', { ...panel.btn({ borderColor: 'var(--d2d-ok)', color: 'var(--d2d-ok)' }), disabled: !!busy, onClick: onApprove }, busy === 'bulk-approve' ? '通过中…' : '通过'),
        h('button', { ...panel.btn({ borderColor: 'var(--d2d-danger)', color: 'var(--d2d-danger)' }), disabled: !!busy, onClick: onReject }, busy === 'bulk-reject' ? '驳回中…' : '驳回'),
        h('button', { ...panel.btn(), disabled: !!busy, onClick: onExport }, '导出'),
        h('button', { ...panel.btn(), disabled: !!busy, onClick: onClear }, '清除选择'))
    }

    function WorkItemsView(props) {
      const { visible } = props
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      const [busy, setBusy] = useState(null)
      const [tick, setTick] = useState(0)
      const [selectedId, setSelectedId] = useState(null)
      const [checked, setChecked] = useState(() => new Set())
      const [confirm, setConfirm] = useState(null)
      const { toasts, pushToast, dismissToast } = useToasts()
      useEffect(() => {
        if (!visible) return undefined
        // E40-C1: setTimeout 链式(不堆积) + AbortSignal
        const ac = new AbortController()
        let alive = true
        let t = null
        const load = async () => {
          try {
            const j = await fetchApi('workitems', { signal: ac.signal })
            if (alive) { setData(j); setErr(null) }
          } catch (e) {
            if (alive && e?.name !== 'AbortError') setErr(e.message)
          } finally {
            if (alive && !ac.signal.aborted) t = setTimeout(load, 4000)
          }
        }
        void load()
        return () => { alive = false; ac.abort(); if (t) clearTimeout(t) }
      }, [visible, tick])
      // P1: 数据到达后默认选中首条待人工项; 当前选中项离队(处置后)时自动补位。
      useEffect(() => {
        const pri = (data?.items ?? []).filter((w) => ['needs_human', 'eval_shadowed'].includes(w.status))
        if (pri.length && !pri.some((w) => w.id === selectedId)) setSelectedId(pri[0].id)
      }, [data])
      const handleToastExpire = (toast) => {
        if (typeof toast.onExpire === 'function') toast.onExpire(toast)
        else dismissToast(toast.id)
      }
      const handleToastAction = (toast) => {
        if (typeof toast.onAction === 'function') toast.onAction(toast)
      }
      const act = async (w, to, note) => {
        setBusy(w.id)
        try {
          await postJson('workitems', { id: w.id, to, note: note ?? `面板人工${to === 'rejected' ? '否决' : '放行'}` })
          pushToast({ kind: 'ok', text: `${w.id} → ${WI_STATUS_LABEL[to] ?? to} ✓` })
          // P1: 通过/驳回后自动跳下一条(离队态才跳; 失败留在原条)
          const pri = (data?.items ?? []).filter((x) => ['needs_human', 'eval_shadowed'].includes(x.status))
          if (['accepted', 'assigned', 'rejected', 'done'].includes(to)) setSelectedId(nextWorkItemId(pri, w.id))
          setChecked((prev) => { const next = new Set(prev); next.delete(w.id); return next })
          setTick((t) => t + 1)
        } catch (e) {
          pushToast({ kind: 'danger', text: `${w.id} 失败: ${e.message}` })
        }
        setBusy(null)
      }
      const runBulk = async (targets, label) => {
        setBusy(`bulk-${label === '通过' ? 'approve' : 'reject'}`)
        let ok = 0
        const fails = []
        for (const t of targets) {
          try {
            await postJson('workitems', { id: t.id, to: t.to, note: `面板批量${label}` })
            ok++
          } catch (e) { fails.push(t.id) }
        }
        setBusy(null)
        setChecked(new Set())
        setTick((t) => t + 1)
        pushToast({ kind: fails.length ? 'warn' : 'ok', text: `批量${label}完成: 成功 ${ok} 条${fails.length ? `, 失败 ${fails.length} 条(${fails.join(', ')})` : ''}` })
      }
      // P1: 批量驳回延时执行 — 确认后先 toast(5 秒撤销窗), 超时才真正出网; 点撤销卸载
      // toast 清 timer, onExpire 永不触发(不可逆操作不执行即最安全)。
      const scheduleBulkReject = (targets) => {
        pushToast({
          kind: 'warn', timeoutMs: 5000, actionLabel: '撤销',
          text: `将在 5 秒后驳回 ${targets.length} 条(终态, 不可恢复)`,
          onAction: () => { pushToast({ kind: 'info', text: '已撤销批量驳回' }) },
          onExpire: (toast) => { dismissToast(toast.id); void runBulk(targets, '驳回') },
        })
      }
      const doConfirm = () => {
        if (!confirm) return
        const target = confirm.target
        setConfirm(null)
        if (target.type === 'single') {
          const w = (data?.items ?? []).find((x) => x.id === target.id)
          if (w) void act(w, target.to, target.note)
        } else if (target.type === 'bulk-reject') {
          const plan = bulkPlan(data?.items ?? [], target.ids, 'reject')
          if (!plan.targets.length) pushToast({ kind: 'warn', text: '所选均不可驳回' })
          else scheduleBulkReject(plan.targets)
        }
      }
      const requestDestructive = (w, action, note) => {
        setConfirm({
          title: `${action.label}确认`, danger: true, confirmLabel: `确认${action.label}`,
          body: `${w.id}「${w.title || '(无标题)'}」→ ${action.to}(终态, 不可恢复)。理由: ${note || action.note}`,
          target: { type: 'single', id: w.id, to: action.to, note: note || action.note },
        })
      }
      const bulkApprove = () => {
        const plan = bulkPlan(data?.items ?? [], [...checked], 'approve')
        if (!plan.targets.length) { pushToast({ kind: 'warn', text: '所选均不可通过' }); return }
        if (plan.skipped) pushToast({ kind: 'info', text: `${plan.skipped} 条当前状态不可通过, 已跳过` })
        void runBulk(plan.targets, '通过')
      }
      const bulkReject = () => {
        const plan = bulkPlan(data?.items ?? [], [...checked], 'reject')
        if (!plan.targets.length) { pushToast({ kind: 'warn', text: '所选均不可驳回' }); return }
        setConfirm({
          title: '批量驳回确认', danger: true, confirmLabel: '确认驳回',
          body: `将驳回 ${plan.targets.length} 条工单${plan.skipped ? `(${plan.skipped} 条当前状态不可驳回, 将跳过)` : ''}。驳回为终态, 不可恢复; 确认后 5 秒内可在提示中撤销。`,
          target: { type: 'bulk-reject', ids: [...checked] },
        })
      }
      const bulkExport = () => {
        const items = (data?.items ?? []).filter((w) => checked.has(w.id))
        if (!items.length) { pushToast({ kind: 'warn', text: '未选中任何工单' }); return }
        if (downloadWorkItemsExport(items)) pushToast({ kind: 'ok', text: `已导出 ${items.length} 条工单(JSON)` })
        else pushToast({ kind: 'warn', text: '导出失败: 当前环境不支持文件下载' })
      }
      const toggleCheck = (id) => {
        setChecked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
      }
      const toggleCheckAll = (pri) => {
        setChecked((prev) => {
          const all = pri.every((w) => prev.has(w.id))
          if (all) return new Set()
          return new Set([...prev, ...pri.map((w) => w.id)])
        })
      }
      const onListKeyDown = (ev, pri) => {
        if (ev.key !== 'j' && ev.key !== 'k') return
        const i = pri.findIndex((w) => w.id === selectedId)
        const next = ev.key === 'j' ? pri[Math.min((i < 0 ? -1 : i) + 1, pri.length - 1)] : pri[Math.max((i < 0 ? 1 : i) - 1, 0)]
        if (next) { ev.preventDefault(); setSelectedId(next.id) }
      }
      if (err && !data) return h(FailClosedBanner, { err: { message: err }, title: '待人工队列不可达', onRetry: () => setTick((t) => t + 1) })
      if (!data) return h(Skeleton, { rows: 4 })
      const priority = (data.items ?? []).filter((w) => ['needs_human', 'eval_shadowed'].includes(w.status))
      const rest = (data.items ?? []).filter((w) => !['needs_human', 'eval_shadowed'].includes(w.status))
        .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
      const selected = priority.find((w) => w.id === selectedId) ?? null
      const nowMs = Date.now()
      return h('div', panel.root, Style(),
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
          Object.entries(data.summary ?? {}).filter(([k]) => k !== 'total' && k !== 'rejected').map(([k, v]) =>
            h('span', { key: k, ...panel.chip({ borderColor: k === 'needs_human' && v > 0 ? 'var(--d2d-sev-high)' : k === 'eval_shadowed' && v > 0 ? 'var(--d2d-warn)' : 'var(--d2d-line)' }) },
              `${WI_STATUS_LABEL[k] ?? k} ${v}`))),
        h(WorkItemCreateForm, { onDone: () => setTick((x) => x + 1) }),
        priority.length
          ? h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'stretch' } },
            h('div', { style: { flex: '1 1 240px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' } },
              h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
                h('input', { type: 'checkbox', 'aria-label': '全选待人工项', checked: priority.length > 0 && priority.every((w) => checked.has(w.id)),
                  onChange: () => toggleCheckAll(priority), style: { accentColor: 'var(--d2d-brand)' } }),
                h('span', panel.muted(0.65), `待人工 ${priority.length} 条${checked.size ? ` · 已选 ${checked.size} 条` : ''}`)),
              h('div', { onKeyDown: (ev) => onListKeyDown(ev, priority), style: { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '420px', overflowY: 'auto', paddingRight: '2px' } },
                priority.map((w) => h(WorkItemRow, { key: w.id, w, onAct: act, busy, selected: w.id === selectedId, checked: checked.has(w.id), onToggleCheck: toggleCheck, onSelect: setSelectedId, wait: workItemWait(w, nowMs) })))),
            h('div', { style: { flex: '2 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column' } },
              h(WorkItemDetail, { w: selected, nowMs, busy, onAct: act, onRequestDestructive: requestDestructive })))
          : h('div', panel.card, h(EmptyState, { title: '暂无待人工事项', hint: '三环产出后自动入列 — 影子单与需人工单会置顶出现在这里' })),
        checked.size
          ? h(BulkBar, { selectedCount: checked.size, totalCount: (data.items ?? []).length, busy, onApprove: bulkApprove, onReject: bulkReject, onExport: bulkExport, onClear: () => setChecked(new Set()) })
          : null,
        rest.length
          ? h(Card, { title: '历史工单', icon: 'history' },
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '260px', overflowY: 'auto' } },
              rest.map((w) => h('div', { key: w.id, style: { display: 'flex', gap: '6px', alignItems: 'baseline', minWidth: 0 } },
                h('span', { ...panel.mono, style: { ...panel.mono.style, flex: '0 0 auto' } }, w.id),
                h('span', panel.chip(), WI_STATUS_LABEL[w.status] ?? w.status),
                h('span', { style: { fontSize: '11px', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, w.title || '(无标题)')))))
          : null,
        h(ToastStack, { toasts, onDismiss: dismissToast, onAction: handleToastAction, onExpire: handleToastExpire }),
        h(ConfirmModal, { open: !!confirm, title: confirm?.title, body: confirm?.body, confirmLabel: confirm?.confirmLabel, danger: confirm?.danger, busy: !!busy, onConfirm: doConfirm, onCancel: () => setConfirm(null) }))
    }
