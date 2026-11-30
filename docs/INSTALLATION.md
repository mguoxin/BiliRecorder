# BiliRecorder Windows 安装、升级与恢复说明

- 版本：v0.2
- 日期：2026-11-30
- 适用包：`BiliRecorder-Setup-0.5.1.exe` / `BiliRecorder-0.5.1-win-x64.zip`
- 测试环境：Windows 10.0.26300 x64、Windows PowerShell 5.1、WebView2 Runtime 158.0.4370.45

## 1. 安装包内容

EXE 安装器内嵌完整 0.5.1 ZIP，包含自包含桌面壳、官方 BililiveRecorder CLI/Core/Web、安全网关、BackendHost、自定义 Vue UI、Node.js、.NET 8 运行时、FFmpeg 及其依赖 DLL、媒体 CLI、许可证与第三方 notices。EXE 安装器会在 WebView2 Runtime 缺失时下载并安装官方运行时；ZIP 安装方式只检测、不下载。

- 0.3.4 ZIP SHA-256：`3e01a0b2fa498b70c01dcd143571b355ea03d5e914906f19b55fae7b6c71c12a`
- 0.3.5 ZIP SHA-256：`7d13f8cdaa5edc2ac1745961abf74c2d8578d2490f3c9e5a7d157e86d0b725b3`
- 每个包 936 个文件，解压约 543,092,827 字节。
- 包内 `manifest.json` 记录上游 v2.20.0 commit、工具版本和输入哈希；`sha256.json` 覆盖包内文件。

## 2. 首次安装

### 2.1 图形化 EXE（推荐）

1. 双击 `BiliRecorder-Setup-0.5.1.exe`。
2. 点击 **下一步**。
3. 保持默认目录或选择安装目录、用户数据目录。
4. 点击 **开始安装**。
5. 安装完成后可选择 **立即启动 BiliRecorder**，再点击 **完成**。

默认位置：

- 程序：`%LOCALAPPDATA%\BiliRecorder\app\<版本>`
- 数据：`%DOCUMENTS%\BiliRecorder`
- 录制文件：`%DOCUMENTS%\BiliRecorder\recordings`
- 日志与运行目录：`%DOCUMENTS%\BiliRecorder\logs`、`runtime`
- 快捷方式：开始菜单与桌面
- 卸载项：HKCU 当前用户

EXE 安装器检测到程序进程运行时会拒绝继续，不会强杀用户进程。WebView2 缺失时会自动下载并安装官方运行时。

### 2.2 ZIP 安装方式（备用）

解压 ZIP 后，在解压目录打开 PowerShell：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -PackagePath .
```

可自定义 `-InstallRoot`、`-DataDir`、`-ShortcutRoot`、`-DesktopShortcutDir`。测试或便携安装可使用 `-NoRegister -NoShortcuts`。ZIP 安装方式检测到 WebView2 缺失时只给出警告，需要用户自行安装 Microsoft Edge WebView2 Runtime。

## 3. 启动与数据

开始菜单快捷方式会自动传入：

```text
--runtime-dir "<数据目录>\runtime" --log-dir "<数据目录>\logs"
```

因此录制目录与程序版本分离，升级和卸载默认不触碰数据。窗口关闭仅隐藏到托盘；托盘“退出并停止服务”才请求优雅停止。B 站 Cookie 在设置页输入后使用 Windows 当前用户 DPAPI 加密保存，不写入官方 `config.json`；保存或清除后需重启服务。

## 4. 升级

直接对新 ZIP 执行安装脚本即可。安装器会：

1. 校验包路径、文件清单和 SHA-256；
2. 拒绝运行中的程序进程；
3. 备份当前版本到 `backups/app/<时间>-<版本>-<随机号>`；
4. 保留旧版本目录；
5. 更新快捷方式与 HKCU 卸载项；
6. 保留录制、配置、日志和加密凭据。

升级失败时不要手工删除数据。先查看安装日志与 `current.json`，必要时执行回滚。

## 5. 回滚

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\rollback.ps1"
```

默认选择最近的有效应用备份；也可用 `-BackupPath` 指定 `backups/app` 内的备份。回滚会校验备份 SHA-256、备份当前版本、恢复程序并更新快捷方式，不修改数据目录。

## 6. 数据备份与恢复

备份：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\backup-data.ps1" -SourceDir "<数据目录>" -DestinationDirectory "<备份目录>"
```

备份前会拒绝符号链接/reparse point，生成带逐文件 SHA-256 的 ZIP，并立即校验。恢复：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\restore-data.ps1" -ArchivePath "<备份 ZIP>" -DestinationDir "<空目录>" -RequireEmpty
```

恢复不会覆盖已有文件。建议先恢复到空目录，核对内容后再由用户决定替换。

## 7. 卸载

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\uninstall.ps1"
```

默认删除程序、快捷方式和 HKCU 卸载项，保留数据与应用回滚备份。只有同时指定 `-RemoveData -ConfirmRemoveData` 才会删除数据，且必须先完成并校验数据备份；备份保存在 `backups/data`。

## 8. 媒体工具

包内媒体 CLI：

```text
<版本目录>\app\birecorder-media\media-cli.mjs
```

默认 FFmpeg 路径为 `<版本目录>\app\runtime\ffmpeg\ffmpeg.exe`，也可用 `--ffmpeg` 或 `BIRECORDER_FFMPEG` 指定。Remux 默认禁覆盖、stream copy、完整解码与校验后原子发布；转换失败保留原件和失败产物。

## 9. 验证结果与限制

**[已验证事实]** 最终 0.3.4/0.3.5 隔离安装生命周期测试 PASS（`tests/stage-3/installer/results/installer-20261129T065216304Z-eb37b818/installer-results.json`）：首次安装、重复安装、真实网关/官方 CLI 17 项自测、升级、快捷方式更新、数据备份/恢复、拒绝覆盖、回滚、默认卸载保留数据、确认后删除数据并留下已验证备份。

**[未验证]** 未在真实 B 站账号/直播环境录制；未做代码签名、微软商店发布、真实断电和长时生产 soak。当前包为本地个人测试交付，不代表公开发布。

完整源码、GPL-3.0 许可证和修改记录保留在项目仓库；对外分发前仍需进行 Corresponding Source 与许可证合规审查。
