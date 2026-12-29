# STAGE_0B2_WEBVIEW2_PROTOTYPE.md

- 版本：v0.1
- 日期：2026-11-28
- 任务：P0-02 WebView2 桌面原型验证
- 范围：最小原型，不是正式 UI 开发

## 1. 结论

**[已验证事实]** WebView2 最小原型成功加载官方 WebUI、访问同源 API、阻断外部顶层导航、关闭窗口后保持 CLI 服务、重开窗口后恢复 API，并在原型退出时关闭服务端口。

**[合理推测]** WebView2 + Vue 路线在桌面壳、官方 API 和进程隔离方面可行，可作为阶段 1 候选。

**[待验证事项]** 真实录制文件持续增长、优雅 Ctrl+C 收尾、托盘/通知、主题、高 DPI、打包和正式错误恢复尚未验证。

## 2. 依赖与环境

**[已验证事实]** WebView2 Runtime `158.0.4370.45` 已安装。

**[已验证事实]** 经负责人批准，在隔离原型项目本地还原 `Microsoft.Web.WebView2 1.0.4370.26`，NuGet 包约 9.8MB；未修改全局环境。

**[已验证事实]** 原型目标为 `net8.0-windows` WinForms + WebView2，使用项目本地 .NET SDK 8.0.100。

## 3. 原型结构

**[已验证事实]** 原型位于 `experiments/0b2/webview2-prototype`：

- 启动官方 CLI `portable`，空房间集合；
- 由原型选择随机回环端口；
- WebView2 仅允许 `http://127.0.0.1:<port>` 同源导航；
- 页面加载 `/ui/`；
- 窗口关闭时隐藏并释放 WebView2，CLI 继续运行；
- 重开时重新初始化 WebView2；
- 原型正常退出时终止 CLI 并确认端口关闭；
- 记录服务 PID、导航、API、窗口和退出事件。

## 4. 失败与修正

**[已验证事实]** 首次运行 WebView2 初始化失败：`RPC_E_CHANGED_MODE (0x80010106)`。

**[已验证事实]** 顶层异步 Main 导致线程为 MTA；改为显式 `[STAThread]` 同步 Main 后成功。

**[已验证事实]** `ExecuteScriptAsync` 的原始返回值记录为 `"{}"`，改为通过页面 `DocumentTitle` 读取 fetch 结果后取得版本 JSON 与静态状态码。

**[已验证事实]** 构建存在 `WindowsBase 4.0.0.0` 与 `5.0.0.0` 冲突警告，选择 4.0.0.0；原型运行成功，但打包时仍需复核。

## 5. 最终运行结果

最终运行服务 PID：`42580`，端口 `8427`。

| 验证项 | 结果 |
| --- | --- |
| WebView2 初始化 | PASS |
| 官方 `/ui/` 加载 | PASS，HTTP 200 |
| SPA 客户端路由 | PASS，进入 `/ui/recorder/local` |
| 静态资源 fetch | PASS，`STATIC-200` |
| 同源 API fetch | PASS，返回版本 2.20.0 JSON |
| 外部 `https://example.com/` 导航 | PASS，`allowed=false, cancelled=true` |
| 窗口关闭 | PASS，窗口隐藏，服务存活，API 200 |
| 窗口重开 | PASS，WebView2 重新初始化，API 返回 2.20.0 |
| 原型退出 | PASS，服务进程结束，端口关闭 |

**[已验证事实]** 日志见 `logs/16-webview2-run-title.txt` 和 `logs/webview2-prototype-results.json`。

## 6. 限制

**[待验证事项]** 原型退出使用 `Process.Kill()` 关闭无房间 CLI，证明了服务进程和端口被关闭，但未证明真实录制中的优雅 Ctrl+C、文件封口和日志 flush。

**[待验证事项]** 未测试真实录制期间 GUI 崩溃、WebView2 子进程崩溃、托盘、通知、主题、高 DPI 和正式打包。

**[待验证事项]** 随机端口由原型自行选择，官方 CLI 本身没有随机端口机制；生产实现需保留该外层职责并处理端口竞争。

## 7. 对技术路线的影响

**[合理推测]** 原型证明官方 WebUI 与 WebView2 的组合可行，且窗口生命周期可以与 CLI 服务分离。继续推荐方案 B，但必须补齐优雅服务停止、导航/API 安全和真实录制回归。

## 8. 证据

- `logs/04-webview2-build.txt`、`05-webview2-build-retry.txt`
- `logs/06-webview2-run-sta-failure.txt`
- `logs/09-webview2-build-sta-main.txt`、`10-webview2-run-before-decode.txt`
- `logs/14-webview2-run-before-title.txt`
- `logs/15-webview2-build-title.txt`、`16-webview2-run-title.txt`
- `logs/webview2-prototype-results.json`
- `logs/webview2-cli-service.log`
