# migration-contract

- M1 设计稿；**不执行迁移**。本轮只定义契约；M3 才在隔离副本上实施，且正式切换需用户批准。
- 数据模型/API/权限见 `memory-model.md`、`memory-api.md`、`access-matrix.md`；风险清单见 `M0-migration-risk-report.md`。

---

## 1. 基线（迁移前必须重新采集）

迁移时的正式基线必须**重新读取**当前运行数据（方案 §9.1；旧备份仅作参考）：

| 数据 | 2026-12-23 快照值 | 来源 |
|---|---|---|
| `mind/seas/xiyue` 节点/边 | 57 / 99 | `backup/xiyue/inventory.json`、`backup/t0-b-.../manifest.json` |
| xiyue 日记 / 原文柜 | 14 行 / 4 文件 44 行（2 会话目录） | 同上 |
| `mind/seas/global` | 1 节点 / 0 边 | 同上 |
| 根级遗留 `mind/mind_graph.json` / 根日记 | 35 节点 / 68 边 / 5 行 | 运行态 M0 读取 |
| `heart/seas/xiyue` log/pulse/state | 440 行 / 4 行 / 14,469 B | `backup/t0-b-...` |
| `heart/seas/global` | 591 行 / 30 行 / 19,400 B（活数据） | 运行态 |
| `heart/diary` | xiyue 13 行 / global 2 行 | 运行态 |
| `roles/` | 5 文件 | `backup/t0-b-...` |
| `mind/profiles/` | global.md（5115 B） | `backup/xiyue/export.json` |
| `fatfish-pet/` | soul.json / persona.md / qq-style.md / pet/ | `backup/t0-b-...` |

**前置**：M3 前再次完整备份并校验（`backup` API 或离线等价步骤）；迁移窗口内冻结写入者（stop 夜间巩固/启动补跑/FatFish 更新/QQ 等，或先启用写锁）。

---

## 2. 迁移目标与不做的事

- 目标 store：`$DSH_HOME/mind/v2/`（schema_version `1`，manifest 记录迁移 id）；**旧树 `$DSH_HOME/mind/` 保持原样**（切换后只读归档）。
- 不在迁移中：
  - 修改旧文件（读取只）；
  - 删除任何旧数据；
  - 将旧 `level` 自动变 `type`；
  - 给未知数据补 `sourceType`/`confidence`/`privacyScope=shared`；
  - 将根级遗留数据自动并入 xiyue；
  - 把心潮数据并入 Memory（Emotion 另行按 M4 迁移；本次仅建立引用/归档索引）。
- **禁止**：直接在原始数据上试验迁移；仅比较数量；丢无法分类记录；摘要替代原文；无来源映射的合并；覆盖原始配置；凭据进报告/公共存储。

---

## 3. 字段映射（旧→新）

### 3.1 `mind/seas/xiyue`、`mind/seas/global` 节点

| 旧字段 | 新字段 | 规则 |
|---|---|---|
| `id` | `id` | 原样保留；不重编号 |
| `text` | `content` | 原样；不得截断/改写 |
| `level` | `legacy.level`（**不**进 `type`） | `type=[]`、`classificationStatus="unclassified"`；`importance=null`（不臆造）；可另行人工/模型分类（M1 决定前不做） |
| `tags` | `tags` | 原样；`?` 保留 |
| `source` | `legacy.source`；`sourceType="unknown"` | 不把 owner 自动等同 `user_statement`（D-14 待确认） |
| `created`(秒) | `createdAt=秒*1000`；`legacy.createdAtSec` | 转换并保留原值；若缺失→null |
| `updated`(秒) | `updatedAt=秒*1000`；`legacy.updatedAtSec` | 同上 |
| `weight` | `legacy.weight` | `importance`=null（不自动 0..1 归一） |
| `hits` | `legacy.hits` | 原值 |
| `raw` | `legacy.raw` | 原样（≤80 字已是旧值，不改） |
| （无） | `characterId` | 由迁移配置 `targetCharacterId` 提供（D-01 确认后）；不猜测 |
| （无） | `sourceEntryId` / `privacyScope` | **默认 `sourceEntryId=null`、`privacyScope="quarantine"`（待审隔离域，B3）**；不伪装成普通 entry；D-03 确认后再由 owner/admin 经 `migration.review` 放行到 entry/shared/system；`legacy.proposedSource` 可记录来源 sea（xiyue/global/root）仅作参考 |
| （无） | `sensitivity` | `"unknown"`（不默认 normal） |
| （无） | `status` | `"active"`（保留原语义） |
| （无） | `confidence` | `null` |
| （无） | `validFrom/Until` | `null` |
| （无） | `version` | 1 |
| （无） | `sourceRecordIds` | 无 |
| （无） | `legacy.migrationFlags` | 例如 `["unclassified","source-unknown","quarantine"]` |

- 根级遗留 `mind/mind_graph.json`：同规则，`legacy.rootFile="mind/mind_graph.json"`、`legacy.sourceGroup="root"`、`sourceEntryId=null`、`privacyScope="quarantine"`（独立分组，不与 xiyue 合并），保留原节点 id；等 owner 审阅后决定放行归属。
- 若旧数据 id 冲突（x 个文件间重复 id）：**默认暂停迁移（E_CONFLICT）**，输出冲突清单（文件路径/行/原 id/哈希），**不允许自动选择“第一个”或自动重编号**；只能由用户/审查方给出解决规则后继续（规则需写入 migration-report）。

### 3.2 边 `edges[]`

| 旧 | 新 | 规则 |
|---|---|---|
| `[from,to,weight,tag]` | `MemoryRelation`：`relationType="related_to"`、`directed=false`、`weight=原值`、`legacy.tag=原 tag`、`sourceRecordId=null`、`confidence=null`、`createdAt=null`、`status="active"`、`version=1` | **不推断更具体语义**（方案 §11）。`from/to` 必须都能在新 records 找到；否则列入 orphans 报告并保留 raw edge 于 `legacy` 附件（不丢）；若旧图存在悬空边，原样保留记录 + 标记 `dangling` |

### 3.3 日记
- `mind/seas/<sea>/diary/riji.jsonl`（`{时间,心情,内容}`）→ 新 MemoryRecord：
  - `id = "diary:" + <稳定源标识>`（或迁移生成唯一 id；旧记录无 id，需可追溯：`legacy.sourceFile`+行号）；`type=["Diary"]`、`classificationStatus="classified"`、`content`、`metadata={mood}`、`legacy.timeText=原时间`、`legacy.mood=原心情`；
  - `createdAt`：按迁移时区配置解析 `YYYY-MM-DD HH:mm`（默认 Asia/Shanghai；原字符串保留在 `legacy.timeText`；无法解析→null 并标记）；
  - `sourceType="unknown"`；`privacyScope="quarantine"`、`sourceEntryId=null`（待审；同 §3.1）；`status="active"`；`version=1`；`sourceRecordIds=[]`。
- `heart/diary/<sea>.jsonl`：**不并入 Mind Diary**（心潮日记属 Emotion，M4 处理）；不写入 MemoryRecord、不混域名；只在 `heart` 只读索引中记录引用/哈希/行数。统一检索视图中必须显式区分 **Mind Diary（type=Diary，MemoryRecord）** 与 **Heart Diary（来源 heart/diary，只读视图，不属于 MemoryRecord）**，不得仅因同名“日记”合并。

### 3.4 原文柜 `chat/**`
- 不转 MemoryRecord；逐行转入 `memory/raw/<sourceGroup>/<sessionId>/<date>.jsonl`（sourceGroup 为 xiyue/global/root 等来源分组）（保持原行字段 `时间/侧/序号/内容` + `rawId`、`legacyRef`、sourceHash）；原 `ref` 格式 `YYYY-MM-DD:line:sessionId` 必须继续可解析（兼容索引 `legacyRef`）。
- **旧 ref 兼容验收（逐项）**：旧文件路径 `seas/<sea>/chat/<sessionId>/<YYYY-MM-DD>.jsonl` 原样映射到 `raw` 的日期文件；**行号按原文件物理行 1:1 保留**（不排序、不过滤空行、不合并、不裁剪正文；换行/编码保持）；对每个旧 ref 验证：解析出相同 session/date/行号 → 找到对应行 → 内容/字段/哈希与源行一致；若 v2 采用新存储格式，`legacyRef` 必须保存在该 raw 行内并可从旧 ref 反查；验收遍历所有旧 ref，不只比文件数量。
- 保留原文件作为只读证据（`v2` 仅引用）；不改写原行。

### 3.5 配置/绑定/profile
- `mind/config.json` → v2 配置（只迁移显式存在的键；未知键保留在 legacy config 备份中；**不**把默认值写死覆盖）。
- `bindings.json` → entries 注册映射：为当前唯一绑定 `qqbot-private-3756999899 → xiyue/global` 建立 entry（名称 D-04 待确认）；旧数据的授权放行由 D-03 决定，未审查前默认在 `quarantine`，**不设默认 legacy allowlist**（owner 可通过 `migration.review` 逐组放行）；
- `profiles/global.md`：人格数据源之一，**不在此次迁移中裁定**（P5/D-05）；作为 Persona 迁移输入保留，原文件不改。
- `roles/`、`fatfish-pet/`：保留原样；人格统一在 M4（P5 确认后）；本次仅纳入备份与校验。
- **配置快照与完整备份分离（继续执行）**：`backup/xiyue/` 仅是配置快照（不含记忆正文）；`backup/t0-b-*/` 是完整数据备份；二者不可互相替代。迁移输入只读；敏感配置（`heart/config.json` 凭据字段）留在受保护的 `sensitive/`，不进入普通 v2 Memory、报告或普通导出。

### 3.6 心潮数据（heart/）
- `heart/seas/<sea>/{state,log,pulse}`、`heart/diary/*`、`heart/config.json`：**归属 Emotion/FatFish**；M3 不转成 MemoryRecord；只建立**只读引用索引**，不复制正文到 memory records；Emotion 正式切到 EmotionStore 时（M4）另立子迁移（备份/回滚同规范）。
- **心潮引用索引契约（B 修订）**：每条索引记录至少含 `{refId, kind:"heart_state|heart_log|heart_pulse|heart_diary|heart_config", sourcePath, sourceSha256, bytes, lineCount?, dataVersion(=sourceSha256 或内容版本), indexedAt, readerModule:"Emotion", invalidation}`；索引本身不成为 MemoryRecord，不参与 Memory 的共享/导出；原文件变化时（sha256/lineCount 改变）索引必须标记 `stale` 并按需重建，不得继续展示旧内容为当前；统一检索视图返回时应带来源类型（Mind/Heart）与 `stale` 标记。
- 凭据不进入任何迁移报告/日志；`heart/config.json` 的敏感字段在迁移中仅按原样留在原位置（不进 v2 memory）。

### 3.7 无法判断的数据
- 一律保留原值，`legacy` + `legacy.migrationFlags` 标注；进入 `pending-review` 报告。不得用模型“补全”为事实字段；后续可由人工/模型分类，但写回要走 revision/审计。

---

## 4. 迁移步骤（M3；全部在隔离副本）

1. **冻结与备份**：停止/冻结写入者（或锁定）；重新创建完整备份并校验（manifest/sha256）；记录基线计数/哈希。T0-B 备份仅作参考。
2. **只读扫描**：读取 v1（`mind/seas/**`、根级遗留、diary、chat、config、bindings、profiles、roles、heart 引用）并产出 source manifest + 数据清单（计数/哈希）。
3. **建 staging**：在 `$DSH_HOME/mind/v2-staging/` 生成 v2（或项目工作区审计副本），写入 `manifest.json`（schema_version、migration_id、来源哈希）。
4. **转换**：按 §3 映射；ID 保持；无法确认字段按 unknown/null；边→related_to；日记/chat/根级处理；冲突/异常进入报告。
5. **对账**：
   - 数量：节点/边/日记/原文柜行/根级；
   - 内容：逐条文本/哈希（归一化？不对文本做归一化，应字节/UTF-8 等值）；
   - 元数据：tags/source/created/updated/weight/hits/raw；边端点；ref；日记时间/心情；
   - 报告任何差异（diff）；失败即停。
6. **功能验证（隔离环境）**：按 `test-plan.md` 运行；权限/共享/检索/冲突/归档/回滚；旧工具兼容适配。
7. **评审**：输出 `migration-report.md`（数量+内容+元数据+关联+异常+diff）、未分类清单、ID 映射（旧 id→新 id；节点 id 不变时注明）、回滚包清单；用户/审查方确认。
8. **切流（需用户批准）**：先保存切流前完整备份；将 `mind/v2` 置为活跃（manifest 指针）；旧 `mind/v1` 保留只读，不删；保留旧插件兼容适配层；验证首个会话/工具/入口。
9. **回退**：见 §5；任何验收失败立即回退，不修补数据。

---

## 5. 兼容、切换与回滚

### 5.1 兼容层（M2 实现）
- 旧工具名/参数（`mind_remember/recall/find/read/diary_*/stats/consolidate`）→ 新 API（适配器）；旧 `mind_recall` 变纯读（不再加 weight/hits）；`mind_consolidate` 变非破坏式（候选合并/归档，绝不删）。
- 旧 HTTP `/dsh-mind-sea/*`：保留路径响应兼容（迁移后映射 v2 + ctx）；**新增加鉴权/上下文**；匿名请求拒绝（403/401）。
- 旧 `${ref}` 原文引用格式继续可用（raw legacy ref 索引）。
- `bindings.json` 读取兼容；新 entries 注册表为权威；旧 profile 文件保留至 Persona 统一后。
- 旧 `mind_find/mind_read` 继续读 raw archive（如果 v2 切换后 raw 指向 v2 副本，需保证 ref 等价与行号；否则保留旧 raw 文件只读并让 find/read 继续查旧文件——本设计选择：v2 `raw/` 复制旧 chat 并保留 legacyRef，旧文件不删；适配器按 ctx 查 v2）。

### 5.2 切换与保留
- 切换只改“活跃 store 指针”（manifest/配置），**不改旧文件**；旧树可完整回滚。
- `mind/config.json`/`bindings.json`/`profiles`/`roles`/`heart` 不在 M3 被改；仅 v2 manifest 记录其 legacy 引用与哈希。
- 切换后：旧写路径（夜间巩固、FatFish `rememberMind`、旧 HTTP 写接口）必须已在 M2/M3 被替换或禁用；若未完成，不允许切换。

### 5.3 回滚（B6：不得丢切换后的新数据）

- 触发条件：任何验收失败/运行异常/用户要求。
- 回滚步骤：
  1. 停新服务/暂停写入；确认无进行中的 v2 事务；**先对 v2 当前目录做一次完整备份**（含 manifest/checksums；不删 v2）。
  2. 将活跃指针切回 v1（原 `mind/` 未动）；恢复/确认旧插件配置与绑定；用迁移前备份校验旧文件 SHA-256；启动旧路径。
  3. 记录回滚报告（时间、原因、v2 目录位置、v1 状态、未完成操作）。
- **v2 新增数据的保全（强制）**：
  - 回滚后 v2 目录**不删除、不覆盖**；`manifest.json` 记录 `cutoverAt`（切流时间）与 `cutoverId`。
  - 切流后的新增/变更通过 v2 各 append-only 日志识别；提供 `export(since=cutoverAt)`（admin/owner）导出**增量包**。**覆盖范围必须包含全部状态变化**：新增/更新/软删（归档/恢复）记录版本、所有 revision（create/edit/correction/merge/split/archive/restore/classify/relate/unlink/conflict_resolve/share/revoke/delete_soft/quarantine_review）、relations（含 removed）、shares 的 propose/approve/reject/revoke 版本、conflicts、raw 原文新增行、sensitivity/privacy/status 变更、日记记录及派生索引（索引可带可重建标记）。导出使用各日志的提交顺序/游标与时间（cutover watermark），并对每个日志记录 `lastSeq/lastOffset`；manifest 带 schema、cutoverAt、各文件 sha256、counts、watermark。导出包必须可独立验证，**删除/撤回/权限变化必须能按原顺序重放**，不能只导 records。
  - 增量包可在**再次升级到 v2 时重新接入**（按原 id/版本/日志顺序导入；幂等；不得覆盖旧 id；冲突进报告）；重放必须覆盖删除/撤回/权限变化（例如 revoked share 仍为 revoked、archived 仍为 archived、restricted 仍为 restricted），不得把已撤回权限恢复为开放；导出/接入前后用哈希与状态对照验证。
  - 回滚不得因为“旧系统看起来正常”而删除 v2 或跳过增量导出；在回滚报告中列出 v2 增量清单/数量/导出路径与校验结果。
- 若 v2 在切换期间只读/未产生新数据，也需在报告中明确“增量=0”并给出扫描证据。
- 回滚不需重写旧数据；旧文件 SHA-256 对照迁移前 manifest 验证一致。

## 6. 覆盖 M0 风险的对照

| M0 风险 | 本契约处理 |
|---|---|
| R1 破坏性巩固 | M2 非破坏式；旧数据迁移前冻结；不运行旧 consolidate 于迁移副本 |
| R2 截断/边残留 | 新模型无硬 5000；旧数据截断风险在冻结后不触发；迁移后不再截断 |
| R3 多写者无锁 | 切换前必须替换 FatFish 直写/旧 HTTP/夜间巩固；v2 单写者 + 版本 |
| R4 无 schema/迁移记录 | v2 manifest/schema_version + migration id + 报告/回滚包 |
| R5 入口归属未知 | 统一 `privacyScope="quarantine"`、`sourceEntryId=null`（D-03 放行规则）；普通入口不可读；不自动 shared；只有 owner/admin 的 `migration.review` 放行 |
| R6 ID/关系丢失 | id 原样；边→related_to 全量；orphan 报告；不自动重编号 |
| R7 sourceType 缺失 | unknown；不臆造；legacy 保留 |
| R8 三套存储未关联 | full backup；raw 独立；heart 只读索引；统一检索视图引用不混写 |
| R9 根级遗留 | 独立 `legacy.sourceGroup="root"` 分组进入 quarantine，不遗漏、不并入 xiyue |
| R10 FatFish 第二写者 | 迁移契约要求切换前改经 API；不能在未替换时切流 |
| R11 HTTP 无鉴权 | 新 API ctx；旧路由切流后加鉴权；不匿名写 |
| R12 活数据漂移 | 冻结写入窗口 + 重新备份；diff 记录 |
| R13 凭据/隐私 | 凭据不迁移、不导出；备份 `sensitive/`；报告/日志脱敏 |
| R14 兼容 | 适配器保留旧工具/HTTP/ref/bindings；验收清单覆盖 |

## 7. 验收（迁移报告必须包含）

- 数量/内容/元数据 逐项 diff（0 未解释差异）；
- 边映射完整性与 dangling/orphan 清单；
- 无法分类/未知归属清单及保留情况；
- 旧文件未改的校验（sha256 前后一致）；
- 隔离域/共享/撤回/授权测试结果；
- 检索/回顾/召回抽样（只读、权限过滤）；
- 备份/verify/rollback 演练结果；
- 重复执行幂等性/并发测试结果；
- 用户决策记录（D-01/03/04/05/14 等）。

## 8. 禁止与停点

- M1 不做迁移；本轮仅契约。
- M3 前需用户批准 M1/M2 与正式切换；迁移中任何数据丢失/无法解释差异均**停止**并回滚，不继续。
