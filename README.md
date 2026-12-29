# DSH Mind Suite

DSH Mind Suite — 以现有 DSH Mind 为根基的统一角色心智系统（设计阶段）。

> 当前状态：**M1+M2 统一工程方案已修订；MemoryService / Principal v1 验签底座原型等待独立复审；未安装到本机、未迁移数据。**
> 仓库当前为 **public**（审查读取需要）；可见性由主人手动维护，脚本不再改动；请勿扩散给无关人员。
>
> 2026-12-24 架构修订：D-07 Production 宿主签发/可信注入标记为 **External Dependency / Deferred Integration Gate**，不阻塞 Memory、Persona、Emotion、Relationship、Reasoning、Behavior、Expression、Core 和 Android 通信等主体模块；禁止用普通 Hook、preload、文件信箱或插件自签冒充宿主认证。

## 代码（初版 MemoryService）

- `lib/service.js` — `MemoryService`：幂等写入、跨进程写锁、版本/Revision（create=prev 0/new 1）、非破坏式 consolidation、纯读 recall、entry/shared/system/quarantine 权限、共享审批/撤回、敏感级规则、`migrationReview`。
- `lib/index.js` — Cordis 工具适配（固定 `dsh-main` 入口，不读 admin 选择环境变量；工具调用自动以 `exec.callId` 作为幂等键；`mind_find`/`mind_read` 走旧原文柜兼容语义）。
- `lib/chatlog.js` — 旧 L3 原文柜只读兼容读取（`findChat`/`readChat`/`chatStats`），不修改旧归档。
- `test/bridge.test.mjs` — **19 个用例**：BridgeQueue 的不可变消息/投递元数据分离、去重、retry/nextRetryAt/maxAttempts、tick 超时、死信/quarantine、ACK 清理、状态损坏、孤儿恢复、ACK 写失败重放、双进程 enqueue。
- `test/memory.test.mjs` — **30 个用例**：B1 幂等/作用域、B2 create revision、recall（纯读+filters+时间衰减+图扩展）、非破坏式巩固+逐条 expectedVersion+非法输入校验、quarantine/restricted/共享撤回、权限撤销后的幂等复查、日记 create revision、跨进程并发锁、revise 字段白名单、admin 非默认/0600 配置校验、journal 损坏检测与尾部恢复、锁所有权/活锁不被抢。- `test/chatlog.test.mjs` — **7 个用例**：旧 ref 语义/日期/会话过滤、原文柜只读、插件工具层 `mind_find`/`mind_read` 兼容、路径穿越/会话与 sea/chat 根目录及文件级符号链接边界/混合大小写回归。
- `test/principal-vectors.test.mjs` — **1 个用例**：Principal v1 Ed25519 测试向量（签名、规范化字段、边界无效向量、有效期分类）。
- 运行：`node --test test/bridge.test.mjs test/memory.test.mjs test/chatlog.test.mjs test/principal-vectors.test.mjs`（合计 57 个用例）。
- 第二轮整改记录：`docs/M1/M1-rectification-report.md`（B1–B7、C1–C7、三项技术边界）。
- 第三轮代码复审整改：`docs/M1/M1-code-review-fixes.md`（revise 白名单、admin 身份、journal 校验/恢复、锁所有权、工具层、recall/consolidate 校验）。
- 管理员操作不注册为模型工具，使用 owner 本地 CLI：`node bin/mind-admin.mjs verify|recover|approve|reject|delete|sensitivity|migration-review`（admin 入口须在 0600 config 中由 owner 显式配置）。
- 仓库当前为 public（按主人要求，不再自动修改可见性）。
- 第四轮补齐：`docs/M1/M1-round4-fixes.md`（conflict、export/import/backup/verify/rollback、legacy graph/diary → quarantine、bridge-queue Node 侧实现、兼容工具名测试）。
- 第五轮复审返修：`docs/M1/M1-round5-fixes.md`（R1–R7：请求哈希/权限重查、mark_unknown 真实语义、import 预检、migrateLegacy dryRun 统计、BridgeQueue 重试/锁/恢复/损坏检测、测试）。
- R8 定点修复：`docs/M1/M1-round8-fixes.md`（归档幂等重放、迁移重复节点冲突、导入引用完整性、回滚角色/TOCTOU、水位导出、ACK 损坏、quarantine 失败阻塞、processed 去重键、回归测试）。
- 仍未完成：Android Kotlin 原生侧、D-07 Production 宿主认证接入（外部依赖/延期门禁）、其余旧工具逐字兼容（`mind_find`/`mind_read` 的 raw chatlog 语义已恢复）、旧数据全量迁移（roles/profiles/heart 等；raw chat 现可只读）、consolidate 摘要生成、向量检索。
- 旧原文柜兼容记录：`docs/M1/M1-raw-chatlog-compat.md`。
- 本机已安装的旧插件与运行数据未被修改；新插件未安装，数据未迁移。

## M1+M2 一体化总工程（参考指南）

- [差距表](docs/M1M2/00-gap-analysis.md)
- [统一架构与接口契约](docs/M1M2/01-architecture-contracts.md)
- [实施计划与文件清单](docs/M1M2/02-implementation-plan.md)
- [D-07 宿主认证状态与外部依赖](docs/M1M2/D-07-host-auth-status.md)
- [M1 最终实现报告](docs/M1M2/M1-FINAL-REPORT.md)
- [参考源码索引（原附件保存）](docs/M1M2/REFERENCE-SOURCES.md)

> 按参考指南第一步，本轮只提交差距表/契约/计划；实现代码将在后续同一总工程检查点按依赖顺序提交。

## 目录

- [`docs/M1/`](docs/M1/) — M1 集中设计（8 份正式设计 + 完成报告 + 修订报告）
  - [M1-overall-architecture.md](docs/M1/M1-overall-architecture.md)
  - [memory-model.md](docs/M1/memory-model.md)
  - [memory-api.md](docs/M1/memory-api.md)
  - [access-matrix.md](docs/M1/access-matrix.md)
  - [event-spec.md](docs/M1/event-spec.md)
  - [migration-contract.md](docs/M1/migration-contract.md)
  - [test-plan.md](docs/M1/test-plan.md)
  - [M1-decision-register.md](docs/M1/M1-decision-register.md)
  - [M1-completion-report.md](docs/M1/M1-completion-report.md)
  - [M1-revision-report.md](docs/M1/M1-revision-report.md)（B1–B7 修订记录）
- [`docs/M0/`](docs/M0/) — M0 定向源码与数据审查（M1 的设计基线）
- [`docs/T0/`](docs/T0/) — 早期 T0 审查报告（Android 0.3.0/0.5.2、Mind/FatFish、完整备份）

## 当前结论（摘要）

- 记忆系统以 DSH Mind 为根基升级；不另建平行数据库。
- 唯一 Memory 写入者；FatFish 直写/直读改经 Memory API（M2 实施项）。
- 入口隔离通过 `characterId + entryId + MemoryAccessContext` 在 API/存储层执行；取消默认回落 `xiyue`。
- 旧数据归属未知时进入 `quarantine`，由 owner/admin `migration.review` 放行；不自动共享。
- 数据保护：非破坏式巩固、版本/revision/审计、软删不冒充永久删除、迁移可回滚且回滚前保全 v2 增量。
- Android：保留 `bubble-cmd/result/state` 定位，新增可靠双向事件队列（outbox/ack、单一写者、重试、去重、死信）。
- 成本：本地优先、一次事件一次综合分析、I0/I1/I2 注入、模型调度与计量；不因减省 Token 削减记忆能力。

## 待确认（M2 开始前必须定）

- D-01 `character_id` 取值
- D-02 v2 存储布局/切换方案
- D-03 旧数据归属与 quarantine 放行规则
- D-04 entry_id 命名/注册

D-07 Production 宿主认证已转为 **External Dependency / Deferred Integration Gate**，不属于产品策略待确认项，也不阻塞主体模块；见 [D-07 宿主认证状态](docs/M1M2/D-07-host-auth-status.md)。

P1（D-06 情绪→表现状态映射）与 P5（D-05 Persona 最终权威源）保持未确认，等对应模块接入时再定。其余 D-08..D-16 见 decision register。

## 说明

- 本仓库当前仅归档设计/审查文档；**未修改** DSH 运行数据、未迁移、未改代码。
- 正式迁移前仍需重新备份、隔离副本验证、用户批准；M2/M3 尚未开始。
- 文档内的路径/命令/行号基于 2026-12-23/24 的运行态与 M0 审查基线。


## M1/M2 最终研究与实施方案

- [FINAL-ARCHITECTURE.md](docs/M1M2/FINAL-ARCHITECTURE.md)
- [FINAL-GAP-MATRIX.md](docs/M1M2/FINAL-GAP-MATRIX.md)
- [FINAL-IMPLEMENTATION-PLAN.md](docs/M1M2/FINAL-IMPLEMENTATION-PLAN.md)
- [FINAL-REFERENCE-MAPPING.md](docs/M1M2/FINAL-REFERENCE-MAPPING.md)
- [FINAL-ACCEPTANCE.md](docs/M1M2/FINAL-ACCEPTANCE.md)
