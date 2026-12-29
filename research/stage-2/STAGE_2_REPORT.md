# BiliRecorder 阶段 2 产品基础骨架与风险收口报告

- 版本：v0.1
- 日期：2026-11-28
- 阶段：2
- 总体结论：**授权范围 PASS；完整 G2/生产验收 PARTIAL**
- 停止点：提交负责人和 ChatGPT 审查；不进入阶段 3，不发布，不推送公开远程

## 1. 执行摘要

**[已验证事实]** 本阶段已完成自定义 Vue 3/Vite/TypeScript 五页原型、WinForms/WebView2 桌面壳、正式本地安全网关、BackendHost、UI API 适配器、媒体保护管线和官方 WebUI npm 整改。自定义 UI 已在真实 WebView2 中经认证连接真实安全网关与官方 v2.20.0 CLI 空状态 API。

**[已验证事实]** 最终组件与集成结果：自定义 UI 13/13、媒体 12/12、网关 32/32、真实桌面壳 17/17、合成流 20/20（含 300 秒 soak 和网络中断恢复）、官方 WebUI 常规/嵌入浏览器页面状态全部通过。

**[已验证事实]** 正式 `project/BililiveRecorder` 工作树仍为 `birecorder/stage-1`，HEAD `a27640a33bcc35e09c76111c14e1d3627805e483`，工作树干净。官方核心没有本阶段修改；合成流实验补丁仍仅位于独立 worktree。

**[待验证/未执行]** 生产安装包、升级/卸载、真实 B 站账号/Cookie/直播、真实磁盘耗尽、断电、多显示器/多 DPI 视觉、数小时至数天生产 soak 和 GPL 分发合规未完成。因此不得把本报告解释为完整 G2 或生产发布通过。

## 2. 基线与工作树

| 项目 | 值 |
| --- | --- |
| 上游 | `BililiveRecorder/BililiveRecorder` |
| 标签/版本 | `v2.20.0` |
| 上游 commit | `a27640a33bcc35e09c76111c14e1d3627805e483` |
| WebUI 原子模块 | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` |
| test-data 子模块 | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` |
| 正式源码分支 | `birecorder/stage-1`，未修改 |
| 根仓库分支 | `stage-2` |
| npm 隔离分支 | `stage-2/npm-upgrade` |
| 合成流实验分支 | `experiment/synthetic-stream`，仅 WBI nav 指向本地 mock |

工具链：Windows x64、Node `v24.22.3`、npm `11.19.1`、Chrome `158.0.8127.37`、.NET SDK 8.0.100/运行时 8.0.14、Vite 7.1.5（自定义 UI）/8.4.0（官方 WebUI）。

## 3. 任务完成情况

### 3.1 自定义 Vue UI：PASS

实现直播间、录制历史、录制库、运行日志、设置五页，语义 token、浅色/深色/跟随系统、响应式侧栏、卡片/表格、搜索筛选、表单校验、通知和确认对话框。默认 mock 包与真实网关包明确分离。

- ESLint：0 error、0 warning；
- 类型检查与生产构建：通过；
- Chrome 生产构建回归：13/13 PASS；
- `npm run build:gateway`：通过，生成 `dist-gateway`；
- 真实 WebView2 首屏认证：PASS。

证据：`ui-e2e-result-final.json`、`ui-build-final.log`、`ui-build-gateway-final.log`、`shell-real-gateway-selftest-final.json`。

### 3.2 WebView2 桌面壳：PASS

实现托盘驻留、窗口恢复、单实例、外部导航阻断、404 重连、真实 `Browser.crash` 恢复、WebView2 初始化失败隔离、PerMonitorV2 和正常退出 secret 管道。

- 隔离 mock 网关：13/13 PASS；
- 真实网关 + 官方 CLI + 自定义 UI：17/17 PASS；
- 当前显示器 96 DPI；
- 最终测试后无遗留网关/后端进程。

证据：`shell-selftest-05.json`、`shell-real-gateway-selftest-final.json`。

### 3.3 安全网关：PASS

实现随机回环端口、256 位随机凭据、ACL 控制文件、精确 Origin/Fetch Metadata、CSRF、CSP nonce、静态遍历/junction/symlink 检查、文件接口默认拒绝、响应脱敏、请求/响应/并发/WS/速率限制、GraphQL HTTP/WS、BackendHost 监控与 Job Object 清理。

- BackendHost Release 构建：0 warning、0 error；
- JavaScript 语法检查：14 个文件通过；
- 网关回归：32/32 PASS；
- 真实官方 CLI 快照、GraphQL HTTP/legacy WS、网关/Host 崩溃清理：PASS；
- WebSocket 出站 mutation 不再被响应脱敏破坏。

证据：`gateway-build-final.log`、`gateway-check-final.log`、`gateway-selftest.json`。

### 3.4 官方 WebUI npm 整改：PASS

在隔离工作树完成依赖升级、26 errors/2 warnings 源码整改、独立类型检查、常规/嵌入构建、audit 和 Chrome UI 回归。

- lint：0 problems；
- audit：0 个各级别漏洞；
- 常规与嵌入 build：退出码 0；
- 浏览器回归：常规 8 个、嵌入 10 个页面状态 PASS，18 张截图；
- WebUI 子模块提交：`4617d5b1a36467912ffda74a1522a60c0cead418`；
- 隔离根工作树 gitlink 提交：`45a8819`；
- 正式工作树未改。

证据：`docs/NPM_REMEDIATION.md`、`tests/stage-2/npm-ui/npm-final-command-results.json`、`npm-final-ui-regression.json`。

### 3.5 媒体文件保护：PASS

实现只读源、FFmpeg `-n`、stream copy、容器/轨道/完整解码、源 SHA-256 复核、同卷 hardlink 原子发布、目标锁、陈旧锁恢复和失败清单。

- 自动化：12/12 PASS，独立复跑通过；
- 覆盖成功、非法输入、禁覆盖、并发、真实 taskkill、ENOSPC 模拟、无音频策略、截断输出、提交前目标竞态和同路径保护；
- 未删除或覆盖原始录制文件。

证据：`media-tests-final.txt`、`docs/MEDIA_PIPELINE.md`。

### 3.6 可靠性与集成：PASS（授权范围）

- 30 秒合成流：最终 19/19 PASS；
- 300 秒 soak：20/20 PASS，实际 312 秒、60 次 API 采样，文件 819657 → 25049097 字节；
- 优雅停止：退出码 0、101/101 有效 JSON、文件完整解码；
- 强杀：文件保留、16/16 有效 JSON、无优雅停止标记；
- 网络中断/恢复：文件继续增长；
- 无孤儿进程；
- 真实磁盘耗尽仅模拟 ENOSPC；断电、真实 B 站和长期生产 soak 未执行。

证据：`lifecycle-5min-soak.txt`、`lifecycle-2026-11-28T13-51-19-296Z-result.json`、`docs/LIFECYCLE_RELIABILITY.md`。

## 4. Git 提交与回滚

根仓库阶段 2 提交：

| 提交 | 内容 |
| --- | --- |
| `96c4466` | 自定义 Vue UI 原型与设计文档 |
| `a41e8d7` | 解耦 WebView2 桌面壳 |
| `96398b1` | 媒体保护管线 |
| `dbcfcdf` | 合成流生命周期、soak 与阶段 2 工作规范 |
| `eed8cd2` | 安全网关、控制文件、UI 适配器与 BackendHost |
| `87e4dbd` | 桌面壳真实网关认证/关闭/恢复集成 |
| `fd390fa` | 自定义 UI 非 mock 网关构建模式 |

npm 隔离提交：`4617d5b`（WebUI 子模块）、`45a8819`（工作树 gitlink）。

每个提交均可独立 revert；npm 回滚必须先 revert 根 gitlink，再 revert 子模块。正式上游工作树未改，不涉及核心回滚。详细命令见 `GIT_ROLLBACK.md`。

## 5. 失败与修复记录

未删除或覆盖失败证据：

1. 自定义 UI Agent 因上游推理服务 400 中断；主 Agent 接管源码和验证。
2. UI 首次 E2E 发现原生表单校验抢先拦截，添加 `novalidate` 统一应用层校验；失败 JSON/截图保留。
3. 主题首次快照覆盖本地系统主题偏好，已修复并加入持久化回归。
4. 网关 Agent 因重试耗尽失败；独立审查发现并修复桌面入口、bootstrap/控制凭据、shutdown 协议、WS 出站脱敏和官方 WebUI base 路径问题。
5. 网关扩展测试首次 30/31：测试客户端 DELETE 缺少 Content-Length，HTTP 解析器额外产生 400；适配器实际返回 403。修正客户端后 32/32。
6. 真实桌面壳首次因命名管道前缀被误判为非法文件名字符而失败，服务保持可接管；使用完整管道路径和 ACL secret 正常清理，无遗留进程。
7. 真实桌面壳第二次因 Origin 尾部斜杠和 WebView2 诊断 JSON 双重编码失败。
8. 真实桌面壳第三次发现同源 GET 默认不带 Origin；网关接受精确 Origin 或 `Sec-Fetch-Site: same-origin`，外部/缺失元数据仍拒绝。最终 17/17。
9. npm Agent 第一次因上游服务失败中断；独立审查确认 lint 未修复且无提交，随后重新完成整改。
10. npm lint/typecheck/浏览器测试 harness 的早期失败均保留在 `npm-final-*` 日志和 JSON。

## 6. 未解决风险与证据缺口

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 生产安装/升级/卸载 | 未执行 | 没有安装包、WebView2 运行时检测或发布产物 |
| 真实 B 站服务 | BLOCKED（未授权） | 无真实账号、Cookie、房间或媒体流 |
| 真实磁盘耗尽/断电 | 未执行 | 仅 ENOSPC 模拟与进程强杀 |
| 长时生产 soak | 未执行 | 仅 300 秒合成流 |
| 多 DPI/多显示器 | 部分验证 | PerMonitorV2 + 当前 96 DPI；视觉未比对 |
| Windows 符号链接 | 部分验证 | junction 通过；symlink 因权限未创建 |
| UI 功能对等 | PARTIAL | 历史/文件索引和高级设置未接入完整业务闭环 |
| 官方 WebUI 嵌入宿主 | PARTIAL | 隔离构建/根路径浏览器通过；file://、WPF/WebView2 实际宿主未验证 |
| WPF 完整构建 | BLOCKED | 缺 .NET Framework 4.7.2 引用程序集 |
| GPL/分发 | 待审查 | 未发布、未决定 UI 许可证或分发方式 |

## 7. 证据与哈希

- 验收矩阵：`research/stage-2/ACCEPTANCE_MATRIX.md`
- Git/回滚：`research/stage-2/GIT_ROLLBACK.md`
- 证据索引：`research/stage-2/EVIDENCE_INDEX.md`
- SHA-256：`research/stage-2/SHA256SUMS.txt`
- 审查包：`research/stage-2/CHATGPT_REVIEW_PACKET.md`

哈希清单只覆盖明确列出的文件，不把 `.git`、`node_modules`、缓存或全部运行目录当作交付证据。

## 8. 停止点

本阶段到此停止。提交负责人和 ChatGPT 审查；不自动进入阶段 3，不开始全面正式功能开发，不推送公开远程，不发布或分发软件。
