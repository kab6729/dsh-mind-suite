# T0-B：DSH Mind 完整记忆与运行数据备份 · 执行报告

- 日期：2026-12-23（Asia/Shanghai）
- 备份 ID：t0-b-20261223-2325
- 位置：`工作/backup/t0-b-20261223-2325/`
- 方式：只读复制；未修改原始数据、未迁移、未恢复、未进入 T1。
- 源：`$DSH_HOME = /data/user/0/com.dsh.android/files/home/.dsh`

## 1. 已完成

按 T0-B 建议范围完整备份，并额外带上运行所需的关联数据：

| 源 | 备份 | 结果 |
|---|---|---|
| `mind/` 全部 | `runtime/mind/` | 含 `seas/xiyue`（记忆正文/日记/原文柜/state）、`seas/global`、`config.json`、`bindings.json`、`profiles/global.md`、根级遗留数据等 |
| `heart/` 全部 | `runtime/heart/` | 含 `seas/xiyue`、`seas/global`、`config.json`（主副本脱敏）、`rules.json`、`diary/` 等 |
| `roles/` | `runtime/roles/` | 5 个文件：角色卡、人格源、操作手册、构建脚本、备份 |
| `fatfish-pet/`（额外） | `runtime/fatfish-pet/` | soul.json、persona.md、qq-style.md、pet 运行数据、B站读写状态 |

- 合计 **44 个文件 / 706,227 字节**（不含 2 个敏感凭据单独副本）。
- 凭据保护：`heart/config.json` 与 `heart/config.json.bak-20261128-021908` 含 `biliSessdata / biliCsrf / visionApiKey`；主副本已脱敏为 `<redacted>`，原始副本放入 `sensitive/heart/`（文件 600、目录 700）。
- 与配置导出包（`backup/xiyue/`）**相互独立**；本包才是可恢复记忆正文的完整备份。

## 2. 备份内容核对

| 数据 | 数值 |
|---|---|
| xiyue 记忆节点 / 关联边 | 57 / 99（正文和边都在包内） |
| xiyue 层级 | core 14 / important 36 / normal 7 |
| xiyue 日记 | 14 条（正文在包内） |
| xiyue 原文柜 | 4 文件 / 44 行（正文在包内） |
| global 识海 | 1 节点 / 0 边（正文在包内） |
| 心潮 xiyue | log 440 行 / pulse 4 行 / state 14,469 字节（正文在包内） |
| roles | 5 文件 |

## 3. 校验结果（详见备份目录 `校验报告.md` / `校验结果.json`）

- `manifest.sha256`：48 条，**48/48 通过**。
- `manifest.json` 中 44 个数据条目哈希复核：**44/44 一致**。
- 备份内所有 JSON 可解析；脱敏检查 0 个问题；敏感副本权限 600。
- 备份前后源文件比对（42 个非脱敏条目）：41 一致；1 个变化为 `heart/seas/global/state.json`（额外心潮数据，活数据正常写入，不在强制范围）。`mind/`、`roles/`、`fatfish-pet/`、`heart/seas/xiyue/`、`heart/config.json`（原始副本）一致。
- 备份包含时间：2026-12-23 23:25（Asia/Shanghai）；校验时间 23:25:58（Asia/Shanghai）。

## 4. 未包含 / 未做

- 未备份 `sessions/` 会话库、QQ 消息、插件源码/配置、日志与缓存（不在本次范围）。
- 未执行恢复；恢复步骤见 `README.md`。
- 未开始任何 T1 设计/代码修改。
- 备份包含完整记忆/日记/原文柜正文与原始凭据（`sensitive/`），**未复制到 `/sdcard/Download`**；报告会复制，备份本体请保留在私有目录。

## 5. 前一份配置导出包的关系

`backup/xiyue/` 仍有效：它只是 xiyue 配置快照与数据清单（不用于恢复正文）。本包 `backup/t0-b-20261223-2325/` 才是完整记忆与运行数据的恢复来源。
