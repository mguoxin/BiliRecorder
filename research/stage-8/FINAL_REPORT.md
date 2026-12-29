# BiliRecorder 0.5.0 品牌统一交付报告

- 日期：2026-11-30
- 版本：0.5.0
- 分支：`feature/ui-brand-0.5.0`
- 结论：**深色科技主题与专属 Windows 图标已实施；UI/网关/桌面壳回归通过；24 小时 soak 继续原进程运行**

## 1. 视觉改造

- 默认深色主题：深海军蓝背景、电光蓝主操作、青色辅助与活跃状态。
- 统一侧边栏、顶部导航、卡片、按钮、搜索框、筛选器、进度条、状态标签、弹窗和提示。
- 保留绿色成功、黄色警告、红色错误/停止语义，不依赖颜色单独传达状态。
- 浅色主题保留为可访问性选项，默认不再跟随系统浅色。
- 五页、房间表单和确认弹窗均使用统一设计 token。

## 2. 专属图标

- SVG 源文件：`project/birecorder-brand/assets/app.svg`
- PNG：16、32、48、256 像素。
- Windows ICO：包含 16、32、48、256 四个尺寸。
- 已嵌入 EXE、WinForms 窗口/托盘、任务栏和开始菜单/桌面快捷方式。
- 安装器快捷方式与卸载项显式使用 `app.ico`。
- 图标采用深海军蓝底、电光蓝录制屏幕、青色播放/信号，不复制 Bilibili 官方 Logo。

## 3. 实际运行截图

- `screenshots/brand-rooms.png`
- `screenshots/brand-history.png`
- `screenshots/brand-library.png`
- `screenshots/brand-logs.png`
- `screenshots/brand-settings.png`
- `screenshots/brand-room-dialog.png`
- `screenshots/settings-dark.png`

## 4. 回归结果

| 项目 | 结果 |
| --- | --- |
| UI lint/typecheck | PASS |
| UI mock E2E | 13/13 PASS |
| UI 网关模式 | 6/6 PASS |
| 网关 | 36/36 PASS |
| 品牌桌面壳 mock | 33/33 PASS |
| 安装后桌面壳 + 正式 Core | 37/37 PASS |
| EXE 图标提取 | PASS，32×32 Icon |
| ICO 尺寸 | PASS，16/32/48/256 |
| 快捷方式图标 | PASS，指向包内 app.ico |
| 0.4.4→0.5.0 安装生命周期 | PASS |

## 5. 安装包

- ZIP：`project/birecorder-installer/dist/BiliRecorder-0.5.0-win-x64.zip`
- ZIP SHA-256：`ecacca1334e76d0fa7c96dee418e81e9de4f0d299e860c8f1450b0fb31537473`
- TAR SHA-256：`3da8ae7ad6ab9184615fb581982f4dff051f1f304cfe765973ad097fe3f9aa2b`
- 952 个文件，解压约 543,350,703 字节。

## 6. 边界

- 未修改录制 Core、网关业务或其他项目。
- 原 24 小时 soak 与修正后的循环流 soak 均继续运行，未因 UI 改造停止或重置。
- 真实 B 站仍为 `WAITING_FOR_USER_AUTHORIZATION`。
- 多屏多 DPI 真实视觉验收仍未执行。
