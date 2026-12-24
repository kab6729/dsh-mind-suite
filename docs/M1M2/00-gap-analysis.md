# DSH Mind Suite — M1+M2 差距表

- 基线：`dsh-mind-suite` 提交 `f435d276b45e3870a7c8f43518873c4c533462b8`。
- 依据：`REFERENCE-SOURCES (1).md`（参考项目源码索引与融合指南）、当前仓库已有实现/测试及 2026-12-24 架构决定修订。
- 本轮按指南「第一步：先做差距表，不先写代码」执行；未修改实现代码。
- 2026-12-24 架构修订：D-07 的插件侧 Principal v1 验签保留，Production 宿主签发/可信注入改为 External Dependency / Deferred Integration Gate；新增 Test / Development / Production 运行模式与统一授权接口契约。
- 状态说明：`已实现` 表示当前仓库有实现且已有测试覆盖；`部分实现` 表示有部分代码/仅局部测试；`未实现` 表示当前仓库没有可运行实现；`仅设计/文档` 表示只有契约。

## 0. 决策状态（先区分结论、验证项与用户选择）

### 已确定的架构决策

1. **仓库分工**：`kab6729/dsh-mind-sea` 是正式开发仓库；从原始 main `748aff5cced7e0d0593c572a2d7e40d904d2207f` 建立 `m1` 分支作为正式开发基线。`kab6729/dsh-mind-suite` 是审查、测试、阶段快照仓库，保存对应开发提交的快照/diff/测试报告/审查记录，不是长期独立开发另一套记忆系统的正式仓库。
2. **存储权威**：不得继续把独立 `mind/v2/journal` 作为第二套长期权威存储；必须基于原 Mind Sea 数据模型统一升级，Memory 只有一个权威数据源。
3. **D-07 当前状态**：保留 Principal v1 协议、插件侧 Ed25519 公钥验签、权限检查和 fail-closed；Production 级宿主签发与可信注入是 **External Dependency / Deferred Integration Gate**。当前 DSH/DSHAPP 基线未提供可用接口；不得用插件 Hook、preload、文件信箱或插件内自签冒充宿主认证。
4. **Android 仓库**：使用 `pht88888888/DSHAPP`（核对提交 `d72735e`）。优先通过插件化和现有宿主扩展接口实现；APK 原生修改不是默认方案，不得擅自引入必须卸载重装的方案。
5. **向量模型**：先建立统一、可插拔 `EmbeddingProvider` 契约，保留本地和外部适配能力；当前不锁定具体模型。
6. **运行模式**：Test / Development / Production 使用不同认证来源、密钥、issuer、audience 和环境标识；测试与开发身份不得被 Production 接受，Production 不自动降级。
7. **统一授权**：所有模块只使用统一授权接口；权限由可信认证上下文提供，不读取模型参数、工具 arguments 或调用方填写的 `source` 作为权限依据。
8. **安全边界**：等级 A（防止模型/参数伪造）与等级 B（防止恶意插件盗用身份）分开记录；普通 Hook、隐藏字段和 0600 文件不能宣称实现等级 B。

### 外部依赖 / 延期集成门禁

- **D-07 Production 宿主签发与可信注入**：保留为长期生产安全依赖，当前标记为 External Dependency / Deferred Integration Gate。依据已核查：DSH `ToolExecutionInput` 没有 Principal；普通插件 Hook 不是受信签发层；DSHAPP 现有文件命令信箱无认证；Node 插件与宿主共享进程/Android UID；Android Keystore 也不能单独解决执行上下文绑定和签名请求授权。
- 该依赖不再阻塞 Memory、Persona、Emotion、Relationship、Reasoning、Behavior、Expression、Core 和 Android 通信等主体模块的开发；但任何真实数据/生产操作在没有宿主签发的有效 Principal 时必须 fail-closed。
- 未来宿主需要提供真实执行身份绑定、受保护签名器和可信注入/调用边界；详见 `docs/M1M2/D-07-host-auth-status.md`。普通插件内自签、preload、monkey patch、文件信箱均列为禁止的替代认证路线。

### 仍需技术验证（不是用户未决定）

- D-07 密钥保护与生命周期（属于外部依赖）：Android Keystore/硬件支持可用性、私钥导入/生成、公钥分发、nonce 持久化、密钥轮换、吊销与清理；不阻塞主体模块。
- Android 通信接入点（非身份认证）：Node 插件 bundle、`EngineManager` 命令信箱、`feature/bubble`/`bridge/transport` 之间可复用的传输/队列接口；可靠事件队列原生端落点与真机构建可行性。文件信箱只能作为通信基础研究，不能作为可信签名通道。
- EmbeddingProvider 候选模型验证：中英文检索效果、体积、RAM、Android 可行性、许可证、成本、速度、离线降级；结果决定默认 provider，不锁定模型。
- 原 Mind Sea 数据模型的统一升级实现：旧数据迁移映射、权威存储布局、journal 是否有派生索引用途、锁/崩溃恢复改造。
- 隔离备份副本是否适用：T0-B 副本可用于隔离迁移核对；不得触碰真实数据。

### 仍需用户选择（产品策略）

- `docs/M1/M1-decision-register.md` 中尚未确认的 D-01（character_id）、D-03（旧数据放行归属）、D-04（entry_id 命名）、D-08–D-16（预算、自动共享、删除语义、保留期、检索产品策略等），以及 P1/P5（表现映射、Persona 权威源）等未定案项。

## 1. 基础底座、兼容与安全

| 机制 | 当前实现文件 | 参考来源 | 状态 | 缺口 | 是否需改 |
|---|---|---|---|---|---|
| 单一权威 Memory 存储 | `lib/service.js`（journal `mind/v2` 原型） | 原 Mind Sea、Soul、Whale | 部分实现 | **已定**：正式仓库 `dsh-mind-sea` 的 `m1` 分支基于原数据模型统一升级；当前独立 v2 journal 只作审查原型，不再作为长期权威；需完成权威存储改造 | 是 |
| L0 人设记忆（角色/用户分层、版本） | 仅 `dsh-mind-sea` 原始插件有 `roles/profiles`；当前仓库无 Persona | Agent Continuity、Bili Humanism | 未实现 | persona 权威模块、分层、注入预算、版本/diff/审批/回滚均在正式插件侧，未迁入统一底座 | 是 |
| L1 识海节点/关系/权重/时间衰减 | `lib/service.js` `remember/recall/relate/graphQuery` | 原 Mind Sea、Soul、Whale | 部分实现 | 有新记录/关系/时间衰减/1 跳图扩展，但旧节点权重/命中/衰减语义未作为权威激活度模型接入 | 是 |
| L2 日记 | `lib/service.js` `diaryWrite/diaryRead`；`migrateLegacy` 导入旧 diary | 原 Mind Sea | 部分实现 | 新日记记录有 create revision；旧 diary 迁入 quarantine；Heart 日记未纳入统一视图 | 是 |
| L3 会话原文柜 | `lib/chatlog.js` 只读兼容；旧路径只读 | 原 Mind Sea | 部分实现 | 旧原文可读，ref 格式保留；新对话归档（写侧）未接入 v2，raw chat 迁移未进 v2 | 是 |
| 多识海域与会话绑定 | 正式插件 `mind/config.json`/`bindings.json`；当前仓库仅 `characterId` + entry registry | 原 Mind Sea | 未实现 | 在原 Mind Sea 模型升级中统一多域、绑定校验、失效绑定；实现问题，无待定方向 | 是 |
| 记忆类型（Identity/Semantic/Episodic/Relational/Emotional/Procedural/Preference/Goal/Diary/Reflection） | `lib/service.js` 类型枚举与校验 | 原设计 | 已实现 | 类型已有；各模块真实生产/消费链路尚未接通 | 否（需接线） |
| Entry/Shared/System/Quarantine 域与权限隔离 | `lib/service.js`、`docs/M1/access-matrix.md` | Flash Presets、原 M1 设计 | 部分实现 | 服务层有域/权限检查；工具层固定 `dsh-main` 是临时方案；宿主签名身份缺失 | 是 |
| 事实/推测分离与 sourceType/confidence | `lib/service.js` 记录字段 | Agent Continuity、Whale | 部分实现 | 字段存在，但推理/摘要生成链路尚未强制区分事实/推测 | 是 |
| 记忆冲突检测、修订、历史版本 | `lib/service.js` `conflictDetect/Resolve/revise/revisionList` | 原 M1 设计 | 已实现 | 冲突/修订/历史有测试；尚未接入 Reasoning/Persona 模块 | 否（需接线） |
| 非破坏式巩固、dryRun、逐条 expectedVersion | `lib/service.js` `consolidate`、`deduplicate` | 原 M1 设计 | 部分实现 | 不删除、归档+revision、逐条版本已实现；自动摘要与后台调度未实现 | 是 |
| 摘要回链原文、摘要作为索引 | `lib/service.js` 有 `summaryOf` 字段但无生成器 | Soul、Whale、HCEM | 未实现 | 无摘要生成、原文追溯校验、冲突保护测试 | 是 |
| 渐进式上下文注入 | 正式插件有 system prompt 注入；当前仓库 `lib/index.js` 无注入 | 原 Mind Sea、HCEM | 未实现 | I0/I1/I2 分层、预算、restricted 永不进入普通模型上下文均未接新插件 | 是 |
| 激活度/重要性/召回反馈分离（ACT-R 思路） | `lib/service.js` 有 `importance` 字段、简单时间衰减 | Soul、Whale、HCEM | 部分实现 | 没有正式激活度模型；读取不改权重已有；显式使用反馈/检索线索未实现 | 是 |
| 旧工具兼容：`mind_remember/mind_recall/mind_stats/mind_consolidate` | `lib/index.js` 同名工具 | 原 Mind Sea | 部分实现 | 工具名保留但参数/输出/等级/每日上限/旧 consolidate 语义不逐字兼容；旧破坏式 consolidate 必须隔离 | 是 |
| 旧工具兼容：`mind_find/mind_read` 原文柜 | `lib/chatlog.js`、`lib/index.js` | 原 Mind Sea | 已实现 | 只读旧 ref/日期/会话过滤/上下文已恢复；已做路径与符号链接边界 | 否 |
| raw chatlog 路径安全 | `lib/chatlog.js` | Flash Presets 风格安全边界 | 已实现 | DSH_HOME→seas→chat→session→文件逐级检查、O_NOFOLLOW、fd 路径校验、fail-closed 已有测试 | 否 |
| 旧数据全量迁移（节点/边/日记/原文/roles/profiles/bindings/heart/索引） | `lib/service.js` `migrateLegacy` | Lazarus、原 M1 | 部分实现 | 仅 graph 节点/边与 diary 进 quarantine；roles/profiles/bindings/heart/raw chat 全量迁移、原文对账、增量迁移/重试未完成（按原 Mind Sea 模型统一升级） | 是 |
| 迁移备份/增量/回滚/水位 | `lib/service.js` `export/import/backup/verify/rollback` | Lazarus、Flash Presets | 部分实现 | v2 journal 备份/回滚/seq 水位已有测试；与旧数据全量迁移的 `watermark/` 对账及 M3 真实切换未完成 | 是 |
| D-07 宿主级身份认证 | 插件侧验签/门禁原型（正式 `m1`：`lib/principal.js`、`lib/auth-gate.js`、`lib/authority.js`）；生产宿主签发未实现 | Flash Presets | 部分实现（仅插件侧） | **状态调整**：Principal v1 协议、验签、权限检查和 fail-closed 保留；Production 宿主签发/可信注入为 **External Dependency / Deferred Integration Gate**，不阻塞其它模块；不得用插件自签、Hook、preload 或文件信箱冒充；详见 `docs/M1M2/D-07-host-auth-status.md` | 是（生产接入时） |
| 运行模式（Test / Development / Production） | 无；仅已有测试密钥/固定向量 | 原 M1、本契约 | 未实现 | 需要独立测试签发器、显式开发模式与 Production 宿主认证；模式隔离和禁止降级尚未实现 | 是 |
| 统一授权接口（AuthContext / 模式来源） | `lib/service.js`、`lib/auth-gate.js`、`lib/bridge-queue.js` 局部检查 | Flash Presets | 部分实现 | 模块尚未统一通过同一授权接口；入口/角色/会话/主体/操作需由可信认证上下文提供，重放必须重新授权 | 是 |
| 恶意插件身份隔离（等级 B） | 无 | 本次技术验证 | 未实现/外部依赖 | 同 Node 进程、同 Android UID 的普通插件可读取注入 token 或直接请求签名；需插件沙箱、独立进程、宿主代执行或受控签名服务调用机制 | 是（长期） |
| 三级权限（角色/入口/主体）、防伪造 entryId | `lib/service.js` 配置表检查 | Flash Presets | 部分实现 | 服务层有 entry 配置权限；入口身份不由宿主证明；检索/Bridge 未统一接入；Production 权限依赖 D-07 外部认证 | 是 |
| Shared 授权/撤销/敏感保护/历史访问 | `lib/service.js` share 流程、restricted/sensitive、revisionList | 原 M1 | 部分实现 | 基本流程已有测试；与统一 Principal、Android 事件权限、Retrieval 历史访问未统一 | 是 |
| 幂等重放权限复查 | `lib/service.js` `_checkIdem` | 原 M1 | 已实现 | 归档重放/权限撤销/受限撤回有测试；跨模块统一幂等契约未建立 | 是 |
| 文件锁/原子写入/崩溃恢复 | `lib/service.js` journal 帧/checkpoint、`lib/bridge-queue.js` | Flash Presets | 部分实现 | Memory/Bridge 有锁、fstat、fsync、ACK 校验；跨平台 `/proc` 存活检测未验证；Memory 与 Bridge 锁实现不统一 | 是 |
| 错误分类/错误码统一 | `lib/service.js` `E_*`、`lib/bridge-queue.js` | 原 M1 | 部分实现 | 服务错误码有约定；模块、Android、检索、迁移尚无统一错误处理规范 | 是 |

## 2. Android Bridge

| 机制 | 当前实现文件 | 参考来源 | 状态 | 缺口 | 是否需改 |
|---|---|---|---|---|---|
| Node 侧可靠事件队列（不可变消息/ACK/重试/去重/死信） | `lib/bridge-queue.js` | Flash Presets、原 M1 设计 | 部分实现 | 有 Node 参考实现与测试；与插件生命周期/真实 DSH 宿主接线未完成 | 是 |
| Android Kotlin 原生通信 | 独立 DSHAPP 仓库（`pht88888888/DSHAPP`，核对提交 `d72735e`）；审查仓库无 Kotlin | 原 M1、Bili Whale | 未实现 | **仓库已定**；职责是事件传输、队列、ACK、重试、去重、死信和恢复，不以 command mailbox 作为身份签发通道；当前无原生队列/协议装配/真机测试；Production 身份依赖 D-07 外部宿主 | 是 |
| 现有 bubble 三文件定位 | `docs/M1/event-spec.md` 记录保留；当前仓库无原生实现 | 原 Mind Sea / DSH Android | 仅设计 | 需要保持 `bubble-cmd/result/state` 语义，新队列并行接入 | 是 |
| Bridge 身份与事件权限统一 | 无 | Flash Presets | 未实现 | 消息中的 characterId/entryId 尚未绑定宿主 Principal；Production 接入后需与 Memory 统一验签/授权；Test/Development 身份不得进入生产 | 是 |

## 3. Retrieval 与 Consolidation

| 机制 | 当前实现文件 | 参考来源 | 状态 | 缺口 | 是否需改 |
|---|---|---|---|---|---|
| 关键词/图/时间检索 | `lib/service.js` `recall`、`find`、`graphQuery` | 原 Mind Sea、Soul | 部分实现 | 有过滤、时间衰减、1 跳图扩展；缺多路召回融合与统一 Retrieval API | 是 |
| 向量检索 | 无 | 参考指南中的嵌入/召回思路 | 未实现 | **先定契约**：统一可插拔 EmbeddingProvider（本地/外部适配）；模型不锁定，需做中英文效果/体积/RAM/许可证/成本/速度/离线降级技术评估 | 是 |
| 多路召回与排序、来源/可信度保留 | 部分（单路 recall） | Soul | 部分实现 | 需要 Retrieval 统一结果结构（memoryId/source/trust/time/route） | 是 |
| 自动摘要/巩固后台任务 | `consolidate` 仅显式操作 | Soul Dream、Whale fold、HCEM dream | 部分实现 | 无规则抽取、无后台调度、无每事件一次综合分析复用、无模型预算 | 是 |
| 摘要不替代原文、推测不写成事实 | 有 `summaryOf` 字段，无实现 | 原 M1、Soul | 未实现 | 无生成器与防伪校验 | 是 |

## 4. M1+M2 七大核心模块与中枢

| 模块/能力 | 当前实现 | 状态 | 缺口 | 是否需改 |
|---|---|---|---|---|
| 中枢（生命周期、模块注册、事件总线、会话协调、模型调度、Token 统计） | 无；仅有独立 MemoryService/工具/队列 | 未实现 | 需建立统一 Core，贯穿七个模块与外围能力 | 是 |
| Persona | 仅正式旧插件 `roles/profiles` 与设计文档 | 未实现 | 分层、版本/diff/审批/临时覆盖/回滚、证据驱动候选 | 是 |
| Memory | `lib/service.js` | 部分实现 | 统一权威底座、全量迁移、原文归档写侧、摘要视图、权限接入 | 是 |
| Emotion | 当前无；FatFish `heart.js` 在外部插件 | 未实现 | 七维唯一权威接口、事件关联、时间线、驱动力独立 | 是 |
| Relationship | 仅节点关系边 | 部分实现 | 人物实体/关系属性/信任/共同经历/边界，统一 Relationship API | 是 |
| Reasoning | 无 | 未实现 | 证据召回、事实/推测/未知、判断依据、拒绝类型分离 | 是 |
| Behavior | 无 | 未实现 | 主动行为、驱动力、冷却/频率/权限/成本门控 | 是 |
| Expression | 无 | 未实现 | 语言/语气/动作意图/语音，不依赖素材文件名 | 是 |
| 一次事件一次综合语义分析（多模块复用） | 无 | 未实现 | Core 需统一分析产物、缓存、幂等与成本计量 | 是 |
| 外围能力（Learning/内容发现/视频证据/主动投递/语音桌宠/成本） | 仅参考指南与旧插件文档 | 未实现/接口未定 | 需要稳定接口、权限边界；明确本次实现范围 | 是 |

## 5. 测试与验收

| 项目 | 当前状态 | 缺口 |
|---|---|---|
| 本地自动化测试 | 56/56 通过（Memory 30 + Bridge 19 + Chatlog 7，见当前仓库测试文件） | 仍以组件级测试为主，缺系统级闭环、真实宿主/Android、全量迁移对账、跨模块权限与并发测试 |
| 原始数据全量迁移核对 | 未执行（真实运行数据不触碰） | 使用隔离副本（T0-B 备份）逐项核对；需验证副本适用性并提交迁移报告 |
| Android 真机/原生测试 | 未执行 | 需 Android Kotlin 工程与构建/真机环境 |
| 独立验证（审查方执行） | 目前仅由开发侧本地测试报告记录 | 不能写成已独立验证；需审查方独立复跑/验收 |
| 第三方代码复用/NOTICE | 未复用参考项目代码 | 后续若复制/改写，必须记录来源、许可证、路径、改动 |
