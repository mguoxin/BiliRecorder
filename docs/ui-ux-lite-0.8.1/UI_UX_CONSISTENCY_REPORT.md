# BiliRecorder 0.8.1 UI/UX 一致性报告

- 日期：2026-12-29（UTC+8）
- 版本：0.8.1 候选版
- 分支：`feat/ui-ux-lite-0.8.1`
- 源码提交：`5adc5c1ee0ce1636431e10546c1984f080cc2089`
- 结论：**PASS（自动化与安装版 WebView2 真实渲染验证；竖向及 125% 缩放为视口仿真，见限制）**

## 1. 长期设计原则的执行方式

本次按长期原则执行，**没有启动、检查、比对或修改 DouyinLiveRecorder 工程，也没有修改 Live Sentinel 或其他项目**：

- 以 0.8.0 已通过的「DouyinLiveRecorder 当前成熟设计语言」在 BiliRecorder 内的落地结果为基线，不把任何旧版截图或旧版源码当作新基准。
- 只统一设计语言与交互规范，不搬入抖音直播/录播业务功能，不改变 B 站录播业务逻辑。
- 后续 DouyinLiveRecorder 出现新的成熟规范时，在后续 BiliRecorder 版本同步采用；BiliRecorder 的菜单内容仍按自身业务保留。

统一的视觉语言要素：03-A 品牌图标与品牌色（`#FB7299` / `#E84A74` / `#D23A66`）、深/浅/跟随系统三态主题、圆角与边框层级、8px 间距节奏、38px 菜单项、3px 选中指示条、轻量过渡动效、`aria-*` 与 `:focus-visible` 可访问性样式、`prefers-reduced-motion` 兼容。

## 2. 0.8.1 UI/UX 具体完善

| 区域 | 0.8.1 改造 | 业务/可用性影响 |
| --- | --- | --- |
| 侧边栏 | 保留 0.8.0 的精简菜单：直播（主播管理、录制管理）、媒体（自动封装、媒体管理、数据统计）、系统（运行日志、设置）；关于位于侧栏底部；展开 232px / 收起 56px / 菜单项 38px | 不删除功能、不增加一级菜单、不隐藏高频入口 |
| 侧边栏底部 | 状态 pill 前新增 1px 分隔线，展开/收起/移动抽屉均自适应宽度 | 底部连接状态、主题切换、关于层级更清晰 |
| 收起态状态提示 | 有计数的导航项显示 8px 状态圆点：录制用品牌玫红 `--brand-rose`，封装队列用 `--accent`；移动抽屉隐藏圆点并恢复完整计数 | 56px 图标栏下仍可感知录制/封装活动；不丢失计数含义 |
| 无障碍名称 | 展开/收起态 `title`、`aria-label` 均带数量语义（如 `录制管理，1 个录制中`、`自动封装，2 个待封装`）；录制项带 `nav-item--recording` | 收起后图标按钮可被读屏与悬停提示准确识别 |
| 页面间距 | `.main-content` 顶部/左右/底部内边距切换为 `--page-margin-top/x/bottom`；窄屏改用 `--page-margin-compact-x` | 与统一页面节奏对齐，窄屏不拥挤 |
| 封面/头像加载 | `RoomImage.vue` 去掉 `cache:'no-store'`，最终采用 `cache:'force-cache'`；图片 URL 带 `?v=<hash>` 版本参数，版本变化会换 URL；增加 `decoding="async"` | 避免每次渲染重复走网络校验，保留版本失效语义，异步解码不阻塞布局 |
| 静态资源缓存 | Gateway HTML 响应 `no-store`（保留每请求 CSP nonce）；`/ui/assets/` 哈希资源 `public, max-age=31536000, immutable`；其余静态资源 `no-cache` | 配合哈希文件名安全长期缓存，同时不缓存入口 HTML |
| 版本文案 | UI、Shell、Setup、Gateway、关于页、mock 数据全部统一为 `0.8.1`；修复首轮打包在侧栏暴露 `v0.8.0` 的硬编码缺陷 | 安装版实际显示 `v0.8.1 关于 BiliRecorder` |

## 3. 侧边栏/页面交互验收

| 验收项 | 证据 | 结果 |
| --- | --- | --- |
| 侧栏 E2E 10 项：232/56px、三组 7 项、底部关于、三态外观、悬停、跨页“添加主播”、焦点/无障碍、底部分隔线与收起状态圆点 | `artifacts/ui-ux-lite-0.8.1/sidebar-unified-e2e/sidebar-unified-e2e.json` | 10/10 PASS |
| 主播卡片 15 项：16:9 封面、头像/昵称/直播/录制状态、网格、更多菜单、详情、录制入口 | `artifacts/ui-ux-lite-0.8.1/rooms-card-e2e/rooms-card-e2e-result.json` | 15/15 PASS |
| 主流程 mock E2E 26 项 | `artifacts/ui-ux-lite-0.8.1/e2e-unified/result.json` | 26/26 PASS |
| 真实 Gateway + 真实 UI 构建 12 项（含公开封面/头像缓存与失效、SSE、重启恢复） | `artifacts/ui-ux-lite-0.8.1/real-gateway-ui/result.json` | 12/12 PASS |
| Gateway-UI E2E 7 项 | `artifacts/ui-ux-lite-0.8.1/gateway-ui-e2e/result.json` | 7/7 PASS |
| Shell 自测 36 项 | `artifacts/ui-ux-lite-0.8.1/shell-selftest-081.json` | 36/36 PASS |
| 安装版 WebView2 视觉 11 项 | `artifacts/ui-ux-lite-0.8.1/installed-visual-081-release-result.json` | 11/11 PASS，0 console error |
| 静态缓存 HTTP 头 7 项 | `artifacts/ui-ux-lite-0.8.1/static-cache-081-result.json` | 7/7 PASS |

## 4. 安装版真实界面走查

在真实 Windows 桌面运行安装版 0.8.1（隔离安装 `artifacts/ui-ux-lite-0.8.1/install-081-release`，真实 Shell + WebView2 159.0.4402.78 + Gateway + BackendHost + 官方 Core CLI），通过 WebView2 CDP 采集并逐项检查：

| 场景 | 截图（`artifacts/ui-ux-lite-0.8.1/screenshots/`） | 观察 |
| --- | --- | --- |
| 原生窗口默认 | `01-installed-native-window-default.png` | 安装版 Shell 原生窗口存在，PrintWindow 抓取可见区域（DPI 虚拟化限制见限制） |
| 深色展开 1440×1000 | `03-installed-dark-expanded-1440x1000.png` | 8 张真实公开房间卡片，16:9 封面/头像/状态/操作完整，无横向溢出；侧栏底部有分隔线、状态 pill、三态外观切换与 `v0.8.1` 关于入口 |
| 浅色展开 1440×1000 | `04-installed-light-expanded-1440x1000.png` | 浅色表面层次清晰，选中态品牌色/左侧指示条清晰 |
| 收起 56px 深色 | `07-installed-dark-collapsed-1440x1000.png` | 图标栏宽度 56px，保留折叠/添加/主题/状态/关于入口，卡片自适应变宽 |
| 窄屏 1000×800 | `08-installed-narrow-1000x800.png` | 自动收紧为 56px，卡片网格重排无溢出 |
| 125% DPI 浅色 | `11-installed-dpi125-light-1440x1000.png` | WebView2 视口仿真实测无溢出，侧栏 232px |
| 390×844 竖屏抽屉 | `13-installed-portrait-390x844-drawer.png` | 抽屉打开 232px 全量导航，底部状态/主题/版本完整；关闭态见 `12` |
| 更多菜单、详情弹窗、设置、关于 | `05`、`06`、`09`、`10` | 真实模式菜单含详情/编辑/分段/移除；详情弹窗信息与操作入口正常；设置/关于路由与标题同步 |

完整 12 张截图与 11 项 PASS 结果见 `INSTALLED_ACCEPTANCE_REPORT.md`。**未由真实用户肉眼走查**，由助手读取最终安装版截图与 CDP 断言完成审查；390×844 和 125% DPI 为安装版 WebView2 视口模拟（原生窗口最小宽度 860×560），如实披露。

## 5. 限制与后续同步

- 原生主要窗口无法缩至 390px；竖屏布局使用安装版 WebView2 视口模拟验证，未改 `MinimumSize` 产品行为。
- 未执行真实用户人工目检与真实多显示器/高对比度/读屏软件测试。
- 侧栏无新增一级入口；未来同步 DouyinLiveRecorder 新规范时，仅同步设计语言，不引入其业务功能，并继续通过本报告清单回归。