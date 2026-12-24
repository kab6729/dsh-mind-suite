# D-07 宿主认证状态与外部依赖

- 状态日期：2026-12-24。
- 依据：对实际运行 DSH `0.2.1-rc.2`、DSHAPP `d72735e` 与参考版本 `0.2.2-rc.5` 的定点技术验证；版本差异以实际运行环境为准。
- 结论性质：架构状态记录，不代表宿主认证已经实现或已经通过生产验收。

## 1. 状态调整

D-07 分为三层，边界固定：

1. **Principal v1 协议**：保留。Ed25519、CanonicalJSON v1、签名字节序列、token 传输格式、`kid/iss/aud`、有效期、`jti` 和 nonce 语义不变。
2. **Mind Suite 插件侧**：保留并继续完善验签、规范化、有效期、nonce 防重放、session 绑定、角色/入口/主体权限和 fail-closed。
3. **Production 宿主签发与可信注入**：标记为 **External Dependency / Deferred Integration Gate**。当前 DSH/DSHAPP 基线没有可用的生产级签发与可信注入接口；该依赖不再阻塞 Memory、Persona、Emotion、Relationship、Reasoning、Behavior、Expression、Core 和 Android 通信等主体工作，但不能被描述为已接入或已验收。

## 2. 已确认的技术事实

- DSH 实际工具输入 `ToolExecutionInput` 没有 Principal 字段；`agent.id` 是 SessionId，不是认证用户或入口身份。
- 普通插件可以通过 `tools/pre-execute`、`tools/execute` 等 Hook 观察或拒绝调用，但 Hook 是普通插件层，不是宿主受信签发层。
- DSH 核心没有 `characterId`、`entryId`、`actorId` 的认证模型；`agentPreset` 是 composition/preset 标识，不是权限角色。
- DSHAPP 当前只有领域文件命令信箱（bubble/logs/statusbar 等）；文件所有权和同一 Android UID 不能证明调用来自宿主核心。
- 普通 Node 插件与 DSH 核心共享同一个 Node 进程和 Android UID；隐藏字段、私有文件、0600 文件权限和普通插件 API 不能形成对恶意插件的隔离边界。
- Android Keystore 即使能保护私钥，也不能单独解决“哪个真实工具调用请求签名”和“普通插件能否直接请求签名”的问题。
- 现有文件信箱可以作为**事件传输**的基础研究，不得作为身份签发或可信认证通道。

## 3. 安全目标分层

| 目标 | 内容 | 实现要求 |
|---|---|---|
| 等级 A：防止模型和普通参数伪造身份 | 模型参数、工具 arguments、请求 payload、调用方自行填写的 `source` 不能改变真实主体、入口、角色或权限 | 宿主签发 Principal；插件 Ed25519 验签；有效期和 nonce；sessionId 绑定；统一授权检查和失败关闭。这是 Production 的最低安全要求。 |
| 等级 B：防止恶意插件盗用身份 | 同一 Node 进程/同一 UID 下的普通插件不能读取、冒用或直接索取宿主角色的 Principal | 需要插件沙箱、独立进程/UID、宿主代执行或受控签名服务调用机制。不能宣称普通 Hook、隐藏字段、私有文件或 0600 权限实现了等级 B。 |

等级 A 的宿主签发尚未接入；等级 B 还需要宿主级隔离设计。两者都不改变 Principal v1 协议，也不允许插件自行签发。

## 4. 禁止路线

以下路线不得作为 Production 认证方案：

- 插件内部自签 Principal；
- 普通插件 Hook 模拟宿主签发；
- 普通 preload / monkey patch 代替宿主注入；
- 未认证文件信箱作为签名请求或响应通道；
- 仅把私钥放进 Android Keystore，但由任意 Node 插件提交任意 claims 请求签名；
- 用 Test 签发器、开发权限或测试密钥冒充生产认证；
- 用 `actorId`、环境变量、模型参数或 0600 文件权限代替宿主授权。

## 5. Production 接入所需的最小宿主能力

未来必须由宿主提供，且不得由普通插件替代：

1. DSH 工具调度核心在 `tools/pre-execute` 之前提供宿主内部执行身份钩子，读取真实 agent/session/call 上下文；
2. 宿主入口提供 `sessionId ↔ characterId/entryId/actorId` 的受信绑定；
3. 私钥由 Android/受信原生进程或独立受信宿主持有，按 Principal v1 签发；
4. 签名请求只能由宿主受信执行上下文发起，不能接受模型、普通插件或请求者提交的任意 claims；
5. 宿主返回的 token 通过受信注入路径进入 Mind Suite；普通插件不能任意调用签名服务或复用他调用的 token；
6. 若要求等级 B，还需插件沙箱、独立进程或宿主代执行等隔离能力。

当前未修改 APK、未实现上述接口、未进行 Production 接入验证。真实宿主认证的最终验证放在统一工程检查点 9；此前所有 Test/Development 结果只作为开发证据，不是生产认证。

## 6. 关联契约

- 运行模式与统一授权接口：`docs/M1M2/01-architecture-contracts.md` §3。
- 检查点顺序：`docs/M1M2/02-implementation-plan.md` §2。
- 差距与延期状态：`docs/M1M2/00-gap-analysis.md`。
