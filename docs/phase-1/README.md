# Phase 1：基础修复与架构落地记录

- 日期：2026-12-28
- 分支：`feat/dplus-phase-1`
- 基线：`docs/dplus-phase-0` @ `2492f309d80d9387647fba8a5373d470aba88881`（Phase 0 十三份文档未修改）
- 范围：三个 P0 修复、SQLite 产品数据层、`/api/v1` 控制面、自动 Remux 持久化队列雏形及回归测试。

## 1. 已落地实现

### 1.1 SQLite 产品数据层

- `project/birecorder-gateway/src/product-db.js`
  - 使用 Node 22 内置 `node:sqlite`；`journal_mode=WAL`、`synchronous=FULL`、`foreign_keys=ON`、`busy_timeout=5000`。
  - 迁移 v1 建立七类实体表及校验记录表：`live_rooms`、`recording_sessions`、`recording_history`、`media_artifacts`、`integrity_checks`、`remux_jobs`、`notifications`、`application_settings`；迁移记录写入 `runtimeDir/migration-v1-report.json`。
  - `ProductDatabase.transaction(fn, { immediate })` 使用 `BEGIN IMMEDIATE`，避免并发写丢失。

- `project/birecorder-gateway/src/product-service.js`
  - 设置键与默认值：`appearance.theme=dark`、`remux.auto_enabled=true`、`remux.concurrency=1`、`remux.stability_ms=5000`、`remux.max_attempts=3`、`remux.retry_base_delay_ms=2000`、`storage.retain_originals=true`（不可关闭）等。
  - 旧 `rooms.json` / `ui-settings.json` 首次迁移前备份至 `runtime/migration-backup-*`，旧 JSON 继续作为兼容镜像写入（满足旧 UI/旧测试）。
  - 启动恢复：将残留 `starting/recording/stopping` 会话收敛为 `interrupted`，历史状态同步为 `interrupted`、失败码 `PROCESS_INTERRUPTED`，不删除文件。
  - 历史 `legacy complete → completed`、`legacy incomplete → interrupted`；对外仅输出 `recording | completed | interrupted | failed`。
  - 完整性四态 `unverified | verified | failed | error`；`checksumVerified` 仅为 `integrity_state === 'verified' && sha256 != null` 的派生值；每次真实 SHA-256 校验写入 `integrity_checks`。
  - `completeRemuxJob()` 在单事务内原子写入输出 artifact、校验记录、任务 Completed 与成功通知，再发出事件。

### 1.2 自动封装队列

- `project/birecorder-gateway/src/remux-queue.js`
  - 持久化单 worker 队列；状态 `Pending | Running | Verifying | Completed | Failed | RetryPending | Interrupted | Cancelled`。
  - 默认并发 1、默认自动开启；可在 ProductService 设置中读取 `auto_enabled / concurrency / stability_ms / max_attempts / retry_base_delay_ms`。
  - 启动时 `initialize()` 将中断的 `Running/Verifying` 恢复为 `Interrupted`，检查已发布输出/manifest 或转入重试/失败，不丢任务记录。
  - 入队门禁：源文件已登记、大小 > 0、不是活动录制会话的原文件（`ARTIFACT_ACTIVE`）、去重键 `sourceArtifactId + container + requestId`；同一源存在已有活动/完成任务返回 `JOB_EXISTS`。
  - 执行：等待源文件稳定窗口 → 调用现有 `birecorder-media/media-cli.mjs remux`，MP4 失败且可重试容器问题时回退 MKV → 独立校验 manifest、输出存在/大小/独立 SHA-256、源文件 `source.unchanged` 与前后哈希、probe 视频轨数量、独立 FFmpeg 解码。
  - 原始文件保护：任何路径均不删除/改写原始文件；失败保留原件与临时产物；成功输出使用 `.remux.mp4/.mkv` 新文件原子发布。
  - 重试与失败分类：可重试错误进入 `RetryPending` 并按 `attempt` 调度；超过最大次数落 `Failed` 并写错误通知。

### 1.3 控制面与接口

- `project/birecorder-gateway/src/ui-adapter.js`
  - `snapshot()`、`/api/recordings`、`/api/files` 改为以 SQLite 历史/资产为主来源，保留旧 `/api/*` 兼容响应形态。
  - 新增 `/api/v1/*`：`status`、`snapshot`、`rooms`、`rooms/:id/monitor`、`rooms/:id/commands`、`recordings`、`artifacts`、`artifacts/:id/verify|play|repair|delete`、`remux-jobs`、`remux-jobs/:id/retry|cancel`、`notifications`、`settings`、`logs`、`version`。
  - v1 命令调用 Core 时按 `platformRoomId` 解析实际 Core `objectId`，兼容 Mock 与真实 Core API；录制命令统一为 `start | stop | split`。
  - `/api/v1/artifacts` 输出 `integrity` 对象与派生的 `checksumVerified`；`/api/files` 不再输出扫描器硬编码值。
- `project/birecorder-gateway/src/gateway.js`
  - 新增 `/api/v1/events` SSE（复用同源 Cookie 或 token 校验，15s 心跳，关闭时清理）；新增 `/api/v1/credentials`。
  - 优雅关闭时调用 `uiAdapter.close()` 停止队列/产品层定时器并关闭 SQLite。
- `project/birecorder-gateway/src/status.js`
  - 统一记录状态归一化与录制命令白名单。

### 1.4 三个 P0 修复

1. **`segment` 与 `split` 契约不匹配**
   - 根因：Vue UI `RecordingCommand.action` 与按钮调用发送 `segment`，Gateway 白名单仅允许 `start|stop|split`，导致分段请求被 400/404 拒绝。
   - 修复：`types.ts`、`useAppState.ts`、`RoomsPage.vue` 全部改为 `split`；Gateway `status.js` 作为唯一命令白名单；legacy 与 v1 路由均校验同一白名单；Core 调用地址解析为实际 `objectId`。
   - 验收：`test/phase1-product.test.mjs` P0 回归通过；旧 `segment` 返回 `INVALID_RECORDING_COMMAND`。

2. **`complete/incomplete` 与 UI 状态映射不一致**
   - 根因：旧文件扫描直接产生 `complete/incomplete`，UI 期待 `completed/interrupted/failed/recording`；不同入口各自解释状态。
   - 修复：`normalizeHistoryStatus()` 统一旧值映射；产品历史输出 canonical 状态，legacy 文件字段保留 `legacyStatus`；`/api/recordings` 只返回 DB 历史并使用 canonical 状态。
   - 验收：`test/file-index.test.mjs` 与 P0 回归覆盖 `complete→completed`、`incomplete→interrupted`。

3. **`checksumVerified` 缺少真实数据来源**
   - 根因：旧 `file-index.js` 对所有扫描文件硬编码 `checksumVerified:false`；UI 无真实校验链路。
   - 修复：移除扫描器硬编码；以 `media_artifacts.integrity_state + sha256 + integrity_checks` 为唯一真相；新增 `POST /api/v1/artifacts/{id}/verify`（以及旧兼容 `/api/files/{id}/verify`）执行真实 SHA-256 并落库；封装输出由 `completeRemuxJob` 在独立校验后落库；`checksumVerified` 仅为派生值。
   - 验收：`phase1-product.test.mjs` 覆盖 `unverified → verified → failed → error(FILE_MISSING)` 与 `checksumVerified` 派生；`ui-file-ops.test.mjs`、`file-index.test.mjs`、`selftest.js` 快照断言通过。

## 2. 设计修订记录（与 Phase 0 文档差异）

| 编号 | Phase 0 文档 | 现行实现（用户 D4 决策优先） | 说明 |
| --- | --- | --- | --- |
| R-01 | `05-persistent-data-model.md`、`06-interface-contracts.md` 使用 `unverified/verified/failed/missing` 五态中的 `missing` | 采用用户 D4 明确要求的四态 `verified/failed/unverified/error` | 文件缺失不再单列第五态，统一为 `integrity_state='error'` + `integrity_checks.error_code='FILE_MISSING'`（用户回收站为 `USER_RECYCLED`）。`checksumVerified` 仍严格派生。Phase 0 原文保留不改，作为历史设计依据；后续文档与新代码以本修订为准。 |
| R-02 | `06-interface-contracts.md` 建议 verify 异步返回 202/queued | Phase 1 当前实现为同步执行真实 SHA-256，成功返回 `200 { data: MediaArtifact, meta: { verification } }`，活跃录制/缺失返回 409/错误 | 资产文件通常在本地且可接受小文件同步计算；后续如需大文件异步化，保持 `integrity_checks` 与四态落库契约不变，可增加 job 状态或 202 分支。 |
| R-03 | Phase 0 建议 `file-index` 与资产登记分离 | Phase 1 保留 FileIndex 只读扫描作为发现来源，扫描结果统一经 `reconcileArtifacts()` 写入 `media_artifacts`；新增对 `.mkv` 文件扫描支持，以覆盖 Remux 回退输出与 MKV 源文件 | 避免直接把扫描结果当历史；未关联文件登记为 `orphan/sidecar`，不伪造 `recording_history`。 |
| R-04 | BackendHost 原有设计假定存在交互式桌面控制台 | 增加无控制台环境降级：`AllocConsole` 失败时记录 `console-unavailable`，子进程以 `CreateNoWindow=true` 启动，关闭时在 2 秒有界等待后强制结束进程树 | 为无头测试/服务化运行提供可用性；交互式桌面仍走原私有控制台 + `CTRL_BREAK` 优雅关闭路径。无控制台下不再因为 `AllocConsole` 失败拒绝启动。 |

## 3. 验证证据

执行环境：Windows 本地，Node v22.23.2，PowerShell 7.6.4，dotnet SDK 8.0.100，FFmpeg 使用 `project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/ffmpeg/ffmpeg.exe`。

- Core 构建：`experiments/tools/dotnet/dotnet.exe build BililiveRecorder.Cli/BililiveRecorder.Cli.csproj -c Debug` 成功（0 错误；8 个既有 NuGet 漏洞告警，未修改 Core 源码；仅生成构建产物供集成测试）。
- Gateway `node --test test/*.test.mjs`：41/41 通过。
  - 含新增 `test/phase1-product.test.mjs` 4 项、`test/remux-queue.test.mjs` 2 项。
- Gateway `npm test`（`node test/selftest.js`）：36/36 通过；报告副本见 `docs/phase-1/evidence/gateway-selftest.json`。
  - 说明：由于本执行器无交互式控制台，官方 CLI 集成用例命中 `console-unavailable` 分支；`official CLI GraphQL HTTP and WebSocket handshake` 对无控制台环境验证了 `ctrl-break-unavailable` + 有界强制回收契约（`forced=true`，子进程退出码 -1），交互式桌面私有控制台 `CTRL_BREAK` 优雅关闭分支需在桌面会话复验并如实保留为待复验项。
- UI 类型检查：`npm run typecheck` 通过（退出码 0）。
- UI Gateway 构建：`npm run build:gateway` 通过（Vite 47 modules，产物输出至 `dist-gateway/`）。
- 本地 UI 依赖由 `npm ci --cache .npm-cache --prefer-offline` 安装（`node_modules` 为本地构建依赖，不提交）。

## 4. Phase 1 仍待推进/风险

- `BackendHost file-closed-check`：队列已有 `service.fileClosedCheck` 钩子，但尚未接入 BackendHost 的文件占用/关闭确认；当前以活动会话状态 + 文件稳定窗口作为门禁，Phase 3 前完成接入或补充等效验证。
- `/api/v1/events` SSE 与更多 v1 API 尚未加入独立自动化测试；Phase 2 录制控制面扩展时补齐。
- 同步 verify 接口对大文件可能阻塞请求；Phase 3 文件管理阶段评估异步化。
- 真实 B 站账号登录 / Cookie / 真实直播录制 / 正式 GitHub 发布仍未授权，Phase 1 验证全部基于 Mock、合成流和隔离临时目录，不构成真实 B 站 PASS。
- Phase 2–5 尚未开始。