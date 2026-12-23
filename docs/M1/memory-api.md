# memory-api

- M1 设计稿（2026-12-24）；仅契约，未实现。
- 数据模型见 `memory-model.md`；权限矩阵见 `access-matrix.md`；事件见 `event-spec.md`；迁移见 `migration-contract.md`。

## 1. 调用上下文与公共约定

```ts
interface MemoryAccessContext {
  characterId: string;
  entryId: string;                 // 必须是已注册 entry（无 entry 不调用）
  sessionId?: string;
  actorId?: string;                // 用户/角色 id，可空
  permissions: string[];           // 由 Core 根据 entry 注册表签发，调用方不得伪造
  allowedScopes: Array<"entry" | "shared" | "system" | "quarantine">; // quarantine 仅 owner/admin
  // 服务端附加：requestId, issuedAt（不信任客户端提供的 permissions）
}
```

- 所有 API 第一个参数为 `ctx`（`MemoryAccessContext`）。Core 在构造 ctx 时校验 entry 注册表与 permissions；服务内部再校验一遍。
- 权限键（建议）：`memory.read`、`memory.write`、`memory.share`、`memory.review`（冲突/合并/巩固）、`memory.admin`（导出/导入/备份/迁移/回滚/全量统计）。
- 公共响应：
```ts
type Result<T> = { ok: true; data: T; requestId: string }
             | { ok: false; error: ApiError; requestId: string };
interface ApiError { code: string; message: string; retryable: boolean; details?: unknown; }
```
- **幂等键（B1 统一规则）**：**所有会修改持久状态的操作必须带 `idempotencyKey`（≤128，字符串）**，包括 `remember/update/classify/archive/restore/delete/revise/relate/unlink/diary.write/reinforce/consolidate(apply=true)/conflict.detect/conflict.resolve/share.propose/share.approve/share.reject/share.revoke/import/backup/migrate/rollback/migration.review`。纯查询（`read/find/recall/timeline/review/access.check/stats/deduplicate(dryRun)/consolidate(dryRun=true)/revision.list`）不需要。唯一例外：读操作内部不写任何数据。
  幂等键的作用域是 `(characterId, entryId, actorId|"-", sessionId|"-", operationName, idempotencyKey)`（入口/主体/会话必须绑定，不能跨入口复用或借键取结果）：同键、同载荷且同上下文重放返回首次结果（含首次 `id`/`version`/`revisionId`）；同键但载荷不同 → `E_CONFLICT`。**返回缓存结果前必须重新检查当前权限（entry 权限、record 权限、sensitivity/restricted、共享撤回状态、scope）**；若已无权则返回 `E_FORBIDDEN`/`E_NOT_FOUND`，不得返回旧结果。记录持久于 `runtime/idempotency.jsonl`（保留 ≥30 天或与审计策略一致；返回结果引用，不复制正文）。**没有 key 的写请求一律 `E_VALIDATION`，不提供“无 key 也允许更新”的分支。**
- 更新类操作带 `expectedVersion`；不匹配 → `E_VERSION_MISMATCH`。服务端按 character 串行化写入（MemoryService queue + lock）。
- 所有时间字段为 Unix 毫秒（新写入）；旧数据映射产生的 null/秒值见 `memory-model.md`。
- 排序稳定：分数相同按 `updatedAt` 降序，再按 `id` 字典序升序（便于测试复现）。
- **敏感性过滤（B7）**：`sensitivity=restricted` 的记录只有 owner/admin 可读（`read/find/recall/stats` 对 entry 上下文一律过滤，返回 `E_NOT_FOUND` 或不出现在列表）；`sensitive`/`unknown` 仅源入口 + owner/admin 可读，不进入自动共享、模型提示或普通导出；`normal` 按域规则。

### 1.1 错误码

| code | 含义 | 典型场景 |
|---|---|---|
| `E_VALIDATION` | 参数/字段非法 | 缺必填、长度/枚举越界 |
| `E_UNAUTHORIZED` | 无有效 ctx/身份 | 未注册 entry、伪造 permissions、无 character |
| `E_FORBIDDEN` | 有身份但无权 | 跨入口读写私有、无 `memory.admin` |
| `E_SCOPE_DENIED` | 请求的 scope 不在 allowedScopes | entry 请求 shared 写入 |
| `E_NOT_FOUND` | 记录/关系不存在或对调用方不可见（防枚举） | read/update 目标不存在或不可读 |
| `E_CONFLICT` | 业务冲突 | 重复 id、共享状态非法转换 |
| `E_VERSION_MISMATCH` | expectedVersion 不匹配 | 并发更新 |
| `E_DUPLICATE` | 幂等键/唯一约束冲突（非幂等重放） | 被合并节点重复合并 |
| `E_IMMUTABLE` | 尝试修改不可变对象 | 改 revision/raw |
| `E_RATE_LIMITED` | 入口限额 | 每入口写入/导出限速 |
| `E_LOCK_TIMEOUT` | 写锁超时 | 其他进程持有锁 |
| `E_STORAGE` | 存储失败 | 磁盘/序列化失败 |
| `E_SCHEMA_UNSUPPORTED` | schema/manifest 版本不支持 | 旧/新版本不匹配 |
| `E_DEPENDENCY` | 依赖模块不可用 | Emotion/Persona 不可用 |
| `E_MODEL_UNAVAILABLE` | 模型不可用（仅模型类操作） | 无 key/超时；本地降级可用时不应报错 |
| `E_CANCELED` | 调用被取消 | 请求取消 |
| `E_INTERNAL` | 未分类内部错误 | 兜底 |

> 读取无权限的对象统一返回 `E_NOT_FOUND`（不泄露存在性）；显式请求不允许的 scope 返回 `E_SCOPE_DENIED`。

---

## 2. 能力总览（对应方案 §6 清单）

| 方案能力 | API |
|---|---|
| remember/read/find/recall | `remember`、`read`、`find`、`recall` |
| update/archive/restore | `update`、`archive`、`restore`、`delete`（软删） |
| classify/relate/unlink/graph query | `classify`、`relate`、`unlink`、`graph.query` |
| diary | `diary.write`、`diary.read` |
| timeline/review | `timeline`、`review` |
| consolidate/deduplicate | `consolidate`、`deduplicate` |
| conflict/revision | `conflict.detect`、`conflict.resolve`、`revise`、`revision.list` |
| share/access | `share.propose`、`share.approve`、`share.reject`、`share.revoke`、`access.check` |
| stats | `stats` |
| export/import/backup/verify/migrate/rollback | 同名 API（admin） |
| 强化（可选） | `reinforce`（独立操作，默认关闭；不是 recall 的副作用） |

---

## 3. 基础读写

### `remember`
- 权限：`memory.write`；ctx 必须有效；`privacyScope` 默认 `entry`；entry 上下文只能把 `privacyScope` 设为 `entry` 且 `sourceEntryId=ctx.entryId`；`shared/system` 需 `memory.admin`；`quarantine` 不能由 ordinary `remember` 写入（仅迁移/管理员导入）。`sensitivity=restricted` 需 owner 明确批准或仅 owner/admin 创建。
- 请求：
```ts
remember(ctx, {
  content: string;                      // 必填；超 maxContentChars 拒绝(E_VALIDATION)
  type?: string[];                      // 可空；空则 classificationStatus=unclassified
  tags?: string[];
  sourceType: SourceType;               // 必填；未知用 "unknown"
  sourceRecordIds?: string[];
  confidence?: number | null;           // 0..1
  importance?: number | null;           // 0..1
  sensitivity?: "normal"|"sensitive"|"restricted"|"unknown"; // 默认 unknown
  summary?: string; summaryOf?: string[];
  sourceSessionId?: string | null;
  privacyScope?: "entry"|"shared"|"system"; // quarantine 不接受常规 API 写入（仅迁移/管理员导入）
  rawArchiveRefs?: string[];
  metadata?: Record<string, unknown>;
  idempotencyKey: string;               // 必填（B1）
})
```
- 行为：校验 → 权限/域检查 → 生成 id（或调用方提供唯一 id，仅 admin/import）→ version=1 → 写 records（version 1 快照）**并写一条 MemoryRevision(changeType="create")** → 更新索引；三者一次原子提交。
- 返回：`{ record: MemoryRecord, revisionId: string }`。
- 错误：`E_VALIDATION`、`E_FORBIDDEN`、`E_SCOPE_DENIED`、`E_STORAGE`。

### `read`
- 权限：`memory.read`；被 [access-matrix] 允许的记录才可见。
- 请求：`read(ctx, { id, version?: number, includeArchived?: boolean })`
- 返回：`{ record, historyAvailable: boolean }`（`version` 缺省取最新；普通入口只读最新版本；指定 `version` 读历史需 `memory.review` 或 owner/admin）。不可见 → `E_NOT_FOUND`。

### `find`
- 权限：`memory.read`。
- 纯读取，无任何写操作（包括 counters）。
- 请求：
```ts
find(ctx, {
  text?: string; ids?: string[]; types?: string[]; tags?: string[];
  statuses?: string[]; sourceTypes?: string[];
  timeFrom?: number; timeTo?: number;        // 按 createdAt
  privacyScopes?: Array<"entry"|"shared"|"system"|"quarantine">; // 只能为 allowedScopes 子集；quarantine 仅 owner/admin
  sourceEntryIds?: string[];                 // 仅 allowed；请求他人 entry → 过滤掉/拒绝
  sort?: "relevance"|"updatedAt"|"createdAt"; limit?: number; offset?: number;
})
```
- 返回：`{ items: Array<{id, snippet(≤200), type, tags, privacyScope, sourceEntryId, createdAt, updatedAt, score?}>, total }`。文本只作 snippet，不返回全文/摘要细节（防越权/泄露）。
- 权限过滤由存储层执行，调用方传的过滤器只是附加条件。

### `recall`
- 权限：`memory.read`；**默认纯读取**：不得修改 hits/weight/updatedAt、不得写任何文件（方案 §4.4）。
- 请求：`recall(ctx, { query: string, topN?: number(1..20, 默认5), threshold?: number, filters?: find的过滤字段, includeArchived?: boolean })`
- 返回：`{ items: Array<{record, score}> }`；只包含当前 ctx 可读 scope 的记录。
- 实现约束（设计）：先权限过滤（在检索前，防越权召回）→ 关键词/图/语义排序；检索结果不得包含不可读记录的片段或关系。
- 与旧 `mind_recall` 兼容：旧工具经适配器调用 `recall`，输出仍为文本列表。

### `reinforce`（可选，独立操作）
- 方案 §4.4 的“复习机制/权重调整”独立设计：`reinforce(ctx,{ids, reason, factor?, idempotencyKey})`；权限 `memory.admin` 或 owner；写入 revision（changeType edit）并更新 `importance`/`legacy.hits`？新模型不靠 recall 自动加；本操作记录审计。**默认关闭**（配置 `reinforceEnabled=false`），M1 不改变旧工具行为（旧工具的 recall 由兼容层映射为纯读，见迁移契约）。

---

## 4. 修改 / 版本 / 归档

### `update`
- 权限：`memory.write`（仅对可读且属于可写域的记录）；`expectedVersion` 必填。
- 请求：`update(ctx,{id,expectedVersion,patch:{content?,tags?,sourceType?,confidence?,importance?,validFrom?,validUntil?,metadata?},reason?,sourceEventId?,idempotencyKey})`（`idempotencyKey` 必填；`sensitivity` 变更仅 owner/admin 经 `updateSensitivity` 单独操作，见 §4.1）
- 行为：追加新版本（version+1），旧版本保留；写 revision(changeType edit)；不允许通过 update 改 `privacyScope`/`sourceEntryId`/`type`（type → classify；privacy → share/管理）。
- 返回：`{record}`（新版本）。不匹配 → `E_VERSION_MISMATCH`。

### `classify`
- `classify(ctx,{id,expectedVersion,type:string[],classificationStatus?: "classified"|"pending",reason?,sourceEventId?,idempotencyKey})` → 追加版本 + revision(changeType classify)。允许多标签；未知类型保留；`idempotencyKey` 必填。

### `archive` / `restore` / `delete`
- `archive(ctx,{id,expectedVersion,reason,idempotencyKey})`：`status=archived`，追加版本 + revision(changeType archive)；不删正文。
- `restore(ctx,{id,expectedVersion,reason,idempotencyKey})`：`status=active`（从 archived/corrected 恢复），追加版本 + revision(changeType restore)；恢复不抹掉期间版本。
- `delete(ctx,{id,expectedVersion,reason,idempotencyKey})`：**仅 owner**（admin 仅在 owner 明确授予时）软删除：`status=archived`、`sensitivity=restricted`、`metadata.deletedAt`；记录保留、可恢复、审计。**软删除不等同永久清除**：审计/备份可能仍保留正文；用户要求彻底删除时走 D-11 规定的单独 owner 流程（离线/后续 purge 规格），不把本操作称为永久删除；本 API 不提供硬删除。

### `revise`（认知修正）
- `revise(ctx,{id,expectedVersion,patch,reason,sourceEventId?,idempotencyKey})`：追加新版本，旧版本 `status=corrected`（或旧版本保留），新版本 `sourceRecordIds` 包含旧 id；写 revision(changeType correction)。不得覆盖旧记录。

### `updateSensitivity`（B7）
- `updateSensitivity(ctx,{id,expectedVersion,sensitivity,reason,idempotencyKey})`：仅 owner/admin（entry 不能放宽自己的 sensitivity）；追加版本 + revision(changeType edit)；`restricted` 记录不得进入模型提示/共享/普通导出。

### `revision.list`
- `revision.list(ctx,{memoryId,limit?,offset?})` → 该记录的 revision 列表（按时间）；当前可读记录可读（`memory.read`），但完整历史/diff 需 `memory.review` 或 owner/admin；审计 diff 脱敏正文。

---

## 5. 关系与图

### `relate`
- `relate(ctx,{fromId,toId,relationType,directed?,weight?,sourceRecordId?,confidence?,reason,idempotencyKey})`
- 权限：`memory.write`；两端记录都必须对 ctx 可读；两端属不同入口私有域时禁止（除非 admin/共享转换）。`relationType` 词表见 memory-model；默认 `related_to`。
- 返回：`{relation}`；重复相同 (from,to,type) 返回 `E_DUPLICATE`（或幂等返回已有）。
- 旧边不迁移具体语义（只 `related_to`）。

### `unlink`
- `unlink(ctx,{relationId,reason,idempotencyKey})` → `status="removed"` + 关系版本/事件审计；不物理删除。

### `graph.query`
- `graph.query(ctx,{startIds?:string[],ids?:string[],depth?:1|2,relationTypes?:string[],includeArchived?:boolean})`
- 纯读；只返回可读节点及其两端都可读的关系；返回 `{nodes, relations}`；隐藏节点不会泄漏；上限配置（防爆炸）。

---

## 6. 日记 / 时间线 / 回顾（视图均不覆盖原文）

### `diary.write`
- `diary.write(ctx,{content:string, mood?:string, occurredAt?:number, sourceType?:SourceType, metadata?, idempotencyKey})`（key 必填）
- 写入 MemoryRecord：`type:["Diary"]`、`classificationStatus:"classified"`、`content`、`metadata.mood`、`createdAt=occurredAt??now`、`privacyScope=entry/sourceEntryId=ctx.entryId`；`sourceType` 默认 `system_generated`（调用方若以用户提供内容写入应显式传 `user_statement`）。
- 返回 `{record, revisionId}`。权限 `memory.write`。

### `diary.read`
- `diary.read(ctx,{limit?:1..100, from?, to?})` → 当前可读 Diary 记录（默认最新）。纯读。

### `timeline`
- `timeline(ctx,{from?,to?,types?,entryIds?,limit?,offset?})` → 按 `createdAt`/`occurredAt` 排序的视图项（id、时间、类型、摘要，不返回未授权全文）。纯读。

### `review`
- `review(ctx,{topic?,timeRange?,mode:"timeline"|"summary"})` → 只读视图；如调用模型生成摘要，结果默认**不写回** Memory（如需要持久化，由调用方另行 `remember` 并标 `sourceType:"model_inference"`、`sourceRecordIds` 指向被回顾记录；不得覆盖原文）。权限 `memory.read`。

---

## 7. 巩固 / 去重 / 冲突

### `deduplicate`
- `deduplicate(ctx,{scope?:{types?,entryIds?}, dryRun?:true, limit?})` → 候选组 `[{candidateIds, similarity, suggestedCanonicalId, reasons}]`；**永不修改数据**。

### `consolidate`
- 权限：`memory.review`（或 `memory.admin`）；可在系统/owner 触发；默认 **dryRun=true**，`apply:false` 时只返回计划（无需 key）；`apply:true` 且 `candidateIds` 明确时才变化，且必须带 `idempotencyKey`。
- 语义：**非破坏式**：
  - 合并：被合并条目 `status=archived` + `supersededBy=canonical` + `merged_into` 关系；不删正文/不删源；写 revision(`merge`)；保留所有 id、来源、时间。
  - 摘要：可生成 `type:["Reflection"]` 记录，带 `sourceRecordIds`、`summaryOf`；原文不动；摘要不能替代原文（I2 可取原文）。
  - 不再按权重/数量删除或截断；低分记录仅可被标记 `archived`（需规则/审计）。
- 返回：`{planned|applied: {mergedIds, archivedIds, createdSummaryIds}, revisions}`。超 `E_VERSION_MISMATCH` 则不应用。

### `conflict.detect` / `conflict.resolve`
- `conflict.detect(ctx,{scope?,idempotencyKey})`：返回并持久化 `MemoryConflict{status:"open"}`（需 `memory.review`；不得改记录）；持久化检测须带幂等键。
- `conflict.resolve(ctx,{conflictId,action:"prefer_a"|"prefer_b"|"keep_both"|"contextual"|"mark_unknown",chosenRecordIds?,reason,idempotencyKey})`：owner/admin 或经授权的 `memory.review`；写冲突解决记录 + 相关记录 revision（`status=corrected/disputed/active`），不删除旧记录；evidence 保留。
- `conflict.list(ctx,{status?})`。

---

## 8. 共享 / 访问检查

### `share.propose`
- `share.propose(ctx,{sourceMemoryId,reason,sensitivity?,idempotencyKey})`：源记录必须属于 ctx.entryId 且 `privacyScope=entry`；创建 `MemoryShareRecord{status:candidate}`；不得直接产生 shared。
### `share.approve` / `share.reject`
- `share.approve(ctx,{shareId,reason,idempotencyKey})`：仅 owner 或 owner 显式授予 `memory.share.approve` 的授权策略（admin 不默认拥有）；通过时：创建 `shared` 记录（`privacyScope=shared`, `sourceRecordIds=[源]`, 复制内容/摘要；不复制受限凭据类 metadata`）、`sharedRecordId`、`shared_from` 关系；写 share 版本 + revision。
- `share.reject(ctx,{shareId,reason,idempotencyKey})`：owner/授权策略；状态 rejected。
### `share.revoke`
- `share.revoke(ctx,{shareId,reason,idempotencyKey})`：owner/admin 或源入口（自己的分享）；状态 revoked；shared 记录置不可读（status=archived + metadata.revokedAt），缓存/派生摘要失效（通过 scope 版本 epoch）；原始私有记录不变。
### `access.check`
- `access.check(ctx,{operation, scope?, recordId?})` → `{allowed, reason, effectiveScopes}`；调用方可查自身；admin 可查他者？不提供查询他人 ctx 权限。

---

## 9. 统计 / 数据维护（管理员）

### `stats`
- `stats(ctx,{scopes?})`：按 scope/type/status/sourceType/entry 计数（只对 ctx 可见范围；admin 全量）；不返回正文。权限 `memory.read`。

### `export`
- `export(ctx,{format:"jsonl-bundle", scopes?, entryIds?, includeRaw?:boolean, since?, outDir?, idempotencyKey})`：仅 `memory.admin`；输出带 `manifest.json`（schema_version、files、sha256、counts、exported_at、filters）；不导出请求范围外数据；敏感/restricted 字段按策略脱敏或排除并标记。
### `import`
- `import(ctx,{manifestPath, dryRun:true, onConflict:"skip"|"error"|"new-version", idempotencyKey})`：仅 admin；dry-run 报告；校验 manifest/checksum/schema；不覆盖旧 id，冲突以 `E_CONFLICT`/报告列出；不删除已有。
### `backup` / `verify` / `migrate` / `rollback`
- 均为 `memory.admin`（owner）级操作；契约详见 `migration-contract.md` 与 `test-plan.md`：
  - `backup(ctx,{outDir, idempotencyKey})`：一致性快照（读锁/停写窗口）→ manifest + sha256；不修改源。
  - `verify(ctx,{backupDir})`：校验 manifest/内容/引用完整性；不改数据。
  - `migrate(ctx,{source:"v1",target:"v2",stagingDir, dryRun, idempotencyKey})`：仅在隔离 staging 目录建 v2；不碰源；需用户批准后切换（切换属于 owner 运维操作，不是本 API 自动做）。
  - `rollback(ctx,{..., idempotencyKey})`：仅指向未切换前的原状/备份，不删除任何数据；详见迁移契约。
  - `migration.review(ctx,{items:[{recordId,targetScope:"entry"|"shared"|"system",sourceEntryId?}],reason,idempotencyKey})`：仅 owner/admin；把 `quarantine` 记录显式放行到目标域（写 revision `quarantine_review` + 审计）；未审记录保持 quarantine 不可被入口读取。

---

## 10. 并发 / 幂等 / 事务语义

- **单写者**：每 character 的 MemoryService 写队列串行；跨进程用文件锁（`runtime/locks/memory.lock`）；锁超时 `E_LOCK_TIMEOUT`（可重试）。
- **读**：读最新已提交快照；不阻塞写入；recall/find 不产生写。
- **版本**：更新类需 `expectedVersion`；并发更新只有一个成功，另一个 `E_VERSION_MISMATCH`。**批量操作（consolidate、migration.review、批量 update 等）必须对每条被修改记录分别校验 `expectedVersion`（`expectedVersions` 映射）；任一不匹配则整批拒绝/回滚，不得只校验请求级一次、也不得部分应用。**
- **幂等**：所有会写持久状态的操作必须带 `idempotencyKey`（见 §1）；重复请求返回原结果（含首次 `recordId/version/revisionId`）；写请求缺 key → `E_VALIDATION`。`expectedVersion` 仍用于并发冲突（两者互补：key 防重试重复，version 防并发覆盖）。
- **事件驱动写入的 key 映射（B4）**：事件处理时 `idempotencyKey = "evt:" + characterId + ":" + consumerId + ":" + eventId + ":" + opSuffix`（如 `mem:1`）；`eventId` 必填且重试不变；详见 `event-spec.md` §3.1。
- **事务**：单条记录写入（append 新版本 + revision + 索引更新）原子提交；多记录操作（share.approve 等）用临时文件批量提交/rename + 失败回滚；跨模块由 Core 事件重试补偿，Memory 层不写 Emotion/Relationship 文件。
- **一致性检查**：每次写后校验（版本递增、记录可读、索引条目）；失败回滚临时提交并返回 `E_STORAGE`。

## 11. 与旧工具/旧路由的兼容映射

| 旧 | 新调用（适配器） | 说明 |
|---|---|---|
| `mind_remember` | `remember(ctx,{content,type:args.tags? no...})` | 旧 `level/tags/source` 保留在 legacy/fields；不把 tags 当 type；source→legacy.source，sourceType unknown |
| `mind_recall` | `recall(ctx,{query,topN})` | 纯读；旧输出文本由适配器渲染 |
| `mind_find`/`mind_read` | raw archive 查询（保留旧 ref） | 原文柜仍在 raw；不改 ref |
| `mind_diary_write/read` | `diary.write/read` | 写入新 records（type Diary）；旧日记已在迁移中转换 |
| `mind_stats` | `stats` | 旧字段映射 |
| `mind_consolidate` | `consolidate(ctx,{apply:true,candidateIds})` | 旧工具名保留但改为非破坏式；候选来自 deduplicate |
| `/dsh-mind-sea/*` | 新服务 API + ctx | 加鉴权；旧路径兼容响应格式在迁移后保留（细节在迁移契约） |
