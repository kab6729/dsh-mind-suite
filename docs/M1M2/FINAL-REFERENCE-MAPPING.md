# FINAL-REFERENCE-MAPPING — 内部管理系统与 M2 资料映射

- 研究基线：正式代码 `kab6729/dsh-mind-sea/m1`，实际 HEAD `a10a95e177bb5bdc41577bf71f78b4bb6a710c86`（本次研究未改代码）；历史审查点 `4dff07c`、`5ae5a45` 仅用于定位。
- 审查仓库：`kab6729/dsh-mind-suite/main`。
- 范围：只吸收机制和设计经验，不复制第三方代码；不将 `dsh-purge` 作为运行依赖。

## 1. NIST SP 800-207 Zero Trust Architecture

来源：https://csrc.nist.gov/pubs/sp/800/207/final ；PDF：https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-207.pdf

| 字段 | 研究结论 |
|---|---|
| 核心机制 | Subject/Resource/Policy/Request 分离；Policy Engine 做决策，Policy Administrator 协调策略和会话，PEP 在资源入口执行；决策与执行分离。 |
| Mind 适用场景 | 把 Authorizer 当 Policy Engine/PDP，把 MemoryService、管理 API、受保护资源入口当 PEP；内部管理请求由 Admin Broker 协调，不把 `admin` 布尔参数交给前端。 |
| 借鉴点 | 每次请求重新决策；资源范围与操作范围分离；执行入口必须在资源附近；内部模块只获得有限能力；审计与拒绝可追踪。 |
| 改造要求 | 当前 `AuthContext/Authorizer` 继续作为基础；新增品牌化 AuthContext（不可由普通对象伪造）、Admin Broker、按资源+操作授权、请求 ID/审计。PEP 只调用 Authorizer，不自行解释角色。 |
| 不照搬 | 不引入企业级 IdP、复杂策略语言、网络微分割或远程 PDP；Mind 是单机本地系统。 |
| 证据 | NIST SP 800-207 的 PE/PA/PEP 职责分离；OWASP Authorization Patterns 的 PDP/PEP 与 Service-Level Authorization。 |

## 2. OWASP Authorization Cheat Sheet

来源：https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html

- **Deny by Default、每请求校验、最小权限**：用于 `Authorizer`、MemoryService、管理 API、Persona/Emotion/Relationship 等模块；不能只在前端隐藏按钮。
- **检查实际后端执行路径**：所有写入必须经过 MemoryService 或 Admin Broker；底层 `mind.js` 仅作为受控存储适配器。
- **不能合并宽泛权限**：`memory.admin` 不等于 `memory.core.write`、`memory.delete.permanent`、`memory.architecture.admin`、`system.config`。
- **证据**：OWASP Authorization Cheat Sheet 的 Recommendations 条款与授权检查一致性要求。

## 3. OWASP Authorization Patterns Cheat Sheet

来源：https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Patterns_Cheat_Sheet.html

- **PDP/PEP 分离**：Authorizer 输出允许/拒绝和原因；MemoryService/管理 API 执行资源操作；Admin Broker 负责管理请求的确认、编排和审计。
- **Service-Level Authorization**：不仅检查 HTTP 路由，还在 MemoryService、PersonaService、EmotionService 等服务层重新授权；普通内部模块不能直接导入底层写函数。
- **失败关闭**：PDP 不可用、权限版本不匹配或上下文缺字段时拒绝；不能降级为“无权限限制”。
- **证据**：Authorization Patterns 中 Service-Level Authorization、PDP Deployment and Failure Behavior 章节。

## 4. OWASP CSRF Prevention

来源：https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html

- 当前插件 HTTP 服务没有统一的 Origin/Referer、Fetch Metadata、CSRF token 验证；`requireHttp` 只处理 Principal/权限。内部管理 API 不能只凭“本地请求”信任浏览器。
- 设计要求：状态变更接口同时要求可信来源/Origin 或 Fetch Metadata、SameSite/认证上下文和 AuthContext；CSRF 防护不能替代身份认证与权限授权。
- 证据：CSRF Cheat Sheet 的 Token-Based Mitigation、Fetch Metadata headers、Disallowing simple requests 章节。

## 5. OWASP DNS Rebinding

来源：https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/01-Information_Gathering/19-DNS_Rebinding

- 需要检查 DSH 本地服务实际监听地址、Host Header 验证、Origin 验证和是否可被外部网页跨站访问。
- 插件侧不能仅凭 `127.0.0.1` 或请求 URL 推断可信；管理 API 要校验 Host/Origin 并依赖宿主网络边界。
- 证据：OWASP WSTG DNS Rebinding 页面；DSH 宿主实现需要单独核对，不能只由插件推断。

## 6. Android WebView 官方安全资料

来源：https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges ；https://developer.android.com/develop/ui/views/layout/webapps/webview

- 重点：`addJavascriptInterface` 只应暴露最小 Native 能力；不可信页面不能调用高权限接口；WebMessage/MessageChannel 需要来源和权限校验。
- Mind 设计：Android 适配层只转发受控事件/状态；平台桥不能直接写 Memory、Persona 或管理数据；Native 权限不等于 Mind 内部权限。
- 本轮不重写 Android 宿主；以宿主实际接口和最小桥接为边界。

## 7. dsh-purge-community 实际源码研究

- 仓库：https://github.com/wutao1752036681/dsh-purge-community
- 当前克隆版本：`package.json` 版本 **1.2.3**（研究时 `main` 当前版本；用户历史使用版本 1.7.26 不在当前克隆树中，旧版本结论必须重新核对，不能直接把历史行为当当前行为）。
- 许可证/归属：仓库 `LICENSE` 为 MIT，`ATTRIBUTION.md` 提供来源说明；研究不直接复制源码，只吸收机制。

| 机制 | 源码证据 | 是否吸收 | Mind 方案 |
|---|---|---|---|
| 拒绝分类/重试 | `lib/continue-retry.js`：`PERMANENT_CODES`、`NO_CONTINUE_CODES`、`isUserAbort`、`shouldAutoContinue`、`shouldAutoRetry` | 吸收分类思想 | Reasoning 区分角色拒绝、权限拒绝、技术故障、用户取消；角色自主拒绝不自动重试。 |
| prompt 注入/组装 | `lib/index.js` 的 `system-safety`/`system-prompt/assemble` 挂点、`lib/prompt-verdict.js` 的 clean/dirty/foreign/unreadable 状态机 | 吸收状态和冲突记录 | Expression/Persona 维护“核心规则—宿主规则—临时提示”的优先级与冲突记录；不修改宿主文件。 |
| Hook deny/ask 旁路 | `lib/hooks-deny.js`：HOOK_DENY_PATCH_IDS、REVERSES、`DENY`/`ask` 绕过补丁 | 不吸收 | 不绕过宿主权限和真实 Hook；仅记录拒绝类型并走用户确认。 |
| 宿主补丁/备份/回滚 | `lib/core.js`、`lib/reapply.js`、`lib/apply-lock.js`、README“工作原理/还原” | 只吸收备份/状态/恢复框架 | 不补丁 DSH 宿主；只对自己的 Mind 数据做带 manifest 的备份、回滚和状态探测。 |
| prompt 所有权与恢复 | README 的 `prompt-inject.md`、加密默认、官方更新后重应用 | 吸收版本/来源分层 | Persona 分层：核心人格、配置版本、运行时覆盖、候选成长；每层有来源/审批。 |
| 审批与安全护栏 | README“可靠性与安全护栏”“Surface 控制面” | 吸收确认与审计原则 | Admin Broker 对高风险操作要求一次性确认和审计；权限不能由 AI 自行声明。 |

**明确禁止**：不把 host patch、hooks deny bypass、自动覆盖宿主安全限制、直接改宿主文件或绕过真实权限作为 Mind 核心机制；不将 purge 作为依赖。

## 8. 已有 13 个参考项目

`REFERENCE-SOURCES.md` 已建立 13 项目源码索引。本研究只补充内部系统/M2 的收敛结论：

- DSH Soul → ACT-R 激活度、图扩散、Recall Cues、Dream；用于 Memory/Reasoning，不新建第二认知状态库。
- Whale Neuron Memory → 规则优先抽取、冲突分类、联想召回；用于 Memory/Reasoning。
- HCEM → 多域生命周期、清晰度、重要性、情绪关联；用于 Emotion/Relationship/Memory。
- Agent Continuity → Persona 连续性和状态分层；用于 Persona/Core。
- Bili Humanism → 来源证据、原文追溯、人格候选审核；用于 Persona/Expression。
- Sense Now → 证据时间戳/上下文覆盖；用于 Reasoning/Memory。
- Flash Presets → 认证、锁、状态、验收；用于 Auth/存储/测试。
- Lazarus → 只读扫描、恢复核对；用于迁移工具（必须修复静默丢弃损坏行问题）。
- 其余项目按既有文档融合定位；不重新下载或重研。

## 9. 研究结论

内部管理系统的可信性来自“入口执行器 + 逐请求 PDP + 资源范围 + 审计”，不是前端隐藏或万能 admin。M2 模块应共享 Memory/Core/EventBus，任何人格模块都不能直接写底层存储或获得系统管理权限。Purge 的可吸收价值是拒绝分类、提示分层、状态/恢复和确认流程；不可吸收的是宿主补丁和权限旁路。
