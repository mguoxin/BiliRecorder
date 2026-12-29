# 02 全部页面截图与深浅主题证据

- 测试环境：Windows 10.0.26300 x64、Chrome headless（CDP）/ WebView2 Runtime 159.0.4402.78
- 测试版本：0.7.0（UI 品牌统一升级候选版）
- 测试时间：2026-12-28（UTC+8）
- 结论：**PASS（截图证据覆盖 8 个页面 × 深/浅主题；WebView2 实机为会话内视觉观察）**

## 1. 截图目录

主证据目录：`artifacts/ui-brand-unification/e2e-mock-final/`

| 页面 | 深色截图 | 浅色截图 | 结论 |
| --- | --- | --- | --- |
| 主播管理（默认首页） | `ui-unified-rooms-dark.png` | `ui-unified-rooms-light.png` | PASS |
| 录制管理 | `ui-unified-recordings-dark.png` | `ui-unified-recordings-light.png` | PASS |
| 自动封装 | `ui-unified-autoproc-dark.png` | `ui-unified-autoproc-light.png` | PASS |
| 媒体管理 | `ui-unified-media-dark.png` | `ui-unified-media-light.png` | PASS |
| 数据统计 | `ui-unified-stats-dark.png` | `ui-unified-stats-light.png` | PASS |
| 运行日志 | `ui-unified-logs-dark.png` | `ui-unified-logs-light.png` | PASS |
| 设置 | `ui-unified-settings-dark.png` | `ui-unified-settings-light.png` | PASS |
| 关于 | `ui-unified-about-dark.png` | `ui-unified-about-light.png` | PASS |

补充截图（同一最终构建）：

- `ui-unified-notification-drawer.png`：通知中心抽屉、严重度统计与筛选。
- `ui-unified-rooms-1280x800-dpi125.png`：1280×800 @125% DPI 无横向溢出。
- `brand-room-dialog.png`：添加直播间对话框品牌样式。
- `ui-settings-dark.png`：设置页初始/分区截图。
- `artifacts/ui-brand-unification/real-gateway-ui-final/`：
  - `real-gateway-rooms-dark.png`：真实 gateway 空库首页。
  - `real-gateway-recording-dark.png`：真实 gateway + 合成后端录制中的 REC 状态。
  - `real-gateway-media-dark.png`：真实 gateway 空数据媒体页。
- `artifacts/ui-brand-unification/e2e-gateway-final/`：合成网关契约 E2E 截图（`gateway-ui-settings.png` 等）。

## 2. 改前参照截图

`docs/phase-3/evidence/ui2-screenshots/ui2-{overview,rooms,monitor,recordings-active,history,autoproc,library,automation,stats,logs,settings,about}.png`（只读历史证据，未改动）。

## 3. WebView2 实机截图观察（会话内）

真实安装版 0.7.0 通过 `computer-operator` 的 `app.getState({screenshot:true})` 实机观察并确认：

1. 首次启动：深色主题、主播管理默认首页、完整侧栏/顶栏/KPI 条/空态、字体与图标正常、无白屏。
2. 浅色主题：点击顶部主题按钮后浅色背景、品牌粉主按钮/选中态、布局正常。
3. 通知中心：抽屉遮罩、严重度 chips、全部/重要/未读筛选、空态提示完整。
4. 设置页底部「托盘与窗口」分区：开关状态可见，关闭后保存成功 toast 可见。

> 说明：`computer-operator` 的截图仅用于会话内视觉核验，未落盘为 PNG；落盘 PNG 证据来自同一 `dist-gateway` 产物的 Chrome/CDP 测试与真实网关 E2E。WebView2 实机操作、AX 文本和退出日志已归档到 `artifacts/ui-brand-unification/webview2-walkthrough.json` 与 `artifacts/ui-brand-unification/install-070/webview2-shell.log`。

## 4. 尚存风险

- 实机走查是空数据安装环境，未在 WebView2 安装版中录制真实直播或生成真实封装任务。
- 多显示器切换、系统 DPI 动态变化仅由浏览器 E2E 与 Shell 启动日志中的 PerMonitorV2/deviceDpi 记录覆盖，未做多屏实机逐项点击。