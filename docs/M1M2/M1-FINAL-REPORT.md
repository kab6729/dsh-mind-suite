# M1 最终实现报告（交付审查用）

- 日期：2026-12-29
- 正式仓库：`kab6729/dsh-mind-sea` / `m1`
- 最终代码提交：`013efcf92b59abc7fef47e44f9e46c0e35823d10`
- 父提交：`75585364c0224c8e4b8785b847dfbbfa27853ca5`
- `main` 保持：`748aff5cced7e0d0593c572a2d7e40d904d2207f`
- 预发布包：`dsh-mind-sea-1.2.0.tgz`（SHA-256 `583049269a46e94add0e154a70a3515be9cd13c3a4c29fb340927ab416b1dc76`）

## 已实现并接线

- 插件 `apply()` 创建 MemoryService；旧六工具、新增 `mind_find`/`mind_read`、HTTP `/node`、`/consolidate` 和后台巩固使用 MemoryService。
- MemoryService 基于单一旧 `mind_graph` 存储，新增归属、版本、revision、状态、source/confidence、privacyScope、relations、diary、非破坏 consolidate、冲突候选/解决、导出等接口。
- 旧六工具接口清单和参数/默认值由 `lib/legacy-compat.js` 约束；旧工具通过 AuthGate。MemoryService 的统一归属检查覆盖 read/find/recall/revise/archive/restore/history/relations/relate/unlink/consolidate/conflict/export；无归属旧记录保持 quarantine，普通入口不显示。
- `mind_find`/`mind_read` 为 M1 新增只读 chatlog 工具；原始 m1 没有这两个工具。
- 非破坏式 consolidate 默认 dry-run；apply 只归档重复节点并写 revision，不删除节点或边。
- AuthContext / Authorizer、Host-Verified / External-Verified / Plugin-Local；当前无宿主 provider 时，插件可在受限 Plugin-Local + legacy `$DSH_HOME/mind` 数据根上运行普通读写/检索/日记/巩固。
- 模式根隔离：Test/Development 使用 `<DSH_HOME>/mind-modes/<mode>`；Production 需要宿主可信 mode provider；宿主的 sessions/profiles/roles 路径仍与 Mind 根分离。
- 备份、升级、回滚：显式操作、manifest 完整集合校验、额外/缺失/符号链接/路径穿越拒绝、复制时哈希复核、中断测试、幂等升级、security 保留。
- 本地持久化向量索引（hashing provider），可注入 EmbeddingProvider；索引为本地缓存，不代替原始记录。

## 实际测试

```bash
node --test test/principal.test.mjs \
  test/nonce.test.mjs \
  test/http-auth.test.mjs \
  test/auth-modes.test.mjs \
  test/transition.test.mjs \
  test/memory-service.test.mjs \
  test/plugin-local.test.mjs
```

结果：**40 pass / 0 fail**（本地 Node 测试，无 CI/独立审查复跑）。

覆盖：Principal/Nonce/HTTP、AuthContext/Authorizer、Plugin-Local、模式与路径隔离、旧六工具真实入口、旧 graph/diary quarantine、非破坏 consolidate、MemoryService 修订/归档/恢复/历史/向量索引、跨入口/无归属拒绝、consolidate 不跨入口、备份校验/升级中断/幂等/回滚、迁移 dry-run/哈希核对。

## 仍需独立验证/未完成

- 真实 DSH 宿主 D-07 Host-Verified 签发/注入未接入；当前 Plugin-Local 不能冒充用户或宿主。
- Android Kotlin 可靠通信队列、真机插件安装/停用/更新兼容性未验证；未修改 APK。
- 全量旧数据迁移（chatlog/raw/heart/roles/profiles/bindings）的逐对象迁移、增量迁移水位和变更重放尚未完成；当前只有兼容读取、显式复制升级和报告。
- 冲突候选已持久化到 graph 的 `conflicts` 字段并记录解决状态；语义判断仍以同标签/不同内容作为候选，不冒充语义模型结论；撤销/重新打开和增量导入未完整实现。
- 向量 provider 默认是本地 hashing，不是语义 Embedding；未进行候选模型评估和真实索引性能测试。
- 生产模式真实宿主认证、Android 替换、正式 `main` 合并和正式 Release 尚未执行。
