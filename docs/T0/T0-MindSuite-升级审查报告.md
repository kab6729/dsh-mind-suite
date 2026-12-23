# T0 审查报告：以 DSH Mind 为根基的 Mind Suite 升级（0.3.0 宿主适配版）

- 日期：2026-12-23（Asia/Shanghai）
- 阶段：**仅 T0**：只读审查、数据盘点、独立配置备份导出。未修改源码/配置/原始数据，未迁移，未进入 T1。
- Android 基线：**DSH Android 0.3.0（versionCode 26，tag v0.3.0 / commit c5cd3cc）**；0.5.2 作为后续可选，不要求先恢复其资产。
- 依据：用户提供的 M1 修订方案（DSH Mind 为根基、xiyue 配置独立导出、记忆完整性优先）。

---

## 0. 结论摘要

1. **DSH Mind 是唯一记忆系统**：运行态 `$DSH_HOME/node_modules/dsh-mind-sea`（1.1.0 + 本地改动）。数据面是文件型：`$DSH_HOME/mind/` 下 `config.json`、`bindings.json`、`profiles/*.md`、`seas/<sea>/{mind_graph.json,state.json,diary/riji.jsonl,chat/...}`。没有数据库。
2. **xiyue 没有独立配置文件**：DSH Mind 中是 `seas/xiyue/`（数据+state），有效配置来自全局 `mind/config.json`（`defaultSea=xiyue`、`defaultProfile=global`）+ `bindings.json`（一个会话绑定到 `xiyue/global`）+ 代码常量（记忆权重/半衰期） + 关联的 FatFish 心潮配置。**已按“有效配置快照”导出**到 `backup/xiyue/`，未复制记忆正文/日记/聊天正文。详见 §4。
3. **xiyue 数据现状**：57 个节点、99 条边（权重合计 59.4）、14 条日记、4 个原文柜文件（44 行）、总 57,439 字节。分层 core 14 / important 36 / normal 7；source owner 33 / self 24。`global` 域另有 1 节点。详见 §3 与 `backup/xiyue/inventory.json`。
4. **人格存在两处同时注入**（Mind `profiles/global.md` + FatFish `soul.json/persona.md`）：仍待 P5 决定；本 T0 不裁决。
5. **0.3.0 宿主**：悬浮球=原生 `FloatingBubble` + `BubbleCommandBridge`；`dsh-android-bubble`（命令）与 `dsh-android-pet`（状态快照）走文件信箱；**没有 Android→DSH 的事件通路**，state 是无 ACK 的单向至多一次。保持 0.3.0 基线，后续再从 0.5.2 回移命令串行化修复。详见 §6。
6. **FatFish 可复用**：`heart.js`（七维情绪/衰减/门控/日志）、`persona.js`（7 字段灵魂卡）、`pet.js` / `client.js`（桌宠行为表现）、`qqstyle.js`、`watch.js`、`bilibili.js`、`autoreply.js` 等（§7）；复用时需避免第二套人格/情绪权威。
7. **记忆升级的风险点**：无 schema 版本、无迁移脚本、无锁的多写者、同名字段多源（weight 存于节点且由代码派生）、日记/原文柜为追加日志无索引、情绪与记忆共用 sea 名但配置分属两处。建议与映射方案见 §8、§9，均**待人工确认**。

---

## 1. 范围、方法与基线

- 只读审查对象：
  - DSH Mind：`$DSH_HOME/node_modules/dsh-mind-sea`（1.1.0 + 本地改动；数据 `$DSH_HOME/mind/`）
  - FatFish：`$DSH_HOME/node_modules/dsh-fatfish-pet`（1.2.0 + 本地改动；数据 `$DSH_HOME/heart/`、`$DSH_HOME/fatfish-pet/`）
  - DSH Android 0.3.0：安装包 `com.dsh.android` 0.3.0（26）；宿主源码 tag v0.3.0 `c5cd3cc`（见 `t0-audit/dshapp-v030/`；工作区 0.5.2 源码在 `files/termux/tmp/DSHAPP`）
  - MerZlin Android 参考工程：`t0-audit/repos/dsh-pet-indesktop-full`（HEAD `34d810b`）
- 方法：文件读取 + JSON/JSONL 统计 + SHA-256；未调用会写入的 `mind_*` / `heart_shift` 等工具。
- 历史产物（仍有效，供交叉引用）：
  - `t0-audit/T0-源码审查报告.md`
  - `t0-audit/T0-补充审查报告.md`
  - `t0-audit/T0-Android版本差异审查.md`
  - `t0-audit/T0-未完成事项清单.md`

---

## 2. DSH Mind 当前架构报告

### 2.1 模块与入口（运行态 1.1.0 + 本地改动）

| 文件 | 职责 |
|---|---|
| `lib/index.js` | Cordis 插件入口：装 8 个工具 + system prompt 注入 + HTTP 路由（`/dsh-mind-sea/*`） |
| `lib/mind.js` | 数据层：config/bindings/sea/记忆图/日记/权重与召回/巩固；`MIND_DIR` 等路径常量 |
| `lib/chatlog.js` | L3 原文柜：按 sea + sessionId + 日期追加 JSONL；`findChat/readChat/chatStats`；只增不改 |
| `lib/link.js` | 联想提示（本地新增） |
| `lib/client.js` | 浏览器半侧 UI |

工具面（`lib/index.js` 注册）：`mind_remember`、`mind_recall`、`mind_find`、`mind_read`、`mind_diary_write`、`mind_diary_read`、`mind_stats`、`mind_consolidate`。

### 2.2 存储布局

`$DSH_HOME/mind/`：
- `config.json`：`injectionLimit`(16)、`recallTopN`(5)、`recallThreshold`(0.25)、`dailySelfMax`(8)、`autoDiaryHint`、`consolidateEnabled`、`consolidateTime`(23:50)、`abstractOnConsolidate`、`injectPersona`(true)、`defaultSea`(xiyue)、`defaultProfile`(global)
- `bindings.json`：`{"<sessionId>":{"profile","sea"}}`；当前仅 1 条：`qqbot-private-3756999899 → {profile: global, sea: xiyue}`
- `profiles/global.md`：5115 字节人设（与 `roles/小鲸鱼.md` 相同）；即 Mind 注入的人格文本
- `seas/<sea>/`：
  - `mind_graph.json`：`{version, nodes:[...], edges:[...]}`
  - `state.json`：`{lastConsolidateDate, lastConsolidateAt}`
  - `diary/riji.jsonl`：每行 `{时间, 心情, 内容}`
  - `chat/<sessionId>/<YYYY-MM-DD>.jsonl`：每行 `{时间, 侧, 序号, 内容}`（`侧` = u/a 等）

当前识海：`global`（1 节点、0 边）、`xiyue`（见 §3）。

### 2.3 记忆模型与算法（`lib/mind.js`）

- 节点字段：`id, text, level, tags, source, created, updated, weight, hits, raw`
  - `level`：`core | important | normal`
  - `source`：`owner | self`
  - `created/updated`：Unix 秒；`weight`：基准权重（core 10 / important 3 / normal 1）；`hits`：命中计数；`raw`：原文引用
- 边：数组 `[from_id, to_id, weight, 标签]`（当前全部 weight=0.6）
- 有效期权重（`mind.js:364-380`）：`weight * (source==owner?1.8:1) * exp(-days / halfLife(level))`；半衰期 core 3650 天、important 30 天、normal 7 天；默认 `weight` 取 `baseWeight(level)`。
- 常量（`LIMITS`，`mind.js:30-39`）：maxNodes 5000、dailySelfMax 8、recallTopN 5、recallMaxChars 400、recallThreshold 0.25、edgeWeight 0.6、consolidateSimilar 0.78、evictWeight 0.06。
- 召回：关键词切分 + 阈值 + 图扩散（详见 `recall`）。
- 巩固：`consolidate` 做相似合并/淘汰/权重提升；可 `abstract` 生成重要节点；每日一次（`consolidateTime`）。
- 注入：`ctx.systemPrompt.section({name:'dsh-mind-sea:recall', order:62})` 返回 `renderSessionInjection(sid)`：绑定的 profile 人设 + 该 sea 的常驻记忆（core + 按有效期权重排序的 important）+ 召回提示。未绑定会话回落到 `defaultProfile=global / defaultSea=xiyue`。绑定在 `agent/created` 挂 scoped 同名 section 覆盖。
- 持久化：`atomicWrite`（临时文件 + rename），**无锁**；整份 `mind_graph.json` 读-改-写，多个写入者并发会互相覆盖。

### 2.4 原文柜（L3，`chatlog.js`）

- 只归档**显式绑定过的会话**，按 sea/sessionId/日期追加 JSONL；每条带会话内单调序号，重启重放幂等（只写比已见序号大的）；`findChat/readChat` 提供原文搜索/上下文；`chatStats` 统计。
- 当前 xiyue 下 2 个会话目录、4 个按天文件、44 行。

### 2.5 配置的“无独立文件”事实

在 Mind 侧没有任何 `seas/xiyue/config.json`；`seas/xiyue/state.json` 只有 `lastConsolidateDate/At`。因此“xiyue 识海配置”只能以**有效配置组合**来表达。已按此导出（§4）。

---

## 3. 现有记忆数据清单

完整逐文件清单（含 SHA-256）在 `backup/xiyue/inventory.json`。摘要：

| 项 | xiyue | global |
|---|---|---|
| 节点 | 57 | 1 |
| 边 | 99（权重和 59.4；min=max=0.6） | 0 |
| 节点层级 | core 14 / important 36 / normal 7 | important 1 |
| 节点 source | owner 33 / self 24 | self 1 |
| 标签（去重） | 76 | — |
| 日记 | 14 条（2026-11-06 00:40 → 2026-12-09 01:56） | 无 |
| 原文柜 | 4 文件 / 44 行 / 2 个会话目录 | 无 |
| 文件总计 | 7 个文件、57,439 字节 | 2 个文件 |

xiyue 文件清单（大小）：
- `mind_graph.json` 40,799；`state.json` 92
- `diary/riji.jsonl` 5,813
- `chat/qqbot-private-3756999899/2026-12-02.jsonl` 699
- `chat/qqbot-private-3756999899/2026-12-03.jsonl` 5,688
- `chat/qqbot-private-3756999899/2026-12-09.jsonl` 1,521
- `chat/qqbot-private-3756999899-ra6f427/2026-12-02.jsonl` 2,827

关联依赖（FatFish 心潮，非 Mind 识海数据）：`heart/seas/xiyue` 3 个文件 / 244,575 字节（state 14,436、log 229,321、pulse 818）。清单中只记录哈希，不复制正文。

`inventory.json` 里还保存了 57 个节点 ID（`node_ids`），用于后续迁移对账；不含节点正文。

---

## 4. xiyue 识海配置独立导出（已完成）

导出目录：`工作/backup/xiyue/`（完整路径 `/data/user/0/com.dsh.android/files/termux/home/Documents/deepseek-harness/工作/backup/xiyue/`）。

| 文件 | 内容 |
|---|---|
| `export.json` | 导出类型/时间、识海标识、有效配置、绑定、state、代码常量、依赖（人设文件哈希、心潮配置）、导出时的源文件哈希清单、排除项、恢复提示 |
| `inventory.json` | 全部 xiyue 文件条目（路径/大小/SHA-256/行数）、计数、节点 ID、心潮 xiyue 文件清单、所有识海列表 |
| `mind.constants.json` | `lib/mind.js` 的 LIMITS/CONFIG_DEFAULTS/baseWeight/halfLife/effectiveWeight 公式与源文件哈希 |
| `snapshots/mind.config.json` | 全局 Mind 配置原样副本 |
| `snapshots/mind.bindings.json` | 会话绑定原样副本 |
| `snapshots/xiyue.state.json` | xiyue state 原样副本 |
| `snapshots/heart.config.redacted.json` | 心潮配置依赖；凭据字段脱敏 |
| `checksums.sha256` | 包内所有文件 SHA-256 |
| `README.md` | 范围说明、完整数据未包含声明、校验/恢复步骤 |
| `校验报告.md` | 校验结论与已知限制 |

校验结果（`校验结果.json`）：
- 导出时间 2026-12-23T23:14:43+08:00；校验时间 23:15:01+08:00。
- `checksums.sha256` 共 8 条，**8/8 通过**；7 个 JSON 全部解析成功。
- 导出时→校验时，8 个源文件（config/bindings/xiyue state/mind_graph/diary/global.md/heart config/heart xiyue state）SHA-256 **全部一致**（本次只读未触发写入）。
- 未包含：记忆正文、日记正文、原文柜正文、心潮状态/日志正文、模型密钥、人设正文。
- **完整的记忆数据备份未在本包内**，属于独立备份事项，未执行（见未完成清单）。

---

## 5. 记忆系统升级建议（仅建议，不实施）

1. **先冻结基线，再谈迁移**：为 `mind_graph.json`、`diary/riji.jsonl`、`chat/**`、`bindings.json`、`config.json` 建立完整备份与 manifest（与本次配置导出分开）。本次配置导出只覆盖配置。
2. **加 schema 版本与迁移记录**：给记忆文件加 `schema_version`；每条迁移写 ledger（源文件哈希、记录数、ID 映射、时间、结果），失败可回滚。
3. **配置分层**：未来把“全局默认配置 / 每个 sea 的覆盖配置 / 运行态 state”分开存，`xiyue` 这类 sea 应有自己的 `config.json`（或 manifest），避免再出现“无独立配置”的歧义。
4. **统一写入者**：记忆与情绪不应由多个入口直接写同一文件。T3 之后以 Mind 的唯一服务写；并发用进程内队列/锁 + 版本号，避免目前无锁读改写。
5. **保留原始事实**：新结构应保留 `raw` 原文、`source`、`created/updated`、`weight/hits`；分类变化不影响旧字段可读性；无法分类的进入 `pending`，不丢。
6. **ID 不变与映射表**：旧 ID 直接沿用；确需重编号时保留 `old_id→new_id` 映射与原始 JSON 归档。
7. **验证不只是计数**：迁移验收要对比内容哈希/文本、tags、关联边、时间戳、source/weight；并做召回抽样与回滚演练。
8. **情绪与记忆共 sea 名的边界**：`heart/seas/xiyue` 与 `mind/seas/xiyue` 共享名字但与 bindings 绑定；升级时不要把两套 state 混写进同一个文件。Emotion 仍由 Mind 统一管理后，再决定是否保留 heart 目录结构。
9. **Token 优化**：本机已做召回/注入限流；后续多模块共享一次判断结果、分层注入（I0/I1/I2），避免每模块各自调模型（见方案 §12）。

---

## 6. 0.3.0 宿主适配参考（摘要）

（详细证据见 `T0-补充审查报告.md` 与 `T0-Android版本差异审查.md`）

- 运行态：`com.dsh.android` 0.3.0（versionCode 26，minSdk 26，targetSdk 28，2026-11-05 更新）。
- 宿主机制：`BubbleCommandBridge`（原生 object，250 ms 轮询）读 `bubble-cmd.json`、`bubble-state.json`，写 `bubble-result.json`；`dsh-android-bubble` 工具（4 s 等待/60 ms 轮询，无重试）与 `dsh-android-pet`（订阅 `session/event`，120 ms 节流，读后删）分别是两个 Node 插件。
- 现状可靠性：cmd/result 有 ID 配对，但并发会互相覆盖（0.5.2 已加 `commandGates` 串行化）；state 单向、无 ACK、无 ID、覆盖式（会丢）；**无 Android→DSH 的点击/拖动事件通路**。
- 结论：0.3.0 作为当前基线保留原信箱，后续（T3/T4）新增双向事件队列并回移命令串行化修复；**本阶段不改代码**。
- 0.5.2：模块化（`:feature:bubble`）、命令串行化、测试夹具；但其 4 项构建资产（engine、bootstrap、webview-compat、preset-skills）不在仓库，当前不要求恢复（按修订方案）。

---

## 7. FatFish 代码复用清单

（运行态 1.2.0 + 本地改动；路径 `$DSH_HOME/node_modules/dsh-fatfish-pet/lib/`）

| 文件 | 可复用能力 | 接入 Mind 时的注意 |
|---|---|---|
| `heart.js` | 七维情绪、mood、半衰期衰减（`decayed`，惰性）、置信度门控、`autoMoodByTime` 随机分支、`sootheAfterChat`、日志/pulse、主动欲/开口闸门 | 保留现有公式与行为；作为 Emotion 实现的基准；无锁读改写需在 Mind 中串行化 |
| `persona.js` | 7 字段灵魂卡 + persona.md 的 `renderSoul()` 注入（order 62） | 与 Mind `profiles/global.md` 同时注入 → 只能保留一个生效 Provider（P5） |
| `pet.js` / `client.js` | 桌宠前端悬浮球、漫游/拖拽/点按、动画包、状态展示、气泡 | 作为行为/表现参考；M1 不重写；原生桌宠接入另按 §6 |
| `qqstyle.js` | QQ 实时人设（灵魂卡 + 心潮） | 外围入口，统一心智后再接 |
| `watch.js` | 观影字幕/截图/视觉模型/经历写识海 | 外围能力，不改记忆层 |
| `bilibili.js` | B站只读/社交工具 | 外围能力；写开关默认关 |
| `autoreply.js` | B站私信自动回复 | 外围能力 |
| `assets/dafeiyu/*` | 116 个 webm 与 pet.json 动作表 | 与 dsh-pet/Android 素材有 1 个内容不一致（见资源报告）；许可待核 |

复用原则：情绪算法以 `heart.js` 为准（不新发明衰减公式）；人格只保留一个生效来源；记忆仍由 DSH Mind 管理，不另建平行库。

---

## 8. 新旧记忆结构映射方案（草稿，待确认）

**约束**：旧数据不删；旧 ID 保留；无法归类进 `pending`；所有映射写 ledger；本方案未实施。

| 旧结构 | 新结构（建议） | 映射规则 |
|---|---|---|
| `nodes[].id` | `records[].id` | 原样沿用；新增 `record_type=memory`；另存 `legacy_id` 冗余列 |
| `nodes[].text` | `records[].content.text` | 原样；不重写、不摘要 |
| `nodes[].level` | `records[].kind` + `records[].importance` | core→kind=identity/principle（人工确认）+importance 1.0；important→0.7；normal→0.4；原 level 存 `legacy_level`；类别无法判断→`pending` 保留原 level |
| `nodes[].tags[]` | `records[].tags[]` | 原样；`?` 保留为 `unclassified` 标记，不丢 |
| `nodes[].source` | `records[].source.type` | owner→owner，self→self；原值存 `legacy_source` |
| `nodes[].created/updated` | `records[].created_at/updated_at` | 原值（Unix 秒）原样；不改时区 |
| `nodes[].weight` | `records[].weight` | 原值；另注 `is_default_weight`（是否等于 baseWeight） |
| `nodes[].hits` | `records[].stats.hits` | 原值 |
| `nodes[].raw` | `records[].provenance.raw` | 原样字符串/引用 |
| `edges[] [from,to,weight,tag]` | `relations[] {from,to,type,weight,created,legacy}` | 原值；`created` 缺失→null（不编造）；tag→type；保留原四元组归档 |
| `diary/*.jsonl` 行 `{时间,心情,内容}` | `records` 中 `record_type=diary` 或独立 `diary` 表 | `时间`→occurred_at（原字符串保留）、`心情`→mood_label、`内容`→content.text；不合并进事实节点 |
| `chat/**` 行 `{时间,侧,序号,内容}` | `raw_archive` 表 | 原样保存；仅加 `speaker=侧`、`seq=序号`、`session_id`、`date`；不作为事实节点 |
| `state.json` | `sea_state` | 原样保留 |
| 配置 | `config` / `sea_config` | 全局配置与 sea 覆盖分开；本次只导出不改 |

验收（必须）：逐条内容哈希对比 + 关联对账 + 来源/时间/权重字段对比 + 旧文件可读 + 回滚可用。仅数量相等不判通过。

---

## 9. 风险与待确认事项

### 风险
1. **人格双注入**：Mind `profiles/global.md`（完整卡）与 FatFish `soul.json`（短卡）都以 order 62 注入；两处代码注释都自称“唯一源”。P5 未定前不可擅自删。
2. **无 character_id**：角色身份只有 `sea=xiyue` / `profile=global` 两个字符串；跨入口统一身份需在 T1 契约中定义。
3. **无 per-sea 配置**：本次只能导出“有效配置组合”；升级需设计 per-sea 配置结构（T1），避免“导出文件无法直接复原配置”。
4. **多写者无锁**：`mind.js`/`heart.js` 都是整文件读改写；并发/多入口会丢更新。
5. **情绪随机性**：`autoMoodByTime` 的 35% “钻牛角尖”分支影响测试复现；升级需固定随机源或记录。
6. **关联数据**：`xiyue` 与 `global` 两个 sea、心潮/记忆共用名字但目录独立；迁移要防止混写。
7. **完整记忆备份尚未做**：本次只导出配置；升级前必须另做全量备份（含 `mind_graph.json`、日记、原文柜、心潮 state/log）。
8. **0.3.0 通信局限**：无双向事件队列；未来事件不可重复写记忆/情绪（幂等）。
9. **0.5.2 路线**：其 4 项构建资产不在仓库；作为后续可选，不阻塞本阶段。
10. **凭据**：`heart/config.json` 含 biliSessdata/biliCsrf/visionApiKey（已脱敏导出）；不要把该文件原文放进任何报告。

### 必须交用户确认（按方案的 8 项）
1. 新记忆分类和数据结构。
2. 旧记忆到新结构的映射方式。
3. Persona 的最终数据源（`roles` / `profiles/global.md` / `soul.json`）。
4. 情绪到表现状态的映射。
5. 双向通信协议。
6. 动画素材最终选用方案。
7. 0.3.0 的具体代码改动范围。
8. 是否在后续保留 0.5.2 升级路线。

---

## 10. 本次产物

- `backup/xiyue/`（配置导出 + 校验，详见 §4）
- 本报告 `t0-audit/T0-MindSuite-升级审查报告.md`
- 沿用：`t0-audit/T0-源码审查报告.md`、`T0-补充审查报告.md`、`T0-Android版本差异审查.md`、`T0-未完成事项清单.md`
- 未修改：`$DSH_HOME` 下任何原始文件、插件代码、GitHub 仓库、DSHAPP 源码。
