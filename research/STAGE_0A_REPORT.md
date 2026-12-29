# BiliRecorder 阶段 0A 验收报告

- 报告版本：v0.1
- 日期：2026-11-28
- 阶段：方向修订与只读调研
- 结论：**G0A PASS（仅限调研与文档交付）**
- 下一阶段：阶段 0B 实现基线验证，**未获准开始**

## 1. 执行摘要

**[已验证事实]** 项目方向已从“从零开发录制引擎、Python/PySide6 暂定路线”正式修订为“以官方 BililiveRecorder 为唯一核心技术基线，保留成熟能力，定制 UI，最小化核心修改”。

**[已验证事实]** 本次固定研究了官方默认分支 `dev` 的 commit `7c223ae0ca32fe96201d18b6558ad066f8082844`，并核实 WebUI 子模块 `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`。

**[合理推测]** 推荐方案 B：官方 CLI/Core/Web 服务 + Vue/Vite/TypeScript 自定义 WebUI + WebView2 独立桌面壳。该推荐尚未获批准实现。

**[待验证事项]** 构建、真实录制、HLS、API 安全、WebView2、GUI 崩溃隔离、补丁质量和 GPL 组合分发均未在本次验证。

## 2. 交付物清单

### 2.1 独立调研报告

1. [官方架构、功能与缺陷调研](UPSTREAM_ARCHITECTURE.md)：模块职责、WPF/WebUI/Cli 边界、功能保留、配置能力、缺陷与优化、待验证项。
2. [参考 UI 只读分析](UI_REFERENCE_ANALYSIS.md)：布局、导航、颜色、字体、图标、卡片、表格、设置、状态、任务、日志、通知、主题和代码复用边界。
3. [三种 UI 方案比较与推荐](UI_OPTIONS_AND_RECOMMENDATION.md)：A/B/C 七维比较、加权评分、明确推荐和稳定性措施。
4. [GPL 与上游管理](GPL_AND_UPSTREAM_MANAGEMENT.md)：私下使用、分发、源码、独立 UI 关系、分支、补丁、同步、回归和法律待确认项。
5. 本报告：阶段验收、异常、限制和停止点。

### 2.2 修订后的项目文档

- [AGENTS.md](../AGENTS.md)
- [PROJECT_OVERVIEW.md](../docs/PROJECT_OVERVIEW.md)
- [REQUIREMENTS.md](../docs/REQUIREMENTS.md)
- [ARCHITECTURE.md](../docs/ARCHITECTURE.md)
- [ROADMAP.md](../docs/ROADMAP.md)
- [DECISIONS.md](../docs/DECISIONS.md)

**[已验证事实]** DECISIONS 保留 D-001 至 D-015 原文，并将旧默认路线标记废弃或被 D-020 至 D-027 替代；没有静默删除重要历史决策。

### 2.3 证据哈希

**[已验证事实]** 六份项目文档和五份调研报告的 SHA-256 见 [EVIDENCE_MANIFEST.sha256](EVIDENCE_MANIFEST.sha256)。

## 3. G0A 验收映射

| 编号 | 原始标准 | 结果 | 证据 |
| --- | --- | --- | --- |
| G0A-01 | 固定上游分支、commit、标签和子模块 | PASS | GitHub API/raw、`git ls-remote`、本报告第 1 节 |
| G0A-02 | 覆盖七个官方模块职责和依赖 | PASS | UPSTREAM_ARCHITECTURE 第 3 节 |
| G0A-03 | 官方功能保留清单 | PASS | UPSTREAM_ARCHITECTURE 第 5 节 |
| G0A-04 | 缺陷与优化清单且区分证据等级 | PASS | UPSTREAM_ARCHITECTURE 第 7 节 |
| G0A-05 | 参考 UI 全维度分析 | PASS | UI_REFERENCE_ANALYSIS 第 3–8 节 |
| G0A-06 | A/B/C 七维比较 | PASS | UI_OPTIONS_AND_RECOMMENDATION 第 2–5 节 |
| G0A-07 | 明确推荐及理由 | PASS | UI_OPTIONS_AND_RECOMMENDATION 第 6 节 |
| G0A-08 | GPL 合规分析 | PASS | GPL_AND_UPSTREAM_MANAGEMENT 第 2–7、13 节 |
| G0A-09 | 上游同步与补丁方案 | PASS | GPL_AND_UPSTREAM_MANAGEMENT 第 8–12 节 |
| G0A-10 | 六份文档修订且保留历史 | PASS | 文档版本/修订记录、DECISIONS 状态修正 |
| G0A-11 | 结论标记与哈希 | PASS | 各报告标记、EVIDENCE_MANIFEST.sha256 |
| G0A-12 | 未修改上游、参考 UI、其他项目或系统配置 | PASS（限本次操作记录） | 所有写入路径均在 BiliRecorder 白名单内 |

**G0A 结论：12/12 PASS。** 该结论只覆盖调研、文档和报告，不覆盖构建、运行、真实流或发布。

## 4. 用户十项交付映射

| 用户交付项 | 对应产物 | 结果 |
| --- | --- | --- |
| 1. 官方架构与模块分析 | UPSTREAM_ARCHITECTURE | PASS |
| 2. 官方功能保留清单 | UPSTREAM_ARCHITECTURE 第 5 节 | PASS |
| 3. 缺陷与优化建议 | UPSTREAM_ARCHITECTURE 第 7 节 | PASS |
| 4. 负责人 UI 分析 | UI_REFERENCE_ANALYSIS | PASS |
| 5. 三种 UI 方案对比 | UI_OPTIONS_AND_RECOMMENDATION | PASS |
| 6. 推荐路线及理由 | UI_OPTIONS_AND_RECOMMENDATION 第 6 节 | PASS |
| 7. GPL-3.0 合规分析 | GPL_AND_UPSTREAM_MANAGEMENT 第 2–7、13 节 | PASS |
| 8. 上游同步与补丁管理 | GPL_AND_UPSTREAM_MANAGEMENT 第 8–12 节 | PASS |
| 9. 修订后的项目文档 | AGENTS + docs 五份 | PASS |
| 10. 阶段验收报告 | 本报告 | PASS |

## 5. 推荐路线摘要

**[合理推测]** 推荐方案 B：

- 官方 CLI 独立进程运行 Core/Web；
- 自定义 Vue/Vite/TypeScript UI 表达参考项目风格；
- WebView2 桌面壳负责窗口、托盘、通知和系统集成；
- 通过 REST/GraphQL/WebSocket 控制服务；
- Core 零修改或仅必要补丁；
- 官方 UI 保留为未映射功能回退。

**[已验证事实]** 官方 WPF 与 Core 同进程，因此 A 方案存在界面故障影响录制的结构风险。**[已验证事实]** CLI/Web 已提供独立服务和房间控制接口，支持 B/C 的工程基础。

## 6. 尚未确定或验证的技术问题

1. **[待决策]** 实现使用稳定标签 `v2.20.0` 还是 dev 调研 commit。
2. **[待验证]** 目标 Windows 的完整构建、官方测试和 CLI/Core/Web 运行。
3. **[待验证]** WebView2、静态 UI 注入、托盘、主题和内存。
4. **[待验证]** GUI 关闭/崩溃时录制继续。
5. **[待验证]** 真实 FLV/HLS 样本、断流、下播、磁盘不足和文件保护。
6. **[待验证]** 弹幕 TCP 资源释放、日志轮转和长期 soak。
7. **[待验证]** API 认证、CORS、订阅重连和文件路径安全。
8. **[待决策]** PR812/806/807 是否纳入及补丁顺序。
9. **[待法律确认]** 独立 UI 与 GPL Core 的组合、分发和源码提供方式。
10. **[待决策]** 资源、连续运行、恢复时限和 Windows 支持指标。

## 7. 执行异常与保留记录

- **[已验证事实]** 本机没有 `gh` 命令，首次 GitHub API 调用返回 `command not found`；未安装工具，改用 GitHub REST/raw/WebFetch。
- **[已验证事实]** 部分 raw/Node fetch 出现 TLS/连接中断，以及一次子模块路径 404；改用 GitHub Contents API 和正确子模块仓库后完成关键核实。
- **[已验证事实]** 交付自动核验首轮为 28/29；方案比较报告使用了“待验证”简写，不符合三级证据标记要求。已统一为“待验证事项”，保留首轮失败结果后复验。
- **[已验证事实]** 未发生写入失败、越界写入、源码修改或参考项目修改。
- 首次失败命令输出保留在本次会话工具记录中，没有被后续成功覆盖。

## 8. 边界确认与限制

**[已验证事实]** 本次所有写入均位于 `BiliRecorder/AGENTS.md`、`docs/` 和 `research/`。`project/`、`tests/`、`archives/` 保持为空。

**[已验证事实]** 未修改官方上游、`DouyinLiveRecorder-Desktop`、其他项目或系统配置；未安装依赖、创建虚拟环境、初始化数据库、编写业务代码、开始 UI 开发或访问真实直播服务。

该确认基于本次实际操作记录，未执行全系统差异扫描。

**[待验证事项]** 本次没有构建和运行测试，所有“功能存在”均指源码/配置可见，不是产品稳定性验收。

## 9. 阶段门槛与停止点

- **阶段 0A：PASS。**
- **阶段 0B：未开始 / BLOCKED（等待负责人批准）。**
- **构建、真实录制、代码改造、UI 开发、源码 fork 和分发：未授权。**

本次完成后停止。只有负责人审核并明确批准，才可进入阶段 0B；不得自动进入代码改造阶段。
