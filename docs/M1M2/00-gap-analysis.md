# DSH Mind Suite — M1+M2 差距表

- 基线：`dsh-mind-suite` 提交 `f435d276b45e3870a7c8f43518873c4c533462b8`。
- 依据：`REFERENCE-SOURCES (1).md`（参考项目源码索引与融合指南）及当前仓库已有实现/测试。
- 本轮按指南「第一步：先做差距表，不先写代码」执行；未修改实现代码。
- 状态说明：`已实现` 表示当前仓库有实现且已有测试覆盖；`部分实现` 表示有部分代码/仅局部测试；`未实现` 表示当前仓库没有可运行实现；`仅设计/文档` 表示只有契约。

## 1. 基础底座、兼容与安全

| 机制 | 当前实现文件 | 参考来源 | 状态 | 缺口 | 是否需改 |
|---|---|---|---|---|---|
| 单一权威 Memory 存储 | `lib/service.js`（journal `mind/v2`） | 原标题：原 Mind Sea、Soul、Whale | 部分实现 | 当前为独立 v2 journal 原型，尚未成为原 `mind/seas` 数据模型的直接升级；与正式插件/旧数据并存边界未统一 | 是 |
| L0 人设记忆（角色/用户分层、版本） | 仅 `dsh-mind-sea` 原始插件有 `roles/profiles`；当前仓库无 Persona | Agent Continuity、Bili Humanism | 未实现 | persona 权威模块、分层、注入预算、版本/diff/审批/回滚均在正式插件侧，未迁入统一底座 | 是 |
| L1 识海节点/关系/权重/时间衰减 | `lib/service.js` `remember/recall/relate/graphQuery` | 原 Mind Sea、Soul、Whale | 部分实现 | 有新记录/关系/时间衰减/1 跳图扩展，但旧节点权重/命中/衰减语义未作为权威激活度模型接入 | 是 |
| L2 日记 | `lib/service.js` `diaryWrite/diaryRead`；`migrateLegacy` 导入旧 diary | 原 Mind Sea | 部分实现 | 新日记记录有 create revision；旧 diary 迁入 quarantine；Heart 日记未纳入统一视图 | 是 |
| L3 会话原文柜 | `lib/chatlog.js` 只读兼容；旧路径只读 | 原 Mind Sea | 部分实现 | 旧原文可读，ref 格式保留；新对话归档（写侧）未接入 v2，raw chat 迁移未进 v2 | 是 |
| 多识海域与会话绑定 | 正式插件 `mind/config.json`/`bindings.json`；当前仓库仅 `characterId` + entry registry | 原 Mind Sea | 未实现 | 多域、绑定校验、失效绑定的统一模型未迁入 | 是 |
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
| 旧数据全量迁移（节点/边/日记/原文/roles/profiles/bindings/heart/索引） | `lib/service.js` `migrateLegacy` | Lazarus、原 M1 | 部分实现 | 仅 graph 节点/边与 diary 进 quarantine；roles/profiles/bindings/heart/raw chat 全量迁移、原文对账、增量迁移/重试未完成 | 是 |
| 迁移备份/增量/回滚/水位 | `lib/service.js` `export/import/backup/verify/rollback` | Lazarus、Flash Presets | 部分实现 | v2 journal 备份/回滚/seq 水位已有测试；与旧数据全量迁移的 `watermark/` 对账及 M3 真实切换未完成 | 是 |
| D-07 宿主级身份认证 | 当前仅有 owner 0600 配置 + CLI（`lib/service.js`、`bin/mind-admin.mjs`） | Flash Presets | 未实现 | 没有宿主签发的 Principal；`ctx.entryId` 仍可被调用方填写；需宿主签名凭证/公钥验证 | 是 |
| 三级权限（角色/入口/主体）、防伪造 entryId | `lib/service.js` 配置表检查 | Flash Presets | 部分实现 | 服务层有 entry 配置权限；入口身份不由宿主证明；检索/Bridge 未统一接入 | 是 |
| Shared 授权/撤销/敏感保护/历史访问 | `lib/service.js` share 流程、restricted/sensitive、revisionList | 原 M1 | 部分实现 | 基本流程已有测试；与统一 Principal、Android 事件权限、Retrieval 历史访问未统一 | 是 |
| 幂等重放权限复查 | `lib/service.js` `_checkIdem` | 原 M1 | 已实现 | 归档重放/权限撤销/受限撤回有测试；跨模块统一幂等契约未建立 | 是 |
| 文件锁/原子写入/崩溃恢复 | `lib/service.js` journal 帧/checkpoint、`lib/bridge-queue.js` | Flash Presets | 部分实现 | Memory/Bridge 有锁、fstat、fsync、ACK 校验；跨平台 `/proc` 存活检测未验证；Memory 与 Bridge 锁实现不统一 | 是 |
| 错误分类/错误码统一 | `lib/service.js` `E_*`、`lib/bridge-queue.js` | 原 M1 | 部分实现 | 服务错误码有约定；模块、Android、检索、迁移尚无统一错误处理规范 | 是 |

## 2. Android Bridge

| 机制 | 当前实现文件 | 参考来源 | 状态 | 缺口 | 是否需改 |
|---|---|---|---|---|---|
| Node 侧可靠事件队列（不可变消息/ACK/重试/去重/死信） | `lib/bridge-queue.js` | Flash Presets、原 M1 设计 | 部分实现 | 有 Node 参考实现与测试；与插件生命周期/真实 DSH 宿主接线未完成 | 是 |
| Android Kotlin 原生通信 | 独立 DSHAPP 仓库；当前仓库无 Kotlin | 原 M1、Bili Whale | 未实现 | 无原生队列、无协议装配、无真机测试；需要明确 Android 交付仓库与宿主身份注入 | 是 |
| 现有 bubble 三文件定位 | `docs/M1/event-spec.md` 记录保留；当前仓库无原生实现 | 原 Mind Sea / DSH Android | 仅设计 | 需要保持 `bubble-cmd/result/state` 语义，新队列并行接入 | 是 |
| Bridge 身份与事件权限统一 | 无 | Flash Presets | 未实现 | 消息中的 characterId/entryId 尚未绑定宿主 Principal；需与 Memory 权限统一验签 | 是 |

## 3. Retrieval 与 Consolidation

| 机制 | 当前实现文件 | 参考来源 | 状态 | 缺口 | 是否需改 |
|---|---|---|---|---|---|
| 关键词/图/时间检索 | `lib/service.js` `recall`、`find`、`graphQuery` | 原 Mind Sea、Soul | 部分实现 | 有过滤、时间衰减、1 跳图扩展；缺多路召回融合与统一 Retrieval API | 是 |
| 向量检索 | 无 | 参考指南中的嵌入/召回思路 | 未实现 | 无 EmbeddingProvider、向量索引、损坏回退、权限过滤、模型/成本决策 | 是 |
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
| 真实数据全量迁移核对 | 未执行 | 需要隔离副本（如 T0-B 备份）和逐项迁移报告 |
| Android 真机/原生测试 | 未执行 | 需 Android Kotlin 工程与构建/真机环境 |
| 独立验证（审查方执行） | 目前仅由开发侧本地测试报告记录 | 不能写成已独立验证；需审查方独立复跑/验收 |
| 第三方代码复用/NOTICE | 未复用参考项目代码 | 后续若复制/改写，必须记录来源、许可证、路径、改动 |
