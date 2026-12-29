# BiliRecorder 0.5.1 可重复构建说明

本文件记录 BiliRecorder 0.5.1 的源码输入、工具链、构建命令和已知的非确定性因素。它不声称在未执行的环境中已完成逐字节复现。

## 精确源码输入

| 输入 | 固定值 |
| --- | --- |
| BiliRecorder 源码快照根提交 | `572072d0e47d5d710cbec6f543e650e80a1bb2eb` |
| BililiveRecorder 基线 | `v2.20.0` / `a27640a33bcc35e09c76111c14e1d3627805e483` |
| Core 补丁 HEAD | `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` |
| WebUI 子模块 | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` |
| test-data 子模块 | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` |

源码包内的 `SOURCE_MANIFEST.json` 记录每个文件的 SHA-256 和大小。

## 工具链

| 工具 | 版本 |
| --- | --- |
| Windows | 10 / 11 x64 |
| .NET SDK | 8.0.100 |
| Node.js | 24.22.3 |
| WebView2 SDK | 1.0.4370.26 |
| FFmpeg | `n9.0.2-61-gd59078794d-20261121`，`ffmpeg.exe` SHA-256 `13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93` |

FFmpeg 精确源码已确认为 `d59078794d80f5256d5def27e10bb5400a13195c`，对应源码归档、BtbN 构建脚本、配置证据和重链接说明已包含。完整从源码重建不再受该外部输入阻断，但逐字节复现仍未声明。

## 构建步骤

完整命令见 `docs/BUILD.md`。主要顺序为：

1. 校验 `SOURCE_MANIFEST.json`。
2. 使用 Node.js 24.22.3 生成品牌图标。
3. 在 `project/birecorder-ui` 执行 `npm ci`、类型检查、lint 和 `build:gateway`。
4. 构建 BackendHost 和官方 CLI/Core。
5. 发布自包含 Windows 桌面壳。
6. 使用 `project/birecorder-installer/build-package.mjs` 生成 ZIP/TAR。
7. 使用 `project/birecorder-setup/build.mjs` 生成内嵌 ZIP 的 EXE 安装器。
8. 执行包审计、内嵌包一致性审计和源码/隐私扫描。

## 比较方法

ZIP、TAR 和 EXE 包含构建时间、PE 时间戳、归档顺序和压缩元数据，因此不承诺逐字节一致。应优先比较：

- Shell、BackendHost、Core、UI、Node、.NET、FFmpeg 等组件 SHA-256；
- `manifest.json` 的版本、上游提交和工具版本；
- `sha256.json` 的全部内部条目；
- 安装、启动、录制、Remux 和文件保护回归结果。

## 当前状态

- 本地正式交付包已通过包结构、内部哈希、EXE 内嵌包一致性和安装回归。
- 本轮发布准备未重复运行时代码未变的完整安装测试。
- 干净机器逐字节重建未声明为已完成。
- FFmpeg 精确 Corresponding Source 和构建脚本已包含；干净机器逐字节重建未声明为已完成。
