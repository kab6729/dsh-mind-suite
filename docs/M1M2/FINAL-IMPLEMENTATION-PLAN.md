# FINAL-IMPLEMENTATION-PLAN — 内部管理系统 + M2 一次性实施方案

- 开发仓库：`dsh-mind-sea/m1`；当前 HEAD `a10a95e177bb5bdc41577bf71f78b4bb6a710c86`。本轮不改插件，代码实施按本计划另批进行。
- 原则：新架构优先；允许破坏性重构；旧能力可保留/重构/合并/替换/拆分/删除；不复用不合适的代码，不丢用户数据。

## 1. 目录结构（目标）

```text
lib/
  auth/
    auth-context.js      # 保留；增加不可伪造 brand/签发器
    auth-gate.js         # 保留；请求身份适配
    authority.js         # 保留；权限数据加载
    policy.js            # 新：Authorizer 权限/资源/操作矩阵
    admin-broker.js      # 新：管理请求、确认、执行、审计
    audit.js             # 新：统一审计记录/查询
  memory/
    memory-service.js    # 保留并收敛为唯一业务入口
    memory-adapter.js    # 保留：旧图适配
    legacy-claim.js      # 新：预检/暂存/坏行 quarantine/对账
    raw-archive.js       # 保留 chatlog 能力；授权映射
    upgrade.js           # 保留；恢复后一致性校验
  m2/
    core/event-bus.js
    core/state-store.js
    core/module-registry.js
    persona/persona-service.js
    emotion/emotion-service.js
    relationship/relationship-service.js
    reasoning/reasoning-service.js
    behavior/behavior-service.js
    expression/expression-service.js
    half-breakthrough/policy-arbiter.js
  platform/
    node/                # DSH Node/Web 适配
    android-bridge.js    # 仅最小桥接协议，不改 APK
bin/
  mind-transition.mjs    # 保留；迁移/备份/恢复入口
  mind-legacy-claim.mjs  # 替换：先预检后 apply
docs/
  M1M2/FINAL-*.md
```

## 2. 接口契约（目标签名）

### 2.1 Auth/Authorizer

```js
createAuthContext({ modeContext, claims, caller, authSource, authLevel }) // 仅内部签发器可用
Authorizer.decide(ctx, { operation, resource, sea, purpose, expectedSessionId })
Authorizer.authorize(ctx, request) -> true/throw E_*
AdminBroker.request({ ctx, action, resource, args, requestId })
AdminBroker.confirm({ ctx, requestId, confirmationToken })
AdminBroker.execute({ ctx, requestId })
```

`AuthContext` 带不可枚举 brand；普通对象/复制对象/伪造 claims 拒绝。`authorizer` 不信任 `ctx.permissions`、前端自报字段或模型参数。

### 2.2 MemoryService

```js
remember/read/find/recall/revise/archive/restore/history/forget/deletePermanent
relations/relate/unlink/stats/consolidate/export/import
diaryWrite/diaryRead/summarize
migrateLegacy(dryRun|apply, backup, staging)
```

所有写操作：`authorize → 归属/隐私/状态 → version/expectedVersion → idempotency → lock → atomic → audit`。`forget` 只归档；`deletePermanent` 独立权限+确认。`consolidate` 默认 dry-run，apply 只处理当前授权范围且不删除。

### 2.3 M2 服务

```js
PersonaService.get/updateCandidate/approve/rollback
EmotionService.applyEvent/decay/get/snapshot
RelationshipService.applyEvent/update/get/history
ReasoningService.analyze(event, analysisArtifact) -> {evidence, conflicts, unknown, refusal}
BehaviorService.propose -> candidates                   // 无执行权
ExpressionService.render(plan) -> ExpressionPlan
Core.dispatch(envelope) -> {eventId, status, artifacts, outputs}
```

任何服务不得直接 import `mind.js` 写函数；Memory 只经 MemoryService，M2 状态只经各自 service。

## 3. 数据结构

- **MemoryRecord**：沿用 M1 字段（id/characterId/entryId/privacyScope/status/version/revisions/type/content/sourceType/confidence/importance/createdAt/updatedAt/sourceRecordIds/summaryOf/relations/rawArchiveRefs）。
- **PersonaState**：`core`（核心规则/价值/风格，版本）、`config`（配置）、`runtimeOverrides`（TTL/来源）、`candidates`（证据/审批）；每层 hash、version、updatedBy、sourceEventIds。
- **EmotionState**：七维值、intensity、startedAt、decayHalfLife、sourceEventId、memoryRefs；每次变化 append 日志。
- **RelationshipState**：targetId、trust、boundary、closeness、historyRefs、updatedBy。
- **EventEnvelope**：eventId/characterId/entryId/type/occurredAt/source/payload/correlationId/causationId；持久化、幂等。
- **AdminRequest**：requestId、actor/entry、action、resource、argsHash、risk、status、confirmationTokenHash、expiresAt、auditId、resultRef。
- **AuditRecord**：time、requestId、identityLevel、actor/entry、operation、resource、decision、reason、beforeHash、afterHash、confirmationId、result。
- **DecisionRecord**：冲突类别、规则优先级、证据 IDs、拒绝类型、置信度、是否触发行为/表达。

## 4. 权限模型

- 资源：`memory:<id>`、`memory:sea:<sea>`、`persona:core/config/runtime`、`emotion/relationship/reasoning/behavior/expression`、`system:config`、`diagnostics`、`backup`。
- 操作：read/append/search、manage、architecture.admin、core.write、delete.permanent、source.owner、config、restore、admin.request。
- 默认 AI：read/append/search；管理操作只能通过 AdminBroker，且高风险要用户确认。
- `memory.admin` 不得自动覆盖 `memory.core.write`、`memory.delete.permanent`、`memory.architecture.admin`、`system.config`。
- Plugin-Local 固定身份，只能自己的 memory/diary/consolidate；不能 core/owner/admin/跨入口；legacy 数据域必须显式声明。

## 5. 事件与并发

- 事件主流程见 `FINAL-ARCHITECTURE.md`；一次事件生成一个 `AnalysisArtifact`，模块共享。
- 消费幂等：`evt:<characterId>:<consumerId>:<eventId>:<opSuffix>`；processed 标记、Memory 写入、event outbox 同一事务/可重放。
- 并发：按 sea/character 分域锁；所有写操作锁内重新读、检查 version、atomic rename；冲突返回 `E_VERSION_MISMATCH`；不允许后写覆盖先写。
- 索引：向量索引是派生缓存；记录 hash/model id 不匹配时重建；索引写失败不阻塞原始写入，检索降级关键词。

## 6. 迁移与 legacy claim 修复

`bin/mind-legacy-claim.mjs` 当前缺陷：JSONL 坏行 `try/catch` 后 `.filter(Boolean)` 静默删除。目标替换流程：

1. 只读扫描所有 graph/diary 文件，记录大小/SHA-256/对象数。
2. 逐行解析；坏行写入 quarantine 报告并以行号/原文 hash 保留；不删除、不改写原文件。
3. dry-run 输出可迁移对象、quarantine、无归属对象；退出码区分成功/发现损坏。
4. 生成完整备份并校验 manifest。
5. staging 写入，逐对象验证数量/ID/关系/原文/归属；发布前不覆盖源。
6. apply 后逐对象对账；失败回滚，不推进水位。
7. 禁止自动运行；用户确认后执行。

## 7. 旧工具到新工具映射

| 旧工具 | 处理 | 新入口 |
|---|---|---|
| mind_remember | 重构 | memory.append/remember（经 MemoryService） |
| mind_recall | 重构 | memory.search/recall |
| mind_diary_write/read | 保留/重构 | MemoryService.diary |
| mind_stats | 重构 | memory.stats（授权范围） |
| mind_consolidate | 重构/替换 | memory.consolidate（默认 dry-run；apply 走确认） |
| mind_find/mind_read | 保留/重构 | rawArchive.find/read（会话授权） |
| mind_js 底层函数 | 内部化 | 仅服务适配器；导出标记 internal |
| admin HTTP routes | 替换 | AdminBroker 管理 API（不再直接写 graph） |
| 旧 `memory.admin` 万能假定 | 拆分 | 细粒度权限矩阵 |
| `bin/mind-legacy-claim.mjs` | 替换 | `legacy-claim` 预检/暂存/对账工具 |
| purge host patch/旁路 | 删除/不引入 | 无；只保留拒绝分类/提示分层设计 |

删除前必须完成：调用方检索、数据迁移/兼容责任、测试替换、文档/配置/注册更新、无悬空引用。

## 8. 测试与验收实施

1. 单元：auth/authz、memory 生命周期、归属/隐私/quarantine、冲突、摘要来源、向量索引/降级、M2 状态机。
2. 集成：真实 `apply()`，工具/HTTP/后台/AdminBroker 全链路；确认无直接 `mind.js` 写入口。
3. 安全：伪造 AuthContext/source/actor、跨角色/入口、核心/永久删除、CSRF/Origin/Host、chatlog ref 越权、admin 越界、确认 token 重放/过期。
4. 故障：锁超时、并发写、半写/崩溃、索引损坏、备份缺失/额外/坏行、迁移中断、恢复失败。
5. 迁移：完整模拟旧数据 + 坏 JSONL 行 + 未归属记录；逐对象对账；源 hash 不变；回滚。
6. 性能：启动、检索、内存、索引体积、并发、Token 预算；本地规则优先。

验收门槛见 `FINAL-ACCEPTANCE.md`；D-07 Production 和 Android 真机是外部验证，不阻塞 Test/Development 的实现验收。
