# DSH Mind Suite — M1+M2 统一实施计划

- 依据：`docs/M1M2/00-gap-analysis.md`、`01-architecture-contracts.md`、参考源码索引。
- 原则：一个总工程、一套架构与验收；内部按依赖拆检查点，不设置 M1/M2 独立验收，不提前宣布完成。
- 本轮只提交差距表/契约/计划（指南第一步）；实现代码在后续检查点按依赖顺序提交。

## 1. 关键前置（影响实现边界）

| 项 | 现状 | 需要的落点 |
|---|---|---|
| 单一 Memory 权威底座 | 当前 suite 是独立 v2 journal 原型；正式插件仍是旧 `mind/seas` | 确定“在正式 `dsh-mind-sea` 数据模型上升级”的统一实现路径；旧数据只读迁移到唯一权威存储，不能长期保留两套写入源 |
| D-07 宿主身份 | 当前只有 owner 0600 配置 + CLI；工具/Android 没有宿主签名 Principal | 宿主签发 Ed25519 Principal；插件验签；Android/Node 共用验证器；需要宿主侧/Android 侧接口 |
| Android 原生端 | Kotlin 源在独立 DSHAPP 仓库，当前两个仓库无原生代码 | 明确 Android 交付仓库/模块与宿主身份注入点；真机测试要求 |
| 向量检索 | 无嵌入模型/依赖 | 选择本地可用 EmbeddingProvider（或明确本地降级/离线测试）；评估许可证、体积、成本 |
| 真实迁移核对 | 仅合成测试 | 确认 T0-B 隔离备份副本可用于迁移对账；绝不动真实运行数据 |

在这些落点明确前，不继续在平行原型上堆模块；否则会固化多权威存储/伪认证/Android 空壳。

## 2. 内部依赖顺序（同一总工程）

1. **统一身份与权限层**：Principal 验签、角色/入口/主体三级权限、错误码、统一锁/原子写入基础；检索/Bridge/Memory 共用。
2. **统一 Memory 权威存储与旧数据迁移**：在原始 `mind/seas` 模型上升级；全量迁移 graph/diary/raw/roles/profiles/bindings/heart/索引到隔离区与审核；旧工具兼容壳；备份/增量/回滚。
3. **Retrieval + Consolidation**：关键词/图/向量多路召回、权限前置、回退；非破坏摘要/巩固/后台任务/原文回链；与 Core 模型预算统一。
4. **Core 与七大模块**：Persona、Emotion（FatFish 七维权威）、Relationship、Reasoning、Behavior、Expression；一次事件一次 AnalysisArtifact 复用；模块真实接线。
5. **Android Bridge 原生与宿主接线**：Kotlin 可靠队列、Principal 校验、bubble 三文件并存、生命周期装配、真机恢复测试。
6. **系统级验收**：全量迁移对账、跨入口越权、宿主伪造、冲突/回滚、三路检索、摘要追溯、Android 双向/崩溃恢复、并发/幂等/备份恢复、旧插件兼容。
7. **最终报告与回迁评审**：M1+M2 唯一最终报告；审查通过后才讨论同步 `dsh-mind-sea`，不安装、不替换用户插件。

每个检查点必须保持统一契约；不得把某一阶段当作独立产品验收。

## 3. 拟修改/新增文件清单（目标）

以下为规划清单，实际文件名可在保持契约前提下调整；不得在正式仓库实现。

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
- 在明确后的 Android 仓库/模块中新增 Kotlin 队列/ACL/Principal 验证/生命周期装配；本仓库仅放协议与 Node 侧参考实现，不宣称 Kotlin 完成。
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

- 本轮仅产生差距表、架构契约和实施计划；未写实现代码，未执行参考项目源码逐文件核对（下一步只读与缺口直接相关的文件并记录 commit/许可证）。
- 未修改正式安装插件、正式仓库或真实数据。
- 未执行 Android 构建/真机、M3 风格真实数据迁移、独立审查方复跑。
- 第三方许可证：当前未复制参考代码；后续复制/改写必须补 `THIRD_PARTY_NOTICES.md`；HCEM 无 LICENSE，仅借鉴思想。
