# BiliRecorder 0.8.1 性能对比报告

- 日期：2026-12-29（UTC+8）
- 测量设备：本机 Windows（与 0.8.0 基线同机、同脚本、同测试条件；Gateway 20 秒空闲采样；UI 为 headless Chrome 1440×1000 + 8 个确定性 mock 房间的 `vite preview` 生产构建）
- 结论：**PASS（实测完成）；CPU/Working Set/Gateway 就绪时间改善，Private Memory 与列表加载小幅回退，安装包体积未下降**
- 原始数据：
  - 0.8.0：`artifacts/ui-sidebar-lite-0.8.0/perf-0.8.0.json`、`perf-ui-0.8.0.json`
  - 0.8.1：`artifacts/ui-ux-lite-0.8.1/perf-0.8.1.json`、`perf-ui-0.8.1.json`
  - 长时：`artifacts/ui-ux-lite-0.8.1/soak-installed-081-result.json`

## 1. 汇总对比

| 指标 | 0.8.0 基线 | 0.8.1 实测 | 变化 / 说明 |
| --- | ---: | ---: | --- |
| Gateway 就绪时间（20s 基准脚本，首次就绪） | 12,533 ms | 11,333 ms | -1,200 ms（约 -9.6%） |
| 空闲 CPU（Gateway 进程树，20s 平均） | 0.369% | 0.221% | -0.148 pt（约 -40%）；主要剩余为 Core CLI |
| 空闲 Working Set（Gateway 进程树） | 203.77 MB | 197.68 MB | -6.09 MB（-2.99%） |
| 空闲 Private Memory（Gateway 进程树） | 102.85 MB | 105.17 MB | **+2.32 MB（+2.26%，未改善）** |
| UI 首屏 8 卡可见 | 964 ms | 952 ms | -12 ms（约 -1.2%） |
| UI 页面切换 p95 | 57.8 ms | 56.3 ms | -1.5 ms；avg 33.9ms，max 57.3ms，样本 28 |
| UI DCL / load | 609.8 / 649.2 ms | 590.6 / 629.6 ms | -19.2 / -19.6 ms |
| UI 列表加载 avg | 43.12 ms | 46.5 ms | **+3.38 ms，未改善** |
| UI JS Heap used | 3.06 MB | 3.03 MB | 基本持平；路由 churn 后 3.20 MB（0.8.0 3.20 MB） |
| UI 空闲 16s 请求数 | 0 | 0 | 保持页面隐藏/空闲不请求 |
| 安装包 Setup EXE | 387,085,977 bytes | 387,086,410 bytes | **+433 bytes，未下降** |
| ZIP | 224,921,803 bytes | 224,922,236 bytes | +433 bytes |
| TAR | 553,945,088 bytes | 553,946,624 bytes | +1,536 bytes |
| staging 解压 | 552,691,823 bytes | 552,693,709 bytes | +1,886 bytes；文件数均 1,510 |
| 长时间运行内存变化 | 0.8.0 仅短时验证 | 见 `LONG_RUN_SOAK_REPORT.md`（约 16 分钟/983 秒安装版全栈实测，非 24h；总 WS 863.64→960.61MB，+96.97MB，主要来自 WebView2；非单调，不能判定无泄漏） | 如实记录时长，未达数小时/24h |

## 2. Gateway 基准细节（`perf-0.8.1.json`）

- 采样对象：`artifacts/ui-ux-lite-0.8.1/install-081-final/Install/app/0.8.1`（安装版完整运行时，由 `perf-benchmark.mjs` 直接启动 Gateway/BackendHost/Core CLI，20 秒空闲采样 + 21.3 秒 WAL 观察；Shell/WebView2 不在该进程树内）。
- 进程数 5：node 1、dotnet 2、conhost 2。
- 分组件：

| 组件 | Working Set | Private | CPU（20s） |
| --- | ---: | ---: | ---: |
| Node Gateway | 61.99 MB | 63.48 MB | 0% |
| BackendHost dotnet | 40.60 MB | 13.89 MB | 0% |
| Core CLI dotnet | 78.73 MB | 25.28 MB | 0.221%（CPU 秒增量 0.047） |
| conhost ×2 | 8.20 + 8.16 MB | 1.27 + 1.25 MB | 0% |
| 合计 | 197.68 MB | 105.17 MB | 0.221% |

- SQLite WAL：341,992 → 341,992 bytes（增量 0）；DB 4,096 bytes 不变。
- 健康接口：200，34 ms。
- **作废的首轮测量（如实披露）**：首次在安装版视觉验收应用（CDP + WebView2）仍在运行时测得 readyMs 16,785、WS 206.26MB、Private 105.02MB、CPU 0.655%，判定为环境干扰（另有 Chrome/WebView2/CDP 并发），停止视觉验收进程后重测得到上表数据；作废样本不作为结论。

## 3. UI 基准细节（`perf-ui-0.8.1.json`）

- 运行：`project/birecorder-ui` 的最终 `dist`（force-cache 最终构建，`index-BgW7gAdK.js` 243,614 bytes，构建时间 09:46:06）由 Vite preview 托管，headless Chrome CDP 1440×1000，8 个确定性 mock 房间。
- 首屏 8 卡可见 952 ms；Navigation Timing：response 324.4ms、DCL 590.6ms、load 629.6ms。
- 页面切换 28 样本：avg 33.9ms、p50 32.3ms、p95 56.3ms、max 57.3ms。
- 房间列表加载 5 样本：avg 46.5ms、p50 44.4ms、max 56.3ms。
- 首屏 JS Heap used 3.03MB / total 3.75MB；DOM nodes 2,659；路由 churn 后 heap used 3.20MB、nodes 1,378。
- 空闲 16.185s：`requestsDuringIdle=0`。
- **请求计数口径说明**：路由 churn 期间 `requestsDuringChurn=901`（0.8.0 为 524）。0.8.1 启用浏览器缓存后，CDP `Network.requestWillBeSent` 对 `force-cache` 缓存命中也会上报事件（约增加 377 次 = 25 轮 × 16 项 − 23 次缓存命中），同时实测 `requestsDuringIdle=0`。因此 901 不能与 0.8.0 的 524 直接当作真实网络请求增长；实际网络响应次数未在本次基准中单独计数，列为限制。UI 基准中 Chrome 进程空闲 CPU 采样受 headless/GPU 进程影响，不作为产品 UI CPU 结论。
- 最终 force-cache 基准运行于 09:46:26，晚于最终 UI 构建 09:46:17（`dist-gateway` 与 `dist` 同一源码），与交付安装包 UI 一致。

## 4. 安装版完整进程树与长时运行

- 早期 CDP 开启样本 `installed-idle-tree-20s.json`（12 进程，总 WS 1,195.16MB / Private 727.52MB）仅作为进程结构佐证，不作为干净空闲指标。
- 0.8.1 安装版无 CDP 后台约 16 分钟（983 秒，目标 900 秒）全栈 soak（真实 Shell+WebView2+Gateway+BackendHost+Core CLI，含 4 个公开房间监测、autoRecord=false）的 CPU、内存、进程数、WAL/DB、健康检查趋势见 `LONG_RUN_SOAK_REPORT.md`。
- **未完成**：真实活跃录播 CPU/内存（无真实录制授权）、数小时/24 小时 soak；不得将约 16 分钟结果外推为 24 小时稳定性证明。

## 5. 结论

- 轻量化并非只看安装包体积：本次包体微增，但 Gateway 空闲 CPU、Working Set、就绪时间、UI 首屏/切换 p95 均有实测改善。
- 未改善项已如实列出：Gateway Private Memory +2.32MB、UI 列表加载 +3.38ms、安装包体积未下降。
- 由于真实录播/长时 soak 未完成，性能验收整体随交付结论记为 **CONDITIONAL_PASS** 的支撑证据，而非完整 PASS。
