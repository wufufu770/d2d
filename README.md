# d2d

**三环并行自主渗透测试框架**——以 dsh（DeepSeek Harness）插件形态运行，编排多个 Agent 完成授权渗透测试：
发现环 / 深度攻击环 / 创造探索环并行竞速，共享图数据库黑板，自带独立验证闭环、知识脑与观测面板。

> ⚠️ **仅限授权测试**：本框架仅用于已获明确书面授权的渗透测试场景（自有资产 / 授权靶场）。
> 内置多层安全门（出口治理 / scope 门控 / 写面分级 / 审计链），使用者对授权合规负全责。

## 特性

- **图即黑板**：全部状态经图流转（LadybugDB），写面分级（worker 结构化写 / host-only 裁决面），读面按 engagement 隔离。
- **三环竞速**：discovery / deep / creative 三类 Agent 并行，容量账本与唤醒预算隔离。
- **验证闭环**：Gate-V 分级验证（L0/L1）、critical/high 双模型净室复核、disputed 人工仲裁。
- **X-Ring 受控自主**：长任务自主测试通道，预算双路熔断 + 机械重放验证 + held 人工裁决。
- **可观测面板**：dsh Web UI 主面板十页 + 侧栏快捷入口，只读聚合快照，token 不在浏览器出现。
- **出口治理**：egress-gateway 强制代理 + scope/DNS 校验 + 限速 + 审计；MITM 可选。

## 架构

```
┌──────────┐   ┌──────────┐   ┌──────────┐
│ 发现环    │   │ 深度攻击环│   │ 创造探索环│     三类 Agent 并行竞速
│ discovery│   │  deep    │   │ creative │
└────┬─────┘   └────┬─────┘   └────┬─────┘
     └──────────────┼──────────────┘
                    ▼
        ┌───────────────────────┐        ┌──────────────┐
        │  graphd 图黑板 :8766   │◄───────│ 观测面板      │
        │  Finding / Signal /   │        │ d2d-panel    │
        │  Hypothesis / Experience│       └──────────────┘
        └───────────┬───────────┘
                    ▼
        ┌───────────────────────┐
        │ egress-gateway :18888 │  出网治理（scope / DNS 校验 / 限速 / 审计）
        │ oast :8890 cdp :8893  │
        └───────────────────────┘
```

## 快速开始

```bash
git clone https://github.com/wufufu770/d2d && cd d2d
bash install.sh          # 依赖 + systemd user 单元 + 双 token 初始化
```

1. **查**：`node scripts/ops/doctor.mjs` —— 逐项检查模型 / key / 前缀一致性，按提示修到全绿。
2. **填模型**：复制 `config/model-policies.example.json` 到 `~/.d2d-data/config/model-policies.json`，
   把各角色 `primary` / `backup` 改成你实际接入的模型（形如 `<provider>/<model>`；`backup` 留空 = 到限暂停）。
3. **对前缀**：`~/.dsh/profiles/web/cordis.patch.yml` 与 `headless/cordis.patch.yml` 的 `provider` / `model`
   前缀须与第 2 步一致，`apiKeyEnv` 须与 dsh web UI 凭据引用名一致。
4. **填 key**：在 `ops/start-all.sh` 取消注释对应 `export <apiKeyEnv>=…`，然后 `bash ops/start-all.sh` 启动。

浏览器访问 `http://127.0.0.1:8899`，输入 `/pentest <授权目标> <scope>`。

- 图服务：`:8766`（systemd `d2d-graphd.service`，LadybugDB 引擎）
- 出口网关：`:18888`（worker 全量代理，NO_PROXY 直连本地靶）
- 面板：dsh web `:8899`

> **模型不绑定**：仓库不写死任何厂商或模型；角色选模、X-Ring 准入白名单、provider 前缀全部来自
> 本机 `model-policies.json` 与 dsh `cordis.patch.yml`。
> 若厂商拒收 thinking 参数，用 `P2P_THINKING_INCOMPATIBLE=<provider前缀>` 声明（缺省空 = 不做厂商特判）。

## 目录

| 路径 | 内容 |
|------|------|
| `graphd/` | 图服务（Python + LadybugDB）：schema / 写面门 / 查询面 |
| `plugin/pentest-dsh/` | dsh 插件：调度、三环角色、验证、经验、X-Ring、工具与策略 |
| `plugin/d2d-panel/` | 观测面板（host 路由 + client 视图） |
| `scripts/` | 网关 / OAST / CDP / MCP server / 运维与报告脚本 |
| `brain/` | 种子知识库与技能样本 |
| `assets/` | 指纹规则与字典 |
| `config/` | 配置示例与端点缺省 |
| `tests/` | pytest 门禁测试与黄金靶场 |

## 安全模型

- **写面分级**：worker token 仅结构化写；host-only 裁决面（adjudicate / dual-sign）；经验库 host 收纳。
- **OPSEC 门族**：scope 门控（engagement 上下文 fail-closed）/ 危险命令铁律 / host-token 读取拦截 / 状态保护。
- **授权契约**：`P2P_AUTH_CONTRACT` 缺省 off（warning-only）；签名无效或过期恒拒。
- **出口治理**：强制代理 + DNS 解析校验 + CONNECT 端口 pin + 硬黑面；MITM 缺省关闭时仅 host+端口级生效。
- **审计链**：audit.log / transition-log / gate-log / run-log 四面 append-only。

详见 [ARCHITECTURE.md](ARCHITECTURE.md) 与 [SECURITY.md](SECURITY.md)。

## 授权与合规

本框架仅用于授权测试；发现（finding）与报告发布前须脱敏。安全问题报告方式见 [SECURITY.md](SECURITY.md)。

## License

Apache-2.0，见 [LICENSE](LICENSE)。
