# BiliRecorder V0.8.3 便携版使用说明

## 启动

1. 将 `BiliRecorder-V0.8.3-Portable.zip` 解压到任意可写目录，得到 `BiliRecorder-V0.8.3-Portable/`。
2. 双击根目录 `BiliRecorder.exe`。这是真正的 C# Shell 桌面应用入口，不是安装器、脚本或开发服务器。
3. 无需管理员权限、无需 .NET/Node/FFmpeg 全局环境、无需源码仓库或 IDE。便携包自带 `runtime/node.exe`、.NET 10 运行时与 FFmpeg。

## WebView2

界面依赖系统 Microsoft Edge WebView2 Runtime。启动时 Shell 会通过 WebView2 SDK 检测可用 Runtime；缺失时显示中文提示框，说明原因并给出官方下载页面 `https://developer.microsoft.com/microsoft-edge/webview2/`，不会静默退出。便携包不捆绑或复制开发机 Runtime。

## 数据位置与隔离

- 默认数据目录：`<便携版解压目录>\data`（包括 `runtime`、`logs`、`recordings`、SQLite 数据库、`webview2-data`、索引与任务状态）。
- 如果解压目录不可写（例如只读介质），自动回退到 `%LOCALAPPDATA%\BiliRecorder\Portable-0.8.3\data`；若本机已存在 `Portable-0.8.2\data` 回退目录，则兼容复用旧目录以避免数据丢失。
- 自定义数据位置（三选一）：
  1. 命令行：`BiliRecorder.exe --data-dir D:\BiliRecorderData`
  2. 配置文件：复制 `portable-config.example.json` 为 `portable-config.json`，将 `dataDir` 改为绝对路径或相对于 `BiliRecorder.exe` 的路径。
  3. 环境变量：`BILIRECORDER_PORTABLE_DATA_DIR=D:\BiliRecorderData`。
- 单实例键基于最终 runtime 目录生成；便携版与安装版、不同数据目录的其他便携实例不会互相共享或覆盖数据。
- 修改数据位置前先退出程序；迁移或备份由用户自行进行。未自动删除或迁移任何已有真实用户数据。

## 完整性校验

- 根目录 `portable-sha256.txt` 列出应用目录内全部文件 SHA-256（含 `portable-manifest.json`）。
- ZIP 旁提供 `BiliRecorder-V0.8.3-Portable.zip.sha256` 及发布版 `SHA256SUMS.txt`。
- `portable-manifest.json` 记录版本、入口、文件数、字节数、Git 源提交与 Core 提交。

## 功能与退出

- 无边框窗口、最小化/最大化/还原、边缘缩放、Snap、关闭到托盘（可在设置中改为直接退出）、单实例恢复。
- 托盘菜单选择“退出”会通过认证 shutdown pipe 优雅关闭本地网关与后端；界面异常退出时网关继续录制，这是设计行为。
- 便携版不写注册表、不创建快捷方式、不设置开机启动。
- 真实 B 站账号录制需用户明确授权并在界面中自行登录；本版本不携带任何 Cookie 或账号凭据。

## 重新构建

在仓库根目录执行（需开发机构建依赖，仅开发者需要）：

```powershell
node scripts/build-portable.mjs
node scripts/verify-portable.mjs
```

详见 `docs/BUILD.md` 与 `scripts/build-portable.mjs` 参数说明。