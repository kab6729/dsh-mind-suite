# M0-migration-risk-report

- 日期：2026-12-23；只读审查 + 已有备份核对；**未执行迁移**。
- 备份基线：
  - 完整备份 `工作/backup/t0-b-20261223-2325/`（44 文件 / 706,227 字节；`manifest.sha256` 48/48 通过）
  - 配置快照 `工作/backup/xiyue/`（9 项校验通过）
  - 数据备份含 xiyue/global/根级遗留、heart、roles、fatfish-pet；凭据单独 `sensitive/`

## 1. 迁移前的数据基线（备份时）

| 项 | 数值 | 来源 |
|---|---|---|
| xiyue 节点 / 边 | 57 / 99（core 14、important 36、normal 7；owner 33、self 24） | `backup/xiyue/inventory.json`、`backup/t0-b-.../manifest.json` |
| xiyue 日记 | 14 行 | 同上 |
| xiyue 原文柜 | 4 文件 / 44 行（2 个会话目录） | 同上 |
| global 识海 | 1 节点 / 0 边 | 同上 |
| 根级遗留 `mind/mind_graph.json` | 35 节点 / 68 边；根日记 5 行 | 直接读取运行态（2026-12-23） |
| heart/seas/xiyue | log 440 行、pulse 4 行、state 14,469 B | `backup/t0-b-...` |
| heart/diary | xiyue 13 行、global 2 行 | 运行态核对 |
| roles | 5 文件 | `backup/t0-b-...` |
| 心潮 log（extra heart/global） | 591 行（活数据） | 运行态 |

> 数值是**快照**；正式迁移前必须重新读取并重新盘点（方案 §9.1）。心潮 `heart/seas/global/state.json` 在 T0-B 备份后已因正常运行发生变化（校验报告记录），说明活数据会漂移。

## 2. 关键风险（按严重度）

### R1 破坏性巩固会丢数据（高）
- `consolidate()`：非 core 重复节点被合并后直接丢弃（`dup.text` 覆盖、hits 相加；被合并节点的 tags/source/raw/created 与相关边丢失）；`effectiveWeight<0.06` 的非 core 节点直接移除（`mind.js:513-574`）。
- 触发点：夜间定时（global，`index.js:300-318`）、启动补跑（global，`index.js:320-342`）、`mind_consolidate` 工具（任意绑定 sea）、HTTP GET `/consolidate`（任意 sea，无鉴权）。
- **风险**：迁移期间若运行进程继续巩固，原始数据可能在备份之后发生变化；备份与迁移窗口需处理。

### R2 超限截断 + 边残留（高）
- `remember()` 超 5000 节点按有效权重截断（`mind.js:419-424`）；未清理被截断节点的边，后续 `consolidate` 才清。
- FatFish `watch.js` 也有 5000 截断但衰减 14 天（`watch.js:70-78`）——两套策略并存。
- 当前 xiyue 57 节点远低，但迁移/导入大量节点时会触发。

### R3 多写者并发（高）
- mind-sea 工具、HTTP、夜间巩固、FatFish `rememberMind` 都直接读改写整份 graph；`atomicWrite` 只保证单次写不半截，**无锁/无版本检查**（`mind.js:359-362`；`watch.js:42-81`）。
- 迁移脚本若与运行进程并行，会覆盖对方写入。

### R4 无 schema 版本 / 无迁移记录（中高）
- 图对象只有 `version:1`（数据版本，非 schema 迁移版本）；无 revision、无旧→新 ID 映射存储、无 ledger。
- 迁移失败时没有内建恢复点（只有本次手工备份可用）。

### R5 入口/隐私归属未知（高，且是决策问题）
- 现有 `xiyue` 数据无 `sourceEntryId/privacyScope/sensitivity`；默认 sea=xiyue 且未绑定会话可读（`mind.js:676-690`）。
- 迁移若自动把所有 `xiyue` 标 `shared` 或新建 entry，会改变隐私语义。**必须由用户确认归属**。

### R6 ID / 关系丢失风险（中高）
- 旧节点 id 是随机 base36 时间；边靠 id 引用；`consolidate` 删除节点会清边；无 ID 映射。
- 新模型若重编码 id，必须保留 `legacy_id` 并重映射所有边（`edges[0],[1]`）、`sourceRecordIds`。

### R7 数据来源与分类缺失（中）
- 现有节点 `source` 只有 owner/self/group/web；无 `sourceType`（user_statement/observed_event/model_inference...）；`raw` 只 80 字线索，不能当作完整原文。
- 自动把 source=owner 映射为 user_statement 可能把“替主人记的推断”误标为事实——需人工/规则确认，默认 `unknown`。

### R8 日记/原文柜/心潮三套存储未关联（中）
- Mind 日记（14 行）、原文柜（44 行）、心潮日记（heart/diary/xiyue.jsonl 13 行）互不引用；迁移需要决定如何共存（不要合并正文丢掉时间/来源）。
- 原文柜按日期文件名/行号做 ref；迁移后若改路径/格式会破坏旧 `ref` 兼容。

### R9 根级遗留数据易被漏掉（中）
- `mind/mind_graph.json`（35 节点/68 边）与 `mind/diary/riji.jsonl`（5 行）当前代码不读，但属于历史数据；迁移方案只处理 `seas/` 会丢在视野外。已包含在完整备份，但仍需决策归属。

### R10 盲区：FatFish 第二写入者 / 第二人格 / 双日记（中高）
- `watch.js rememberMind` 直接写同一 graph，`recentMind` 直接读；`heart_diary` 写另一套；`soul/persona` 与 Mind profile 双注入。迁移若只改 Mind 代码，不处理这些路径，会出现绕过/双写。

### R11 HTTP 无鉴权（高，功能安全）
- `/dsh-mind-sea/state` 本机实测 200（无凭据）；POST `/node` 可删除/添加（含 core）、`/apply` 会改 profile 的 cordis.patch.yml、`/consolidate` 直接跑巩固。迁移期间若被触发可破坏数据。
- 方案 §4.5 要求权限在执行层；需在迁移前/同时处理（但 M0 不改）。

### R12 活数据漂移（中）
- 运行中的主聊天/QQ/心潮定时任务会持续写 state/log；T0-B 备份后 `heart/seas/global/state.json` 已变（校验报告），说明备份与恢复需停机或冻结写入。

### R13 凭据/隐私（高）
- 完整备份含 `sensitive/heart/config.json`（biliSessdata/biliCsrf/visionApiKey）；不得进 GitHub、共享存储、报告。本次已把报告与备份本体分开处理（备份仍在私有 workspace；用户另要求复制到 `/sdcard/Download/T0-B-...`，属于用户操作，需注意访问范围）。
- 记忆正文和日记本身是隐私数据；导出/分享必须走权限模型。

### R14 旧工具/旧界面兼容（中）
- 工具名、HTTP 路径、`ref` 格式、`bindings.json` 格式被现有 UI/QQ 使用；迁移必须保留兼容层，否则 UI 失效。

## 3. 迁移前置条件（gate）

1. 用户确认数据归属、分类映射、ID 保留策略、隐私域（M1 决策）。
2. 在迁移窗口前再取一次完整备份，并校验（M3 前）。
3. 停止/隔离写入者（至少暂停夜间巩固与 FatFish 直写），或先加锁。
4. 在**隔离副本**（新目录）上迁移，不覆盖原始 `mind/`。
5. 迁移脚本/适配层不合并为不可逆步骤；保留旧文件可读。

## 4. 必须的验证（M3，本次不执行）

- 数量+内容：逐节点文本哈希比对（不是仅计数）；来源/时间/权重/level/tags 保留；边 endpoints 全映射；无悬空边；日记/原文柜逐行可读。
- 检索：抽样 recall（关键词/ID/时间/标签/权限过滤）；旧工具兼容输出对照。
- 入口隔离：A 不能读 B 私有；shared 仅经批准可见；撤回生效。
- 冲突/修订：模拟纠正、合并、拆分，检查 revision 与回溯。
- 导出/导入/备份/恢复：往返一致；rollback 演练成功。
- 重复/延迟：重复迁移不产生重复记录（幂等）；并发写测试（若未停写）。

## 5. 回滚方案（设计；未执行）

- 迁移前保留：完整备份（本次 T0-B 已有）、`manifest.sha256`、迁移 ledger、旧→新 ID 映射。
- 迁移只写新目录（如 `mind-next/`）；不修改原 `mind/`；失败时切回原目录/停用新服务。
- 若必须原地升级：先把原目录整体重命名备份、再写入新结构；失败时还原目录与 bindings/config。
- 恢复后按 `manifest.sha256` 校验原文件哈希，并重启进程，再验证旧工具读取。

## 6. 结论与待确认

- 迁移可行但**现在不可动**：需用户定 M1 模型/映射/隐私归属；需要迁移窗口（冻结写入）+ 隔离副本 + 完整校验。
- 数据已有两份保护：配置快照（backup/xiyue）+ 完整数据备份（backup/t0-b-...）；都不替代 M3 前的“再备份”。
- 待确认项：xiyue 数据归属；根级遗留数据归属；`source`→`sourceType` 映射；旧边语义；是否保留默认回落策略；`dsh-core-memory` 是否始终禁用；FatFish 写入/人格/心潮日记的收拢顺序。
