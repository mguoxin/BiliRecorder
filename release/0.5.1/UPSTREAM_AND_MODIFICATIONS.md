# 上游基线与修改说明

## 上游

- 仓库：https://github.com/BililiveRecorder/BililiveRecorder
- 标签：`v2.20.0`
- 提交：`a27640a33bcc35e09c76111c14e1d3627805e483`
- WebUI 子模块：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data 子模块：`28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- 版权：Copyright © 2018-2026 Genteure
- 许可证：GPL-3.0

## Core 分支与补丁

正式分支：`birecorder/stage-2-runtime-cookie`
HEAD：`7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`

| 提交 | 日期 | 修改 |
| --- | --- | --- |
| `3a81809590251f338673602356f18548036b36ed` | 2026-11-29 | 运行时 Cookie 生命周期修复，避免 Cookie 序列化到配置和日志 |
| `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` | 2026-11-29 | 磁盘满写入失败清理测试 |

官方录制能力没有被重写或替换。Core 修改保持最小补丁；UI 定制与 Core 补丁分离。

## BiliRecorder 自研组件

- `birecorder-shell`：WinForms + WebView2 桌面壳、托盘、单实例、进程监督、品牌图标。
- `birecorder-gateway`：回环安全网关、房间持久化、UI 适配、BackendHost、文件操作。
- `birecorder-ui`：Vue 3 自定义界面、0.5.0 品牌主题和开源许可证通知。
- `birecorder-media`：媒体完整性检查和无损 Remux。
- `birecorder-installer`：安装、升级、回滚、卸载、备份恢复、迁移和诊断。
- `birecorder-setup`：中文图形化 EXE 安装器。
- `birecorder-brand`：SVG/PNG/ICO 品牌资产生成。
- `tests/`：单元、集成、安装、可靠性、soak 和故障注入测试。
- `docs/`：需求、架构、决策、安全、用户和维护文档。

## 版本关系

- 0.5.0 品牌基线：`133f740a250d6ef85579b3b4b21d6b60521dafbb`。
- 0.5.1 增加图形化 EXE 安装器、安装兼容性验收、核心功能回归、播放器启动修复、许可证材料和发布合规文档。
- 当前源码包基于最终验收提交，包含精确上游 Core、两个子模块、自研源码、构建脚本和测试。

## 分发声明

BiliRecorder 是修改版，不是 BililiveRecorder 官方发行版，也不代表官方立场。整体按 GPL-3.0 分发。公开二进制必须同时提供满足 GPL-3.0 要求的 Corresponding Source、修改说明和第三方许可证。
