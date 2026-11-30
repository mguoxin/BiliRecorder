import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { randomSecret, redactJsonText, redactText } from './security.js';
import { FileIndex } from './file-index.js';

const MAX_BACKEND_RESPONSE = 8 * 1024 * 1024;
const DEFAULT_SETTINGS = {
  theme: 'system',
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
const MEDIA_FORMATS = new Set(['flv', 'mp4', 'ts', 'm4v']);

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

export class UiAdapter {
  constructor({ backend, runtimeDir, fileOps, appVersion = '0.4.0', maxResponseBytes = MAX_BACKEND_RESPONSE,
    mediaCliPath, ffmpegPath, repairMedia }) {
    this.backend = backend;
    this.runtimeDir = path.resolve(runtimeDir);
    this.appVersion = appVersion;
    this.fileOps = fileOps;
    this.mediaCliPath = mediaCliPath;
    this.ffmpegPath = ffmpegPath;
    this.repairMedia = repairMedia;
    this.workDir = path.join(this.runtimeDir, 'recordings');
    this.settingsPath = path.join(this.runtimeDir, 'ui-settings.json');
    this.roomsPath = path.join(this.runtimeDir, 'rooms.json');
    this.fileIndex = new FileIndex(this.workDir);
    this.maxResponseBytes = maxResponseBytes;
    this.preferences = { ...DEFAULT_SETTINGS };
  }

  async initialize() {
    await fs.mkdir(this.workDir, { recursive: true });
    await this.fileIndex.initialize();
    try {
      const value = JSON.parse(await fs.readFile(this.settingsPath, 'utf8'));
      if (!value || typeof value !== 'object' || Array.isArray(value)) return;
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (key === 'storagePath' || key === 'retainOriginals' || key === 'confirmDestructive') continue;
        if (typeof value[key] === typeof DEFAULT_SETTINGS[key]) this.preferences[key] = value[key];
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    await this.restoreRooms();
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
      await this.requireOk('/api/room', {
        method: 'POST', body: { roomId, autoRecord: item.autoRecord === true },
      });
      known.add(roomId);
      restored += 1;
    }
    return { restored, skipped };
  }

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
    return {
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
      throw Object.assign(new Error(response.value?.message || `后端请求失败（HTTP ${response.status}）`), { statusCode: response.status });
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

  async snapshot() {
    const started = Date.now();
    const [rooms, config, logPayload, version] = await Promise.all([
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
    const mappedRooms = (Array.isArray(rooms) ? rooms : []).map((room) => mapRoom(room, settings.defaultQuality, this.workDir));
    const logs = logPayload.status >= 200 && logPayload.status < 300 ? mapLogs(logPayload.value) : [];
    const fileIndex = await this.fileIndex.scan({
      activeRoomIds: mappedRooms.filter(room => room.recording).map(room => room.roomId),
    });
    let disk = { totalBytes: 0, freeBytes: 0 };
    try {
      const stat = await fs.statfs(this.runtimeDir);
      disk = { totalBytes: Number(stat.blocks) * Number(stat.bsize), freeBytes: Number(stat.bavail) * Number(stat.bsize) };
    } catch {
      // Disk capacity is diagnostic; failure must not hide room/API state.
    }
    return {
      rooms: mappedRooms,
      recordings: fileIndex.recordings,
      files: fileIndex.files,
      fileIndexStatus: {
        scanDurationMs: fileIndex.scanDurationMs,
        truncated: fileIndex.truncated,
        rejectedLinks: fileIndex.rejectedLinks,
        rejectedPaths: fileIndex.rejectedPaths,
        statusInferred: true,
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
        recordingCount: mappedRooms.filter((room) => room.recording).length,
        monitoringCount: mappedRooms.length,
        disk,
        startedAt: '',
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
    throw Object.assign(new Error(desired ? '录制核心未在时限内开始录制。' : '录制核心未在时限内完成停止。'), { statusCode: 504 });
  }

  async findRoom(id) {
    const rooms = await this.requireOk('/api/room');
    const room = (Array.isArray(rooms) ? rooms : []).find((item) => String(item.objectId) === id || String(item.shortId || item.roomId) === id);
    if (!room) throw Object.assign(new Error('直播间不存在或已被删除。'), { statusCode: 404 });
    return room;
  }

  async saveSettings(next) {
    if (!next || typeof next !== 'object' || Array.isArray(next)) throw Object.assign(new Error('设置必须是 JSON 对象。'), { statusCode: 400 });
    const clean = { ...this.preferences };
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (key === 'storagePath' || key === 'retainOriginals' || key === 'confirmDestructive') continue;
      if (typeof next[key] === typeof DEFAULT_SETTINGS[key]) clean[key] = next[key];
    }
    if (!['system', 'light', 'dark'].includes(clean.theme)) clean.theme = 'system';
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
    await fs.mkdir(this.runtimeDir, { recursive: true });
    const temp = path.join(this.runtimeDir, `ui-settings.${randomSecret(8)}.tmp`);
    await fs.writeFile(temp, `${JSON.stringify(clean, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temp, this.settingsPath);
    this.preferences = clean;
    return this.settings();
  }

  async canonicalContainedPath(value) {
    if (typeof value !== 'string' || !value.trim()) throw Object.assign(new Error('路径不能为空。'), { statusCode: 400 });
    const [root, target] = await Promise.all([fs.realpath(this.workDir), fs.realpath(value)]);
    if (!isInside(root, target)) throw Object.assign(new Error('路径不在录制根目录内。'), { statusCode: 403 });
    return { root, target };
  }

  async openDirectory(value) {
    const { root, target } = await this.canonicalContainedPath(value);
    try {
      return { status: 200, value: await this.fileOps.open({ path: target, root }) };
    } catch (error) {
      const status = error?.code === 'FILE_OPS_REJECTED' ? 403 : error?.code === 'FILE_OPS_TIMEOUT' ? 504 : 502;
      throw Object.assign(new Error(status === 403 ? '路径未通过桌面壳安全校验。' : '桌面壳未能打开该目录。'), { statusCode: status });
    }
  }

  async recycleFile(id) {
    const indexed = (await this.scanFiles()).files.find(file => file.id === id);
    if (!indexed) throw Object.assign(new Error('文件不存在或已移除。'), { statusCode: 404 });
    if (!MEDIA_FORMATS.has(indexed.format) || indexed.status !== 'complete') {
      throw Object.assign(new Error('仅已完成且不再写入的媒体文件可以移入回收站。'), { statusCode: 409 });
    }
    const { root, target } = await this.canonicalContainedPath(indexed.path);
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size !== indexed.sizeBytes || Math.abs(stat.mtimeMs - Date.parse(indexed.modifiedAt)) > 1000) {
      throw Object.assign(new Error('文件已变化，请刷新后重试。'), { statusCode: 409 });
    }
    try {
      return { status: 200, value: { ...(await this.fileOps.recycle({ path: target, root })), recycled: true } };
    } catch (error) {
      const status = error?.code === 'FILE_OPS_REJECTED' ? 403 : error?.code === 'FILE_OPS_TIMEOUT' ? 504 : 502;
      throw Object.assign(new Error(status === 403 ? '文件未通过桌面壳安全校验。' : '文件未能移入回收站。'), { statusCode: status });
    }
  }

  async playFile(id) {
    const indexed = (await this.scanFiles()).files.find(file => file.id === id);
    if (!indexed) throw Object.assign(new Error('文件不存在或已移除。'), { statusCode: 404 });
    if (!MEDIA_FORMATS.has(indexed.format) || indexed.status !== 'complete') {
      throw Object.assign(new Error('仅已完成的媒体文件可以播放。'), { statusCode: 409 });
    }
    const { root, target } = await this.canonicalContainedPath(indexed.path);
    try {
      return { status: 200, value: await this.fileOps.play({ path: target, root }) };
    } catch (error) {
      const status = error?.code === 'FILE_OPS_REJECTED' ? 403 : error?.code === 'FILE_OPS_TIMEOUT' ? 504 : 502;
      throw Object.assign(new Error(status === 403 ? '文件未通过桌面壳安全校验。' : '默认播放器未能打开文件。请在录制库点击“打开目录”，手动选择播放器。'), { statusCode: status });
    }
  }

  async repairFile(id) {
    const indexed = (await this.scanFiles()).files.find(file => file.id === id);
    if (!indexed) throw Object.assign(new Error('文件不存在或已移除。'), { statusCode: 404 });
    if (!MEDIA_FORMATS.has(indexed.format) || indexed.status !== 'complete') {
      throw Object.assign(new Error('仅已完成的媒体文件可以修复。'), { statusCode: 409 });
    }
    const { target } = await this.canonicalContainedPath(indexed.path);
    try {
      const value = await this.repairMedia({
        sourcePath: target, workDir: this.workDir,
        mediaCliPath: this.mediaCliPath, ffmpegPath: this.ffmpegPath,
      });
      return { status: 200, value };
    } catch (error) {
      const status = error?.code === 'REPAIR_REJECTED' ? 403 :
        error?.code === 'REPAIR_TARGET_EXISTS' ? 409 :
        error?.code === 'REPAIR_TIMEOUT' ? 504 : 502;
      throw Object.assign(new Error(error?.message || '媒体修复失败；原始文件未修改。'), { statusCode: status });
    }
  }

  async handle(req, pathname, query, body) {
    const method = String(req.method || 'GET').toUpperCase();
    if (pathname === '/api/snapshot' && method === 'GET') return { status: 200, value: await this.snapshot() };
    if (pathname === '/api/files' && method === 'GET') return { status: 200, value: (await this.scanFiles()).files };
    if (pathname === '/api/recordings' && method === 'GET') return { status: 200, value: (await this.scanFiles()).recordings };
    if (pathname === '/api/logs' && method === 'GET') {
      const response = await this.request('/api/log/fetch');
      if (response.status < 200 || response.status >= 300) return { status: response.status, value: response.value };
      return { status: 200, value: mapLogs(response.value, query) };
    }
    if (pathname === '/api/settings' && method === 'PUT') return { status: 200, value: await this.saveSettings(body) };
    if (pathname === '/api/directories/open' && method === 'POST') {
      return this.openDirectory(body?.path);
    }
    const fileMatch = pathname.match(/^\/api\/files\/([^/]+)(?:\/(play|repair))?$/);
    if (fileMatch && !fileMatch[2] && method === 'DELETE') {
      return this.recycleFile(decodeURIComponent(fileMatch[1]));
    }
    if (fileMatch && fileMatch[2] === 'play' && method === 'POST') {
      return this.playFile(decodeURIComponent(fileMatch[1]));
    }
    if (fileMatch && fileMatch[2] === 'repair' && method === 'POST') {
      return this.repairFile(decodeURIComponent(fileMatch[1]));
    }
    if (pathname === '/api/rooms' && method === 'POST') {
      const roomId = Number(body?.roomId);
      if (!Number.isInteger(roomId) || roomId <= 0) return { status: 400, value: { message: '房间号必须是正整数。' } };
      const existingRooms = await this.requireOk('/api/room');
      if ((Array.isArray(existingRooms) ? existingRooms : []).some(room => Number(room.shortId || room.roomId) === roomId)) {
        return { status: 409, value: { message: '该房间已在列表中，无需重复添加。' } };
      }
      const room = await this.requireOk('/api/room', { method: 'POST', body: { roomId, autoRecord: body?.autoRecord ?? this.preferences.autoRecord } });
      await this.persistRooms();
      const config = await this.requireOk('/api/config/global');
      return { status: 200, value: mapRoom(room, qualityFromConfig(config, this.preferences.defaultQuality), this.workDir) };
    }

    const roomMatch = pathname.match(/^\/api\/rooms\/([^/]+)(?:\/(monitor|record))?$/);
    if (roomMatch) {
      const id = decodeURIComponent(roomMatch[1]);
      const action = roomMatch[2];
      if (!action && method === 'DELETE') {
        await this.requireOk(`/api/room/${encodeURIComponent(id)}`, { method: 'DELETE' });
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
        const updated = await this.findRoom(id);
        return { status: 200, value: mapRoom(updated, settings.defaultQuality, this.workDir) };
      }
      if (action === 'monitor' && method === 'POST') {
        if (body?.monitoring === false) return { status: 409, value: { message: '官方核心持续监测已添加房间，未提供单房间监控关闭开关。' } };
        const room = await this.findRoom(id);
        return { status: 200, value: mapRoom(room, this.settings().defaultQuality, this.workDir) };
      }
      if (action === 'record' && method === 'POST') {
        const command = body?.action;
        if (!['start', 'stop', 'split'].includes(command)) return { status: 400, value: { message: '录制命令必须是 start、stop 或 split。' } };
        await this.requireOk(`/api/room/${encodeURIComponent(id)}/${command}`, { method: 'POST', body: {} });
        const room = command === 'split'
          ? await this.findRoom(id)
          : await this.waitForRecordingState(id, command === 'start');
        return { status: 200, value: mapRoom(room, this.settings().defaultQuality, this.workDir) };
      }
    }
    return null;
  }
}
