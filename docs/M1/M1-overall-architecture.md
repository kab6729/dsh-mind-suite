# M1-overall-architecture

- 版本：M1 设计稿（2026-12-24）
- 性质：**设计文档**。未修改代码、配置、运行数据；未开始 M2/M3。
- 基线：`t0-audit/M0/*`（8 份）与已有 T0 报告（`T0-源码审查报告.md`、`T0-补充审查报告.md`、`T0-Android版本差异审查.md`、`T0-MindSuite-升级审查报告.md`、`T0-B-完整数据备份报告.md`）。
- 冲突裁决：M0 报告之间如与源码不一致，以运行态源码（`~/.dsh/node_modules/dsh-mind-sea/lib` 等）为准；本设计不改变任何既有数据。

> 交叉引用：记忆模型/API/权限/事件/迁移/测试/决策分别见 `memory-model.md`、`memory-api.md`、`access-matrix.md`、`event-spec.md`、`migration-contract.md`、`test-plan.md`、`M1-decision-register.md`；本文不重复字段级细节。

---

## 1. 设计目标与边界

- 以 **DSH Mind** 为根基升级为统一角色心智系统（单角色、预留多角色）；不另建平行记忆库。
- 七个核心模块：Persona、Memory、Emotion、Relationship、Reasoning、Behavior、Expression；一个 Runtime：Mind Suite Core。
- 所有入口（DSH 主聊天、Android 桌宠、QQ、B站…）共享同一角色主体；**入口私有记忆隔离**。
- 现有能力与数据优先复用；破坏性行为（删除式巩固/截断、匿名写接口、绕过统一服务的直写）在 M2 中被替换。
- 不提前削减记忆能力来省 Token；减负在能力完整后进行。

**不在 M1 内**：实现、迁移、改配置、改代码、装依赖、发布 APK、升级 Android 0.5.2。

---

## 2. 系统分层

```text
┌──────────────────────────── 交互入口适配器层 ────────────────────────────┐
│ dsh-main (DSH 会话/工具)   android-pet (桌宠)   qq   bilibili   future... │
│  - 构造 EntryContext(characterId, entryId, sessionId, actorId, permissions)│
│  - 只负责协议/身份映射/传输；不写记忆文件、不维护人格/情绪状态            │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   ▼
┌──────────────────────────── Mind Suite Core ─────────────────────────────┐
│ ModuleRegistry/Lifecycle   EntryRegistry    PermissionContext             │
│ EventBus/Journal          StateCoordinator  ModelRouter/Scheduler          │
│ TaskQueue/Workers         Cache             CostMeter                     │
│ Error/Recovery            Locking (single-writer guards)                  │
└───────┬─────────────────────────────────┬────────────────────────────────┘
        ▼                                 ▼
┌──────────────────── 七个核心模块（唯一数据所有者） ─────────────────────┐
│ Persona     Memory       Emotion      Relationship  Reasoning  Behavior  Expression │
│ (人格)      (记忆)       (情绪)       (关系)        (判断)     (行为)    (表达)     │
│   │           │            │              │             │          │          │        │
│ 只读访问由 Memory API / State 接口统一提供；模块不得直接读写彼此存储                │
│ Memory 是唯一能写记忆数据（memory records/relations/revisions/shares/raw）的模块  │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   ▼
┌──────────────────────────── 存储与模型层 ────────────────────────────────┐
│ MemoryStore (v2 append-only, derived indexes)   PersonaStore   EmotionStore │
│ RelationshipStore  EventJournal  RawArchive  Backup/Verify/Export/Import    │
│ ModelGateway (provider configs, timeout, fallback, cost)                    │
└──────────────────────────────────────────────────────────────────────────┘
        ▲
        │（只读/回滚）旧数据：mind/ v1（seas/global、xiyue、根级遗留）、heart/、roles/、fatfish-pet/
        └ 旧插件 mind-sea / fatfish 在迁移完成前继续运行；切换后只经兼容适配器访问新 Store
```

### 2.1 模块职责、输入/输出、数据所有权

| 模块 | 职责 | 输入 | 输出 | 数据所有权（唯一权威） |
|---|---|---|---|---|
| **Core** | 生命周期、模块注册、事件总线/日志、入口身份与权限、状态协调、模型调度、缓存/任务队列、错误恢复、成本计量 | 适配器事件、模块请求、配置 | 事件分发、调度结果、审计、统计 | 运行时配置（entries/character 注册表、model 路由、限额）、事件日志、任务/缓存/成本日志、锁 |
| **Persona** | 四层人格（核心身份/稳定人格/情境人格/演化状态）、渲染、版本、覆写、演化提案 | Core ctx、人格编辑/审批、Emotion 状态摘要（情境渲染）、演化证据 | 渲染文本/结构化人格、版本/差异、行为边界 | `persona/`（state、revisions、proposals、overrides） |
| **Memory** | 采集/分类/存储/关联/检索/注入取数/巩固/修订/冲突/共享审批/原文柜/日记/导入导出/备份校验迁移回滚 | 各入口写入请求、Core 事件、Persona/Emotion/Relationship/Reasoning 查询 | MemoryRecord/Relation/Revision/Share、原文、检索结果、时间线、统计 | `memory/`（records、relations、revisions、shares、raw archive、access log、indexes） |
| **Emotion** | 七维情绪、mood、衰减、置信度门控、情绪事件/时间线、主动行为门控信号 | 事件（语义分析结果）、Memory 提供的历史情绪回顾（只读）、owner 覆盖 | 当前情绪快照、情绪事件、情绪时间线 | `emotion/`（state、events、rules） |
| **Relationship** | 对象身份、熟悉/信任、类型、共同经历（引用记忆 id）、互动习惯、边界、历史、变化原因/置信度 | 事件 + 证据（Memory id）、关系变更提案 | 关系快照、历史事件、变更建议 | `relationship/`（state、history、boundaries） |
| **Reasoning** | 综合人格/记忆/情绪/关系/事件形成判断；区分事实/推测/未知；给出证据与置信度 | Event、Memory 检索结果、Persona/Emotion/Relationship 快照 | 结构化判断（可持久化时写入 Memory 为 `sourceType=model_inference` 的 Reflection/记录） | 无独立长期记忆权威；仅运行期缓存/判断结果引用；持久化经 Memory API |
| **Behavior** | 主动行为（聊天/提醒/碎碎念/桌宠动作意图）的门控、优先级、冷却、频率、开关、执行决策 | 判断、情绪/关系状态、配置、调度 tick | BehaviorProposal / ActionRequest（交给入口适配器执行） | 运行期行为状态（冷却/配额/优先级队列）；长期行为结果写入事件日志/经 Memory 候选 |
| **Expression** | 将心智状态转为文字/语气/动作意图；不含动画文件名/素材路径 | Persona 风格、Emotion、Relationship、Behavior/Reasoning 结果 | `ExpressionPlan`（text/tone/actionIntent）与面向入口的意图 | 无持久权威状态（可缓存）；输出意图给入口适配器 |
| **入口适配器** | 协议/身份/传输；把平台事件规范成统一事件；把 ExpressionPlan 映射为 UI/动画/消息 | 平台事件、ExpressionPlan | 统一事件、平台输出 | 平台侧状态（如 Android 动画映射/本地缓存），不拥有心智状态 |

**规则**：
- 只有 Memory 模块能写 `memory/` 下文件；其他模块经 Memory API 读写，无直接文件系统访问。
- 只有 Persona 能写 `persona/`；只有 Emotion 能写 `emotion/`；只有 Relationship 能写 `relationship/`。
- Core 只写其运行时数据；不写模块权威状态。
- 任何模块不得重复保存同一份权威状态（例如 Emotion 不存人格，Memory 不存当前情绪快照为权威，Persona 不存关系数值）。

### 2.2 模块依赖（只允许以下方向）

```text
Core ← (所有模块)
Persona ← (Emotion/Behavior/Expression 读取；Memory 读人格仅用于来源标注/渲染)
Memory  ← (Core/Persona/Emotion/Relationship/Reasoning/Behavior/Expression 调用 API)
Emotion → 读 Memory(历史情绪证据，只读) + 写自身 state
Relationship → 读 Memory(证据，只读) + 写自身 state
Reasoning → 读 Memory/Persona/Emotion/Relationship；写回 Memory（仅以 model_inference 记录）+ 自身缓存
Behavior → 读 Reasoning/Persona/Emotion/Relationship + 写自身运行态
Expression → 读 Persona/Emotion/Behavior/Reasoning；无持久写
```

禁止：Memory 反向调用模块的写接口；Reasoning 直接写 Emotion/Relationship（应产出事件，由对应模块根据规则应用）；适配器直接写 Store。

---

## 3. 核心运行时（Mind Suite Core）

| 组件 | 契约 |
|---|---|
| `ModuleRegistry` | 注册/启动/停止/健康检查；模块声明 `id, version, dependencies, storageOwner`；启动按依赖拓扑；失败隔离（非必需模块失败不拖垮核心；必需模块失败进入安全模式）。 |
| `EntryRegistry` | 维护 character_id、entry_id 注册表与每个入口允许的 scopes/权限；由 owner 配置；默认拒绝未注册 entry。 |
| `EntryContext/MemoryAccessContext` | 见 `memory-api.md` §1；由适配器提供，Core 校验签名/归属（进程内信任边界 + 注册校验）；**无有效 entry 不发任何 Memory/Emotion/Persona 请求**。 |
| `EventBus` | 持久化事件日志 + 至少一次投递 + 消费幂等（详见 `event-spec.md`）；事件不可变。 |
| `StateCoordinator` | 跨模块一致性：事件 → 一次综合分析 → 各模块应用（各自事务）→ 结果事件；提供 `snapshot(characterId)`（入口按权限裁剪）。不允许模块各自重复做同一事件的完整分析（共享 `AnalysisResult`）。 |
| `ModelRouter` | 任务类别→模型/供应商选择；超时、重试、降级到本地规则或备用模型；输入/输出/召回 Token、缓存命中、费用、延迟计量；预算配额；详见 §6。 |
| `TaskQueue` | 后台巩固/摘要/索引/清理；持久队列，可暂停/恢复/重试；不阻塞实时对话；任务记录输入/输出/耗时/状态。 |
| `Cache` | 只缓存可重建数据（检索/注入/渲染）；按 ctx 权限键隔离；共享撤回时失效（版本号/epoch）；不缓存敏感原文到无权限域。 |
| `Locking` | MemoryStore 单写者锁（跨进程文件锁 + 进程内串行队列）；其他 Store 同；读快照；锁超时返回 `E_LOCK_TIMEOUT`。 |
| `Error/Recovery` | 统一错误模型 `{code,message,retryable,details}`；崩溃恢复：事件日志重放 + 幂等；模块启动自检；降级模式（只读/维护）。 |
| `CostMeter` | 每次模型调用记录事件 id、任务、模型、token、耗时、缓存、结果；按 character/entry/day 统计；只建基线，不先做削减。 |

### 3.1 数据布局（升级后的 DSH Mind；非平行库）

旧数据（只读/兼容，迁移完成前保持原样）：
`$DSH_HOME/mind/{config.json,bindings.json,profiles,seas/**}`、`$DSH_HOME/heart/**`、`$DSH_HOME/roles/**`、`$DSH_HOME/fatfish-pet/**`

新 Store（M2 实现、M3 迁移后启用；同属 DSH Mind，不另建插件/第二记忆库）：

```text
$DSH_HOME/mind/v2/
  manifest.json                         # schema_version, character_ids, created_at, migration_id
  characters/<character_id>/
    memory/
      records.jsonl                     # append-only 版本化记录日志；当前状态=每 id 最新版本
      relations.jsonl                   # append-only 关系（含 legacy 映射）
      revisions.jsonl                   # 修订/合并/归档/恢复审计
      shares.jsonl                      # 共享提案/审批/撤回
      conflicts.jsonl                   # 冲突记录（append-only 版本行）
      access.log.jsonl                  # 访问/拒绝/导出/管理操作审计（按策略脱敏）
      raw/<entry_id>/<session_id>/<YYYY-MM-DD>.jsonl   # 不可变原文柜
      indexes/                          # 派生索引（可按 records 重建）
    persona/{state.json,revisions.jsonl,proposals.jsonl,overrides.jsonl}
    emotion/{state.json,events.jsonl,rules.json}
    relationship/{state.json,history.jsonl}
  runtime/
    entries.json                        # entry 注册表/权限（owner 配置）
    events/journal.jsonl                # 事件日志（或分片）
    events/processed.jsonl              # (consumer,eventId) 去重
    jobs/ · cache/ · locks/ · model-calls.jsonl · idempotency.jsonl
```

- **v2 不是平行数据库**：它是 DSH Mind 的升级存储；`mind/v1` 旧树在迁移完成后作为只读归档（回滚用），运行时不再双写。
- 索引为派生数据，删除可重建；不作为权威。
- 物理布局细节在 `memory-model.md` §7；迁移见 `migration-contract.md`。

---

## 4. 数据流与事件流

### 4.1 一次入口交互（目标闭环）

```text
入口事件 → EntryContext(entry, session, actor)
  → Core：校验/去重/写事件日志 → 事件总线
  → 事件归一化（文本/图片/交互/时间/来源/可信度）
  → 一次综合分析（本地规则优先；必要才调模型；AnalysisResult 持久化引用）
  → Memory.recall(ctx, 查询) 仅取授权范围（entry+shared+system）
  → Emotion.apply(事件, 分析) / Relationship.propose(证据)
  → Reasoning.judge(综合上下文) → 结构化判断
  → Behavior.decide(是否主动/是否回应/冷却/优先级)
  → Expression.render → 入口适配器执行（文字/动画意图）
  → 重要经历沉淀：Memory.remember(candidate, ctx)（推断标 model_inference）
```

- **同事件只做一次综合分析**：`AnalysisResult{eventId, modelVersion, memoryCandidates[], emotionShifts[], relationshipHints[], uncertainty[]}` 被 Memory/Emotion/Relationship/Reasoning 共享（各自应用各自的事务）；不允许模块分别调用模型重复分析同一事件。
- 所有写操作带幂等键（`eventId` + operation），重试不产生重复副作用。

### 4.2 状态与快照
- 每模块权威状态可 `snapshot(ctx)`：Emotion/Pesonality/Relationship 返回按入口权限裁剪后的快照；Memory 提供检索/注入。
- 入口（Android 桌宠）只读取统一状态快照与 ExpressionPlan；不允许在其本地维护独立人格/情绪；本地可缓存只读快照并标记 `stale/updated_at/fetched_at`（沿用之前 `comm-protocol` 约定）。

### 4.3 事件与 Android
- 现有 `bubble-cmd.json`/`bubble-result.json` 保留为低频命令/回执；`bubble-state.json` 保留为最新状态快照；**三者都不承担可靠事件队列**。
- 新增 `$DSH_HOME/bridge/events/{android-to-dsh,dsh-to-android}/{outbox,ack}` 每消息一文件、单一写入方、原子写、ACK、重试、去重、持久化、协议版本（`event-spec.md` §5）。
- Android 桌宠点击/拖动/长按等事件经 `android-to-dsh` 进入 Core→Memory/Emotion/Relationship；心智状态/表现意图经 `dsh-to-android` 回传；采集范围可配置（默认点击/长按/拖动结束；可关）。

---

## 5. 模型调用调度与 Token 成本（不削减记忆能力）

### 5.1 本地/模型分工
- 本地：校验、权限过滤、去重、基础分类/标签规则、时间衰减、关键词/图检索、缓存、任务队列、冷却、频率/配额、事件幂等、状态转换。
- 模型：复杂语义分类、歧义/冲突分析、关系变化判断、重要性与长期意义、跨事件归纳、复杂认知修正。
- 模型不可用：本地能力继续；记录 `degraded`；不丢事件/不丢写入；待验证。

### 5.2 渐进式上下文注入（**区分存储层 L0–L3 与注入层 I0–I2**）
| 层 | 内容 | 预算/触发 |
|---|---|---|
| I0 | 核心身份、核心规则、输出边界（Persona core + system rules） | 每次；固定小预算 |
| I1 | 当前入口上下文、相关共享/私有记忆摘要、当前情绪/关系摘要（按权限裁剪） | 每次或按需；有上限 |
| I2 | 按需召回的详细记忆、原文、证据（工具/检索调用） | 不自动注入；需要时取 |

- 存储层 L0/L1/L2/L3 是数据组织（人设/识海/日记/原文柜&会话），与 I0/I1/I2 不是同一概念。
- 注入内容为**引用+摘要/文本**；I2 才读原文；摘要不替代原文（原文另存不可变 raw archive）。

### 5.3 模型调度与会话/成本
- `ModelScheduler`：任务队列（优先级/超时/重试/退避/降级链）；同类事件合并分析一次；缓存键 `(eventId,taskType,modelVersion)`；结果供多模块消费。
- 计量：`model-calls.jsonl`（eventId、task、provider/model、prompt/completion tokens、cacheHit、latency、fallback、cost）、召回 token、后台任务 token、缓存命中率、模型调用次数。
- 预算：每 character/entry/day 上限配置；超限降级本地/延后非实时任务（不影响权限/数据保护）。参数待决策（D-08）。

---

## 6. 运行生命周期与错误恢复

| 阶段 | 步骤/约束 |
|---|---|
| 启动 | Core → 读 manifest/entry 注册表 → 获取 store 单写者锁 → 校验 schema → 启动记忆/人格/情绪/关系 → 启动事件日志恢复（未处理事件重放，幂等）→ 适配器（dsh-main/QQ/Android 桥）→ 健康报告。 |
| 正常 | 实时对话只做必要分析；后台任务（巩固/索引/摘要）低优先级、可暂停；不阻塞交互。 |
| 关闭 | 停止接收新事件 → 排空/持久化任务 → flush 写入 → 释放锁；崩溃时依赖 append-only/rename/幂等重放。 |
| 存储故障 | 只读模式/维护模式；明确错误码；不静默丢数据；坏 JSONL 行隔离到 quarantine 但不丢弃原文件。 |
| 模块失败 | 非核心失败降级；核心（Memory/Persona）失败进入安全模式（禁止写入，允许读已缓存/快照）；上报事件。 |
| 版本不兼容 | manifest schema_version 校验；不兼容拒绝启动写入并提示迁移；不做自动降级写。 |
| 数据校验 | 启动/定时 `verify`（记录完整性、索引可重建）；失败告警并进入维护模式。 |

---

## 7. 现有实现复用/替换策略（与 M0 对应）

| M0 能力 | M1 处理 | 标签 |
|---|---|---|
| 文件存储/原子写 | 沿用语义，升级为版本化 append-only + 索引；单写者 | 需要重构 |
| sea/bindings/profile 兼容 | 旧 sea 作为 legacy 映射到 domain/entry；bindings 保留读取 | 现有可复用/需要扩展 |
| 节点/边/权重/衰减/召回 | 字段化保留 legacy；新模型扩展；recall 纯读 | 需要扩展/重构 |
| 8 个 mind_* 工具 | 保留名/参数作兼容层，内部转新 API | 现有可复用（适配） |
| 原文柜 | 原样保留为 raw archive，新增 entry/session 索引；ref 兼容 | 现有可复用 |
| 夜间/启动巩固 | 改非破坏式（归档+版本+审计），定时器保留但写 v2 | 需要重构 |
| HTTP 路由 | 保留路径兼容（迁移后映射 v2），加鉴权与访问上下文 | 需要重构 |
| FatFish heart.js | 情绪算法作为 Emotion 基准；数据/状态统一到 EmotionStore（M4） | 现有可复用 |
| FatFish persona | 人格内容来源之一；唯一 Persona Provider（P5 待定） | 需要重构 |
| FatFish watch/recentMind/heart_diary | 全部改走 Memory API/事件；不再直写图/独立日记 | 需要重构 |
| 0.3.0 信箱 | 保留 cmd/result/state；新增可靠事件队列；命令并发修复（0.5.2 回移）后续 | 需要扩展 |
| dsh-core-memory | 进入禁用/排除清单；若发现激活需清除（待验证） | 尚待验证 |

---

## 8. 多入口与权限（摘要）

- 统一 `character_id`；每个入口有 `entry_id`、会话、actor、permissions；入口只能读写自身 entry + shared + system；跨入口私有访问拒绝。
- 未知归属/待审旧数据进入 `quarantine` 隔离域（不是普通 entry；仅 owner/admin 可读），由 owner/admin 通过 `migration.review` 放行到 entry/shared/system；任何入口默认读不到 quarantine。
- 所有会修改持久状态的操作必须带 `idempotencyKey`；事件触发的写操作用派生的 `evt:<characterId>:<consumerId>:<eventId>:<opSuffix>`，事件重试不得产生重复记录（细节见 `memory-api.md` §1、`event-spec.md` §3.1）。
- 所有 Memory/Emotion/Relationship/Persona API 必须带 ctx；存储层强制过滤；不依赖提示词。
- 资源共享/审批/撤回/审计按 `access-matrix.md`、`memory-api.md` 执行；旧 `xiyue` 数据先按 legacy 归属（D-03）。

---

## 9. 错误模型（统一）

```jsonc
{ "ok": false, "error": { "code": "E_*", "message": "human readable",
  "retryable": false, "details": {}, "requestId": "..." } }
```
- 错误码表见 `memory-api.md` §2；事件/通信错误见 `event-spec.md`；不得吞错，不得以部分成功冒充成功。

---

## 10. 关键设计自检（对应本轮验收）

- [x] 单一角色主体：`character_id` 登记与所有记录字段（D-01 值待确认）。
- [x] 唯一 Persona Provider 设计（P5 待决定源，不在设计里定案）。
- [x] 唯一 Emotion 权威设计（heart.js 为基准）。
- [x] Memory 唯一写入者；FatFish 直写路径纳入替换清单。
- [x] 权限在 API/存储层；默认回退 xiyue 被移除（设计）。
- [x] 可靠事件队列与 0.3.0 现有信箱定位分开。
- [x] 数据保护（非破坏式巩固/截断/合并/删除归档/版本/审计/备份回滚）。
- [x] 迁移契约覆盖 M0 全部风险。
- [x] 成本控制（本地优先、一次分析多模块复用、I0/I1/I2、调度、计量）。
- [x] 未擅自决定 P1/P5/旧数据归属等，已入决策表。
