# dsh-better-sidebar ↔ dsh 版本对应表（T2-2b-0）

`dsh-better-sidebar`（裸包名，无 scope）与 dsh 宿主 CLI（`@deepseek-ai/dsh`）是两条独立的版本序列，版本必须按行成对，不得单边升级：

| DSH 版本 | sidebar 版本 | 备注 |
| --- | --- | --- |
| 0.1.1-rc.2（0.1.x 基线） | 0.17.1 | 已退役基线 |
| 0.1.5-rc.1 ~ 0.1.6-alpha.2 | 0.19.1 | 升级时同步 |
| 0.1.7-rc.1 ~ 0.1.7-rc.2 | 0.22.1 | 升级时同步 |
| 0.2.0-rc.1 ~ 0.2.1-rc.5 | 0.24.1 | 已退役基线（0.2.1 系） |
| 0.2.2-rc.1 | 0.31.1 | 已退役基线（0.2.2 系，2026-11-13 重锁对齐） |
| 0.3.0-rc.4（当前 pin） | 0.35.1 | 当前基线（SEC-1 供应链升级对齐，2026-12-21） |

规则：升级 DSH 时必须同步升级 sidebar 且成对验证（install.sh 注释引用本文档）。

> 来源=dsh-better-sidebar release notes（npm dist-tags 实查 0.17.1/0.19.1/0.22.1/0.24.1 吻合，2026-09-29；0.31.1 peers 实查钉 dsh ^0.2.2-rc.1 + cordis ^4.0.5，2026-11-13；0.35.1 peers 实查钉 dsh ^0.3.0-rc.1 + cordis ^4.2.0 + schemastery >=3.20.0，2026-12-21）。

校验入口：`node scripts/ops/verify-dsh-version.mjs` 检查④按本表内置同源区间表（`SIDEBAR_COMPAT_TABLE`）做 sidebar 成对性校验，跨区间 WARN（`--strict` 计失败）。
