# DEVELOPMENT_STATUS — 已完成工作、版本状态、未完成事项、已知缺陷、技术债务

交接日期：2026-12-27 · Qoder → 豆包工作

## 1. 已完成工作（截至交接）

阶段推进（AGENTS.md 修订记录 v0.1–v0.16）：

- 阶段 0A/1：确立官方 BililiveRecorder v2.20.0 为唯一技术基线；冻结实现基线（commit `a27640a`、子模块 webui `08fd0be` / test-data `28aa6c6`）。
- 阶段 2：录制核心与 GUI 解耦架构落地；Core 本地补丁（运行时 Cookie 保护 `3a81809`、FLV 磁盘失败测试 `7b9b359`）。
- 0.3.x → 0.4.4：网关/桌面壳/UI/媒体修复链路，房间跨重启持久化、安全媒体播放、崩溃监督、活跃录制保护等逐步交付（各版本历史候选见 `project/birecorder-installer/dist/`）。
- 0.5.0：统一深色品牌主题、专属 Windows 图标、品牌安装包。
- 0.5.1：修复网关重启回调访问 WebView2 竞态、生产包移除 PDB/MockGateway、补齐第三方声明与 FFmpeg 精确源码、中文 GUI 安装器、默认播放器拉起 Screenbox；制作最终交付包并完成离线全量测试（合成流层面）。
- 2026-12-01：经负责人授权，将 0.5.1 干净导入公开仓库 `mguoxin/BiliRecorder`，打标签 `v0.5.1` 并上传 7 个发布资产（报告声明，本次交接未联网复验）。

## 2. 当前版本状态

| 版本 | 状态 | 权威交付 | 验证层级 |
| --- | --- | --- | --- |
| **0.5.1** | 已制作最终交付包、已离线全量测试、报告声明已公开发布 | `final-delivery/BiliRecorder-Setup-0.5.1.exe`（`d62137cf…`）+ ZIP/TAR/source/licenses | 本地包哈希**本次已核验**；GitHub 侧**报告声明**；真实 B 站**未验证** |
| 0.5.0 | 历史稳定候选，保留原件 | `project/birecorder-installer/dist/BiliRecorder-0.5.0-win-x64.zip`（`223,734,889` 字节） | 磁盘存在，未重算哈希 |
| 0.4.x | 中间候选 | `dist/` 下历史包 | 历史，勿作交付 |

**结论**：0.5.1 是「构建/离线/合成流层面已交付」的版本；**不是**「真实录制 + 长期稳定性 + 法律 + 签名已验收」的版本。本次交接不代表最终验收。

## 3. 尚未完成事项（交付后待办）

1. 真实 B 站账号/Cookie/直播间录制验收（`WAITING_FOR_USER_AUTHORIZATION`）。
2. 长期稳定性：24h+/数天 soak、分段轮转长期观察。
3. 真实硬件：多屏、多 DPI。
4. 真实故障：真实磁盘耗尽、断电。
5. Authenticode 签名（主程序、BackendHost、FFmpeg、EXE 安装器）。
6. 无 WebView2 的干净系统自动安装实测；全新 VM/裸机双击安装实测。
7. 从源码包在干净机器逐字节重建并核对二进制。
8. 自动更新机制（未实现）。
9. 完整 npm 通知文本的公开发布审查（PARTIAL）。
10. GPL 组合作品 / LGPL 重链接 / Windows Installation Information 的法律确认（未获意见）。

## 4. 已知缺陷 / 风险

- 升级失败现场可能保留 `.installing-*` 临时目录（旧版与数据不受影响，可在确认无安装进程后手动清理）。
- 源码包内构建时文档保留了 `ffmpeg.exe` SHA-256 的字符笔误（62 位）；正确值 `13b9730a…be93`；许可证材料包文本已修正，源码包保持原快照未改写。
- 默认播放器依赖 Windows 文件关联；仅实测拉起 Screenbox，其他播放器/文件关联组合未逐一验证。
- 官方 WPF 与 Core 同进程：WPF 正常 ≠ GUI 崩溃隔离证据（崩溃隔离依赖自研 shell/网关解耦设计，仍缺真实 B 站长跑验证）。

## 5. 技术债务

- **双代码域、双 Git 仓库**：官方 Core 工作树与自研 `birecorder-*` 并存，同步上游时须逐补丁审查、禁止无脑 `ours/theirs`。Core 当前仅 2 个本地提交，保持最小补丁原则，升级上游 v2.21+ 时需重估。
- **交付物脱离版本控制**：最终 zip/exe/tar、`project/BililiveRecorder` 工作树、`artifacts/`、`final-delivery/history/` 均被 gitignore，仅磁盘存在，易因清理/迁移丢失。
- **根仓库工作区未收尾**：32 改 + 474 未跟踪未提交，交付基线与磁盘状态存在偏移（见 GIT_HANDOVER.md）。
- **实验分支遗留**：`BililiveRecorder-lifecycle` 有未提交的 `HttpApiClient.cs` 修改；`npm-worktree`、`reliability` 为实验工作树，需清理或归档决策。
- **合规未闭环**：法律确认、npm 通知、签名是公开发布后的实质遗留。

## 6. 权限与停止状态（本 Agent）

- Qoder 已停止新功能开发、自主代码/架构/配置修改、版本创建、GitHub 发布/推送/打标签。
- 本次仅执行只读盘点 + 生成 `HANDOVER/` 文档；未删除/移动/覆盖项目文件，未重装依赖，未重启服务。
- 后续研发/维护/测试/构建/版本/GitHub 发布权限归豆包工作。
