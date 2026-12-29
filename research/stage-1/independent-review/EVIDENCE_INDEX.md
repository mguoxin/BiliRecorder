# BiliRecorder 阶段 1 独立审查证据索引

- 日期：2026-11-28
- 范围：仅索引，不代表审查通过
- 原始材料均未修改；新增文件仅位于 `research/stage-1/independent-review/`

## 1. Git 与基线

| 证据 | 路径 | 用途 |
| --- | --- | --- |
| Git 状态采集 | `GIT_EVIDENCE.txt` | 根仓库、正式源码、实验 worktree、子模块、提交 63f7caf 文件清单 |
| 阶段 1 总报告 | `../STAGE_1_REPORT.md` | 待审查的阶段结论 |
| 正式基线关键文件哈希 | `../formal-baseline-key-files.sha256` | v2.20.0 关键文件完整性 |

## 2. B/C 原型

| 证据 | 路径 | 用途 |
| --- | --- | --- |
| B 原型源码 | `../../../project/prototypes/webview2/Program.cs` | WebView2、导航、窗口、内存、退出逻辑 |
| B 原型项目 | `../../../project/prototypes/webview2/WebView2Prototype.csproj` | 目标框架与 WebView2 SDK |
| B 最终日志 | `../logs/36-webview2-stage1-run-final5.txt` | 最终运行时间线 |
| B 结果 JSON | `../logs/23-webview2-stage1-results.json` | PID、API、导航、内存、退出 |
| C 原型源码 | `../../../project/prototypes/pyside/app.py` | Qt UI、API、托盘、CTRL_BREAK |
| C 最终日志 | `../logs/pyside6-selftest-final.txt` | 12 项检查与退出 |
| C 结果 JSON | `../logs/pyside6-selftest-final.json` | 内存、启动、关闭/重连、退出 |
| B/C 指标汇总 | `../ui-comparison-metrics.json` | 阶段 1 汇总，需与原始日志交叉核对 |

## 3. 生命周期

| 证据 | 路径 | 用途 |
| --- | --- | --- |
| 主测试脚本 | `../../../project/prototypes/lifecycle/run-lifecycle.js` | mock、合成流、UI 客户端、优雅/强杀流程 |
| UI 客户端 | `../../../project/prototypes/lifecycle/ui-client.js` | 独立 API 客户端 |
| 控制台信号宿主 | `../../../project/prototypes/lifecycle/Program.cs` | CTRL_BREAK 发送与退出记录 |
| 最终结果 JSON | `../logs/lifecycle-2026-11-28T11-44-40-354Z-result.json` | 18 项检查、PID、文件、哈希 |
| 优雅场景 JSON | `../logs/lifecycle-2026-11-28T11-44-40-354Z-graceful-scenario.json` | 文件增长、UI 退出/重启、CTRL_BREAK |
| 强杀场景 JSON | `../logs/lifecycle-2026-11-28T11-44-40-354Z-crash-scenario.json` | 强杀、文件保留、FFmpeg 校验 |
| 最终核对 | `../logs/lifecycle-final-verification.txt` | 进程、媒体、网络边界汇总 |

## 4. API 安全

| 证据 | 路径 | 用途 |
| --- | --- | --- |
| 网关源码 | `../../../project/prototypes/security-gateway/secure-gateway.mjs` | 令牌、Origin、CSRF、脱敏、文件拒绝、关闭 |
| 自测结果 | `../logs/18-security-gateway-selftest.json` | 9 项请求/响应 |
| 事件日志 | `../logs/19-security-gateway-events.json` | 请求元数据与关闭 |
| 自测文本 | `../logs/21-security-gateway-selftest-full.txt` | 完整响应与执行顺序 |

## 5. 媒体管线

| 证据 | 路径 | 用途 |
| --- | --- | --- |
| 原型源码 | `../../../project/prototypes/media-pipeline/secure-remux.mjs` | 禁覆盖、临时文件、探测、解码、原子提交 |
| 最终测试日志 | `../logs/16-media-pipeline-tests-final.txt` | 成功/非法输入/禁覆盖 |
| 成功清单 | `../runtime/media3/sample-safe.1795865447565.4328.manifest.json` | 源哈希、退出码、最终哈希 |
| 非法输入清单 | `../runtime/media3/invalid-safe.1795865448014.27420.manifest.json` | 失败与源哈希 |
| 禁覆盖清单 | `../runtime/media3/sample-safe.1795865448288.40456.manifest.json` | 目标已存在拒绝 |

## 6. npm 整改

| 证据 | 路径 | 用途 |
| --- | --- | --- |
| 升级前 package.json | `../logs/npm-upgrade-before-package.json` | 与正式 WebUI 一致 |
| 升级后 package.json | `../logs/npm-upgrade-after-package.json` | 目标版本 |
| 升级前 lock | `../logs/npm-upgrade-before-package-lock.json` | 正式基线 lock |
| 升级后 lock | `../logs/npm-upgrade-after-package-lock.json` | 隔离实验 lock |
| 升级前 audit | `../logs/npm-upgrade-01-baseline-audit.json` | 15 项漏洞 |
| 升级后 audit | `../logs/npm-upgrade-20-after-audit.json` | 0 项漏洞 |
| 审计汇总 | `../logs/npm-upgrade-31-audit-summary.json` | 前后对比 |
| 干净构建 | `../logs/npm-upgrade-26-clean-build.txt` | 类型检查与 Vite 构建通过 |
| ESLint 输出 | `../logs/npm-upgrade-24-eslint-check.txt` | 26 errors、2 warnings |

## 7. 哈希与完整性

| 证据 | 路径 | 用途 |
| --- | --- | --- |
| 原 2338 项清单 | `../SHA256SUMS.txt` | 阶段 1 自哈希清单 |
| 独立复验输出 | `HASH_VERIFY.txt` | 2338 项全部 OK |
| 复验摘要 | `HASH_VERIFY_SUMMARY.txt` | 退出码与行数 |
| 覆盖分析 | `HASH_MANIFEST_ANALYSIS.json` | 重复、缺失、分类、缓存噪声 |
| 关键文件哈希 | `KEY_SHA256SUMS.txt` | 原型、脚本、结果、npm 与媒体清单 |

## 8. 审查入口

主审查包：`CHATGPT_STAGE_1_REVIEW_PACKET.md`。

建议先看主审查包第 9、12、13 节，再按上表抽查原始证据。
