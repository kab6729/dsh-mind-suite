# M1 安装后问题修复交接（供外部审查）

- 正式仓库：https://github.com/kab6729/dsh-mind-sea
- 开发分支：`m1`
- 当前代码提交：`4dff07c8c2bc6fcdec9cd008e955f6c6898a5d0c`
- 前一提交：`0c8a17be9fede8746a65c373f079dba1f97aacd6`
- 历史代码基线：`5ae5a45be4c1426ca635cf6fe10fb470d9d1b00f`
- `main` 仍为：`748aff5cced7e0d0593c572a2d7e40d904d2207f`
- 比较链接：https://github.com/kab6729/dsh-mind-sea/compare/5ae5a45be4c1426ca635cf6fe10fb470d9d1b00f...4dff07c8c2bc6fcdec9cd008e955f6c6898a5d0c

## 背景

M1 代码审查在 `5ae5a45` 通过后，手机端实际替换 1.2.0 时出现了三个安装环境问题：

1. `DSH_HOME` 的实际路径包含父级符号链接：`/files/home` -> `/termux/home`，被 runtime 路径检查误判为 `DSH_HOME symlink`，插件启动失败。
2. 当前 DSH 宿主没有 D-07 Principal，设置页的 HTTP 请求没有 `x-dsh-principal`；`/state` 等读取接口返回 401，随后 `/node`、`/consolidate` 也不能在 Plugin-Local 模式下工作。
3. 设置页读取人设时 `/profiles?name=global` 仍按 `memory.admin` 授权，Plugin-Local 无法读取，导致旧人设显示为空；旧记忆无 `characterId/entryId`，按 M1 隔离规则进入 quarantine，因此列表为空，但不是数据被删除。

## 安装后修复提交

### `72c6610` — fix(runtime): accept canonical DSH_HOME symlink aliases

- 文件：`lib/runtime-mode.js`
- 改动：`createRuntimeMode()`、`createPluginLocalRuntimeMode()` 先对 `DSH_HOME` 做 `stat` 校验，再用 `realpathSync` 规范化；不再要求环境变量路径与真实路径字符串完全相等，允许父目录符号链接别名。
- 安全边界：仍校验目录、owner，规范化后继续拒绝 mode/data 根内部符号链接。

### `44098f5` — fix(http): permit plugin-local read-only state for local panel

- 文件：`lib/index.js`
- 改动：当运行在 legacy Plugin-Local 模式且请求没有 Principal header 时，`/state` 允许使用固定 Plugin-Local AuthContext 执行 `memory.read`；有 header 的 Host 模式仍走原 Principal 路径。
- 目的：设置页能读取当前 Plugin-Local 自己的数据，不引入 admin/core 权限。

### `b5c2977` — fix(m1): allow plugin-local panel memory writes

- 文件：`lib/client.js`、`lib/index.js`
- 改动：
  - Plugin-Local 下 `/node`、`/consolidate` 允许本地受限上下文；
  - 设置页新增记忆不再硬编码 `source: 'owner'`，默认等级从 `core` 改为 `important`，避免 Plugin-Local 无权写 owner/core 时添加失败。
- 安全边界：仍由 Authorizer 限制 Plugin-Local 只能 `memory.read/write/consolidate`，不能 core、admin、永久删除。

### `0c8a17b` — fix(panel): allow local persona and session reads

- 文件：`lib/index.js`、`lib/auth-context.js`
- 改动：
  - `/profiles`、`/sessions` 的 GET 在 legacy Plugin-Local 模式允许 `memory.read`；
  - `Authorizer` 在 `modeContext.source === 'plugin-local'` 的 legacy 数据根中允许访问该根下已有数据域（如 `xiyue`），测试模式仍只允许 `global`。
- 目的：人设面板能读取 `$DSH_HOME/mind/profiles/global.md`；旧绑定使用的 `xiyue` 域在显式归属迁移后能被本机 Plugin-Local 访问。

## `4dff07c` — feat(m1): add explicit legacy ownership claim CLI

- 文件：`bin/mind-legacy-claim.mjs`
- 提供操作者显式执行的 legacy ownership 认领，默认 dry-run，`--apply` 才修改。
- 修改前先备份整个 mind 根目录；只补缺失的 `characterId/entryId/privacyScope`，不改原文、ID、关系、时间、来源。
- 已在本机实际执行：`global` 1 条、`xiyue` 49 条、根 graph 35 条、日记 5+14 行补上 `plugin-local/plugin-local/entry` 归属；备份：
  `/data/user/0/com.dsh.android/files/home/.dsh/backup-sync/mindsea-legacy-claim-2026-12-29T00-40-09-372Z`
- 这不是自动迁移；真实生产环境应由操作者显式运行。

## 当前仍需确认的边界

- 旧 1.1.0 的 `mind_graph` 节点没有 `characterId/entryId`，代码按 M1 规则放入 quarantine；当前列表为空属于预期隔离，不是删除。原始数据和备份都在。
- 是否需要提供一次显式的 legacy ownership 认领/迁移步骤，需要审查后决定；不应自动把无归属旧记录认成当前角色。
- 当前 Plugin-Local 只适合本机插件自身；不能证明防同 UID 恶意插件。
- `findRaw/readRaw` 仍要求 `runtime/chatlog-ownership.json` 映射，未映射旧 chatlog 默认拒绝。

## 测试

```bash
node --test test/principal.test.mjs test/nonce.test.mjs test/http-auth.test.mjs \
  test/auth-modes.test.mjs test/transition.test.mjs test/memory-service.test.mjs \
  test/plugin-local.test.mjs
```

本地结果：41 pass / 0 fail。

## 本机构建

- 版本：`1.2.0`
- 安装包 SHA-256：`d3b9593aa31445089c56e41d6e2e2a2f2e5c695ed5725f5049431ed3239b4b28`
- 本机最新备份：`/data/user/0/com.dsh.android/files/home/.dsh/backup-sync/mindsea-claim-tool-20261229-084027`
- legacy claim 前备份：`/data/user/0/com.dsh.android/files/home/.dsh/backup-sync/mindsea-legacy-claim-2026-12-29T00-40-09-372Z`
- 未修改 `main`；未修改 APK；未自动迁移真实数据。


## v1.2.1 巩固状态修复

- Commit：`a10a95e177bb5bdc41577bf71f78b4bb6a710c86`
- Parent：`4dff07c8c2bc6fcdec9cd008e955f6c6898a5d0c`
- `main` 未修改。
- 修复：`/consolidate` 与后台巩固应用后写入 `lastConsolidateDate/lastConsolidateAt`，并按 `abstractOnConsolidate` 执行抽象；此前只调用 MemoryService 巩固，未更新运行状态，设置页点击巩固后看不到变化。
- 测试：`test/plugin-local.test.mjs` 增加 Plugin-Local `/consolidate` 后状态日期断言；完整本地测试 41 pass / 0 fail。
- Release：https://github.com/kab6729/dsh-mind-sea/releases/tag/v1.2.1
- 安装包 SHA-256：`4037728d63518734d8e297fea435143d9da0f28e6e2d9e63f997dac6a671077b`
