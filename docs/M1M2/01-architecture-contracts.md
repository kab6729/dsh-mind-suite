# DSH Mind Suite — 统一架构与接口契约（M1+M2 一体）

- 基线提交：设计快照 `4562ac1c68d5d6fcd5c8523fad7180e590445e2a`；2026-12-24 按 D-07 宿主认证技术验证修订：Production 宿主签发/可信注入转为 External Dependency / Deferred Integration Gate，并补统一运行模式与授权接口契约。
- 目标：同一套身份/权限/事件/存储/版本/模块接口，覆盖原 M1 底座与 M2 七大心智模块；只设一次最终验收。
- 本文件是接口契约，不宣称实现已完成。

## 0. 已确定的架构决策（2026-12-24）

1. **仓库分工与基线**：`kab6729/dsh-mind-sea` 是正式开发仓库，从 main `748aff5cced7e0d0593c572a2d7e40d904d2207f` 建立 `m1` 分支作为开发基线。`kab6729/dsh-mind-suite` 仅作审查、测试、阶段快照/差异/报告仓库，不长期独立开发另一套记忆系统。
2. **Memory 权威**：不把独立 `mind/v2/journal` 作为第二套长期权威存储；必须基于原 Mind Sea 数据模型统一升级，保留单一权威 Memory 数据源；已有 journal 原型只作为待迁移/待吸收的审查代码。
3. **D-07**：保留 Principal v1、插件侧公钥验签、权限检查和 fail-closed；Production 级宿主签发与可信注入为 **External Dependency / Deferred Integration Gate**，不阻塞其它模块，但不得把未接入的宿主能力描述为已完成。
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
- 模型调用统一经 Core 的模型路由/预算/Token 统计；本地规则先处理权限、校验、分类、缓存和简单检索，复杂语义才调用模型。一次事件最多生成一个可复用 `AnalysisArtifact`，后台巩固避免逐轮重扫全部历史；各模块记录模型调用次数、输入/输出 Token 与缓存命中。
- 模块注册、生命周期、事件订阅、缓存、会话协调均由 Core 持有；模块不得绕过 Core 直接互调写存储。
- 事件处理幂等键：`evt:<characterId>:<consumerId>:<eventId>:<opSuffix>`；Memory 写入走 Memory API 必填 key。

## 3. D-07 身份与权限

### 3.1 D-07：Principal v1 保留；Production 宿主签发为外部依赖

**当前核查结论（不得假定宿主认证已具备）**

- 实际运行的 DSH `0.2.1-rc.2` 中，`@deepseek-ai/dsh-tools` 的 `ToolExecutionInput` 字段为 `callId/rootCallId/name/arguments/agent?/parent?/signal`，`ToolExecution` 另有 registry token；**没有** Principal、认证身份或宿主凭证字段。参考版本 `0.2.2-rc.5` 与 DSHAPP `runtime-assets.lock.json` 存在版本差异，以实际运行版本为准。
- DSH 工具执行钩子（`tools/pre-execute`、`tools/execute`、`tools/post-execute`、`tools/result`）允许普通插件观察/拒绝调用，但普通插件不是受信身份签发服务；`exec.agent.id` 是 SessionId，`agentPreset` 不是认证角色，DSH 核心没有 `entryId`。
- DSHAPP `d72735e` 的 `EngineManager`/`EngineCommandMailboxes` 启动领域文件信箱（bubble/logs/statusbar 等）；`EngineLaunchAdditions` 在正常构建为 `null`（仅 repair 变体由 APK 内部提供）。现有文件信箱没有认证请求来源或绑定真实工具调用的能力，不能用作 Principal 签发通道。
- 普通 Node 插件与 DSH 核心共享同一 Node 进程和 Android UID；插件私有文件、隐藏字段和 0600 权限不能防御同一 UID 下的恶意插件。Android Keystore 即使能保护私钥，也不能单独解决执行上下文绑定和“普通插件能否直接请求签名”的授权问题。
- 结论：插件侧 Principal v1 验签、权限和失败关闭可继续开发；Production 级宿主签发/可信注入是外部依赖，当前未实现。不得用普通 Hook、preload、monkey patch、文件信箱或插件内部自签 Principal 冒充真实宿主认证。

**未来的宿主接入要求（不是现有能力）**

- 签发器与私钥由宿主/受信原生进程所有，不由普通 Node 插件持有；私钥不进入插件目录、仓库、日志、插件可读环境变量或模型上下文。
- DSH 工具调度核心必须在 `tools/pre-execute` 之前读取真实 Agent/Session/Call 上下文，并由宿主入口提供 `sessionId ↔ characterId/entryId/actorId` 的受信绑定；不能接受模型参数、工具 arguments 或插件自报的 claims。
- 签名调用只能由宿主受信执行上下文发起，不能把签名服务作为普通插件可随意调用的 API；必要时应配合插件沙箱、独立进程或宿主代执行。
- 工具调用和 Android 事件使用同一 Principal v1 合约与验证向量；Node 接收端只验签，不读取私钥。
- 上述能力未实现前，Production 生产写入和敏感操作必须 fail-closed；Test/Development 结果不能当作生产认证。
- 完整状态、已核查宿主事实与等级 A/B 边界见 `docs/M1M2/D-07-host-auth-status.md`。

**Principal 契约（v1，方向已定）**

```ts
Principal {
  v: 1;
  kid: string;            // 宿主签名公钥标识
  iss: string;            // Production allowlist: dsh-host | dsh-android-host；Test/Development 使用独立 issuer
  aud: string;            // Production 固定 dsh-mind-suite；Test/Development 使用独立 audience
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

> `iss`/`aud` 的字段类型和签名字节序列不变；模式隔离由验证策略和密钥/签发器注册表实现。上例列出 Production 取值；Test/Development 使用独立 issuer/audience，Production 验证器不把这些测试值、测试 kid 或测试密钥列入允许集合。既有 `principal-v1-test-vectors.json` 仍是协议/规范化测试向量，不构成可安装的 Test 签发器。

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

- 私钥只在受信宿主侧生成/保存/使用：优先 Android Keystore（支持时使用硬件保护密钥），否则宿主管理的受保护本地密钥；普通 Node 插件不得读取。Android Keystore 单独不能解决执行上下文绑定和签名请求授权，宿主扩展还必须提供受信执行身份与签名调用边界。
- 插件只保存公钥注册表：`kid -> publicKey`（允许轮换多把）；注册表由宿主发布，插件验签失败 fail-closed。
- 密钥生成/导入/销毁由宿主 owner 控制；备份/迁移密钥材料必须有明确保护，不进入普通 Memory 数据/导出。

**Principal 生命周期**

- 签发：Production 宿主在工具调用或 Android 事件投递前签发；每个 Principal 绑定 `iss/aud/characterId/entryId/actorId/sessionId/iat/exp/jti/kid`；TTL 建议工具调用短时（如 60 秒；当前验证器默认上限 300 秒，可由宿主配置，不得超过宿主配置窗口），事件凭证随事件处理有效期。当前宿主签发接口未实现。
- 验证顺序：解析 schema → `kid` 公钥查找 → 规范化 claims 的 Ed25519 签名 → `iss/aud` → `exp/iat` 时钟偏移 → `characterId/entryId` 与入口注册表 → `sessionId`/绑定范围 → nonce 未重放 → 运行时权限（角色/入口/主体/操作/域）。验证策略按运行模式选择，Production 只接受 Production 配置的 issuer、audience、kid 和策略。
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

### 3.3 运行模式（Test / Development / Production）

运行模式是宿主和插件的**运行策略**，不是修改 Principal v1 的 claim 字段。每个模式必须使用独立的认证来源、issuer/audience/环境标识、kid/公钥、authority 策略和 nonce 命名空间/文件。签名有效不等于跨模式有效；Production 验证器只接受 Production 配置的 issuer、audience、kid 和策略。

| 模式 | 认证来源 | 允许范围 | 必须满足 |
|---|---|---|---|
| **Test** | 独立测试签发器；独立测试密钥、issuer、audience、环境标识和测试数据 | 自动化测试、验签/规范化/有效期/nonce 测试、权限边界、模块集成、故障注入、迁移测试 | 测试 seed/key 只能用于测试；不得进入正式安装包或 Production key registry；测试身份不得被 Production 接受；测试向量保持协议测试用途，不替代可安装测试签发器 |
| **Development** | 显式开启的开发认证来源；明确标记为开发权限 | Mind Suite 开发调试、假数据/隔离副本验证、模块接口与流程测试 | 必须显式开启；不得冒充真实宿主身份；不得默认拥有 owner/admin/core 权限；不得访问或修改用户真实记忆数据；开发认证结果不得当作 Production 认证 |
| **Production** | 真实宿主签发的有效 Principal（当前 D-07 外部依赖未接入） | 正式运行、真实用户数据和生产操作 | 必须验证签名、issuer、audience、有效期、nonce、角色、入口、session 绑定和细粒度权限；缺失/错误/权限不足/会话不匹配/签发服务不可用时敏感与持久化操作全部拒绝；不得自动降级到 Test/Development；不得插件自签备用；无身份只允许明确列出的无隐私健康检查和版本诊断 |

- 既有 `principal-v1-test-vectors.json` 的测试 seed 继续作为协议/规范化测试向量，不得被打包成 Production 密钥或签发器。
- Production 验证器必须显式拒绝 Test/Development 的 issuer/audience/环境标识、kid 或测试密钥；开发模式与测试模式不能通过切换配置自动升格为 Production。
- 模式切换不改变 Memory 数据或授权规则；未知归属数据仍按 `quarantine` 处理。

**检查点 1 当前实现对应（`dsh-mind-sea/m1`）**

- `lib/runtime-mode.js`：`MODES`/模式策略、模式与数据根目录绑定、`resolveDataPath`/`ensureDataDir` 路径安全检查；Test/Development 通过启动环境 `DSH_MIND_MODE` 选择，Production 通过 `resolveRuntimeMode({ hostModeProvider })` 要求宿主提供的受信 mode 证明；当前插件没有宿主 provider 时 Production 失败关闭。
- `getRuntimeMode()` 在进程内首次解析后缓存，运行中修改环境变量不能切换；`configureMindDataRoot()` 将 Mind 存储绑定到模式根目录，尝试切换到另一模式会报 `E_MODE_MISMATCH`。
- 数据根目录为 `<DSH_HOME>/mind-modes/<mode>/`，要求真实目录、owner、`07777 == 0700`；数据子路径由 `resolveDataPath`/`ensureDataDir` 检查路径穿越、符号链接和真实路径。Test/Development/Production 各用独立目录、security、nonce 与 authority 策略。
- `lib/auth-context.js`：`createAuthContext`、`Authorizer.decide/authorize/sourceFor`；`lib/auth-gate.js` 使用 mode-aware 策略、AuthContext 和 Authorizer，工具、HTTP、背景入口经同一 Authorizer。
- 本轮不宣称 Production 宿主签发已接入；Production 真实宿主 Provider 仍属外部依赖，最终在检查点 9 验证。

### 3.4 统一授权接口

所有模块（Memory、Persona、Emotion、Relationship、Reasoning、Behavior、Expression、Core、Android 通信）从一开始只通过同一授权接口做权限判断：

```ts
AuthContext {
  mode: "test" | "development" | "production";
  characterId; entryId; actorId; sessionId?; caller;
  authSource;            // 由对应模式的可信认证适配器提供
  permissionsVersion;     // 权限策略版本，便于审计/轮换
}

AuthorizeRequest {
  operation;              // memory.read / memory.write / memory.core.write / ...
  sea?; resource?;
  requestId?; idempotencyKey?;
}

Authorizer.decide(context: AuthContext, request: AuthorizeRequest)
  -> { allow: boolean; reason?: string; evidence?: ... }
```

约束：

1. Test/Development/Production 使用不同认证来源；业务模块不得自行判断“调用者是不是 owner”。
2. 权限只由可信认证上下文提供，不能相信模型参数、工具 arguments、请求 payload 或调用方填写的 `source/entryId/characterId/actorId`。
3. `entryId/characterId/sessionId/caller/operation` 必须参与授权判断；`sessionId` 存在时由验证器与实际 `exec.agent.id` 绑定。
4. 幂等结果重放也必须重新检查当前权限、撤销状态和结果可见性，不能直接返回旧结果。
5. 未知归属数据默认 `quarantine`；权限不足、认证缺失、模式不匹配、策略不可用时一律 fail-closed。
6. Production 认证来源未来由宿主 Principal 适配器提供；Test/Development 使用各自的认证适配器；接入真实宿主时替换认证来源，不重写各业务模块。
7. 模块可以提出角色自主拒绝（Reasoning 的人格拒绝），但必须与权限拒绝、平台拒绝分开记录，不能把权限/平台限制伪装成角色意愿。

### 3.5 安全目标（等级 A / 等级 B）

- **等级 A：防止模型和普通参数伪造身份**：通过宿主签发、Ed25519 验签、有效期、nonce、session 绑定和统一授权实现。这是 Production 接入的最低安全要求；当前宿主签发尚未接入，Production 不能宣布通过。
- **等级 B：防止恶意插件盗用身份**：需要插件沙箱、独立进程/UID、宿主代执行或受控签名服务调用等额外隔离。当前普通插件与 DSH 核心共享 Node 进程/Android UID，隐藏字段、私有文件、0600 权限、普通 Hook/preload 不能实现等级 B；不得作此宣称。
- D-07 的 Production 宿主扩展必须同时明确它覆盖的是等级 A 还是等级 B；未提供等级 B 隔离时，只能声明较窄的威胁模型，不能宣称“任意普通插件不可伪造”。

## 4. Memory API 与数据契约

在 `docs/M1/memory-api.md` / `memory-model.md` 基础上保留并扩展。所有 Memory API 从设计阶段接收统一 `AuthContext`/`AuthorizeRequest`，在读取、写入、历史、导出、检索和迁移审核前执行权限过滤；模块不得直接读写权威存储。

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
- 权限过滤在检索/图遍历/向量候选阶段前置；不得先取全量再截断；无法确认归属的记录保持 `quarantine`，不得自动进入普通记忆域。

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
- **职责限定**：Android 原生通信负责事件传输、消息队列、ACK、重试、去重、死信处理、崩溃恢复和状态同步；现有 `bubble-cmd/result/state` 文件信箱可作为通信基础研究对象，**不作为可信身份签发或认证通道**。
- 当前 DSHAPP 检查：引擎启动前启动 `commandMailboxes`（bubble/logs/statusbar 文件信箱）；profile bundle 从 `$DSH_HOME/profiles/<profile>/package.json` 读取；没有发现通用的 Android 可靠事件队列宿主插件接口或 Principal 签发服务。D-07 生产宿主认证为外部依赖；不能把现有接口当作已有能力。
- 保留 `bubble-cmd.json` / `bubble-result.json` / `bubble-state.json` 现有语义；新可靠队列另设目录，见 `docs/M1/event-spec.md` §5。
- 业务消息不可变；投递元数据（attempt/nextRetryAt/DEAD）只在 sender state；ACK 与副作用顺序、崩溃恢复、损坏检测沿用现有 Node 参考实现要求。
- Android 事件在 Test/Development 使用对应模式的测试/开发认证；Production 事件只有在 D-07 宿主签发与可信注入接入后才须携带有效宿主 Principal/capability。Node 端验签后才进入 Memory/Core 权限检查，不信任消息里的 `entryId/characterId`；当前不得把未签名消息当作 Production 身份。
- Kotlin 原生端需按协议实现 outbox/ack/deadletter/quarantine、队列锁、状态校验与恢复，并与 DSH Android 生命周期/插件装配接线；当前源在独立 DSHAPP 仓库，需明确交付边界。D-07 真实宿主认证接入是后续检查点，不在本轮 Android 通信实现中假装完成。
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
