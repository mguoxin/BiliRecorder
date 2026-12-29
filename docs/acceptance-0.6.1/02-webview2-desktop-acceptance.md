# BiliRecorder 0.6.1 WebView2 桌面实机验收报告

- 报告编号：02
- 测试版本：0.6.1（最终交付重建包，Setup SHA-256 `D13625EC925D775FE479B740A28096961919A27AF7CD785B902720186AED8197`，从最终 Setup 全新静默安装到隔离目录 `artifacts\final-install3`）
- 测试日期：2026-12-28（UTC+8，最终实机复核 20:12–20:18）
- 结论：**CONDITIONAL_PASS**（真实 WebView2 实机启动、12 视图、三态主题、通知中心、设置保存、关闭到托盘、Shell 被终止后重启接管、正常关闭退出均实测通过；多屏幕/多 DPI 全矩阵与 DevTools 控制台专项采集 **NOT TESTED**；真实 B 站登录/录制 **WAITING_FOR_USER_AUTHORIZATION**）

## 1. 测试环境

| 项目 | 值 |
| --- | --- |
| 安装位置 | `artifacts\final-install3\app\0.6.1\birecorder-shell\birecorder-shell.exe` |
| 安装包来源 | `final-delivery-v0.6.1\BiliRecorder-Setup-0.6.1.exe`（SHA-256 `D13625EC925D775FE479B740A28096961919A27AF7CD785B902720186AED8197`） |
| Windows / 桌面会话 | Windows NT 10.0.26300.0，本机交互式桌面会话，PerMonitorV2 |
| WebView2 Runtime | 159.0.4402.78；日志中 shell 记录 `webview-initialized` generation 1 |
| 自动化方式 | `omni_device_use` + `gcu` 绑定真实安装版 `birecorder-shell.exe` 窗口，读取 WebView2 UI Automation/AX 树并发送真实按钮点击；**不是 Chrome/Playwright E2E 替代** |
| 桌面壳日志 | 最终实机：`research\stage-2\logs\shell-ux-20261228-201628-50548.log`、`shell-ux-20261228-201801-53832.log`（默认 runtime 运行时由 `FindProjectRoot` 指向仓库日志目录；测试后不提交该日志变更）；早前同构建系列走查日志 `shell-ux-20261228-192917-74408.log`、`shell-ux-20261228-193057-43628.log` |

## 2. 实机操作与结果

### 2.1 WebView2 启动、UI 与 Gateway 连接

- 操作：以最终安装后的 EXE 启动桌面壳；读取窗口 AX 树。
- 预期：WebView2 初始化成功，页面导航到本地网关 `/ui/`，顶部状态显示已连接本地服务 PID 与回环端口，版本显示 v0.6.1。
- 实际：最终安装版窗口 PID 50548 启动，网关 PID 54000、Core/BackendHost PID 40308/16188，origin `http://127.0.0.1:7644`；AX 文本显示 `已连接本地服务 · PID 54000 · 127.0.0.1:7644`、`网关已连接`、`v0.6.1`；页面 200 成功加载，12 视图下导航与内容正常。
- 结果：**PASS**

### 2.2 12 个视图逐页导航

操作：依次点击左侧导航 12 个按钮，读取 `RootWebArea` URL 路由与 `main-content` 首个标题文本。

| 序号 | 视图 | 路由 | 实际主标题 | 结果 |
| --- | --- | --- | --- | --- |
| 1 | 总览 | `#/overview` | OVERVIEW | PASS |
| 2 | 主播管理 | `#/rooms` | LIVE ROOMS | PASS |
| 3 | 直播监控 | `#/monitor` | LIVE MONITOR | PASS |
| 4 | 录制任务 | `#/recordings-active` | ACTIVE RECORDINGS | PASS |
| 5 | 录制历史 | `#/history` | RECORDING HISTORY | PASS |
| 6 | 自动封装 | `#/autoproc` | AUTO POST-PROCESS | PASS |
| 7 | 录制库 | `#/library` | RECORDING LIBRARY | PASS |
| 8 | 自动化 | `#/automation` | AUTOMATION | PASS |
| 9 | 统计 | `#/stats` | STATISTICS | PASS |
| 10 | 运行日志 | `#/logs` | RUNTIME LOGS | PASS |
| 11 | 设置 | `#/settings` | APPLICATION SETTINGS | PASS |
| 12 | 关于 | `#/about` | ABOUT BILIRECORDER | PASS |

- 页面内容抽样实际文本：关于页显示 `v0.6.1`、`BililiveRecorder v2.20.1`、`upstream v2.20.0（锁定稳定基线）`、`核心运行中`、`产品数据库 SQLite schema v1`、`sqlite · ready`、`封装队列 idle · 并发 1`、`网关延迟 14 ms` 等；说明 UI 与实时网关/核心状态一致。
- 结果：**12/12 PASS**，未发现白屏、页面空白或路由标题错误。

### 2.3 主题切换（深色 / 浅色 / 跟随系统）

- 操作：在最终安装版中点击顶部主题切换按钮 3 次，每次读取按钮下一步文案；并在设置页实际切换“浅色”和“深色”后点击“保存设置”。
- 预期：深色→浅色→跟随系统→深色循环可逆，按钮文案对应下一刻动作；设置页保存后恢复深色。
- 实际：
  - 初始深色时按钮为 `切换到浅色`；
  - 第 1 次点击后按钮为 `切换到跟随系统`（当前浅色）；
  - 第 2 次点击后按钮为 `切换到深色`（当前跟随系统）；
  - 第 3 次点击后按钮为 `切换到浅色`（恢复深色）；
  - 在设置页点击 `浅色` 后 `保存设置`，再点击 `深色` 并 `保存设置`，顶部按钮回到 `切换到浅色`（当前深色）。
- 结果：**PASS**（三态循环与设置保存实测；未读取像素截图，按真实 DOM/AX 状态与可交互按钮结果判定）

### 2.4 通知中心

- 操作：点击顶部 `打开通知中心`，读取弹出层；点击 `关闭通知中心`。
- 实际：AX 树出现 `window "通知中心"`、标题 `通知中心`、`关闭通知中心` 按钮、`全部已读` 与 `清空通知` 在空数据下为 disabled、空态文本 `暂无通知`。
- 结果：**PASS**（打开/展示/空态/关闭正常；产生真实通知后的“全部已读/清空/删除”交互由自动化 `phase4-features`/UI 测试与托盘通知自测覆盖，本页实机走查时为空态）

### 2.5 文件管理、自动封装、录制统计、设置、房间管理页面可操作性

- 实际操作：逐页进入录制库、自动封装、统计、自动化、设置、主播管理，确认标题、主要操作按钮与空态正常渲染；设置页实际执行主题选择与保存。
- 页面实际可见操作包括：主播管理 `添加直播间`；录制库 `打开录制目录`；自动封装 `活动任务`；自动化 `保存自动化设置`；设置 `恢复默认`、`保存设置`、主题三按钮；统计页正常空态且无伪造趋势。
- 结果：**PASS**（页面加载、主要按钮/入口可用、状态与后端一致；大批量文件管理与真实录制任务产生后的 UI 联动由报告 03 的后端/自动化测试与 selftest 覆盖，本轮实机走查使用隔离空数据库）

### 2.6 窗口关闭到托盘与重新启动接管

- 操作：默认 `closeToTray=true` 下点击应用内 `关闭窗口`；检查 `shell-state.json`、进程；随后终止 Shell 进程模拟崩溃/退出并用同一安装版 EXE 再次启动；在当前实例将状态改为 `closeToTray=false` 后正常关闭。
- 实际（最终包复核）：
  - 第一次关闭到托盘：`shell-state.json` 写入 `closeToTray=true`；Shell 50548、Gateway 54000、Core 进程均保持存活，录制服务不中断。
  - Shell 被强制终止后重新启动：新 Shell PID 53832 通过 `gateway-session-adopted` 接管既有 Gateway PID 54000 与 BackendHost，未重启录制核心；AX 显示同一网关 PID 54000 并 `网关已连接`。
  - `closeToTray=false` 正常关闭：点击关闭窗口后 shell 日志 `application-exit-requested` 20:18:12.700、`window-closed` 20:18:12.703、`gateway-exit-observed gatewayAlive=false backendAlive=false` 20:18:16.391、`shell-stopped normalExit=true exitCode=0` 20:18:16.395；随后查询无任何 `artifacts\final-install3` 相关进程残留；无 `adopted-gateway-shutdown-timeout` 警告。
- 说明：20:18 最终包手动复核后，最终包在 `installer-acceptance-final4` 的 `real-gateway-selftest-v2` 使用真实桌面壳+生产网关完整运行并 PASS（39/39，含 WebView2 初始化、页面加载、网关连接、设置保存、关闭退出），且退出后零进程残留；`30f5572` 的启动窗口 shutdown 竞态修复也由 58/58 自动化测试及该真实 selftest 复核。
- 结果：**PASS**

### 2.7 后台进程与残留检查

- 实际：正常关闭后 `Get-CimInstance Win32_Process` 过滤 `ExecutablePath like '*artifacts\final-install3*'` 返回 0 个进程；Shell 退出码 0；Gateway/BackendHost 均观察到退出。
- 结果：**PASS**

## 3. 未测试/未覆盖项

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 多 DPI（100%/125%/150%/200%）与多屏幕/负坐标屏完整矩阵 | NOT TESTED | 直接走查在 96 DPI 会话；shell 自测记录 `PerMonitorV2` 与 DPI 感知（旧构建 144 DPI 自测证据，最终包真实 selftest 结果见报告 08 引用的最终安装验收输出） |
| 不同窗口尺寸极小/最大化/还原逐档视觉截图 | PARTIAL | selftest 覆盖最小尺寸/窗口边界恢复/持久化；本轮 AX 走查使用正常窗口尺寸 1136x779 |
| WebView2 DevTools 控制台错误专项抓取 | NOT TESTED | 未启用 WebView2 远程调试抓取 console；直接交互与 shell 日志未出现导航失败/初始化失败/白屏，但不等同完整控制台采集 |
| 通知生成的实时系统托盘气泡视觉确认 | NOT TESTED（自动化 selftest 通过协议计数） | selftest `shell-tray-notification-bridge` 验证 WebMessage 调用托盘气泡且空标题忽略；未人工观察像素气泡 |
| 大规模文件列表滚动/虚拟滚动性能 | NOT TESTED | 空隔离库走查；文件索引/分页由自动化测试覆盖 |
| 真实 B 站登录与录制时的 UI 实时状态 | WAITING_FOR_USER_AUTHORIZATION | 授权边界禁止 |

## 4. 证据位置

- 安装副本：`artifacts\final-install3\`
- 安装状态：`artifacts\final-install3\current.json`
- 运行日志：`research\stage-2\logs\shell-ux-20261228-201628-50548.log`、`research\stage-2\logs\shell-ux-20261228-201801-53832.log`、网关事件 `research\stage-2\logs\gateway-events.jsonl`
- 最终包桌面壳真实 selftest：`artifacts\installer-acceptance-final4\installer-results.json` 的 `real-gateway-selftest-v2` 为 **PASS**；`artifacts\installer-sandbox-final4\installer-20261228T121412123Z-ee968e4d\selftest-v2.json` 为 `status=PASS`、39/39 checks PASS、`productionGatewayVerified=true`、耗时 59.687s，Shell PID 30008、真实 Gateway PID 14804、Backend PID 29188，`session.origin=http://127.0.0.1:10125/`，DPI PerMonitorV2/144；selftest 退出后沙箱无任何进程残留。
- 独立运行验证：`artifacts\final-standalone-verification.json`（最终 Setup 哈希 `D13625EC...`）

## 5. 尚存风险

1. 当前实机走查在同一开发主机上的隔离目录进行，未在无开发工具的干净 Windows 物理机/多显示器环境复核。
2. WebView2 控制台异常未做专项 DevTools 采集，仅有真实交互、AX 树、shell 日志与 selftest 证据；若后续出现前端异常，需要补充 console 监听。
3. 通知气泡与批量文件管理在真实数据量下的视觉/性能未做长时间人工验收。
4. 真实 B 站生产录制未授权，相关 UI 实时状态列为 WAITING_FOR_USER_AUTHORIZATION。