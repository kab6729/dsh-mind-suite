# DSH Mind Suite — 统一架构与接口契约（M1+M2 一体）

- 基线提交：`f435d276b45e3870a7c8f43518873c4c533462b8`。
- 目标：同一套身份/权限/事件/存储/版本/模块接口，覆盖原 M1 底座与 M2 七大心智模块；只设一次最终验收。
- 本文件是接口契约，不宣称实现已完成。

## 1. 权威与归属

| 领域 | 唯一权威 | 说明 |
|---|---|---|
| Memory | MemoryService + 单一权威存储 | 事实、经历、关系边、日记、摘要、修订、共享、配额与来源均从 Memory API 读写；其他模块不得直接写 `mind_graph.json` |
| Persona | PersonaProvider | 分层人格、版本、diff、审批、临时覆盖、回滚；只从证据生成候选 |
| Emotion | FatFish `heart.js` 七维情绪 | 不新建第二套情绪系统；驱动力作为独立模型，不覆盖七维情绪 |
| Relationship | RelationshipService | 人物实体、信任、边界、共同经历；经历引用经由 Memory 记录 |
| Reasoning | ReasoningService | 判断、证据、未知项、拒绝分类；一次事件复用同一综合语义分析结果 |
| Behavior | BehaviorService | 主动行为/提醒/任务候选；受人格、情绪、关系、权限、冷却、成本约束 |
| Expression | ExpressionService | 只输出表现意图（状态/动作/强度/文本/语气/TTL），不绑定动画文件名 |

## 2. 中枢 Core

```text
Principal → EventEnvelope → EventBus（持久日志/幂等）→ AnalysisArtifact
  → Memory / Emotion / Relationship / Persona / Reasoning
  → Behavior 候选 → 权限/冷却/成本门控 → ExpressionPlan → 入口投递
  → 经历与反馈写回 Memory（经过 Memory API）
```

- `EventEnvelope`：沿用 `docs/M1/event-spec.md` 的 `SuiteEvent`（eventId/characterId/entryId/type/occurredAt/source/payload/correlationId/causationId）。
- 一次事件原则上只进行一次综合语义分析；多模块读取同一个 `AnalysisArtifact`，不各自调用模型。`AnalysisArtifact` 必须带 `evidenceIds`、`uncertainty`、`modelVersion`、`cost`。
- 模型调用统一经 Core 的模型路由/预算/Token 统计；本地规则先处理，复杂语义才调用模型。
- 模块注册、生命周期、事件订阅、缓存、会话协调均由 Core 持有；模块不得绕过 Core 直接互调写存储。
- 事件处理幂等键：`evt:<characterId>:<consumerId>:<eventId>:<opSuffix>`；Memory 写入走 Memory API 必填 key。

## 3. D-07 身份与权限

### 3.1 Principal

```ts
Principal {
  iss: "dsh-host" | "dsh-android-host";
  aud: "dsh-mind-suite";
  characterId: string;
  entryId: string;
  actorId: string;        // 用户/角色执行主体
  sessionId?: string;
  iat: number; exp: number; nonce: string;
  signature: string;      // 宿主 Ed25519 签名
}
```

- 可信宿主持有 Ed25519 私钥并在每次工具调用/Android 事件投递时签发短时 Principal；插件只保存公钥。
- 验证：签名、`aud`、`iss`、`exp/nonce`、角色、入口注册表；任何失败 fail-closed。
- 权限来源：服务端 entry 配置（角色/入口/主体/操作/域）；Principal 中的入口/角色仅作声明，必须与签名主体一致。
- 调用方自行填写的 `entryId`、环境变量、消息 payload 中的角色/入口均不作为授权依据。
- 当前缺口：DSH 工具执行上下文尚未提供宿主签名 Principal；Android 源码里也需增加签发端。

### 3.2 权限不变量

1. Entry 私有记忆默认隔离；共享需 `share.propose` + owner/授权主体 `approve`；撤回立即失效。
2. `restricted` 永不进入普通模型上下文/检索/共享候选/普通导出；敏感/unknown 不自动共享。
3. 所有读、写、历史版本、导出、检索、共享、管理操作在 API/存储层统一检查权限。
4. 权限撤销后，幂等重放重新校验权限和结果记录可见性，不返回旧结果。
5. 管理操作（迁移审核、共享审批、永久删除、恢复）需显式 owner/admin 权限，不注册为模型工具。
6. 角色自主拒绝、权限拒绝、平台拒绝分类保存，互不伪装；不把检测到的拒绝文本等同角色意愿。

## 4. Memory API 与数据契约

在 `docs/M1/memory-api.md` / `memory-model.md` 基础上保留并扩展：

```ts
MemoryRecord {
  id; characterId; sourceEntryId?;
  type: MemoryType[];             // Identity/Semantic/.../Reflection
  content; summary?; summaryOf?: string[];
  sourceType; confidence; importance; sensitivity;
  privacyScope: "entry"|"shared"|"system"|"quarantine";
  status: "active"|"archived"|"disputed"|"corrected"|"expired"|"pending";
  createdAt; updatedAt; version;
  sourceRecordIds?; rawArchiveRefs?; metadata?; legacy?;
}
```

- 创建同时写 `version=1` + `changeType="create"` revision（previousVersion=0, newVersion=1）。
- 摘要/反思必须是新记录并引用 `sourceRecordIds/summaryOf`；原文和原始事实永久保留，不因摘要/巩固/向量化删除。
- 事实与推测分离：`sourceType` / `confidence` / `Reasoning` 输出需带证据与不确定性；情绪/重要性不覆盖可信度。
- 检索统一结果：`{memoryId, source, route: "keyword"|"graph"|"vector"|"time", score, confidence, createdAt}`；向量索引故障回退关键词/图，不动原始记录。
- 权限过滤在检索/图遍历/向量候选阶段前置；不得先取全量再截断。

## 5. 模块接口（目标契约）

```ts
Core.analyze(event, principal) -> AnalysisArtifact
Memory: remember/read/find/recall/update/revise/archive/restore/relate/...
Persona.resolve(characterId, entryId) -> PersonaSnapshot  // 分层、版本、临时覆盖
Persona.propose(patch, evidenceIds) -> Candidate
Emotion.read(characterId) -> EmotionSnapshot             // FatFish 七维
Emotion.apply(event, analysis) -> EmotionSnapshot        // 唯一写路径
Relationship.getPerson(characterId, personId) -> PersonCard
Reasoning.decide(context, analysis) -> Decision          // facts/inferences/unknowns/evidence/refusal
Behavior.candidates(context, decision, analysis) -> BehaviorIntent[]
Expression.render(decision, intent) -> ExpressionPlan
```

- 模块间只传 ID、快照和结构化意图；写状态只能走各自权威服务或 Core 事件。
- 各模块输出必须版本/时间/来源/置信度可追踪；删除、冲突、受限状态随 Memory 权限传播。

## 6. Android Bridge 与宿主装配

- 保留 `bubble-cmd.json` / `bubble-result.json` / `bubble-state.json` 现有语义；新可靠队列另设目录，见 `docs/M1/event-spec.md` §5。
- 业务消息不可变；投递元数据（attempt/nextRetryAt/DEAD）只在 sender state；ACK 与副作用顺序、崩溃恢复、损坏检测沿用现有 Node 参考实现要求。
- Android 事件投递必须携带宿主签名 Principal 或宿主生成的同类 capability；Node 端验签后才进入 Memory/Core 权限检查，不信任消息里的 `entryId/characterId`。
- Kotlin 原生端需按协议实现 outbox/ack/deadletter/quarantine、队列锁、状态校验与恢复，并与 DSH Android 生命周期/插件装配接线；当前源在独立 DSHAPP 仓库，需明确交付边界。
- 状态快照（bubble-state / 表现状态）只保留最新状态，不承担可靠事件投递。

## 7. 存储、迁移与可靠性

- 单一权威 Memory 数据源；旧 `mind/seas` 迁移进入 `quarantine`，不得自动归属入口；冲突 ID/不同内容双方保留（新 ID + open conflict）。
- 迁移必须只读源、隔离副本演练、幂等、seq 水位、增量导出覆盖删除/撤回/权限变化/修订、完整备份/校验/回滚；原文件不改。
- 并发/锁/原子写入/崩溃恢复：Memory 与 Bridge 采用统一错误分类（`E_STORAGE/E_VALIDATION/E_FORBIDDEN/E_CONFLICT...`），锁持有者校验、fsync/目录持久化、损坏隔离、尾部恢复；跨平台锁存活检测需实现/测试。
- 原始数据永久保留：摘要、巩固、向量、归档/生命周期只影响索引/召回/视图，不静默删除；永久删除需 owner 明确流程并处理备份/审计。

## 8. 参考项目吸收规则

- 只吸收机制，不新增参考插件运行时依赖；不把 Windows/Python 服务/额外模型权重作为 Android 硬依赖。
- 代码复用前核对 LICENSE/NOTICE/依赖/素材；HCEM 无 LICENSE，只作设计参考，不复制代码。
- 任何复制/改写写入 `THIRD_PARTY_NOTICES.md` 记录来源、commit、路径、许可证、改动。
- 当前没有复制参考项目代码；后续按此记录。
