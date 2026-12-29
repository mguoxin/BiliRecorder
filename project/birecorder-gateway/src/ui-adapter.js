import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { randomSecret, redactJsonText, redactText } from './security.js';
import { FileIndex } from './file-index.js';
import { RoomImageService } from './room-images.js';
import { ProductService } from './product-service.js';
import { isValidRecordingCommand, normalizeHistoryStatus, RECORDING_COMMANDS } from './status.js';

const MAX_BACKEND_RESPONSE = 8 * 1024 * 1024;
const DEFAULT_SETTINGS = {
  theme: 'dark',
  autoRecord: false,
  closeToTray: true,
  minimizeToTray: true,
  defaultQuality: '原画',
  segmentMinutes: 60,
  autoReconnect: true,
  maxRetries: 4,
  retryDelaySeconds: 3,
  storagePath: '',
  retainOriginals: true,
  confirmDestructive: true,
  logLevel: 'info',
  autoRemux: true,
  remuxConcurrency: 1,
  remuxStabilityMs: 5000,
  remuxMaxAttempts: 3,
  remuxRetryBaseDelayMs: 2000,
  notificationsEnabled: true,
};
const PALETTE = ['#7C3AED', '#0E7490', '#B45309', '#15803D', '#E11D48', '#1D4ED8'];
const QUALITY_TO_QN = {
  '原画': 'avc10000,hevc10000',
  '超清': 'avc250,hevc250',
  '高清': 'avc150,hevc150',
  '流畅': 'avc80,hevc80',
};
const QN_TO_QUALITY = [
  ['10000', '原画'], ['250', '超清'], ['150', '高清'], ['80', '流畅'],
];
const MEDIA_FORMATS = new Set(['flv', 'mp4', 'mkv', 'ts', 'm4v']);

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) &&
    !relative.startsWith('../') && !path.isAbsolute(relative));
}

function qualityFromConfig(config, fallback) {
  const raw = String(optionalValue(config, 'optionalRecordingQuality', '') || '');
  const match = QN_TO_QUALITY.find(([qn]) => raw.includes(qn));
  return match?.[1] || fallback;
}

function optional(config, key, fallback) {
  const value = config?.[key];
  return value?.hasValue ? value.value : fallback;
}

function optionalValue(config, key, fallback) {
  const value = config?.[key];
  return value?.hasValue ? value.value : fallback;
}

function safeLogText(value) {
  return redactText(value);
}

function mapRoom(room, defaultQuality, workDir) {
  const roomId = Number(room.shortId || room.roomId || 0);
  const id = String(room.objectId || roomId);
  const anchor = String(room.name || `房间 ${roomId}`);
  const title = String(room.title || '等待直播间信息');
  const stats = room.recordingStats || {};
  const io = room.ioStats || {};
  const recording = room.recording === true;
  return {
    id,
    roomId,
    title,
    anchor,
    avatarText: anchor.slice(0, 1) || '播',
    avatarColor: PALETTE[Math.abs([...id].reduce((sum, char) => sum + char.charCodeAt(0), 0)) % PALETTE.length],
    liveStatus: room.streaming === true ? 'live' : 'offline',
    monitoring: true,
    recording,
    autoRecord: room.autoRecord === true,
    viewers: 0,
    durationSeconds: Math.max(0, Math.round(Number(stats.sessionDuration || 0) / 1000)),
    bitrateKbps: recording ? Math.max(0, Math.round(Number(io.networkMbps || 0) * 1000)) : 0,
    droppedFrames: 0,
    fps: 0,
    lastCheckedAt: io.startTime || '',
    quality: defaultQuality,
    savePath: workDir,
  };
}

function mapLogs(payload, query) {
  const logs = Array.isArray(payload?.logs) ? payload.logs : [];
  const keyword = String(query?.keyword || '').trim().toLocaleLowerCase();
  const level = query?.level && query.level !== 'all' ? query.level : null;
  const source = query?.source && query.source !== 'all' ? query.source : null;
  const cursor = Number(payload?.cursor || 0);
  return logs.map((raw, index) => {
    let value = raw;
    try { value = JSON.parse(redactJsonText(String(raw))); } catch { value = { message: safeLogText(raw) }; }
    const message = safeLogText(typeof value === 'string' ? value : value.message ?? value.msg ?? value['@message'] ?? JSON.stringify(value));
    const rawLevel = String(value.level ?? value.logLevel ?? value['@level'] ?? 'info').toLowerCase();
    const mappedLevel = ['debug', 'info', 'success', 'warning', 'error'].includes(rawLevel) ? rawLevel : 'info';
    const category = String(value.category ?? value.source ?? value['@source'] ?? 'core').toLowerCase();
    const mappedSource = ['core', 'gateway', 'recorder', 'ui'].includes(category) ? category : 'core';
    return {
      id: String(cursor - logs.length + index + 1),
      timestamp: String(value.timestamp ?? value.time ?? value['@timestamp'] ?? new Date(0).toISOString()),
      level: mappedLevel,
      source: mappedSource,
      message,
    };
  }).filter((entry) =>
    (!level || entry.level === level) &&
    (!source || entry.source === source) &&
    (!keyword || entry.message.toLocaleLowerCase().includes(keyword)))
    .slice(0, Math.min(500, Math.max(1, Number(query?.limit) || 500)));
}

function errorResponse(error) {
  const status = Number(error?.statusCode) || 500;
  return {
    status,
    value: {
      error: {
        code: error?.code || (status === 400 ? 'BAD_REQUEST' : status === 404 ? 'NOT_FOUND' : status === 409 ? 'CONFLICT' : 'INTERNAL_ERROR'),
        message: status >= 500 ? '请求处理失败，请查看诊断日志。' : redactText(error?.message || '请求失败。'),
        ...(error?.details ? { details: error.details } : {}),
      },
    },
  };
}

function v1Ok(data, meta) {
  return { status: 200, value: { data, ...(meta ? { meta } : {}) } };
}

function v1Status(status, data, meta) {
  return { status, value: { data, ...(meta ? { meta } : {}) } };
}

function legacyFileStatus(artifact, historyStatus) {
  const missing = artifact.integrity.state === 'error' && ['FILE_MISSING', 'ARTIFACT_MISSING'].includes(artifact.integrity.errorCode);
  if (missing) return 'missing';
  if (historyStatus === 'recording') return 'recording';
  if (Number(artifact.sizeBytes) === 0) return 'incomplete';
  return 'complete';
}

function legacyFileFromArtifact(artifact, { historyStatus = null, roomTitle = '' } = {}) {
  return {
    id: artifact.id,
    recordingId: artifact.historyId || '',
    name: artifact.name,
    path: artifact.path,
    sizeBytes: artifact.sizeBytes,
    modifiedAt: artifact.modifiedAt,
    status: legacyFileStatus(artifact, historyStatus),
    format: artifact.format || null,
    roomTitle,
    role: artifact.role,
    checksumVerified: artifact.checksumVerified === true,
    integrity: artifact.integrity,
    activeJob: artifact.job,
    source: artifact.source,
  };
}

function legacyRecordingFromHistory(history, artifacts) {
  const segments = artifacts.filter(item => item.historyId === history.id && item.role === 'original_segment')
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const primary = segments[0];
  return {
    id: history.id,
    roomId: history.platformRoomId || 0,
    roomTitle: history.roomTitle || '',
    anchor: history.anchor || '',
    startedAt: history.startedAt,
    endedAt: history.endedAt || undefined,
    durationSeconds: Math.max(0, Math.round((Number(history.durationMs) || 0) / 1000)),
    durationKnown: Boolean(history.startedAt && history.endedAt),
    sizeBytes: Number(history.sizeBytes) || 0,
    status: history.status,
    format: primary?.format || 'flv',
    segmentNumber: Math.max(1, Number(history.segmentCount) || 1),
    fileName: primary?.name || '',
    path: primary?.path || '',
    favorite: false,
    legacyInferred: false,
    historyStatus: history.status,
    segmentCount: history.segmentCount,
    artifactIds: segments.map(item => item.id),
    failure: history.failure,
    source: 'product-database',
  };
}

export class UiAdapter {
  constructor({
    backend, runtimeDir, fileOps, appVersion = '0.8.3', maxResponseBytes = MAX_BACKEND_RESPONSE,
    mediaCliPath, ffmpegPath, repairMedia, productService, logger, pollingIntervalMs = 4000,
    fileScanIntervalMs = 10_000, roomImageOptions,
  }) {
    this.backend = backend;
    this.runtimeDir = path.resolve(runtimeDir);
    this.appVersion = appVersion;
    this.fileOps = fileOps;
    this.mediaCliPath = mediaCliPath;
    this.ffmpegPath = ffmpegPath;
    this.repairMedia = repairMedia;
    this.logger = logger || { log: () => {} };
    this.workDir = path.join(this.runtimeDir, 'recordings');
    this.settingsPath = path.join(this.runtimeDir, 'ui-settings.json');
    this.roomsPath = path.join(this.runtimeDir, 'rooms.json');
    this.fileIndex = new FileIndex(this.workDir);
    this.maxResponseBytes = maxResponseBytes;
    this.preferences = { ...DEFAULT_SETTINGS };
    this.pollingIntervalMs = pollingIntervalMs;
    this.fileScanIntervalMs = Math.max(pollingIntervalMs, Number(fileScanIntervalMs) || 0);
    this.lastFileScan = null;
    this.lastFileScanAt = 0;
    this.lastFileScanKey = null;
    this.pollTimer = null;
    this.refreshInFlight = null;
    this.startedAt = new Date().toISOString();
    this.liveProjection = new Map();
    this.imageFingerprints = new Map();
    this.lastRoomsFingerprint = '';
    this.productReady = false;
    this.images = new RoomImageService({
      runtimeDir: this.runtimeDir,
      logger: this.logger,
      ...(roomImageOptions || {}),
    });
    this.product = productService || new ProductService({
      runtimeDir: this.runtimeDir,
      workDir: this.workDir,
      appVersion: this.appVersion,
      mediaCliPath: this.mediaCliPath,
      ffmpegPath: this.ffmpegPath,
      logger: this.logger,
      legacySettings: this.preferences,
      coreRequest: (pathname, options) => this.request(pathname, options),
      fileClosedCheck: typeof this.fileOps?.checkClosed === 'function'
        ? async sourcePath => {
            const result = await this.fileOps.checkClosed({ path: sourcePath, root: this.workDir });
            return result.closed === true;
          }
        : null,
    });
  }

  async ensureProduct() {
    if (this.productReady) return;
    await this.product.ready();
    this.productReady = true;
    this.preferences = { ...DEFAULT_SETTINGS, ...this.product.getSettings() };
  }

  async initialize() {
    await fs.mkdir(this.workDir, { recursive: true });
    await this.fileIndex.initialize();
    try {
      const value = JSON.parse(await fs.readFile(this.settingsPath, 'utf8'));
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const key of Object.keys(DEFAULT_SETTINGS)) {
          if (key === 'storagePath' || key === 'retainOriginals' || key === 'confirmDestructive') continue;
          if (typeof value[key] === typeof DEFAULT_SETTINGS[key]) this.preferences[key] = value[key];
        }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    await this.ensureProduct();
    await this.images.initialize().catch((error) => {
      this.logger.log?.('room-image-cache-init-failed', { code: error?.code || 'INIT_FAILED' });
    });
    await this.restoreRooms();
    if (Number.isFinite(Number(this.backend?.port)) && Number(this.backend?.port) > 0) this.startPolling();
  }

  async close() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    await this.images.close().catch(() => {});
    await this.product.close().catch(() => {});
  }

  withImages(room) {
    const summary = this.images.summary(room.roomId, room.liveStatus);
    return { ...room, ...summary };
  }

  startPolling() {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      this.refreshCore().catch(error => this.logger.log?.('product-sync-failed', { code: error?.code || 'SYNC_ERROR' }));
    }, this.pollingIntervalMs);
    this.pollTimer.unref?.();
  }

  async refreshCore() {
    if (this.refreshInFlight) return this.refreshInFlight;
    if (!Number.isFinite(Number(this.backend?.port))) return null;
    this.refreshInFlight = (async () => {
      const rooms = await this.requireOk('/api/room');
      const settings = this.settings();
      const result = await this.syncCoreWithPipeline(rooms, settings);
      this.emitRoomsIfChanged(result.mappedRooms);
      return result;
    })();
    try { return await this.refreshInFlight; } finally { this.refreshInFlight = null; }
  }

  emitRoomsIfChanged(mappedRooms) {
    const fingerprint = mappedRooms.map(room => `${room.roomId}:${room.liveStatus}:${room.recording}:${room.autoRecord}:${room.title}`).join('|');
    if (fingerprint === this.lastRoomsFingerprint) return;
    this.lastRoomsFingerprint = fingerprint;
    this.product?.emit('rooms.updated', { count: mappedRooms.length });
  }

  trackImageRefresh(roomId, task) {
    if (!task || typeof task.then !== 'function') return;
    task.then((summary) => {
      if (!summary) return;
      const fingerprint = [summary.coverStatus, summary.coverVersion, summary.coverSource, summary.avatarStatus, summary.avatarVersion].join('|');
      if (this.imageFingerprints.get(roomId) === fingerprint) return;
      this.imageFingerprints.set(roomId, fingerprint);
      this.product?.emit('rooms.updated', { count: this.liveProjection.size, reason: 'room-images' });
    }).catch(() => {});
  }

  async syncCoreWithPipeline(rawRooms, settings) {
    await this.ensureProduct();
    const rawList = Array.isArray(rawRooms) ? rawRooms : [];
    const mappedRooms = rawList.map(room => mapRoom(room, settings.defaultQuality, this.workDir));
    const activeIds = mappedRooms.filter(room => room.recording).map(room => room.roomId);
    const dbRooms = [];
    for (const room of mappedRooms) {
      const previous = this.liveProjection.get(room.roomId);
      const becameLive = room.liveStatus === 'live' && previous?.liveStatus !== 'live';
      this.liveProjection.set(room.roomId, room);
      this.trackImageRefresh(room.roomId, this.images.schedule(room.roomId, {
        liveStatus: room.liveStatus,
        force: !previous || becameLive,
      }));
      const dbRoom = this.product.upsertRoomFromCore({
        platformRoomId: room.roomId, displayName: room.anchor, title: room.title,
        autoRecord: room.autoRecord, quality: settings.defaultQuality,
      });
      dbRooms.push(dbRoom);
    }
    this.product.markRoomsMissingFromCore(mappedRooms.map(room => room.roomId));
    for (const room of mappedRooms) {
      if (!room.recording) continue;
      const dbRoom = this.product.getRoomByPlatformId(room.roomId);
      if (!dbRoom) continue;
      const started = this.product.startObservedSession(dbRoom, { startedAtSource: 'observed' });
      if (started.created) {
        this.product.notify({
          dedupeKey: `recording_started:${started.session.id}`,
          kind: 'recording_started', severity: 'info', title: '开始录制',
          message: `${room.anchor} 的直播已开始录制。`,
          payload: { roomId: dbRoom.id, platformRoomId: room.roomId, historyId: started.historyId },
        });
        this.product.emit('recording.updated', {
          historyId: started.historyId, sessionId: started.session.id, roomId: dbRoom.id, status: 'recording',
        });
      }
    }
    const activeKey = activeIds.slice().sort((a, b) => a - b).join(',');
    const shouldScan = !this.lastFileScan || this.lastFileScanKey !== activeKey ||
      Date.now() - this.lastFileScanAt >= this.fileScanIntervalMs;
    let scan;
    if (shouldScan) {
      const freshScan = await this.fileIndex.scan({ activeRoomIds: activeIds });
      await this.product.reconcileArtifacts(freshScan, { activeRoomIds: activeIds, truncated: freshScan.truncated });
      this.lastFileScan = freshScan;
      this.lastFileScanAt = Date.now();
      this.lastFileScanKey = activeKey;
      scan = freshScan;
    } else {
      scan = this.lastFileScan;
    }
    const activeSessions = this.product.db.all(`SELECT s.*, r.platform_room_id FROM recording_sessions s
      JOIN live_rooms r ON r.id=s.live_room_id WHERE s.state IN ('starting','recording','stopping')`);
    for (const session of activeSessions) {
      const mapped = mappedRooms.find(room => room.roomId === Number(session.platform_room_id));
      if (!mapped) {
        this.product.finalizeSession(session.live_room_id, {
          status: 'interrupted', stopReason: 'core_lost', failureCode: 'CORE_ROOM_MISSING',
          failureMessage: '录制核心中已找不到该直播间，录制会话标记为中断。',
        });
      } else if (!mapped.recording) {
        const manual = this.product.manualStopRooms.delete(session.live_room_id);
        this.product.finalizeSession(session.live_room_id, {
          status: 'completed', stopReason: manual ? 'manual_stop' : 'core_stop',
        });
      }
    }
    return { mappedRooms, scan };
  }

  async restoreRooms() {
    let saved;
    try {
      saved = JSON.parse(await fs.readFile(this.roomsPath, 'utf8'));
    } catch (error) {
      if (error?.code === 'ENOENT') return { restored: 0 };
      if (error instanceof SyntaxError) {
        const quarantined = `${this.roomsPath}.corrupt-${Date.now()}`;
        await fs.rename(this.roomsPath, quarantined).catch(() => {});
        return { restored: 0, quarantined: true };
      }
      throw error;
    }
    if (!Array.isArray(saved)) {
      const quarantined = `${this.roomsPath}.corrupt-${Date.now()}`;
      await fs.rename(this.roomsPath, quarantined).catch(() => {});
      return { restored: 0, quarantined: true };
    }
    const existing = await this.requireOk('/api/room');
    const known = new Set((Array.isArray(existing) ? existing : []).map(room => Number(room.shortId || room.roomId)));
    let restored = 0;
    let skipped = 0;
    for (const item of saved) {
      const roomId = Number(item?.roomId);
      if (!Number.isSafeInteger(roomId) || roomId <= 0 || known.has(roomId)) { skipped += 1; continue; }
      const created = await this.requireOk('/api/room', {
        method: 'POST', body: { roomId, autoRecord: item.autoRecord === true },
      });
      if (this.productReady) {
        this.product.upsertRoomFromCore({
          platformRoomId: roomId, displayName: String(created?.name || `房间 ${roomId}`),
          title: String(created?.title || ''), autoRecord: created?.autoRecord === true,
          quality: this.settings().defaultQuality,
        });
      }
      known.add(roomId);
      restored += 1;
    }
    return { restored, skipped };
  }

  // Legacy JSON is kept as a rollback-friendly mirror; the product database is authoritative.
  async persistRooms() {
    const rooms = await this.requireOk('/api/room');
    const value = (Array.isArray(rooms) ? rooms : []).map(room => ({
      roomId: Number(room.shortId || room.roomId),
      autoRecord: room.autoRecord === true,
    })).filter(room => Number.isSafeInteger(room.roomId) && room.roomId > 0);
    const temp = path.join(this.runtimeDir, `rooms.${randomSecret(8)}.tmp`);
    try {
      await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
      await fs.rename(temp, this.roomsPath);
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
    return value;
  }

  settings() {
    if (this.productReady) {
      const productSettings = this.product.getSettings();
      return { ...DEFAULT_SETTINGS, ...this.preferences, ...productSettings, storagePath: this.workDir, retainOriginals: true };
    }
    return {
      ...DEFAULT_SETTINGS,
      ...this.preferences,
      storagePath: this.workDir,
      retainOriginals: true,
      confirmDestructive: true,
    };
  }

  async request(pathname, { method = 'GET', body } = {}) {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    return new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1', port: this.backend.port, path: pathname, method,
        headers: {
          host: `127.0.0.1:${this.backend.port}`,
          origin: `http://127.0.0.1:${this.backend.port}`,
          accept: 'application/json',
          ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}),
        },
      }, (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > this.maxResponseBytes) {
            req.destroy(new Error('UI adapter backend response too large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let value = null;
          try { value = text ? JSON.parse(text) : null; } catch { value = { message: '后端返回了非 JSON 内容。' }; }
          resolve({ status: res.statusCode || 502, value });
        });
      });
      req.setTimeout(15_000, () => req.destroy(new Error('UI adapter backend timeout')));
      req.once('error', reject);
      req.end(payload);
    });
  }

  async requireOk(pathname, options) {
    const response = await this.request(pathname, options);
    if (response.status < 200 || response.status >= 300) {
      throw Object.assign(new Error(response.value?.message || `后端请求失败（HTTP ${response.status}）`), {
        statusCode: response.status, code: 'CORE_REQUEST_FAILED',
      });
    }
    return response.value;
  }

  async scanFiles() {
    const rooms = await this.requireOk('/api/room');
    const activeRoomIds = (Array.isArray(rooms) ? rooms : [])
      .filter(room => room.recording === true)
      .map(room => Number(room.shortId || room.roomId));
    return this.fileIndex.scan({ activeRoomIds });
  }

  buildProductProjection() {
    const settings = this.settings();
    const rooms = this.product.getRooms();
    const histories = this.product.historyQuery({ limit: 2000 });
    const artifacts = this.product.listArtifacts({ limit: 2000 });
    const jobs = this.product.listJobs({ limit: 500 });
    const notifications = this.product.listNotifications({ limit: 200 }).notifications;
    const historyById = new Map(histories.map(item => [item.id, item]));
    const roomTitleById = new Map(rooms.map(room => [room.id, room.title || room.displayName]));
    const files = artifacts.map(artifact => legacyFileFromArtifact(artifact, {
      historyStatus: historyById.get(artifact.historyId)?.status || null,
      roomTitle: roomTitleById.get(artifact.roomId) || (artifact.role === 'orphan' || artifact.role === 'sidecar' ? path.basename(path.dirname(artifact.path)) : ''),
    }));
    const recordings = histories.map(history => legacyRecordingFromHistory(history, artifacts));
    return { settings, rooms, histories, artifacts, jobs, notifications, files, recordings };
  }

  async snapshot() {
    const started = Date.now();
    await this.ensureProduct();
    const [coreRooms, config, logPayload, version] = await Promise.all([
      this.requireOk('/api/room'),
      this.requireOk('/api/config/global'),
      this.request('/api/log/fetch'),
      this.requireOk('/api/version'),
    ]);
    const settings = this.settings();
    settings.defaultQuality = qualityFromConfig(config, settings.defaultQuality);
    settings.segmentMinutes = optional(config, 'optionalCuttingMode') === 1
      ? Math.max(1, Number(optional(config, 'optionalCuttingNumber', settings.segmentMinutes)) || settings.segmentMinutes)
      : settings.segmentMinutes;
    const mappedRooms = (Array.isArray(coreRooms) ? coreRooms : []).map(room => mapRoom(room, settings.defaultQuality, this.workDir));
    const logs = logPayload.status >= 200 && logPayload.status < 300 ? mapLogs(logPayload.value) : [];
    const synced = await this.syncCoreWithPipeline(coreRooms, settings);
    this.emitRoomsIfChanged(synced.mappedRooms);
    let disk = { totalBytes: 0, freeBytes: 0 };
    try {
      const stat = await fs.statfs(this.runtimeDir);
      disk = { totalBytes: Number(stat.blocks) * Number(stat.bsize), freeBytes: Number(stat.bavail) * Number(stat.bsize) };
    } catch {
      // Disk capacity is diagnostic; failure must not hide room/API state.
    }
    const projection = this.buildProductProjection();
    return {
      rooms: synced.mappedRooms.map(room => this.withImages(room)),
      recordings: projection.recordings,
      files: projection.files,
      remuxJobs: projection.jobs,
      notifications: projection.notifications,
      unreadNotifications: this.product.unreadNotificationCount(),
      historyCounts: this.product.historyCounts(),
      remuxCounts: this.product.jobCounts(),
      fileIndexStatus: {
        scanDurationMs: synced.scan.scanDurationMs,
        truncated: synced.scan.truncated,
        rejectedLinks: synced.scan.rejectedLinks,
        rejectedPaths: synced.scan.rejectedPaths,
        statusInferred: false,
      },
      logs,
      settings,
      status: {
        version: this.appVersion,
        gateway: {
          connected: true,
          transport: 'http',
          baseUrl: '/api',
          latencyMs: Date.now() - started,
          lastHeartbeat: new Date().toISOString(),
        },
        core: {
          running: true,
          pid: this.backend.backendPid,
          version: version.majorMinorPatch || version.semVer || '2.20.0',
          uptimeSeconds: 0,
        },
        tray: { available: false, closeToTray: settings.closeToTray },
        recordingCount: synced.mappedRooms.filter((room) => room.recording).length,
        monitoringCount: synced.mappedRooms.length,
        disk,
        database: { state: 'ready', engine: 'sqlite', path: this.product.db.databasePath },
        remux: this.product.remuxQueue ? { workerState: this.product.remuxQueue.workerState, concurrency: 1 } : { workerState: 'unavailable', concurrency: 0 },
        startedAt: this.startedAt,
      },
    };
  }

  async waitForRecordingState(id, desired, timeoutMs = 15_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const room = await this.findRoom(id);
      if ((room.recording === true) === desired) return room;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw Object.assign(new Error(desired ? '录制核心未在时限内开始录制。' : '录制核心未在时限内完成停止。'), {
      statusCode: 504, code: 'RECORDING_STATE_TIMEOUT',
    });
  }

  async findRoom(id) {
    const rooms = await this.requireOk('/api/room');
    const room = (Array.isArray(rooms) ? rooms : []).find((item) => String(item.objectId) === id || String(item.shortId || item.roomId) === id);
    if (!room) throw Object.assign(new Error('直播间不存在或已被删除。'), { statusCode: 404, code: 'ROOM_NOT_FOUND' });
    return room;
  }

  async saveSettings(next) {
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      throw Object.assign(new Error('设置必须是 JSON 对象。'), { statusCode: 400, code: 'INVALID_SETTINGS' });
    }
    await this.ensureProduct();
    const clean = { ...this.settings() };
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (key === 'storagePath' || key === 'retainOriginals' || key === 'confirmDestructive') continue;
      if (typeof next[key] === typeof DEFAULT_SETTINGS[key]) clean[key] = next[key];
      else if (next[key] !== undefined) {
        throw Object.assign(new Error(`设置项 ${key} 的类型无效。`), { statusCode: 400, code: 'SETTING_OUT_OF_RANGE' });
      }
    }
    if (!['system', 'light', 'dark'].includes(clean.theme)) clean.theme = 'dark';
    if (!['debug', 'info', 'warning', 'error'].includes(clean.logLevel)) clean.logLevel = 'info';
    if (!Number.isInteger(clean.segmentMinutes) || clean.segmentMinutes < 1 || clean.segmentMinutes > 360) clean.segmentMinutes = 60;
    if (!Number.isInteger(clean.maxRetries) || clean.maxRetries < 0 || clean.maxRetries > 20) clean.maxRetries = 4;
    if (!Number.isInteger(clean.retryDelaySeconds) || clean.retryDelaySeconds < 1 || clean.retryDelaySeconds > 60) clean.retryDelaySeconds = 3;
    if (!Object.hasOwn(QUALITY_TO_QN, clean.defaultQuality)) clean.defaultQuality = '原画';
    await this.requireOk('/api/config/global', {
      method: 'POST',
      body: {
        optionalRecordingQuality: { hasValue: true, value: QUALITY_TO_QN[clean.defaultQuality] },
        optionalCuttingMode: { hasValue: true, value: 1 },
        optionalCuttingNumber: { hasValue: true, value: clean.segmentMinutes },
      },
    });
    const productPatch = {};
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (['storagePath', 'retainOriginals', 'confirmDestructive'].includes(key)) continue;
      productPatch[key] = clean[key];
    }
    this.product.updateSettings(productPatch);
    this.preferences = { ...this.settings(), ...clean, storagePath: this.workDir, retainOriginals: true, confirmDestructive: true };
    // Mirror for rollback/compatibility; SQLite remains authoritative.
    await fs.mkdir(this.runtimeDir, { recursive: true });
    const temp = path.join(this.runtimeDir, `ui-settings.${randomSecret(8)}.tmp`);
    await fs.writeFile(temp, `${JSON.stringify(clean, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, this.settingsPath);
    return this.settings();
  }

  async canonicalContainedPath(value) {
    if (typeof value !== 'string' || !value.trim()) {
      throw Object.assign(new Error('路径不能为空。'), { statusCode: 400, code: 'INVALID_PATH' });
    }
    const [root, target] = await Promise.all([fs.realpath(this.workDir), fs.realpath(value)]);
    if (!isInside(root, target)) {
      throw Object.assign(new Error('路径不在录制根目录内。'), { statusCode: 403, code: 'OUTSIDE_RECORDING_ROOT' });
    }
    return { root, target };
  }

  async openDirectory(value) {
    const { root, target } = await this.canonicalContainedPath(value);
    try {
      return { status: 200, value: await this.fileOps.open({ path: target, root }) };
    } catch (error) {
      const status = error?.code === 'FILE_OPS_REJECTED' ? 403 : error?.code === 'FILE_OPS_TIMEOUT' ? 504 : 502;
      throw Object.assign(new Error(status === 403 ? '路径未通过桌面壳安全校验。' : '桌面壳未能打开该目录。'), { statusCode: status, code: 'FILE_OPEN_FAILED' });
    }
  }

  async productArtifactOrScan(id) {
    if (this.productReady) {
      const artifact = this.product.getArtifact(id);
      if (artifact) return {
        id: artifact.id, path: artifact.path, name: artifact.name, format: artifact.format,
        sizeBytes: artifact.sizeBytes, modifiedAt: artifact.modifiedAt,
        status: legacyFileStatus(artifact, this.product.db.get('SELECT status FROM recording_history WHERE id=?', artifact.historyId || '')?.status || null),
        artifact,
      };
    }
    const indexed = (await this.scanFiles()).files.find(file => file.id === id);
    if (!indexed) throw Object.assign(new Error('文件不存在或已移除。'), { statusCode: 404, code: 'ARTIFACT_NOT_FOUND' });
    return { ...indexed, artifact: null };
  }

  async recycleFile(id) {
    const indexed = await this.productArtifactOrScan(id);
    if (!MEDIA_FORMATS.has(indexed.format) || indexed.status !== 'complete') {
      throw Object.assign(new Error('仅已完成且不再写入的媒体文件可以移入回收站。'), { statusCode: 409, code: 'ARTIFACT_NOT_RECYCLABLE' });
    }
    const { root, target } = await this.canonicalContainedPath(indexed.path);
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size !== indexed.sizeBytes || Math.abs(stat.mtimeMs - Date.parse(indexed.modifiedAt)) > 1000) {
      throw Object.assign(new Error('文件已变化，请刷新后重试。'), { statusCode: 409, code: 'ARTIFACT_CHANGED' });
    }
    try {
      const value = await this.fileOps.recycle({ path: target, root });
      this.product.markRecycled(indexed.id);
      return { status: 200, value: { ...value, recycled: true } };
    } catch (error) {
      if (error?.code === 'FILE_OPS_REJECTED' || error?.code === 'FILE_OPS_TIMEOUT') {
        const status = error.code === 'FILE_OPS_REJECTED' ? 403 : 504;
        throw Object.assign(new Error(status === 403 ? '文件未通过桌面壳安全校验。' : '文件未能移入回收站。'), { statusCode: status, code: 'FILE_RECYCLE_FAILED' });
      }
      throw Object.assign(new Error('文件未能移入回收站。'), { statusCode: 502, code: 'FILE_RECYCLE_FAILED' });
    }
  }

  async playFile(id) {
    const indexed = await this.productArtifactOrScan(id);
    if (!MEDIA_FORMATS.has(indexed.format) || indexed.status !== 'complete') {
      throw Object.assign(new Error('仅已完成的媒体文件可以播放。'), { statusCode: 409, code: 'ARTIFACT_NOT_PLAYABLE' });
    }
    const { root, target } = await this.canonicalContainedPath(indexed.path);
    try {
      return { status: 200, value: await this.fileOps.play({ path: target, root }) };
    } catch (error) {
      const status = error?.code === 'FILE_OPS_REJECTED' ? 403 : error?.code === 'FILE_OPS_TIMEOUT' ? 504 : 502;
      throw Object.assign(new Error(status === 403 ? '文件未通过桌面壳安全校验。' : '默认播放器未能打开文件。请在录制库点击“打开目录”，手动选择播放器。'), {
        statusCode: status, code: 'FILE_PLAY_FAILED',
      });
    }
  }

  async repairFile(id) {
    const indexed = await this.productArtifactOrScan(id);
    if (!MEDIA_FORMATS.has(indexed.format) || indexed.status !== 'complete') {
      throw Object.assign(new Error('仅已完成的媒体文件可以修复。'), { statusCode: 409, code: 'ARTIFACT_NOT_REPAIRABLE' });
    }
    const { target } = await this.canonicalContainedPath(indexed.path);
    try {
      const value = await this.repairMedia({
        sourcePath: target, workDir: this.workDir,
        mediaCliPath: this.mediaCliPath, ffmpegPath: this.ffmpegPath,
      });
      if (indexed.artifact && value?.outputPath) {
        const stat = await fs.stat(value.outputPath);
        this.product.registerOutputArtifact({
          job: { id: `repair-${Date.now()}`, history_id: indexed.artifact.historyId, source_artifact_id: indexed.id },
          finalPath: value.outputPath, sha256: value.outputHash, sizeBytes: stat.size,
          mtimeUtc: stat.mtime.toISOString(), format: path.extname(value.outputPath).slice(1).toLowerCase(),
          role: 'repair_output', source: 'repair', manifestPath: value.manifestPath,
        });
      }
      return { status: 200, value };
    } catch (error) {
      const status = error?.code === 'REPAIR_REJECTED' ? 403 :
        error?.code === 'REPAIR_TARGET_EXISTS' ? 409 :
        error?.code === 'REPAIR_TIMEOUT' ? 504 : 502;
      throw Object.assign(new Error(error?.message || '媒体修复失败；原始文件未修改。'), { statusCode: status, code: error?.code || 'REPAIR_FAILED' });
    }
  }

  async verifyFile(id) {
    await this.ensureProduct();
    if (!this.product.getArtifact(id)) throw Object.assign(new Error('文件不存在或未登记。'), { statusCode: 404, code: 'ARTIFACT_NOT_FOUND' });
    return this.product.verifyArtifact(id);
  }

  // ---------- v1 API ----------
  async handleV1(req, pathname, query, body) {
    const method = String(req.method || 'GET').toUpperCase();
    await this.ensureProduct();
    const product = this.product;
    const urlMatch = pathname.match(/^\/api\/v1(\/.*)?$/);
    const sub = urlMatch?.[1] || '/';
    const requestId = randomSecret(8);

    if (sub === '/status' && method === 'GET') {
      const settings = this.settings();
      return v1Ok({
        appVersion: this.appVersion,
        gateway: { connected: true, startedAt: this.startedAt },
        core: { running: true, pid: this.backend?.backendPid || null, version: '2.20.0' },
        database: { state: 'ready', engine: 'sqlite', schemaVersion: 1 },
        remux: { workerState: product.remuxQueue?.workerState || 'idle', concurrency: 1 },
        recordingCount: product.db.get("SELECT COUNT(*) AS c FROM recording_sessions WHERE state IN ('starting','recording','stopping')")?.c || 0,
        monitoringCount: product.getRooms().length,
        diskFreeBytes: await fs.statfs(this.runtimeDir).then(s => Number(s.bavail) * Number(s.bsize)).catch(() => null),
      }, { requestId, generatedAt: new Date().toISOString() });
    }

    if (sub === '/snapshot' && method === 'GET') {
      const snap = await this.snapshot();
      return v1Ok({
        rooms: this.v1Rooms(),
        recordings: product.historyQuery({ limit: 500 }),
        artifacts: product.listArtifacts({ limit: 500 }),
        remuxJobs: product.listJobs({ limit: 200 }),
        notifications: product.listNotifications({ limit: 100 }).notifications,
        settings: snap.settings,
        status: snap.status,
        fileIndexStatus: snap.fileIndexStatus,
      }, { requestId });
    }

    if (sub === '/rooms' && method === 'GET') return v1Ok(this.v1Rooms(), { requestId });
    if (sub === '/rooms' && method === 'POST') {
      const roomId = Number(body?.roomId);
      if (!Number.isSafeInteger(roomId) || roomId <= 0) {
        throw Object.assign(new Error('房间号必须是正整数。'), { statusCode: 400, code: 'INVALID_ROOM_ID' });
      }
      const existingRooms = await this.requireOk('/api/room');
      if ((Array.isArray(existingRooms) ? existingRooms : []).some(room => Number(room.shortId || room.roomId) === roomId)) {
        throw Object.assign(new Error('该房间已在列表中，无需重复添加。'), { statusCode: 409, code: 'ROOM_EXISTS' });
      }
      const created = await this.requireOk('/api/room', {
        method: 'POST', body: { roomId, autoRecord: body?.autoRecord ?? this.settings().autoRecord },
      });
      const dbRoom = product.upsertRoomFromCore({
        platformRoomId: roomId, displayName: String(created?.name || `房间 ${roomId}`),
        title: String(created?.title || ''), autoRecord: created?.autoRecord === true,
        quality: body?.quality || this.settings().defaultQuality,
      });
      await this.persistRooms().catch(() => {});
      product.emit('rooms.updated', { roomId: dbRoom.id });
      return v1Status(201, this.v1Room(dbRoom.id), { requestId });
    }

    let match = sub.match(/^\/rooms\/([^/]+)(?:\/(monitor|commands))?$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      const action = match[2];
      const dbRoom = this.findProductRoom(id);
      if (!action && method === 'GET') return v1Ok(this.v1Room(dbRoom.id), { requestId });
      if (!action && method === 'PATCH') {
        if ((body?.title !== undefined || body?.anchor !== undefined || body?.displayName !== undefined)) {
          const live = this.liveProjection.get(dbRoom.platformRoomId);
          if ((body.title !== undefined && body.title !== live?.title) ||
              ((body.anchor !== undefined && body.anchor !== live?.anchor) || (body.displayName !== undefined && body.displayName !== live?.anchor))) {
            throw Object.assign(new Error('官方核心是主播名称和直播间标题的事实来源，不能本地覆盖。'), { statusCode: 409, code: 'ROOM_TITLE_CORE_OWNED' });
          }
        }
        const coreId = await this.coreRoomObjectId(dbRoom);
        if (body?.quality !== undefined && !Object.hasOwn(QUALITY_TO_QN, body.quality)) {
          throw Object.assign(new Error('画质选项无效。'), { statusCode: 400, code: 'INVALID_QUALITY' });
        }
        if (body?.autoRecord !== undefined) {
          await this.requireOk(`/api/room/${encodeURIComponent(coreId)}/config`, {
            method: 'POST', body: { autoRecord: body.autoRecord === true },
          });
          product.upsertRoomFromCore({
            platformRoomId: dbRoom.platformRoomId, displayName: dbRoom.displayName, title: dbRoom.title,
            autoRecord: body.autoRecord === true, quality: body.quality || dbRoom.defaultQuality,
          });
        } else if (body?.quality !== undefined) {
          product.upsertRoomFromCore({
            platformRoomId: dbRoom.platformRoomId, displayName: dbRoom.displayName, title: dbRoom.title,
            autoRecord: dbRoom.autoRecord, quality: body.quality,
          });
        }
        await this.persistRooms().catch(() => {});
        product.emit('rooms.updated', { roomId: dbRoom.id });
        return v1Ok(this.v1Room(dbRoom.id), { requestId });
      }
      if (!action && method === 'DELETE') {
        const coreId = await this.coreRoomObjectId(dbRoom);
        await this.requireOk(`/api/room/${encodeURIComponent(coreId)}`, { method: 'DELETE' });
        await product.removeRoomRecord(dbRoom.id, { reason: 'user_removed' });
        await this.persistRooms().catch(() => {});
        product.emit('rooms.updated', { roomId: dbRoom.id });
        return v1Ok({ ok: true }, { requestId });
      }
      if (action === 'monitor' && method === 'POST') {
        if (body?.monitoring === false) {
          throw Object.assign(new Error('官方核心持续监测已添加房间，未提供单房间监控关闭开关。'), { statusCode: 409, code: 'MONITOR_TOGGLE_UNSUPPORTED' });
        }
        if (body?.monitoring !== undefined && body.monitoring !== true) {
          throw Object.assign(new Error('monitoring 必须是 true。'), { statusCode: 400, code: 'INVALID_MONITOR_VALUE' });
        }
        return v1Ok(this.v1Room(dbRoom.id), { requestId });
      }
      if (action === 'commands' && method === 'POST') {
        if (!isValidRecordingCommand(body?.command)) {
          throw Object.assign(new Error(`录制命令必须是 ${RECORDING_COMMANDS.join('、')} 之一。`), { statusCode: 400, code: 'INVALID_RECORDING_COMMAND' });
        }
        const command = body.command;
        if (command === 'stop') product.markManualStop(dbRoom.id);
        const coreId = await this.coreRoomObjectId(dbRoom);
        await this.requireOk(`/api/room/${encodeURIComponent(coreId)}/${command}`, { method: 'POST', body: {} });
        const current = this.v1Room(dbRoom.id);
        return v1Status(202, {
          accepted: true, command, roomId: dbRoom.id, platformRoomId: dbRoom.platformRoomId,
          current: { ...current, coreRecording: current.recording },
        }, { requestId });
      }
    }

    if (sub === '/recordings' && method === 'GET') {
      const status = query?.status && query.status !== 'all' ? normalizeHistoryStatus(query.status) : undefined;
      const histories = product.historyQuery({
        status, roomId: query?.roomId || undefined, query: query?.query || undefined,
        sort: query?.sort || 'newest', limit: query?.limit || 500,
      });
      return v1Ok(histories, { requestId, counts: product.historyCounts() });
    }
    match = sub.match(/^\/recordings\/([^/]+)$/);
    if (match && method === 'GET') {
      const history = product.getHistory(decodeURIComponent(match[1]));
      if (!history) throw Object.assign(new Error('录制历史不存在。'), { statusCode: 404, code: 'RECORDING_NOT_FOUND' });
      const artifacts = product.listArtifacts({ historyId: history.id, limit: 500 });
      const jobs = product.listJobs({ historyId: history.id, limit: 200 });
      return v1Ok({ recording: history, artifacts, jobs }, { requestId });
    }

    if (sub === '/artifacts' && method === 'GET') {
      const artifacts = product.listArtifacts({
        roomId: query?.roomId || undefined, historyId: query?.historyId || undefined,
        role: query?.role || undefined, integrity: query?.integrity || undefined,
        format: query?.format || undefined, query: query?.query || undefined, limit: query?.limit || 500,
      });
      const counts = { unverified: 0, verified: 0, failed: 0, error: 0 };
      for (const row of product.db.all('SELECT integrity_state, COUNT(*) AS c FROM media_artifacts GROUP BY integrity_state')) counts[row.integrity_state] = Number(row.c) || 0;
      return v1Ok(artifacts, { requestId, counts });
    }
    match = sub.match(/^\/artifacts\/([^/]+)(?:\/(verify|play|repair|relink|associate))?$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      const action = match[2];
      if (!action && method === 'GET') {
        const artifact = product.getArtifact(id);
        if (!artifact) throw Object.assign(new Error('文件不存在或未登记。'), { statusCode: 404, code: 'ARTIFACT_NOT_FOUND' });
        return v1Ok(artifact, { requestId });
      }
      if (action === 'relink' && method === 'POST') {
        const result = await product.relinkArtifact(id, body?.path, { root: this.workDir });
        return v1Ok(result, { requestId });
      }
      if (action === 'associate' && method === 'POST') {
        const result = await product.associateOrphanArtifact(id, body?.historyId, { root: this.workDir });
        return v1Ok(result, { requestId });
      }
      if (action === 'verify' && method === 'POST') {
        const result = await product.verifyArtifact(id);
        return v1Ok(result.artifact, { requestId, contentChanged: result.contentChanged });
      }
      if (action === 'play' && method === 'POST') {
        const legacy = await this.playFile(id);
        return v1Ok(legacy.value, { requestId });
      }
      if (action === 'repair' && method === 'POST') {
        const { job, created } = await product.remuxQueue.enqueueManual({ sourceArtifactId: id, jobType: 'repair', requestId: body?.requestId || null });
        return v1Status(created ? 202 : 200, job, { requestId });
      }
      if (!action && method === 'DELETE') {
        const legacy = await this.recycleFile(id);
        const artifact = product.getArtifact(id);
        return v1Ok({ recycled: true, artifact, shell: legacy.value }, { requestId });
      }
    }

    if (sub === '/remux-jobs' && method === 'GET') {
      const jobs = product.listJobs({
        state: query?.state || undefined, type: query?.type || undefined,
        roomId: query?.roomId || undefined, historyId: query?.historyId || undefined,
        sourceArtifactId: query?.sourceArtifactId || undefined, limit: query?.limit || 500,
      });
      return v1Ok(jobs, { requestId, counts: product.jobCounts() });
    }
    if (sub === '/remux-jobs' && method === 'POST') {
      if (!body?.sourceArtifactId) throw Object.assign(new Error('缺少 sourceArtifactId。'), { statusCode: 400, code: 'INVALID_REMUX_REQUEST' });
      const { job, created } = await product.remuxQueue.enqueueManual({
        sourceArtifactId: String(body.sourceArtifactId), container: body.container || null,
        requestId: body.requestId || null, jobType: body.type === 'repair' ? 'repair' : 'remux',
      });
      return v1Status(created ? 202 : 200, job, { requestId });
    }
    match = sub.match(/^\/remux-jobs\/([^/]+)(?:\/(retry|cancel|log))?$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      const action = match[2];
      if (!action && method === 'GET') {
        const job = product.getJob(id);
        if (!job) throw Object.assign(new Error('封装任务不存在。'), { statusCode: 404, code: 'REMUX_JOB_NOT_FOUND' });
        return v1Ok(job, { requestId });
      }
      if (action === 'retry' && method === 'POST') return v1Ok(product.remuxQueue.retryJob(id), { requestId });
      if (action === 'cancel' && method === 'POST') return v1Ok(product.remuxQueue.cancelJob(id), { requestId });
      if (action === 'log' && method === 'GET') return v1Ok(await product.remuxQueue.readJobLog(id), { requestId });
    }

    if (sub === '/notifications' && method === 'GET') {
      const result = product.listNotifications({ unread: query?.unread === 'true' || query?.unread === '1', limit: query?.limit || 200 });
      return v1Ok(result.notifications, { requestId, unreadCount: result.unreadCount });
    }
    if (sub === '/notifications/read-all' && method === 'POST') {
      const changed = product.markAllNotificationsRead();
      return v1Ok({ ok: true, changed }, { requestId });
    }
    if (sub === '/notifications/clear' && method === 'POST') {
      const changed = product.clearNotifications();
      return v1Ok({ ok: true, changed }, { requestId });
    }
    match = sub.match(/^\/notifications\/([^/]+)(?:\/(read))?$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      const action = match[2];
      if (action === 'read' && method === 'POST') return v1Ok(product.markNotificationRead(id), { requestId });
      if (!action && method === 'DELETE') { product.deleteNotification(id); return v1Ok({ ok: true }, { requestId }); }
    }

    if (sub === '/settings' && method === 'GET') {
      await this.refreshCore().catch(() => {});
      return v1Ok(this.settings(), { requestId });
    }
    if (sub === '/settings' && method === 'PATCH') {
      const saved = await this.saveSettings(body || {});
      return v1Ok(saved, { requestId });
    }

    if (sub === '/logs' && method === 'GET') {
      const response = await this.request('/api/log/fetch');
      if (response.status < 200 || response.status >= 300) {
        throw Object.assign(new Error('无法读取核心日志。'), { statusCode: 502, code: 'CORE_LOG_UNAVAILABLE' });
      }
      const logs = mapLogs(response.value, query);
      return v1Ok(logs, { requestId, count: logs.length });
    }
    if (sub === '/backup/database' && method === 'POST') {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const destination = path.join(this.runtimeDir, 'backups', `birecorder-${stamp}.db`);
      const backup = product.backupDatabase(destination);
      product.logger?.log?.('database-backup-created', { path: path.relative(this.runtimeDir, backup.path), sizeBytes: backup.sizeBytes });
      return v1Ok(backup, { requestId });
    }

    if (sub === '/diagnostics/export' && method === 'POST') {
      const report = await product.exportDiagnostics(this.runtimeDir, { appVersion: this.appVersion });
      product.logger?.log?.('diagnostics-exported', { path: path.relative(this.runtimeDir, report.path), sizeBytes: report.sizeBytes });
      return v1Ok(report, { requestId });
    }

    if (sub === '/version' && method === 'GET') {
      const version = await this.requireOk('/api/version').catch(() => ({}));
      return v1Ok({ appVersion: this.appVersion, coreVersion: version.majorMinorPatch || version.semVer || '2.20.0' }, { requestId });
    }

    return { status: 404, value: { error: { code: 'NOT_FOUND', message: 'API 路径不存在。', requestId } } };
  }

  async coreRoomObjectId(dbRoom) {
    const rooms = await this.requireOk('/api/room');
    const room = (Array.isArray(rooms) ? rooms : []).find(item => Number(item.shortId || item.roomId) === Number(dbRoom.platformRoomId));
    return room?.objectId ? String(room.objectId) : String(dbRoom.platformRoomId);
  }

  findProductRoom(id) {
    const room = this.product.getRoomById(id) || this.product.getRoomByPlatformId(id);
    if (!room) throw Object.assign(new Error('直播间不存在或已移除。'), { statusCode: 404, code: 'ROOM_NOT_FOUND' });
    return room;
  }

  v1Room(roomOrId) {
    const dbRoom = typeof roomOrId === 'string' ? this.product.getRoomById(roomOrId) : this.product.getRoomByPlatformId(roomOrId);
    if (!dbRoom) return null;
    const live = this.liveProjection.get(dbRoom.platformRoomId);
    return {
      id: dbRoom.id,
      platform: 'bilibili',
      platformRoomId: dbRoom.platformRoomId,
      displayName: dbRoom.displayName,
      title: dbRoom.title || live?.title || '',
      liveStatus: live?.liveStatus || 'offline',
      recording: live?.recording === true || Boolean(dbRoom.activeSessionId),
      autoRecord: dbRoom.autoRecord,
      monitorEnabled: dbRoom.monitorEnabled,
      quality: dbRoom.defaultQuality,
      activeRecordingStartedAt: dbRoom.activeStartedAt || null,
      recordingSessionId: dbRoom.activeSessionId || null,
      lastSyncedAt: dbRoom.coreSyncedAt || null,
      coreSyncState: dbRoom.coreSyncState,
      avatarText: live?.avatarText || (dbRoom.displayName || '播').slice(0, 1),
      avatarColor: live?.avatarColor || PALETTE[0],
      createdAt: dbRoom.createdAt,
      updatedAt: dbRoom.updatedAt,
    };
  }

  v1Rooms() {
    return this.product.getRooms().map(room => this.v1Room(room.id)).filter(Boolean);
  }

  async handle(req, pathname, query, body) {
    const method = String(req.method || 'GET').toUpperCase();
    if (query && typeof query.get === 'function') query = Object.fromEntries(query.entries());
    if (pathname.startsWith('/api/v1')) {
      try {
        return await this.handleV1(req, pathname, query, body);
      } catch (error) {
        return errorResponse(error);
      }
    }
    if (pathname === '/api/snapshot' && method === 'GET') return { status: 200, value: await this.snapshot() };
    const imageMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/(cover|avatar)$/);
    if (imageMatch && method === 'GET') {
      await this.ensureProduct();
      const id = decodeURIComponent(imageMatch[1]);
      const kind = imageMatch[2];
      const dbRoom = this.product.getRoomById(id) || this.product.getRoomByPlatformId(id);
      const platformRoomId = dbRoom?.platformRoomId || (Number.isSafeInteger(Number(id)) ? Number(id) : null);
      const image = platformRoomId ? await this.images.readImage(platformRoomId, kind).catch(() => null) : null;
      if (!image) return { status: 404, value: { message: kind === 'cover' ? '直播封面尚未缓存。' : '主播头像尚未缓存。' } };
      return {
        status: 200,
        binary: true,
        contentType: image.contentType,
        body: image.body,
        etag: image.etag,
        updatedAt: image.updatedAt,
      };
    }
    if (pathname === '/api/files' && method === 'GET') {
      await this.ensureProduct();
      const scan = await this.snapshot();
      return { status: 200, value: scan.files };
    }
    if (pathname === '/api/recordings' && method === 'GET') {
      await this.ensureProduct();
      await this.refreshCore().catch(error => { if (error?.statusCode !== 404) throw error; });
      const status = query?.status && query.status !== 'all' ? normalizeHistoryStatus(query.status) : undefined;
      const histories = this.product.historyQuery({ status, limit: query?.limit || 1000 });
      const artifacts = this.product.listArtifacts({ limit: 2000 });
      return {
        status: 200,
        value: histories.map(history => legacyRecordingFromHistory(history, artifacts)),
        meta: { statusInferred: false, counts: this.product.historyCounts() },
      };
    }
    if (pathname === '/api/logs' && method === 'GET') {
      const response = await this.request('/api/log/fetch');
      if (response.status < 200 || response.status >= 300) return { status: response.status, value: response.value };
      return { status: 200, value: mapLogs(response.value, query) };
    }
    if (pathname === '/api/settings' && method === 'PUT') return { status: 200, value: await this.saveSettings(body) };
    if (pathname === '/api/directories/open' && method === 'POST') {
      return this.openDirectory(body?.path);
    }
    const fileMatch = pathname.match(/^\/api\/files\/([^/]+)(?:\/(play|repair|verify))?$/);
    if (fileMatch && !fileMatch[2] && method === 'DELETE') {
      return this.recycleFile(decodeURIComponent(fileMatch[1]));
    }
    if (fileMatch && fileMatch[2] === 'play' && method === 'POST') {
      return this.playFile(decodeURIComponent(fileMatch[1]));
    }
    if (fileMatch && fileMatch[2] === 'repair' && method === 'POST') {
      return this.repairFile(decodeURIComponent(fileMatch[1]));
    }
    if (fileMatch && fileMatch[2] === 'verify' && method === 'POST') {
      return { status: 200, value: await this.verifyFile(decodeURIComponent(fileMatch[1])) };
    }
    if (pathname === '/api/rooms' && method === 'POST') {
      const roomId = Number(body?.roomId);
      if (!Number.isInteger(roomId) || roomId <= 0) return { status: 400, value: { message: '房间号必须是正整数。' } };
      const existingRooms = await this.requireOk('/api/room');
      if ((Array.isArray(existingRooms) ? existingRooms : []).some(room => Number(room.shortId || room.roomId) === roomId)) {
        return { status: 409, value: { message: '该房间已在列表中，无需重复添加。' } };
      }
      const room = await this.requireOk('/api/room', { method: 'POST', body: { roomId, autoRecord: body?.autoRecord ?? this.settings().autoRecord } });
      await this.persistRooms();
      if (this.productReady) {
        this.product.upsertRoomFromCore({
          platformRoomId: roomId, displayName: String(room?.name || `房间 ${roomId}`),
          title: String(room?.title || ''), autoRecord: room?.autoRecord === true,
          quality: this.settings().defaultQuality,
        });
      }
      const config = await this.requireOk('/api/config/global');
      this.trackImageRefresh(roomId, this.images.schedule(roomId, { liveStatus: room?.streaming === true ? 'live' : 'offline', force: true }));
      return { status: 200, value: this.withImages(mapRoom(room, qualityFromConfig(config, this.settings().defaultQuality), this.workDir)) };
    }

    const roomMatch = pathname.match(/^\/api\/rooms\/([^/]+)(?:\/(monitor|record))?$/);
    if (roomMatch) {
      const id = decodeURIComponent(roomMatch[1]);
      const action = roomMatch[2];
      if (!action && method === 'DELETE') {
        let coreRoom = null;
        try { coreRoom = await this.findRoom(id); } catch { /* Core may already be gone; resolve from product DB below. */ }
        const corePlatformId = coreRoom ? Number(coreRoom.shortId || coreRoom.roomId) : null;
        let dbRoom = this.productReady ? (this.product.getRoomById(id) || (corePlatformId ? this.product.getRoomByPlatformId(corePlatformId) : this.product.getRoomByPlatformId(id))) : null;
        const resolvedPlatformId = dbRoom?.platformRoomId || corePlatformId || (Number.isSafeInteger(Number(id)) ? Number(id) : null);
        await this.requireOk(`/api/room/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!dbRoom && resolvedPlatformId) dbRoom = this.product.getRoomByPlatformId(resolvedPlatformId) || null;
        if (dbRoom) await this.product.removeRoomRecord(dbRoom.id, { reason: 'user_removed' });
        if (resolvedPlatformId) {
          this.imageFingerprints.delete(Number(resolvedPlatformId));
          await this.images.removeRoom(resolvedPlatformId).catch(() => {});
        }
        await this.persistRooms();
        return { status: 200, value: { ok: true } };
      }
      if (!action && method === 'PATCH') {
        const current = await this.findRoom(id);
        const settings = this.settings();
        const currentMapped = mapRoom(current, settings.defaultQuality, this.workDir);
        if ((body?.title && body.title !== currentMapped.title) || (body?.anchor && body.anchor !== currentMapped.anchor)) {
          return { status: 409, value: { message: '官方核心是主播名称和直播间标题的事实来源；阶段 2 不允许本地伪造覆盖。' } };
        }
        await this.requireOk(`/api/room/${encodeURIComponent(id)}/config`, {
          method: 'POST', body: { autoRecord: body?.autoRecord === true },
        });
        await this.persistRooms();
        if (this.productReady) {
          const dbRoom = this.product.getRoomById(id) || this.product.getRoomByPlatformId(id);
          if (dbRoom) this.product.upsertRoomFromCore({
            platformRoomId: dbRoom.platformRoomId, displayName: dbRoom.displayName, title: dbRoom.title,
            autoRecord: body?.autoRecord === true, quality: settings.defaultQuality,
          });
        }
        const updated = await this.findRoom(id);
        return { status: 200, value: this.withImages(mapRoom(updated, settings.defaultQuality, this.workDir)) };
      }
      if (action === 'monitor' && method === 'POST') {
        if (body?.monitoring === false) return { status: 409, value: { message: '官方核心持续监测已添加房间，未提供单房间监控关闭开关。' } };
        const room = await this.findRoom(id);
        return { status: 200, value: this.withImages(mapRoom(room, this.settings().defaultQuality, this.workDir)) };
      }
      if (action === 'record' && method === 'POST') {
        const command = body?.action;
        if (!isValidRecordingCommand(command)) {
          return { status: 400, value: { message: '录制命令必须是 start、stop 或 split。', code: 'INVALID_RECORDING_COMMAND' } };
        }
        const currentCore = await this.findRoom(id);
        const coreKey = String(currentCore.objectId || id);
        if (command === 'stop' && this.productReady) {
          const dbRoom = this.product.getRoomById(id) || this.product.getRoomByPlatformId(currentCore.shortId || currentCore.roomId);
          if (dbRoom) this.product.markManualStop(dbRoom.id);
        }
        await this.requireOk(`/api/room/${encodeURIComponent(coreKey)}/${command}`, { method: 'POST', body: {} });
        const room = command === 'split'
          ? await this.findRoom(coreKey)
          : await this.waitForRecordingState(coreKey, command === 'start');
        return { status: 200, value: this.withImages(mapRoom(room, this.settings().defaultQuality, this.workDir)) };
      }
    }
    return null;
  }
}