# BiliRecorder 0.6.1 独立运行验证报告

- 报告编号：01
- 测试版本：0.6.1（最终重建包）
- 测试日期：2026-12-28（UTC+8）
- 结论：**PASS**（本报告范围内）；真实 B 站与干净物理机场景为 **NOT TESTED / WAITING_FOR_USER_AUTHORIZATION**

## 1. 测试环境

| 项目 | 值 |
| --- | --- |
| 主机 | REDMIBOOKPRO202，Windows（Microsoft Windows NT 10.0.26300.0） |
| 执行环境 | 本机 Windows，PowerShell 7.6.4；安装生命周期脚本在 Windows PowerShell 5.1.26100.10248 下运行 |
| WebView2 Runtime | 159.0.4402.78（WebView2 SDK 1.0.4370.26） |
| Node / .NET / FFmpeg | 随最终包内置：node v24.22.3、.NET 8.0.0、ffmpeg n9.0.2-61-gd59078794d-20261121 |
| 最终安装包 | `final-delivery-v0.6.1\BiliRecorder-Setup-0.6.1.exe`，SHA-256 `D13625EC925D775FE479B740A28096961919A27AF7CD785B902720186AED8197`，387,327,044 字节（由最终源码提交 `30f5572f822c068d31c76463e86ef7f70d58a33a` 构建，manifest 记录构建前源码提交 `7d9d6a5...`，其后为网关修复与测试提交） |
| 最终 ZIP | `final-delivery-v0.6.1\BiliRecorder-0.6.1-win-x64.zip`，SHA-256 `A4831DD62FEF888488A46DBE484C8C63CFF14182A4CA76B64065D761DDFD5E2B`，225,121,910 字节 |
| 最终 TAR | `final-delivery-v0.6.1\BiliRecorder-0.6.1-win-x64.tar`，SHA-256 `38143CF92D23CA80030C07321CDAA07212114E61789134F418CF4A39BDF43245`，553,800,704 字节 |
| 安装隔离副本 | `artifacts\final-install3\`（数据 `artifacts\final-data3\`、快捷方式 `artifacts\final-shortcuts3\`、桌面 `artifacts\final-desktop3\`） |

说明：本报告只使用隔离安装路径与隔离测试数据；未登录/读取真实 B 站账号或 Cookie，未进行真实直播录制，未覆盖 `final-delivery\`（0.5.1 正式目录），未执行 GitHub 发布，未做 Authenticode 付费签名。

## 2. 测试步骤与实际结果

### 2.1 最终 Setup 静默安装到全新隔离目录

- 实际操作：执行 `BiliRecorder-Setup-0.6.1.exe /silent /install=C:\...\artifacts\final-install3 /data=... /shortcuts=... /desktop=... /noregister /nolaunch`。
- 预期：退出码 0；生成 `current.json`；版本为 0.6.1；WebView2 状态为 PRESENT；安装文件完整。
- 实际：退出码 0；`current.json` 中 `version=0.6.1`、`webView2.status=PRESENT`、`detectedBy=machine32:159.0.4402.78`；安装版 `gateway.js` 与最终源码 SHA-256 一致（`73F5CFA7859E9DEEDE92EB20F785EDA4B13859267F02F59A3FE6847F58ED4B2A`）；安装目录存在 `app\0.6.1\birecorder-shell\birecorder-shell.exe`、`birecorder-gateway\gateway.js`、`backend\BililiveRecorder.Cli.dll`、`runtime\node.exe`、`runtime\dotnet.exe`、`runtime\ffmpeg\ffmpeg.exe`、`birecorder-ui\dist-gateway\`。
- 结果：**PASS**
- 证据：`artifacts\final-install3\current.json`；最终安装生命周期完整结果见报告 05 / `artifacts\installer-acceptance-final4\installer-results.json`。

### 2.2 不依赖开发目录的独立网关启动验证

- 实际操作：仅使用安装目录 `artifacts\final-install3\app\0.6.1\` 内的 `runtime\node.exe`、`birecorder-gateway\gateway.js`、`birecorder-ui\dist-gateway`、`backend\BililiveRecorder.Cli.dll`、`runtime\dotnet.exe` 启动网关（排除 `project\` 与 `experiments\` 开发路径依赖），等待 `gateway-ready`，检查 `/health`、`/ui/`、未认证 `/api/v1/status`，再认证调用 `/__shutdown`。
- 预期：`/health` 200；`/ui/` 200 且为 HTML；未认证 API 返回 401；首次启动创建 `birecorder.db` 与 `migration-v1-report.json`；关闭接口 200 且网关进程在秒级退出。
- 实际：
  - `gatewayHealthy=true`，`healthStatus=200`
  - `uiStatus=200`，`uiContainsHtml=true`
  - `unauthStatus=401`
  - `shutdownStatus=200`，`gatewayExitObserved=true`，`shutdownElapsedMs=2233`
  - `databaseCreated=true`，`migrationReport=true`
- 结果：**PASS**
- 证据：`artifacts\final-standalone-verification.json`（`testedUtc=2026-12-28T12:15:55Z`，`setupSha256=D13625EC...`）；运行日志 `artifacts\final-standalone-logs3\gateway-events.jsonl`；隔离运行时 `artifacts\final-standalone-runtime3\`。

### 2.3 进程退出及时性修复的回归验证

- 发现：早前实际 WebView2 关闭测试中，网关日志已记录 `gateway-close-complete`，但 node 进程仍残留约 16 秒，桌面壳报 `adopted-gateway-shutdown-timeout`；根因是 HTTP `/__shutdown` 路径直接调用 `closeGateway`，清理完成后未显式退出，被回环 keep-alive 句柄延迟进程终止。
- 修复：`project\birecorder-gateway\src\gateway.js` 支持 `onHttpShutdown` 回调；CLI `gateway.js` 将其接入统一 `stop()`，在 `gateway.close` 清理完成后 `process.exit(code)`。随后在最终安装验收的真实 selftest 失败中又发现启动窗口竞态：会话文件在 `createGateway` 完成 ACL 加固前已可见，此时到达的 `/__shutdown` 因 `stop` 尚未赋值被静默忽略，导致 selftest 子进程/重启后的网关卡留。已增加 `shutdownRequestedDuringStartup` 队列并在 `stop` 就绪后立即执行（提交 `30f5572`）；新增第二个真实 CLI 回归测试覆盖“会话文件刚可见即请求关闭”。
- 回归：`test\shutdown-exit.test.mjs` 2/2 PASS（真实 CLI 启动、就绪后与启动窗口内认证 `/__shutdown`、断言退出且退出码 0）；最终全量网关测试 **58/58 PASS**（`artifacts\acceptance-060\gateway-tests-final5.log`，duration 85.5s）。
- 修复后最终安装版实测：关闭窗口后 Shell 于 20:18:12.700 发起退出请求，20:18:16.391 观察到网关与后端退出、Shell 正常退出码 0，总耗时约 3.69 秒，未再出现 20 秒超时；进程列表 0 残留。
- 结果：**PASS**
- 证据：`artifacts\acceptance-060\gateway-tests-final5.log`、`artifacts\acceptance-060\shutdown-exit-test2.log`、`research\stage-2\logs\shell-ux-20261228-201801-53832.log`。

### 2.4 版本号一致性

- 实际：最终包 manifest `version=0.6.1`；安装 `current.json` 为 0.6.1；桌面 UI 显示 `v0.6.1`；关于页显示应用版本 `v0.6.1`；Setup 内嵌 ZIP SHA-256 与独立计算的 ZIP 哈希一致（`A4831DD6...`）。
- 结果：**PASS**
- 证据：`project\birecorder-installer\.staging\BiliRecorder-0.6.1-final\manifest.json`、`artifacts\final-install3\current.json`、`artifacts\setup-final3-build.log`、`artifacts\package-final3-build.log`（最终实际值见报告 07）。

## 3. 未验证项与风险

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 真实 B 站账号/Cookie/直播录制 | WAITING_FOR_USER_AUTHORIZATION | 授权边界禁止；所有模拟、Mock 与源码验证不冒充真实 B 站验证 |
| 干净物理 Windows 机器/其他系统语言环境 | NOT TESTED | 当前在同一 Windows 主机隔离安装路径验证，未验证未安装开发工具的全新系统 |
| Authenticode 数字签名 | NOT TESTED（未执行，非缺陷） | 用户明确不授权付费签名操作 |
| GitHub 正式发布 | NOT TESTED（禁止） | 不执行对外发布 |
| 24 小时连续 soak | NOT TESTED（本包已做 900 秒增强短时 soak，见报告 04） | 不得将短时测试写成 24 小时 PASS |
| 真实物理断网、真实磁盘耗尽 | NOT TESTED | 使用 Mock 流暂停/恢复、隔离磁盘空间不足注入与 ACL 拒绝进行替代验证 |

## 4. 结论边界

0.6.1 最终重建安装包可以在隔离路径完成安装、独立启动、健康检查、UI 静态资源加载、未认证访问拒绝、数据库迁移与快速正常退出。该结论不包含真实 B 站生产录制，也不等于 24 小时稳定性验收通过；完整日常使用验收结论见报告 08。