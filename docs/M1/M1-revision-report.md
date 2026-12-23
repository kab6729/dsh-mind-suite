# M1-revision-report

- 修订日期：2026-12-24（Asia/Shanghai）
- 依据：M1 九份文档整体审查意见（B1–B7、迁移/测试补强、决策分组）。
- 范围：**仅修订现有 M1 设计文档**；未重新扫描仓库、未重做 M0、未修改代码/配置/数据、未开始 M2/M3。
- 未擅自定案：P1（D-06）与 P5（D-05）保持待确认；D-01..D-16 仍未确认。

---

## 1. B1–B7 逐项修订

### B1 幂等键约束不统一
- **修改前**：`memory-api.md` §1 说所有写操作带 key，但各请求定义里 `idempotencyKey?` 可选；§10 又允许无 key 的更新。
- **修改后**：
  - §1 明确“**所有会修改持久状态的操作必须带 `idempotencyKey`**”，并列出操作清单；纯查询/ dryRun 不需要；**缺 key → `E_VALIDATION`**。
  - 作用域 `(characterId, operationName, idempotencyKey)`；同键同语义返回首次结果（含 `recordId/version/revisionId`），同键不同载荷 `E_CONFLICT`；幂等记录持久 ≥30 天。
  - 所有请求定义中 `idempotencyKey` 改为必填（remember/update/classify/archive/restore/delete/revise/relate/unlink/diary.write/reinforce/conflict.* / share.* / consolidate(apply=true) / 管理操作）；删除 §10“无 key 的更新类仍允许”。
- **涉及文件**：`memory-api.md`（§1、§1.1 后、§3–§10）、`M1-overall-architecture.md`（§8 说明）、`event-spec.md` §3.1、`test-plan.md`。
- **自检**：所有写操作请求定义均含必填 key；缺 key/重放/不同载荷用例已入 test-plan；无“无 key 例外”遗留。

### B2 Revision 与创建操作不一致
- **修改前**：`MemoryRevision.changeType` 无 `create`；API 对创建是否写 revision 表述矛盾。
- **修改后（统一规则）**：
  - 创建（remember/diary.write 等）写入 `version=1` 完整记录快照，**同时写入 `changeType="create"` 的 MemoryRevision**（含创建者 ctx/来源）；API 返回 `{record, revisionId}`。
  - `changeType` 词表加入 `create`（及 `quarantine_review`）。
  - 关系创建/移除由 `relations.jsonl` 版本行 + 事件审计，不写 MemoryRevision（明确边界）。
- **涉及文件**：`memory-model.md`（MemoryRevision 枚举、创建规则）、`memory-api.md`（remember/diary.write 返回与行为、§2.3 说明）、`test-plan.md`。
- **自检**：不再存在“创建不写 revision”的分支；测试覆盖 create revision 与 version=1。

### B3 未知入口归属与 entry 域冲突
- **修改前**：迁移把旧数据塞进 `legacy-xiyue/legacy-root` 伪 entry 并配 allowlist；`entry` 域却要求 `sourceEntryId` 非空；D-03 未确认。
- **修改后**：
  - `MemoryRecord.privacyScope` 增加 **`quarantine`**（待审隔离域）；`entry` 域强制 `sourceEntryId` 非空；`quarantine` 必须 `sourceEntryId=null`、不得伪装普通 entry。
  - 旧数据（xiyue/global/root）默认迁入 **quarantine**（`legacy.sourceGroup` 仅作来源记录），普通入口（含旧 allowlist）默认不可读；只有 owner/admin 可读/审阅，经 `migration.review` 显式放行到 entry/shared/system（写 revision/审计）。
  - access-matrix 新增 quarantine 行/操作矩阵；迁移契约更新映射（不再用 legacy-* 伪入口 + allowlist）；D-03 选项/推荐改为 quarantine 方案（仍待确认）。
- **涉及文件**：`memory-model.md`（字段/域表/映射）、`memory-api.md`（ctx/remember/migration.review）、`access-matrix.md`、`migration-contract.md`、`M1-decision-register.md` D-03、`test-plan.md`。
- **自检**：无 legacy-* 普通入口假设；无“未知归属自动成为 entry”；quarantine 读权限仅 owner/admin。

### B4 事件幂等与 Memory 幂等没有统一映射
- **修改前**：事件信封 `idempotencyKey?` 可选；事件重试/跨入口去重与 Memory 写入 key 无映射。
- **修改后**：
  - 事件信封**移除可选 `idempotencyKey`**，统一以必填 `eventId` 为唯一身份。
  - 新增 `event-spec.md` §3.1 三级身份：消息级 `eventId` → 处理级 `(consumerId,eventId)` 持久去重 → 写入级 `idempotencyKey = "evt:" + characterId + ":" + consumerId + ":" + eventId + ":" + opSuffix`。
  - 事务顺序：先以派生 key 调 Memory API（返回 record/version/revision），再写 processed；若在两者间崩溃，重放同一 key 返回首次结果，不产生第二条记录。
  - 保留期：processed/idempotency 记录 ≥ 事件重放窗口（取较长者，≥30 天）。
- **涉及文件**：`event-spec.md` §1/§3/§3.1；`memory-api.md` §10（派生的 key 规则）；`test-plan.md`（重复投递/重放断言）。
- **自检**：事件重试不生成新 key；事件→Memory 写入幂等有单一映射；不再有可选 idempotencyKey。

### B5 Android 队列删除与恢复规则不完整
- **修改前**：只说“收到 ACK 删除 outbox”、TTL 清 ACK、重试/deadletter 概念，缺状态转移与持久化顺序。
- **修改后**：`event-spec.md` §5.2 重写：
  - 目录/单一写入方：`outbox/`、`deadletter/`、`state-sender.json` 属发送方；`ack/`、`quarantine/`、`state-receiver.json` 属接收方。
  - 发送方状态机 `NEW→PENDING→DONE/DEAD`：outbox rename 为提交点；processed/duplicate → 删 outbox；rejected/unsupported/最大尝试 → move 到 deadletter（不删）；retryable/timeout → 退避重写 attempt。
  - 接收方：按 seq cursor 顺序处理；合法→幂等处理后写 ack→推进 cursor；terminal→quarantine 副本 + rejected ACK→跳过；retryable→不写 ACK、不推进（队头阻塞）。
  - ACK 写入：tmp→fsync→rename→fsync(dir)；先提交副作用再 ACK；ACK 清理：对应 outbox 已不存在 + 宽限期（24h），并保留去重记录；resend 可 duplicate ACK，不重做副作用。
  - 崩溃点逐条说明：outbox 提交前/后、接收处理前/后/ACK 前/后、发送方删除前后；无损/不重复。
- **涉及文件**：`event-spec.md` §5.2；`test-plan.md` §2.7/§2.8（新增崩溃点/状态机/ACK 丢失用例）。
- **自检**：删除/清理不再无条件；死信/quarantine 不自动删除；崩溃恢复路径明确。

### B6 迁移后新增数据的回滚处理不完整
- **修改前**：回滚只保留 v2 目录、不自动合并；未定义新数据如何保全/导出/重新接入。
- **修改后**：`migration-contract.md` §5.3 重写：
  - 回滚前先完整备份 v2（含 manifest/checksums）；v2 不删/不覆盖；manifest 记录 `cutoverAt/cutoverId`。
  - 增量识别（records/revisions/relations/shares/raw 的时间/版本），提供 `export(deltaSince=cutoverAt)` 独立增量包（含 manifest+sha256）。
  - 增量可在再次升级 v2 时按原 id 幂等重新接入；也可供 owner 只读查看/审查；不强制自动合并 v1。回滚报告必须列出增量清单/数量/导出路径/校验；增量=0 也需扫描证据。
- **涉及文件**：`migration-contract.md` §5.3；`memory-api.md`（export/import 支持 delta）；`test-plan.md` §2.5（回滚增量用例/ Gate G4）。
- **自检**：回滚不再造成“新记忆不可见且无导出”；增量可验证/可再接入。

### B7 多处 API 语义歧义
- **修订**：
  - **删除**：明确软删（owner；`status=archived`+`metadata.deletedAt`）≠永久清除；审计/备份可能保留正文；彻底删除走 D-11 单独 owner 流程/规格（备份与审计处理需用户确认）；API 不提供硬删除。
  - **sensitivity/restricted**：`restricted` 仅 owner/admin 读，不入模型提示/共享/普通导出；`sensitive`/`unknown` 仅源入口+owner/admin，不自动共享；`unknown` 按最严处理；新增 `updateSensitivity`（仅 owner/admin）。
  - **共享审批**：`share.approve/reject` 仅 owner 或 owner 显式授予 `memory.share.approve` 的授权策略（admin 默认没有）；`share.revoke` 可为 owner/admin/源入口。
  - **consolidate**：默认 dryRun=true；apply=true 必须 `candidateIds` + `idempotencyKey`；非破坏式（归档+supersededBy+merged_into+revision），绝不删除；权限 `memory.review`/admin。
  - **conflict.resolve**：owner/admin 或经授权 `memory.review`；不删旧记录；evidence 保留。
  - **revision.list/read 历史版本**：普通读者只读最新；历史版本/diff 需 `memory.review` 或 owner/admin。
  - **create/update/classify/archive/restore/revise**：版本+revision 规则统一（见 B2）；update 不允许改 privacy/type/sensitivity（sensitivity 走 updateSensitivity；type 走 classify；privacy 走 share/migration）。
  - **share.propose**：仅 entry 私有源记录；quarantine 不可 propose。
  - **quarantine 放行**：`migration.review` 仅 owner/admin，写 revision(`quarantine_review`)+审计。
  - **错误码/无权限**：读取不可见对象 `E_NOT_FOUND`（防枚举）；请求不允许 scope `E_SCOPE_DENIED`；缺 key `E_VALIDATION`；版本冲突 `E_VERSION_MISMATCH`。
- **涉及文件**：`memory-api.md`（§1、§3–§10）、`access-matrix.md`（updateSensitivity/migration.review/sensitivity/quarantine）、`memory-model.md`（quarantine/sensitivity）、`test-plan.md`。
- **自检**：API 与权限/模型/事件文档的对应字段与权限已对齐；`delete/reinforce/conflict.resolve/share.approve` 等前后矛盾已消除（grep 校验见 §4）。

---

## 2. 迁移/测试补强（审查意见）

| 意见 | 修订位置 | 结果 |
|---|---|---|
| 心潮引用索引需来源/哈希/行数/版本/失效 | `migration-contract.md` §3.6 新增索引契约（sourcePath/sourceSha256/bytes/lineCount/dataVersion/indexedAt/readerModule/invalidation，变化→stale→重建；非 MemoryRecord、不共享/导出） | ✅ |
| Mind Diary 与 Heart Diary 不可混 | `migration-contract.md` §3.3/§3.6；`test-plan.md` §2.5；统一视图注明来源类型，Heart Diary 非 MemoryRecord | ✅ |
| 原文柜旧 ref 行号/目录/文件名逐项验收 | `migration-contract.md` §3.4 逐项规则（物理行 1:1/不排序/不过滤空行/字符保留/逐旧 ref 验证/legacyRef 反查）；`test-plan.md` §2.4 逐条旧 ref 断言 | ✅ |
| ID 冲突：默认暂停，不自动选首个 | `migration-contract.md` §3.1：E_CONFLICT 暂停、冲突清单、禁止自动选首个/重编号、用户规则后才继续；`test-plan.md` §2.5 用例 | ✅ |
| 配置快照与完整备份分开；凭据受保护 | `migration-contract.md` §3.5 强调；T0-B/xiyue 备份分工说明；敏感配置不进入 v2/报告/普通导出 | ✅（未改备份本体） |
| 权限测试须验结果/摘要/图/缓存/搜索片段 | `test-plan.md` §2.3.1 全链路越权泄露专项（随机标记探针；撤回后派生数据；restricted/quarantine） | ✅ |
| 并发：同记录并发/锁竞争/写入崩溃 | `test-plan.md` §2.6/§2.7 具体可复现用例 | ✅ |
| 迁移逐节点/边/日记/原文行对账 | `test-plan.md` §2.5 对账口径；`migration-contract.md` §4/§7 | ✅ |
| 事件：重复/ACK 丢失/接收发送崩溃/磁盘满/损坏/版本 | `test-plan.md` §2.7/§2.8；`event-spec.md` §5.2 | ✅ |
| 回滚须验 v2 新数据可恢复 | `migration-contract.md` §5.3；`test-plan.md` §2.5/G4 | ✅ |
| 共享撤回后派生摘要/缓存/索引不泄露 | `test-plan.md` §2.3.1；`access-matrix.md` §4；`memory-model.md` 共享撤回规则 | ✅ |
| 区分离线核心 Gate 与 Android 真机 Gate | `test-plan.md` §3：G1–G6 离线核心（M2 判定），G7–G8 Android 集成（M7/最终验收，不阻塞核心 M2） | ✅ |
| 决策分组（M2 前必须 / 后续模块） | `M1-decision-register.md` 末尾“决策分组”；`M1-completion-report.md` §5 同步 | ✅ |
| D-11 软删≠永久删，备份/审计处理 | `M1-decision-register.md` D-11 修订（彻底删除单独 owner 流程、备份/审计处理另定，M2 不实现） | ✅ |

---

## 3. 受影响文件与修改摘要

| 文件 | 修改摘要 |
|---|---|
| `memory-model.md` | privacyScope 加 quarantine；`sourceEntryId` 规则；`changeType` 加 create/quarantine_review；创建即 revision 规则；quarantine/敏感性/共享撤回规则；旧字段映射改为 quarantine |
| `memory-api.md` | 幂等键强制/作用域/异常；remember/diary 返回 revisionId 与 create revision；quarantine/migration.review/updateSensitivity；sensitivity 过滤；delete 软删语义；share.approve 权限；consolidate/conflict/revision 权限与条件；事件派生 key；旧版映射 |
| `access-matrix.md` | quarantine 域/矩阵；quarantine 默认不可读；owner/admin 的 migration.review；updateSensitivity；share.approve 授权说明；sensitivity 规则；旧数据默认 quarantine |
| `event-spec.md` | 移除可选 idempotencyKey；新增 §3.1 三级幂等映射；§5.2 重写（目录/单写者/状态机/游标/ACK/清理/死信/quarantine/崩溃顺序） |
| `migration-contract.md` | 旧数据→quarantine；ID 冲突默认暂停；旧 ref 逐项；心潮索引契约；日记区分；备份/凭据分离；回滚增量导出/再接入 |
| `test-plan.md` | 越权全链路、幂等/创建 revision、逐项对账、quarantine、ID 冲突、日记语义、心潮 stale、并发/崩溃/事件/回滚用例；G1–G6 离线、G7–G8 Android 分离 |
| `M1-decision-register.md` | D-03 改 quarantine 方案；D-11 软删/永久删除与备份审计；新增决策分组（M2 前/后续模块）；P1/P5 仍未定 |
| `M1-completion-report.md` | 修订版标记；同步设计结论；更新自检/待确认分组；指向本报告 |
| `M1-overall-architecture.md` | 补充 idempotencyKey 与 quarantine/事件派生 key 说明；数据布局已含 conflicts/idempotency |

---

## 4. 自检（对照审查意见）

| 检查 | 结果 |
|---|---|
| `memory-api.md` 请求定义中是否仍有可选/缺失 `idempotencyKey` 用于写操作 | ✅ 无 `idempotencyKey?`（grep 验证）；强制规则在 §1 与各操作一致 |
| `memory-model.md` 的 changeType 是否含 create，与 API 创建写 revision 一致 | ✅ 含 `create`；API 返回 revisionId；无矛盾分支 |
| entry 域是否强制 sourceEntryId；未知数据是否仅 quarantine | ✅ 是；entry 空 sourceEntryId → E_VALIDATION；旧数据 quarantine；无 legacy-* 普通入口 |
| 事件 eventId/consumer/op 与 Memory 幂等 key 映射 | ✅ `event-spec` §3.1；无可选 idempotencyKey；Memory API §10 引用 |
| Android 队列是否明确状态/持久化顺序/删除边界/死信/崩溃 | ✅ `event-spec` §5.2；测试覆盖 |
| 回滚是否保全 v2 新数据（导出/验证/再接入） | ✅ `migration-contract` §5.3；测试 G4 |
| 删除/软删/永久删除是否区分 | ✅ `memory-api` delete 段 + D-11 |
| restricted/sensitive 权限是否全链路 | ✅ `memory-model`/`memory-api`/`access-matrix`/`test-plan` 一致 |
| 测试计划覆盖审查列出的所有补充项 | ✅ 见 §2 表 |
| 是否擅自定案 P1/P5 或其他决策 | ✅ 否；decision register 全部仍“待确认” |
| 是否修改了代码/配置/数据/M0/备份 | ✅ 未修改（本报告仅文档） |

## 5. 待确认项（未变）

- **P5（D-05）**、**P1（D-06）** 仍未定案。
- **M2 开始前必须确认**：D-01、D-02、D-03、D-04、D-07。
- **后续对应模块再定**：D-05/D-06、D-08..D-16（详见 decision register 分组）。
- 迁移契约正式执行（M3）仍需用户批准 + 再次备份；本轮不开始 M2。

## 6. 结论

- 审查指出的 B1–B7 已在九份文档中集中修订并交叉对齐；迁移/测试细节已补强。
- M1 设计修订完成，**等待用户/审查方复审**；不自动进入 M2，不修改运行环境。
