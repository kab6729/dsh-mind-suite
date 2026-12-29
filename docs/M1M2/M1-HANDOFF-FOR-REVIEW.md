# M1 安装后问题修复交接（供外部审查）

- 正式仓库：https://github.com/kab6729/dsh-mind-sea
- 开发分支：`m1`
- 当前代码提交：`0c8a17be9fede8746a65c373f079dba1f97aacd6`
- 前一提交：`b5c2977a3a1d3495f29febf76cc719d31fe6e431`
- 历史代码基线：`5ae5a45be4c1426ca635cf6fe10fb470d9d1b00f`
- `main` 仍为：`748aff5cced7e0d0593c572a2d7e40d904d2207f`
- 比较链接：https://github.com/kab6729/dsh-mind-sea/compare/5ae5a45be4c1426ca635cf6fe10fb470d9d1b00f...0c8a17be9fede8746a65c373f079dba1f97aacd6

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
- 安装包 SHA-256：`a31c5e1d5f053ec3ab69e83f4bf866f7d1f59a975bd925ab5c603c5b74e87f51`
- 本机备份：`/data/user/0/com.dsh.android/files/home/.dsh/backup-sync/mindsea-persona-read-20261229-083935`
- 未修改 `main`；未修改 APK；未自动迁移真实数据。
