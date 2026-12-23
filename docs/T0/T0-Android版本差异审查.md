# T0 Android 版本差异审查：DSH Android 0.3.0 vs 0.5.2

- 日期：2026-12-23
- 性质：只读源码差异审查；未修改任何代码、未构建、未在设备上安装 0.5.2。
- 左基线（运行态）：tag `v0.3.0`，commit `c5cd3ccbf942500312fc36e43e3de58308be6fc9`，versionCode 26。
  目录：`t0-audit/dshapp-v030/`（已完整检出，332 个文件）。
- 右候选：工作区 `HEAD` `d72735eb3800cdf4c22c83ee2faafa7688c8dc19`（2026-11-21），versionCode 116 / versionName 0.5.2。
  目录：`/data/user/0/com.dsh.android/files/termux/tmp/DSHAPP`（765 个文件，`git status` 干净）。
- 提取方式：`git ls-tree -r HEAD` 逐文件 blob-hash 对比；相同 blob 判为纯移动（rename），不同判为修改。完整清单见 `t0-audit/v030-v052-diff-manifest.tsv`（742 条非相同项）。

---

## 0. 结论摘要

1. **这不是小版本补丁，是一次模块化重构。** 0.3.0 是单 `:app` 模块、49 个 `.kt`（37,310 行）；0.5.2 拆成 13 个 Gradle 模块，203 个 `.kt`（54,225 行），另有 199 个 JS/MJS 文件（0.3.0 为 68 个）。文件级差异：`A 559 / D 126 / M 57`，另有 45 个仅移动未改（`v030-v052-diff-manifest.tsv`）。
2. **构建基线不变**：Gradle 8.13、AGP 8.8.2、Kotlin 2.0.21、compileSdk 35、minSdk 26、targetSdk 28、Java 17 两版一致。新增 `com.android.library` 插件与模块。
3. **与桌宠/心智直接相关的好消息**：
   - 三个信箱的核心语义**没有改变**（`bubble-cmd/result/state` 的文件名、id 配对、250 ms 轮询、state 读后删都保留）。
   - 0.5.2 的 `bubble` 工具插件新增**同一信箱内命令串行化**（`commandGates`），修复了 0.3.0 并发工具调用互相覆盖 cmd/result 的问题。
   - 0.5.2 的 `dsh-android-pet` 插件与 0.3.0 **逐字节相同**。
   - `FloatingBubble` 的桌宠相关 API（`applyRunStateToActive`、`applyActionToActive`、`pushStatusToActive`、`currentAppearanceJson`）全部保留；新增 `applyBalanceToActive`。
4. **与整合相关的变化**：
   - 悬浮球代码从 `app/.../Bubble*.kt` 迁到独立模块 `:feature:bubble`，`FloatingBubble` 拆分出 Controller/Presenter/Player 等（新增 15 个类）。
   - 内置插件安装从“每个插件单独 ensure + overlay”改为 **BuiltinPluginBundles（14 个旧 Android 组件只做迁移 + 3 个顶层 bundle：`android-bundle`、`core-memory`、`preset-razor`）**，状态落在 `$DSH_HOME/.builtin-plugins`。`bubble-tool`、`pet-bridge` 仍作为旧组件清单条目存在，但“不再独立登记到运行时”。
   - 信箱启动点从 `EngineManager.start()` 改为 `DshApplication.onCreate()` 里通过 `EngineCommandMailboxes` 回调（由引擎启动流程调用 `commandMailboxes.start(dshHome)`）。
   - 设置界面改由新插件 `dsh-android-mobile-settings` 承载（含“悬浮球外观”分节）。
5. **风险**：0.5.2 未在本机构建、未在真机验证，且重构面很大（`EngineManager` 9431→1906 行），并新增相机/音频权限、维修助手、浏览器、无障碍服务等与 M1 无关的能力。若要选 0.5.2，必须补真机构建与回归验证，并把无关功能隔离在 M1 范围外。

**建议（待主人确认）**：以 **0.5.2 源码为整合基线**（模块边界清晰、并发缺陷已修、有单元测试），但先完成：① 在具备 SDK 的机器构建 0.5.2 APK 并在真机跑通桌宠/信箱；② 验证从 0.3.0 的 `$DSH_HOME`（旧插件目录、`.builtin-plugins` 未存在）升级迁移；③ 明确不把维修助手/浏览器等新功能纳入 M1。若无法完成构建验证，则退回 **0.3.0 运行态基线**，并在其 `feature` 雏形之外手工做最小移植。

---

## 1. 项目结构与构建差异

| 项 | 0.3.0 | 0.5.2 |
|---|---|---|
| `settings.gradle.kts` | `include(":app")` | 13 个模块：`:app, :core:contracts, :core:logging, :runtime:termux, :runtime:engine, :platform:privilege, :web:contract, :web:host, :feature:browser, :feature:bubble, :bridge:transport, :repair:contract, :repair:assistant` |
| Gradle wrapper | 8.13 | 8.13 |
| AGP | 8.8.2 | 8.8.2（新增 `com.android.library`） |
| Kotlin | 2.0.21 | 2.0.21 |
| compileSdk / minSdk / targetSdk | 35 / 26 / 28 | 35 / 26 / 28 |
| Java / jvmTarget | 17 | 17 |
| versionName / versionCode | 0.3.0 / 26 | 0.5.2 / 116 |
| Kotlin 文件/行数（仓库内） | 49 / 37,310 | 203 / 54,225 |
| JS/MJS 文件数 | 68 | 199 |
| 单元测试 | `app/src/test` 不存在 | 新增 `feature/bubble/tests/bubble.test.mjs`（9 个 Node 用例、60 个 Kotlin 行为场景）与 `app/src/test/...`（2 个 Kotlin 测试） |
| 插件目录 | 顶层 `mobile-ui-plugin/`、`core-memory-plugin/`、`market-plugin/` 等 | `plugins/android/components/`（14 个组件）、`plugins/android/bundle/`、`plugins/standalone/`、`remote-plugin/` |
| 源码规模（关键文件） | `EngineManager.kt` 9,431 行；`MainActivity.kt` 3,866 行 | `EngineManager.kt` 1,906 行；`MainActivity.kt` 3,513 行 |

构建依赖与 SDK 版本未升级；本次差异审查不等于构建验证（本机缺 SDK，仍未构建）。

---

## 2. 悬浮窗 / 桌宠表现层（`:feature:bubble`）

### 2.1 结构变化
- 0.3.0：`app/src/main/java/com/dsh/android/` 下 `BubbleAppearance.kt`(1529)、`BubbleCommandBridge.kt`(266)、`BubbleFrames.kt`(554)、`BubblePhysics.kt`(366)、`BubbleShapeDrawable.kt`(219)、`BubbleStatusImages.kt`(301)、`BubbleTouchFrame.kt`(44)、`BubbleVideoLayer.kt`(346)、`BubbleVideos.kt`(276)、`FloatingBubble.kt`(3971)。
- 0.5.2：全部迁到 `feature/bubble/src/main/java/com/dsh/android/bubble/`，同名文件仍在但内容改动（`BubbleAppearance` 1529→883，`FloatingBubble` 3971→4452），并新增 15 个类：
  `BubbleA11yService`、`BubbleActionController`、`BubbleAppearanceParser`、`BubbleAppearanceStore`、`BubbleBalancePresenter`、`BubbleContentAnimator`、`BubbleController`、`BubbleFramePlayer`、`BubbleGeometry`、`BubbleHostPorts`、`BubbleImePreferences`、`BubbleMotionController`、`BubbleStatusPresenter`、`BubbleTranscriptRenderer`、`ShakeDetector`，以及 UI 辅助 `BalanceBadgeView`、`ImeProbe`、`KeyboardAvoid`。
- 没有新增独立的“桌宠引擎”；桌宠仍等于 悬浮球 + `dsh-android-pet` 状态桥。0.5.2 只是把 0.3.0 的巨型 `FloatingBubble` 拆成控制器/展示器/播放器。

### 2.2 外观字段变化（`BubbleAppearance`）
- 0.3.0 的 47 个字段全部保留。
- 0.5.2 新增 8 个字段：`edgeImage`、`edgeWidth`、`edgeHeight`、`edgeOpacity`、`edgeAnchor`（贴边收起后的可编辑“边缘条”）、`imeFlingEnabled`、`shakeEnabled`、`balanceBadge`。`BubbleAppearance.kt` 约 93-180 行。
- 运行状态集合两版一致：`RUN_STATES = idle/thinking/working/waiting/error/result/success`（0.3.0 `BubbleAppearance.kt:368`；0.5.2 同文件 `:481`）。

### 2.3 桌宠相关 API 兼容性
0.5.2 `FloatingBubble.kt` 保留：
- `applyAppearance(json)`、`currentAppearanceJson()`、`pushStatusToActive(text,durationMs,sticky)`、`applyActionToActive(action)`、`applyRunStateToActive(runState, action)`（0.5.2 行号 551/688/613/631/675）。
- 新增 `applyBalanceToActive(BalanceSnapshot)`（0.5.2 第 666 行）。
0.3.0 的这些方法签名未变，因此现有 Node 侧 `bubble` 工具与状态桥的调用面不受破坏。

### 2.4 新增能力（可能影响 M1 行为面）
- 边缘条（edge sliver）可配置图、宽、高、透明度、垂直锚点（插件文档与 `BubbleAppearance` 字段）。
- 余额徽标（`balanceBadge` + `BubbleBalancePresenter`）。
- 输入法键盘避让、IME 甩动（`BubbleImePreferences`、`KeyboardAvoid`、`ImeProbe`）、摇一摇检测（`ShakeDetector`）。
- 无障碍服务 `BubbleA11yService`（新服务；0.5.2 `feature/bubble/src/main/AndroidManifest.xml`）。
- 0.3.0 中部分 `FloatingBubble` 的函数在 0.5.2 不再存在（如 `renderItem`、`scheduleMove`、`scheduleChain`），由 `BubbleActionController` 等承接；**行为等价性未做逐行验证**，0.5.2 自带的 60 个场景测试覆盖了动作优先级、链式动作、转向、拖拽避让等（`feature/bubble/tests/README.md`）。

---

## 3. 信箱通信差异

### 3.1 `BubbleCommandBridge.kt`（0.3.0 266 行 → 0.5.2 364 行）
逐段 diff 后确认：
- **未变**：文件名常量（`bubble-cmd.json`/`bubble-result.json`/`bubble-state.json`）、250 ms 轮询、`pollState` 读后删、cmd 的 `id` 必填、`get/set/notify/state` 分支、`writeResult` 先写回执再删 cmd、result 的 `tmp + rename` 兜底、4 s 超时（在 Node 侧）。
- **新增**：
  - `BALANCE_FILE = "bubble-balance.json"`（第 81 行附近）与 `pollBalance()`：读 `{wallets, bonusWallets, costLast, costSession, at, error}` → `BalanceSnapshot` → `FloatingBubble.applyBalanceToActive`，读完删除；解析失败不删。
  - `pollOnce()` 外层 `try/catch(Throwable)` 兜底（内层照旧），避免单次异常导致定时任务终止。
- **结论**：0.3.0 揭示的“无可靠事件队列/单槽/无幂等”问题在 0.5.2 **仍然存在**；0.5.2 没有新增事件队列。

### 3.2 `dsh-android-bubble` Node 插件（0.3.0 1341 行 → 0.5.2 1394 行）
diff 结果：
- **新增命令串行化**：`const commandGates = new Map()`，同一 `home` 的 `sendCommand()` 依次排队执行（`previous.then(run)`，异常也释放）；这解决了 0.3.0 中并发工具调用互相覆盖 cmd/result、`unlink` 删别人回执的问题。这是对 T3 最重要的利好消息。
- 新增外观字段 `edgeImage/edgeWidth/edgeHeight/edgeOpacity/edgeAnchor` 与 `edgeFile`（读图失败明确报错）；`size` 上限 160→320。
- `sendCommand` 的 4 s 超时、60 ms 轮询、id 配对逻辑未变；超时仍不自动重试。

### 3.3 `dsh-android-pet` Node 插件
- 0.5.2 `plugins/android/components/dsh-android-pet/lib/index.js` 与 0.3.0 `mobile-ui-plugin/dsh-android-pet/lib/index.js` **diff 为 0**（逐字节相同）。
- 因此 state 通道仍是：订阅 `session/event` → 120 ms 节流合并 → 写 `{state,at}` → 原生读后删；无 ACK、无 ID、无重放。**仍然不是事件队列**。

### 3.4 启动/生命周期变化
- 0.3.0：`EngineManager.start()` 内 `BubbleCommandBridge.start(dshHome)`（旧 `EngineManager.kt:6857`）。
- 0.5.2：`DshApplication.onCreate()` 调用 `EngineManager.initialize(EngineCommandMailboxes { home -> BubbleCommandBridge.start(home); LogCommandBridge.start(home); SystemBarCommandBridge.start(home) }, ...)`（`app/src/main/java/com/dsh/android/core/DshApplication.kt:116-123`），引擎启动流程内 `commandMailboxes.start(dshHome)`（`runtime/engine/.../EngineManager.kt:1217`）。
- 两版都只 start、不 stop。

---

## 4. 插件管理差异

- 0.3.0：`EngineManager` 里每个插件一对 `ensureXxx()` / `writeXxxPatch()`（`ensureBubbleTool` 3697 行、`ensurePetBridge` 4202 行等），把 APK 里的 `<plugin>.zip` 解到 `$DSH_HOME/<dir>/`，再生成 `*.patch.yml` 叠加到 Cordis；插件包各自独立登记。
- 0.5.2：新增 `runtime/engine/src/main/java/com/dsh/android/engine/BuiltinPluginBundles.kt`（293 行）、`BuiltinPluginBootstrap.kt`（内置 Node 脚本）、`BuiltinPluginUpdatePatch.kt` 与 `constants/BuiltinPluginMetadata.kt`：
  - `LEGACY_ANDROID_PLUGIN_COMPONENTS`（14 项，注释“只用于旧出厂组件迁移，不再独立登记到运行时”），其中包含 `bubble-tool`、`pet-bridge`；
  - `BUILTIN_PLUGIN_BUNDLES` 只登记 `android-bundle`、`core-memory`、`preset-razor`；
  - 状态目录 `$DSH_HOME/.builtin-plugins`（`ensure.stamp`、`plan.json`、`request.json`、`<id>.json` 标记）；
  - 通过引擎自己的 `initProfile` / `PROFILE_TEMPLATES` 初始化 profile（`profiles/web`），带“引擎版本戳”短路；`link:` 依赖指向 `$DSH_HOME/node_modules`；用户安装的包优先，不强行覆盖。
- 对 M1 的影响：0.5.2 把内置插件收拢为一个 `android-bundle` 顶层包；整合时必须按这一套（bundle 元数据 `dsh.android.builtinId`）走，不能沿用 0.3.0 的 per-plugin patch 方案。旧 `$DSH_HOME` 的迁移由 `legacyDir/legacyPatch/legacyMarker` 字段兼容，具体行为在本机未验证（未安装 0.5.2）。

---

## 5. 设置界面差异

- 0.3.0：设置在 `dsh-android-mobile` 插件（`mobile-ui-plugin/dsh-android-mobile/lib/client.js` 7,214 行）里；`MainActivity.kt` 负责 WebView 装配与原生设置入口。
- 0.5.2：
  - 新增独立插件 `plugins/android/components/dsh-android-mobile-settings`（`lib/index.js` 350 行 + `src/...`），通过 `settings.section` 槽位注册分节：悬浮球外观（`src/bubble/section.js`、`appearance-panel.js`）、特权状态（`privilege/section.js`）、日志、联系等；
  - `dsh-android-mobile` 拆成 `src/` 模块（`layout.js`、`shell.js`、`settings-navigation.js`、输入与样式模块等，合计约 5,056 行 JS），`MainActivity.kt` 迁到 `app/.../ui/MainActivity.kt`（3,866→3,513 行）；
  - 0.5.2 `MainActivity.kt` 仍管理 WebView 与页面桥（`BubblePageBridge.kt` 等新文件在 `app/.../ui/`），设置分节不再由巨型客户端单文件承担。

---

## 6. 其他新增/移除（与 M1 范围相关度低，但会影响体积与权限）

- 新增 Gradle 模块：`repair:contract`、`repair:assistant`（维修助手；`app/.../repair/` 新增大量类）、`web:contract`、`web:host`、`feature:browser`、`feature:browser-pane`、`bridge:transport`、`platform:privilege` 等。
- 新增内置插件：`dsh-android-balance`、`dsh-android-host-bridge`、`dsh-android-browser`、`dsh-android-browser-pane`、`dsh-android-mobile-settings`、`dsh-android-market` 等（`plugins/android/components/`）。
- 清单权限新增：`android.permission.CAMERA`、`android.permission.MODIFY_AUDIO_SETTINGS`，以及自定义 `${applicationId}.permission.REPAIR`（0.3.0 没有）。新增组件/服务：`RepairAuthorizationActivity`、`RepairChangeApprovalActivity`、`RepairProvider`、`RepairTaskService`、`RepairValidationService`、`BubbleA11yService`（`app/src/main/AndroidManifest.xml` 与 `feature/bubble/src/main/AndroidManifest.xml`）。
- 移除的旧文件：`app/src/main/java/...` 下大批类迁到模块（非删除功能）；`mobile-ui-plugin/`、`*-plugin/` 顶层目录改由 `plugins/` 承载。完整 742 条见 `v030-v052-diff-manifest.tsv`。

---

## 7. 回归风险与验证建议

| 风险 | 证据/影响 | 建议验证 |
|---|---|---|
| 未构建/未真机 | 0.5.2 无 APK 产物；本机无 SDK | 在有 SDK 的机器构建 0.5.2，真机安装并走 `bubble` 命令、state 通道、桌宠点击 |
| 巨型重构回归 | `EngineManager` 9,431→1,906 行；`FloatingBubble` 拆成 15 个类 | 跑 `feature/bubble/tests/bubble.test.mjs`（需 JDK 17+Kotlin 2.0.21）；真机比对动画/拖拽/贴边/键盘避让 |
| 插件机制迁移 | `.builtin-plugins` + `android-bundle` 是全新路径 | 用 0.3.0 的 `$DSH_HOME` 升级到 0.5.2，确认 bubble/pet 插件仍被加载、旧 patch 不残留冲突 |
| 启动时序变化 | 信箱 start 从 EngineManager 挪到 DshApplication 回调 | 验证首条 `bubble` 工具调用不回执超时；验证引擎启动前状态不丢 |
| 新权限/新服务 | CAMERA、MODIFY_AUDIO_SETTINGS、REPAIR 权限、无障碍服务 | 确认这些是否只为 0.5.2 其他功能所需，不进 M1 范围 |
| 运行态差异 | 当前手机仍是 0.3.0；0.5.2 只在源码 | 若选 0.5.2，记录“运行态 0.3.0 → 计划基线 0.5.2”的升级步骤与回滚（APK 备份已存 `/sdcard/Download/dsh-base-0.3.0.apk`） |
| 代码行数/构建体积 | 9,431→1,906 的 `EngineManager` 拆分、13 模块、203 kt | 记录 APK 体积增量；确认 M1 不需要引入 repair/browser 模块的运行时路径 |

---

## 8. 建议基线（供主人确认）

**推荐候选：0.5.2**，理由（按重要性）：
1. 信箱相关缺陷已在插件侧修复（命令串行化），且信箱核心语义与 0.3.0 一致，迁移成本可控。
2. `feature:bubble` 已是独立 Gradle 模块，分离清楚，适合后续 T4 集成与测试。
3. 有真实的测试夹具（60 个 Kotlin 行为场景）与更清晰的 `EngineManager`/`BuiltinPluginBundles` 边界。
4. 构建基线（SDK/AGP/Kotlin/Java）未变，不要求升级工具链。

**选择前的前置条件**：
- 先在具备 Android SDK 的机器完成 0.5.2 原始构建并真机验证；本机缺 SDK，当前不能把“推荐”当成已验收。
- 验证 0.3.0 → 0.5.2 的 `$DSH_HOME` 升级路径（尤其 `.builtin-plugins` 与旧 `*.patch.yml`）。
- 明确 M1 排除 repair/browser 等新增功能，避免把 0.5.2 的全部变更带入范围。

**备选：0.3.0（运行态）**：基线确定、无需迁移，但需自行补并发修复与模块化拆分，长期成本更高；且 0.3.0 没有 0.5.2 的测试夹具。

**未知**：0.5.2 未构建，无法给出 APK 大小或运行验证结论；0.3.0 的 APK 与本 tag 的方法级一致性仍未证明。

---

## 9. 证据文件

- `t0-audit/v030-v052-diff-manifest.tsv`：全量文件级差异（A/D/M/R，742 条）
- `t0-audit/vdiff_added.txt`、`vdiff_removed.txt`、`vdiff_changed.txt`、`v030_v052_renames.txt`：分类列表
- `t0-audit/dshapp-v030/`：0.3.0 完整源码（tag v0.3.0，commit c5cd3cc）
- `/data/user/0/com.dsh.android/files/termux/tmp/DSHAPP`：0.5.2 工作区（HEAD d72735e，git status 干净）
- 关键对照文件：
  - `feature/bubble/src/main/java/com/dsh/android/bubble/BubbleCommandBridge.kt`（0.5.2） vs `dshapp-v030/app/src/main/java/com/dsh/android/BubbleCommandBridge.kt`
  - `feature/bubble/tests/README.md`（测试夹具说明）
  - `runtime/engine/src/main/java/com/dsh/android/engine/BuiltinPluginBundles.kt`、`BuiltinPluginBootstrap.kt`、`constants/BuiltinPluginMetadata.kt`
  - `plugins/android/components/dsh-android-bubble/lib/index.js` / `dsh-android-pet/lib/index.js`
  - `app/src/main/java/com/dsh/android/core/DshApplication.kt`
