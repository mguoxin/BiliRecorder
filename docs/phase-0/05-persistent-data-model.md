# 05 持久化数据模型设计

- 日期：2026-12-28
- 状态：[设计决策建议]（Phase 0 定版；Phase 1 需负责人确认数据库选型后再实施）
- 核心原则：
  1. **产品状态由事件与显式写入产生，不从文件扫描结果猜历史**。
  2. **原始录播文件不可侵犯**：数据库只登记/引用文件，任何队列/清理/迁移都不得删除或覆盖原始文件。
  3. **单一写入者**：只有 Gateway 进程打开并写入 SQLite；Shell、BackendHost、Core、Media CLI、Vue UI 均不直接访问数据库。
  4. **秘密不入库**：Cookie/Token/密码/CSRF secret 永远不写入 SQLite、不进入日志、不返回 UI；Cookie 继续由 DPAPI 文件保护并由 `BREC_COOKIE` 注入 Core。
  5. 文件路径是外部事实，可能丢失/移动；数据库记录必须能表达 `missing` 与人工重定位，不得强制外键/唯一约束导致服务崩溃。

## 1. 存储选型与边界

| 项目 | 决策建议 | 说明 |
| --- | --- | --- |
| 引擎 | SQLite 3（WAL 模式） | 满足单机桌面的持久化单任务队列、唯一约束去重、事务原子提交与崩溃恢复；无需额外服务/付费；需在 Phase 1 选定随包运行方式（Node 内置 SQLite 或经许可审查的原生绑定，本阶段不安装依赖） |
| 写入者 | Gateway 进程独占 | 所有写事务在 Gateway Product Service 内完成；其他进程不打开数据库文件 |
| 数据库位置 | `<数据目录>\runtime\birecorder.db`（待 Phase 1 确认最终文件名） | 与现有 runtime 目录一致，纳入备份/恢复/诊断/卸载保留；同目录 `-wal`、`-shm` 随库一起备份 |
| 连接参数 | `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL`（具体值 Phase 1 压测后定，NORMAL 仅当有证据） | 桌面单进程；写事务使用 `BEGIN IMMEDIATE` 避免升级锁竞争 |
| 编码/时间 | UTF-8；UTC ISO-8601 带毫秒字符串 `YYYY-MM-DDTHH:MM:SS.sssZ` | 所有 `created_at/updated_at` 等由 Gateway 生成；不依赖本地时区的 SQLite 默认时间 |
| ID | UUID v4/ULID 字符串（统一小写） | 不把平台房间号当内部主键；方便导入/重定位/合并时保持引用稳定 |
| Schema 版本 | `PRAGMA user_version` + `schema_migrations` 表 | 每次迁移记录版本、名称、checksum、应用时间 |

## 2. 实体关系图

```mermaid
erDiagram
    LIVE_ROOM ||--o{ RECORDING_SESSION : "has sessions"
    LIVE_ROOM ||--o{ RECORDING_HISTORY : "has history"
    LIVE_ROOM ||--o{ MEDIA_ARTIFACT : "owns"
    RECORDING_SESSION ||--o| RECORDING_HISTORY : "finalizes into"
    RECORDING_SESSION ||--o{ MEDIA_ARTIFACT : "produces segments"
    RECORDING_HISTORY ||--o{ MEDIA_ARTIFACT : "references"
    MEDIA_ARTIFACT ||--o{ REMUX_JOB : "source of"
    MEDIA_ARTIFACT |o--o{ REMUX_JOB : "output of"
    RECORDING_HISTORY ||--o{ REMUX_JOB : "scope"
    REMUX_JOB ||--o{ NOTIFICATION : "may emit via event"
    APPLICATION_SETTINGS {
      text key PK
      text value_json
      text updated_at
    }
```

说明：Notification 不强制外键到具体业务行（通知可被清理且应独立留存事件快照）；`payload_json` 仅保存非敏感摘要。

## 3. 七类核心实体

以下 SQL 为逻辑定义（Phase 1 落地时按 SQLite 方言与选型实现；时间列均 `TEXT NOT NULL` 存储 UTC 字符串）。

### 3.1 LiveRoom（直播间）

职责：保存产品层对直播间的稳定身份、开关偏好与展示缓存；**官方 Core 是主播名称、标题、开播状态、录制状态的事实来源**（与当前 `ui-adapter.js:494-496`“官方核心是主播名称和直播间标题的事实来源”一致）。

```sql
CREATE TABLE live_rooms (
  id                  TEXT PRIMARY KEY,
  platform            TEXT NOT NULL DEFAULT 'bilibili' CHECK (platform = 'bilibili'),
  platform_room_id    INTEGER NOT NULL CHECK (platform_room_id > 0),
  uid                 INTEGER,
  display_name        TEXT NOT NULL,
  title               TEXT,
  auto_record         INTEGER NOT NULL DEFAULT 0 CHECK (auto_record IN (0,1)),
  monitor_enabled     INTEGER NOT NULL DEFAULT 1 CHECK (monitor_enabled IN (0,1)),
  default_quality     TEXT,
  core_sync_state     TEXT NOT NULL DEFAULT 'pending'
                      CHECK (core_sync_state IN ('pending','synced','missing_in_core','error')),
  core_synced_at      TEXT,
  removed_at          TEXT,              -- 软删除；只表示不再监控/展示，不删历史
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_live_rooms_active
  ON live_rooms(platform, platform_room_id)
  WHERE removed_at IS NULL;
CREATE INDEX idx_live_rooms_auto ON live_rooms(removed_at, monitor_enabled, auto_record);
```

关键约束/语义：

- 主键 `id` 永不随房间号复用；`UNIQUE(platform, platform_room_id)` 仅约束未软删除行；重新添加已移除房间时恢复同一行（保留历史关联）。
- `monitor_enabled` 仅表示产品层是否纳入开播/下播监控、自动录制；官方 Core 是否支持单房间监控关闭需由 Phase 1 适配确认（当前 `ui-adapter.js:504-506` 记录官方核心持续监控已添加房间、无单房间关闭开关；若官方无此能力，产品层应如实标注“停止监控”只能通过移除房间/暂停自动录制实现，不得伪造开关）。
- 软删除房间时：先向官方 CLI 发起移除，再写 `removed_at`；历史/媒体记录不受影响；进行中的录制按 Core 行为处理并在历史中记录停止原因。
- 状态枚举：`core_sync_state` = `pending | synced | missing_in_core | error`。

### 3.2 RecordingSession（录制会话）

职责：一次连续录制周期（从开始录制到停止，可能包含多个分段文件）的运行态跟踪。活动会话在崩溃后必须被收敛为中断状态，不得永久悬挂。

```sql
CREATE TABLE recording_sessions (
  id                TEXT PRIMARY KEY,
  live_room_id      TEXT NOT NULL REFERENCES live_rooms(id) ON DELETE RESTRICT,
  core_room_key     TEXT NOT NULL,       -- 官方房间标识（如 shortId 的字符串），非主键
  state             TEXT NOT NULL CHECK (state IN ('starting','recording','stopping','completed','interrupted','failed')),
  started_at        TEXT NOT NULL,
  ended_at          TEXT,
  last_heartbeat_at TEXT NOT NULL,
  stop_reason       TEXT,                -- core_stop | manual_stop | room_removed | process_restart | core_lost | error:<code>
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_recording_sessions_active_room
  ON recording_sessions(live_room_id)
  WHERE state IN ('starting','recording','stopping');
CREATE INDEX idx_recording_sessions_state ON recording_sessions(state, last_heartbeat_at);
```

状态枚举与转换（由 `RecorderBridge` 控制）：

```text
starting → recording → stopping → completed
    │          │            └────► interrupted / failed
    │          ├─ core/网络/异常中止 ─► interrupted 或 failed（由 RecordingHistory 记录原因）
    └──────────┴─ 启动失败 ─► failed
```

- 创建：看到官方房间 `recording=true` 且无该房间活动会话时创建；若看到 `recording=true` 但产品层错过开始边沿（例如 Gateway 刚重启且 Core 仍在录），以首次观测时间为 `started_at`、`started_at_source='observed'`（schema 可加 `started_at_source` 字段，或记录在 `stop_reason` 无关处；Phase 1 落地时确定）。
- 心跳：`RecorderBridge` 轮询/事件更新 `last_heartbeat_at`（例如每 10–15 秒）；长时间无心跳由恢复逻辑转 `interrupted`。
- 结束：Core 报告 `recording=false`，且最终分段经 07 的关闭门禁后，会话 `state='completed'`（正常停止）或 `interrupted`/`failed`；随后在**同一事务**内写入/更新 `recording_history` 终态摘要。
- 删除限制：`ON DELETE RESTRICT`；不物理删除会话（保留审计）；需要清理 UI 记录时只允许显式删除历史元数据且需负责人确认的设计另行定义，不自动删除。

### 3.3 RecordingHistory（录制历史）

职责：录制会话结束后面向用户/审计的持久历史记录，一条会话最多一条历史；**历史只由会话终态产生，不由文件扫描伪造**。

```sql
CREATE TABLE recording_history (
  id                TEXT PRIMARY KEY,
  session_id        TEXT UNIQUE REFERENCES recording_sessions(id) ON DELETE RESTRICT,
  live_room_id      TEXT NOT NULL REFERENCES live_rooms(id) ON DELETE RESTRICT,
  room_title_snapshot TEXT,
  anchor_snapshot     TEXT,
  started_at        TEXT NOT NULL,
  ended_at          TEXT,
  duration_ms       INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  total_size_bytes  INTEGER NOT NULL DEFAULT 0 CHECK (total_size_bytes >= 0),
  segment_count     INTEGER NOT NULL DEFAULT 0 CHECK (segment_count >= 0),
  status            TEXT NOT NULL CHECK (status IN ('recording','completed','interrupted','failed')),
  failure_code      TEXT,
  failure_message   TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_recording_history_session ON recording_history(session_id) WHERE session_id IS NOT NULL;
CREATE INDEX idx_recording_history_started ON recording_history(started_at DESC);
CREATE INDEX idx_recording_history_room_status ON recording_history(live_room_id, status, started_at DESC);
```

说明：

- `status` 是 UI 与 API 的唯一历史状态词汇：`recording | completed | interrupted | failed`。**推荐落地方式：会话开始时在同一事务内创建 `recording_history` 行（`status='recording'`，`ended_at=NULL`）；会话结束时只允许从 `recording` 单向更新为 `completed | interrupted | failed`，终态不可回退。** 这样活动会话与终态历史共享稳定 `historyId`，UI 列表无需额外派生 ID；不存在“半成品历史”，因为 `recording` 明确表示进行中。
- 旧文件扫描出的无会话文件不插入本表；仅作为 `MediaArtifact(role='orphan' 或 'original_segment' 且 history_id NULL, source='index_scan')` 进入“未关联文件”视图，待事件或用户关联。
- 统计字段（总大小、时长、分段数）由该历史关联的 `media_artifacts(role='original_segment')` 聚合更新，文件缺失时保留最后一次已知值并标注 `missing` 数量，不把缺失当 0 抹掉。
- `session_id` 可空仅用于未来经批准的人工补录历史（默认禁止）；正常路径必填。

### 3.4 MediaArtifact（媒体文件）

职责：登记每个媒体文件/附属文件的产品身份、来源、完整性、校验结果与缺失状态；是“文件库”“校验状态”“封装输入/输出”的统一事实来源。

```sql
CREATE TABLE media_artifacts (
  id                TEXT PRIMARY KEY,
  history_id        TEXT REFERENCES recording_history(id) ON DELETE RESTRICT,
  session_id        TEXT REFERENCES recording_sessions(id) ON DELETE RESTRICT,
  live_room_id      TEXT REFERENCES live_rooms(id) ON DELETE RESTRICT,
  role              TEXT NOT NULL CHECK (role IN ('original_segment','remux_output','repair_output','sidecar','orphan')),
  canonical_path    TEXT NOT NULL,       -- 绝对规范化路径（保留原大小写用于展示）
  path_key          TEXT NOT NULL UNIQUE,-- Windows 不区分大小写归一化键（统一分隔符、小写）
  file_name         TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL CHECK (size_bytes >= 0),
  mtime_utc         TEXT NOT NULL,
  format            TEXT,                -- flv/mp4/mkv/ts/m4v/xml/json/jpg/png/...
  media_format      TEXT,                -- 仅媒体：容器名
  duration_ms       INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  video_codec       TEXT,
  audio_codec       TEXT,
  sha256            TEXT CHECK (sha256 IS NULL OR (length(sha256) = 64 AND sha256 = lower(sha256))),
  integrity_state   TEXT NOT NULL DEFAULT 'unverified'
                    CHECK (integrity_state IN ('unverified','verified','failed','missing')),
  verified_at       TEXT,
  checksum_error    TEXT,                -- 校验失败/缺失时的受控错误码（非敏感）
  missing_at        TEXT,
  removal_reason    TEXT,                -- user_recycle | external_missing | unknown；不自动删除
  source            TEXT NOT NULL CHECK (source IN ('core_event','index_scan','remux','repair','manual')),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX idx_artifacts_history ON media_artifacts(history_id, role);
CREATE INDEX idx_artifacts_session ON media_artifacts(session_id, role);
CREATE INDEX idx_artifacts_room ON media_artifacts(live_room_id, role);
CREATE INDEX idx_artifacts_integrity ON media_artifacts(integrity_state);
CREATE INDEX idx_artifacts_sha256 ON media_artifacts(sha256) WHERE sha256 IS NOT NULL;
```

关键规则：

- `checksumVerified` **不是独立存储字段**：API 的 `checksumVerified` 仅当 `integrity_state='verified' AND sha256 IS NOT NULL` 为 `true`；`unverified/failed/missing` 一律 `false` 且必须同时返回 `integrity.state`，UI 不得把“未校验”显示为“待校验=0/已校验=0”的歧义统计（见 06）。
- `role='original_segment'` 受保护：服务层禁止覆盖/删除其磁盘文件；`role='orphan'` 是扫描发现但未关联到历史/会话的文件，不能生成假历史；`sidecar` 用于 xml/json/封面等附属文件，只展示不参与 Remux 源。
- `source` 区分登记来源：`core_event`（录制结束/会话确认）、`remux`（成功发布输出）、`repair`、`manual`、`index_scan`（仅补充发现/孤儿）。
- 校验状态机：

```text
unverified --(verify 成功: sha256 计算/核对通过)--> verified
unverified --(verify 失败: 读取错误/哈希不符)----> failed
verified   --(重校验发现哈希/大小/mtime 变化)----> failed
verified/failed --(文件系统核对找不到)--> missing
missing    --(用户重定位 + 校验成功)--> verified
任意状态   --(用户经 BackendHost 回收站显式删除；不自动)--> missing (removal_reason='user_recycle')
```

- 文件写入活跃期不得进行哈希校验（会读到增长中内容）：校验接口先查 `RecorderBridge` 活动会话与该路径引用；活跃文件返回 `409 ARTIFACT_ACTIVE`。
- 外部同名冲突：`path_key UNIQUE` 阻止两个 artifact 占用同一路径；发现冲突时登记为待处理冲突（不自动合并）；孤儿文件不强行插入重复路径。

### 3.5 RemuxJob（封装/媒体修复任务）

职责：D5 持久化单任务队列的唯一实体；承载媒体 Remux 与媒体修复作业；**与安装包打包（Packaging/Setup）无任何关系**，后者不进入本表。

```sql
CREATE TABLE remux_jobs (
  id                 TEXT PRIMARY KEY,
  dedupe_key         TEXT NOT NULL UNIQUE,       -- 自动任务去重键（见 07）；手动/修复也用请求幂等键
  job_type           TEXT NOT NULL DEFAULT 'remux' CHECK (job_type IN ('remux','repair')),
  source_artifact_id TEXT NOT NULL REFERENCES media_artifacts(id) ON DELETE RESTRICT,
  history_id         TEXT REFERENCES recording_history(id) ON DELETE RESTRICT,
  state              TEXT NOT NULL CHECK (state IN
                       ('Pending','Running','Verifying','Completed','Failed','RetryPending','Interrupted','Cancelled')),
  output_container   TEXT CHECK (output_container IS NULL OR output_container IN ('mp4','mkv')),
  output_artifact_id TEXT REFERENCES media_artifacts(id) ON DELETE RESTRICT,
  attempt_count      INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts       INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  next_attempt_at    TEXT,
  priority           INTEGER NOT NULL DEFAULT 0,
  temp_path          TEXT,
  final_path         TEXT,
  manifest_path      TEXT,
  log_path           TEXT,
  last_exit_code     INTEGER,
  error_code         TEXT,
  error_message      TEXT,
  started_at         TEXT,
  verified_at        TEXT,
  finished_at        TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);
CREATE INDEX idx_remux_jobs_queue ON remux_jobs(state, next_attempt_at, priority DESC, created_at ASC);
CREATE INDEX idx_remux_jobs_source ON remux_jobs(source_artifact_id, created_at DESC);
CREATE INDEX idx_remux_jobs_output ON remux_jobs(output_artifact_id);
```

> 注：D5 “默认同时执行一个封装任务”由**单 worker 事务领取 + Gateway 单实例锁**保证（同一时刻最多一条 `state IN ('Running','Verifying')` 的任务）；Phase 1/2 可再加 SQLite 部分唯一索引（例如对常量/表达式建立的 `WHERE state IN ('Running','Verifying')` 唯一索引，语法须在选定 SQLite 版本实测）或触发器作为数据库层双保险。上表不声明未实测的索引表达式。队列按 `state, next_attempt_at, priority DESC, created_at ASC` 顺序取任务。
> `dedupe_key UNIQUE` 对所有任务生效：自动与手动/修复都必须生成确定性键，重复请求返回已有任务；用户“再跑一次”只能对 Failed/Cancelled 任务调用 retry，或由显式手动参数生成新键（见 07 的去重规则）。

字段语义：

- `error_code`：受控大写错误码（`SOURCE_MISSING`、`SOURCE_CHANGED`、`TARGET_EXISTS`、`LOCK_BUSY`、`ENOSPC`、`FFMPEG_FAILED`、`OUTPUT_MISSING`、`OUTPUT_VERIFY_FAILED`、`PROCESS_INTERRUPTED`、`VALIDATION_FAILED` 等）；`error_message` 为用户可读且已脱敏的消息，不存完整命令行敏感参数/Cookie。
- `log_path` / `manifest_path` 指向数据目录内受控日志与 media-cli 输出 manifest；不存绝对敏感路径到通知消息中（UI 可按权限展示本地路径）。
- `version`：乐观并发控制；每次状态更新 `UPDATE ... SET version=version+1 WHERE id=? AND version=?`，影响行数不为 1 则冲突重读，防止双击/重复请求重复执行。
- 保留期：任务记录不自动删除（失败/取消用于审计与去重）；可在未来提供用户显式清理已完成超过 N 天的记录，但不得删除源或输出文件。

### 3.6 Notification（通知）

职责：持久化站内通知中心；可去重、标记已读、过期清理；不承载秘密或完整路径日志。

```sql
CREATE TABLE notifications (
  id            TEXT PRIMARY KEY,
  dedupe_key    TEXT UNIQUE,
  kind          TEXT NOT NULL CHECK (kind IN
                  ('recording_started','recording_finished','recording_failed',
                   'remux_completed','remux_failed','disk_low','backend_restarted',
                   'update_available','system')),
  severity      TEXT NOT NULL CHECK (severity IN ('info','success','warning','error')),
  title         TEXT NOT NULL,
  message       TEXT NOT NULL,
  payload_json  TEXT,             -- 脱敏摘要：roomId/historyId/jobId/errorCode 等
  read_at       TEXT,
  created_at    TEXT NOT NULL,
  expires_at    TEXT
);
CREATE INDEX idx_notifications_unread ON notifications(read_at, created_at DESC);
CREATE INDEX idx_notifications_created ON notifications(created_at DESC);
```

- 通知创建：仅由 Gateway 领域服务在业务事务提交后创建（避免通知了不存在的事件）；`dedupe_key` 防止同一事件重复通知（如 `remux_failed:<jobId>:<attempt>` 之外的“最终失败”一次；重试成功不再发失败终态）。
- 清理：默认保留 30 天或最近 500 条（`expires_at` + 定期清理），用户可在设置/通知中心清空已读；清理通知不影响历史/任务记录。
- 用户可读性：message 使用中文自然语言并带可操作错误码；不得包含 Cookie、Token、完整命令行、身份凭据。

### 3.7 ApplicationSettings（应用设置）

职责：key-value 持久化产品设置；结构简单、可扩展、易迁移；支持系统默认/用户修改/迁移来源审计。

```sql
CREATE TABLE application_settings (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL CHECK (updated_by IN ('default','user','migration','system'))
);
```

Phase 1 需落地的键（带默认值；最终命名以 Phase 1/3 契约为准，但须与 UI2 v2 对齐）：

| Key | 默认值 | 说明 |
| --- | --- | --- |
| `appearance.theme` | `"dark"` | `system|light|dark`；首次启动默认深色，手动选择后锁定，`system` 才跟随 Windows；与 Douyin `theme.py:39-50` `THEME_SETTING_KEY="appearance.theme"` / `DEFAULT_MODE=MODE_DARK` 对齐 |
| `remux.auto_enabled` | `true` | 录制完成后自动 Remux（Q5 待确认） |
| `remux.concurrency` | `1` | D5 默认并发 1；V1 运行时强制不得大于 1（可只允许 1，不暴露 UI 修改） |
| `remux.stability_ms` | `5000` | 录制结束后的文件安静窗口初值；Phase 2 压测后调整 |
| `remux.max_attempts` | `3` | 自动重试上限 |
| `remux.retry_base_delay_ms` | `2000` | 退避基数（如 2s/10s/30s 由策略定义，见 07） |
| `ui.close_to_tray` | `true` | 关闭窗口隐藏到托盘 |
| `ui.minimize_to_tray` | `true` | 最小化到托盘 |
| `ui.notifications_enabled` | `true` | 通知中心/系统提醒开关 |
| `recording.default_quality` | `"原画"` | 仅作 UI 默认选项，实际录制质量由官方配置/房间配置管理 |
| `recording.auto_reconnect` / `recording.max_retries` / `recording.retry_delay_seconds` | `true` / `4` / `3` | 录制连接重试偏好；**实际重试由官方 Core 执行**，产品层只管理可安全映射的官方配置项；不能映射时 UI 应如实禁用/说明 |
| `recording.segment_minutes` | `60` | 仅在官方 Core 支持该配置且确认生效时暴露 |
| `storage.retain_originals` | `true` | V1 固定为 `true` 且不可被 UI 关闭（D5）；若旧配置为 false 迁移时强制回写为 true 并记录迁移事件，禁止提供“删除原件”选项 |
| `diagnostics.log_level` | `"info"` | 日志等级 |

约束：

- 值用 JSON 文本保存并校验 schema；非法值返回校验错误，不写库；写入时 `updated_by='user'`。
- 禁止 key 前缀 `secret.`、`cookie.`、`token.`、`credentials.`：写入接口直接拒绝；秘密只走 DPAPI 通道。
- `updated_at` 每次修改更新；`created_at` 无（key 首次写入 `updated_by='default'` 即视为创建时间，可用 `updated_at` 作为首次时间；如需 `created_at` 可添加同名列，Phase 1 定）。

### 3.8 辅助表：`schema_migrations`

```sql
CREATE TABLE schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  checksum    TEXT NOT NULL,
  applied_at  TEXT NOT NULL
);
```

仅由迁移器写入；每个版本的 DDL 在单个事务内执行，成功后写一行；失败回滚并保留备份。

## 4. 数据迁移策略

### 4.1 0.5.1 → D+ schema v1（JSON/扫描 → SQLite）

现状：`ui-adapter.js:129-131` 使用 `runtime/rooms.json`、`runtime/ui-settings.json`；历史/文件由 `file-index.js` 每次扫描推断；凭据独立 DPAPI。迁移步骤（Phase 1/2 实施，本阶段只设计）：

1. **升级前备份**：安装器升级前备份程序目录；首次启动迁移前 Gateway 对 `rooms.json`、`ui-settings.json` 做带 SHA-256 的备份（放在 `runtime/migration-backup-<timestamp>/`，保留原文件；不覆盖）。
2. **只读解析与校验**：解析失败不写库，不删除旧文件；记录错误并进入诊断状态（旧版兼容接口仍可用或给出明确修复指引）。
3. **事务导入**：在单个 `BEGIN IMMEDIATE` 事务中：
   - 读取 `rooms`（当前结构见 `ui-adapter.js`/`rooms.json` 实际内容），为每个有效房间号创建 `live_rooms` 行（`source='migration'` 记录在审计/日志；`display_name/title` 若缺失用 `房间 <id>` 占位，待 Core 同步修正）；
   - 导入设置键：旧的 `theme` 若存在：按旧值 `system|light|dark` 导入？**产品默认已改深色**：若旧值存在则尊重用户旧选择；若不存在则写默认 `dark`。`retainOriginals` 强制 true；其余映射到新 key，未知 key 保留为 `legacy.*` 或丢弃并记录，不静默丢失用户重要设置；
   - 不把旧扫描文件伪造为历史；启动一次只读文件索引，将未关联文件登记为 `role='original_segment'`（如果可唯一关联到已确认会话/历史）或 `orphan`（不生成历史）；`integrity_state='unverified'`，`sha256=NULL`。
4. **提交与报告**：成功后写 `schema_migrations` 与 `runtime/migration-v1-report.json`（导入计数、跳过计数、错误列表、源文件哈希）；旧 JSON 保持只读，不再写入；日志记录“JSON→SQLite 迁移完成”。
5. **回滚**：若迁移事务失败，DB 回滚到空 v1；旧 JSON 未被修改，Gateway 不启用新写入路径并暴露错误（不自动改用双写掩盖失败）。用户可重试迁移或恢复备份；如已有新库与新数据后回退旧版 0.5.1，需先停服务并备份 `runtime/birecorder.db` 及新生成文件，再通过安装器回滚程序（旧版只读旧 JSON；旧版不会理解新增的 Remux 输出/DB，可能显示差异，须在回滚说明中告知）。

### 4.2 后续 schema 版本迁移（v1→v2→…）

- 启动时比较 `schema_migrations` 最大版本与代码内置目标版本；只允许向前迁移（不允许自动降级）。旧程序遇到更高版本 DB 必须拒绝写并明确提示“请升级应用或恢复兼容备份”，禁止破坏数据。
- 迁移前：关闭队列（不启动新的 Remux）、等待正在执行的单个 Remux 到安全点或标记中断（见 07），执行 SQLite 在线备份 `VACUUM INTO` 到 `runtime/backups/db/pre-vN-<UTC时间>.db`，校验备份 `PRAGMA integrity_check` 与 SHA-256。
- 迁移执行：每个版本一个事务；DDL 与数据转换失败回滚；若需要重建表，遵循 SQLite 官方 12 步法则（关闭外键检查期间仅由迁移器控制，完成 `foreign_key_check` 后再提交/启用外键）。
- 迁移后：`PRAGMA foreign_key_check`、`PRAGMA integrity_check` 通过才开放 API；失败则恢复备份并停止产品服务（记录原因、不删除新库作为现场证据）。
- 数据迁移不回写/不移动任何录播文件；不解析/修改 Cookie。

## 5. 崩溃恢复策略

Gateway 启动恢复顺序（数据库恢复先于队列调度）：

| 步骤 | 对象 | 恢复动作 | 约束 |
| --- | --- | --- | --- |
| 1 | 实例锁/DB | 取实例锁；打开 SQLite；`quick_check` 或 `integrity_check`；失败则只读诊断，不自动重建/删除 DB | 若 DB 损坏保留文件并生成诊断，不覆盖 |
| 2 | schema | 运行迁移器（4.2） | 迁移失败则停止写服务 |
| 3 | 活动录制会话 | `recording_sessions.state IN ('starting','recording','stopping')` → `state='interrupted'`，`ended_at=now`，`stop_reason='process_restart'`；若尚无 `recording_history` 则创建 `status='interrupted'`, `failure_code='PROCESS_INTERRUPTED'`；若已有未完成结束事务的 history 也补齐终态 | 不伪造 `completed`；不删除已写入文件；将最终分段登记为 `original_segment`（若存在）|
| 4 | 中断的 Remux 任务 | `state IN ('Running','Verifying')` → 先写 `Interrupted` + `error_code='PROCESS_INTERRUPTED'`，保留 `temp_path`/`manifest_path`/`log_path`；再按 07 恢复判定（已有合规最终产物→校验后 Completed；否则 RetryPending/Failed） | 不得直接假定退出码成功；不能重复并行执行 |
| 5 | 待处理队列 | `Pending` 保留按序执行；`RetryPending` 且 `next_attempt_at <= now` 可调度，否则等时间到 | 单 worker 启动 |
| 6 | 临时/锁残留 | 清理 `runtime` 下不属于当前实例的陈旧锁、临时文件按 07 处理（隔离保留或清理仅限确认无引用且非最终产物） | 绝不删除原始录播文件；清理失败保留证据 |
| 7 | 通知/日志 | 不恢复过期通知为未读；日志继续追加轮转 | — |

> 现有 0.5.1 中 `gateway.js` 有 BackendHost 退出后自动重启、Shell 有接管语义；新恢复逻辑不得改变“Shell 异常退出录制继续”的语义，同时补齐 Gateway 自身崩溃后的会话/队列收敛。

## 6. 数据完整性约束与并发规则

- 外键：`PRAGMA foreign_keys=ON`；`live_rooms` 对历史/会话/文件 `ON DELETE RESTRICT`；`media_artifacts` 对任务 `ON DELETE RESTRICT`；任务对输出 artifact `ON DELETE RESTRICT`。
- 业务唯一：
  - 每房间至多一条活动会话（部分唯一索引）。
  - 每会话至多一条历史（`recording_history.session_id UNIQUE`）。
  - 每个文件路径至多一条 artifact（`path_key UNIQUE`）。
  - 每个任务去重键唯一（`remux_jobs.dedupe_key UNIQUE`）。
  - 通知去重键唯一（允许多个 NULL）。
- 检查约束：所有枚举 `CHECK`；`size_bytes >= 0`；`duration_ms >= 0`；`attempt_count >= 0`；`sha256` 长度 64 且小写；时间列文本非空（可选约束格式）。
- 并发：
  - 所有状态变化在事务中完成，读-改-写使用 `BEGIN IMMEDIATE` 或乐观 `version` 条件更新；受影响行数为 0 即重读并返回 `409 CONFLICT`。
  - 同一媒体任务不允许同时有两个 `Running/Verifying`；调度器单线程/单 worker 从 DB 领取任务：`UPDATE remux_jobs SET state='Running',... WHERE id=(SELECT id FROM remux_jobs WHERE ... LIMIT 1) AND state IN (...)` 在 `BEGIN IMMEDIATE` 中完成；Phase 1/2 应用单锁 + DB 唯一活动索引双重保护。
  - Gateway 单实例锁确保不会有两个 Gateway 写同一 runtime 目录；若实例锁被旧进程占用则按现有接管逻辑处理，绝不并行开双写者。
- 原始文件保护约束（服务层强制）：
  - 对 `role='original_segment'` 的磁盘路径：禁止 `overwrite` rename/replace；Remux 输出不得与源同路径；删除 API 只允许经 BackendHost 回收站且不得删除仍有排队/运行/验证/重试/中断任务的源。
  - 媒体修复只新建输出文件，不写源文件（沿用 `media-repair.js` 与 `remux.mjs` 禁覆盖实现）。

## 7. 文件丢失、移动与外部变化处理

现状对照：0.5.1 `file-index.js` 每次扫描实时生成列表并推断状态（`statusInferred: true`），没有持久记录、没有缺失历史语义、`checksumVerified:false` 硬编码。D+ 必须区分“数据库资产记录”与“文件系统实际状态”。

### 7.1 检测时机

- Gateway 启动后一次后台对账（`reconcileAllArtifacts`）。
- 用户打开录制库/历史详情时，对当前页相关 artifact 做轻量 stat 对账（可按节流）。
- 每个 Remux 任务开始前（preflight）、验证前、完成后对相关路径检查。
- 用户在文件库点击“刷新/重新扫描”时。

### 7.2 缺失（missing）

1. 若 `canonical_path` 对应的规范化路径不存在/不是普通文件/是重解析点越界：把 `integrity_state='missing'`、`missing_at=now`，保留 `sha256` 最近已知值但 `checksumVerified` 派生为 `false`；记录 `removal_reason='external_missing'`（若由用户回收站删除则 `user_recycle`）。
2. 关联 `RecordingHistory` 不删除；`total_size_bytes` 等保留最近已知聚合并单独返回 `missingCount`，不把缺失行的 size 当 0。
3. 排队任务：`Pending/RetryPending/Interrupted` 的源缺失时，preflight 失败：转 `Failed`（`error_code='SOURCE_MISSING'`，`error_message='源文件缺失，请先在录制库重新定位'`）或保持 `RetryPending` 等待 relink？推荐：**立即转 Failed 并允许 relink/retry**，避免后台无限重试；用户重定位后对同一任务调用 retry。正在运行的任务检测缺失按失败处理；临时输出按 07 保留/隔离。
4. UI：文件库/历史/队列显示“文件缺失”标签与“重新定位”入口；导出诊断列出缺失路径（仅本地 UI/诊断包，不自动上传）。

### 7.3 移动（用户移动/重命名/迁移）

- **不按文件名自动猜测**。提供“重新定位”交互：用户在录制根内选择新文件 → Gateway 校验在根内且无路径冲突 → 计算/核对 SHA-256（若记录有旧 SHA-256，必须匹配；若旧记录无哈希，用大小 + 用户确认，并在成功后写入新 SHA-256 记录）→ 事务更新 `canonical_path/path_key/size_bytes/mtime_utc/integrity_state`（校验成功=verified，状态记录为 `verified`），并写审计日志。
- 可选自动候选提示：当库中恰好只有**一个**具有相同已知 SHA-256 的未关联文件时，UI 可高亮建议“可能是该文件的新位置”，仍由用户确认后绑定；若没有旧 SHA-256，不以文件名/大小自动绑定。
- 更新路径若与另一 artifact 的 `path_key` 冲突：拒绝更新并提示冲突；不得覆盖另一行或合并历史。
- 任务引用 artifact_id 而非路径字符串，因此 relink 后任务自动使用新路径；正在运行的任务不允许 relink（先取消/等失败后处理）。

### 7.4 外部新增/修改/删除

- 启动/刷新扫描发现不属于任何 artifact 的媒体/附属文件：登记为 `role='orphan'`（`source='index_scan'`，`integrity_state='unverified'`，`sha256=NULL`）；不生成历史、不出现在“已完成录制历史”中；UI 在“未关联文件”页展示并允许用户关联到历史/会话（显式操作）或交给手动 Remux。
- 已有 artifact 文件大小/mtime 与库记录不一致：标记 `integrity_state='failed'` 或 `unverified`（视是否已有 verified 状态；任何变化使旧 `verified` 失效，`checksum_error='FILE_CHANGED'`；不自动重算，用户可点击校验重新哈希），历史保留并显示“文件已变化/待校验”，不自动覆盖旧记录。
- 用户显式删除文件（经 BackendHost 回收站）：标记 `missing`、`removal_reason='user_recycle'`，通知中心/历史留痕；不允许对仍有活动录制/运行任务的源执行删除（返回 409）；回收站本身提供操作系统级恢复机会（沿用 BackendHost 现有安全回收实现）。

## 8. 数据保留、备份与恢复

- **录制原文件**：永不自动删除/移动/重命名/覆盖；备份脚本包含 `recordings/`，不修改源。
- **SQLite 数据库与 `-wal/-shm`**：备份前必须一致性处理（推荐方式：Gateway 暴露只读在线备份 API `VACUUM INTO` 临时文件 + `PRAGMA integrity_check`，或停服务后复制整个 runtime 目录）；数据备份 ZIP 纳入 DB/迁移报告/`logs`/`runtime` 非秘密文件；`credentials.dpapi` 是否纳入备份需明确隐私策略（现安装器备份行为须在 Phase 5 复核；默认备份数据目录可能包含它，应说明 DPAPI 绑定当前用户、仅在当前用户可解密）。
- **恢复**：仍遵循“恢复到空目录、不覆盖”原则；恢复到空目录后由用户决定是否替换；DB 恢复后 Gateway 启动迁移检查与对账扫描（文件可能缺失 → 标 missing，不崩溃）。
- **通知清理**：按 `expires_at` 与条数上限清理；清理动作只删 notifications 元数据，不触碰其他表/文件。
- **审计**：`schema_migrations`、`runtime/migration-v*-report.json`、日志/通知保留关键操作证据；用户清除审计数据需显式操作。

## 9. 与现存缺陷的对应关系（P0 纳入 Phase 1）

| 当前问题（证据） | 新模型如何消除 |
| --- | --- |
| `file-index.js:68-105` 用目录名猜房间、用 mtime 推 `complete/incomplete`、`statusInferred:true`；UI `HistoryPage.vue:31-41,73` 只认 `completed/interrupted/failed`，`gateway-ui-e2e.mjs:26-30` 合成 `completed` 掩盖 | 历史只来自会话终态；不可归属的旧文件登记为 `orphan`；API 只输出 `recording|completed|interrupted|failed`；e2e 用真实映射路径和状态表驱动测试，无合成掩盖 |
| `file-index.js:82` `checksumVerified: false` 硬编码；`LibraryPage.vue` 展示已校验/待校验恒 0 | `media_artifacts.integrity_state + sha256 + verified_at` 为真实来源；校验接口实际计算/核对 SHA-256 后落库；API 派生 `checksumVerified` 并返回完整 `integrity` 对象 |
| `rooms.json`/`ui-settings.json` 原子写 JSON、无事务约束；房间缓存/配置易漂移 | LiveRoom/ApplicationSettings 事务表 + 官方 Core 同步状态；唯一约束/外键/迁移报告 |

## 10. 数据模型验收标准（Phase 1/2 落地时执行）

- [ ] 新建空数据目录启动：初始化 schema v1，`foreign_keys=ON`、WAL 生效，启动 `< 1s` 目标（不含 Core 启动）。
- [ ] 迁移测试：旧 `rooms.json`/`ui-settings.json` 样本 → 导入计数正确、原文件未被修改、迁移报告生成、重复启动幂等不重复导入。
- [ ] 迁移失败注入（只读目录/损坏 JSON/中途异常）：事务回滚、旧文件保留、明确错误、无半迁移数据。
- [ ] 每房间活动会话唯一、每会话历史唯一、路径唯一、去重键唯一均由数据库拒绝重复（测试直接违反约束）。
- [ ] 重启恢复：模拟 `recording` 会话、`Running`/`Verifying` 任务、`Pending`/`RetryPending` 任务，验证恢复后状态符合 07、无伪造 Completed。
- [ ] 文件丢失/移动/外部修改/用户回收站：验证 `missing/failed` 状态、历史保留、不自动绑定、人工 relink 后任务可重试。
- [ ] 校验：新文件 `unverified` → 点击校验后真实 SHA-256 落库 `verified` → 修改文件后重校验 `failed` → 重启状态保持；UI 统计真实。
- [ ] 秘密扫描：SQLite、WAL、日志、迁移报告、导出包中均无 Cookie/Token/密码（用合成诱饵值测试，不使用真实凭据）。
- [ ] 备份/恢复：备份包含一致性 DB 与 WAL 处理；恢复到空目录后可启动且对账正确，不覆盖已有文件。