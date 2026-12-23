# event-spec

- M1 设计稿；未实现。
- 覆盖：统一事件模型、事件类型、生命周期/幂等/重试/恢复、Core 事件日志，以及 Android 0.3.0 宿主通信协议（保留旧信箱定位、新增可靠双向事件队列）。
- 与 `memory-api.md`、`access-matrix.md` 的权限/上下文保持一致。

---

## 1. 统一事件信封（Core 内部与适配器入站）

```ts
interface SuiteEvent {
  eventId: string;              // 全局唯一，建议 UUIDv7；幂等键
  schemaVersion: string;        // "1.0"
  characterId: string;
  entryId: string;              // 注册入口；无入口的旧数据不伪造
  sessionId?: string;
  actorId?: string;             // 用户/角色 id（可空）
  type: string;                 // 见 §2 词表（namespace.action）
  occurredAt: number;           // 平台发生时间(ms)
  ingestedAt?: number;          // Core 收到/落盘时间
  correlationId?: string;       // 同一交互链
  causationId?: string;         // 触发本事件的事件 id
  source: { adapter: string; version?: string; platformMessageId?: string };
  payload: Record<string, unknown>;  // 由 type 定义
  confidence?: number | null;   // 仅推断/观察类；未知 null
  sensitivity?: "normal"|"sensitive"|"restricted"|"unknown";
  signature?: string;           // 暂不使用（见 §6 认证待决策）
}
```

约束：
- `eventId` 由**产生方**生成（UUIDv7），在同入口重试时保持不变；**所有事件必须有 `eventId`**；事件信封不设可选 `idempotencyKey`，去重身份统一用 `eventId`；接收方以 `(consumerId, eventId)` 去重。
- `characterId/entryId` 必须与 ctx 一致；无有效 entry 的事件被拒绝（`E_UNAUTHORIZED`）。
- 事件不可变：写入事件日志后不修改；更正通过新事件 + `causationId`。
- 正文/图片等大载荷放在 payload；若超限用引用（`attachmentRef`/`rawRef`），事件只存引用与摘要。
- 内部事件同样走信封；模块只通过 Core 发事件/读事件，不直接互调写接口。

## 2. 事件类型（可扩展命名空间）

| 命名空间 | 事件 | 说明/载荷要点 |
|---|---|---|
| `message` | `message.user`, `message.assistant` | `{content, parts?, source:{kind}, sessionId}`；用于对话 |
| `interaction` | `interaction.pet.tap`, `interaction.pet.longpress`, `interaction.pet.drag.start/move/end`, `interaction.pet.spawn`, `interaction.pet.hide` | Android 桌宠交互（采集范围可配置，默认 tap/longpress/drag.end）；`{x,y,durationMs?,target?}` |
| `memory` | `memory.created`, `memory.updated`, `memory.archived`, `memory.corrected`, `memory.merged`, `memory.shared`, `memory.revoked`, `memory.conflict.detected` | 由 Memory 在事务成功后发出（附带 recordId/revisionId，不附全文） |
| `emotion` | `emotion.changed`, `emotion.event` | `{before, after, reason, confidence, sourceEventId}`（after 可为摘要） |
| `relationship` | `relationship.proposed`, `relationship.changed` | `{subjectId, changes, evidenceMemoryIds, confidence}` |
| `reasoning` | `reasoning.requested`, `reasoning.completed`, `reasoning.failed` | 请求/结果（`judgmentId`, `findings`, `evidence`, `unknowns`, `confidence`） |
| `behavior` | `behavior.proposed`, `behavior.approved`, `behavior.executed`, `behavior.suppressed` | 阈值/冷却/优先级；执行由入口适配器 |
| `expression` | `expression.requested`, `expression.rendered` | `{state, action, intensity, text?, tone?}`；见 §4 |
| `model` | `model.call.started/completed/failed` | 仅成本/调度审计（事件 id、任务、模型、token、耗时） |
| `system` | `system.startup`, `system.shutdown`, `system.error`, `system.migrated`, `system.permission_denied` | 运行/恢复可观测性 |
| `android` | `android.command.*`, `android.state.*`, `android.event.*`（桥接层） | 见 §5；桥接层映射到统一事件 |

事件 payload 必须由契约校验；未知 type 进入 `system.unknown_event` 记录（不静默丢弃；不自动处理）。

## 3. 处理生命周期（至少一次 + 幂等）

```text
产生 → 校验(schema/ctx) → 写入 Core event journal（durable, append+fsync）
     → 去重检查 (consumer, eventId) → 分发消费者（每消费者独立事务）
     → 成功则记录 processed(eventId, consumer, resultRef) → ACK/确认
     → 失败：记录 attempt/nextRetryAt；指数退避重试；超阈值 → deadletter（仍保留，人工处理）
```

- **幂等**：每个消费者按 `(consumerId, eventId)` 去重；副作用写成原子事务。由事件触发的 Memory 写入**不得**直接用 `eventId` 作为 Memory 幂等键，必须使用 §3.1 的派生键 `evt:<characterId>:<consumerId>:<eventId>:<opSuffix>`；重复投递不得重复写记忆/情绪/关系/发送表达。
- **重试**：仅对 `retryable` 错误；指数退避 + 抖动；最大尝试次数配置（建议 10，可配）；超限进入 deadletter 并向 owner 报警，不静默丢。
- **顺序**：同一 `(entryId, sessionId)` 保序；跨入口不保证全局顺序；依赖通过 `causationId` 表达。事件带时间戳，处理器需容忍乱序（按 occurredAt 排序/幂等）。
- **恢复**：进程重启后读取 event journal 与 processed 表；未完成/未确认事件重放；deadletter 可重放（admin）。事件日志可分段/归档，但不丢未确认事件。
- **审计/成本**：事件日志保留（按策略）；模型调用成本单独记 `model-calls.jsonl`。

### 3.1 事件幂等与 Memory 幂等映射（B4）

- 三级身份：
  1. **消息级**：`eventId`（必需、重试不变）是事件唯一身份。
  2. **处理级**：`(consumerId, eventId)` 持久去重（`events/processed`）；同一消费者最多一次成功副作用。
  3. **写入级**：由事件触发的 Memory API 写操作必须用派生键
     `idempotencyKey = "evt:" + characterId + ":" + consumerId + ":" + eventId + ":" + opSuffix`
     （`opSuffix` 区分同一事件的多条写入：如 `mem:1`、`mem:2`、`diary:1`）。直连接口调用则由调用方自带 `idempotencyKey`（所有写操作必填）。
- 事务顺序：处理消费者 → 若涉及 Memory 写入，先以派生键调用 API（返回 `recordId/version/revisionId`）→ 再写 processed 标记。**若进程在“API 写入成功、processed 未写”之间崩溃**，重放时同一派生键使 API 返回首次结果，不产生第二条记录；随后补写 processed，并按状态写 ACK。
- 事件重试不改变 `eventId`、不重新生成派生键；跨入口重试/重复投递同样按 `eventId` 去重。
- 如果同一事件的不同消费者产生不同的 Memory 写入，`consumerId` 与 `opSuffix` 保证互不冲突；同一消费者同一事件的同一逻辑写入必须复用同一 key。
- processed 标记与事件日志的保留期不得短于事件重放窗口；过期前的重放必须仍能查到结果（Memory 幂等日志保留 ≥30 天或与事件保留期一致，取较长者）。

## 4. ExpressionPlan（统一表现意图，不绑动画文件名）

```ts
interface ExpressionPlan {
  schemaVersion: "1.0";
  characterId: string; entryId: string;
  state: string;        // 表现状态（P1 待定）：如 happy/calm/sad/worried/thinking/idle/...
  action?: string;      // 意图：greet / nod / comfort / idle / play / listen / ...
  intensity?: number;   // 0..1
  text?: string;        // 可选自然语言（由 Expression 输出）
  tone?: string;        // 可选语气标记
  ttlMs?: number;       // 表现意图有效期
}
```
- 由 Expression 生成，经 Behavior 门控/入口适配器转换为平台动作（Android 动画 ID、音效、气泡等）。**Mind 不存具体动画文件名/素材路径**。
- 表现状态 → 动画 ID 映射由入口适配器/配置负责；P1（情绪→表现状态映射）未确认（D-06）。

## 5. Android 0.3.0 通信协议

### 5.1 保留的现有通道（不改变定位）
- `bubble-cmd.json`：Node→原生 命令（set/get/notify/state 等），带 `id`、等待回执；
- `bubble-result.json`：原生命令回执（按 id 配对）；
- `bubble-state.json`：Node→原生 最新运行状态快照（单向、可覆盖、读后删、无 ACK）。
- **都不是可靠事件队列**；`bubble-state.json` 不用于传递可丢失的语义事件。
- 0.5.2 的 `commandGates`（命令串行化）属后续回移项，不影响本协议。

### 5.2 新增可靠双向事件队列（设计，B5 明确状态机）

存储：App 私有目录（Node 与 Android 同 App 沙箱），每方向独立目录、**每消息一文件**、**每个目录只有一个写入方**：

```text
$DSH_HOME/bridge/events/
  android-to-dsh/
    outbox/        <seq 12位>-<messageId>.json   # 仅 Android(Kotlin) 写；发布后不可变
    ack/           <messageId>.json               # 仅 DSH(Node) 写
    deadletter/    <seq 12位>-<messageId>.json    # 仅 Android 写（发送方归档失败消息）
    quarantine/    <messageId>.json               # 仅 DSH 写（接收方保存非法消息副本）
    state-sender.json                             # 仅 Android 写（下一 seq、attempt/退避）
    state-receiver.json                           # 仅 DSH 写（处理游标、已处理集合引用）
  dsh-to-android/
    （镜像：outbox/ack/deadletter/quarantine/state-sender.json/state-receiver.json）
```
- 路径中 `android-to-dsh` 的 sender=Android/receiver=DSH；`dsh-to-android` 反之。发送方**只**写自己的 `outbox/`、`deadletter/`、`state-sender.json`；接收方**只**写 `ack/`、`quarantine/`、`state-receiver.json`、并可在自己的 `outbox/` 写反向消息。双方都不修改/删除对方拥有的目录/文件。
- `messageId/eventId` = UUIDv7，全局唯一；`messageId` 用于文件名/ACK 配对，`eventId` 用于幂等；`seq` 为发送方持久单调递增（12 位，持久化于 `state-sender.json`，重启取已用 max+1 继续）。**排序按 seq；缺号允许（发送失败/跳过），但接收方按游标顺序处理。**
- 文件格式：`outbox` 业务消息**不可变**（发布后不再改写）：`protocolVersion,messageId,eventId,characterId,entryId,sessionId?,type,occurredAt,payload,createdAt`。**投递元数据（status, attempt, nextRetryAt, lastError, deadReason）只保存在发送方拥有的 `state-sender.json` 中，与业务消息分离**；重试只读取同一不可变文件，不修改 business payload/eventId/messageId，也不重写 outbox 文件。

**发送方状态转移（每消息）：**
```text
NEW ──写 tmp + fsync + rename 到 outbox/ + fsync(dir)──> PENDING（提交点）
PENDING ──收到 ACK processed|duplicate──> 删除 outbox 文件 ──> DONE
PENDING ──收到 ACK rejected|unsupported_version(terminal)──> 移动(rename)到 deadletter/ ──> DEAD
PENDING ──ACK error(retryable) 或超时──> 在 state-sender.json 更新 attempt/nextRetryAt，以退避(1s→60s)重试；重新读取同一不可变 outbox 文件，不重写消息、不改变 eventId/messageId/payload ──> PENDING
PENDING ──达到最大尝试次数──> 移动到 deadletter/，记录 state（不自动删除）──> DEAD
```
- 崩溃/持久化顺序：**outbox 文件 rename 完成即为“已提交”**；rename 前的 tmp 文件不视为消息（启动清理残留 tmp，不算失败）。发送方启动扫描 `outbox/`（未 ACK 继续等待/重试）与 `deadletter/`（仅报告，不自动重试）；`state-sender.json` 仅用于 seq/退避计时，丢失可重建（取文件名 max seq）。
- **接收方状态转移：**
```text
读 outbox 中 seq > cursor 的最小 seq → 完整读取 → 校验(version/schema/entry/character) 
  ├─ 合法 → 去重(consumerId,eventId) → 处理（事件日志/API，幂等）→ 写 ack（processed|duplicate）→ cursor=seq → 持久化 state-receiver
  ├─ 非法/不可处理（terminal）→ 复制原文件到 quarantine/（接收方拥有）→ 写 ack rejected/unsupported_version → cursor=seq
  └─ 暂时失败(retryable：锁超时/磁盘满等) → 不写 ACK、cursor 不前进（队头阻塞保证顺序）；稍后重试
```
- **ACK 写入顺序**：ack 先写 `ack/.tmp-<messageId>` → fsync → rename 到 `ack/<messageId>.json` → fsync(dir)。ACK 是接收方对消息的唯一确认；`processed` 仅在副作用已落盘/事务提交后写；`duplicate` 可对有 processed 记录的重放消息直接写。接收方崩溃在“副作用完成、ACK 未写”之间：重启后重读同一消息，按 `(consumerId,eventId)` 去重并返回 duplicate/processed ACK；不重复副作用。
- **ACK 清理**：接收方仅在对应 outbox 文件已不存在且超过宽限期（如 24h）后删除 ack（ack 属接收方写入）；接收方始终保留 `(consumerId,eventId)` 去重记录；发送方若在 ack 被清理后重发同一 eventId，接收方应返回 `duplicate` 的 ACK（从持久去重记录）并结束。**不允许因清理 ACK 而丢消息或重做副作用。**
- **重试语义**：发送方的“重发”= 在 `state-sender.json` 记录 attempt/nextRetryAt，并让接收方继续读取**同一不可变 outbox 文件**（业务消息不重写；eventId/messageId/payload 不变）；接收方暂时失败时保持队头阻塞，直到可重试成功；不静默跳过。
- **deadletter**：terminal failure（rejected/unsupported）或超过最大尝试 → 发送方 move 到自己的 `deadletter/`；永不自动删除；记录 `state-sender.json`；owner/admin 可导出/重放/清理（清理需审计）。`quarantine/` 由接收方保存非法原文（不删）；同样不自动清理。
- **版本不兼容**：接收方校验 `protocolVersion`（如 "1.0"）；不支持则写 `unsupported_version` ACK（terminal）并保留 quarantine 副本；不做隐式降级。
- **体积/格式**：单消息 payload 建议 ≤256KB；超出使用附件/引用；JSON 必须可解析；损坏消息进入 quarantine + rejected ACK，不阻塞其他（终态可跳过 cursor）。
- **轮询**：适配器每 250ms 轮询（沿用现有节奏；可配），或 inotify；恢复时先对账再进入轮询。
- **认证/信任边界**：文件位于 App 私有目录（同一 uid），无网络；`entryId` 由适配器填入，Core 按注册表校验。**不实现密码学签名**（`signature` 保留）；跨 app/网络需额外认证（D-07 待确认）。

### 5.3 事件映射（Android）
- Android→DSH：`interaction.pet.tap|longpress|drag.start|drag.move|drag.end|spawn|hide` → Core 事件；再由 Core 触发 Emotion/Memory/Relationship（按规则/权限）。
- DSH→Android：`expression.requested`/`system.state`（状态快照、表现意图）→ Android 入口适配器更新动画/UI；不直接使用 Emotion 内部文件。
- `bubble-state.json` 仅用于旧的运行状态快照（thinking/working/…），与上述事件队列并存、互不替代；若两者冲突，以事件队列的语义事件为准，快照仅显示。
- 点击/拖动等事件**是否写入长期记忆**由 Memory 候选规则/权限决定；不自动把每次点击写成事实记忆（方案：交互行为≠好感度）。

---

## 6. 错误、超时、审计

| 项 | 规则 |
|---|---|
| API/事件校验错误 | 返回/记录 `E_VALIDATION`；不进入处理，仍 ACK `rejected`（带 code），防止无限重试 |
| 重试错误 | 写 `attempt+1`，按退避；不重复 ACK processed |
| deadletter | 超阈值标 deadletter，保留事件与原因，owner 可重放/丢弃（丢弃需审计） |
| 超时 | 模型/工具/桥调用超时值按任务类别配置；超时 → `E_TIMEOUT`/重试（幂等） |
| 损坏文件 | JSON 无法解析：保留文件移到 `quarantine/`（不删），记录 system.error；不影响其它消息 |
| 审计 | 事件处理/重试/死信/权限拒绝写 `access.log`/事件日志；不写敏感正文 |
| 日志脱敏 | 事件日志/成本日志不含凭据/完整私有正文（只存 id/摘要/hash） |

## 7. 与 Memory API 的对接

- `message.user`/`message.assistant` → 仍由原会话捕获逻辑（迁移后走 Core 事件）写 `raw` archive；不是每条消息自动 `remember`（候选由规则/模型提出，经 `memory.remember`）。
- `memory.*` 事件由 Memory 模块在事务提交后发出（不自行重入写记忆）；消费者失败可重放，但 Memory 以 `eventId` 幂等。
- `reasoning.completed` 若产生持久化认知，必须经 `memory.remember(sourceType=model_inference)` + `sourceRecordIds`；EventHandler 不直接写 Store。
- `expression.requested` 不写 Memory；`behavior.*` 的运行态在 Behavior，长期记录经事件/记忆候选。

## 8. 待决策（见 M1-decision-register）

- D-07：桥接认证模型（App 私有目录信任边界 vs 额外 token/签名）；轮询 vs inotify。
- D-06/P1：表现状态词表。
- 事件日志保留期限/压缩策略；附件引用协议。
