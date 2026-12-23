# M0-current-architecture

- 基线日期：2026-12-23（Asia/Shanghai）
- 性质：只读源码与数据审查；未修改代码、未修改运行数据、未开始 M1。
- 运行态基线：
  - DSH Mind：`~/.dsh/node_modules/dsh-mind-sea`（1.1.0 + 本地改动）
  - FatFish：`~/.dsh/node_modules/dsh-fatfish-pet`（1.2.0 + 本地改动）
  - 数据根：`$DSH_HOME = /data/user/0/com.dsh.android/files/home/.dsh`
  - Android 宿主：DSH Android 0.3.0（26）；非本 M0 重点，仅关联事件源。

> 下文行号均指上述运行态文件；`$DSH_HOME` 省略为 `~/.dsh`。

## 1. 组件与数据总览

```text
DSH 会话 (主聊天 / QQ 等)
   │  ctx.systemPrompt.section(order 62) = renderSessionInjection(sid)
   │  session/event → appendChat / renderLinks（仅已绑定会话）
   ├─ tools: mind_remember / recall / find / read / diary_write / diary_read / stats / consolidate
   ▼
dsh-mind-sea
   ├─ lib/index.js     插件入口：8 个工具、注入、事件归档、HTTP 路由、夜间巩固定时器
   ├─ lib/mind.js      数据层：图/日记/权重/召回/巩固/config/bindings/sea/profile
   ├─ lib/chatlog.js   L3 原文柜（按 sea/session/date 追加 JSONL）
   ├─ lib/link.js      "联想"提示（基于原文柜词频）
   └─ lib/client.js    设置页 UI
   ▼
$DSH_HOME/mind/
   ├─ config.json              全局配置（无 per-sea 配置）
   ├─ bindings.json             sessionId → {profile, sea}
   ├─ profiles/<name>.md        人设正文
   ├─ seas/<sea>/mind_graph.json   {version,nodes,edges}
   ├─ seas/<sea>/diary/riji.jsonl  日记（追加 JSONL）
   ├─ seas/<sea>/chat/<sid>/<day>.jsonl  原文柜
   ├─ seas/<sea>/state.json     最后巩固时间
   └─ 根级 mind_graph.json / state.json / diary/riji.jsonl（遗留数据；当前代码不读）
```

FatFish（运行态 1.2.0）与 Mind 的关系：
- **直接写 Mind 的图**：`watch.js:42 rememberMind()` 自行读写 `~/.dsh/mind/seas/<sea>/mind_graph.json`（与 mind-sea 的 remember 同格式、复制了一份实现），观影经历通过它进入识海（`index.js:189` 调用）。
- **直接读 Mind 的图**：`index.js:524 recentMind()` 读最近 8 条节点当情绪情景。
- **自有日记**：`heart.js:529 heartDiaryWrite/Read` 存 `~/.dsh/heart/diary/<sea>.jsonl`（与 Mind 的 `mind/seas/<sea>/diary/riji.jsonl` 是两套）。
- **自有 Persona 注入**：`persona.js` soul.json + persona.md，经 `index.js:637` 以 `dsh-fatfish-pet:soul` (order 62) 注入；Mind 也以 order 62 注入 `profiles/global.md`。两处同时生效。
- **心潮**：`heart.js` 情绪状态在 `~/.dsh/heart/seas/<sea>/`，使用同一个 sea 绑定，但与 Mind 记忆目录分开。

## 2. 激活状态

- `profiles/web/package.json` 的 `dsh.profile.bundles` 含 `dsh-mind-sea`、`dsh-fatfish-pet`（已激活）。
- `dsh-core-memory` 在 `package.json.dependencies` 中，但**不在 bundles 列表**（未激活）；其 README 自称“跨会话核心记忆”，若被启用会形成第二套记忆与 persona，需人工确认现状。
- `dsh-plugin-whale-pet` 同样只在 dependencies、不在 bundles 列表。

## 3. 模块职责与关键函数

### dsh-mind-sea

| 文件/函数 | 职责 | 证据 |
|---|---|---|
| `lib/mind.js` `LIMITS` / `CONFIG_DEFAULTS` | 常量：maxNodes 5000、dailySelfMax 8、recallTopN 5、recallThreshold 0.25、edgeWeight 0.6、consolidateSimilar 0.78、evictWeight 0.06 | `mind.js:30-53` |
| `loadConfig/saveConfig` | 只接受默认表内键；整 JSON 原子写 | `mind.js:97-116` |
| `loadBindings/saveBindings/getBinding/setBinding/clearBinding` | sessionId ↔ profile/sea；`getBinding` 对无效值回落 global | `mind.js:119-171` |
| `listSeas/createSea/deleteSea` | 目录即识海；`deleteSea` 直接 `rmSync` 目录并改 bindings（无备份） | `mind.js:244-288` |
| `listProfiles/readProfile/writeProfile/deleteProfile` | 人设文件读写；无版本、覆盖写 | `mind.js:291-348` |
| `loadGraph/saveGraph` | 整份 JSON 原子写（tmp-<pid> + rename） | `mind.js:351-362` |
| `baseWeight/halfLife/effectiveWeight` | core 10/3650d、important 3/30d、normal 1/7d；owner ×1.8；`exp(-days/halfLife)` | `mind.js:364-380` |
| `remember` | 生成 id、写节点、按共享 tag 自动建边、超 5000 按有效权重截断 | `mind.js:386-426` |
| `tokenize` | 英文词 2+；中文两字切分；去停用词/停用字 | `mind.js:428-442` |
| `recall` | 文本命中 + 2 跳图扩散；阈值过滤；**更新 hits/weight/updated 并写盘** | `mind.js:444-511` |
| `consolidate` | 非 core 节点相似合并；删低权重节点；清理悬空边；可选按 tag 抽象 | `mind.js:513-574` |
| `stats` | 统计节点/边/层/时间/有效权重 top | `mind.js:576-596` |
| `diaryWrite/diaryRead` | 追加/读取 JSONL；单条 ≤300 字；时间格式为本地 `YYYY-MM-DD HH:mm` | `mind.js:598-615` |
| `renderInjection/renderSessionInjection` | core + top important 注入；profile 注入；回落默认 sea/profile | `mind.js:650-694` |
| `lib/index.js` 8 个工具 | `mind_remember/recall/find/read/diary_write/diary_read/stats/consolidate` | `index.js:40-221` |
| `lib/index.js` `ctxOf(exec)` | 从 `exec.agent.id` → binding 得 sea/profile；无 sid 取 global | `index.js:20-24` |
| `lib/index.js` `session/event` | 仅已绑定会话：把 user `source.kind==='user'` 与 assistant 文本追加原文柜；`renderLinks` | `index.js:241-260` |
| `lib/index.js` 夜间 timer | 每 30s 检查 `consolidateTime`，每天一次，调 `runConsolidateOnce(global)` | `index.js:300-318` |
| `lib/index.js` boot timer | 启动 8s 后，今天没巩固过则补跑一次（global） | `index.js:320-342` |
| `lib/index.js` HTTP 路由 | `/dsh-mind-sea/{state,config,node,sessions,seas,profiles,bindings,roles,apply,consolidate}` | `index.js:367-675` |
| `lib/chatlog.js` | `appendChat/findChat/readChat/chatStats`；seq 幂等、只增不改、按日分文件 | `chatlog.js:102-235` |
| `lib/link.js` | 30 天内出现 ≥2 天、最近 12 条未提的词 → 最多 2 个提示 | `link.js:1-60` |

### 数据结构摘要（详见 M0-data-schema-inventory.md）

- 节点：`{id,text,level,tags,source,created,updated,weight,hits,raw}`（`mind.js:409-416` 构造处）。
- 边：数组 `[fromId,toId,weight,tag]`，由共享 tag 在 remember 时创建（`mind.js:418-423`）。
- 日记：`{时间, 心情, 内容}`（`mind.js:604`）。
- 原文柜：`{时间, 侧, 序号, 内容}`（`chatlog.js:112-117`）。
- sea state：`{lastConsolidateDate,lastConsolidateAt}`。
- bindings：`{ "<sessionId>": {profile, sea} }`。
- config：`{injectionLimit, recallTopN, recallThreshold, dailySelfMax, autoDiaryHint, consolidateEnabled, consolidateTime, abstractOnConsolidate, injectPersona, defaultSea, defaultProfile}`。

## 4. 本次实读的实际数据

- `seas/xiyue`：57 节点 / 99 边 / 14 日记 / 4 原文柜文件（44 行）；core 14、important 36、normal 7；source owner 33、self 24；目录合计 57,439 字节。
- `seas/global`：1 节点 / 0 边。
- 根级遗留 `mind/mind_graph.json`：35 节点 / 68 边；根级 `mind/diary/riji.jsonl`：5 行（当前代码不读）。
- `heart/seas/xiyue`：log 440 行、pulse 4 行、state 14,469 字节；`heart/diary/xiyue.jsonl` 13 行。
- 备份：`backup/t0-b-20261223-2325`（完整正文与数据，校验 48/48）；配置导出 `backup/xiyue`。
- 逐文件哈希与节点 ID 清单：`backup/xiyue/inventory.json`；完整备份清单：`backup/t0-b-20261223-2325/manifest.json`。

## 5. 结构性事实（影响后续设计）

1. **无 character_id**：角色只有隐含的 `sea=xiyue` 与 `profile=global`；数据里没有角色 ID 字段。
2. **无 per-sea 配置**：有效配置=全局 config + binding + sea state + 代码常量 + FatFish 配置。
3. **默认回落**：未绑定会话/无 sid 注入走 `defaultSea=xiyue`（`mind.js:676-690`）；任何新会话不绑定也会读 xiyue。
4. **写者多、无锁**：mind-sea 工具、HTTP 路由、夜间巩固、FatFish `rememberMind` 都会读改写整份 graph；`atomicWrite` 原子但**不防并发丢失**。
5. **读有副作用**：`recall` 会 +hits、+0.08 weight、刷新 updated 并落盘（`mind.js:499-508`）。
6. **会删数据**：`consolidate` 合并重复（丢弃被合并节点与涉及它的边）和淘汰（`effectiveWeight<0.06` 直接移除）；`remember` 超 5000 截断；`deleteSea` 整目录删。没有 revision/审计。
7. **原文柜只存已绑定会话**且只存纯文本（`textOfContent`），截断 4000 字（`chatlog.js` MAX_TEXT）。
8. **两套日记**：Mind `mind/seas/<sea>/diary/riji.jsonl` 与 Heart `heart/diary/<sea>.jsonl` 并存。
9. **两处 persona 注入**（mind profile 与 fatfish soul）；`persona_save` 只写 fatfish 的 soul/persona。
10. **HTTP 路由没有权限上下文**：`/dsh-mind-sea/state` 在本机 `127.0.0.1:3080` 实测未鉴权 200；POST 路由可改 config/node/apply/consolidate。

## 6. M0 必答问题（速答）

| 问题 | 答案（详见各分册） |
|---|---|
| 记忆完整生命周期？ | M0-memory-lifecycle.md |
| 节点/关联/权重/衰减/召回实现？ | §3 + M0-data-schema-inventory.md |
| 多识海域/绑定/profile？ | §1–§2、§5；`bindings.json`、`profiles/<name>.md` |
| 日记/原文柜/巩固/摘要关系？ | M0-memory-lifecycle.md §3–§6：三条独立存储；巩固只改图，不读日记/原文柜；抽象摘要是新节点、未回链原文 |
| 可保留兼容的 API？ | M0-api-inventory.md：8 个 mind_* 工具可保留名/参数；底层函数可复用 |
| 如何不破坏数据地加私有/共享域？ | M0-entry-isolation-design.md |
| 需新增哪些实体/接口/事件？ | M0-reuse-and-gap-analysis.md、M0-api-inventory.md |
| 哪些本地/哪些需要模型？ | 本地：校验、权限、tag、衰减、关键词/图检索、去重候选、缓存；模型：语义分类、冲突判断、重要性与综合归纳（M0-implementation-roadmap.md） |
| FatFish 是否重复记忆/人格？ | 是：直接写/读 mind_graph、自有心潮日记、自有人格注入（§1、M0-reuse-and-gap-analysis.md） |
| xiyue 迁移需要什么？ | M0-migration-risk-report.md |
| 最少改动顺序？ | M0-implementation-roadmap.md |

## 7. 证据索引

- 源码：`~/.dsh/node_modules/dsh-mind-sea/lib/{index.js,mind.js,chatlog.js,link.js,client.js}`
- 数据：`~/.dsh/mind/**`、`~/.dsh/heart/**`、`~/.dsh/roles/**`、`~/.dsh/fatfish-pet/**`
- 备份：`工作/backup/xiyue/`、`工作/backup/t0-b-20261223-2325/`
- 既有审查：`t0-audit/T0-源码审查报告.md`、`T0-补充审查报告.md`、`T0-Android版本差异审查.md`、`T0-MindSuite-升级审查报告.md`、`T0-B-完整数据备份报告.md`
