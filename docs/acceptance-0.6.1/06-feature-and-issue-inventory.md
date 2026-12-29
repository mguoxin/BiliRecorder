# BiliRecorder 0.6.1 完整功能清单与未解决问题清单

- 报告编号：06
- 版本基线：0.6.1 最终候选（Setup `D13625EC...`，ZIP `A4831DD6...`，源码提交 `30f5572...`）
- 生成日期：2026-12-28（UTC+8）
- 说明：本清单区分“最终安装包实机验证”“自动化/隔离测试验证”“仅实现未实测”“未授权/未测试”。不得将未实测项视为 PASS。

## 1. 完整功能清单

### 1.1 安装、启动与运行环境

| 功能 | 实现状态 | 验证状态 | 证据 |
| --- | --- | --- | --- |
| Windows 图形化 Setup 安装（隔离目录、数据/快捷方式/桌面路径、`/noregister`、`/nolaunch`、`/silent`） | 已实现 | PASS：最终 Setup 静默安装、重复安装、升级、卸载、重装 | `artifacts\final-install3\current.json`；报告 05；`installer-acceptance-final4` |
| 独立运行（仅依赖安装目录 runtime/node/dotnet/backend/UI，不引用开发目录） | 已实现 | PASS | `artifacts\final-standalone-verification.json` |
| WebView2 Runtime 检测（只读探测、不下载） | 已实现 | PASS：本机 PRESENT 159.0.4402.78；缺失/异常处理由安装器与 Shell 检查逻辑覆盖，**真实缺失环境 NOT TESTED** | `current.json`；报告 01/02/05 |
| 桌面壳启动、WebView2 初始化、连接 Gateway、健康恢复 | 已实现 | PASS：最终安装版实机 PID 50548/53832 + Gateway PID 54000 | 报告 02、`research\stage-2\logs\shell-ux-20261228-201801-53832.log` |
| Shell 重启接管既有 Gateway/BackendHost，不中断录制核心 | 已实现 | PASS：最终安装版强制结束 Shell 后新 Shell 接管同一 Gateway PID 54000 | 报告 02 |
| 关闭到托盘 / 最小化到托盘 / 直接退出可选 | 已实现 | PASS：closeToTray=true 隐藏且后台存活；false 正常退出约 3.7s，无残留 | 报告 02 |

### 1.2 桌面 UI（12 视图）

最终安装版 `artifacts\final-install3` 在真实 WebView2 桌面壳逐页点击并通过 AX 确认路由与页面标题：

| 视图 | 路由 | 实机结果 |
| --- | --- | --- |
| 总览 | overview | PASS（`OVERVIEW`） |
| 主播管理 | rooms | PASS（`LIVE ROOMS`） |
| 直播监控 | monitor | PASS（`LIVE MONITOR`） |
| 录制任务 | recordings-active | PASS（`ACTIVE RECORDINGS`） |
| 录制历史 | history | PASS（`RECORDING HISTORY`） |
| 自动封装 | autoproc | PASS（`AUTO POST-PROCESS`） |
| 录制库 | library | PASS（`RECORDING LIBRARY`） |
| 自动化 | automation | PASS（`AUTOMATION`） |
| 统计 | stats | PASS（`STATISTICS`） |
| 运行日志 | logs | PASS（`RUNTIME LOGS`） |
| 设置 | settings | PASS（`APPLICATION SETTINGS`） |
| 关于 | about | PASS（`ABOUT BILIRECORDER`，版本 v0.6.1） |

| UI 功能 | 实现状态 | 验证状态 | 说明/证据 |
| --- | --- | --- | --- |
| 深色 / 浅色 / 跟随系统三态主题 | 已实现 | PASS：最终安装版切换按钮序列 跟随系统→深色→浅色；先前同一最终 shell/UI 构建实测设置页深浅色保存恢复 | 报告 02 |
| 通知中心（打开/关闭/空态/全部已读） | 已实现 | PASS：最终安装版打开出现通知中心窗口、标题、关闭按钮，空态“全部已读”禁用 | 报告 02 |
| 文件管理（录制库/历史列表、文件操作入口） | 已实现 | PARTIAL：最终安装版页面加载正常（空数据态）；文件打开目录/默认播放器/回收站由真实 Windows 系统集成测试 PASS；带真实非空记录的 UI 行级点击未在最终安装版逐项实测 | 报告 03/05，`artifacts\system-integration-061\system-integration.json` |
| 自动封装页面（任务列表、重试/取消入口） | 已实现 | PARTIAL：最终安装版页面加载正常（空数据态）；后端队列/重试/取消/回退/自动触发/崩溃恢复自动化和真实 FFmpeg 测试 PASS（报告 03）；非空任务 UI 按钮实机点击未单独测试 | 报告 02/03 |
| 录制统计页面 | 已实现 | PASS（加载正常）；非空数据实机展示动态刷新未单独测试 | 报告 02 |
| 设置页面 | 已实现 | PASS（加载、主题设置）；其它设置项保存/重启恢复部分由自动化与日志验证 | 报告 02 |
| 房间管理（UI 添加房间持久化、Core 重启后恢复） | 已实现 | PASS（故障注入 `ui-room-persists-core-restart`/`core-restart-room-recovery`）；最终安装版设备实机添加真实房间受真实 B 站授权边界限制未做，使用 Mock/隔离库覆盖 | `faults-2026-12-28T10-27-51-069Z-result.json` |

### 1.3 录播核心、自动封装与媒体安全

| 功能 | 实现状态 | 验证状态 | 证据 |
| --- | --- | --- | --- |
| 官方 BililiveRecorder Core v2.20.0 基线 + 最小补丁（后端运行 v2.20.1） | 已实现 | PASS（构建/运行）；真实 B 站直播录制 WAITING_FOR_USER_AUTHORIZATION | manifest、报告 02/03 |
| Mock/隔离流录制、文件增长、分段 | 已实现 | PASS：900s soak 8 个文件/111 MB、最终包 90s soak 2 个文件/10.4 MB，媒体解码 exit 0 | 报告 04 |
| 文件关闭探测（未关闭不提前封装） | 已实现 | PASS（`file-closed-check` 真实 BackendHost + 队列等待 writer 关闭后完成） | 报告 03、`gateway-tests-final5.log` #20/#41 |
| 自动封装（会话结束后触发） | 已实现 | PASS（真实 FFmpeg：auto remux 仅会话结束后，损坏输入源不变） | 报告 03、`gateway-tests-final5.log` #40 |
| 手动封装 + 去重 | 已实现 | PASS（#38 重复 requestId 返回同一 job，不同 requestId 409） | 同上 |
| MP4 失败回退 MKV（`-c copy` 不重编码） | 已实现 | PASS（新增回归测试，6/6，源 FLV SHA 不变） | `artifacts\acceptance-060\remux-fallback-test.log` |
| 独立输出校验（hash/尺寸/probe/decode、integrity verified） | 已实现 | PASS | `gateway-tests-final5.log` #38/#39/#40 |
| 封装失败重试/退避/ENOSPC 磁盘不足通知 | 已实现 | PASS（#32、#42、#43） | 同上 |
| 取消任务不损坏原始文件 | 已实现 | PASS（#42） | 同上 |
| 原始文件始终保留（封装/修复/回退/失败路径） | 已实现 | PASS | 报告 03 |
| 崩溃恢复（Running→RetryPending、已发布输出不重跑、源丢失安全失败） | 已实现 | PASS（#33、#43） | 同上 |
| 媒体修复生成新文件并保留损坏源 | 已实现 | PASS（#22、#23） | 同上 |
| 长中文路径 SQLite（open/VACUUM INTO/备份只读校验） | 已实现 | PASS（95+95 字符中文 >260 路径，#28；修复测试 95+95 路径）；最终安装包 gateway.js 哈希一致 | 报告 03/07 |

### 1.4 数据安全、系统集成与维护

| 功能 | 实现状态 | 验证状态 | 证据 |
| --- | --- | --- | --- |
| SQLite schema 幂等迁移、WAL、7 个产品实体 | 已实现 | PASS（#24） | `gateway-tests-final5.log` |
| 数据库备份（VACUUM INTO、一致性、哈希、不覆盖已有目标） | 已实现 | PASS（#29） | 同上 |
| 数据库更新 schema 版本保护（新版本拒绝降级/写入） | 已实现 | PASS（#30） | 同上 |
| 数据备份与完整恢复（用户数据、设置、数据库） | 已实现 | 自动化单测 PASS；最终安装生命周期备份/恢复步骤结果见报告 05 | 报告 05 |
| 升级、回滚、卸载、重装、用户数据保留策略 | 已实现 | 见报告 05 最终结果 | `artifacts\installer-acceptance-final4\installer-results.json` |
| 真实 Windows 回收站（仅完整已索引媒体，拒绝录制中/不完整/sidecar/未知/已变更文件） | 已实现 | PASS（自动化 #52/#53 + 系统集成 5/5 真实回收站） | 报告 03/05 |
| 默认播放器打开录播文件 | 已实现 | PASS（系统集成真实播放器启动隔离 MP4；路径 containment 单测 #12/#54） | `artifacts\system-integration-061\system-integration.json` |
| 打开文件所在目录（Explorer 选中） | 已实现 | PASS（系统集成真实 Explorer + 单测 #6/#50/#51） | 同上 |
| 路径 containment/Root 限制、junction/symlink/越权拒绝 | 已实现 | PASS（#8–#13、#34–#35、#50–#51） | `gateway-tests-final5.log` |
| 诊断导出脱敏（不泄露 Cookie/token/原始日志） | 已实现 | PASS（#36、#44） | 同上 |
| 敏感凭据脱敏、无效 JSON fail-closed | 已实现 | PASS（#14–#19、#44） | 同上 |
| 实例锁 nonce 所有权 | 已实现 | PASS（#45） | 同上 |
| Gateway 退出后及时退出（含启动 ACL 加固窗口内收到关闭请求） | 已实现 | PASS（#48/#49，#49 为最终 `30f5572` 修复；真实 selftest 复核见报告 02/05） | `gateway-tests-final5.log`、`shutdown-exit-test2.log` |
| 旧 `/api/*` 兼容层 | 已实现，按要求暂保留 | 由自动化回归覆盖；待调用方全部迁移并验证后再决定移除 | 报告 08 |

### 1.5 Phase 4 剩余功能核对

| 功能 | 实现状态 | 验证状态 | 说明/证据 |
| --- | --- | --- | --- |
| 孤儿文件手动关联 | 已实现（本轮核对确认已存在，无需重复开发） | PASS（#37 不修改原文件、关联已结束录制）；UI 实机点击非空孤儿条目 NOT TESTED | `gateway-tests-final5.log` #37 |
| 文件重新定位（relink）完整交互 | 已实现 | PARTIAL：后端/数据库验证 PASS（#34 SHA-256 校验、拒绝不匹配/冲突/越界、#35 拒绝已被其它 artifact 占用的路径）；UI 重新定位完整点击流程未在最终安装版实测 | 同上 |
| 任务与文件详情联动 | 已实现（API/DB 模型与 UI 视图核对） | PARTIAL：页面/路由加载 PASS，数据库关联与产物角色自动化 PASS；最终安装版空态下未对非空任务-文件跨视图联动做实机点击验证 | 报告 02/03 |
| 系统托盘（图标、关闭/最小化到托盘、托盘通知气泡） | 已实现（`NotifyIcon`、`ShowBalloonTip(5000)`、`tray-notification-shown` 日志） | PARTIAL：关闭到托盘隐藏且后台存活已实机 PASS；实际托盘气泡弹出未在最终走查中触发/截屏验证（走查期间 0 通知事件） | `project\birecorder-shell\MainForm.cs`、报告 02 |
| 文件重新定位/孤儿关联等安全边界 | 已实现 | PASS（自动化 #34/#35/#37） | `gateway-tests-final5.log` |

## 2. 未解决问题与风险清单

| 编号 | 项目 | 状态 | 影响 | 计划/说明 |
| --- | --- | --- | --- | --- |
| U1 | 至少 24 小时连续 soak（目标 48h） | **NOT TESTED（阻断“最终验收标准 7”）** | 无法确认长时间内存/句柄/磁盘/网络重连稳定性 | 已有 926s（前候选）与 120s（最终精确包）短时增强 soak 通过；需安排 24h 专用长稳运行，结束后补报告 |
| U2 | 真实 B 站账号登录、Cookie 读取、真实直播录制 | WAITING_FOR_USER_AUTHORIZATION | 真实直播源/真实 FLV 兼容、长时间高码率录制未验证 | 用户明确禁止；不阻塞其他研发 |
| U3 | 真实物理断网/断流、真实磁盘写满 | NOT TESTED / PARTIAL | 以 Mock 暂停恢复、ENOSPC/ACL 注入替代，可能与真实环境有差异 | 后续隔离环境专项 |
| U4 | 多 DPI、多屏幕、不同窗口尺寸全矩阵 | NOT TESTED | 仅单桌面会话验证；极端缩放/多屏可能出现布局问题 | 后续实机矩阵 |
| U5 | WebView2 Runtime 缺失或异常真实环境 | NOT TESTED（代码/安装器处理存在） | 本机 WebView2 PRESENT，未在缺失环境实机演练 | 后续在隔离/虚拟机验证 |
| U6 | WebView2 DevTools console 全量异常采集 | NOT TESTED | 可能漏掉非阻断 console 警告 | 后续开启远程调试采集 |
| U7 | 非空数据下 UI 文件管理/自动封装/统计/任务文件联动/relink 页面点击 | PARTIAL | 后端自动化全覆盖，但最终安装版 UI 走查处于干净空态 | 后续导入隔离测试库做 UI 行级走查 |
| U8 | 系统托盘通知气泡实际弹出 | PARTIAL（实现存在，未触发验证） | 通知气泡是否被 Windows 正确显示未确认 | 后续触发下载/封装事件观察并截图 |
| U9 | 最终包构建包含工作区未提交 UI 品牌资源 | 已知事实 | 干净仓库直接重建可能产生 UI 资源差异/哈希差异 | 与用户确认品牌资源是否提交；不影响本次安装与核心验证 |
| U10 | 旧构建记录文件 `artifacts\package-061-build.json` / `setup-061-build.json` | 已披露 | 内容为早前构建哈希，易误读 | 以报告 07 与最终文件实际哈希为准；后续可清理/重写记录 |
| U11 | Authenticode 签名、GitHub Release | NOT TESTED / 禁止 | 未付费签名、未发布 | 需用户另行决定与操作 |
| U12 | 真实干净物理 Windows 机器全新安装 | NOT TESTED（隔离目录与脚本化安装生命周期已测） | 其它机器环境差异（安全软件、权限策略）未覆盖 | 后续目标机验收 |

## 3. 结论

- 功能实现与自动化回归层面：录制、封装、校验、数据库、文件操作、安全边界、网关关闭与启动竞态修复均已闭环，58/58 网关测试、6/6 回退专项、6/6 故障注入、5/5 系统集成及最终安装版 WebView2 实机走查通过。
- 由于 U1（24h 连续 soak）未完成且若干实机矩阵项未测，整体日常使用验收为 **CONDITIONAL_PASS**，不能记为完全 PASS。