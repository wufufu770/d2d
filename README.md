# d2d

**三环并行自主渗透测试框架** —— 发现环 / 深度攻击环 / 创造探索环三类 agent 并行竞速，共享图数据库黑板，自带星图认知层、知识脑与观测面板。以 dsh 插件形态运行。

> ⚠️ **授权测试专用**：本框架仅用于已获明确书面授权的渗透测试场景（自有资产/授权靶场）。
> 内置多层安全门（出口治理/scope 门控/写面分级/审计链），但使用者对授权合规负全责。

[![ci](https://github.com/wufufu770/d2d/actions/workflows/ci.yml/badge.svg)](https://github.com/wufufu770/d2d/actions/workflows/ci.yml)
[![gates](https://github.com/wufufu770/d2d/actions/workflows/gates.yml/badge.svg)](https://github.com/wufufu770/d2d/actions/workflows/gates.yml)
[![dsh-compat](https://github.com/wufufu770/d2d/actions/workflows/dsh-compat.yml/badge.svg)](https://github.com/wufufu770/d2d/actions/workflows/dsh-compat.yml)

## 5 分钟上手

第一次跑通 `/pentest` 只需五步。卡住时先跑预检，它会逐项告诉你缺什么、在哪改、改成什么：

```bash
node scripts/ops/doctor.mjs   # 安装预检 §8：模型 / key / 前缀一致性，红项按提示改完再启动
```

1. **装**：`bash install.sh`（装完先别急着启动）。
2. **查**：`node scripts/ops/doctor.mjs` —— §8 红项逐条改，绿了再往下走。
3. **填模型**：复制 `config/model-policies.example.json` 到 `~/.d2d-data/config/model-policies.json`，把五角色 `primary`/`backup` 的占位符改成你实际接入的模型（形如 `<provider>/<model>`；`backup` 留空 = 到限暂停 + 通知，不盲换）。
4. **对前缀**：`~/.dsh/profiles/web/cordis.patch.yml` 与 `headless/cordis.patch.yml` 里的 `provider`/`model` 前缀须与第 3 步一致，且 `apiKeyEnv` 须与你在 dsh web UI Models 页存的凭据引用名逐字一致。
5. **填 key**：在 `ops/start-all.sh` 里取消注释对应的 `export <apiKeyEnv>=…` 并填入真实 key（勿提交入库），然后 `bash ops/start-all.sh` 启动；浏览器进 `http://127.0.0.1:8899`，输入 `/pentest <授权目标> <scope>`。

> **模型不绑定**：仓库内不写死任何厂商或模型——角色选模、X-Ring 准入白名单、provider 前缀全部来自你本机的 `model-policies.json` 与 dsh `cordis.patch.yml`；换模型只改这两处，代码零改动。
> 若你的厂商拒收 thinking 参数（`reasoningEffort=high` 会触发 `thinking.enabled`），用 `P2P_THINKING_INCOMPATIBLE=<provider前缀>[,<另前缀>]` 声明，adapter 会对这些 provider 剥离该字段；**缺省为空 = 不做任何厂商特判**。
>
> **统一错误提示格式**（doctor §8 与本文同源）：`缺：<缺什么> — 改：<文件路径> — 改成：<示例值>`，例如：`缺：角色 deep 的 primary 仍是占位符 — 改：~/.d2d-data/config/model-policies.json — 改成：把 roles.deep.primary 改成 <provider>/<model>`。

## 架构

```
┌──────────┐   ┌──────────┐   ┌──────────┐
│ 发现环    │   │ 深度攻击环│   │ 创造探索环│     三类 agent 并行竞速
│ discovery│   │  deep    │   │ creative │     （容量账本+唤醒预算隔离）
└────┬─────┘   └────┬─────┘   └────┬─────┘
     │              │              │
     └──────────────┼──────────────┘
                    ▼
        ┌───────────────────────┐        ┌────────────┐
        │  graphd 图黑板 :8766   │◄───────│ 观测面板    │
        │  Finding/Signal_/     │        │ d2d-panel  │
        │  Hypothesis/Experience│        └────────────┘
        │  (ladybug)          │
        └───────────┬───────────┘
                    ▼
        ┌───────────────────────┐
        │ egress-gateway :18888 │  出网治理（scope/DNS 校验/限速/审计）
        │ oast :8890 cdp :8893  │
        └───────────────────────┘
```

- **图即黑板**：全部状态经图流转，写面分级（worker 结构化写 / host-only 裁决面），读面 scope 隔离。
- **双签验证链**：critical/high 双模型净室复核（dual_sign 状态机）， disputed 人工仲裁闭环。
- **X-Ring 受控自主通道**：env 白名单 + engagement 预建上下文 + verifyRunner 机械重放（表达力≠容忍度）+ held 人工裁决——发现→验证→入图→裁决管道（见 `docs/decision-archive.md`）。

## 快速开始

```bash
git clone https://github.com/wufufu770/d2d && cd d2d
./install.sh                    # 依赖+systemd user 单元+双 token 初始化
bash scripts/ops/dvwa-reset.sh  # 本地靶场自检（可选）
systemctl --user start d2d-graphd
```

- 图服务：`:8766`（systemd `d2d-graphd.service`，ladybug 引擎）
- 出口网关：`:18888`（worker 全量代理，NO_PROXY 直连本地靶；E39-B1-4 起缺省改绑避让常见 Java/Tomcat :8888）
- 面板：`dsh web`（:8899）

## 六类能力

| 类 | 位置 | 说明 |
|----|------|------|
| 工具 | `plugin/pentest-dsh/tools/` | burp 族/js-scanner/osint（出网统一门禁） |
| 策略 | `plugin/pentest-dsh/domain/` | 纯函数判定面（scope/write-gate/verify-verdicts 单一事实源） |
| skill | `brain/seed/skill-samples` | 技能抽取三门通道 |
| 知识库 | `brain/seed/` | 卡片库 260 张+techniques（图内 ExperienceWeight） |
| loop | `plugin/pentest-dsh/scheduler/` | 三环调度/预算/容量账本 |
| MCP | `scripts/mcp/` | 对外只读 stdio server（sanitize-ingest 链） |

## 安全模型

- **写面分级**：worker token 仅结构化写；host-only 裁决面（adjudicate/dual-sign-transition）；经验库 host 收纳。
- **OPSEC 门族**：scope 门控（engagement 上下文 fail-closed）/危险命令铁律/host-token 读取拦截/状态保护。
- **授权契约（warning-only 缺省，拍板保持）**：`P2P_AUTH_CONTRACT` 缺省 off——无契约只警告放行（审计 `auth-contract-missing`）；签名无效/过期在任何灰度下恒拒；on 才把"缺失"也变拒；曾见有效契约后文件消失（vanished）放行+持续警告。缺省不改为 fail-closed（拍板）。详见 `docs/auth-contract-runbook.md`。
- **出口治理**：egress-gateway 强制代理+DNS 解析校验（resolve once/connect validated）+CONNECT 端口 pin+硬黑面（元数据/链路本地/CGNAT）。
  - **MITM 缺省关闭时的边界**：HTTPS 路径级拦截不生效，仅 host+端口级生效（CONNECT 隧道内路径在 TLS 密文里不可见，path-deny 无法命中）。需路径级管控时开 MITM（`D2D_EGRESS_MITM=1`）并按 `docs/mitm-cert-runbook.md` 安装 CA；网关启动日志会在 MITM 关闭时明示该边界。
- **worker env 白名单**：host 凭据面双层剥离（进程级 strip+spawn 级 buildWorkerEnv）。
- **审计链**：audit.log+transition-log+gate-log+run-log 四面 append-only。

详见 `docs/decision-archive.md`（三条集成原则/验证语义两分/失败家族规则）。

## X-Ring 受控自主

长任务自主测试通道：任务书契约（三 JSON 产出）→ 预算双路径熔断（时长+token）→ verifyRunner 机械重放（证据链 pass + 独立复现分层标注）→ held 人工裁决回灌（adjudicate held-finding）。见 `scripts/xring/`。

## 引擎与测试

- 图引擎：生产 ladybug（`LBUG_C_API_LIB_PATH` 注入；wheel 自带 _lbug 时可免外置 lib，见 AGENTS.md 注记），测试单轨 ladybug（kuzu 轨随 E39-B1-3 退役移除；历史双轨等值数据点见 docs/state.md LBD-2-pre / docs/wrap2-dual-track.md）。
- dsh 版本基线：六包+宿主 CLI 统一 0.2.2-rc.1 / dsh-better-sidebar 0.31.1（成对升级纪律，校验入口 `node scripts/ops/verify-dsh-version.mjs`，对应表见 `docs/dsh-sidebar-compat.md`）。
- 面板形态：dsh workspace 主面板全页（态势/待人工/Findings/可视化/审批/链路/工具/审计/配置/XRing 十签）+ 侧栏快捷 tab（1.6.0 起，superagent panel 同机制）。
- WorkItems 事件驱动入口：投递箱（`$D2D_DATA_DIR/sources/inbox/*.json`）+ GitHub issues 轮询（`P2P_WORKITEMS_GITHUB=owner/repo`），影子模式缺省开（`P2P_WORKITEM_SHADOW=0` 解除），人工放行在面板「待人工」页；kind=retest 工单放行后自动派发复测（三态 reproducible/fixed/unconfirmable 入图 Verification）。
- 双图锚点：FINDING_ON/TOUCHED 边（Finding/Task↔Asset，写面 host-only `/write/anchors`）——资产反查被哪些发现/任务测过（`MATCH (f:Finding)-[:FINDING_ON]->(a:Asset)`）。
- 三 workflow：ci（pytest+mocha+panel）/ gates（graphd 门禁+semgrep+codeql）/ dsh-compat（node 22 最低轨）。
- 基线口径：`pytest tests/` 双轨 / `npx mocha "test/*.test.mjs"` / panel `npm test`。

## 文档

`docs/`：`decision-archive.md`（决策档案）· `state.md`（活状态）· `devlog.md`（开发轨迹）· `roadmap.md` · `do-not-touch.md`（禁区）· 各 runbook。

## 合规

授权测试专用；排除资产清单（denylist）红线零容忍；报告发布前必须脱敏（A/B 报告脱敏流程）。安全问题见 `SECURITY.md`。
