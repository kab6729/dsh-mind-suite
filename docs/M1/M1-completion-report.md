# M1-completion-report

> **修订版（2026-12-24）**：已按审查意见集中修订 B1–B7 及迁移/测试细节；逐项修改见 `M1-revision-report.md`。M2 仍未启动，等待确认。

- 完成日期：2026-12-24（Asia/Shanghai）
- 任务：DSH Mind Suite M1 集中式整体设计（基于 M0 审查与用户方案）
- 状态：**设计完成，等待用户/审查方确认**。未修改代码/配置/运行数据，未开始 M2/M3。

## 1. 交付文件（`t0-audit/M1/`）

| # | 文件 | 内容 | 状态 |
|---|---|---|---|
| 1 | `M1-overall-architecture.md` | 分层、模块边界/数据所有权、依赖、数据/事件流、生命周期、入口适配、模型调度/成本、复用替换 | ✅ |
| 2 | `memory-model.md` | MemoryRecord/Relation/Revision/Share/Conflict、域、状态机、存储/并发契约、旧字段映射 | ✅ |
| 3 | `memory-api.md` | 完整 API 契约、ctx、错误码、幂等/版本/并发、权限、兼容映射 | ✅ |
| 4 | `access-matrix.md` | 角色×入口×域×操作权限矩阵、共享审批/撤回、审计、无 ctx 规则 | ✅ |
| 5 | `event-spec.md` | 统一事件信封/类型/生命周期/幂等/重试/恢复；Android 0.3.0 通信协议（保留旧三文件 + 新事件队列） | ✅ |
| 6 | `migration-contract.md` | 旧→新字段映射、步骤、数据保护、兼容、验收、回滚、覆盖 M0 风险 | ✅ |
| 7 | `test-plan.md` | 单元/集成/权限/完整性/迁移/并发/故障/Android/成本/兼容测试与 Gate | ✅ |
| 8 | `M1-decision-register.md` | 16 项待决策（含 P1/P5）、选项/优缺点/推荐/后果/影响 | ✅ |
| 9 | `M1-completion-report.md` | 本文件 | ✅ |

## 2. 设计结论（对应本轮审查重点）

### 2.1 记忆真正统一
- **唯一 Memory 写入者**：只有 Memory 模块可写 `memory/` 数据（records/relations/revisions/shares/conflicts/raw/access log）；**创建记录同时写 version=1 与 `MemoryRevision(changeType=create)`**。其他模块、入口适配器、FatFish 等全部经 Memory API；禁止直接写 `mind_graph.json`。
- FatFish 现有直写（`watch.js rememberMind`）、直读（`recentMind`）、自有日记（`heart_diary`）在 M2 被替换/收拢；旧路径在切换前必须禁用（迁移契约 §5）。
- v2 是 DSH Mind 的升级存储（`mind/v2/`），旧 `mind/` 保留只读归档，不是平行库；切换前不双写。

### 2.2 权限落地
- 引入 `characterId/entryId/sessionId/actorId` 与 `MemoryAccessContext`；所有 API 带 ctx，Core 签发、服务层复核；所有写操作必须带 `idempotencyKey`；`quarantine` 待审隔离域只 owner/admin 可读，经 `migration.review` 放行。
- 记录级 `privacyScope`（entry/shared/system）+ `sourceEntryId`；entry 私有默认仅该入口；shared 需审批；system 只读。
- **移除未绑定/无 sid 默认回落 xiyue**；无 ctx 拒绝；旧 HTTP 匿名读写必须被拒绝（新 API/兼容层执行）；旧数据默认进入 quarantine，不自动伪装普通 entry、不自动共享。
- 共享状态机 `private→candidate→approved/rejected→revoked`；源入口可撤回自己的共享；撤回触发缓存/摘要失效；源私有记录不删。
- 存储层/统一访问层过滤；不是提示词约束（`access-matrix.md` §1–§6）。

### 2.3 人格唯一来源
- 设计唯一 `Persona Provider`：四层人格（核心身份/稳定/情境/演化），版本/差异/回滚/临时覆盖/到期恢复；核心变更需 owner 批准（M4 接入）。
- P5 **不裁定**：`roles/`、`mind/profiles/global.md`、`fatfish-pet/soul.json+persona.md` 何者权威列入 D-05（待确认）；迁移只保留全部原件，不删；存在双注入现状继续显式记录。
- 兼容：在 Persona 统一前，旧 `mind-sea` profile 与 FatFish soul 注入保持现状；M4 切换为单一注入 section。

### 2.4 事件闭环与 Android
- 统一事件信封（eventId/UUIDv7、characterId/entryId、type、occurredAt、payload、provenance）；事件日志持久化、至少一次投递、消费幂等、重试/死信/恢复。
- 旧三文件定位不变：`bubble-cmd.json`/`bubble-result.json`（命令/回执）、`bubble-state.json`（最新快照，无 ACK，不承担可靠事件）。
- 新增 `$DSH_HOME/bridge/events/{android-to-dsh,dsh-to-android}/{outbox,ack,deadletter,quarantine}`：每消息一文件、单写者、原子 rename、ACK、重试、去重、重启恢复、协议版本、单消息上限、死信；状态转移与持久化顺序明确（先写副作用/processed 再 ACK；ACK 清理有界；崩溃无丢/无重复）。
- 桌宠 tap/longpress/drag 等事件回传配置化；ExpressionPlan `{state, action, intensity}` 交入口适配器转动画；Mind 不存动画文件路径；P1 表现状态映射待确认（D-06）。

### 2.5 数据保护
- 非破坏式巩固：合并→被合并记录 `archived + supersededBy`，不删数据；不按权重/5000 硬上限删除；归档/冷层代替截断；所有变更写 version + revision + 审计。
- `recall` 默认纯读；`reinforce` 独立、默认关闭、需权限/审计；事件驱动的 Memory 写入用派生 `idempotencyKey`（`evt:<cid>:<consumer>:<eventId>:<opSuffix>`），重复事件不重复写。
- 删除仅软删（owner）；无硬删除 API；备份/导入/导出/校验/迁移/回滚按 admin 契约。
- 迁移：重新备份→只读扫描→隔离 staging→字段映射→逐项对账（内容/关系/元数据；原文柜逐条旧 ref/行号）→测试→用户批准→切流/可回滚；根级遗留独立分组进入 quarantine 不遗漏；无法判断标 unknown 不臆造；ID 冲突默认暂停；回滚时 v2 新增数据先备份并可增量导出/验证/再接入。
- 旧数据默认进入 `quarantine`（`sourceEntryId=null`，普通入口不可读），由 owner/admin 经 `migration.review` 放行（D-03 放行规则待确认）；`xiyue` 配置快照与完整备份已存在但**正式迁移前还需重新备份**。

### 2.6 成本控制
- 本地优先；一次事件综合语义分析一次，多模块共享 `AnalysisResult`；I0/I1/I2 注入分层（与 L0–L3 存储层明确区分）。
- ModelRouter/Scheduler：任务分类、优先级、超时、重试、降级、成本统计（tokens/召回/后台/缓存/调用次数）；基础操作不依赖模型；能力不因减负被删。

## 3. 七模块契约覆盖

| 模块 | 契约文件/章节 | 数据所有权 |
|---|---|---|
| Persona | overall §2.1、decision D-05（P5） | 唯一 PersonaStore；其他模块只读 |
| Memory | memory-model / memory-api / access-matrix / migration-contract | 唯一 memory 数据写者 |
| Emotion | overall §2.1、D-10、M0 的 heart.js 分析 | 唯一 EmotionStore（heart 算法基准） |
| Relationship | overall §2.1、access-matrix §5；模型由方案 §7 约束 | 唯一 RelationshipStore；交互≠好感度 |
| Reasoning | overall §2.1、event-spec §2/§7 | 无独立长期权威；持久化经 Memory |
| Behavior | overall §2.1；门控/冷却/优先级/开关 | 运行态行为状态 |
| Expression | overall §2.1、event-spec §4 | 无持久权威；输出 ExpressionPlan |

## 4. 一致性与自检结果

| 检查 | 结果 |
|---|---|
| 8 份设计文档 + 完成报告全部存在（共 9 份） | ✅ |
| 七模块均有明确契约/数据所有权 | ✅ overall §2.1 + 相关文档 |
| Memory API 与权限矩阵一致 | ✅ 修订后核对：idempotencyKey 强制、创建写 revision、quarantine、restricted、migration.review、updateSensitivity 均对齐 |
| 事件规范与 0.3.0 宿主能力一致 | ✅ 保留 cmd/result/state 定位；新增队列；依赖 App 私有目录与现有 250ms 轮询经验 |
| 迁移契约覆盖 M0 风险 | ✅ R1–R14 全覆盖（migration-contract §6）；旧 ref/ID 冲突/回滚增量/心潮索引细节已补 |
| 未定义数据所有权/重复写入路径 | ✅ 明确唯一所有者；FatFish 直写列为替换项（M2 必须）；切换前禁止双写 |
| 是否存在破坏原始记忆的操作 | ✅ 设计无硬删除/删除式巩固/截断；迁移只读源 |
| 是否有未经确认的用户决策被擅自定案 | ✅ P1/P5 保留；D-01..D-16 均待确认；决策已按“M2 前必须/后续模块”分组；未写入“已通过” |

## 5. 待确认事项（详见 decision register）

必须由用户/审查方确认（按 decision register 分组）：

- **M2 开始前必须确认（⚠）**：D-01 character_id；D-02 v2 存储布局/切换；D-03 旧数据归属与 `quarantine` 放行规则；D-04 entry_id 命名/注册；D-07 Android 桥接信任边界。
- **对应模块接入时确认**：**P5（D-05）** Persona 最终权威源（当前保留双注入）；**P1（D-06）** 情绪→表现状态映射（桌宠表现层接入前）；D-08 模型预算/路由/统计；D-09 自动共享（默认关）；D-10 心潮迁移时机（建议 M4）；D-11 删除语义（软删默认，永久清除另定）；D-12 0.5.2 路线；D-13 旧 level/weight→importance；D-14 source→sourceType；D-15 保留期/压缩/日志隐私；D-16 语义检索/向量。
- P1/P5 未因本次修订定案。

## 6. 未解决问题 / 待验证

- 设计假设运行态未安装 v2；所有 v2 行为尚未实现/测试（test-plan 为 M2/M3 验收依据）。
- M0 中 `dsh-core-memory` 未激活但存在于 dependencies：M2 前需在目标 profile 确认不激活并列入禁用/排除清单。
- `heart.js` 的随机分支（autoMoodByTime 的钻牛角尖）在测试中需要可注入 RNG；为行为复现的 M2 待办（不改变算法公式）。
- `memory-model.md` 定义的 `type` 词表/关系词表是新设计；最终值可在 M1 评审确认。
- 事件日志/备份的保留期限、压缩策略与附件引用协议待 D-15。
- 迁移后的旧工具文本输出兼容性需 M2 实际测试（设计已给映射，但尚未实现）。
- 旧 `xiyue` 的全部 57 条如何从 `quarantine` 放行、放行到哪些域/入口，需用户确认（D-03），不在设计擅自分配。

## 7. 停止点

- 本轮到此停止；不自动进入 M2，不修改代码/配置/运行数据，不迁移数据。
- 等用户与审查方对 M1 文档（尤其 D-01..D-16，P1/P5）确认后，再开 M2 设计/实施。
