# BiliRecorder 0.8.1 底层架构优化报告

- 日期：2026-12-29（UTC+8）
- 版本：0.8.1 候选版
- 结论：**PASS（已实施项）；安装包体积未下降，独立组件未强行合并**

## 1. 保留的 0.8.0 轻量化成果

以下 0.8.0 已完成的优化在 0.8.1 中全部保留，并由全量自动化测试与真实运行回归验证：

| 0.8.0 优化 | 0.8.1 状态 |
| --- | --- |
| 每 4 秒轮询不再对未变化房间重复写库 | 保留；Gateway 全量 65 项单元测试通过 |
| 设置读取带失效内存缓存 | 保留；设置保存后缓存失效路径由测试覆盖 |
| 录制目录扫描改为 10 秒间隔 + 活跃状态触发 | 保留；文件索引扫描器未回退 |
| 封装队列空闲退避由 800ms 逐步延长至 5 秒 | 保留；合成 remux 任务实际完成 |
| 页面隐藏时暂停兜底轮询与 SSE 防抖刷新 | 保留；隐藏页面 E2E 与 UI 基准 `idleReq=0` |

## 2. 0.8.1 新增底层优化

### 2.1 Gateway 静态资源读取：按真实大小分配缓冲区

- 文件：`project/birecorder-gateway/src/static.js`
- 问题：每个 JS/CSS/图标静态请求原先固定 `Buffer.alloc(MAX_STATIC_FILE + 1)`（约 5 MiB），小文件请求也分配完整 5 MiB 临时缓冲区，增加 GC/内存峰值与 CPU 清零开销。
- 改造：先 `fs.open` + `fstat` 校验普通文件/大小/同一文件，再使用 `Buffer.allocUnsafe(Math.min(opened.size, MAX_STATIC_FILE))` 精确分配；循环读满后校验 `length === opened.size`，文件读取期间被截断直接判错；读后 `stat` 再校验大小/身份。
- 安全/可靠性：沿用 `O_NOFOLLOW`、路径越界校验、文件身份与大小二次校验；截断/变化均拒绝返回。

### 2.2 Gateway 静态资源缓存策略

- HTML：`Cache-Control: no-store`，保留每请求 CSP nonce 注入与后端端口重写。
- 哈希资源（`/ui/assets/` 或官方资源别名，Vite 产物带内容哈希）：`Cache-Control: public, max-age=31536000, immutable`。
- 其他静态资源（图标、品牌图等）：`Cache-Control: no-cache`。
- UI 侧 `RoomImage.vue` 使用 `cache:'force-cache'` 配合带 `?v=` 版本参数的图片 URL，减少重复封面/头像解码与网络请求；版本变化会生成新 URL。
- 隔离 HTTP 验证 `static-cache-081-result.json`：7/7 PASS（HTML `no-store`、CSP nonce、哈希 JS 229,077 bytes 与 CSS 105,723 bytes 均返回 immutable、缺失资源 404、图标 `no-cache`）。

### 2.3 封面/头像缓存目录修剪节流

- 文件：`project/birecorder-gateway/src/room-images.js`
- 问题：每次图片 TTL 成功刷新后都执行 `prune()` 扫描缓存目录。
- 改造：新增 `lastPruneAt`，初始化时执行一次完整 `prune()`；后续仅在距上次修剪 ≥ 60 分钟时再执行，TTL 刷新本身不再触发目录扫描。
- 影响：仍按保留期和 `maxCacheBytes` 清理；最坏延迟清理不超过 1 小时；不改变图片获取/ETag/降级行为。

### 2.4 版本元数据一致性与打包修正

- Gateway 默认 `appVersion`、`product-service`、`ui-adapter`、UI 构建、Shell/Setup 工程版本、安装器文案与构建输出路径统一到 `0.8.1`。
- 在首轮隔离安装视觉验收中发现侧栏仍显示 `v0.8.0`，定位原因为 Gateway 另一处硬编码，修复后重建并重新安装至 `install-081-release`，最终安装版显示 `v0.8.1 关于 BiliRecorder`。旧现场 `install-081`、`visual-runtime` 保留。

## 3. 按审查维度逐项结论

### 3.1 进程架构

- 真实结构保持：**C# Shell（WinForms + WebView2）+ Node Gateway + BackendHost + 官方 Core CLI**，另带 FFmpeg 与隔离 Node/.NET 运行时；没有 Electron。
- 未为了减少进程数量合并独立组件：Gateway、BackendHost、Core CLI 保持独立监督/重启边界，符合录制与界面解耦原则。
- 生命周期/通信：单实例 Shell、Gateway 控制面/会话令牌、关机命名管道、BackendHost 监督 Core；本次未发现需要改变进程边界的新缺陷。静默后台启动实测约 4.6 秒 Gateway 就绪（`soak-installed-081-progress.log`），20 秒基准 11.3 秒（含 staged 安装版本冷启动/首次迁移与后端就绪差异，已如实分别记录）。
- 详情见 `PROCESS_ARCHITECTURE.md`。

### 3.2 内存

- 空闲 Node Gateway 进程树 20 秒实测 Working Set 197.68MB（0.8.0 203.77MB，-6.09MB，-2.99%）；Private Memory 105.17MB（0.8.0 102.85MB，+2.32MB，+2.26%，**未改善，如实记录**）。
- 分组件：Gateway Node WS 61.99MB / Private 63.48MB；BackendHost dotnet WS 40.60MB / Private 13.89MB；Core CLI dotnet WS 78.73MB / Private 25.28MB；2×conhost 各约 8.2MB WS / 1.27MB Private。
- 页面隐藏时轮询已暂停；封面缓存修剪降频；房间图片 URL 版本化后浏览器缓存复用。长时安装版全栈 soak 的内存变化见 `LONG_RUN_SOAK_REPORT.md`（如实记录首尾与峰值，不宣称无泄漏）。
- 未发现无限制增长的业务缓存新增；图片缓存仍受服务端保留期/容量约束。

### 3.3 CPU

- 20 秒空闲 Gateway 进程树 CPU 0.221%（0.8.0 0.369%，-0.148pt，约 -40%）；主要剩余 CPU 由 Core CLI dotnet 采样 0.221% 贡献，Node Gateway 与 BackendHost 本段为 0。
- 静态小文件不再分配 5 MiB 缓冲区，减少 GC 与清零；图片 TTL 刷新不再每次扫描目录；哈希资源可被 WebView2 长期缓存。
- 页面切换仍维持 15 秒兜底轮询暂停、SSE 防抖；页面隐藏任务暂停未回退。

### 3.4 网络与磁盘

- 封面/头像 URL `?v=hash` + `force-cache`：同版本不重复下载；版本变更换 URL。静态哈希资源 immutable，HTML 不缓存。
- UI 基准 `requestsDuringIdle=0`；churn 期间 901 次请求事件包含缓存命中（`requestWillBeSent` 对缓存命中也计数，不能直接与 0.8.0 的 no-store 计数对比，详见性能报告）。
- SQLite：20 秒空闲 WAL 增量 0 bytes（341,992 → 341,992）；安装版约 16 分钟（983 秒）soak 的 DB/WAL 变化见长时报告。
- 日志/临时文件：隔离运行日志仅增长于启动/健康请求记录；封装任务写入的临时输出在完成后登记为派生工件；原录制文件始终保留。

### 3.5 依赖与构建

- 未删除任何依赖：UI 运行时仅 `vue@3.5.46`（实际使用），其余均为构建/类型检查/lint/E2E 开发依赖；Gateway 为纯 Node 内置模块实现，无第三方 `dependencies`。
- 安装包内依赖/运行时（Node、.NET、FFmpeg、官方 Core、BackendHost、Shell、UI 静态产物）均有运行用途，未发现可安全删除的重复运行时或重复静态文件。
- 包体未下降：staging 1,510 文件 552,693,709 bytes（0.8.0 552,691,823，+1,886 bytes）；Setup 387,086,410 bytes（0.8.0 387,085,977，+433）；ZIP 224,922,236 bytes（+433）；TAR 553,946,624 bytes（+1,536）。增加来自版本号文案/哈希文件名及构建时间戳等微小差异；本次轻量化收益主要体现在运行时行为（CPU、静态分配、扫描频率、缓存）而非包体。

## 4. 未实施/未改变的边界

- 不重写或替换官方 Core；不合并 Gateway/BackendHost/Core 进程；不改动录制核心上游。
- 未执行真实 B 站录制，因此未取得活跃录播 CPU/内存；该部分不标记 PASS。
- 未访问或修改 DouyinLiveRecorder、Live Sentinel 或其他项目。
