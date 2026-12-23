# M0-implementation-roadmap

- 目的：给出"以最少改动复用现有系统、完整实现完整记忆系统"的合理开发顺序；**本轮仅 M0，未开始 M1，不改代码**。
- 约束：以现有 DSH Mind 为根基；不另建平行库；不因优化丢能力；迁移先备份、可回滚、用户批准。

## 1. 总体顺序（与方案 M0–M7 对应）

```text
M0 只读审查（本报告） ✅ 完成
  │
M1 记忆逻辑架构与数据模型（设计）
  │   ├─ 类型/标签、域/权限、ID/来源/版本、关系、冲突、API、兼容层
  │   └─ 产出契约：memory-model / memory-api / access / events / migration
  ▼
M2 记忆能力实现（先保真、再新增）
  │   ├─ 非破坏式巩固/归档/版本（重构）
  │   ├─ 访问上下文 + 存储层过滤（扩展/重构）
  │   ├─ 新字段与新 API（扩展）
  │   ├─ 共享审批/撤回、冲突/修正、时间线/回顾
  │   └─ 导入/导出/备份/校验/迁移/回滚工具
  ▼
M3 在隔离副本迁移 xiyue/global/根级遗留，全面对账 + 回滚演练
  │   （正式迁移需单独用户批准）
  ▼
M4 Persona + Emotion + Relationship 接入（唯一 Persona Provider、心潮、关系）
  ▼
M5 Reasoning + Behavior + Expression（事件综合判断/主动行为门控/表达）
  ▼
M6 Runtime 与成本优化（模块注册、事件、模型路由、I0/I1/I2、缓存、Token 统计）
  ▼
M7 Android 桌宠与其他入口适配（双向可靠事件、共享域接入）
```

## 2. M1 必须先定的设计项（不实施）

| 设计项 | 依据/现状 | 标签 |
|---|---|---|
| 记录模型（MemoryRecord）与字段默认值 | 现状字段见 M0-data-schema-inventory §3 | 需要扩展 |
| 类型/标签体系（Identity/Semantic/...）与旧 level/tags 的关系 | 现状只有 level+tags；旧数据不得强制分类 | 需要扩展 |
| 关系模型（类型/方向/来源/时间/状态）与旧边映射 | 旧边 [from,to,w,tag] 无向无源 | 需要扩展 |
| 访问上下文与权限矩阵（entry/shared/system） | 现状只有 sea；默认回落 xiyue | 需要扩展/重构 |
| `character_id`、`entry_id`、`session_id` 的取值与来源 | 现状无 character/entry；bindings 只有 session | 需要扩展 |
| 旧数据（xiyue 57/99/14/44、global 1、根级 35/68/5）归属与映射 | 方案 §9；用户确认 | 尚待验证 |
| `source`（owner/self/group/web）→ `sourceType` 映射 | 不能自动把 owner 等同 user_statement | 尚待确认 |
| 共享规则/审批/撤回；默认私有 | 方案 §4；当前无共享模型 | 需要扩展 |
| 冲突/修订/版本/归档模型 | 当前无；现有合并会丢数据 | 需要扩展/重构 |
| 兼容层：旧工具名/HTTP/ref/bindings 格式 | 现有 UI/QQ 依赖 | 现有可复用（需适配） |
| Memory API 完整清单（方案 §6）与错误码 | 现状 8 工具 + 函数 | 需要扩展 |
| 本地 vs 模型分工与 Token 计量 | 方案 §8；当前仅本地规则 + 定时巩固 | 需要扩展 |
| 备份/迁移/回滚契约 | 已有 T0-B 手工备份；产品内无 API | 需要扩展 |

**M1 交付物建议**：`memory-model.md`、`memory-api.md`、`access-matrix.md`、`event-spec.md`、`migration-contract.md`、`test-plan.md`（与方案要求一致），都需用户/架构审查方确认后才做 M2。

## 3. M2 实施顺序（按"先保真、后新增"）

### 阶段 A：保真与并发（重构，最先）
| 任务 | 内容 | 标签 |
|---|---|---|
| A1 非破坏式巩固 | 合并/淘汰改为归档 + `mergedFrom` + `revision`；不删原始节点；摘要回链源 ID；拒绝仍是"删除"的语义 | 需要重构 |
| A2 超限处理 | 5000 节点不再丢弃；归档/冷存；清理边或保留归档边 | 需要重构 |
| A3 写并发 | 单一写者/进程内队列/文件锁 + 版本号检查；FatFish `rememberMind` 改调用统一服务 | 需要重构 |
| A4 读无副作用或显式策略 | `recall` 不再隐式改 weight/updated；如需"复习"更新，走独立可选操作并审计 | 需要重构 |
| A5 迁移/备份 API | `backup/verify/export/import/migrate/rollback` 与 manifest | 需要扩展 |
| A6 删除审计 | `forget/deleteSea` 改软删除/归档 + 审计（或确认保留硬删但需权限） | 需要重构/扩展 |

### 阶段 B：访问控制与数据域（扩展 + 部分重构）
- B1 `MemoryAccessContext` 贯穿工具/HTTP/内部调用；存储层过滤；旧工具兼容投影。
- B2 记录字段：`characterId/sourceEntryId/privacyScope/sensitivity/status/sourceType/type[]` 等（旧值缺省 unknown/pending）。
- B3 入口映射（主聊天/QQ/Android/ B站等）；移除/收紧"未绑定默认 xiyue"（需用户确认）。
- B4 HTTP 路由鉴权；禁止匿名写 config/node/consolidate/apply。
- B5 共享候选/审批/拒绝/撤回 + `MemoryShareRecord` + 缓存/摘要撤销；审计。
- B6 旧 `xiyue`/global/根级数据标记 `legacy-unreviewed`，不得自动共享。

### 阶段 C：完整 Memory 能力（扩展）
- C1 类型/多标签、关系类型/方向/来源、图查询；多条件检索（时间/标签/类型/对象/入口/权限）；语义检索（可选模型/向量，配置许可）。
- C2 编辑/修正/合并/拆分/归档/恢复/版本查看（MemoryRevision）。
- C3 冲突检测/裁决/认知修正（MemoryConflict + 证据）；不确定状态保留。
- C4 时间线/回顾/自传视图（只读生成，不覆盖原文）。
- C5 巩固升级（重复识别、重要性、摘要回链、趋势、索引维护）；批处理/后台可暂停重试。
- C6 本地优先：校验、权限、基础分类、衰减、关键词、图检索、去重候选、缓存、队列；模型只做复杂任务，一次事件一次分析、共享结果。
- C7 Token 计量：模型调用/输入输出/召回/后台/缓存命中统计（不先优化、只建立基线）。

### 阶段 D：接口与兼容
- D1 旧 8 工具保留名称/参数，内部映射新服务；返回兼容文本（可附 id/来源）。
- D2 新增 API（方案 §6 列）：`read/update/archive/restore/classify/relate/unlink/graph.query/timeline/review/detectDuplicates/detectConflicts/resolveConflict/reviseBelief/share.*/access.check/export/import/backup/verify/migrate/rollback`。
- D3 HTTP web UI 改用新 API + ctx；旧 `/dsh-mind-sea/*` 路由保留但加权限/兼容。

## 4. M3 迁移（隔离副本；需用户批准正式迁移）

1. 冻结写入窗口（停夜间巩固/心潮定时/QQ 等）或先实现锁；再取一份完整备份并校验。
2. 在 `mind-next/` 隔离副本运行映射：旧→新字段；保留旧 ID、创建 `legacy_id`；无法分类→`pending`；旧边保留为 legacy relation，不臆造类型。
3. 逐项对账：节点数/文本哈希/tags/source/created/updated/weight/hits、边 endpoints、日记行、原文柜行；检索抽样；权限过滤测试；共享审批流程；冲突/修订测试；回滚演练。
4. 输出 `migration-report.md`（数量+内容+关联+差异）；用户批准后才切换到正式目录；保留旧目录只读可回退。

**旧数据范围**：`seas/xiyue`（57/99/14/44）、`seas/global`（1/0）、根级 `mind_graph.json`（35/68）与根日记（5）都要处理或明确归档；不能只迁 xiyue 的 57 条（方案要求）。

## 5. M4–M7 摘要（不展开）

- M4：唯一 Persona Provider（P5 定：roles / profiles/global.md / soul.json 的关系）；Emotion 以 `heart.js` 为基准接入，仅 Mind 为权威；Relationship 从记忆事件派生，不凭单次点按加好感。
- M5：Reasoning 事件综合判断（复用一次模型结果）；Behavior 门控/冷却；Expression 输出 `{state, action, intensity}`，不绑具体动画文件。
- M6：Runtime 模块注册/事件/模型路由/I0/I1/I2 注入/缓存/后台任务/Token 统计；在不降能力前提下减负。
- M7：Android 0.3.0 宿主适配，新增双向可靠事件队列（cmd/result/state 保留；state 不承担事件）；桌宠点击/拖动/长按事件回传且幂等；动画素材按用户确认方案（新版优先、旧版保留对照）。

## 6. 本地 vs 模型分工（方案 §8 落地建议）

- **本地**：数据校验、权限过滤、基础分类（规则/标签）、时间衰减、关键词检索、图扩散、去重候选、缓存、任务队列、频率控制、事件去重/幂等、状态转换。
- **模型**：复杂语义分类、歧义/冲突分析、关系变化判断、重要性与长期意义评估、多段经历综合、复杂认知修正。同一事件只做一次综合分析，结果写事件记录供多模块消费；模型调用、Token、耗时、缓存命中写入统计。
- **模型不可用时的降级**：保留本地能力；不因模型失败丢数据/阻塞对话；待验证具体降级策略。

## 7. 风险闸门（每个阶段前）

- 迁移/重构前必须有当前完整备份 + `sha256` 校验。
- 任何"删除/合并/淘汰"必须变为可审计/可恢复；否则不进入 M3。
- 任何入口读取必须经过 ctx 权限过滤；否则不开放新入口（Android/其他）。
- 任何缓存/摘要不绕过权限；撤回共享要清派生数据。
- 任何模型推断必须标注，不得入 facts 节点伪装成用户陈述。

## 8. 立刻的下一步（等待用户/架构审查）

1. 用户确认 M1 设计项（尤其：旧 xiyue 数据隐私归属、Persona 唯一源、迁移范围含根级遗留数据）。
2. 评审本 M0 的 8 份文档；确认后再起草 M1 契约。
3. 在 M1 确认前：不写代码、不迁移、不改运行目录；只做只读核验/文档。
