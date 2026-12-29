# BiliRecorder 交接说明（面向豆包工作）

- 交接日期：2026-12-27
- 交出方：Qoder（原开发 Agent） → 接收方：豆包工作（唯一负责 Agent）
- 性质：**停止自主开发并移交**。本次交接**不代表最终验收通过**，也不代表全部功能完成。
- 原则：所有结论以**实际文件、Git 状态、计算得到的哈希**为准；报告类断言单独标注「报告声明 / 未在本次交接复验」。

> 本项目按 GPL-3.0 分发，基于官方 BililiveRecorder v2.20.0 二次开发，不是官方发行版。

## 0. 交接文档索引

| 文档 | 内容 |
| --- | --- |
| [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) | 项目定位、技术架构、核心功能、模块关系 |
| [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) | 已完成工作、版本状态、未完成事项、已知缺陷、技术债务 |
| [BUILD_AND_TEST.md](BUILD_AND_TEST.md) | 环境、依赖、构建、测试及实际结果 |
| [GIT_HANDOVER.md](GIT_HANDOVER.md) | 分支/提交、工作区状态、未提交修改、关键历史 |
| [DELIVERY_INVENTORY.md](DELIVERY_INVENTORY.md) | 交付清单、大小、SHA-256、用途、验证状态 |
| [KNOWN_ISSUES.md](KNOWN_ISSUES.md) | 已确认/未解决问题、复现、影响、处理顺序 |
| 支持证据 | [root_tracked_changes.txt](root_tracked_changes.txt)、[root_untracked_full.txt](root_untracked_full.txt) |

## 1. 启动说明（接手后第一步）

1. 先读根目录 [AGENTS.md](../AGENTS.md)（工作规范 v0.16）与本目录全部文档，理解授权边界与保护约束。
2. 用 [GIT_HANDOVER.md](GIT_HANDOVER.md) 和 `git status` 核对当前工作区，确认你接手的是同一状态。
3. 用 [DELIVERY_INVENTORY.md](DELIVERY_INVENTORY.md) 中的 SHA-256 对 `final-delivery/` 包做一次 `sha256sum` 复核。
4. 独立核验已发布 GitHub Release（见第 2 节第 5 条），本次交接环境**无法联网复验**。
5. 不要重建、重装、清理，也不要动 `project/BililiveRecorder` 工作树里未提交的 `.artifacts/`。

## 2. 首轮审计建议（按优先级）

1. **真实 B 站录制（最高优先，长期缺口）**：真实账号/Cookie/直播间录制仍为 `WAITING_FOR_USER_AUTHORIZATION`，从未执行。这是 0.5.1 交付最大的未验证面。获得授权后按 [KNOWN_ISSUES.md](KNOWN_ISSUES.md) 第 1 条流程验证。
2. **发布一致性复验**：执行 `gh api repos/mguoxin/BiliRecorder/releases/tags/v0.5.1`，逐项比对资产 `digest` 与 [DELIVERY_INVENTORY.md](DELIVERY_INVENTORY.md) 的本地哈希。
3. **源码对应性**：核对 `BiliRecorder-0.5.1-source-setup.zip` 是否确实能对应 Core `7b9b359` / WebUI `08fd0be` / test-data `28aa6c6`，并做一次干净机器逐字节重建（0.5.1 未声明完成）。
4. **许可证/合规**：GPL 组合作品、LGPL 重链接、Windows Installation Information、完整 npm 通知义务均**未获专业法律确认**，公开发布不等于已解决。建议咨询法律/合规。
5. **Authenticode 签名**：主程序、BackendHost、FFmpeg、EXE 安装器均未签名；SmartScreen 与实际分发体验需评估。
6. **稳定性缺口**：长期 soak（24h+/数天）、多屏多 DPI、真实磁盘耗尽、断电场景未做真实验证。

## 3. 重要保护约束（不得违反）

以下内容**不得擅自修改、删除、移动或覆盖**：

- 已有录播视频、原始媒体、录播姬输出路径。
- 直播哨兵配置、录播数据库/历史索引。
- 现有真实录制证据（如产生）。
- `research/stage-9/release-audit/`、`research/` 下原始测试报告与失败证据。
- 现有 Git 历史（两仓库），不得为「干净」执行 `reset`/`clean`/`checkout --` 等破坏性操作。
- **Cookie、账号凭据、个人信息**不得写入任何交接文档、日志或公开仓库。

其他既有边界（延续自 AGENTS.md）：

- 不修改其他独立项目，尤其 `DouyinLiveRecorder-Desktop`（仅复用其视觉规范，未复制业务代码）。
- 未经负责人批准，不做新的公开发布/推送/付费云资源。
- 媒体处理默认「保留原件、生成新文件、校验后登记」，禁止仅改扩展名伪装转换。

## 4. 交接完成情况

- [x] 立即停止自主开发、版本创建、发布/推送/打标签；未删除/移动/覆盖任何项目文件；未为交接重装依赖或重启服务。
- [x] 完成项目结构、Git 状态、版本与交付物全量盘点（见其余文档）。
- [x] 独立计算并核验 `final-delivery/` 6 个交付包 SHA-256，全部与 `SHA256SUMS.txt` 一致。
- [x] 区分「实际文件 / 已核验产物 / 仅报告描述产物」，未把未验证项当作已通过验收。
- [x] 在独立目录 `HANDOVER/` 生成 7 份交接文档，未改动原始测试报告与历史证据。
- [ ] 真实 B 站录制验收：**未执行**，移交后由豆包工作依授权推进。
- [ ] GitHub 发布联网复验：**本交接环境无 `gh`，未复验**，保留为首轮审计项。

### 后台任务 / 进程状态

- 未匹配到 `dotnet`/`BililiveRecorder`/`ffmpeg`/安装器等**项目**进程；无 MSBuild/VBCSCompiler 构建进程；无 Qoder cron 计划任务残留。
- 存在若干 `node.exe` 进程，为 Qoder 桌面应用及其 MCP/工具自身运行时，**非本项目构建或服务**。soak 测试此前已安全停止，无遗留录制进程。
- 本次交接为只读盘点 + 文档编写，未并行修改任何工作区，Qoder 侧无未收尾的代码改动。

### 需豆包工作立即注意的风险

1. **根仓库工作区不干净**：`stage-2` 分支相对 HEAD `572072d` 有 **32 个已跟踪改动 + 474 个未跟踪文件**（多为 `final-delivery/`、`release/0.5.1/` 文档与 `research/stage-*` 日志）。这些**未提交**，交接文档只登记、不代为提交，请接手后决定如何处理。
2. **交付包不在版本控制内**：`final-delivery/` 与 `artifacts/` 下的 zip/exe/tar 及 `project/BililiveRecorder` 工作树被 `.gitignore` 排除，仅存在于磁盘。删除磁盘副本即丢失，迁移机器时须单独备份这些二进制。
3. **真实录制从未验证**，发布报告中的「已公开发布」依赖外部 GitHub 状态，本地未复验。
4. **未签名 + 法律未确认**：对外分发前的合规与签名是硬性待办。
