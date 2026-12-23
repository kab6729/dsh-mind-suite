# M1 Round 4 — 补齐剩余实现

- 日期：2026-12-24
- 范围：在 `dsh-mind-suite` 顶层仓库补齐上一轮报告中剩余的 Memory 服务能力；**未安装、未触碰本机已安装插件/数据**。
- 测试：`node --test test/bridge.test.mjs test/memory.test.mjs` → **23/23 通过**（19 MemoryService + 4 BridgeQueue）。

## 本轮新增实现

| 项目 | 实现 | 测试 |
|---|---|---|
| `conflict.detect` / `conflict.list` / `conflict.resolve` | 检测（显式 pairs 或近重复候选）→ 持久 open 冲突；支持 prefer_a / prefer_b / keep_both / mark_unknown；prefer 类将败者归档 + `supersededBy` + `conflict_resolve` revision（不删除）；`prefer_*` 需对败者提供 `expectedVersion`；已解决冲突拒绝重复解决 | conflict detect/list/resolve 用例 |
| `export(ctx,{outDir,since,idempotencyKey})` | 导出 `bundle.json`（含全部/自 since 起的 journal commit，覆盖新增/更新/删除/恢复/撤回/敏感级/关系/共享/revision）+ `manifest.json`（sha256/字节数/watermark/counts） | export/import 用例 |
| `import(ctx,{manifestPath,dryRun,idempotencyKey})` | 校验 bundle sha256 与 manifest 文件哈希；dryRun 只校验；apply 时按 commitId 幂等、跳过已存在 commit；同 record/version 不同内容 → `E_CONFLICT`；重放后状态/删除状态保持 | export/import 用例 |
| `backup(ctx,{outDir,idempotencyKey})` | 写锁下拷贝 journal/config/checkpoint + manifest sha256 | backup/rollback 用例 |
| `verify(ctx,{manifestPath})` | 校验备份/导出 manifest 中所有文件 sha256 与存在性 | 用例 |
| `rollback(ctx,{manifestPath,idempotencyKey})` | 先 verify 备份；**先导出当前增量**（since 备份 createdAt，含全部 commit 状态变化）到 `runtime/rollback-exports/rollback-*/bundle.json` + report；再把 journal/checkpoint 恢复为备份并记录 rollback commit；旧数据不被改写 | backup/verify/rollback 用例 |
| `migrateLegacy(ctx,{sea,rootFile,dryRun,idempotencyKey})` | 读取旧 `mind/seas/<sea>/mind_graph.json`（nodes/edges）与 `diary/riji.jsonl`；节点/边/日记导入为 `privacyScope="quarantine"`、`sourceEntryId=null`，保留 legacy 元数据；节点 ID 冲突默认 `E_CONFLICT`；悬空边计 dangling、坏日记计 invalid；不修改旧文件；放行需 `migrationReview` | legacy migration 用例 |
| `BridgeQueue`（`lib/bridge-queue.js`） | Node 侧可靠队列参考实现：不可变业务消息 outbox、投递元数据 state-sender（attempt/backoff/status/nextRetryAt）、PENDING/DONE/DEAD、原子写入、ACK processed/duplicate/rejected/unsupported_version/error、先 handler 副作用后写 ACK、接收游标队头阻塞、去重 processed、quarantine 副本、deadletter、ACK 清理（outbox 不在 + 宽限期） | `test/bridge.test.mjs` 4 用例 |
| 兼容性测试 | 保留旧核心工具名：mind_remember / mind_recall / mind_find / mind_read / mind_diary_write / mind_diary_read / mind_stats / mind_consolidate；管理/迁移/导出/冲突操作不注册为模型工具 | compat 用例 |

## 仍未完成（如实列出）

1. **Android Kotlin 原生侧**：`lib/bridge-queue.js` 是 Node 侧协议参考实现与测试；Android 端需按 `event-spec.md` 实现同样目录结构/状态机。
2. **宿主主体认证（D-07）**：当前是 owner-only 0600 配置 + 本地 owner CLI（固定工具入口 dsh-main）；DSH 宿主级身份/签名/跨应用认证仍是决策项，未伪造。
3. **旧工具逐字兼容层**：旧工具名称保留且核心语义可用，但输出文本/参数并非逐字兼容；raw chatlog 原文柜（旧 `mind_find/mind_read` 的 ref 语义）尚未接入 v2。
4. **旧数据全量迁移**：`migrateLegacy` 覆盖旧 graph 节点/边与 diary（quarantine）；roles/profiles/bindings/heart/raw chat 等仍未迁移；迁移后放行/切换/回滚演练仍属 M3。
5. **consolidate 摘要生成**、索引/向量检索、Android 原生 UI 等未实现。

## 自检

- [x] conflict 三个 API 实现 + 测试
- [x] export/import/backup/verify/rollback 实现 + 测试（含删除状态重放、回滚增量保全）
- [x] migrateLegacy 实现 + 测试（quarantine、不读普通入口、review 放行）
- [x] BridgeQueue Node 侧实现 + 4 用例
- [x] 兼容工具名测试
- [x] 23/23 通过
- [x] 未触碰已安装插件、旧数据、旧仓库
