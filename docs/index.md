# docs/ 导航

> DOC-1（2026-12-21）：本目录的唯一入口。96 篇文档按用途分六组；**必读**组是任何 AI/人接手的
> 最短路径，其余按需检索。批次记录组是历史留痕（append-only），不承载当前结论 ——
> 当前结论只在 [state.md](state.md)。

## 一、必读（接手入口，按序读）

| 文件 | 用途 |
| --- | --- |
| [../AGENTS.md](../AGENTS.md) | 继任 Agent 协议：接手步骤、硬约束、门禁、先例、回报格式 |
| [state.md](state.md) | 项目唯一状态真相源：当前底账/梯队/开放项/决策账 |
| [roadmap.md](roadmap.md) | 阶段与梯队路线 |
| [do-not-touch.md](do-not-touch.md) | 禁区清单（读它之前不得实施任何变更） |
| [devlog.md](devlog.md) | 批次叙事日志（只追加，不承载结论数字） |

## 二、运行手册（runbook）

| 文件 | 用途 |
| --- | --- |
| [runbook-storage.md](runbook-storage.md) | 存储引擎与图数据库操作 |
| [ops-stop-playbook.md](ops-stop-playbook.md) | 停服与回滚 |
| [ops-night-chain-runbook.md](ops-night-chain-runbook.md) | 夜间无人值守链 |
| [ops-morning-review-sop.md](ops-morning-review-sop.md) | 晨间复核 SOP |
| [auth-contract-runbook.md](auth-contract-runbook.md) | 授权契约语义矩阵 |
| [mitm-cert-runbook.md](mitm-cert-runbook.md) | MITM CA 证书 |
| [browser-attack-runbook.md](browser-attack-runbook.md) | 浏览器攻击面 |
| [browser-recon-runbook.md](browser-recon-runbook.md) | 浏览器侦察 |
| [brain-audit-runbook.md](brain-audit-runbook.md) | brain 审计与日志口径 |
| [stage3-acceptance-runbook.md](stage3-acceptance-runbook.md) | 全链路实战验收（原根目录 `阶段3-实战验收runbook.md`） |
| [multi-agent-failure-checklist.md](multi-agent-failure-checklist.md) | 多 agent 失败排查清单 |

## 三、设计与规范

| 文件 | 用途 |
| --- | --- |
| [../ARCHITECTURE.md](../ARCHITECTURE.md) | 总体架构 |
| [design-1.1.0.md](design-1.1.0.md) | 1.1.0 设计基线 |
| [hook-design.md](hook-design.md) | 钩子设计 |
| [skill-design.md](skill-design.md) | 技能设计 |
| [tool-risk-rating.md](tool-risk-rating.md) | 工具风险分级 |
| [permission-presets 相关：merge-plan-approval-trust.md](merge-plan-approval-trust.md) | 审批与信任合流 |
| [approval-channels.md](approval-channels.md) | 审批通道 |
| [assertion-dsl.md](assertion-dsl.md) | 断言 DSL |
| [business-gate-design.md](business-gate-design.md) / [business-gate-acceptance.md](business-gate-acceptance.md) | 业务门设计与验收 |
| [gate-anchor-schema.md](gate-anchor-schema.md) | 门锚 schema |
| [gate-coverage-gaps.md](gate-coverage-gaps.md) | 门覆盖缺口 |
| [gatewarden-report.md](gatewarden-report.md) | gatewarden 报告 |
| [hard-gate-precedents-v1.md](hard-gate-precedents-v1.md) | 硬门先例 |
| [false-positive-schema.md](false-positive-schema.md) | 误报判定 schema |
| [experience-consensus-schema.md](experience-consensus-schema.md) | Experience 16 列权威定义 |
| [schema-length-policy.md](schema-length-policy.md) | 字段长度策略 |
| [content-anchor-guidelines.md](content-anchor-guidelines.md) | 内容锚 |
| [tier-depth-mapping.md](tier-depth-mapping.md) | 层级×深度映射 |
| [target-posture-profile-r2b.md](target-posture-profile-r2b.md) | 目标姿态画像 |
| [asset-graph-design-r25.md](asset-graph-design-r25.md) | 资产图设计 |
| [routing-integration-points.md](routing-integration-points.md) | 路由接入点 |
| [mcp-security-design.md](mcp-security-design.md) | MCP 安全设计 |
| [osint-feed-and-mitm.md](osint-feed-and-mitm.md) | OSINT 与 MITM |
| [heasec-admission.md](heasec-admission.md) | 准入评估 |
| [PANEL-UI-SPEC.md](PANEL-UI-SPEC.md) | 面板 UI 规格 |
| [panel-10-tabs-inventory.md](panel-10-tabs-inventory.md) | 面板十页后端盘点 |

## 四、存储与引擎

| 文件 | 用途 |
| --- | --- |
| [lbd2-cutover-record.md](lbd2-cutover-record.md) | LadybugDB 切换记录与观察期基线 |
| [lbd2-readiness-checklist.md](lbd2-readiness-checklist.md) | 切换就绪清单 |
| [lbd2-midpoint.md](lbd2-midpoint.md) / [lbd2-verdict.md](lbd2-verdict.md) / [lbd2-verdict-final.md](lbd2-verdict-final.md) | 切换中评与终评 |
| [ladybug-ddl-smoke.md](ladybug-ddl-smoke.md) | DDL 冒烟 |
| [lbd1-rehearsal-report.md](lbd1-rehearsal-report.md) / [lbd1b-blockers.md](lbd1b-blockers.md) | LBD-1 演练与阻塞项（历史） |
| [t4-2-storage-decision.md](t4-2-storage-decision.md) | 存储决策（历史） |
| [r5-embedding-plan.md](r5-embedding-plan.md) / [r5-eval-report.md](r5-eval-report.md) | 嵌入方案与评测 |
| [embed-lazy-deps-eval.md](embed-lazy-deps-eval.md) | 嵌入依赖懒加载评估 |

## 五、X-Ring 与自主挖掘

| 文件 | 用途 |
| --- | --- |
| [xring-plan.md](xring-plan.md) | X-Ring 规划 |
| [xring-autonomy-audit.md](xring-autonomy-audit.md) | 自主性审计（四条已知短板） |
| [xr0-audit.md](xr0-audit.md) / [xr-wave-wrapup.md](xr-wave-wrapup.md) | 审计与收尾（历史） |
| [xrp1-smoke-record.md](xrp1-smoke-record.md) / [xrp2-smoke-hang.md](xrp2-smoke-hang.md) / [xrp3-token-investigation.md](xrp3-token-investigation.md) | 冒烟/挂起/token 调查（历史） |
| [xrp4-acceptance.md](xrp4-acceptance.md) / [xrp4-held-verdicts.md](xrp4-held-verdicts.md) | 验收与挂起判定（历史） |

## 六、批次记录（历史留痕·append-only）

> 这些文件是当时的批计划/收尾/smoke 实录，**不承载当前结论**。查当前状态回 [state.md](state.md)。

[stage6-batch-plan.md](stage6-batch-plan.md)、[stage6-finale.md](stage6-finale.md)、
[stage8-closeout.md](stage8-closeout.md)、[t3-3-plan.md](t3-3-plan.md)、[t3-3-finale.md](t3-3-finale.md)、
[t4-3-plan.md](t4-3-plan.md)、[t4-3-2-plan.md](t4-3-2-plan.md)、[t4-3-3-plan.md](t4-3-3-plan.md)、
[wrap2-dual-track.md](wrap2-dual-track.md)、[wrap4-execution-plan.md](wrap4-execution-plan.md)、
[plan-boost.md](plan-boost.md)、[clean-repo-blueprint.md](clean-repo-blueprint.md)、
[roadmap-1.2.0.md](roadmap-1.2.0.md)、[e34-debt-ledger.md](e34-debt-ledger.md)、
[mimosa-ledger.md](mimosa-ledger.md)、[decision-archive.md](decision-archive.md)、
[release-decisions.md](release-decisions.md)、[upstream-open-items.md](upstream-open-items.md)、
[wf-incident-catalog.md](wf-incident-catalog.md)、[coldread-4-briefing.md](coldread-4-briefing.md)、
[ecc-form-ledger.md](ecc-form-ledger.md)、[coverage-baseline.md](coverage-baseline.md)、
[eval-run-1.md](eval-run-1.md)、[eval-run-2-e2e.md](eval-run-2-e2e.md)、
[hyg1-bare-catch.md](hyg1-bare-catch.md)、[hyg1-swallowed-errors.md](hyg1-swallowed-errors.md)、
[hyg1-e39-bare-catch.md](hyg1-e39-bare-catch.md)、[failover-audit.md](failover-audit.md)、
[proxy-tamper-notes.md](proxy-tamper-notes.md)、[worker-token-review.md](worker-token-review.md)、
[dsh-sidebar-compat.md](dsh-sidebar-compat.md)

## 七、模板

| 路径 | 用途 |
| --- | --- |
| [report-templates/README.md](report-templates/README.md) | 报告平台样例说明 |
| [report-templates/butian.sample.json](report-templates/butian.sample.json) / [edu-src.sample.json](report-templates/edu-src.sample.json) / [vulbox.sample.json](report-templates/vulbox.sample.json) | 三平台样例 |
| [task-templates/nas-spa.md](task-templates/nas-spa.md) | 任务模板 |
