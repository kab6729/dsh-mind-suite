# M0-entry-isolation-design

- 性质：**设计建议**，未实施；本文中的新字段/接口/流程按标签标注。
- 依据：方案 §4（入口隔离与受控共享）、§5（数据模型）、§6（API）；现状来自 M0-current-architecture / M0-api-inventory。

## 1. 现状（事实）

1. 唯一隔离边界是 **sea**：`seas/<sea>/` 目录；`bindings.json` 把 `sessionId → {profile, sea}`（`mind.js:119-171`）。
2. 工具用 `ctxOf(exec)`（sessionId→sea）决定读写哪个 sea（`index.js:20-24`）；没有 `characterId` / `entryId` / 权限参数。
3. **默认回落**：未绑定会话与无 sid 注入用 `defaultProfile=global / defaultSea=xiyue`（`mind.js:676-690`）；`global` section 也用默认值（`index.js:228-234`）。因此**任何一个新会话默认都能读 xiyue**。
4. 原文柜只归档 `hasBinding(sid)` 的会话（`index.js:241-245`），但读接口 `mind_find/mind_read` 仅按 sea 过滤，不校验调用方入口。
5. HTTP 路由无鉴权/无权限：本机实测 `GET /dsh-mind-sea/state` 返回 200（不带凭据）；POST `/node` 可 `forget` 删任意节点、`add` 可写 core；`/consolidate`、`/config`、`/apply` 均可写。
6. `xiyue` 现状：1 个绑定（`qqbot-private-3756999899 → xiyue/global`），但也是 defaultSea；数据量为 57 节点/99 边/14 日记/44 行原文柜。无记录级来源入口字段。

**结论**：现状无法满足方案 §4.5“权限必须在代码层强制执行”。只靠提示词/绑定不够。

## 2. 目标模型（来自方案，直接采用）

- `MemoryAccessContext {characterId, entryId, sessionId?, actorId?, permissions[], allowedScopes[]}`。
- 记录含 `characterId / sourceEntryId / privacyScope("entry"|"shared"|"system") / sensitivity / status / ...`。
- 读取默认：当前入口私有 → Shared → System；其他入口私有**默认禁止**。
- 共享：`private → candidate → approved/rejected → revoked`（`MemoryShareRecord`），共享副本保留源记录 ID 与源入口。
- 所有 Memory API 接收访问上下文，**存储层/统一访问层**过滤；不能信任调用方只传“过滤参数”。

## 3. 最小改动设计建议（待确认）

标签：`现有可复用` / `需要扩展` / `需要重构` / `尚待验证`

### 3.1 物理存储：保留 sea，增加“逻辑域”字段
- `现有可复用`：保留 `mind/seas/<sea>/mind_graph.json`、日记、原文柜目录格式与既有 ID；保留 `bindings.json`。
- `需要扩展`：节点/日记/原文柜行新增可选字段（旧数据缺省视为未知，不自动推断）：
  - 节点：`characterId?`, `sourceEntryId?`, `privacyScope?`, `sensitivity?`, `status?`, `type?`, `sourceType?`, `confidence?`, `importance?`, `version?`, `sourceRecordIds?`
  - 关系（未来 `relations`）：`relationType`, `sourceEntryId?`, `sourceRecordId?`, `createdAt?`, `status`
  - 原文柜行：`entryId?`, `sessionId`（已有目录），保留原 `时间/侧/序号/内容`
  - 日记行：`entryId?`, `recordId?`（新增，旧行缺省）
- `尚待验证`：旧 `xiyue` 数据的 `privacyScope` 归属（见 §4）。未确认前不得把它标 `shared` 给新入口。

### 3.2 访问上下文映射
- `需要扩展`：入口到 entryId 的映射（示例，待确认）：`dsh-main`、`android-pet`、`qq-private-<qq>`、`bilibili`；由会话/通道上下文提供，不写死在记忆记录里。
- `需要扩展`：`ctxOf(exec)` 升级为 `ctxOf(exec, {entryId})` 返回 `{characterId, entryId, sessionId, profile, sea}`；缺入口时拒绝写/删除，读取按白名单。
- `需要重构`：**取消“未绑定会话注入 xiyue”的默认回落**（至少在存在多入口后）：未绑定/无入口 → 空私有域（或明确拒绝），由用户显式绑定。此项影响现有主聊天，需确认后再改。
- `需要扩展`：`global` sea 的 1 个节点纳入同样规则（不因 sea 名叫 global 就默认全开放）。

### 3.3 权限执行点
- `需要扩展`：统一 Memory 服务层（新）承担 `access.check(ctx, record)`；所有工具/HTTP/内部插件都必须过它。
- `需要重构`：HTTP 路由加认证/访问检查（至少 localhost token 或宿主桥上下文），禁止直接把 `sea`/`node id` 当权限；`/node forget/add/level`、`/config`、`/consolidate` 不能匿名调用（当前实测无鉴权）。
- `需要扩展`：写路径记录 `sourceEntryId`/`sessionId`；跨入口读取写入审计（谁、何时、读/写了哪些记录/共享）。
- `需要扩展`：缓存/摘要继承权限；撤回共享后使缓存失效（方案 §4.3）。

### 3.4 共享流程（最小可用）
- `需要扩展`：在记录上增加 `privacyScope`（默认 `entry`）；共享候选经策略/用户批准后生成 `MemoryShareRecord`（approved），并生成可读副本/引用（保留 source）。撤回：状态 revoked，阻断新读取并清缓存/派生摘要（原始记录不删）。
- `需要扩展`：入口私有记录永远不在别入口检索结果中；`memory.search` 必须带 ctx。
- `尚待验证`：自动共享规则（哪些非敏感稳定信息可自动共享）——需用户先给规则；M0 不设默认自动共享。

### 3.5 数据层过滤 vs 服务层
- `需要重构`：现有底层函数（`loadGraph`, `recall`, `stats`, `findChat` 等）可继续作为“无权限的存储原语”，但**只能被统一 Memory 服务调用**；禁止工具/HTTP 直接调用（目前是直接调用）。
- `需要扩展`：API 层统一返回带 id/source/时间/权限的视图，旧工具输出格式保留兼容（可用投影）。

## 4. 旧数据归属（必须人工决策）

| 数据 | 当前事实 | 建议（待确认） |
|---|---|---|
| `xiyue` 57 节点 / 99 边 / 14 日记 / 44 行原文柜 | 现有 1 个 QQ 绑定 + 默认 sea；来源无入口字段 | 暂标 `legacy` + `privacyScope=legacy-unreviewed`；只允许已绑定/已授权的旧入口读取；**不自动对 Android 桌宠等新入口共享**。审查后再决定哪些转 shared。 |
| `global` sea（1 节点） | 代码默认 global，当前无绑定 | 同 legacy-unreviewed；是否并入 system/shared 需确认 |
| 根级 `mind/mind_graph.json`（35 节点/68 边）+ 根日记 5 行 | 当前代码不读 | 归档为 `legacy-root`；不自动并入活跃图；是否迁移需确认（M3 之前只读） |
| `heart/seas/xiyue` 情绪数据 | 与 sea 同名；FatFish 用 | 不归 Memory；Emotion 接入时单独处理权限 |
| `fatfish-pet` 人格/心潮日记 | 与 Mind 并存 | P5 定后统一；本次不动 |

> 任何自动把 `xiyue` 全部标 `shared` 的方案都不符合“隐私默认私有/用户授权”原则；本文不采用。

## 5. 验收测试（M2/M3 时执行，本次不跑）

1. 无 `entryId`/无绑定：读取结果为空或拒绝（不再读 xiyue）。
2. `entry A` 只能读到 A 的 entry 记录 + shared + system；读不到 B 的私有记录。
3. 共享候选未经批准不可见；批准后可见、保留 sourceRecordId；撤回后不可见（含缓存/摘要）。
4. 所有 Memory API 均接收 ctx；伪造 ctx（无 permissions/allowedScopes）被拒绝。
5. HTTP `/node`、`/config`、`/consolidate` 未授权调用失败；审计日志有记录。
6. 旧工具兼容：带既有绑定仍可工作（主聊天/QQ），但需显式入口上下文。
7. 备份/导出不越过权限（导出接口按 ctx 过滤；完整备份是管理员操作，需单独权限）。

## 6. 本次结论

- `现有可复用`：sea 目录、bindings、节点/边/日记/原文柜格式、现有工具名。
- `需要扩展`：记录级入口/隐私/角色字段、MemoryAccessContext、共享记录、审计、HTTP 鉴权、缓存权限继承。
- `需要重构`：匿名 HTTP 写接口、默认回落 xiyue、所有调用方绕过统一服务直接读写、共享/撤回后的缓存处理。
- `尚待验证`：旧 `xiyue` 数据归属、自动共享规则、`global` 与根级遗留数据用途、entryId 命名与多入口接入方式。
