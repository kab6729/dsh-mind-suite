# M1 第五轮复审返修报告（R1–R7）

- 日期：2026-12-24
- 基线提交：`8e84a8491419dd1c15275580b7f10a352a917bce`
- 修复位置：`dsh-mind-suite` 审查测试库；未修改 `dsh-mind-sea`，未安装插件，未迁移真实数据，未进入 M2。

## 修改文件

- `lib/service.js`
- `lib/bridge-queue.js`
- `bin/mind-admin.mjs`
- `test/memory.test.mjs`（24 用例）
- `test/bridge.test.mjs`（12 用例）
- `test/worker-enqueue.mjs`
- `README.md`
- 本报告

## 测试命令与结果

```text
node --test test/bridge.test.mjs test/memory.test.mjs
tests 36 / pass 36 / fail 0
```

## R1 幂等键请求哈希

- `conflictResolve`：`requestHash` 纳入 `conflictId/action/chosenRecordIds/expectedVersions/reason`；同键不同 `expectedVersions` → `E_CONFLICT`。
- `import`：`requestHash` 绑定 `manifest.json` 与 `bundle.json` 的实际字节摘要；同键不同 bundle/不同 manifest → `E_CONFLICT`。
- `rollback`：`requestHash` 绑定 `manifestSha` 与 manifest 中所有备份文件的 `{sha256,bytes}`；同键不同备份 → `E_CONFLICT`。
- `migrateLegacy`：`requestHash` 绑定旧 graph 与 diary 的实际内容摘要（graphSha/diarySha）；同键不同内容 → `E_CONFLICT`。
- `_checkIdem`：先执行操作权限检查，再检查/返回幂等缓存；缓存结果返回前重查 `memory.read` 与结果记录可读性；`conflictResolve` 额外传入 `recordCheck` 重新检查冲突记录读写权限。
- 测试：`R1: same idempotency key with different request content -> E_CONFLICT`。

## R2 冲突解决权限

- `conflictResolve` 在缓存命中前与非缓存路径都重新检查：
  - 参与冲突的两条记录必须仍可读；
  - `prefer_a/prefer_b` 的败者必须可写（`memory.write` 或 admin）；
  - `mark_unknown` 两条记录都必须可写；
  - 只有 `memory.review` 不再足以修改其他入口无权写入的记录。
- "已解决旧冲突" 的幂等重放同样走 `recordCheck`；权限撤销后返回 `E_FORBIDDEN`。
- 测试：`R2: conflict resolve rechecks record read/write permissions; revoked permission blocks old conflict`。

## R3 mark_unknown 语义

- `mark_unknown` 不再只改冲突状态：
  - 两条记录都追加新版本，`status="disputed"`；
  - `metadata.conflictUncertainty = {conflictId, resolution:"unknown", since}`；
  - 每条写 `changeType="conflict_resolve"` revision（保留 previous/new version）；
  - 原始 content 不删除、不覆盖，历史版本可查；
  - 冲突本身 `status="resolved"`, `resolution="mark_unknown"`, `chosenRecordIds=[]`。
- 需要两条记录的 `expectedVersions`；缺一即 `E_VALIDATION`，版本不符即 `E_VERSION_MISMATCH`。
- 测试：`R3: mark_unknown sets both records disputed with new revisions, preserving content/history`。

## R4 import 完整性校验

导入前（dryRun 与 apply 都走同一校验；apply 在写锁内重新校验）检查：

- `manifest.format` / `manifest.kind === "export"` / `manifest.characterId`；
- 所有 manifest 文件存在、`bytes` 精确匹配、`sha256` 匹配；
- `bundle.format` / `schemaVersion === 1` / `bundle.characterId` / `bundle.watermark`；
- `bundle.sha256`（规范化摘要）；
- 每个 commit：`commitId/op/scope.characterId/changes` 及 changes 各数组类型；
- 每条 record：`id/characterId/version/content/type/status/privacyScope/sensitivity/tags`；
- 每条 relation：`id/characterId/fromId/toId/version/relationType`；
- 每条 revision：`id/characterId/memoryId/previousVersion/newVersion/changeType`；
- 每条 share/conflict：`id/characterId/status 或 recordIds`；
- bundle 内部重复 commitId、同 record/version 不同内容；
- 与现有数据同 record/version 不同内容、或 bundle 版本落后于现有版本；
- 任何预检失败在任何写入前抛错，不做部分写入；dryRun 验证失败同样不写。
- 测试：`R4: import precheck rejects wrong character, tampered manifest, bad structure, all before writes`（含无部分写入断言）。

## R5 legacy migration dryRun

- 抽出 `_planLegacy()`，dryRun 与 apply 共用完整校验/计划逻辑；dryRun 只读不写。
- 统一定义统计：
  - `stats.nodes:{total,importable,invalid,duplicate,conflict,skippedExisting}`
  - `stats.edges:{total,importable,invalid,dangling,duplicate,skippedExisting}`
  - `stats.diary:{total,importable,invalid,duplicate,conflict,skippedExisting}`
  - 顶层：`importableNodes/Edges/Diary`、`conflicts/conflictIds`、`invalid`、`dangling`、`duplicates`、`skippedExisting`
- 有 ID 冲突时 dryRun 返回 `ok:false` + 具体 conflictIds（不再写死 `conflicts:0`）；apply 遇到冲突在写入前抛 `E_CONFLICT`。
- 已存在且内容一致（同 sea legacy）的 node/edge/diary 计入 `skippedExisting`；内容不同计 `conflicts`。
- 修正 apply 结果：`importedNodes`、`importedEdges`、`importedDiary` 取实际可导入数量。
- 测试：`R5: migrateLegacy dryRun reports conflicts/invalid/dangling/duplicates/skipped accurately`（含重复 ID、非法节点、悬空边、重复边、坏日记、已存在日记跳过统计、ID 冲突 dryRun）。

## R6 BridgeQueue

- 真实重试调度：
  - delivery 记录 `attempt/nextRetryAt/lastAttemptAt/handledErrorAckAt`；
  - retryable handler 错误写 `error` ACK（`retryable:true`），接收游标不前进（队头阻塞）；
  - `pollAcks(now)` 处理 error ACK：按退避计算 `nextRetryAt/attempt`，达到 `maxAttempts` 后把 outbox 移到 deadletter、投递置 `DEAD`（`max_attempts`）；
  - `tick(now)` 处理无 ACK 超时：`nextRetryAt` + 超时阈值检查，同样计 attempt、上限进 deadletter；
  - 接收端在 `attempt>1 && nextRetryAt>now` 时返回 `wait`，不重复执行 handler。
- 单写者/跨进程锁：`enqueue/pollAcks/tick/receiveOnce/cleanupAcks/recover/recover*` 均在 `queue.lock` 锁内（pid/host/token/procStart 校验、死锁回收、只释放自己的锁）。
- enqueue 崩溃恢复：outbox 文件先原子落盘，sender state 后写；若崩溃留下孤儿 outbox，`recover()` 重建 delivery，`nextSeq` 修正，缺失 outbox 的 delivery 按 ACK 状态收尾或标记 `DEAD`。
- 状态文件损坏：`state-sender.json` / `state-receiver.json` 解析失败或结构非法 → `E_STORAGE`，不静默重置。
- 协议字段校验：`protocolVersion/messageId/eventId/characterId/entryId/type/occurredAt/payload/createdAt`；不兼容版本 ACK `unsupported_version`；非法消息隔离到 quarantine 并拒绝。
- 事件级幂等：handler 收到稳定 `idempotencyKey = evt:<characterId>:<consumerId>:<eventId>:1`；`receiveOnce` 顺序为 handler 副作用 → ACK → receiver processed/cursor。ACK 已写但 receiver state 未写时，重入可从已存在 ACK 恢复状态而不再次调用 handler；handler 成功但 ACK 写失败时，重试使用同一 idempotencyKey，handler 侧按 key 去重。
- 明确不声称 exactly-once：只有业务副作用与事件去重在同一事务边界提交时才能保证；当前队列提供至少一次投递 + 稳定事件级幂等键。
- 测试：`test/bridge.test.mjs` 12 用例（retry/nextRetryAt/maxAttempts/deadletter、tick 超时、状态损坏、孤儿恢复、ACK 写失败重放、ACK 后游标写失败恢复、字段校验/隔离、双进程 enqueue、坏 JSON 隔离、ACK 清理等）。

## 未完成项目（如实列出）

1. Android Kotlin 原生端未实现；`lib/bridge-queue.js` 是 Node 侧协议参考实现与测试。
2. 宿主级主体认证（D-07）仍是 owner-only 0600 配置 + 本地 owner CLI；未伪造宿主身份认证。
3. 旧工具逐字兼容/原始 chatlog 原文柜未实现；当前只保留旧核心工具名与 v2 语义，不宣称逐字兼容。
4. 旧数据全量迁移仍只覆盖 graph 节点/边与 diary；roles/profiles/bindings/heart/raw chat 未迁移；M3 切换/回滚演练未做。
5. Windows/其他平台上的 `/proc` 锁存活检测未验证（当前面向 Android/Linux）。
6. 向量/语义检索、consolidate 自动摘要未实现。
