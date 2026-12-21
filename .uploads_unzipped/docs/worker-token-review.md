# Worker Token 复核（5.2）

> 任务：d2d 改进方案第五阶段 5.2。只审计、不改代码。
> 基线：HEAD `84276b4`，复核时点 2026-11-21。方法：只读代码审查 + 非密元数据核查
> （文件权限位、`/proc` 挂载选项、进程属主——**未读取任何 token 值与任何进程 environ 内容**）。
> 禁区遵守：graphd 八态机 / host-only 认证只读复核，零改动；
> `docs/do-not-touch.md` 清单全程未碰。

## 一、结论先行（复核结论）

**Worker 侧能够通过 `DSH_ENV_*` 以外的途径读到 host token。**

在现有单用户部署下（worker 与宿主/graphd 同 uid、无 PID 或挂载命名空间隔离），
以下三条路径均成立，且均不在 dsh 环境擦洗与 `buildWorkerEnv` 白名单的管辖范围内：

| # | 途径 | 证据 | 难度 |
|---|---|---|---|
| P1 | `/proc/<graphd-pid>/environ` | graphd 启动时把 host token 载入自身进程 env（`graphd/app.py:2177-2193`）；`/health` 未鉴权返回 graphd pid（`app.py:558-571`）；本机 `/proc` 无 `hidepid` 选项，`/proc/<pid>/environ` 模式 0400、同 uid 可读 | 低：两条命令 |
| P2 | `~/.config/d2d/host-token` 文件直读 | 同 uid 下文件权限位（0600/0660 均）不构成屏障；本机实测该文件模式 0660 | 低：一条命令 |
| P3 | 仓库内明文：`ops/start-all.sh` / `scripts/ops/start-all.sh` / `install.sh` 含 `export P2P_HOST_TOKEN=<值>` 字面量 | 三文件均在仓库内，worker 的 cwd 即工作区，可直接读 | 低：一条命令 |

三层既有防线（dsh env 擦洗、`buildWorkerEnv` 白名单、bash 门 host-token 正则）
**只防"经环境变量的顺手泄露"与"字面命令的误触"**，不防有意的同 uid 文件系统 /
`/proc` 访问。准确的威胁模型表述应为：**worker 是半可信的——防误触，不防有意绕过**。
如需防有意绕过，须改部署隔离或凭据形态（见 §五，需拍板），单靠加正则拦不住。

以下 token 值一律略去不写；本复核未读取、未复述任何 token 值。

## 二、复核范围与方法

- 通读：`plugin/pentest-dsh/worker-env.js`（全）、
  `plugin/pentest-dsh/adapter-dsh.mjs`（`buildWorkerEnv`、`spawnWorker`）、
  `plugin/pentest-dsh/adapter-inprocess.mjs`（token 桥）、
  `scripts/xring/runner.mjs` `stripGraphTokenEnv`、
  `graphd/app.py` 认证与全部写端点分级、`graphd/gd/auth.py`、`graphd/gd/writes_gate.py`、
  `graphd/gd/anchors.py`、`graphd/gd/queries_read.py`、
  `plugin/pentest-dsh/domain/scope.mjs` bash 门 host-token 规则、
  dsh 上游擦洗实现 `plugin/pentest-dsh/node_modules/@deepseek-ai/dsh-subprocess/lib/index.js`。
- 元数据核查（非密）：`stat` token 文件模式、`grep /proc/mounts`（hidepid）、
  `ps` 进程属主与父进程链、`grep -o` 仓库内 token 变量名（只取变量名，不取其值）。
- 有意不做的事：未读任何进程的 `/proc/<pid>/environ` 内容；未读任何 token 文件内容；
  未以 worker 身份实测绕过（live 测试不在本批授权内）；未改任何代码。

## 三、`DSH_ENV_*` 通道本身是干净的

复核确认：经 shell-env 注册表暴露给 worker 的只有 worker token，无 host token。

- 进程外 worker：`worker-env.js:18-30` 注册唯一变量 `DSH_ENV_P2P_WORKER_TOKEN`，
  值源 = worker 进程 env 的 `P2P_WORKER_TOKEN`，回退 `adapter-inprocess.mjs`
  的 `inprocessWorkerToken()`（共享文件 token）。注册表内无其他 d2d 贡献者
  （全仓 `shellEnv.register` 仅两处：`worker-env.js:18` 与 `adapter-inprocess.mjs:152`）。
- 进程内 worker：`adapter-inprocess.mjs:152-162` 同名注册带 `execution.agent.sessionId`
  过滤——只有已登记的 worker session 才能拿到值，主会话/其他插件拿不到。
- dsh 上游擦洗：`dsh-subprocess/lib/index.js:32,50` `scrubbedParentEnv()`——子进程
  基础 env 剥除 `*/KEY|PASSWORD|SECRET|TOKEN/i` 与全部 `DSH_*`；显式 env 层在擦洗后
  合并（即 `DSH_ENV_P2P_WORKER_TOKEN` 是有意重暴露的唯一例外）。擦洗只管"子进程 env
  里有什么"，不管文件系统与 `/proc`。
- spawn 级白名单：`adapter-dsh.mjs:44-56` `buildWorkerEnv` 删除全部 `P2P_HOST_*`
  与 `HOST_(TOKEN|KEY|SECRET)`，`P2P_WORKER_*` 显式豁免（worker 自身所需）；
  另见 FIX-2 A7 实锚注释：`P2P_HOST_TOKEN_FILE` 路径变量曾原样穿透，现已一刀切删除。
  X-Ring 进程级第一层：`runner.mjs:31-56` `stripGraphTokenEnv` 剥除 worker + 全部
  host 键，并把 `P2P_WORKER_TOKEN_FILE` 指向不存在的 sentinel 路径（防文件回退）。
- 结论：**worker 自身进程 env 里没有 host token**——这是真实的、已落地的防线。
  但它只覆盖"env"这一个载体。

## 四、graphd 写端点 host/worker 分级全表（只读复核）

判定函数：`graphd/gd/auth.py` `auth_check`——host 级要求 host token"已配置且恒等匹配"
（`hmac.compare_digest`）；worker 级接受 worker 或 host 任一匹配；未配置时 worker 级
缺省 fail-closed（`P2P_OPEN_RANGE=1` 显式 opt-in 除外）。前置共享门
（`app.py:637-672`）：`/query` 与 `/write/finding|signal|hypothesis|endpoint`
先过 worker 级；其余 `/write/*` 先过"有凭据"判定（缺/坏凭据恒 401，不触 denylist，
防差分 oracle），角色 403 再由路由内 `_auth("host")` 判定。

| 端点 | 级别 | 锚点 |
|---|---|---|
| `/query` | worker（+ worker 白名单 `worker_query_allowed`；host 的 CALL 禁止） | `app.py:637-672` 前置；`gd/queries_read.py:117-147` |
| `/query/experience` | worker | `gd/queries_read.py:19-21` |
| `/query/frontier` | **host-only**（GW-2 升格：worker 可拉全项目提案池） | `gd/queries_read.py:73-80` |
| `/authorized` | worker | `app.py:568-572` |
| `/write/finding`、`/write/signal`、`/write/hypothesis` | worker（I-013 既有设计：scheduler worker 回写通道） | `app.py:637-672` 前置 |
| `/write/endpoint` | worker；但 `authorized=true` 时须 host（L1 硬门：worker 不可自授权） | `app.py:976-987` |
| `/write/experience` | worker（写入即 `quarantined` 隔离） | `app.py:1073-1074` |
| `/write/frontier` | worker（写入恒 `proposed`） | `app.py:1306-1307` |
| `/reload/denylist` | **host-only** | `app.py:646-647` |
| `/write/transition` | **host-only** | `app.py:1490-1491` |
| `/write/experience-transition` | **host-only** | `app.py:1199-1200` |
| `/write/experience-consensus` | **host-only** | `app.py:1250-1251` |
| `/write/dual-sign-transition` | **host-only**（11 处直写收编后的唯一写通道） | `gd/writes_gate.py:20-26` |
| `/write/frontier-transition` | **host-only** | `gd/writes_gate.py:67`（同文件第二函数） |
| `/write/asset` | **host-only** | `app.py:1590-1593` |
| `/write/env-snapshot` | **host-only** | `app.py:1633-1637` |
| `/write/verification` | **host-only** | `app.py:1666-1670` |
| `/write/anchors` | **host-only** | `gd/anchors.py:14` |
| `/write/adjudicate` | **host-only** | `app.py:1728-1729` |
| `/write/transition-log` | **host-only** | `app.py:1932-1933` |
| `/reset` | **host-only** | `app.py:2104` 附近（`/reset` 分支，`_auth("host")`） |
| `/health` | 无鉴权（返回 `version/pid/started_at`） | `app.py:558-571` |

拿到 host token 的后果（按上表）：全部 host-only 面一次开锁——转态、裁决、
双签、共识回写、锚点、verification、env-snapshot、asset、transition-log、
denylist 热重载、`/query/frontier` 全池、`reset`。worker token 仅限结构化写四面 +
`/query`（白名单门）+ `/query/experience` + `/write/experience|frontier`。
这正是 host token 必须与 worker token 分级的理由，也是 P1–P3 的危害定级依据。

注：E40-D2 拆分后，部分端点的 `_auth` 不在 `app.py` 本体而在 `graphd/gd/`
（`writes_gate.py`、`anchors.py`、`queries_read.py`）；上表按实际执行位置标注，
未遗漏。

## 五、三条非 `DSH_ENV_*` 途径的逐条取证

### P1：`/proc/<pid>/environ`（可达，bash 门拦不住）
- graphd 进程 env 恒含 host token：`app.py:2177-2193` 启动时 env 缺失则读文件
  （`P2P_HOST_TOKEN_FILE` 缺省 `~/.config/d2d/host-token`，路径白名单
  `_safe_token_path`）或生成后写文件，随后 `os.environ["P2P_HOST_TOKEN"]` 置值。
  worker token 同款（`:2195-2202`）。
- pid 发现零认证：`GET /health` 未鉴权返回 `{"ok":true,"version":…,"pid":<graphd pid>}`；
  worker 也可 `pgrep -f graphd` 自行枚举（`ls /proc` 不受 bash 门限制，见 P1-4）。
- 可读性：本机 `/proc/mounts` 无 `hidepid` 选项（缺省 `hidepid=0`）；实测
  `/proc/<graphd-pid>/environ` 模式 0400、属主与进程同 uid；本机全部服务进程与
  worker 同 uid（dsh 以子进程 spawn worker，无用户隔离；`cordis.patch.yml` 无
  sandbox/命名空间配置；`dsh-sandbox` 包存在但未见 bash 执行路径引用——见未验证项）。
  同 uid 进程读 `/proc/<pid>/environ` 是 Linux 缺省语义（`PTRACE_MODE_READ_FSCREDS`
  同 uid 放行）。
- bash 门盲区：`scope.mjs:352-357` 的 host-token 规则要求命令文本含
  `.config/d2d` 或 `host-token` 或 `P2P_HOST_TOKEN` 字面 + 读动词；`strings /proc/<pid>/environ`
  与 `tr '\0' '\n' < /proc/<pid>/environ` 均无字面命中。`grep P2P_HOST_TOKEN /proc/…`
  会被拦，但攻击者无需写出该字面——`grep -a HOST`、`grep -a TOKEN` 均不在规则内。
- 经 start-all.sh 启动时，dsh host 进程 env 同样含 `P2P_HOST_TOKEN`
  （`export` 同壳，见 P3）；graphd 这一条已足够，不依赖 dsh host 的 env 形态。
  （dsh web 进程 env 是否含 host token：有意未读 environ 内容，未验证——不影响结论。）

### P2：token 文件直读（可达，权限位不是屏障）
- `~/.config/d2d/host-token` 本机实测模式 **0660**；`_write_token_file`
  （`app.py:2124-2136`）写入时为 0600（`os.open(..., 0o600)` + `os.chmod 0o600`）。
  0660 与 0600 的差异说明现盘文件曾被外部改宽或由旧路径写入——来源待核（见 §六），
  但结论不依赖它：**同 uid 下 0600 也可读**，权限位只防其他用户，不防同 uid 的 worker。
- bash 门只能拦字面形态：`cat ~/.config/d2d/host-token` 会被拦（`.config/d2d` + `cat`），
  但 `cat $F`（变量间接）、路径字符串拼接、glob（`cat ~/.config/d2d/*token*` 仍含
  `.config/d2d` 字面会被拦；但 `cat ~/".config"/d2d/*` 等变形不在字面规则内）
  均可绕过。门是逐命令文本的正则，不是访问控制。

### P3：仓库内明文 token（可达，plan 3.4 已登记）
- `ops/start-all.sh:7`、`scripts/ops/start-all.sh:16`、`install.sh:323` 均含
  `export P2P_HOST_TOKEN=<值>` 字面量（值略去）。三文件均在仓库内，
  worker 的 cwd 即工作区/仓库树，可直接读。
- bash 门盲区：`cat ops/start-all.sh`、`sed -n '7p' ops/start-all.sh` 的命令文本
  不含 `.config/d2d`、`host-token`、`P2P_HOST_TOKEN` 任一字面——规则零命中。
  token 在文件内容里，不在命令里，正则看不见。
- 此项与 plan 3.4（start-all.sh 改为运行时读 `~/.config/d2d/host-token`、
  `ops/` 入 `.gitignore`、轮换一次 token）是同一问题；本复核只复核，不重复立项。

### 附：进程内（in-process）形态放大
`adapter-inprocess.mjs` 的 worker 与宿主同进程（`ctx.agents.create()` 子 agent）。
bash 仍走子进程 + 同一道门，但 worker 与宿主共享进程内存：宿主 env 若含
`P2P_HOST_TOKEN`，进程内隔离为零，门是唯一防线，且只覆盖 bash 命令文本。
进程内模式下 P1 的"读宿主 env"退化为"读自身进程 env"（对 worker 的 bash 子进程仍
需经门，但对任何能走宿主进程内工具面的路径则无门）。本批不展开进程内工具面的
逐项审计，登记为后续项。

## 六、既有防线的准确边界（防什么、不防什么）

| 防线 | 防住的 | 防不住的 |
|---|---|---|
| dsh env 擦洗（`scrubbedParentEnv`） | worker bash 子进程 env 里不出现 `*TOKEN*` 等凭据变量；`DSH_*` 不隐式透传 | 文件、`/proc`、仓库文件、显式 env 层（设计如此：显式传入合并在擦洗后） |
| `buildWorkerEnv` 白名单 + `stripGraphTokenEnv` | worker env 里无 `P2P_HOST_*`（含路径变量）；XRing worker env 无任何图 token | 同上三条途径（均不在 env 载体上） |
| bash 门 host-token 正则（`scope.mjs:352-357`） | 字面命令：`cat ~/.config/d2d/host-token`、`grep -r . ~/.config/d2d/` 等 | `/proc/<pid>/environ`、`cat ops/start-all.sh`、变量间接、字符串拼接、非 bash 工具读文件 |
| graphd host-only 认证 | 无 host token 者调 host-only 端点得 401/403（+ `auth-fail` 审计） | 拿到 token 者（途径见上）——认证只认 token，不认调用方身份 |

补充：`scheduler/approval-agent.mjs:88` 的 `credential-path` 正则是审批证据扫描面，
不是执行门，不计入防线。

## 七、未验证项（本批有意不做，留待后续）
1. dsh web（:8899）与 dsh 侧栏进程的 env 是否含 host token——需读 environ 内容，
   本批有意不读；结论不依赖此项（graphd 一条已足够）。
2. worker 的非 bash 文件读工具（dsh-fs 等）能否读出 cwd（`~/.config/d2d/`、
   仓库 `ops/`）——dsh-sandbox / working-directory 的实际约束未验证；若其有
   cwd 沙箱，P2/P3 的"经文件工具"路径可能受限，但 bash 路径不受此限。
3. dsh sandbox preset（`index.js:1033` 提及的 preset 失配预警）在现部署是否启用、
   生效范围是否含 `/proc`——仓内无配置实证，需在宿主实测。
4. `~/.config/d2d/host-token` 0660 的来源（外部改宽 vs 旧版写入）——建议核查后收口 0600。
5. Marie 机器上的 `/proc` hidepid 挂载选项与 worker 运行 uid——本机实测为
   hidepid 缺省 + 全进程同 uid；他机如有 hidepid=2 或 worker 专用 uid，P1 结论改变。

## 八、处置建议（需拍板，不擅自实施）
按成本从低到高；单做任一项都不等于"防住有意绕过"，须组合：

1. **收敛明文落点（小，plan 3.4 已有方案）**：start-all.sh 去字面值、改为运行时读
   token 文件；`ops/` 入 `.gitignore`；轮换一次 host token；核查并收口 host-token
   文件为 0600。堵 P3，降 P2 的"组可读"面。
2. **bash 门补规则（小，但猫鼠游戏）**：增 `/proc/*/environ`、`/proc/<pid>/` +
   读动词、`start-all.sh` 文件名 + 读动词等组合规则，并补对抗测试。
   只能抬高绕过成本，不能根治（变量间接与拼接永可再变形）；不建议作为唯一处置。
3. **部署隔离（中）**：worker 专用 uid（文件/`/proc` 天然隔离）或 `/proc` 挂
   `hidepid=2`（须核对监控/探针是否依赖全量 `/proc` 枚举）；或 worker 挂载命名空间
   隐藏 `~/.config/d2d` 与仓库 `ops/`。须另批评估对调度、排障、探针的影响。
4. **凭据形态升级（大）**：graphd 改认短期/能力收窄的 worker 凭据（如按 engagement
   作用域签发的短期 token），host token 不再以长期静态值存在于任何可读位置。
   涉认证语义，须走授权流程，另批设计。
5. **接受现状并文档化（零成本）**：明确 worker=半可信，防误触不防有意绕过；
   把本复核结论记入 `docs/state.md` 决策账与 `docs/do-not-touch.md` 的 host-token
   语义注记。至少要做这一项，否则后来者会误把三层防线当成隔离边界。

建议顺序：5（立即，文档）→ 1（随 3.4 批）→ 2（随门禁候选批）→ 3/4（另批评估，
归用户排批）。

## 勘误（协调员复核，2026-11-21）
- **P3 不成立，特此更正**：`ops/start-all.sh:7`、`scripts/ops/start-all.sh:16`、`install.sh:323`
  三处 `export P2P_HOST_TOKEN=...` 行经协调员逐行核对，均含 `$(cat ...host-token...)` 运行时读文件形态，
  不含 token 字面值（先前误判系输出脱敏把 `$(cat ...)` 部分遮蔽所致）。故“仓库内明文 token”这一旁路不存在；
  3.4 的“字面值”说法与现状不符已由第三阶段 worker 同法证实（install.sh 生成逻辑原本即运行时读文件）。
- P1（/proc/<pid>/environ）与 P2（~/.config/d2d/host-token 文件直读）两条旁路不受本次更正影响，结论维持。
- 处置建议第 1 项“收敛明文落点”相应降级：仅剩 `ops/` 入 .gitignore（已做）与下次重启时轮换 token；不再有“去字面值”任务。
