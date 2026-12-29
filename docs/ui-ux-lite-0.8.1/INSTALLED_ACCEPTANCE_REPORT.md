# BiliRecorder 0.8.1 真实安装版 Windows 视觉验收报告

- 日期：2026-12-29（UTC+8）
- 结论：**PASS（真实安装版 Shell + WebView2 + Gateway + BackendHost + Core CLI 实际运行；11/11 检查通过，0 console error）**
- 明确限制：竖向 390×844 与 125% DPI 为安装版 WebView2 视口仿真；非真人肉眼人工走查（由助手逐张检查最终截图）；原生窗口最小宽度 860×560。

## 1. 安装对象与真实环境

| 项目 | 值 |
| --- | --- |
| 最终安装包 | `final-delivery-v0.8.1/BiliRecorder-Setup-0.8.1.exe`（387,086,410 bytes；SHA-256 见 `SHA256SUMS.txt`，最终重建） |
| 安装方式 | 静默隔离安装 `/silent /install=... /data=... /shortcuts=... /desktop=... /noregister /nolaunch`，退出码 0 |
| 安装目录 | `artifacts/ui-ux-lite-0.8.1/install-081-release` |
| 运行目录 | `artifacts/ui-ux-lite-0.8.1/visual-runtime-release`，日志 `visual-logs-release` |
| 运行入口 | `install-081-release/Install/app/0.8.1/birecorder-shell/birecorder-shell.exe --runtime-dir ... --log-dir ... --startup-timeout 60` |
| WebView2 | Microsoft Edge WebView2 Runtime 159.0.4402.78 |
| 系统 DPI | 150%（脚本实测 DPR=1.5） |
| 真实组件 | C# Shell + WebView2 + Node Gateway + BackendHost + 官方 Core CLI |
| 房间数据 | 直接向真实 Core API `POST /api/room` 添加 8 个公开房间（`autoRecord=false`，未录制）：7734200、21452505、545068、23058、3052524、9000001、9000002、9000003；Gateway 同步显示 8 张卡片 |
| 安装版启动日志 | `visual-logs-release/gateway-events.jsonl`：`backend-ready`（backendPid 15516，backendPort 12565）、`gateway-listen`（12589）、`gateway-ready`；无崩溃 |

> 说明：首轮 0.8.1 打包发现侧栏显示 `v0.8.0`（Gateway 硬编码版本缺陷），该现场保留于 `install-081` / `visual-runtime` / `visual-logs`；修复后重新构建、重新安装至 `install-081-release`，本报告全部数据与截图来自修复后的最终安装版（`RoomImage.vue` 最终 `force-cache` 构建已包含在安装包中）。

## 2. 验收方式

- 通过 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9335` 在安装版 WebView2 启用 CDP，脚本 `installed-visual-081-release.mjs` 实际驱动安装版 WebView2 的页面视口、主题、侧栏、菜单、弹窗并截图。
- 结果：`installed-visual-081-release-result.json`（11/11 PASS、0 console error）；日志 `installed-visual-081-release.log`。
- 原生窗口存在性用 PrintWindow 抓取 `screenshots/01-installed-native-window-default.png`（当前最终安装版本；窗口 rect 1135×777，DPI 虚拟化只捕获可见左上区域，作为真实窗口存在佐证）。
- **没有只使用 headless Chrome**：界面渲染与交互全部由安装版 WebView2 执行；headless Chrome 结果仅作为性能基准（另见性能报告）。

## 3. 11 项检查结果

| # | 检查 | 结果 | 关键细节 |
| --- | --- | --- | --- |
| 1 | 安装版真实载入状态 | PASS | 正常载入 0.8.1，系统 DPI 150%，8 个真实公开直播间卡片，底部分隔线可见，版本文案 `v0.8.1 关于 BiliRecorder` |
| 2 | 深色展开 1440×1000 | PASS | 232px 侧栏、8 卡网格无横向溢出 |
| 3 | 浅色展开 1440×1000 | PASS | 浅色主题表面与卡片正常 |
| 4 | 卡片“更多操作” | PASS | 菜单含详情、编辑、分段、移除等操作（真实模式 4 项） |
| 5 | 主播详情弹窗 | PASS | 正常打开，展示公开直播间信息与操作入口 |
| 6 | 深色 56px 收起 | PASS | 保留折叠/主题循环/关于入口，无横向溢出 |
| 7 | 1000×800 窄屏 | PASS | 自动收紧 56px 图标栏，卡片自适应、无溢出 |
| 8 | 侧栏菜单导航 | PASS | 依次导航 7 个一级页面与底部关于页，标题/选中态/hash 路由同步、无溢出 |
| 9 | 125% DPI（视口仿真） | PASS | 无横向溢出，侧栏 232px，卡片正常 |
| 10 | 390×844 竖屏（视口仿真） | PASS | 侧栏默认离屏；抽屉打开 232px 完整导航；原生最小宽度 860，使用安装版 WebView2 视口适配验证 |
| 11 | 控制台与真实资源 | PASS | 无 Runtime exception / console.error；公开封面/头像从公开信息缓存加载 |

## 4. 截图清单（`artifacts/ui-ux-lite-0.8.1/screenshots/`）

| 文件 | 内容 | 来源 |
| --- | --- | --- |
| `01-installed-native-window-default.png` | 最终安装版 Shell 原生窗口默认 | PrintWindow |
| `02-installed-webview2-default-1120x722.png` | 安装版 WebView2 默认 1120×722 | CDP |
| `03-installed-dark-expanded-1440x1000.png` | 深色展开侧栏 + 8 卡 | CDP |
| `04-installed-light-expanded-1440x1000.png` | 浅色展开侧栏 + 8 卡 | CDP |
| `05-installed-light-more-menu-1440x1000.png` | 浅色“更多操作”菜单 | CDP |
| `06-installed-light-room-detail-1440x1000.png` | 浅色主播详情弹窗 | CDP |
| `07-installed-dark-collapsed-1440x1000.png` | 深色 56px 收起图标栏 | CDP |
| `08-installed-narrow-1000x800.png` | 1000×800 窄屏自动收起 | CDP |
| `09-installed-dark-settings-1440x1000.png` | 深色设置页 | CDP |
| `10-installed-dark-about-1440x1000.png` | 深色关于页（0.8.1） | CDP |
| `11-installed-dpi125-light-1440x1000.png` | 125% DPI 视口仿真 | CDP |
| `12-installed-portrait-390x844-closed.png` | 390×844 竖屏侧栏关闭 | CDP |
| `13-installed-portrait-390x844-drawer.png` | 390×844 竖屏抽屉打开 | CDP |

注：目录中旧 `99-installed-visual-failure.png` 是首轮脚本自身失败留痕，不属于最终交付截图；`screenshots` 内 02–13 已在最终安装版运行中覆盖刷新，01 也重新抓取。

## 5. 限制与未完成

- 原生窗口程序设置 `MinimumSize=860×560`，无法真实缩到 390px 宽；390×844 为安装版 WebView2 视口仿真。未更改最小窗口尺寸以避免改变产品行为。
- 125% DPI 为 WebView2 `Emulation.setDeviceMetricsOverride` 视口仿真，不是修改 Windows 显示缩放后重新登录。
- PrintWindow 受 PowerShell DPI 虚拟化影响只捕获左上可见区域，完整页面视觉证据以 CDP 安装版截图为准。
- 真实用户人工目检（尤其多显示器/高对比度/读屏）未执行；本次由助手读取最终截图与自动断言审查。
- 未执行真实 B 站录制界面活跃态（录制中状态、分段）安装版截图；对应真实录制未授权。