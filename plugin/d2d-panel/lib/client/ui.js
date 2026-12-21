    // ══════════ ui.js — DSW 令牌样式 / 语义色 / 轮询 hook / 原语 ══════════
    const POLL_MS = 2000
    // 黑色主题(O-2 结构性修复): 面板强制自有深色令牌, 不再经 var(--dsw-alias-*)
    // 跟随宿主主题 —— 宿主 dsh web 是浅色时 alias 会解成浅底/深字, 面板
    // 全站发白、辅助文字对比度只剩 3.5:1。字面量即 DSW zinc 系(spec §0/
    // DESIGN.md 方向 A: #09090b/#131316/#1b1b1f + 品牌 #4d6bfe), 宿主
    // 自身浅色主题不受影响(面板根节点以下才消费这些变量)。
    // 文字三级对比度(实测, WCAG AA 4.5:1): hi 16.9 / mid 7.2 / lo 5.5(底 #131316)。
    // lo 取 #8b8b93 而非 mockup 的 #6b6b74(后者仅 3.51:1, 小字不可读)。
    const SEMANTIC_CSS = [
      // 语义色(sev 五级/ring 五环)—— FindingCard 色轨/环徽章等语义面专用, B10 不动
      '.d2d-panel{--d2d-sev-critical:#e5484d;--d2d-sev-high:#f0773c;--d2d-sev-medium:#d8a021;--d2d-sev-low:#58a36a;--d2d-sev-info:#8e97a8;',
      '--d2d-ring-discovery:#4d6bfe;--d2d-ring-deep:#9b7bff;--d2d-ring-creative:#f5a623;--d2d-ring-verify:#2fb6a3;--d2d-ring-study:#8e97a8;',
      // 形态令牌层: 面板自有深色字面量(见上注); DSW alias 只留字体栈回落, 不再参与颜色
      '--d2d-bg-0:#09090b;--d2d-bg-1:#131316;--d2d-bg-2:#1b1b1f;',
      '--d2d-text-hi:#f4f4f5;--d2d-text-mid:#a1a1aa;--d2d-text-lo:#8b8b93;',
      '--d2d-line:rgba(63,63,70,.55);--d2d-line-strong:rgba(82,82,91,.75);--d2d-brand:#4d6bfe;',
      // 统一字栈: 中文系统 sans + 等宽 mono(数字 tabular-nums 对齐); 字号四档
      // 标题 13 / 正文 12 / 辅助 11 / 徽标 10, 行高 1.5/1.6 两档
      '--d2d-font-sans:var(--dsw-font-sans,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif);',
      '--d2d-font-mono:var(--dsw-font-mono,ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace);',
      '--d2d-fs-title:13px;--d2d-fs-body:12px;--d2d-fs-aux:11px;--d2d-fs-badge:10px;',
      // P0 混搭: 卡片形态取 B(16px 圆角/20px 内边距/柔和阴影/宽松间距), 密度取 A(12px 正文/mono 数字);
      // 深色底上的阴影不用 B 的浅色值, 改用黑色柔和阴影(层级靠底色提亮+阴影, 不靠纯黑)。
      '--d2d-radius-card:16px;--d2d-card-pad:20px;--d2d-gap:12px;',
      '--d2d-shadow:0 1px 2px rgba(0,0,0,.35),0 4px 16px rgba(0,0,0,.25);',
      // 四状态 tone 对色(bg/line=500 色系分量, 文字=400 色; mockup 对齐)
      '--d2d-ok:#34d399;--d2d-ok-bg:rgba(16,185,129,.1);--d2d-ok-line:rgba(16,185,129,.22);',
      '--d2d-warn:#fbbf24;--d2d-warn-bg:rgba(245,158,11,.1);--d2d-warn-line:rgba(245,158,11,.22);',
      '--d2d-danger:#fb7185;--d2d-danger-bg:rgba(244,63,94,.1);--d2d-danger-line:rgba(244,63,94,.22);',
      '--d2d-info:#60a5fa;--d2d-info-bg:rgba(59,130,246,.1);--d2d-info-line:rgba(59,130,246,.22)}',
      // 黑色主题交互层: 面板内一切可交互面统一 hover/focus/active/选中态;
      // 动效只用 120/150/200ms 三档(spec §4.8, 字面量零容忍); 全包 reduced-motion。
      '.d2d-panel{font-family:var(--d2d-font-sans);line-height:1.5}',
      '.d2d-panel :focus-visible{outline:2px solid var(--d2d-brand);outline-offset:2px}',
      '.d2d-panel input:focus,.d2d-panel select:focus{border-color:var(--d2d-brand);outline:none}',
      '.d2d-panel input:focus-visible,.d2d-panel select:focus-visible{outline:2px solid var(--d2d-brand);outline-offset:1px}',
      '.d2d-btn{transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease}',
      '.d2d-btn:hover:not([disabled]){border-color:var(--d2d-line-strong);background:color-mix(in srgb,var(--d2d-text-hi) 6%,var(--d2d-bg-2));color:var(--d2d-text-hi)}',
      '.d2d-btn:active:not([disabled]){transform:translateY(1px);filter:brightness(1.15)}',
      '.d2d-btn[disabled]{opacity:.45;cursor:not-allowed}',
      '.d2d-card-clickable{transition:border-color .15s ease,box-shadow .15s ease}',
      '.d2d-card-clickable:hover{border-color:var(--d2d-line-strong);box-shadow:var(--d2d-shadow)}',
      '.d2d-findcard{transition:background-color .12s ease,border-color .12s ease}',
      '.d2d-findcard:hover{border-color:var(--d2d-line-strong);background:color-mix(in srgb,var(--d2d-text-hi) 4%,transparent)}',
      '.d2d-wirow{transition:background-color .12s ease,border-color .12s ease}',
      '.d2d-wirow:hover{border-color:var(--d2d-line-strong);background:color-mix(in srgb,var(--d2d-text-hi) 4%,transparent)}',
      '.d2d-maintab{transition:background-color .15s ease,color .15s ease}',
      '.d2d-maintab:hover{color:var(--d2d-text-hi);background:color-mix(in srgb,var(--d2d-text-hi) 5%,transparent)}',
      '.d2d-stepchip{transition:border-color .15s ease,background-color .15s ease}',
      '.d2d-stepchip:hover{border-color:var(--d2d-line-strong)}',
      '.d2d-chain-node{transition:opacity .12s ease}',
      '.d2d-chain-node:hover rect{opacity:.3}',
      '.d2d-chain-node:focus-visible{outline:2px solid var(--d2d-brand);outline-offset:1px}',
      '.d2d-chain-node:focus-visible rect{stroke-width:2}',
      '.d2d-chain-tlgroup{transition:background-color .12s ease}',
      '.d2d-chain-tlgroup:hover{background:color-mix(in srgb,var(--d2d-text-hi) 5%,transparent)}',
      '.d2d-chain-tlrow{transition:background-color .12s ease}',
      '.d2d-chain-tlrow:hover{background:color-mix(in srgb,var(--d2d-text-hi) 4%,transparent)}',
      // 空态: 居中引导(虚线框+标题+提示), 不再是一行裸灰字
      '.d2d-empty{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;border:1px dashed var(--d2d-line);border-radius:8px;padding:16px 12px;background:color-mix(in srgb,var(--d2d-bg-2) 45%,transparent)}',
      '.d2d-empty-title{font-size:var(--d2d-fs-body);font-weight:600;color:var(--d2d-text-mid);line-height:1.5}',
      '.d2d-empty-hint{font-size:var(--d2d-fs-aux);color:var(--d2d-text-lo);line-height:1.6}',
      // B10 行为类(内联 style 写不了 :hover —— hover/focus 态收敛此处; 白系透明=mockup 风格)
      '.d2d-formrow{transition:border-color .15s ease,background-color .15s ease,transform .15s ease}',
      '.d2d-formrow:hover{border-color:color-mix(in srgb,var(--d2d-text-hi) 16%,transparent);background:color-mix(in srgb,var(--d2d-text-hi) 3.5%,transparent)}',
      '.d2d-iconbtn{display:inline-flex;align-items:center;justify-content:center;border-radius:6px;opacity:.65;transition:opacity .15s ease,background-color .15s ease,color .15s ease}',
      '.d2d-iconbtn:hover{opacity:1;background:color-mix(in srgb,var(--d2d-text-hi) 8%,transparent)}',
      '.d2d-iconbtn[disabled]{opacity:.35;cursor:default}',
      '.d2d-tablerow{transition:background-color .12s ease;cursor:pointer}',
      '.d2d-tablerow:hover{background:color-mix(in srgb,var(--d2d-text-hi) 6%,transparent)}',
      '.d2d-rows>.d2d-tablerow:nth-child(even){background:color-mix(in srgb,var(--d2d-text-hi) 3%,transparent)}',
      '.d2d-rows>.d2d-tablerow:nth-child(even):hover{background:color-mix(in srgb,var(--d2d-text-hi) 6%,transparent)}',
      '.d2d-codeid{font-family:var(--d2d-font-mono);font-size:10px;background:var(--d2d-bg-2);border:1px solid var(--d2d-line);border-radius:4px;padding:1px 5px;cursor:copy;display:inline-flex;align-items:center;gap:4px}',
      '.d2d-codeid:hover{border-color:color-mix(in srgb,var(--d2d-text-hi) 16%,transparent);color:var(--d2d-ok)}',
      '.d2d-pill:hover{filter:brightness(1.25)}',
      // P0 混搭行为类: KPI 钻取卡 hover/键盘焦点态 + 过滤芯片 hover/按下态(内联 style 写不了 :hover/伪类)
      '.d2d-kpi{transition:border-color .15s ease,background-color .15s ease,box-shadow .15s ease}',
      '.d2d-kpi:hover{border-color:var(--d2d-line-strong);box-shadow:var(--d2d-shadow)}',
      '.d2d-kpi:active{transform:translateY(1px)}',
      '.d2d-kpi:focus-visible{outline:2px solid var(--d2d-brand);outline-offset:2px}',
      '.d2d-filterchip{transition:border-color .15s ease,background-color .15s ease,filter .15s ease}',
      '.d2d-filterchip:hover{border-color:var(--d2d-line-strong)}',
      '.d2d-filterchip:active{transform:translateY(1px)}',
      '.d2d-filterchip[aria-pressed="true"]{border-color:var(--d2d-brand);background:color-mix(in srgb,var(--d2d-brand) 12%,transparent)}',
      '.d2d-sevbadge:hover{filter:brightness(1.25)}',
      // B10 面板内滚动条(mockup 风格; 作用域限 .d2d-panel 后代不污染宿主)
      '.d2d-panel ::-webkit-scrollbar,.d2d-panel::-webkit-scrollbar{width:6px;height:6px}',
      '.d2d-panel ::-webkit-scrollbar-track,.d2d-panel::-webkit-scrollbar-track{background:transparent}',
      '.d2d-panel ::-webkit-scrollbar-thumb,.d2d-panel::-webkit-scrollbar-thumb{background:var(--d2d-bg-2);border-radius:9999px}',
      '.d2d-panel ::-webkit-scrollbar-thumb:hover,.d2d-panel::-webkit-scrollbar-thumb:hover{background:var(--d2d-line-strong)}',
      '@keyframes d2d-pulse{0%,100%{opacity:1}50%{opacity:.35}}',
      '@keyframes d2d-shimmer{0%{opacity:.45}50%{opacity:.9}100%{opacity:.45}}',
      '@keyframes d2d-ping{75%,100%{transform:scale(2);opacity:0}}',
      '@keyframes d2d-fade-in{from{opacity:0}}',
      '@keyframes d2d-slide-in{from{transform:translateX(24px);opacity:0}}',
      '.d2d-panel button{cursor:pointer}',
      '@media (prefers-reduced-motion: no-preference){',
      '.d2d-dot-running{animation:d2d-pulse 2s ease-in-out infinite}',
      '.d2d-ping{animation:d2d-ping 1.6s cubic-bezier(0,0,.2,1) infinite}',
      '.d2d-skel{animation:d2d-shimmer 1.6s ease-in-out infinite}}',
      // 减动效: 脉冲/shimmer/进出场/过渡全停(与 no-preference 门配对, spec §4.8)
      '@media (prefers-reduced-motion: reduce){',
      '.d2d-panel *{transition:none!important;animation:none!important}}',
    ].join('\n')

    const sevColor = (s) => `var(--d2d-sev-${String(s || 'info').toLowerCase()}, var(--d2d-sev-info))`
    const ringColor = (r) => `var(--d2d-ring-${String(r || '').toLowerCase()}, var(--d2d-sev-info))`

    const panel = {
      root: {
        className: 'd2d-panel',
        style: {
          background: 'var(--d2d-bg-1)', // 黑色主题: 面板自有深底, 不跟随宿主浅色
          color: 'var(--d2d-text-hi)', fontFamily: 'var(--d2d-font-sans)', fontSize: '12px', // P0 混搭密度取 A: 12px 正文
          padding: '12px 14px',
          display: 'flex', flexDirection: 'column', gap: 'var(--d2d-gap)', // P0 混搭间距取 B: 宽松 12px
          overflowY: 'auto', height: '100%', boxSizing: 'border-box', minWidth: 0,
        },
      },
      card: { style: { border: '1px solid color-mix(in srgb, var(--d2d-text-hi) 8%, transparent)', borderRadius: 'var(--d2d-radius-card)', padding: 'var(--d2d-card-pad)', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0,
        background: 'color-mix(in srgb, var(--d2d-bg-1) 65%, transparent)', boxShadow: 'var(--d2d-shadow)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' } },
      // 卡头: 13px/600/高对比(旧 12px/500/opacity .8 在深底上糊)
      cardTitle: { style: { fontSize: 'var(--d2d-fs-title)', fontWeight: 600, color: 'var(--d2d-text-hi)', margin: 0 } },
      mono: { style: { fontFamily: 'var(--d2d-font-mono)', fontSize: '11px', fontVariantNumeric: 'tabular-nums' } },
      // 辅助文字: 实色分级(旧 opacity .4/.45 叠在已暗的 lo 色上对比度只剩 ~2:1);
      // o>=0.6 → mid(#a1a1aa 7.2:1), 否则 lo(#8b8b93 5.5:1), 字号一律 11px
      muted: (o = 0.65) => ({ style: { color: o >= 0.6 ? 'var(--d2d-text-mid)' : 'var(--d2d-text-lo)', fontSize: '11px' } }),
      chip: (extra = {}) => ({ style: { display: 'inline-flex', alignItems: 'center', gap: '4px', border: '1px solid var(--d2d-line)', borderRadius: '5px', padding: '1px 6px', fontSize: '11px', whiteSpace: 'nowrap', ...extra } }),
      // B10-A 五态半透明 badge(ok/warn/danger/info/neutral)——bg@10%+line@22% 对色
      chipTone: (tone, extra = {}) => {
        const t = { ok: ['--d2d-ok-bg', '--d2d-ok-line', '--d2d-ok'],
          warn: ['--d2d-warn-bg', '--d2d-warn-line', '--d2d-warn'],
          danger: ['--d2d-danger-bg', '--d2d-danger-line', '--d2d-danger'],
          info: ['--d2d-info-bg', '--d2d-info-line', '--d2d-info'] }[tone]
          ?? ['--d2d-bg-2', '--d2d-line', '--d2d-text-mid']
        return { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', background: `var(${t[0]})`, border: `1px solid var(${t[1]})`, color: `var(${t[2]})`, borderRadius: '5px', padding: '1px 7px', fontSize: '11px', fontWeight: 600, lineHeight: 1.6, whiteSpace: 'nowrap', ...extra } }
      },
      dot: (color, pulse) => ({ className: pulse ? 'd2d-dot-running' : undefined, style: { width: '7px', height: '7px', borderRadius: '50%', background: color, flex: '0 0 auto' } }),
      btn: (extra = {}) => ({ className: 'd2d-btn', style: { fontSize: '11px', fontWeight: 500, border: '1px solid var(--d2d-line)', borderRadius: '6px', padding: '3px 10px', background: 'var(--d2d-bg-2)', color: 'var(--d2d-text-hi)', whiteSpace: 'nowrap', ...extra } }),
      input: (extra = {}) => ({ style: { fontSize: '11px', border: '1px solid var(--d2d-line)', borderRadius: '6px', padding: '3px 8px', background: 'var(--d2d-bg-2)', color: 'var(--d2d-text-hi)', minWidth: 0, ...extra } }),
      rail: (color) => ({ style: { width: '3px', borderRadius: '2px', background: color, flex: '0 0 auto', alignSelf: 'stretch' } }),
    }

    // P0 混搭 severity 徽标(三通道编码: 圆点 + 文字 + 边框色, 不单靠颜色; 卡片左轨 3px
    // 边条是第一通道, 见 FindingCard)。黑色主题: 着色底(12% 混色)+55% 边+600 字重,
    // 不再是透明底细字(浅底上发飘的根因); 可点击形态 = 过滤芯片(role=button + aria-pressed,
    // 键盘 Enter/空格触发, 与 .d2d-filterchip 行为类配对; class 一律 d2d- 前缀)。
    const SEV_ORDER = ['critical', 'high', 'medium', 'low', 'info']
    function SevBadge({ sev, count, onClick, active, small, title }) {
      const s = String(sev || 'info').toLowerCase()
      const color = sevColor(s)
      const label = count == null ? s : `${s} ${count}`
      const clickable = typeof onClick === 'function'
      return h('span', {
        className: 'd2d-sevbadge' + (clickable ? ' d2d-filterchip' : ''),
        ...(clickable ? {
          role: 'button', tabIndex: 0, 'aria-pressed': active ? 'true' : 'false',
          onClick,
          onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onClick() } },
        } : {}),
        title: title ?? `severity ${s}`,
        style: {
          display: 'inline-flex', alignItems: 'center', gap: '5px',
          fontSize: small ? '9px' : '11px', fontWeight: 600, lineHeight: 1.6, whiteSpace: 'nowrap',
          border: `1px solid ${active ? 'var(--d2d-brand)' : `color-mix(in srgb, ${color} 55%, transparent)`}`,
          borderRadius: '5px', padding: small ? '0 5px' : '1px 7px',
          color, background: active ? 'color-mix(in srgb, var(--d2d-brand) 12%, transparent)' : `color-mix(in srgb, ${color} 12%, transparent)`,
          cursor: clickable ? 'pointer' : 'default',
        },
      },
        h('span', { 'aria-hidden': true, style: { width: small ? '6px' : '7px', height: small ? '6px' : '7px', borderRadius: '50%', background: color, flex: '0 0 auto' } }),
        label)
    }

    function Style() { return h('style', null, SEMANTIC_CSS) }

    function Card({ title, children, extra, onClick, highlight, icon }) {
      return h('div', {
        ...panel.card,
        className: onClick ? 'd2d-card-clickable' : undefined,
        onClick,
        style: { ...panel.card.style, ...(onClick ? { cursor: 'pointer' } : {}), ...(highlight ? { borderColor: 'var(--d2d-brand)' } : {}) },
      },
        title ? h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', borderBottom: '1px solid var(--d2d-line)', paddingBottom: '8px' } },
          h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', ...panel.cardTitle.style } },
            icon ? h(TabIcon, { name: icon, size: 15 }) : null, title),
          extra ?? null) : null,
        children)
    }

    // 轮询 hook: visible 门控(tab 不可见完全静默) + 前端时钟(zombie 走字不占轮询)。
    // B11: setTimeout 链式(上一轮完成才排下一轮 — fetch 慢于间隔时不再堆积)。
    function useSnapshot(visible) {
      const [snap, setSnap] = useState(null)
      const [err, setErr] = useState(null)
      const [now, setNow] = useState(() => Date.now())
      const [rev, setRev] = useState(0) // 写操作后立即强制刷新
      useEffect(() => {
        if (!visible) return
        const ac = new AbortController()
        let stop = false
        let poll = null
        const tick = async () => {
          try {
            const s = await fetchSnapshot(ac.signal)
            if (!stop) { setSnap(s); setErr(null) }
          } catch (e) {
            if (!stop && e?.name !== 'AbortError') setErr(e)
          } finally {
            if (!stop && !ac.signal.aborted) poll = setTimeout(tick, POLL_MS)
          }
        }
        void tick()
        const clock = setInterval(() => setNow(Date.now()), 1000)
        return () => { stop = true; ac.abort(); if (poll) clearTimeout(poll); clearInterval(clock) }
      }, [visible, rev])
      const refresh = useCallback(() => setRev((r) => r + 1), [])
      return { snap, err, now, refresh }
    }

    /** localStorage 模块开关(设置卡范式): 默认全开, 记忆用户取舍。 */
    const MODULES = [
      { key: 'eng', label: 'engagement' },
      { key: 'caps', label: '容量' },
      { key: 'denylist', label: '黑名单' },
      { key: 'fleet', label: 'fleet' },
      { key: 'strategies', label: '策略库' },
      { key: 'usage', label: '用量' },
      { key: 'cost', label: '性价比' },
      { key: 'workers', label: 'workers' },
      { key: 'funnel', label: '漏斗' },
      { key: 'gaps', label: '缺口' },
      { key: 'exp', label: '经验库' },
      { key: 'frontier', label: '前沿池' },
    ]
    function useModules() {
      const [off, setOff] = useState(() => {
        try { return new Set(JSON.parse(localStorage.getItem('d2d-ops-modules-off') ?? '[]')) } catch { return new Set() }
      })
      const toggle = useCallback((key) => {
        setOff((prev) => {
          const next = new Set(prev)
          if (next.has(key)) next.delete(key); else next.add(key)
          try { localStorage.setItem('d2d-ops-modules-off', JSON.stringify([...next])) } catch { /* 已记因: 降级路径——localStorage 不可用时模块开关仅内存态生效 */ }
          return next
        })
      }, [])
      return { off, toggle }
    }

    // 空态(共享): 居中虚线框 + 标题 + 提示, 替代各页一行裸灰字; title 必填, hint 可空。
    function EmptyState({ title, hint }) {
      return h('div', { className: 'd2d-empty' },
        h('div', { className: 'd2d-empty-title' }, title ?? '暂无数据'),
        hint ? h('div', { className: 'd2d-empty-hint' }, hint) : null)
    }

    function Skeleton({ rows = 4 }) {
      return h('div', panel.root, Style(),
        h('div', panel.card,
          Array.from({ length: rows }, (_, i) =>
            h('div', { key: i, className: 'd2d-skel', style: { height: '14px', borderRadius: '4px', background: 'var(--d2d-bg-2)' } }))))
    }

    function FailClosedBanner({ err, onRetry, title }) {
      return h('div', panel.root, Style(),
        h('div', { ...panel.card, style: { ...panel.card.style, borderColor: 'var(--d2d-sev-high)' } },
          h('div', { style: { fontSize: 'var(--d2d-fs-title)', fontWeight: 600 } }, title ?? '图服务不可达'),
          h('div', { ...panel.mono, style: { ...panel.mono.style, color: 'var(--d2d-text-mid)', wordBreak: 'break-all' } }, String(err?.message ?? err)),
          h('button', { ...panel.btn({ borderColor: 'var(--d2d-brand)', color: 'var(--d2d-brand)', alignSelf: 'flex-start', marginTop: '2px' }), onClick: onRetry }, '重试')))
    }

    // ── B10 内联图标(lucide 路径数据内联, 零依赖纪律; 与 PanelIcon 同壳) ──
    function _iconShell(size, children) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, children)
    }
    function IconSave(p) { return _iconShell(p?.size ?? 14, h('path', { d: 'M20 6 9 17l-5-5' })) }
    function IconTrash(p) { return _iconShell(p?.size ?? 14, h('path', { d: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' })) }
    function IconSearch(p) { return _iconShell(p?.size ?? 14, [h('circle', { cx: 11, cy: 11, r: 8 }), h('path', { d: 'm21 21-4.35-4.35' })]) }
    function IconCopy(p) { return _iconShell(p?.size ?? 14, [h('rect', { x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 }), h('path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' })]) }
    function IconChevron(p) { return _iconShell(p?.size ?? 16, h('path', { d: 'M9 5l7 7-7 7' })) }
    function IconX(p) { return _iconShell(p?.size ?? 16, h('path', { d: 'M18 6 6 18M6 6l12 12' })) }
    // E44 清理: IconPlus 已退役(EngStartForm 内联 '+' 文案按钮取代)
    function IconJson(p) { return _iconShell(p?.size ?? 15, [h('path', { d: 'M10 4.5 6 12l4 7.5M14 4.5l4 7.5-4 7.5' })]) }
    function IconGithub(p) { return _iconShell(p?.size ?? 14, h('path', { d: 'M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4' }), h('path', { d: 'M9 18c-4.51 2-5-2-7-2' })) }

    // B10 页签/卡头图标(mockup: layout-dashboard/user-check/shield-alert/activity/file-check/git-merge/terminal/history/sliders/cpu)
    function TabIcon({ name, size = 14 }) {
      const P = (d) => h('path', { d })
      const paths = {
        dashboard: [h('rect', { x: 3, y: 3, width: 7, height: 9, rx: 1 }), h('rect', { x: 14, y: 3, width: 7, height: 5, rx: 1 }), h('rect', { x: 14, y: 12, width: 7, height: 9, rx: 1 }), h('rect', { x: 3, y: 16, width: 7, height: 5, rx: 1 })],
        usercheck: [P('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'), h('circle', { cx: 9, cy: 7, r: 4 }), P('m16 11 2 2 4-4')],
        shield: [P('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10'), P('M12 8v4M12 16h.01')],
        activity: [P('M22 12h-4l-3 9L9 3l-3 9H2')],
        filecheck: [P('M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z'), P('M14 2v4a2 2 0 0 0 2 2h4'), P('m9 15 2 2 4-4')],
        merge: [h('circle', { cx: 18, cy: 18, r: 3 }), h('circle', { cx: 6, cy: 6, r: 3 }), P('M6 21V9a9 9 0 0 0 9 9')],
        terminal: [P('m4 17 6-6-6-6'), P('M12 19h8')],
        history: [P('M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8'), P('M3 3v5h5'), P('M12 7v5l4 2')],
        sliders: [h('line', { x1: 21, y1: 4, x2: 14, y2: 4 }), h('line', { x1: 10, y1: 4, x2: 3, y2: 4 }), h('line', { x1: 21, y1: 12, x2: 12, y2: 12 }), h('line', { x1: 8, y1: 12, x2: 3, y2: 12 }), h('line', { x1: 21, y1: 20, x2: 16, y2: 20 }), h('line', { x1: 12, y1: 20, x2: 3, y2: 20 }), h('line', { x1: 14, y1: 2, x2: 14, y2: 6 }), h('line', { x1: 8, y1: 10, x2: 8, y2: 14 }), h('line', { x1: 16, y1: 18, x2: 16, y2: 22 })],
        cpu: [h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }), h('rect', { x: 9, y: 9, width: 6, height: 6 }), P('M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2')],
        folder: [P('M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16')],
        shieldban: [P('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10'), P('m9.5 9.5 5 5M14.5 9.5l-5 5')],
        book: [P('M4 19.5A2.5 2.5 0 0 1 6.5 17H20'), P('M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z')],
        filter: [h('polygon', { points: '22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3' })],
        chart: [h('line', { x1: 12, y1: 20, x2: 12, y2: 10 }), h('line', { x1: 18, y1: 20, x2: 18, y2: 4 }), h('line', { x1: 6, y1: 20, x2: 6, y2: 16 })],
        box: [P('M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z'), P('m3.3 7 8.7 5 8.7-5M12 22V12')],
      }
      return _iconShell(size, paths[name] ?? paths.box)
    }

    // ── B10 DetailSheet 侧滑抽屉(mockup 风格; fixed 相对 viewport 不受 overflowY 裁切——
    // 面板祖先无 transform, 免 portal/react-dom 依赖; 内容=打开时刻快照, append-only 日志
    // 语义下快照即终值) ──
    function DetailSheet({ item, onClose, title }) {
      useEffect(() => {
        if (!item) return undefined
        const onKey = (ev) => { if (ev.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [item, onClose])
      if (!item) return null
      const json = JSON.stringify(item, null, 2)
      const copy = () => { try { navigator.clipboard?.writeText(json).catch(() => { /* 拒绝静默 */ }) } catch { /* 无 API 静默 */ } }
      return h('div', {
        className: 'd2d-panel',
        style: { position: 'fixed', inset: '0', zIndex: 50, background: 'rgba(0,0,0,.6)',
          display: 'flex', justifyContent: 'flex-end', animation: 'd2d-fade-in .18s ease' },
        onClick: onClose },
        h('div', { role: 'dialog', 'aria-modal': true, onClick: (ev) => ev.stopPropagation(),
          style: { width: '440px', maxWidth: '92vw', height: '100%', display: 'flex', flexDirection: 'column',
            background: 'var(--d2d-bg-0)', borderLeft: '1px solid var(--d2d-line)',
            boxShadow: '-24px 0 48px rgba(0,0,0,.45)', animation: 'd2d-slide-in .2s ease', boxSizing: 'border-box' } },
          h('div', { style: { padding: '12px 16px', borderBottom: '1px solid var(--d2d-line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--d2d-bg-1)', flex: '0 0 auto' } },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '13px', color: 'var(--d2d-text-hi)', ...panel.mono.style } },
              h(IconJson, { size: 15 }), title ?? 'Event Detail'),
            h('button', { className: 'd2d-iconbtn', autoFocus: true, title: '关闭(Esc)', onClick: onClose,
              style: { width: '26px', height: '26px', border: 'none', background: 'transparent', color: 'var(--d2d-text-mid)' } }, h(IconX, { size: 15 }))),
          h('div', { style: { flex: 1, padding: '14px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', minHeight: 0 } },
            h('button', { ...panel.btn(), onClick: copy,
              style: { ...panel.btn().style, alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '5px', color: 'var(--d2d-ok)' } },
              h(IconCopy, { size: 12 }), 'Copy JSON'),
            h('pre', { ...panel.mono, style: { ...panel.mono.style, fontSize: '11px', lineHeight: 1.6,
              whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: 'var(--d2d-bg-1)',
              border: '1px solid var(--d2d-line)', borderRadius: '8px', padding: '10px',
              margin: 0, color: 'var(--d2d-text-mid)' } }, json)),
          h('div', { style: { padding: '12px 16px', borderTop: '1px solid var(--d2d-line)', display: 'flex', justifyContent: 'flex-end', background: 'var(--d2d-bg-1)', flex: '0 0 auto' } },
            h('button', { ...panel.btn(), onClick: onClose }, '关闭 (Esc)'))))
    }

    function fmtAge(ms) {
      if (ms < 0 || !Number.isFinite(ms)) return '?'
      if (ms < 60000) return `${Math.floor(ms / 1000)}s`
      if (ms < 3600000) return `${Math.floor(ms / 60000)}m`
      return `${Math.floor(ms / 3600000)}h`
    }
    function fmtClock(iso) {
      const t = Date.parse(iso || '')
      if (!t) return '--:--'
      const d = new Date(t)
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    }
    function shortModel(m) {
      const s = String(m ?? '')
      const slash = s.indexOf('/')
      return slash >= 0 ? s.slice(slash + 1) : s
    }

    // ── P1 toast 与确认弹窗(共享 helper, ui.js 尾部追加; P0 token 块不动) ──
    // toast 形态: {id, kind:'ok'|'info'|'warn'|'danger', text, actionLabel?, timeoutMs?}
    // onAction/onExpire 由调用方随 toast 携带(闭包存在 toast 对象上, 不进 state 序列化):
    //   actionLabel 在位时 ToastItem 只倒计时不自动消失 — 点动作先 onAction 再 dismiss,
    //   卸载清 timer 保证 onExpire 不再触发(批量驳回"5 秒内撤销"就靠这一条)。
    //   无 actionLabel 的 toast 超时只 onExpire(缺省= dismiss)。
    function useToasts() {
      const [toasts, setToasts] = useState([])
      const pushToast = useCallback((t) => {
        const id = `toast-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffff).toString(16)}`
        const toast = { id, kind: t.kind ?? 'info', text: String(t.text ?? ''), actionLabel: t.actionLabel ?? null, onAction: t.onAction ?? null, onExpire: t.onExpire ?? null, timeoutMs: t.timeoutMs ?? 5000 }
        setToasts((prev) => [...prev.slice(-2), toast])
        return id
      }, [])
      const dismissToast = useCallback((id) => setToasts((prev) => prev.filter((t) => t.id !== id)), [])
      return { toasts, pushToast, dismissToast }
    }
    function ToastItem({ toast, onDismiss, onAction, onExpire }) {
      useEffect(() => {
        const timer = setTimeout(() => { if (typeof onExpire === 'function') onExpire(toast); else onDismiss(toast.id) }, toast.timeoutMs ?? 5000)
        return () => clearTimeout(timer)
      }, [toast.id])
      const tone = { ok: 'ok', info: 'info', warn: 'warn', danger: 'danger' }[toast.kind] ?? 'info'
      return h('div', { role: 'status', style: { display: 'flex', gap: '8px', alignItems: 'center', background: 'var(--d2d-bg-1)', border: '1px solid var(--d2d-line)', borderRadius: '8px', padding: '8px 10px', boxShadow: 'var(--d2d-shadow)', minWidth: 0 } },
        h('span', panel.chipTone(tone, { flex: '0 0 auto' }), toast.kind === 'ok' ? '✓' : toast.kind === 'danger' ? '!' : toast.kind === 'warn' ? '!' : 'i'),
        h('span', { style: { flex: 1, minWidth: 0, fontSize: '11px', lineHeight: 1.5, wordBreak: 'break-word' } }, toast.text),
        toast.actionLabel ? h('button', { ...panel.btn({ borderColor: 'var(--d2d-brand)', color: 'var(--d2d-brand)' }), onClick: () => { if (typeof onAction === 'function') onAction(toast); onDismiss(toast.id) } }, toast.actionLabel) : null,
        h('button', { className: 'd2d-iconbtn', 'aria-label': '关闭提示', onClick: () => onDismiss(toast.id), style: { flex: '0 0 auto', border: 'none', background: 'transparent', color: 'var(--d2d-text-mid)', fontSize: '13px', lineHeight: 1, padding: '2px 4px' } }, '×'))
    }
    function ToastStack({ toasts, onDismiss, onAction, onExpire }) {
      if (!toasts?.length) return null
      return h('div', { className: 'd2d-toaststack', style: { position: 'fixed', right: '12px', bottom: '12px', zIndex: 60, display: 'flex', flexDirection: 'column', gap: '6px', width: 'min(360px, calc(100vw - 24px))' } },
        toasts.map((t) => h(ToastItem, { key: t.id, toast: t, onDismiss, onAction, onExpire })))
    }
    // 确认弹窗: 不可逆操作(批量驳回/单条驳回/标误报)的二次确认。Esc 与遮罩点击=取消。
    function ConfirmModal({ open, title, body, confirmLabel, cancelLabel, danger, busy, onConfirm, onCancel }) {
      useEffect(() => {
        if (!open) return undefined
        const onKey = (ev) => { if (ev.key === 'Escape') onCancel() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [open, onCancel])
      if (!open) return null
      return h('div', { style: { position: 'fixed', inset: '0', zIndex: 70, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'd2d-fade-in .18s ease' }, onClick: onCancel },
        h('div', { role: 'alertdialog', 'aria-modal': true, 'aria-label': title ?? '请确认', onClick: (ev) => ev.stopPropagation(),
          style: { width: '380px', maxWidth: '92vw', background: 'var(--d2d-bg-0)', border: `1px solid ${danger ? 'var(--d2d-danger)' : 'var(--d2d-line)'}`, borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', boxSizing: 'border-box' } },
          h('div', { style: { fontSize: '13px', fontWeight: 600 } }, title ?? '请确认'),
          body ? h('div', { style: { fontSize: '12px', lineHeight: 1.6, color: 'var(--d2d-text-mid)', wordBreak: 'break-word' } }, body) : null,
          h('div', { style: { display: 'flex', gap: '6px', justifyContent: 'flex-end' } },
            h('button', { ...panel.btn(), disabled: busy, onClick: onCancel }, cancelLabel ?? '取消'),
            h('button', { ...panel.btn({ borderColor: danger ? 'var(--d2d-danger)' : 'var(--d2d-brand)', color: danger ? 'var(--d2d-danger)' : 'var(--d2d-brand)' }), disabled: busy, onClick: onConfirm }, confirmLabel ?? '确认'))))
    }

    // ── P2-3/P3 共享 helper: 保存视图 / 列选择 / 键盘导航 ──
    // 约定: 新 localStorage key 一律 d2d- 前缀; 新 class 一律 d2d- 前缀;
    // 动效只用 120/150/200ms 三档(本节零新增动效); 各视图复用本节组件, 不自造第二套。
    // P0 token 块与 P1 toast/ConfirmModal 不动, 本节只追加在 ui.js 尾部。
    const SAVED_VIEWS_KEY = 'd2d-saved-views'
    const SAVED_VIEWS_MAX = 50
    const D2D_FOCUS_CSS = '.d2d-focusable:focus-visible{outline:2px solid var(--d2d-brand);outline-offset:2px}'
    function FocusStyle() { return h('style', null, D2D_FOCUS_CSS) }

    /** localStorage 取用 seam: 显式 store 优先(单测注入), 否则全局 localStorage, 缺失则 null。
     *  typeof 守卫 — vm 探针/无 localStorage 环境下引用不抛 ReferenceError。 */
    function d2dStore(store) {
      if (store) return store
      try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
    }

    // ── 保存视图: 视图 = {name, tab, params} 命名保存的 hash 参数组合, 跨 tab 恢复靠 navigate ──
    function isSavedView(v) {
      return !!v && typeof v.name === 'string' && v.name.trim() !== '' && typeof v.tab === 'string' && v.tab !== ''
        && !!v.params && typeof v.params === 'object' && !Array.isArray(v.params)
        && Object.values(v.params).every((x) => typeof x === 'string')
    }
    function parseSavedViews(raw) {
      try {
        const arr = JSON.parse(raw ?? '[]')
        if (!Array.isArray(arr)) return []
        return arr.filter(isSavedView).map((v) => ({ name: v.name.trim(), tab: v.tab, params: { ...v.params } }))
      } catch { return [] }
    }
    function readSavedViews(store) {
      const s = d2dStore(store)
      if (!s) return []
      try { return parseSavedViews(s.getItem(SAVED_VIEWS_KEY)) } catch { return [] }
    }
    function writeSavedViews(store, views) {
      const s = d2dStore(store)
      if (!s) return false
      try { s.setItem(SAVED_VIEWS_KEY, JSON.stringify((views ?? []).filter(isSavedView).slice(0, SAVED_VIEWS_MAX))); return true } catch { return false }
    }
    /** useSavedViews(scope): scope=当前 tab 名; views=全量, scopedViews=本 tab 的;
     *  saveView(name, tab, params) 同名同 tab 覆盖, deleteView(name, tab) 按名删。 */
    function useSavedViews(scope) {
      const [views, setViews] = useState(() => readSavedViews())
      const saveView = useCallback((name, tab, params) => {
        const view = { name: String(name ?? '').trim(), tab, params: { ...(params ?? {}) } }
        if (!isSavedView(view)) return false
        const next = [...views.filter((v) => !(v.tab === tab && v.name === view.name)), view].slice(0, SAVED_VIEWS_MAX)
        if (!writeSavedViews(null, next)) return false
        setViews(next)
        return true
      }, [views])
      const deleteView = useCallback((name, tab) => {
        const next = views.filter((v) => !(v.tab === tab && v.name === name))
        if (next.length === views.length) return false
        if (!writeSavedViews(null, next)) return false
        setViews(next)
        return true
      }, [views])
      return { views, scopedViews: views.filter((v) => v.tab === scope), saveView, deleteView }
    }
    /** 保存视图栏(共享组件): 命名保存当前筛选 + 本 tab 预设 chips(点=应用, ×=删除) +
     *  其他 tab 预设(点=跨 tab 跳转, 由调用方 onApply 落 navigate)。 */
    function SavedViewsBar({ scope, views, onSave, onApply, onDelete }) {
      const [name, setName] = useState('')
      const [msg, setMsg] = useState(null)
      const all = views ?? []
      const scoped = all.filter((v) => v.tab === scope)
      const others = all.filter((v) => v.tab !== scope)
      const save = () => {
        const clean = String(name ?? '').trim()
        if (!clean) { setMsg('先给视图起个名字'); return }
        if (onSave?.(clean) === false) { setMsg('保存失败：localStorage 不可用'); return }
        setName('')
        setMsg(`已保存「${clean}」`)
      }
      const chip = (v, cross) => h('span', { key: `${v.tab}:${v.name}`, style: { display: 'inline-flex', alignItems: 'center', gap: '2px' } },
        h('button', {
          ...panel.btn(cross ? {} : { borderColor: 'var(--d2d-brand)', color: 'var(--d2d-brand)' }),
          title: cross ? `跳到 ${v.tab} 页并应用该视图` : `应用视图「${v.name}」`,
          onClick: () => onApply?.(v),
        }, cross ? `${v.tab} · ${v.name}` : v.name),
        h('button', {
          'aria-label': `删除视图 ${v.name}`,
          title: `删除视图「${v.name}」`,
          onClick: () => { if (onDelete?.(v.name, v.tab) === false) setMsg(`删除「${v.name}」失败`); else setMsg(null) },
          style: { border: 'none', background: 'transparent', color: 'var(--d2d-text-lo)', fontSize: '12px', lineHeight: 1, padding: '2px 3px', cursor: 'pointer' },
        }, '×'))
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '5px' } },
        h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' } },
          h('input', {
            ...panel.input({ flex: '1 1 140px' }),
            placeholder: '视图名，如：高危待验', value: name, 'aria-label': '保存视图名称',
            onChange: (ev) => { setName(ev.target.value); setMsg(null) },
            onKeyDown: (ev) => { if (ev.key === 'Enter') save() },
          }),
          h('button', { ...panel.btn({ borderColor: 'var(--d2d-brand)', color: 'var(--d2d-brand)' }), onClick: save }, '保存视图')),
        scoped.length || others.length
          ? h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } },
            scoped.length ? h('span', panel.muted(0.5), '已保存：') : null,
            scoped.map((v) => chip(v, false)),
            others.length ? h('span', panel.muted(0.5), '其他页：') : null,
            others.map((v) => chip(v, true)))
          : h('div', panel.muted(0.4), '暂无保存的视图：把当前筛选起个名字存下来，下次一点即达'),
        msg ? h('div', panel.muted(0.65), msg) : null)
    }

    // ── 列选择: 列定义 {key, label, width, defaultVisible}; 偏好 key `d2d-cols-<view>` ──
    function columnPrefsKey(viewKey) { return `d2d-cols-${viewKey}` }
    function isColumnVisible(col, prefs) {
      if (prefs && Object.prototype.hasOwnProperty.call(prefs, col.key)) return !!prefs[col.key]
      return !!col.defaultVisible
    }
    function parseColumnPrefs(raw, columns) {
      let obj = {}
      try { obj = JSON.parse(raw ?? '{}') ?? {} } catch { obj = {} }
      const prefs = {}
      for (const c of columns ?? []) prefs[c.key] = typeof obj[c.key] === 'boolean' ? obj[c.key] : !!c.defaultVisible
      return prefs
    }
    function visibleColumns(columns, prefs) { return (columns ?? []).filter((c) => isColumnVisible(c, prefs)) }
    function buildGridTemplate(columns, prefs) { return visibleColumns(columns, prefs).map((c) => c.width).join(' ') }
    /** toggleColumnPref: 纯函数; 隐藏最后一列可见列时原样返回(全隐至少保留一列)。 */
    function toggleColumnPref(prefs, columns, key) {
      const col = (columns ?? []).find((c) => c.key === key)
      if (!col) return prefs
      if (isColumnVisible(col, prefs) && visibleColumns(columns, prefs).length <= 1) return prefs
      return { ...(prefs ?? {}), [key]: !isColumnVisible(col, prefs) }
    }
    function readColumnPrefs(store, viewKey, columns) {
      const s = d2dStore(store)
      if (!s) return parseColumnPrefs(null, columns)
      try { return parseColumnPrefs(s.getItem(columnPrefsKey(viewKey)), columns) } catch { return parseColumnPrefs(null, columns) }
    }
    function writeColumnPrefs(store, viewKey, prefs) {
      const s = d2dStore(store)
      if (!s) return false
      try { s.setItem(columnPrefsKey(viewKey), JSON.stringify(prefs ?? {})); return true } catch { return false }
    }
    /** useColumnPrefs(viewKey, columns): {prefs, visible, toggle, reset, gridTemplate};
     *  toggle 撞「最后一列」守卫时返回 false 且不写存储。 */
    function useColumnPrefs(viewKey, columns) {
      const [prefs, setPrefs] = useState(() => readColumnPrefs(null, viewKey, columns))
      const visible = visibleColumns(columns, prefs)
      const toggle = useCallback((key) => {
        const next = toggleColumnPref(prefs, columns, key)
        if (next === prefs) return false
        writeColumnPrefs(null, viewKey, next)
        setPrefs(next)
        return true
      }, [viewKey, prefs])
      const reset = useCallback(() => {
        const next = parseColumnPrefs(null, columns)
        writeColumnPrefs(null, viewKey, next)
        setPrefs(next)
      }, [viewKey])
      return { prefs, visible, toggle, reset, gridTemplate: buildGridTemplate(columns, prefs) }
    }
    /** 列选择器(共享组件): 每列一枚 aria-pressed 开关 + 重置; 与搜索/kind chips/limit 共存。 */
    function ColumnPicker({ columns, prefs, onToggle, onReset }) {
      return h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } },
        h('span', panel.muted(0.5), '列：'),
        (columns ?? []).map((c) => h('button', {
          key: c.key,
          'aria-pressed': isColumnVisible(c, prefs) ? 'true' : 'false',
          title: isColumnVisible(c, prefs) ? `隐藏 ${c.label} 列` : `显示 ${c.label} 列`,
          onClick: () => onToggle?.(c.key),
          ...panel.btn(isColumnVisible(c, prefs) ? { borderColor: 'var(--d2d-brand)', color: 'var(--d2d-text-hi)' } : {}),
          className: 'd2d-filterchip d2d-btn', // 置于 spread 之后: panel.btn 自带 d2d-btn, 不可覆盖 filterchip
        }, `${isColumnVisible(c, prefs) ? '✓ ' : ''}${c.label}`)),
        h('button', { ...panel.btn(), onClick: () => onReset?.() }, '重置列'))
    }

    // ── 键盘导航: j/k 移动、Enter 开、Esc 关(关走既有 DetailSheet 的 Esc, 不另起) ──
    // scoped: 处理函数只挂在面板内行/卡上, 且输入框/修饰键下不接管(j/k 不劫持宿主输入)。
    function isEditableTarget(t) {
      if (!t) return false
      const tag = String(t.tagName ?? '').toUpperCase()
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
      return !!t.isContentEditable
    }
    function panelKeyAllowed(ev) {
      if (!ev || ev.metaKey || ev.ctrlKey || ev.altKey) return false
      if (isEditableTarget(ev.target)) return false
      return true
    }
    /** rovingTargetIndex: j/↓ 下移、k/↑ 上移、Home/End 两端; 越界钳位; 无关按键 null。 */
    function rovingTargetIndex(key, index, count) {
      if (!count || count <= 0) return null
      if (key === 'j' || key === 'ArrowDown') return Math.min(index + 1, count - 1)
      if (key === 'k' || key === 'ArrowUp') return Math.max(index - 1, 0)
      if (key === 'Home') return 0
      if (key === 'End') return count - 1
      return null
    }
    function focusRovingSibling(currentTarget, nextIndex) {
      try {
        const list = currentTarget?.closest?.('[data-d2d-navlist]')
        const nodes = list?.querySelectorAll?.('[data-d2d-nav]')
        const el = nodes?.[nextIndex]
        if (el && typeof el.focus === 'function') { el.focus(); return true }
      } catch { /* 降级: 找不到可聚焦节点时仅不移动焦点, 不抛错 */ }
      return false
    }
    /** handleRovingKey(ev, {index, count, onOpen}): Enter/空格开详情, j/k 移焦点; 命中返回 true。 */
    function handleRovingKey(ev, { index, count, onOpen }) {
      if (!panelKeyAllowed(ev)) return false
      const key = ev.key
      if (key === 'Enter' || key === ' ') {
        if (typeof onOpen === 'function') { ev.preventDefault?.(); onOpen(); return true }
        return false
      }
      const next = rovingTargetIndex(key, index, count)
      if (next == null || next === index) return false
      ev.preventDefault?.()
      focusRovingSibling(ev.currentTarget ?? ev.target, next)
      return true
    }
    /** useRovingNav(count, onOpen): 列表 roving tabindex(焦点行 0, 其余 -1); Enter 开第 i 行。 */
    function useRovingNav(count, onOpen) {
      const [active, setActive] = useState(0)
      const safeActive = Math.max(0, Math.min(active, Math.max((count ?? 1) - 1, 0)))
      const rowProps = useCallback((i) => ({
        tabIndex: i === safeActive ? 0 : -1,
        'data-d2d-nav': true,
        onFocus: () => setActive(i),
        onKeyDown: (ev) => handleRovingKey(ev, { index: i, count, onOpen: () => onOpen?.(i) }),
      }), [safeActive, count, onOpen])
      return { activeIndex: safeActive, setActiveIndex: setActive, rowProps }
    }
