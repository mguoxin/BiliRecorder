# BiliRecorder — 2026 Qoder 高校创造力大赛参赛准备报告

- 审计日期：2026-11-30
- 审计快照时间：2026-11-30 01:05（UTC+08:00）
- 赛道：LifeHack 生活娱乐
- 项目版本：0.4.2 候选包；审计时源码已出现 0.4.3 开发提交
- 工作方式：只读审计；未修改软件、未构建、未提交、未推送、未上传、未部署、未发帖
- 结论：**具备争取参赛资格的项目基础，但当前尚不具备完整、可直接提交的参赛条件。**

> 本报告含项目内部证据路径，适合负责人和赛事沟通使用，不应原样公开。文末另附已去除本地路径的天池论坛初稿。

## 一、执行摘要

### 1.1 是否具备参赛条件

**当前判断：尚未具备完整参赛条件，属于“有条件可推进”，不是“可直接提交”。**

有利条件已经成立：项目在赛事报名与作品发布窗口内开展了可审计的开发；Qoder 参与有直接会话证据；0.4.2 已形成 Windows 候选安装包、离线自动化测试和阶段报告；上游来源、版本和许可证文本可追溯。

但以下事项尚未闭环：

1. **Qoder Sites 公网部署未完成。** 审计时账号 `owned` 与 `shared` 站点均为 0；当前项目根目录也没有已发布站点或站点草稿。
2. **天池作品帖未发布。** 官方截止时间为 **2026-11-30 18:00**，目前只有本地初稿。
3. **参赛人身份与认证未核实。** 学校、专业、年级、队伍、天池实名、阿里云大学生认证均需负责人补充；Qoder 账号 ID 建议按赛事方要求填写。
4. **“基于上游的项目是否符合原创要求”需要赛事方认定。** BiliRecorder 不是从零原创录制核心，不能宣称“全部功能原创”。
5. **公开分发材料不完整。** 若公开展示页不提供二进制或源码，可避免二进制分发触发；若提供下载或源码，则必须先补齐 GPL Corresponding Source、修改声明和第三方许可证材料。
6. **关键验收仍是 PARTIAL。** 24 小时 soak 在运行，真实 B 站未测试，多屏多 DPI、真实磁盘耗尽、断电、代码签名等未验证。

### 1.2 赛事硬性要求对照

| 要求 | 当前状态 | 说明 |
| --- | --- | --- |
| 全国在校大学生，1–3 人组队 | 待负责人确认 | 项目仓库不能证明参赛资格 |
| 天池实名与阿里云大学生认证 | 待负责人确认 | 官方说明未完成者取消获奖资格 |
| 使用 Qoder 开发 | 有直接证据 | Qoder 会话、工具调用、提交与交付记录互相印证 |
| 使用 Qoder 部署 | 未满足 | 当前无 Qoder Sites 站点 |
| Qoder Sites 公网公开访问 | 未满足 | 无公开 URL，也未做无登录访问验证 |
| 原创、不得抄袭或搬运 | 需赛事方认定 | 自主改造范围明确，但产品保留大量上游能力 |
| 在天池论坛发布作品介绍 | 未满足 | 已有初稿，尚未发布 |
| 2026-11-30 18:00 前完成 | 时间紧迫 | 审计时为当日 01:05，应以官方页面倒计时为准 |
| 五段式作品帖与截图凭证 | 部分具备 | 介绍初稿已有；缺 0.4.2 桌面壳实拍和 Qoder 界面截图 |

**因此，当前不建议把状态写成“已具备参赛条件”。准确表述应为：项目已达到可准备参赛展示的候选阶段，正式参赛资格和提交条件尚未全部满足。**

## 二、审计范围与证据方法

### 2.1 快照边界

- 根仓库共有 32 个提交：2026-11-28 有 11 个，2026-11-29 有 18 个，2026-11-30 有 3 个。
- 首个 Git 提交为 `7d049039951ff2edcafc6f909fad73e0f9e5558e`，时间 `2026-11-28 19:18:43 +08:00`。
- 0.4.2 功能提交为 `b8ec8af93f022941a6830f61d8a15c58e40af470`，交付文档提交为 `86f87c8d4fbd662dcbe2b5027c20864e32955835`。
- 审计期间根仓库 HEAD 已变为 `770fdf510dc6509ef62f8e509605312e0d8a961e`，提交说明为 `feat: harden room config and add media repair workflow`；UI 与桌面壳版本号已变为 0.4.3。该提交**不属于 0.4.2 候选包**。
- 审计时 `git status --short` 有 346 行记录，包含运行日志、测试产物、0.4.2 发布目录和 0.4.3 未提交证据。工作树不干净，因此本报告严格区分“已提交版本”“候选包”“运行中证据”。
- Qoder Desktop 中另有“创建 BiliRecorder 展示网站”和“GitHub Release Prep”会话处于运行或规划状态；本报告没有接管、修改或发布这些会话的成果。

### 2.2 证据等级

- **已验证事实**：Git 元数据、文件内容、安装包哈希、测试 JSON、Qoder 会话快照、官方网页。
- **合理判断**：根据架构和测试结果推断产品成熟度、参赛可行性和合规风险。
- **待验证事项**：真实 B 站、长期 soak、赛事方对上游二次创作的认定、公开分发法律结论。
- **未执行**：本报告没有重新运行测试，没有启动软件，没有访问真实直播间，没有读取或公开任何 Cookie。

## 三、真实开发时间线与 Qoder 参与证据

### 3.1 可审计时间线

| 日期 | 关键工作 | 主要证据 |
| --- | --- | --- |
| 2026-11-28 | 上游调研、GPL/UI/架构方案；固定 BililiveRecorder v2.20.0；自定义 UI、WebView2 壳、网关、媒体管线原型；阶段 1/2 集成与回归 | `research/UPSTREAM_ARCHITECTURE.md`、`research/stage-1/`、`research/stage-2/`；提交 `63f7caf`、`96c4466`、`a41e8d7`、`96398b1`、`7c34898` |
| 2026-11-29 | 激活最高研发授权；自定义房间/设置工作流；DPAPI 凭据；Core 运行时 Cookie 补丁；安装/升级/回滚；0.4.0 离线完整包；0.4.1 网关与桌面壳崩溃监督 | `docs/DEVELOPMENT_AUTHORIZATION.md`、`docs/DECISIONS.md` D-041/D-045；提交 `5983feb`、`94463e6`、`944ea90`、`45d48a8`、`57ac9ef`、`f95cb49`、`9747326` |
| 2026-11-30 | 0.4.2 房间跨 Core 重启持久化、安全播放、交付报告与候选包；随后出现 0.4.3 媒体修复开发提交 | `research/stage-5/FINAL_REPORT.md`；提交 `b8ec8af`、`86f87c8`；后续 `770fdf5` |

可审计 Git 跨度约 5 小时 40 分，但调研文档标注始于 11 月 28 日，首次提交不能当作精确开发起点。没有外部签名或可信时间戳，不能把 Git 时间表述为法律意义上的独立时间证明。

### 3.2 Qoder 参与的直接证据

| 证据 | 内容 | 强度 |
| --- | --- | --- |
| Qoder Desktop 会话 `acf16c4d-76fa-4de7-a867-4f26fd52c768`，标题“BiliRecorder 项目初始化” | 直接记录用户研发授权、真实 B 站限制、0.4.2 房间持久化与播放入口实现、测试与安装包哈希；工具记录包含 Read、Edit、Bash、Write、TaskStop 等 | 强 |
| `docs/DEVELOPMENT_AUTHORIZATION.md` | 明确“授权对象：Qoder”，授权其承担阶段 2 后剩余研发 | 强 |
| 根仓库 32 个提交 | 作者/提交者均为 `BiliRecorder Agent <agent@local.invalid>` | 中；需与 Qoder 会话合用 |
| `research/stage-2/EVIDENCE_INDEX.md`、`research/stage-4/TEST_MATRIX.md`、`research/stage-5/TEST_MATRIX.md` | 保存测试矩阵、原始日志、失败记录和阶段验收 | 强 |
| Qoder Desktop 会话 `63f44cc8-6aa5-400c-8299-253a985bc129` | “创建 BiliRecorder 展示网站”会话已核验项目事实、截图和测试边界，目前处于规划阶段 | 强；证明 Sites 工作已开始但未发布 |
| Qoder Desktop 会话 `498d19df-6e0b-45df-b03e-613de5abb55f` | “BiliRecorder GitHub Release Prep”会话正在做发布前只读审计 | 强；不代表已经发布 |

**证据边界：** Qoder 会话能够直接证明“Qoder 参与了实现、测试和交付”，但不能证明每一行代码都由 Qoder 编写；Git 作者名也不是密码学签名。目前没有 Qoder 界面截图或正式会话导出文件，论坛中应以“任务会话记录 + Git 提交 + 测试报告 + 产品截图”组合说明，不虚构单一日志式证据。

### 3.3 现有截图与正确用法

以下截图均已实际读取核验：

1. **自定义 UI 原型，明确标注 MOCK DATA**  
   ![自定义 UI 原型，Mock 数据](../research/stage-2/logs/ui-rooms-light.png)  
   路径：`research/stage-2/logs/ui-rooms-light.png`。可证明视觉与交互设计，不得称为 0.4.2 成品桌面截图。

2. **自定义 UI 通过真实网关连接的开发阶段实渲**  
   ![自定义 UI 设置页，网关已连接](../research/stage-3/logs/ui-gateway-e2e-02/gateway-ui-settings.png)  
   路径：`research/stage-3/logs/ui-gateway-e2e-02/gateway-ui-settings.png`。可证明 UI/网关集成；页面显示应用/Core v2.20.0，不是 0.4.2 Windows 桌面壳实拍。

3. **上游官方 WebUI v2.20.0 实渲**  
   ![上游官方 WebUI](../tests/stage-2/npm-ui/npm-final-ui-embedded-dashboard-1440.png)  
   路径：`tests/stage-2/npm-ui/npm-final-ui-embedded-dashboard-1440.png`。这是上游原有界面，只能用于说明保留的官方能力，不能作为原创 UI 证据。

4. **真实失败证据**  
   ![输入校验失败截图](../research/stage-2/logs/ui-e2e/ui-e2e-failure.png)  
   路径：`research/stage-2/logs/ui-e2e/ui-e2e-failure.png`。可用于说明测试发现并修复问题，不应包装成产品宣传图。

**缺口：** 没有 0.4.2 Windows 桌面壳实拍，没有 Qoder 会话界面截图，也没有真实合成流画面截图。不得用 Mock 原型、上游 WebUI 或失败截图冒充 0.4.2 桌面客户端实拍。

## 四、上游原有能力与 BiliRecorder 自主改造边界

### 4.1 上游 BililiveRecorder 原有能力

以下能力来自上游 v2.20.0 源码、官方 WebUI 和项目只读调研，**不属于 BiliRecorder 原创**：

- 房间监控、自动/手动录制、开始/停止/分段、断流重连和看门狗。
- 标准 FLV/原始数据录制、画质选择、按时间/体积/标题分段、文件名模板。
- XML/原始弹幕、SuperChat、礼物、上船等记录。
- FLV 修复、元数据、封面、录制与 IO 统计。
- Webhook、用户脚本、WBI 相关能力。
- REST、GraphQL、WebSocket、日志、文件浏览和播放器。
- 官方 WPF、官方 WebUI、ToolBox 的分析/修复/导出/弹幕合并。

官方 v2.20.0 发布于 2026-09-19，commit 为 `a27640a33bcc35e09c76111c14e1d3627805e483`。

### 4.2 BiliRecorder 自主完成或新增的部分

- 自定义 Vue 3/Vite/TypeScript UI 与视觉体系。
- C# WinForms + WebView2 独立桌面壳、托盘、单实例、窗口恢复和进程监督。
- Node.js 回环安全网关与 .NET BackendHost。
- 回环 Token、Windows ACL、Origin/CSRF/CSP、递归秘密脱敏。
- Windows CurrentUser DPAPI 凭据保存，运行时 Cookie 不写入官方配置和日志。
- UI 房间列表持久化到 `runtime/rooms.json`，Core 重启后自动恢复。
- 录制库、文件扫描、受限路径播放、回收站移除。
- FFmpeg 无损 Remux、完整解码校验、禁覆盖、原子发布和失败保留原件。
- Windows 安装、升级、回滚、备份恢复、迁移、诊断工具。
- 合成流故障注入、桌面壳/网关/Core 崩溃恢复测试、安装包自测和 soak harness。
- 项目文档、决策记录、测试矩阵和交付报告。

### 4.3 对上游 Core 的实际修改

正式 Core 工作树相对上游只有两个提交：

| 提交 | 修改 | 性质 |
| --- | --- | --- |
| `3a81809590251f338673602356f18548036b36ed` | `BililiveRecorder.Core/Config/ConfigParser.cs`：运行时 Cookie 不落配置、不记录原始配置 JSON；新增对应单测 | 生产代码最小安全补丁 |
| `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` | `FlvTests/WriterTests.cs`：磁盘满写入失败清理测试 | 仅测试，不改 FLV 生产代码 |

独立实验分支还有 loopback 测试补丁和 WebUI gitlink 调整，但不应混入正式生产补丁叙述。

### 4.4 推荐原创声明

> BiliRecorder 是基于 GNU GPL-3.0 项目 BililiveRecorder v2.20.0 的 Windows 桌面定制与集成作品。录制核心、FLV 管线、官方 WebUI、WPF 和 ToolBox 的上游能力不属于本项目原创。本项目自主完成的内容主要是自定义桌面 UI、WebView2 桌面壳、安全网关、DPAPI 凭据管理、房间持久化、安全播放、媒体保护、安装维护工具、自动化测试和项目文档。

不得使用“从零自研录制引擎”“核心算法原创”“完整功能均由 Qoder 原创”等表述。

## 五、0.4.2 实际功能、测试与安装

### 5.1 候选安装包

| 项目 | 值 |
| --- | --- |
| ZIP | `project/birecorder-installer/dist/BiliRecorder-0.4.2-win-x64.zip` |
| ZIP 大小 | 223,641,943 字节 |
| ZIP SHA-256 | `2f43b9c7dab0d09ba551c93cc55205fad9b4dcccaec925bec9ccf085c0ac8385` |
| TAR | `project/birecorder-installer/dist/BiliRecorder-0.4.2-win-x64.tar` |
| TAR 大小 | 544,000,000 字节 |
| TAR SHA-256 | `f553cbb2b6f01d1f4d57ff86ab44ae468d93a50504990f03415627037beeedd4` |
| 包内文件数 | 940 |
| 解压大小 | 543,235,108 字节 |
| 上游 | v2.20.0 / `a27640a…e483` |
| 包记录源码 | root `b8ec8af…`；Core `7b9b359…` |

ZIP 哈希已由本审计重新计算，与 `research/stage-5/SHA256SUMS.txt` 和包内 manifest 一致。

### 5.2 已验证功能

| 功能 | 证据范围 | 结论 |
| --- | --- | --- |
| 安装、启动、托盘、单实例、窗口恢复 | 真实安装目录、真实桌面壳/网关/官方 CLI | PASS |
| 房间增删改、自动/手动录制、停止、重连 | 本地合成流与故障注入 | PASS；不是真实 B 站 |
| 房间跨 Core 重启恢复 | UI API 创建后强杀 Core | PASS |
| Core/网关/桌面壳崩溃恢复 | 故障注入与包内壳自测 | PASS |
| DPAPI 凭据、回环认证、Origin/CSRF/CSP | 网关安全测试 | PASS；未使用真实 Cookie |
| 文件扫描、打开目录、默认播放器播放、回收站移除 | BackendHost/UI 适配器与本地文件 | PASS |
| Remux、完整解码、禁覆盖、失败保留原件 | FFmpeg 本地媒体测试 | PASS |
| 安装、升级、回滚、备份恢复、卸载 | 隔离安装生命周期 | PASS |
| 中文长路径、junction、ACL 写拒绝及恢复 | 279 字符中文路径等 | PASS |
| 真实 B 站账号/直播间/录制 | 无 | `WAITING_FOR_USER_AUTHORIZATION` |

### 5.3 关键测试结果

| 测试 | 结果 | 证据 |
| --- | --- | --- |
| 0.4.2 安装后桌面壳自测 | 37/37 PASS | `research/stage-5/logs/package-0.4.2-shell-selftest.json` |
| 网关自测 | 36/36 PASS | `research/stage-5/logs/gateway-selftest-042.json` |
| 0.4.1→0.4.2 安装生命周期 | 23/23 步骤 PASS | `research/stage-5/logs/installer-lifecycle-042.json` |
| 录制故障矩阵 | 6/6 PASS | `research/stage-4/logs/faults-2026-11-29T16-06-02-613Z-result.json` |
| 媒体保护 | 12/12 PASS | `research/stage-4/logs/media-tests-041.log` |
| Core FLV | 52/52 PASS | `research/stage-4/logs/core-flv-tests-041.log` |
| Core 单测 | 156 PASS、1 manual skip | `research/stage-4/logs/core-unit-tests-041.log` |
| 生产依赖审计 | 0 漏洞 | `research/stage-5/FINAL_REPORT.md` |
| 开发依赖审计 | 3 moderate | `research/stage-5/FINAL_REPORT.md` |
| 24 小时 soak | RUNNING，不是 PASS | `research/stage-4/logs/soak-2026-11-29T16-26-05-463Z-progress.json` |
| 真实 B 站 | 未执行 | 所有关键结果均标记 `realBilibiliVerified:false` 或 `WAITING_FOR_USER_AUTHORIZATION` |

soak 文件在审计时显示已运行 2,327 秒、77 次采样，计划时长 86,400 秒；其 `scope` 明确写的是 **0.4.1 real 24-hour synthetic-stream soak**。0.4.2 报告复用了该运行状态，因此**版本归属需复核，不能写成“0.4.2 已通过 24 小时 soak”**。

### 5.4 已知限制与证据矛盾

- 真实 B 站未授权、未测试。
- 真实磁盘耗尽、断电、数天生产 soak、多屏多 DPI、Windows symlink 未验证。
- 代码签名、自动更新、商店发布未完成；未签名包可能触发 Windows SmartScreen 提示。
- WPF .NET Framework 4.7.2 完整构建仍 `BLOCKED`；0.4.2 包使用官方 CLI/Core/Web，不含官方 WPF。
- 自定义 UI 尚未覆盖官方弹幕、ToolBox 等全部入口，不能宣称与官方 WPF/WebUI 功能完全对等。
- `docs/PROJECT_OVERVIEW.md` 仍称阶段 1，`docs/ARCHITECTURE.md` 仍称 0.3.5，`docs/INSTALLATION.md` 仍写 0.3.4/0.3.5，公开前需更新或明确标注。
- `gateway-selftest-042.json` 的快照返回 `appVersion:0.4.1`，与文件名和 0.4.2 包 manifest 不一致，需复核测试版本归属。
- 测试矩阵称文件操作“20 PASS + 1 skip”，现有原始日志汇总为 13 PASS + 1 skip，另有适配器 6 项；缺少所述“20 PASS”的单一原始汇总。
- `research/stage-5/` 没有 `EVIDENCE_INDEX.md`，阶段 5 证据索引缺失。

### 5.5 安装方式

前置条件：

- Windows 10/11 x64。
- Microsoft Edge WebView2 Runtime；安装器只检测，不联网下载。
- 足够磁盘空间；Node.js、.NET 8 运行时和 FFmpeg 已随包提供，用户无需另装 Node。

安装命令示例：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<解压目录>\install.ps1" -PackagePath "<ZIP所在目录>\BiliRecorder-0.4.2-win-x64.zip"
```

### 5.6 使用步骤（不超过五步）

1. 安装 WebView2 Runtime，解压 0.4.2 ZIP，并执行包内 `install.ps1` 指向该 ZIP。
2. 从开始菜单或桌面快捷方式启动 BiliRecorder，等待本地网关和官方 Core 连接。
3. 如需真实账号能力，在“设置 → B 站账号凭据”中输入自己的 Cookie，加密保存后按提示重启服务；不要在截图或日志中展示 Cookie。
4. 在“直播间”添加房间号，按需开启开播后自动录制，并手动开始、停止或分段。
5. 在“录制库”查看文件、打开目录或调用 Windows 默认播放器；关闭窗口只是隐藏到托盘，需停止服务时使用托盘“退出并停止服务”。

## 六、GPL-3.0 与上游来源合规检查

### 6.1 已具备

- 正式上游源码 `project/BililiveRecorder/LICENSE` 保留完整 GPLv3。
- 上游 `Directory.Build.props` 保留 `Copyright © 2018-2026 Genteure`。
- 0.4.2 包内 `licenses/03-upstream.txt` 与上游 LICENSE 哈希一致。
- 包内 `.NET` 许可证和第三方 notices 已包含。
- `manifest.json` 记录上游仓库、v2.20.0、完整 commit、根/Core 源码 commit。
- WebUI 子模块 `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`、test-data 子模块 `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` 可追溯。
- `research/GPL_AND_UPSTREAM_MANAGEMENT.md` 和 D-041/D-045/D-046 已记录补丁动机、证据、影响与回退线索。

### 6.2 部分或缺失

| 项目 | 状态 | 缺口 |
| --- | --- | --- |
| 根仓库 LICENSE/NOTICE | 缺失 | 根目录没有 LICENSE；自定义 UI/网关/桌面壳未明确授予分发许可 |
| 修改版显著声明 | 部分 | 有 commit 和文档，但包内缺少显著的“已修改、修改日期、非官方版本”综合说明 |
| 正式补丁导出 | 缺失 | 未找到有序 `series` 和逐补丁统一风险/测试/回退说明 |
| Corresponding Source | 缺失 | 包内不含源码、下载入口或有效 offer；缺少从源码完整生成各组件和安装包的可复现流程 |
| WebView2 | 缺失/未知 | 包内只有 URL；SDK 许可证要求随二进制保留版权、条件和免责声明，需补齐并核对运行时分发方式 |
| Node.js | 部分/未知 | 已捆绑 `node.exe`，只有版本和许可证网页链接，缺许可证正文与来源证明 |
| FFmpeg | 缺失/未知 | 已捆绑 `ffmpeg.exe`；notices 明确要求通过 `--license` 提供构建对应文本，实际未提供；构建选项与源码义务待核对 |
| Vue | 缺失 | 本地 MIT 文本存在，但包内 bundle/notices 未保留 Vue 声明 |
| Electron | 未使用 | 未发现依赖或打包证据 |
| 凭据/日志/测试数据 | 部分 | 940 项清单未见 `.env`、录制文件、Cookie 或会话秘密；但包含 MockGateway、PDB、`.gitignore` 等测试残留，打包脚本也没有完整内容秘密扫描 |
| 自定义组件许可 | 未知 | `birecorder-media/package.json` 为 `UNLICENSED`，UI/网关为 `private`，公开源码前必须明确许可 |

### 6.3 公开边界

- **仅公开展示网页、截图和文字介绍，不提供二进制或源码下载**：不构成二进制 conveying；仍应保留上游与 GPL 署名，不得暗示官方身份。
- **公开提供 0.4.2 ZIP/TAR 下载**：属于二进制分发，必须补齐 GPL §4/§5/§6 对应材料、Corresponding Source 和第三方许可证。
- **公开推送源码**：同样需要明确根许可证、修改声明、第三方许可和敏感信息审查。
- 独立 UI 与 GPL Core 是否构成单一组合作品，不能仅凭进程分离断言；需结合 IPC、打包和启动方式审查，必要时咨询专业人士。

**结论：当前材料足以支持本地测试和只读参赛准备，不足以支持未经审查的公开二进制或源码发布。**

## 七、Qoder Sites 能否合理展示桌面软件

### 7.1 平台能力判断

Qoder Sites 适合承载**产品展示站**，不适合直接运行 Windows 客户端。

| 展示需求 | 是否适合 Sites | 说明 |
| --- | --- | --- |
| 项目介绍、功能、架构、开发历程、测试结果 | 适合 | 静态多页或单页即可 |
| 真实截图、演示视频、安装说明 | 适合 | 可作为静态资源；视频大小与格式需按实际预览验证 |
| 浏览器内交互演示 | 有条件适合 | 必须使用模拟数据并持续标注“非真实 B 站、不连接桌面核心” |
| 数据库/存储 | 非必需 | 个人 Free 仅支持静态站点，不支持数据库和存储 |
| 公网公开访问 | 支持 | 个人版需主动选择“任何人可访问”并确认允许公开访问 |
| 运行 `.exe`、WebView2、DPAPI、Windows 文件系统 | 不支持 | 浏览器无法执行 Windows 桌面运行时 |
| 直接连接本地回环网关/Core | 不支持且禁止 | 会暴露本地服务、凭据和文件，不能为了演示公网化 |
| 自定义域名 | 未核实 | 官方文档确认可改站点地址前缀；本次未找到可靠的自定义域名说明，不是参赛必需项 |
| 费用/额度 | 部分核实 | 上线初期限时免费但有额度；当前账号套餐和剩余额度未核实 |

### 7.2 当前账号实际状态

只读查询结果：

- `list_sites(scope=owned)`：`total_size=0`。
- `list_sites(scope=shared)`：`total_size=0`。
- 当前项目根 `get_context`：`sites=[]`、`developmentSites=[]`。

因此，**Qoder Sites 部署要求目前不满足**。另一个展示网站会话已有设计规范和实施计划，但没有已发布 Site，不能写成“网站已上线”。

### 7.3 推荐展示形态

建议采用静态产品档案站，包含：

1. 首页：项目用途、候选版本、上游声明、主要限制。
2. 功能：房间管理、录制、文件库、安全凭据、崩溃恢复、媒体保护。
3. 真实证据：只使用已核验截图，逐张标注“原型/开发阶段实渲/上游官方 UI”。
4. 交互演示：浏览器本地 Mock，显著标注“演示数据，非真实 B 站，不具备录制能力”。
5. 开发历程：Qoder 会话、提交、版本演进、测试矩阵。
6. 技术架构：官方 Core + 自定义 UI/壳/网关/BackendHost。
7. 安装与限制：0.4.2 哈希、Windows/WebView2 要求、真实 B 站待授权。
8. 许可证与来源：上游 URL、commit、GPL-3.0、自主改造边界。

当前不得把“下载安装包”做成公开按钮；除非负责人另行授权公开分发，且 GPL 材料已补齐。

### 7.4 部署验收要求

若负责人后续授权发布展示站，至少应验证：

- Qoder 站点发布状态为 `Published`。
- 访问策略为公开，访客无需登录。
- 桌面与 390px 移动端无布局断裂、无控制台错误。
- 所有链接、截图、视频和文字可访问。
- 页面持续显示 Mock/非真实 B 站标识。
- 不包含 Cookie、Token、DPAPI 文件、会话秘密、本地绝对路径、真实用户数据。
- 不上传二进制或源码，除非单独完成授权与 GPL 审查。
- 发布后重新打开公开 URL 验收，而不是只看预览。

## 八、目前缺少的提交材料

### 8.1 必须补齐

| 材料 | 当前情况 | 处理建议 |
| --- | --- | --- |
| 参赛人/队伍信息 | 缺失 | 填写天池昵称、学校、专业、年级、队伍名称和成员 |
| 实名与大学生认证 | 未核实 | 负责人自行确认，不提供敏感证件给 Agent |
| Qoder 账号 ID | 缺失 | 如赛事方要求，从 Qoder 资料页获取，不猜测 |
| Qoder Sites 公开 URL | 缺失 | 先完成静态展示站并公开访问 |
| 天池论坛正式帖子 | 未发布 | 使用本报告初稿，补齐身份和 URL 后由负责人发布 |
| 原创边界声明 | 已有建议文本 | 必须保留上游说明，不写“全部原创” |
| 0.4.2 桌面壳实拍 | 缺失 | 在真实 Windows 客户端上补拍，使用无账号、无 Cookie 的脱敏画面 |
| 公开分发授权 | 未提供 | 展示站可不含下载；若要公开包/源码需另行明确授权 |

### 8.2 强烈建议补齐

- Qoder 任务会话截图或导出，证明需求、实现、测试和部署过程。
- 一段 60–120 秒演示视频：安装/启动、添加 Mock 房间、录制状态、文件库、崩溃恢复；明确标注合成数据。
- 更新 `docs/PROJECT_OVERVIEW.md`、`docs/ARCHITECTURE.md`、`docs/INSTALLATION.md` 的版本与阶段。
- 修正 soak 和 gateway 自测的版本归属矛盾。
- 补充阶段 5 `EVIDENCE_INDEX.md`。
- 为展示站准备移动端截图和无登录验收记录。

### 8.3 公开二进制/源码前必须补齐

- 根 LICENSE、NOTICE、修改日期和非官方声明。
- 正式补丁 `series` 与逐补丁说明。
- Corresponding Source 和完整构建/安装脚本。
- WebView2、Node、FFmpeg、Vue 等第三方许可证正文与来源。
- 清理 MockGateway、PDB、测试配置等非发布残留。
- 全量敏感信息扫描与人工复核。
- 负责人明确批准公开范围和平台。

## 九、必须向赛事运营确认的事项

1. **上游二次创作是否满足“原创、不得抄袭或搬运”**：BiliRecorder 保留 BililiveRecorder 核心与官方 UI，仅自主完成桌面壳、网关、UI、安全与维护层。请确认这种 GPL 上游定制/集成作品是否可参赛，以及原创性评分边界。
2. **Windows 桌面软件的作品形式**：是否接受“Qoder Sites 产品展示站 + 明确标注的浏览器 Mock 演示 + Windows 安装说明”，还是要求评委在浏览器中直接使用完整核心功能。
3. **是否必须提供公开下载**：若不提供二进制/源码下载，仅展示截图、演示和安装说明，是否满足“完整项目”要求。
4. **真实服务验收要求**：初筛是否接受真实 B 站 `WAITING_FOR_USER_AUTHORIZATION`、仅以合成流和本地测试作为当前证据；若必须真实录制，需要怎样的授权与脱敏证明。
5. **GPL 公开材料要求**：若需公开安装包或源码，赛事方对 Corresponding Source、修改声明和第三方许可证的最低要求是什么。
6. **账号与认证**：Qoder 账号 ID 应以何种格式填写；开发、部署账号是否必须与天池报名账号或阿里云账号一致。
7. **截止时间与补充材料**：确认 11 月 30 日 18:00 的时区、论坛帖子是否可编辑、Sites 故障或认证延迟是否可补交。

前 3 项是决定能否参赛的关键；其余决定材料完整度和风险。

## 十、作品介绍（正式用途版）

### 项目用途

BiliRecorder 是一款基于 BililiveRecorder 官方 v2.20.0 的 Windows B 站直播录播桌面软件。它保留官方成熟录制核心，通过自定义桌面 UI、安全网关和安装维护工具，为个人用户提供房间管理、自动/手动录制、文件检索与播放、凭据保护、异常恢复和升级回滚体验。

### 创作动机

项目动机来自三个真实问题：官方 WPF 与 Core 同进程，界面异常可能影响录制；不同录播工具的界面和凭据管理体验不一致；录制文件的播放、修复、备份和回滚需要更清晰的安全边界。BiliRecorder 选择不重写录制核心，而是在上游基础上做最小安全补丁和桌面体验改造。

### 使用步骤

1. 准备 Windows 10/11 x64 与 WebView2 Runtime，解压候选包并运行安装脚本。
2. 启动 BiliRecorder，等待本地网关与官方 Core 连接。
3. 如需账号能力，在设置中加密保存自己的 B 站 Cookie 并重启服务。
4. 添加直播间，开启自动录制或手动开始、停止、分段。
5. 在录制库查看、定位和播放文件；通过托盘菜单停止后台服务。

### 技术实现

- 上游：BililiveRecorder v2.20.0 CLI/Core/Web/Flv/ToolBox，GPL-3.0。
- 前端：Vue 3 + Vite + TypeScript 自定义 UI。
- 桌面壳：C# WinForms + WebView2，独立进程、托盘、单实例、窗口恢复。
- 网关：Node.js 回环认证、Origin/CSRF/CSP、Windows ACL、秘密脱敏。
- 后端桥接：.NET 8 BackendHost，房间持久化、文件操作和安全播放。
- 凭据：Windows CurrentUser DPAPI；Core 最小补丁避免运行时 Cookie 落配置和日志。
- 媒体：FFmpeg stream-copy Remux、完整解码校验、禁覆盖、原子发布、失败保留原件。
- 安装维护：PowerShell 安装、升级、回滚、备份恢复、迁移和诊断。

### Qoder 开发过程

负责人负责产品边界、使用场景、验收标准和真实环境授权；Qoder 承担上游调研、基线集成、自定义 UI/桌面壳/网关实现、安全补丁、测试 harness、安装维护脚本、故障定位、文档和候选包组装。0.4.2 的直接会话记录显示，Qoder 发现并修复了“UI 房间在 Core 重启后丢失”和“录制库缺少安全播放入口”两个可用性问题，并完成故障矩阵、网关、桌面壳、媒体和安装生命周期验证。

### 当前状态

0.4.2 是离线可用性候选包，不是最终稳定版。37/37 桌面壳自测、36/36 网关自测、23/23 安装生命周期步骤、6/6 故障矩阵、12/12 媒体保护、52/52 FLV 和 156 个 Core 单测通过；24 小时 soak 仍在运行，真实 B 站未测试。

## 十一、天池论坛作品介绍初稿

> 使用前请替换所有〔待填写〕项，并在 Qoder Sites 实际发布后填入公开 URL。不要填入本地路径、Cookie、账号秘密或未发生的测试结果。

### 标题

【2026 Qoder 高校创造力大赛 · LifeHack】BiliRecorder：把成熟 B 站录制核心装进更安全、更顺手的 Windows 桌面工作台

### 一、自我介绍

我是〔天池昵称〕，来自〔学校 · 专业 · 年级〕，本次以〔队伍名称，单人/队伍人数〕参加 2026 Qoder 高校创造力大赛 LifeHack 生活娱乐赛道。

我负责产品定位、使用场景、功能取舍、验收标准和发布边界；Qoder 参与了项目调研、桌面 UI、安全网关、测试、安装维护和文档实现。所用 Qoder 账号：〔按赛事要求填写〕。

### 二、作品是什么

一句话：BiliRecorder 是一款基于官方 BililiveRecorder v2.20.0 的 Windows B 站直播录播桌面软件，让个人用户在一个界面里管理直播间、自动或手动录制、检索和播放录制文件，并尽量降低界面故障、凭据泄露和文件误操作带来的风险。

公开体验/展示地址：〔Qoder Sites 公开 URL，发布后填写〕

需要特别说明：网页是产品展示与交互演示，不是 Windows 客户端本身。网页演示使用明确标注的模拟数据，不连接 B 站，也不具备真实录制能力。真正的软件形态是 Windows 10/11 x64 桌面客户端。

### 三、为什么做

官方 BililiveRecorder 已经提供了成熟的录制核心，我不想再重写一套录制引擎。实际使用中仍有三类问题值得解决：

1. 官方 WPF 与录制 Core 同进程，界面异常可能影响后台录制。
2. 房间、凭据、文件和维护操作分散在不同入口，普通用户学习成本较高。
3. 录制文件的播放、修复、备份和回滚需要明确的安全边界。

因此我选择保留上游核心，用自定义桌面 UI、独立 WebView2 壳和本地安全网关改善日常体验，并把测试和限制如实记录下来。

### 四、怎么用（5 步）

1. 打开展示页，先查看“系统要求”和“已知限制”，确认自己是 Windows 10/11 x64 并已安装 WebView2 Runtime。
2. 按页面说明取得候选安装包后解压，运行包内 `install.ps1` 完成当前用户安装。
3. 启动 BiliRecorder，等待本地网关与官方 Core 连接。
4. 如需账号能力，在“设置”中加密保存自己的 B 站 Cookie 并重启服务；在“直播间”添加房间，开启自动录制或手动开始、停止、分段。
5. 在“录制库”查看文件、打开目录或调用默认播放器；关闭窗口只是隐藏到托盘，停止服务请使用托盘菜单。

如果只体验网页，请点击页面中的“交互演示”。该区域会明确显示“模拟数据、非真实 B 站、不连接桌面核心”。

### 五、怎么用 Qoder 做出来的

1. **先定边界，不重写核心**：Qoder 协助调研 BililiveRecorder 架构、官方 UI、GPL 与 v2.20.0 基线，明确“保留成熟录制能力，只做必要修改”。
2. **做可运行的桌面原型**：Qoder 实现 Vue 自定义 UI、WebView2 桌面壳、Node.js 安全网关和 .NET BackendHost，并接入官方 CLI/Core/Web。
3. **补安全与日常可用性**：加入 DPAPI 凭据、回环认证、Origin/CSRF/CSP、房间持久化、安全播放、媒体保护和安装回滚。
4. **用故障测试推动修复**：通过合成流和进程故障注入验证断流、Core/网关/桌面壳崩溃恢复、中文长路径、ACL 写失败和文件保护。0.4.2 的直接会话记录显示，Qoder 发现并修复了“Core 重启后 UI 房间丢失”和“录制库缺少安全播放入口”。
5. **形成候选包并保留边界**：完成 0.4.2 ZIP/TAR、SHA-256、用户指南和测试报告。24 小时 soak 仍在运行，真实 B 站测试为 `WAITING_FOR_USER_AUTHORIZATION`，没有用 Mock 或合成流冒充真实服务结果。

### 六、原创与上游说明

BiliRecorder 不是从零原创的录制核心。项目基于 GNU GPL-3.0 的 BililiveRecorder v2.20.0，上游 commit 为 `a27640a33bcc35e09c76111c14e1d3627805e483`。

房间监控、录制、FLV 管线、弹幕、官方 WebUI、WPF 和 ToolBox 等上游能力不属于本项目原创。本项目自主完成的主要是自定义桌面 UI、WebView2 桌面壳、安全网关、DPAPI 凭据管理、房间持久化、安全播放、媒体保护、安装维护工具、测试与文档。

### 七、测试与当前限制

已完成的离线证据包括：桌面壳自测 37/37、网关自测 36/36、安装生命周期 23/23 步骤、故障矩阵 6/6、媒体保护 12/12、Core FLV 52/52、Core 单测 156 PASS + 1 manual skip。

当前版本是候选版：24 小时合成流 soak 尚未完成；真实 B 站账号、Cookie、直播间和真实录制尚未测试；真实磁盘耗尽、断电、数天 soak、多屏多 DPI 和代码签名未验证。展示页不会把这些项目写成 PASS。

### 八、提交信息

- 参赛赛道：2026 Qoder 高校创造力大赛 · LifeHack 生活娱乐
- 队伍名称：〔待填写〕
- 队伍人数：〔待填写〕
- 所用 Qoder 账号：〔待填写〕
- 作品链接：〔Qoder Sites 公开 URL，发布后填写〕
- 软件版本：0.4.2 候选版
- 上游项目：BililiveRecorder v2.20.0，GPL-3.0
- 公开发布说明：当前仅展示项目；安装包和源码是否公开，以负责人授权和 GPL 合规审查结果为准

## 十二、最终建议

1. **先向赛事运营确认上游二次创作和桌面软件展示形式**，这是能否参赛的决定性问题。
2. **在负责人授权后，只发布不含下载的静态展示站**，完成公开无登录验收。
3. **补齐 0.4.2 桌面壳实拍和 Qoder 过程截图**，不要用 Mock 原型替代。
4. **补齐身份、认证、账号 ID 和论坛 URL**，由负责人本人在 18:00 前发布天池帖子。
5. **继续保持真实 B 站、soak、GPL 和公开下载的诚实边界**，不得为了参赛扩大研发或伪造材料。

完成以上事项后，才可把结论更新为“具备正式参赛提交条件”。在此之前，准确状态是：**参赛准备材料已形成，正式提交条件部分满足。**

## Sources

- [2026 Qoder 高校创造力大赛官方介绍](https://tianchi.aliyun.com/competition/entrance/532536/introduction)
- [天池赛题页论坛](https://tianchi.aliyun.com/competition/entrance/532536)
- [Qoder Sites 官方文档](https://docs.qoder.com/qoder/sites)
- [Qoder Sites 中文文档](https://docs.qoder.com/zh/qoder/sites)
- [Qoder CLI Sites 构建与托管](https://docs.qoder.com/cli/sites)
- [BililiveRecorder v2.20.0 官方发布](https://github.com/BililiveRecorder/BililiveRecorder/releases/tag/v2.20.0)
- [BililiveRecorder 官方仓库](https://github.com/BililiveRecorder/BililiveRecorder)
- [GNU GPL v3 原文](https://www.gnu.org/licenses/gpl-3.0.html)
- [GNU GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html)
