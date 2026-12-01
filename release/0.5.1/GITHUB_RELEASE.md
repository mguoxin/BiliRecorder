# BiliRecorder 0.5.1

BiliRecorder 是一款面向 Windows 的 B 站直播录播桌面软件，基于官方 BililiveRecorder v2.20.0 构建，提供独立桌面界面、房间管理、录制控制、录制库和媒体修复能力。

- 正式发布：2026-12-01
- 仓库：https://github.com/mguoxin/BiliRecorder
- 标签：`v0.5.1`
- 本 Release 为正式稳定版，不是预发布。

## 主要功能

- 直播间添加、编辑、删除与状态查看。
- 自动/手动录制、停止和分段。
- 房间配置跨重启恢复。
- 录制文件历史、目录打开和默认播放器播放。
- 无损 Remux、完整性检查和失败保留原件。
- 安装、升级、回滚、卸载与数据备份恢复。
- Windows DPAPI 凭据保护。
- 深色科技主题与专属 Windows 图标。

## Windows 安装

推荐下载 `BiliRecorder-Setup-0.5.1.exe`：

1. 双击 EXE 文件。
2. 在中文向导中点击“下一步”。
3. 确认安装目录和用户数据目录。
4. 点击“开始安装”。
5. 完成后可选择“立即启动 BiliRecorder”。

安装器会检查 WebView2 Runtime，缺失时下载并安装官方运行时，并创建桌面和开始菜单快捷方式。

## ZIP 备用方式

`BiliRecorder-0.5.1-win-x64.zip` 保留给高级用户或备用部署。普通用户推荐使用 EXE 安装器。

## 源码与许可证

- BiliRecorder 整体按 GPL-3.0 分发。
- 本项目不是 BililiveRecorder 官方发行版，也不代表官方立场。
- 对应源码：`BiliRecorder-0.5.1-source-setup.zip`。
- FFmpeg 精确上游提交 `d59078794d80f5256d5def27e10bb5400a13195c` 的源码归档、BtbN 构建脚本、配置证据和重链接说明已包含。
- npm 全量审计覆盖 555 个第三方包记录；40 个运行时分发包均有专门许可/通知文本。
- 第三方声明、依赖清单和许可证材料见随发布提供的 `THIRD_PARTY_NOTICES.md`、`THIRD_PARTY_DEPENDENCIES.md`、`LICENSE_COMPLIANCE.md` 和 `licenses/`。
- FFmpeg 实际构建版本、配置和重链接说明见 `FFMPEG_SOURCE_AND_RELINK.md`。

## 下载文件

- `BiliRecorder-Setup-0.5.1.exe`：推荐，中文图形化安装器。
- `BiliRecorder-0.5.1-win-x64.zip`：Windows x64 ZIP 备用包。
- `BiliRecorder-0.5.1-win-x64.tar`：Windows x64 TAR 补充包。
- `BiliRecorder-0.5.1-source-setup.zip`：精确对应源码、构建脚本、测试和许可证。
- `FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz`：FFmpeg 精确对应源码归档。
- `BiliRecorder-0.5.1-licenses.zip`：许可证、第三方声明、依赖清单、FFmpeg 材料和重链接脚本。
- `SHA256SUMS.txt`：发布资产 SHA-256 校验清单。

## 已知限制

- 真实 B 站账号、Cookie、直播间和真实直播录制尚未验证，状态为 `WAITING_FOR_USER_AUTHORIZATION`。
- 长期稳定性、多屏多 DPI、真实磁盘耗尽和断电场景尚未验证。
- 主程序、BackendHost 和 FFmpeg 未做 Authenticode 签名。
- 自动更新尚未实现。
- 干净机器从源码包逐字节重建尚未声明完成。
- 源码包内的构建时文档保留了 `ffmpeg.exe` SHA-256 的字符笔误；正确值为 `13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`，以实际二进制和 `SHA256SUMS.txt` 为准。许可证材料包中的对应文本已修正。
- 本次发布由项目负责人授权；GPL/LGPL 组合作品、LGPL 重链接和 Windows Installation Information 尚未获得专业法律意见，公开发布不代表相关法律问题已经解决。
