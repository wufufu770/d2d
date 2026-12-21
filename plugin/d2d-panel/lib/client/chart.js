    // ══════════ chart.js — B13 vendored echarts 封装(EChart 通用组件) ══════════
    // chunk 懒执行: 注册时零副作用, 首个图表挂载才执行 echarts UMD(CJS 分支导出)。
    // 黑色主题: EChart 统一以深色主题初始化(文字/轴线/网格/提示框全走面板深色令牌
    // 同色值); 视图 option 里显式指定的颜色仍优先, 主题只补缺省 —— view.viz.js
    // 零改动, 三图间接受益。
    const D2D_DARK_THEME = {
      backgroundColor: 'transparent',
      color: ['#4d6bfe', '#9b7bff', '#f5a623', '#2fb6a3', '#e5484d', '#f0773c', '#d8a021', '#58a36a'],
      textStyle: { color: '#a1a1aa', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
      tooltip: { backgroundColor: '#1b1b1f', borderColor: 'rgba(82,82,91,.75)', textStyle: { color: '#f4f4f5', fontSize: 11 } },
      categoryAxis: { axisLine: { lineStyle: { color: 'rgba(82,82,91,.75)' } }, axisLabel: { color: '#a1a1aa', fontSize: 11 }, axisTick: { lineStyle: { color: 'rgba(82,82,91,.75)' } } },
      valueAxis: { axisLine: { lineStyle: { color: 'rgba(82,82,91,.75)' } }, axisLabel: { color: '#8b8b93', fontSize: 11 }, splitLine: { lineStyle: { color: 'rgba(63,63,70,.55)' } } },
      legend: { textStyle: { color: '#a1a1aa', fontSize: 11 } },
    }
    let __echartsApi = null
    function echartsApi() {
      if (__echartsApi) return __echartsApi
      const reg = globalThis.__dshChunks__ || {}
      if (reg['d2d-echarts']) __echartsApi = reg['d2d-echarts'](() => ({}))
      return __echartsApi || globalThis.echarts || null
    }

    /** EChart 通用组件: option 驱动(canvas), 事件表挂接, 卸载 dispose, 窗口 resize 自适应。 */
    function EChart({ option, height = '260px', onEvents }) {
      const boxRef = { current: null }
      useEffect(() => {
        const ec = echartsApi()
        if (!boxRef.current || !ec) return undefined
        const chart = ec.init(boxRef.current, D2D_DARK_THEME, { renderer: 'canvas' })
        chart.setOption(option)
        for (const [ev, fn] of Object.entries(onEvents ?? {})) {
          if (typeof fn === 'function') chart.on(ev, fn)
        }
        const onResize = () => chart.resize()
        window.addEventListener('resize', onResize)
        return () => { window.removeEventListener('resize', onResize); chart.dispose() }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [JSON.stringify(option)])
      return h('div', { ref: boxRef, style: { width: '100%', height, minWidth: 0 } })
    }
