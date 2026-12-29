# BiliRecorder 阶段 2 验收矩阵

- 版本：v0.1
- 日期：2026-11-28
- 总体结论：**PARTIAL**（授权组件/集成任务通过；完整 G2 的安装与“壳进程崩溃时正在录制”未执行）
- 说明：PASS 只代表该项实际验证的内容；BLOCKED/未执行不得解释为通过

## 1. 用户阶段 2 任务映射

| # | 任务 | 结论 | 实际验证与限制 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 自定义 Vue UI 原型 | PASS | 五页、主题、搜索、卡片/表格、表单、mock 新增、响应式；lint/typecheck/build 通过；Chrome 13/13 | `ui-e2e-result-final.json`、`ui-build-final.log` |
| 2 | WebView2 桌面壳 | PASS | mock 13/13；真实网关 17/17；托盘、单实例、导航、404、Browser.crash、认证恢复、secret 退出 | `shell-real-gateway-selftest-final.json` |
| 3 |  hardened 安全网关 | PASS | 32/32；随机回环、ACL、Origin/Fetch Metadata、CSRF、CSP、路径、限流、GraphQL WS、崩溃清理 | `gateway-selftest.json` |
| 4 | 官方 WebUI npm 整改 | PASS | lint 0、typecheck、常规/嵌入 build、audit 0、Chrome 页面状态通过；独立提交 | `docs/NPM_REMEDIATION.md`、`npm-final-command-results.json` |
| 5 | 媒体文件保护 | PASS | 12/12；禁覆盖、Remux、探测、完整解码、哈希、原子发布、失败保留、ENOSPC 模拟 | `media-tests-final.txt` |
| 6 | 自动化可靠性 | PASS | 合成流 20/20、300 秒 soak、网络恢复、UI 终止/重启、强杀保留、无孤儿；UI/网关/媒体/桌面壳自动化 | `lifecycle-5min-soak.txt`、各组件结果 |
| 7 | 真实端到端集成 | PASS | WebView2 + 自定义 UI + 真实网关 + 官方 CLI 空状态；首个请求认证、崩溃重连、优雅退出 | `shell-real-gateway-selftest-final.json` |
| 8 | 文档、提交、回滚、哈希 | PASS | 本矩阵、阶段报告、Git/回滚、证据索引、SHA-256、审查包 | `research/stage-2/` |

## 2. 原路线图 G2 门槛

| 编号 | 标准 | 结论 | 说明 |
| --- | --- | --- | --- |
| G2-01 | 安装后首次启动可创建隔离目录 | BLOCKED | 运行时可创建隔离目录，但未制作安装包，未执行安装后首次启动 |
| G2-02 | UI 关闭/崩溃不停止合成流录制，重启可重连 | PARTIAL | 独立 UI 客户端终止期间合成流继续；WebView2 崩溃时真实服务存活；未执行“桌面壳进程崩溃 + 正在写合成流”的单一场景 |
| G2-03 | 服务优雅停止、文件可解码、日志 flush、无孤儿 | PASS | 300 秒 soak、CTRL_BREAK、101/101 日志、FFmpeg 解码、进程清理 |
| G2-04 | 安全网关测试全部通过 | PASS | 32/32 |
| G2-05 | Core 补丁为零或均有证据/回归/回滚 | PASS | 正式 Core 补丁为零；实验 WBI nav 补丁仅在隔离 worktree |
| G2-06 | npm lint/UI 回归后合并 | PASS | 隔离工作树完成并独立提交；正式工作树未合并 |

## 3. 详细验证事实

### 3.1 UI 与桌面

- 自定义 UI 生产构建：46 modules，lint 0，类型检查通过。
- Chrome E2E：13/13，无 console.error/未捕获异常；390px 无横向溢出。
- 真实桌面壳：17/17，`productionGatewayVerified=true`、`realBilibiliVerified=false`。
- WebView2 当前 96 DPI，PerMonitorV2；多 DPI 视觉未执行。

### 3.2 网关与安全

- 32/32，0 FAIL。
- 真实官方 CLI：重复启动拒绝、GraphQL HTTP、legacy `graphql-ws`、UI 快照、优雅停止、网关/Host 崩溃清理。
- 控制文件 Windows DACL 回读：仅当前用户 FullControl。
- symlink `not-created`，仅 junction 实际验证；PNA 提示、多用户和公网未测试。

### 3.3 媒体与生命周期

- 媒体 12/12；源哈希不变、已有目标逐字节保留、临时失败产物保留。
- 合成流 20/20；请求 soak 300 秒、实际 312 秒、60 次 API 采样。
- 优雅文件 SHA-256 `b32b29197c3f75d9ccf256403d4c950c2341aeb41af417d1cb11ed9aa4935e21`。
- 强杀文件 SHA-256 `3735e04918956051a464baf4f37718d31f5a96e1db3d151d5c21b1430624dcc1`。

### 3.4 npm

- lint 0、独立类型检查 0、常规/嵌入 build 0、audit 0。
- 常规 8 个、嵌入 10 个页面状态；18 张截图；无 console.error/失败网络/横向溢出。
- WebUI 提交 `4617d5b…`，根 gitlink `45a8819`。

## 4. 未执行/阻塞

- 安装包、升级/卸载、发布：未执行。
- 真实 B 站、账号、Cookie、真实直播：未授权，BLOCKED。
- 真实磁盘耗尽、断电：未执行；仅 ENOSPC 模拟。
- 多显示器/多 DPI 视觉、长期生产 soak：未执行。
- Windows symlink：权限导致未创建。
- WPF .NET Framework 4.7.2 开发包：BLOCKED。
- UI 历史/文件索引、完整高级设置与官方功能对等：阶段 3/4 范围。

## 5. 结论

**[已验证事实]** 所有本阶段已授权的组件实现、独立提交、真实网关桌面集成和自动化可靠性任务已完成。

**[合理推测]** 该骨架具备进入下一阶段评审的条件，但完整 G2 的安装与真实录制故障场景仍需补充授权和测试。不得据本矩阵自动进入阶段 3 或发布软件。
