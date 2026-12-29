# BiliRecorder 阶段 0B 技术验证与验收报告

- 版本：v0.1
- 日期：2026-11-28
- 授权：阶段 0B 基线集成与 UI 技术路线可行性验证
- 总体结论：**授权范围内工作已执行；G0B 未全部通过，状态为 BLOCKED / PARTIAL**
- 停止点：等待 ChatGPT 独立审查与负责人批准；不进入阶段 1

## 1. 执行摘要

**[已验证事实]** 官方 v2.20.0 已固定到隔离实验目录，commit `a27640a33bcc35e09c76111c14e1d3627805e483`，子模块为 test-data `28aa6c68ae6abf3242e42db703ef1676ecbb22fd`、WebUI `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`。

**[已验证事实]** 官方 WebUI 构建、类型检查、CLI/Core/Web 构建、Debug/Release 现有测试、空房间 CLI/Web API、GraphQL WebSocket、静态 UI 覆盖和客户端进程隔离均已验证。

**[已验证事实]** WPF 构建缺少 .NET Framework 4.7.2 引用程序集；真实房间配置会触发硬编码 Bilibili WBI 请求；真实直播样本本阶段未授权。因此 G0B 不能标记 PASS。

**[合理推测]** 推荐继续以 **WebView2 + Vue 自定义 UI + 官方 CLI/Core/Web 独立服务** 作为阶段 1 候选路线，但最终选型必须经 ChatGPT 独立审查和负责人批准。

## 2. 授权执行优先级

| 顺序 | 授权任务 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | 获取并固定 v2.20.0 | PASS | `logs/01-clone.txt`、`02-baseline.txt`、`baseline-key-files.sha256` |
| 2 | 检查构建环境 | PASS | `logs/00-environment.txt`、`10-dotnet-sdk-install.txt` |
| 3 | 官方构建和现有测试 | PARTIAL | CLI/WebUI/测试通过；WPF BLOCKED，见 BUILD_AND_TEST.md |
| 4 | CLI、Core、Web API | PARTIAL | 空房间/API/静态资源通过；真实房间配置 BLOCKED |
| 5 | WPF、WebView2、PySide6 比较 | PASS | UI_FEASIBILITY.md |
| 6 | UI 与录制服务隔离 | PASS（客户端级） | CLI_WEB_API_VALIDATION.md |
| 7 | 媒体兼容性调查 | PARTIAL | 离线 Remux 完成；输出有效性验证失败 |
| 8 | 最终技术路线建议 | PASS（建议，待审查） | 本报告第 7 节 |

## 3. G0B 验收映射

| 编号 | 原始标准 | 结论 | 说明 |
| --- | --- | --- | --- |
| G0B-01 | 获批基线完整构建，官方测试通过 | BLOCKED | CLI/Core/Web 构建和测试通过；WPF 缺 4.7.2 开发包 |
| G0B-02 | CLI/Core/Web 启动、停止、房间配置和状态接口实测 | PARTIAL / BLOCKED | 空房间启动、API 和进程终止通过；优雅停止未验证；成功房间配置被硬编码 WBI 外部请求阻塞 |
| G0B-03 | 至少一种获准真实或可追踪媒体样本完成录制、收尾和播放 | BLOCKED | 本阶段禁止真实样本；仅有离线 Remux，且输出自读失败 |
| G0B-04 | 断流、下播、工具失败、磁盘不足和进程终止行为有记录 | BLOCKED | 未进行真实/合成录制；仅客户端终止与媒体工具失败有记录 |
| G0B-05 | 原始文件保护、防覆盖和转换失败保留原件测试通过 | PARTIAL | Remux 前后源 FLV 哈希不变；未覆盖录制异常和完整文件管理 |
| G0B-06 | 资源、连续运行、中断次数和恢复时限冻结并测量 | BLOCKED | 未进行长期 soak，指标未冻结 |
| G0B-07 | WebUI 注入、WebView2、认证和文件接口安全验证 | PARTIAL | 物理 wwwroot 覆盖、SPA/资源通过；WebView2 实际窗口和认证安全未完成 |
| G0B-08 | 补丁优先级、分支模型、回退标签和合规方案获负责人批准 | BLOCKED | 已有候选方案，待 ChatGPT 审查和负责人批准 |

**总体门槛：未通过。** 不得以 CLI 构建或单元测试通过替代真实录制、WPF、媒体有效性和长期稳定性验收。

## 4. 已验证事实

### 4.1 基线与环境

- v2.20.0 克隆、分支和子模块固定成功；官方跟踪文件未修改。
- 本地 .NET SDK 8.0.100 安装经负责人批准，未改全局环境。
- WebView2 Runtime 158.0.4370.45 已存在；参考环境静态包含 PySide6 6.12.0。
- 官方 WebUI 构建产物约 1.5MB，npm 依赖目录约 296MB，本地 SDK 约 719MB。

### 4.2 构建与测试

- WebUI：`npm ci`、Vite build、`vue-tsc --noEmit` 通过。
- CLI：Debug 构建 0 警告、0 错误。
- 测试：Flv 51、Core net48 154、Core net8 154、Web 7，均 0 失败；Core manual test 各跳过 1 项。
- 官方主仓库和 WebUI 子模块工作树干净。

### 4.3 API 与隔离

- `/api/version` 返回 2.20.0 和正确 SHA。
- `/api/room` 空数组、非法 roomId 400、文件浏览器 200。
- `/ui/`、SPA 深链、JS 资源、物理 wwwroot 覆盖均 200。
- GraphQL HTTP introspection 200；WebSocket 使用 `graphql-ws` 收到 ack。
- 两个独立客户端被终止后，CLI PID 和 API 仍存活。
- 实验端口 17654、2356、8765 均已清理，本地 build server 已关闭。

## 5. 发现的问题与风险

1. **[已验证事实]** WPF 构建缺 .NET Framework 4.7.2 引用程序集，未授权安装开发包。
2. **[已验证事实]** `GET /swagger/v1/swagger.json` 返回 500，endpoint middleware 异常。
3. **[已验证事实]** 默认 CORS 允许任意 Origin 并带 credentials；本次仅回环绑定，非本机访问前必须收紧。
4. **[已验证事实]** GraphQL schema 的 `subscriptionType` 为 null，实际订阅能力待验证。
5. **[已验证事实]** `HttpApiClient.UpdateWbiKeyAsync` 硬编码访问 `https://api.bilibili.com/x/web-interface/nav`，因此仅靠 `LiveApiHost` 无法完全离线模拟真实房间配置。
6. **[已验证事实]** miniffmpeg Remux 退出码 0，但普通 MP4 和 faststart MP4 均无法被同一工具重新读取；源 FLV 哈希不变。
7. **[已验证事实]** npm audit 15 个漏洞（10 moderate、5 high），未自动修复。
8. **[已验证事实]** NuGet 首次还原多次超时；narrowing RID 后构建成功，说明官方默认多 RID 还原对当前网络不稳健。

## 6. 失败与异常记录

- `gh` 不可用，改用 GitHub API/raw/WebFetch。
- dotnet-install.ps1 首次 curl 下载失败，PowerShell 重试成功。
- C# 首次构建 NuGet 超时并尝试多平台 runtime pack，停止后 narrowing 成功。
- `dotnet test --ignore-failed-sources` 参数错误，未执行测试。
- Debug/Release 并行构建发生文件争用，串行重跑通过。
- WPF 首次 MSBuild 参数被 Git Bash 路径转换，修正后得到缺引用程序集错误。
- CLI 首次绑定参数格式错误，回退 2356；改完整 URL 后成功。
- GraphQL WebSocket 首次协议错误，改 `graphql-ws` 后成功。
- 媒体独立播放验证中，browser-use 无法访问回环服务，Edge 无头加载 `ERR_ABORTED`，未获得播放结论。
- 最终报告标签检查首轮发现 BUILD_AND_TEST.md 缺“合理推测”、STAGE_0B_REPORT.md 缺“待验证事项”；已补齐并保留首轮失败结果。

所有失败日志均保留，没有删除或覆盖有价值的失败证据。

## 7. 推荐技术路线

**[合理推测]** 推荐方案 B：

- 官方 CLI 独立进程运行 Core/Web；
- Vue/Vite/TypeScript 自定义 WebUI，使用参考项目视觉规范；
- WebView2 桌面壳负责窗口、托盘、通知和主题；
- REST/GraphQL/WebSocket 作为唯一控制边界；
- 官方 WPF/WebUI 保留为功能回退；
- Core 保持零修改或仅必要补丁。

理由：CLI/Web 已构建并通过测试；物理 wwwroot 覆盖和 API 已验证；进程隔离符合录制稳定目标；不引入 Python/PySide6 双运行时。

**[待决策事项]** 该推荐不构成最终选型。ChatGPT 独立审查和负责人批准尚未执行。

## 8. 下一阶段前必须解决

**[待验证事项]** 以下问题在完成验证和负责人批准前，不得作为已解决结论：

1. WPF 4.7.2 开发包或明确放弃 WPF 构建验收。
2. 真实/合成直播样本授权与媒体有效验证工具。
3. 成功房间配置的离线 mock 方案，避免硬编码 WBI 外网请求。
4. 断流、下播、磁盘不足、进程终止、GUI 退出和文件保护测试。
5. 长期 soak 与资源指标冻结。
6. Swagger、CORS、认证、GraphQL 订阅和 WebView2 安全验证。
7. npm 漏洞、PR812 补丁和上游分支/补丁/回滚方案审批。
8. GPL 组合与分发合规审查。

## 9. 边界确认

本次未修改官方上游远程仓库、DouyinLiveRecorder-Desktop、其他项目或系统配置；未使用真实账号、Cookie 或直播服务；未开始正式 UI 或业务代码开发。仅在 BiliRecorder 隔离实验目录生成源码副本、本地 SDK、依赖、构建产物、测试辅助脚本、日志和报告。

阶段 0B 授权到此结束。现停止，等待 ChatGPT 独立审查，再由负责人决定是否批准阶段 1 和正式开发授权。
