# 01 UI 改版前后对比（BiliRecorder 0.7.0）

- 测试环境：Windows 10.0.26300 x64、Node.js v24.22.3、.NET SDK 8.0.100、WebView2 Runtime 159.0.4402.78
- 测试版本：0.7.0（UI 品牌统一升级候选版）
- 测试时间：2026-12-28（UTC+8）
- 结论：**PASS（仅 UI 品牌统一范围）**

## 1. 改版前

基线提交：`6e31dbda9ed4b785c18ffcfb26b2be49ec4702a0`（03-A 正式 Logo 已集成，但页面仍是旧 UI 2.0 结构与旧蓝色硬编码）。

- 12 个独立页面 + `design-system` 演示入口：总览、主播管理、直播监控、录制任务、录制历史、自动封装、录制库、自动化、统计、运行日志、设置、关于。
- 默认首页为总览；总览、主播管理、直播监控、录制任务、录制历史之间存在运行状态与房间信息重复。
- 录制库与自动封装、自动化设置分散在媒体组；页面标题栏与桌面标题栏重复显示品牌/页面标题。
- `main.css` 仍存在旧版品牌蓝硬编码（Logo 容器、进度条、主题预览等）。
- 旧版截图：`docs/phase-3/evidence/ui2-screenshots/ui2-{overview,rooms,monitor,recordings-active,history,autoproc,library,automation,stats,logs,settings,about}.png`
- 改前源码备份：`artifacts/ui-brand-unification/backup-src-pre/`（44 个源码文件 + `index.html`/`package.json`）

## 2. 改版后

统一为 8 个页面、3 组侧栏，默认首页为主播管理，正式品牌资源直接复用 `project/birecorder-ui/src/assets/brand/`（03-A）。

| 维度 | 改版前 | 改版后 |
| --- | --- | --- |
| 页面数 | 12 + 演示入口 | 8 |
| 默认首页 | 总览 `overview` | 主播管理 `rooms` |
| 运行总览 | 独立页面 | 整合进主播管理顶部 KPI 条（直播、录制、监控、封装队列、磁盘） |
| 录制入口 | 直播监控 / 录制任务 / 录制历史 3 页 | 录制管理单页（活动录制、等待开播、历史、异常筛选、详情） |
| 自动化设置 | 独立自动化页 | 并入设置页「自动封装与通知」分区，`?section=automation` 可直达 |
| 录制库 | 录制库 | 媒体管理（保留原件保护、孤儿关联、重新定位、校验、播放、修复、回收站） |
| 统计 | 统计 | 数据统计（KPI 条 + 统一 chart token 配色，非核心数据卡片收敛） |
| 品牌色 | 旧蓝色残留 | 品牌粉 `#FB7299`、玫红 `#E84A74`、交互主色 `#D23A66`；成功/警告/错误使用语义色 |
| 信息密度 | 卡片/边框/重复标题较多 | 统一 KPI 条、筛选 chips、紧凑表格、共享面板样式 |
| 旧链接 | 页面 key 直接切换 | 旧 hash 自动重定向并 `history.replaceState` 规范化 |

旧路由兼容映射：

| 旧入口 | 新入口 |
| --- | --- |
| `#/overview` | `#/rooms` |
| `#/monitor` | `#/rooms?filter=live` |
| `#/recordings-active` | `#/recordings?scope=active` |
| `#/history` | `#/recordings?scope=history` |
| `#/library` | `#/media` |
| `#/automation` | `#/settings?section=automation` |
| `#/design-system` | `#/about` |

## 3. 视觉对比

前后截图均为同一套品牌资产重建后的真实渲染：

- 改前：`docs/phase-3/evidence/ui2-screenshots/`（旧蓝色/旧导航）
- 改后深色：`artifacts/ui-brand-unification/e2e-mock-final/ui-unified-rooms-dark.png`
- 改后浅色：`artifacts/ui-brand-unification/e2e-mock-final/ui-unified-rooms-light.png`
- 真实网关数据流截图：`artifacts/ui-brand-unification/real-gateway-ui-final/real-gateway-rooms-dark.png`、`real-gateway-recording-dark.png`、`real-gateway-media-dark.png`
- WebView2 安装版实机观察：`artifacts/ui-brand-unification/webview2-walkthrough.json`（默认首页、浅色主题、通知中心、托盘设置均已在真实桌面壳截图观察通过）

## 4. 尚存风险

- 本次只完成 UI 品牌统一与候选版验收，不代表 0.6.1 的长期 soak、真实 B 站录制、安装升级/备份恢复全量回归已完成。
- WebView2 实机走查使用隔离空数据环境；空态下未对真实房间、媒体播放、修复和自动封装任务执行真实数据操作（这些流程由 mock/真实网关契约 E2E 覆盖）。