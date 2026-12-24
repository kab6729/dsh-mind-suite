# DSH Mind Suite — M1+M2 统一实施计划

- 依据：`docs/M1M2/00-gap-analysis.md`、`01-architecture-contracts.md`、参考源码索引。
- 原则：一个总工程、一套架构与验收；内部按依赖拆检查点，不设置 M1/M2 独立验收，不提前宣布完成。
- 本轮提交差距表/契约/计划修订（无实现代码）；正式实现将在 `dsh-mind-sea` 的 `m1` 分支按依赖顺序推进，本仓库保存快照/差异/报告。
- 2026-12-24 修订：D-07 Production 宿主签发/可信注入转为 External Dependency / Deferred Integration Gate；主体模块继续按统一工程推进，新增运行模式与统一授权接口检查点。

## 1. 前置状态：决策 / 技术验证 / 用户选择

### 已确定的架构决策

- 正式开发仓库：`kab6729/dsh-mind-sea`；从 main `748aff5cced7e0d0593c572a2d7e40d904d2207f` 建立 `m1` 分支作为正式开发基线。
- `kab6729/dsh-mind-suite`：仅审查、测试、阶段快照、diff、测试报告与审查记录；不长期独立开发另一套记忆系统。
- Memory 单一权威：停止把独立 `mind/v2/journal` 当长期权威存储；必须基于原 Mind Sea 数据模型统一升级。
- D-07：Principal v1、插件侧公钥验签、权限检查和 fail-closed 保留；Production 宿主签发/可信注入为 **External Dependency / Deferred Integration Gate**，不阻塞主体模块；不能用插件自签、Hook、preload 或文件信箱冒充。
- 运行模式：Test / Development / Production 使用不同认证来源、密钥、issuer/audience 和环境标识；Production 不自动降级。
- 统一授权：所有模块只通过统一 `AuthContext`/`Authorizer` 做权限判断；不接受模型参数或调用方自报 `source/entryId/characterId/actorId`。
- Android：使用 `pht88888888/DSHAPP`（核对提交 `d72735e`）；通信职责为事件传输/队列/ACK/重试/去重/死信/恢复；command mailbox 不作为身份认证通道；APK 原生修改非默认，禁止擅自要求卸载重装。
- 向量：先建立可插拔 `EmbeddingProvider` 契约，保留本地/外部适配；当前不锁定模型。

### 仍需技术验证（不是用户未决定）

| 项 | 需验证内容 |
|---|---|
| D-07 Production 宿主签发/注入 | **外部依赖/延期门禁**：当前 `ToolExecutionInput` 无 principal，DSHAPP 无通用签发服务，普通 Hook/preload/文件信箱/插件自签均不满足；后续需宿主可信执行身份绑定、受保护签名器和可信注入边界；不阻塞主体模块，不冒充已完成 |
| 密钥保护与生命周期（D-07 外部依赖） | Android Keystore/硬件 Ed25519 可行性；私钥生成/导入/销毁；公钥注册表分发；nonce 防重放持久化；密钥轮换/吊销；Node/Android 共用验证向量 |
| Android 通信接入点 | 现有 profile bundle、`EngineManager` 命令信箱、`feature/bubble`、`bridge/transport` 中可复用的传输/队列扩展点；新可靠队列原生端落点；优先避免 APK 改动；文件信箱只作通信研究，不作身份认证 |
| EmbeddingProvider 评估 | 中英文效果、体积、RAM、Android 可行性、许可证、成本、速度、离线降级；结果决定默认 provider |
| 原 Mind Sea 权威存储升级 | 旧模型适配、权威存储布局、journal 只作迁移/派生或废弃的边界、锁/原子/崩溃恢复改造 |
| 隔离迁移副本 | T0-B 备份副本用于隔离核对；需验证副本完整性和可用范围，绝不触碰真实运行数据 |
| 跨平台锁存活检测 | `/proc` 不可用平台替代方案、锁持有者验证与测试 |

### 仍需用户选择（产品策略）

- `docs/M1/M1-decision-register.md` 尚未确认的 D-01（character_id）、D-03（旧数据放行归属）、D-04（entry_id 命名）、D-08–D-16（预算、自动共享、删除语义、保留期、检索产品策略等），以及 P1/P5 等未定案项。不得把这些与技术验证项混写。

## 2. 内部依赖顺序（同一总工程）

- 正式实现以 `dsh-mind-sea` 的 `m1` 分支为准；`dsh-mind-suite` 仅同步对应提交快照与审查证据，不再把本仓库的服务原型当作新的权威实现。
- 内部检查点按依赖排列，**不是** M1/M2 两个独立产品，也不是独立产品验收；所有检查点共享同一架构、同一授权、同一 Memory 权威和同一最终验收。

1. **统一授权抽象、运行模式和安全边界**：定义 `AuthContext`/`Authorizer`、Test/Development/Production 隔离、认证来源适配、统一错误码、锁/原子写入基础；所有模块/API 从一开始接入。现有 Principal v1 验签底座保留，Production 宿主签发作为外部依赖挂接。
2. **Memory 数据模型与迁移底座**：基于原始 `mind/seas` 模型统一升级唯一权威存储；全量迁移 graph/diary/raw/roles/profiles/bindings/heart/索引到隔离区与审核；旧工具兼容壳、备份/增量/回滚。
3. **记忆检索、冲突处理、版本和原文追溯**：关键词/图/向量多路召回、权限前置与回退；摘要回链原文、非破坏巩固、冲突/修订/版本/回滚与隔离迁移对账。
4. **Persona、Emotion、Relationship**：分层人格/版本/审批/临时覆盖；FatFish 七维情绪唯一权威与时间线；人物关系、信任、边界和共同经历。
5. **Reasoning、Behavior、Expression**：证据检索、事实/推测/未知、人格自主拒绝/权限拒绝/平台拒绝分离；主动行为调度、冷却/频率/权限；动作意图与语气表达。
6. **Core 中枢和统一事件流程**：模块注册/生命周期/事件总线/会话协调/权限协调/状态协调/模型路由与成本统计；一次事件一次 `AnalysisArtifact` 多模块复用；模块真实接线。
7. **Android 双向通信**：Kotlin 可靠队列、ACK/重试/去重/死信/恢复、状态同步，bubble 三文件并存、生命周期装配；不把 command mailbox 当身份认证；Test/Development 按模式认证，Production 身份待 D-07 接入。
8. **全模块集成、故障注入、备份恢复和生产前验证**：跨入口越权、模式隔离、权限撤销重放、全量迁移对账、三路检索、摘要追溯、Android 崩溃恢复、并发/幂等、备份恢复、旧插件兼容；形成统一内部最终报告。
9. **D-07 生产宿主接入与安全验收**：接入真实宿主签发的 Principal 与可信注入/调用边界，验证等级 A；如宣称等级 B，还需插件沙箱/独立进程/宿主代执行隔离。该检查点可与 1–8 并行研究，但不得用 Test/Development/插件自发 token 冒充；Production 最终安全验收需在此完成。

检查点 8 与 9 完成后，才进行 M1+M2 统一最终验收；D-07 未接入时只能报告主体模块的 Test/Development/隔离验收，不能宣布 Production 认证通过。

## 3. 拟修改/新增文件清单（目标）

以下为规划清单，实际文件名可在保持契约前提下调整。正式代码目标位于 `dsh-mind-sea` 的 `m1` 分支（基于原 Mind Sea 数据模型统一升级）；本审查仓库只接收快照/差异/测试报告，不把原型当作已更新正式插件。

### 核心与契约
- `docs/M1M2/00-gap-analysis.md`（本文件相关）
- `docs/M1M2/01-architecture-contracts.md`
- `docs/M1M2/02-implementation-plan.md`
- `docs/M1M2/D-07-host-auth-status.md`（D-07 外部依赖与宿主认证状态）
- `docs/M1M2/03-security-principal.md`（D-07 详细协议/验签/错误码）
- `docs/M1M2/04-module-contracts.md`（七模块 API 与事件）
- `docs/M1M2/05-acceptance-matrix.md`（12 项最终验收映射）
- `THIRD_PARTY_NOTICES.md`

### 代码（`lib/`）
- `lib/core/`：`event-bus.js`、`analysis.js`、`router.js`、`cost.js`、`registry.js`
- 统一授权/模式：`lib/runtime-mode.js`（模式、可信来源、根目录隔离）、`lib/auth-context.js`（AuthContext/Authorizer）、`lib/auth-gate.js`（mode-aware 验签/门禁）；在正式 `m1` 现有 `lib/principal.js`、`lib/authority.js`、`lib/secure-file.js` 上保留并接入，不新建第二套 auth 树；`lib/mind.js` 通过 `configureMindDataRoot` 绑定模式根目录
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
- 在 `pht88888888/DSHAPP`（`d72735e` 基线）中优先通过插件化/现有宿主扩展接口接入：可靠事件队列、ACK/重试/去重/死信/恢复、bubble 三文件并存与生命周期；command mailbox 仅作通信基础研究，不作身份认证。D-07 生产宿主签发/可信注入是独立外部依赖（检查点 9），不在本轮通信实现中假装完成；APK 原生修改非默认。本仓库仅放协议/Node 参考与测试，不宣称 Kotlin 完成。
- `docs/Android-Bridge-Protocol.md`（若沿用现有 `docs/M1/event-spec.md`，补齐 Principal/宿主装配）。

### 测试
- `test/memory.test.mjs`、`test/bridge.test.mjs`、`test/chatlog.test.mjs`（保留）
- `test/auth.test.mjs`（Principal 伪造/角色入口主体/权限撤销/重放）
- `test/auth-modes.test.mjs`（AuthContext/Authorizer、三模式、根目录隔离、跨模式拒绝）
- `test/migration.test.mjs`（全量/增量/幂等/失败恢复/rollback/隔离副本）
- `test/retrieval.test.mjs`（keyword/graph/vector 联合、索引损坏回退、权限过滤）
- `test/consolidation.test.mjs`（摘要原文回链、冲突保护、dryRun、revision/rollback）
- `test/core-modules.test.mjs`（七模块一次分析复用/闭环/拒绝分类）
- `test/android-protocol.test.mjs`（Node 侧协议；Kotlin 侧另配真机/单测）
- `test/acceptance-matrix.test.mjs`（12 项最终验收系统测试）

## 4. Token 与模型成本控制

- 不进行无必要的全仓库重复扫描；已经通过审查的文件只做定点检查/差异审查。
- 一次事件尽量只做一次综合语义分析，生成可供 Memory/Persona/Emotion/Relationship/Reasoning/Behavior/Expression 复用的 `AnalysisArtifact`。
- 本地规则优先处理权限、参数校验、分类、缓存和简单检索；模型主要用于复杂语义、歧义和重要性判断。
- 后台巩固/摘要避免每轮对话重扫全部历史；使用幂等、增量水位和缓存。
- 各模块记录模型调用次数、输入/输出 Token、缓存命中与预算消耗，统一经 Core 统计；不得为节省 Token 削减记忆能力或绕过权限。

## 5. 验收映射（目标）

| 最终验收项 | 目标测试/证据 |
|---|---|
| 原始数据全量迁移与逐项核对 | 隔离副本迁移报告：节点/边/日记/原文/roles/profiles/bindings/heart 数量+哈希+引用对账 |
| 旧工具调用兼容 | 旧 `mind_*` 参数/返回/使用 `mind_find/mind_read` ref 的契约测试；破坏性 consolidate 隔离 |
| 入口隔离/越权 | 多入口读写/共享/历史/导出/检索/向量/Android 事件越权矩阵 |
| 宿主身份/模式边界 | Test 使用独立测试签发器/测试密钥/测试 issuer/audience 且 Production 拒绝；Development 显式启用、无真实数据、无默认 owner/admin/core；Production 缺失/错签名/错 aud/过期/换 entryId/重放/会话不匹配/签发不可用逐项拒绝；D-07 真实宿主接入在检查点 9 验证 |
| 冲突/修订/回滚 | mark_unknown、prefer_a/b、keep_both、revision 历史、rollback |
| 三路检索联合 | keyword/graph/vector 融合、权限、来源/可信度/时间保留、索引故障回退 |
| 摘要与原文追溯 | summaryOf/sourceRecordIds 链接、冲突不自动合并、原记录保留 |
| Android 双向通信 | Kotlin+Node 队列/ACK/重试/去重/状态快照分离、生命周期 |
| 重复/ACK 丢失/崩溃重启 | Bridge 故障注入与恢复；Memory 崩溃恢复 |
| 并发/幂等 | 多进程写锁/同键/权限撤销重放/版本冲突 |
| 完整备份/增量回滚 | backup/verify/rollback/seq 水位/删除撤回重放 |
| 旧插件与新版本兼容 | 只读旧数据、旧工具兼容、未改写原数据、切换前备份/回滚演练 |

## 6. 尚未执行/风险

- 本轮仅修订差距表、架构契约和实施计划；未写实现代码，未执行参考项目源码逐文件核对（下一步只读与缺口直接相关的文件并记录 commit/许可证）。
- 未修改正式安装插件、`dsh-mind-sea` 的 main 分支或真实数据。
- 未执行 Android 构建/真机、真实数据迁移、独立审查方复跑。
- 宿主 Principal 签发/注入接口尚未存在于当前 DSH/DSHAPP 源码；本轮文档明确其为 External Dependency / Deferred Integration Gate，不把它写成已完成或已可用，也不阻塞主体模块开发。
- 第三方许可证：当前未复制参考代码；后续复制/改写必须补 `THIRD_PARTY_NOTICES.md`；HCEM 无 LICENSE，仅借鉴思想。

## 7. 本轮修订摘要

- **保留**：Principal v1 协议/验签/安全底座、原 Mind Sea 演进路线、单一权威 Memory、M1+M2 一体工程、原有七大模块和 Android 通信职责。
- **调整**：D-07 生产宿主认证转为 External Dependency / Deferred Integration Gate；新增 Test/Development/Production 运行模式、统一授权接口、等级 A/B 安全目标；实施顺序调整为 1–9 检查点。
- **延期/不做**：普通 Hook/preload/文件信箱/插件自签冒充宿主认证；D-07 真实宿主接入与 Production 安全验收延至检查点 9；未接入前不得声明 Production 通过。
