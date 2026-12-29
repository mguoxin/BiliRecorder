# BiliRecorder 0.5.1 正式公开发布报告

日期：2026-12-01
发布状态：**已公开发布**
真实 B 站验收：`WAITING_FOR_USER_AUTHORIZATION`

## 1. 发布位置

| 项目 | 值 |
| --- | --- |
| 公开仓库 | https://github.com/mguoxin/BiliRecorder |
| Release | https://github.com/mguoxin/BiliRecorder/releases/tag/v0.5.1 |
| 标签 | `v0.5.1` |
| 标签对象 | `55477fdf8a981967e8e292b2f8c52560dcf7ce5b` |
| 标签提交 | `9204cfb0d9af5f15eeef019f9dd646ee159cc360` |
| Release 标题 | `BiliRecorder 0.5.1` |
| 发布类型 | 正式稳定版；`draft=false`、`prerelease=false` |
| 仓库可见性 | `private=false`、`visibility=public` |
| 未登录访问 | 仓库页 200、Release 页 200、API 返回公开 |

发布标签最初指向初始化提交 `63b5150`，随后前移到发布材料提交 `8deb114`；为修正许可证材料包哈希和披露源码包文档笔误，最终前移到 `9204cfb`。调整发生在最终发布核验前，未涉及任何用户数据或录制品。

## 2. 已上传资产

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `BiliRecorder-Setup-0.5.1.exe` | 386,959,257 | `d62137cf12fdb2a1477d6ee6c6e0f526323d0857d3708d84400f91fa8c9cea9c` |
| `BiliRecorder-0.5.1-win-x64.zip` | 224,827,851 | `355c4ef4a8fc07f4fa13579cffc5e24b988cb137d2093f4c4ffcceed4c004804` |
| `BiliRecorder-0.5.1-win-x64.tar` | 553,328,640 | `3880312963cf0ab72fe8d5ea7429108a61a68809c84357187796bb49b69e5f06` |
| `BiliRecorder-0.5.1-source-setup.zip` | 21,661,875 | `48351591469414c5f5aa10e51545fda0a819e783b9898c23e8a84a9ac104089d` |
| `FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz` | 17,357,668 | `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68` |
| `BiliRecorder-0.5.1-licenses.zip` | 17,673,486 | `a12a38b0e5974e09da6e5959ef8a4447c5a8872679e9df556e2d9e200eea60c7` |
| `SHA256SUMS.txt` | 609 | `41f60e718d761de962421131f257aad79c98268d94ec3dd4fd039a098a07d53b` |

GitHub Release API 返回的 7 个资产均为 `uploaded`，每个资产的 `digest` 与上表本地 SHA-256 逐项一致。

## 3. 源码、许可证与对应材料

| 材料 | 内容 |
| --- | --- |
| 源码包 | 根提交 `572072d0e47d5d710cbec6f543e650e80a1bb2eb`；Core `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`；WebUI `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`；test-data `28aa6c68ae6abf3242e42db703ef1676ecbb22fd`；1,571 个文件 |
| 源码包隐私扫描 | 凭据 0、开发者本机路径 0 |
| FFmpeg 源码 | 精确提交 `d59078794d80f5256d5def27e10bb5400a13195c`；源码归档、BtbN 构建脚本、配置证据和重链接说明随附 |
| FFmpeg 二进制 | 实际 `ffmpeg.exe` SHA-256 `13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93` |
| 许可证材料包 | 357 个条目；GPL-3.0、NOTICE、第三方声明、依赖清单、NuGet/npm 文本、FFmpeg 材料和重链接脚本 |
| npm 审计 | 555 个第三方包记录；0 个未知许可证；0 个许可元数据冲突；40/40 运行时分发包具备专门许可/通知文本 |
| 原未知 NuGet 包 | `HierarchicalPropertyDefault/0.1.4-beta-g75fdf624b1` 与 `StructLinq/0.28.1` 均确认 MIT，官方许可证已归档 |
| 公开仓库 | 干净导入，不包含研发提交历史、构建产物、用户录制、日志或开发者本机路径 |

本项目整体按 GPL-3.0 分发，不是 BililiveRecorder 官方发行版，也不代表官方立场。

### 已发现的文档笔误

源码包内构建时文档保留了 `ffmpeg.exe` SHA-256 的字符笔误（62 位而非 64 位）。正确值是 `13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`。

- 许可证材料包中的对应文本已修正并重新上传。
- Release 正文已披露该笔误。
- 源码包本身未改写，以保持其构建时快照和审计哈希不变；以实际二进制和发布资产 `SHA256SUMS.txt` 为准。

## 4. 已发布的 Release 正文

以下内容与 GitHub Release 页面正文一致：

```markdown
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
```

## 5. 发布前检查与证据

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| UI 类型检查、lint、构建 | PASS | `vue-tsc`/`tsc` 0 错误，ESLint 0 错误 |
| UI 浏览器回归 | PASS，13/13 | 页面、主题、房间、移动端、可访问名称和 console |
| UI 真实网关模式 | PASS，6/6 | 合成官方 API 契约，不访问真实 B 站 |
| 网关功能与安全 | PASS，36/36 | 回环安全、API、进程恢复、日志脱敏 |
| 安装后桌面壳自测 | PASS，37/37 | 真实网关 + 官方 CLI，`realBilibiliVerified=false` |
| 最终 EXE GUI 安装 | PASS | 隔离目录、中文向导、快捷方式、卸载和数据保留 |
| 默认播放器 | PASS | 实际新启动 Screenbox；其他文件关联组合未逐一验证 |
| 房间 CRUD 与录制库 | PASS，8/8 | 创建、重复拒绝、编辑、状态、录制、库索引、删除 |
| 60 秒合成录制与完整解码 | PASS | 文件持续增长，停止后可完整解码 |
| Remux 与源文件保护 | PASS | 输出可解码，源文件前后 SHA-256 一致 |
| 故障恢复 | PASS，6/6 | Core/网关/壳崩溃、房间恢复、中文长路径、写失败恢复 |
| 0.5.0→0.5.1 安装生命周期 | PASS，23/23 | 升级、回滚、卸载、备份恢复、数据保留 |
| 中文/空格路径安装 | PASS | 安装、启动、快捷方式、卸载 |
| ZIP 结构与内部哈希 | PASS | 1,474 个文件；1,472 项内部 SHA-256 全部匹配 |
| EXE 内嵌包一致性 | PASS | 内嵌 payload 与交付 ZIP 完全一致 |
| 最终运行时一致性 | PASS | Shell、网关、BackendHost、Core、UI、Node、.NET、FFmpeg 与上一轮逐字节一致 |
| 源码包结构 | PASS | 1,571 个文件；根仓库/Core/子模块提交精确 |
| 源码包隐私扫描 | PASS | 凭据 0、本机路径 0 |
| 根仓库历史凭据扫描 | PASS_WITH_PRIVACY_FINDINGS | 凭据 0；公开仓库使用干净导入 |
| 上游历史凭据与本机路径 | PASS | 凭据 0、本机路径 0 |
| 许可证材料包 | PASS | 357 个条目；修正 FFmpeg 哈希文本后重新审计 |
| 公开发布资产 | PASS | 7 个资产全部 `uploaded`；API `digest` 与本地 SHA-256 一致 |
| 公开访问 | PASS | 未登录仓库页 200、Release 页 200、API `private=false` |

发布核验证据：`artifacts/github-release/public-release-verification.json`、`artifacts/github-release/upload-20261201.log`、`artifacts/github-release/release-api.json` 和 `repo-api.json`。

## 6. 已知限制

- 真实 B 站账号、Cookie、直播间和真实直播录制：`WAITING_FOR_USER_AUTHORIZATION`，未执行。
- 24 小时、数天和长期稳定性：未完成，不作为本次发布前置条件。
- 多屏、多 DPI：未完成真实硬件验收。
- 真实磁盘耗尽、断电：未完成。
- Authenticode 签名：EXE 安装器和应用主程序均未签名。
- 无 WebView2 的干净系统自动下载/安装：未实测。
- 全新 Windows 虚拟机/裸机安装：未实测；当前为隔离目录和本机验证。
- 自动更新：尚未实现。
- 干净机器从源码包逐字节重建：未声明完成。
- 完整 npm 通知文本公开发布审查：部分完成。
- GPL 组合作品、LGPL 重链接和 Windows Installation Information：未获得专业法律确认。
- 源码包内构建时文档的 FFmpeg 哈希笔误：已在 Release 正文和许可证材料包中修正/披露，源码包保持原快照。

## 7. 七个明确回答

### 1. 实际修复了什么？

修复了默认播放器启动失败；补齐了第三方声明、NuGet/npm 清单、两个 MIT 许可证、FFmpeg 重链接材料和精确源码；修正了源码包隐私与范围问题；修正了许可证材料包中的 FFmpeg 哈希文本；重建并审计了 EXE、ZIP、TAR、源码包和许可证材料包；创建了公开仓库、标签和正式 Release 并上传全部资产。

### 2. 哪些许可问题现在有官方证据？

上游 GPL 文本与版权、Core 修改记录、两个原未知 NuGet 包的 MIT 许可证、Node.js、WebView2、.NET、FFmpeg 的许可文本和依赖清单均有官方或包内证据。精确 Core 源码、FFmpeg 精确源码和重链接材料已随发布提供。

### 3. 哪些法律问题仍需人工确认？

FFmpeg 精确 Corresponding Source 的交付方式、完整 npm 通知义务、GPL 组合作品/LGPL 重链接/Windows Installation Information，以及公开源码交付是否满足 GPLv3 第 6 节，仍需法律或合规专业人员确认。本次发布由项目负责人授权，不代表这些问题已经获得法律结论。

### 4. 播放器是否真的可用？

是。最终安装包的 BackendHost 调用返回 `played=true`，并实际新启动 Screenbox 进程；测试后已关闭该测试进程。其他默认播放器和文件关联组合未逐一验证。

### 5. 无 WebView2 环境是否真的测试过？

没有。当前机器已安装 WebView2；仅完成检测、缺失提示、官方 bootstrapper 下载/静默安装和安装后启动逻辑的代码检查，未在无 WebView2 的干净系统上实测。

### 6. 最终安装包和源码包在哪里，哈希是什么？

见第 2 节。安装器为 `BiliRecorder-Setup-0.5.1.exe`，SHA-256 `d62137cf12fdb2a1477d6ee6c6e0f526323d0857d3708d84400f91fa8c9cea9c`；源码包为 `BiliRecorder-0.5.1-source-setup.zip`，SHA-256 `48351591469414c5f5aa10e51545fda0a819e783b9898c23e8a84a9ac104089d`。

### 7. 公开发布条件是否满足？

**已公开发布。** 仓库、标签、Release 和 7 个资产均已上线并通过未登录访问和哈希核验。但真实 B 站录制仍等待授权；长期稳定性、多屏多 DPI、真实磁盘耗尽、断电、Authenticode、无 WebView2 环境、干净机器重建和专业法律确认仍未完成。公开发布不代表这些限制已经消失。

## 8. 复核结论

- 本地交付物与 GitHub 上传资产逐项哈希一致。
- 公开仓库和 Release 在未登录状态下可访问。
- 许可证材料包在修正 FFmpeg 哈希文本后重新生成，357 个条目中仅 4 个文档变化，其余条目 CRC 和大小不变。
- 未修改任何用户录制文件、原始媒体或其他独立项目。
- 未公开任何真实账号、Cookie、令牌或凭据。