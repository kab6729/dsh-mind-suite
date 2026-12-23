# M0-api-inventory

- 运行态文件：`~/.dsh/node_modules/dsh-mind-sea/lib/{index.js,mind.js,chatlog.js,link.js}`；FatFish：`~/.dsh/node_modules/dsh-fatfish-pet/lib/{index.js,heart.js,persona.js,watch.js}`。
- 只列实际存在、可定位的接口；未实现的标"无"。

## 1. 模型可调用工具（mind-sea，8 个）

| 工具 | 参数（实际 schema） | 行为/返回 | 副作用 | 证据（index.js） |
|---|---|---|---|---|
| `mind_remember` | `text`(必填,≤200 字)、`level?`(normal/important)、`tags?`、`source?`(owner/self/group/web，默认 self) | 调 `remember()`；成功返回 `记下了（域 X）：[level] text` | 写图；可能建边；超 5000 触发截断（无归档） | 42-64 |
| `mind_recall` | `query`(必填)、`top_n?`(1-20) | 调 `recall()`；返回 `关于「q」…` 列表（`[level] text #tags`） | **写 hits/weight/updated**（非 dryRun） | 66-86 |
| `mind_find` | `query?`、`from?`、`to?`、`session_id?`、`limit?`(≤20)、`offset?` | 调 `findChat(sea,...)`；返回 ref/time/side/text 与缺词 | 无（只读） | 88-125 |
| `mind_read` | `ref`(必填)、`span?`(1-10) | `readChat(sea, ref, span)` 返回上下文行 | 无 | 127-145 |
| `mind_diary_write` | `mood?`、`content`(必填,≤300) | `diaryWrite` 追加 Mind 日记 | 追加 `diary/riji.jsonl` | 147-165 |
| `mind_diary_read` | `limit?`(1-100) | `diaryRead` 取最近 N 条 | 无 | 167-181 |
| `mind_stats` | 无 | `stats(sea)` 节点/边/层/日期/权重 top | 无 | 183-203 |
| `mind_consolidate` | `abstract?` | `consolidate(sea)` | **合并/淘汰/清边/可选抽象；写图** | 205-221 |

- 所有工具用 `ctxOf(exec)` 取 sea：`exec.agent.id` → `getBinding(sid).sea`；无 sid → `getBinding('')` 回落 global（`index.js:20-24`，`mind.js:137-145`）。
- 工具返回是纯文本（`outputText`），**不返回节点 id / source / 时间**（仅 recall 的 fmtNode 带 level+tags）。

## 2. 数据层函数（`mind.js` / `chatlog.js` / `link.js`）

| 函数 | 作用 | 证据 |
|---|---|---|
| `loadConfig/saveConfig` | 全局配置读/写（白名单键） | `mind.js:97-116` |
| `loadBindings/saveBindings/getBinding/setBinding/clearBinding/hasBinding` | 会话↔profile/sea | `mind.js:119-171` |
| `auditBindings/readAudit/pruneOrphanBindings/liveSessionIds` | 基于 workspace.json 找/删失效绑定 | `mind.js:176-240` |
| `listSeas/createSea/deleteSea` | 列/建/删识海；deleteSea 递归删除 | `mind.js:244-288` |
| `listProfiles/readProfile/writeProfile/createProfile/deleteProfile` | 人设文件 CRUD（覆盖写） | `mind.js:291-348` |
| `loadGraph/saveGraph` | 读/写 `mind_graph.json`（原子写） | `mind.js:351-362` |
| `effectiveWeight` | 有效权重公式 | `mind.js:375-380` |
| `remember(sea,text,level,tags,source,raw)` | 写节点/建边/截断 | `mind.js:386-426` |
| `tokenize/recall(sea,query,topN,opts)` | 分词/检索（带副作用） | `mind.js:428-511` |
| `consolidate(sea,opts)` | 相似合并/淘汰/抽象 | `mind.js:513-574` |
| `stats(sea)` | 统计 | `mind.js:576-596` |
| `diaryWrite/diaryRead` | Mind 日记 | `mind.js:598-615` |
| `getState/setState/todayStr` | sea state | `mind.js:626-639` |
| `runConsolidateOnce(sea,opts)` | 巩固并写 state | `mind.js:641-648` |
| `renderInjection/renderSessionInjection` | 注入文本 | `mind.js:650-694` |
| `appendChat/findChat/readChat/chatStats/listChats/queryWords` | 原文柜 | `chatlog.js:102-235` |
| `renderLinks` | 联想提示 | `link.js` |

> 数据层函数**没有访问权限参数**；只有 `remember` 的 `source` 限制 self 不可写 core；无 entry/character/privacy 校验。

## 3. HTTP 路由（mind-sea，经 `webServer.register`）

均挂在同源 `/dsh-mind-sea/*`；`state` 等 GET 可用；多数字 POST 直接改数据。**无鉴权/无访问上下文**（本机 `127.0.0.1:3080` 实测 `/dsh-mind-sea/state` 不带凭据返回 200；根 `/` 401）。

| 路径 | 方法 | 行为 | 证据 |
|---|---|---|---|
| `/dsh-mind-sea/state` | GET | 返回 sea stats/config/runState/seas/profiles/bindings/nodes(≤200)/diary(≤20) | 382-411 |
| `/dsh-mind-sea/config` | POST | `saveConfig(patch)` | 413-424 |
| `/dsh-mind-sea/node` | POST | `op=add`(remember, 可 core/owner)/`forget`(删节点+边)/`level`(改层+重置 weight) | 426-465 |
| `/dsh-mind-sea/sessions` | GET | 读 workspace.json + 投影标题，列会话/绑定/孤儿 | 467-519 |
| `/dsh-mind-sea/seas` | GET/POST | list/create/delete | 521-534 |
| `/dsh-mind-sea/profiles` | GET/POST | list/read/create/write/delete | 536-559 |
| `/dsh-mind-sea/bindings` | GET/POST | list/set/clear/prune | 561-602 |
| `/dsh-mind-sea/roles` | GET/POST | roles 文件列表/读取/保存/合并 | 604-631 |
| `/dsh-mind-sea/apply` | POST | 把角色卡写入 profile 的 cordis.patch.yml 的 `dsh-qq-bot.reply.stylePrompt`（备份后替换） | 633-664 |
| `/dsh-mind-sea/consolidate` | GET | 直接 `runConsolidateOnce(sea)` | 666-674 |

## 4. 事件、注入与归档

| 钩子 | 行为 | 证据 |
|---|---|---|
| `ctx.systemPrompt.section` 全局 `dsh-mind-sea:recall` order 62 | `renderSessionInjection('')`：defaultProfile/defaultSea + 常驻记忆 | `index.js:228-234` |
| `ctx.on('agent/created')` | 为会话挂 scoped 同名 section（人设+识海+联想）；无绑定也走默认值 | `index.js:236-295` |
| `ctx.on('session/event')` | 仅 `hasBinding(sid)`：user message（`source.kind==='user'`）与 assistant message → `appendChat`；user 更新 `linkText` | `index.js:241-260` |
| 夜间 timer（30s） | 到 `consolidateTime` 每天一次 `runConsolidateOnce()`（**global**） | `index.js:300-318` |
| 启动 timer（8s） | 若 global `getState().lastConsolidateDate` 非今天则补跑（**global**） | `index.js:320-342` |
| 启动 timer（9s） | `auditBindings()` 写 `audit.json`（只读 workspace + 写审计） | `index.js:344-366` |

## 5. FatFish 侧与记忆/人格相关的 API

| 接口 | 位置 | 行为 | 是否与 Mind 重叠 |
|---|---|---|---|
| `rememberMind(sea,text,level,tags,source,raw)` | `watch.js:42-81` | 直接读改写 `mind/seas/<sea>/mind_graph.json`（复制实现、常量不同、14 天截断） | **是（第二写入者）** |
| `recentMind(sea,n=8)` | `index.js:524-533` | 直接读 graph 的最近 N 条文本 | 是（绕过权限/统一检索） |
| `heartDiaryWrite/Read` | `heart.js:529-552` | 写/读 `heart/diary/<sea>.jsonl` | 另一套日记 |
| `heart_diary` 工具 | `index.js:434-468` | op=write/read | 与 `mind_diary_*` 并存 |
| `getSoul/saveSoul/getPersona/savePersona/renderSoul` | `persona.js:33-90` | soul.json/persona.md 读写+注入 | 与 `profiles/global.md` 并存（order 62 双注入） |
| `persona_show/persona_save` 工具 | `index.js:219-265` 附近 | 改 soul/persona | 同上 |
| `dsh-fatfish-pet:soul` section | `index.js:636-642` | `renderSoul()` 注入 | 同上 |
| 心潮状态/日志/日记 | `heart.js` | 七维情绪/衰减/门控/日志/pulse/心潮日记 | 可作为 Emotion 复用（不属 Mind 记忆） |

## 6. 非激活/需要核对的接口

- `dsh-core-memory`（1.0.1）位于 `~/.dsh/node_modules/dsh-core-memory` 且在 `profiles/web/package.json.dependencies`，但**不在** `dsh.profile.bundles`；本次未发现其工具在本会话注册。若被启用，会引入另一套 "core memory"（README：OpenClaw-style core memory + archival notes + persona settings）——**尚待验证**其是否在其它 profile 激活，以及是否需清理/排除。
- `/dsh-mind-sea/roles`、`/apply` 相关常量（F_CARD 等）依赖 profile 文件；用于 QQ 人设文本同步。

## 7. 对照方案 §6 API 清单的缺口

现有覆盖：`remember/read(find/read)/find/recall/consolidate/diary.write/diary.read/stats`（部分）+ 写入路径。

缺：`update/archive/restore/classify/relate/unlink/graph.query/timeline/review/detectDuplicates/detectConflicts/resolveConflict/reviseBelief/share.propose/approve/reject/revoke/access.check/export/import/backup/verify/migrate/rollback`；现有 `find` 只查原文柜，不等同 `memory.find`（图检索 + 过滤）。

已有的可改名/适配：
- `mind_remember`→`memory.remember`（保留旧名兼容）
- `mind_recall`→`memory.recall`（加权限/过滤器、去掉默认读副作用或显式统计）
- `mind_find`→`memory.find`（需支持图节点+原文柜）
- `mind_read`→`memory.read`（支持 id/ref）
- `mind_diary_write/read`→`memory.diary.write/read`
- `mind_stats`→`memory.stats`
- `mind_consolidate`→`memory.consolidate`（非破坏式）

## 8. 权限现状（API 层）

- 工具：无 `characterId/entryId`，只有 sessionId→sea；`sea` 即唯一隔离边界。
- HTTP：无 auth 检查（实测 state 200）；任何能访问该端口的调用者可读 sea/节点/日记并发起 add/forget/level/config/apply/consolidate。
- 跨入口：同一 sea 可被任何绑定到它的会话读写；未绑定会话的注入默认 xiyue。
- 结论：方案要求的"访问上下文 + 存储层/统一访问层过滤"目前**完全缺失**（`需要扩展` + 部分 `需要重构`）。
