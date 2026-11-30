# `src/` 边界

`src/` 是公开源码导入后的自研代码根目录。当前开发快照中，自研组件仍位于 `project/birecorder-*`，因为 24 小时 soak 和桌面壳进程正在使用这些路径；在运行中的测试结束前移动源码会破坏重启和故障注入证据。

公开仓库干净导入时，建议映射为：

- `src/birecorder-shell/`：WinForms + WebView2 桌面壳
- `src/birecorder-gateway/`：回环安全网关和 BackendHost
- `src/birecorder-ui/`：Vue 3 自定义界面
- `src/birecorder-media/`：媒体完整性检查和 Remux
- `src/birecorder-installer/`：安装、升级、回滚、卸载和诊断脚本

这不是空目录遗漏，而是有意的迁移边界。完成 soak 后必须同步修改构建脚本、测试 harness、文档和路径断言，再执行完整回归。
