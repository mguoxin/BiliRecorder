# BiliRecorder 0.6.1 核心录播链路测试报告

- 报告编号：03
- 测试版本：0.6.1（最终源码提交 `30f5572f822c068d31c76463e86ef7f70d58a33a`；最终 Windows 安装包 SHA-256 `D13625EC925D775FE479B740A28096961919A27AF7CD785B902720186AED8197`）
- 测试日期：2026-12-28（UTC+8）
- 结论：**CONDITIONAL_PASS**（隔离测试与真实 FFmpeg/BackendHost 链路覆盖项全部 PASS；真实 B 站直播录制 **WAITING_FOR_USER_AUTHORIZATION**；24 小时 soak 见报告 04 为 **NOT TESTED**）

## 1. 测试环境

| 项目 | 值 |
| --- | --- |
| 主机/系统 | REDMIBOOKPRO202，Windows NT 10.0.26300.0，本机 PowerShell 7.6.4 |
| 测试数据 | 全部隔离临时目录、Mock FLV 直播源、FFmpeg testsrc2/sine 合成媒体；未使用用户真实录播或真实 B 站数据 |
| 测试工具链 | Node 24.22.3、FFmpeg n9.0.2（随最终包/构建运行时）、BililiveRecorder CLI（上游 v2.20.0 基线构建 v2.20.1）、BackendHost Release |
| 最终网关全量测试 | `artifacts\acceptance-060\gateway-tests-final5.log`：58 tests / 58 pass / 0 fail / 0 skipped，duration 85.5s（最终源码 `30f5572`；含启动窗口内关闭处理回归） |
| 独立回退专项 | `artifacts\acceptance-060\remux-fallback-test.log`：remux-queue 6/6 PASS（含新增 MP4→MKV 回退） |
| 系统集成 | `artifacts\system-integration-061\system-integration.json`：5/5 PASS |
| 故障注入 | `research\stage-4\logs\faults-2026-12-28T10-27-51-069Z-result.json`：6/6 PASS（0.6.1 早前候选构建，后续网关仅改变关闭退出方式；最终包 900s soak 注入见报告 04） |

## 2. 链路逐项验证结果

链路目标：录制任务创建 → 媒体文件写入 → 文件关闭探测 → 自动封装 → 独立校验 → 数据库更新 → UI/API 展示。

| 检查项 | 实际操作/自动化证据 | 实际结果 | 状态 |
| --- | --- | --- | --- |
| 录制任务创建与媒体文件写入 | Mock Bilibili 流 + 真实安装包桌面壳/Gateway/Core 的 900s 短时 soak：创建房间、开始录制、文件持续增长并自动分段；最终 `validateMedia` 校验录制输出；孤立故障注入 `ui-room-persists-core-restart` 验证 UI API 添加房间并跨 Core 重启持久化 | 录制期间媒体从数 MB 增长到约 99 MB（详见报告 04 最终数据），采样 `grew=true`、产生新分段文件；没有异常路由请求 | PASS |
| 文件关闭探测，未关闭不会提前封装 | `remux-queue.test.mjs`：`file-closed-check gate defers remux while a writer holds the source and runs after it closes`（真实 BackendHost `file-closed-check` 返回 WRITER_OPEN，任务保持 Pending 且 `attempt.count=0`，日志 `file still held by writer`；关闭句柄后才 Completed） | 未关闭时 0 次尝试封装；关闭后自动完成并校验 | PASS |
| 原始文件始终保留 | 手动 remux 测试断言原始文件 SHA-256 字节完全一致且输出文件路径不同；自动封装测试断言源文件存在；损坏输入测试断言源字节完全不变；MP4 回退 MKV 测试断言源 FLV SHA-256 完全不变；系统集成与修复测试均保留原件 | 所有封装/修复/回退/失败路径均未修改或删除原件 | PASS |
| 自动封装触发条件与独立校验 | `remux-queue.test.mjs`：`auto remux is triggered only after the recording session ends`；输出由 `media-cli` + FFmpeg 无损 Remux 生成，独立验证输出 SHA-256、尺寸、探测与解码，写入 `integrity_checks(remux_manifest)` 并验证 `integrity.state=verified`、`checksumVerified=true` | 会话结束前手动封装被 `ARTIFACT_ACTIVE` 拒绝；结束后任务自动完成并独立验证；损坏输入任务 Failed 且原件不动 | PASS |
| 封装失败重试 | `phase2-reliability.test.mjs`：`ENOSPC schedules retry with disk_low notification and never touches source`；`remux-queue.test.mjs`：pending job 取消后手动重试至 verified completion、重启恢复 Running 任务为 RetryPending 并完成 | 瞬时失败进入 RetryPending 并生成磁盘不足通知，重试次数/退避生效；无转换失败损坏原件 | PASS |
| MP4 失败回退 MKV | 新增回归测试 `remux-queue.test.mjs` 第 2 条（2026-12-28 加入，`9a4634a`）：用 FLV(flv1+mp3) 构造 MP4 不支持编码的源，真实 FFmpeg 对 MP4 失败后自动以 `-c copy` 重试 MKV | 任务 Completed，`outputContainer=mkv`，输出扩展名 `.mkv`，独立校验 `verified`，源 FLV 哈希不变，日志包含 `mp4 failure ... retrying with MKV remux without re-encoding`；6/6 通过 | PASS |
| 重复任务不重复处理 | `manual remux ... deduplicates repeated requests`：相同 requestId 返回 `created=false` 同一 job；不同 requestId 对同一源返回 409 `JOB_EXISTS`；主动重复请求不会生成新输出 | 无重复封装/重复产物 | PASS |
| 取消任务不造成数据损坏 | `pending job can be cancelled and manually retried to verified completion`；取消/杀子进程后原始文件仍在，重试完成后独立校验通过 | 取消不破坏原件，可重新完成 | PASS |
| 数据库状态与媒体文件一致 | 58 项全量测试覆盖 schema 幂等迁移、WAL、生命周期历史/通知、四态 checksum 字段推导、VACUUM INTO、schema 版本过新保护、崩溃恢复、统计与文件索引；回退/修复任务写入 `repair_output`/`remux_output` 角色并保持外键一致 | 数据库记录与文件系统/校验记录一致，无伪造 checksum 或 duration | PASS |
| 异常退出后恢复 | `phase2-reliability.test.mjs`：`crash recovery A verifies already-published output without rerunning, C fails safely when source is gone`、`restart recovers an interrupted Running job to RetryPending`；孤立故障注入 6/6 PASS：Core kill 自动重启并恢复录制、Gateway kill 后 Shell 重启且清理旧 backend、Shell kill 后重启接管、房间跨 Core 重启持久化 | 异常后自动恢复或安全失败；没有遗留孤立任务破坏原件 | PASS |
| 长中文路径 SQLite | `phase1-product.test.mjs`：`product database opens and backs up under Windows long Chinese path (>260)`（95+95 字符中文路径）；修复 `product-db.js` `sqliteFsPath()` 使用 `\\?\`/`\\?\UNC\` 扩展路径用于打开、VACUUM INTO 目标、备份只读校验 | 260+ 中文路径下打开/迁移/备份通过；长路径修复已进入最终安装包（安装版 `gateway/src` 与源码校验一致） | PASS |
| 端到端故障与结果校验 | 最终包 900s 增强 soak（Mock 直播源，注入网络暂停/恢复、Shell kill/重启、Core kill/恢复、Gateway kill/恢复、再次网络暂停/恢复），最终停止录制并 `ffprobe/ffmpeg` 独立验证媒体；详见报告 04 | 5 个注入事件全部恢复，录制持续/自动分段；最终检查结果见报告 04 | 见报告 04 |

## 3. 详细测试输出摘要

- 最终完整网关测试（`gateway-tests-final5.log`）：`tests 58 / pass 58 / fail 0 / cancelled 0 / skipped 0`，duration 85.5s。含录制/自动封装/文件关闭探测/重试/取消/崩溃恢复/ENOSPC/长路径/孤儿关联/重定位/脱敏诊断/系统集成相关单元与真实 FFmpeg 测试，以及新增的启动窗口关闭竞态回归（真实 CLI 子进程在会话文件刚可见时请求 `/__shutdown`，20 秒内退出通过）。
- MP4 回退专项（`remux-fallback-test.log`）：6/6 PASS；测试日志确认 MP4 失败路径后 MKV 输出完成。
- 系统集成（`system-integration.json`）：5/5 PASS：文件占用检测（WRITER_OPEN → NO_WRITER）、真实 Windows 回收站、真实 Explorer 打开并选中目录、默认播放器打开隔离 MP4、无真实录播数据参与。
- 故障注入（`faults-2026-12-28T10-27-51-069Z-result.json`）：6/6 PASS：Core kill 恢复+重复实例拒绝、UI 房间跨 Core 重启持久化、Gateway 崩溃恢复、Shell 崩溃后接管、279 字符中文路径+junction 排除、ACL 写入拒绝恢复。

## 4. 未测试项与风险

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 真实 B 站账号/Cookie/直播流录制 | WAITING_FOR_USER_AUTHORIZATION | 不登录、不读取 Cookie、不做真实直播录制；Mock 与合成流不得冒充真实服务 |
| 24 小时连续核心链路 soak | NOT TESTED | 本轮完成最终包 900 秒增强 soak；24h 最长稳定性需另行运行并记录为未完成 |
| 真实物理断网/断流 | NOT TESTED（以 Mock `/__pause`/`/__resume` 模拟） | 未操作真实网卡断开 |
| 真实磁盘写满 | PARTIAL（ENOSPC 故障注入/ACL 写拒绝与空间不足单测） | 未对真实磁盘填满造成系统风险 |
| 取消正在运行的 FFmpeg 任务时极端竞态 | PASS（单测覆盖取消/重启恢复），未见问题，但未在真实慢速大文件 4K 录制上压测 | 长时间高码率录制待真实授权环境验证 |

## 5. 证据位置

- `artifacts\acceptance-060\gateway-tests-final5.log`
- `artifacts\acceptance-060\remux-fallback-test.log`
- `artifacts\acceptance-060\shutdown-exit-test2.log`
- `artifacts\system-integration-061\system-integration.json`
- `research\stage-4\logs\faults-2026-12-28T10-27-51-069Z-result.json`
- `research\stage-4\logs\soak-2026-12-28T11-35-05-881Z-result.json`（900 秒/实际 926 秒增强短时 soak）与最终安装包 90 秒精确哈希复核（见报告 04）
- 最终包真实 selftest：`artifacts\installer-acceptance-final4\installer-results.json`（`real-gateway-selftest-v2` PASS，39/39 checks，`productionGatewayVerified=true`，Shell PID 30008/Gateway PID 14804/Backend PID 29188，耗时 59.687s）及沙箱 `selftest-v2.json`；最终 0.6.1 精确安装包 90 秒增强 soak `research\stage-4\logs\soak-2026-12-28T12-18-43-487Z-result.json`（PASS，5 次故障注入全部恢复，解码 exit 0）
- 源码：`project\birecorder-gateway\test\remux-queue.test.mjs`、`phase1-product.test.mjs`、`phase2-reliability.test.mjs`、`shutdown-exit.test.mjs`、`src\remux-queue.js`、`src\product-db.js`。

## 6. 尚存风险

1. 真实 B 站直播源、真实长时录制（高码率、长时间写入、磁盘满）尚未授权验证。
2. 最终 900s soak 属短时增强验证，不能替代 24 小时验收；若长期运行出现内存增长或偶发断流重连，需要专门长时监控。
3. 自动封装依赖 FFmpeg 与 media-cli 对特定真实流封装的兼容性，本报告只证明合成流与测试媒体路径；真实 B 站 FLV 封装兼容性需在授权后实测确认。