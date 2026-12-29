# 07 WebView2 实际运行验收报告

- 测试环境：Windows 10.0.26300 x64（PerMonitorV2，deviceDpi 96）、WebView2 Runtime `159.0.4402.78`、安装版 0.7.0 隔离目录
- 测试版本：`BiliRecorder-Setup-0.7.0.exe` → 安装 `app/0.7.0`
- 安装路径：`artifacts/ui-brand-unification/install-070/Install/app/0.7.0`
- 测试时间：2026-12-28 22:01–22:04（UTC+8）
- 结论：**PASS（真实安装版空数据走查与生命周期）**
- 结构化证据：`artifacts/ui-brand-unification/webview2-walkthrough.json`
- Shell 日志：`artifacts/ui-brand-unification/install-070/webview2-shell.log`（原日志 `research/stage-2/logs/shell-ux-20261228-220133-72764.log`）
- 静默安装日志：`artifacts/ui-brand-unification/install-070/install-silent.log`

## 1. 安装与启动

- 使用 `BiliRecorder-Setup-0.7.0.exe /silent /install=... /data=... /shortcuts=... /desktop=... /noregister /nolaunch` 安装到隔离目录；退出码 0，`install.ps1` 报告 `status=PASS`, `version=0.7.0`，WebView2 `PRESENT`。
- 不写真实桌面快捷方式、不注册系统项；未触碰 0.5.1 / 0.6.0 / 0.6.1 交付目录。
- 通过 `computer-operator` 绑定安装版 `birecorder-shell.exe` 启动，窗口正常出现，无白屏。
- 日志确认：
  - `webview-initialized runtimeVersion=159.0.4402.78`
  - `navigation-completed status=200 isSuccess=true`
  - `gateway-session-ready gatewayPid=54100 backendPid=36712`
  - 页面标题 `BiliRecorder · 直播录制`，document URL `http://127.0.0.1:13432/ui/#/rooms`。

## 2. 逐项走查记录

| 项目 | 实际操作 | 预期结果 | 实际结果 | 判定 |
| --- | --- | --- | --- | --- |
| 默认首页 | 启动安装版 | 主播管理为默认首页 | URL `#/rooms`；AX 出现主播管理、添加直播间、工作台运行概览、空态「还没有添加主播」 | PASS |
| 12 视图导航（映射为 8 页） | 依次点击 8 个侧栏按钮 | 每页 URL 与内容加载，无白屏/致命错误 | 录制管理/自动封装/媒体管理/数据统计/运行日志/设置/关于/主播管理全部加载；核心词检查全部为 true；AX 无 `[object Object]` | PASS |
| 深色主题 | 默认主题 | 深色完整渲染、品牌粉强调 | 截图观察背景/卡片/文字/图标正常，侧栏底部 v0.7.0 / 03-A 品牌版 | PASS |
| 浅色主题 | 点击顶部主题按钮「切换到浅色」 | 切到浅色，按钮变为「切换到跟随系统」 | 按钮文案变化；截图观察浅色主题、品牌粉主按钮与选中态、布局正常 | PASS |
| 跟随系统主题 | 点击「切换到跟随系统」 | 进入跟随系统模式，按钮变为「切换到深色」 | 按钮文案变为「切换到深色」，系统当前深色生效 | PASS |
| 通知中心 | 点击顶栏通知按钮 | 抽屉打开，层级统计/筛选/空态完整 | AX 出现通知中心、错误/警告/成功/信息 0、全部/重要/未读、暂无通知及排序说明；截图布局正常 | PASS |
| 文件管理入口 | 进入媒体管理页 | 页面可加载，保留原件保护与操作入口 | URL `#/media`；AX 含媒体管理、原始/磁盘等核心文案；无致命错误 | PASS |
| 自动封装状态 | 进入自动封装页 | 页面可加载，展示队列/步骤/筛选 | URL `#/autoproc`；AX 含自动封装、排队、封装；无致命错误 | PASS |
| 录制统计 | 进入数据统计页 | 页面可加载，指标/图表正常 | URL `#/stats`；AX 含数据统计、录制；截图/E2E 确认 chart 与数值列不换行 | PASS |
| 设置页面 | 进入设置，滚动到底部托盘分区，切换关闭驻留托盘并保存 | 设置项可见、可保存并反馈 | AX 出现外观、录制默认值、自动封装与通知、托盘与窗口；关闭开关截图确认；点击保存设置后 AX 出现「设置已保存」toast | PASS |
| 房间管理 | 查看空态与添加入口（真实安装版不连接真实 B 站） | 添加入口清晰，空态正常 | 空态、头部按钮、空态按钮、搜索/筛选/卡片表格切换入口齐全；未向真实 B 站新增房间（数据流由真实 gateway + 合成后端 E2E 覆盖） | PASS（空态走查；真实数据流见报告 06） |
| 窗口关闭及重新打开 | 驻留托盘开启时点击关闭窗口，再次调用 getApp 打开 | 隐藏到托盘，重新激活恢复同一窗口，服务继续运行 | 日志 `window-hidden closeToTray=true gatewayAlive=true`；再次打开日志 `duplicate-shell-activation-received`、`tray-restored gatewayAlive=true`；同一 gateway PID 54100 | PASS |
| 进程退出及残留检查 | 关闭「关闭窗口时驻留托盘」保存后点击关闭窗口 | Shell/Gateway/Backend 正常退出，无残留 | 日志 `application-exit-requested` → `gateway-exit-observed gatewayExitCode=0 backendAlive=false` → `shell-stopped normalExit=true exitCode=0`；5 秒后进程检索输出 `NO_REMAINING_PROCESS` | PASS |

## 3. 页面渲染与交互检查

- **页面完整性**：8 个页面均成功加载，空态/页面头部/导航/顶栏/侧栏完整。
- **字体、图标、布局**：深色/浅色真实截图观察正常，无乱码、无图标缺失、无明显溢出。
- **滚动**：设置页可通过 End/滚动到达底部托盘与许可证分区，并保持固定头部保存操作。
- **按钮与入口**：主题切换、通知打开/关闭、导航、设置开关、保存设置、关闭窗口、重新打开均实际响应；空数据环境下的录制/封装/媒体操作按钮不做真实数据触发（由 E2E 覆盖）。
- **UI 与后台状态一致**：侧栏与页面状态显示网关已连接、网关 PID 54100、0 录制、磁盘可用 132.5 GB；实例重启后 PID 未变化，关闭后进程全部退出。
- **后台进程退出**：正常退出 gateway exit code 0、backendAlive=false、shell normalExit=true；无残留进程。

## 4. 尚存风险

- 未在真实安装版中添加真实 B 站房间或执行真实直播录制（保护边界要求）。
- 本次未在 WebView2 实机中逐一触发破坏性/长时操作（修复、回收站、封装重试、数据库备份恢复），这些依赖 mock/真实网关 E2E 与既有 0.6.1 证据。
- `computer-operator` 截图未落盘为 PNG；已用 AX 文本、Shell 日志与会话内截图观察记录替代，并在报告 02 中透明披露。