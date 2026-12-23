# M0-reuse-and-gap-analysis

标签约定：`现有可复用`｜`需要扩展`｜`需要重构`｜`尚待验证`。本节只做判断，不改代码。

## 1. 现有可复用（保留接口与数据格式）

| 能力 | 现有实现 | 证据 | 说明 |
|---|---|---|---|
| 文件型存储与原子写 | JSON 全量写 + `tmp-<pid>` rename | `mind.js:76-79,351-362` | 保留；并发问题另立项 |
| 识海分区（sea） | `mind/seas/<sea>/{mind_graph.json,diary,chat,state.json}`；bindings 会话绑定 | `mind.js:83-91,119-171` | 可作为入口隔离的物理边界之一 |
| 节点基础模型 | `{id,text,level,tags,source,created,updated,weight,hits,raw}` | `mind.js:409-416` | 兼容读取；新增字段做可选扩展 |
| 边基础模型 | `[from,to,weight,tag]` | `mind.js:418-423` | 保留旧格式读取；新关系另建兼容视图 |
| 权重/衰减 | core 10/3650d、important 3/30d、normal 1/7d；owner×1.8；指数衰减 | `mind.js:364-380` | 方案要求"不得无依据重造"，保留 |
| 关键词召回 + 图扩散 | `tokenize()` + `recall()` | `mind.js:428-511` | 保留；副作用/权限另处理 |
| 日记 | Mind 日记 JSONL（L2） | `mind.js:598-615` | 保留；需与心潮日记区分归属 |
| 原文柜 | 按 sea/session/day 追加 JSONL，seq 幂等 | `chatlog.js:102-125` | 保留；作为原始经历档案 |
| 原文检索 | `findChat/readChat` 逐文件扫描 | `chatlog.js:155-222` | 保留；后续可加索引（扩展） |
| 巩固框架 | `consolidate()`（相似/淘汰/抽象） | `mind.js:513-574` | 框架复用，删除语义要重构 |
| 注入 | systemPrompt order 62，core+top important | `mind.js:650-694`；`index.js:228-295` | 保留分层注入位置；按 I0/I1/I2 重排属扩展 |
| 工具面 | 8 个 `mind_*` 工具 | `index.js:40-221` | 名字/参数保留，内部适配新 API |
| 会话捕获 | `session/event` 归档 user/assistant 文本 | `index.js:241-260` | 保留；需补 entry/session 元数据 |
| 联想提示 | `renderLinks` 词频提示 | `link.js:1-60` | 可保留 |
| 绑定/失效校对 | bindings + workspace 校对、孤儿列表 | `mind.js:181-240` | 保留；扩展 entry/character 权限 |
| HTTP 设置页 | 10 条路由 | `index.js:367-675` | 保留功能，补权限与审计 |
| 心潮（FatFish） | 七维情绪/衰减/门控/日志 | `heart.js:30-90,170-...` | 可复用的情绪模块（本 M0 只列接口，详见旧报告） |

## 2. 需要扩展（在现有上增量）

| 缺口（方案要求） | 现状 | 扩展点 |
|---|---|---|
| `character_id` | 无；只有 sea/profile 名 | 记录加可选 `characterId`；旧数据迁移时默认回填，待用户确认 |
| `entry_id` | 无；只有 sessionId→sea | 记录加 `sourceEntryId`；会话/工具上下文带 entryId |
| 记忆类型多标签 | 只有 level（3 值）+ tags | 加 `type[]`（Identity/Semantic/...可扩展），旧 tags 保留 |
| `sourceType` | `source` 只有 owner/self/group/web | 加 `sourceType`（user_statement/observed_event/...）；旧值映射 |
| `confidence/importance` | 无（weight 是派生基数） | 加可选字段，不覆盖旧 weight |
| `privacyScope/sensitivity` | 无 | 加字段 + API 层过滤 |
| `status/validFrom/validUntil` | 无 | 加字段；旧数据默认 active |
| `version` | 无 | 加 version 与 revision 记录 |
| `sourceRecordIds` | 无 | 摘要/合并/修正都引用源 ID |
| 关系类型/方向/来源/时间 | 边 4 元组 | 新建 `relations` 视图或并列结构；旧边可转 `related_to` |
| 时间/类型/标签检索 | 无（recall 只文本） | 扩展 recall 过滤参数 |
| 语义检索 | 无 | 可选模型/向量，需配置许可 |
| 冲突标记 | 无 | 加 `disputed`/冲突记录 |
| 版本查看/撤销/恢复 | 无 | 追加 revision 日志 + 恢复接口 |
| 共享候选/审批/撤回 | 无 | 新增 `MemoryShareRecord` 流 |
| 归档 | 无（只有硬删） | 加 archived 状态与归档区 |
| 备份/导入/导出/校验/迁移 API | 无 | 新接口 + 文件格式 |
| 摘要回链 | 无（抽象节点无 source IDs） | 给抽象/摘要节点补来源引用 |
| 会话捕获元数据 | 原文柜行只有 4 字段 | 加 session/entry/channel 信息（兼容读取） |

## 3. 需要重构（现有行为与目标冲突）

1. **破坏性巩固**（`mind.js:513-574`）
   - 合并直接丢弃被合并节点：`dup.text` 覆盖、hits 相加、没有 `mergedFrom`/revision；被合并节点的 tags/source/raw/created/edges 可能丢失。
   - 淘汰：`effectiveWeight < 0.06` 非 core 直接移出 nodes；不符合"不因分类/优化丢历史"。
   - 抽象：用前 5 条文本拼接；无源 ID，不可追溯。
   - ⇒ 必须改为归档 + 版本/映射；原数据只读保留。
2. **超限截断**（`remember` `mind.js:419-424`；FatFish `watch.js:70-78` 另一套 14 天衰减）
   - 超 5000 节点按权重丢弃节点、不清理其边、无归档。⇒ 改为归档/分层冷存，不删。
3. **recall 读副作用**（`mind.js:499-508`）
   - 每次检索加分/改时间/写盘。⇒ 拆出统计更新（或明确"检索即复习"策略并提供 dry-run 默认）。
4. **多写者无锁**（`mind.js` 的 saveGraph；`watch.js` 直接写同一文件；HTTP 路由直接写）
   - 并发/多入口丢更新；两套算法常量可能漂移。⇒ 单一 Memory 服务/写队列/版本检查。
5. **入口隔离缺失 + 默认回落**
   - 任何未绑定会话/全局注入落 `defaultSea=xiyue`（`mind.js:676-690`）；`/dsh-mind-sea/state` 等 HTTP 路由无鉴权（实测 127.0.0.1 200）。
   - ⇒ 访问上下文 + 存储层过滤；未绑定默认改为"无记忆/空域"或显式拒绝（待用户确认）。
6. **两套日记/两套人格/两套图写入**
   - FatFish `heart_diary`→`heart/diary/<sea>.jsonl`；`watch.js rememberMind` 直接写图；`persona.js` 注入。⇒ 收拢到 Mind 的唯一 API 与 Provider（P5 未定前不删数据）。
7. **删除无审计**
   - `/node forget` 直接删节点+边（`index.js:438-449`）；`deleteSea` rm -rf（`mind.js:273-288`）。⇒ 软删除/回收站/审计。

## 4. 尚待验证（必须由用户/后续审查确认）

- 方案 §2.2 的 `entry_id` 划分与现有会话入口的对应（主聊天、QQ、Android 桌宠如何取 entry_id 字符串）。
- 现有 `xiyue` 记录在入口隔离下的归属：全部是 legacy/shared，还是按来源拆分？**不能自动判定**（涉及隐私决策）。
- `global` 域 1 节点与根级遗留 35 节点/5 日记的用途、归属、是否已废弃（当前代码不读根级）。
- `dsh-core-memory` 仅在 dependencies 不在 bundles：它是否被其他 profile 激活？本机当前看不到工具注册（未激活）。
- `heart/seas/global` 的情绪数据是否属于"其他识海"需保留的范围（T0-B 已额外备份）。
- 语义检索是否需要模型/向量（依赖外部 key，需许可）。
- `source` 的 owner/self/group/web 与新 `sourceType` 的精确映射（owner 不等于 user_statement 的所有语义）。
- 是否接受"检索即复习"（hits/weight 更新）作为显式策略，或必须把读做成纯读。

## 5. 与方案能力清单的差距（对照 §3）

| 方案能力 | 现状 | 标签 |
|---|---|---|
| 采集多来源（对话/主动/插件/导入/自省） | 仅工具显式写入 + 原文柜 + FatFish 观影 | 需要扩展 |
| 多类型/多标签 | level+tags | 需要扩展 |
| 多种关联（人物/事件/因果/证据...） | 仅共享 tag 的通用边 | 需要扩展 |
| 关键词/ID/时间/类型/对象/域/图/语义/组合检索 | 仅关键词 + 图扩散（原文柜另有时间和词） | 需要扩展 |
| 新增/读/编辑/过期/合并/拆分/纠正/关联/争议/归档/删除/撤销/版本 | 只有新增/读/删/改层 | 需要扩展（多数需重构底层） |
| 巩固（重复/重要性/冲突/趋势/日记/索引等） | 仅相似合并+淘汰+tag 抽象 | 需要重构 |
| 冲突与认知修正 | 无 | 需要扩展 |
| 追溯与证据链 | 只有 `source` + `raw`(80字) | 需要扩展 |
| 表达/回顾（时间线/人物回顾/自传） | 无 | 需要扩展 |
| 入口私有/共享/系统域 + 审批撤回 | 无（只有 sea） | 需要扩展 |
| 完整 API（§6 列表） | 8 个工具 + 数据层函数 | 需要扩展 |
| 本地优先/模型路由/缓存/后台任务 | 仅夜间 timer；无任务日志 | 需要扩展 |

## 6. FatFish 重复职责专项

- **记忆写入**：`watch.js rememberMind` 直接写 Mind graph（与 mind-sea 同一文件、不同实现与常量）——`需要重构`（改经统一 API）。
- **记忆读取**：`index.js recentMind` 直接读 graph 当情绪情景——`需要扩展`（改统一检索接口 + 权限）。
- **日记**：`heart_diary` 写入独立 `heart/diary/<sea>.jsonl`——`需要扩展/合并`（保留数据，后续统一视图）。
- **人格**：`soul.json`+`persona.md` 注入与 Mind `profiles/global.md` 双注入——`需要重构`（唯一 Persona Provider，P5 决定源）。
- **情绪**：`heart.js` 七维/衰减——`现有可复用`（作为 Emotion 基准）。

## 7. 结论

- 现有 Mind 已有扎实的基础（文件结构、图、权重、召回、原文柜、工具、注入）；不另建平行库。
- 与新方案的核心冲突集中在：**破坏性巩固/截断、无锁多写、读副作用、无入口隔离、无版本/冲突/共享、FatFish 平行写读与双人格/双日记**。
- 建议的改动优先级（详见路线图）：先做**数据保真与访问上下文**，再做新能力；在 M1 契约确认前不动代码。
