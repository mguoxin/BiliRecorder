# 01 基线冻结报告

- 冻结日期：2026-12-28（Asia/Shanghai）
- 冻结目的：为 D+ Phase 0 定版与后续 Phase 1–5 提供不可歧义的代码、交付物、Git 引用和目录边界基线。
- 证据来源：本机只读命令输出；正式交付文档 `final-delivery/UPSTREAM_AND_MODIFICATIONS.md`、`final-delivery/TEST_RESULTS.md`、`artifacts/github-release/release-api.json`、`artifacts/github-release/public-release-verification.json`；官方 GitHub API 与 `git ls-remote`（详见 02）。
- 冻结声明：本报告中的所有 SHA/提交号均为执行冻结时读取值。后续任何工作若要偏离本基线，必须先在 `docs/DECISIONS.md` 记录变更原因、影响与回退办法；不得静默覆盖。

## 1. 根仓库（工作、文档与交付编排仓库）

| 项目 | 冻结值 | 证据 |
| --- | --- | --- |
| 路径 | `C:\Users\kglpl\Desktop\BiliRecorder` | `git -C <根> ...` |
| 分支（冻结前） | `stage-2` | `git branch --show-current` |
| HEAD | `319d3f5128d867d2a1beb01591e087522206d6e7`（短 `319d3f5`） | `git rev-parse HEAD` |
| 提交总数 | 61 | `git rev-list --count HEAD` |
| 工作树状态（冻结前） | 干净：`git status --porcelain` 输出为空，计数 0 | 只读执行输出 |
| tag | 无 | `git tag --list` 无输出 |
| remote | 无 | `git remote -v` 无输出 |
| worktree | 仅根目录一个（`git worktree list` 只列根） | `git worktree list` |
| Phase 0 前 `docs/phase-0` | 不存在 | `Test-Path docs\phase-0` = False |

冻结前最近 5 条提交（`git log -5 --oneline`）：

```text
319d3f5 fix: stabilize media manifest race, file-ops links, offline UI cache; add storage lifecycle and regression report
ccdcb50 docs: record cleanup and space optimization report
3950f71 test: point ffmpeg test defaults at retained 0.5.1 runtime staging
0709d77 chore: establish post-takeover baseline after workspace cleanup
572072d docs: record final source snapshot commit
```

说明：

- 正式 `source-setup` 包对应的是根提交 `572072d`（`final-delivery/TEST_RESULTS.md` 及 `UPSTREAM_AND_MODIFICATIONS.md` 所述最终验收提交）；当前根 `HEAD` `319d3f5` 在其之后还有 4 个提交，因此**当前根工作树不是 0.5.1 源码包的逐字节复现**，但工作树干净且正式交付目录受独立冻结保护。
- 根仓库无 remote、无 tag：当前公开分发包通过独立镜像目录 `artifacts/github-release/BiliRecorder` 管理，避免把研发历史直接推到公开仓库（历史含本机路径，见 `final-delivery/TEST_RESULTS.md` 隐私发现）。

## 2. Core 与官方基线

| 项目 | 冻结值 | 证据 |
| --- | --- | --- |
| 主工作树路径 | `C:\Users\kglpl\Desktop\BiliRecorder\project\BililiveRecorder` | `git worktree list` |
| 当前分支 | `birecorder/stage-2-runtime-cookie` | 同上 |
| 当前 HEAD | `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`（短 `7b9b359`） | 同上 |
| 上游官方仓库 | `https://github.com/BililiveRecorder/BililiveRecorder` | `git remote -v` / 官方 API |
| 本地已存在的上游引用 `upstream/dev` | `7c223ae0ca32fe96201d18b6558ad066f8082844`（与 `git ls-remote` 的官方 `HEAD`/`dev` 一致） | `git rev-parse upstream/dev`；`git ls-remote` |
| 本地稳定标签 `v2.20.0` | `a27640a33bcc35e09c76111c14e1d3627805e483` | `git rev-parse v2.20.0^{}` |
| 分支 `birecorder/stage-1` | `a27640a`（与 `v2.20.0` 同点） | `git branch -a --contains` / 分支列表 |
| 主工作树未跟踪 | 仅 `?? .artifacts/` | `git status --short` |
| 主工作树已暂存修改 | 无（冻结前未修改任何已跟踪文件） | `git status --short` |

子模块（主工作树）：

| 子模块 | 冻结提交 | `git submodule status` |
| --- | --- | --- |
| `test/data` | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` | `heads/main` |
| `webui/source` | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` | `08fd0be` |

`git diff --stat v2.20.0..HEAD`（本地相对官方稳定版的全部产品改动）：

```text
 BililiveRecorder.Core/Config/ConfigParser.cs       | 49 ++++++++++++++------
 .../Config/RuntimeCookieTests.cs                   | 54 ++++++++++++++++++++++
 .../FlvTests/WriterTests.cs                        | 43 +++++++++++++++++++++
 3 files changed, 132 insertions(+), 14 deletions(-)
```

### 2.1 本地两个 Core 提交

| 提交 | 日期 | 主题 | 文件 | 结论 |
| --- | --- | --- | --- | --- |
| `3a81809590251f338673602356f18548036b36ed` | 2026-11-29 | `fix(core): keep runtime cookies out of config and logs` | `BililiveRecorder.Core/Config/ConfigParser.cs`；新增 `test/BililiveRecorder.Core.UnitTests/Config/RuntimeCookieTests.cs` | 安全/隐私关键；当前 BackendHost 通过 `BREC_COOKIE` 向 Core 注入 Cookie，必须保留或先上游化成功再移除本地补丁 |
| `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` | 2026-11-29 | `test(flv): cover disk-full write failure cleanup` | 仅 `test/BililiveRecorder.Flv.Tests/FlvTests/WriterTests.cs` 新增用例与 FaultStream 测试桩 | 纯回归测试、无运行时改动；建议保留，可上游贡献 |

补丁实际内容要点（`git diff v2.20.0..HEAD` 与正式交付 `UPSTREAM_AND_MODIFICATIONS.md`）：

- `ConfigParser` 增加 `configSerializeLock`，`ApplyRuntimeCookie` 从环境变量 `BREC_COOKIE` 覆盖 `config.Global.Cookie`；序列化时若存在运行时覆盖则临时清除 `OptionalCookie`；停止把原始配置 JSON 写入 debug 日志。
- 新增 `RuntimeCookieTests` 两个测试：运行时 Cookie 覆盖且不序列化；无运行时覆盖时旧配置仍正常序列化。
- 当前产品接线证据：`project/birecorder-gateway/src/backend.js:112` 将 `BREC_COOKIE` 注入子进程环境；`project/birecorder-gateway/src/credentials.js:45` 使用 `runtimeDir/credentials.dpapi`；`project/birecorder-gateway/src/ui-adapter.js:99-100` 对日志做脱敏。

### 2.2 四个 Core worktree 冻结状态

| # | 路径 | 分支 | HEAD | 工作树状态 | 子模块 | 对 D+ 的处理建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `project/BililiveRecorder`（主） | `birecorder/stage-2-runtime-cookie` | `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` | 仅 `?? .artifacts/`；无已跟踪修改 | 正常（`test/data`、`webui/source` 已初始化且与指针一致） | **保留作为生产集成基线**；`.artifacts/` 为本地构建/测试产物，不纳入 Phase 0 提交 |
| 2 | `project/BililiveRecorder-lifecycle` | `experiment/synthetic-stream` | `a27640a33bcc35e09c76111c14e1d3627805e483` | **未提交修改** `BililiveRecorder.Core/Api/Http/HttpApiClient.cs`（+4/-2）：将 WBI `nav` 请求改为 `${LiveApiHost}/x/web-interface/nav`，注释明确仅用于合成流重定向到本地 Mock；`test/data`、`webui/source` 显示未初始化（前缀 `-`） | 实验工作树；不进入生产基线，Phase 1 前保留原状或由负责人决定归档，不在本阶段清理 |
| 3 | `project/BililiveRecorder-npm-worktree` | `stage-2/npm-upgrade` | `45a8819ffa18e613434cc22c787c9973b1a5c131` | `? webui/source` 子模块指针变为 `4617d5b1a36467912ffda74a1522a60c0cead418`；其余干净；`test/data` 未初始化 | 历史依赖治理实验；不进入生产基线；保留为历史证据 |
| 4 | `project/BililiveRecorder-reliability` | `test/synthetic-stream-loopback` | `0d40e3572400ea7f701812149e535a9c9ddb704e` | `?? .artifacts/`；已提交 `test(core): redirect synthetic nav to loopback host`（改 `HttpApiClient.cs` +3/-2）；子模块未初始化 | 可靠性/合成流实验；不进入生产基线；保留为历史证据 |

`git worktree list --porcelain` 摘要：

```text
worktree .../project/BililiveRecorder              HEAD 7b9b359d... branch refs/heads/birecorder/stage-2-runtime-cookie
worktree .../project/BililiveRecorder-lifecycle    HEAD a27640a3... branch refs/heads/experiment/synthetic-stream
worktree .../project/BililiveRecorder-npm-worktree HEAD 45a8819f... branch refs/heads/stage-2/npm-upgrade
worktree .../project/BililiveRecorder-reliability  HEAD 0d40e357... branch refs/heads/test/synthetic-stream-loopback
```

### 2.3 未合并提交/补丁清单

- 相对官方 `v2.20.0` 未合并到上游的本地产品提交：`3a81809`（Cookie 隔离）、`7b9b359`（磁盘满测试）。
- 仅在历史实验分支上的改动：`45a8819`（`webui/source` 子模块指针）、`0d40e35`（合成流导航 loopback）；`experiment/synthetic-stream` 的 `HttpApiClient.cs` 为**未提交**实验修改。
- 以上实验分支均不是生产来源；Phase 0 不合并、不删除、不改写它们。

## 3. 公开镜像与正式 0.5.1 交付

### 3.1 公开镜像仓库

| 项目 | 冻结值 | 证据 |
| --- | --- | --- |
| 路径 | `artifacts/github-release/BiliRecorder` | 目录只读检查 |
| 分支 | `main...origin/main` | `git status -sb` 输出记录 |
| HEAD | `9204cfb0d9af5f15eeef019f9dd646ee159cc360`（短 `9204cfb`） | `git log -1` |
| 标签 | `v0.5.1`（BiliRecorder 0.5.1，解析到 `9204cfb`） | `git tag` / `TEST_RESULTS.md` |
| remote | `https://github.com/mguoxin/BiliRecorder.git` | `git remote -v` |
| 近期提交 | `9204cfb Correct release hashes and disclose source doc hash typo`；`8deb114`；`63b5150 Import BiliRecorder 0.5.1 corresponding source` | `git log` |
| 说明 | 公开镜像为干净导入，不含研发历史与构建产物；本阶段未修改 | `final-delivery/TEST_RESULTS.md` 隐私发现 |

### 3.2 当前正式版本与 GitHub Release

| 项目 | 值 | 证据 |
| --- | --- | --- |
| 正式版本 | `0.5.1` | `final-delivery/TEST_RESULTS.md`、`final-delivery/UPSTREAM_AND_MODIFICATIONS.md` |
| 交付日期 | 2026-11-30 | 同上 |
| 公开发布日期 | 2026-12-01 | 同上 |
| 仓库 | `https://github.com/mguoxin/BiliRecorder`（公开；`private=false`、`visibility=public`） | `artifacts/github-release/public-release-verification.json` |
| Release 标签/页面 | `v0.5.1`，`https://github.com/mguoxin/BiliRecorder/releases/tag/v0.5.1` | `release-api.json`、`public-release-verification.json` |
| Release 状态 | `name=BiliRecorder 0.5.1`，`draft=false`，`prerelease=false`，7 个资产全部 `uploaded` | `release-api.json`（本地抓取缓存）与 `public-release-verification.json` |
| Release 时间（缓存值） | API `published_at=2026-12-01T05:05:46Z`、`created_at=2026-12-01T06:51:24Z`；以缓存 JSON 原值为准，不在本阶段重新发布或改动 | `release-api.json` |
| 校验记录时间 | `verified_at=2026-12-01T06:54:16.607Z`，`assets_match=true` | `public-release-verification.json` |

> 说明：本阶段重新通过 `web_fetch` 读取 `https://api.github.com/repos/mguoxin/BiliRecorder/releases/latest` 失败（工具返回 “Link crawl failed”），因此本条以上述**本地留存的 Release API 缓存和公开核验记录**为证据，并注明未在 2026-12-28 重新完成远端实时复核。若负责人需要，可在 Phase 1 首次联网检查时重新核验；该待复核状态不影响“本地正式交付冻结”与“本阶段不修改正式版本”的结论。

### 3.3 正式交付包与 SHA-256（冻结值）

本阶段在 `final-delivery/` 重新计算各交付文件 SHA-256，并与 `final-delivery/SHA256SUMS.txt`、`FILE_MANIFEST.md` 及 `public-release-verification.json` 的 `local` 值核对一致。以下均为 SHA-256（文件范围：各自完整文件）：

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `BiliRecorder-Setup-0.5.1.exe` | 386,959,257 | `d62137cf12fdb2a1477d6ee6c6e0f526323d0857d3708d84400f91fa8c9cea9c` |
| `BiliRecorder-0.5.1-win-x64.zip` | 224,827,851 | `355c4ef4a8fc07f4fa13579cffc5e24b988cb137d2093f4c4ffcceed4c004804` |
| `BiliRecorder-0.5.1-win-x64.tar` | 553,328,640 | `3880312963cf0ab72fe8d5ea7429108a61a68809c84357187796bb49b69e5f06` |
| `BiliRecorder-0.5.1-source.zip` | 6,927,961 | `a59874645c8e97b85268fb2a1fdbb80f611b73067bca8d46c7a87d15bcd369a3` |
| `BiliRecorder-0.5.1-source-setup.zip` | 21,661,875 | `48351591469414c5f5aa10e51545fda0a819e783b9898c23e8a84a9ac104089d` |
| `FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz` | 17,357,668 | `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68` |
| `BiliRecorder-0.5.1-licenses.zip` | 17,673,486 | `a12a38b0e5974e09da6e5959ef8a4447c5a8872679e9df556e2d9e200eea60c7` |
| `SHA256SUMS.txt` | 609 | `41f60e718d761de962421131f257aad79c98268d94ec3dd4fd039a098a07d53b` |

GPL/来源相关的冻结声明（引用 `final-delivery/UPSTREAM_AND_MODIFICATIONS.md`）：

- 正式包 manifest 记录上游 `v2.20.0` / `a27640a33bcc35e09c76111c14e1d3627805e483`、WebUI 子模块 `08fd0be...`、test-data 子模块 `28aa6c68...`、Core 补丁 HEAD `7b9b359...`。
- `source-setup` ZIP 对照根提交 `572072d`；0.5.1 相对 0.5.0 增加图形化 EXE 安装器、安装兼容性验收、核心回归、播放器修复、许可证材料与发布合规文档。
- 0.5.1 是**修改版**，非 BililiveRecorder 官方发行；整体按 GPL-3.0 分发；公开二进制须同时提供 Corresponding Source、修改说明和第三方许可证（最终交付材料已按此准备；法律审查仍未完成，见 `TEST_RESULTS.md`）。

## 4. 当前项目目录与数据目录边界

### 4.1 程序/数据/安装器边界（[已验证事实] 来自 `docs/INSTALLATION.md` 与 `docs/SECURITY_ARCHITECTURE.md`）

| 边界 | 路径/规则 | 证据 |
| --- | --- | --- |
| 程序安装目录 | `%LOCALAPPDATA%\BiliRecorder\app\<版本>` | `docs/INSTALLATION.md` 默认位置 |
| 用户数据根 | `%DOCUMENTS%\BiliRecorder`（文档中的简写，指 Windows“文档”目录下的 `BiliRecorder`） | `docs/INSTALLATION.md` 默认位置 |
| 录制目录 | `<数据目录>\recordings` | `docs/INSTALLATION.md`；`ui-adapter.js:129` `workDir=runtimeDir/recordings` |
| 日志目录 | `<数据目录>\logs` | 快捷方式参数 `--log-dir "<数据目录>\logs"` |
| 运行目录 | `<数据目录>\runtime` | 快捷方式参数 `--runtime-dir "<数据目录>\runtime"` |
| 应用备份 | `<安装根>\backups\app\<时间>-<版本>-<随机号>` | `docs/INSTALLATION.md` 第 4 节；`installer/rollback.ps1` |
| 数据备份 | `backups/data`（仅卸载时显式备份；`backup-data.ps1` 输出带逐文件 SHA-256 的 ZIP） | `docs/INSTALLATION.md` 第 6、7 节 |
| 快捷方式/卸载项 | 开始菜单与桌面；HKCU 当前用户卸载项 | `docs/INSTALLATION.md` 第 2.1 节 |
| 运行参数 | `--runtime-dir "<数据目录>\runtime" --log-dir "<数据目录>\logs"` | `docs/INSTALLATION.md` 第 3 节 |
| 服务进程 | Shell → Node Gateway（`127.0.0.1` 随机端口）→ BackendHost（.NET）→ 官方 BililiveRecorder CLI/Core（子进程） | `docs/ARCHITECTURE.md`、`project/birecorder-gateway/src/gateway.js`、`backend.js` |
| 窗口/退出 | 窗口关闭仅隐藏到托盘；托盘“退出并停止服务”才发命名管道优雅停止；Shell 异常退出不停止服务，下次启动接管 | `docs/ARCHITECTURE.md:214-233`、`docs/INSTALLATION.md` 第 3 节 |
| 升级 | 校验包/清单/SHA-256 → 拒绝运行中进程 → 备份当前应用 → 保留旧版本与数据 → 更新快捷方式和卸载项 | `docs/INSTALLATION.md` 第 4 节 |
| 卸载 | 默认只删程序和快捷方式、保留数据与回滚备份；`-RemoveData -ConfirmRemoveData` 才删数据且须先完成校验备份 | `docs/INSTALLATION.md` 第 7 节 |
| 媒体工具 | `<版本目录>\app\birecorder-media\media-cli.mjs`；默认 FFmpeg `<版本目录>\app\runtime\ffmpeg\ffmpeg.exe`，可 `--ffmpeg`/`BIRECORDER_FFMPEG` | `docs/INSTALLATION.md` 第 8 节 |

> 注：原表写作 `%DOCUMENTS%` 为文档中的简写，不是 Windows 标准环境变量；实际为用户“文档”目录下的 `BiliRecorder`。本阶段不修改任何数据目录内容。

### 4.2 运行时/安全文件边界（[已验证事实] 来自 `docs/SECURITY_ARCHITECTURE.md:144-179`、`gateway/src`）

| 文件 | 所在位置 | 内容/约束 |
| --- | --- | --- |
| `gateway-session.json` | `<数据目录>\runtime` | 仅含 `origin`、`gatewayPid`、`backendPid`、`shutdownPipe` 等非秘密连接信息；供 Shell 发现/接管网关 |
| `gateway-control.json` | `<数据目录>\runtime` | 保存 token/CSRF/shutdown secret；DACL 限定当前用户；不得进入 UI、日志或公开包 |
| `credentials.dpapi` | `<数据目录>\runtime` | B 站 Cookie 经 Windows DPAPI 加密保存；Gateway 读取后仅经 `BREC_COOKIE` 传给 BackendHost/Core；不写官方 `config.json` |
| `rooms.json`、`ui-settings.json` | `<数据目录>\runtime` | 当前产品的房间偏好与 UI 设置（JSON，非事务数据库） |
| `logs\gateway-*.log`、`gateway-backendhost-events.jsonl` | `<数据目录>\logs` | 脱敏日志；不记录秘密 |
| WebView2 用户数据 | Shell 管理的独立目录（由 Shell 启动参数决定） | 仅 UI 缓存/会话；不属于录制数据 |

### 4.3 项目研发目录（需理解边界）

- 根仓库 `project/` 下包含：`BililiveRecorder`（主 Core 工作树）与三个实验 worktree、`birecorder-gateway`（含 `BackendHost/` 子目录）、`birecorder-shell`、`birecorder-ui`、`birecorder-media`、`birecorder-setup`、`birecorder-installer`、`birecorder-brand`、`prototypes`。
- **未发现独立的 `birecorder-backend` 顶层目录**；BackendHost 实际位于 `project/birecorder-gateway/BackendHost/`（`BackendHost.csproj`、`Program.cs`、`FileOperations.cs`），这是 03 号文档模块取舍与 04 号文档架构归位的事实依据。
- `project/birecorder-gateway/.runtime/` 与 `project/birecorder-gateway/selftest-*` 目录存在大量历史自测产物（一轮文件枚举观察到约 39 个目录），属于历史测试证据；本阶段未清理、未修改。

## 5. 基线冻结对后续工作的约束

1. **生产代码基线**：Core 主工作树 `birecorder/stage-2-runtime-cookie` @ `7b9b359`；产品源码基线为根 `stage-2` @ `319d3f5`。Phase 1 若修改产品源码，必须从该基线新建工作分支，逐项列出文件与回滚点。
2. **正式发布物基线**：`final-delivery/` 与公开 Release `v0.5.1` 在 Phase 0 全程只读。任何后续版本不得覆盖 0.5.1 目录或复用其文件名/哈希。
3. **不得把实验 worktree 当生产来源**：三个实验 worktree 的状态如实冻结；Phase 1 开始前如需清理/归档，必须由负责人单独批准，并先保留 bundle/补丁证据。
4. **数据保护**：当前用户真实数据目录（`%DOCUMENTS%\BiliRecorder`）不在本阶段读写范围；Phase 1 的所有数据模型/迁移测试必须使用隔离临时目录或合成数据。
5. **证据可复核**：本文所述状态可由以下只读命令复核：`git -C <根> status --porcelain`、`git -C <根> rev-parse HEAD`、`git -C <Core> worktree list`、`git -C <Core> diff --stat v2.20.0..HEAD`、`sha256sum final-delivery/<asset>`（PowerShell `Get-FileHash -Algorithm SHA256`）。

## 6. 历史遗留与诚实声明

- 根文档仍有旧数字/旧描述漂移（例如 `docs/ARCHITECTURE.md:188` 的旧测试计数与“五页原型”），本阶段不修改旧文档；Phase 0 文档一律以本报告所列实际路径与提交为准。
- 0.5.1 的 `KNOWN_ISSUES.md` 仍保留：真实 B 站测试 `WAITING_FOR_USER_AUTHORIZATION`、长期稳定性未完成、多屏/多 DPI/真实磁盘耗尽/断电未验证、Authenticode 未签名、升级失败可残留 `.installing-*`、npm 通知文本审查未完成、法律审查未完成。上述事项不被本报告宣告为已解决。
- 本阶段未执行安装、升级、卸载或反安装验证；引用的 0.5.1 安装验证为 2026-11-30 的历史证据（`final-delivery/TEST_RESULTS.md`）。