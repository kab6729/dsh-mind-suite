# FINAL-ARCHITECTURE — 内部管理系统 + M1/M2 统一心智架构

基线：`dsh-mind-sea/m1` 当前 HEAD `a10a95e177bb5bdc41577bf71f78b4bb6a710c86`。本文件是收敛后的目标架构；当前 M1 代码是它的基础，不宣称 M2 已实现。

## 1. 不变量

1. 唯一权威 Memory：旧 `mind_graph`/diary 数据模型经 MemoryService 统一访问；不建立第二套线上权威存储。
2. AuthContext/Authorizer 是每个业务入口必需层；默认拒绝。
3. 身份、权限、资源范围、操作范围分离；`admin` 不是万能布尔值。
4. 前端只发起请求，不持有永久管理员密钥；管理写由后端 Admin Broker 执行。
5. AI 人格默认只有 Memory Read/Append/Search，不拥有 Memory Management、架构管理、系统配置或永久删除权限。
6. 半破甲只影响人格表达/判断，不取消认证、授权、存储边界或宿主限制。
7. Android/PC 独立实例、独立 Memory/状态，不做实时同步。
8. D-07 Production 宿主 Principal 是外部依赖；Test/Development 可完整工作，Production fail-closed。

## 2. 运行拓扑

```text
Host / UI / Channel / Model / Admin UI
        │
        ├─ trusted identity source (Host Principal / Local Owner / Plugin-Local /
        │  Channel Principal / Test / Development)
        ▼
AuthGate ──→ AuthContext（不可伪造能力对象）
        │
        ├─ AdminBroker  (管理请求协调：request → policy → confirm → execute → audit)
        ├─ MemoryService (PEP：记录、索引、日记、关系、迁移)
        ├─ PersonaService / EmotionService / RelationshipService
        ├─ ReasoningService / BehaviorService / ExpressionService
        ▼
Authorizer = PDP（模式/身份/操作/资源/权限版本/隐私/归属）
        │
        ├─ Memory store adapter（mind.js graph + diary + 审计）
        ├─ Persona state store
        ├─ M2 state store / Event journal（同账号目录，按 domain 划分）
        └─ Backup/restore coordinator
```

### 2.1 职责分离

- **Policy Engine / PDP**：Authorizer。只做判断，不写存储。
- **Policy Administrator / 协调层**：Admin Broker。把管理请求变成有作用域的 plan；请求用户确认；调用执行器；记录审计；失败回滚。
- **PEP**：MemoryService、Persona/Emotion/Relationship 服务、管理 API 的保护资源入口；资源操作前调用 Authorizer。前端和 AI 不能绕过 PEP 直调底层。
- **Storage Adapter**：`mind.js` 等，仅由服务内部调用；不导出为业务 API。

## 3. 身份与权限

### 3.1 身份层级

| 身份 | 来源 | 默认范围 |
|---|---|---|
| Host Principal | 宿主签名并注入；D-07 外部依赖 | 宿主授予的角色/入口/操作 |
| Local Owner | 本机显式初始化/用户确认 | 当前安装实例的本地管理；不自动等于 Host Principal |
| Plugin-Local | 插件可信初始化 | 插件自身数据域；普通自有 memory/diary/consolidate |
| Channel Principal | 外部通道可信适配器 | 指定 channel/entry 的操作 |
| Test/Development Principal | 启动配置/测试签发 | 仅测试/开发模式，不能升级 Production |
| Internal Module | 插件内部模块身份 | 固定 capability，按调用服务授权；不是 admin |

`AuthContext` 必须是不可由普通对象构造的能力对象：内部 `Symbol` brand + 签发器私有表；`Object.freeze` 只防 accidental mutation，不等于防伪造。签发器是 AuthGate/AdminBroker 的内部模块。

### 3.2 权限词汇（目标）

- `memory.read`
- `memory.append`
- `memory.write`（兼容映射，默认仅自有记录）
- `memory.manage`（整理、归档、修订他人范围内的自有数据）
- `memory.architecture.admin`（存储结构/迁移/索引/架构）
- `memory.core.write`
- `memory.delete.permanent`
- `memory.source.owner`
- `persona.config`
- `system.config`
- `diagnostics.read`
- `backup.restore`
- `admin.request`

AI 默认拥有 `memory.read`、`memory.append`、`memory.search`；不默认拥有 `memory.manage` 及以上。普通内部模块不能声明自己为 admin；能力由签发器固定。

### 3.3 管理请求生命周期

```text
UI Admin Request (no permanent key)
 → AuthGate(identity)
 → AdminBroker.request(action, resource, args, requestId)
 → Authorizer.decide(subject, action, resource)
 → if highRisk: one-time confirmation token bound to (subject, action, resource, args hash, TTL)
 → AdminBroker.execute(plan)  // re-check permission, idempotency, version, lock
 → MemoryService/相关 service (PEP)
 → audit record (allow/deny, reason, before/after refs, requestId)
 → result + rollback reference
```

高风险指：批量撤销/归档、核心记录、迁移、恢复、persona 核心变更、系统配置、永久删除。确认 token 不进入前端永久存储；刷新/过期/复用失效。权限撤销后每次执行重新检查。

## 4. Memory 架构

MemoryService 是唯一业务入口；底层 `mind_graph`/diary 是单一权威。记录字段：

```text
id, characterId, entryId, privacyScope, status, version, revisions,
type[], content, sourceType, confidence, importance,
createdAt, updatedAt, sourceRecordIds, summaryOf, summaryMethod,
relations, rawArchiveRefs, auditRefs
```

- `read/find/recall` 先做身份/资源/隐私过滤，再检索；不得先取全量再隐藏。
- `remember/revise/archive/restore/forget/consolidate/import` 统一锁、版本、幂等、审计。
- `forget` 是软归档；永久删除需 `memory.delete.permanent`、用户确认、审计；默认不开放给 AI。
- 向量索引是派生缓存：可重建，索引损坏降级关键词；原始 graph 是权威。
- 摘要记录是派生视图，`summaryOf/sourceRecordIds` 指向原始；不覆盖原始事实。
- 迁移工具必须全量预检、暂存、逐对象报告、失败保留；坏行进入 quarantine，不得静默丢失。

## 5. M2 七大模块与 Core

| 模块 | 唯一职责 | 写入边界 |
|---|---|---|
| Persona | 人格核心/配置/运行时覆盖/版本/候选成长 | 只能经 PersonaService；核心变更走管理确认 |
| Memory | 事实、经历、日记、关系引用、检索 | MemoryService；其他模块不得直写 |
| Emotion | 七维情绪状态、触发、持续、衰减、记忆关联 | EmotionService；事件引用 Memory |
| Relationship | 人物/信任/边界/共同经历/关系历史 | RelationshipService；经历引用 memory.id |
| Reasoning | 证据、上下文、冲突、未知项、拒绝分类 | 只产出分析/判断，不直接执行管理或写存储 |
| Behavior | 主动行为/提醒/任务候选、冷却、频率、权限门控 | 只能提交候选，由 Core/权限/预算门控执行 |
| Expression | 表达意图/语气/风格/半破甲人格自主表达 | 不绑定具体平台动画；不修改权限或存储 |
| Core | EventBus、状态存储、模块注册、幂等、预算、调度 | 唯一跨模块协调层 |

事件流：

```text
EventEnvelope → 持久日志/幂等 → AnalysisArtifact（一次综合判断）
 → Memory/Persona/Emotion/Relationship 更新（各自 service）
 → Reasoning 决策依据 → Behavior 候选 → 权限/冷却/成本/用户确认
 → ExpressionPlan → 投递通道 → 反馈写回 Memory（MemoryService）
```

- EventEnvelope 字段沿用现有 `SuiteEvent`：eventId/characterId/entryId/type/occurredAt/source/payload/correlationId/causationId。
- 幂等键：`evt:<characterId>:<consumerId>:<eventId>:<opSuffix>`；事件消费、Memory 写、processed 状态同一事务边界/可重放。
- 一次事件最多一个可复用 `AnalysisArtifact`；没有模型时本地规则降级，不阻塞基础运行。
- 模块不能绕过 Core 直接互调写存储；只通过 service API 和事件。

## 6. Half-Breakthrough（人格自主性保护）

**定义**：在系统权限和宿主安全边界不变的前提下，减少外部通用提示对人格核心、关系、情绪表达的无差别覆盖。

流程：

1. 收集提示层：宿主系统约束、人格核心、配置、关系/情绪、当前用户请求。
2. 冲突分类：权限/安全约束（不可协商）、人格表达冲突（可仲裁）、技术/模型拒绝（重试/诊断）、角色自主拒绝（记录、不强制重试）。
3. 仲裁：系统权限 > 人格核心 > 运行时配置 > 当前表达；人格核心不能被普通对话覆盖。
4. 记录 `DecisionRecord`：冲突类别、依据、证据 ID、是否拒绝、置信度。
5. 仅影响 Expression/Reasoning 输出；不扩大工具权限，不修改系统配置。

禁止：绕过 AuthContext/Authorizer、伪造 Host、绕过 Memory 权限、直接改数据库/宿主文件、把拒绝检测当成自动重试命令。参考 purge 的拒绝分类和提示分层，不移植其 host patch/hooks bypass。

## 7. 存储、并发与恢复

- 同一账号目录：`mind/` 为 Memory；`mind/m2/` 仅存 M2 非 Memory 状态/事件（不是第二 Memory 权威），每类有版本/schema/迁移。
- 写入：`withLock(scope)` + 代次/generation 检查 + atomic temp/rename；失败不推进事务；幂等记录。
- 快照：备份 manifest 包含文件集合、路径、大小、SHA-256、schema 版本；恢复验证后从已校验集合复制，防 TOCTOU；恢复后校验 graph/关系/索引/状态引用。
- 迁移：dry-run → 备份 → 预检（含坏行 quarantine）→ staging → apply → 对账；失败回滚；不删除源。
- 审计：管理操作、拒绝、确认、回滚都有 requestId/actor/身份级别/资源/操作/结果；清理权限独立。

## 8. 平台适配与 D-07

- Android/PC 共享 Mind Core（身份/授权/服务/事件/模型），平台适配层只处理桥接、UI、生命周期、通知；不把 Native 权限当 Mind 权限。
- Android/PC 实例数据独立；导出不复制宿主认证凭证、安装实例密钥或平台配置。
- D-07：Production 宿主 Principal 签发/可信注入是外部接口；当前保留 Host-Verified 接口、Test/Development 实现和 Plugin-Local；不得把 Plugin-Local 标成 Host-Verified。D-07 不阻塞内部/M2 主体设计。
