# Phase 2 进度记录：自动封装与持久化历史

- 日期：2026-12-28
- 状态：**已完成**（代码与自动化证据见下；真实 B 站账号/Cookie/真实直播录制不在授权范围）
- 基线：`feat/dplus-phase-1` @ `3b8b50c80c54116b24bf2aa71217dabb08611f19`
- 完成提交：`8f60175 feat(phase2): harden recovery, backup, cancel/retry and SSE with tests`

## 已完成能力

### 1. 文件关闭门禁与统一修复队列

- 复用 `BackendHost file-closed-check`：探测失败或写者占用时推迟任务（defer），不消耗重试次数。
- `media-repair.js` 接入统一 `job_type='repair'` 队列，输出写入 `repair_output`，保留原始录播字节不变。
- `RemuxJob` 完整取消/重试链路：Pending → Cancelled → 手动重试 Completed；重启后 Running → Interrupted → RetryPending → Completed。
- 8 状态机与进度/错误持久化，Gateway 端到端日志可脱敏读取。

### 2. 故障恢复与数据安全

- 崩溃恢复 A：已发布输出独立校验通过后不重跑 FFmpeg。
- 崩溃恢复 B/C：真实媒体输出缺失/损坏与源文件缺失按 `SOURCE_MISSING` 等明确状态失败，不篡改原件。
- ENOSPC：进入 RetryPending 并写入 `disk_low` 通知，源字节保持不变。
- 数据库备份：`ProductDatabase.backupTo()` / `ProductService.backupDatabase()` 使用 `PRAGMA wal_checkpoint(TRUNCATE)` + `VACUUM INTO`，拒绝覆盖已有目标（`BACKUP_TARGET_EXISTS`），只读打开校验 `integrity_check=ok` 并返回大小、SHA-256、表清单；UI v1 `POST /api/v1/backup/database` 写入 runtime 备份目录。
- 数据库拒绝高版本 schema（`DB_VERSION_TOO_NEW`），备份可只读恢复读取。

### 3. 实时事件与 API

- 修复 SSE `/api/v1/events` 的 `sameOriginFetch` 时序死区（TDZ）缺陷。
- SSE 鉴权：无 token、错误 token、缺少 Origin 返回 401；合法流返回 `text/event-stream` 并发送 `: connected`；断开后二次连接成功。

## 验证证据

- `test/phase2-reliability.test.mjs`：5 项通过（备份一致性/哈希/恢复读取、schema 过高拒绝、统一 repair 队列原件不变、ENOSPC 重试与通知、恢复 A/C、取消与重启恢复）。
- `test/remux-queue.test.mjs`：5 项通过（含真实 BackendHost 写者占用门禁被推迟、写者关闭后自动完成）。
- Gateway 全量 `node --test test/*.test.mjs`：**50/50 通过**（0 fail / 0 skipped）。
- Gateway `node test/selftest.js`：**37/37 通过**；报告 `evidence/gateway-selftest.json`。
- 未通过降低断言、跳过失败测试或伪造结果方式宣布完成；合成媒体测试使用 staging FFmpeg 与合成样例，不接触真实直播。

## 边界与未覆盖项（透明记录）

- 真实 B 站账号登录、Cookie 读取/修改、真实直播录制、GitHub 正式发布未授权，未执行。
- 录制会话/历史链路使用 mock 官方 API + 合成小样文件验证；真实服务端到端验证标记 `WAITING_FOR_USER_AUTHORIZATION`。
- 数据库损坏/只读场景的 OS 层故障注入未单独覆盖；已覆盖备份、schema 过高、ENOSPC、写者占用与进程重启恢复。