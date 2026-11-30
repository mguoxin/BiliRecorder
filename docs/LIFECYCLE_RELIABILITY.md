# BiliRecorder 生命周期与稳定性测试报告

- 版本：v0.3
- 日期：2026-11-28
- 阶段：2
- 测试性质：本地合成流、mock API、独立 UI 客户端；未使用真实 B 站服务

## 1. 测试方法

- 官方 CLI/Core 运行在独立实验 worktree，仅将 WBI nav 指向本地 mock。
- FFmpeg 生成 H.264/AAC 合成 FLV。
- mock 提供房间信息、播放地址和弹幕信息，全部监听 `127.0.0.1`。
- 独立 Node 客户端模拟 UI 启动、终止和重启。
- Windows 私有控制台辅助程序发送 `CTRL_BREAK_EVENT`，验证优雅停止。
- 强杀使用 `SIGKILL`/`taskkill`，验证文件保留。

## 2. 30 秒冒烟

**[已验证事实]** 初始 30 秒合成流测试 18/18 PASS；增加网络中断/恢复后，修正测试路由白名单，最终 19/19 PASS。

关键结果：

- UI 客户端退出后文件继续增长；
- UI 重启后 API 重连，房间保持 `recording=true`；
- 网络中断后恢复，文件从 702939 增长到 819657 字节；
- CTRL_BREAK 后退出码 0；
- 日志包含关闭标记；
- 强杀文件保留且可解码；
- 无孤儿进程。

## 3. 5 分钟 soak

**[已验证事实]** 使用 600 秒合成源，执行 300 秒 soak：

- 请求 soak：300 秒；
- 实际 elapsed：312 秒；
- API 采样：60 次；
- API 全程正常；
- 文件从 819657 增长到 25,049,097 字节；
- 最终检查：20/20 PASS；
- 优雅停止日志：101/101 有效 JSON。

### 3.1 优雅停止文件

- 大小：25,049,097 字节；
- SHA-256：`b32b29197c3f75d9ccf256403d4c950c2341aeb41af417d1cb11ed9aa4935e21`；
- FFmpeg 完整解码：退出码 0，无警告；
- 日志包含 `Ctrl+C pressed. Exiting`、`Shutdown in progress.`、`Dispose called`、`录制结束`。

### 3.2 强杀文件

- 大小：350,248 字节；
- SHA-256：`3735e04918956051a464baf4f37718d31f5a96e1db3d151d5c21b1430624dcc1`；
- FFmpeg 解码：退出码 0；
- 警告：`Invalid keyframes object, skipping`；
- 日志 16/16 有效 JSON，无优雅停止标记。

## 4. WebView2 桌面壳

**[已验证事实]** 桌面壳先使用隔离 mock 网关完成 13/13 自测，随后使用真实安全网关与官方 v2.20.0 CLI 完成 17/17 端到端自测：

- 真实网关会话、ACL 控制文件和官方 API 快照；
- 自定义 Vue UI 首次请求认证与真实连接状态；
- 窗口关闭只隐藏；
- 托盘恢复；
- 外部导航阻断；
- HTTP 404 后重连；
- 真实 `Browser.crash` 后 WebView2 自动重建；
- WebView2 重建后 HTTP 认证与 WS Cookie 恢复；
- WebView2 初始化失败不杀死网关；
- named mutex/PID 防重复启动；
- 应用退出通过 `shutdown <secret>` 管道请求优雅停止；
- 当前显示器 96 DPI，PerMonitorV2 已启用；
- 最终测试后未发现遗留网关或后端进程。

**[失败与修复证据]** 真实集成首次因 Windows 命名管道前缀被误判为非法文件名字符而失败，并在会话解析阶段留下可接管的服务；已通过完整管道路径和 ACL secret 正常清理。第二次因自测 Origin 头带尾部斜杠及 WebView2 诊断 JSON 双重编码失败。第三次暴露同源 GET 默认不带 Origin 头，网关改为接受精确 Origin 或 `Sec-Fetch-Site: same-origin`，并保留外部/缺失元数据拒绝测试。最终 `shell-real-gateway-selftest-final.json` 为 17/17 PASS。

**[待验证事项]** 多显示器/多 DPI 视觉、真实直播录制期间的桌面壳故障注入、生产安装/升级/卸载；真实 B 站服务未授权。

## 5. 尚未验证

- 真实 B 站直播间、账号、Cookie 和真实网络；
- 数小时至数天 soak；
- 真实磁盘耗尽、断电、系统关机；
- 多房间并发；
- 生产安装包和升级/回滚；
- 帧级或语义级零丢失。

## 6. 证据

- `research/stage-2/logs/lifecycle-network-smoke-retry.txt`
- `research/stage-2/logs/lifecycle-soak-smoke.txt`
- `research/stage-2/logs/lifecycle-5min-soak.txt`
- `research/stage-2/logs/lifecycle-2026-11-28T13-51-19-296Z-result.json`
- `research/stage-2/logs/shell-selftest-05.json`
- `research/stage-2/logs/shell-real-gateway-selftest-final.json`
- `research/stage-2/logs/shell-real-gateway-selftest-r3.json`（保留失败）
- `research/stage-2/logs/shell-20261128-231635-22028.log`（保留首次管道失败）
- `research/stage-2/logs/gateway-selftest.json`
- `tests/stage-2/lifecycle/`
- `project/birecorder-shell/`

## 7. 30 分钟最终合成流 soak

**[已验证事实]** 2026-11-29 使用 3600 秒合成 H.264/AAC FLV 源执行 1800 秒 soak，最终 20/20 PASS：

- 请求 1800 秒，实际 1817 秒；
- 360 次 API 采样，`apiOk=true`；
- 文件从 939,115 增长到 146,421,427 字节；
- UI 客户端退出/重启、网络中断/恢复、仅回环 API、36 次必要路由请求和 0 个意外路由均通过；
- CTRL_BREAK 退出码 0，1420/1420 有效 JSON 日志和关闭标记；
- 强杀文件保留，16/16 有效 JSON，无优雅停止标记；
- 所有 6 个测试子进程退出，无孤儿进程。

优雅文件 SHA-256：`04ce6e4e08cf4e683b1da13de89e1b38d89a8fc3b43876e1038d77e1ed3ec54f`，FFmpeg 完整解码退出码 0、无警告。强杀文件 SHA-256：`79d466047e3a1e18bd8d13e8e3861bf314afe11dbfaecccf6e939342ce3c4f04`，解码退出码 0，保留 `Invalid keyframes object, skipping` 警告。

证据：`research/stage-3/logs/lifecycle-2026-11-29T06-48-35-925Z-result.json`。该结果仍是合成流与独立 UI 客户端，不替代真实 B 站、桌面壳进程崩溃时正在录制或长期生产稳定性。
