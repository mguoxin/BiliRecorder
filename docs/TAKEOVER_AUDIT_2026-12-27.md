# BiliRecorder 独立接管审计报告与安全执行计划

- 审计日期：2026-12-27
- 审计执行：豆包工作（接手方，唯一负责 Agent）
- 交出方：Qoder（已声明停止自主开发）
- 审计性质：只读核验 + 新增本报告；**未执行任何 `reset`/`clean`/`checkout`/`commit`/`push`/删除操作，未改动任何交付物或源码**
- 核验方式：直接读取磁盘文件、运行 `git` 只读命令、现场重算 SHA-256、调用 GitHub 公共 API 复验、用交付包内置 Node 复跑网关单元测试

状态标记：**已验证**＝本次现场命令输出直接支持；**报告声明**＝仅见于既有文档/证据文件，本次未重新执行；**未验证**＝无真实环境证据。

---

## 0. 结论摘要

**总体：可接管，交接材料真实可信，主干交付链条完整。** 0.5.1 交付包在「本地文件 ↔ SHA256SUMS ↔ GitHub Release」三处逐字节一致；源码包与最终二进制在提交/清单层面互相对应；Core 两个本地提交俱在。

**本次审计新发现 / 需要特别处理的事项：**

1. ⚠️ `final-delivery/BiliRecorder-0.5.1-win-x64/` 解包目录是**旧一次构建的残留**（953 个文件、`licenses/` 只有 14 个文件、manifest 记录 `builtUtc=2026-11-30T04:50:08Z`、`sourceCommits.root=f29c6cc`），**不是最终 ZIP（1474 文件）的解包内容**。交接文档写的「1,474 个文件的解包内容」与实际不符。该目录内部自洽（其 sha256.json 951/951 匹配），但不得当作最终交付包使用或用于重建参照。
2. ⚠️ 本机 `%LOCALAPPDATA%\BiliRecorder\` 存在 `.installing-4e7be78715854d16a66df6e8ca106d35` 残留目录，现场印证了 KNOWN_ISSUES A2。
3. ⚠️ 系统 PATH 中没有 .NET SDK（只有 8/9/10 运行时），也没有系统级 Node 24 与 `gh`。可用的构建工具位于项目内：`experiments/tools/dotnet/`（.NET SDK **8.0.100**）、交付包 `runtime/node.exe`（**v24.22.3**，与 BUILD.md 固定输入一致）。构建环境可复现，但需要显式指定工具路径或安装项目隔离 SDK。
4. ⚠️ 系统盘 C: 仅剩约 **15 GB** 空闲，而项目磁盘占用很大：`project/birecorder-installer` 48.3 GB（其中 `.runtime` 37.3 GB）、`artifacts` 15.3 GB、`final-delivery` 8.4 GB。备份与后续构建必须精打细算，清理需另行决策。
5. ⚠️ 系统中仍有 17 个 `Trae CN` 进程在运行（与 Qoder CN 同源客户端，最早自 12-25、最新 12-27 21:00 启动）。在用户确认 Qoder 侧不再写工作区之前，我只做只读与新增文件，不做任何写入类 Git/构建操作。
6. 根仓库未提交状态与交接一致：**31 改 + 1 删 + 474 未跟踪**（Porcelain 默认折叠目录计数；`-uall` 展开后为 29,803 个文件，绝大多数在 `research/stage-10`）。
7. 真实 B 站录制仍为 `WAITING_FOR_USER_AUTHORIZATION`，**从未执行**——依然是 0.5.1 最大的未验证面。

**已复核通过的关键事实：**

| 核验项 | 结果 |
| --- | --- |
| `final-delivery/` 7 个主包 SHA-256（现场重算） | ✅ 与 `SHA256SUMS.txt` 逐项一致 |
| GitHub Release `v0.5.1` 7 个资产 `state/digest/size` | ✅ 与本地 SHA-256 逐项一致 |
| Tag `v0.5.1` → tag 对象 `55477fdf…` → 提交 `9204cfb0…` | ✅ 与 FINAL_REPORT 一致 |
| 公开仓库 `mguoxin/BiliRecorder` 状态 | ✅ public、GPL-3.0、7 资产、3 个提交（63b5150 → 8deb114 → 9204cfb） |
| 最终 ZIP 内部完整性 | ✅ 1474 条目；1472 条清单记录 1472 条全部匹配；仅 `manifest.json` 不在清单内（符合设计） |
| ZIP manifest 源码提交 | root `572072d`、core `7b9b359`（与源码包 `SOURCE_MANIFEST.md` 一致） |
| ZIP 内 ffmpeg.exe SHA-256 | ✅ `13b9730a…be93`，与 manifest 声明一致 |
| 源码包 `source-setup.zip` | 1571 条目；含 Core 补丁 `ApplyRuntimeCookie` / `BREC_COOKIE` / `RuntimeCookieTests.cs` ✅ |
| Core 仓库两个未推送本地提交 | ✅ `3a81809`、`7b9b359` 均在 `birecorder/stage-2-runtime-cookie` 分支 |
| 子模块指针 | ✅ webui `08fd0be…`、test-data `28aa6c6…` |
| 网关单元测试现场复跑（内置 node v24.22.3） | ✅ 8/8 通过（需清理继承的 `PSModulePath`，详见 §4.3） |

---

## 1. 审计范围与方法

- 读取 `HANDOVER/` 全部 7 份文档 + 3 份快照，逐条与现场命令结果比对。
- 根仓库：`git status --porcelain -u/-uall`、`git branch -vv`、`git log`、`git diff --stat`、`git fsck`、`git remote -v`、`git stash list`、`git rev-list --count`。
- Core 仓库：`git worktree list --porcelain`、`git status`、`git branch -vv`、`git log`、`git submodule status`、`git tag --points-at`；三个附属 worktree 的 `status`/`log`/`diff`。
- 交付物：PowerShell `Get-FileHash SHA256` 重算 7 个主包；用 .NET `ZipFile` 逐条目流式读取最终 ZIP 并核对内部 `sha256.json`；读取 ZIP 内 `manifest.json`；核对源码包条目与补丁内容；重算 0.5.0 稳定候选 ZIP 哈希；核对交付包解包目录。
- 联网复验：GitHub API `releases/tags/v0.5.1`、`git/ref/tags/v0.5.1`（含 tag 解引用）、`repos/mguoxin/BiliRecorder`、`git/trees/9204cfb…?recursive=1`、最近 3 次提交。
- 环境探测：`dotnet --list-sdks/--list-runtimes`、项目内 `experiments/tools/dotnet`、`C:\BaiyunNexus\.tools\dotnet-sdk`、磁盘空间、进程列表、计划任务、数据目录存在性（只看目录名，不读内容）。
- 代码抽查：模块文件清单；用内置 `node.exe` 复跑网关单元测试与 `scripts/check.mjs` 语法检查；读取 `research/stage-9/release-audit/` 关键证据文件内容。

---

## 2. Git 与源码保护核实

### 2.1 两个仓库、四个 worktree（已验证）

| worktree | 分支 | HEAD | 未提交状态 |
| --- | --- | --- | --- |
| `project/BililiveRecorder` | `birecorder/stage-2-runtime-cookie` | `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` | 干净，仅未跟踪 `.artifacts/` |
| `project/BililiveRecorder-lifecycle` | `experiment/synthetic-stream` | `a27640a33bcc35e09c76111c14e1d3627805e483` | **`M BililiveRecorder.Core/Api/Http/HttpApiClient.cs`（+4/−2，未提交实验改动）** |
| `project/BililiveRecorder-npm-worktree` | `stage-2/npm-upgrade` | `45a8819ffa18e613434cc22c787c9973b1a5c131` | `M webui/source`（子模块指针改动） |
| `project/BililiveRecorder-reliability` | `test/synthetic-stream-loopback` | `0d40e3572400ea7f701812149e535a9c9ddb704e` | 仅未跟踪 `.artifacts/` |

`lifecycle` 的未提交改动内容（已核实）：把 `HttpApiClient` 的 nav 请求 URL 从硬编码 `https://api.bilibili.com/x/web-interface/nav` 改为 `$"{config.LiveApiHost}/x/web-interface/nav"`，注释明确写明「Synthetic-stream experiment only」。它属于合成流实验，**不应合入交付基线**。

### 2.2 根仓库（已验证）

| 项 | 实测值 |
| --- | --- |
| 分支 / HEAD | `stage-2` / `572072d0e47d5d710cbec6f543e650e80a1bb2eb`（2026-12-01 00:23:17 +0800） |
| 提交总数 | 57 |
| remote | **无**（`git remote -v` 为空）；`git stash list` 为空 |
| `git fsck` | 无报错输出 |
| 其他本地分支 | `stage-1` `63f7caf`、`feature/ui-brand-0.5.0` `133f740`（均为 stage-2 祖先） |
| 工作区 | 不干净：**31 M + 1 D + 474 ??**（`-uall` 展开为 29,803 个未跟踪文件） |
| 已跟踪改动 | `32 files changed, 3432 insertions(+), 313 deletions(-)` |

已跟踪改动的实际归属：

| 类别 | 数量 | 说明 |
| --- | ---: | --- |
| `AGENTS.md` | 1 | 工作规范 v0.16（磁盘版比 HEAD 新） |
| `final-delivery/*.md`、`SHA256SUMS.txt`、`licenses/*.md` | 15 | 0.5.1 交付文档在 HEAD 之后继续修订，**磁盘版才是最终版**；磁盘 `SHA256SUMS.txt` 与主包一致（已验证） |
| `release/0.5.1/{FILE_MANIFEST,README,RELEASE_NOTES}.md`、`SHA256SUMS.txt` | 4 | 同上 |
| `research/stage-2/logs/*`、`research/stage-3/logs/*` | 12（含 1 删） | 网关运行日志；删除项为日志轮转文件 `gateway-backend-stdout.log.2`，属运行产物 |

未跟踪项（474 条 Porcelain 目录折叠计数）主要类别：

- `final-delivery/` 新增合规文档 7 篇（`REPRODUCIBLE_BUILD.md`、`LICENSE_COMPLIANCE.md`、`THIRD_PARTY_DEPENDENCIES.md`、`THIRD_PARTY_NOTICES.md`、`FFMPEG_BUILD_INFO.md`、`FFMPEG_SOURCE_AND_RELINK.md` 等）+ `licenses/GPL-3.0.txt`、`licenses/UPSTREAM_AND_MODIFICATIONS.md` + `FFmpeg-…tar.gz`（17 MB）
- `release/0.5.1/GITHUB_RELEASE.md`、`UPLOAD_MANIFEST.md`
- `docs/COMPETITION_PREPARATION_2026.md`、根目录 `BiliRecorder-项目汇报-0.5.1.pptx`
- `HANDOVER/` 10 个文件（Qoder 交接产物 + 本报告另计）
- `research/stage-10/`（展开 29,310 文件 / 203 MB：ffmpeg 源码重建树、npm 许可审计、发布证据）、`research/stage-4/`、`research/stage-3/`、`research/stage-6/`、`research/stage-5/`、`research/stage-2/`、`research/github-release-prep/`、`research/competition-submission-2026/`

**判断**：这些改动/未跟踪文件都是 0.5.1 交付的真实收尾材料与证据，不是垃圾，**必须保留**；需要的是建立备份并提交成可追溯基线，而不是清理。

### 2.3 Core 仓库 `project/BililiveRecorder`（已验证）

- 当前分支 `birecorder/stage-2-runtime-cookie`，HEAD `7b9b359`；相对 `v2.20.0`/`a27640a`（本地 tag `v2.20.0`、`baseline-v2.20.0` 均指向它）有 **2 个本地提交**：
  - `3a81809 fix(core): keep runtime cookies out of config and logs`（`ConfigParser.ApplyRuntimeCookie`、`BREC_COOKIE`，配置序列化剥离 Cookie、停止记录原始 JSON；含 `RuntimeCookieTests.cs`）
  - `7b9b359 test(flv): cover disk-full write failure cleanup`
- 两提交**仅存在于本机**：分支无 upstream tracking，remote 只有只读 `upstream → https://github.com/BililiveRecorder/BililiveRecorder.git`。
- 子模块指针：`test/data` = `28aa6c68…`、`webui/source` = `08fd0be3…`，与 AGENTS.md 和源码包一致。
- 其他本地分支：`birecorder/stage-1` = `a27640a`；`experiment/synthetic-stream` = `a27640a`；`stage-2/npm-upgrade` = `45a8819`；`test/synthetic-stream-loopback` = `0d40e35`。

### 2.4 源码保护结论

- 尚未做任何备份。**在完成 §6 步骤 1 的备份并经哈希核验之前，不执行任何写入类 Git 操作。**
- 两个 Core 本地提交、根仓库 32 处已跟踪改动与 474 项未跟踪文件、`lifecycle` 实验改动，都需要进入备份包。
- 不删除、不覆盖：`research/stage-9/release-audit/`、`research/stage-10/`、`final-delivery/`、`project/birecorder-installer/dist/`、`final-delivery/history/`、`artifacts/`。

---

## 3. 交付物审计

### 3.1 0.5.1 主包 SHA-256（已验证：本地重算 = `SHA256SUMS.txt`）

| 文件 | 字节数 | 实测 SHA-256 | 与清单 |
| --- | ---: | --- | --- |
| `BiliRecorder-Setup-0.5.1.exe` | 386,959,257 | `d62137cf12fdb2a1477d6ee6c6e0f526323d0857d3708d84400f91fa8c9cea9c` | ✅ |
| `BiliRecorder-0.5.1-win-x64.zip` | 224,827,851 | `355c4ef4a8fc07f4fa13579cffc5e24b988cb137d2093f4c4ffcceed4c004804` | ✅ |
| `BiliRecorder-0.5.1-win-x64.tar` | 553,328,640 | `3880312963cf0ab72fe8d5ea7429108a61a68809c84357187796bb49b69e5f06` | ✅ |
| `BiliRecorder-0.5.1-source-setup.zip` | 21,661,875 | `48351591469414c5f5aa10e51545fda0a819e783b9898c23e8a84a9ac104089d` | ✅ |
| `BiliRecorder-0.5.1-source.zip` | 6,927,961 | `a59874645c8e97b85268fb2a1fdbb80f611b73067bca8d46c7a87d15bcd369a3` | ✅ |
| `BiliRecorder-0.5.1-licenses.zip` | 17,673,486 | `a12a38b0e5974e09da6e5959ef8a4447c5a8872679e9df556e2d9e200eea60c7` | ✅ |
| `FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz` | 17,357,668 | `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68` | ✅ |

安装程序中 `ffmpeg.exe`（从交付解包目录读取）实测 SHA-256 = `13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`，与 manifest 声明一致。**未签名**（与原报告一致；未做签名核验命令，属延续结论）。

### 3.2 GitHub Release 复验（已验证，本次联网）

- `GET /repos/mguoxin/BiliRecorder/releases/tags/v0.5.1`：`draft=false`、`prerelease=false`、`published=2026-12-01T05:05:46Z`，**7 个资产全部 `state=uploaded`**。
- 7 个资产的 `digest` 与上表本地 SHA-256 **逐项一致**；`SHA256SUMS.txt` 资产 digest = `41f60e718d761de962421131f257aad79c98268d94ec3dd4fd039a098a07d53b`（609 字节），与 FINAL_REPORT 一致。
- Tag 解引用：`v0.5.1` → tag 对象 `55477fdf8a981967e8e292b2f8c52560dcf7ce5b` → 提交 `9204cfb0d9af5f15eeef019f9dd646ee159cc360`，与 FINAL_REPORT 一致。
- 公开仓库：`visibility=public`、`license=GPL-3.0`、默认分支 `main`；提交历史：`63b5150 Import BiliRecorder 0.5.1 corresponding source` → `8deb114 Update 0.5.1 release materials for public publication` → `9204cfb Correct release hashes and disclose source doc hash typo`（2026-12-01 06:51）；根树 1591 个 blob（含 `release/` 发布材料与 `SOURCE_MANIFEST.*`）。
- 本地根仓库无 remote，公开仓库与本地无推送关系——后续任何推送需先明确策略。

### 3.3 最终 ZIP 内部结构与 manifest（已验证）

- `BiliRecorder-0.5.1-win-x64.zip`：1474 个文件条目（无目录条目）；顶层分布 `app/` 580、`licenses/` 535、`runtime/` 342、`brand/` 6、根级 11。
- 内部 `sha256.json`：1472 条记录，**逐条流式计算 1472/1472 全部匹配**，耗时 2.1 s；唯一未列入清单的是 `manifest.json` 自身（符合设计）；无 `*.pdb`、无 MockGateway、无凭据/媒体文件（仅运行时 DLL 名称含 "Cookies/UserSecrets" 字样，属 .NET 框架库）。
- ZIP 内 `manifest.json`：`version=0.5.1`、`platform=win-x64`、`builtUtc=2026-11-30T16:24:20.730Z`、`packageFileCount=1474`、`uncompressedBytes=552,088,804`、`sourceCommits.root=572072d…`、`sourceCommits.core=7b9b359…`、`upstream=v2.20.0/a27640a…`；`inputs` 列出 shell/backend/gateway/ui/node/dotnet/ffmpeg 的哈希。
- 交付包内 Node：`runtime/node.exe` = **v24.22.3**，与 BUILD.md 固定输入一致；`runtime/` 另含 .NET 8.0 共享运行时（dotnet.exe + shared）+ ffmpeg。

### 3.4 ⚠️ 解包目录 `final-delivery/BiliRecorder-0.5.1-win-x64/` 是旧构建（已验证）

| 项 | 最终 ZIP | `final-delivery/BiliRecorder-0.5.1-win-x64/` |
| --- | --- | --- |
| 文件数 | 1474 | **953** |
| `licenses/` 文件数 | 535 | **14** |
| manifest `builtUtc` | 2026-11-30T16:24:20Z | **2026-11-30T04:50:08Z** |
| manifest `packageFileCount` | 1474 | **953** |
| `sourceCommits.root` | `572072d…` | **`f29c6cc…`** |
| 自身 sha256.json 匹配 | 1472/1472 | 951/951（自洽） |

结论：该目录是 `f29c6cc` 时代一次较早 0.5.1 构建的解包残留（`app/` 580、`runtime/` 342 与最终一致，但缺少 521 个许可证文件）。**不得用它做最终包参照、安装测试基线或「解包内容」证据。** 按保护规则不删除；后续可在备份后改名加注 `stale-` 前缀并在交付清单中声明（待执行计划步骤）。

### 3.5 0.5.0 稳定候选与历史候选（已验证存在 / 部分重算）

- `project/birecorder-installer/dist/BiliRecorder-0.5.0-win-x64.zip`：223,734,889 字节，实测 SHA-256 `ecacca1334e76d0fa7c96dee418e81e9de4f0d299e860c8f1450b0fb31537473`（交接未重算，本次补充记录）；同名 `.tar` 存在。仅为历史稳定候选，不得覆盖。
- `dist/` 共 28 个历史包（0.3.0 → 0.5.0）。`final-delivery/history/` 18 个被取代的中间构建。`artifacts/` 29 个子目录（15.3 GB，含发布副本、安装测试现场、ppt 预览等）。
- 这些均**不在 Git 版本控制内**，仅存磁盘；处理原则：保留、只读引用、不删除。

### 3.6 源码与二进制对应关系（已验证到清单/提交层；逐字节重建未做）

- `BiliRecorder-0.5.1-source-setup.zip`：1571 条目，根目录含 `SOURCE_MANIFEST.json/.md`。`SOURCE_MANIFEST.md` 声明：root `572072d`（`stage-2`）、BililiveRecorder `7b9b359`（`birecorder/stage-2-runtime-cookie`）、基线 `v2.20.0/a27640a`、webui `08fd0be`、test-data `28aa6c6`——与现场 Core 仓库、根仓库 HEAD、最终 ZIP manifest 完全一致。
- 源码包内 `project/BililiveRecorder/BililiveRecorder.Core/Config/ConfigParser.cs` 实测包含 `ApplyRuntimeCookie` 与 `BREC_COOKIE`；`RuntimeCookieTests.cs` 存在 → Core 补丁确已进入对应源码包。
- 未做：干净机器从源码包重建并核对二进制（**未验证**）。
- 公开仓库树（1591 blob）与源码包（1571 条目）差异为 `release/` 发布材料等公开仓库附加文件，符合导入说明。

---

## 4. 项目架构审计

### 4.1 模块清单（已验证文件存在，大小为 2026-12-27 现场）

| 模块 | 位置 | 技术 | 关键构成 | 状态 |
| --- | --- | --- | --- | --- |
| 官方 Core/CLI/Web/Flv/ToolBox | `project/BililiveRecorder`（独立 Git） | C# / .NET 8 | `Core/{Recorder,Room,RoomFactory,RoomStats}.cs`、`Core/Recording/{StandardRecordTask,RawDataRecordTask,RecordTaskBase,RecordTaskFactory}.cs`、`Core/Config/{ConfigParser,V1,V2,V3}`、`Flv/`、`Web/`、`Cli/`、`WPF/`、`webui/source`、`test/` | 源码完整；2 个本地补丁；**无 SQLite/EF 数据库**（房间状态在内存，产物为 FLV + XML 弹幕） |
| 桌面壳 | `project/birecorder-shell` | C# WinForms + WebView2 | `MainForm.cs` 23.9 KB、`GatewayProcess.cs` 16.5 KB、`SelfTestRunner.cs` 29.1 KB、`ShellOptions.cs`、`ShellState.cs`、`SingleInstance.cs`、`ShutdownPipeClient.cs`、`ShellBridgeProtocol.cs` | 源码完整；`dist-gateway` 等构建产物在工作区 |
| 网关 | `project/birecorder-gateway` | Node.js（ESM） | `gateway.js`、`src/{gateway(31KB),ui-adapter(24KB),websocket,static,file-ops,file-index,backend,runtime,security,credentials,media-repair,logger,rate-limiter}.js`、`BackendHost/`、`test/`、`scripts/` | 源码完整；单元测试本次复跑 8/8 PASS；`scripts/check.mjs` 语法检查 24 个 JS 文件通过 |
| 自研 UI | `project/birecorder-ui` | Vue 3 + Vite + TS + naive-ui | `App.vue`、`pages/{Rooms,Library,History,Settings,Logs}Page.vue`、`components/*`、`composables/useAppState.ts`、`api/client.ts`、`api/mock.ts`、`tests/`、`dist-gateway/` | 源码完整；node_modules/.npm-cache 在本地 |
| 媒体修复 | `project/birecorder-media` | Node.js + FFmpeg | `media-cli.mjs`、`src/{remux(16.7KB),lock,util}.mjs`、`test/media.test.mjs`、`runtime/ffmpeg` | 源码完整 |
| 安装器 | `project/birecorder-setup` | C# WinForms | `SetupForm.cs` 19.7 KB、`InstallerService.cs`、`SilentInstaller.cs`、`build.mjs`、`app.manifest` | 源码完整 |
| 打包/安装脚本 | `project/birecorder-installer` | Node + PowerShell | `install.ps1`、`common.ps1`、`uninstall.ps1`、`rollback.ps1`、`backup-data.ps1`、`restore-data.ps1`、`diagnostics.ps1`、`migrate-data.ps1`、`dist/` 28 个包 | 脚本 + 48.3 GB 构建缓存（`.runtime` 37.3 GB、`dist` 8.4 GB、`.staging` 2.6 GB） |
| 品牌资源 | `project/birecorder-brand` | Node 脚本 | `build-icons.mjs` + SVG/PNG/ICO | 完整 |
| 根仓库文档/证据 | `docs/`（22 篇）、`research/stage-1..10`、`release/`、`final-delivery/`、`tests/` | 文档/记录 | 需求、架构、DECISIONS、路线图、验收矩阵等 | 主要在盘；部分未提交 |

### 4.2 实际数据链路（与交接一致，已验证线索）

`birecorder-shell` → 拉起 `birecorder-gateway`（Node）→ 拉起 `BackendHost`/官方 `BililiveRecorder.Cli` → Core 连 B 站、写 FLV + XML 弹幕 → `birecorder-media` 调 FFmpeg Remux（保留原件）→ 网关 `file-index` 扫描输出目录给 UI「录制库/历史」→ 凭据 DPAPI 保护 + `BREC_COOKIE` 运行时注入。

### 4.3 构建环境现状（已验证）

| 工具 | PATH | 项目内可用 | 说明 |
| --- | --- | --- | --- |
| .NET SDK | ❌ `dotnet --list-sdks` 为空（仅有 8.0.7/8.0.14/9.0.3/10.0.x 运行时） | ✅ `experiments/tools/dotnet/dotnet.exe` → **SDK 8.0.100**；另 `C:\BaiyunNexus\.tools\dotnet-sdk\` 有 8.0.428 与 10.0.405 | BUILD.md 固定 .NET SDK 8.0.100 → 项目内 SDK 可直接用 |
| Node.js | PATH 上是助手自带 v22.23.2（非系统 Node，非项目依赖） | ✅ 最终交付包 `runtime/node.exe` = **v24.22.3** | 构建/测试须显式使用该 node |
| npm | 捆绑于助手沙箱 node | UI 有 `.npm-cache`、node_modules | 复用本地缓存 |
| `gh` | ❌ 未安装 | — | 可用 GitHub REST API 替代（本次已用） |
| FFmpeg | ❌ 不在 PATH | ✅ 包内 `runtime/ffmpeg/ffmpeg.exe`（哈希已核对） | |

复跑记录：网关单元测试第一次 1 项失败，原因是本 Agent 的 PowerShell 7 会话继承了 `PSModulePath`，导致测试调起的 Windows PowerShell 5.1 无法自动加载 `Microsoft.PowerShell.Security`（`Get-Acl`）——**环境问题**；将 `PSModulePath` 还原为系统默认 `C:\Windows\System32\WindowsPowerShell\v1.0\Modules` 后重跑 **tests 8 / pass 8 / fail 0**。后续脚本与测试应显式清理/设置 `PSModulePath`。

---

## 5. 真实使用可靠性审计（功能可用性判断）

判定口径：**「有代码 + 有离线/合成流证据」≠「真实可用」**；真实 B 站与真实环境未执行的，一律标注未验证。

| 能力 | 代码实现 | 磁盘证据（本次已核验存在并读取） | 判定 |
| --- | --- | --- | --- |
| 自动监控（房间守护/开播检测） | Core `Room`/`Recorder` 官方实现 | 合成流守护/恢复证据（`final-verified-faults.json` 等，`realBilibiliVerified=false`） | 代码完整；**仅合成流**；真实 B 站**未验证** |
| 自动录制 | Core `Recording/*` + 网关/壳控制链路 | `final-051-recording-smoke.json`、`core-051-recording-smoke.json`、`final-delivery-soak.json` 均为 `PASS`，范围写明「60-second synthetic recording smoke」，`realBilibiliVerified=false` | 合成流 60 s 通过（报告声明+证据文件在场）；真实直播**未验证** |
| 断线恢复 | Core 重连 + 网关进程恢复 | `final-verified-faults.json`：core-kill / gateway-crash / shell-crash / room-persist 均 `PASS`（合成流） | 合成流通过；真实断流/断网**未验证** |
| 文件封装（Remux） | `birecorder-media` + FFmpeg | `final-delivery-remux.json`：`remuxExit=0`、`decodeExit=0`、`sourceSha256Before=After=aa4af420…`、`status=PASS` | 合成录制产物 PASS；**保留原件已验证**；真实 B 站 FLV（H.264/HEVC、多分段）**未验证** |
| 录制历史（录制库） | 网关 `src/file-index.js` 扫描输出目录（非数据库） | `final-delivery-room-crud.json` 等；UI `LibraryPage.vue`/`HistoryPage.vue` 存在 | 离线 CRUD/索引通过；海量真实文件/长时间增长未验证 |
| 异常退出恢复 | 壳 `MainForm`/`GatewayProcess` + 网关进程监督 | `final-verified-faults.json` 合成流 PASS；`AppData\Local\BiliRecorder\.installing-*` 残留说明安装异常路径有已知瑕疵 | 合成流通过；真实长时间运行**未验证** |
| 磁盘空间不足 | Core FLV 写失败清理 + 补丁 `7b9b359` 单测；媒体 CLI 磁盘不足用例 | 证据文件 `final-verified-faults.json` 含 write-fail 场景（报告声明）；本次未重跑单测 | 有代码+单测；**真实磁盘耗尽未验证** |
| 安装/升级/卸载 | `birecorder-setup` + `birecorder-installer/*.ps1` | `final-verified-installer-lifecycle.log` 338 行，`[PASS]` 多处（初始安装 0.5.0、重复安装、数据哨兵等）；`final-delivery-uninstall-verification.json`：`PASS`、`dataPreserved=true`、`appRemoved=true`、快捷方式移除 | 隔离目录实测通过（报告声明+日志在场）；**干净 VM / 无 WebView2 自动安装未实测**；升级失败残留 `.installing-*` 已确认 |
| 真实 B 站端到端 | — | 无任何证据 | `WAITING_FOR_USER_AUTHORIZATION`，**从未执行** |
| 长期稳定性 soak（24h+） | — | 仅 60–70 s 合成 soak（`final-delivery-soak.json`，`elapsedSeconds=70`、`maxBytes≈9.6 MB`） | **未验证** |
| 多屏/多 DPI、断电、签名、自动更新、法律合规 | — | — | **未实现 / 未验证**（见 KNOWN_ISSUES B） |

**本次没有重跑**：UI 构建/类型检查/ESLint、Playwright 浏览器回归、安装器生命周期、Remux、soak——均为报告声明层，计划在基线建立后、隔离目录中按需复验。

---

## 6. 安全执行计划（按顺序，每步有验收与回滚）

原则：**先备份后动手；只新增不覆盖；小步提交；不删历史；每个写入动作可回滚。** 任何时间发现与预期不符即停并报告。

### 步骤 0 — 前置确认（需负责人一句话确认，非阻塞只读部分）

- 确认 Qoder/Trae CN 侧已停止编辑本工作区（现场有 17 个 `Trae CN` 进程）。确认前我只做只读/新增报告文件，不启动构建、不写 Git。
- 确认后，以下步骤可全部由我自主执行。

### 步骤 1 — 备份（最高优先，未完成前禁止任何写入类 Git 操作）

备份根目录：`C:\Users\kglpl\Desktop\BiliRecorder-backups\2026-12-27\`（项目外，不污染工作区；需约 2–2.5 GB，当前剩 ~15 GB，可容纳）。

| 备份项 | 做法 | 产物体量 |
| --- | --- | ---: |
| 根仓库全部引用与对象 | `git bundle create root-all.bundle --all` | ~27 MB |
| Core 仓库全部引用与子模块指针记录 | `git bundle create core-all.bundle --all` + `git submodule status > core-submodules.txt` | ~7 MB |
| 根仓库未提交已跟踪改动 | `git diff --binary > root-tracked.patch`（含删除项） | 小 |
| 根仓库未跟踪但非忽略文件 | `git ls-files --others --exclude-standard -z` 清单 + 归档（约 300 MB，主要是 research/） | ~300 MB |
| Core 各 worktree 未提交改动 | `lifecycle` 的 `HttpApiClient.cs` diff 补丁 + 文件副本；`npm-worktree` 子模块指针状态文本 | 小 |
| 关键交付二进制 | 复制 `final-delivery/` 7 个主包 + `SHA256SUMS.txt` + 全部交付文档；另复制 `dist/BiliRecorder-0.5.0-win-x64.zip`（+ 可选 tar） | ~1.5–2.0 GB |
| 校验清单 | 对备份产物生成 `BACKUP_SHA256SUMS.txt`，抽样/全量重算比对；记录源文件与副本哈希一致 | 小 |

验收：bundle 可 `git bundle verify`；副本哈希与源一致；备份清单落盘。回滚：备份只读，不涉及回滚。

异地备份（建议）：C: 单盘无冗余。请负责人提供一个外置盘/网盘目录（或授权把新增提交推到 GitHub 备份分支）。完成前所有成果仅在本机。

### 步骤 2 — 根仓库收尾为可追溯交付基线

1. 从 `572072d` 新建工作分支（如 `handover/2026-12-27`），只 `git add` 明确的文档/证据路径（`AGENTS.md`、`final-delivery/*.md`、`release/0.5.1/*`、`final-delivery/licenses/GPL-3.0.txt`、`final-delivery/licenses/UPSTREAM_AND_MODIFICATIONS.md`、`final-delivery/THIRD_PARTY_*.md`、`FFMPEG_*.md`、`docs/COMPETITION_PREPARATION_2026.md`、`HANDOVER/`、本报告；`research/` 日志按目录决定是否纳入），禁止 `git add -A`。
2. 提交信息写明「0.5.1 最终交付文档与接管审计基线」；打本地标签 `delivery-0.5.1-final`；`git status` 复核剩余项只有 `.gitignore` 覆盖的二进制与运行产物。
3. 不执行 `reset --hard` / `clean` / `checkout --` / `rebase`；不改写既有 57 个提交。
4. 验收：`git fsck` 无错；`git show delivery-0.5.1-final` 内容与磁盘交付文档一致。

### 步骤 3 — 建立唯一开发基线

| 基线项 | 取值 |
| --- | --- |
| 根仓库基线 | `stage-2` → 步骤 2 的收尾提交（tag `delivery-0.5.1-final`） |
| Core 基线 | `birecorder/stage-2-runtime-cookie` = `7b9b359`（继承 `3a81809`），上游 `v2.20.0/a27640a`，子模块 `08fd0be` / `28aa6c6` |
| 必须继承的补丁 | 仅 Core 两个提交（Cookie 隔离、FLV 磁盘失败测试）；其余为官方原样 |
| 不继承的实验代码 | `lifecycle` 的 `HttpApiClient.cs` 未提交修改（先存为 `experiments/patches/synthetic-liveapihost.patch` 归档，不合入）、`npm-worktree`、`reliability` 分支仅保留不动 |

- 建立 `development` / `release` 隔离：`main`＝交付基线，功能走短分支，发布打 tag；构建产物只进 gitignore 的 `dist/`、`.artifacts/`；每次发布在新目录 `release/<version>/` 留清单。
- 可复现构建环境：固定使用 `experiments/tools/dotnet`（SDK 8.0.100）+ 交付包 `runtime/node.exe`（v24.22.3）；在项目内写一个 `scripts/dev-env.ps1` 统一设置 `DOTNET_ROOT`、`PATH`、`PSModulePath`、`NUGET_PACKAGES`；先在隔离输出目录重建 `BililiveRecorder.Cli` 与 `BackendHost` 验证工具链。
- 版本规则：SemVer，下一开发版本 `0.6.0-dev`；0.5.1 及其之前资产只读归档。
- 历史保留：`experiments/`、`prototypes/`、`research/`、`final-delivery/history/`、`artifacts/` 全部保留；仅在确认备份后考虑给陈旧解包目录改名加注（如 `BiliRecorder-0.5.1-win-x64.stale-f29c6cc/`）并同步更新交付说明。

### 步骤 4 — 修复与功能开发优先级（小步提交、可回滚、每步有测试）

P0（真正确认的缺陷，先修）

1. 安装器异常/失败后 `.installing-*` 残留：增加检测、可安全清理（无安装进程时）与提示；复测 ACL 拒绝回滚场景。
2. 清理本机 `%LOCALAPPDATA%\BiliRecorder\.installing-4e7be…` 残留（属用户数据目录，执行前按保护规则单独确认）。
3. 下次重建源码包时修正 `ffmpeg.exe` 哈希 62 位笔误。
4. 统一脚本/测试对 `PSModulePath` 的依赖，避免继承污染导致误报。

P1（可靠性收口，优先级最高缺口）

5. 真实 B 站端到端验收（**需负责人授权**）：按 `docs/REAL_ENVIRONMENT_TESTING.md`，在负责人本机用其自身账号/环境变量方式提供 Cookie（不落盘、不入库、不入日志），验证：添加房间 → 开播自动录制 → 断流重连 → 分段 → 弹幕 XML → Remux → 录制库/历史 → 崩溃恢复。
6. 24h/72h 真实长时运行 soak；真实磁盘接近满/中途耗尽的受控测试；多屏/DPI 抽检。
7. 干净环境安装/升级/卸载复验（用户配置目录隔离；无 WebView2 场景准备后测）。

P2（体验与维护）

8. 自动更新机制（先设计后实现）。
9. 用户文档、故障排查、维护说明与 0.6.0 交付清单、SHA-256、Release 发布。
10. Authenticode 签名（依赖负责人提供证书）、法律合规意见（外汇/外部）。

### 步骤 5 — 交付验收（0.6.0）

- 产出：可安装 EXE、完整依赖、安装/升级/卸载流程、自动录制与封装验证证据、长稳报告、数据保护与异常恢复验证、SHA-256 清单、用户说明、开发维护说明、GitHub Release。
- 未完成项（签名、法律、特定环境）如实标 `PARTIAL/BLOCKED/NOT TESTED`，不得虚构通过。

---

## 7. 需要负责人决定或授权的事项清单

| # | 事项 | 类型 | 当前处理 |
| --- | --- | --- | --- |
| 1 | 关闭/确认 Qoder（Trae CN）不再编辑工作区 | 并发保护 | 等待一句话确认后开始写入类操作 |
| 2 | 提供异地备份介质（外置盘/云目录）或授权 GitHub 备份推送 | 防单盘丢失 | 先做本地备份，不擅自推送公开仓库 |
| 3 | 真实 B 站账号/Cookie/直播间授权与时段 | 核心未验证面 | `WAITING_FOR_USER_AUTHORIZATION`，不阻塞其他开发 |
| 4 | 清理 `%LOCALAPPDATA%\BiliRecorder\.installing-4e7be…` | 用户目录写入 | 待确认（确认无安装进程且为用户残留） |
| 5 | 是否允许后续清理超大构建缓存（`birecorder-installer\.runtime` 37 GB 等） | 释放磁盘 | 不删除；仅在空间不足时提出方案 |
| 6 | Authenticode 证书 | 外部依赖 | 未提供前保持未签名并如实声明 |
| 7 | 公开仓库 0.6.0 发布内容审核（新增/改动文件、许可与通知文本） | 公开行为 | 发布前提交清单给你确认 |

## 8. 本次审计明确「禁止 / 未做」的事

- 未执行 `git reset/clean/checkout/commit/stash/push`；未修改任何源码、文档、配置、交付物。
- 未删除/移动/改名任何文件（本报告为唯一新增文件）。
- 未读取 Cookie/凭据/个人数据；未访问 `Desktop\DouyinLiveRecorder`（直播哨兵相关目录）内容，未改动其配置。
- 未启动长时间录制、未安装/卸载任何软件、未改系统设置、未联网写入（GitHub 仅 GET）。
- 未把报告声明中的未执行测试（UI 构建/浏览器回归/安装生命周期/真实录制）标为通过。

---

### 附：本次关键核验数据留存位置

- 交付物：`final-delivery/SHA256SUMS.txt`（本地重算一致）；GitHub API 返回见本报告 §3.2（可重复查询）。
- 证据目录：`research/stage-9/release-audit/`、`research/stage-10/final-audit/`（本次只读）。
- 残余隔离构建：`project/birecorder-installer/dist/`、`final-delivery/history/`、`artifacts/`（本次只读）。
- 本报告：`docs/TAKEOVER_AUDIT_2026-12-27.md`。