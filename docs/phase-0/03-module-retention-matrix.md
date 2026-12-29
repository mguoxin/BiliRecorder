# 03 模块保留与重构矩阵

- 日期：2026-12-28
- 适用范围：BiliRecorder 当前根仓库 `project/` 下全部产品模块（基线见 01）
- 决策原则：D1 D+ 路线——**保留有价值模块、重新组织产品架构、Core 紧贴官方上游、不重写录制核心、不全量推倒重写**
- 结论摘要：没有模块需要整体推倒重写；Core 保留；Shell/BackendHost/Media CLI/安装器以调整或重构为主；Gateway 从“薄代理 + UI 适配器”升级为产品控制面；Vue UI 保留技术栈并按 UI2 v2 重构；配置/历史/队列从 JSON+扫描迁移到 SQLite；日志与测试体系保留框架并扩充契约与故障注入。

## 1. 取舍总表

| 模块 | 决策 | 目标职责 | 主要依赖 | 迁移风险 | 目标阶段 |
| --- | --- | --- | --- | --- | --- |
| Core（官方 BililiveRecorder 核心） | **保留**（最小补丁） | 唯一录制引擎：开播检测、拉流、录制、分段、断线恢复、官方 API/GraphQL | 官方上游 `v2.20.0`；BackendHost 子进程托管 | 低（不改核心）；升级上游时中 | 全程；升级验证另立分支 |
| BackendHost（.NET 8） | **调整**（扩充为受控进程与文件操作宿主） | 启动/监控/停止官方 CLI；Job Object 清理；Cookie 管道/环境注入；文件打开/播放/回收；只读“文件已关闭”探测；不承载业务/不写产品数据库 | Gateway（父进程）；官方 CLI；Windows 安全 API | 中：修改 .NET 进程边界需回归安装/杀进程/清理 | Phase 1–4 |
| Gateway（Node.js） | **重构**（保留回环安全壳，重构内部为产品控制面） | 统一 REST `/api/v1` + 事件流；SQLite 独占读写；房间/会话/历史/文件/队列/通知/设置服务；调用 BackendHost、Media CLI；凭据 DPAPI 管理；官方 CLI 代理兼容层 | Node ≥20（当前 engines）；SQLite 引擎（Phase 1 定）；BackendHost；Media CLI；Core HTTP/GraphQL | 高：全部产品数据和队列入口集中于此，必须分阶段迁移并保留回滚 | Phase 1–4 |
| Shell（WinForms + WebView2 + .NET 8） | **调整** | 单实例、托盘、WebView2 宿主、启动/接管/优雅停止 Gateway；窗口关闭仅隐藏；更新启动参数；不直接读写产品数据库 | Gateway 进程/会话文件/控制文件/关闭管道；WebView2 Runtime | 中：必须保持“Shell 异常退出不中断录制”的既有可靠性 | Phase 1/Phase 3/Phase 5 |
| Vue UI（Vue 3 + TypeScript + Vite） | **重构**（保留技术栈与构建体系） | 12 视图 UI2 v2；只调用 Gateway `/api/v1` 与事件流；不接触官方 Core 私有接口；状态词汇与 Gateway 一致 | Gateway REST/事件；共享设计令牌/组件 | 中：页面扩展、令牌替换、P0 契约修复、e2e 更新 | Phase 1–4 |
| Media CLI（Node.js） | **调整**（保留 Remux 核心算法） | 单次 Remux/修复子进程：FFprobe 探测、`-c copy`、临时文件、完整校验、哈希、硬链接原子发布、manifest；由 Gateway 队列调用，不自行管理队列 | FFmpeg/FFprobe（版本目录 runtime）；Node；工作目录与文件锁 | 低–中：现有 12/12 媒体保护测试是资产，需补 `Verifying` 阶段与原子回滚验证 | Phase 2 |
| 安装器（PowerShell installer + WinForms Setup） | **调整**（V1 保留现有架构并修缺口） | 校验/安装/升级备份/回滚/卸载/数据备份恢复/诊断；修复 WebView2 联网行为披露、`.installing-*` 清理与升级锁；后续再评估自动更新 | 版本 ZIP/EXE 包；PowerShell 5.1；HKCU；当前数据目录约定 | 中：涉及用户系统安装状态；本阶段不改；Phase 5 必须隔离安装验证 | Phase 5 |
| 配置管理（当前 `ui-settings.json` / `rooms.json` + 官方 config） | **重构**（迁移入 SQLite，秘密继续 DPAPI） | 产品设置与房间偏好由 SQLite 持久化；官方录制配置仍由官方 Core 管；秘密不入库、不入日志 | Gateway SQLite；`credentials.dpapi`；官方 CLI 配置 API | 高：迁移需备份、幂等、失败回滚；不破坏 0.5.1 数据 | Phase 1–2 |
| 日志与诊断 | **调整**（保留脱敏框架，结构化扩充） | Gateway 结构化 JSONL + 分类；官方 stdout/stderr 轮转；BackendHost 事件；诊断导出；UI 运行日志页；支持队列/任务追踪 ID | `logger.js`、`security.js`、`accounts`/BackendHost 日志、Gateway 日志目录 | 低–中：必须继续脱敏、限制大小、禁止 Cookie/Token | Phase 1、Phase 4 |
| 测试体系 | **保留并扩充** | 保留现有单测/自测/安装/故障注入/媒体保护套件；新增契约测试、状态机测试、崩溃恢复测试、迁移测试、UI 交互回归 | 现有 `tests/`、`birecorder-gateway/test/`、`birecorder-media/test/`、`birecorder-ui/tests/` | 中：旧测试中合成契约可能掩盖缺陷，需同步纠正，不能删除或弱化 | 每阶段 |

## 2. 逐模块说明

### 2.1 Core（官方 BililiveRecorder 核心）

- **现状证据**：`project/BililiveRecorder`，主工作树 `birecorder/stage-2-runtime-cookie` @ `7b9b359`；相对 `v2.20.0` 仅 `ConfigParser.cs`（运行时 Cookie 隔离）和 `WriterTests.cs`（磁盘满测试）两个提交（详见 01、02）。正式交付声明“官方录制能力没有被重写或替换”。
- **决策：保留**。不重写开播检测、录制、分段、断线恢复、官方 API 与 Web/GraphQL 能力；不采用官方 WPF/WebUI 作为产品 UI。
- **迁移动作**：无核心功能改动；Phase 1 只继续通过官方 CLI/API 对接。`ConfigParser.cs` 补丁保持到上游等价能力出现并被验证；`WriterTests.cs` 保留。
- **依赖关系**：由 BackendHost 启动官方 CLI；Gateway 通过 HTTP/GraphQL 读取状态、通过官方房间 API 发 start/stop/split（与现有 `ui-adapter.js:511-512` 一致）；Vue UI 不直接连 Core。
- **风险**：上游 `dev` 的 .NET 10/WBI 未验证（02）；本地补丁在上游升级时需重新编译验证；实验 worktree 的 `HttpApiClient.cs` 修改绝不能合入生产。

### 2.2 BackendHost

- **现状证据**：路径 `project/birecorder-gateway/BackendHost/`（`BackendHost.csproj`、`Program.cs`、`FileOperations.cs`；没有独立 `birecorder-backend` 顶层目录）。`gateway/src/backend.js` 启动它；`Program.cs` 含 Job Object 清理、日志管道、凭据读取/DPAPI、命名管道 shutdown secret；`FileOperations.cs` 执行 `file-open`、`file-recycle`、`file-play`，带路径/重解析点/文件类型校验（`FileOperations.cs` 的 `EnsureContained`、`InspectEveryComponent`、`OpenWithoutFollowing` 等）。
- **决策：调整（保留边界并扩充安全能力）**。
  - 保留：官方 CLI 子进程生命周期、Job Object、网关死亡清理、stderr/stdout 轮转、秘密输入保护、文件操作白名单。
  - 新增（Phase 2/4 按需）：`file-closed-check`（只读探测写者是否仍持有文件句柄，供 07 的封装门禁使用）；如需自动更新/外置进程管理再评估，不在 V1 核心路径增加无关职责。
  - 禁止：BackendHost 不写产品 SQLite、不管理 Remux 队列、不发通知、不承担 UI 业务逻辑。
- **依赖**：Gateway 启动并监控 BackendHost；BackendHost 启动官方 CLI；Shell 不直接调用 BackendHost（通过 Gateway）。
- **迁移风险**：中等。任何对 `Program.cs` 的修改都必须保留现有进程清理与秘密保护行为，并跑既有 Gateway/Shell 自测；`FileOperations.cs` 修改必须保持路径沙箱与播放/回收安全限制。

### 2.3 Gateway

- **现状证据**：`project/birecorder-gateway/src/` 包含 `gateway.js`（回环 HTTP/WS、认证、Origin/CSRF、静态资源、兼容 API 代理）、`ui-adapter.js`（`/api/snapshot`、`/api/files`、`/api/recordings`、`/api/rooms` 适配、`rooms.json`/`ui-settings.json` 原子写）、`file-index.js`（扫描目录生成文件/录制列表，当前状态推断且 `checksumVerified:false`）、`file-ops.js`、`media-repair.js`、`credentials.js`、`security.js`、`logger.js`、`runtime.js`、`backend.js`、`websocket.js`。`gateway.js:101-110` 创建 runtime 目录、实例锁、session/control 文件；`gateway.js:393-526` 实现 Origin/Token/CSRF 校验与路由；`ui-adapter.js:444-520` 为现有 UI API。
- **决策：重构（保留外层安全网关，升级为产品控制面）**。
  - 保留：回环绑定、单实例锁、Origin/Host/Token/CSRF 校验、静态资源 CSP、受控文件路由、WebSocket 代理、`gateway-session.json`/`gateway-control.json` 生命周期、现有与官方 CLI 的 HTTP 适配能力。
  - 重构：引入 **Product Service**（在 Gateway 进程内，按模块分层）：
    - `db`（SQLite，WAL，独占写者）；
    - `repositories`（LiveRoom / RecordingSession / RecordingHistory / MediaArtifact / RemuxJob / Notification / ApplicationSettings）；
    - `recorder-bridge`（读取官方 Core 状态/事件，归一化为 `recording.started/updated/finished`，维护会话）；
    - `artifact-service`（文件登记、SHA-256 校验记录、缺失/移动处理）；
    - `remux-queue`（单任务调度、状态机、启动恢复）；
    - `notification-service`（持久通知 + 去重）；
    - `event-bus`（SSE `/api/v1/events`，向 UI 推送失效/更新事件）；
    - `api/v1` 路由（见 06）。
  - 兼容层：保留现有 `/api/*`（尤其 `/api/snapshot`、`/api/rooms`、`/api/files`、`/api/settings`、`/api/credentials`）作为迁移期兼容接口，按 P0 修复方案修正；Phase 3 UI 切到 `/api/v1` 后再按决策删除兼容层。
  - 禁止：Gateway 不实现录制协议、不重写 FFmpeg 逻辑、不直接操作 DPAPI 之外的用户秘密；秘密不经事件总线/日志传出。
- **依赖**：Node ≥20（`project/birecorder-gateway/package.json` `engines.node >=20`）；SQLite 引擎与版本随包分发（Phase 1 选型与许可审查）；BackendHost；Media CLI；官方 CLI HTTP/GraphQL。
- **迁移风险**：高。需要防回归：安全校验不可弱化；Gateway 崩溃/重启后 BackendHost/Core 行为符合既有监督语义；JSON→SQLite 迁移必须可回滚且不破坏 0.5.1 数据；旧 UI 在迁移期仍需可用。

### 2.4 Shell

- **现状证据**：`project/birecorder-shell/`（`Program.cs`、`MainForm.cs`、`GatewayProcess.cs`、`GatewaySession.cs`、`ShellOptions.cs`、`ShutdownPipeClient.cs`、`SingleInstance.cs`、`SelfTestRunner.cs` 等）；`ShellOptions.cs:129` 记载网关会话字段；`GatewayProcess.cs:39-104,163-211` 读取/接管 session 与 control；`docs/INSTALLATION.md` 说明关闭仅隐藏托盘、正常退出才请求优雅停止。
- **决策：调整（目标：继续做最小而可靠的桌面壳）**。
  - 保留：单实例、托盘、WebView2、窗口生命周期、启动/接管/优雅停止、异常退出不杀服务、自测。
  - 调整：为 UI2 v2 的 44px 融合标题栏/深浅主题提供匹配的窗口外观与导航事件（具体由 Phase 3 设计实现；若 Qt/WebView2 实机验证失败仍按冻结决策回退原生标题栏，B 站 WebView2 路线不涉及 Qt，沿用当前 WinForms + WebView2 宿主窗口扩展即可）；启动参数透传 runtime/log 目录；配合安装器升级锁/关闭提示（Phase 5）。
  - 不新增：Shell 不读 SQLite、不做 Remux、不发通知业务逻辑（只显示 Gateway 事件/托盘提醒由 UI 或 Gateway 驱动）。
- **依赖**：Gateway 进程与 `gateway-session.json`/`gateway-control.json`；WebView2 Runtime；`.NET 8` Windows Desktop Runtime（自包含发布）。
- **迁移风险**：中。任何改动必须回归单实例、托盘退出、服务接管、Shell 崩溃不影响录制等既有测试；标题栏/DPI 是 Windows 实机项，未验证不得宣称完成。

### 2.5 Vue UI

- **现状证据**：`project/birecorder-ui/src/` 当前 5 页：`pages/RoomsPage.vue`、`HistoryPage.vue`、`LibraryPage.vue`、`LogsPage.vue`、`SettingsPage.vue`（`App.vue:43-51`）；通用组件 `PageHeader`、`MetricCard`、`StatusBadge`、`ConfirmDialog`、`EmptyState`、`ToastStack`、`RoomFormDialog`、`AppIcon`；当前令牌深蓝风格（`styles/tokens.css`，`--bg:#071426`、`--accent:#168bff` 等），并非 UI2 v2；`types.ts` 存在三处 P0 契约问题（`RecordingCommand='start'|'stop'|'segment'`、`RecordingStatus='completed'|'interrupted'|'failed'` 与索引输出不匹配、`checksumVerified:boolean`）。
- **决策：重构（保留 Vue 3 + TypeScript + Vite 技术栈与 WebView2 运行方式）**。
  - 保留：Vue 3、TypeScript、Vite、现有组件化结构、构建脚本、e2e 框架；`AppIcon` 图标体系可保留并按 UI2 v2 图标语义扩展。
  - 重构：按 08 号规范迁移到 UI2 v2 设计令牌、布局与 12 视图信息架构；API 层切到 `/api/v1`；状态与错误展示遵循 06；移除任何依赖扫描推断的“伪造完整状态”。
  - 禁止：不复制抖音录制业务逻辑/数据表/后端代码；只复用 UI/设计规范（D3）。
- **依赖**：Gateway `/api/v1` 与事件流；共享设计令牌包（见 08，Phase 3 先以仓库内共享样式包落地，不引入外部服务）。
- **迁移风险**：中。当前 `ui/gateway-ui-e2e.mjs` 使用合成 `completed` 数据掩盖状态映射缺陷（06 号文档记录），迁移时必须改成真实映射回路的断言，否则属于假通过。

### 2.6 Media CLI

- **现状证据**：`project/birecorder-media/media-cli.mjs` 与 `src/remux.mjs`、`src/lock.mjs`、`src/util.mjs`、`src/official-flv`；已有能力包括：`--audio require|allow|reject`、`--ffmpeg`、`--timeout-ms`、禁覆盖、`stream copy only`、同目录临时文件 `.${operationId}.tmp.${extension}`、源前后 SHA-256 变化检测、输出大小稳定性检查、完整校验、硬链接原子发布（不覆盖）并验证最终哈希、协作锁与陈旧锁回收、失败保留临时产物与 manifest、`--simulate-out-of-space` 等测试钩子。正式 0.5.1 测试记录：媒体保护 12/12 PASS、增长监控回归 1/1 PASS（`final-delivery/TEST_RESULTS.md`）。
- **决策：调整（保留核心算法，接入队列状态机）**。
  - 保留：不重新编码（`-c copy`）、禁覆盖、源保护、临时文件、哈希与 manifest、原子发布、锁。
  - 调整/补充：明确区分 `Running` 与 `Verifying` 阶段（可由 media-cli 输出分阶段 JSON 进度事件，或 Gateway 以独立校验调用/进程阶段划分；具体在 Phase 2 选定并测试）；补充输出容器选择策略（MP4 优先、不兼容回退 MKV，与 07 一致）；`media-repair.js` 同步纳入统一任务模型或明确仅作为独立修复作业；提供受控的进度输出（FFmpeg `-progress`）供 UI 展示。
  - 禁止：Media CLI 不自行扫描目录、不写 SQLite、不管理持久队列；不把“安装包封装/打包”与媒体 Remux 混为一谈（07 会严格区分）。
- **依赖**：Node；版本目录 runtime 中的 FFmpeg/FFprobe；源/目标文件所在卷支持硬链接（当前 media-cli 说明：若同卷无法创建硬链接，安全失败并保留临时文件；这应作为可观测失败并给出恢复路径）。
- **迁移风险**：低–中。现有媒体保护测试必须继续通过；新增状态机/队列逻辑主要在 Gateway，不应破坏 CLI 单次运行语义。

### 2.7 安装器

- **现状证据**：`project/birecorder-installer/`（`common.ps1`、`install.ps1`、`rollback.ps1`、`uninstall.ps1`、`backup-data.ps1`、`restore-data.ps1`、`migrate-data.ps1`、`diagnostics.ps1`、`build-package.mjs`）；`project/birecorder-setup/`（WinForms 中文图形安装器 `InstallerService.cs`、`SetupForm.cs`、`SilentInstaller.cs`）；`docs/INSTALLATION.md` 记载安装/升级/回滚/备份/恢复/卸载行为。
- **决策：调整（V1 保留现有安装器架构）**。
  - 保留：当前程序/数据分离、升级备份、应用回滚不改数据、默认卸载保留数据、显式 `-RemoveData -ConfirmRemoveData` 前置校验备份、数据 ZIP 逐文件 SHA-256 与立即校验、诊断脚本。
  - 需在 Phase 5 修复/补强的已知事项：EXE 安装器在缺失 WebView2 时联网下载并以 `runas` 安装的行为与 manifest 声明不一致（上轮审计发现，本阶段只记录，不改代码）；升级失败残留 `.installing-*` 的清理/提示；升级期间“运行中进程拒绝继续”的覆盖范围与锁；全新 VM/无 WebView2 干净机器验证；Authenticode 签名与自动更新的范围需另决策（V1 不默认做自动更新）。
  - 调整适配：数据目录新增 SQLite 数据库及队列/校验文件后，备份/恢复/迁移/诊断必须纳入新文件并验证完整性；升级不得触碰数据目录。
- **依赖**：版本 ZIP/EXE 包结构；PowerShell 5.1；HKCU；WebView2；未来 SQLite 文件位于数据目录需在备份脚本清单中显式覆盖。
- **迁移风险**：中–高（影响用户机器）。所有安装/升级/回滚改动必须在隔离目录、独立虚拟环境/干净环境验证，不得影响现有 0.5.1 安装与用户数据。

### 2.8 配置管理

- **现状证据**：`ui-adapter.js:129-131` 定义 `workDir=runtimeDir/recordings`、`settingsPath=runtimeDir/ui-settings.json`、`roomsPath=runtimeDir/rooms.json`；`DEFAULT_SETTINGS`（`ui-adapter.js:8-22`）包含 `theme: 'system'`、`autoRecord`、`closeToTray`、`defaultQuality`、`segmentMinutes`、`autoReconnect`、`maxRetries`、`retryDelaySeconds`、`storagePath`、`retainOriginals`、`confirmDestructive`、`logLevel`；凭据 DPAPI 文件为 `runtime/credentials.dpapi`（`credentials.js:45`）；官方 Core 配置由官方 CLI 管理，Cookie 通过 `BREC_COOKIE` 注入。
- **决策：重构为数据库配置 + 官方配置桥接 + 秘密独立**。
  - `ApplicationSettings` 存 SQLite（key/value 或行式）；支持 `appearance.theme`（默认 `dark`，与 UI2 v2 一致；旧默认 `system` 在迁移时按产品新默认处理，但需在迁移记录标记来源）、自动封装、托盘、日志等级、保留策略等。
  - 房间偏好（`autoRecord` 等）在 LiveRoom 表；官方房间状态/标题仍以官方 Core 为事实来源（与当前 `ui-adapter.js:494-496` 冲突保护一致）。
  - Cookie/Token 永不进 SQLite 或日志；`credentials.dpapi` 保留或迁入 Windows Credential Manager 需安全评审，V1 保持 DPAPI + `BREC_COOKIE` 即可满足需求。
  - 官方配置保存通过 `ConfigParser` 补丁保护，禁止把运行时 Cookie 序列化。
- **依赖**：Gateway SQLite；`credentials.js`；官方 CLI `/api/config/global` 与 `/api/room/{id}/config`。
- **迁移风险**：高（用户设置丢失/主题变化/默认值；重复房间；旧 JSON 与新库双写冲突）。迁移必须：先备份 `rooms.json`/`ui-settings.json`；一次性幂等导入；保留旧文件只读；失败可回滚；不得让旧文件与新库长期双源。

### 2.9 日志与诊断

- **现状证据**：`project/birecorder-gateway/src/logger.js`、`security.js`（`redactText`/`redactJsonText` 用于日志脱敏）、`gateway/src/ui-adapter.js:91-117` 映射日志并限制最多 500 条、`backend.js:112` 注入 `BREC_COOKIE` 且 BackendHost 对 stdout/stderr 进行轮转与脱敏（`Program.cs:365-416`）；日志目录为数据目录 `logs`，含 `gateway-backendhost-events.jsonl`、`gateway-backend-stdout.log`；`diagnostics.ps1` 为安装器诊断脚本。
- **决策：调整（保留脱敏与轮转框架，结构化增强）**。
  - 日志分来源：`gateway`、`backend-host`、`core`、`media`、`installer`、`ui`；统一字段 `timestamp, level, source, event, message, roomId?, sessionId?, jobId?, errorCode?`；JSONL 文件 + 轮转 + 大小上限。
  - 新增任务/作业 ID 贯穿 Gateway、Media CLI、BackendHost 事件，便于 UI “查看封装日志/诊断导出”。
  - 诊断导出包必须排除 `credentials.dpapi`、`gateway-control.json`、Cookie/Token/Authorization/原始配置文件，支持用户主动选择是否包含完整路径；不得上传任何云端。
- **依赖**：Logger/security 模块；所有新服务统一使用结构化日志接口；UI 日志页切到 `/api/v1/logs`。
- **迁移风险**：低–中。重点是保持脱敏测试并新增“Cookie 不落盘到日志/数据库”的端到端测试。

### 2.10 测试体系

- **现状证据**：根 `tests/` 含 `stage-2`、`stage-3`、`stage-4`、`integration-runs` 及大量历史证据；Gateway `test/` 有 `file-index.test.mjs`、`file-ops.test.mjs`、`media-repair.test.mjs`、`security.test.mjs`、`selftest.js`、`gateway-child.mjs`、`ui-file-ops.test.mjs`、`ui-rooms.test.mjs`、`mock-backend.js`；UI 有 `tests/e2e.mjs`、`tests/gateway-ui-e2e.mjs`；Media 有 `test/media.test.mjs`；Core 有官方测试 + 本地两个单测；正式 0.5.1 测试结果见 `final-delivery/TEST_RESULTS.md`（UI 类型检查/lint/build、UI 浏览器回归 13/13、UI 网关模式 6/6、网关单元 8/8、网关完整自测 36/36、BackendHost 构建、媒体保护 12/12、媒体增长监控 1/1、Shell 自测 37/37 等）。
- **决策：保留并扩充**。
  - 保留：现有测试框架、历史证据、媒体保护/安全/安装/故障注入套件。
  - 扩充（09/10 定义）：API 契约测试（UI 发送值 vs Gateway 接受值）、状态映射表驱动测试、checksum 真实来源测试、SQLite 迁移测试、Remux 状态机穷举 + 故障注入（杀进程/模拟 ENOSPC/损坏源/目标已存在/锁占用）、重启恢复测试、UI2 v2 令牌/主题/12 视图 e2e、安装器新数据文件备份恢复测试。
  - 纠偏：修正 `gateway-ui-e2e.mjs` 中用合成 `completed` 数据绕过 `file-index` 真实映射的做法（详见 06）；不得删除失败用例或用合成数据造绿；首次失败结果保留。
- **依赖**：Node test runner/现有脚本、Playwright 类 UI e2e（现有模式）、PowerShell 安装测试框架、FFmpeg 测试素材、隔离临时目录（不触碰真实用户数据）。
- **迁移风险**：中。新增测试依赖 SQLite 引擎与 FFprobe 的可用路径；测试数据必须明确合成，真实 B 站测试继续 `WAITING_FOR_USER_AUTHORIZATION`。

## 3. 明确不与抖音项目共享的内容

依据 D3 与长期保护要求，下列内容**不**从 DouyinLiveRecorder-Desktop 复制到 BiliRecorder：

- 抖音录制引擎、平台解析、监控循环、数据库表与迁移脚本、抖音业务服务（`application/` 业务代码、`infrastructure/`、`recorder` 等）。
- 抖音 UI 的 PySide6 实现代码本身；只提炼设计令牌、尺寸、组件规范与交互原则，在 Vue 中重新实现共享设计系统。
- 抖音的账号/Cookie/配置/数据目录；不读取其用户数据。

## 4. 模块归位后的依赖方向（无循环）

```text
Shell (桌面生命周期)
  └─启动/接管─▶ Gateway (回环安全控制面 + 产品服务 + SQLite)
                  ├─HTTP/REST/GraphQL─▶ 官方 CLI / BililiveRecorder.Core (仅录制)
                  │                        ▲
                  └─启动/监控────────▶ BackendHost (.NET) ──Job Object/管道/环境──┘
                  ├─子进程调用────────▶ Media CLI (单次 Remux/修复)
                  └─同源 HTTP/SSE────▶ Vue UI (WebView2 内)
```

- UI 不直连 Core、不直连 BackendHost、不直连 Media CLI、不直连 SQLite。
- BackendHost 不依赖 Gateway 内部模块；Media CLI 不依赖数据库；Core 不感知产品层。
- 安装器只操作程序文件、快捷方式、备份与数据目录结构，不参与运行时业务。

## 5. 模块决策汇总（供负责人审批）

- [ ] Core：保留（2 个本地提交继续保留，生产基线锁定 `v2.20.0`）
- [ ] BackendHost：调整（新增只读“文件已关闭”探测；不承载业务）
- [ ] Gateway：重构为产品控制面（SQLite 独占写者 + `/api/v1` + 事件流 + 队列 + 通知）
- [ ] Shell：调整（生命周期与 UI2 v2 壳层适配，不接管业务）
- [ ] Vue UI：重构（UI2 v2 设计系统 + 12 视图 + `/api/v1`）
- [ ] Media CLI：调整（保留 Remux 核心，接入队列/阶段化验证）
- [ ] 安装器：调整（保留架构，修 WebView2 披露/残留清理/新数据文件备份）
- [ ] 配置管理：重构（SQLite + 官方配置桥接 + DPAPI 秘密隔离）
- [ ] 日志和诊断：调整（结构化 + 任务 ID + 脱敏导出）
- [ ] 测试体系：保留并扩充（契约/状态机/迁移/崩溃恢复/UI2 v2 e2e）