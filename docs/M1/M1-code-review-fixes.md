# M1 代码复审整改报告（第三轮：针对代码问题）

- 日期：2026-12-24
- 范围：修复独立复审发现的代码问题；**未修改本机已安装插件**，未安装新插件，未迁移数据。
- 测试：`node --test test/memory.test.mjs` → **14/14 通过**。

## 0. 仓库可见性

`kab6729/dsh-mind-suite` 已通过 GitHub API 设为 **Private**（`private=true`）。
README 中“private”与实际一致；未把审查资料公开。

## 1. 严重：`revise()` 绕过字段权限

- 问题：`revise()` 直接展开 `patch`，可改 `privacyScope/sourceEntryId/sensitivity/type/status`。
- 修复：`revise()` 与 `update()` 相同严格白名单：`content/tags/sourceType/confidence/importance/validFrom/validUntil/metadata`；出现白名单外字段 → `E_VALIDATION`，不写入；同时校验 content/sourceType。
- 测试：`revise uses strict whitelist ...`（恶意 patch 被拒；version/privacy/sourceEntryId 未变；合法 revise 成功）。

## 2. 严重：管理员身份与默认配置

- 问题：`DEFAULT_ENTRIES` 内置 `admin`；插件用 `DSH_MIND_ENTRY` 环境变量决定入口，非可信认证。
- 修复：
  - `DEFAULT_ENTRIES` **只保留 `dsh-main`**（普通权限），不再包含任何 `memory.admin`/`memory.share.approve`。
  - `_ctx`：任何带 `memory.admin` 的入口必须来自 **owner-only（0600）config 文件**；文件不存在或 group/world 可读 → `E_FORBIDDEN`。
  - `setConfig` 原子写入并 chmod 0600。
  - Cordis `ctxOf()` **固定 `entryId='dsh-main'`**，不读 `DSH_MIND_ENTRY`；模型工具层无法选择 admin。
  - 管理员操作（share approve/reject、updateSensitivity、delete、migrationReview、recover/verify）不注册为模型工具，改由 **owner 本地 CLI** `bin/mind-admin.mjs` 调用（默认入口 `admin`，必须由 owner 在 0600 config 中显式配置）。
- 测试：`admin is not in defaults; admin entry requires explicit 0600 config`；另测 tool 层无 admin 工具。
- 说明：这是把“入口名称 = 管理员”的旧模型去掉，改成“owner 控制的 0600 配置文件 + 独立 CLI”；真正的宿主主体认证/OS 级隔离仍属 D-07 设计项，不在本原型内伪造。

## 3. 严重：损坏 Journal 被静默跳过

- 修复：Journal 采用带帧格式：`{format:"dsm-commit-v1", seq, prev, commit, hash}`（`hash` = 规范化 JSON 的 SHA-256，链式 `prev`）。
- `_scanJournal()` 校验：JSON、format、seq、prev、hash；任何错误 **不 continue**：
  - 读取时发现损坏 → `E_STORAGE`（含行号/原因），拒绝继续当作正常数据；
  - `recoverJournal()`（仅 admin，写锁内）：**仅允许恢复最后一行尾部损坏**：把损坏尾部原样写入 `runtime/quarantine/journal-tail-*.jsonl`（fsync），把 journal 截到最后一个有效帧，重建 checkpoint；
  - 中间行损坏 → 报 `E_STORAGE`，**不自动截断**，需人工/备份恢复；
  - `verifyJournal()` 返回校验/checkpoint 状态。
- 测试：`journal corruption is detected; torn tail can be quarantined/recovered; interior corruption is not auto-truncated`。

## 4. 高优先级：锁过期回收竞争

- 修复：锁文件内容改为 `{pid, host, token, procStart, createdAt}`（0600）：
  - 只有确认持有进程已死（本地 pid 不存在）或 `/proc/<pid>/stat` 启动时间不匹配（PID 复用）才回收；
  - 跨主机不凭 30 秒猜死，超过 5 分钟才保守回收；
  - 回收前重新读取锁并比对 token；
  - 释放时只删除 token 等于自己的锁；
  - 锁超时可配置 `lockTimeoutMs`。
- 测试：死进程锁被回收；**活进程锁不被抢**（token 保持）。

## 5. 高优先级：Journal 原子提交

- 修复：
  - 每条 commit 单帧写入 + `fsync` 文件；首次创建时 fsync 目录；
  - 链式 `seq/prev/hash` 检测缺帧/重复/篡改；
  - 原子写入 `runtime/checkpoint.json`（tmp+fsync+rename）记录 lastSeq/lastHash；
  - 读时：checkpoint 领先 journal → `E_STORAGE`（日志短于检查点）；journal 领先 checkpoint → 标记 stale，下次写入修复；
  - 尾部半写可通过 `recoverJournal` 隔离恢复；中间损坏不静默。
- 说明：这仍不是完整的 WAL+双副本数据保护（备份/回滚/多拷贝仍属 M2），但已具备可验证的完整性检测、恢复点与失败停止语义。
- 测试：见 §3；另 `verifyJournal` 与 checkpoint 校验。

## 6. 高优先级：插件工具层不完整

- 新增 Cordis 工具：`mind_update`、`mind_revise`、`mind_classify`、`mind_archive`、`mind_restore`、`mind_relate`、`mind_unlink`、`mind_graph`、`mind_timeline`、`mind_deduplicate`、`mind_share_propose`、`mind_share_revoke`、`mind_access_check`（连同原有 remember/recall/find/read/diary/stats/consolidate）。
- 管理工具**刻意不暴露**给模型：share approve/reject、updateSensitivity、delete、migrationReview、recover/verify → `bin/mind-admin.mjs`（owner CLI）。
- 明确未实现项（见 §8）。

## 7. 两个补测问题

- `recall()`：
  - 实现 `filters`（types/tags/statuses/sourceTypes/timeFrom/timeTo/privacyScopes/sourceEntryIds；非法 scope → `E_SCOPE_DENIED`）；
  - 时间衰减：`0.5 + 0.5*exp(-days/30)` 乘到文本得分（只读）；
  - 旧图召回：从匹配记录沿 active 关系做 1 跳扩展，派生分 `base*0.35*edgeWeight`（只读，不写关系/权重/时间）。
  - 测试：`recall uses filters + time decay + one-hop graph expansion (pure read)`。
- `consolidate()`：严格校验：canonical 不能出现在 duplicates（自合并）、任何记录不能重复出现在组内/组间、duplicates 不得为空；要求被修改记录逐条 `expectedVersions`，任一不匹配整批拒绝；canonical/duplicate 必须 active。
  - 测试：`consolidate rejects self-merge, repeated records, empty duplicate sets`。

## 8. 仍未实现（不冒充已修；部分已在第四轮补齐）

- `conflict.detect/resolve/list` → **已在第四轮补齐**（见 `M1-round4-fixes.md`）
- `export/import/backup/verify/rollback` → **已在第四轮补齐**
- 旧 DSH Mind graph/diary → quarantine 迁移 → **已在第四轮补齐**（raw chat/roles/profiles/heart 仍未）
- Android 事件队列 → **Node 侧协议参考实现已在第四轮补齐**（Android Kotlin 原生侧仍未）
- 跨主机/宿主真实主体认证（当前方案：owner-only 0600 配置 + 本地 CLI；D-07 仍待定）
- 旧工具兼容层：旧 `mind_*` 参数/输出并非逐字兼容（当前提供同名核心工具，但输出与部分语义按 v2 调整）；原始 chatlog 原文柜接口未接入。

## 9. 自检

- [x] `revise()` 白名单（含测试）
- [x] 默认配置无 admin；admin 需 0600 owner config；插件固定 dsh-main 且不读 `DSH_MIND_ENTRY`（含测试/代码检查）
- [x] journal 帧校验/链式哈希/checkpoint/损坏检测；torn tail 恢复；interior 拒绝（含测试）
- [x] 锁所有权/持有者存活/回收校验（含测试）
- [x] recall filters/time decay/graph（含测试）
- [x] consolidate 输入校验（含测试）
- [x] 工具层扩展 + 管理操作 owner CLI
- [x] 仓库 private
- [x] 测试 14/14；未触碰已安装插件/旧数据/旧仓库
