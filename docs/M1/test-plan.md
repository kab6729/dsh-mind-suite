# test-plan

- M1 设计稿；**未执行测试**。M2/M3 实施时按本计划验收；不得用“测试文件存在”代替执行结果。
- 对象：Mind Suite M2 实现 + M3 隔离迁移 + Android 0.3.0 桥协同。
- 原则：真实执行；记录命令/环境/输入/输出/结果；失败/跳过不得冒充通过；迁移/权限/故障测试必须在隔离副本或测试沙箱（不得使用生产数据做破坏性测试）。

---

## 1. 测试环境与夹具

| 项 | 要求 |
|---|---|
| 运行态隔离 | 测试用 `$DSH_HOME_TEST` 临时目录（复制 T0-B 备份的精简夹具/合成夹具）；不写真实 `$DSH_HOME` |
| 夹具 | (a) 空 character；(b) 迁移样本（xiyue 57/99/14/44 的脱敏副本 + global 1 + 根级 35/68/5）；(c) 敏感/受限记录；(d) 多入口（dsh-main/android-pet/qq-private-test/bilibili）；(e) 旧格式损坏/悬空边样本 |
| 时钟/随机 | 可注入时钟（Kotlin/Node 均注入）与随机源；`heart.js` 的随机分支（如有）必须可固定种子，确保情绪衰减/巩固可复现 |
| 模型 | 默认 mock/本地规则；模型类测试单独用可控 provider（不把真实 key 写入测试） |
| Android | 桥协议用模拟文件系统测试（同一协议）+ 真机阶段另测（0.3.0） |
| 记录 | 每项记录：命令、退出码、通过/失败/跳过、持久化证据（文件/journal） |

---

## 2. 分层测试

### 2.1 单元测试
- 模型校验：id 格式、必填、枚举、长度上限（拒绝不截断）、`version` 递增、`classificationStatus` 与 `type` 一致性、`privacyScope=entry` 必须有 `sourceEntryId`、`summaryOf` 必须引用存在记录。
- 状态机：archive/restore/corrected/merge/expired/pending 的合法转换；非法转换 `E_CONFLICT`；`delete` 只软删且仅 owner。
- 修订：update/classify/revise 产生新版本 + revision；旧版本可读（有权限）；`expectedVersion` 不匹配 → `E_VERSION_MISMATCH`。
- 关系：relate 端点校验、重复 → `E_DUPLICATE`、unlink 只改 state；旧边一律 `related_to`。
- 冲突：detect 产生 open；resolve 不改正文、不删旧；状态/证据写入。
- 检索：权限过滤在打分前；find 过滤语义；时间/类型/标签/来源/状态；稳定排序；空结果。
- 幂等：所有写操作缺 key → `E_VALIDATION`；同 key 同载荷重放返回首次结果（含 revisionId）且不重复写；同 key 不同载荷 → `E_CONFLICT`；30 天记录持久化。
- 情绪/衰减：固定时钟下 `heart.js` 数值与既有实现一致（基准向量）；`recall` 不再触发任何写入。
- 角色渲染：Persona 四层/override/version（M4 前可先接口测试）。

### 2.2 集成测试（Memory + Store + Core）
- `remember → read/find/recall` 端到端；索引可重建（删除 indexes 后重建一致）。
- 审计：revision/access log 内容与脱敏（不含正文/凭据）。
- 共享：propose → approve → shared 可见（允许入口）→ 源入口私有仍不可被他入口读 → revoke 后不可读、缓存/摘要失效、源记录不变。
- 事件→模块：同事件只调一次模型（mock provider 计数=1）；Memory/Emotion/Relationship 使用同一 `AnalysisResult`。
- 模块数据所有权：其他模块/适配器直接写 memory 文件应不可能（API 层无入口；代码审查 + 测试）。

### 2.3 权限测试矩阵（必须逐格覆盖 `access-matrix.md`）
- 无 ctx/未注册 entry/伪造 permissions/缺 characterId → `E_UNAUTHORIZED`，**不得回落 xiyue**。
- entry 只能读自身 entry + shared + system；跨 entry 读取 → `E_NOT_FOUND`/`E_FORBIDDEN`（按约定）；`allowedScopes` 收紧生效。
- 写入越权：entry 写 shared/system/他人 entry → `E_SCOPE_DENIED`/`E_FORBIDDEN`。
- share 状态机：谁可 propose/approve/reject/revoke；restricted 不可 propose/approve（除 owner 明确批准）。
- 旧 HTTP 路由：匿名请求 401/403；带有效 ctx 才按矩阵；`/node forget`、`/config`、`/consolidate`、`/apply` 不得匿名成功。
- 迁移/导出/备份/rollback 仅 admin/owner；审计可查。
- 模块权限：Reasoning 等不能读其他入口私有；不能写 Persona/Emotion。

### 2.3.1 越权泄露专项（必须断言“全链路无泄露”）
- 拒绝不只检查返回码：还要断言 **结果列表、snippet、摘要、节点文本、关系端点、图查询结果、缓存、检索索引、统计数字、导出内容** 均不包含无权记录的 id/片段/派生内容（用随机标记串探针）。
- 共享撤回后：源记录不可读；shared 记录、派生摘要、缓存、搜索索引、时间线、图关系、统计计数均不再泄露；重新检索/重建索引后结果一致。
- `sensitivity=restricted`：entry 上下文的 read/find/recall/timeline/review/graph/stats 与模型调用输入均无该记录；owner/admin 可见并有审计。
- `quarantine`：任何普通入口均不可读（无 allowlist 例外）；只有 owner/admin 的 `migration.review` 放行后，目标域角色才可见；放行前后分别断言。
- 权限拒绝审计记录存在且不包含正文。
- 无 ctx/未注册 entry/伪造 permissions：所有入口 API 均 `E_UNAUTHORIZED`，不回落 xiyue。

### 2.4 数据完整性测试（核心，对应方案 §11）
- 迁移前后逐节点文本字节一致；tags/level/source/created/updated/weight/hits/raw 原值在 legacy/字段中可对；边全部映射且端点存在；日记/原文柜逐行一致；根级遗留不丢。
- 非破坏式巩固：构造相似记录，consolidate 后原记录仍在（archived/supersededBy），正文/tags/source/时间/边/来源可追溯；无任何硬删除。
- 大数量（>5000 合成节点）：不截断、不丢记录；归档/冷层按策略，原记录可查。
- 摘要：生成的回链 `summaryOf` 有效；删除/撤回共享/归档不影响原文；I2 仍能取原文。
- 版本恢复：restore/revise/merge 后历史版本可查、可回滚视图；审计完整。
- 原始文件不变：迁移前后源文件 SHA-256 相等（只读检查）。
- 全文/原文检索：**逐条验证全部旧 ref**（不是抽样/只比数量）：旧路径 `seas/<sea>/chat/<sessionId>/<date>.jsonl` → v2 raw 的 session/date/物理行号 1:1；每行内容/字段/哈希与源行一致；空行/换行策略不得改变行号；`legacyRef` 可反查；上下文 span 读取一致。
- 创建即审计（B2）：`remember/diary.write` 后存在 version=1 记录 + `changeType=create` 的 revision，且 `revisionId` 返回一致；后续 update/classify/archive/restore/revise 的 version 与 revision 递增、旧版本仍可查。
- 关系创建/移除产生 relations 版本与事件，不写 MemoryRevision（与契约一致）。
- API 写操作缺 `idempotencyKey` → `E_VALIDATION`；同 key 同载荷重放 → 原结果不重复写；同 key 不同载荷 → `E_CONFLICT`。
- 数据计数：报告中的“差异=0”需逐项证明（不是只看总数）。

### 2.5 迁移测试（M3，在隔离副本）
- 步骤：重新备份 → 校验 → 建 staging → 转换 → 对账 → 功能验证 → 回滚演练。
- 用例：xiyue/global/根级/未知分类/unknown entry/source unknown/悬空边/重复 id/损坏行/空数据/重复执行（幂等）；每次输出 diff 报告。
- 验收：没有未解释差异；所有旧 id 可追踪；旧文件未改；无法分类清单完整；回滚后旧系统可用且哈希一致。
- **逐项对账口径**：节点按 id+content 哈希+legacy 字段逐条；边按 (from,to,type,weight,legacy.tag) 逐条；日记按源文件行号→记录 id 逐行；原文柜按 session/date/物理行号逐行；心潮索引按 sourcePath/sha256/lineCount/dataVersion；任何差异列出并阻断。
- **旧数据默认进 quarantine**；验证普通入口不可读；`migration.review` 放行后才进入目标域且写 revision/审计；放行错误/越权被拒。
- **ID 冲突**：构造跨文件重复 id → 迁移必须暂停并给出冲突清单（E_CONFLICT），不得自动选第一个/重编号；解决规则填写后才可继续。
- **日记语义**：Mind Diary（type=Diary 的 MemoryRecord）与 Heart Diary（只读视图，非 MemoryRecord）分别验证，不合并；统一检索视图带来源类型。
- **心潮索引失效**：修改源文件后索引变 `stale` 并可按需重建；不允许返回旧内容为当前；索引不进入 Memory 共享/导出。
- 切换演练：切换前备份 → 切活跃指针 → 冒烟（旧工具/HTTP/新 API/权限）→ 回滚 → 核对。

### 2.6 并发测试
- 同一记录两个并发 update（同一 expectedVersion）：恰好 1 成功、1 `E_VERSION_MISMATCH`；旧版本保留、无丢更新。
- 两个非同版本并发更新：顺序串行化后版本链完整、无覆盖丢失；以可复现脚本固定顺序/时间。
- 两个写入者争抢同一 character 写锁：一个成功、一个 `E_LOCK_TIMEOUT`（可重试）或排队成功；无半写/无重复。
- 读取/recall 与写并行：读不阻塞且不产生写（recall 不改变 weight/hits/updatedAt 的断言）。
- 多写者（模拟 FatFish 旧路径已禁用；写入仅经 API）并发 remember：无丢记录、版本/幂等正确。
- 读/recall 与写并行：读不被阻塞且不产生写；快照一致。
- 锁超时/持锁进程崩溃：可恢复、无死锁。
- 迁移/备份时的写锁行为。

### 2.7 故障恢复测试
- 进程在写中/写后/ACK 前崩溃：重启后记录完整（无半写）、事件重放不重复副作用。
- 损坏 JSONL 行/临时文件/缺索引：坏行隔离不丢（quarantine）+ 可重建索引；不静默跳过。
- 磁盘满/写失败：返回 `E_STORAGE`、不留下半记录、可重试幂等。
- 锁文件残留（持有者已死）：超时/回收策略（待验证设计细节）。
- deadletter/重试上限：可观察、可重放、不重复副作用。
- 磁盘写满/写失败：API 返回 `E_STORAGE`；无半记录；重试幂等（key 相同不重复）。
- ACK 丢失/重复 ACK：发送方仍持有 outbox；接收方幂等；最终 DONE 或 DEAD 明确；不重复处理。
- 发送端崩溃在 outbox rename 前/后、接收端崩溃在副作用前/后/ACK 前/后、发送端崩溃在删除 outbox 前后：逐点断言无丢消息、无重复副作用。
- 损坏文件：进入 quarantine 副本 + rejected ACK；不阻塞后续/不静默丢；quarantine 不自动清理。

### 2.8 Android 通信测试（0.3.0 适配）
- 协议：版本校验；消息 schema；seq/messageId/eventId 唯一；outbox/ack 路径与单一写入方。
- 正常：Android 点击/长按/拖动结束 → outbox → DSH 处理 → ACK；DSH expression → Android 应用 → ACK。
- 重复投递：同 eventId 多次 → 只处理一次（`duplicate` ACK）。
- 崩溃/重启：ACK 前崩溃 → 重启重放无重复；ACK 后发送方清理；异常残留文件处理。
- 重试/退避/最大次数/deadletter；版本不兼容 `unsupported_version`。
- 状态机校验：NEW/PENDING/DONE/DEAD 迁移与持久化顺序；cursor 对可重试失败队头阻塞、对 rejected/unsupported 跳过；ack 清理不早于 outbox 删除 + 宽限期；去重记录持久。
- deadletter/quarantine：terminal failure 移动/保留；owner/admin 可导出重放；不自动删除。
- 现有通道共存：`bubble-cmd/result` 仍工作；`bubble-state.json` 仅是快照，不被当事件；并发命令（回移 commandGates 后）正确。
- 真机（M7 阶段）：0.3.0 热启动/重启/断线重连；不丢点击；不重复情绪写入；表情状态与桌宠动画一致；性能。

### 2.9 性能与成本测试
- 指标：remember/read/recall/find 延迟（空/中等/大 fixture）；注入 token；recall 召回质量样例；索引重建时间；事件吞吐。
- 成本：同事件模型调用次数=1（除不同用户可见任务）；模型 token/耗时/缓存命中统计写入；预算超限降级不丢数据；I0/I1/I2 注入 token 上限。
- 断言：基础操作不依赖模型；模型不可用仍可读写（降级）；不因优化使功能测试通过率下降。
- 一次事件多模块共享分析：mock provider 计数=1（同一事件仅一次综合分析），各模块使用同一 `AnalysisResult`；Memory 写入按派生 `idempotencyKey` 幂等（同 eventId 重放不产生第二条记录）。
- 召回为纯读：recall 前后 record 哈希（除无写外）与 weight/hits/updatedAt 不变；仅 `reinforce` 变更并写审计。

### 2.10 兼容性测试
- 旧工具 `mind_*` 名称/参数/文本输出与旧 UI 基本兼容；`mind_recall` 不写数据；`mind_consolidate` 不删数据。
- 旧 HTTP 路径/响应兼容（在加鉴权前提下）；旧 `bindings.json`/profiles 可读（迁移后按兼容层）。
- `mind_find/mind_read` 旧 ref 可读。
- FatFish 旧直写路径在切换后不可写（若代码仍在则测试应失败，即要求已改道）。

---

## 3. 验收门槛（不通过不进入下一阶段）

**离线核心 Memory Gates（M2 完成判定；不依赖 Android SDK/真机）**

| Gate | 条件 |
|---|---|
| G1 单元/集成 | 关键单元 + API 集成测试全部通过；无未解释失败 |
| G2 权限 | 权限矩阵逐格通过；越权全链路无泄露；无默认回落；匿名 HTTP 写被拒 |
| G3 数据保护 | 非破坏式巩固/截断/合并/归档/版本/创建即 revision 测试通过；无硬删除路径 |
| G4 迁移 | 隔离副本逐项对账 0 未解释差异；旧文件哈希一致；回滚后旧系统可用且 v2 增量已保全/导出/校验 |
| G5 事件/桥（协议级） | 用模拟文件系统测试幂等/重试/崩溃恢复/ACK/版本；同事件 Memory 写入不重复；同事件模型调用一次 |
| G6 性能/成本 | 基线指标记录；基础操作无模型依赖；预算降级可用 |

**后续 Android/集成 Gates（不阻塞离线核心 Memory M2；在 M7/阶段验收要求）**

| Gate | 条件 |
|---|---|
| G7 Android 0.3.0 集成 | 真机安装/重启/断线/交互验证；新事件队列与旧盒子共存；不丢/不重复 |
| G8 Android 真机回归 | 桌宠点击/拖动/长按、动画/状态一致、性能 |

> M2 核心 Memory 的离线验收不得因缺 Android SDK 而被迫等待真机；Android 相关实现/验收在 M7 按 G7/G8 单独把关。完整 M1 最终验收仍需 G7/G8 通过。

## 4. 交付物（每阶段）

- 测试报告：环境、命令、用例、通过/失败/跳过、证据文件（json/日志/截图）。
- 失败归档：根因、影响、是否阻塞、修复/回退建议。
- 覆盖矩阵：本计划 §2 各节 ↔ 实际执行结果；未执行项明确标“未执行/无环境”，不得默认通过。

## 5. 测试数据隐私

- 不使用生产凭据；测试用合成数据或已备份数据脱敏副本；报告不包含原始记忆正文/凭据；测试临时目录结束后清理（保留报告）。
