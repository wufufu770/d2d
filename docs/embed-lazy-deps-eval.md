# 依赖懒装评估（5.3）：`@huggingface/transformers` + `onnxruntime-node`

> 任务：d2d 改进方案第五阶段 5.3。先写评估结论进文档；**本批只留实施提案，不做代码改动**。
> 基线：HEAD `84276b4`，评估时点 2026-11-21。方法：只读代码 + 磁盘实测（`du`、包元数据、
> 安装脚本），未跑 `npm ci` 全量重装（任务禁令；`/tmp` 只有 512M），未改
> `plugin/pentest-dsh/package.json` 的 `version`，未 regen `manifest.sha256`。
> 相关前情：R5 实施批（`docs/r5-embedding-plan.md`、`docs/r5-eval-report.md`）——
> 模型下载双源全败，`on-without-model = off` 逐字节同分；本机至今无模型文件，
> 嵌入通道当前贡献为零（见 §二）。

## 一、结论先行

| 问题 | 结论 |
|---|---|
| 每次安装都必需吗？ | **否。** 缺省态（`P2P_EMBED` 未设 `on`，且无模型文件）下两者零作用：无静态 import，动态 import 只在 `on` + 模型在位时发生；off 态检索与无依赖逐字节等价（测试锁定）。只有"启用嵌入"时才必需。 |
| 能否懒装/可选依赖？ | **能，分两档。** ① 删冗余直接依赖 `onnxruntime-node`（仓内零直接引用，见 §三）→ 立省约 566M，零代码改动。② `@huggingface/transformers` 移入 `optionalDependencies` + `install.sh` 缺省 `--omit=optional` 并给按需安装命令 → 缺省安装再省约 700M，且安装失败不再拖垮整次 `npm ci`。两者都须 lockfile 重生成 + manifest regen + 全量 `npm ci` 验证——本批禁令覆盖，故只留提案（§六）。 |
| 失败时能否降级而不是整个 `npm ci` 失败？ | **安装期：能**（`optionalDependencies` 语义 = 单包安装失败只告警、不失败整次安装；但它不省体积/时间，须配 `--omit=optional`）。**运行期：已降级**（`embed.mjs` 的动态 import 在 try/catch 内，包缺失 → `null` → L3 恒 0，主链不炸）——但"包缺失"这一分支**零测试覆盖**（§五），实施前须先补 seam + 测试。 |
| 本批做不做改动？ | **不做。** 理由：① 任何 `package.json` 改动都须 lockfile 重生成 + manifest regen（本批禁 regen）；② 无法在本批约束内端到端验证（禁全量 `npm ci`）；③ `package.json` version 不动（任务禁令）与版本步进纪律冲突。提案见 §六，归 parent 排批。 |

## 二、体积实测（本机 `plugin/pentest-dsh/node_modules`，合计 1.4G）

| 项 | 实测体积 | 说明 |
|---|---|---|
| `onnxruntime-node` 1.31.1（顶层直接依赖） | 566M | 几乎全在 `bin/napi-v6/`：linux 343M（x64 318M）+ win32 137M + darwin 87M——**三平台全打包，Linux 安装里约 224M 是别平台死重** |
| `@huggingface/transformers` 4.3.2 | 563M | 其中嵌套 `node_modules/onnxruntime-node` 1.30.0 占 548M（linux/x64 305M）；包自身代码仅约 15M（`dist` 7.2M + `src` 2.7M 等） |
| `onnxruntime-web` 1.31.0-dev（transformers 的依赖） | 141M | 浏览器构建用；Node 运行时走 `onnxruntime-node`，此包未被加载，但 npm 照装 |
| **嵌入相关合计** | **约 1.27G（≈ node_modules 的 90%）** | 其余依赖合计仅约 130M |
| 其中 linux/x64 真正用到的部分 | 约 318M + 305M（两份的 linux/x64）+ 自身代码 | 即使只留一份，仍有约 300M 级 native 负载 + 141M 未用的 web 包 |

关键结构问题（不是单纯"包大"）：
1. **同一包两份**：直接依赖 `onnxruntime-node@1.31.1`（566M）与 transformers
   自带的 `onnxruntime-node@1.30.0`（嵌套，548M）版本错位，npm 无法去重。
   仓内**零处直接引用 `onnxruntime-node`**（全仓 grep：静态/动态 import 均为零，
   唯一消费方是 transformers 内部）——直接依赖是冗余的。
2. **三平台死重**：每份 `bin/napi-v6/` 含 linux/win32/darwin 三份二进制；
   npm 对普通依赖无按平台裁剪机制。
3. **CUDA 附加下载**：linux/x64 缺省 postinstall 清单含 `cuda12`
   （`onnxruntime-node/script/install-metadata.js`：`'linux/x64': ['cuda12']`；
   `script/install.js`：无 flag 时按平台查表安装）。本机两份的
   `bin/napi-v6/linux/x64/` 内均已有 `libonnxruntime_providers_cuda.so` /
   `libonnxruntime_providers_shared.so` / `libonnxruntime_providers_tensorrt.so`
   ——说明既往安装时 postinstall 已从 NuGet 下载过。CPU-only 使用不需要它们，
   但缺省 `npm ci`（不带 `--ignore-scripts`）每次都会跑这段下载逻辑。
4. **install.sh 现状**：`install.sh:95-96` 为 `npm ci --omit=dev`（无
   `--ignore-scripts`，失败回退 `npm install`）；`:17-19` 已有 `/tmp <2G` 时
   改道 `TMPDIR=$HOME/.d2d-data/tmp` 的处理（plan 1.2 部分落地）。
   即：当前安装既下载 1.27G，又在 postinstall 阶段额外访问 NuGet，
   任一环节失败都可能拖垮整次安装（回退 `npm install` 还会掩盖 lockfile 不一致）。

## 三、运行时引用图谱（为什么缺省态零作用）

- 静态 import：全仓（除 `node_modules`）**零处**静态 import
  `@huggingface/transformers` 或 `onnxruntime-node`。
- 唯一动态 import：`plugin/pentest-dsh/domain/embed.mjs` `getEmbedder()` 内
  `await import('@huggingface/transformers')`，且有三重前置门：
  ① `P2P_EMBED=on`（`embedEnabled()`，缺省 off）；② 模型文件在位
  （`model.onnx` + `tokenizer.json`，缺省 `DATA_DIR/models/bge-small-zh-v1.5/`，
  本机不存在——R5 评估报告：模型下载双源全败）；③ 整个加载在 try/catch 内，
  任何失败 → `null` + 一次性告警（`warnOnce`），调用方 `embedText` 返 `null`，
  检索 L3 恒 0。
- 调用链：`domain/knowledge-retrieval.mjs` 静态 import 的只是 `embed.mjs` 的
  纯函数（`cosineSim`/`mergeChannelsScore`/`embedEnabled`，零模型依赖）；
  `retrieveKnowledgeWithEmbed` 在 `embedEnabled()` 为假时直接回落同步原函数，
  off 态逐字节等价由测试锁定（见 §五）。`scripts/brain/embed-backfill.mjs:24`
  对 `embed.mjs` 也是动态 import；`embed-model-fetch.mjs` 只负责下载模型文件，
  不 import 推理包。
- 结论：**依赖的"必需性"是条件必需**——仅当算子同时满足"开开关 + 模型在位"
  才必需；其余一切形态（缺省安装、CI、off 态运行、模型缺失）都不需要这两个包
  出现在磁盘上。

## 四、安装期失败模式（为什么现在会"整个 npm ci 失败"）

| 失败点 | 机制 | 现状是否规避 |
|---|---|---|
| `/tmp` 写爆 | onnxruntime 大包解压占 `/tmp`（plan 1.2 的直接原因） | 部分规避：`install.sh:17` 已有 `<2G` 改道 `TMPDIR` |
| npm registry 下载失败/超时 | 1.27G tarball 拉取 | 未规避（硬依赖，失败即 `npm ci` 非零退出；回退 `npm install` 非 lockfile 确定性安装） |
| postinstall NuGet 下载失败 | linux/x64 缺省装 CUDA EP（§二-3），须访问 NuGet | 未规避（无 `--ignore-scripts`，无 `ONNXRUNTIME_NODE_INSTALL=skip`） |
| 磁盘不足 | 1.4G 落盘 + 解压峰值 | 未显式预检落盘空间（只有 `/tmp` 改道） |

R5 实证补充：`--ignore-scripts` 下 native 内嵌可用（CPU 推理不依赖 postinstall
产物），即 postinstall 对 CPU-only 运行不是必需的；但 `--ignore-scripts` 是
全包生效的粗开关，改动前须确认无其他依赖靠 install 脚本（见 §六验证清单）。

## 五、测试覆盖缺口（实施前必须先补）

- 已覆盖（`plugin/pentest-dsh/test/embed.test.mjs`）：纯函数、开关三态、
  off 态逐字节等价、on 态 + 模型缺失 → 降级输出 = off 态、真模型在位时 384 维冒烟
  （模型缺则 skip，CI 零模型下载）。
- **未覆盖：包本身缺失**。模型缺失测试在动态 import 之前就短路（先查模型文件），
  所以 `await import('@huggingface/transformers')` 抛 `ERR_MODULE_NOT_FOUND`
  的分支从未被执行过。把包移入 `optionalDependencies` 或删掉后，首次启用嵌入的
  用户走的正是这条分支——须先有测试。
- 补测试的最小改动（提案，不在本批实施）：给 `getEmbedder` 一个注入 seam，
  如 `getEmbedder({ importer = (s) => import(s) } = {})`，缺省行为逐字节不变；
  测试传抛错的 importer，断言 `embedText` 返 `null` 且 `retrieveKnowledgeWithEmbed`
  输出 = off 态。另补一条"开关 on + 模型在位 + importer 抛错"的同款断言。
  注意：seam 须是默认值 = 真实动态 import，不引入新的 env 开关（避免测试专用
  后门进生产）。

## 六、实施提案（分步，归 parent 排批；本批不动代码）

### 推荐顺序
1. **A 步（先行，零代码改动，立省 566M）**：删直接依赖 `onnxruntime-node@1.31.1`
   （`package.json` `dependencies` 去一行；仓内零直接引用，见 §三）。
   效果：只剩 transformers 嵌套的 1.30.0 一份（548M）；transformers 内部解析走
   自身 `node_modules`，运行时行为不变。备选：改为 `1.30.0` 与 transformers
   对齐，由 npm 提升去重为一份——与删除等价省量，但保留一条无引用的显式依赖，
   不推荐。
2. **B 步（再做，省约 700M + 安装失败降级）**：`@huggingface/transformers`
   移入 `optionalDependencies`；`install.sh:95` 的 `npm ci` 缺省加
   `--omit=optional`，并在嵌入启用文档（`docs/r5-embedding-plan.md` 或 README）
   给一条按需安装命令（如 `npm install --no-save` 形态或独立的
   `scripts/brain/embed-enable.mjs`，二选一由实施批定）。
   注意：只移 `optionalDependencies` 不加 `--omit=optional` 的话，缺省 `npm ci`
   仍会下载它（仅失败时不致命）——两步须同批落地，否则省量不兑现。
3. **C 步（可选，堵 NuGet 依赖）**：对剩下的一份 `onnxruntime-node`，在
   `install.sh` 的 npm 调用处评估 `ONNXRUNTIME_NODE_INSTALL=skip`（只跳 CUDA
   下载，比 `--ignore-scripts` 精确）或 `--ignore-scripts`（粗开关，须先确认
   其他依赖无 install 脚本依赖）。CPU-only 运行不需要 CUDA EP。
4. **D 步（测试先行）**：按 §五补 importer seam + 包缺失降级测试；mocha
   `embed.test.mjs` 全绿为门禁。

### 验收标准（实施批）
- 缺省安装：`npm ci --omit=dev --omit=optional` 全绿；`node_modules` 嵌入相关
  体积 ≤ 50M（残留仅 lockfile 记录）；`mocha test/embed.test.mjs` 全绿
  （off 态 + 模型缺失 + 包缺失三路降级）；`pytest`/`panel` 基线不降。
- 启用安装：按需安装命令后，`P2P_EMBED=on` + 模型在位时真推理 384 维冒烟通过
  （`embed.test.mjs` 的 skip 用例转实跑）；off 态仍逐字节等价。
- 安装失败降级：模拟 registry 不可达时，缺省 `npm ci` 仍成功（optional 包
  只告警）；`install.sh` 的 `npm install` 回退不掩盖 lockfile 不一致
  （回退语义由实施批复核，见 §七）。
- 文档：`package.json` / lockfile / `manifest.sha256` 同批 regen 并
  `sha256sum -c` 自校验；`docs/r5-embedding-plan.md` 与本评估结论同步。

### 明确不做的替代方案
- **不建议 `pnpm` 化或删 `onnxruntime-web`**：前者是包管理器迁移，超出本项范围；
  后者是 transformers 的硬依赖，删不掉（除非 patch-package，不值得）。
- **不建议继续硬依赖 + 只加磁盘预检**：预检治标（装得下但仍 1.27G + NuGet
  依赖），与"懒装"目标不符；预检本身是 plan 1.2 的事，不归本项。

## 七、相邻观察（不归本项，记一笔）
- `install.sh:95-96` 的 `npm ci` 失败回退 `npm install`：回退后安装不再以
  lockfile 为准，失败原因被掩盖；建议实施批复核回退语义（失败时先打日志再回退，
  或去掉回退改明确报错）。
- 模型文件至今未下载成功（R5 评估报告 §五）：在模型窗口打开之前，嵌入通道的
  1.27G 依赖在任何机器上都是纯成本、零收益——这是 B 步优先级的直接依据。
- `onnxruntime-node` 1.31.1 与 1.30.0 的版本错位若由 Dependabot 之类自动升级
  引入，建议实施批在 lockfile 里留一行注记（为什么顶层不再直接依赖它），
  防后人"补回直接依赖"。
