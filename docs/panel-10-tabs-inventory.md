# 面板 10 个 tab 后端盘点（5.1）

> 任务：d2d 改进方案第五阶段 5.1。只盘点，不改代码。
> 基线：HEAD `84276b4`，盘点时点 2026-11-21。方法：静态读码（client 视图 + host 路由 + snapshot 聚合 + graphd 端点），
> 未做浏览器实测、未调真实服务——逐 tab 点开验证仍待一次 live smoke（见 §五）。
> 前置盘点：`docs/t3-3-finale.md` §三（T3-3-2 终态矩阵，9 标签页口径）；本盘点按当前 HEAD
> `plugin/d2d-panel/lib/client/view.main.js:14-25` 的 `MAIN_TABS` 10 个 tab 逐一核对，
> 含 T3-3-2 之后新增的写面（`xring-start`、`report-export`、`anchors`/`backlinks`、`workitems` 建单）。

## 一、结论先行

| 结论 | 内容 |
|---|---|
| 10/10 有后端 | 10 个 tab 全部有 host 路由 + 数据源，**无缺后端的 tab**。方案 5.1 的"未逐一验证"至此闭合。 |
| 1 处旧结论过期 | `t3-3-finale.md` §三称审批 tab"纯 client 消费零后端"——当前 HEAD 已有 GET/POST `/d2d/api/approval` host 路由（见 F2）。"零后端改动"原意是"未改审批门本体"，不是"无路由"；建议 finale 勘误一行。 |
| 1 处有意缺口 | XRing **停止无面板后端**（有意为之，用户 2026-11-18 拍板：停止只走 CLI）；启动有后端（F3）。 |
| 5 处已知缺口 | findings 分页/repro 抽屉/验证按钮、notify 写面、条目级 Experience、wakeups 计数、attempt 刻度——`t3-3-finale.md` §四/§六已登记豁免/P3，本批不重复立项（F5）。 |
| 双语义一致 | 图依赖路由 503 fail-closed vs 文件面路由 fail-soft 恒 200 + `degraded` 记因，两套语义实现与注释一致（F6）。 |

## 二、盘点总表

轮询周期：快照 2s（`ui.js` `POLL_MS`）、workitems/approval/tools 3–4s、viz/chain/audit/config/frontier 5s、
主 KPI `workitems` 摘要独立 6s（`view.main.js` `useWiSummary`）。
空态/报错文案均为原文引用（小写/标点照录）。

| # | Tab（id/中文） | Client | 读后端（GET） | 写后端（POST） | 图/文件依赖 | 空态文案 | 报错形态 |  verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | ops / 态势 | `view.ops.js` `OpsView` + `cards.*.js` | `snapshot`（2s）+ `frontier`（5s，前沿池卡） | `start` / `stop` / `eng`（select/resume）、`fleet`、`credential`、`denylist`、`caps`、`frontier-transition` | graphd `/query` host-token 通道 + 本地文件（run-log/model-usage/denylist/caps/notify） | 各卡自有空态："无未覆盖链""暂无经验卡""无开放信号""暂无提案" | `err && !snap` → `FailClosedBanner`（标题"图服务不可达"+原始 message+重试）；单查询失败 → 顶部 `STALE ×n` 徽标（见 F4） | ✅ 有后端 |
| 2 | workitems / 待人工 | `view.workitems.js` | `workitems`（4s） | `workitems`（迁移 + `action='create'` 建单） | 本地文件 `~/.d2d-data/workitems.json`（host 与插件侧同一事实源），零 graphd | "无待人工事项"；历史区空时不渲染 | `err && !data` → `FailClosedBanner`；动作失败就地显示"`<id> 失败: <message>`" | ✅ 有后端（零 graphd 是设计） |
| 3 | findings / Findings | `view.findings.js` | `snapshot`（2s，`findings` 节）+ 展开时 `backlinks?ref=` | `transition`（人工裁决）、`adjudicate`（revoke/false_positive/双签仲裁）、`workitems`（复测建单）、`anchors`（资产锚定） | graphd：`/query`（读）+ host-only 写端点（`/write/transition`、`/write/adjudicate`、`/write/anchors`，面板纯代理） | 列空显示"空"；筛选态无记录"该状态无记录"；隔离池空"隔离池空" | `err && !snap` → `FailClosedBanner`；转移/裁决/锚定失败就地红字显示原始 message；终态行显示"终态"无按钮 | ✅ 有后端 |
| 4 | viz / 可视化 | `view.viz.js` | `starmap`、`coverage`、`hypotheses?days=`、`capability`、`transition-flows?days=`（5s，`Promise.allSettled` 五路） | 无（纯只读 tab） | starmap/coverage/hypotheses 走 graphd `/query`；capability 纯静态读（manifest+基线文件，零 graphd）；transition-flows 读 transition-log 文件 | "星图空""`N 天窗口内无迁移事件`"；各图"xx 数据不可用"（该路未返回时） | 单路 503 只降级该卡（卡头"不可用"红字），不炸整个 tab；桑基卡 `errs['transition-flows']` 同款 | ✅ 有后端 |
| 5 | approval / 审批 | `view.approval.js` | `approval`（3s）+ 快照 badge（`badgeState.approvals`） | `approval`（decideTicket：approved/rejected） | host 路由直调 `scheduler/approvals.mjs` 队列模块（兄弟包单一格式源）；队列模块缺席 → 503 | "队列为空" | `err && !data` → 卡内红字"审批队列不可用"；`err && data` → "刷新失败 — 显示上次结果"；重复裁决 host 转 409（`already-terminal`） | ✅ 有后端（见 F2） |
| 6 | chain / 链路 | `view.chain.js` | `chain`（5s） | 无 | graphd `/query` ×9 查询（Task/Agent/Signal/Derived/AT/CONFIRMS/SUGGESTS/Endpoint/Finding） | "当前 engagement 无任务记录"；图空 → "chain 数据不可用" | `err && !chain` → `FailClosedBanner`；`err && chain` → 卡头"不可用"红字 + "图服务不可达" | ✅ 有后端 |
| 7 | tools / 工具 | `view.tools.js` | `toolcalls?limit=&kind=`（3s） | 无 | 本地文件：`runs/<eng>/run-log.jsonl`（明细）+ `model-usage.jsonl`（工具量榜）；eng 缺省 = selected 文件，零 graphd | "无事件"（拉取失败时同位显示"拉取失败"）；工具量榜"暂无数据" | `err && !tc` → `FailClosedBanner`；`err && tc` → 卡头"不可用"；`degraded` chips 显示文件不可读原因 | ✅ 有后端（文件面） |
| 8 | audit / 审计 | `view.audit.js` | `audit?limit=&kind=`（5s） | 无 | 本地文件双源合流：`logs/audit.log` + `logs/transition-log.jsonl`；非法迁移只进 audit.log，合流才完整 | "无审计事件"（拉取失败时同位显示"拉取失败"） | 无 `FailClosedBanner`（路由 fail-soft 恒 200）；`err` 时卡头"不可用" + `degraded` chips | ✅ 有后端（文件面） |
| 9 | config / 配置 | `view.config.js` | `snapshot`（2s）+ `configx`（5s） | 复用 ops 写面卡：`denylist` / `caps` / `fleet`（+`credential` 在 FleetCard 内）；`report-export`（SRC 报告导出代理） | configx：本地 `config/notify.json`（脱敏形态）+ `paused-*.json`；report-export：host 进程包裹 `scripts/report/src-export.mjs` CLI | notify 未配显示"通知 未配置"；暂停 0 显示"暂停 0" | `err && !snap` → `FailClosedBanner`；`cfgErr` → 总览卡头"不可用"；导出失败就地红字（截 160 字） | ✅ 有后端 |
| 10 | xring / XRing | `view.xring.js` | `snapshot`（2s，`xring` 节：host `readXringRuns` 只读聚合记录面） | `xring-start`（手动启动；停止无面板后端，见 F3） | 记录面文件 `DATA_DIR/xring/**`（fail-soft：缺失 → `available:false`）；启动 spawn `scripts/xring/first-run.mjs`（detached） | "无 run 记录 — 手动启动旁路探索:"（带启动表单）；事件空"无事件" | `err && !snap` → `FailClosedBanner`；启动失败就地显示 message；单活跃冲突 host 返 409（`already-active`）；`degraded` chips 显示记录面问题 | ✅ 有后端（读+启动；停止缺口有意） |

 host 路由锚点（`plugin/d2d-panel/lib/host/index.mjs`）：
 `health`:137、`snapshot`:140、`fleet/transition/credential`:153、`adjudicate`:196、`denylist`:215、
 `caps`:230、`workitems`:250、`anchors`:304、`backlinks`:325、`report-export`:353、
 `starmap/coverage/hypotheses/capability`:416–419、`transition-flows`:437、`toolcalls`:446、
 `audit`:455、`configx`:463、`chain/frontier`:468–469、`frontier-transition`:471、
 `approval`:494、`eng`:526、`xring-start`:562、`start/stop`:598。
 快照聚合：`lib/host/snapshot/engagement.mjs` `buildSnapshot`；viz 三图 `snapshot/viz-data.mjs`；
 链路/前沿/审计/工具调用/配置 `snapshot/flows-audit.mjs`；XRing `snapshot/xring.mjs`。

## 三、逐项发现

### F1：无缺后端的 tab（方案 5.1 闭合）
10 个 tab 的每个可见数据区都能追溯到一条 host 路由：读面或为 graphd `/query`
host-token 通道（ops/findings/viz 图路由/chain/frontier），或为本地文件尾读
（workitems/tools/audit/configx/transition-flows/xring），或为队列模块直调
（approval）。写面（裁决/迁移/启动/建单/导出/锚定）均有对应 POST 路由，
校验与审计在 graphd/队列模块侧，不在浏览器侧。

### F2：审批 tab 的"零后端"表述已过期（文档漂移，需勘误）
- `docs/t3-3-finale.md` §三称审批 tab"既有 GET/POST /d2d/api/approval 纯 client 消费，
  零后端零审批门改动"。当前 HEAD（`index.mjs:494-524`）确实存在 GET/POST
  `/d2d/api/approval` host 路由：GET 返回 `{mode, count, approvals}`，
  POST 调 `scheduler/approvals.mjs` 的 `decideTicket`，重复裁决转 409。
- 判定：T3-3-2 的"零后端改动"原意应为"未改审批门本体（approvals.mjs 的门语义）"，
  不是"面板无 host 路由"。建议在 finale §三审批行补一句勘误：
  "面板侧有 host 代理路由（队列模块直调），零改动的是审批门本体"。
  不改代码、不改行为，只改一行文档表述。

### F3：XRing 停止无面板后端——有意缺口（拍板在案）
- 读 + 启动有后端（`snapshot.xring` + `xring-start`，目标政策校验 + 单活跃守卫 +
  预算硬上限 6h，`index.mjs:562-596`）。
- 停止仍只走 CLI（`node scripts/xring/cli.mjs stop <runDir>`），视图内两处明示
  （`view.xring.js` 启动表单下方注记与卡尾注记）。来源：用户 2026-11-18 拍板
  "只开启动，停止仍 CLI"（`view.xring.js` 头注 + `index.mjs` `xring-start` 段注记）。
  本盘点不建议擅自补停止后端；如需补，归用户拍板。

### F4：快照路由是 fail-soft，不是 fail-closed（两层语义并存，需知晓）
- `buildSnapshot`（`engagement.mjs:67-91`）对 18 路查询逐条 `catch`：单查询失败回落
  上拍成功值 + 进 `stale` 键表；首拍即败回落空集 + stale 标记。`snapshot` 路由
  （`index.mjs:140-151`）只在聚合外层抛错（如 `readRunEvents`/`attachEngCosts`
  抛错）时才返 503。
- 前端效果：graphd 抖动时 ops/findings/config/xring 不出 `FailClosedBanner`
  （该横幅只在 fetch 本身抛错时出现），而是顶部 `STALE ×n` 徽标 + hover 列出回落键
  （`view.ops.js` `stalePill`）。语义是诚实的（E44-F1），但"503 横幅"与"STALE 徽标"
  是两档不同的报错可见度，排障时须区分：STALE = 单查询失败 + 缓存值；横幅 = 整拍失败。

### F5：已知缺口（已有登记，非新发现）
以下缺口 `t3-3-finale.md` §四/§六已登记豁免或 P3，本盘点复核"仍缺、仍有登记"，
不重复立项：
- findings 全量分页 / 单条 repro 抽屉 / 单条验证按钮（P3）；
- notify 写面（`configx` 只读；webhook 内嵌 token，写面语义须独立设计，P3）；
- 条目级 Experience 消费（ops 经验库卡按 `ExperienceWeight` 口径，条目级展示登记后续）；
- deep/creative wakeups 计数（调度器进程内存计数，无文件/HTTP 透出）；
- attempt 回合刻度（无可查数据源）。
- 另：ops 的 `StrategiesCard`（策略库卡）依赖 `snap.strategies`（`loadStrategies`，
  文件 + 图），本盘点确认有数据源，非缺口。

### F6：fail-closed / fail-soft 双语义实现与注释一致
- fail-closed 503（graphd 不可达不下发空态）：`snapshot`（外层抛错时）、
  `starmap`/`coverage`/`hypotheses`/`chain`/`frontier`（`vizRoute` 家族）、
  `backlinks`、`approval`（队列模块缺席时）、`eng/start/stop`（图错时）。
- fail-soft 恒 200 + `degraded` 记因（文件面）：`capability`（静态读失败也 200，
  `degraded` 内记因）、`transition-flows`、`toolcalls`、`audit`、`configx`、
  `snapshot.xring`（记录面缺失 → `available:false`）。
- 钳位类：`hypotheses` 时间窗服务端钳位 1..90 天（`viz-data.mjs` `clampLaneDays`，
  `const.mjs` `hypLaneDaysMax: 90`）；`toolcalls` limit 钳位 1..600、`audit` limit
  钳位 1..500；`transition-flows` 天数钳位（`clampFlowDays`）。前端 chips 与服务端
  钳位一致。

### F7：报错文案可读性总体合格，两个小弱点
- 合格面：`FailClosedBanner`（`ui.js`）固定标题"图服务不可达" + 原始 message
  （截断）+ "重试"按钮；各 tab 的"不可用"红字卡头 + `degraded` chips
  （含文件不可读原因，如 "`transition-log 不可读: ENOENT`"）；写操作失败就地红字
  显示 host 透传的 message（截 160 字）。
- 弱点 1：ops 快照 STALE 态无"重试"按钮，靠 2s 轮询自动恢复——抖动持续时用户只能等，
  无手动重拉入口（`refresh` 只在写操作后调用）。
- 弱点 2：approval 队列 503 时顶部 badge 挂 `null`（`api.js` 注释：
  "队列模块缺席→null 不挂"），badge 消失本身不解释原因，需点进 tab 才看到
  "审批队列不可用"。

## 四、与 T3-3-2 终态矩阵的差异（HEAD 84276b4 vs finale）
- 审批：finale"零后端" → 现有 host 代理路由（F2，文档勘误）。
- XRing：finale 时 X-Ring tab 是只读投影（XR-P2）；现 E46-XR 增加 `xring-start`
  启动写面（停止仍 CLI，F3）。
- Findings：增加 `anchors`/`backlinks`（E39-B5）与复测建单入口（E38+），
  均有后端代理（`/write/anchors` host-only 端点 + `workitems` 建单）。
- Config：增加 `report-export`（E39-B5-2，CLI 进程包裹代理）。
- 其余与 finale §三一致。

## 五、未完成与需拍板
- 未做浏览器 live 验证：本盘点是静态读码。建议后续一次面板 smoke 逐 tab 点开，
  核对空态/报错文案与本表一致（尤其 F4 的 STALE 徽标与 F7 的两个弱点）。
- 需拍板（不拍板不动手）：① finale §三审批行勘误措辞是否按 F2 修改；
  ② F7 两个弱点是否值得一个小批修（ops STALE 态加手动重试、approval badge 在
  503 时显"?"而非消失）；③ XRing 停止后端是否补（见 F3，用户已拍板只开启动，
  改动须重新拍板）。
