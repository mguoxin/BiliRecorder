# BiliRecorder 0.8.1 进程结构说明

- 日期：2026-12-29（UTC+8）
- 结论：**保持五类核心组件边界，无 Electron；未强行合并独立进程**

## 1. 组件与职责

| 组件 | 进程/技术 | 端口/通信 | 职责 | 崩溃/退出影响 |
| --- | --- | --- | --- | --- |
| C# Shell | `birecorder-shell.exe`（WinForms + WebView2） | 启动/监督 Gateway，本地命名管道/关闭信号 | 窗口、托盘、单实例、启动与关闭 Gateway；加载 `http://127.0.0.1:<port>/ui/` | 界面退出不直接终止 Core 录制核心（网关/后端独立监督，最终由 Shell 关闭流程管理） |
| WebView2 | `msedgewebview2.exe` 多进程 | HTTP/SSE 到 Gateway（loopback，token/CSRF/cookie 认证） | 渲染 Vue 3 UI | 渲染崩溃仅影响界面，Gateway/BackendHost/Core 继续运行 |
| Node Gateway | `node.exe gateway.js` | loopback HTTP/SSE；与 Core 的 HTTP；与 BackendHost 的生命周期 | 静态 UI、安全网关（Token/CSRF/Origin/CSP）、API 适配、SQLite 产品数据库、文件索引、封装修复队列、图片缓存 | BackendHost 监督 Core；Shell 负责重启 Gateway |
| BackendHost | `dotnet.exe`（`backend/runtime` host） | 启动并监督 Core CLI 子进程；端口/事件日志 | 隔离宿主，监督 Core CLI 生命周期与异常重启 | 独立于 UI/核心，便于恢复 Core |
| 官方 Core CLI | `dotnet.exe BililiveRecorder.Cli.dll`（BililiveRecorder v2.20.x / 0.7.0 backend 基线，core commit `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`） | `127.0.0.1:<随机后端端口>` HTTP API | 直播间信息、状态检测、录制、文件输出 | 由 BackendHost 监督；录播核心保持上游实现，仅最小补丁 |
| 运行时辅助 | `conhost.exe` 等 | 无 | 控制台宿主/系统附属 | 随父进程退出 |

### 无 Electron 说明

BiliRecorder 不使用 Electron。此前基准与报告中出现的 "Shell/WebView2 + Node Gateway + BackendHost + Core CLI" 即真实结构；Node 仅用于 Gateway，WebView2 由 C# Shell 原生托管。

## 2. 通信与安全边界

- Gateway 只绑定 `127.0.0.1` 随机端口；`/__bootstrap` 一次性密钥换会话，之后 API 需 `X-BRec-Token`、`X-BRec-CSRF`、同源 Origin 与 `brec_ws` HttpOnly cookie；CSP 每请求 nonce。
- Gateway 到 Core 仅 loopback HTTP；禁用 file browser（`--enable-file-browser false`）。
- Gateway 通过命名管道接收 Shell 关闭信号；`gateway-control.json` 保存 token/csrf/bootstrap/shutdown secret（带 ACL，不进入日志/报告）。
- UI SSE：`/api/v1/events` 需认证，页面隐藏时 UI 暂停 SSE 防抖刷新与 15 秒兜底轮询（0.8.0 保留）。

## 3. 0.8.1 实测进程树

### 3.1 基准（仅 Gateway 进程树，20 秒空闲）

来自 `artifacts/ui-ux-lite-0.8.1/perf-0.8.1.json`：共 5 个进程。

| 进程 | 数量 | Working Set | Private | 20 秒 CPU |
| --- | ---: | ---: | ---: | ---: |
| node Gateway | 1 | 61.99 MB | 63.48 MB | 0% |
| dotnet BackendHost | 1 | 40.60 MB | 13.89 MB | 0% |
| dotnet Core CLI | 1 | 78.73 MB | 25.28 MB | 0.221% |
| conhost | 2 | 各约 8.2 MB | 各约 1.27 MB | 0% |
| 合计 | 5 | 197.68 MB | 105.17 MB | 0.221% |

### 3.2 安装版完整进程树（CDP 开启的早期样本）

`artifacts/ui-ux-lite-0.8.1/installed-idle-tree-20s.json`：Shell 1、Gateway 1、dotnet 2（BackendHost + Core CLI）、conhost 2、WebView2 6，共 12 个进程；合计 WS 1,195.16MB、Private 727.52MB（WebView2 占 856.17MB WS / 573.68MB Private）。该样本在 CDP 连接且有视口模拟状态下取得，CPU 采样为 0.0 可能受采样精度/静置影响，**不作为干净空闲 CPU 结论**。

### 3.3 无 CDP 安装版后台完整进程树 soak

约 16 分钟（983 秒，目标 900 秒）安装版后台运行（`BILIRECORDER_BACKGROUND=1`，不抢占前台；真实公开房间 4 个，`autoRecord=false`）逐 15 秒采样，进程数稳定在 12（首样本启动期 6，WebView2 初始化后 12）；分组件内存/CPU/趋势详见 `LONG_RUN_SOAK_REPORT.md`。

## 4. 资源释放与生命周期审查

- Shell 关闭：先通知 Gateway 优雅关闭，再退出子进程；测试环境用完整进程树终止（`taskkill /T /F`）后校验 SQLite `PRAGMA integrity_check=ok`。
- Gateway `close()` 关闭 HTTP/SSE、remux 队列、BackendHost/Core；20 秒空闲 WAL 增量 0。
- 未新增常驻线程/未受限定时器；图片缓存修剪改为每小时节流；静态读取缓冲按文件大小分配并在请求结束释放。
- WebView2 为最大内存占用方（多渲染进程），属 Chromium 运行时固有成本；本次未以减少进程数为目标强行合并组件。
