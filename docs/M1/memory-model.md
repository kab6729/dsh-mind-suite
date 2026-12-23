# memory-model

- M1 设计稿；仅设计，未实现。
- 兼容原则：旧字段一律保留在 `legacy` 中；无法确认的值用 `null`/`"unknown"`，不臆造。
- 关联文档：`memory-api.md`（操作）、`access-matrix.md`（权限）、`migration-contract.md`（旧→新映射）、`event-spec.md`（事件）。

---

## 1. 标识与通用约定

| 字段 | 格式/约束 |
|---|---|
| `character_id` | `^[a-z0-9][a-z0-9._-]{1,39}$`；现行值见决策 D-01（**待确认**；设计示例用 `xiyue`） |
| `entry_id` | `^[a-z0-9][a-z0-9._:-]{1,63}$`；示例：`dsh-main`、`android-pet`、`qq-private-3756999899`、`bilibili`；旧数据归属未知时不分配 entry：进入 `quarantine`（见 §2.4 与 D-03） |
| `record_id` | 新记录建议 `m_<uuid>`；旧 id 原样保留（`n...`），不重编号 |
| `relation_id` | `r_<uuid>`（旧边新生成，不重编号旧节点） |
| `revision_id` | `rev_<uuid>` |
| `share_id` | `sh_<uuid>` |
| `id` 约束 | `^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$`（仅校验新写入；旧 id 合法保留） |
| 时间 | 所有新字段用 Unix 毫秒（JS/Python 均可）；**旧数据的时间字段在 `legacy` 中原样保留**（原 `created/updated` 为 Unix 秒，映射时转毫秒并记录原值）。`createdAt` 如原值缺失 → `null`，不用迁移时间冒充。 |
| 字符串长度 | `content` 不设 200 字限制（上限配置，默认 16,384 字符；超限拒绝不截断）；`summary` ≤ 2000；`tags` 单标签 ≤64 字符、≤32 个。旧数据不改文本。 |
| 空值 | 未知一律 `null`（数值）/`"unknown"`（枚举）；禁止推断填充。 |

---

## 2. `MemoryRecord`

```ts
interface MemoryRecord {
  id: string;
  characterId: string;
  sourceEntryId: string | null;     // entry 域必须非空；shared 保留来源入口可空（旧数据）；quarantine/system 可为 null
  sourceSessionId: string | null;

  type: string[];                    // 多标签；可为空（见 classified 规则）
  classificationStatus: "classified" | "unclassified" | "pending"; // 旧数据=unclassified
  tags: string[];

  content: string;                   // 原始正文
  summary?: string;                  // 派生摘要，不得覆盖 content
  summaryOf?: string[];              // 摘要来源 record id（摘要必须回链）

  sourceType:
    | "user_statement" | "observed_event" | "external_source"
    | "model_inference" | "user_import" | "system_generated"
    | "unknown";
  confidence: number | null;         // 0..1；未知 null（不用 0.5 表示“没底”）
  importance: number | null;         // 0..1；未知 null

  privacyScope: "entry" | "shared" | "system" | "quarantine";
  sensitivity: "normal" | "sensitive" | "restricted" | "unknown";

  status: "active" | "archived" | "disputed" | "corrected" | "expired" | "pending";
  supersededBy?: string | null;      // 被修正/合并到的记录 id（可空）
  sourceRecordIds?: string[];        // 合并/摘要/共享来源；旧数据无 → 省略/null

  validFrom: number | null;          // ms，未知 null
  validUntil: number | null;

  createdAt: number | null;          // ms（旧节点 created*1000；原值留在 legacy）
  updatedAt: number | null;
  version: number;                   // 从 1 开始；每次变更 +1

  rawArchiveRefs?: string[];         // 原文柜记录引用（可选）
  metadata?: Record<string, unknown>; // 受限扩展（如 Diary 的 mood/label；不得超过 4KB）
  legacy?: LegacyMetadata;           // 旧数据迁移元数据（见下方完整定义）
  provenance?: {
    method: "tool" | "event" | "import" | "migration" | "system";
    requestId?: string;
    eventId?: string;
  };
}
```

### 2.0.1 `LegacyMetadata`（C7 正式定义）

```ts
interface LegacyMetadata {
  // 来源定位（记录迁移自哪里；不改变原值）
  sea?: string;                      // 旧识海名：xiyue/global
  sourceGroup?: "xiyue" | "global" | "root" | string; // 旧数据分组；root=根级遗留
  rootFile?: string;                 // 根级遗留文件相对路径（如 mind/mind_graph.json）
  sourceFile?: string;               // 原始文件相对路径（日记/原文等）
  lineNo?: number;                   // 原始文件行号（1-based，仅日志/原文/日记）
  // 节点旧字段（原样保留；不当作新语义）
  level?: "core" | "important" | "normal" | string;
  weight?: number;
  hits?: number;
  raw?: string;
  source?: "owner" | "self" | "group" | "web" | string;
  createdAtSec?: number;             // 旧 Unix 秒；新字段用 ms
  updatedAtSec?: number;
  // 日记旧字段
  timeText?: string;                 // 旧时间字符串 YYYY-MM-DD HH:mm（不可解析时保留）
  mood?: string;
  name?: string;                     // 旧命名（如节点 name/label，若有）
  // 关系旧字段
  tag?: string;                      // 旧边 tag
  originalWeight?: number;           // 旧边 weight
  fromSea?: string;                  // 旧边来源 sea
  // 迁移判定/标记
  proposedSource?: string;           // 迁移时记录的原属建议（仅参考，不作为权限）
  duplicateId?: string;              // 跨文件 ID 冲突时（冲突未解决前不得迁移）
  migrationFlags?: string[];         // "unclassified","source-unknown","quarantine","dangling" 等
  extra?: Record<string, unknown>;   // 其它未映射原字段（不得丢）
}
```
约束：`legacy` 只增不改（迁移后不再写）；不得用 `legacy` 作为权限判断依据（权限只看 `privacyScope/sourceEntryId` 等新字段）；未知字段放 `extra`，不能丢弃。旧字段与新字段冲突时，以新字段为准，旧值保留在 `legacy` 供对账。

### 2.1 `type`（多标签，可扩展）
建议词表（来自方案）：
`Identity`, `Semantic`, `Episodic`, `Relational`, `Emotional`, `Procedural`, `Preference`, `Goal`, `Diary`, `Reflection`。
- 一条记录可有多个；**不要求唯一**；`type: []` 合法，此时 `classificationStatus` 必须 `unclassified`/`pending`。
- `classificationStatus`：`classified`（至少一个有效 type 且有判定来源）/`unclassified`（旧数据或未判定）/`pending`（待模型/人工）。不得把 `level` 直接映射成 `type`。
- 新类型允许扩展（大小写不敏感的唯一 tag 风格字符串），写入前登记在词表配置；未知 tag 保留不丢。

### 2.2 `sourceType`（与旧 `source` 严格分离）
- 旧 `source` 只有 owner/self/group/web，**不足以判定** `sourceType`；迁移时一律 `unknown`（除非人工给定规则）。旧值存 `legacy.source`。
- `model_inference` 必须可识别，不得写入 `user_statement`；`system_generated` 用于系统生成摘要/规则，`user_import` 用于显式导入。
- `confidence` 对推断才必填；未知写 `null`，不得默认高置信。

### 2.3 状态机（不物理删除）
```text
active ──archive──> archived ──restore──> active
active ──correct──> corrected ──restore──> active
active ──dispute──> disputed ──resolve──> active|corrected|expired
active ──merge──> archived (supersededBy=canonicalId)  [原记录保留、可读]
任意 ──expire──> expired（仍可读）
```
- 禁止 API 直接删除正文；`delete` 仅软删除（`status=archived` + `deletedAt`? 若需可加 `metadata.deleted`；原始内容保留在版本历史与备份），硬清除只能走离线备份策略并由 owner 决定（不在 Memory API 内自动执行）。
- **创建规则（B2 澄清）**：`remember`/`diary.write` 等创建操作写入 `version=1` 的完整记录快照，并**同时写入一条 `changeType="create"` 的 MemoryRevision**（含创建者 ctx、来源、`revisionId`）；API 返回 `{record, revisionId}`。不存在“创建不写 revision”的分支。`MemoryRevision` 只覆盖 MemoryRecord 的变更；关系的创建/移除由 `relations.jsonl` 的版本行与事件记录审计，不写 MemoryRevision。
- `update`：追加新版本（`version+1`），旧版本保留在 `records.jsonl` 历史行中；`revisions.jsonl` 记录差异与原因。
- `merge`：不删除来源；被合并记录 `status=archived` + `supersededBy=canonicalId` + 关系 `merged_into`；规范记录可保留或生成摘要记录（`sourceRecordIds`）；原文仍可读。
- `split`：新记录 `sourceRecordIds=[oldId]`，旧记录保留并 `supersededBy` 指向拆分后主记录或标注 `metadata.split`。

### 2.4 `privacyScope` 语义
| 值 | 读 | 写 | 说明 |
|---|---|---|---|
| `entry` | 仅 `sourceEntryId` 对应入口 + owner/admin | 该入口经 Memory API；不能写别的 entry | `sourceEntryId` 必须非空，否则 `E_VALIDATION` |
| `shared` | 该 character 下所有已注册入口（按 allowedScopes） | 只能通过 `share.approve` 产生的共享副本/共享记录；入口不能直接写 | 必须能从 `sourceRecordIds` 回溯原记录 |
| `system` | 所有入口（只读）；模块可读 | owner/admin 或系统初始化 | 不含用户私有经历；不得被普通 consolidation 改写 |
| `quarantine`（待审隔离域，B3） | **仅 owner/admin**；任何入口（含旧 allowlist）默认不可读 | 仅迁移/导入/管理员（owner/admin）；不可由普通 `remember` 写入 | 用于旧数据未知归属/待审；`sourceEntryId` 必须为 null；不得伪装为普通 entry；只能经 owner/admin 的 `migration.review` 显式改到 `entry/shared/system` 并留 revision/审计 |

- 一个记录的 `privacyScope` 是**权威**；索引/缓存/摘要必须继承同一 scope（不得通过共享摘要泄露私有内容）。
- **敏感性规则（B7）**：`sensitive` 记录不得自动共享/不得自动导出；`restricted` 记录仅 owner/admin 可读，**默认永不进入普通模型上下文/公共检索/共享候选/普通导出**（如未来需要特殊处理，另立受控流程，不走普通上下文注入例外）；`unknown` 按 `sensitive` 的最严默认处理（不得自动共享/外发）。
- 共享撤回：`share` 状态 `revoked`；由该共享产生的 `shared` 记录/派生摘要必须不可再读（可 `status=archived` 或 `revoked` 标记），源私有记录不变；索引/缓存按 scope epoch 失效。

---

## 3. `MemoryRelation`

```ts
interface MemoryRelation {
  id: string;
  characterId: string;
  fromId: string;
  toId: string;
  relationType: string;       // 可扩展；旧边一律 "related_to"
  directed: boolean;          // 旧边 false
  weight: number | null;      // 旧边保留 0.6；未知 null
  sourceRecordId?: string | null; // 证据来源
  confidence?: number | null;
  createdAt: number | null;   // 旧边无 → null（不伪造）
  updatedAt?: number | null;
  version: number;
  status: "active" | "disputed" | "removed";
  legacy?: { tag?: string; originalWeight?: number; fromSea?: string; };
}
```
建议关系类型（可扩展）：`related_to`（旧默认）、`mentions`、`part_of`、`caused_by`、`evidenced_by`、`emotion_linked`、`relationship_linked`、`goal_linked`、`reflects`、`merged_into`、`shared_from`、`supersedes`。
- `unlink` 不物理删除：`status="removed"`（保留审计）；旧边迁移为 `related_to`，绝不自动推断为因果等更具体语义（方案 §11）。
- 查询必须按 ctx 过滤：关系任一端点不可读时，该关系对调用方不可见（除非管理员）。

---

## 4. `MemoryRevision`（不可变审计）

```ts
interface MemoryRevision {
  id: string; characterId: string; memoryId: string;
  previousVersion: number; newVersion: number;
  changeType: "create" | "edit" | "correction" | "merge" | "split" | "archive" | "restore" | "classify" | "relate" | "unlink" | "conflict_resolve" | "share" | "revoke" | "delete_soft" | "quarantine_review";
  reason?: string;
  sourceEventId?: string;
  actorContext: MemoryAccessContext;
  diff?: unknown;            // 仅变更字段的 JSON patch 或摘要（不复制整条大记录）；敏感字段脱敏
  createdAt: number;
}
```
- 只追加、不可改；`revisions.jsonl` 一行一条；可用于 `revision.list`、`restore` 与审计。
- `restore` 不是“删掉历史重新开始”：追加一条新版本（内容回到旧版本）并写 revision，历史全保留。

## 5. `MemoryShareRecord`

```ts
interface MemoryShareRecord {
  id: string; characterId: string;
  sourceEntryId: string; sourceMemoryId: string;
  targetScope: "shared";
  status: "private" | "candidate" | "approved" | "rejected" | "revoked";
  sensitivity: "normal" | "sensitive" | "restricted" | "unknown";
  decisionReason?: string; approvedBy?: string;
  createdAt: number; decidedAt?: number; revokedAt?: number;
  sharedRecordId?: string;  // approved 后产生的 shared 记录 id
  version: number;
  legacy?: unknown;
}
```
- 状态变更只追加新版本/新行（保留审批历史）；`revoked` 后禁止未来读取并触发缓存/派生摘要失效；原始私有记录不删。
- 审批人：owner（或 owner 明确授予的 policy）；来源入口可以在任何时刻撤回自己提出的共享。

## 6. `MemoryConflict`

```ts
interface MemoryConflict {
  id: string; characterId: string;
  recordIds: string[];            // 冲突双方（或多方）
  conflictType: "fact_conflict" | "preference_change" | "contextual_difference" | "source_credibility" | "temporal_change" | "unknown";
  status: "open" | "resolved" | "undecidable" | "dismissed";
  evidence?: string[];            // 相关 record/event id
  resolution?: { chosenRecordIds?: string[]; action?: "prefer_a"|"prefer_b"|"keep_both"|"contextual"|"mark_unknown"; reason?: string; decidedBy?: string; decidedAt?: number };
  createdAt: number; updatedAt: number; version: number;
}
```
- 存储：`characters/<cid>/memory/conflicts.jsonl`（append-only；只追加新版本行）。
- 冲突不能以删除旧记录解决：被修正的旧记录 `status=corrected` 或保留并标注冲突关系；未解决保持 `disputed`。

## 7. 存储契约（物理）

```text
$DSH_HOME/mind/v2/
  manifest.json
  characters/<character_id>/memory/
    records.jsonl        # 每次写入=一行完整记录快照(含 version)；当前=每 id 最高 version
    relations.jsonl      # 同上（关系状态）
    revisions.jsonl      # MemoryRevision，仅追加
    shares.jsonl         # MemoryShareRecord 版本行
    conflicts.jsonl      # MemoryConflict 版本行
    access.log.jsonl     # 访问/拒绝/共享审批/管理操作审计（敏感字段脱敏）
    raw/<entry_id>/<session_id>/<YYYY-MM-DD>.jsonl   # 不可变原文（追加）
    indexes/             # 派生（byId/byTag/byType/byEntry/时间）；可重建
```

- **append-only + 版本**：`records.jsonl` 不原地改写；每个变更追加新版本行；逻辑状态取同 id 最高 version。压缩（compaction）是离线维护操作：把完整历史移到 `history/` 归档并写新文件，必须保留全部旧版本，不得丢历史。
- **并发**：单写者（每 character 的写锁 + 服务内队列）；写操作带 `expectedVersion`（更新类）；不匹配返回 `E_VERSION_MISMATCH`；批量事务用“临时文件 + rename”写批次并 fsync；读用最新已提交快照。
- **索引**：`indexes/` 可重建，不作为权威；删除/重建不得影响 records。
- **原文柜**：`raw/` 行含 `{rawId, characterId, entryId, sessionId, seq, side, time, content, sourceHash}`；**追加不可变**；旧 ref（`YYYY-MM-DD:line:session`）通过 `rawRef` 索引兼容（迁移契约）。
- **审计**：`access.log.jsonl` 至少记录：actor ctx、op、recordIds、scope、allow/deny、reason、time；不得记录完整敏感正文（可记录 hash/id）。
- **字段演化**：manifest 带 `schema_version`；新增字段必须向后兼容（旧记录缺省=null/unknown）；不兼容变更走 migration。

## 8. 旧字段映射（摘要；详见 migration-contract.md）

| 旧 | 新 |
|---|---|
| `nodes[].id` | `id`（原样） |
| `nodes[].text` | `content` |
| `nodes[].level` | `legacy.level`（**不**直接变 `type`；旧层级保留） |
| `nodes[].tags` | `tags`（`?` 保留） |
| `nodes[].source` | `legacy.source`；`sourceType="unknown"` |
| `nodes[].created/updated`（秒） | `createdAt/updatedAt`（毫秒，转换）；原值留 `legacy` |
| `nodes[].weight/hits/raw` | `legacy.weight/hits/raw`；`importance/confidence=null` |
| `privacyScope` | 旧数据默认 `quarantine` + `sourceEntryId=null`（待审隔离域，B3）；仅 owner/admin 经 `migration.review` 放行到 entry/shared/system；不得自动 shared |
| `edges[]` | `MemoryRelation{relationType:"related_to",directed:false,weight,legacy.tag}` |
| diary 行 | 新 MemoryRecord：`type:["Diary"]`，`metadata:{mood,label?}`，`legacy.timeText/mood`，`createdAt` 按本地时区解析 |
| chat 行 | 不转 MemoryRecord；进入 `raw/`（保留旧 ref 兼容） |
| config/bindings | 迁移为 v2 config/entries 注册；旧文件保留只读 |

## 9. 设计约束检查

- 不删原始节点：由状态机 + append-only + revision 保证（M2 测试验证）。
- 摘要回链：`summaryOf` 必填于摘要记录；无来源不生成摘要。
- 多标签：`type` 数组；无强制唯一类。
- 来源可追溯：`sourceType`/`provenance`/`sourceRecordIds`/`rawArchiveRefs`/`legacy`。
- 域隔离：`privacyScope` + `sourceEntryId` 字段 + API/Store 过滤（`access-matrix.md`）。
