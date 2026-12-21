# 代理变量篡改拦截（3.2）与长期网关加固评估

> 实施批：d2d-improvement-plan §3.2。只做本文件所列内容；checkBash 契约本体、
> failover 熔断语义等禁区零触碰（见 `docs/do-not-touch.md`）。

## 一、问题：egress 网关只靠环境变量

worker 的出网强制依赖宿主注入的 `http_proxy`/`https_proxy`（指向
`http://127.0.0.1:18888`）。worker 在 bash 里改/清/绕过这组变量即直连，
跳过网关的 scope 判定、DNS 解析校验、限速、审计与路径级拦截。
既有 `checkBash` 只拦连接级旁路（`-x`/`--proxy`/`--resolve`/`-L`），
下列 env 形态此前零拦截：

| 向量 | 示例 | 旧门结果 |
|---|---|---|
| 清除 | `env -u http_proxy curl …` / `unset http_proxy` / `export -n http_proxy` | 放行 |
| 清空环境 | `env -i curl …` | 放行 |
| 指到非网关 | `http_proxy=http://127.0.0.1:9999 curl …` / `export http_proxy=http://evil:8080` | 放行 |
| 清空值 | `http_proxy= curl …` | 放行 |
| 绕过全部代理 | `NO_PROXY=*` | 放行 |
| 绕过旗标 | `curl --noproxy …` / `wget --no-proxy …` | 放行 |

对抗实证（`plugin/pentest-dsh/test/proxy-tamper.test.mjs`）：
`env -u http_proxy -u https_proxy curl --noproxy http://target.example.com/admin`
（目标在 scope 内）——`checkBash` 返回 `null`（旧门放行），新检测拦截。

## 二、本批落地

### 检测：`detectProxyTamper(cmd)`（`plugin/pentest-dsh/domain/scope.mjs`，新增纯函数）

- 命中返回拦截理由字符串（`checkBash` 同款回执形态），未命中返回 `null`。
- 精度口径：只认命令位置的赋值/清除（前缀赋值、`export`/`env` 前缀、
  `unset`/`export -n` 的变量名）；`echo`/`grep` 等命令参数里的代理字面量不拦
  （防误拦合法诊断命令）；`--proxy`/`-x` 已由 `checkBash` 拦截，不重复。
- 网关判定：值须为 `127.0.0.1`/`localhost` + 网关端口（缺省 `18888`，
  `P2P_PROXY_PORT` env 可覆盖，`detectProxyTamper(cmd, { proxyPort })` 可注入）；
  `NO_PROXY=127.0.0.1,localhost` 等常规形态放行，只拦 `*`。
- `checkBash` 契约本体零改动：检测函数插在 `checkBash` 定义之前，
  `checkBash` 体内无 `detectProxyTamper`/`proxy-tamper` 字面量
  （测试文件内静态断言锁定）。

### 接线：`plugin/pentest-dsh/index.js` registerGate 组合层（T3-3-3/T0-C 先例同位）

- 位置在 `sched.checkBash` 调用**之前**，命中 → deny + `runLog` 审计
  （事件 `proxy-tamper-deny`，命令截断 160 字符）。
- 审计失败不翻转门判定（组合层既有口径）。

### 写面：`plugin/pentest-dsh/domain/write-gate.mjs` `_classifyCore` 新增 `.curlrc` deny

- 任意目录下 `basename=.curlrc` 的写/edit → `deny`（`matched=curlrc`）。
  依据：`.curlrc` 是 curl 自动读取的配置文件，写入即改写 host 侧重放的 curl
  行为，与 `scope.mjs` bash 门既有 `.curlrc` 规则是同一篡改的写面等价。
- 规则在 `allowRoots` 之后：本 eng 子树/临时 home 内的命名碰撞仍 allow
  （战利品取证无害，与 `hooks.json` 例外同口径）。

### 测试：`plugin/pentest-dsh/test/proxy-tamper.test.mjs`（10 例，全 mock）

- 清除类 10 条 / 赋值类 8 条 / 绕过旗标类 4 条 / 放行类 10 条；
  对抗测试 1 条（旧门放行 + 新检测拦截，双断言）；
  写面 3 条（`.curlrc` deny / eng 子树 allow / 普通文件 ask 不变）；
  结构守卫 2 条（`checkBash` 本体零触碰静态断言 + 接线点在 `checkBash` 之前）。
- 自验：`proxy-tamper` 10 通过；`scope` 34 通过；`write-gate` 22 通过，零回归。

## 三、接线注记与遗留问题

### index.js `const deny = sched.checkBash(cmd, eng)` 行缺 `await`（**FIX-29 已修，2026-12-22**）

`sched.checkBash`（`plugin/pentest-dsh/scheduler.js:166`）在放行路径返回
`_toolGate(...)` 的 Promise（`toolGate` 为 `async`，
`plugin/pentest-dsh/domain/tool-policy.mjs:303`）。而
`plugin/pentest-dsh/index.js` 原为 `const deny = sched.checkBash(cmd, eng)`（无 `await`），
其后 `if (deny) return deny` 在放行路径恒真——handler 直接
返回该 Promise，**该行之后的代码（授权契约挂接点 3、嵌套 dsh 容量门、
`tierGate`、`maybeAsk`）在放行路径不可达**。拒绝路径（`checkBash` 返回字符串）
不受影响。

- 代理拦截仍放在 `checkBash` 调用之前：理由改为「组合层硬规则独立一道面」
  （篡改代理变量属组合层语义，与 scope/denylist 判定正交），不再是「因为下游不可达
  所以只能往前塞」。测试静态断言继续锁定该顺序。
- **处置（FIX-29 批）**：补齐 `await` 后整条下游链才真正生效；同批复核下游逐项行为
  （授权契约挂接点 3、嵌套 dsh 容量门、`tierGate`、`maybeAsk` 高档阻塞语义），
  全量 mocha 2356 通过零回归，并新增 `test/fix29-await.test.mjs` 三例守卫。
  修复前该结论属「需拍板」；用户 2026-12-22 全面授权后单独立批落地。

### 残余绕过面（检测是模式匹配，非强制隔离）

- `sudo` 前缀后的 env 形态只覆盖裸 `sudo` 一层；`command env …` 等 builtin
  前缀未覆盖；Python/Go 等直接建 socket 的直连完全绕过代理变量（网关只治理
  遵守代理 env 的客户端）——见第四节长期方案。

## 四、长期方案评估：netns / iptables（只评估，不实施）

目标：默认拒绝 + 仅放行网关出口，使绕过在网络层不可能，而不依赖 worker env。

| 方案 | 形态 | 收益 | 代价/风险 | 结论 |
|---|---|---|---|---|
| netns（每 worker 一个网络命名空间） | worker 进程进独立 netns，veth 对端只路由到网关 `:18888` + 本地靶回环；其余出口默认丢弃 | 最彻底：env 篡改、直连 socket、`--noproxy` 在网络层全部失效；与网关策略正交 | 需 root/CAP_SYS_ADMIN 建 netns + veth + NAT/路由；dsh worker 的 spawn 路径须接管 netns（`nsenter`/`unshare`），与现有 `spawnWorker`/沙箱、`NO_PROXY` 回环靶场、CDP/本地服务互通都要重测；排障成本高（`ip netns` 视角与宿主不一致） | 推荐为长期方向，但须单独立项：先做 spawn 路径 netns 接管的概念验证，再评估回环靶场互通 |
| iptables/nft（宿主出口默认拒绝 + 仅放行网关） | OUTPUT 链按 uid/进程组默认 DROP，仅放行到 `127.0.0.1:18888` 与回环靶场；或按 cgroup v2 + nft `meta cgroup` 匹配 worker 进程组 | 比 netns 轻：不改进程网络视图，排障仍在宿主视角；可按 uid/cgroup 精确圈定 worker | 需 root/nft 权限；规则误配即全场断网（fail-closed 方向是对的，但误伤面大）；与 Docker/系统防火墙规则共存须审计；worker 与宿主同 uid 时 uid 匹配失效，须 cgroup 兜底 | 可作过渡方案，但须先解决"worker 进程归属标识"（cgroup 或专用 uid）再立项 |
| 维持现状（本批检测 + 网关） | 模式检测 + 审计 | 零部署成本；已覆盖最常见的 env 篡改形态 | 检测可被未知形态绕过；直连 socket 无法治理 | 现状可接受为中期形态；触发升级的条件：出现一次检测未覆盖的成功绕过实证，或 worker 规模扩大到 env 检测不可信 |

**不实施的原因**：两项长期方案都需 root 权限与 spawn 路径改造，超出本批授权与
"不改默认行为、不碰禁区"的约束；且当前检测已覆盖计划列出的全部向量。
下一步触发条件（二选一）：① 出现一次检测未覆盖的成功绕过实证；② 用户拍板立项
netns 概念验证。
