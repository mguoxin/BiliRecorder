# PROJECT_OVERVIEW — 项目定位、架构、核心功能、模块关系

交接日期：2026-12-27 · 交出方：Qoder → 接收方：豆包工作

## 1. 项目定位

面向 Windows（Win10/11 x64）的 B 站直播录播桌面软件。技术基线为**官方 BililiveRecorder v2.20.0**，保留其成熟录制核心，只做必要小幅修改；UI 统一为负责人现有 `DouyinLiveRecorder-Desktop` 的视觉规范与交互体验（仅复用视觉规范，未复制其业务代码）。整体按 GPL-3.0 分发，**不是官方发行版**。

设计原则（来自 AGENTS.md）：

- 录制核心与 GUI 解耦，界面崩溃/退出不得中断录制。
- 保持上游版本/分支/补丁/本地变更关系清晰。
- 录制文件与数据保护优先；媒体处理默认保留原件。

## 2. 技术架构（两大代码域）

本项目采用「官方 Core 引擎 + 自研桌面栈」双层结构，二者分别在不同目录与不同 Git 仓库中：

### 2.1 官方 Core 引擎（C#/.NET，只读研究基线 + 项目内最小补丁）

位于 `project/BililiveRecorder`（独立 Git 工作树，分支 `birecorder/stage-2-runtime-cookie`，远程 `upstream` 指向官方仓库）。解决方案 `BililiveRecorder.sln`：

| 工程 | 职责 |
| --- | --- |
| `BililiveRecorder.Core` | 录制引擎：房间/守护、弹幕协议、配置、录制任务（`Recording/StandardRecordTask.cs`、`RawDataRecordTask.cs`、`RecordTaskBase.cs`、`RecordTaskFactory.cs`）。顶层 `Recorder.cs`/`Room.cs`/`RoomFactory.cs`/`RoomStats.cs`。 |
| `BililiveRecorder.Flv` | FLV 解析/处理/写出（`Parser`、`Pipeline`、`Writer`、`Amf`、`Grouping`）。 |
| `BililiveRecorder.ToolBox` | 离线工具（修复/分析）。 |
| `BililiveRecorder.Web` | ASP.NET Core + Kestrel，暴露 REST + GraphQL（HTTP/WebSocket）与内嵌 WebUI。 |
| `BililiveRecorder.Cli` | 跨平台控制台入口；发布目标含 win-x64/osx/linux，设 RID 时默认 self-contained。 |
| `BililiveRecorder.WPF` | 官方 Windows 桌面壳（**注意**：官方 WPF 与 Core 同进程，其正常运行不能作为 GUI 崩溃隔离证据）。 |
| `webui/source`（子模块） | 官方 WebUI：Vue 3 + Vite + TypeScript + naive-ui。 |
| 测试 | `test/BililiveRecorder.Core.UnitTests`、`.../Flv.Tests`、`.../Web.Tests`。 |

**重要更正（供接手 Agent 注意）**：官方 Core **不使用 SQLite/EF 数据库**。房间状态为内存 `RoomStats`，经 `IOStats`/`RecordingStats` 事件暴露；持久化产物是 FLV + XML 弹幕文件，而非数据库。GUI 宣传的「录制库/历史」索引在自研网关侧实现，不是 Core 数据库。

配置：`BililiveRecorder.Core/Config/` 含版本化子目录 `V1/`、`V2/`、`V3/` 及 `ConfigParser.cs`/`ConfigMapper.cs`/`ConfigBase.cs`。

### 2.2 自研桌面栈（Node.js + Vue + C# 壳 + 安装器）

位于根仓库 `project/birecorder-*`：

| 模块 | 技术 | 职责 |
| --- | --- | --- |
| `birecorder-shell` | C# / WinForms + WebView2 | 桌面壳：`MainForm.cs`、`Program.cs`、`SingleInstance.cs`、`app.manifest`、`SelfTestRunner.cs`。承载 UI、拉起网关、单实例、崩溃监督、关机管道 `ShutdownPipeClient.cs`。 |
| `birecorder-gateway` | Node.js | 后端网关：`gateway.js`、`BackendHost`、`src/`。桥接 UI 与官方 CLI/Core；文件索引、凭据脱敏、WebSocket、实例锁、进程恢复、日志脱敏。 |
| `birecorder-ui` | Vue 3 + Vite + TS | 品牌深色 UI（`src/`、`tests/`、构建产物 `dist-gateway/`）。统一深色品牌主题、房间管理、录制库、设置、房间弹窗。 |
| `birecorder-media` | Node.js（`media-cli.mjs`、`runtime/`） | 媒体修复/无损 Remux 工具，FFmpeg 驱动，保留原件。 |
| `birecorder-setup` | C# / WinForms | 中文图形化 EXE 安装器（`SetupForm.cs`、`InstallerService.cs`、`SilentInstaller.cs`、`build.mjs`）：目录选择、WebView2 检查/安装、快捷方式、升级、立即启动。 |
| `birecorder-brand` | 脚本/资源 | 品牌 SVG/PNG/ICO 图标（`build-icons.mjs`）。 |

## 3. 录制 / 封装 / 历史 / 数据库链路（实际链路）

1. **录制**：`birecorder-shell` 启动 → `birecorder-gateway`（Node）拉起官方 Core/CLI 后端 → Core 连接 B 站房间、拉弹幕与流 → 写出 FLV（`BililiveRecorder.Flv`）+ XML 弹幕（`Core/Danmaku/BasicDanmakuWriter.cs`）。
2. **分段/封装**：Core 按配置分段（`CuttingMode`）；输出目录由录播姬配置决定（**受保护，不得擅改**）。
3. **媒体修复/Remux**：`birecorder-media` 调 FFmpeg 做无损 Remux 与完整性检查，失败保留原件、生成新文件。
4. **历史/录制库**：由 `birecorder-gateway` 的**文件索引**能力扫描输出目录构建（非数据库），UI 展示并支持打开目录、默认播放器播放（实测拉起 Screenbox）。
5. **凭据**：Windows DPAPI 保护；0.5.1 补丁把运行时 Cookie 移出配置文件与日志（仅从 `BREC_COOKIE` 环境变量读取）。

## 4. 安装程序与运行时依赖

- 交付形态：中文 GUI EXE 安装器（推荐）+ 便携 ZIP + TAR；ZIP 的 `install.ps1` 作高级备用。
- 运行时：**WebView2 Runtime**（安装器检测缺失则下载官方 bootstrapper 静默安装）、**.NET**（Core/CLI/壳，self-contained 部分内置）、**Node.js**（网关/媒体）、**FFmpeg**（Remux，实际 `ffmpeg.exe` 见交付清单）、**Screenbox**（默认播放器示例，依赖 Windows 文件关联）。
- 安装/升级/回滚/卸载/数据备份恢复在隔离目录实测通过（见 BUILD_AND_TEST.md），全新虚拟机/裸机未实测。

## 5. 测试、构建与发布目录（根仓库）

- `docs/`：需求、架构、决策（`DECISIONS.md`）、安全、用户、构建、路线图等权威文档。
- `tests/`：测试源码；`runs/`、`results/`、`integration-runs/` 为运行产物。
- `release/0.5.0/`、`release/0.5.1/`：发布准备材料、Release Notes、截图、校验清单。
- `final-delivery/`：0.5.1 最终安装包、便携包、源码/许可证包、文档、截图、`history/` 历史候选。
- `artifacts/`：历史候选包与本地自测安装产物（被 gitignore，仅磁盘）。
- `research/stage-1..10/`：各阶段报告、原始日志、失败证据（stage-9/release-audit 为 0.5.1 包审计原始证据）。
- `experiments/`、`project/BililiveRecorder-{lifecycle,reliability,npm-worktree}`：实验与独立工作树（各自不同分支）。

## 6. 版本基线（分别记录，不得混用）

| 基线类型 | 值 |
| --- | --- |
| 实现基线（官方） | BililiveRecorder `v2.20.0`，commit `a27640a33bcc35e09c76111c14e1d3627805e483` |
| Core 补丁 HEAD | `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` |
| WebUI 子模块 | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` |
| test-data 子模块 | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` |
| 根仓库交付 HEAD | `572072d0e47d5d710cbec6f543e650e80a1bb2eb`（`stage-2` 分支） |
| 发布标签对象/提交 | tag 对象 `55477fdf...`，指向提交 `9204cfb0d9af5f15eeef019f9dd646ee159cc360`（报告声明） |
| 公开仓库 | `https://github.com/mguoxin/BiliRecorder`（本地根仓库无 remote，发布由外部执行，本次交接未联网复验） |
