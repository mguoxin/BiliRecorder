# 02 官方上游差异报告

- 日期：2026-12-28
- 上游仓库：`https://github.com/BililiveRecorder/BililiveRecorder`（GPL-3.0，`archived=false`，默认分支 `dev`）
- 本地只读参考：`project/BililiveRecorder`（`upstream` remote、`v2.20.0` 标签、`upstream/dev` 分支）
- 关键结论：**官方稳定版仍是 `v2.20.0`；`dev` 的 .NET 10/WBI 更新是开发分支内容，绝不能直接当作生产基线。** D+ 建议生产继续锁定 `v2.20.0` + 两个最小本地提交；另设隔离验证分支评估 `upstream/dev` 后，再决定是否升级基线。

## 1. 官方仓库实时状态（[已验证事实]）

来源：GitHub API `https://api.github.com/repos/BililiveRecorder/BililiveRecorder`、`https://api.github.com/repos/BililiveRecorder/BililiveRecorder/releases/latest`，以及 `git ls-remote https://github.com/BililiveRecorder/BililiveRecorder HEAD refs/heads/dev refs/tags/v2.20.0`；读取日期 2026-12-28。

| 项目 | 值 | 判定 |
| --- | --- | --- |
| 仓库 | `BililiveRecorder/BililiveRecorder`，未归档 | 官方唯一核心技术基线 |
| 默认分支 | `dev` | 开发分支，不等于稳定版 |
| 官方 `HEAD` / `refs/heads/dev` | `7c223ae0ca32fe96201d18b6558ad066f8082844` | 最后 push：`2026-11-24T12:35:55Z`（API `pushed_at`） |
| 最新 Release（latest） | `v2.20.0` | **当前唯一稳定发布基线** |
| `v2.20.0` 发布页 | `https://github.com/BililiveRecorder/BililiveRecorder/releases/tag/v2.20.0` | 发布 ID `392095280` |
| `v2.20.0` 发布时间 | `2026-09-19T14:15:36Z` | `prerelease=false`，`draft=false` |
| `v2.20.0` 标签提交 | `a27640a33bcc35e09c76111c14e1d3627805e483` | 与本地 `v2.20.0` 一致 |
| Release 的 target | `dev` 分支 | 官方发布流程由 dev 打标签；但发布的二进制/标签是稳定点，`dev` 后续提交尚未再次发布 |
| 本地 `upstream/dev` | `7c223ae0ca32fe96201d18b6558ad066f8082844` | 与官方当前 `dev` 一致（2026-12-28 检查） |

### 1.1 官方稳定版与开发分支对比

| 维度 | 官方稳定版 `v2.20.0` | 官方开发分支 `dev`（截至 2026-12-28） | Phase 0 结论 |
| --- | --- | --- | --- |
| 性质 | 已发布 Release 标签，经过官方发布流程 | 最新提交，可能含未发布重构/依赖升级 | **生产基线只用稳定版** |
| Core 目标框架 | `net472;net8.0`（CLI 为 net8.0） | Core/CLI 升 `net10.0`；WPF 仍 net472；Flv/ToolBox 仍 netstandard2.0 | 不能把 .NET 10 变化当作已生产验证 |
| 相对 `v2.20.0` 提交数 | 0 | 7 个 | 差异可控但涉及全局依赖与运行时 |
| 是否已发布稳定标签 | 是 `v2.20.0` | 否（截至检查无新稳定 Release） | `dev` 只进入隔离验证分支 |
| 与本地基线关系 | 本地 `birecorder/stage-2-runtime-cookie` = `v2.20.0` + 2 个本地提交 | 本地 `upstream/dev` 仅作只读参考，未合并入生产分支 | Phase 1 前保持现状 |

## 2. 官方 `v2.20.0..upstream/dev` 的 7 个提交

以下为本地 `git log --format='%H|%ad|%s' --date=short v2.20.0..upstream/dev` 原始顺序（新→旧）：

| # | 完整提交 | 日期 | 主题 | 影响摘要（源码/diff 核对） |
| --- | --- | --- | --- | --- |
| 1 | `7c223ae0ca32fe96201d18b6558ad066f8082844` | 2026-10-12 | `feat: expose wbiSign to userscript` | 7 文件 +233/-8：`BililiveRecorder.Core/Api/Http/HttpApiClient.cs`、`Wbi.cs`、`DependencyInjectionExtensions.cs`、`Scripting/Runtime/JintWbi.cs`、`UserScriptRunner.cs` 及相关测试；将 WBI 签名能力暴露给用户脚本 |
| 2 | `aefe64af662903dedaae6e659486bb46fe528886` | 2026-11-24 | `fix(wpf): pin ModernWpfUI 0.9.5 to keep the Chinese resources` | WPF 桌面依赖固定版本，避免中文资源回归 |
| 3 | `5db9fc05c32ae3aef5527bc42a618cb8f84043c1` | 2026-11-24 | `fix(build): unblock net4.8 tests and the WPF build on MSBuild 18` | 修复 MSBuild 18 下 net4.8 测试与 WPF 构建 |
| 4 | `ca9eb9f2023ad5b733fc548e707f2b1b97cdf5f6` | 2026-11-24 | `chore(tooling): refresh config_gen npm dependencies` | `config_gen` 工具链 npm 依赖与锁文件刷新 |
| 5 | `b53d20fb5685a52f1f49c168e407f025e6b449bb` | 2026-11-24 | `chore(deps): refresh NuGet dependencies` | NuGet 依赖大版本刷新（见 2.2） |
| 6 | `5d8ddf61334de59856a32cfe1d1da5659568c5a0` | 2026-11-24 | `chore: target .NET 10 LTS` | 目标框架与 .NET 10 过时 API 迁移（见 2.1） |
| 7 | `2744d605b93fec44d00a7957de93ec3148e412fc` | 2026-09-16 | `chore: upgrade CI and dev tooling versions` | CI 与开发工具版本升级 |

整体 diff：`git diff --stat v2.20.0..upstream/dev` 显示 **51 个文件变更，+1784/-474**；除 Core/WBI 外，大量变更是 csproj、`Directory.Build.props`、`global.json`、Dockerfile、Web 项目、测试项目与锁文件。它是一次跨 .NET 版本与依赖面的维护批次，不是单个小补丁。

### 2.1 `.NET 10 LTS` 提交的具体变化（`5d8ddf61334de59856a32cfe1d1da5659568c5a0`）

基于本地 `git show 5d8ddf6` 摘要：

- 目标框架：
  - `BililiveRecorder.Cli`：`net8.0` → `net10.0`。
  - `BililiveRecorder.Core`：`net472;net8.0` → `net472;net10.0`（保留 net472）。
  - `BililiveRecorder.Wpf` 仍为 .NET Framework 4.7.2（不迁到 net10）。
  - `BililiveRecorder.Flv`、`BililiveRecorder.ToolBox` 保持 `netstandard2.0`，仅依赖版本更新。
  - Web 项目、CI、Docker 与相关工具转到 10.0。
- API/工具链迁移：CLI 移除 `System.Diagnostics.Process 4.3.0` 包；替换 .NET 10 过时 API（如 `ServicePointManager.Expect100Continue`、`X509Certificate2` 构造改为 `X509CertificateLoader`）。
- 依赖大版本升级（官方 diff 中可见）：`Microsoft.Extensions.*` 10.0.15、`Serilog` 4.4.0、`Serilog.AspNetCore` 10.0.0、`Flurl` 4.0.0、`Jint` 4.18.1、`Fluid.Core` 2.41.2、`Newtonsoft.Json` 13.0.4、`RecyclableMemoryStream` 4.0.1、`Nerdbank.Streams` 2.14.416、`System.IO.Pipelines` 10.0.15、`FastHashes` 5.0.0、`Spectre.Console` 0.57.2、WPF `CliWrap` 3.10.5、`Hardcodet.NotifyIcon.Wpf` 2.0.1、`ModernWpfUI` 0.9.5 等。

### 2.2 WBI 功能变化（`7c223ae`）

- 上游将 WBI 签名实现抽为可被用户脚本调用的能力：新增 `JintWbi`、`UserScriptRunner` 接入、`Wbi.cs` 与 DI 调整，测试新增 `JintWbiTests.cs`（+120 行）。
- 同时 `HttpApiClient.cs` 有改动；本地实验 worktree（`experiment/synthetic-stream`、`test/synthetic-stream-loopback`）恰好也改了 `HttpApiClient.cs` 的 nav URL 以支持合成流 loopback Mock——但这只是本地实验，**不属于上游变化，也不进入生产**。
- 对本产品的直接影响判断：
  - WBI 属于官方 Core 的签名/请求能力，BiliRecorder 自己**不重写签名、不复制实现**；升级到含 WBI 提交的上游后由官方 Core 自行处理。
  - 由于本地生产补丁没有改 `HttpApiClient.cs`/`Wbi.cs`，与 `7c223ae` 文件不重叠；但一旦未来需要本地改 `HttpApiClient.cs`，必须先与上游对齐，避免再次产生冲突。
  - **待验证**：含 WBI 的 `dev` 在当前官方线上接口下的真实表现，本阶段不得以真实账号/直播验证；只能在后续经授权的真实服务阶段验证。

## 3. 本地 Core 与官方上游差异

### 3.1 本地相对官方稳定版（`v2.20.0..HEAD`）

仅 3 个文件、+132/-14：

| 本地提交 | 改动 | 必要性判定 | 风险/依赖 | D+ 建议 |
| --- | --- | --- | --- | --- |
| `3a81809` `fix(core): keep runtime cookies out of config and logs` | `ConfigParser.cs`：运行时 `BREC_COOKIE` 覆盖、序列化前临时移除、停止 debug 打印配置 JSON；新增 `RuntimeCookieTests.cs` | **必需（安全/隐私）**。当前 BackendHost 用 `BREC_COOKIE` 把 DPAPI 加密保存的 Cookie 注入官方 CLI；若移除补丁，Cookie 可能被写回官方配置/日志 | 与上游 `ConfigParser.cs` 无直接改动重叠（上游 7 提交未改此文件），但升级后仍须实际构建与运行 `RuntimeCookieTests`；需注意 `ConfigParser` 静态锁与多线程保存行为 | **保留并优先上游化**；在升级验证分支中先证明上游版本无等价能力，再保持补丁；若上游接受等价修复，再移除本地提交 |
| `7b9b359` `test(flv): cover disk-full write failure cleanup` | 仅在 `WriterTests.cs` 新增磁盘满写入失败清理测试与 FaultStream 桩（+43），无运行时变化 | **建议保留（测试资产）**；用于保护官方 FLV 写入失败清理路径 | 纯测试，无产品风险；上游测试文件未来可能冲突 | 保留为回归测试；可独立上游贡献，绝不删除或弱化为通过 |

### 3.2 本地补丁与官方 `dev` 的兼容性初判（静态）

| 检查项 | 结果 | 依据 |
| --- | --- | --- |
| 文件重叠 | 无重叠：本地改 `Core/Config/ConfigParser.cs` 与 `Flv.Tests/WriterTests.cs`；官方 dev 改 `Core/Api/Http/HttpApiClient.cs`、`Wbi.cs`、DI、Scripting、`Web`、csproj、测试项目等 | `git diff --name-only` 两侧对比 |
| 潜在语义冲突 | 低–中：安全补丁属于配置加载/保存路径，上游 .NET 10 与依赖升级可能影响配置序列化/测试目标框架；必须编译与运行 `RuntimeCookieTests` 验证 | 静态判断；**待实际验证** |
| 子模块变化 | 官方 dev 未见 WebUI/test-data 指针变更（需升级时再核对）；当前本地子模块分别为 `08fd0be`、`28aa6c68` | `git submodule status` / diff |
| 工具链要求 | 升级到 dev 将要求 .NET 10 SDK 与对应 NuGet 缓存；当前产品安装包内自带 .NET 8 运行时（Shell/BackendHost 为 net8.0），需重新设计宿主/发布 | 构建发布风险，不在 Phase 0 执行 |

## 4. 官方构建/发布渠道的关键差异

- 官方提供 Windows 桌面 WPF、CLI、Web（GraphQL）与 Docker 等产物；BiliRecorder 只复用 **官方 Core 录制核心**，不采用官方 WPF/WebUI 作为产品 UI（D1/D3 已定）。
- 当前产品中：
  - `BililiveRecorder.Core`、`BililiveRecorder.Cli`、`BililiveRecorder.Web` 来自官方仓库本地工作树；`BackendHost` 以子进程方式托管官方 CLI（见 04）。
  - `project/BililiveRecorder/webui/source` 子模块是官方 WebUI，仅用于对照/兼容，不作为 BiliRecorder 产品 UI。
- 官方 `dev` 的 WPF 改动（ModernWpfUI、MSBuild 18）对本产品路径无直接收益；CLI/Core 的 .NET 10 才是升级评估重点。

## 5. 依赖兼容性与迁移成本初判

| 维度 | 当前生产（`v2.20.0`，.NET 8 CLI/Core） | 若升级到 `dev`（.NET 10 + 新依赖） | 成本/风险 |
| --- | --- | --- | --- |
| 运行时 | 产品包自带 .NET 8 运行时（Shell/BackendHost net8.0），官方 CLI net8.0 | CLI/Core 需 .NET 10 运行时；Shell/BackendHost 是否同步升 net10 需单独设计 | 中–高：安装包体积、运行时裁剪、干净机器验证 |
| SDK/构建 | 现有构建脚本基于 .NET 8 SDK | 需 .NET 10 SDK、NuGet 新版本、MSBuild 18 相关修复 | 中：本地与 CI 需要新工具链；需许可证/分发清单复核 |
| NuGet 大版本 | 旧依赖通过现有测试 | Serilog/Flurl/Jint/Fluid/Spectre 等大版本升级，API 兼容需编译验证 | 中–高：官方已改自身代码，BackendHost 仅通过 CLI HTTP 交互，直接编译面较小但行为需回归 |
| 本地补丁 | `ConfigParser` 基于 .NET 8 | 必须移植并验证 `RuntimeCookieTests` | 低–中（文件无重叠），但不可假设零冲突 |
| WBI | `v2.20.0` 既有实现 | 新逻辑暴露出用户脚本能力；HTTP 请求路径有改动 | **待验证**：真实 B 站接口（未授权）不可在当前阶段验证；只能先做离线/合成流/单元测试 |
| 发布合规 | 0.5.1 已整理 FFmpeg/NuGet/npm 许可 | .NET 10 运行时、NuGet 新版本将改变第三方清单与通知文本 | 中：需重做依赖许可审计、对应源码与修改说明 |
| 回退 | 当前稳定 | 若升级失败，可回退到 `v2.20.0` + 本地补丁的既有分支 | 低：不得直接改写生产分支，用独立验证分支 |

**结论**：不能因为官方 `dev` 已有 7 个提交就直接切换。迁移成本主要在 .NET 10 运行时/构建链、依赖许可清单和真实行为验证，而不是 `Wbi` 单个功能。

## 6. 后续持续跟进上游的策略（[设计决策建议]）

1. **双基线记录**：
   - 生产基线：`v2.20.0` `a27640a` + 本地 `birecorder/stage-2-runtime-cookie` @ `7b9b359`。
   - 观察基线：`upstream/dev` 当前 `7c223ae`，仅作阅读和独立验证分支来源。
2. **不直接 merge dev 到生产**：建立专用验证分支（例如 `experiment/upstream-dev-net10`，Phase 1 之后需要单独授权才创建）；在该分支：
   - 记录新上游 commit 与子模块；
   - 移植本地两个补丁；
   - 编译 Core/CLI 单元测试与 FLV 测试；
   - 用合成流跑 CLI 录制/分段/停止（不接真实 B 站）；
   - 运行 `RuntimeCookieTests`、磁盘满测试、配置保存/加载测试；
   - 检查 NuGet/运行时许可证清单；
   - 给出“是否升级生产基线”的报告与完整回滚方案。
3. **升级触发条件**：仅当官方发布新稳定 Release（非 prerelease）或负责人明确批准试用 `dev`，且上述验证全部通过，才更新生产 Core 基线。
4. **上游化优先**：
   - `3a81809`：先检查上游是否已有等价“运行时 Cookie 不落盘/不打印”能力（当前 `v2.20.0` 没有；dev 也没有）；若上游接受等价补丁，则删除本地副本；否则保持本地最小补丁。
   - `7b9b359`：作为测试提交可单独向上游贡献，不阻塞。
5. **每次同步必须留证**：上游 commit、diff 范围、构建/测试日志、失败清单、回滚点写入 `docs/DECISIONS.md` 与新阶段报告；禁止无审查的 `ours`/`theirs` 全局冲突处理。

## 7. 参考命令（只读复核）

```powershell
$up = 'C:\Users\kglpl\Desktop\BiliRecorder\project\BililiveRecorder'
git -C $up log --format='%H|%ad|%s' --date=short v2.20.0..upstream/dev
git -C $up diff --stat v2.20.0..upstream/dev
git -C $up diff --stat v2.20.0..HEAD
git -C $up show --stat 5d8ddf61334de59856a32cfe1d1da5659568c5a0
git -C $up show --stat 7c223ae0ca32fe96201d18b6558ad066f8082844
git -C $up submodule status
git ls-remote https://github.com/BililiveRecorder/BililiveRecorder HEAD refs/heads/dev refs/tags/v2.20.0
```

## 8. 证据局限

- 官方 `dev` 的真实 B 站行为、`v2.20.0` 与新依赖在 Windows 10 环境的实际构建，本阶段均**未执行**；报告中关于兼容性的判断明确为静态分析或待验证，不视为运行证据。
- 上游 Release 信息来自 2026-12-28 的 GitHub API 读取；如官方此后发布新标签，应由下一阶段重新核对，但不得追溯改变本基线冻结值。