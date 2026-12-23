# access-matrix

- M1 设计稿；与 `memory-api.md`、`memory-model.md` 配套。权限必须在 MemoryService/Store 层执行，不能只靠提示词。
- 角色定义：
  - **owner**：设备/角色的实际用户（人工）；拥有审批、核心人格、删除/恢复、备份/迁移等权限。
  - **admin/operator**（`memory.admin`）：owner 显式授权的内部管理操作（CLI/迁移/备份/运维）。不等同 owner，不能改核心人格（除非 owner 另行授予 `persona.core`）。
  - **entry principal**：已注册的入口执行体（`dsh-main`、`android-pet`、`qq-private-*`、`bilibili` 等）；由 Core 签发 `MemoryAccessContext`。
  - **core module**：Persona/Emotion/Relationship/Reasoning/Behavior/Expression；通过 Core 内部调用，带 capability 范围，不得越权读其他入口私有。
  - **unauthenticated**：无 ctx/未注册 entry → 拒绝一切 Memory 操作（不再默认回落 xiyue）。
- `permissions` 由 Core 基于 entry 注册表签发；调用方传入的同名字段不被信任。

## 1. 记忆域（场景/范围）

| scopes 字段 | 含义 | 写入者 | 默认读取者 |
|---|---|---|---|
| `entry` | 某入口私有（`privacyScope=entry`，`sourceEntryId` 必填） | 仅 `sourceEntryId` 对应入口（+ admin 导入/迁移） | 该入口、owner、admin（审计） |
| `shared` | 经审批的共享副本 | 只能由 `share.approve` 产生 | 同一 character 下所有已注册入口（`allowedScopes` 含 shared） |
| `system` | 稳定系统规则/知识 | owner/admin/系统初始化 | 所有入口（只读） |
| `quarantine`（待审隔离域） | 旧数据归属未知/未审查的隔离区（不是普通入口域） | 仅迁移导入/owner/admin；普通 entry 不能写 | **无任何入口**（含 legacy allowlist）；仅 owner/admin 可读/审阅 |

- 一个入口的 `allowedScopes` 默认 `[entry, shared, system]`；可被 owner 收紧（如仅 entry）。
- 没有有效 entry/ctx：`E_UNAUTHORIZED`，**不存在默认回落 xiyue**（修复 M0 发现）。
- 其他入口私有：默认禁止；`E_NOT_FOUND`（不暴露存在性）。
- 敏感性：`restricted` 仅 owner/admin 可读，**默认永不进入普通模型上下文/共享/普通导出**（特殊处理另立受控流程）；`sensitive`/`unknown` 仅源入口 + owner/admin 可读且不自动共享；未知旧数据默认在 quarantine（按敏感处理），不得自动共享/导出到普通 v2 Memory 检索。

## 2. 入口 × 域 读写矩阵

| 域 | 当前入口读 | 当前入口写 | 其他入口读 | 其他入口写 | owner | admin |
|---|---|---|---|---|---|---|
| 当前入口 `entry` 私有 | ✅ | ✅ | ❌ | ❌ | ✅ | 仅迁移/审计（`memory.admin`，写需理由） |
| `shared` | ✅（allowedScopes 含 shared） | ❌（只能经 share.approve 由 owner/admin 生成） | ✅ | ❌ | ✅/审批 | ✅（经审批流程） |
| `system` | ✅ | ❌ | ✅ | ❌ | ✅（核心规则） | ✅（初始化/运维，审计） |
| 其他入口 `entry` | ❌ | ❌ | — | — | ✅（用户查看） | ✅（迁移/恢复，审计） |
| `quarantine` 待审记录（旧 xiyue/global/根级默认） | ❌（未审查前任何入口不可读） | 仅迁移/owner 审阅 | ❌ | ❌ | ✅（`migration.review`） | ✅（`migration.review`/审计） |

## 3. 操作 × 角色 矩阵

| 操作 | owner | admin | 当前入口（有 memory.write/read） | 其他入口 | core module | unauthenticated |
|---|---|---|---|---|---|---|
| `remember`（entry scope） | ✅ | ✅ | ✅ 仅自身 entry | ❌ | 仅以事件/系统生成身份（经 Core 指定） | ❌ |
| `remember`（shared/system） | ✅ | ✅ | ❌ | ❌ | 系统初始化可（system） | ❌ |
| `read/find/recall/timeline/review` | ✅ | ✅ | ✅ 仅可读范围 | ❌（私有） | ✅ 按 ctx/能力 | ❌ |
| `update/classify/archive/restore/revise` | ✅ | ✅ | ✅ 自身 entry 记录 | ❌ | 经 Core 授权（系统任务：如巩固仅归档，可 `memory.review`） | ❌ |
| `updateSensitivity` | ✅ | ✅（`memory.admin`，需理由） | ❌（不能放宽自身敏感级别） | ❌ | ❌ | ❌ |
| `delete`（软删） | ✅ | ❌（除非 owner 授权） | ❌ | ❌ | ❌ | ❌ |
| `relate/unlink` | ✅ | ✅ | ✅ 仅两端可读且都在自身域（否则共享流程） | ❌ | 系统自动关联需 `memory.review`/规则 | ❌ |
| `graph.query` | ✅ | ✅ | ✅ 仅可见子图 | ❌ | ✅ | ❌ |
| `diary.write/read` | ✅ | ✅ | ✅ 自身 entry | ❌ | ✅ 按 ctx | ❌ |
| `share.propose` | ✅（可代表） | ✅ | ✅ 仅自身 entry 的源记录 | ❌ | ✅（候选生成，需记录来源） | ❌ |
| `share.approve/reject` | ✅ | ✅（仅 owner 预先授权 `memory.share.approve`） | ❌ | ❌ | ❌ | ❌ |
| `share.revoke` | ✅ | ✅ | ✅ 仅自己提出/源记录的分享 | ❌ | ❌ | ❌ |
| `deduplicate` | ✅ | ✅ | ❌（默认） | ❌ | ✅（候选检测；不写） | ❌ |
| `consolidate`（apply） | ✅ | ✅ | ❌ | ❌ | 仅系统任务且 `memory.review`，非破坏式、审计 | ❌ |
| `conflict.detect` | ✅ | ✅ | ✅（read 范围） | ❌ | ✅ | ❌ |
| `conflict.resolve` | ✅ | ✅ | ❌ | ❌ | ✅（仅规则/`memory.review`；不确定时保持 open） | ❌ |
| `reinforce`（可选） | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `access.check` | ✅ | ✅ | ✅（仅自身） | ❌ | ✅（自身 ctx） | ❌ |
| `stats` | ✅ | ✅ | ✅（自身可见范围） | ❌ | ✅ | ❌ |
| `export/import/backup/verify/migrate/rollback` | ✅ | ✅（须 `memory.admin`；迁移切换需 owner 批准） | ❌ | ❌ | ❌ | ❌ |
| `migration.review`（quarantine→entry/shared/system） | ✅ | ✅（`memory.admin`） | ❌ | ❌ | ❌ | ❌ |

- Core 模块不自动拥有“看所有私有记忆”的权限：Reasoning 等需要 ctx；若跨入口综合，只能读 shared/system 或用户授权。`owner` 查看其他入口私有需审计。
- `memory.review`（审核/巩固）与 `memory.admin`（系统运维）是不同权限；不因有 review 就有 export/admin。
- 任何权限拒绝记录 `access.log.jsonl`（op、actor、entry、recordId、reason、time）；不记录正文。

## 4. 共享生命周期与审批规则

```text
private --propose(entry/owner)--> candidate
candidate --approve(owner/授权policy)--> approved (生成 shared 记录 + shared_from 关系)
candidate --reject(owner/授权policy)--> rejected
approved --revoke(owner/admin/源入口)--> revoked (shared 记录不可读；缓存/摘要失效)
```

| 迁移 | 允许角色 | 条件 | 审计 |
|---|---|---|---|
| private→candidate | 源入口（自身记录）或 owner | 源记录 `privacyScope=entry` | 记录 propose 事件 + share 版本 |
| candidate→approved | owner（或 owner 显式授权的 policy） | 源记录未删除；sensitivity 允许；目标 scope=shared | 记 approvedBy/时间/理由 |
| candidate→rejected | owner/授权 policy | 任何时 | 记理由 |
| approved→revoked | owner/admin/源入口 | 任何时；立即阻断新读取 | 记撤销人/时间/理由；触发缓存失效 |

- 审批策略：默认**不自动共享**；自动共享规则需 owner 另行配置（D-09 待确认）。
- `sensitivity=restricted` 的记录默认不可 propose/approve（需 owner 明确逐项批准并记录）。
- 共享副本保留 `sourceRecordIds`/`sourceEntryId` 来源；撤回后源私有记录不删。

## 5. 模块间权限（Persona / Emotion / Relationship / Reasoning / Behavior / Expression）

| 调用 | 允许方 | 说明 |
|---|---|---|
| Memory 写 | 仅 Memory 模块（服务内部）；其他模块无文件写权限 | FatFish 等外围一律经 API |
| Memory 读（经 API+ctx） | 各模块用 ctx/能力；不自动读其他入口私有 | Reasoning 可读当前入口+shared/system |
| Persona 读 | 所有模块（只读渲染/规则） | 核心身份只 owner 写 |
| Persona 写 | owner（核心，需批准）；非核心演化按规则（提案→规则/批准） | 其他模块不能直接改 |
| Emotion 写 | 仅 Emotion（由事件/分析/owner 覆盖驱动） | Reasoning/入口不能直接改；可发事件 |
| Emotion 读 | 所有模块可读当前快照（按入口权限裁剪） | 桌宠只读快照 |
| Relationship 写 | 仅 Relationship（由事件/证据驱动；owner 可校正） | 不能用单次点击直接改 |
| Relationship 读 | 各模块（按入口权限） | 跨对象信息可裁剪 |
| Reasoning 输出写 Memory | 仅通过 `remember(sourceType=model_inference)`（受 ctx/权限限制） | 不直接写快照 |
| Behavior 执行 | 仅入口适配器（收到已授权 BehaviorProposal） | 不能绕过门控 |
| Expression 输出 | 仅交给入口适配器（意图，不是动画文件名） | 不得伪造记忆/经历 |

## 6. 无 ctx / 异常与默认值

- 无有效 entry：拒绝（`E_UNAUTHORIZED`）；不使用 `defaultSea=xiyue`。
- `allowedScopes` 缺省：`[entry, shared, system]`（owner 可改）；未知 scope 请求 → `E_SCOPE_DENIED`。
- 旧 HTTP `/dsh-mind-sea/*` 路由：迁移后必须携带/推导 ctx 并检查权限；匿名读取/写入被拒绝（403/401）。实际认证方式（本机 token/宿主注入上下文）见 `event-spec.md` 与决策 D-07。
- 权限变更热更新由 Core 处理；已签发 ctx 在一次请求内有效；权限撤销后新请求立即生效，旧 ctx 不缓存权限。

## 7. 审计与隐私

- 必须审计：共享提案/审批/拒绝/撤回、跨入口读取（owner/admin）、删除/恢复、导入/导出/备份/迁移/回滚、权限校验失败、规则自动共享（若开启）。
- **不记录**到审计/报告：完整私有正文、凭据、完整 prompt；可用 recordId/hash/长度/摘要。
- 审计日志仅 owner/admin 可读；导出审计需 `memory.admin`。

## 8. 与 M0 发现的对应

| M0 发现 | 本矩阵处理 |
|---|---|
| 无 entry/character；`ctxOf` 只有 session→sea | 引入 EntryRegistry + MemoryAccessContext（O-01/02） |
| 未绑定/空 sid 默认读 xiyue | 移除默认回落；无 ctx 拒绝（O-03） |
| HTTP `/dsh-mind-sea/*` 匿名可读写 | 新 API 必须带 ctx；旧路由兼容层加认证（O-04） |
| FatFish 直写图/直读图/自有日记 | 只能经 Memory API（事件/候选）；无文件写权限（O-05） |
| 无共享审批/撤回 | `MemoryShareRecord` + 状态机（本章 §4） |
| 旧数据无入口归属 | 旧数据默认进入 `quarantine`（不是普通 entry）；仅 owner/admin 经 `migration.review` 放行；D-03 决定归属；不自动共享 |
