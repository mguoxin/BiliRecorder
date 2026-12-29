# BiliRecorder 阶段 1 ChatGPT 独立审查包

- 版本：v0.1
- 日期：2026-11-28
- 任务性质：独立验收材料整理，不是继续开发，也不自行宣布阶段 1 通过
- 审查基线：BililiveRecorder v2.20.0，commit `a27640a33bcc35e09c76111c14e1d3627805e483`
- 材料边界：仅新增于 `research/stage-1/independent-review/`；原始报告、源码、日志、测试结果和 Git 历史未修改

## 0. 审查方法与结论标记

本次采用只读方式检查 Git、源码、脚本、原始日志和结果 JSON，并独立复验 SHA-256 清单。为避免产生授权外写入，没有重新运行会生成构建产物或运行目录的测试；所谓“复验”包括哈希复验、结果 JSON 交叉核对、源码与日志对应性检查。

- **[已验证事实]**：可由 Git、源码、命令日志或结果文件直接支持。
- **[合理推测]**：有证据但未直接验证。
- **[待验证事项]**：需要额外实验、真实服务、浏览器或设备。
- **[证据缺口]**：现有材料不足以支持某项结论。

## 1. 项目 Git 状态

### 1.1 根仓库

**[已验证事实]** 根仓库当前状态：

- 分支：`stage-1`
- HEAD：`63f7caf98789f58bf215d1da228d6e064c31fe82`
- 提交历史：
  - `63f7caf feat: freeze stage 1 baseline and architecture prototypes`
  - `7d04903 chore: establish stage 1 workspace and fixed upstream baseline`
- 无 remote。
- Git 证据采集时，唯一未跟踪文件是审查材料 `GIT_EVIDENCE.txt`；后续新增文件也仅位于 `independent-review/`。

完整状态见 `GIT_EVIDENCE.txt:1-10`。

### 1.2 正式源码仓库

**[已验证事实]** `project/BililiveRecorder`：

- 分支：`birecorder/stage-1`
- HEAD：`a27640a33bcc35e09c76111c14e1d3627805e483`
- 标签：`v2.20.0`、`baseline-v2.20.0`
- 工作树干净，无未提交变更。
- remote 仅有 `upstream=https://github.com/BililiveRecorder/BililiveRecorder.git`。

证据：`GIT_EVIDENCE.txt:12-23`。

### 1.3 子模块

**[已验证事实]** 正式源码子模块：

- `test/data`：`28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- `webui/source`：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`

证据：`GIT_EVIDENCE.txt:24-26`。

### 1.4 实验 worktree

**[已验证事实]** `project/BililiveRecorder-lifecycle`：

- 分支：`experiment/synthetic-stream`
- HEAD：`a27640a33bcc35e09c76111c14e1d3627805e483`
- 唯一修改：`BililiveRecorder.Core/Api/Http/HttpApiClient.cs`
- 修改内容仅为将 WBI nav 硬编码地址改为 `config.LiveApiHost`，用于合成流实验；未提交、未合并。

证据：`GIT_EVIDENCE.txt:27-42`、`lifecycle-2026-11-28T11-44-40-354Z-experimental.patch`。

### 1.5 提交 63f7caf 变更范围

**[已验证事实]** 提交包含：

- `.gitignore`；
- 10 份 `docs/` 文档；
- 9 个原型源码/项目文件；
- `research/stage-1/` 报告、2338 项哈希清单和大量日志；
- 未包含 `project/BililiveRecorder` 正式源码、`experiments/` SDK/缓存或 `npm-upgrade` 隔离副本。

完整 648 行清单见 `GIT_EVIDENCE.txt:43-648`。

### 1.6 边界判断

**[已验证事实]** 本次审查没有执行 push、修改上游 remote、修改其他项目或系统配置。

**[证据缺口]** 没有对 GitHub 远程仓库状态做全局审计；只能确认本地未跟踪修改、remote 配置和本次操作范围。不能据此证明历史上从未有人推送过其他提交。

## 2. 正式基线

| 项目 | 值 | 证据 |
| --- | --- | --- |
| 官方标签 | `v2.20.0` | Git 标签 |
| 官方 commit | `a27640a33bcc35e09c76111c14e1d3627805e483` | HEAD |
| 本地基线标签 | `baseline-v2.20.0` | `git tag --points-at HEAD` |
| WebUI 子模块 | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` | submodule status |
| test-data 子模块 | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` | submodule status |
| 根阶段提交 | `63f7caf` | 根仓库 HEAD |

**[已验证事实]** 正式源码工作树与 v2.20.0 一致，实验补丁位于独立 worktree。

**[待验证事项]** WPF 完整构建仍 BLOCKED；缺少 .NET Framework 4.7.2 开发包。CLI/Core/Web 与 WebUI 的构建测试已通过，但不能替代 WPF 验收。

## 3. B/C 原型对照

### 3.1 方案 B：WebView2 + Vue + 安全网关

**源码与运行**

- 源码：`project/prototypes/webview2/Program.cs`
- 项目：`project/prototypes/webview2/WebView2Prototype.csproj`
- 网关：`project/prototypes/security-gateway/secure-gateway.mjs`
- 实际运行：`dotnet BiliRecorderStage1WebView2.dll <log-dir> <runtime-dir> <gateway-script>`
- 最终日志：`research/stage-1/logs/36-webview2-stage1-run-final5.txt`
- 结果 JSON：`research/stage-1/logs/23-webview2-stage1-results.json`

**测试与退出码**

- 最终运行退出码：0。
- 检查项：WebView2 初始化、官方 WebUI、同源 API、静态资源、外部导航阻断、窗口关闭、重开、网关关闭均通过。
- 启动到 API：约 2.34 秒；整个自测：9.908 秒。

**进程与内存**

- 进程：GUI、Node 网关、.NET 后端 CLI，以及 WebView2 子进程。
- WebView2 子进程确切数量未记录。
- GUI：84.08MiB；网关：68.41MiB；后端：81.08MiB。
- WebView2 系统总量：1135.48MiB。该值通过汇总系统所有 `msedgewebview2` 进程获得，**不能归属于本原型**。

**关闭与退出**

- 窗口关闭：隐藏窗口，网关与后端存活，API 200。
- 重开：重新初始化 WebView2，API 恢复。
- 退出：GUI POST `/__shutdown`，网关退出；网关最终使用 `backend.kill()` 关闭后端，不是优雅 CTRL_BREAK。

**API 与安全**

- 浏览器通过同源 fetch；网关注入令牌和 CSRF。
- 外部顶层导航被取消。
- 文件接口默认拒绝。

**UI 风格**

- 加载的是官方 WebUI，不是 Douyin 风格自定义皮肤。
- 因此 B 的 UI 一致性尚未被实际证明。

### 3.2 方案 C：PySide6

**源码与运行**

- 源码：`project/prototypes/pyside/app.py`
- 实际命令见 `pyside6-selftest-final.txt:1`：
  `python app.py ... portable <recordings> --http-bind http://127.0.0.1:<port> --danmaku None --enable-file-browser false`
- 最终日志：`pyside6-selftest-final.txt`
- 结果 JSON：`pyside6-selftest-final.json`

**测试与退出码**

- 12/12 检查通过，总体 PASS。
- 启动：1.516 秒；退出：3.047 秒。
- 退出方式：`CTRL_BREAK_EVENT`，CLI 返回码 0，端口关闭。

**进程与内存**

- 进程：GUI + CLI，共 2 个。
- GUI：63.30MiB（就绪）、65.61MiB（重开后）。
- CLI：75.00MiB（就绪）、80.03MiB（重开后）。
- PySide6 安装目录：208.86MiB。

**关闭与退出**

- 窗口关闭：隐藏，CLI PID 不变，API 可访问。
- 重开：恢复 API 状态。
- 退出：CTRL_BREAK 优雅停止。

**API 与安全**

- Python `urllib` 直接访问回环 CLI。
- 禁用系统代理和文件浏览器。
- 无令牌、Origin 或 CSRF；安全网关未集成。

**UI 风格**

- Qt Widgets 原生布局，视觉参考 Douyin 项目。
- 使用 offscreen 自测，未做人工视觉验收。

### 3.3 为什么阶段 1 选择 B

**[已验证事实]** 支持 B 的实际证据：

1. B 已完成官方 WebUI、API、安全网关、导航限制、窗口关闭/重连和网关关闭的端到端链路。
2. C 虽内存更低、UI 更接近参考且优雅停止更直接，但没有安全网关集成、生产打包或真实录制验证。
3. B 可保留官方 WebUI 作为回退；C 需要完整维护自己的 API 客户端和 UI。
4. B 使用官方 Vue/Vite/TypeScript 技术栈，上游 WebUI 升级时更容易复用工具链。

**[合理推测]** 阶段 1 选择 B 的主要理由是“工程完整性和安全链路”，不是“B 在所有维度全面优于 C”。

**[待验证事项]** B 的 WebView2 内存归属、安装包体、多 DPI、自定义 Vue 视觉原型和真实浏览器安全均未验证；C 的安全集成和打包也未验证。若这些 B 的关键风险在阶段 2 无法解决，应复审 ADR，而不是强行继续。

## 4. 生命周期证据

### 4.1 合成流与 mock

**[已验证事实]** `run-lifecycle.js:214-283` 创建回环 mock，提供：

- `/x/web-interface/nav`
- `/xlive/web-room/v1/index/getInfoByRoom`
- `/xlive/web-room/v2/index/getRoomPlayInfo`
- `/xlive/web-room/v1/index/getDanmuInfo`
- `/synthetic.flv`

合成流由 FFmpeg 生成：30 秒、320×180、15fps、H.264/AAC，大小 1,766,624 字节，SHA-256 `1b6add84016523216cabc15eb7d5d3a2d61e59573be52651e519881ea1dacfcd`。

**[已验证事实]** 测试 worktree 仅修改 WBI nav 地址，使所有 API 流量指向 mock；弹幕 mock 返回 `127.0.0.1:9`，最终运行日志未出现外部 Bilibili 弹幕主机名。

### 4.2 完整时间线

| UTC 时间 | 事件 | 证据 |
| --- | --- | --- |
| 11:44:40 | 测试开始 | result.json |
| 11:44:46 | patched CLI 与信号宿主构建完成，合成流生成 | result.json commands |
| 11:44:47 | mock 启动，优雅场景 CLI 启动 | graceful-scenario.json |
| 11:44:48 | CLI API 就绪，房间开始录制 | core log |
| 11:44:51 | 录制文件创建 | core log |
| 11:44:53 | 文件 234744 → 350248 字节 | graceful-scenario.json |
| 11:44:53–54 | 初始 UI 客户端读取 5 个 API 样本后被 SIGTERM | UI client JSONL |
| 11:44:54–55 | UI 退出后文件 350248 → 469723 字节 | graceful-scenario.json |
| 11:44:55–56 | 重启 UI 客户端，5 个样本，房间 `recording=true` | UI client JSONL |
| 11:44:56.408 | 发送 CTRL_BREAK_EVENT | signal JSON |
| 11:44:59 | CLI 退出码 0，文件最终 584374 字节 | result.json |
| 11:45:00 | 强杀场景 CLI 启动 | crash-scenario.json |
| 11:45:04–06 | 文件 234744 → 350248 字节 | crash-scenario.json |
| 11:45:06.080 | SIGKILL | crash-scenario.json |
| 11:45:06.109 | CLI 退出，文件保留 350248 字节 | crash-scenario.json |

### 4.3 文件封口与日志刷新

**[已验证事实]** 优雅停止：

- 最终文件：584374 字节；
- SHA-256：`3a7c37a72e40173a06f1affd90ff74561cf9a330aad3477ab8b16d27a5d0a605`；
- FFmpeg 完整解码退出码 0，无警告；
- 日志 22/22 有效 JSON；
- 包含 `Ctrl+C pressed. Exiting`、`Shutdown in progress.`、`Dispose called`、`录制结束`。

**[已验证事实]** 强杀：

- 文件保留：350248 字节；
- SHA-256：`3601fff47074595ab86e2fad572fa97c9570e6205ed041b52fcce37658f62a00`；
- FFmpeg 解码退出码 0；
- 有一条 `Invalid keyframes object, skipping` 警告；
- 日志 16/16 有效 JSON，无优雅停止标记。

**[证据缺口]** “文件可解码”不等于“内容零丢失”或“帧级完整”。没有验证最后若干帧、时间轴连续性或语义完整性。

### 4.4 孤儿进程与端口

**[已验证事实]** 结果 JSON 的 `no-orphan-processes` 为 PASS，6 个派生进程最终均退出；最终核对记录无残留。

**[待验证事项]** 未测试系统关机、断电、磁盘不足或真实网络抖动。

## 5. API 安全证据

### 5.1 已执行测试

| 请求 | 响应 | 结论 |
| --- | --- | --- |
| `GET /health` | 200 | PASS |
| `GET /api/version` 无令牌 | 401 | PASS |
| `GET /api/version` 有令牌 | 200 | PASS |
| `GET /api/config/global` 有令牌 | 200，敏感字段 `[redacted]` | PASS |
| `OPTIONS /api/room`，Origin=`http://evil.invalid` | 403 | PASS |
| `POST /api/room` 缺 CSRF | 403 | PASS |
| `POST /api/room` 有 CSRF | 400，到达后端参数校验 | PASS |
| `GET /file/` | 404 | PASS，默认拒绝 |
| `GET /api/version`，外部 Origin + 有效令牌 | 403 | PASS |
| WebView2 导航 `https://example.com/` | `cancelled=true` | PASS |

证据：`18-security-gateway-selftest.json`、`19-security-gateway-events.json`、`21-security-gateway-selftest-full.txt`。

### 5.2 逐项安全审查

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 随机端口 | 部分验证 | 使用 `listen(0)` 后关闭再绑定；存在端口竞争窗口，未测试冲突重试 |
| 令牌生成 | 已验证 | 32 字节随机数 |
| 令牌生命周期 | 未测试 | 每个网关进程生成，无轮换、过期或撤销 |
| 令牌存储 | 风险 | 明文写入 `gateway-session.json`，未设置 ACL/DPAPI |
| 令牌传递 | 风险 | 注入 HTML meta；UI XSS 可读取 |
| Origin 白名单 | 已验证 | 非空 Origin 必须精确匹配；无 Origin 的令牌请求仍允许 |
| CSRF | 已验证 | 状态变更要求随机 CSRF；GET 不要求 |
| 敏感字段脱敏 | 部分验证 | 仅 `/api/config/global`；GraphQL、日志等未覆盖 |
| 文件接口 | 已验证 | 默认 404 |
| 路径穿越 | 未测试 | 静态路径有 `startsWith` 检查，但未做编码路径/符号链接测试 |
| 外部网页导航 | 已验证 | WebView2 取消外部顶层导航 |
| 网关崩溃 | 未测试 | 若网关被强杀，后端可能成为孤儿并继续监听 |
| 重复启动 | 未测试 | 无单实例锁 |
| 并发请求 | 未测试 | 无限流、背压或连接上限 |
| GraphQL WebSocket | 未测试 | 网关未实现 WebSocket 代理 |
| 真实浏览器 PNA/Cookie | 未测试 | Node fetch 不能替代浏览器安全模型 |
| CSP/XSS | 未测试 | 未设置 CSP；令牌注入增加 XSS 影响 |

**[合理推测]** 当前网关适合作为本机原型，不适合直接暴露给不可信网页、局域网或公网。

## 6. 媒体管线证据

### 6.1 测试结果

| 场景 | 结果 |
| --- | --- |
| 成功 Remux | PASS，remux 0、probe 1（仅识别、无输出）、decode 0 |
| 非法输入 | 预期失败，源文件前后哈希不变 |
| 目标已存在 | 预期拒绝，已有最终文件未改变 |
| 源文件保护 | PASS，成功和失败路径均记录前后 SHA-256 |
| 临时文件 | 与最终文件同目录，名称含 PID |
| 失败产物 | 若临时文件存在则标记保留；本次非法输入未产生临时文件 |

证据：`secure-remux.mjs`、`16-media-pipeline-tests-final.txt`、`runtime/media3/*.manifest.json`。

### 6.2 原子提交与跨卷

**[已验证事实]** 临时文件和最终文件都位于同一个 `outputDir`，`fs.renameSync(tempPath, finalPath)` 不跨越文件系统卷。

**[合理推测]** 在 Windows NTFS 同目录且无并发竞争时，rename 可视为原子提交。源文件可以位于其他卷，因为临时文件是在输出卷创建的。

**[待验证事项]**

- 检查目标文件与 rename 之间的并发竞争；
- Windows 目标已存在时的竞态行为；
- 进程强杀/断电后的临时文件残留与恢复；
- FAT32/exFAT 或网络盘的原子性；
- 无音频文件会被当前脚本拒绝，是否符合产品需求。

## 7. npm 整改证据

### 7.1 隔离副本与正式源码

**[已验证事实]** 正式 WebUI 与升级前副本哈希完全一致：

- `package.json`：`0b75272b6949d40941e5d47a3f20daff18f99578029a3871657c47fd7d651d37`
- `package-lock.json`：`6600e079bd95d9f07d597ba1cab2c17859357ad53d3051a22252eeddcab78a07`

升级后仅存在于隔离副本：

- `package.json`：`b51c2a2a887d5fb6b254609b1aecc4ca1b6df6051349e13af48fa523d30fb6f3`
- `package-lock.json`：`9f9a32e333a6026bd0c0f2db627c225ccd039238ad81b8a2c32cc87fae54798a`

### 7.2 审计与构建

**[已验证事实]** audit：15 → 0；未运行 `npm audit fix`。

**[已验证事实]** `npm run build` 通过，包括 `vue-tsc --noEmit` 和 Vite 8.4.0。

**[已验证事实]** 主 JS 735.44KB → 908.17KB（+23.5%），gzip 201.40KB → 258.41KB（+28.3%）。

### 7.3 质量检查失败

**[已验证事实]** ESLint 10.16.0 报告 26 errors、2 warnings，退出码 1。主要包括：

- 未使用变量；
- `no-case-declarations`；
- `no-unused-expressions`；
- `ban-ts-comment`；
- `no-empty-object-type`；
- Vue 组件命名规则；
- 不可达代码；
- 无效转义。

**[事实]** 没有完成 lint 整改：阶段 1 实验范围止于依赖升级、audit、类型检查和构建，没有修改上游源码来消化新规则。

**[结论]** 这是“构建通过但质量检查失败”，不能把 audit 0 当作升级可直接合并。

## 8. 哈希覆盖范围

### 8.1 2338 项清单复验

**[已验证事实]**：

- 清单行数：2338；
- 可解析条目：2338；
- 重复路径：0；
- 缺失文件：0；
- `sha256sum -c` 退出码：0；
- 清单自身不在清单内；
- `independent-review/` 不在清单内。

证据：`HASH_VERIFY.txt`、`HASH_VERIFY_SUMMARY.txt`、`HASH_MANIFEST_ANALYSIS.json`。

### 8.2 覆盖内容

| 类别 | 数量/结果 |
| --- | --- |
| docs | 11 |
| research/stage-1 | 468 |
| project/prototypes | 1857 |
| 其他 | 2 |
| 原型源码 | 包含 |
| 测试脚本 | 包含 |
| 原始日志 | 包含 |
| 结果 JSON | 包含 |
| 媒体样本/录制产物 | 16 个 FLV/MP4 |
| 构建产物 bin/obj/dist | 不包含 |
| 正式源码 project/BililiveRecorder | 不包含 |
| 正式子模块 | 不包含 |

### 8.3 证据噪声

**[已验证事实]** 2338 项中：

- `project/prototypes/npm-upgrade/.git/`：25 项；
- `project/prototypes/npm-upgrade/.npm-cache/`：1747 项；
- 合计 1772 项，约占 75.8%。

**[证据缺口]** 清单总数虽然正确，但大部分是 Git/npm 缓存噪声，不是审查证据。正式源码和子模块只由 `formal-baseline-key-files.sha256` 覆盖关键文件，不是全量哈希。

### 8.4 关键文件单独哈希

**[已验证事实]** `KEY_SHA256SUMS.txt` 单独列出 26 个关键原型、测试脚本、结果 JSON、媒体清单和 npm 前后文件。

## 9. 已验证事实汇总

1. 正式源码 HEAD、标签、子模块和分支可追溯，工作树干净。
2. CLI/Core/Web 与 WebUI 构建、Debug/Release 测试通过。
3. B/C 原型均实际运行；B 7 项链路通过，C 12 项检查通过。
4. 合成流期间 UI 客户端退出后文件继续增长，重启客户端可重连。
5. CTRL_BREAK 优雅停止后文件可完整解码、日志 22/22 有效。
6. 强杀后文件保留且可解码，但有一条 keyframes 警告。
7. 安全网关 9 项自测通过，外部导航被阻断。
8. 媒体管线成功、非法输入、禁覆盖和源哈希保护通过。
9. npm audit 15→0、构建通过，但 ESLint 失败。
10. 2338 项清单复验通过，无重复、无缺失。

## 10. 合理推测

1. B 的端到端安全链路比 C 更完整，因此阶段 1 选择 B。
2. B 的官方 Vue/WebUI 工具链可能降低后续 UI 开发成本。
3. 同目录 rename 在 Windows NTFS 上大概率可提供原子提交。
4. 当前网关可保护本机 UI 与官方 API 之间的基本边界，但不足以抵御恶意本地进程或真实浏览器高级攻击。

## 11. 未验证事项

1. 自定义 Vue 是否能在合理成本内还原 Douyin UI。
2. WebView2 实际归属内存、安装包体、多 DPI、托盘和通知。
3. 真实浏览器 CORS/PNA/Cookie/CSRF 与 GraphQL WebSocket。
4. 令牌 ACL/DPAPI、轮换、撤销和 XSS 防护。
5. 网关崩溃后的后端孤儿进程、重复启动、并发与端口竞争。
6. 文件路径穿越、符号链接、CSP 和存储型 XSS。
7. 媒体管线竞态、强杀/断电残留、FAT32/exFAT/网络盘。
8. 真实 B 站来源、HLS、长时 soak、磁盘不足和断电。
9. WPF 完整构建。
10. GPL 组合与分发合规。

## 12. 风险与证据缺口

| 风险/缺口 | 等级 | 说明 |
| --- | --- | --- |
| B 自定义 UI 未验证 | 高 | 当前只加载官方 WebUI |
| WebView2 内存归属不明 | 中高 | 系统总量不可归因 |
| 安全网关令牌明文存储 | 高 | 本机恶意进程/XSS 风险 |
| 网关崩溃后端暴露 | 高 | 未测试后端清理 |
| npm lint 失败 | 中 | 不能直接合并升级 |
| 哈希清单缓存噪声 | 中 | 1772/2338 为 .git/.npm-cache |
| 正式源码仅关键文件哈希 | 中 | 无全量源码哈希 |
| 生命周期仅短时合成流 | 高 | 不能替代真实长时录制 |
| 强杀文件仅可解码 | 中 | 未证明帧级/语义完整 |
| 媒体原子性边界 | 中 | 竞态、断电、文件系统未测 |
| WPF BLOCKED | 低/中 | 主方案 B 不依赖 WPF |
| GPL 分发 | 高 | 发布前必须法律审查 |

## 13. 是否建议批准阶段 2

**[合理推测] 建议有条件批准进入阶段 2，但不建议现在授予长期自主开发权限。**

阶段 2 应先完成以下门槛：

1. 自定义 Vue 视觉原型，证明 Douyin 风格可落地；
2. WebView2 打包、内存归属和多 DPI 测试；
3. 安全网关令牌存储/ACL、端口竞争、单实例、网关崩溃清理；
4. 真实浏览器 CORS/CSRF/PNA 与 GraphQL WebSocket 测试；
5. npm lint 整改后重新审计、构建和 UI 回归；
6. 媒体管线竞态、强杀/断电残留和跨文件系统测试。

**[待决策事项]** 如果负责人要求所有高风险项在阶段 1 内关闭，则应暂缓阶段 2；如果接受阶段 2 作为“产品基础骨架与风险收口阶段”，则有条件批准更合理。

本审查包不宣布阶段 1 通过，不启动阶段 2，也不授予长期自主开发权限。最终结论由 ChatGPT 独立审查和负责人决定。
