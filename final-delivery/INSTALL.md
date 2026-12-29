# BiliRecorder 0.5.1 安装说明

## 推荐安装方式：图形化 EXE

你只需要双击一个文件：

```text
BiliRecorder-Setup-0.5.1.exe
```

不需要打开 PowerShell，不需要输入命令，也不需要先解压 ZIP。

### 安装步骤

1. 双击 `BiliRecorder-Setup-0.5.1.exe`。
2. 在欢迎页面点击 **下一步**。
3. 选择或保持默认：
   - 安装目录：`%LOCALAPPDATA%\BiliRecorder`
   - 用户数据目录：`Documents\BiliRecorder`
4. 点击 **开始安装**。
5. 安装器会自动：
   - 复制程序和运行组件；
   - 检查 WebView2 Runtime，缺失时下载并安装官方运行时；
   - 创建桌面快捷方式；
   - 创建开始菜单快捷方式；
   - 注册 Windows 卸载入口。
6. 安装完成后，可选择 **立即启动 BiliRecorder**，再点击 **完成**。

如果 WebView2 自动安装失败，可手动访问微软官方页面：https://www.microsoft.com/edge/webview2/ 。当前电脑已安装 WebView2，未在无 WebView2 的干净系统上完成实测。

### 系统要求

- Windows 10 或 Windows 11，x64。
- Microsoft Edge WebView2 Runtime；安装器会自动检查，缺失时自动安装。
- 足够的磁盘空间保存程序、日志和录制文件。
- 不需要单独安装 Node.js、.NET SDK、.NET Runtime 或 FFmpeg。

### 默认安装位置

```text
%USERPROFILE%\AppData\Local\BiliRecorder\app\0.5.1\
```

### 默认用户数据位置

```text
%USERPROFILE%\Documents\BiliRecorder
```

录制文件默认保存在：

```text
%USERPROFILE%\Documents\BiliRecorder\recordings
```

升级和默认卸载不会删除用户数据。

## 升级

直接双击新版本的 `BiliRecorder-Setup-0.5.1.exe`，选择现有安装目录和数据目录。安装器会备份旧版本并保留配置、录制文件和数据库。

如果 BiliRecorder 正在运行，请先从托盘选择 **退出并停止服务**，再运行安装器。

## 卸载

在 Windows **设置 → 应用 → 已安装的应用** 中找到 **BiliRecorder**，点击 **卸载**。

默认保留用户数据。只有明确选择删除数据时，卸载器才会先创建备份再删除。

## ZIP 安装方式（备用）

ZIP 包仍然保留，供高级用户或便携部署使用：

```text
BiliRecorder-0.5.1-win-x64.zip
```

解压后，在解压目录打开 PowerShell 并执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -PackagePath .
```

普通用户推荐直接使用 EXE 安装器。
