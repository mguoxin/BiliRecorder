# 官方 BililiveRecorder 架构、功能与缺陷调研

- 报告版本：v0.1
- 日期：2026-11-28
- 阶段：0A（只读调研）
- 上游仓库：`BililiveRecorder/BililiveRecorder`
- 固定调研基线：`7c223ae0ca32fe96201d18b6558ad066f8082844`
- 基线提交时间：2026-11-24T12:24:19Z
- 基线提交说明：`feat: expose wbiSign to userscript`
- WebUI 子模块基线：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`

## 1. 结论标记与限制

- **[已验证事实]**：由固定 commit 的源码、配置、GitHub API 或一手许可证资料直接支持。
- **[合理推测]**：基于证据的工程判断，尚未实测。
- **[待验证事项]**：需要构建、运行、真实流、设备或负责人决策。

本次未克隆源码、未安装依赖、未构建、未运行录制、未访问真实直播间。源码存在不等于运行稳定；issue/PR 描述不等于已复现缺陷。

## 2. 调研方法与基线

- 使用 `git ls-remote` 确认默认分支 HEAD。
- 使用 GitHub REST API 获取仓库元数据、提交、树、发布标签、issue/PR 和文件内容。
- 使用固定 commit 的 raw/API 文件读取关键入口，不以移动分支的最新内容替代基线。
- 对 WPF、CLI、Web、Core 配置和弹幕 TCP 的关键结论进行了直接复核。
- 网络读取曾出现 TLS/连接中断和 `gh` 命令缺失；改用 GitHub API/raw/WebFetch 完成核实，未安装替代工具。

## 3. 官方模块架构

| 模块 | 职责 | 关键依赖/边界 | 证据 |
| --- | --- | --- | --- |
| Core | B站 API/WBI、房间轮询、录制任务、弹幕、配置、模板、脚本、Webhook、统计和事件 | 引用 Flv；提供 `IRecorder`、`IRoom`、任务工厂与事件 | `Core/Recorder.cs`、`Room.cs`、`Recording/*`、`Config/V3/*` |
| Flv | FLV/AMF 解析、分组、写入、时间戳/重复数据/填充数据处理 | 被 Core 与 ToolBox 使用 | `Flv/Parser/*`、`Pipeline/*`、`Writer/*` |
| ToolBox | 分析、修复、导出、弹幕合并等离线处理 | 引用 Flv | `ToolBox/Tool/*` |
| WPF | Windows 桌面界面、房间卡片、设置、日志、工具箱和托盘 | 直接引用 Core/Flv/ToolBox；同进程持有 Recorder | `WPF/Pages/RootPage.xaml.cs:262-306`、`Models/RootModel.cs:31-38` |
| Web | ASP.NET REST/GraphQL/WebSocket、日志/文件/配置 API、嵌入 UI | 真实 Recorder 由 CLI 注入；独立 Web 未注入时使用 FakeRecorder | `Web/Startup.cs:53-55`、`Api/*`、`Graphql/*` |
| Cli | `run`、`portable`、`configure`、`tool`；可启动 Web 宿主 | 同进程注册 Recorder/Core/ToolBox/Web | `Cli/Program.cs:62-106,247-369` |
| webui | Vue 3/Vite/TypeScript 前端，Naive UI 等组件 | 独立 Git 子模块；构建后嵌入 Web 程序集 | `.gitmodules`、子模块 `package.json` |

### 3.1 进程关系

**[已验证事实]** WPF 在 `RootPage` 中通过 DI 取得真实 `IRecorder`，`RootModel.Dispose()` 释放 Recorder。因此官方 WPF 的界面与录制核心处于同一进程。

**[已验证事实]** CLI 的 `run`/`portable` 注册真实 Recorder，并可在同进程启动 Web；Web 的 REST/GraphQL 接口围绕该 Recorder 工作。

**[已验证事实]** WebUI 是独立子模块，固定 commit 的 `package.json` 显示 `vue`、`vite`、`vue-tsc`、`naive-ui`、`vue-router`、`mpegts.js` 和 Artplayer 等依赖。

**[合理推测]** 官方 WPF 的未处理界面异常可能终止同进程录制，因此不适合作为本项目“GUI 故障不影响录制”的默认实现。

## 4. WPF 与 WebUI 的职责

| 维度 | WPF | WebUI/Web |
| --- | --- | --- |
| 主要用户 | Windows 桌面用户 | 浏览器或可嵌入 Web 的桌面壳 |
| Core 生命周期 | 与 WPF 同进程 | 真实运行由 CLI 宿主提供；独立 Web 可为模拟 |
| 配置/控制 | 直接调用 Core | REST/GraphQL 命令与查询 |
| 状态更新 | WPF 绑定/事件 | REST 查询、GraphQL 订阅/WebSocket |
| 文件/日志 | WPF 页面与工具 | Web API、文件浏览器和播放器 |
| GUI 故障隔离 | 同进程风险较高 | 独立 CLI 时天然有进程边界 |
| 上游同步 | XAML/WPF 改动易与上游冲突 | UI 资源可独立，但 API 变化仍需契约测试 |

## 5. 官方功能保留清单

以下为**[已验证事实—源码/配置可见]**，不是运行验收结论：

1. 房间添加、删除、自动录制、手动开始/停止/分段和刷新。
2. 开播监测、断流重连、看门狗、标准 FLV 与原始数据模式。
3. 画质选择、按时间/体积/标题分段、文件名模板。
4. FLV 修复、元数据、封面、录制/IO 统计和关键事件。
5. XML/原始弹幕、SuperChat、礼物和上船记录。
6. Webhook V1/V2、用户脚本、WBI 签名相关能力。
7. REST、GraphQL、WebSocket、日志、文件浏览和播放器。
8. ToolBox 的分析、修复、XML/ZIP 导出和弹幕合并。
9. 官方 WPF 与 WebUI 已提供的设置、通知、托盘和工具入口。

**保留原则**：自定义 UI 未覆盖的功能不得删除，应保留官方入口、隐藏但可用，或经负责人批准延期。

## 6. 配置可实现、无需修改源码的项目

**[已验证事实]** V3 配置包括：

- `AutoRecord`、`RecordMode`、`RecordingQuality`；
- `CuttingMode`、`CuttingNumber`、`CuttingByTitle`；
- `RecordDanmaku`、`RecordDanmakuRaw`、`RecordDanmakuSuperChat`、`RecordDanmakuGift`、`RecordDanmakuGuard`；
- `SaveStreamCover`、`FileNameRecordTemplate`、`FlvWriteMetadata`；
- `FlvProcessorSplitOnScriptTag`、`FlvProcessorDisableSplitOnH264AnnexB`；
- `WebHookUrls`、`WebHookUrlsV2`、`UserScript`；
- 网络传输、弹幕传输、监听、认证、HTTPS、文件浏览和日志级别等运行参数。

**[合理推测]** 大多数房间策略、画质、分段、弹幕、命名和通知需求应通过配置满足，避免 Core 补丁。

**[待验证事项]** 配置继承、运行时修改、迁移和非法值处理必须在目标版本测试。

## 7. 缺陷与优化建议清单

| 项目 | 证据等级 | 当前结论 | 建议 |
| --- | --- | --- | --- |
| 卡住直播间导致内存增长 #760 | 上游 issue 报告 | 仍开放；维护者推测与关键帧/缓存有关，未证实 | 先复现并测量缓存/背压，再决定 Core 补丁 |
| 下播后持续录制、CPU 100% #803 | 上游 issue 报告 | 仍开放；根因未确认 | 记录线程/定时器/房间状态，不凭标题改代码 |
| 同文件内容跳变 #809 | 上游 issue 报告 | 仍开放；有时间戳跳跃日志，根因未确认 | 保存样本和事件时间线，验证时间戳处理 |
| 弹幕 TCP 失败路径资源释放 | 源码证据 + PR812 描述 | `DanmakuTransportTcp` 在 DNS 无匹配、全部连接失败等路径抛出前未见 `TcpClient.Dispose()`；存在 socket/句柄泄漏风险 | 高优先级评估；增加失败重试、句柄/内存测试和最小补丁 |
| HLS-only/fMP4/TS 来源 | PR812 描述 + 源码选路待复核 | PR812 称部分房间只提供 HLS，基线标准选路主要接受 FLV | 中高优先级；审查 PR812 并用真实样本验证，不自动合入 |
| 日志无限增长 | PR812 描述 | PR812 称长期运行日志无界，提出可配置保留 | 高优先级评估日志轮转与磁盘保护 |
| WPF 同进程核心 | 源码事实 | GUI 与 Recorder 同进程，界面崩溃可能影响录制 | 本项目采用独立 CLI/UI 边界，不改 WPF 核心 |
| API/CORS/文件接口安全 | 待验证 | 可选认证、跨域和文件访问边界需实测 | 公网或非本机访问前完成安全审查 |
| 官方 CI/构建可重复性 | 上游 CI 事实 | 基线 CI 显示测试、WebUI、WPF 和 CLI 发布检查 | 阶段 0B 在目标 Windows 复跑并记录工具链 |

### 7.1 开放 PR 状态

- **[已验证事实]** PR812 开放、未合入，标题为 HLS 回退、弹幕连接泄漏和日志保留修复。
- **[已验证事实]** PR806（WPF 修复/新功能）和 PR807（Avalonia 桌面端）开放、未合入。
- **[待验证事项]** 上述 PR 的完整 diff、测试充分性、与基线的兼容性和维护者合并意图。

## 8. 最小修改边界

**[合理推测]** 推荐优先保持 Core/Flv/ToolBox 零修改：

- 使用官方 CLI 运行录制服务；
- 使用现有 REST/GraphQL 接口；
- 将自定义 UI 作为独立资源/项目；
- 通过配置满足房间策略和格式需求。

需要修改源码的情况仅限于：现有 API 无法表达必要功能、经证实的核心缺陷修复、媒体协议支持缺失。任何核心补丁都必须有复现证据、最小 diff、官方测试、项目回归和回退方案。

## 9. 待验证事项

1. 固定基线在目标 Windows 的完整构建与官方测试。
2. CLI/Core/Web 的启动、停止、异常和资源表现。
3. 真实 FLV/HLS 样本、断流、下播、磁盘不足和文件收尾。
4. 弹幕 TCP 失败后的 socket/句柄/内存变化。
5. 日志轮转、磁盘保护和长期 soak。
6. API 认证、CORS、GraphQL 订阅和文件路径安全。
7. 发布目录下自定义静态 UI 的加载/覆盖方式。
8. PR812/806/807 的补丁质量与纳入价值。

## 10. 主要证据

- [固定源码树](https://github.com/BililiveRecorder/BililiveRecorder/tree/7c223ae0ca32fe96201d18b6558ad066f8082844)
- [Core Recorder](https://github.com/BililiveRecorder/BililiveRecorder/blob/7c223ae0ca32fe96201d18b6558ad066f8082844/BililiveRecorder.Core/Recorder.cs)
- [WPF RootPage](https://github.com/BililiveRecorder/BililiveRecorder/blob/7c223ae0ca32fe96201d18b6558ad066f8082844/BililiveRecorder.WPF/Pages/RootPage.xaml.cs#L262-L306)
- [Web Startup](https://github.com/BililiveRecorder/BililiveRecorder/blob/7c223ae0ca32fe96201d18b6558ad066f8082844/BililiveRecorder.Web/Startup.cs#L53-L55)
- [RoomController](https://github.com/BililiveRecorder/BililiveRecorder/blob/7c223ae0ca32fe96201d18b6558ad066f8082844/BililiveRecorder.Web/Api/RoomController.cs#L298-L364)
- [CLI Program](https://github.com/BililiveRecorder/BililiveRecorder/blob/7c223ae0ca32fe96201d18b6558ad066f8082844/BililiveRecorder.Cli/Program.cs#L62-L106)
- [弹幕 TCP](https://github.com/BililiveRecorder/BililiveRecorder/blob/7c223ae0ca32fe96201d18b6558ad066f8082844/BililiveRecorder.Core/Api/Danmaku/DanmakuTransportTcp.cs#L26-L97)
- [V3 配置](https://github.com/BililiveRecorder/BililiveRecorder/blob/7c223ae0ca32fe96201d18b6558ad066f8082844/BililiveRecorder.Core/Config/V3/Config.gen.cs)
- [Issue #760](https://github.com/BililiveRecorder/BililiveRecorder/issues/760)、[#803](https://github.com/BililiveRecorder/BililiveRecorder/issues/803)、[#809](https://github.com/BililiveRecorder/BililiveRecorder/issues/809)
- [PR812](https://github.com/BililiveRecorder/BililiveRecorder/pull/812)、[PR806](https://github.com/BililiveRecorder/BililiveRecorder/pull/806)、[PR807](https://github.com/BililiveRecorder/BililiveRecorder/pull/807)
