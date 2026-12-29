# 06 接口契约设计

- 日期：2026-12-28
- 状态：[设计决策建议]（Phase 1–3 实施依据；本阶段不改代码）
- 范围：Vue UI ↔ Gateway 的产品 API；Gateway ↔ 官方 Core 适配契约要点；Gateway ↔ BackendHost/Media CLI 的受控调用契约。**不改变官方 BililiveRecorder 自身 API/GraphQL 契约**，Gateway 只是受信调用方与兼容代理。
- 统一原则：
  1. 词汇唯一：UI、Gateway、数据库、事件流对同一概念使用同一枚举；不把内部推断值暴露给 UI。
  2. 写操作显式：所有状态变化由 Gateway 产品服务执行并入库，UI 只能发意图命令，不能直接 PATCH 状态。
  3. 错误可操作：错误响应带稳定 `code`、中文 `message`、可选 `details` 与 `requestId`；不泄露秘密。
  4. 兼容迁移：Phase 1 修复现有 `/api/*` 的 P0；Phase 3 UI 切到 `/api/v1`，兼容层仅短期保留。

## 1. 传输、认证与通用约定

| 项目 | 约定 |
| --- | --- |
| Base URL | `http://127.0.0.1:<随机端口>/api/v1`（同源；仅回环） |
| 认证 | 沿用现有：`/__bootstrap` 获发会话凭证；API 请求带 `x-brec-token` 或受保护 `brec_ws` Cookie；Origin 必须等于 `http://127.0.0.1:<port>`；状态变更（POST/PUT/PATCH/DELETE）必须带 `x-brec-csrf`；Host 校验严格等于回环地址端口；详见 `gateway.js:393-470` |
| Content-Type | 请求/响应 `application/json; charset=utf-8`（日志导出等文件下载除外） |
| 时间格式 | UTC ISO-8601 带毫秒 `YYYY-MM-DDTHH:MM:SS.sssZ` |
| ID | 不透明字符串 ID（Gateway 生成）；房间号 `platformRoomId` 为整数；不把对象 ID 当路径参数以外的隐式业务键 |
| 分页 | 游标分页：`?limit=50&cursor=<opaque>`；响应 `meta.nextCursor` 为 `null` 表示结束 |
| 并发控制 | 写操作可带 `If-Match`/`version`；冲突返回 `409 CONFLICT`，由 UI 重读后再操作 |
| 响应包络（v1） | 成功：`{ "data": <object|array>, "meta": { ... }? }`；错误：`{ "error": { "code": "...", "message": "...", "details": { ... }?, "requestId": "..." } }` |
| HTTP 状态码 | 200 查询/更新成功；201 创建；202 已接受异步命令/任务；204 无内容；400 参数/校验错误；401 未认证；403 Origin/CSRF/越权；404 不存在；409 状态冲突/唯一冲突/活跃文件；412 前置条件失败；413 请求体过大；429 限流；500 内部错误；503 服务暂不可用（启动恢复中/Backend 不可用） |
| 幂等 | 写操作命令与任务创建使用幂等键（`Idempotency-Key` 头或 body `requestId`）；同一键重复提交返回同一结果/任务，不重复执行 |
| 大小限制 | 沿用 Gateway 现有请求体/响应上限（`gateway.js`/`ui-adapter.js` 有上限）；v1 请求体最大 1 MiB（日志/诊断导出除外）；错误不返回堆栈/绝对秘密路径 |

## 2. 统一枚举（跨 UI/API/DB）

| 枚举 | 允许值 | 用于 | 备注 |
| --- | --- | --- | --- |
| `ThemeMode` | `system \| light \| dark` | `settings.appearance.theme`、`/api/v1/settings` | 默认 `dark`；与 UI2 v2 一致 |
| `ConnectionState` | `connected \| reconnecting \| offline` | 顶部连接胶囊 | `mock` 仅开发测试 mock 使用，不进入生产 API |
| `LiveStatus` | `live \| offline \| unknown` | LiveRoom 实时投影 | `unknown` 在刚启动未同步或 Core 不可用使用 |
| `RecordingCommand` | `start \| stop \| split` | `POST /rooms/{id}/commands` | **唯一契约**：UI“分段”按钮必须发 `split`；禁止 `segment` |
| `RecordingHistoryStatus` | `recording \| completed \| interrupted \| failed` | 历史列表/详情/筛选 | `recording` 由活动会话投影；历史表只存后三者 |
| `RecordingSessionState` | `starting \| recording \| stopping \| completed \| interrupted \| failed` | 会话内部/诊断详情 | 不直接作为历史状态值暴露给 UI 列表 |
| `ArtifactRole` | `original_segment \| remux_output \| repair_output \| sidecar \| orphan` | 文件库/任务 | `orphan` 不属于任何历史 |
| `IntegrityState` | `unverified \| verified \| failed \| missing` | MediaArtifact | 不使用含糊的 `checksumVerified` 布尔作为真相 |
| `RemuxJobState` | `Pending \| Running \| Verifying \| Completed \| Failed \| RetryPending \| Interrupted \| Cancelled` | RemuxJob/队列/通知 | 见 07 状态机 |
| `RemuxJobType` | `remux \| repair` | RemuxJob | 媒体修复复用队列；与安装包无关 |
| `NotificationKind` | `recording_started \| recording_finished \| recording_failed \| remux_completed \| remux_failed \| disk_low \| backend_restarted \| update_available \| system` | 通知 | — |
| `NotificationSeverity` | `info \| success \| warning \| error` | 通知 | — |
| `ArtifactFormat` | `flv \| mp4 \| mkv \| ts \| m4v \| xml \| json \| jpg \| png \| other`（具体以 DB 为准） | 文件库 | UI 不依赖未知值崩溃，未知显示 `other` |

### 2.1 主要 DTO 形状（v1）

```jsonc
// LiveRoom
{
  "id": "uuid",
  "platformRoomId": 123456,
  "displayName": "主播名称",
  "title": "直播间标题",
  "liveStatus": "live",
  "recording": true,
  "autoRecord": true,
  "monitorEnabled": true,
  "quality": "原画",
  "recordingSessionId": "uuid|null",
  "activeRecordingStartedAt": "ISO|null",
  "lastSyncedAt": "ISO",
  "coreSyncState": "synced"
}

// RecordingHistory 列表项（活动会话与终态历史统一投影）
{
  "id": "history-uuid 或 active:<sessionId> 的稳定投影 ID（Phase 1 定；推荐活动会话也用 history 投影 uuid）",
  "sessionId": "uuid|null",
  "roomId": "room-uuid",
  "platformRoomId": 123456,
  "roomTitle": "快照标题",
  "anchor": "快照主播",
  "startedAt": "ISO",
  "endedAt": "ISO|null",
  "durationMs": 3600000,
  "sizeBytes": 123456789,
  "segmentCount": 3,
  "status": "completed",          // recording | completed | interrupted | failed
  "failure": { "code": "PROCESS_INTERRUPTED", "message": "服务重启，录制会话中断" } // 可空
}

// MediaArtifact
{
  "id": "uuid",
  "historyId": "uuid|null",
  "sessionId": "uuid|null",
  "roomId": "uuid|null",
  "role": "original_segment",
  "name": "123456-2026-12-28.flv",
  "path": "C:\\Users\\...\\recordings\\...", // 仅本地 UI 显示/复制；事件/通知默认不携带完整路径
  "sizeBytes": 123456789,
  "modifiedAt": "ISO",
  "format": "flv",
  "durationMs": null,
  "checksumVerified": false,
  "integrity": {
    "state": "unverified",        // unverified | verified | failed | missing
    "algorithm": "sha256",
    "value": null,                // 仅 verified/failed 且已计算时存在
    "verifiedAt": null,
    "missingAt": null,
    "errorCode": null
  },
  "job": { "activeJobId": "uuid|null", "state": "Pending|null" } // 便于文件库显示封装状态；详情以 job 查询为准
}

// RemuxJob
{
  "id": "uuid",
  "type": "remux",                // remux | repair
  "state": "Verifying",
  "sourceArtifactId": "uuid",
  "historyId": "uuid|null",
  "outputContainer": "mp4",
  "outputArtifactId": "uuid|null",
  "progress": { "phase": "verifying", "percent": null, "processedMs": 3500000 }, // 可空；不伪造百分比
  "attempt": { "count": 1, "max": 3, "nextAttemptAt": null },
  "error": null,                  // 或 { code, message, at, retryable }
  "logAvailable": true,
  "createdAt": "ISO",
  "startedAt": "ISO|null",
  "verifiedAt": "null|ISO",
  "finishedAt": "null|ISO",
  "updatedAt": "ISO",
  "version": 4
}

// Notification
{
  "id": "uuid",
  "kind": "remux_completed",
  "severity": "success",
  "title": "自动封装完成",
  "message": "【主播名】的录播已无损封装为 MP4",
  "payload": { "jobId": "uuid", "historyId": "uuid" },
  "readAt": null,
  "createdAt": "ISO",
  "expiresAt": "ISO|null"
}
```

> 说明：历史记录推荐按 05 号文档在会话开始时即创建 `recording_history` 行（`status='recording'`），会话结束时同事务更新为 `completed|interrupted|failed`，因此 `id` 在整个会话生命周期稳定；`RecordingHistory` 列表直接读取该表（活动会话显示 `recording`），UI 不需要理解 `RecordingSession` 内部状态。若最终实现 Phase 1 评审选择“读取时投影”，也必须保证对外 `historyId` 稳定且不伪造终态；本契约以外部可观察行为为准。

## 3. REST 接口清单

### 3.1 健康、状态与首屏快照

| 方法与路径 | 请求 | 成功响应 | 说明 |
| --- | --- | --- | --- |
| `GET /api/v1/status` | — | `{ data: { appVersion, gateway:{connected,transport,latencyMs,lastHeartbeat}, core:{running,pid,version,uptimeSeconds}, database:{state:'ready'|'migrating'|'error'}, remux:{workerState, runningJobId}, tray:{...}, startedAt } }` | 轻量状态；不含秘密 |
| `GET /api/v1/snapshot` | `?include=rooms,history,artifacts,jobs,notifications,settings,status`（默认全部首屏集，分页限制） | `{ data: { rooms: LiveRoom[], recordings: RecordingHistory[], files: MediaArtifact[], remuxJobs: RemuxJob[], notifications: Notification[], settings: AppSettings, status: AppStatus } }` | 首屏聚合；列表超过阈值时仅返回首屏页 + `meta.nextCursor`，由 UI 分页加载；`credentials` 状态走独立接口，不放入快照以免日志/缓存泄露 |
| `GET /api/v1/events` | `Accept: text/event-stream`（带认证 Cookie/Header） | `text/event-stream`；事件见第 7 节 | SSE；断线由 EventSource 自动重连，重连后 UI 重新 `GET /snapshot` 校准 |

### 3.2 直播间

| 方法与路径 | 请求 | 成功响应 | 说明/错误 |
| --- | --- | --- | --- |
| `GET /api/v1/rooms` | 分页/筛选 `?status=live\|offline\|recording\|all` | `{ data: LiveRoom[], meta }` | 只返回未软删除房间；实时状态由 RecorderBridge 提供 |
| `POST /api/v1/rooms` | `{ "roomId": 123456, "autoRecord": true }`；可带 `requestId` | `201 { data: LiveRoom }` | 校验正整数；重复返回 `409 ROOM_EXISTS`；调官方 CLI POST `/api/room` 后入库；失败不写半条记录 |
| `GET /api/v1/rooms/{id}` | — | `{ data: { room: LiveRoom, activeSession: RecordingSession\|null } }` | 404 `ROOM_NOT_FOUND` |
| `PATCH /api/v1/rooms/{id}` | `{ "autoRecord": true }`（不允许伪造 title/anchor；如需编辑标题说明只能来自 Core） | `{ data: LiveRoom }` | 对应现有 `ui-adapter.js:494-499` 冲突保护；修改 `autoRecord` 通过官方 `/api/room/{id}/config`，确认后更新本地偏好；409 `ROOM_FIELD_READONLY` |
| `DELETE /api/v1/rooms/{id}` | — | `200 { data: { ok: true } }` 或 `204` | 调官方 DELETE；本地软删除 `removed_at`；不删历史/文件；活动录制时按官方行为/返回 409 说明；无任何文件删除 |
| `POST /api/v1/rooms/{id}/commands` | `{ "command": "start"\|"stop"\|"split", "requestId"?: "..." }` | `202 { data: { commandId, roomId, command, acceptedAt } }` | 校验 enum；`command=split` 唯一合法分段值；Gateway 调官方 `/api/room/{id}/{command}`（`ui-adapter.js:509-516`）；官方拒绝/状态不允许 → 映射 `409 RECORDER_COMMAND_REJECTED`（原因为脱敏后 `details`）；`404 ROOM_NOT_FOUND`；`503 RECORDER_UNAVAILABLE` |
| `POST /api/v1/rooms/{id}/monitor`（兼容保留） | `{ "monitoring": true\|false }` | 当前官方核心无单房间关闭开关：`monitoring=false` 返回 `409 MONITOR_TOGGLE_UNSUPPORTED` 并说明替代方案（暂停自动录制/移除房间）；`monitoring=true` 返回当前房间 | 不伪造监控关闭；见 05 LiveRoom 说明 |

**命令结果收敛**：`202` 只表示 Gateway 已接受并向官方 CLI 发出命令；房间实际状态通过 `room.updated`/`recording.updated` 事件和 `GET /rooms/{id}` 收敛。UI 按钮进入短暂 pending 态，超时（例如 10s）显示“状态未确认，点击刷新”而不是伪成功。

### 3.3 录制历史与会话

| 方法与路径 | 请求 | 成功响应 | 说明 |
| --- | --- | --- | --- |
| `GET /api/v1/recordings` | `?status=recording\|completed\|interrupted\|failed&roomId=&from=&to=&sort=newest\|largest\|longest&limit=&cursor=` | `{ data: RecordingHistory[], meta:{nextCursor, counts:{all, recording, completed, interrupted, failed}} }` | 状态词汇仅上述 4 值；查询数据库（必要时联查活动会话投影）；**禁止**接受/返回 `complete`/`incomplete` |
| `GET /api/v1/recordings/{id}` | — | `{ data: { history: RecordingHistory, session: RecordingSession\|null, artifacts: MediaArtifact[], remuxJobs: RemuxJob[] } }` | 详情聚合；404 `RECORDING_NOT_FOUND` |
| `POST /api/v1/recordings/{id}/relink`（Phase 4 可选） | `{ "artifactId": "...", "newPath": "..." }` 或候选选择 | `{ data: MediaArtifact }` | 只允许重新定位文件，不可伪造历史；路径校验+哈希核对见 05 |
| `POST /api/v1/recordings/{id}/delete-metadata` | 默认不提供；如需清理历史记录元数据，必须显式设计并只删数据库记录（不删文件）且仅对无运行任务历史允许 | — | 是否提供待负责人决定；V1 默认不提供“删除历史”或仅提供“隐藏”，防止误以为文件被删 |

### 3.4 媒体文件与校验/修复

| 方法与路径 | 请求 | 成功响应 | 说明/错误 |
| --- | --- | --- | --- |
| `GET /api/v1/artifacts` | `?roomId=&historyId=&role=&integrity=&format=&query=&limit=&cursor=` | `{ data: MediaArtifact[], meta }` | 文件库统一列表；`checksumVerified` 由 `integrity.state=verified && sha256 != null` 计算 |
| `GET /api/v1/artifacts/{id}` | — | `{ data: MediaArtifact & { jobs: RemuxJob[] } }` | 详情 |
| `POST /api/v1/artifacts/{id}/verify` | `{}`；可带 `requestId` | `202 { data: { verificationId, artifactId, state:'queued' } }` → 完成后事件 `artifact.updated`；或对小文件同步返回 `200 { data: MediaArtifact }`（Phase 1 推荐统一异步/可轮询，避免阻塞 HTTP） | 活跃录制文件返回 `409 ARTIFACT_ACTIVE`；路径越界/缺失 `404`/`409 ARTIFACT_MISSING`；计算真实 SHA-256 并写库；不得返回 `verified` 除非哈希已落库 |
| `POST /api/v1/artifacts/{id}/play` | `{}` | `200 { data: { played: true } }` | 经 BackendHost 现有 `file-play` 安全调用打开默认播放器；路径检查；失败 403/502 |
| `POST /api/v1/artifacts/{id}/repair` | `{ "requestId"?: "..." }` | `202 { data: RemuxJob }` | 创建 `job_type='repair'` 任务，走单任务队列；禁覆盖；源文件不可修改 |
| `DELETE /api/v1/artifacts/{id}` | 仅允许用户显式删除（回收到系统回收站），需 CSRF；活动录制/被活动任务引用 → `409 ARTIFACT_IN_USE` | `200 { data: { recycled: true, artifact: MediaArtifact } }` | 经 BackendHost `file-recycle`；数据库标记 `missing/user_recycle`；不删历史/任务；原始文件只能回收站 |
| `POST /api/v1/directories/open` | `{ "path": "...", "target": "directory\|parent" }` | `200 { data: { opened: true } }` | 保留现有 `ui-adapter.js:455-456`/`FileOperations.cs` 受控打开；只允许已登记/数据根路径；Phase 4 收紧 |

### 3.5 自动封装/修复队列

| 方法与路径 | 请求 | 成功响应 | 说明 |
| --- | --- | --- | --- |
| `GET /api/v1/remux-jobs` | `?state=&type=&roomId=&historyId=&sourceArtifactId=&limit=&cursor=` | `{ data: RemuxJob[], meta:{countsByState} }` | 队列面板/文件库状态；状态为 8 个 07 枚举值 |
| `GET /api/v1/remux-jobs/{id}` | — | `{ data: RemuxJob }` | 404 `REMUX_JOB_NOT_FOUND` |
| `POST /api/v1/remux-jobs` | `{ "sourceArtifactId": "...", "container": "mp4"\|"mkv"?: 可选, "requestId": "..." }` | `201/200 { data: RemuxJob }` | 手动创建 Remux；自动决定容器时省略；源必须存在且已登记（孤儿需先手动 Remux 也允许，但需通过安全校验/标记）；幂等：相同 `requestId` 返回同任务；源缺失 `409 SOURCE_MISSING`；已有进行中/完成自动任务按去重规则返回已有任务（200）或 `409 JOB_EXISTS`（带已有任务详情） |
| `POST /api/v1/remux-jobs/{id}/retry` | `{}` | `200/202 { data: RemuxJob }` | 仅 `Failed`（可重试错误）/`Cancelled` 可重试；`RetryPending` 已排队返回 409 或当前任务；重试重用同一 job、`attempt_count` 递增，受 `max_attempts` 限制；源缺失需先 relink |
| `POST /api/v1/remux-jobs/{id}/cancel` | `{}` | `200/202 { data: RemuxJob }` | 仅 `Pending`/`RetryPending`/`Interrupted` 可直接取消；`Running`/`Verifying` 发取消信号并等待进程退出（超时强杀），若尚未原子发布则 `Cancelled`，若已发布则最终 `Completed`（不谎报取消）；`Completed/Failed` 返回 `409 INVALID_STATE_TRANSITION` |
| `GET /api/v1/remux-jobs/{id}/log` | `?tail=200` | `{ data: { jobId, lines: string[], truncated } }` | 脱敏日志；不返回完整命令行中的敏感参数；日志上限 |
| `POST /api/v1/remux-jobs`（repair 无独立入口，走 artifact repair） | — | — | 保持单一队列语义 |

### 3.6 通知中心

| 方法与路径 | 请求 | 成功响应 | 说明 |
| --- | --- | --- | --- |
| `GET /api/v1/notifications` | `?unread=true&limit=&cursor=` | `{ data: Notification[], meta:{unreadCount, nextCursor} }` | 按 `createdAt DESC` |
| `POST /api/v1/notifications/{id}/read` | `{}` | `{ data: Notification }` | 幂等；已读再标仍 200 |
| `POST /api/v1/notifications/read-all` | `{}` | `{ data: { updated: number } }` | — |
| `DELETE /api/v1/notifications/{id}` | — | `204` | 只能删通知元数据 |
| `POST /api/v1/notifications/clear` | `{}` 或 `{ "onlyRead": true }` | `{ data: { deleted: number } }` | 默认只允许清理已读/过期，避免误删未读关键失败通知 |

### 3.7 设置、凭据与诊断日志

| 方法与路径 | 请求 | 成功响应 | 说明 |
| --- | --- | --- | --- |
| `GET /api/v1/settings` | — | `{ data: AppSettings }` | 返回合并默认值后的全量设置；不返回秘密；字段如 `{ theme:'dark', closeToTray:true, minimizeToTray:true, autoRemux:true, remuxConcurrency:1, retainOriginals:true, logLevel:'info', ... }`（最终字段名 Phase 1 冻结，保留旧兼容映射） |
| `PATCH /api/v1/settings` | 部分字段；如 `{ "theme":"dark" }`、`{ "autoRemux": true }` | `{ data: AppSettings }` | 校验值域；`retainOriginals` 只能 true（false 返回 `400 SETTING_IMMUTABLE`）；`remuxConcurrency` 只能 1（`400 SETTING_OUT_OF_RANGE`）；`appearance.theme` 同步写入数据库 |
| `GET /api/v1/credentials/status` | — | `{ data: { configured: boolean, updatedAt: ISO\|null, requiresRestart: boolean } }` | 沿用现有 `/api/credentials` 的状态形状；**永不返回 Cookie** |
| `PUT /api/v1/credentials` | `{ "cookie": "..." }`，请求体禁止日志记录；TLS 仅回环 | `{ data: { configured: true, updatedAt, requiresRestart: true\|false } }` | 经现有 DPAPI 保存；不返回输入值；如采用现有 `/api/credentials` 路径兼容，Phase 1 先保留现有行为并补测试 |
| `DELETE /api/v1/credentials` | — | `{ data: { configured: false, updatedAt, requiresRestart } }` | 清除 DPAPI 文件/内容；不写日志 |
| `GET /api/v1/logs` | `?level=&source=gateway\|backend-host\|core\|media\|ui\|installer&keyword=&since=&until=&limit=&cursor=` | `{ data: LogEntry[], meta }` | 服务端脱敏；`limit` 上限沿用 500；关键字搜索不返回原始未脱敏行 |
| `POST /api/v1/diagnostics/export` | `{ "destinationDir": "..." }`（仅允许数据目录内或经用户选择的已授权目录） | `202 { data: { exportId, state:'queued' } }` | 导出脱敏诊断包：版本、环境、日志摘要、状态快照、任务摘要、迁移报告；**排除** `credentials.dpapi`、`gateway-control.json`、Cookie/Token/密码、完整敏感请求；完成后通知 |
| `GET /api/v1/version` | — | `{ data: { appVersion, coreVersion, upstream:{ tag, commit }, buildId } }` | 关于页/支持诊断 |

## 4. 三个 P0 的接口修复方案（Phase 1 必做，Phase 0 只分析）

### P0-1：UI `segment` 与 Gateway `split` 契约不匹配

**现状（[已验证事实]）**：

- `project/birecorder-ui/src/types.ts:134`：`RecordingCommand { action: 'start' | 'stop' | 'segment' }`。
- `project/birecorder-ui/src/pages/RoomsPage.vue:173,236` 使用 `segment` 动作；`src/api/client.ts:110-115` 将 body 原样 POST 到 `/rooms/{id}/record`。
- `project/birecorder-gateway/src/ui-adapter.js:509-512`：只接受 `body.action` 为 `['start','stop','split']`，否则 400 “录制命令必须是 start、stop 或 split。”。
- 结果：UI 点击“分段”必然 400，且无有效回归测试覆盖。

**修复设计（Phase 1 推荐）**：

1. 统一词汇为 `start | stop | split`（与官方 CLI/现有 Gateway 一致；`split` 是官方动作名；UI 中文标签仍为“分段”）。
2. UI：`RecordingCommand` 改为 `{ action: 'start' | 'stop' | 'split' }`（Phase 1 保留旧 `/rooms/{id}/record` 接口路径时用 `action`；Phase 3 `/api/v1` 切到 `POST /rooms/{id}/commands` body `{command}`）；`RoomsPage.vue` 的分段按钮发 `split`；不保留 `segment` 兼容别名，避免双词汇长期漂移。
3. Gateway：`ui-adapter.js` 对旧接口仍只接受 `start|stop|split`；新增 `/api/v1/rooms/{id}/commands` 复用同一校验函数，禁止两处各自维护列表（提取共享常量/校验模块）。
4. 测试：
   - UI 单元/类型测试：保证分段 UI 触发 `runRecordingCommand(roomId,'split')`，且类型不允许 `segment`。
   - Gateway `ui-rooms.test.mjs` 新增：发送 `{action:'split'}` → 调到 mock 官方 `/api/room/{id}/split` 且返回 200；发送 `{action:'segment'}` → 400（明确拒绝）；发送非法值/缺失 → 400。
   - UI–Gateway 联调 e2e：在网关模式下对“分段”按钮点击并验证无 400、请求体为 `split`。
5. 验收：grep 全产品源码不存在 UI 侧发送 `segment` 的路径（历史文档/迁移说明除外）；集成测试通过；不修改 Core。

### P0-2：`complete/incomplete` 与 UI 状态映射不一致

**现状（[已验证事实]）**：

- Gateway `file-index.js:68-105` 输出状态集合 `incomplete`（0 字节）、`recording`（活跃或最近修改）、`complete`；`file-index.js:98` 直接把该值写进 `recordings[].status`。
- UI `types.ts:4` 只允许 `completed | interrupted | failed | recording`；`HistoryPage.vue:31-41,73` 只筛选/显示 `completed/interrupted/failed/recording`，`completed` 统计只数 `status==='completed'`，因此真实索引出来的 `complete` 记录永远不计入已完成、筛选也不匹配。
- `project/birecorder-ui/tests/gateway-ui-e2e.mjs:26-30` 用合成 `completed` 数据/场景掩盖了该不一致（合成接口未经过真实的 `file-index` 映射）。

**修复设计（Phase 1 推荐）**：

1. 统一对外历史状态枚举为 `recording | completed | interrupted | failed`；禁止任何 API 字段（尤其是 `recordings[].status`、`files[].historyStatus`）返回 `complete`/`incomplete`。
2. Phase 1（不等待 Phase 2 SQLite）先修现有扫描映射并在代码中写出明确转换函数（单一来源 `normalizeHistoryStatus`）：
   - Core 活跃会话/活跃房间对应或最近修改且属于活动录制 → `recording`；
   - 0 字节且非活动录制 → `interrupted`（没有有效媒体内容，不能称已完成）；
   - 历史终态由会话产生前，扫描对已结束录制只能按可验证条件映射：非活动、非零字节、非活跃会话 → `completed` 仅限“属于已确认结束的会话”的文件；无会话的扫描文件应输出为“未关联文件”（`orphan` artifact），不进入历史列表或标记为 `completed`（这是 05 数据模型原则的向后兼容落地）。
   - 若继续读取旧 `file-index.js` 的推断结果用于迁移期兼容接口，则至少把 `complete → completed`、`incomplete → interrupted` 作为临时边界映射并标记 `legacyInferred=true`（不进入 `/api/v1` 历史）；Phase 1 不得再用 `complete` 直接返回给 UI。
3. UI：`HistoryPage` 状态显示与过滤按 4 个规范值；未知状态不应静默显示为“已完成”，必须回退显示“未知状态”并记录前端错误（防御未来契约漂移）。
4. 测试纠偏：
   - 修改 `gateway-ui-e2e.mjs` 的合成夹具，使用**真实映射路径**或由真实 `file-index` 输出驱动；移除“合成 `completed` 绕过映射”的假绿；新增原始值 `complete/incomplete` 输入→规范输出的表驱动单测。
   - 增加 UI e2e：Gateway 返回 `completed` 时完成筛选/统计正确；`interrupted/failed/recording` 各自筛选正确；Gateway 若误发未知值，UI 不误报已完成。
   - 验收：`rg "'complete'"`/`"incomplete"` 在 OCR 无关的 history status 输出路径中不存在；真实链路测试通过（非仅 mock 合成）。

### P0-3：`checksumVerified` 缺少真实数据来源

**现状（[已验证事实]）**：

- `project/birecorder-gateway/src/file-index.js:82` 每个文件硬编码 `checksumVerified: false`。
- `project/birecorder-ui/src/pages/LibraryPage.vue:30,74,106` 依赖该布尔展示“已校验/待校验”；由于恒为 false，统计与标记不反映真实校验。
- 当前没有哈希校验记录表/文件/接口；`birecorder-media` 的 Remux 会计算输出哈希（`remux.mjs` manifest 有 `output.hash`），但该结果没有把原文件校验状态同步到文件库；`media-repair` 返回 `outputHash`，也未作为原文件/所有文件的校验状态来源。

**修复设计（Phase 1 最小实现 + Phase 2 完整模型）**：

1. 数据真相：
   - Phase 1（迁移期，可先在 SQLite 或 `runtime/checksums.json` 原子持久化；推荐直接建 SQLite 最小 `artifact_checksums`/`media_artifacts` 表，与 Phase 2 schema 对齐）记录：`artifactKey/pathKey`、`sha256`、`sizeBytes`、`mtimeUtc`、`verifiedAt`、`algorithm='sha256'`、`state='verified'|'failed'`、`errorCode`。
   - Phase 2 完整落到 05 的 `media_artifacts.integrity_state/sha256/verified_at`。
2. 校验来源（必须真实）：
   - 显式“校验”操作：`POST /api/v1/artifacts/{id}/verify`（或 Phase 1 兼容 `POST /api/files/{id}/verify`）流式计算 SHA-256；文件位于录制根内；活跃录制文件拒绝；计算前后检查 size/mtime 未变（若变化 → `failed` + `FILE_CHANGED`），否则写入 `verified` + `sha256`。
   - 复用已有真实哈希：Remux/修复 manifest 中经同一算法计算并校验通过的文件哈希可导入为**输出文件**的 `verified` 记录（来源记 `remux_manifest`）；不得把源文件未计算哈希的状态伪造成已验证。
   - 失败/缺失：读取错误/文件缺失写 `failed`/`missing`，保留错误码，不保留旧 `verified` 成功态。
3. API：`MediaArtifact` 同时返回 `integrity` 对象与派生 `checksumVerified` 布尔（仅 `state==='verified' && sha256!=null` 为 true）；`checksumVerified:false` 不代表“校验失败”，UI 必须读取 `integrity.state` 渲染“未校验 / 已校验 / 校验失败 / 文件缺失”。
4. UI：`LibraryPage.vue` 的“已校验/待校验”统计改为读取 `integrity.state`：
   - “已校验”= `verified` 计数；“未校验”= `unverified`；“校验失败”=`failed`；“缺失”=`missing`；不再把所有非 true 混为“待校验”。
   - 每个文件显示状态徽标与“校验”按钮；已验证显示 SHA-256 前 12 位与时间（或 tooltip 完整值由用户点击复制，注意完整哈希不是秘密）；校验中显示 spinner；失败显示错误码/重试。
5. 测试：
   - 新建文件初始 `unverified`，`checksumVerified=false`，不会自动变 true；
   - 调用校验后实际计算并落库，`verified`、`sha256` 与独立计算值（例如 Node `crypto` 参考实现）一致；重启后仍为 `verified`（证明持久化而非内存）；
   - 修改文件字节后重新校验 → `failed` 或新哈希不匹配（按策略：文件变更使旧校验失效，重新计算后若内容变化记录新哈希且 `verified`？需明确语义：**校验是完整性记录，不提供“期望值比对”时不应因内容变化判失败**；建议：重新校验总是计算当前文件真实哈希并将状态设为 `verified`（新哈希）+ 记 `previousSha256`/变更事件；若与同 artifact 上次记录的哈希不同，需要标记 `content_changed=true` 并在 UI 警示“内容已变化”，或将旧 `verified` 直接失效为 `unverified`。为满足“失败”场景测试，可由文件不可读/缺失/大小不稳定触发 `failed/missing`；也可在导入期望哈希时做比对。本阶段推荐：**初次校验=计算并 verified；再次校验若哈希变化=仍记录当前值但 `content_changed=true` 且旧校验失效事件，不伪造失败；读取失败/变化中= failed；文件找不到=missing**。Phase 1 冻结该语义并写测试）
   - 活跃录制文件拒绝校验（409）；
   - 并发双击校验只产生一个进行中的校验（幂等）；
   - 无任何代码路径对真实 API 输出硬编码 `checksumVerified: false/true`（源码检查 + 测试断言）；`gateway-ui-e2e.mjs` 不再提供绕过 API 的假 `checksumVerified`。

## 5. 与官方 Core 的适配契约（Gateway 内部边界）

- **只使用官方公开/已有接口**：Gateway 通过 BackendHost 获取的官方 CLI 回环端口调用 `/api/version`、`/api/room`、`/api/room/{id}`、`/api/room/{id}/config`、`/api/room/{id}/start|stop|split`、`/api/config/global`、`/api/log/fetch` 等（现有 `ui-adapter.js` 已使用其中多数，见 `ui-adapter.js:266-270,475-516`）；GraphQL `/graphql` 经现有 WebSocket 代理透传。
- **不写官方私有文件**：不直接编辑官方 `config.json` 绕过 API（除 Cookie 运行时注入补丁覆盖内存配置）；不直接写官方数据库/未定义内部文件。
- **归一化适配层**：`RecorderBridge` 负责把官方房间状态映射为产品事件/DTO；官方未提供的字段（如部分播放统计、单房间监控开关、`segmentMinutes` 是否可配置）必须显示“不可用/不支持”而不是编造数据（当前 `mapRoom` 中 `viewers:0`、`droppedFrames:0`、`fps:0`、`monitoring:true` 等占位需在 Phase 1 审计并改为可空/真实映射；`ui-adapter.js:76-87`）。
- **官方异常映射**：将官方 HTTP 4xx/5xx、连接拒绝、超时（现有 `ui-adapter.js:242` 15s）归一化为 `RECORDER_UNAVAILABLE`/`RECORDER_COMMAND_REJECTED`/`RECORDER_TIMEOUT`；对 UI 提供可恢复提示，不伪造成功。

## 6. 与 BackendHost / Media CLI 的内部契约

### 6.1 BackendHost 文件操作（沿用并扩展一个只读操作）

现有：stdin 单行 JSON 请求（上限 `MaxInputBytes=64KiB`，`FileOperations.cs:12`），stdout JSON 结果；操作集 `file-open`、`file-recycle`、`file-play`（`file-ops.js:13`）；路径必须本地驱动器绝对路径、规范化、禁止重解析点/保留名、`EnsureContained` 限定根内。新增建议：

| 操作 | 请求 | 响应 | 用途 | 安全 |
| --- | --- | --- | --- | --- |
| `file-closed-check` | `{ "path": "C:\\...\\recordings\\...", "root": "..." }`（经 stdin） | `{ "closed": true|false, "reason": "opened_exclusive"|"sharing_violation"|"not_found"|"reparse_rejected" }` | 07 封装门禁：确认没有录制写者仍持有该文件 | 只读打开，不修改/删除；不跟随 reparse point；同 `EnsureContained` 校验；超时/错误按“未确认关闭”处理（不返 true） |

- BackendHost 未来若新增文件哈希辅助应谨慎：哈希大文件耗时，目前由 Gateway/Media CLI 完成；不在 BackendHost 增加不必要的跨进程传输。

### 6.2 Media CLI 调用参数与结果（沿用现有 CLI 语义）

- 现有调用形态：`node media-cli.mjs remux <source> <target> --ffmpeg <path> --audio allow|require|reject --timeout-ms <ms>`；`media-repair.js` 已按此调用并解析 stdout JSON（`summary.status='succeeded'`，包含 `outputPath/outputHash/manifestPath`）。
- 目标补充（Phase 2）：
  - Media CLI 继续由 Gateway 传入已确定的 `outputPath`（Gateway 先在 DB 生成安全临时路径/最终路径并锁定目标）；Media CLI 自身仍执行锁与原子发布。
  - 新增机器可读阶段进度（建议 stdout 每行 JSON 事件或 `--progress-json`；不破坏现有单行最终 JSON 结果；最终结果含 `phase/status/outputHash/manifestPath/sourceUnchanged`）；失败退出码与错误码映射在 07 定义。
  - Gateway 必须验证 manifest 内容与 `summary` 一致，不能仅信退出码（07）。
  - 超时/取消：Gateway 对子进程 tree kill（Windows `taskkill /PID <pid> /T /F` 或等价实现，当前 `media-repair.js:50-53` 已有模式），等待退出，再进入状态机判定（已发布与否）。

## 7. 事件流契约（SSE）

- 端点：`GET /api/v1/events`，同源认证（Cookie/Header token；CSRF 不用于 GET）；`Content-Type: text/event-stream`，`Cache-Control: no-store`。
- 帧格式：

```text
event: remux.updated
id: <单调递增事件ID或时间戳-序号>
data: {"type":"remux.updated","at":"2026-12-28T...Z","data":{"jobId":"...","state":"Running","version":3}}

```

- 事件类型与最小 payload（只发失效/摘要，UI 收到后可按需重新查询，避免大对象和泄露路径）：

| 事件 | data 摘要 | 触发 |
| --- | --- | --- |
| `snapshot.invalidated` | `{ "topics": ["rooms","recordings","artifacts","jobs","notifications","settings"] }` | 任何影响首屏的变更；重连/客户端落后时快速校准 |
| `room.updated` | `{ "roomId", "liveStatus"?, "recording"?, "autoRecord"?, "version" }` | 房间同步/命令结果 |
| `recording.updated` | `{ "historyId"?, "sessionId"?, "roomId", "status", "segmentCount"? }` | 会话开始/结束、历史终态 |
| `artifact.updated` | `{ "artifactId", "integrityState", "checksumVerified", "version" }` | 文件登记/校验/缺失/relink/回收站 |
| `remux.updated` | `{ "jobId", "state", "version", "errorCode"? }` | 队列状态机每阶段变化 |
| `notification.created` | `{ "notificationId", "kind", "severity", "title" }` | 通知写入 |
| `settings.updated` | `{ "keys": ["appearance.theme"], "version" }` | 设置更新 |
| `diagnostics.exported` | `{ "exportId", "state" }` | 诊断导出完成/失败 |
| `heartbeat` | `{ "at": "ISO" }` | 每 15–30 秒保活，客户端检测静默断连 |

- 断线恢复：客户端重连带 `Last-Event-ID` 时服务器可仅发 `snapshot.invalidated`（推荐简单可靠：事件流不是审计日志）；UI 始终以重新拉取 `/api/v1/snapshot` 或各资源为最终真相；SSE 不承载业务写入。
- 安全：事件不包含 Cookie/Token/完整命令行/绝对敏感路径；`data` 为 JSON 字符串；每条连接计入现有 WebSocket/SSE 并发上限与限流（需在 Phase 1 为 SSE 增加独立并发计数与超时）。

## 8. 兼容接口与迁移路径

| 当前接口（0.5.1） | 处理 | 目标 v1 | 时间 |
| --- | --- | --- | --- |
| `GET /api/snapshot` | Phase 1 修复其中状态映射/checksum/命令契约（保持形状给旧 UI；`credentials` 仍可挂在兼容快照） | `GET /api/v1/snapshot` + `GET /api/v1/status` + 独立凭据状态 | Phase 1 修复 → Phase 3 切换 → Phase 4 可移除 |
| `GET /api/files`、`/api/recordings` | Phase 1 不再把 `complete/incomplete` 作为录制状态暴露；`checksumVerified` 改为真实来源 | `/api/v1/artifacts`、`/api/v1/recordings` | 同上 |
| `POST /api/rooms`、`PATCH/DELETE /api/rooms/{id}` | 保留兼容并在 Phase 1 加契约测试 | `/api/v1/rooms...` | 同上 |
| `POST /api/rooms/{id}/monitor` / `/record` | `/record` 接收 `action: start\|stop\|split`（修复 UI 发送侧）；`/monitor` 不伪造 | `/api/v1/rooms/{id}/commands` | Phase 1/3 |
| `PUT /api/settings` | Phase 1 保留旧字段映射（theme 默认按新默认处理需迁移说明） | `PATCH /api/v1/settings` | Phase 1/3 |
| `PUT/DELETE /api/credentials` | 保留；不加 v1 重复路径也可（v1 文档化别名） | `/api/v1/credentials` | Phase 1 |
| `GET /api/logs` | 保留脱敏/上限 | `/api/v1/logs` | Phase 3/4 |
| `/graphql` WebSocket 代理 | 保留给官方 Core 兼容/调试，产品 UI 不依赖 | 不变 | 全程 |
| `/file`、`/api/file` 直接文件代理 | 保持禁用（`gateway.js:441-443`） | 不变 | 全程 |

## 9. 接口契约验收清单（Phase 1–4 执行）

- [ ] UI 不再发送 `segment`；`split` 全链路通过（类型、client、页面、Gateway、mock 官方 CLI、e2e）。
- [ ] 所有历史状态只出现 `recording|completed|interrupted|failed`；`complete/incomplete` 不再对 UI 暴露；e2e 不再用合成 `completed` 绕过真实映射。
- [ ] `checksumVerified` 全部由真实 `integrity` 记录派生；无硬编码；真实哈希计算、持久化、重启保持、失败/缺失、活跃文件拒绝均有测试。
- [ ] `/api/v1` 每个端点有请求/响应 JSON Schema 或等价契约测试（至少错误码与状态码枚举）；版本字段、分页、错误包络一致。
- [ ] SSE 鉴权失败被拒（401/403）；不泄露秘密；断线重连后 UI 能校准；并发连接受限。
- [ ] 兼容旧接口在 Phase 3 切换前仍通过旧 UI 回归；迁移后旧接口移除不破坏 v1 测试。
- [ ] 所有写操作幂等/并发冲突行为有测试（双击命令、重复创建任务、重复校验）。
- [ ] 未在真实 B 站账号/直播上验证的接口行为明确标注 `WAITING_FOR_USER_AUTHORIZATION`，不得用 mock 结果宣称真实服务已验证。