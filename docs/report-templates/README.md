# 报告模板三格式（补天 / 漏洞盒子 / 教育 SRC）——字段映射与脱敏样例

源结构为 `plugin/pentest-dsh/report.mjs` 的 src-JSON 四件套：
`{vuln_type, title, severity, rank, description, reproduce, assets, cvss}`。
样例数据为已脱敏的已验证条目（engagement ID 形式化、用户路径泛化）。

出口脱敏链：`report.mjs` 对 markdown 整体 `redactText` + src-JSON 逐字段 `redactText`，本样例同口径。

## 字段映射表（src-JSON → 三平台）

| src-JSON | 补天（butian） | 漏洞盒子（vulbox） | 教育 SRC（edu-src） | 脱敏处置 |
|---|---|---|---|---|
| title | 漏洞名称 | vul_title | title | 保留 |
| vuln_type | 漏洞类型 | vul_type | type | 保留（category 常量） |
| severity + rank | 危害等级（HIGH/MEDIUM/…） | level（同枚举） | severity | 保留 |
| description | 漏洞详情 | description | desc | 剥离级字段过 redactText |
| reproduce | 复现步骤 | reproduce | steps | 同上 |
| assets | 网站（资产） | asset | asset | 保留（授权靶场声明形态） |
| cvss | 评分（可空） | cvss | —（省略） | 保留 |
| （无源字段） | — | — | fix（加固建议） | 教育 SRC 特有 |

## 通用脱敏纪律（三平台一致）

1. 资产字段只写授权面声明，不写真实第三方目标。
2. engagement ID / 操作者身份 / 本机用户路径不入任何字段。
3. 平台提交时凭据/会话证据一律经 redactText 脱敏后才可粘贴。

## 样例文件

- `butian.sample.json` / `vulbox.sample.json` / `edu-src.sample.json`
