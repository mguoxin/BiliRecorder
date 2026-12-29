import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const now = () => new Date().toISOString();

export const INTEGRITY_STATES = Object.freeze(['unverified', 'verified', 'failed', 'error']);
export const REMUX_JOB_STATES = Object.freeze([
  'Pending', 'Running', 'Verifying', 'Completed', 'Failed', 'RetryPending', 'Interrupted', 'Cancelled',
]);
export const HISTORY_STATUSES = Object.freeze(['recording', 'completed', 'interrupted', 'failed']);

const MIGRATION_V1 = `
CREATE TABLE IF NOT EXISTS live_rooms (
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
  removed_at          TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_live_rooms_active
  ON live_rooms(platform, platform_room_id)
  WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_live_rooms_auto ON live_rooms(removed_at, monitor_enabled, auto_record);

CREATE TABLE IF NOT EXISTS recording_sessions (
  id                TEXT PRIMARY KEY,
  live_room_id      TEXT NOT NULL REFERENCES live_rooms(id) ON DELETE RESTRICT,
  core_room_key     TEXT NOT NULL,
  state             TEXT NOT NULL CHECK (state IN ('starting','recording','stopping','completed','interrupted','failed')),
  started_at        TEXT NOT NULL,
  ended_at          TEXT,
  last_heartbeat_at TEXT NOT NULL,
  stop_reason       TEXT,
  started_at_source TEXT NOT NULL DEFAULT 'observed' CHECK (started_at_source IN ('event','observed','recovered')),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_recording_sessions_active_room
  ON recording_sessions(live_room_id)
  WHERE state IN ('starting','recording','stopping');
CREATE INDEX IF NOT EXISTS idx_recording_sessions_state ON recording_sessions(state, last_heartbeat_at);

CREATE TABLE IF NOT EXISTS recording_history (
  id                  TEXT PRIMARY KEY,
  session_id          TEXT UNIQUE REFERENCES recording_sessions(id) ON DELETE RESTRICT,
  live_room_id        TEXT NOT NULL REFERENCES live_rooms(id) ON DELETE RESTRICT,
  room_title_snapshot TEXT,
  anchor_snapshot     TEXT,
  started_at          TEXT NOT NULL,
  ended_at            TEXT,
  duration_ms         INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  total_size_bytes    INTEGER NOT NULL DEFAULT 0 CHECK (total_size_bytes >= 0),
  segment_count       INTEGER NOT NULL DEFAULT 0 CHECK (segment_count >= 0),
  status              TEXT NOT NULL CHECK (status IN ('recording','completed','interrupted','failed')),
  failure_code        TEXT,
  failure_message     TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_recording_history_session ON recording_history(session_id) WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recording_history_started ON recording_history(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_recording_history_room_status ON recording_history(live_room_id, status, started_at DESC);

CREATE TABLE IF NOT EXISTS media_artifacts (
  id                TEXT PRIMARY KEY,
  history_id        TEXT REFERENCES recording_history(id) ON DELETE RESTRICT,
  session_id        TEXT REFERENCES recording_sessions(id) ON DELETE RESTRICT,
  live_room_id      TEXT REFERENCES live_rooms(id) ON DELETE RESTRICT,
  role              TEXT NOT NULL CHECK (role IN ('original_segment','remux_output','repair_output','sidecar','orphan')),
  canonical_path    TEXT NOT NULL,
  path_key          TEXT NOT NULL UNIQUE,
  file_name         TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL CHECK (size_bytes >= 0),
  mtime_utc         TEXT NOT NULL,
  format            TEXT,
  media_format      TEXT,
  duration_ms       INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  video_codec       TEXT,
  audio_codec       TEXT,
  sha256            TEXT CHECK (sha256 IS NULL OR (length(sha256) = 64 AND sha256 = lower(sha256))),
  integrity_state   TEXT NOT NULL DEFAULT 'unverified'
                    CHECK (integrity_state IN ('unverified','verified','failed','error')),
  verified_at       TEXT,
  checksum_error    TEXT,
  missing_at        TEXT,
  removal_reason    TEXT,
  source            TEXT NOT NULL CHECK (source IN ('core_event','index_scan','remux','repair','manual')),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_artifacts_history ON media_artifacts(history_id, role);
CREATE INDEX IF NOT EXISTS idx_artifacts_session ON media_artifacts(session_id, role);
CREATE INDEX IF NOT EXISTS idx_artifacts_room ON media_artifacts(live_room_id, role);
CREATE INDEX IF NOT EXISTS idx_artifacts_integrity ON media_artifacts(integrity_state);
CREATE INDEX IF NOT EXISTS idx_artifacts_sha256 ON media_artifacts(sha256) WHERE sha256 IS NOT NULL;

CREATE TABLE IF NOT EXISTS integrity_checks (
  id                TEXT PRIMARY KEY,
  artifact_id       TEXT NOT NULL REFERENCES media_artifacts(id) ON DELETE RESTRICT,
  check_type        TEXT NOT NULL CHECK (check_type IN ('sha256','remux_manifest','repair_manifest')),
  object_path       TEXT NOT NULL,
  checked_at        TEXT NOT NULL,
  result            TEXT NOT NULL CHECK (result IN ('verified','failed','error')),
  sha256            TEXT,
  size_bytes        INTEGER,
  mtime_utc         TEXT,
  previous_sha256   TEXT,
  error_code        TEXT,
  error_message     TEXT,
  details_json      TEXT
);
CREATE INDEX IF NOT EXISTS idx_integrity_checks_artifact ON integrity_checks(artifact_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS remux_jobs (
  id                 TEXT PRIMARY KEY,
  dedupe_key         TEXT NOT NULL UNIQUE,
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
  progress_json      TEXT,
  recovery_count     INTEGER NOT NULL DEFAULT 0 CHECK (recovery_count >= 0),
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
CREATE INDEX IF NOT EXISTS idx_remux_jobs_queue ON remux_jobs(state, next_attempt_at, priority DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_remux_jobs_source ON remux_jobs(source_artifact_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_remux_jobs_output ON remux_jobs(output_artifact_id);

CREATE TABLE IF NOT EXISTS notifications (
  id            TEXT PRIMARY KEY,
  dedupe_key    TEXT UNIQUE,
  kind          TEXT NOT NULL CHECK (kind IN
                  ('recording_started','recording_finished','recording_failed',
                   'remux_completed','remux_failed','disk_low','backend_restarted',
                   'update_available','system')),
  severity      TEXT NOT NULL CHECK (severity IN ('info','success','warning','error')),
  title         TEXT NOT NULL,
  message       TEXT NOT NULL,
  payload_json  TEXT,
  read_at       TEXT,
  created_at    TEXT NOT NULL,
  expires_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(read_at, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC);

CREATE TABLE IF NOT EXISTS application_settings (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL CHECK (updated_by IN ('default','user','migration','system'))
);
`;

export const MIGRATIONS = Object.freeze([
  { version: 1, name: 'dplus-v1-product-core', sql: MIGRATION_V1 },
]);

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function pathKeyOf(filePath) {
  return path.resolve(filePath).replace(/\//g, '\\').toLowerCase();
}

export function artifactPathKey(filePath) {
  return pathKeyOf(filePath);
}

function sqliteFsPath(filePath) {
  const resolved = path.resolve(filePath);
  if (process.platform !== 'win32' || resolved.startsWith('\\\\?\\')) return resolved;
  if (/^[A-Za-z]:\\/.test(resolved)) return `\\\\?\\${resolved}`;
  if (resolved.startsWith('\\\\')) return `\\\\?\\UNC\\${resolved.slice(2)}`;
  return resolved;
}

export class ProductDatabase {
  constructor(runtimeDir, { databasePath } = {}) {
    this.runtimeDir = path.resolve(runtimeDir);
    this.databasePath = databasePath ? path.resolve(databasePath) : path.join(this.runtimeDir, 'birecorder.db');
    this.db = null;
    this.migrationReport = null;
  }

  open() {
    if (this.db) return this.db;
    fs.mkdirSync(this.runtimeDir, { recursive: true });
    this.db = new DatabaseSync(sqliteFsPath(this.databasePath));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    this.migrate();
    return this.db;
  }

  close() {
    if (!this.db) return;
    try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* best effort */ }
    this.db.close();
    this.db = null;
  }

  migrate() {
    const db = this.db;
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );`);
    const applied = new Map(db.prepare('SELECT version FROM schema_migrations').all().map(row => [Number(row.version), true]));
    const maxApplied = applied.size ? Math.max(...applied.keys()) : 0;
    const maxKnown = MIGRATIONS.length ? Math.max(...MIGRATIONS.map(item => item.version)) : 0;
    if (maxApplied > maxKnown) {
      throw Object.assign(new Error(`数据库版本 ${maxApplied} 高于当前程序支持的 ${maxKnown}，拒绝写入。请升级应用或恢复兼容备份。`), { code: 'DB_VERSION_TOO_NEW' });
    }
    const report = { databasePath: this.databasePath, applied: [], skipped: [], failed: null, at: now() };
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) {
        report.skipped.push(migration.version);
        continue;
      }
      const checksum = sha256(migration.sql);
      try {
        db.exec('BEGIN IMMEDIATE');
        db.exec(migration.sql);
        db.prepare('INSERT INTO schema_migrations(version, name, checksum, applied_at) VALUES (?, ?, ?, ?)')
          .run(migration.version, migration.name, checksum, now());
        db.exec('COMMIT');
        report.applied.push({ version: migration.version, name: migration.name, checksum });
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
        report.failed = { version: migration.version, code: error?.code || 'MIGRATION_FAILED', message: error?.message || String(error) };
        this.writeReport(report);
        throw error;
      }
    }
    this.migrationReport = report;
    this.writeReport(report);
    return report;
  }

  writeReport(report) {
    try {
      fs.mkdirSync(this.runtimeDir, { recursive: true });
      const file = path.join(this.runtimeDir, 'migration-v1-report.json');
      fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    } catch { /* report failure must not break DB operation */ }
  }

  transaction(fn, { immediate = true } = {}) {
    const db = this.open();
    db.exec(immediate ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const value = fn(db);
      db.exec('COMMIT');
      return value;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }
  }

  get(sql, ...params) {
    return this.open().prepare(sql).get(...params) ?? null;
  }

  all(sql, ...params) {
    return this.open().prepare(sql).all(...params);
  }

  backupTo(destinationPath) {
    const db = this.open();
    const destination = path.resolve(destinationPath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    if (fs.existsSync(destination)) {
      throw Object.assign(new Error('备份目标已存在，拒绝覆盖。'), { code: 'BACKUP_TARGET_EXISTS' });
    }
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* best effort */ }
    const escaped = sqliteFsPath(destination).replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
    const bytes = fs.readFileSync(destination);
    const sha256Hex = crypto.createHash('sha256').update(bytes).digest('hex');
    const copy = new DatabaseSync(sqliteFsPath(destination), { readOnly: true });
    try {
      const check = copy.prepare('PRAGMA integrity_check').get();
      const result = String(check?.integrity_check || Object.values(check || {})[0] || '');
      if (result !== 'ok') throw Object.assign(new Error('备份完整性检查失败。'), { code: 'BACKUP_INTEGRITY_FAILED' });
      const tables = copy.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name);
      const latest = copy.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations').get();
      return {
        path: destination,
        sizeBytes: bytes.length,
        sha256: sha256Hex,
        integrity: 'ok',
        schemaVersion: Number(latest?.version) || 0,
        tables,
        createdAt: now(),
        sourceDatabase: this.databasePath,
      };
    } finally {
      copy.close();
    }
  }

  run(sql, ...params) {
    return this.open().prepare(sql).run(...params);
  }
}

export function mapArtifactRow(row, { job = null, historyStatus = null } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    historyId: row.history_id || null,
    sessionId: row.session_id || null,
    roomId: row.live_room_id || null,
    role: row.role,
    name: row.file_name,
    path: row.canonical_path,
    sizeBytes: Number(row.size_bytes) || 0,
    modifiedAt: row.mtime_utc,
    format: row.format || null,
    mediaFormat: row.media_format || null,
    durationMs: row.duration_ms == null ? null : Number(row.duration_ms),
    checksumVerified: row.integrity_state === 'verified' && Boolean(row.sha256),
    integrity: {
      state: row.integrity_state,
      algorithm: 'sha256',
      value: row.sha256 || null,
      verifiedAt: row.verified_at || null,
      missingAt: row.missing_at || null,
      errorCode: row.checksum_error || null,
    },
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    historyStatus,
    job,
  };
}

export function mapHistoryRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    sessionId: row.session_id || null,
    roomId: row.live_room_id,
    platformRoomId: row.platform_room_id == null ? null : Number(row.platform_room_id),
    roomTitle: row.room_title_snapshot || row.display_name || '',
    anchor: row.anchor_snapshot || row.display_name || '',
    startedAt: row.started_at,
    endedAt: row.ended_at || null,
    durationMs: row.duration_ms == null ? 0 : Number(row.duration_ms),
    sizeBytes: Number(row.total_size_bytes) || 0,
    segmentCount: Number(row.segment_count) || 0,
    status: row.status,
    failure: row.failure_code ? { code: row.failure_code, message: row.failure_message || '' } : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapJobRow(row) {
  if (!row) return null;
  let progress = null;
  try { progress = row.progress_json ? JSON.parse(row.progress_json) : null; } catch { progress = null; }
  let retryable = false;
  if (row.state === 'RetryPending' || row.error_code === 'PROCESS_INTERRUPTED') retryable = true;
  return {
    id: row.id,
    type: row.job_type,
    state: row.state,
    sourceArtifactId: row.source_artifact_id,
    historyId: row.history_id || null,
    outputContainer: row.output_container || null,
    outputArtifactId: row.output_artifact_id || null,
    progress: progress || (row.state === 'Running' ? { phase: 'remuxing', percent: null } : row.state === 'Verifying' ? { phase: 'verifying', percent: null } : null),
    attempt: {
      count: Number(row.attempt_count) || 0,
      max: Number(row.max_attempts) || 3,
      nextAttemptAt: row.next_attempt_at || null,
    },
    error: row.error_code ? {
      code: row.error_code,
      message: row.error_message || '',
      at: row.finished_at || row.updated_at,
      retryable,
    } : null,
    logAvailable: Boolean(row.log_path),
    createdAt: row.created_at,
    startedAt: row.started_at || null,
    verifiedAt: row.verified_at || null,
    finishedAt: row.finished_at || null,
    updatedAt: row.updated_at,
    version: Number(row.version) || 1,
  };
}

export function mapNotificationRow(row) {
  if (!row) return null;
  let payload = null;
  try { payload = row.payload_json ? JSON.parse(row.payload_json) : null; } catch { payload = null; }
  return {
    id: row.id,
    kind: row.kind,
    severity: row.severity,
    title: row.title,
    message: row.message,
    payload,
    readAt: row.read_at || null,
    createdAt: row.created_at,
    expiresAt: row.expires_at || null,
  };
}