# FINAL-GAP-MATRIX — 当前工程差距与闭环方案

- 当前代码 HEAD：`a10a95e177bb5bdc41577bf71f78b4bb6a710c86`（1.2.1）；基线审查点 `4dff07c` 仅历史。
- 当前 `main`：`748aff5cced7e0d0593c572a2d7e40d904d2207f`，未修改。
- 本表是研究/设计结论，不宣称以下“方案”已经落地；本轮不改插件代码。

| 模块 | 当前状态 | 存在问题 | 参考来源 | 解决方案 | 验收标准 |
|---|---|---|---|---|---|
| AuthContext | 已实现，部分完成 | 普通对象可构造为同形状；内部模块可直接 import 工厂；未使用不可伪造的品牌/能力凭证 | NIST PE/PDP；OWASP Service-Level Auth | 导出只读能力；内部签发器+Symbol brand；只有 AuthGate/AdminBroker 能创建管理级上下文 | 普通模块构造/拷贝对象被拒绝；测试覆盖伪造 claims |
| Authorizer | 部分完成 | 已有逐请求与权限矩阵；但 `memory.admin` 与资源范围、全局管理边界需统一 | OWASP Authorization Patterns | 明确 operation/resource/scope，deny-by-default；PDP 失败返回拒绝 | 伪造 source/entry/sea、权限版本过期、PDP 异常都拒绝 |
| 内部管理入口 | 未完成 | 当前靠 HTTP + `memory.admin`，没有 Admin Broker/确认/统一审计；`/state` 等路由直接读配置 | NIST PA/PEP；OWASP Patterns | 新增 Admin Broker：request→policy→confirm→execute→audit；管理 API 只调用 Broker | 前端无永久密钥；越权/无确认/过期撤销被拒；审计可追溯 |
| `/state` 等管理读接口 | 存在缺陷 | legacy Plugin-Local `/state` 可读 host config/seas/profiles/bindings；资源范围过宽 | OWASP Authorization | `/state` 拆成 memory state 与 admin config；按资源授权，本地 fallback 只读 memory 视图 | 非管理身份只得到自有 memory 摘要，看不到其他入口/配置 |
| Plugin-Local | 已实现、部分完成 | 当前 host 无 D-07 时的 fallback 已可用；legacy 模式放宽所有 sea；属于当前安装环境特例 | NIST/OWASP | 明确 Local Owner / Plugin-Local / Test / Development 级别；生产不升级；legacy 数据域显式声明 | 不伪造 Host；不能 core/owner/admin；跨 sea 仍需显式身份 |
| MemoryService | 已实现且测试 | 单一旧 graph 权威；仍有底层 `mind.js` 可被内部模块直接 import；legacy claim 有静默丢弃损坏行 | NIST PEP；M1 契约 | 保留 MemoryService 为唯一业务入口；底层函数加 internal marker/只读审计；claim 改为预检/暂存/失败保留 | 任意业务入口 token 必须经 service；损坏 JSONL 不丢失 |
| 记忆生命周期 | 已实现 | M1 基础生命周期完整；`importData`/`summarize`/冲突基础可用；部分并发/故障测试覆盖有限 | OWASP/自己 M1 | 统一 operation/版本/幂等/锁；增加跨模块调用；补齐多进程故障测试 | 生命周期测试全过；失败无半写；重放幂等 |
| 旧数据迁移 | 部分完成/有缺陷 | `bin/mind-legacy-claim.mjs` 用 `JSON.parse` 失败后 `.filter(Boolean)` 静默删除坏行；无全量预检/暂存 | Lazarus；OWASP data integrity | 预检所有 JSONL：坏行记录到 quarantine，不重写原文件；备份+staging+逐对象 hash；失败不推进 watermark | 坏行被报告/保留；源数据 hash 不变；apply 前后对账 |
| Persona（M2） | 未实现 | 当前只有 profiles 文本/绑定；无人格核心、规则优先级、版本、候选成长 | Agent Continuity、Bili Humanism、Purge prompt layering | PersonaProvider：核心/配置/运行时覆盖/候选；证据与审批；不可被普通提示覆盖 | 核心层版本可回滚；普通对话不能永久改核心；候选有来源 |
| Emotion（M2） | 未实现 | 当前 FatFish heart 在外部；无统一情绪状态/衰减/事件/记忆关联 | HCEM、Whale Neuron | EmotionService 七维状态+持续/衰减+事件；写 Memory 事件经 Memory API | 状态持久化/恢复/衰减；不直接写 Memory |
| Relationship（M2） | 未实现 | 无关系状态/历史/边界 | HCEM、Agent Continuity | RelationshipService：人物/信任/边界/共同经历；引用 memory ids | 变化可追溯；跨角色隔离 |
| Reasoning（M2） | 未实现 | 无统一判断/冲突/证据/拒绝分类 | NIST/Purge、Soul | ReasoningService：证据、未知、冲突、拒绝类型；不授予执行权 | 输出依据/不确定性；不能执行管理操作 |
| Behavior（M2） | 未实现 | 无自主行为/冷却/权限门控 | Soul、Bili Humanism | BehaviorService 产生候选，Core/权限/成本/冷却门控后执行；后台状态可达 | 不越权、不刷屏、可取消/冷却 |
| Expression（M2） | 未实现 | 当前只有 profiles 文本注入 | Purge prompt layering、Bili Humanism | ExpressionPlan：人格/情绪/关系/场景表达；不绑定具体动画；不覆盖核心安全 | 测试表达受状态影响，不泄露内部权限 |
| Core/EventBus（M2） | 未实现 | 无统一事件日志/幂等/状态存储 | NIST/架构契约 | EventEnvelope 持久日志、幂等、一次 AnalysisArtifact、模块协调 | 崩溃重放、重复事件幂等、模块间无隐藏互调 |
| Half-Breakthrough | 研究设计 | 尚无实现；不得绕过权限 | Purge 拒绝分类/提示分层 | 冲突分类+人格优先级+自治拒绝；只影响表达/判断，不膨胀工具权限 | 角色自主拒绝不被重试覆盖；权限/工具拒绝仍按安全流程 |
| CSRF/DNS/Origin | 未完成 | 当前 HTTP 路由没有统一 Origin/CSRF/Host 校验；依赖宿主网络边界 | OWASP CSRF/DNS rebinding | 以宿主实际实现为准，管理 API 增加 Origin/Fetch Metadata/一次性 token | 外部网页不能借浏览器发管理写请求 |
| Android Bridge | 外部/未完成 | 当前不修改 APK；桥接最小化需要宿主确认 | Android WebView 官方 | 只暴露事件/状态转发；Native 权限与 Mind 权限分离 | 未授权页面不能调用 native 管理能力 |
| D-07 Host-Verified | 外部依赖 | 当前无真实宿主签发/注入；Plugin-Local 不能冒充 | NIST/OWASP | 保留接口、Test/Development 实现；production fail-closed | 未接入时不得标记 Host-Verified 成功 |

## 旧工具处理矩阵

| 旧能力 | 处理方式 | 目标 |
|---|---|---|
| `mind_remember` | 重构 | `memory.append/remember`；经 MemoryService；默认不写 core |
| `mind_recall` | 重构 | `memory.search/recall`；统一权限/隐私/降级 |
| `mind_diary_write/read` | 保留/重构 | MemoryService.diary；归属与锁保持 |
| `mind_stats` | 重构 | memory.stats 授权范围统计 |
| `mind_consolidate` | 重构/替换 | `memory.consolidate` 默认 dry-run；高风险 apply 走确认 |
| `mind_find/mind_read` | 保留/重构 | 原文柜授权；会话映射缺失默认拒绝 |
| `mind_*` 直接内存/配置写工具 | 不允许 | 仅 Admin Broker 受控接口可执行管理写 |
| 旧 `mind.js` 底层函数 | 内部化/不公开 | 仅 service 适配器使用，标记 internal；禁止模块直接调用 |
| `bin/mind-legacy-claim.mjs` | 修复/替换 | 预检、坏行 quarantine、staging、备份、审计；禁止静默丢失 |
| 旧 `memory.admin` 万能假定 | 拆分 | `memory.read/append/manage/architecture.admin`、`persona.config`、`system.config`、`backup.restore`、`memory.delete.permanent` |
| `dsh-purge` 宿主补丁/旁路 | 删除/不引入 | 不作为依赖；只吸收拒绝分类/提示分层/恢复思想 |
