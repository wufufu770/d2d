# Failover 额度/熔断/重试审计（3.6，只审计，不改语义）

> 审计范围：`plugin/pentest-dsh/domain/failover.mjs`（全文通读）。
> `QUOTA_RE` + 备用模型语义在禁区清单内（`docs/do-not-touch.md`）——本批零改动，
> 结论只写文档。审计时点：仓库 HEAD `84276b4`（2026-11-21）。
> 验证方式：mock/单元测试既有面；端到端重试/切换行为须有 key 后实测（本批不做，
> 不调真实 LLM）。

## 一、结论先行

| 审计问 | 结论 |
|---|---|
| `QUOTA_RE` 分类是否可信 | **是，有实证锚**：11 类交替分支均带"错误/上限/套餐/429/402"上下文锚，不会误伤 worker 产出里讨论 rate limit 的研究文本；MiniMax Token Plan 耗尽文案（`已达到 Token Plan 用量上限…(2056)`）是 0908 实证补样 |
| 备用模型语义 | **用户指定、只切一次方向、不盲换**：只切 policies 里该角色用户指定的 backup；未指定 → 暂停 + 通知；backup 与当前模型相同 → 不切；无轮询、无自动发现、无跨供应商自动升级 |
| 熔断是否会空转 | **不会（设计已堵）**：quota 熔断进死亡名单 + 全局 `quotaCircuit` 熔断（全部模型死即停派）；0904 实证（两家全灭后仍派 244 worker + 800 次重试空转）是本机制的立项依据 |
| 网络抖动 vs 额度死亡是否区分 | **是**：network/crash 走同模型宽限重试（共享预算 ≤2），quota/auth 走备用切换；两类不混（`quotaHit` 不认 auth，`networkRetry` 不认 quota/auth） |
| 判定是否可被运维改写 | **是，但有护栏**：指纹表（`caps/error-fingerprints.json`）优先于内置正则，非法表整表否决回退内置；`ok` 类禁入表 |

## 二、`QUOTA_RE` 逐条审计

```js
/(usage[_ ]?limit|quota[_ ]?(exceed|exhaust|reached)|rate[_ ]?limit[_ ]?error|
  insufficient (balance|credit|quota)|billing|余额不足|额度(不足|耗尽|已用完)|用量上限|
  请升级[^.\n]{0,20}套餐|购买积分|api[_ ]?error[^.]*\b(429|402)\b|
  dsh:\s*RATE_LIMIT\b[^.\n]*\b(429|402)\b)/i
```

- 11 个交替分支，全 `/i`。其中 8 个是语义锚（usage/quota/rate_limit_error/
  insufficient/billing/余额/额度/用量上限/升级套餐/购买积分），3 个是形态锚
  （`api error … 429|402`、`dsh: RATE_LIMIT … 429|402`）。
- 误伤面控制：`请升级…套餐`限 20 字符内（`[^.\n]{0,20}`），`api error` 须带
  429/402 码；裸 `429` 不收（须 `api error`/`RATE_LIMIT` 锚）。
- 已知覆盖：MiniMax 中文耗尽文案（`用量上限`/`请升级…套餐`/`购买积分`）、
  dsh 透传形态（`dsh: RATE_LIMIT: 429: {"type":"rate_limit_error",…}`）。
- 残余：未覆盖到的供应商新文案须走指纹表增补（见 §五），不得放宽正则本身。

## 三、分类与处置全表（`classifyFailure` / `decideFailover` / `quotaCircuit`）

判定序（`classifyFailure`，逐字节锚定回归用例，不可重排）：

```
code === 0 → ok（结构分支最前，不受指纹表影响）
code == null → crash（进程异常退出；文本不可靠，分类不依赖文本）
指纹表命中 → 表内 class（表优先；空表/无命中回退内置）
QUOTA_RE → quota（熔断）
NETWORK_RE → network（宽限重试）
CANCELED_RE → canceled（d2d-paused；教学文案同串不同形由负环视排除）
SCOPE_DENIED_RE → scope_denied（红线，不重试 + 告警）
AUTH_RE → auth（认证失败；判定序在 scope_denied 之后，graphd 写门 403 的
                scope 文案先落 scope_denied，不被 auth 抢判）
其他 → other（兜底）
```

处置映射：

| 类 | 重试同模型 | 切备用 | 预算 | 进死亡名单 | 熔断记账 |
|---|---|---|---|---|---|
| quota | 否 | 是 | ≤2 次 | 是 | 是 |
| auth | 否 | 是 | ≤1 次 | 否 | 否（`quotaHit` 不认 auth） |
| network / crash | 是（`networkRetry`） | 否 | 与 quota 共享 ≤2 | 否 | 否 |
| scope_denied / canceled / other | 否 | 否 | — | 否 | 否 |

`decideFailover` 细则：

- 过门条件 = `quotaHit || authHit`（两者并列，`code===0` 短路 false）。
- 返回 `{ backup }` 仅当：backup 非空、与当前模型不同、预算未用尽
  （auth 1 次 / quota 2 次）。任一不满足 → `notify` 一次（"无可用备用…
  按你的设定不盲目轮换 — 角色挂起待命"）并返回 `null`。
- `notify` 只在"命中但无可用备用/超预算/backup===model"时调一次，不重复打扰。

`quotaCircuit`（全局熔断，纯函数）：

- 输入：死亡集合 `dead`、本次确认死亡的模型、拟降级目标、policies 全部
  primary/backup 并集。
- `canFailover` = 降级目标非空且不在死亡集；`failStop` = 不可降级 **且**
  policies 里全部模型都已死亡 → 停派（继续派发只是空转刷日志）。
- 注意：`failStop` 要求 `models.length > 0`——policies 为空时不触发停派
  （空 policies 是配置缺失问题，不由熔断背锅）。

## 四、指纹表（`parseFingerprints` / `_fpMatch`，4-1-3）

- 外置 JSON（`caps/error-fingerprints.json`，DATA_DIR/config 优先），热加载、
  免重启生效；本模块只做纯解析与注入匹配，文件 IO 留编排层。
- 表优先于内置正则；任一条目非法（pattern 编译失败 / class 出白名单 /
  缺 pattern）或版本不符 → 整表否决为 `[]`（完全回退内置正则，与无表逐字节一致）。
- class 白名单：`quota/network/scope_denied/canceled/crash/other/auth`
  （禁 `ok`——`ok` 是 `code=0` 结构信号，不得从文本判出）。
- flags 白名单：`''`/`'i'`（禁 `g`/`y` 等有状态旗标，防跨输入污染）。
- 匹配层二次兜底：未过 `parseFingerprints` 的裸数组注入时，`re` 非 RegExp 或
  class 出白名单的条目跳过（禁 `ok` 在匹配层二次兜底）。

## 五、审计发现（不改，仅登记）

1. **QUOTA_RE 与指纹表是"双事实源"**：内置正则（代码内）与外置指纹表（JSON）
   都能判定 quota；表优先。两者漂移时以表为准——运维改表即改判定，须当作
   配置变更评审（目前无表变更审计；与 X-Ring allowlist 同族缺口，见
   `docs/xring-autonomy-audit.md` §五-2）。
2. **auth 预算 1 次是拍板语义**：认证失败切备用只给 1 次（quota 给 2 次）。
   认证失败通常是 key 错/吊销，切备用大概率同样失败——1 次是"给一次机会"
   而非"重试"。不要以"提高成功率"为由放宽到 2 次（须拍板）。
3. **canceled/scope_denied 在 quota/network 之后**：这是有意的——保证
   quota/network 两个既有类的成员集与 3A 前逐字节一致。重排判定序会改变
   成员集，须同步回归锚（`failover.test.mjs`）。
4. **端到端未验证**：本批只做静态审计 + 既有 mock 单测面（`failover.test.mjs` /
   `failover-auth.test.mjs` / `failover-bisect.test.mjs` / `fingerprints.test.mjs`）。
   真实重试/切换行为（429 后切 backup、全部死后停派）须有 key 后按 runbook
   实测——用户已决定本批不提供真实 key、不做 live 测试，故该项挂起。
