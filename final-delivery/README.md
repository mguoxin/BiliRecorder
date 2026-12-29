# BiliRecorder 0.5.1 最终交付

BiliRecorder 0.5.1 是面向 Windows 10/11 x64 的 B 站直播录播桌面软件正式交付版。它基于官方 BililiveRecorder v2.20.0，包含独立桌面壳、房间管理、安全网关、录制库、媒体修复、安装升级与回滚能力。

- 公开仓库：https://github.com/mguoxin/BiliRecorder
- 正式 Release：https://github.com/mguoxin/BiliRecorder/releases/tag/v0.5.1
- 标签：`v0.5.1`

## 直接安装

推荐安装包：[BiliRecorder-Setup-0.5.1.exe](BiliRecorder-Setup-0.5.1.exe)

SHA-256：`d62137cf12fdb2a1477d6ee6c6e0f526323d0857d3708d84400f91fa8c9cea9c`

1. 双击 `BiliRecorder-Setup-0.5.1.exe`。
2. 在中文向导中点击 **下一步**。
3. 保持默认目录或选择安装目录、用户数据目录。
4. 点击 **开始安装**。
5. 安装完成后可选择 **立即启动 BiliRecorder**，再点击 **完成**。

不需要解压 ZIP，不需要 PowerShell 命令，不需要单独安装 Node.js、.NET SDK、.NET Runtime 或 FFmpeg。安装器会自动检查 WebView2 Runtime，缺失时下载并安装官方运行时，并自动创建桌面和开始菜单快捷方式。

ZIP 安装包仍然保留：[BiliRecorder-0.5.1-win-x64.zip](BiliRecorder-0.5.1-win-x64.zip)，供高级用户或便携部署使用。

## 源码包

当前源码包：[BiliRecorder-0.5.1-source-setup.zip](BiliRecorder-0.5.1-source-setup.zip)

SHA-256：`48351591469414c5f5aa10e51545fda0a819e783b9898c23e8a84a9ac104089d`

源码包对应根提交 `572072d0e47d5d710cbec6f543e650e80a1bb2eb`、Core `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` 和两个精确子模块；共 1571 个文件，凭据与本机路径扫描均为 0。源码包包含 FFmpeg 精确源码归档、BtbN 构建脚本和完整 npm 许可文本。此前的 `BiliRecorder-0.5.1-source.zip` 保留为历史源码快照。

## 文档

- [安装说明](INSTALL.md)
- [使用说明](USER_GUIDE.md)
- [版本说明](VERSION.md)
- [基本功能检查结果](TEST_RESULTS.md)
- [已知问题与未验证事项](KNOWN_ISSUES.md)
- [文件清单](FILE_MANIFEST.md)
- [SHA-256](SHA256SUMS.txt)
- [第三方声明](licenses/THIRD_PARTY_NOTICES.md)
- [合规状态](licenses/LICENSE_COMPLIANCE.md)
- [第三方依赖](licenses/THIRD_PARTY_DEPENDENCIES.md)
- [FFmpeg 源码与重链接](licenses/FFMPEG_SOURCE_AND_RELINK.md)
- [可重复构建说明](REPRODUCIBLE_BUILD.md)
- [FFmpeg 重链接脚本](relink-ffmpeg.ps1)
- [FFmpeg 精确源码](FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz)
- [许可证材料包](BiliRecorder-0.5.1-licenses.zip)（SHA-256 `a12a38b0e5974e09da6e5959ef8a4447c5a8872679e9df556e2d9e200eea60c7`）
- [上游与修改](UPSTREAM_AND_MODIFICATIONS.md)

## 截图与图标

- [房间](screenshots/brand-rooms.png)
- [历史](screenshots/brand-history.png)
- [录制库](screenshots/brand-library.png)
- [日志](screenshots/brand-logs.png)
- [设置](screenshots/brand-settings.png)
- [房间弹窗](screenshots/brand-room-dialog.png)
- [深色设置](screenshots/ui-settings-dark.png)
- [安装向导欢迎页](screenshots/setup-welcome.png)
- [安装目录选择](screenshots/setup-paths.png)
- [安装完成](screenshots/setup-finish.png)
- [应用图标](assets/app-256.png)

## 当前状态

已公开发布到 GitHub，可安装、启动并进行日常配置和合成流录制验证。真实 B 站账号、Cookie、直播间和真实直播录制尚未验证，状态为 `WAITING_FOR_USER_AUTHORIZATION`。长期稳定性测试未完成，不作为本次交付前置条件。GPL/LGPL 组合作品、LGPL 重链接和 Windows Installation Information 仍需要专业法律确认，本次发布不代表这些问题已经获得法律结论。
