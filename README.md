# DSH Mind Suite

DSH Mind Suite — 以现有 DSH Mind 为根基的统一角色心智系统（设计阶段）。

> 当前状态：**M1 设计完成，等待用户/审查方确认；尚未开始 M2/M3，不包含可运行代码。**
> 仓库为 private（含审查报告）；请勿公开或发给无关人员。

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
- D-07 Android 桥接信任边界

P1（D-06 情绪→表现状态映射）与 P5（D-05 Persona 最终权威源）保持未确认，等对应模块接入时再定。其余 D-08..D-16 见 decision register。

## 说明

- 本仓库当前仅归档设计/审查文档；**未修改** DSH 运行数据、未迁移、未改代码。
- 正式迁移前仍需重新备份、隔离副本验证、用户批准；M2/M3 尚未开始。
- 文档内的路径/命令/行号基于 2026-12-23/24 的运行态与 M0 审查基线。
