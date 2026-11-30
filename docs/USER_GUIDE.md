# BiliRecorder 用户指南

- 文档版本：v1.1
- 更新日期：2026-11-30
- 适用平台：Windows 10/11 x64
- 适用组件：BiliRecorder 桌面壳、安全网关、官方 BililiveRecorder Core、安装与维护工具

> 本指南描述本地安装版。EXE 安装器会在 WebView2 Runtime 缺失时下载并安装官方运行时；ZIP 安装方式只检测、不下载。BiliRecorder 不会代替用户授权访问真实 B 站账号。涉及真实账号、Cookie 和直播间的操作由用户自行决定并承担相应责任。

## 1. 安装前准备

建议准备：

- Windows 10/11 x64，普通用户权限即可安装到当前用户目录。
- Microsoft Edge WebView2 Runtime。EXE 安装器会自动检查，缺失时自动安装；ZIP 安装方式只检测。
- 足够的磁盘空间存放程序、备份、日志和录制文件。
- 推荐使用 `BiliRecorder-Setup-0.5.1.exe`，无需解压或输入命令。

默认目录：

| 内容 | 默认位置 |
| --- | --- |
| 程序 | `%LOCALAPPDATA%\BiliRecorder\app\<版本>` |
| 数据根目录 | `%DOCUMENTS%\BiliRecorder` |
| 录制文件 | `%DOCUMENTS%\BiliRecorder\recordings` |
| 日志 | `%DOCUMENTS%\BiliRecorder\logs` |
| 运行状态 | `%DOCUMENTS%\BiliRecorder\runtime` |
| 安装与维护脚本 | `%LOCALAPPDATA%\BiliRecorder\installer` |
| 卸载后仍保留的诊断工具 | `%LOCALAPPDATA%\BiliRecorder\diagnostics` |

程序版本目录与数据目录分离。升级、回滚和默认卸载不会删除录制文件、配置或加密凭据。

## 2. 安装

### 2.1 推荐：图形化 EXE 安装器

1. 双击 `BiliRecorder-Setup-0.5.1.exe`。
2. 点击 **下一步**。
3. 保持默认目录或选择安装目录、用户数据目录。
4. 点击 **开始安装**。
5. 安装完成后可选择 **立即启动 BiliRecorder**，再点击 **完成**。

安装器会自动创建桌面和开始菜单快捷方式、检查 WebView2 Runtime、注册 Windows 卸载入口，并复用现有升级、回滚和数据保护逻辑。

### 2.2 ZIP 安装方式（备用）

解压 ZIP 后，在 Windows PowerShell 中执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -PackagePath .
```

自定义安装位置：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 `
  -PackagePath . `
  -InstallRoot "D:\Apps\BiliRecorder" `
  -DataDir "D:\BiliRecorderData"
```

便携或测试安装可关闭开始菜单、桌面快捷方式和卸载注册：

```powershell
.\install.ps1 -PackagePath . -NoRegister -NoShortcuts
```

安装器会校验包内 `manifest.json` 与 `sha256.json`。如果程序正在运行，安装器会拒绝继续，不会强杀进程。ZIP 安装方式检测到 WebView2 缺失时，需要用户自行安装 Microsoft Edge WebView2 Runtime。

## 3. 首次启动

1. 双击桌面或开始菜单中的 **BiliRecorder** 快捷方式。
2. 等待桌面壳连接本地网关和官方 Core。
3. 如果界面较长时间显示“正在连接本地网关”，打开 Windows 托盘确认 BiliRecorder 图标是否存在，并参考 [故障排查](TROUBLESHOOTING.md)。
4. 如需真实账号能力，在“设置”中配置凭据；普通公共直播间的可用性取决于 B 站和网络环境。

快捷方式会自动传入数据目录。不要直接复制版本目录中的可执行文件到其他位置运行，否则可能找不到配套运行时或使用错误的数据目录。

## 4. 添加房间与录制

### 4.1 添加直播间

1. 打开“直播间”页面。
2. 点击“添加直播间”。
3. 输入正整数房间号。
4. 根据需要开启“开播后自动录制”。
5. 确认添加。

主播名称和直播标题以官方 Core 获取到的信息为准。网络不通、房间不存在或 B 站限制访问时，页面可能显示“待检测”。

### 4.2 开始、停止与分段

- 房间正在直播且未录制时，可点击“录制”手动开始。
- 录制中可点击“停止”，核心会尝试安全收尾当前文件。
- “分段”会请求核心创建新分段；已写出的原始文件不会被自动覆盖。
- 自动录制、默认画质和分段时长可在“设置”中调整。
- 移除房间只移除监控配置，不删除该房间已有的录制文件。

### 4.3 录制文件

默认录制目录为：

```text
<数据目录>\recordings
```

文件保护原则：

- 原始录制文件默认保留。
- 不完整、录制中或归属不明的文件应先检查，不要手工删除。
- 转封装/修复应生成新文件，不能只修改扩展名。
- 磁盘不足时优先停止新增任务、释放空间并检查核心日志，不要盲目清理录制目录。

录制历史与录制库主要用于检索和状态展示；部分时长、完整性状态可能是根据文件扫描推断的结果，不代表已通过完整媒体校验。

在录制库中可打开录制根目录、打开文件所在目录并选中文件，也可对已完成的媒体文件点击“播放”，由 Windows 默认关联程序打开。已完成的媒体文件可在二次确认后移入 Windows 回收站；录制中、不完整、附属文件和状态已变化的文件不允许移除。软件不提供永久删除接口，需要恢复文件时请使用 Windows 回收站。

如果文件无法正常播放，可点击“修复或转封装”。软件会使用无损 Remux 在同一目录生成一个新的 MP4 文件，原始文件保持不变；修复失败不会发布目标文件，也不会覆盖已有文件。修复结果和失败清单会保留在录制目录中。

通过界面添加、编辑或删除的房间会保存到数据目录的 `runtime/rooms.json`。Core 异常退出后，网关会自动恢复这些房间；不需要重新添加。

## 5. 托盘、窗口与服务生命周期

BiliRecorder 桌面壳提供托盘菜单：

- **显示窗口**：恢复已隐藏的窗口。
- **重新连接**：重新连接本地网关/界面。
- **退出并停止服务**：请求优雅停止服务并退出。

点击窗口右上角关闭按钮通常只会隐藏窗口，网关、Core 和托盘继续运行。需要真正停止服务时，请使用托盘菜单的“退出并停止服务”。

“设置 → 托盘与窗口”中的选项由桌面壳保存到 `<数据目录>\runtime\shell-state.json`。界面显示异常或 WebView2 进程失败时，桌面壳会尝试恢复界面；不要仅因界面无响应就强制结束 Core 进程。

## 6. 主题与界面设置

“设置 → 外观”支持：

- 跟随系统
- 浅色
- 深色

主题切换会立即预览，并保存在本机 WebView2 配置中。其他设置通常需要点击“保存设置”后写入服务。录制根目录在正式模式中由桌面壳和数据目录决定，页面中为只读展示。

## 7. B 站凭据与 DPAPI

在“设置 → B 站账号凭据”中：

1. 输入用户自行取得的 Cookie。
2. 点击“加密保存”。
3. 按提示重启服务，使新凭据生效。

安全行为：

- Cookie 通过本机回环 API 发送。
- 明文 Cookie 不写入官方 `config.json`，不会在诊断 ZIP 中输出。
- 凭据使用 Windows 当前用户 DPAPI 加密，密文位于 `<数据目录>\runtime\credentials.dpapi`。
- DPAPI 密文通常与当前 Windows 用户和计算机绑定。复制到另一台计算机或另一个 Windows 用户后，通常无法直接解密。
- 更换或清除凭据后需要重启服务。清除凭据不会主动删除录制文件。

不要在日志、截图、问题报告或聊天中粘贴真实 Cookie。不要把 `runtime` 目录中的会话、控制文件或 DPAPI 文件发送给他人。

## 8. 数据备份与恢复

### 8.1 备份数据

退出 BiliRecorder 后执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\backup-data.ps1" `
  -SourceDir "<数据目录>" `
  -DestinationDirectory "D:\BiliRecorderBackups"
```

备份工具会：

- 拒绝符号链接/reparse point；
- 生成带逐文件 SHA-256 的 ZIP；
- 立即校验备份；
- 输出备份路径和 SHA-256。

备份 ZIP 可能包含加密凭据、房间配置和录制文件，应按敏感数据保管。

### 8.2 恢复数据

恢复到一个空目录：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\restore-data.ps1" `
  -ArchivePath "D:\BiliRecorderBackups\BiliRecorder-data-....zip" `
  -DestinationDir "D:\BiliRecorderRestoreTest" `
  -RequireEmpty
```

恢复工具拒绝覆盖已有文件。建议先恢复到空目录，核对房间、配置和文件清单后，再决定是否替换正式数据目录。DPAPI 凭据只能在兼容的 Windows 用户/计算机环境中解密；其他情况下重新输入 Cookie。

## 9. 升级与配置迁移

升级时直接运行新版本安装脚本：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -PackagePath .\BiliRecorder-<新版本>-win-x64.zip
```

升级过程中安装器会：

1. 校验安装包。
2. 读取 `current.json`、安装 manifest 和数据 manifest。
3. 在修改数据前调用 `migrate-data.ps1`。
4. 为迁移前数据创建并校验完整备份。
5. 拒绝比当前工具支持版本更新的数据 schema，避免静默降级。
6. 记录 `<数据目录>\logs\data-migration.log`。
7. 备份当前程序版本并保留旧版本目录。

手动检查迁移：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\migrate-data.ps1" -DryRun
```

`-DryRun` 不修改数据，也不创建备份。迁移退出码：

- `0`：成功或无需迁移；
- `1`：一般失败；
- `3`：数据版本过新，拒绝降级。

如果升级在迁移阶段失败，程序版本不应被替换。保留现场并参考 [故障排查](TROUBLESHOOTING.md)，不要手工删除 `data-manifest.json` 或备份。

## 10. 升级回滚

回滚程序版本：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\rollback.ps1"
```

指定应用备份：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\rollback.ps1" -BackupPath "<安装目录>\backups\app\<备份目录>"
```

应用回滚只恢复程序文件，不回滚数据 schema。若新版本已经迁移数据，不要用旧程序强行打开过新的数据 manifest；应先恢复迁移前数据备份或使用支持该 schema 的程序。

## 11. 日志与诊断

日志默认位于：

```text
<数据目录>\logs
```

常见日志：

- `shell-*.log`：桌面壳与窗口生命周期；
- `gateway-events.jsonl`：网关事件；
- `gateway-backend*.log`：官方 Core/BackendHost 输出；
- `data-migration.log`：数据迁移记录。

生成诊断 ZIP：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\diagnostics\diagnostics.ps1"
```

也可在卸载前从 `<安装目录>\installer\diagnostics.ps1` 运行。诊断工具会生成 ZIP 和 `.sha256` 文件，包含：

- Windows、PowerShell、程序版本和 WebView2 检测状态；
- 安装 state 与安装 manifest 的脱敏副本；
- 配置文件的键名，不包含配置值；
- 最近有限数量的日志尾部，并脱敏常见秘密格式。

诊断工具不会收集 `credentials.dpapi`、`gateway-session.json`、`gateway-control.json`、WebView2 用户配置目录或录制媒体。分享 ZIP 前仍应人工检查，确认没有不希望公开的个人路径或业务信息。

## 12. 卸载

默认卸载：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\installer\uninstall.ps1"
```

默认保留数据目录、应用回滚备份和 `<安装目录>\diagnostics` 诊断工具。只有同时指定以下参数才会删除数据，且删除前必须完成并校验备份：

```powershell
.\uninstall.ps1 -RemoveData -ConfirmRemoveData
```

不要为了“清理干净”直接删除 `%DOCUMENTS%\BiliRecorder`。先确认录制文件、配置和备份已经妥善处理。

## 13. 常见问题

遇到启动失败、WebView2 异常、无法添加房间、录制文件不增长、磁盘不足、迁移失败或回滚问题时，请查看 [故障排查](TROUBLESHOOTING.md)。维护人员可查看 [维护手册](MAINTENANCE.md)。

## 14. 当前限制

- 尚未使用真实 B 站账号和真实直播环境完成最终验收。
- 未进行代码签名、微软商店发布、真实断电和长时生产 soak 验证。
- 诊断脱敏是纵深防御措施，不等于对所有未知日志格式的绝对保证；分享前必须人工复核。
- 本地测试包不代表已具备公开发布条件；对外分发前仍需完成 GPL、Corresponding Source 和第三方许可证合规审查。
