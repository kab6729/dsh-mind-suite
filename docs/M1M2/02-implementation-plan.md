# DSH Mind Suite — M1+M2 统一实施计划

- 依据：`docs/M1M2/00-gap-analysis.md`、`01-architecture-contracts.md`、参考源码索引。
- 原则：一个总工程、一套架构与验收；内部按依赖拆检查点，不设置 M1/M2 独立验收，不提前宣布完成。
- 本轮提交差距表/契约/计划修订（无大规模实现代码）；正式实现将在 `dsh-mind-sea` 的 `m1` 分支按依赖顺序推进，本仓库保存快照/差异/报告。

## 1. 前置状态：决策 / 技术验证 / 用户选择

### 已确定的架构决策

- 正式开发仓库：`kab6729/dsh-mind-sea`；从 main `748aff5cced7e0d0593c572a2d7e40d904d2207f` 建立 `m1` 分支作为正式开发基线。
- `kab6729/dsh-mind-suite`：仅审查、测试、阶段快照、diff、测试报告与审查记录；不长期独立开发另一套记忆系统。
- Memory 单一权威：停止把独立 `mind/v2/journal` 当长期权威存储；必须基于原 Mind Sea 数据模型统一升级。
- D-07：宿主签发 Ed25519 Principal；插件仅公钥验签；失败 fail-closed；插件不自签。
- Android：使用 `pht88888888/DSHAPP`（核对提交 `d72735e`）；优先插件化/现有宿主扩展，APK 原生修改非默认，禁止擅自要求卸载重装。
- 向量：先建立可插拔 `EmbeddingProvider` 契约，保留本地/外部适配；当前不锁定模型。

### 仍需技术验证（不是用户未决定）

| 项 | 需验证内容 |
|---|---|
| 宿主 Principal 签发/注入 | 当前 `ToolExecutionInput` 无 principal 字段；DSHAPP 未发现通用签发服务。需在宿主侧（DSH 工具分发层/DSHAPP 引擎桥接或插件扩展点）新增签名器与注入接口，并验证跨进程/Android 可达性 |
| 密钥保护与生命周期 | Android Keystore/硬件 Ed25519 可行性；私钥生成/导入/销毁；公钥注册表分发；nonce 防重放持久化；密钥轮换/吊销；Node/Android 共用验证向量 |
| Android 插件化接入点 | 现有 profile bundle、`EngineManager` 命令信箱、`feature/bubble`、`bridge/transport` 中可复用的扩展点；新可靠队列原生端落点；优先避免 APK 改动 |
| EmbeddingProvider 评估 | 中英文效果、体积、RAM、Android 可行性、许可证、成本、速度、离线降级；结果决定默认 provider |
| 原 Mind Sea 权威存储升级 | 旧模型适配、权威存储布局、journal 只作迁移/派生或废弃的边界、锁/原子/崩溃恢复改造 |
| 隔离迁移副本 | T0-B 备份副本用于隔离核对；需验证副本完整性和可用范围，绝不触碰真实运行数据 |
| 跨平台锁存活检测 | `/proc` 不可用平台替代方案、锁持有者验证与测试 |

### 仍需用户选择（产品策略）

- `docs/M1/M1-decision-register.md` 尚未确认的 D-01（character_id）、D-03（旧数据放行归属）、D-04（entry_id 命名）、D-08–D-16（预算、自动共享、删除语义、保留期、检索产品策略等），以及 P1/P5 等未定案项。不得把这些与技术验证项混写。

## 2. 内部依赖顺序（同一总工程）

- 正式实现以 `dsh-mind-sea` 的 `m1` 分支为准；`dsh-mind-suite` 仅同步对应提交快照与审查证据，不再把本仓库的服务原型当作新的权威实现。

1. **统一身份与权限层**：先验证真实宿主能够签发并向插件/Android 注入 Principal（不写插件内部自签模拟实现）；随后落地 Principal 验签（含规范化/有效期/nonce）、角色/入口/主体三级权限、错误码、统一锁/原子写入基础；检索/Bridge/Memory 共用。
2. **统一 Memory 权威存储与旧数据迁移**：在原始 `mind/seas` 模型上升级；全量迁移 graph/diary/raw/roles/profiles/bindings/heart/索引到隔离区与审核；旧工具兼容壳；备份/增量/回滚。
3. **Retrieval + Consolidation**：关键词/图/向量多路召回、权限前置、回退；非破坏摘要/巩固/后台任务/原文回链；与 Core 模型预算统一。
4. **Core 与七大模块**：Persona、Emotion（FatFish 七维权威）、Relationship、Reasoning、Behavior、Expression；一次事件一次 AnalysisArtifact 复用；模块真实接线。
5. **Android Bridge 原生与宿主接线**：Kotlin 可靠队列、Principal 校验、bubble 三文件并存、生命周期装配、真机恢复测试。
6. **系统级验收**：全量迁移对账、跨入口越权、宿主伪造、冲突/回滚、三路检索、摘要追溯、Android 双向/崩溃恢复、并发/幂等/备份恢复、旧插件兼容。
7. **最终报告与合并评估**：M1+M2 唯一最终报告；整体验收通过后，评估将 `dsh-mind-sea` 的 `m1` 分支合并至正式发布分支；`dsh-mind-suite` 继续承担审查、测试与快照职责；不安装、不替换用户插件。

每个检查点必须保持统一契约；不得把某一阶段当作独立产品验收。

## 3. 拟修改/新增文件清单（目标）

以下为规划清单，实际文件名可在保持契约前提下调整。正式代码目标位于 `dsh-mind-sea` 的 `m1` 分支（基于原 Mind Sea 数据模型统一升级）；本审查仓库只接收快照/差异/测试报告，不把原型当作已更新正式插件。

### 核心与契约
- `docs/M1M2/00-gap-analysis.md`（本文件相关）
- `docs/M1M2/01-architecture-contracts.md`
- `docs/M1M2/02-implementation-plan.md`
- `docs/M1M2/03-security-principal.md`（D-07 详细协议/验签/错误码）
- `docs/M1M2/04-module-contracts.md`（七模块 API 与事件）
- `docs/M1M2/05-acceptance-matrix.md`（12 项最终验收映射）
- `THIRD_PARTY_NOTICES.md`

### 代码（`lib/`）
- `lib/core/`：`event-bus.js`、`analysis.js`、`router.js`、`cost.js`、`registry.js`
- `lib/auth/`：`principal.js`（Ed25519 验签）、`authorize.js`（角色/入口/主体/操作）、`errors.js`
- `lib/storage/`：`authority.js`（单一 Memory 权威存储适配）、`journal.js`、`lock.js`、`atomic.js`、`recovery.js`
- `lib/service.js`：保留既有 MemoryService API，接入统一 auth/storage/错误规范
- `lib/index.js`：工具层接入 Principal；保留兼容工具；按权限暴露
- `lib/chatlog.js`、`lib/bridge-queue.js`：接入统一错误/锁/权限
- `lib/migration/`：`scanner.js`、`legacy.js`、`plan.js`、`verify.js`、`rollback.js`
- `lib/retrieval/`：`index.js`、`keyword.js`、`graph.js`、`vector.js`（可插拔 provider + 损坏回退）
- `lib/consolidation/`：`dedupe.js`、`summarize.js`、`dream.js`、`background.js`
- `lib/modules/`：`persona.js`、`emotion.js`、`relationship.js`、`reasoning.js`、`behavior.js`、`expression.js`
- `lib/security/`：权限矩阵、敏感上下文过滤、历史访问控制
- Telegram/外围接口（若本次范围）：`lib/learning/`、`lib/peripherals/`

### Android
- 在 `pht88888888/DSHAPP`（`d72735e` 基线）中优先通过插件化/现有宿主扩展接口接入：身份签发、可靠事件队列、bubble 三文件并存与生命周期；APK 原生修改非默认，需先验证宿主扩展能力。本仓库仅放协议/Node 参考与测试，不宣称 Kotlin 完成。
- `docs/Android-Bridge-Protocol.md`（若沿用现有 `docs/M1/event-spec.md`，补齐 Principal/宿主装配）。

### 测试
- `test/memory.test.mjs`、`test/bridge.test.mjs`、`test/chatlog.test.mjs`（保留）
- `test/auth.test.mjs`（Principal 伪造/角色入口主体/权限撤销/重放）
- `test/migration.test.mjs`（全量/增量/幂等/失败恢复/rollback/隔离副本）
- `test/retrieval.test.mjs`（keyword/graph/vector 联合、索引损坏回退、权限过滤）
- `test/consolidation.test.mjs`（摘要原文回链、冲突保护、dryRun、revision/rollback）
- `test/core-modules.test.mjs`（七模块一次分析复用/闭环/拒绝分类）
- `test/android-protocol.test.mjs`（Node 侧协议；Kotlin 侧另配真机/单测）
- `test/acceptance-matrix.test.mjs`（12 项最终验收系统测试）

## 4. 验收映射（目标）

| 最终验收项 | 目标测试/证据 |
|---|---|
| 原始数据全量迁移与逐项核对 | 隔离副本迁移报告：节点/边/日记/原文/roles/profiles/bindings/heart 数量+哈希+引用对账 |
| 旧工具调用兼容 | 旧 `mind_*` 参数/返回/使用 `mind_find/mind_read` ref 的契约测试；破坏性 consolidate 隔离 |
| 入口隔离/越权 | 多入口读写/共享/历史/导出/检索/向量/Android 事件越权矩阵 |
| 宿主身份伪造 | 无签名/错签名/错 aud/过期/换 entryId/重放 token 逐项拒绝 |
| 冲突/修订/回滚 | mark_unknown、prefer_a/b、keep_both、revision 历史、rollback |
| 三路检索联合 | keyword/graph/vector 融合、权限、来源/可信度/时间保留、索引故障回退 |
| 摘要与原文追溯 | summaryOf/sourceRecordIds 链接、冲突不自动合并、原记录保留 |
| Android 双向通信 | Kotlin+Node 队列/ACK/重试/去重/状态快照分离、生命周期 |
| 重复/ACK 丢失/崩溃重启 | Bridge 故障注入与恢复；Memory 崩溃恢复 |
| 并发/幂等 | 多进程写锁/同键/权限撤销重放/版本冲突 |
| 完整备份/增量回滚 | backup/verify/rollback/seq 水位/删除撤回重放 |
| 旧插件与新版本兼容 | 只读旧数据、旧工具兼容、未改写原数据、切换前备份/回滚演练 |

## 5. 尚未执行/风险

- 本轮仅修订差距表、架构契约和实施计划；未写实现代码，未执行参考项目源码逐文件核对（下一步只读与缺口直接相关的文件并记录 commit/许可证）。
- 未修改正式安装插件、`dsh-mind-sea` 的 main 分支或真实数据。
- 未执行 Android 构建/真机、真实数据迁移、独立审查方复跑。
- 宿主 Principal 签发/注入接口尚未存在于当前 DSH/DSHAPP 源码；本轮文档不把它写成已完成或已可用。
- 第三方许可证：当前未复制参考代码；后续复制/改写必须补 `THIRD_PARTY_NOTICES.md`；HCEM 无 LICENSE，仅借鉴思想。
