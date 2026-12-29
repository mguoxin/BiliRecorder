# BiliRecorder

BiliRecorder 是一款面向 Windows 的 B 站直播录播桌面软件。项目以官方 [BililiveRecorder](https://github.com/BililiveRecorder/BililiveRecorder) `v2.20.0` 为录制核心，在其上增加独立桌面壳、房间管理、安全网关、录制库、媒体修复、安装升级与回滚能力。

> 当前版本：**BiliRecorder V0.8.3 Portable（正式便携版）**。真实 B 站账号/直播录制仍需用户自行授权，2/6/24 小时长期稳定性与部分系统级兼容测试未在本轮发布窗口内完成，已在发布说明中披露。请勿将本软件作为重要直播的唯一录制保障。

## 功能

- 添加、编辑、删除直播间，查看直播状态。
- 自动或手动开始、停止录制，支持官方 Core 分段。
- 房间配置跨桌面壳、网关和 Core 重启恢复。
- Windows DPAPI 保护凭据，不把 Cookie 写入普通配置或日志。
- 录制文件扫描、历史查看、打开目录和默认播放器播放。
- 默认播放器入口、无损 Remux、完整性检查和失败保留原件。
- 安装、升级、回滚、卸载、数据备份恢复与脱敏诊断。
- 桌面壳与录制核心解耦；界面异常退出不直接中断录制。
- 深海军蓝 / 电光蓝 / 青色品牌主题，多尺寸 Windows 应用图标。

## 运行（便携版）

系统要求：Windows 10 / 11 x64、Microsoft Edge WebView2 Runtime（程序启动时检测，缺失会显示官方安装指引）、足够磁盘空间。

1. 取得 `release/v0.8.3-portable/BiliRecorder-V0.8.3-Portable.zip`（或 GitHub Release `v0.8.3` 中的同名便携包）。
2. 解压到任意可写目录（无需管理员权限、无需安装、无需开发工具）。
3. 双击目录中的 `BiliRecorder.exe`。
4. 默认数据保存在解压目录的 `data/`；可用 `--data-dir`、`portable-config.json` 或环境变量 `BILIRECORDER_PORTABLE_DATA_DIR` 自定义，详见 [docs/PORTABLE.md](docs/PORTABLE.md)。
5. 首次使用在“主播管理”页面添加数字房间号；真实 B 站登录授权需用户自行在界面中操作。

历史 Setup 安装器与旧版 ZIP 已归档到 `archive/`，当前唯一推荐应用交付形式为便携版 ZIP。WebView2 Runtime 由系统提供，便携包不会把开发机 Runtime 误当作自身组件。

## 使用

1. 打开“直播间”，点击“添加直播间”，输入数字房间号。
2. 保存后查看直播状态并开始录制。
3. 在“录制库”中打开目录、播放文件或执行 Remux。
4. 修复/转封装默认生成新 MP4，保留原件；失败不覆盖源文件。
5. 重要录制文件请定期备份。

录制媒体和用户数据不会上传到项目服务器。

## 架构

```text
BiliRecorder Shell (WinForms + WebView2)
                 |
                 | loopback HTTP / WebSocket
                 v
          BiliRecorder Gateway (Node.js)
            |                  |
            |                  +--> BackendHost (.NET 10)
            |                         |
            |                         v
            |                BililiveRecorder CLI/Core
            |
            +--> Media CLI (integrity check / Remux)
```

- 桌面壳：窗口、托盘、单实例、进程生命周期。
- 网关：回环认证、Origin/CSRF/CSP、房间配置和文件 API。
- 官方 Core：B 站连接、录制和分段。
- 媒体管线：保留原件、生成新文件、校验后登记。
- 安装器：版本化安装、升级、回滚、卸载和数据迁移。

详见 [架构](docs/ARCHITECTURE.md) 和 [安全架构](docs/SECURITY_ARCHITECTURE.md)。

## 从源码构建

构建必须锁定：

- 上游标签：`v2.20.0`
- 上游提交：`a27640a33bcc35e09c76111c14e1d3627805e483`
- WebUI 子模块：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data 子模块：`28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- Core 补丁 HEAD：`d31b6e180d9de5f6ef4311256c1cdfa32644c3fb`

本地工具和完整命令见 [构建说明](docs/BUILD.md)，源码输入与可重复构建限制见 [REPRODUCIBLE_BUILD.md](docs/REPRODUCIBLE_BUILD.md)。每个公开二进制 Release 同时提供精确对应源代码、锁文件、构建脚本和第三方许可证。

## 验证状态

| 项目 | 状态 |
| --- | --- |
| UI 类型检查、构建和页面回归 | PASS |
| 网关单元/集成/安全回归 | PASS |
| 品牌壳与便携版自测 | PASS |
| 0.8.3 便携版独立运行、Remux、数据路径与生命周期回归 | PASS |
| 最终包结构、许可证和内部 SHA-256 | PASS |
| 60 秒合成录制、完整解码和 Remux | PASS |
| 短时故障与配置恢复 | PASS |
| 长期稳定性 soak | NOT TESTED / 已取消作为交付前置条件 |
| 真实 B 站账号、Cookie、直播间和真实录制 | WAITING_FOR_USER_AUTHORIZATION |
| 多屏、多 DPI、真实磁盘耗尽、断电 | NOT TESTED / PARTIAL |

模拟流和合成媒体不能替代真实 B 站验收。

## 已知限制

- 真实 B 站录制尚未验收。
- 长期 soak 尚未完成，不能宣称 24 小时稳定性已通过。
- 主程序、BackendHost 和 FFmpeg 未做 Authenticode 签名。
- 自动更新尚未实现。
- 多屏、多 DPI 和部分外围设备兼容性仍需验证。
- FFmpeg 精确对应源码已确认，源码归档、BtbN 构建脚本和重链接材料已包含。
- 完整 npm 通知文本和法律审查尚未完成。

## 上游与许可证

本项目不是 BililiveRecorder 官方发行版，也不代表官方立场。

- 上游仓库：https://github.com/BililiveRecorder/BililiveRecorder
- 上游版权：Copyright © 2018-2026 Genteure
- 整体许可证：GPL-3.0
- Core 修改：运行时 Cookie 生命周期修复、磁盘满写入失败清理测试。
- 自研部分：桌面壳、网关、媒体工具、UI、安装器、测试和文档。

完整许可证见 [LICENSE](LICENSE)，第三方声明见 [THIRD_PARTY_NOTICES.md](licenses/THIRD_PARTY_NOTICES.md)，合规状态见 [LICENSE_COMPLIANCE.md](licenses/LICENSE_COMPLIANCE.md)，修改清单见 [UPSTREAM_AND_MODIFICATIONS.md](licenses/UPSTREAM_AND_MODIFICATIONS.md)。

## 安全与隐私

请勿在 Issue、日志、截图或 Pull Request 中提交 Cookie、SESSDATA、bili_jct、Access Token、密码或包含个人信息的录制文件。发现安全问题时请通过 [Security Advisories](https://github.com/mguoxin/BiliRecorder/security/advisories/new) 私下报告，详见 [SECURITY.md](SECURITY.md)。

## 致谢

感谢 BililiveRecorder 项目及其贡献者提供稳定、成熟的录制核心。
