# DSH Mind Suite — 统一架构与接口契约（M1+M2 一体）

- 基线提交：设计快照 `4562ac1c68d5d6fcd5c8523fad7180e590445e2a`；2026-12-24 按已确定的前置事项修订。
- 目标：同一套身份/权限/事件/存储/版本/模块接口，覆盖原 M1 底座与 M2 七大心智模块；只设一次最终验收。
- 本文件是接口契约，不宣称实现已完成。

## 0. 已确定的架构决策（2026-12-24）

1. **仓库分工与基线**：`kab6729/dsh-mind-sea` 是正式开发仓库，从 main `748aff5cced7e0d0593c572a2d7e40d904d2207f` 建立 `m1` 分支作为开发基线。`kab6729/dsh-mind-suite` 仅作审查、测试、阶段快照/差异/报告仓库，不长期独立开发另一套记忆系统。
2. **Memory 权威**：不把独立 `mind/v2/journal` 作为第二套长期权威存储；必须基于原 Mind Sea 数据模型统一升级，保留单一权威 Memory 数据源；已有 journal 原型只作为待迁移/待吸收的审查代码。
3. **D-07**：宿主签发 Ed25519 Principal；插件仅保存公钥并验签；验证失败 fail-closed。
4. **Android**：使用 `pht88888888/DSHAPP`（核对提交 `d72735e`）；优先插件化/现有宿主扩展接口，APK 原生修改不是默认，禁止擅自引入必须卸载重装的方案。
5. **向量模型**：先统一可插拔 `EmbeddingProvider` 契约，保留本地/外部适配；模型选型属于技术验证，当前不锁定模型。

## 1. 权威与归属

| 领域 | 唯一权威 | 说明 |
|---|---|---|
| Memory | 原 Mind Sea 数据模型升级后的 MemoryService（唯一权威） | 事实、经历、关系边、日记、摘要、修订、共享、来源均从 Memory API 读写；不得以独立 v2 journal 形成第二权威；其他模块不得直接写 `mind_graph.json` |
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

### 3.1 D-07：宿主签发 Ed25519 Principal（方向已定；宿主接口需新增）

**当前宿主检查结果（不得假定已具备签发能力）**

- DSH 插件工具执行上下文 `@deepseek-ai/dsh-tools/lib/types/index.d.ts` 的 `ToolExecutionInput` 字段为 `callId/rootCallId/name/arguments/agent?/parent?/signal` 等，`ToolExecution` 另有 registry token；**没有** principal、签名身份或宿主凭证字段。
- DSHAPP `d72735e` 中 `runtime/engine/.../EngineManager.kt` 在启动引擎前启动 `commandMailboxes`（bubble/logs/statusbar 文件信箱），profile 通过 `profiles/<name>/package.json` 的 `dsh.profile.bundles` 装配；`feature/bubble/.../BubbleCommandBridge.kt` 与 `bridge/transport/.../AtomicMailboxFiles.kt` 负责文件信箱/原子写入。当前源码中**没有找到通用宿主 Principal 签发、密钥管理或向插件注入签名身份的接口**。
- 结论：D-07 的签发端是**必须新增的宿主扩展**，插件不得自行生成/签名 Principal；在当前宿主接口上假装已完成认证不符合要求。

**目标签发位置与接入点（待宿主实现确认，不假定已存在）**

- 签发器归 DSH 宿主所有：工具调用路径由宿主在组装 `ToolExecutionInput`/分发 `Tool` 时注入 `principal`（短时凭证）；Android 事件路径由宿主在写入可靠队列前用同一签发器生成/附上凭证，Node 接收端验签。插件 `execute(args, exec)` 只读取并验签，不读取私钥。
- 宿主侧候选落点：DSH 运行时工具分发层（`@deepseek-ai/dsh-tools` 的调用创建/包装层）与 DSHAPP 宿主/引擎桥接层（`EngineManager` 生命周期/信箱接入点）；具体宿主文件与扩展 API 必须在宿主开发时对照实际版本确认，不能由插件自行假定字段已存在。
- Node/Android 必须共用同一份 Principal 验证契约与测试向量；Android 宿主侧负责签发/受保护密钥，Node 插件侧负责验证；不在两个平台各自定义不同 claim 或签名标准。

**Principal 契约（v1，方向已定）**

```ts
Principal {
  v: 1;
  kid: string;            // 宿主签名公钥标识
  iss: "dsh-host" | "dsh-android-host";
  aud: "dsh-mind-suite";
  characterId: string;
  entryId: string;        // 宿主证明的入口身份，不取调用方参数
  actorId: string;        // 调用主体（用户/角色执行体）
  sessionId?: string;
  iat: number;            // 秒
  exp: number;            // 秒
  jti: string;            // 每次签发唯一 nonce
  signature: string;      // Ed25519，对规范化 claims 签名
}
```

### 3.1.1 签名字节序列与规范化（v1）

- `PrincipalClaims` 字段：`v`(整数 1)、`kid`、`iss`、`aud`、`characterId`、`entryId`、`actorId`、`sessionId?`、`iat`(整数秒)、`exp`(整数秒)、`jti`。不包含 `signature` 字段；`signature` 在传输层。
- **CanonicalJSON**（本协议 v1 的显式规范，不是可自行选择的通用 RFC 8785 序列化器）：UTF-8、无 BOM、无空白；对象 key（均为 ASCII）按 code point 升序；字符串按 JSON 最小转义（`"`、`\`、控制字符；非 ASCII 直接 UTF-8）；**拒绝不成对 UTF-16 surrogate（`\uD800`–`\uDFFF` 孤立 half）**；**不做 Unicode NFC/NFD 规范化**；整数必须是 JavaScript 安全整数范围内的 JSON 整数（`v/iat/exp` 为 `0..9007199254740991`，`v` 必须为 1），拒绝浮点/NaN/Infinity/超出范围；`sessionId` 缺失时省略该 key；对象中禁止 `null` 与未知字段。字段排序后的固定顺序为：
  ```text
  actorId, aud, characterId, entryId, exp, iat, iss, jti, kid, sessionId?, v
  ```
- **固定签名字节序列**：
  ```text
  SigningInput = UTF8("DSH-MIND-SUITE-PRINCIPAL-V1\n") || UTF8(CanonicalJSON)
  Signature = Ed25519.sign(privateKey, SigningInput)
  ```
- **传输格式**（建议统一）：`principalToken = "v1." || base64url(CanonicalJSON) || "." || base64url(Signature)`，base64url 无 padding。验证端解码 payload 后必须重新规范化并确认与原字节一致；不一致直接拒绝；签名使用规范化后的 bytes 验证。
- Node.js 与 Kotlin 共用测试向量：`docs/M1M2/principal-v1-test-vectors.json`。包含测试专用 Ed25519 seed/公钥、2 个签名有效 Principal（含无 `sessionId` 与中文 `actorId`）、签名/规范化非法向量（篡改 `entryId`、不成对 surrogate、整数越界）以及独立的有效期向量；测试 seed 仅用于测试，禁止用于生产。
- **签名测试与有效期测试分离**：签名测试使用向量内固定历史时间，不依赖当前系统时钟；完整 Principal 有效性必须另行按 `evaluationNow` 检查 `iat <= now < exp`（含宿主允许的时钟偏移策略）。测试向量中“签名通过”不等于“当前 Principal 有效”；过期、尚未生效、有效状态由 `validityVectors` 单独验证。
- 已用 Node.js `crypto.sign/verify` 复算：2 个有效向量签名通过；篡改/边界向量按预期失败；有效期向量按 `evaluationNow` 分类验证。
- 验证实现必须共用上述字节序列与规范化规则；Node 端与 Android Kotlin 端各自实现后，应使用同一 JSON 向量文件做互操作测试。

**密钥保护**

- 私钥只在宿主侧生成/保存/使用：优先 Android Keystore（支持时使用硬件保护密钥），否则宿主管理的 app-private 加密密钥；私钥不得进入插件目录、配置、仓库、日志、插件可读环境变量或模型上下文。
- 插件只保存公钥注册表：`kid -> publicKey`（允许轮换多把）；注册表由宿主发布，插件验签失败 fail-closed。
- 密钥生成/导入/销毁由宿主 owner 控制；备份/迁移密钥材料必须有明确保护，不进入普通 Memory 数据/导出。

**Principal 生命周期**

- 签发：宿主在工具调用或 Android 事件投递前签发；每个 Principal 绑定 `iss/aud/characterId/entryId/actorId/sessionId/iat/exp/jti/kid`；TTL 建议工具调用短时（如 60 秒，最长不超过宿主配置窗口），事件凭证随事件处理有效期。
- 验证顺序：解析 schema → `kid` 公钥查找 → 规范化 claims 的 Ed25519 签名 → `iss/aud` → `exp/iat` 时钟偏移 → `characterId/entryId` 与入口注册表 → `sessionId`/绑定范围 → nonce 未重放 → 运行时权限（角色/入口/主体/操作/域）。
- 失败语义：缺失/解析失败/未知 kid/错签名/错 aud/过期/时间跨界/重放/注册表不匹配 → 拒绝（`E_UNAUTHORIZED` 或 `E_FORBIDDEN`），不返回缓存/默认入口结果。
- nonce 防重放：插件维护持久化 nonce 记录（key 含 `kid + jti` 或等价），至少保留到 `exp + 最大时钟偏移 + 安全余量`；重启后仍有效；清理按过期时间；重复 nonce 拒绝。Node/Android 验证器使用同一语义。
- 密钥轮换/吊销：宿主发布新 `kid` 公钥并保留旧公钥至已签发凭证最大 `exp`；宿主可发布吊销列表/状态；插件定期重载公钥注册表，未知/吊销 `kid` 拒绝；轮换与吊销必须审计。
- 绑定：入口身份可由宿主会话/入口注册表确定；不能从模型参数、payload、环境变量或自报 `entryId` 获取；同一角色多个入口共享角色主体但保持 entry 私有隔离。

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
- **EmbeddingProvider 契约**（先定契约，不锁定模型）：`embed(texts|text) -> vectors`、`dimension`、`modelId/version`、`device/batch`、`health()`；支持本地 provider 与外部 provider 适配；向量索引带 model/version，升级模型时需重建/兼容；provider 不可用或索引损坏回退既有检索。
- 模型选型评估项：中文/英文检索效果、模型体积、RAM/内存峰值、Android 运行可行性、许可证、成本、速度、离线降级；当前不指定默认模型。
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

- **已定**：Android 仓库为 `pht88888888/DSHAPP`（核对提交 `d72735e`）；优先使用插件化/现有宿主扩展接口，APK 原生修改不是默认方案，禁止擅自引入必须卸载重装的方案。
- 当前 DSHAPP 检查：引擎启动前启动 `commandMailboxes`（bubble/logs/statusbar 文件信箱）；profile bundle 从 `$DSH_HOME/profiles/<profile>/package.json` 读取；没有发现通用的 Android 可靠事件队列宿主插件接口或 Principal 签发服务。因此“Android 侧身份签发、事件队列、插件接入位置”需要在 DSHAPP 的宿主扩展/插件装配点实现并验证，不能在文档中视为已有能力。
- 保留 `bubble-cmd.json` / `bubble-result.json` / `bubble-state.json` 现有语义；新可靠队列另设目录，见 `docs/M1/event-spec.md` §5。
- 业务消息不可变；投递元数据（attempt/nextRetryAt/DEAD）只在 sender state；ACK 与副作用顺序、崩溃恢复、损坏检测沿用现有 Node 参考实现要求。
- Android 事件投递必须携带宿主签名 Principal 或宿主生成的同类 capability；Node 端验签后才进入 Memory/Core 权限检查，不信任消息里的 `entryId/characterId`。
- Kotlin 原生端需按协议实现 outbox/ack/deadletter/quarantine、队列锁、状态校验与恢复，并与 DSH Android 生命周期/插件装配接线；当前源在独立 DSHAPP 仓库，需明确交付边界。
- 状态快照（bubble-state / 表现状态）只保留最新状态，不承担可靠事件投递。

## 7. 存储、迁移与可靠性

- **已定**：正式开发在 `dsh-mind-sea` 的 `m1` 分支；单一权威 Memory 存储基于原 Mind Sea 数据模型升级；独立 `mind/v2/journal` 不再作为长期权威。
- 单一权威 Memory 数据源；旧 `mind/seas` 迁移进入 `quarantine`，不得自动归属入口；冲突 ID/不同内容双方保留（新 ID + open conflict）。
- 迁移必须只读源、隔离副本演练、幂等、seq 水位、增量导出覆盖删除/撤回/权限变化/修订、完整备份/校验/回滚；原文件不改。
- 并发/锁/原子写入/崩溃恢复：Memory 与 Bridge 采用统一错误分类（`E_STORAGE/E_VALIDATION/E_FORBIDDEN/E_CONFLICT...`），锁持有者校验、fsync/目录持久化、损坏隔离、尾部恢复；跨平台锁存活检测需实现/测试。
- 原始数据永久保留：摘要、巩固、向量、归档/生命周期只影响索引/召回/视图，不静默删除；永久删除需 owner 明确流程并处理备份/审计。

## 8. 参考项目吸收规则

- 只吸收机制，不新增参考插件运行时依赖；不把 Windows/Python 服务/额外模型权重作为 Android 硬依赖。
- 代码复用前核对 LICENSE/NOTICE/依赖/素材；HCEM 无 LICENSE，只作设计参考，不复制代码。
- 任何复制/改写写入 `THIRD_PARTY_NOTICES.md` 记录来源、commit、路径、许可证、改动。
- 当前没有复制参考项目代码；后续按此记录。
