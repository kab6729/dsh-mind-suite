# FINAL-ACCEPTANCE — 内部管理系统与 M2 验收标准

## 1. 代码与文档基线验收

- 正式仓库 `kab6729/dsh-mind-sea`；分支 `m1`；`main` 不因本任务修改。
- 交付必须列出最终 Commit、Parent、完整变更文件、旧工具迁移/删除依据。
- 文档必须与实际代码一致：未实现就不能写“已实现”。

## 2. 内部管理系统验收

| 编号 | 测试 | 预期 |
|---|---|---|
| I-1 | 普通内部模块构造/复制 AuthContext 声称管理员 | 拒绝，不泄露资源信息 |
| I-2 | 修改 `actorId/characterId/entryId/source` 或前端参数 | 身份不变，越权拒绝 |
| I-3 | 前端直接调用管理写接口、无 AdminBroker 请求 | 拒绝 |
| I-4 | 有效管理员但操作不在权限矩阵 | 拒绝 |
| I-5 | 管理员跨角色/入口/全局范围 | 仅有明确 global 权限时才允许；默认拒绝 |
| I-6 | 高风险操作无用户确认/确认过期/重放 | 拒绝 |
| I-7 | 权限撤销后旧请求/确认 | 拒绝；重新请求授权 |
| I-8 | 管理操作审计 | 记录身份、资源、决策、原因、requestId、结果 |
| I-9 | 测试/开发身份企图 Production 操作 | 拒绝 |
| I-10 | PDP（Authorizer）异常 | fail-closed，不降级为无限制 |

权限矩阵必须覆盖：memory read/append/manage/architecture.admin/core.write/delete.permanent/source.owner、persona.config、system.config、diagnostics、backup.restore；不得只有一个 `admin=true`。

## 3. Memory 与迁移验收

- 唯一权威：Memory 数据写入口只有 MemoryService；业务模块/HTTP/工具不得直接写 `mind_graph`/diary。
- 归属：`characterId/entryId/privacyScope/status/version` 缺失的旧记录 quarantine；普通 read/find/recall/history/relations/consolidate/export 不返回。
- 生命周期：remember/read/find/recall/revise/archive/restore/history/forget/relations/relate/unlink/stats/consolidate/export/import/diary 均覆盖权限/版本/锁/幂等/错误语义。
- 持久化：写入后读取、失败无半写、并发不覆盖、重复请求幂等、索引损坏可重建/关键词降级。
- 迁移工具：`mind-legacy-claim` 必须全量预检；坏 JSONL 行进入 quarantine 并报告，不静默删除；备份、staging、apply、逐对象对账、回滚、源 hash 不变。未通过则迁移失败，不推进水位。
- 数据安全：不自动迁移真实数据；不覆盖旧数据；不清理原始目录；备份恢复后校验 graph/关系/索引/状态一致性。

## 4. M2 人格系统验收

| 模块 | 最低验收 |
|---|---|
| Persona | 核心/配置/运行时覆盖分层；核心版本、diff、审批、回滚；普通对话不能覆盖核心 |
| Emotion | 七维状态、事件触发、持续/衰减、持久化、与 Memory 关联 |
| Relationship | 人物关系/信任/边界/共同经历/历史；跨角色隔离 |
| Reasoning | 证据、冲突分类、未知项、拒绝类型；不拥有执行权 |
| Behavior | 候选生成、权限/冷却/预算门控、后台状态、可取消 |
| Expression | 依据 Persona/Emotion/Relationship 生成表达计划；不绑定平台动画；不泄露权限 |
| Core/EventBus | 事件持久日志、幂等、一次 AnalysisArtifact、模块协调、失败重放 |
| Half-Breakthrough | 系统权限不可协商；角色自主拒绝不被自动重试覆盖；不绕过 Auth/Authorizer；变更可审计 |

M2 不允许创建第二套 Memory；状态持久化在独立 domain 目录但通过各自 service，跨模块引用 Memory ID。

## 5. 参考机制验收

- Purge：只吸收拒绝分类、提示分层、备份/恢复/确认、状态探测；不引入 host patch、hooks deny bypass、宿主文件改写或自动绕过安全限制。
- NIST/OWASP：逐请求授权、PDP/PEP 分离、最小权限、CSRF/Host/Origin 防护与宿主实际实现一致；管理 API 不以“localhost”作为认证。
- Android：不修改 APK；WebView/Native Bridge 不暴露高权限管理接口；平台权限与 Mind 权限分离。

## 6. 测试执行与证据

必须有：

1. 实际命令、总/通过/失败/跳过数量；
2. 真实 `apply()` 入口集成测试；
3. 安全攻击场景测试（伪造身份、跨域、确认重放、CSRF/Origin、chatlog ref、导入导出、永久删除）；
4. 故障注入（写入中断、锁超时、迁移/备份/恢复中断、索引损坏、坏 JSONL、重复提交）；
5. 迁移逐对象对账报告；
6. 区分本地测试、CI、模拟、Android 真机；未执行项目明确写出。

## 7. 外部门槛（不阻塞 Test/Development 开发主体）

- D-07 Production Host Principal 签发/可信注入：必须有宿主真实接口和独立验收；当前只能声明 Plugin-Local/Development。
- Android 真机安装、停用、更新、回滚：外部环境验证。
- 正式 `main` 合并/发布：在最终验收后单独决定；本任务只做研究/方案时不得修改 `main`。
- 跨设备同步、外接 Bot、平台桌宠适配：不属于 M1 核心，后续阶段。

## 8. 完成判定

只有内部管理系统、Memory/M2 模块、统一事件流、权限边界、迁移和故障测试全部有实际实现与测试证据，且不存在“文档/接口/mock 冒充实现”，才可宣布 M1+M2 集成完成。此前完成的安全与 M1 基础不重做；本任务只归档研究结论与实施方案，代码实施按 `FINAL-IMPLEMENTATION-PLAN.md` 一次性完成。
