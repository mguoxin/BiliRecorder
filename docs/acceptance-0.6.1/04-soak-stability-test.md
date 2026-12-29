# BiliRecorder 0.6.1 长时间稳定性与 soak 测试报告

- 报告编号：04
- 测试版本：0.6.1（最终包 SHA-256 `D13625EC925D775FE479B740A28096961919A27AF7CD785B902720186AED8197`；源码提交 `30f5572f822c068d31c76463e86ef7f70d58a33a`）
- 测试日期：2026-12-28（UTC+8）
- 总体结论：**CONDITIONAL_PASS / 24 小时验收项 NOT TESTED**。已完成并 PASS 的两项：① 最终安装包精确构建上的增强版短时 soak（90 秒请求，实际约 120 秒，含 5 类故障注入）；② 前一候选构建上的 900 秒请求（实际 926 秒）增强版 soak。**未执行 24 小时（更未达 48 小时）连续 soak**，因此不能宣称满足“至少 24 小时连续 soak 通过”的最终标准。

## 1. 测试环境

| 项目 | 值 |
| --- | --- |
| 主机/系统 | REDMIBOOKPRO202，Windows NT 10.0.26300.0，PowerShell 7.6.4 |
| 最终精确构建 | Setup `D13625EC...` 静默安装到 `artifacts\final-install3`；测试使用该安装目录内 `runtime\node.exe`、`runtime\dotnet.exe`、`runtime\ffmpeg\ffmpeg.exe`、`birecorder-gateway\gateway.js`、`backend\BililiveRecorder.Cli.dll`、`birecorder-shell\birecorder-shell.exe` |
| 录制源 | 测试脚本内置 Mock 直播 HTTP 源（不访问 B 站，无真实账号/Cookie/直播） |
| 采样 | 15000 ms；每样本记录 shell/node/dotnet 的 CPU 秒、workingSet、private、readBytes、writeBytes、PID、进程总数、磁盘可用字节、录制房间、remux 状态 |
| 媒体校验 | 停止后 FFmpeg 解码全部输出（`decodeExitCode=0`）并计算 SHA-256 |

## 2. 最终安装包精确构建 soak（90 秒请求，实际 120 秒）

- 启动：`2026-12-28T12:18:43.487Z`；结束：`2026-12-28T12:20:43.792Z`；`requestedSeconds=90`，`elapsedSeconds=120`（多出时间为停止录制/关后台/校验收尾）。
- `scope = 0.6.1 exact final package (Setup D13625EC) 90s enhanced soak`，`realBilibiliVerified=false`，`realBilibiliStatus=WAITING_FOR_USER_AUTHORIZATION`。
- 结果：`status=PASS`，`failures=[]`，`unexpectedRoutes=[]`，`processCount` 每个样本均为 3（Shell + Gateway Node + Core dotnet）。
- 故障注入（`fastDisruptions=true`，短时模式压缩时间轴）：network@15s、shell@30s、core@45s、gateway@60s、network@75s，控制台 5 条 `[EVENT] disruption-recovered` 全部恢复。
- 录制增长：3 个样本 elapsed 33/58/88s，累计媒体 3,525,423 → 6,933,861 → 10,459,284 bytes；`maxBytes=6,933,861`，`totalBytes=10,459,284`，`observedFiles=2`（Core 崩溃后重启重新开始写入新文件），`lastGrowthAt=2026-12-28T12:20:11.582Z`，`mockRequestCount=19`。
- 媒体校验：`validation.hash=0a57c9ec3aa88626524efff16cd7518bccecf475c1597b45a088149ba25e2c97`，`decodeExitCode=0`。
- 最终样本指标：
  - Shell PID 76916：CPU 2.20s，workingSet 84,770,816 B，private 20,819,968 B，read 4,891,783 B，write 16,261 B。
  - Gateway Node PID 51492（全程未重启）：CPU 1.83s，workingSet 67,297,280 B，private 65,101,824 B，read 14,952,933 B，write 1,711,201 B。
  - Core dotnet PID 62868（Core 故障后由 52504 重启）：CPU 3.64s，workingSet 126,521,344 B，private 46,190,592 B，read 1,193,922 B，write 6,877,170 B。
- remux：88s 样本 `remuxStates=[Pending(id=46bec9ae…)]`；短时窗口内未观察到自动封装完成，自动封装功能由 `remux-queue.test.mjs` 真实 FFmpeg 测试单独覆盖（报告 03）。`diskFreeBytes` 样本 145.96 GB → 146.22 GB → 145.66 GB（同期本机其他任务影响，不据此推断录制净占用）。
- 证据：`research\stage-4\logs\soak-2026-12-28T12-18-43-487Z-result.json`、控制台 `artifacts\acceptance-060\soak-final-exact-console.log`。

## 3. 前一候选构建 900 秒（实际 926 秒）增强版 soak

说明：运行于 `artifacts\final-install2`（Setup 哈希 `7A5344DA…`，为最终 `30f5572` 之前构建；该构建与最终版差异为网关启动窗口 `shutdownRequestedDuringStartup` 处理与对应测试，不改变长运行录制/封装逻辑）。如实披露它不是最终精确哈希的 24 小时测试。

- 启动：`2026-12-28T11:35:05`；结束：`2026-12-28T11:50:32`；请求 900 秒，实际 926 秒；`status=PASS`，`realBilibiliVerified=false`，`realBilibiliStatus=WAITING_FOR_USER_AUTHORIZATION`。
- 采样：45 个样本；故障注入 network@15、shell@30、core@45、gateway@60、network@75（压缩时间轴），5 条 `disruption-recovered` 全部恢复；`failures=[]`、`unexpectedRoutes=[]`。
- 录制增长：`maxBytes=17,756,886`，`totalBytes=111,239,825`，`observedFiles=8`，`lastGrowthAt=11:50:29`，`mockRequestCount=44`。
- 进程与崩溃恢复：PID 变化 shell 37616→71448、gateway 70660→72188、core 63956→54564；`processCount` 始终 3。无循环崩溃或进程堆积。
- 资源统计：
  - Shell：workingSet 首 83,185,664 → 末 105,066,496，最大 105,066,496 B；private 最大 30,896,128 B；CPU 2.25 → 5.33s（Δ3.08s）。
  - Node：workingSet 64,806,912 → 77,279,232，最大 80,011,264 B；private 77,520,896 B；CPU 1.45 → 13.02s（Δ11.57s）。
  - dotnet：workingSet 123,600,896 → 139,411,456，最大 143,978,496 B；private 57,819,136 B；CPU 4.88 → 17.56s（Δ12.68s）。
  - 45 个样本含每进程 readBytes/writeBytes/diskFreeBytes；磁盘可用值受同机其他任务影响（约 154.6 GB → 151.5 GB），仅作趋势参考。
- 媒体校验：`validation.hash=bc05882e56cbeee333e25df16e65f539b91c7526d308d2d6d90ef44562f5be2c`，`decodeExitCode=0`。
- 异常/限制：`remuxStates=[]`，该协议时间轴内未触发自动封装；900 秒属短时窗口，内存/CPU 绝对值稳定但不足以推断 24 小时无缓慢增长。
- 证据：`research\stage-4\logs\soak-2026-12-28T11-35-05-881Z-result.json`、`artifacts\acceptance-060\soak-final-console.log`。

## 4. 其他稳定性相关证据

| 测试 | 结果 | 证据 |
| --- | --- | --- |
| 故障注入 6 项（Core/Gateway/Shell kill 恢复、Core 重启房间持久化、超长中文路径、ACL 写入拒绝恢复） | 6/6 PASS（0.6.1 早前候选） | `research\stage-4\logs\faults-2026-12-28T10-27-51-069Z-result.json` |
| 网关全量自动化（含 58 项） | 58/58 PASS | `artifacts\acceptance-060\gateway-tests-final5.log` |
| 最终安装版 WebView2 12 视图/主题/通知/重启接管/退出 | PASS，无进程残留 | 报告 02、`research\stage-2\logs\shell-ux-20261228-201801-53832.log` |
| 最终安装生命周期（安装/升级/selftest/备份恢复/回滚/卸载/重装） | 见报告 05 | `artifacts\installer-acceptance-final4\installer-results.json` |

## 5. 未测试项与尚存风险

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 24 小时连续 soak（目标 48 小时） | **NOT TESTED** | 本轮仅完成 926s 与最终包 120s；需后续专用长时运行并保留原始采样与事件 |
| 最终精确哈希上的 24h 长稳 | NOT TESTED | 同上 |
| 真实 B 站直播长时间录制 | WAITING_FOR_USER_AUTHORIZATION | 未登录、未读取 Cookie、未进行真实直播录制 |
| 真实物理断网/断流 | NOT TESTED（以 Mock 暂停/恢复模拟） | 未操作网卡 |
| 真实磁盘写满 | PARTIAL | 使用 ENOSPC/ACL 注入与单元测试，未填满用户真实磁盘 |
| 多 DPI/多屏幕全矩阵 | NOT TESTED | 本机单桌面会话验证，未覆盖所有缩放/多屏布局 |
| WebView2 DevTools console 全量采集 | NOT TESTED | 以 AX 实机操作、日志、进程与页面状态验证；未采集浏览器控制台全部消息 |

1. 内存末值较首值上升（926s 内 shell +21.9 MB、node +12.5 MB、dotnet +15.8 MB）；可能是 WebView2/CLI 缓存恢复后稳定，也可能存在缓慢增长，需 24h soak 判断。
2. 短时内 Core 崩溃导致分段增加（`observedFiles=8`）属预期故障恢复行为，但恢复后同一 Mock 直播是否继续追加到同一流需真实长时间确认。
3. 自动封装在 soak 时间轴未完成；独立 remux 测试已通过，但长期多任务并发压测尚未开展。