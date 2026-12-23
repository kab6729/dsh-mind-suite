# M0-memory-lifecycle

- 范围：DSH Mind 当前记忆从"产生"到"被读取/修改/删除"的全部代码路径；只读审查。
- 文件引用：`~/.dsh/node_modules/dsh-mind-sea/lib/*.js`（运行态 1.1.0 + 本地改动）。

## 1. 生命周期总览

```text
[采集]
  A. 工具调用 mind_remember  → remember(sea,...)        显式事实
  B. 工具 mind_diary_write / FatFish heart_diary        日记（两套）
  C. session/event（已绑定会话）→ appendChat            原文柜
  D. FatFish watch.js rememberMind(...)                 观影经历直接写图
  E. FatFish recentMind(...)                            只读图（非采集）
        │
        ▼
[存储] mind/seas/<sea>/mind_graph.json （nodes / edges）
        mind/seas/<sea>/diary/riji.jsonl（追加）
        mind/seas/<sea>/chat/<sid>/<day>.jsonl（追加）
        mind/seas/<sea>/state.json（最后巩固时间）
        │
        ▼
[检索/注入]
  renderSessionInjection(sid) → 人设 + core + top important（+ 联想提示）
  mind_recall → recall() 关键词 + 2 跳图扩散（写入 hits/weight/updated）
  mind_find/mind_read → chatlog.findChat/readChat（不改数据）
        │
        ▼
[巩固/修改/删除]
  mind_consolidate / 夜间定时 / 启动补跑 → consolidate()
     - 合并相似非 core 节点（删被合并节点）
     - 淘汰 effectiveWeight<0.06 的非 core 节点
     - 清理悬空边
     - 可选按 tag 生成"抽象"新节点
  HTTP /node：add / forget（删除节点+相关边）/ level（改层级）
  HTTP /seas：create / delete（deleteSea 直接 rm -rf）
```

## 2. 采集路径

### 2.1 `mind_remember`（工具）
- 入口 `index.js:42-64`；`ctxOf(exec)` 由 `exec.agent.id` 查 `bindings` 取 sea（`index.js:20-24`）。
- 参数：`text`(≤200)、`level`(normal|important)、`tags`(≤8)、`source`(owner|self|group|web)。
- `remember()`（`mind.js:386-426`）：
  - 文本 trim；空拒绝；>200 字拒绝（**不截断，直接报错**）。
  - level 白名单，否则 normal；`source==='self' && level==='core'` 拒绝。
  - self 每日数量上限 `dailySelfMax`（当前 config=8），按 `created` 当日统计。
  - 生成 `id = 'n'+Date.now().toString(36)+'_'+随机4`；`weight=baseWeight(level)`；`hits=0`；`raw` 截 80 字。
  - 与所有已有节点比较 tags：有共享 tag 就 push 一条边 `[new, other, 0.6, shared[0]]`（**每节点最多给每个其它节点一条边；只取第一个共享 tag**）。
  - 若 `nodes.length > 5000`：按 `effectiveWeight` 降序排序，仅保留前 5000 个节点（**被剔除节点的边不在此函数清理，悬空至后续 consolidate**）。
  - `saveGraph` 原子写整份 JSON。
- 返回 `{ok,node,sea}`。

### 2.2 日记（两套）
- Mind：`mind_diary_write` → `diaryWrite()`（`mind.js:598-608`）：内容 ≤300；时间 `YYYY-MM-DD HH:mm`（本地）；追加 `{时间,心情,内容}` 到 `mind/seas/<sea>/diary/riji.jsonl`。无每日上限/去重。
- FatFish：`heart_diary write` → `heartDiaryWrite()`（`heart.js:529-542`）：追加 `{t,kind,mood,label,dominant,text}` 到 `heart/diary/<sea>.jsonl`；与 Mind 日记互不相通。
- FatFish 有每日提示/兜底自动写模板（`index.js` 762-864 附近），**写的是心潮日记**，不是 Mind 日记。

### 2.3 原文柜（session/event）
- `index.js:241-260`：仅 `hasBinding(sid)` 为真的会话；`getBinding(sid).sea` 决定写入的 sea。
- `user/message`：要求 `event.data.source.kind === 'user'`（过滤系统注入），取文本块；`appendChat(sea,sid,{seq:event.seq,side:'u',...})`；同时 `linkText.set(sid, renderLinks(sea,text))`。
- `assistant/message`：取 `event.data.message.content` 文本块；`appendChat(...,side:'a')`。
- `appendChat`（`chatlog.js:102-125`）：seq 必须为数字且 **大于该会话已见最大序号** 才写（重复/历史重放幂等）；按事件本地日期写入 `chat/<sid>/<YYYY-MM-DD>.jsonl`；单条文本超 `MAX_TEXT=4000` 截断加 `…`；行 `{时间,侧,序号,内容}`。只增不改；无全文索引，查询靠逐文件扫描。
- 未绑定会话**不归档**（`index.js:244`）。

### 2.4 FatFish 直接写图（watch）
- `watch.js:42-81 rememberMind()`：复制了 Mind `remember` 的大部分逻辑（id、level、dailySelfMax、tags、weight、raw、共享 tag 建边、>5000 截断），但**自己的阈值常量**：`LIMITS={maxNodes:5000,dailySelfMax:8,edgeWeight:0.6}`，截断用的衰减是 14 天固定（与 Mind `halfLife` 不同）；直接 `fs.writeFileSync`/rename 写 `mind/seas/<sea>/mind_graph.json`。
- 调用：`index.js:182-191` 观影报告生成 `digest` 后 `rememberMind(sea,digest,'normal',['观影',...],'self','bili_watch')`。
- 结果：FatFish 是 Mind 图数据的**第二个写入者**，且无锁、与 Mind 的常量/算法可能漂移。

## 3. 注入与检索

### 3.1 注入（每步 system prompt）
- 全局 section：`ctx.systemPrompt.section({name:'dsh-mind-sea:recall',order:62,text:renderSessionInjection('')})`（`index.js:228-234`）。
- 绑定会话在 `agent/created` 挂 scoped 同名 section 覆盖（`index.js:236-295`）：`renderSessionInjection(sid)` + `linkText.get(sid)`。
- `renderSessionInjection`（`mind.js:676-694`）：
  - 无绑定/空 sid → `defaultProfile=global`、`defaultSea=xiyue`。
  - `injectPersona=true` 时拼 profile 文本。
  - `renderInjection(sea)`：取全部 core + 按有效权重排序的 important 补满 `injectionLimit`（当前 config=16），输出 `- text`；附固定提示（先 mind_find/recall 再答）。
  - **只注入文本，不带 id/source/tags/时间**。
- 联想提示：`linkText` 每会话缓存；`renderLinks` 扫最近 30 天原文柜（`link.js`）。

### 3.2 `mind_recall` / `recall()`（`mind.js:444-511`）
- 输入 query → `tokenize()`：英语/数字 2+ 字词；中文连续段切成 2 字 bigram；过滤停用字/词。
- 命中文档：`text + tags + raw` 小写包含 token。
- 相关度：`rel = 有效命中数 / min(tokens,4)`；再沿无向边做 2 跳扩散，新节点初始 `rel = cand*0.5`，cand=上一跳 rel × 边权。
- 最终分：`rel * (0.5 + min(effectiveWeight,12)/24)`；低于 `recallThreshold`（0.25 或 opts.threshold）丢弃；取 topN（默认 config=5）。
- **副作用**：除 `opts.dryRun` 外，对 top 结果 `hits+=1`、`weight+=0.08`、`updated=now` 并 `saveGraph`（读一次就加重！）。
- 工具 `mind_recall` 输出 `[level] text #tags`，无 id/来源/时间。
- `mind_find`/`mind_read`：原文柜按字面词/日期翻页（`findChat`），返回 ref、time、side、text；`readChat` 读前后各 span 句；均不改数据。`findChat` 逐日文件全文扫描。

### 3.3 统计
- `mind_stats` → `stats()`：节点/边/层/最老最新/日记天数/有效权重 top 5（文本前 40 字）。

## 4. 巩固与修改

### 4.1 自动触发
- 夜间 timer：每 30 s 检查本地 HH:mm 是否等于 `consolidateTime`（当前 23:50），每天只跑一次；调用 `runConsolidateOnce()`（**无参数 → global 域**）。`index.js:300-318`。
- 启动补跑：启动 8 s 后若 `getState()`（**无参数 → global**）的 `lastConsolidateDate` ≠ 今天则 `runConsolidateOnce()`（**global**）。`index.js:320-342`。
- 手动 `mind_consolidate`：对 `ctxOf(exec).sea` 调 `consolidate`（本次参数可指定 abstract）。`index.js:205-221`。
- HTTP `GET /dsh-mind-sea/consolidate?sea=` 调 `runConsolidateOnce(sea)`（无鉴权）。`index.js:666-674`。
- `consolidate()`（`mind.js:513-574`）：
  - 逐节点：core 永远保留；非 core 与已保留的同层节点做 `tokenize` 的 Jaccard 式相似度（inter/min），≥0.78 判重；若重复：权重高者文本覆盖、hits 相加、**丢弃当前节点**，其来源/标签/raw 不保留合并；`merged++`。
  - 非 core 且 `effectiveWeight < 0.06`：**直接淘汰**（不归档）。
  - 清理 edges：只保留两端都还存在的边（**被合并节点的边丢失**）。
  - 可选 `abstract`：按 tag 分组，≥3 条的组生成一条 `important` 文本（前 5 条文本拼接，≤200 字），tag 加 `抽象:<tag>`，source=self，raw='夜间巩固自动抽象'；**不记录源节点 ID**；再次巩固会跳过已有 "抽象:" 标记的。
  - 写回整图。
- `runConsolidateOnce()` 更新 `seas/<sea>/state.json` 的 `lastConsolidateDate/At`（`mind.js:641-648`）。

### 4.2 手动修改/删除路径
- HTTP `/dsh-mind-sea/node`（POST）：`op=add` 调 remember（默认 level 可传 core、source owner，无权限校验）；`op=forget` **直接 filter 删除节点及相连边**（无归档/审计）；`op=level` 改 level 并重置 weight（无版本/原因）。`index.js:426-465`。
- HTTP `/dsh-mind-sea/seas`：create/delete；`deleteSea()` 直接 `rmSync(seaDir,{recursive})` 并删除/清空 bindings（`mind.js:273-288`），无备份。
- HTTP `/config`：saveConfig 只接受白名单键。`/profiles`、`/bindings`、`/roles`、`/apply` 同样可写（`index.js:536-664`）。
- 无修改正文的接口（只能 forget 再 add）；无编辑/修正/版本/恢复。

## 5. 压缩/摘要与原文的关系

- 现状**没有真正的"摘要"层**：`consolidate({abstract:true})` 生成的是新 important 节点（文本由前 5 条拼接并截 200 字），tag 带 `抽象:<tag>`；**不保存源节点 ID**，不是结构化摘要；它不删除源节点（但同次巩固的合并/淘汰可能先删掉一部分）。
- 原文柜（chat）与 Mind 日记是独立追加文件，不参与巩固；`renderInjection` 不注入日记/原文柜，只注入图节点。
- 因此"摘要→原文"的追溯链目前**不存在**（抽象节点只带文字，无 source ids）。新方案要求摘要必须回链源记录，属于**需要扩展**。

## 6. 备份/导出/恢复现状

- 现成工具只有 HTTP `/roles` 的导入导出（人设卡）与手工文件复制；**没有** `memory.export/import/backup/verify/migrate/rollback` API。
- 本次已另行完成（只读）：
  - 配置快照 `backup/xiyue/`（不含正文）
  - 完整数据备份 `backup/t0-b-20261223-2325/`（44 文件 / 706,227 字节；含记忆正文/日记/原文柜/心潮/roles/fatfish-pet；校验 48/48）
- 恢复步骤在备份 `README.md`；未执行恢复。

## 7. 生命周期断点（对照新方案）

| 新方案要求 | 当前状态 | 结论 |
|---|---|---|
| 采集来源/方式可追溯 | 节点有 `source`(owner/self/group/web) 与 `raw`；但无 `sourceType`、无会话/入口来源 | 扩展 |
| 多类型/多维标签 | 只有 `level` + `tags`；可选类型无 schema | 扩展 |
| 关联类型/方向/来源 | 边 `[from,to,weight,tag]` 只有无向+权重+单个 tag；无来源/时间/状态 | 扩展/重构 |
| 编辑/修正/版本/撤销 | 无；只能删除+重建 | 需要新增 |
| 归档而非删除 | consolidate 淘汰/合并会删除；无归档 | **重构** |
| 冲突处理 | 无；合并时高权重文本覆盖低权重 | 需要新增 |
| 入口私有/共享/系统域 | 无；仅 sea 级分区；默认回落 xiyue；HTTP 无权限 | 需要新增（核心） |
| 共享审批/撤回 | 无 | 需要新增 |
| 可恢复备份 | 本次手工备份有；产品内无 API | 扩展 |
| 摘要回链原文 | 无 | 需要新增 |
| 检索：语义/时间/类型/人物/权限 | 关键词+2 跳图；时间仅全文柜；无权限过滤 | 扩展 |
| 读操作无副作用 | recall 会写 weight/hits/updated | 需要重构/决策 |
