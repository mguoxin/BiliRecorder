import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import {
  ProductDatabase, artifactPathKey, mapArtifactRow, mapHistoryRow, mapJobRow, mapNotificationRow,
} from './product-db.js';
import { redactText } from './security.js';

const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const MEDIA_FORMATS = new Set(['flv', 'mp4', 'mkv', 'ts', 'm4v']);

export const SETTING_DEFINITIONS = Object.freeze({
  'appearance.theme': { default: 'dark', values: ['system', 'light', 'dark'] },
  'remux.auto_enabled': { default: true, type: 'boolean' },
  'remux.concurrency': { default: 1, type: 'integer', min: 1, max: 1 },
  'remux.stability_ms': { default: 5000, type: 'integer', min: 0, max: 60000 },
  'remux.max_attempts': { default: 3, type: 'integer', min: 1, max: 10 },
  'remux.retry_base_delay_ms': { default: 2000, type: 'integer', min: 100, max: 600000 },
  'ui.close_to_tray': { default: true, type: 'boolean' },
  'ui.minimize_to_tray': { default: true, type: 'boolean' },
  'ui.notifications_enabled': { default: true, type: 'boolean' },
  'recording.default_quality': { default: '原画', values: ['原画', '超清', '高清', '流畅'] },
  'recording.auto_record': { default: false, type: 'boolean' },
  'recording.auto_reconnect': { default: true, type: 'boolean' },
  'recording.max_retries': { default: 4, type: 'integer', min: 0, max: 20 },
  'recording.retry_delay_seconds': { default: 3, type: 'integer', min: 1, max: 60 },
  'recording.segment_minutes': { default: 60, type: 'integer', min: 1, max: 360 },
  'storage.retain_originals': { default: true, immutable: true, type: 'boolean' },
  'ui.confirm_destructive': { default: true, immutable: true, type: 'boolean' },
  'diagnostics.log_level': { default: 'info', values: ['debug', 'info', 'warning', 'error'] },
});

const SETTING_TO_FLAT = {
  'appearance.theme': 'theme',
  'remux.auto_enabled': 'autoRemux',
  'remux.concurrency': 'remuxConcurrency',
  'remux.stability_ms': 'remuxStabilityMs',
  'remux.max_attempts': 'remuxMaxAttempts',
  'remux.retry_base_delay_ms': 'remuxRetryBaseDelayMs',
  'ui.close_to_tray': 'closeToTray',
  'ui.minimize_to_tray': 'minimizeToTray',
  'ui.notifications_enabled': 'notificationsEnabled',
  'recording.default_quality': 'defaultQuality',
  'recording.auto_record': 'autoRecord',
  'recording.auto_reconnect': 'autoReconnect',
  'recording.max_retries': 'maxRetries',
  'recording.retry_delay_seconds': 'retryDelaySeconds',
  'recording.segment_minutes': 'segmentMinutes',
  'storage.retain_originals': 'retainOriginals',
  'ui.confirm_destructive': 'confirmDestructive',
  'diagnostics.log_level': 'logLevel',
};

const FLAT_TO_SETTING = Object.fromEntries(Object.entries(SETTING_TO_FLAT).map(([key, flat]) => [flat, key]));

function safeError(code, message, statusCode = 400, details) {
  return Object.assign(new Error(message), { code, statusCode, details });
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) &&
    !relative.startsWith('../') && !path.isAbsolute(relative));
}

function validateSetting(key, value) {
  const def = SETTING_DEFINITIONS[key];
  if (!def) return undefined;
  if (def.immutable && value !== def.default) {
    throw safeError('SETTING_IMMUTABLE', '该设置受保护，V1 不允许修改。', 400);
  }
  if (def.values) {
    if (!def.values.includes(value)) throw safeError('SETTING_OUT_OF_RANGE', `设置 ${key} 的值无效。`, 400);
    return value;
  }
  if (def.type === 'boolean') {
    if (typeof value !== 'boolean') throw safeError('SETTING_OUT_OF_RANGE', `设置 ${key} 必须是布尔值。`, 400);
    return value;
  }
  if (def.type === 'integer') {
    if (!Number.isInteger(value) || value < def.min || value > def.max) {
      throw safeError('SETTING_OUT_OF_RANGE', `设置 ${key} 超出允许范围。`, 400);
    }
    return value;
  }
  return value;
}

export class ProductService {
  constructor(options = {}) {
    this.runtimeDir = path.resolve(options.runtimeDir);
    this.workDir = path.resolve(options.workDir || path.join(this.runtimeDir, 'recordings'));
    this.appVersion = options.appVersion || '0.8.3';
    this.coreRequest = options.coreRequest || null;
    this.logger = options.logger || { log: () => {} };
    this.mediaCliPath = options.mediaCliPath || null;
    this.ffmpegPath = options.ffmpegPath || null;
    this.fileClosedCheck = options.fileClosedCheck || null;
    this.db = options.db || new ProductDatabase(this.runtimeDir, { databasePath: options.databasePath });
    this.listeners = new Set();
    this.readyPromise = null;
    this.legacySettings = options.legacySettings || {};
    this.manualStopRooms = new Map();
    this.lastScanStats = null;
    this.settingsCache = null;
    this.remuxQueue = null;
    this.closed = false;
  }

  async ready() {
    if (!this.readyPromise) this.readyPromise = this.initialize();
    return this.readyPromise;
  }

  async initialize() {
    await fs.mkdir(this.workDir, { recursive: true });
    this.db.open();
    this.seedDefaultSettings();
    await this.migrateLegacyJson();
    this.recoverInterruptedSessions();
    this.remuxQueue = new (await import('./remux-queue.js')).RemuxQueue(this, {
      mediaCliPath: this.mediaCliPath || path.resolve(this.workDir, '../birecorder-media/media-cli.mjs'),
      ffmpegPath: this.ffmpegPath || path.resolve(this.workDir, '../../runtime/ffmpeg/ffmpeg.exe'),
      workDir: this.workDir,
      runtimeDir: this.runtimeDir,
      logger: this.logger,
    });
    await this.remuxQueue.initialize();
    return this;
  }

  async close() {
    this.closed = true;
    if (this.remuxQueue) await this.remuxQueue.close();
    this.db.close();
  }

  backupDatabase(destinationPath) {
    return this.db.backupTo(destinationPath);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(type, data = {}) {
    const event = { type, data, at: now() };
    for (const listener of this.listeners) {
      try { listener(event); } catch { /* listener failures must not affect product writes */ }
    }
  }

  // ---------- Settings ----------
  seedDefaultSettings() {
    this.settingsCache = null;
    const at = now();
    for (const [key, def] of Object.entries(SETTING_DEFINITIONS)) {
      this.db.run(
        'INSERT OR IGNORE INTO application_settings(key, value_json, updated_at, updated_by) VALUES (?, ?, ?, ?)',
        key, JSON.stringify(def.default), at, 'default',
      );
    }
  }

  getSettings() {
    if (this.settingsCache) {
      return { ...this.settingsCache, settingsUpdatedAt: { ...this.settingsCache.settingsUpdatedAt } };
    }
    const rows = this.db.all('SELECT key, value_json, updated_at, updated_by FROM application_settings');
    const values = {};
    for (const row of rows) {
      try { values[row.key] = JSON.parse(row.value_json); } catch { /* ignore corrupt row */ }
    }
    const flat = {};
    for (const [key, flatKey] of Object.entries(SETTING_TO_FLAT)) {
      flat[flatKey] = values[key] ?? SETTING_DEFINITIONS[key].default;
    }
    flat.storagePath = this.workDir;
    flat.remuxConcurrency = 1;
    flat.retainOriginals = true;
    flat.confirmDestructive = true;
    flat.settingsUpdatedAt = Object.fromEntries(rows.map(row => [row.key, row.updated_at]));
    this.settingsCache = flat;
    return { ...flat, settingsUpdatedAt: { ...flat.settingsUpdatedAt } };
  }

  updateSettings(patch = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw safeError('INVALID_SETTINGS', '设置必须是 JSON 对象。', 400);
    }
    const updates = [];
    for (const [rawKey, rawValue] of Object.entries(patch)) {
      const key = FLAT_TO_SETTING[rawKey] || rawKey;
      if (!Object.hasOwn(SETTING_DEFINITIONS, key)) {
        if (/^(secret|cookie|token|credentials)\./i.test(key)) {
          throw safeError('SETTING_FORBIDDEN', '禁止通过设置接口保存秘密。', 400);
        }
        continue;
      }
      if (key === 'storage.retain_originals' || key === 'ui.confirm_destructive') {
        if (rawValue !== true) validateSetting(key, rawValue);
        continue;
      }
      updates.push([key, validateSetting(key, rawValue)]);
    }
    const at = now();
    for (const [key, value] of updates) {
      this.db.run(
        `INSERT INTO application_settings(key, value_json, updated_at, updated_by) VALUES (?, ?, ?, 'user')
         ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at, updated_by='user'`,
        key, JSON.stringify(value), at,
      );
    }
    this.settingsCache = null;
    const settings = this.getSettings();
    if (updates.length) this.emit('settings.updated', { keys: updates.map(([key]) => key) });
    return settings;
  }

  // ---------- Legacy migration ----------
  async migrateLegacyJson() {
    const marker = this.db.get("SELECT value_json FROM application_settings WHERE key='migration.legacy_v1_done'");
    if (marker) return;
    const legacyDir = path.join(this.runtimeDir, 'migration-backup-' + new Date().toISOString().replace(/[:.]/g, '-'));
    const report = { at: now(), backupDir: legacyDir, rooms: { imported: 0, skipped: 0 }, settings: { imported: [] }, files: [] };
    const roomsPath = path.join(this.runtimeDir, 'rooms.json');
    const settingsPath = path.join(this.runtimeDir, 'ui-settings.json');
    const backups = [];
    for (const file of [roomsPath, settingsPath]) {
      try {
        const bytes = await fs.readFile(file);
        await fs.mkdir(legacyDir, { recursive: true });
        const target = path.join(legacyDir, path.basename(file));
        await fs.writeFile(target, bytes);
        backups.push({ source: path.basename(file), backup: target, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
      } catch (error) {
        if (error?.code !== 'ENOENT') report.files.push({ file: path.basename(file), error: error.code || 'READ_ERROR' });
      }
    }
    report.backups = backups;

    let legacyRooms = null;
    try {
      legacyRooms = JSON.parse(await fs.readFile(roomsPath, 'utf8'));
      if (!Array.isArray(legacyRooms)) legacyRooms = null;
    } catch (error) {
      if (error?.code !== 'ENOENT') report.rooms.error = error instanceof SyntaxError ? 'INVALID_JSON' : (error.code || 'READ_ERROR');
    }
    if (Array.isArray(legacyRooms)) {
      this.db.transaction(db => {
        const at = now();
        const seen = new Set();
        for (const item of legacyRooms) {
          const roomId = Number(item?.roomId);
          if (!Number.isSafeInteger(roomId) || roomId <= 0 || seen.has(roomId)) { report.rooms.skipped += 1; continue; }
          seen.add(roomId);
          const existing = db.prepare('SELECT id FROM live_rooms WHERE platform_room_id=? AND removed_at IS NULL').get(roomId);
          if (existing) { report.rooms.skipped += 1; continue; }
          db.prepare(`INSERT INTO live_rooms(id, platform, platform_room_id, display_name, title, auto_record,
                        monitor_enabled, core_sync_state, created_at, updated_at)
                      VALUES (?, 'bilibili', ?, ?, ?, ?, 1, 'pending', ?, ?)`)
            .run(uuid(), roomId, `房间 ${roomId}`, null, item?.autoRecord === true ? 1 : 0, at, at);
          report.rooms.imported += 1;
        }
      });
    }

    let legacySettings = null;
    try {
      legacySettings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
      if (!legacySettings || typeof legacySettings !== 'object' || Array.isArray(legacySettings)) legacySettings = null;
    } catch (error) {
      if (error?.code !== 'ENOENT') report.settings.error = error instanceof SyntaxError ? 'INVALID_JSON' : (error.code || 'READ_ERROR');
    }
    if (legacySettings) {
      const patch = {};
      const mapLegacy = {
        theme: 'theme', closeToTray: 'closeToTray', minimizeToTray: 'minimizeToTray',
        defaultQuality: 'defaultQuality', segmentMinutes: 'segmentMinutes',
        autoReconnect: 'autoReconnect', maxRetries: 'maxRetries', retryDelaySeconds: 'retryDelaySeconds',
        autoRecord: 'autoRecord', logLevel: 'logLevel',
      };
      for (const [legacyKey, flatKey] of Object.entries(mapLegacy)) {
        if (legacySettings[legacyKey] === undefined) continue;
        try {
          const key = FLAT_TO_SETTING[flatKey];
          patch[key] = validateSetting(key, legacySettings[legacyKey]);
          report.settings.imported.push(key);
        } catch { /* invalid legacy value ignored, default remains */ }
      }
      if (legacySettings.retainOriginals === false) report.settings.forcedRetainOriginals = true;
      if (Object.keys(patch).length) {
        const at = now();
        this.db.transaction(db => {
          for (const [key, value] of Object.entries(patch)) {
            db.prepare(`INSERT INTO application_settings(key, value_json, updated_at, updated_by) VALUES (?, ?, ?, 'migration')
                        ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at, updated_by='migration'`)
              .run(key, JSON.stringify(value), at);
          }
          db.prepare(`INSERT INTO application_settings(key, value_json, updated_at, updated_by) VALUES
                      ('migration.legacy_v1_done', 'true', ?, 'migration')
                      ON CONFLICT(key) DO UPDATE SET value_json='true', updated_at=excluded.updated_at`)
            .run(at);
        });
      } else {
        this.db.run(`INSERT OR REPLACE INTO application_settings(key, value_json, updated_at, updated_by)
                     VALUES ('migration.legacy_v1_done', 'true', ?, 'migration')`, at);
      }
    } else {
      this.db.run(`INSERT OR REPLACE INTO application_settings(key, value_json, updated_at, updated_by)
                   VALUES ('migration.legacy_v1_done', 'true', ?, 'migration')`, now());
    }
    if (legacyDir && backups.length) {
      try {
        await fs.writeFile(path.join(legacyDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
        await fs.writeFile(path.join(this.runtimeDir, 'migration-v1-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
      } catch { /* report is diagnostic */ }
    }
    this.settingsCache = null;
    if (backups.length || report.rooms.imported) this.logger.log?.('legacy-migration-v1', { rooms: report.rooms.imported, backups: backups.length });
  }

  // ---------- Rooms & sessions ----------
  getRooms({ includeRemoved = false } = {}) {
    const rows = this.db.all(`SELECT r.*, s.id AS active_session_id, s.started_at AS active_started_at, s.state AS active_state
                              FROM live_rooms r
                              LEFT JOIN recording_sessions s ON s.live_room_id = r.id
                                AND s.state IN ('starting','recording','stopping')
                              WHERE ${includeRemoved ? '1=1' : 'r.removed_at IS NULL'}
                              ORDER BY r.created_at ASC`);
    return rows.map(mapRoomRow);
  }

  getRoomByPlatformId(platformRoomId) {
    const row = this.db.get(`SELECT r.*, s.id AS active_session_id, s.started_at AS active_started_at, s.state AS active_state
                             FROM live_rooms r
                             LEFT JOIN recording_sessions s ON s.live_room_id = r.id
                               AND s.state IN ('starting','recording','stopping')
                             WHERE r.platform_room_id=? AND r.removed_at IS NULL`, Number(platformRoomId));
    return row ? mapRoomRow(row) : null;
  }

  getRoomById(id) {
    const row = this.db.get(`SELECT r.*, s.id AS active_session_id, s.started_at AS active_started_at, s.state AS active_state
                             FROM live_rooms r
                             LEFT JOIN recording_sessions s ON s.live_room_id = r.id
                               AND s.state IN ('starting','recording','stopping')
                             WHERE r.id=?`, String(id));
    return row ? mapRoomRow(row) : null;
  }

  upsertRoomFromCore({ platformRoomId, displayName, title, autoRecord, quality, syncState = 'synced' }) {
    const roomId = Number(platformRoomId);
    const at = now();
    return this.db.transaction(db => {
      let row = db.prepare('SELECT * FROM live_rooms WHERE platform_room_id=? AND removed_at IS NULL').get(roomId);
      if (!row) {
        const id = uuid();
        db.prepare(`INSERT INTO live_rooms(id, platform, platform_room_id, display_name, title, auto_record,
                      monitor_enabled, default_quality, core_sync_state, core_synced_at, created_at, updated_at)
                    VALUES (?, 'bilibili', ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`)
          .run(id, roomId, displayName || `房间 ${roomId}`, title || null, autoRecord === true ? 1 : 0,
            quality || null, syncState, at, at, at);
        row = db.prepare('SELECT * FROM live_rooms WHERE id=?').get(id);
      } else {
        const nextDisplayName = displayName || row.display_name;
        const nextTitle = title ?? row.title;
        const nextAutoRecord = autoRecord === true ? 1 : 0;
        const nextQuality = quality || row.default_quality;
        const changed = nextDisplayName !== row.display_name || nextTitle !== row.title ||
          nextAutoRecord !== Number(row.auto_record) || nextQuality !== row.default_quality ||
          syncState !== row.core_sync_state;
        if (changed) {
          db.prepare(`UPDATE live_rooms SET display_name=?, title=?, auto_record=?, default_quality=?,
                        core_sync_state=?, core_synced_at=?, updated_at=? WHERE id=?`)
            .run(nextDisplayName, nextTitle, nextAutoRecord, nextQuality, syncState, at, at, row.id);
          row = db.prepare('SELECT * FROM live_rooms WHERE id=?').get(row.id);
        }
      }
      return row;
    });
  }

  markRoomsMissingFromCore(activePlatformIds) {
    const active = new Set(activePlatformIds.map(Number));
    const rows = this.db.all("SELECT id, platform_room_id FROM live_rooms WHERE removed_at IS NULL AND core_sync_state='synced'");
    for (const row of rows) {
      if (!active.has(Number(row.platform_room_id))) {
        this.db.run("UPDATE live_rooms SET core_sync_state='missing_in_core', updated_at=? WHERE id=?", now(), row.id);
      }
    }
  }

  async removeRoomRecord(id, { reason = 'room_removed' } = {}) {
    await this.ready();
    const room = this.getRoomById(id);
    if (!room) throw safeError('ROOM_NOT_FOUND', '直播间不存在或已移除。', 404);
    const active = this.db.get("SELECT * FROM recording_sessions WHERE live_room_id=? AND state IN ('starting','recording','stopping')", room.id);
    if (active) {
      this.finalizeSession(room.id, { status: 'interrupted', stopReason: reason, failureCode: 'ROOM_REMOVED', failureMessage: '直播间已从监控列表移除。' });
    }
    this.db.run('UPDATE live_rooms SET removed_at=?, core_sync_state=?, updated_at=? WHERE id=?', now(), 'missing_in_core', now(), room.id);
    this.emit('room.removed', { roomId: room.id, platformRoomId: room.platformRoomId });
  }

  startObservedSession(room, { startedAtSource = 'observed' } = {}) {
    const at = now();
    return this.db.transaction(db => {
      const active = db.prepare("SELECT * FROM recording_sessions WHERE live_room_id=? AND state IN ('starting','recording','stopping')").get(room.id);
      if (active) {
        db.prepare("UPDATE recording_sessions SET last_heartbeat_at=?, updated_at=? WHERE id=?").run(at, at, active.id);
        return { session: db.prepare('SELECT * FROM recording_sessions WHERE id=?').get(active.id), historyId: db.prepare('SELECT id FROM recording_history WHERE session_id=?').get(active.id)?.id || null, created: false };
      }
      const sessionId = uuid();
      const historyId = uuid();
      db.prepare(`INSERT INTO recording_sessions(id, live_room_id, core_room_key, state, started_at, last_heartbeat_at,
                    created_at, updated_at, started_at_source) VALUES (?, ?, ?, 'recording', ?, ?, ?, ?, ?)`)
        .run(sessionId, room.id, String(room.platformRoomId), at, at, at, at, startedAtSource);
      db.prepare(`INSERT INTO recording_history(id, session_id, live_room_id, room_title_snapshot, anchor_snapshot,
                    started_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'recording', ?, ?)`)
        .run(historyId, sessionId, room.id, room.title || '', room.anchor || '', at, at, at);
      return { session: db.prepare('SELECT * FROM recording_sessions WHERE id=?').get(sessionId), historyId, created: true };
    }, { immediate: true });
  }

  heartbeatSession(sessionId) {
    this.db.run("UPDATE recording_sessions SET last_heartbeat_at=?, updated_at=? WHERE id=? AND state IN ('starting','recording')", now(), now(), sessionId);
  }

  finalizeSession(liveRoomId, { status = 'completed', stopReason = 'core_stop', failureCode = null, failureMessage = null } = {}) {
    const room = this.db.get('SELECT * FROM live_rooms WHERE id=?', liveRoomId);
    const session = this.db.get("SELECT * FROM recording_sessions WHERE live_room_id=? AND state IN ('starting','recording','stopping')", liveRoomId);
    if (!session) return null;
    const endedAt = now();
    const startedMs = Date.parse(session.started_at);
    const durationMs = Number.isFinite(startedMs) ? Math.max(0, Date.parse(endedAt) - startedMs) : 0;
    const history = this.db.get('SELECT * FROM recording_history WHERE session_id=?', session.id);
    this.db.transaction(db => {
      db.prepare('UPDATE recording_sessions SET state=?, ended_at=?, stop_reason=?, updated_at=? WHERE id=?')
        .run(status, endedAt, stopReason, endedAt, session.id);
      if (history) {
        db.prepare(`UPDATE recording_history SET status=?, ended_at=?, duration_ms=?, failure_code=?, failure_message=?, updated_at=?
                    WHERE id=? AND status='recording'`)
          .run(status, endedAt, durationMs, failureCode, failureMessage, endedAt, history.id);
      } else {
        const id = uuid();
        db.prepare(`INSERT INTO recording_history(id, session_id, live_room_id, room_title_snapshot, anchor_snapshot,
                      started_at, ended_at, duration_ms, status, failure_code, failure_message, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, session.id, liveRoomId, room?.title || '', room?.display_name || '', session.started_at, endedAt,
            durationMs, status, failureCode, failureMessage, endedAt, endedAt);
      }
    });
    const historyId = history?.id || this.db.get('SELECT id FROM recording_history WHERE session_id=?', session.id)?.id;
    this.refreshHistoryStats(historyId);
    const updated = this.getHistory(historyId);
    this.emit('recording.updated', {
      historyId, sessionId: session.id, roomId: liveRoomId, status,
    });
    if (status === 'completed') {
      this.notify({
        dedupeKey: `recording_finished:${session.id}`,
        kind: 'recording_finished', severity: 'success', title: '录制已完成',
        message: `${room?.display_name || '直播间'} 的录制已结束，原始文件已保留。`,
        payload: { historyId, roomId: liveRoomId },
      });
    } else if (status === 'failed') {
      this.notify({
        dedupeKey: `recording_failed:${session.id}`,
        kind: 'recording_failed', severity: 'error', title: '录制失败',
        message: `${room?.display_name || '直播间'} 的录制异常结束：${failureMessage || failureCode || '未知原因'}`,
        payload: { historyId, roomId: liveRoomId, errorCode: failureCode || 'RECORDING_FAILED' },
      });
    }
    if (updated && status === 'completed') {
      this.remuxQueue?.enqueueForHistory(updated.id).catch(error => this.logger.log?.('remux-auto-enqueue-failed', { historyId: updated.id, code: error?.code || 'ERROR' }));
    }
    return updated;
  }

  recoverInterruptedSessions() {
    const active = this.db.all("SELECT * FROM recording_sessions WHERE state IN ('starting','recording','stopping')");
    for (const session of active) {
      this.finalizeSession(session.live_room_id, {
        status: 'interrupted', stopReason: 'process_restart', failureCode: 'PROCESS_INTERRUPTED',
        failureMessage: '服务重启，录制会话被判定为中断；已写入的文件不会删除。',
      });
    }
    if (active.length) this.logger.log?.('recovered-interrupted-sessions', { count: active.length });
    return active.length;
  }

  markManualStop(platformOrDbId) {
    const room = /^[0-9a-f-]{36}$/i.test(String(platformOrDbId)) ? this.getRoomById(platformOrDbId) : this.getRoomByPlatformId(platformOrDbId);
    if (room) this.manualStopRooms.set(room.id, Date.now());
  }

  // ---------- Artifacts ----------
  linkArtifactsForSessions() {
    const sessions = this.db.all(`SELECT s.*, r.platform_room_id FROM recording_sessions s JOIN live_rooms r ON r.id=s.live_room_id
                                  WHERE s.ended_at IS NULL OR s.ended_at >= ?`, new Date(Date.now() - 10 * 60_000).toISOString());
    for (const session of sessions) {
      const startMs = Date.parse(session.started_at) - 60_000;
      const endMs = session.ended_at ? Date.parse(session.ended_at) + 60_000 : Date.now() + 60_000;
      const history = this.db.get('SELECT id FROM recording_history WHERE session_id=?', session.id);
      if (!history) continue;
      const candidates = this.db.all(`SELECT * FROM media_artifacts WHERE live_room_id IS NULL AND role IN ('orphan','sidecar')
                                      AND (format IS NULL OR format IN ('flv','mp4','mkv','ts','m4v','xml','json','jpg','jpeg','png'))`);
      for (const artifact of candidates) {
        const roomPrefix = String(session.platform_room_id);
        const parentName = path.basename(path.dirname(artifact.canonical_path));
        const matchesDir = parentName === roomPrefix || parentName.startsWith(`${roomPrefix}-`) || parentName.startsWith(`${roomPrefix}_`);
        if (!matchesDir) continue;
        const mtime = Date.parse(artifact.mtime_utc);
        if (!(mtime >= startMs && mtime <= endMs)) continue;
        const isMedia = MEDIA_FORMATS.has(String(artifact.format || '').toLowerCase());
        this.db.run(`UPDATE media_artifacts SET history_id=?, session_id=?, live_room_id=?, role=?, source=?, updated_at=? WHERE id=?`,
          history.id, session.id, session.live_room_id, isMedia ? 'original_segment' : 'sidecar',
          artifact.role === 'orphan' ? 'core_event' : artifact.source, now(), artifact.id);
      }
      this.refreshHistoryStats(history.id);
    }
  }

  refreshHistoryStats(historyId) {
    const history = this.db.get('SELECT * FROM recording_history WHERE id=?', historyId);
    if (!history) return;
    const agg = this.db.get(`SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes),0) AS total
                             FROM media_artifacts WHERE history_id=? AND role='original_segment'`, historyId);
    const count = Number(agg?.count) || 0;
    const total = Number(agg?.total) || 0;
    this.db.run('UPDATE recording_history SET segment_count=?, total_size_bytes=?, updated_at=? WHERE id=?',
      count, total, now(), historyId);
  }

  async reconcileArtifacts(scanResult, { activeRoomIds = [], truncated = false } = {}) {
    const active = new Set(activeRoomIds.map(Number));
    const seen = new Set();
    const at = now();
    this.db.transaction(db => {
      for (const file of scanResult.files) {
        const pathKey = artifactPathKey(file.path);
        seen.add(pathKey);
        const format = file.format || null;
        const isMedia = MEDIA_FORMATS.has(String(format || '').toLowerCase());
        const existing = db.prepare('SELECT * FROM media_artifacts WHERE path_key=?').get(pathKey);
        if (!existing) {
          db.prepare(`INSERT INTO media_artifacts(id, role, canonical_path, path_key, file_name, size_bytes, mtime_utc,
                        format, media_format, integrity_state, source, created_at, updated_at)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unverified', 'index_scan', ?, ?)`)
            .run(file.id, isMedia ? 'orphan' : 'sidecar', file.path, pathKey, file.name, file.sizeBytes,
              file.modifiedAt, format, isMedia ? format : null, at, at);
        } else {
          const changed = Number(existing.size_bytes) !== Number(file.sizeBytes) || existing.mtime_utc !== file.modifiedAt;
          const shouldInvalidate = changed && existing.integrity_state === 'verified';
          if (changed) {
            db.prepare(`UPDATE media_artifacts SET size_bytes=?, mtime_utc=?,
                          integrity_state=CASE WHEN integrity_state='verified' THEN 'failed' ELSE integrity_state END,
                          checksum_error=CASE WHEN integrity_state='verified' THEN 'FILE_CHANGED' ELSE checksum_error END,
                          updated_at=? WHERE id=?`)
              .run(file.sizeBytes, file.modifiedAt, at, existing.id);
          }
          if (existing.integrity_state === 'error' && existing.checksum_error === 'FILE_MISSING') {
            db.prepare(`UPDATE media_artifacts SET integrity_state='unverified', checksum_error=NULL, missing_at=NULL,
                          removal_reason=NULL, size_bytes=?, mtime_utc=?, updated_at=? WHERE id=?`)
              .run(file.sizeBytes, file.modifiedAt, at, existing.id);
          }
          if (shouldInvalidate) {
            this.logger.log?.('artifact-changed-externally', { artifactId: existing.id });
          }
        }
      }
      if (!truncated) {
        const rows = db.prepare("SELECT id, path_key FROM media_artifacts WHERE integrity_state != 'error'").all();
        for (const row of rows) {
          if (seen.has(row.path_key)) continue;
          db.prepare(`UPDATE media_artifacts SET integrity_state='error', checksum_error='FILE_MISSING', missing_at=?,
                        removal_reason=COALESCE(removal_reason,'external_missing'), updated_at=? WHERE id=?`)
            .run(at, at, row.id);
        }
      }
    });
    this.linkArtifactsForSessions();
    this.lastScanStats = { at, count: scanResult.files.length, truncated };
  }

  markRecycled(artifactId) {
    const at = now();
    const artifact = this.db.get('SELECT * FROM media_artifacts WHERE id=?', artifactId);
    if (!artifact) return;
    this.db.transaction(db => {
      db.prepare(`UPDATE media_artifacts SET integrity_state='error', checksum_error='FILE_MISSING', missing_at=?,
                    removal_reason='user_recycle', updated_at=? WHERE id=?`).run(at, at, artifactId);
      db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, error_code, error_message)
                  VALUES (?, ?, 'sha256', ?, ?, 'error', 'USER_RECYCLED', '文件已由用户移入回收站。')`)
        .run(uuid(), artifactId, artifact.canonical_path, at);
    });
    this.emit('artifact.updated', { artifactId, integrityState: 'error', checksumVerified: false });
  }

  async verifyArtifact(artifactId) {
    await this.ready();
    const artifact = this.db.get('SELECT * FROM media_artifacts WHERE id=?', artifactId);
    if (!artifact) throw safeError('ARTIFACT_NOT_FOUND', '文件不存在或未登记。', 404);
    const activeSession = artifact.live_room_id
      ? this.db.get("SELECT id FROM recording_sessions WHERE live_room_id=? AND state IN ('starting','recording','stopping')", artifact.live_room_id)
      : null;
    const room = artifact.live_room_id ? this.db.get('SELECT platform_room_id FROM live_rooms WHERE id=?', artifact.live_room_id) : null;
    if (activeSession && room && typeof this.coreRequest === 'function') {
      let coreRooms = [];
      try {
        const coreResponse = await this.coreRequest('/api/room');
        coreRooms = Array.isArray(coreResponse?.value) ? coreResponse.value
          : Array.isArray(coreResponse) ? coreResponse : [];
      } catch { coreRooms = []; }
      const coreRoom = coreRooms.find(item => Number(item.shortId || item.roomId) === Number(room.platform_room_id));
      if (coreRoom?.recording === true || artifact.role === 'original_segment') {
        throw safeError('ARTIFACT_ACTIVE', '文件正在录制写入中，不能校验。', 409);
      }
    }
    const checkedAt = now();
    const sourcePath = path.resolve(artifact.canonical_path);
    try {
      const [rootReal, fileReal] = await Promise.all([fs.realpath(this.workDir), fs.realpath(sourcePath)]);
      if (!isInside(rootReal, fileReal)) throw safeError('ARTIFACT_UNSAFE_PATH', '文件不在录制根目录内。', 403);
      const statBefore = await fs.stat(fileReal);
      if (!statBefore.isFile()) throw safeError('ARTIFACT_NOT_FILE', '目标不是普通文件。', 409);
      const hashBefore = await hashFile(fileReal);
      const statAfter = await fs.stat(fileReal);
      if (statBefore.size !== statAfter.size || statBefore.mtimeMs !== statAfter.mtimeMs) {
        const failedAt = now();
        this.db.transaction(db => {
          db.prepare(`UPDATE media_artifacts SET integrity_state='failed', checksum_error='FILE_CHANGED', updated_at=? WHERE id=?`).run(failedAt, artifactId);
          db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, size_bytes, mtime_utc, error_code, error_message)
                      VALUES (?, ?, 'sha256', ?, ?, 'failed', ?, ?, 'FILE_CHANGED', '校验期间文件大小或修改时间发生变化。')`)
            .run(uuid(), artifactId, sourcePath, failedAt, statAfter.size, statAfter.mtime.toISOString());
        });
        this.emit('artifact.updated', { artifactId, integrityState: 'failed', checksumVerified: false });
        return { artifact: this.getArtifact(artifactId), contentChanged: false };
      }
      const contentChanged = Boolean(artifact.sha256 && artifact.sha256 !== hashBefore);
      const verifiedAt = now();
      this.db.transaction(db => {
        db.prepare(`UPDATE media_artifacts SET sha256=?, size_bytes=?, mtime_utc=?, integrity_state='verified',
                      verified_at=?, checksum_error=NULL, missing_at=NULL, removal_reason=NULL, updated_at=? WHERE id=?`)
          .run(hashBefore, statAfter.size, statAfter.mtime.toISOString(), verifiedAt, verifiedAt, artifactId);
        db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, sha256, size_bytes,
                      mtime_utc, previous_sha256, details_json) VALUES (?, ?, 'sha256', ?, ?, 'verified', ?, ?, ?, ?, ?)`)
          .run(uuid(), artifactId, sourcePath, verifiedAt, hashBefore, statAfter.size,
            statAfter.mtime.toISOString(), artifact.sha256 || null,
            JSON.stringify({ algorithm: 'sha256', contentChanged }));
      });
      this.emit('artifact.updated', { artifactId, integrityState: 'verified', checksumVerified: true });
      return { artifact: this.getArtifact(artifactId), contentChanged };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        const failedAt = now();
        this.db.transaction(db => {
          db.prepare(`UPDATE media_artifacts SET integrity_state='error', checksum_error='FILE_MISSING', missing_at=?,
                        removal_reason=COALESCE(removal_reason,'external_missing'), updated_at=? WHERE id=?`).run(failedAt, failedAt, artifactId);
          db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, error_code, error_message)
                      VALUES (?, ?, 'sha256', ?, ?, 'error', 'FILE_MISSING', '校验时未找到文件。')`)
            .run(uuid(), artifactId, sourcePath, failedAt);
        });
        this.emit('artifact.updated', { artifactId, integrityState: 'error', checksumVerified: false });
        return { artifact: this.getArtifact(artifactId), contentChanged: false };
      }
      if (error?.code === 'ARTIFACT_UNSAFE_PATH' || error?.code === 'ARTIFACT_NOT_FILE') throw error;
      const failedAt = now();
      this.db.transaction(db => {
        db.prepare(`UPDATE media_artifacts SET integrity_state='failed', checksum_error='READ_ERROR', updated_at=? WHERE id=?`).run(failedAt, artifactId);
        db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, error_code, error_message)
                    VALUES (?, ?, 'sha256', ?, ?, 'failed', 'READ_ERROR', '读取文件进行校验时失败。')`)
          .run(uuid(), artifactId, sourcePath, failedAt);
      });
      this.emit('artifact.updated', { artifactId, integrityState: 'failed', checksumVerified: false });
      return { artifact: this.getArtifact(artifactId), contentChanged: false };
    }
  }

  getArtifact(id) {
    const row = this.db.get('SELECT * FROM media_artifacts WHERE id=?', id);
    if (!row) return null;
    const activeJob = this.db.get(`SELECT * FROM remux_jobs WHERE source_artifact_id=? AND state IN ('Pending','Running','Verifying','RetryPending','Interrupted')
                                   ORDER BY created_at DESC LIMIT 1`, id);
    const latestJob = activeJob || this.db.get('SELECT * FROM remux_jobs WHERE source_artifact_id=? ORDER BY created_at DESC LIMIT 1', id);
    return mapArtifactRow(row, {
      job: latestJob ? { activeJobId: activeJob ? activeJob.id : null, state: latestJob.state, jobId: latestJob.id } : null,
    });
  }

  listArtifacts({ roomId, historyId, role, integrity, format, query, limit = 500 } = {}) {
    const clauses = [];
    const params = [];
    if (roomId) { clauses.push('live_room_id=?'); params.push(roomId); }
    if (historyId) { clauses.push('history_id=?'); params.push(historyId); }
    if (role) { clauses.push('role=?'); params.push(role); }
    if (integrity) { clauses.push('integrity_state=?'); params.push(integrity); }
    if (format) { clauses.push('format=?'); params.push(format); }
    if (query) { clauses.push('(lower(file_name) LIKE ? OR lower(canonical_path) LIKE ?)'); const q = `%${String(query).toLowerCase()}%`; params.push(q, q); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.all(`SELECT * FROM media_artifacts ${where} ORDER BY mtime_utc DESC LIMIT ?`, ...params, Math.min(2000, Math.max(1, Number(limit) || 500)));
    return rows.map(row => mapArtifactRow(row, {
      job: (() => {
        const active = this.db.get("SELECT * FROM remux_jobs WHERE source_artifact_id=? AND state IN ('Pending','Running','Verifying','RetryPending','Interrupted') ORDER BY created_at DESC LIMIT 1", row.id);
        if (!active) return null;
        return { activeJobId: active.id, state: active.state, jobId: active.id };
      })(),
    }));
  }

  async relinkArtifact(id, candidatePath, { root } = {}) {
    await this.ready();
    const artifact = this.db.get('SELECT * FROM media_artifacts WHERE id=?', id);
    if (!artifact) throw safeError('ARTIFACT_NOT_FOUND', '文件不存在或未登记。', 404);
    if (!root || typeof candidatePath !== 'string' || !candidatePath.trim()) throw safeError('INVALID_RELINK_PATH', '请选择新的文件位置。', 400);
    const activeJob = this.db.get("SELECT id FROM remux_jobs WHERE source_artifact_id=? AND state IN ('Pending','Running','Verifying','RetryPending','Interrupted') LIMIT 1", id);
    if (activeJob) throw safeError('ARTIFACT_JOB_ACTIVE', '文件仍有运行中的封装任务，暂不能重新定位。', 409);
    if (artifact.live_room_id) {
      const activeSession = this.db.get("SELECT id FROM recording_sessions WHERE live_room_id=? AND state IN ('starting','recording','stopping') LIMIT 1", artifact.live_room_id);
      if (activeSession) throw safeError('ARTIFACT_ROOM_ACTIVE', '该直播间正在录制，暂不能重新定位文件。', 409);
    }
    let rootReal; let targetReal;
    try {
      [rootReal, targetReal] = await Promise.all([fs.realpath(root), fs.realpath(candidatePath)]);
    } catch {
      throw safeError('RELINK_CANDIDATE_MISSING', '选择的文件不存在或无法访问。', 404);
    }
    const relative = path.relative(rootReal, targetReal);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw safeError('RELINK_OUTSIDE_ROOT', '新位置必须在录制根目录内。', 403);
    }
    const stat = await fs.stat(targetReal);
    if (!stat.isFile() || stat.size <= 0) throw safeError('RELINK_NOT_FILE', '只能重新定位到非空普通文件。', 400);
    const format = path.extname(targetReal).slice(1).toLowerCase();
    if (artifact.format && format && artifact.format !== format) {
      throw safeError('RELINK_FORMAT_MISMATCH', '新文件扩展名与原文件不一致。', 409);
    }
    const pathKey = artifactPathKey(targetReal);
    const conflict = this.db.get('SELECT id FROM media_artifacts WHERE path_key=? AND id<>?', pathKey, id);
    if (conflict) throw safeError('RELINK_PATH_CONFLICT', '该文件已被另一条媒体记录占用。', 409);
    const checksum = crypto.createHash('sha256');
    await new Promise((resolve, reject) => {
      const stream = createReadStream(targetReal);
      stream.on('data', chunk => checksum.update(chunk));
      stream.on('error', reject);
      stream.on('end', resolve);
    });
    const sha256 = checksum.digest('hex');
    if (artifact.sha256 && artifact.sha256 !== sha256) {
      throw safeError('RELINK_HASH_MISMATCH', '新文件的 SHA-256 与已登记校验值不一致。', 409);
    }
    if (!artifact.sha256 && Number(artifact.size_bytes) > 0 && stat.size !== Number(artifact.size_bytes)) {
      throw safeError('RELINK_SIZE_MISMATCH', '新文件大小与已登记记录不一致。', 409);
    }
    const at = now();
    this.db.transaction(db => {
      db.prepare(`UPDATE media_artifacts SET canonical_path=?, path_key=?, file_name=?, size_bytes=?, mtime_utc=?, format=?,
                    media_format=CASE WHEN ? IN ('flv','mp4','mkv','ts','m4v') THEN ? ELSE media_format END,
                    sha256=?, integrity_state='verified', verified_at=?, checksum_error=NULL, missing_at=NULL, removal_reason=NULL,
                    updated_at=? WHERE id=?`)
        .run(targetReal, pathKey, path.basename(targetReal), stat.size, stat.mtime.toISOString(), format || artifact.format,
          format, format, sha256, at, at, id);
      db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, sha256, size_bytes, mtime_utc, details_json)
                  VALUES (?, ?, 'sha256', ?, ?, 'verified', ?, ?, ?, ?)`)
        .run(uuid(), id, targetReal, at, sha256, stat.size, stat.mtime.toISOString(), JSON.stringify({ operation: 'relink', previousPath: artifact.canonical_path }));
    });
    this.emit('artifact.updated', { artifactId: id, integrityState: 'verified', checksumVerified: true });
    return { artifact: this.getArtifact(id), sha256, previousPath: artifact.canonical_path };
  }

  async associateOrphanArtifact(id, historyId, { root } = {}) {
    await this.ready();
    const artifact = this.db.get('SELECT * FROM media_artifacts WHERE id=?', id);
    if (!artifact) throw safeError('ARTIFACT_NOT_FOUND', '文件不存在或未登记。', 404);
    if (artifact.role !== 'orphan') throw safeError('ARTIFACT_NOT_ORPHAN', '只有未关联的孤儿媒体文件可以手动关联到录制记录。', 409);
    if (!MEDIA_FORMATS.has(String(artifact.format || '').toLowerCase())) {
      throw safeError('ARTIFACT_NOT_MEDIA', '只有媒体文件可以关联到录制记录。', 409);
    }
    if (typeof historyId !== 'string' || !historyId.trim()) throw safeError('INVALID_HISTORY_ID', '请选择要关联的录制记录。', 400);
    const history = this.db.get(`SELECT h.*, r.platform_room_id, r.display_name
                                FROM recording_history h JOIN live_rooms r ON r.id=h.live_room_id WHERE h.id=?`, historyId);
    if (!history) throw safeError('RECORDING_NOT_FOUND', '录制记录不存在。', 404);
    if (history.status === 'recording') throw safeError('HISTORY_ACTIVE', '不能手动关联到仍在录制的会话，请等待会话结束。', 409);
    const activeJob = this.db.get("SELECT id FROM remux_jobs WHERE source_artifact_id=? AND state IN ('Pending','Running','Verifying','RetryPending','Interrupted') LIMIT 1", id);
    if (activeJob) throw safeError('ARTIFACT_JOB_ACTIVE', '文件仍有运行中的封装任务，暂不能修改关联。', 409);
    if (!root) throw safeError('INVALID_ROOT', '缺少录制根目录。', 400);
    try {
      const [rootReal, fileReal] = await Promise.all([fs.realpath(root), fs.realpath(artifact.canonical_path)]);
      if (!isInside(rootReal, fileReal)) throw safeError('ARTIFACT_UNSAFE_PATH', '文件不在录制根目录内。', 403);
      const stat = await fs.stat(fileReal);
      if (!stat.isFile() || stat.size <= 0) throw safeError('ARTIFACT_NOT_FILE', '只能关联非空普通媒体文件。', 409);
    } catch (error) {
      if (error?.code === 'ENOENT') throw safeError('ARTIFACT_FILE_MISSING', '文件已不在原位置，请先重新定位缺失文件。', 409);
      if (error?.statusCode) throw error;
      throw safeError('ARTIFACT_UNREADABLE', '无法读取待关联文件。', 409);
    }
    const at = now();
    this.db.transaction(db => {
      const updated = db.prepare(`UPDATE media_artifacts SET history_id=?, session_id=?, live_room_id=?, role='original_segment',
                                  source='manual', updated_at=? WHERE id=? AND role='orphan'`)
        .run(history.id, history.session_id || null, history.live_room_id, at, id);
      if (updated.changes !== 1) throw safeError('ARTIFACT_NOT_ORPHAN', '文件关联状态已变化，请刷新后重试。', 409);
    });
    this.refreshHistoryStats(history.id);
    this.emit('artifact.updated', { artifactId: id, historyId: history.id, role: 'original_segment' });
    this.emit('recording.updated', { historyId: history.id, roomId: history.live_room_id });
    return { artifact: this.getArtifact(id), history: this.getHistory(history.id) };
  }

  async exportDiagnostics(runtimeDir, { appVersion = '0.8.3' } = {}) {
    await this.ready();
    const at = now();
    const dir = path.join(runtimeDir, 'diagnostics');
    await fs.mkdir(dir, { recursive: true });
    const stamp = at.replace(/[:.]/g, '-');
    const destination = path.join(dir, `birecorder-diagnostics-${stamp}.json`);
    const artifactCounts = {};
    for (const row of this.db.all('SELECT integrity_state, COUNT(*) AS c FROM media_artifacts GROUP BY integrity_state')) artifactCounts[row.integrity_state] = Number(row.c) || 0;
    const jobCounts = {};
    for (const row of this.db.all('SELECT state, COUNT(*) AS c FROM remux_jobs GROUP BY state')) jobCounts[row.state] = Number(row.c) || 0;
    const settingValues = this.getSettings();
    delete settingValues.storagePath;
    delete settingValues.settingsUpdatedAt;
    const report = {
      schemaVersion: 1,
      generatedAt: at,
      appVersion,
      platform: process.platform,
      nodeVersion: process.version,
      database: {
        schemaVersion: Number(this.db.get('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')?.version) || 0,
        rooms: Number(this.db.get('SELECT COUNT(*) AS c FROM live_rooms')?.c) || 0,
        histories: this.historyCounts(),
        artifacts: artifactCounts,
        remuxJobs: jobCounts,
      },
      settings: settingValues,
      recentNotifications: this.listNotifications({ limit: 20 }).notifications.map(item => ({
        id: item.id, severity: item.severity, kind: item.kind, title: redactText(item.title || ''), createdAt: item.createdAt, readAt: item.readAt,
      })),
      recentJobs: this.listJobs({ limit: 20 }).map(job => ({
        id: job.id, type: job.type, state: job.state, attempts: job.attempt.count, errorCode: job.error?.code || null,
        errorMessage: job.error?.message ? redactText(job.error.message) : null, createdAt: job.createdAt, updatedAt: job.updatedAt,
      })),
      scope: '仅包含结构化状态与脱敏消息；不包含 Cookie、令牌、完整日志或录制文件内容。',
    };
    await fs.writeFile(destination, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    const stat = await fs.stat(destination);
    return { path: destination, fileName: path.basename(destination), sizeBytes: stat.size, generatedAt: at, scope: report.scope };
  }

  registerOutputArtifact({ job, finalPath, sha256, sizeBytes, mtimeUtc, format, role = 'remux_output', source = 'remux', manifestPath }) {
    const at = now();
    const pathKey = artifactPathKey(finalPath);
    const mediaFormat = path.extname(finalPath).slice(1).toLowerCase();
    return this.db.transaction(db => {
      let existing = db.prepare('SELECT * FROM media_artifacts WHERE path_key=?').get(pathKey);
      let artifactId;
      if (existing) {
        artifactId = existing.id;
        db.prepare(`UPDATE media_artifacts SET history_id=COALESCE(history_id, ?), session_id=COALESCE(session_id, ?),
                      live_room_id=COALESCE(live_room_id, ?), role=?, size_bytes=?, mtime_utc=?, format=?, media_format=?,
                      sha256=?, integrity_state='verified', verified_at=?, checksum_error=NULL, missing_at=NULL,
                      removal_reason=NULL, source=?, updated_at=? WHERE id=?`)
          .run(job.history_id || null, null, null, role, sizeBytes, mtimeUtc, mediaFormat, mediaFormat,
            sha256, at, source, at, artifactId);
      } else {
        artifactId = uuid();
        const sourceArtifact = db.prepare('SELECT * FROM media_artifacts WHERE id=?').get(job.source_artifact_id);
        db.prepare(`INSERT INTO media_artifacts(id, history_id, session_id, live_room_id, role, canonical_path, path_key,
                      file_name, size_bytes, mtime_utc, format, media_format, sha256, integrity_state, verified_at, source,
                      created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?)`)
          .run(artifactId, job.history_id || null, sourceArtifact?.session_id || null, sourceArtifact?.live_room_id || null,
            role, path.resolve(finalPath), pathKey, path.basename(finalPath), sizeBytes, mtimeUtc,
            mediaFormat, mediaFormat, sha256, at, source, at, at);
      }
      db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, sha256,
                    size_bytes, mtime_utc, details_json) VALUES (?, ?, 'remux_manifest', ?, ?, 'verified', ?, ?, ?, ?)`)
        .run(uuid(), artifactId, path.resolve(finalPath), at, sha256, sizeBytes, mtimeUtc, JSON.stringify({ jobId: job.id, manifestPath: manifestPath || null }));
      return db.prepare('SELECT * FROM media_artifacts WHERE id=?').get(artifactId);
    });
  }

  markArtifactError(artifactId, { errorCode = 'ERROR', errorMessage = '' } = {}) {
    const at = now();
    this.db.transaction(db => {
      db.prepare("UPDATE media_artifacts SET integrity_state='error', checksum_error=?, updated_at=? WHERE id=?")
        .run(errorCode, at, artifactId);
      const artifact = db.prepare('SELECT canonical_path FROM media_artifacts WHERE id=?').get(artifactId);
      if (artifact) {
        db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, error_code, error_message)
                    VALUES (?, ?, 'sha256', ?, ?, 'error', ?, ?)`)
          .run(uuid(), artifactId, artifact.canonical_path, at, errorCode, errorMessage);
      }
    });
  }

  completeRemuxJob(job, { finalPath, sha256, sizeBytes, mtimeUtc, manifestPath, role = 'remux_output', source = 'remux' }) {
    const at = now();
    const pathKey = artifactPathKey(finalPath);
    const mediaFormat = path.extname(finalPath).slice(1).toLowerCase();
    const result = this.db.transaction(db => {
      const jobRow = db.prepare('SELECT * FROM remux_jobs WHERE id=?').get(job.id);
      if (!jobRow) throw safeError('JOB_NOT_FOUND', '封装任务不存在。', 404);
      let existing = db.prepare('SELECT * FROM media_artifacts WHERE path_key=?').get(pathKey);
      let artifactId;
      if (existing) {
        artifactId = existing.id;
        db.prepare(`UPDATE media_artifacts SET history_id=COALESCE(history_id, ?), role=?, size_bytes=?, mtime_utc=?, format=?,
                      media_format=?, sha256=?, integrity_state='verified', verified_at=?, checksum_error=NULL, missing_at=NULL,
                      removal_reason=NULL, source=?, updated_at=? WHERE id=?`)
          .run(jobRow.history_id || null, role, sizeBytes, mtimeUtc, mediaFormat, mediaFormat,
            sha256, at, source, at, artifactId);
      } else {
        artifactId = uuid();
        const sourceArtifact = db.prepare('SELECT * FROM media_artifacts WHERE id=?').get(jobRow.source_artifact_id);
        db.prepare(`INSERT INTO media_artifacts(id, history_id, session_id, live_room_id, role, canonical_path, path_key,
                      file_name, size_bytes, mtime_utc, format, media_format, sha256, integrity_state, verified_at, source,
                      created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?)`)
          .run(artifactId, jobRow.history_id || null, sourceArtifact?.session_id || null, sourceArtifact?.live_room_id || null,
            role, path.resolve(finalPath), pathKey, path.basename(finalPath), sizeBytes, mtimeUtc,
            mediaFormat, mediaFormat, sha256, at, source, at, at);
      }
      db.prepare(`INSERT INTO integrity_checks(id, artifact_id, check_type, object_path, checked_at, result, sha256,
                    size_bytes, mtime_utc, details_json) VALUES (?, ?, 'remux_manifest', ?, ?, 'verified', ?, ?, ?, ?)`)
        .run(uuid(), artifactId, path.resolve(finalPath), at, sha256, sizeBytes, mtimeUtc,
          JSON.stringify({ jobId: job.id, manifestPath: manifestPath || null }));
      const updated = db.prepare(`UPDATE remux_jobs SET state='Completed', output_artifact_id=?,
          error_code=NULL, error_message=NULL, verified_at=?, finished_at=?, updated_at=?, version=version+1
          WHERE id=? AND state IN ('Running','Verifying','Interrupted')`).run(artifactId, at, at, at, job.id);
      if (updated.changes !== 1) throw safeError('INVALID_JOB_STATE', '任务状态已变化，无法完成。', 409);
      const message = `录制文件已无损封装为 ${mediaFormat.toUpperCase()}，原始文件保持不变。`;
      db.prepare(`INSERT OR IGNORE INTO notifications(id, dedupe_key, kind, severity, title, message, payload_json, created_at)
                  VALUES (?, ?, 'remux_completed', 'success', '自动封装完成', ?, ?, ?)`)
        .run(uuid(), `remux_completed:${job.id}`, message,
          JSON.stringify({ jobId: job.id, historyId: jobRow.history_id || null, artifactId, container: mediaFormat }), at);
      return {
        artifact: db.prepare('SELECT * FROM media_artifacts WHERE id=?').get(artifactId),
        job: db.prepare('SELECT * FROM remux_jobs WHERE id=?').get(job.id),
        notification: db.prepare('SELECT * FROM notifications WHERE dedupe_key=?').get(`remux_completed:${job.id}`),
      };
    });
    this.emit('remux.updated', { jobId: job.id, state: 'Completed', outputArtifactId: result.artifact.id });
    this.emit('artifact.updated', { artifactId: result.artifact.id, integrityState: 'verified', checksumVerified: true });
    if (result.notification) this.emit('notification.created', { notificationId: result.notification.id, kind: 'remux_completed', severity: 'success' });
    return { artifact: mapArtifactRow(result.artifact), job: mapJobRow(result.job) };
  }

  // ---------- History ----------
  historyQuery({ status, roomId, query, sort = 'newest', limit = 500 } = {}) {
    const clauses = [];
    const params = [];
    if (status && status !== 'all') {
      if (!['recording', 'completed', 'interrupted', 'failed'].includes(status)) {
        throw safeError('INVALID_HISTORY_STATUS', '录制历史状态必须是 recording、completed、interrupted 或 failed。', 400);
      }
      clauses.push('h.status=?'); params.push(status);
    }
    if (roomId) { clauses.push('h.live_room_id=?'); params.push(roomId); }
    if (query) {
      clauses.push('(lower(COALESCE(h.anchor_snapshot, r.display_name, \'\')) LIKE ? OR lower(COALESCE(h.room_title_snapshot, \'\')) LIKE ?)');
      const q = `%${String(query).toLowerCase()}%`; params.push(q, q);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    let order = 'h.started_at DESC';
    if (sort === 'largest') order = 'h.total_size_bytes DESC';
    if (sort === 'longest') order = 'COALESCE(h.duration_ms,0) DESC';
    const rows = this.db.all(`SELECT h.*, r.platform_room_id, r.display_name
                              FROM recording_history h JOIN live_rooms r ON r.id=h.live_room_id
                              ${where} ORDER BY ${order} LIMIT ?`, ...params, Math.min(2000, Math.max(1, Number(limit) || 500)));
    return rows.map(mapHistoryRow);
  }

  historyCounts() {
    const counts = { all: 0, recording: 0, completed: 0, interrupted: 0, failed: 0 };
    const rows = this.db.all('SELECT status, COUNT(*) AS count FROM recording_history GROUP BY status');
    for (const row of rows) {
      counts[row.status] = Number(row.count) || 0;
      counts.all += Number(row.count) || 0;
    }
    return counts;
  }

  getHistory(id) {
    const row = this.db.get(`SELECT h.*, r.platform_room_id, r.display_name
                             FROM recording_history h JOIN live_rooms r ON r.id=h.live_room_id WHERE h.id=?`, id);
    return row ? mapHistoryRow(row) : null;
  }

  // ---------- Jobs ----------
  listJobs({ state, type, roomId, historyId, sourceArtifactId, limit = 500 } = {}) {
    const clauses = [];
    const params = [];
    if (state) {
      if (!['Pending', 'Running', 'Verifying', 'Completed', 'Failed', 'RetryPending', 'Interrupted', 'Cancelled'].includes(state)) {
        throw safeError('INVALID_JOB_STATE', '封装任务状态无效。', 400);
      }
      clauses.push('j.state=?'); params.push(state);
    }
    if (type) { clauses.push('j.job_type=?'); params.push(type); }
    if (roomId) { clauses.push('a.live_room_id=?'); params.push(roomId); }
    if (historyId) { clauses.push('j.history_id=?'); params.push(historyId); }
    if (sourceArtifactId) { clauses.push('j.source_artifact_id=?'); params.push(sourceArtifactId); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.all(`SELECT j.* FROM remux_jobs j JOIN media_artifacts a ON a.id=j.source_artifact_id
                              ${where} ORDER BY j.created_at DESC LIMIT ?`, ...params, Math.min(1000, Math.max(1, Number(limit) || 500)));
    return rows.map(mapJobRow);
  }

  getJob(id) {
    return mapJobRow(this.db.get('SELECT * FROM remux_jobs WHERE id=?', id));
  }

  jobCounts() {
    const counts = { Pending: 0, Running: 0, Verifying: 0, Completed: 0, Failed: 0, RetryPending: 0, Interrupted: 0, Cancelled: 0 };
    for (const row of this.db.all('SELECT state, COUNT(*) AS count FROM remux_jobs GROUP BY state')) {
      counts[row.state] = Number(row.count) || 0;
    }
    return counts;
  }

  // ---------- Notifications ----------
  notify({ dedupeKey = null, kind, severity, title, message, payload = null, expiresAt = null }) {
    const cleanMessage = redactText(message).slice(0, 1000);
    try {
      this.db.run(`INSERT OR IGNORE INTO notifications(id, dedupe_key, kind, severity, title, message, payload_json, created_at, expires_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        uuid(), dedupeKey, kind, severity, String(title).slice(0, 120), cleanMessage,
        payload ? JSON.stringify(payload) : null, now(), expiresAt);
      const row = dedupeKey
        ? this.db.get('SELECT * FROM notifications WHERE dedupe_key=?', dedupeKey)
        : this.db.get('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 1');
      if (row) this.emit('notification.created', { notificationId: row.id, kind, severity });
      return mapNotificationRow(row);
    } catch (error) {
      this.logger.log?.('notification-failed', { code: error?.code || 'NOTIFY_ERROR' });
      return null;
    }
  }

  listNotifications({ unread = false, limit = 200 } = {}) {
    const clauses = unread ? ['read_at IS NULL'] : [];
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.all(`SELECT * FROM notifications ${where} ORDER BY created_at DESC LIMIT ?`, Math.min(1000, Math.max(1, Number(limit) || 200)));
    return { notifications: rows.map(mapNotificationRow), unreadCount: this.unreadNotificationCount() };
  }

  unreadNotificationCount() {
    return Number(this.db.get('SELECT COUNT(*) AS count FROM notifications WHERE read_at IS NULL')?.count) || 0;
  }

  markNotificationRead(id) {
    const at = now();
    this.db.run('UPDATE notifications SET read_at=COALESCE(read_at, ?) WHERE id=?', at, id);
    const row = this.db.get('SELECT * FROM notifications WHERE id=?', id);
    if (!row) throw safeError('NOTIFICATION_NOT_FOUND', '通知不存在。', 404);
    this.emit('notification.updated', { notificationId: id, readAt: row.read_at });
    return mapNotificationRow(row);
  }

  markAllNotificationsRead() {
    const result = this.db.run('UPDATE notifications SET read_at=? WHERE read_at IS NULL', now());
    this.emit('notifications.read-all', {});
    return Number(result.changes) || 0;
  }

  deleteNotification(id) {
    const result = this.db.run('DELETE FROM notifications WHERE id=?', id);
    if (!result.changes) throw safeError('NOTIFICATION_NOT_FOUND', '通知不存在。', 404);
    this.emit('notification.deleted', { notificationId: id });
  }

  clearNotifications({ onlyRead = true } = {}) {
    const result = onlyRead
      ? this.db.run('DELETE FROM notifications WHERE read_at IS NOT NULL')
      : this.db.run('DELETE FROM notifications WHERE read_at IS NOT NULL');
    this.emit('notifications.cleared', {});
    return Number(result.changes) || 0;
  }
}

function mapRoomRow(row) {
  return {
    id: row.id,
    platformRoomId: Number(row.platform_room_id),
    displayName: row.display_name,
    title: row.title || '',
    autoRecord: row.auto_record === 1,
    monitorEnabled: row.monitor_enabled === 1,
    defaultQuality: row.default_quality || '原画',
    coreSyncState: row.core_sync_state,
    coreSyncedAt: row.core_synced_at || null,
    removedAt: row.removed_at || null,
    activeSessionId: row.active_session_id || null,
    activeStartedAt: row.active_started_at || null,
    activeSessionState: row.active_state || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function hashFile(filePath) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
}