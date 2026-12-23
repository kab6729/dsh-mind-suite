# M1-rectification-report（第二轮复审整改）

- 日期：2026-12-24
- 范围：依据第二轮复审（B1–B7、C1–C7、三项技术边界）修订文档；并在**新插件仓库**内实现 MemoryService 代码修复。
- 未触碰：本机已安装插件（`~/.dsh/node_modules/dsh-mind-sea`）与运行数据；未迁移、未安装新插件。
- 未定案：P1（D-06）、P5（D-05）及其他决策仍待确认；未开始正式 M2/M3 迁移。

## 一、七项主要问题（B1–B7）的落实情况

| 编号 | 文档修订 | 代码实现（`lib/service.js` / `lib/index.js`） |
|---|---|---|
| B1 幂等键 | `memory-api.md` §1：所有持久写必填 key、缺失 `E_VALIDATION`、作用域含角色/入口/主体/会话/操作、同键异载荷 `E_CONFLICT`、返回缓存前重查权限 | `_checkIdem`/`_requireKey`：工具用 `exec.callId`（或 `idempotency_key`）；同键同载荷返回首次结果；同键异载荷冲突；作用域 `(characterId, entryId, actorId, sessionId, op, key)`；缓存命中前重新校验权限与结果记录可读性 |
| B2 Revision | `memory-model.md`：`changeType` 含 `create`；创建同时写 `version=1` 记录 + revision（previousVersion 0 / newVersion 1）；返回 `revisionId` | `remember`/`diaryWrite` 生成 create revision；`_change` 生成 edit/classify/archive/restore/correction/delete_soft 等 revision；`revisionList` 可查 |
| B3 未知归属 | 统一 `quarantine`、`sourceEntryId=null`、普通入口不可读、仅 owner/admin `migration.review` 放行；删除 legacy 虚拟入口/allowlist 方案（C1/C2 同步清理） | `privacyScope` 含 `quarantine`；`_canRead` 仅 admin 可读 quarantine；`migrationReview` 仅 admin，写 `quarantine_review` revision |
| B4 事件↔记忆幂等 | `event-spec.md` §3/§3.1 统一：eventId 为事件身份；Memory 写入用 `evt:<characterId>:<consumerId>:<eventId>:<opSuffix>`；先写入→再 processed；崩溃重放返回首次结果 | 导出 `eventIdempotencyKey()`；所有写操作仍须 key（事件侧传入派生 key） |
| B5 Android 队列 | `event-spec.md` §5.2：PENDING/DONE/DEAD、单写者、原子 outbox 提交、先持久化副作用再 ACK、ACK 清理条件、队头阻塞、死信/quarantine 保留；业务消息不可变、投递元数据分离（C6） | 本插件仓库不包含 Android 原生端；协议已在文档中明确 |
| B6 回滚保全 | `migration-contract.md` §5.3：回滚前完整备份 v2；`cutoverAt`；增量包覆盖 records 所有版本（新增/更新/软删/恢复/敏感级/共享权限变化）、revisions、relations（含 removed）、shares（含 revoked）、raw、conflicts/索引；可校验、幂等再接入、删除/撤回可重放 | 代码 `export(since)` 未实现（列 M2 待办） |
| B7 API 权限/语义 | `memory-api.md`/`access-matrix.md`：软删≠永久清除、restricted/sensitive/unknown 规则、`updateSensitivity`、`migration.review`、`share.approve` 仅 owner/显式授权、Revision 历史权限、consolidate 默认 dry-run、错误码统一 | `_perm/_canRead/_canWrite`；restricted 仅 admin；share.approve 需显式 permission（admin 不隐式获得）；delete 仅 admin 软删；consolidate 默认 dry-run；`updateSensitivity` 仅 admin |

## 二、七项交叉一致性（C1–C7）

| 编号 | 修订前 | 修订后（文件） |
|---|---|---|
| C1 | `migration-contract.md` §6 R5 仍写 legacy entry 映射 | R5 改为统一 quarantine + `migration.review` 放行（`migration-contract.md`） |
| C2 | `M1-completion-report.md` §2.5 仍写旧数据归 legacy 私有域 | 改为 quarantine；`§6` 也改为"如何从 quarantine 放行"（`M1-completion-report.md`） |
| C3 | `event-spec.md` §3 说 Memory remember 直接用 eventId | §3 明确"不得直接用 eventId"，统一 §3.1 派生键（`event-spec.md`） |
| C4 | restricted 在模型上下文有"owner 明确批准"例外 | `memory-model.md`/`memory-api.md`/`access-matrix.md` 统一：restricted **默认永不进入普通模型上下文**；特殊需求另立受控流程 |
| C5 | 幂等键作用域缺入口/主体 | 作用域改为 `(characterId, entryId, actorId, sessionId, operation, idempotencyKey)`；返回缓存前重查权限；代码实现一致 |
| C6 | outbox 业务消息不可变与 attempt 重写冲突 | 业务消息发布后不可变；attempt/退避/lastError 等只在 `state-sender.json`；重试读取同一文件，不重写 outbox（`event-spec.md` §5.2） |
| C7 | `legacy` 字段定义不完整 | 新增正式 `LegacyMetadata` 接口（来源/旧字段/关系字段/迁移标记/extra），旧值只增不改；`memory-model.md` §2.0.1 |

## 三、三项技术边界

1. **批量版本校验**：`memory-api.md` §10 与 `consolidate` 修订：每条被修改记录需 `expectedVersions[id]`，任一不匹配整批拒绝（不部分应用）。代码 `consolidate` 逐条校验 `expectedVersions`；测试覆盖 stale version 阻止整批。
2. **幂等缓存与权限撤销**：缓存命中前重新校验 entry 权限、result record 可读性（含 archived/revoked/restricted）。代码 `_checkIdem` 实现；测试覆盖撤销 read 权限后重放同一 key 返回 `E_FORBIDDEN`。
3. **增量导出完整性**：B6 文档已扩展到全部状态变化（删除/撤回/权限/敏感级/关系/revision/raw/索引）；要求按日志顺序可重放、分享 revoked 不被恢复；`test-plan.md` §2.5/G4 加入对应断言。代码导出待 M2 实现。

## 四、代码实现内容（新插件仓库，非本机安装插件）

新增文件：
- `package.json`（`dsh-mind-suite`，ESM，DSH bundle 入口）
- `cordis.patch.yml`
- `lib/service.js` — `MemoryService`：
  - 存储 `$DSH_HOME/mind/v2/characters/<characterId>/memory/journal.jsonl`（单行原子提交：记录/关系/共享/修订/幂等一起落盘）
  - 写锁（`runtime/memory.lock`，跨进程互斥）；版本/`expectedVersion`
  - 记录版本 + `MemoryRevision`（create: prev 0/new 1；edit/classify/archive/restore/correction/delete_soft/merge/revoke/quarantine_review）
  - 幂等（必填 key、作用域、同键异载荷冲突、缓存命中前权限复查、结果记录可读性复查）
  - 非破坏式 `consolidate`（归档+`supersededBy`+`merged_into` 关系+revision，不删除、不截断、不淘汰）
  - `recall` 纯读（不更新权重/时间/命中）
  - 权限域：`entry/shared/system/quarantine`，`restricted/sensitive/unknown` 限制，`migrationReview` 放行
  - 共享流程：propose/approve/reject/revoke；撤回后 shared 记录不可读
  - 其他：find/read/update/classify/archive/restore/revise/relate/unlink/graphQuery/diary/timeline/review/deduplicate/stats/accessCheck/updateSensitivity
- `lib/index.js` — Cordis 工具适配（`mind_remember` 等；工具调用以 `exec.callId` 作为幂等键；`DSH_MIND_ENTRY` 默认 `dsh-main`）
- `test/memory.test.mjs` + `test/worker-remember.mjs`

测试执行：`node --test test/memory.test.mjs` → **8/8 通过**（B1 幂等/作用域、B2 create revision、recall 纯读、非破坏式巩固+逐条版本、quarantine/restricted/共享撤回、权限撤销后的幂等复查、日记 create revision、跨进程并发写锁）。

## 五、未完成（不冒充已修）

- 代码未实现：`conflict.detect/resolve/list`、`export/import/backup/verify/migrate/rollback`、安卓 bridge 队列（原生侧）、`consolidate` 摘要生成（可后补）、索引/原文 raw 归档。以上列 M2 待办。
- 文档中设计的新存储布局是分文件 JSONL；当前代码采用单一 journal commit log（每个 commit 原子一行）作为 v2 核心实现；与文档的分文件布局需在 M2 对齐（或文档补充说明"由 journal 派生"）。
- 未安装/未运行新插件于 DSH；未迁移旧 `xiyue`；未修改本机已安装插件与数据。
- P1/P5 及 D-01..D-16 仍未确认。

## 六、自检

- [x] B1–B7 文档修订；C1–C7 清理完毕（grep 无 `legacy-xiyue/legacy-root/legacyAllowlist` 残留于有效规则；仅修订报告中作为历史说明）。
- [x] 三项技术边界写入文档；代码覆盖前两项核心（批量 expectedVersion、幂等权限复查），第三项为迁移/导出契约与测试计划。
- [x] 代码测试 8/8 通过；未修改已安装插件；未迁移数据。
- [x] 未擅自确认 P1/P5/D-01..D-16。
- [ ] 代码尚未覆盖的 API/Android 队列已在上方明确列出。
