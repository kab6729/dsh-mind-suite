# M1 旧原文柜 / 旧工具兼容（下一项定点）

- 目标：补齐此前标为未完成的「旧工具兼容性 / raw chatlog 原文柜接口」。
- 范围：只读兼容旧 L3 原文柜与 `mind_find` / `mind_read` 工具语义；不改旧归档、不迁移、不改 v2 服务接口行为。
- 修改：`lib/chatlog.js`（新增/安全加固）、`lib/index.js`（`mind_find`/`mind_read` 工具适配）、`test/chatlog.test.mjs`（新增/安全与大小写用例）、`README.md`。

## 实现

- 原文柜路径保持旧格式：`$DSH_HOME/mind/seas/<sea>/chat/<sessionId>/<YYYY-MM-DD>.jsonl`，行字段 `时间/侧/序号/内容`。
- `findChat(dshHome, sea, {query,from,to,sessionId,limit,offset})`：返回旧 ref `YYYY-MM-DD:line:sessionId`；多词命中排序、未命中词提示、日期/会话/分页过滤与旧实现一致；不写文件。
- `readChat(dshHome, sea, ref, span)`：按旧 ref 读取前后上下文，`here` 标记目标行；非法 ref/文件缺失返回 `{ok:false,error}`。
- `chatStats` 只读统计会话/行数。
- `lib/index.js`：`mind_find` / `mind_read` 工具参数与输出改回旧原文柜语义（`query/from/to/session_id/limit/offset` 与 `ref/span`）；不改其他工具与服务 API。
- sea 取 `DSH_MIND_SEA` 或服务 characterId（默认 xiyue）。

## 测试

```bash
node --test test/bridge.test.mjs test/memory.test.mjs test/chatlog.test.mjs
tests 56 / pass 56 / fail 0
```

- `test/chatlog.test.mjs` 2 用例：旧 ref/日期/会话过滤、`findChat` 多词排序、`readChat` 上下文、只读（源文件字节不变）、插件工具层 `mind_find`/`mind_read` 输出。

## 仍未完成

- 旧 `mind_remember`/`mind_recall`/`mind_stats`/`mind_consolidate` 的参数/输出仍按 v2 语义，不是逐字兼容（`mind_consolidate` 旧行为为破坏式，不再复用）。
- 旧数据全量迁移（roles/profiles/bindings/heart/raw chat 导入 v2）未做；本项只恢复旧原文柜只读接口。
- Android Kotlin 侧、宿主级主体认证（D-07）、向量检索/自动摘要仍属后续项。


## 后续安全加固（raw chatlog 安全修复）

- `safeSid()` 拒绝 `.` 和 `..`；`sea` 增加同样的安全校验（仅 `[A-Za-z0-9._-]{1,64}`，拒绝 `.`/`..`），`chatRoot` 对非法 sea 返回 `null`。
- 最终会话目录 `chatSessionDir()` 通过 `lstatSync` + `realpathSync` 校验：真实路径必须位于真实 chat 根目录之内，符号链接指向根目录外时返回 `null`；`findChat`/`readChat` 均拒绝该目录，`listChats`/`chatStats` 不计入。
- 多词查询与单词查询统一大小写：`queryWords` 对多词 `toLowerCase()`，`findChat` 对文本 `toLowerCase()` 后匹配，单词/多词/混合大小写结果一致。
- 测试新增 2 例（共 4 例）：路径穿越（`.`/`..`/`../evil`/绝对路径）、符号链接会话目录逃逸、混合大小写单词与多词查询。
- 最终测试：`node --test test/bridge.test.mjs test/memory.test.mjs test/chatlog.test.mjs` → **53/53 通过**。


## sea / chat 根目录符号链接逃逸加固

- `checkedSeaPaths()` 现在以可信 `DSH_HOME` 的真实路径为边界：`seas/<sea>` 与 `chat` 都必须真实存在于 `realpath(DSH_HOME)` 内；`findChat` 无 `sessionId` 时使用的 `listChats` 也走该校验。
- `chatSessionDir()` 同时校验 `realpath(sessionDir)` 位于 `realpath(DSH_HOME)` 与已验证 `chat` 目录内；不再以 `realpath(chatRoot)` 作为安全基准。
- 测试新增：`seas/<sea>` 指向外部目录、`chat` 指向外部目录时 `findChat`/`readChat`/`chatStats` 均拒绝读取；同一测试验证正常目录/会话仍可读。
- 测试结果：`node --test test/bridge.test.mjs test/memory.test.mjs test/chatlog.test.mjs` → **54/54 通过**。


## 文件级符号链接与读取绑定加固

- 原文文件读取改为 `openSync(target, O_RDONLY | O_NOFOLLOW)` 单次打开；随后对同一 fd `fstatSync` 确认 regular file，并经 `/proc/self/fd/<fd>` 校验真实路径位于已验证会话目录内（不可用时退化为 realpath 校验），再从该 fd 读取。
- `listDaysIn()` 只接受 `d.isFile()` 且日期文件名的条目，符号链接文件不列入；`readChat` 直接指向符号链接文件也会被 `O_NOFOLLOW` 拒绝。
- 新增文件级符号链接测试：会话内文件符号链接指向外部文件、以及指向会话内文件的符号链接，`findChat`/`readChat`/`chatStats` 均不读取；正常文件仍可读。
- 最终测试：`node --test test/bridge.test.mjs test/memory.test.mjs test/chatlog.test.mjs` → **55/55 通过**。


## 异常环境 fail-closed 收尾

- 删除 `/proc/self/fd/<fd>` 读取失败时回退 `fs.realpathSync(target)` 的逻辑；无法验证已打开 fd 的真实路径时直接拒绝读取（`readDayFile` 返回 null）。
- 新增 `supportsNoFollow()`：平台缺少 `O_NOFOLLOW` 或其值为 0 时拒绝读取，不再使用 `O_NOFOLLOW || 0` 的降级打开方式。
- 测试新增：无 `O_NOFOLLOW` 常量/值为 0 时 `supportsNoFollow` 返回 false；注入 `/proc/self/fd` 读取失败时 findChat/readChat/chatStats 不读取文件，恢复后正常读取。
- 最终测试：`node --test test/bridge.test.mjs test/memory.test.mjs test/chatlog.test.mjs` → **56/56 通过**。
