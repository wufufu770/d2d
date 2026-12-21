# X-Ring 自主通道审计（3.5，只审计，不改行为）

> 审计范围：`scripts/xring/runner.mjs`、`relay.mjs`、`ledger.mjs`（全文通读）。
> 支撑取证：`monitor.mjs`（预算/终止）、`cli.mjs`（准入/停止）、`reflow.mjs`
>（回流写面，文件头路由节）。本批零代码改动、缺省状态零改动。
> 审计时点：仓库 HEAD `84276b4`（2026-11-21）。

## 一、结论先行

| 审计问 | 结论 |
|---|---|
| 自主动作是否每步过审批 | **否——run 内无逐动作人工审批（设计如此）**。审批发生在五处边界：准入（allowlist + 显式 start）、会话内标准门控（scope/checkBash）、写面（worker 零写权 + host 回流分级）、预算熔断、人工裁决（held）。run 内 worker 的每条 bash/工具调用不经过逐条人工审批 |
| 是否过预算 | **是**：时长 + token 双预算，监控进程轮询执行，超限 SIGTERM→SIGKILL 进程组 |
| 是否过审计 | **是**：`events.jsonl` append-only（预算 tick/超限/stop/kill-error）、回流实录、台账四指标图上直出；但 allowlist 变更本身无审计（见 §五缺口 2） |
| 有无硬 kill switch | **有，但单点**：`cli stop` → `stop-request` 事件 → 监控进程消费 → SIGTERM→SIGKILL。监控进程本身死亡则 kill switch 与预算同时失效，无独立看门狗（见 §五缺口 1） |
| 缺省状态 | **保持关闭（未改）**：无守护进程/自启；run 只能由人显式 `cli.mjs start` 拉起，且 `--model` 必须命中 allowlist；当前 allowlist 仍是占位（见 §二），start 会直接拒绝 |

## 二、缺省状态实证（未改）

- 无自启面：X-Ring 没有 systemd 单元、没有常驻进程、没有定时触发。run 的唯一
  入口是人显式执行 `node scripts/xring/cli.mjs start --model … --target … --scope …`
 （`cli.mjs` 直接执行段）。
- 准入白名单：`parseStart` 要求 `--model` 必填且在 `roles.xring.allowlist` 内，
  否则拒绝（`cli.mjs:36-38`）。当前 allowlist 仍是占位
  `["<provider>/<frontier-model>"]`——仓库模板
  （`config/model-policies.example.json`）与现网
  （`~/.d2d-data/config/model-policies.json`）一致——即**当前任何真实模型
  start 都会被拒绝**，须用户填入真实前沿模型 id 后才可启动。
- 模式缺省 `queue`（`cli.mjs:27`，`--mode` 旗标 > `P2P_XRING_MODE` env > `queue`）；
  `bypass` 档须 `--i-know-bypass` 显式确认旗标，否则拒绝。
- 单活跃守卫：已有 running run 时 `preflightStart` 拒绝新 run（`cli.mjs:116-129`）。

## 三、逐文件审计

### 3.1 `runner.mjs`——发射面

- **prompt 是模板，不是流程指令**：`renderPrompt` 只替换 `{{RUN_ID}}`/
  `{{WORKSPACE}}` 占位 + 追加宿主注入的附加任务；XR-P0 已用 grep 断言锁定
  prompt 零流程指令（流程注入全在 scheduler 拼装链，旁路直调缺省无流程注入）。
- **spawn 直调、零 scheduler**：`adapter.spawnWorker({ ring: 'xring', task, cwd })`，
  不进调度环、不占调度容量账本——但受容量门同责约束（见下）。
- **worker 图 token 全剥除**（`stripGraphTokenEnv`）：删 `P2P_WORKER_TOKEN` +
  全部 `P2P_HOST_*`，并把 `P2P_WORKER_TOKEN_FILE` 指到必不存在的 sentinel
  路径（防文件回退读到真 token）。实测形态：worker 对 `/query` 与 `/write/*`
  全部 401——图完全不可达，workspace 是其唯一世界。**这是"写权归 host"的
  强制机制，不是约定**。
- **预建 engagement 上下文**（`ensureXRingEngagement`）：图内建 active
  Engagement（scope=受控靶单值 + denylist 叠加），worker 侧注入
  `P2P_ENGAGEMENT` 精准归属；容量门同责（active 数 ≥ `P2P_MAX_ACTIVE` 缺省 4
  即拒，不挤占容量）；`leased_by` 占位防 web 调度器认领；收尾
  `releaseXRingEngagement` 置 frozen + 清租约，不留 active 僵尸。
- **会话内门控仍在**：worker 加载 pentest 插件，标准 bash 门（scope/checkBash）
  照常生效——首跑实证（文件头注释）：无预建 engagement 时 worker 被
  fail-closed 全拦；scope 外目标照拦。**run 内自主动作的实时约束就是这套
  既有门控，没有也不应有第二套逐动作审批**。
- **记录面外置**：workspace `0750`、记录面 `0700`，路径不进 worker env
  （双外置）；建立/释放事件由调用方落 `events.jsonl`（append-only）。
- **预算/终止不在本文件**：runner 只 spawn，不管预算（归 monitor）。

### 3.2 `relay.mjs`——跨 run 接力（纯数据面，零自主动作）

- 本文件无 spawn、无网络、无图写、无审批决策：只做 handoff.json 的
  收集/写盘/读取/注入简报组装。
- **契约封闭**：`writeHandoff` 先 `validateHandoff`，校验失败即抛、不落盘
  （坏 handoff 不污染接力链）；`loadHandoffFrom` 逐候选回退，坏文件 = 无接力。
- **认识论标签制**（`injectBrief`）：facts（上轮已机械验证，免重扫，引用须带原 id）、
  leads（未验证假设，复验优先、不采信）、falsified（禁复测）、intents
  （已决定的行动方向，pending 才继承）。标签即语义，不得越标签使用。
- **人工裁决闭环**（`collectFromReflow` + `loadVerdicts`）：held 条目升 facts
  须 operator 在 `verdicts.json` 写 `pass`；判伪进 falsified；未补录的 held
  照旧是 leads。**worker 自证不能把 held 变成事实**——这是接力链里唯一的人工
  审批点，且在本文件是只读消费（写 `verdicts.json` 的是人，不是 worker）。
- 风险提示：facts"免重扫"是信任上轮 verify 的结论；若上轮 verify 本身被攻破，
  接力会把错误底账带入下轮——缓解靠 verify 双签 + falsified 复验失败回灌，
  不在本文件内。

### 3.3 `ledger.mjs`——台账直出（纯只读面）

- 本文件无写、无 spawn、无自主动作：四指标全部图上 `COUNT`/`MATCH` 聚合
  （L-1 验证率 / ECC 假阳率 / falsified 防复测命中 / handoff 复战效用 + race-win
  附加），`--asset` 附加单资产溯源面。
- 只读口径：仅调 graphd `/query`（host token 读文件），无 `/write/*` 调用。
- 观察项（非缺陷）：模块顶层即 `readFileSync` host-token 文件——无 token 文件时
  import 即抛；作为 CLI 脚本可接受，但不可被其他模块 import 复用（与
  `import.meta.url` 守卫纪律同族，见 `docs/proxy-tamper-notes.md` 的同类注记——
  本文件无直跑守卫，顶层即执行查询；误 import 会直接查图）。

## 四、预算与 kill switch（支撑文件取证）

| 机制 | 位置 | 实证 |
|---|---|---|
| 双预算 | `monitor.mjs:budgetCheck` | 时长缺省 3h（硬上限 6h）、token 缺省 100 万（硬上限 200 万）；超硬上限拒绝，不 clamp |
| 计量通道 | `monitor.mjs:collectTranscriptUsage` | dsh 会话转录 `usage.totalTokens` 只读累计（逐段 delta 求和，熔断只早不晚）；转录 200ms 批窗落盘，运行中可得 |
| 超限五步 | `monitor.mjs:overBudgetSequence` | `budget-exceeded` 事件 → SIGTERM → 8s 后 SIGKILL（detached 进程组 `-pid`）→ 读 workspace 已有产出 → 回流 → `stop` 事件；`killFn`/`reflow` 可注入（测试 stub） |
| 人工停止 | `cli.mjs:stop` + `monitor.mjs` 轮询 | `stop` 写 `stop-request` 事件（唯一干预例外），监控进程轮询消费后走同一超限五步（reason=user） |
| 心跳 | `cli.mjs:status` | `budget-tick` 即心跳；失联超阈值（缺省见 `recover.mjs`）提示"worker 可能裸奔到自然退出，建议显式 stop" |

## 五、缺口与开放项（审计结论，不修）

1. **kill switch 与预算共享单点故障（监控进程）**。`stop-request` 是事件文件，
   须监控进程活着并轮询才消费；监控进程死（崩溃/被杀/OOM），则人工停止与预算
   熔断同时失效，worker 跑到自然退出。`status` 只能提示失联，不能代杀。
   `recover` 的孤儿回收只"标 orphaned + 遗留回流，stray 报告不杀"。**建议**：
   独立看门狗（监控进程心跳超时 →宿主侧直接 SIGKILL 进程组）单独立批，
   本批不做（需拍板：看门狗的误杀面与归属）。
2. **allowlist 变更本身无审计**。allowlist 是用户维护的 `model-policies.json`
   内容（DATA_DIR 配置，不在仓库内），改动是直接编辑文件，无任何代码路径记录
   "谁、何时、把什么模型加入/移出白名单"。计划 3.5 行要求"allowlist 变更本身
   记审计"——审计结论：**现状无此机制**。**建议**：`cli start` 时把本次命中的
   allowlist 内容快照进 `events.jsonl`（启动时审计），或文件监听告警；单独立批。
3. **进程组 SIGKILL 的假设**：超限/停止杀的是 worker 进程组（`-pid`）。worker
   若 `setsid`/`nohup` 另起分离进程组，组杀覆盖不到——残余进程须 `recover`
   的 stray 报告人工处理。未实证，不展开。
4. **prompt 附加任务（`extraTask`）是宿主注入面**：调用方（编排层/smoke）可追加
   任意任务文本进 worker 任务——须调用方自律；本文件不做内容审查。已登记，
   不展开。
