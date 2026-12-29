# BiliRecorder 0.5.1 版本说明

发布日期：2026-11-30
公开发布：2026-12-01
平台：Windows 10/11 x64
状态：已通过 GitHub 正式公开发布
仓库：https://github.com/mguoxin/BiliRecorder
Release：https://github.com/mguoxin/BiliRecorder/releases/tag/v0.5.1

## 0.5.1 变更

- 修复网关重启回调从线程池访问 WebView2 的竞态，重连统一封送到 WinForms UI 线程。
- 生产包移除 Core PDB 和 MockGateway 测试文件。
- 补齐 Node.js、WebView2、.NET、FFmpeg、上游 GPL 许可证和依赖清单。
- 自研 npm 包许可元数据统一为 GPL-3.0。
- 修复 soak 分段轮转监控误判，保留旧测试证据。
- 版本号、UI、网关和安装包统一为 0.5.1。
- 新增独立中文图形化安装器 `BiliRecorder-Setup-0.5.1.exe`，支持目录选择、WebView2 自动检查/安装、快捷方式、升级和立即启动。
- 修复 Windows 默认播放器启动失败，实际拉起 Screenbox；失败时提示使用“打开目录”手动选择播放器。
- 补齐第三方声明、NuGet/npm 清单、两个 MIT 许可证和 FFmpeg 重链接材料；FFmpeg 精确对应源码 `d59078794d80f5256d5def27e10bb5400a13195c` 已确认并随发布提供。

## 保留的 0.5.0 品牌能力

- 深海军蓝、电光蓝、青色品牌主题。
- 默认深色主题，保留浅色主题。
- 专属 SVG、PNG、ICO 和 Windows 图标集成。
- 房间管理、录制库、媒体修复、日志、设置和房间弹窗统一视觉。

## 验证摘要

- UI 13/13。
- UI 真实网关模式 6/6。
- 网关 36/36。
- 安装后桌面壳 37/37。
- 0.5.0→0.5.1 安装、升级、回滚、卸载、备份恢复通过。
- 60 秒合成流录制、文件完整解码和 Remux 通过。
- 短时故障与配置恢复 6/6。
- 最终包 1474 个文件、1472 项内部 SHA-256 全部匹配。
- EXE 无参数启动、中文向导、完整 GUI 安装、快捷方式、升级、卸载和数据保留通过。
- 中文/空格安装路径、升级失败回滚、房间 CRUD、录制库索引和短时故障恢复通过。

## 上游

- BililiveRecorder `v2.20.0`
- 上游提交 `a27640a33bcc35e09c76111c14e1d3627805e483`
- Core 补丁 HEAD `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`
- 整体按 GPL-3.0 分发；本项目不是官方发行版。
