# DSH Mind Suite：参考项目源码索引与融合指南

> 用途：交给 DeepSeek，在 `dsh-mind-suite`
> 审查测试库中实现时快速定位参考出处。\
> 整理日期：2026-12-24\
> 原则：**吸收机制，不建立对参考插件的运行时依赖；不把参考插件整体装进
> Mind Suite。**

------------------------------------------------------------------------

## 0. 项目边界与执行规则

### 正式仓库与审查仓库

-   正式插件仓库（当前安装版本不动）：<https://github.com/kab6729/dsh-mind-sea>
-   新版审查测试库：<https://github.com/kab6729/dsh-mind-suite>
-   最终产品统一名称：**DSH Mind Suite**。

所有新功能、吸收实现和测试先落在
`dsh-mind-suite`。ChatGPT审查通过后，再制定回迁方案。不得擅自修改正式仓库、覆盖用户已安装插件或要求用户卸载重装。

### 参考项目的使用方式

1.  阅读本文件列出的**具体文件**，先理解机制与数据契约。
2.  在 Mind Suite
    自己的架构内实现：可重写、可裁剪、可移植；不要求安装原插件。
3.  只有许可证允许且确有价值时，才考虑复制/改写代码；保留版权、许可证、NOTICE及来源记录。
4.  许可证缺失或不明确的项目，只能借鉴公开可见的设计思想；不得直接复制代码。
5.  不要把桌面 Windows、独立 Python 服务、额外模型权重或云端服务变成
    Android 手机端的硬依赖。
6.  不得仅凭 README 宣称"已完成"。必须提供具体代码
    diff、测试用例、实际测试输出和失败项。
7.  避免重复扫描已审查文件。先看当前实现和本索引，再只读取缺口文件。

### 核心设计约束

-   Mind Suite 是原 `dsh-mind-sea`
    的演进版本，不是把多个插件拼成依赖集合。
-   Memory只有一个权威底层数据源；旧数据、原文柜、日记、关系和索引通过统一契约接入。
-   FatFish `heart.js` 的七维情绪仍是唯一权威情绪状态。其他项目的
    drive/drive-state 是独立驱动力，不得再造第二套情绪系统。
-   角色自主拒绝必须与权限拒绝、平台安全限制分开：
    -   **人格拒绝**：角色依据自身偏好、价值观、情绪、关系和意愿拒绝；
    -   **权限拒绝**：角色没有当前执行权限；
    -   **平台限制**：宿主或平台真实拒绝。
        不得把平台限制伪装成角色意愿，也不得用机械字符串检测代替角色判断。
-   本文件对应的目标调整为：**M1+M2一体化总工程**。不再把M1、M2作为两个独立产品或前后割裂的交付项目。
-   M1原有的安全、数据底座、兼容、迁移、Android通信、检索和自动摘要要求全部保留；同时纳入M2完整七大心智模块及其协作闭环。
-   工程内部可以按依赖关系安排实施顺序、设置检查点和分批提交，但这些只是同一总工程内的开发管理手段，不构成M1/M2独立验收门槛。
-   最终只设一个总验收：完整系统达到可安全运行、可恢复、可持续演化的 DSH Mind Suite 状态。

------------------------------------------------------------------------

## 1. 总览：13个参考项目

  ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  \#             项目           原始仓库                                                                                        许可证核对                          主要借鉴方向
  -------------- -------------- ----------------------------------------------------------------------------------------------- ----------------------------------- ----------------------------------------------------------------
  1              DSH Soul       [icyaaaww/dsh-soul](https://github.com/icyaaaww/dsh-soul)                                       MIT（已读取 LICENSE）               记忆激活、图检索、回忆线索、Dream整理、受控演化

  2              Whale Neuron   [wmx43-code/whale-neuron-memory](https://github.com/wmx43-code/whale-neuron-memory)             MIT（已读取 LICENSE）               规则优先抽取、记忆折叠/召回、独立驱动力
                 Memory                                                                                                                                             

  3              DSH HCEM       [WoFeng3094172/dsh-HCEM](https://github.com/WoFeng3094172/dsh-HCEM)                             **未找到 LICENSE 文件**             多域情绪记忆、人物/关系/经历关联；只作设计参考

  4              Agent          [gga1212/agent-continuity](https://github.com/gga1212/agent-continuity)                         MIT（已读取 LICENSE）               身份连续性、判断依据、待决项与未知项
                 Continuity                                                                                                                                         

  5              DSH Bili       [InariNGT-Ofiicial/dsh-bili-humanism](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism)   MIT（已读取 LICENSE）               经历证据、反思、人格候选、外部写入授权
                 Humanism                                                                                                                                           

  6              Sense Now      [canyueY/sense-now](https://github.com/canyueY/sense-now)                                       Apache-2.0（已读取 LICENSE）        视频分块、字幕优先、时间戳证据、限额与URL安全

  7              DSH Bili       [c1overzz/dsh-bili-scroll](https://github.com/c1overzz/dsh-bili-scroll)                         MIT（已读取 LICENSE）               内容发现、筛选、任务状态、去重、MCP通信
                 Scroll                                                                                                                                             

  8              DSH Bili Whale [HaireXe-d/dsh-bili-whale](https://github.com/HaireXe-d/dsh-bili-whale)                         MIT（已读取 LICENSE）               主动行为调度、冷却、会话投递、动作意图

  9              Ohwhale Deploy [chauko0423/ohwhale-deploy](https://github.com/chauko0423/ohwhale-deploy)                       MIT（已读取                         多入口、语音循环、桌宠状态共享；不移植其Windows部署栈
                                                                                                                                LICENSE；第三方素材/依赖另看        
                                                                                                                                NOTICE）                            

  10             DSH Peak Guard [Aily-DSH/dsh-peak-guard](https://github.com/Aily-DSH/dsh-peak-guard)                           MIT（已读取 LICENSE）               模型高低峰调度、任务暂停/恢复、成本控制

  11             DSH Flash      [LarryE135/dsh-flash-presets](https://github.com/LarryE135/dsh-flash-presets)                   MIT（已读取                         宿主认证、fail-closed、文件锁、任务状态、验收与上下文预算
                 Presets                                                                                                        LICENSE；具体子目录仍检查NOTICE）   

  12             DSH Lazarus    [Doking233/dsh-lazarus](https://github.com/Doking233/dsh-lazarus)                               MIT（已读取 LICENSE）               只读历史扫描、恢复校验、迁移数量核对

  13             DSH Purge      [kingcharleslzy-ai/dsh-purge](https://github.com/kingcharleslzy-ai/dsh-purge)                   MIT（已读取 LICENSE）               拒绝分类、行为提示调节、审计、任务重规划；不能照搬越权绕过逻辑
                 Community                                                                                                                                          
  ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

**仓库地址校正：** DSH Bili Scroll 的正确仓库是
`c1overzz/dsh-bili-scroll`，不是旧记录中误写的 `cloverzz`。\
**分支限定：** DSH Bili Whale 本次既往源码研究针对 `feiyu-custom`
分支，链接必须保留该分支，不要默认改成 `main`。

------------------------------------------------------------------------

## 2. 逐项目源码定位与借鉴说明

### 2.1 DSH Soul --- Memory / Reasoning / Persona

-   原仓库：<https://github.com/icyaaaww/dsh-soul>
-   许可证：MIT。仍需随实际复制的文件保留版权与许可证声明。
-   已重点研究的源码入口：
    -   [src/memory.js](https://github.com/icyaaaww/dsh-soul/blob/main/src/memory.js)
    -   [src/graph-memory.js](https://github.com/icyaaaww/dsh-soul/blob/main/src/graph-memory.js)
    -   [src/graph-search.js](https://github.com/icyaaaww/dsh-soul/blob/main/src/graph-search.js)
    -   [src/recall-cues.js](https://github.com/icyaaaww/dsh-soul/blob/main/src/recall-cues.js)
    -   [src/dream.js](https://github.com/icyaaaww/dsh-soul/blob/main/src/dream.js)
    -   [src/evolve.js](https://github.com/icyaaaww/dsh-soul/blob/main/src/evolve.js)
    -   [src/store.js](https://github.com/icyaaaww/dsh-soul/blob/main/src/store.js)
    -   [tests/](https://github.com/icyaaaww/dsh-soul/tree/main/tests)

**值得吸收** 1.
ACT-R风格激活度：让记忆重要性、近期使用、当前线索和关联上下文共同影响召回排序。
2. 图扩散/邻居激活：从当前线索沿关系边扩展相关记忆，不只做关键词命中。
3. Recall Cues：把人物、主题、时间、事件线索作为召回触发器。 4.
Dream后台整理：空闲时整理关联、发现重复和候选摘要。 5.
人格演化的候选、验证、试用、回滚流程。

**Mind Suite融合位置** - Memory：激活度、图扩散、回忆线索和证据回捞。 -
Reasoning：把召回结果连同来源、关系和置信度作为判断证据。 -
Persona：只吸收受控演化流程，不允许普通聊天直接改写核心身份。 -
中枢：统一调度后台整理，避免多个模块各自发模型请求。

**必须保留的防护** -
读取记忆不能自动刷新其"新鲜度"；展示/读取与明确使用反馈分开。 -
Dream不能破坏性改写原始记忆；摘要必须回链原文，所有合并/退役可审计、可恢复。 -
不照搬它的数据库或整套插件架构；接入 Mind Sea 现有底座。

### 2.2 Whale Neuron Memory --- Memory / Emotion Drive / Behavior

-   原仓库：<https://github.com/wmx43-code/whale-neuron-memory>
-   许可证：MIT。
-   已重点研究：
    -   [memory-extract.js](https://github.com/wmx43-code/whale-neuron-memory/blob/main/02-dsh-plugin/src/shared/memory-extract.js)
    -   [memory-fold.js](https://github.com/wmx43-code/whale-neuron-memory/blob/main/02-dsh-plugin/src/shared/memory-fold.js)
    -   [memory-recall.js](https://github.com/wmx43-code/whale-neuron-memory/blob/main/02-dsh-plugin/src/shared/memory-recall.js)
    -   [recall_v9.py](https://github.com/wmx43-code/whale-neuron-memory/blob/main/03-neuron-engine/recall_v9.py)
    -   [eval300.py](https://github.com/wmx43-code/whale-neuron-memory/blob/main/03-neuron-engine/eval300.py)
    -   [drive.py](https://github.com/wmx43-code/whale-neuron-memory/blob/main/01-whale-mind/emotion/drive.py)
    -   [app.py](https://github.com/wmx43-code/whale-neuron-memory/blob/main/01-whale-mind/app.py)

**值得吸收** 1.
规则优先的记忆抽取：先用本地规则筛掉无意义内容，再对复杂语义调用模型。
2. 记忆折叠：识别重复、同一对象的不同场景表达和潜在冲突。 3.
联想式召回：结合上下文线索而非只依赖字面关键词。 4.
独立驱动力：好奇、无聊、联系欲、紧张等可形成行为动机。

**Mind Suite融合位置** - Memory：抽取、分类、场景聚合、冲突候选。 -
Emotion/Behavior：驱动力单独建模，作为行为候选的输入。 -
Reasoning：事件线索召回和证据排序。

**限制** -
RecallV9的16,384神经元方案依赖Python服务和额外运行时，不进入Android核心硬依赖；最多作为离线对照实验。 -
`eval300.py`是项目自有题库和匹配标准，不能把作者报告的准确率/速度当成普遍结论。 -
召回过程若自动增加强度、updated或hits，会造成热门记忆反馈循环；读取与显式使用反馈必须分离。 -
驱动力不能覆盖或替代FatFish七维情绪。

### 2.3 DSH HCEM — Emotion Memory / Relationship

- 原仓库：<https://github.com/WoFeng3094172/dsh-HCEM>
- **许可证状态：当前核对未找到根目录 `LICENSE` 文件。** 这不代表代码属于公有领域，也不代表不能阅读研究。DeepSeek必须定位并理解其具体设计出处；在没有作者授权或明确许可证前，不直接复制、改写或移植代码。可以把机制作为独立设计参考，在 Mind Suite 中自行实现，并记录来源。
- 本次定位版本：`main` 分支下的 `HCEM v0.0.3.2- no models`。
- [完整 lib 源码目录](https://github.com/WoFeng3094172/dsh-HCEM/tree/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib)
- [测试目录](https://github.com/WoFeng3094172/dsh-HCEM/tree/main/HCEM%20v0.0.3.2-%20no%20models/plugin/tests)

**具体源码出处与阅读目的**

| 源码文件 | 直接链接 | 要研究的机制 | Mind Suite借鉴方向 |
|---|---|---|---|
| `memory.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/memory.mjs) | γ记忆清晰度/相似度、δ价值戳、衰减、显式记忆意图 | 将事实可信度、重要性、激活度分开建模；研究记忆强度计算 |
| `zones.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/zones.mjs) | context、快池、观察池、保留池、生活/知识/冷存及视听分区的状态流转 | 参考记忆生命周期状态机；不可照搬自动遗忘阈值 |
| `store.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/store.mjs) | SQLite schema版本、分区数据库文件、记忆表结构 | 研究分区索引和元数据；Mind Suite仍使用单一权威Memory API |
| `emotion.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/emotion.mjs) | HSL色环、环形距离、情绪状态变化和自然衰减 | 只研究连续状态表达和情绪距离，不替换FatFish七维情绪 |
| `emotion-embedding.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/emotion-embedding.mjs) | 情绪语义锚点embedding、余弦相似度 | 研究语义原型向量分类；不依赖其本地8094服务 |
| `omni-emotion.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/omni-emotion.mjs) | 模型情绪分类结果映射到色环角度 | 研究模型输出结构化标签的流程；不照搬端口配置 |
| `people.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/people.mjs) | 人物卡、用户关系与AI关系分离、信任/紧急联系人标记、人物权重 | Relationship实体卡和关系属性；避免收集不必要的敏感联系方式 |
| `persona.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/persona.mjs) | 角色卡/用户卡分离、增量追加、局部编辑、注入长度预算 | Persona分层、局部编辑和上下文预算；Mind Suite需补版本/diff/审批/回滚 |
| `dream.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/dream.mjs) | 从不同记忆域抽取因果卡、记忆碎片、视听卡并组合、自评 | 跨记忆域联想和后台整理；生成内容必须标记为推测，不能伪装成事实 |
| `reincarnation.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/reincarnation.mjs) | 旧AI记忆包切段、预打标签、导入专用分区、后续唤回 | 先隔离导入、再确认归属；Mind Suite采用quarantine和来源追溯 |
| `memory-rescue.mjs` | [打开源码](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/lib/memory-rescue.mjs) | 到期前视听记忆候选、重要性加分、延长保留期 | 研究显式重要性反馈和保留策略，不直接延长/删除原始记忆 |

**对应测试入口**

- [emotion.test.mjs](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/tests/emotion.test.mjs)：情绪状态和计算逻辑。
- [embedding.test.mjs](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/tests/embedding.test.mjs)：情绪embedding路径。
- [emotion-memory-stress.test.mjs](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/tests/emotion-memory-stress.test.mjs)：情绪与记忆交互压力测试。
- [conversation.test.mjs](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/tests/conversation.test.mjs)：会话行为。
- [balance.test.mjs](https://github.com/WoFeng3094172/dsh-HCEM/blob/main/HCEM%20v0.0.3.2-%20no%20models/plugin/tests/balance.test.mjs)：平衡/约束逻辑。
- [完整测试目录](https://github.com/WoFeng3094172/dsh-HCEM/tree/main/HCEM%20v0.0.3.2-%20no%20models/plugin/tests)。

**值得借鉴的机制**

1. **多域记忆生命周期**：短期缓冲、观察、保留、长期生活/知识、冷存等不同保留策略。Mind Suite可吸收“生命周期状态机”思想，但不能照搬自动删除阈值；原始记忆长期保留，生命周期策略优先影响索引、召回权重或归档视图。
2. **记忆清晰度与重要性分离**：相似度、感官强度、显式重要性反馈分别建模。Mind Suite应区分事实可信度、记忆重要性、召回激活度，不能混成一个分数。
3. **情绪关联记忆**：把事件内容与当时情绪状态关联，支持后续按情绪线索回忆。Mind Suite只存关联证据，由FatFish七维情绪系统提供状态。
4. **人物关系卡**：人物实体、关系类型、信任、共同经历等结构化字段。Mind Suite应使用统一Relationship API，并按入口权限隔离。
5. **人格卡局部编辑与预算**：避免每次整段覆盖；增加人格版本、差异审查和回滚。
6. **联想式后台整理**：从多个记忆域取样，形成待审查的关联/摘要候选。输出必须标记为推测或生成内容，不可冒充原始事实。
7. **旧记忆隔离导入**：迁移先进入隔离域，来源和原始文件可追溯，再由授权主体审查放行。

**Mind Suite融合位置**

- Memory：生命周期状态机、清晰度/重要性/激活度分离、情绪线索召回。
- Emotion：只把事件与FatFish七维情绪状态建立关联；HCEM HSL色环仅作研究对照。
- Relationship：人物实体、关系属性、信任和共同经历。
- Persona：角色卡与用户卡分层、局部编辑、上下文预算；补齐版本控制和用户审批。
- Reasoning：联想候选与事实证据分离。
- M1 Migration：旧记忆包隔离导入、来源追溯和审查放行。

**必须避开的实现风险**

- HCEM把不同记忆区拆成多个SQLite文件；跨库事务不能默认原子。Mind Suite不能直接照搬这种多库写入结构。
- 自动遗忘和到期删除可能造成不可逆数据损失。Mind Suite原始记忆必须可追溯、可恢复。
- `people.mjs`包含联系方式、紧急联系人等字段；Mind Suite不应无必要收集或跨入口注入敏感信息。
- 情绪embedding依赖本地模型服务端口；不能成为手机端核心依赖。
- 既往检查还发现部分分支存在未定义变量、迁移字段不完整等问题。只借鉴经过独立验证的机制，不把项目整体当作可靠实现模板。

### 2.4 Agent Continuity --- Persona / Reasoning / Memory Provenance

-   原仓库：<https://github.com/gga1212/agent-continuity>
-   许可证：MIT。
-   重点文档：
    -   [README.md](https://github.com/gga1212/agent-continuity/blob/main/README.md)
    -   [FOR-MODEL.md](https://github.com/gga1212/agent-continuity/blob/main/FOR-MODEL.md)
    -   [SKILL.md](https://github.com/gga1212/agent-continuity/blob/main/SKILL.md)
    -   [SETUP.md](https://github.com/gga1212/agent-continuity/blob/main/SETUP.md)
    -   [MANUAL.md](https://github.com/gga1212/agent-continuity/blob/main/MANUAL.md)
    -   [DERIVATION.md](https://github.com/gga1212/agent-continuity/blob/main/DERIVATION.md)
    -   [verify/](https://github.com/gga1212/agent-continuity/tree/main/verify)

**值得吸收** - 区分身份、原则、习惯、当前状态和临时上下文。 -
记录判断路径、已决定事项、未决事项和未知信息。 -
让角色跨会话恢复时有可核查的连续性依据。

**Mind Suite融合位置** -
Persona：核心身份、稳定人格、情境人格、演化状态分层。 -
Reasoning：保留判断依据和未决项。 - Memory：保存来源、可信度和历史修订。

**限制** - 人工维护协议不能代替自动记忆抽取、冲突治理和版本控制。

### 2.5 DSH Bili Humanism --- Learning / Persona / Memory

-   原仓库：<https://github.com/InariNGT-Ofiicial/dsh-bili-humanism>
-   许可证：MIT。
-   重点源码：
    -   [index.js](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/index.js)
    -   [lib/service.mjs](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/lib/service.mjs)
    -   [lib/reader.mjs](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/lib/reader.mjs)
    -   [lib/writer.mjs](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/lib/writer.mjs)
    -   [lib/journal-policy.mjs](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/lib/journal-policy.mjs)
    -   [lib/personality.mjs](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/lib/personality.mjs)
    -   [lib/personality-shadow.mjs](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/lib/personality-shadow.mjs)
    -   [lib/personality-shadow-host.mjs](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/lib/personality-shadow-host.mjs)
    -   [lib/visual-media.mjs](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/blob/main/lib/visual-media.mjs)
    -   [test/](https://github.com/InariNGT-Ofiicial/dsh-bili-humanism/tree/main/test)

**值得吸收** - 将观看/阅读经历转成有来源的证据，再进入反思流程。 -
区分原始经历、证据、反思和人格候选。 -
候选可接受、跳过、延后；设置每日限制，避免一次经历剧烈改变人格。 -
外部平台写入必须有独立授权和执行回执。

**Mind Suite融合位置** - 新增外围 Learning 能力，向统一 Memory API
提交证据。 - Persona只接收有证据支持的人格候选。 -
核心身份/价值观变更仍需用户批准。

### 2.6 Sense Now --- Learning / Evidence / Reasoning

-   原仓库：<https://github.com/canyueY/sense-now>
-   许可证：Apache-2.0。复制/改写时保留许可证、NOTICE，并注意专利条款和修改声明要求。
-   重点源码：
    -   [video-index-engine.js](https://github.com/canyueY/sense-now/blob/main/src/video-index/video-index-engine.js)
    -   [chunk-plan.js](https://github.com/canyueY/sense-now/blob/main/src/video-index/chunk-plan.js)
    -   [index-retriever.js](https://github.com/canyueY/sense-now/blob/main/src/video-index/index-retriever.js)
    -   [context-builder.js](https://github.com/canyueY/sense-now/blob/main/src/video-index/context-builder.js)
    -   [evidence-auditor.js](https://github.com/canyueY/sense-now/blob/main/src/video-index/evidence-auditor.js)
    -   [analysis-policy.js](https://github.com/canyueY/sense-now/blob/main/src/video-index/analysis-policy.js)
    -   [bounded-stdio.js](https://github.com/canyueY/sense-now/blob/main/src/video-index/bounded-stdio.js)
    -   [url-allowlist.js](https://github.com/canyueY/sense-now/blob/main/src/video-index/url-allowlist.js)
    -   [test/](https://github.com/canyueY/sense-now/tree/main/test)

**值得吸收** - 字幕优先，画面按需补看。 -
视频分块和索引检索，按证据缺口回看。 -
时间戳与来源证据，标记分析覆盖范围。 -
子进程输出限额、URL白名单和分析策略。

**Mind Suite融合位置** - Learning：视频/媒体理解。 -
Memory：原文和时间戳证据索引。 -
Reasoning：证据审查，区分完整观看、抽样片段和字幕推断。

**限制** - 抽样片段不能描述为完整观看。 -
不把视频分析服务变成M1的必要运行时。

### 2.7 DSH Bili Scroll --- Learning / Behavior / MCP

-   原仓库：<https://github.com/c1overzz/dsh-bili-scroll>
-   许可证：MIT。
-   重点源码：
    -   [index.js](https://github.com/c1overzz/dsh-bili-scroll/blob/main/index.js)
    -   [lib/state.mjs](https://github.com/c1overzz/dsh-bili-scroll/blob/main/lib/state.mjs)
    -   [lib/mcp.mjs](https://github.com/c1overzz/dsh-bili-scroll/blob/main/lib/mcp.mjs)
    -   [lib/hostdeps.mjs](https://github.com/c1overzz/dsh-bili-scroll/blob/main/lib/hostdeps.mjs)
    -   [lib/model-select.mjs](https://github.com/c1overzz/dsh-bili-scroll/blob/main/lib/model-select.mjs)
    -   [lib/verify.mjs](https://github.com/c1overzz/dsh-bili-scroll/blob/main/lib/verify.mjs)
    -   [prompts/duty.md](https://github.com/c1overzz/dsh-bili-scroll/blob/main/prompts/duty.md)
    -   [test/](https://github.com/c1overzz/dsh-bili-scroll/tree/main/test)

**值得吸收** - 内容发现、过滤、排序和任务状态。 - 去重与已处理记录。 -
MCP通信和结果复核。 - 模型选择与任务分配。

**Mind Suite融合位置** - Learning：内容发现与学习任务。 -
Behavior：主动推荐候选。 - Memory：记录已看、已学、不感兴趣和处理结果。

**限制** - 外部账号写入必须独立授权。 -
消息发送成功不等于对方已看到或已阅读。 -
不将其B站依赖或账号登录方式作为Mind Suite核心依赖。

### 2.8 DSH Bili Whale --- Behavior / Expression / Android Pet

-   原仓库：<https://github.com/HaireXe-d/dsh-bili-whale>
-   本次研究分支：[`feiyu-custom`](https://github.com/HaireXe-d/dsh-bili-whale/tree/feiyu-custom)
-   许可证：MIT。
-   重点源码：
    -   [lib/scheduler.js](https://github.com/HaireXe-d/dsh-bili-whale/blob/feiyu-custom/lib/scheduler.js)
    -   [lib/proactive.js](https://github.com/HaireXe-d/dsh-bili-whale/blob/feiyu-custom/lib/proactive.js)
    -   [lib/session-delivery.js](https://github.com/HaireXe-d/dsh-bili-whale/blob/feiyu-custom/lib/session-delivery.js)
    -   [lib/share-reply-watch.js](https://github.com/HaireXe-d/dsh-bili-whale/blob/feiyu-custom/lib/share-reply-watch.js)
    -   [lib/multi-msg.js](https://github.com/HaireXe-d/dsh-bili-whale/blob/feiyu-custom/lib/multi-msg.js)
    -   [tests/](https://github.com/HaireXe-d/dsh-bili-whale/tree/feiyu-custom/tests)

**值得吸收** - 主动行为调度、睡眠/唤醒、冷却和频率限制。 -
会话投递状态、消息拆分和投递确认。 - 把行为意图转换为可执行的动作/表达。

**Mind Suite融合位置** -
Behavior：主动聊天、提醒、碎碎念和桌宠行为调度。 -
Expression：输出动作意图。 - Android
Pet：只订阅中枢状态，不维护独立人格和情绪。

### 2.9 Ohwhale Deploy --- Multi-entry / Voice / Companion

-   原仓库：<https://github.com/chauko0423/ohwhale-deploy>
-   许可证：MIT；仓库含第三方依赖和素材，必须逐项遵循
    NOTICE/素材来源文件。
-   重点源码/目录：
    -   [AstrBot
        Companion](https://github.com/chauko0423/ohwhale-deploy/tree/main/plugins/astrbot_plugin_companion)
    -   [QQ
        plugin](https://github.com/chauko0423/ohwhale-deploy/tree/main/plugins/astrbot_plugin_qq_power)
    -   [scripts/call_loop.py](https://github.com/chauko0423/ohwhale-deploy/blob/main/scripts/call_loop.py)
    -   [scripts/avatar_shm.py](https://github.com/chauko0423/ohwhale-deploy/blob/main/scripts/avatar_shm.py)

**值得吸收** - 多入口共享角色状态的思路。 - 语音输入/输出循环。 -
桌宠动作与聊天状态共享。

**Mind Suite融合位置** - Expression：语音、动作意图和表现状态。 -
Android Pet/QQ：外围入口，共享同一角色主体和授权记忆。

**明确不移植** -
Windows桌面部署、显卡/Python推理栈、摄像头虚拟设备和特定QQ协议环境不适合当前Android手机端核心架构。只借鉴可移植的接口和状态设计。

### 2.10 DSH Peak Guard --- Core / Cost Management

-   原仓库：<https://github.com/Aily-DSH/dsh-peak-guard>
-   许可证：MIT。
-   重点源码：
    -   [lib/index.js](https://github.com/Aily-DSH/dsh-peak-guard/blob/main/lib/index.js)
    -   [lib/client.js](https://github.com/Aily-DSH/dsh-peak-guard/blob/main/lib/client.js)

**值得吸收** - 按模型成本/高低峰安排任务。 -
暂停、恢复、优先级和时间窗口。 - 避免后台巩固与前台对话争抢预算。

**Mind Suite融合位置** -
中枢成本管理：模型调用预算、任务优先级、后台任务暂停/恢复。 -
不照搬固定的DeepSeek时段；按实际模型、账户价格和用户配置动态计算。

### 2.11 DSH Flash Presets --- Host Security / Storage / Acceptance

-   原仓库：<https://github.com/LarryE135/dsh-flash-presets>
-   许可证：MIT；若复制子目录代码，仍需检查该目录的NOTICE和第三方依赖。
-   重点源码：
    -   [lib/host-auth.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/host-auth.js)
    -   [lib/fs-lock.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/fs-lock.js)
    -   [lib/settings-store.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/settings-store.js)
    -   [lib/plan-store.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/plan-store.js)
    -   [lib/plan-bridge.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/plan-bridge.js)
    -   [lib/progress.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/progress.js)
    -   [lib/acceptance.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/acceptance.js)
    -   [lib/delivery-gate.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/delivery-gate.js)
    -   [lib/compaction-budget.js](https://github.com/LarryE135/dsh-flash-presets/blob/main/lib/compaction-budget.js)

**值得吸收** - 宿主身份认证、fail-closed和权限边界。 -
跨进程文件锁、原子持久化。 - 任务计划、进度和交付门控。 -
真实事件验收与上下文预算管理。

**Mind Suite融合位置** -
中枢：宿主身份、入口身份、权限调度和任务状态。 -
Memory：锁、原子写入、崩溃恢复。 -
M1验收：必须验证真实文件/事件/工具结果，不能只相信模型报告"已完成"。

### 2.12 DSH Lazarus --- Migration / Recovery

-   原仓库：<https://github.com/Doking233/dsh-lazarus>
-   许可证：MIT。
-   重点源码：
    -   [scripts/rescue.mjs](https://github.com/Doking233/dsh-lazarus/blob/main/scripts/rescue.mjs)
    -   [tests/rescue.test.mjs](https://github.com/Doking233/dsh-lazarus/blob/main/tests/rescue.test.mjs)
    -   [README.md](https://github.com/Doking233/dsh-lazarus/blob/main/README.md)

**值得吸收** - 只读扫描旧日志和历史数据。 -
格式识别、校验、恢复数量核对。 -
将无法判断归属的数据先隔离，再人工审查。

**Mind Suite融合位置** -
M1迁移工具：只读扫描、导入隔离区、输出迁移报告。 - 必须服从Mind
Suite迁移契约；不能直接写入正式记忆库。 - 未知归属统一
`sourceEntryId=null`、`privacyScope="quarantine"`，不得默认映射为某个角色私有记忆。

### 2.13 DSH Purge Community --- Refusal Classification / Reasoning / Behavior

-   原仓库：<https://github.com/kingcharleslzy-ai/dsh-purge>
-   用户实际使用的社区整合版：**1.7.26**。
-   本次既往源码研究使用的版本锚点：[`a4e6c518c85876791612ec3164816d25c0ccd6ae`](https://github.com/kingcharleslzy-ai/dsh-purge/tree/a4e6c518c85876791612ec3164816d25c0ccd6ae)
-   许可证：MIT。
-   重点源码：
    -   [lib/refusal-retry.js](https://github.com/kingcharleslzy-ai/dsh-purge/blob/a4e6c518c85876791612ec3164816d25c0ccd6ae/lib/refusal-retry.js)
    -   [lib/tuning.js](https://github.com/kingcharleslzy-ai/dsh-purge/blob/a4e6c518c85876791612ec3164816d25c0ccd6ae/lib/tuning.js)
    -   [lib/hooks-deny.js](https://github.com/kingcharleslzy-ai/dsh-purge/blob/a4e6c518c85876791612ec3164816d25c0ccd6ae/lib/hooks-deny.js)
    -   [lib/core.js](https://github.com/kingcharleslzy-ai/dsh-purge/blob/a4e6c518c85876791612ec3164816d25c0ccd6ae/lib/core.js)
    -   [unrestricted
        preset](https://github.com/kingcharleslzy-ai/dsh-purge/blob/a4e6c518c85876791612ec3164816d25c0ccd6ae/presets/unrestricted/agent.cordis.yml)
    -   [bypass-eval.md](https://github.com/kingcharleslzy-ai/dsh-purge/blob/a4e6c518c85876791612ec3164816d25c0ccd6ae/docs/bypass-eval.md)

**值得吸收** - 拒绝信号的分类和结构化处理。 -
任务重规划、失败原因审计。 - Hook/提示词调整的边界和结果记录。 -
对角色拒绝、工具拒绝、宿主/平台拒绝进行区分的设计启发。

**Mind Suite融合位置** -
Reasoning：形成结构化拒绝判断，记录拒绝类型和依据。 -
Persona/Relationship：让角色依据自身意愿、偏好、价值观和关系自主拒绝。 -
中枢：独立校验权限和平台限制。

**明确禁止的错误融合** -
不复制任何试图绕过真实宿主权限、平台安全限制或用户授权的逻辑。 -
不把"检测到拒绝文本"直接等同于角色不愿意。 -
不让自动重试把角色明确表达的自主拒绝强行覆盖。

------------------------------------------------------------------------

## 3. Mind Suite统一融合架构

  -----------------------------------------------------------------------------------------------------------------------------
  Mind Suite层/模块                      主要参考来源                     应吸收的能力
  -------------------------------------- -------------------------------- -----------------------------------------------------
  中枢（身份、权限、事件、调度、成本）   Flash Presets、Peak Guard、Purge 宿主认证、fail-closed、任务调度、预算与拒绝类型路由

  Persona                                Agent Continuity、Bili           身份连续性、证据驱动的人格候选、受控演化与回滚
                                         Humanism、Soul                   

  Memory                                 原 Mind Sea、Soul、Whale         单一数据底座、激活度、图扩散、抽取/冲突、迁移隔离
                                         Neuron、Lazarus                  

  Emotion                                FatFish                          七维情绪唯一权威；情绪记忆关联
                                         `heart.js`、HCEM（只参考思想）   

  Relationship                           HCEM、Bili Humanism、Agent       人物身份、熟悉度、信任、关系边界、共同经历
                                         Continuity                       

  Reasoning                              Soul、Agent Continuity、Purge    证据召回、判断依据、拒绝分类、未知状态

  Behavior                               Bili Whale、Peak Guard、Whale    主动行为、驱动力、冷却、优先级、成本调度
                                         Neuron                           

  Expression                             Bili Whale、Ohwhale              语言/语气/动作意图、语音与桌宠表现

  Learning外围能力                       Bili Humanism、Sense Now、Bili   观看/阅读经历、证据采集、内容发现和学习沉淀
                                         Scroll                           

  M1迁移与恢复                           Lazarus、Flash Presets、Soul     只读扫描、隔离导入、锁、原子写入、可回滚验收
  -----------------------------------------------------------------------------------------------------------------------------

### 心智闭环

`外部事件 → 理解/可信度/重要性 → 检索记忆 → 情绪与关系更新 → Reasoning判断 → Behavior决策 → Expression输出 → 经历沉淀`

同一事件只进行一次综合语义分析，产物由多个模块复用。模块不能各自独立重复调用模型。

------------------------------------------------------------------------

## 4. M1+M2一体化吸收与实施范围

**本节取代“先完成M1、以后再开始M2”的旧执行理解。** 目标是一次性建设完整系统；下列优先级表示技术依赖和实施顺序，不表示分成两个独立项目，也不允许先做一个临时底座、以后再推倒重来。

DeepSeek必须先核对 `dsh-mind-suite` 当前实现，逐项标记“已实现/部分实现/未实现/不适用”，不得重复造轮子。所有模块从一开始就遵守同一套身份、权限、事件、数据、版本和模型调用契约。

### A. 基础底座与兼容性（原M1要求，全部保留）

1. Flash Presets：宿主级身份认证、入口/主体隔离、fail-closed、跨进程锁、原子写入。
2. Lazarus：只读扫描、格式识别、隔离导入、恢复数量校验、可回滚迁移。
3. 旧Mind Sea：旧工具接口、旧数据格式、原文柜、日记、既有记忆语义和调用方式继续兼容。
4. 数据安全：路径安全、并发控制、崩溃恢复、备份恢复、增量迁移、权限撤回和敏感数据保护。
5. Android通信：Kotlin原生通信、双向事件队列、ACK、重试、去重、死信和崩溃恢复。
6. 记忆检索：关键词、关系图、向量检索统一接口；检索结果保留来源、可信度和原文追溯。
7. 自动整理：摘要、巩固、冲突检测和索引重建；不得破坏原始记忆，所有修订可审计、可回滚。

### B. 七大核心心智模块（原M2要求，纳入同一总工程）

1. **Persona**：核心身份、稳定人格、情境人格、演化状态；版本、diff、审批、临时覆盖、到期恢复和回滚。核心身份/价值观修改必须经用户批准。
2. **Memory**：统一权威记忆底座；事实、经历、关系、情绪、程序性记忆、偏好、目标、日记和反思；来源、可信度、时间、冲突和历史修订可追溯。
3. **Emotion**：以FatFish `heart.js` 七维情绪为唯一权威情绪状态；保留强度、原因、置信度、衰减和时间线。可加入独立驱动力，但不得形成第二套情绪系统。
4. **Relationship**：人物身份、熟悉度、信任、关系类型、共同经历、互动习惯、边界及变化原因；按入口和授权隔离。
5. **Reasoning**：综合事件、记忆、人格、情绪和关系进行判断；区分事实/推测/未知；保存关键判断依据；实现角色自主意愿与拒绝分类。
6. **Behavior**：主动聊天、提醒、碎碎念、任务调度和桌宠行为候选；受人格、情绪、关系、权限、冷却、频率和成本共同约束。
7. **Expression**：把心智状态转化为语言、语气、动作/动画意图和可选语音表达；表达层不直接决定权限，也不依赖素材文件名。

### C. 中枢与完整心智闭环（必须贯穿A、B）

1. 中枢统一负责模块注册、生命周期、事件总线、会话协调、入口身份、权限、状态协调、模型调用调度和Token统计。
2. 统一闭环：外部事件 → 理解/可信度/重要性 → 记忆检索 → 情绪与关系更新 → Reasoning判断 → Behavior决策 → Expression输出 → 经历沉淀。
3. 同一事件原则上只进行一次综合语义分析，结果由多个模块复用；不得让每个模块各自重复调用模型。
4. 多入口共享同一个角色主体，但Entry Memory、Shared Memory、System Memory必须由API和存储层强制隔离。
5. 必须验证模块之间真实协作，不能以七个模块分别通过单元测试代替完整心智闭环验收。

### D. 外围能力与扩展接口

Bili Humanism、Sense Now、Bili Scroll、Bili Whale、Peak Guard、Ohwhale等来源的能力，应按统一接口吸收：经历证据采集、视频/内容学习、内容发现、主动行为调度、语音/桌宠表达、多入口投递和成本管理。它们不应变成独立插件依赖，也不应把Windows环境、独立Python服务或额外模型权重变成Android核心硬依赖。若某项外围能力不属于本次可运行核心范围，至少完成稳定接口、权限边界和后续接入设计，并明确列入未完成项，不得宣称已实现。

### E. 最终验收原则

- 内部可以按依赖顺序分批实施和提交，但不设置“M1通过后才开始M2”的独立交付门槛。
- 不得为了赶进度把七大模块做成互不协作的空壳，或用提示词堆砌代替真实状态、数据和事件流。
- 最终必须进行跨模块、跨入口、迁移、权限、并发、崩溃恢复、回滚、Android通信和Token成本的综合验收。
- **唯一最终门槛：M1+M2总工程整体通过验收。** 未通过前不得回迁正式仓库或替换用户已安装插件。

------------------------------------------------------------------------

## 5. DeepSeek逐项阅读与实施要求

### 第一步：先做差距表，不先写代码

对照现有 `dsh-mind-suite`，输出：

  -----------------------------------------------------------------------------------------------
  机制             当前实现文件   参考来源文件            状态           缺口        是否需要改
  ---------------- -------------- ----------------------- -------------- ----------- ------------
  例：记忆激活度   精确路径       Soul                    已有/部分/无   明确缺失    是/否
                                  `src/graph-memory.js`                              

  -----------------------------------------------------------------------------------------------

不要因为参考项目存在某功能就默认 Mind Suite 没有。

### 第二步：按需读源文件

-   先读本文件给出的源码路径。
-   只读与当前缺口直接相关的文件及其测试。
-   若文件路径不存在，先检查仓库当前默认分支和目录树，再报告真实路径；不要编造替代路径。
-   若上游已更新，记录实际读取的分支/commit SHA。
-   任何代码复制/改写必须在 `THIRD_PARTY_NOTICES.md`
    或等效文件记录来源、许可证、原始路径和改动说明。

### 第三步：在审查库实现一体化总工程

-   只提交到 `dsh-mind-suite`。
-   从第一轮设计就统一M1底座与M2心智模块的数据模型、身份/权限、事件、版本和调用契约。
-   内部按依赖顺序推进，可以分批提交和设置检查点；不得把M1、M2拆成两个独立产品、两套架构或两次互不关联的最终验收。
-   保持模块契约统一，不新增对参考插件的运行时依赖；不要求用户安装或启用参考插件。
-   Android手机端是目标运行环境；不能把PC、Windows桌面或独立Python服务设为必需条件。
-   小补丁、精确修改；不做无关重构，不重复扫描整个仓库。
-   每个阶段性检查点都要检查其对完整系统的影响，不能只验证局部功能而忽略跨模块契约。

### 第四步：提交审查证据

每轮提交必须提供： 1. commit SHA和父提交SHA。 2. 修改文件清单。 3.
每个修改对应的缺陷/需求编号。 4. 关键diff。 5.
新增/修改测试名称和实际执行命令。 6. 实际测试输出；不能只写"测试通过"。
7. 未覆盖项、环境限制和风险。 8. 许可证/NOTICE处理记录（若有代码复用）。

------------------------------------------------------------------------

## 6. 研究范围与核对说明

-   本索引整理了13个项目的原始仓库地址、核心源码入口和既往研究得到的融合建议。
-   本轮通过GitHub仓库读取核对了13个仓库地址，并逐一读取根目录
    `LICENSE`：12个找到许可证文件；`dsh-HCEM`未找到根目录
    `LICENSE`，因此列为仅供设计参考。
-   `dsh-bili-scroll`仓库名校正为 `c1overzz`；`dsh-bili-whale`明确锁定
    `feiyu-custom` 分支。
-   本文件不是"13个仓库全部文件逐行审计报告"。大型仓库的非核心文件、构建产物、历史版本和所有测试并未全部逐行复核。
-   源码路径来自此前的核心源码研究；上游仓库可能继续变更。DeepSeek实施前应核对默认分支/指定分支当前文件是否仍存在，并记录commit
    SHA。
-   LICENSE存在不等于整个仓库所有素材、模型、依赖都自动适用同一许可证；必须检查NOTICE、第三方依赖和素材声明。

------------------------------------------------------------------------

## 7. 交给 DeepSeek 的任务摘要（可直接执行）

> 请先阅读 `REFERENCE-SOURCES.md`。这份文件是 Mind Suite
> 的参考源码索引，不是要求安装或适配这些插件。
>
> **总目标：把M1与M2合并为一个M1+M2一体化总工程，一次性建设完整的 DSH Mind Suite。** 不再采用“M1先独立完成、验收后才开始M2”的开发路线。内部可以按技术依赖分批实施、分批提交和设置检查点，但必须从第一轮设计起统一架构、数据模型、身份权限、事件、版本和模块接口，最终只进行一次完整总验收。
>
> 先检查 `dsh-mind-suite` 当前实现，形成覆盖基础底座、兼容迁移、Android通信、检索摘要、七大心智模块、中枢和外围接口的差距表；然后只针对确认缺失的机制阅读本索引中的精确源码文件和测试。不要重复扫描已经审查过的文件，不要无关重构。
>
> **总工程必须同时覆盖：**
> 1. 原M1全部要求：记忆底座、旧数据全量迁移、旧工具接口兼容、原文柜、D-07宿主级认证、入口隔离、权限校验、敏感数据保护、路径安全、并发锁、原子写入、崩溃恢复、Android Kotlin双向通信与事件队列、ACK/重试/去重/死信、关键词/图/向量检索、自动摘要、冲突保护、备份恢复、增量迁移和回滚。
> 2. 原M2全部核心要求：Persona、Memory、Emotion、Relationship、Reasoning、Behavior、Expression七大模块，以及中枢统一调度和完整心智闭环。
> 3. 外围能力接口：学习/内容发现、视频证据、主动行为、语音/桌宠、多入口投递和成本管理。可按本次实际运行范围确定哪些外围能力完整落地、哪些先完成可验证接口；必须如实列出未完成项。
>
> 必须保留Mind Sea原始数据和接口兼容；Memory只有一个权威数据源；FatFish七维情绪仍是唯一权威情绪系统；驱动力独立于情绪；人格拒绝、权限拒绝和平台限制必须分离。角色自主拒绝应来自角色自身的偏好、价值观、情绪、关系和意愿，不得伪装真实平台限制，也不得覆盖真实权限边界。
>
> 所有工作只在 `dsh-mind-suite` 审查测试库进行，不修改 `dsh-mind-sea` 正式仓库，不触碰用户已安装插件，不要求用户卸载重装，不新增参考插件运行时依赖。Android手机端是目标运行环境，不得把电脑、Windows桌面或独立Python服务设为必需条件。
>
> 先提交完整差距表、统一架构/接口契约、依赖关系和拟修改文件清单，再按依赖顺序实施；不要一次性盲目大规模改写。每次提交提供commit SHA、父提交SHA、diff、实际测试命令和输出、跨模块测试结果及未解决问题。最终必须证明七大模块与底座真实协作，不能以各模块单测通过代替系统验收。
>
> 最终唯一验收对象是完整的 **M1+M2 DSH Mind Suite 总工程**。整体验收通过并经审查批准前，不得回迁正式仓库或替换用户安装版本。许可证不明的HCEM只可借鉴思想，不得复制代码；所有第三方代码复用必须记录来源和许可证。
