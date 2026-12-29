# BiliRecorder

BiliRecorder 是一款面向 Windows 的 B 站直播录播桌面软件，基于 [BililiveRecorder](https://github.com/BililiveRecorder/BililiveRecorder) 官方 v2.20.0 构建。项目保留官方成熟录制核心，并增加独立桌面壳、房间管理、安全凭据、文件管理、媒体修复、安装升级与回滚等能力。

> 当前状态：开发中，尚未完成最终验收。0.4.2 是候选版本，不代表稳定版；真实 B 站直播验收仍等待用户授权。请不要将候选包用于重要直播的唯一录制保障。

## 功能

- 添加、编辑、删除直播间，查看直播状态。
- 自动或手动开始、停止录制，支持分段。
- 房间配置跨桌面壳、网关和录制核心重启恢复。
- 凭据使用 Windows DPAPI 保护，不写入普通配置文件。
- 录制文件扫描、历史查看、打开目录和默认播放器播放。
- 无损 Remux、完整性检查和失败时保留原件。
- 安装、升级、回滚、卸载、备份恢复与诊断。
- 桌面壳与录制核心解耦，界面退出不直接中断录制。

## 安装

### 系统要求

- Windows 10 / 11，x64。
- Microsoft Edge WebView2 Runtime。安装器只检测，不自动下载。
- 足够的磁盘空间保存原始录制文件和衍生文件。

### 安装候选包

1. 从 GitHub Releases 下载经过验收的 ZIP 包。
2. 解压到非临时目录。
3. 右键 `install.ps1`，选择“使用 PowerShell 运行”；如被执行策略阻止，请先阅读项目安全说明，不要盲目修改系统策略。
4. 按提示完成安装并启动 BiliRecorder。

候选包由 PowerShell 脚本安装，不是 EXE/MSI 安装器。发布前应完成代码签名、安装验证和最终验收。

## 使用

1. 首次启动后打开“设置”。
2. 添加直播间号或 URL。
3. 如需登录授权，在设置中填写 B 站凭据；凭据由 Windows 当前用户 DPAPI 加密保护。
4. 保存房间后即可查看状态并开始录制。
5. 在录制库中打开目录、播放文件或执行 Remux。

录制文件、原始媒体和用户数据不会上传到项目服务器。请定期备份重要录制文件。

## 技术架构

```text
BiliRecorder.Shell (WinForms + WebView2)
            |
            | loopback HTTP / WebSocket
            v
     BiliRecorder Gateway (Node.js)
       |              |
       |              +--> BackendHost (.NET 8)
       |                        |
       |                        v
       |               BililiveRecorder CLI/Core
       |
       +--> Media CLI (Remux / integrity check)
```

- 桌面壳负责窗口、托盘和进程生命周期。
- 网关负责回环认证、Origin/CSRF/CSP、房间配置和文件 API。
- 官方 Core 负责 B 站连接与录制。
- 媒体管线默认保留原件并生成新文件。
- 安装器负责安装、升级、回滚、卸载和数据迁移。

详见公开仓库中的 `docs/ARCHITECTURE.md` 和 `docs/SECURITY_ARCHITECTURE.md`。

## 从源码构建

正式构建说明将在源码仓库中提供。发布构建必须锁定：

- 上游标签：`v2.20.0`
- 上游提交：`a27640a33bcc35e09c76111c14e1d3627805e483`
- WebUI 子模块：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data 子模块：`28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- 对应版本的 BiliRecorder 源码提交和 Core 补丁提交。

每个二进制 Release 必须同时提供可重建该二进制的完整对应源代码、构建脚本、锁文件和第三方许可证。

## 版本与测试状态

| 版本 | 状态 | 说明 |
| --- | --- | --- |
| 0.4.2 | 候选版本 | 离线功能与候选包验证完成；24 小时 soak 未最终收口；真实 B 站未验收 |
| 0.4.3 | 开发中 | 另一研发会话持续推进，是否发布以最终验收为准 |

测试结果、已知限制和原始证据应以对应 Release 的说明为准。模拟流、合成媒体和源码分析不能替代真实 B 站验收。

## 已知限制

- 尚未完成真实 B 站账号、Cookie、直播间和真实直播验收。
- 尚未完成最终长期稳定性、断电和真实磁盘耗尽验证。
- 当前主程序、BackendHost 和 FFmpeg 未做 Authenticode 签名。
- 当前候选包不是 EXE/MSI 安装器。
- 自动更新尚未实现。
- 多屏、多 DPI 和部分外围设备兼容性仍需验证。

## 上游与修改说明

本项目不是 BililiveRecorder 官方发行版，也不代表官方立场。

- 上游仓库：https://github.com/BililiveRecorder/BililiveRecorder
- 上游基线：v2.20.0
- 上游版权：Copyright © 2018-2026 Genteure
- 上游许可证：GPL-3.0
- 本地 Core 修改：运行时 Cookie 生命周期修复、磁盘满写入失败清理测试。
- BiliRecorder 自有部分：桌面壳、网关、媒体工具、UI、安装器和文档。

详细修改清单见 `UPSTREAM_AND_MODIFICATIONS.md`。

## 许可证

BiliRecorder 基于 GPL-3.0 授权的 BililiveRecorder 修改构建，整体按 GPL-3.0 分发。完整许可证见 [LICENSE](LICENSE)，第三方声明见 [NOTICE](NOTICE)。

本软件按“现状”提供，不提供任何明示或暗示担保。分发二进制时必须同时满足 GPL-3.0 的对应源代码和通知义务。具体法律问题应咨询专业人士。

## 安全与隐私

请勿在 Issue、日志、截图或 Pull Request 中提交 Cookie、SESSDATA、bili_jct、Access Token、密码或包含个人信息的录制文件。发现安全问题时，请通过仓库安全策略中公布的方式私下联系维护者。

## 致谢

感谢 BililiveRecorder 项目及其贡献者提供稳定、成熟的录制核心。
