# BiliRecorder 展示网站文案（待负责人发布）

## 首屏

标题：BiliRecorder — 为 Windows 打造的 B 站直播录播桌面工具

副标题：保留官方成熟录制核心，增加独立桌面壳、房间管理、安全凭据、媒体修复和安装回滚。

主按钮：查看项目
次按钮：下载候选包（仅在 Release 获批后启用）

状态标签：0.5.0 本地候选 · 真实 B 站验收待授权

## 核心功能

- 稳定录制：基于 BililiveRecorder 官方 v2.20.0，支持自动/手动录制和分段。
- 桌面体验：深色品牌主题、托盘、单实例、多尺寸应用图标。
- 房间管理：添加、编辑、删除直播间，配置跨重启恢复。
- 文件管理：录制历史、打开目录、默认播放器、回收站。
- 媒体修复：无损 Remux、完整性检查，始终保留原件。
- 安全隐私：回环认证、DPAPI 凭据、脱敏诊断，不上传录制文件。
- 可维护：安装、升级、回滚、卸载、备份恢复和诊断工具。

## 技术架构

BiliRecorder 不是从零重写录制引擎。产品由官方 Core、Windows 桌面壳、Node.js 安全网关、.NET BackendHost、Vue 3 UI 和媒体工具组合而成。

## 当前状态

0.5.0 已完成品牌主题、图标集成、日常录制管理流程、安装生命周期和包结构审计。24 小时合成流 soak 正在运行，真实 B 站录制等待用户授权。当前不宣称稳定版，也不提供公开正式下载。

## 下载区

待公开 Release 获批后填写：

- 版本：0.5.0
- 平台：Windows 10 / 11 x64
- 安装方式：PowerShell 安装包
- 前置条件：WebView2 Runtime
- 校验：SHA-256 `cfe0db17e662334398f6dcc424fdcb0902d107c48cbd151c8e2c74df340b8379`
- 下载地址：待负责人填写

## 开源与致谢

BiliRecorder 基于 GPL-3.0 的 BililiveRecorder 修改构建，整体按 GPL-3.0 分发。感谢上游贡献者提供成熟录制核心。

## 页面素材

- 图标：`app-256.png`、`app.svg`
- 房间截图：`screenshots/brand-rooms.png`
- 录制库截图：`screenshots/brand-library.png`
- 设置截图：`screenshots/brand-settings.png`
- 房间弹窗截图：`screenshots/brand-room-dialog.png`

## 发布前必须删除或替换

- “稳定”“正式版”“完整可用”等未经验证的表述。
- 任何真实 Cookie、账号、本机路径和用户媒体。
- 未获批的下载链接。
- 未标明模拟/候选状态的测试截图。
