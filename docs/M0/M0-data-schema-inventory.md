# M0-data-schema-inventory

- 日期：2026-12-23；只读快照；数据目录 `~/.dsh`（= `$DSH_HOME`）。
- 本次**未改数据**。完整备份：`工作/backup/t0-b-20261223-2325/`（校验 48/48）；配置导出：`工作/backup/xiyue/`。

## 1. 当前识海与数据量

| 位置 | 节点 | 边 | 层分布 | 来源分布 | 日记行 | 原文柜 | 备注 |
|---|---|---|---|---|---|---|---|
| `mind/seas/xiyue/` | 57 | 99 | core 14 / important 36 / normal 7 | owner 33 / self 24 | 14（`diary/riji.jsonl`） | 2 会话目录、4 文件、44 行 | 当前绑定的主域 |
| `mind/seas/global/` | 1 | 0 | important 1 | self 1 | 0 | 0 | 代码默认 global；1 节点 |
| `mind/mind_graph.json`（根级遗留） | 35 | 68 | core 6 / important 14 / normal 15 | owner 35 | 根 `mind/diary/riji.jsonl` 5 行 | 无 chat 根目录 | **当前代码不读取**（`seaDir('global')`=`seas/global`）；迁移前需确认用途 |
| `heart/seas/xiyue/` | — | — | — | — | `heart/diary/xiyue.jsonl` 13 行 | — | log 440 行、pulse 4 行、state 14,469 字节 |
| `heart/seas/global/` | — | — | — | — | `heart/diary/global.jsonl` 2 行 | — | log 591 行、pulse 30 行、state 19,400 字节（活数据） |

- `xiyue` 文件：`mind_graph.json` 40,799 B；`state.json` 92 B；`diary/riji.jsonl` 5,813 B；chat 4 文件 699/5,688/1,521/2,827 B；合计 57,439 B。
- 边全部为 4 元组，权重当前全为 0.6；节点字段完整（57/57 含全部 10 个字段）。
- 节点 ID 清单、逐文件 SHA-256：`backup/xiyue/inventory.json`。
- 根级遗留与 `global` 域数据均已包含在 T0-B 备份。

## 2. 结构清单（实际格式）

### 2.1 `seas/<sea>/mind_graph.json`

```jsonc
{
  "version": 1,
  "nodes": [
    {
      "id": "n<base36-time>_<4随机>",   // makeId(): mind.js:382
      "text": "string ≤200",              // remember 拒绝 >200；FatFish rememberMind 截 200
      "level": "core|important|normal",
      "tags": ["string", "..."],          // ≤8，过滤 falsy
      "source": "owner|self|group|web",   // 见 mind.js:413
      "created": 0,                        // Unix 秒（float）
      "updated": 0,                        // Unix 秒；recall 会刷新
      "weight": 0,                         // 基数：core 10/important 3/normal 1
      "hits": 0,                           // recall 命中次数
      "raw": "string ≤80"                  // 记忆的原文线索（截断80字），可为 ""
    }
  ],
  "edges": [
    ["<node id>", "<node id>", 0.6, "共享 tag 名"]   // 无向；数组 4 元组
  ]
}
```

- 边由 `remember()` 在写入时按 `tags` 交集自动创建（`mind.js:418-423`），每条 `shared[0]` 为标签；无类型/来源/时间/方向/状态。
- 读取侧 `loadGraph()` 对损坏/缺字段容错：非数组 nodes → 空图；缺 edges → `[]`（`mind.js:351-357`）。

### 2.2 节点权重/衰减

- `baseWeight(level)`：core 10，important 3，normal 1（`mind.js:364-368`）。
- `halfLife(level)`：core 3650 天，important 30 天，normal 7 天（`mind.js:369-373`）。
- `effectiveWeight(node, now)` = `(weight ?? baseWeight(level)) * (source==='owner'?1.8:1) * exp(-days/halfLife)`，`days` 自 `updated || created`（`mind.js:375-380`）。
- 常量 `LIMITS`：`maxNodes 5000, dailySelfMax 8, recallTopN 5, recallMaxChars 400, recallThreshold 0.25, edgeWeight 0.6, consolidateSimilar 0.78, evictWeight 0.06`（`mind.js:30-39`）。
- 注：FatFish `watch.js` 自带 `LIMITS={maxNodes:5000,dailySelfMax:8,edgeWeight:0.6}`，截断使用 14 天固定衰减（`watch.js:36,70-80`），与 Mind 的 halfLife 不一致——第二写入者的漂移点。

### 2.3 `seas/<sea>/diary/riji.jsonl`

每行一个 JSON：
```jsonc
{ "时间": "YYYY-MM-DD HH:mm", "心情": "string", "内容": "string ≤300" }
```
- 追加写（`fs.appendFileSync`），无 id/来源/会话字段；`mind_diary_write` 每行 ≤300 字（`mind.js:598-608`）。
- 读取只取最后 N 条；统计天数按 `时间` 前 10 字符去重（`mind.js:617-623`）。
- 另一套：`heart/diary/<sea>.jsonl` 行 `{t,kind,mood,label,dominant,text}`（`heart.js:529-542`），无关联键；`heart_diary` 工具读写。

### 2.4 `chat/<sessionId>/<YYYY-MM-DD>.jsonl`

```jsonc
{ "时间": "YYYY-MM-DD HH:mm:ss", "侧": "u|a", "序号": 123, "内容": "string ≤4000（超出截断加…）" }
```
- 追加；只对已绑定会话；`序号` 为会话内 `event.seq` 单调序号，已存在更大序号则拒绝写入（`chatlog.js:102-125`）。
- 查询 ref 形如 `YYYY-MM-DD:行号:sessionId`（`chatlog.js:201-222`）；无索引，逐日扫描。

### 2.5 `seas/<sea>/state.json`
```json
{ "lastConsolidateDate": "YYYY-MM-DD", "lastConsolidateAt": "ISO-8601" }
```
- 仅由 `runConsolidateOnce` 写（`mind.js:641-648`）；注意夜间定时/启动补跑对 global 检查 state（`index.js:300-342`）。

### 2.6 `mind/config.json`（全局，当前值）
```jsonc
{
  "injectionLimit": 16, "recallTopN": 5, "recallThreshold": 0.25,
  "dailySelfMax": 8, "autoDiaryHint": true, "consolidateEnabled": true,
  "consolidateTime": "23:50", "abstractOnConsolidate": true,
  "injectPersona": true, "defaultSea": "xiyue", "defaultProfile": "global"
}
```
- `loadConfig()` 与 `CONFIG_DEFAULTS` 合并（`mind.js:42-53`）。**没有 per-sea 配置**。

### 2.7 `mind/bindings.json`
```json
{ "<sessionId>": { "profile": "global", "sea": "xiyue" } }
```
- 当前 1 条：`qqbot-private-3756999899 → {profile: "global", sea: "xiyue"}`。
- `getBinding()` 对缺失/非法回落 {profile: global, sea: global}；注入渲染对**未绑定/空 sid** 回落 `defaultProfile=global / defaultSea=xiyue`（`mind.js:676-690`）。

### 2.8 `mind/profiles/<name>.md`
- 当前 `profiles/global.md` 5115 B（sha256 见 `backup/xiyue/export.json`）；纯文本，读入整段注入；`writeProfile` 直接覆盖（`mind.js:319-321`）；无版本。

### 2.9 心潮（FatFish，非 Mind 数据）
- `heart/seas/<sea>/state.json`：`{mood, emotions{7维}, label, updatedAt, todayShifts[], todaySpeaks[], lastChatAt, lastTimeTier?}`（`heart.js:140-158` 读取/构造）；七维 `开心/踏实/甜蜜/心疼/担心/难过/吃醋`（`heart.js:30`）。
- `heart/seas/<sea>/log.jsonl`（判定流水，含低置信）、`pulse.jsonl`（事件线）；`heart/config.json` 全局配置（含 `moodBaseline/moodHalfLifeMin/emotionHalfLifeMin/confidenceGate/shiftMaxPerHour/...`，凭据字段 biliSessdata/biliCsrf/visionApiKey 已在备份主副本脱敏）。
- `heart/rules.json`（触发词规则）；`heart/links.json` 当前不存在（`~/.dsh/heart` 下无此文件）。

### 2.10 人格与人设源（多份）
- `mind/profiles/global.md`（5115 B）：Mind 注入。
- `roles/小鲸鱼.人格.md`（3242 B）+ `小鲸鱼.操作.md`（2590 B）→ `roles/小鲸鱼.md`（5115 B，与 profiles/global.md 内容相同）；`roles/build-card.mjs`。
- `fatfish-pet/soul.json`（7 字段）+ `persona.md`(466 B) + `qq-style.md`：FatFish 注入。
- 静态关系：Mind 读 profile；FatFish 读 soul/persona；两者没有同步机制（内容可能漂移）。

## 3. 新方案目标模型 vs 现状（字段级映射建议，未实施）

| 新字段 | 现有最接近字段 | 迁移策略（建议，待确认） |
|---|---|---|
| `id` | `nodes[].id` | 原值保留；新建 `legacy_id` 冗余 |
| `characterId` | 无（只有 sea 名） | 迁移时由用户确认角色 ID 后回填；未确认留空并标记 |
| `sourceEntryId` | 无（原文柜有 session） | 现有节点无来源入口；先标记 `unknown`，不得猜测；新写入才填写 |
| `sourceSessionId` | 无 | 同上；可参考 `raw` 中来源（不可靠，不自动推断） |
| `type[]` | 无（只有 level/tags） | level 不等同 type；不可把 level 直接当 type；新分类需人工/模型判定；无法判定→`pending` |
| `tags[]` | `nodes[].tags` | 原样保留；`?` 保留为 `unclassified` 标记 |
| `content` | `nodes[].text` | 原样 |
| `summary` | 无 | 新生成并回链源 ID；不覆盖 content |
| `sourceType` | `source`(owner/self/group/web) | 保留 `legacy_source`；`sourceType` 需区分事实/推断（现有无此信息，无法自动生成） |
| `confidence` | 无 | 旧数据缺失，留 null；不编造 |
| `importance` | `weight`/`level` | 保留旧 weight/level；importance 另算（可映射 core→高，但需确认） |
| `privacyScope` | 无 | 旧数据必须人工确认（legacy 私有/共享归属）；默认不得自动共享 |
| `sensitivity` | 无 | 旧数据默认 `normal`? 需审慎——建议 `unknown` 待审查，不自动公开 |
| `status` | 无（所有节点都有效） | 旧数据默认 `active`（保留原语义） |
| `validFrom/Until` | `created/updated` | 仅映射 created→createdAt；validUntil 留空，不编造 |
| `createdAt/updatedAt/version` | created/updated（无版本） | 时间原样；version 置 1；后续变更递增 |
| `sourceRecordIds` | 无 | 仅对将来摘要/合并填写；旧数据无 |
| 关系 `type` | 边 tag（共享 tag） | 旧边暂映射为 `legacy_tag` + 原 tag；不臆造因果/时间等类型 |
| 关系 `direction/source/created/status` | 无 | 留空/unknown；旧边按无向处理且标注 legacy |
| 日记记录 | 行 `{时间,心情,内容}` | 作为 `recordType=diary` 或独立 diary 表；时间字符串保留原样；不改为事实节点 |
| 原文柜行 | `{时间,侧,序号,内容}` | 作为 `raw_archive`；保留原字段，另加 session/date 索引 |
| `MemoryAccessContext` | 无（只有 sessionId→sea） | 新增；入口/权限由调用方上下文提供并在存储层校验 |
| `MemoryShareRecord` | 无 | 新增（审批/撤回） |
| `MemoryRevision` | 无 | 新增（编辑/合并/拆分/归档/恢复的审计） |

**缺失字段结论**：旧数据没有 `characterId/entry/type/sourceType/confidence/privacyScope/sensitivity/status/valid*/version` 等新模型字段；迁移时**只能原样保留并标记 `unknown`/待审**，不得用推断补全。

## 4. 索引与约束

- 无 schema 版本字段（文件无 `schema_version`；只有图对象 `version:1` 是数据版本，不是迁移版本）。
- 无唯一性约束（节点 id 随机生成；边可重复创建：每次 remember 会对每个共享 tag 的旧节点加一条边，之后不检查重复）。
- 无外键检查（`forget` 会清边；但 `remember` 超限截断不清理边，可能留下悬空边直到 consolidate）。
- 无并发版本（`saveGraph` 直接覆盖）。
- 无时区字段（日记时间字符串为本地 `YYYY-MM-DD HH:mm`；图时间戳为 Unix 秒）。

## 5. 备份/清单中的证据位置

- `backup/xiyue/export.json`：导出时间、有效配置、源文件哈希、排除项。
- `backup/xiyue/inventory.json`：`xiyue` 逐文件大小/哈希/行数、节点 ID 列表、计数。
- `backup/t0-b-20261223-2325/manifest.json`：完整备份 44 文件（含 `mind`、`heart`、`roles`、`fatfish-pet`）与敏感文件列表。
- `backup/t0-b-20261223-2325/校验结果.json`：48/48 校验通过、源文件对比记录。
