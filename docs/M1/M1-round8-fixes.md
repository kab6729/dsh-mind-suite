# M1 第五轮复审 R8 定点修复报告

- 基线：`84235d378c51d8a1da60bb026c9c394f9c9ccdaf`
- 范围：仅 R8 的 10 项定点修复；未重扫仓库、未改参考项目、未进 M2、未动 `dsh-mind-sea` / 本机已安装插件 / 真实数据。
- 测试：`node --test test/bridge.test.mjs test/memory.test.mjs` → **49/49 通过**（30 Memory + 19 Bridge）。

## 修改文件

- `lib/service.js`
- `lib/bridge-queue.js`
- `test/memory.test.mjs`
- `test/bridge.test.mjs`
- `README.md`
- 本报告

## 逐项修复

1. **幂等缓存重放与归档记录**
   - `_checkIdem` 对结果记录重新检查权限；普通归档记录（`sensitivity != restricted` 且无 `revokedAt/deletedAt`）允许被授权调用者重放。
   - 被拒绝/受限/撤回分享/软删记录仍按非归档可见性检查，权限撤销后仍返回 `E_FORBIDDEN`。
   - 测试：`R8-1`（归档后重放 archive/remember 成功；撤回共享的 approve 重放仍 `E_FORBIDDEN`）；既有权限撤销测试继续通过。

2. **迁移重复节点**
   - 同一 legacy 文件内重复 ID：文本相同计 `duplicate` 跳过；文本不同保留两条（第二条用 `legacy:<sea>:dup:<n>:<id>` 新 ID），新建 open `legacy_duplicate_id` 冲突并写 create revision；不删除、不静默丢弃。
   - 统计新增 `stats.nodes.contentConflict` 与顶层 `contentConflicts`；`skippedExisting`/`conflict` 语义不变。
   - 测试：`R8-2`；既有 R5 统计测试保留并通过。

3. **导入引用完整性**
   - `_validateImport` 在校验完记录后检查：relation.fromId/toId 与 sourceRecordId；revision.memoryId；share.sourceMemoryId/sharedRecordId；conflict.recordIds 均存在于“现有记录 + bundle 记录”集合；缺失引用整批 `E_VALIDATION`，发生在任何写入前。
   - 测试：`R8-3`（分别破坏 relation、revision、share、conflict 引用；均 dryRun 拒绝）。

4. **回滚角色校验**
   - `_snapshotManifest` 检查 `manifest.characterId === 当前角色`，不匹配抛 `E_FORBIDDEN`。
   - 测试：`R8-4`。

5. **回滚 TOCTOU**
   - 回滚在写锁内重新读取并校验 manifest + 所有备份文件，形成内存字节快照；请求哈希基于该快照摘要；后续恢复 journal/checkpoint 只写入快照缓冲区，不再读取备份路径。
   - 测试：`R8-5`（在快照后通过 `_loadState` 钩子篡改磁盘备份文件；回滚仍恢复已验证字节；磁盘备份随后 verify 失败）。

6. **增量导出水位**
   - `export` 改为 `sinceSeq`，按 `frameSeqs`（journal 序号）筛选 `seq > sinceSeq`；bundle/manifest 写入 `sinceSeq` 与 `watermark.lastSeq`；不再使用时间戳。
   - 回滚前增量导出与报告改用备份 `watermark.lastSeq`。
   - import 校验 bundle.sha256 使用 `sinceSeq` 字段。
   - 测试：`R8-6`（按 seq 导出后仅包含水位之后记录；导入目标库验证早记录不存在/新记录存在）。

7. **ACK 损坏区分**
   - `_ackInfo` 区分“不存在”与“存在但损坏/结构非法”；损坏时复制到 quarantine（`ack-<messageId>-<uuid>.json`），抛 `E_STORAGE`，不当作未处理。
   - `receiveOnce`/`pollAcks`/`tick`/`recover`/`cleanupAcks` 统一走 `_ackInfo`。
   - 测试：`R8-7`（损坏 ACK 导致 receiveOnce/pollAcks `E_STORAGE`，handler 未执行，quarantine 有副本）。

8. **quarantine 失败不推进游标**
   - `_quarantineRaw` 改为原子写入 + fsync，失败抛 `E_STORAGE`；无效消息路径先 quarantine 再写 ACK/推进游标，隔离失败则游标保持阻塞。
   - 测试：`R8-8`（注入 quarantine 失败：receiver 状态未写入/未推进，消息仍在 outbox；恢复后成功隔离并推进）。

9. **processed 去重键**
   - 键改为 `JSON.stringify([characterId, consumerId, eventId])`，不同角色或消费者不会误判重复。
   - 测试：`R8-9`（同 eventId 不同角色/不同 consumer 分别处理；同角色+同 consumer 判 duplicate）。

10. **回归测试/文档**
    - 新增 R8-1..R8-6（6 个 service 测试）+ R8-7..R8-9（3 个 bridge 测试）；既有 36 个测试全部保留并通过。
    - 本报告 + README 更新。

## 实际执行的测试

```text
node --test test/bridge.test.mjs test/memory.test.mjs
tests 45 / pass 45 / fail 0
```

未执行：Android 真机/Kotlin 侧实现、M3 数据迁移演练、真实旧插件/数据切换验证（本轮范围外）。

## 仍未完成（与上轮一致）

- Android Kotlin 原生队列端未实现（Node 参考实现）。
- 宿主级主体认证（D-07）仍为 0600 owner 配置 + 本地 owner CLI。
- 旧工具逐字兼容/raw chatlog、旧 roles/profiles/heart/raw 全量迁移未实现。
- 非 Linux 平台 `/proc` 锁存活检测未验证；向量检索/自动摘要未实现。


## R8b 复审阻断项补充

- **ACK 结构校验**：`_ackInfo` 现在要求 `protocolVersion === "1.0"`、`messageId` 匹配、`status` 属于 `{processed,duplicate,rejected,unsupported_version,error}`、`ackedAt` 为有限数字、可选 `eventId/code/detail` 类型合法；`status="error"` 必须有布尔 `retryable`。未知状态/缺字段/版本不符均隔离 ACK 副本并抛 `E_STORAGE`，不会让消息永久卡住或被当成未处理。
- **读取错误 vs JSON 解析错误**：`receiveOnce` 先以 Buffer 读取 outbox；读取失败抛 `E_STORAGE`，不推进游标、不写 quarantine；仅当读取成功后才做 JSON 解析，解析失败时以原始字节写入 quarantine（`_atomicWriteBytes` + fsync），成功后才推进接收游标。原 outbox 保持不变。
- 测试：`R8b-1`（未知状态/缺 retryable/坏版本/坏 ackedAt 均 `E_STORAGE`；合法 ACK 仍 DONE）、`R8b-2`（读取失败注入：E_STORAGE、无游标推进、无空 quarantine、重试成功）、`R8b-3`（非法 UTF-8/JSON 字节原样保存在 quarantine 后推进游标）。
- 实际测试结果：`node --test test/bridge.test.mjs test/memory.test.mjs` → **48/48 通过**。


## R8c 复审阻断项补充

- `_atomicWriteBytes()` 的 quarantine 目录 `fsync` 失败不再被吞掉：抛出带 `E_STORAGE` 的错误；`_quarantineRaw()` 包装并继续向上抛出；`receiveOnce()` 在推进接收游标/写 receiver state 之前因此失败。
- 新增测试 `R8c`：注入 quarantine 目录 fsync 失败 → `receiveOnce` 抛 `E_STORAGE`、receiver 状态未写入（游标未推进）、原 outbox 字节不变；恢复后重新处理成功（rejected + 游标推进），quarantine 保存原始字节。
- 最终测试结果：`node --test test/bridge.test.mjs test/memory.test.mjs` → **49/49 通过**（30 Memory + 19 Bridge）。
