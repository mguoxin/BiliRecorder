# BiliRecorder 0.5.1 Release Notes

发布日期：2026-11-30
公开发布：2026-12-01
状态：已通过 GitHub 正式公开发布
仓库：https://github.com/mguoxin/BiliRecorder
Release：https://github.com/mguoxin/BiliRecorder/releases/tag/v0.5.1
标签：`v0.5.1`

## 修复与改进

- 新增独立中文图形化安装器 `BiliRecorder-Setup-0.5.1.exe`，支持双击安装、目录选择、WebView2 自动检查/安装、快捷方式和立即启动。
- 修复 Windows 默认播放器启动失败；BackendHost 通过 Windows 默认关联实际拉起 Screenbox，失败时提示使用“打开目录”手动选择播放器。
- 网关重启重连统一封送到 WinForms UI 线程，消除 WebView2 跨线程竞态。
- 生产包移除 Core PDB 和 MockGateway 测试文件。
- 设置页增加上游版权、GPL-3.0、无担保和 FFmpeg 许可声明。
- 版本号、UI、网关和安装包统一为 0.5.1。

## 合规材料

- 补齐 Node.js、WebView2、.NET、FFmpeg、GPL 许可证和 npm/NuGet 依赖清单。
- `HierarchicalPropertyDefault/0.1.4-beta-g75fdf624b1` 与 `StructLinq/0.28.1` 已由官方仓库确认均为 MIT，许可证文本已归档。
- 新增加第三方声明、合规状态、第三方依赖和 FFmpeg 源码/重链接说明。
- FFmpeg 重链接脚本已通过备份、替换、Remux 和解码 smoke；精确上游提交已确认为 `d59078794d80f5256d5def27e10bb5400a13195c`，源码归档和 BtbN 构建脚本已包含。
- 自研 npm 包许可元数据统一为 GPL-3.0。
- npm 全量审计覆盖 555 个第三方包记录：0 个未知许可证、0 个许可元数据冲突、40/40 运行时分发包具备专门许可/通知文本；467 份文本已归档。

## 验证

- 中文/空格路径安装、升级失败回滚、房间 CRUD、录制库索引、Remux 和短时故障恢复通过。
- EXE 无参数启动、中文向导、完整 GUI 安装、快捷方式、升级、卸载和数据保留通过。
- UI 13/13；UI 网关 6/6；网关 36/36；安装后壳 37/37。
- 0.5.0→0.5.1 安装、升级、回滚、卸载、备份恢复通过。
- 60 秒合成录制、文件完整解码和 Remux 通过。
- Core/网关/壳崩溃、房间配置恢复、中文长路径和写失败恢复 6/6。
- 最终包 1474 个文件、1472 项内部 SHA-256 全部匹配。
- 根仓库和上游历史凭据规则命中 0；源码快照未发现凭据或开发者本机路径。

## 未验证与发布限制

- 真实 B 站账号、Cookie、直播间和真实直播：`WAITING_FOR_USER_AUTHORIZATION`。
- 长期稳定性、多屏多 DPI、真实磁盘耗尽、断电、Authenticode 签名。
- 无 WebView2 的干净系统自动下载/安装：未实测。
- 干净机器从源码包重建，以及 GPL/LGPL/Installation Information 专业法律确认。
- 源码包内的构建时文档保留了 `ffmpeg.exe` SHA-256 的字符笔误；正确值为 `13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`。许可证材料包中的对应文本已修正。
- 本次公开发布由项目负责人授权；发布完成不代表上述法律问题已经获得专业结论。

## 上游

- BililiveRecorder v2.20.0 / `a27640a33bcc35e09c76111c14e1d3627805e483`
- Core 补丁 HEAD `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`
- GPL-3.0；不是官方发行版。
