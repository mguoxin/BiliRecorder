import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_OPTIONS = {
  cacheDirName: 'image-cache',
  cacheFileName: 'index.json',
  roomInfoUrl: 'https://api.live.bilibili.com/room/v1/Room/get_info',
  masterInfoUrl: 'https://api.live.bilibili.com/live_user/v1/Master/info',
  requestTimeoutMs: 8_000,
  liveTtlMs: 120_000,
  offlineTtlMs: 600_000,
  errorBackoffMs: 30_000,
  minForceGapMs: 15_000,
  avatarTtlMs: 24 * 60 * 60 * 1000,
  maxImageBytes: 4 * 1024 * 1024,
  maxCacheBytes: 128 * 1024 * 1024,
  unreferencedRetentionMs: 24 * 60 * 60 * 1000,
  maxConcurrentFetches: 2,
};

const IMAGE_TYPES = {
  jpeg: { ext: 'jpg', contentType: 'image/jpeg' },
  png: { ext: 'png', contentType: 'image/png' },
  webp: { ext: 'webp', contentType: 'image/webp' },
  gif: { ext: 'gif', contentType: 'image/gif' },
};

function nowIso(now) {
  return new Date(now).toISOString();
}

function safeErrorMessage(error) {
  const code = String(error?.code || error?.name || 'ERROR').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 48);
  return code || 'ERROR';
}

function isAllowedImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let parsed;
  try { parsed = new URL(value.trim()); } catch { return null; }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!(host === 'hdslb.com' || host.endsWith('.hdslb.com'))) return null;
  return parsed.toString();
}

function detectImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) return IMAGE_TYPES.jpeg;
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return IMAGE_TYPES.png;
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return IMAGE_TYPES.webp;
  if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))) return IMAGE_TYPES.gif;
  return null;
}

function emptyRoomMeta() {
  return { cover: null, avatar: null, uid: null, liveStatus: null, lastAttemptAt: null, lastSuccessAt: null, lastError: null };
}

/**
 * Fetches public Bilibili room cover / anchor avatar into a small disk cache.
 * All failures are non-fatal and swallowed: room monitoring and recording never depend on it.
 */
export class RoomImageService {
  constructor(options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.cacheDir = path.resolve(options.cacheDir || path.join(options.runtimeDir || process.cwd(), this.options.cacheDirName));
    this.indexPath = path.join(this.cacheDir, this.options.cacheFileName);
    this.fetchImpl = options.fetch || globalThis.fetch.bind(globalThis);
    this.logger = options.logger || { log: () => {} };
    this.clock = options.now || (() => Date.now());
    this.index = { version: 1, rooms: {} };
    this.inFlight = new Map();
    this.controllers = new Set();
    this.activeFetches = 0;
    this.waiters = [];
    this.closed = false;
    this.initialized = false;
    this.indexWrite = Promise.resolve();
    this.lastPruneAt = 0;
  }

  async initialize() {
    if (this.initialized) return;
    if (this.initializing) return this.initializing;
    this.initializing = this.doInitialize();
    try { await this.initializing; } finally { this.initializing = null; }
  }

  async doInitialize() {
    await fs.mkdir(this.cacheDir, { recursive: true });
    try {
      const raw = JSON.parse(await fs.readFile(this.indexPath, 'utf8'));
      if (raw && raw.version === 1 && raw.rooms && typeof raw.rooms === 'object' && !Array.isArray(raw.rooms)) {
        this.index = { version: 1, rooms: raw.rooms };
      } else {
        await this.quarantineIndex('invalid-shape');
      }
    } catch (error) {
      if (error?.code === 'ENOENT') {
        this.index = { version: 1, rooms: {} };
      } else if (error instanceof SyntaxError) {
        await this.quarantineIndex('invalid-json');
      } else {
        throw error;
      }
    }
    // Drop metadata for files that vanished from disk.
    for (const [roomId, room] of Object.entries(this.index.rooms)) {
      for (const kind of ['cover', 'avatar']) {
        const entry = room?.[kind];
        if (entry?.file && !existsSync(path.join(this.cacheDir, entry.file))) {
          room[kind] = null;
        }
      }
      if (!room.cover && !room.avatar) delete this.index.rooms[roomId];
    }
    await this.prune();
    this.lastPruneAt = this.clock();
    await this.writeIndex();
    this.initialized = true;
  }

  async quarantineIndex(reason) {
    const target = `${this.indexPath}.corrupt-${this.clock()}`;
    await fs.rename(this.indexPath, target).catch(() => {});
    this.logger.log?.('room-image-index-quarantined', { reason });
    this.index = { version: 1, rooms: {} };
  }

  async writeIndex() {
    const temp = `${this.indexPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const payload = `${JSON.stringify(this.index, null, 2)}\n`;
    this.indexWrite = this.indexWrite.then(async () => {
      await fs.writeFile(temp, payload, 'utf8');
      await fs.rename(temp, this.indexPath);
    }).catch((error) => {
      this.logger.log?.('room-image-index-write-failed', { code: safeErrorMessage(error) });
    });
    return this.indexWrite;
  }

  roomMeta(roomId) {
    const key = String(roomId);
    if (!this.index.rooms[key]) this.index.rooms[key] = emptyRoomMeta();
    return this.index.rooms[key];
  }

  /**
   * Schedule a background refresh with per-room throttling and request deduplication.
   * Safe to call from every snapshot/poll.
   */
  schedule(roomId, { liveStatus = 'offline', force = false } = {}) {
    if (this.closed) return null;
    const id = Number(roomId);
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    if (this.inFlight.has(id)) return this.inFlight.get(id);
    const meta = this.roomMeta(id);
    const now = this.clock();
    const lastAttempt = Date.parse(meta.lastAttemptAt || '') || 0;
    const lastSuccess = Date.parse(meta.lastSuccessAt || '') || 0;
    const hasError = Boolean(meta.lastError);
    const ttl = liveStatus === 'live' ? this.options.liveTtlMs : this.options.offlineTtlMs;
    if (hasError) {
      if (now - lastAttempt < this.options.errorBackoffMs) return null;
    } else if (!force) {
      if (meta.liveStatus === liveStatus && lastSuccess && now - lastSuccess < ttl) return null;
      if (now - lastAttempt < this.options.minForceGapMs) return null;
    } else if (now - lastAttempt < this.options.minForceGapMs) {
      return null;
    }
    return this.runRefresh(id, liveStatus, { force });
  }

  /** Force a refresh (tests/admin); bypasses TTL but still deduplicates in-flight work. */
  refreshRoom(roomId, { liveStatus = 'offline', force = true } = {}) {
    if (this.closed) return Promise.resolve(null);
    const id = Number(roomId);
    if (!Number.isSafeInteger(id) || id <= 0) return Promise.resolve(null);
    if (this.inFlight.has(id)) return this.inFlight.get(id);
    return this.runRefresh(id, liveStatus, { force });
  }

  runRefresh(roomId, liveStatus, { force }) {
    const task = this.doRefresh(roomId, liveStatus, { force })
      .catch((error) => {
        this.logger.log?.('room-image-refresh-failed', { roomId, code: safeErrorMessage(error) });
        return this.summary(roomId, liveStatus);
      })
      .finally(() => { this.inFlight.delete(roomId); });
    this.inFlight.set(roomId, task);
    return task;
  }

  async acquireFetch() {
    if (this.activeFetches < this.options.maxConcurrentFetches) {
      this.activeFetches += 1;
      return;
    }
    await new Promise((resolve) => this.waiters.push(resolve));
    this.activeFetches += 1;
  }

  releaseFetch() {
    this.activeFetches = Math.max(0, this.activeFetches - 1);
    const next = this.waiters.shift();
    if (next) next();
  }

  async fetchWithTimeout(url, { headers = {}, as = 'json', maxBytes = this.options.maxImageBytes } = {}) {
    const controller = new AbortController();
    this.controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), this.options.requestTimeoutMs);
    timer.unref?.();
    await this.acquireFetch();
    try {
      if (this.closed) throw Object.assign(new Error('closed'), { code: 'CLOSED' });
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Referer: 'https://live.bilibili.com/',
          Accept: as === 'json' ? 'application/json, text/plain, */*' : 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          ...headers,
        },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) throw Object.assign(new Error(`http-${response.status}`), { code: `HTTP_${response.status}` });
      if (as === 'json') {
        const text = await response.text();
        if (text.length > 512 * 1024) throw Object.assign(new Error('json-too-large'), { code: 'JSON_TOO_LARGE' });
        return JSON.parse(text);
      }
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared > maxBytes) throw Object.assign(new Error('image-too-large'), { code: 'IMAGE_TOO_LARGE' });
      const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0) throw Object.assign(new Error('empty-image'), { code: 'EMPTY_IMAGE' });
      if (buffer.length > maxBytes) throw Object.assign(new Error('image-too-large'), { code: 'IMAGE_TOO_LARGE' });
      const detected = detectImageType(buffer);
      if (!detected) throw Object.assign(new Error('invalid-image'), { code: 'INVALID_IMAGE' });
      if (type && !type.startsWith('image/')) throw Object.assign(new Error('invalid-content-type'), { code: 'INVALID_CONTENT_TYPE' });
      return { buffer, contentType: detected.contentType };
    } catch (error) {
      if (error?.name === 'AbortError') throw Object.assign(new Error('timeout'), { code: 'TIMEOUT' });
      throw error;
    } finally {
      clearTimeout(timer);
      this.controllers.delete(controller);
      this.releaseFetch();
    }
  }

  async fetchRoomMetadata(roomId) {
    const url = `${this.options.roomInfoUrl}?room_id=${encodeURIComponent(roomId)}`;
    const payload = await this.fetchWithTimeout(url, { as: 'json' });
    if (!payload || Number(payload.code) !== 0 || !payload.data) {
      const code = Number(payload?.code);
      throw Object.assign(new Error(`api-${code}`), { code: Number.isFinite(code) ? `API_${code}` : 'API_INVALID' });
    }
    const data = payload.data;
    const liveStatus = Number(data.live_status);
    const live = liveStatus === 1;
    const rawCover = live ? (data.keyframe || data.cover || data.user_cover) : (data.user_cover || data.cover || data.keyframe);
    return {
      uid: Number(data.uid) > 0 ? Number(data.uid) : null,
      live: liveStatus === 1,
      apiLiveStatus: liveStatus,
      title: String(data.title || ''),
      coverUrl: isAllowedImageUrl(rawCover),
      coverSource: live ? 'live' : 'last',
    };
  }

  async fetchAvatarUrl(uid) {
    const url = `${this.options.masterInfoUrl}?uid=${encodeURIComponent(uid)}`;
    const payload = await this.fetchWithTimeout(url, { as: 'json' });
    if (!payload || Number(payload.code) !== 0 || !payload.data?.info) {
      const code = Number(payload?.code);
      throw Object.assign(new Error(`api-${code}`), { code: Number.isFinite(code) ? `API_${code}` : 'API_INVALID' });
    }
    return isAllowedImageUrl(payload.data.info.face);
  }

  async doRefresh(roomId, liveStatus, { force }) {
    await this.initialize();
    const meta = this.roomMeta(roomId);
    const now = this.clock();
    meta.liveStatus = liveStatus;
    meta.lastAttemptAt = nowIso(now);
    meta.lastError = null;
    let success = true;
    try {
      const info = await this.fetchRoomMetadata(roomId);
      meta.uid = info.uid;
      // Use API live state for cover source presentation; UI status still comes from Core.
      const coverResult = await this.updateCover(roomId, meta, info.coverUrl, info.coverSource, now);
      if (!coverResult.ok) success = false;
      if (info.uid) {
        const avatarEntry = meta.avatar;
        const lastAvatarSuccess = Date.parse(avatarEntry?.lastSuccessAt || '') || 0;
        const avatarDue = !avatarEntry?.file || meta.avatarUid !== info.uid || now - lastAvatarSuccess >= this.options.avatarTtlMs;
        if (avatarDue) {
          try {
            const avatarUrl = await this.fetchAvatarUrl(info.uid);
            if (avatarUrl) {
              const avatarResult = await this.updateImage(roomId, 'avatar', avatarUrl, { source: 'avatar' }, now);
              if (!avatarResult.ok) success = false;
              meta.avatarUid = info.uid;
            } else {
              throw Object.assign(new Error('avatar-url-missing'), { code: 'AVATAR_URL_MISSING' });
            }
          } catch (error) {
            success = false;
            this.markImageError(meta, 'avatar', safeErrorMessage(error), now);
            this.logger.log?.('room-avatar-failed', { roomId, code: safeErrorMessage(error) });
          }
        }
      }
    } catch (error) {
      success = false;
      const code = safeErrorMessage(error);
      meta.lastError = code;
      for (const kind of ['cover', 'avatar']) {
        const entry = meta[kind];
        if (entry?.file) {
          entry.status = 'stale';
          entry.lastError = code;
          entry.lastErrorAt = nowIso(now);
        }
      }
      if (!meta.cover?.file) {
        meta.cover = { ...(meta.cover || {}), status: 'error', lastError: code, lastErrorAt: nowIso(now), lastAttemptAt: nowIso(now) };
      }
      if (!meta.avatar?.file) {
        meta.avatar = { ...(meta.avatar || {}), status: 'error', lastError: code, lastErrorAt: nowIso(now), lastAttemptAt: nowIso(now) };
      }
      this.logger.log?.('room-image-metadata-failed', { roomId, code });
    }
    if (success) meta.lastSuccessAt = nowIso(now);
    await this.writeIndex();
    // Media cache rotation does not need a directory scan on every TTL
    // refresh; hourly pruning still enforces retention and maxCacheBytes.
    if (now - this.lastPruneAt >= 60 * 60 * 1000) {
      this.lastPruneAt = now;
      await this.prune().catch(() => {});
    }
    return this.summary(roomId, liveStatus);
  }

  async updateCover(roomId, meta, sourceUrl, coverSource, now) {
    if (!sourceUrl) {
      const existing = meta.cover;
      if (existing?.file && existsSync(path.join(this.cacheDir, existing.file))) {
        existing.status = 'ok';
        existing.source = coverSource;
        existing.checkedAt = nowIso(now);
        existing.lastError = null;
        existing.lastErrorAt = null;
        return { ok: true, cached: true };
      }
      meta.cover = {
        ...(existing || {}), status: 'missing', source: coverSource, lastError: 'COVER_URL_MISSING',
        lastErrorAt: nowIso(now), lastAttemptAt: nowIso(now),
      };
      return { ok: true, cached: false };
    }
    return this.updateImage(roomId, 'cover', sourceUrl, { source: coverSource }, now);
  }

  async updateImage(roomId, kind, sourceUrl, extra, now) {
    const meta = this.roomMeta(roomId);
    const existing = meta[kind];
    const existingPath = existing?.file ? path.join(this.cacheDir, existing.file) : null;
    const existingValid = Boolean(existingPath && existsSync(existingPath));
    // Same source URL and cache exists: do not re-download.
    if (existingValid && existing.sourceUrl === sourceUrl) {
      existing.status = 'ok';
      existing.lastError = null;
      existing.checkedAt = nowIso(now);
      if (kind === 'cover' && extra.source) existing.source = extra.source;
      return { ok: true, cached: true };
    }
    try {
      const downloaded = await this.fetchWithTimeout(sourceUrl, { as: 'image' });
      const hash = crypto.createHash('sha256').update(downloaded.buffer).digest('hex');
      const detected = detectImageType(downloaded.buffer) || IMAGE_TYPES.jpeg;
      const file = `${kind}-${roomId}-${hash.slice(0, 16)}.${detected.ext}`;
      const target = path.join(this.cacheDir, file);
      const previousFile = existing?.file;
      if (!existsSync(target)) {
        const temp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        await fs.writeFile(temp, downloaded.buffer);
        await fs.rename(temp, target);
      }
      meta[kind] = {
        file,
        hash,
        bytes: downloaded.buffer.length,
        contentType: downloaded.contentType,
        sourceUrl,
        source: kind === 'cover' ? extra.source : 'avatar',
        status: 'ok',
        stale: false,
        updatedAt: nowIso(now),
        checkedAt: nowIso(now),
        lastSuccessAt: nowIso(now),
        lastAttemptAt: nowIso(now),
        lastError: null,
        lastErrorAt: null,
      };
      await this.writeIndex();
      if (previousFile && previousFile !== file) {
        await fs.unlink(path.join(this.cacheDir, previousFile)).catch(() => {});
      }
      this.logger.log?.('room-image-updated', { roomId, kind, bytes: downloaded.buffer.length });
      return { ok: true, cached: false, changed: true };
    } catch (error) {
      const code = safeErrorMessage(error);
      this.markImageError(meta, kind, code, now);
      this.logger.log?.('room-image-download-failed', { roomId, kind, code, retainedCache: existingValid });
      return { ok: false, cached: existingValid, error: code };
    }
  }

  markImageError(meta, kind, code, now) {
    const existing = meta[kind];
    const existingValid = Boolean(existing?.file && existsSync(path.join(this.cacheDir, existing.file)));
    if (existingValid) {
      existing.status = 'stale';
      existing.lastError = code;
      existing.lastErrorAt = nowIso(now);
      return;
    }
    meta[kind] = {
      ...(existing || {}), file: null, status: 'error', lastError: code,
      lastErrorAt: nowIso(now), lastAttemptAt: nowIso(now),
    };
  }

  imageExists(entry) {
    return Boolean(entry?.file && existsSync(path.join(this.cacheDir, entry.file)));
  }

  summary(roomId, liveStatus = 'offline') {
    const meta = this.index.rooms[String(roomId)];
    const result = {
      coverUrl: null,
      coverStatus: 'loading',
      coverSource: null,
      coverUpdatedAt: null,
      coverVersion: null,
      avatarUrl: null,
      avatarStatus: 'loading',
      avatarUpdatedAt: null,
      avatarVersion: null,
    };
    if (!meta) {
      if (this.closed) { result.coverStatus = 'unavailable'; result.avatarStatus = 'unavailable'; }
      return result;
    }
    const cover = meta.cover;
    const avatar = meta.avatar;
    const pending = this.inFlight.has(Number(roomId));
    if (cover && this.imageExists(cover)) {
      result.coverVersion = String(cover.hash || '').slice(0, 12) || String(cover.file);
      result.coverUrl = `/api/rooms/${encodeURIComponent(roomId)}/cover?v=${encodeURIComponent(result.coverVersion)}`;
      result.coverUpdatedAt = cover.updatedAt || null;
      result.coverSource = cover.source || (liveStatus === 'offline' ? 'last' : 'live');
      result.coverStatus = cover.status === 'stale' || cover.lastError ? 'stale' : 'ok';
    } else if (cover?.status === 'error' || cover?.lastError || meta.lastError) {
      result.coverStatus = 'error';
      result.coverUpdatedAt = cover?.updatedAt || null;
    } else if (pending) {
      // First refresh is still running; do not surface a premature failure.
      result.coverStatus = 'loading';
    } else if (cover?.lastAttemptAt || meta.lastAttemptAt) {
      result.coverStatus = cover?.lastError === 'COVER_URL_MISSING' ? 'missing' : 'error';
    } else {
      result.coverStatus = 'loading';
    }
    if (avatar && this.imageExists(avatar)) {
      result.avatarVersion = String(avatar.hash || '').slice(0, 12) || String(avatar.file);
      result.avatarUrl = `/api/rooms/${encodeURIComponent(roomId)}/avatar?v=${encodeURIComponent(result.avatarVersion)}`;
      result.avatarUpdatedAt = avatar.updatedAt || null;
      result.avatarStatus = avatar.status === 'stale' || avatar.lastError ? 'stale' : 'ok';
    } else if (avatar?.status === 'error' || meta.lastError) {
      result.avatarStatus = 'error';
    }
    return result;
  }

  async readImage(roomId, kind) {
    await this.initialize();
    if (!['cover', 'avatar'].includes(kind)) return null;
    const meta = this.index.rooms[String(roomId)];
    const entry = meta?.[kind];
    if (!entry?.file) return null;
    const filePath = path.join(this.cacheDir, entry.file);
    try {
      const body = await fs.readFile(filePath);
      return {
        body,
        contentType: entry.contentType || IMAGE_TYPES.jpeg.contentType,
        etag: String(entry.hash || '').slice(0, 16),
        updatedAt: entry.updatedAt || null,
      };
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
  }

  async removeRoom(roomId) {
    const key = String(roomId);
    const meta = this.index.rooms[key];
    if (!meta) return;
    delete this.index.rooms[key];
    const files = [meta.cover?.file, meta.avatar?.file].filter(Boolean);
    await this.writeIndex();
    for (const file of files) await fs.unlink(path.join(this.cacheDir, file)).catch(() => {});
  }

  async prune() {
    const now = this.clock();
    const entries = await fs.readdir(this.cacheDir, { withFileTypes: true }).catch(() => []);
    const referenced = new Set();
    for (const room of Object.values(this.index.rooms)) {
      for (const kind of ['cover', 'avatar']) {
        if (room?.[kind]?.file) referenced.add(room[kind].file);
      }
    }
    const files = [];
    for (const dirent of entries) {
      if (!dirent.isFile()) continue;
      const name = dirent.name;
      const full = path.join(this.cacheDir, name);
      if (name.endsWith('.tmp')) {
        const stat = await fs.stat(full).catch(() => null);
        if (stat && now - stat.mtimeMs > 60 * 60 * 1000) await fs.unlink(full).catch(() => {});
        continue;
      }
      if (name === this.options.cacheFileName || name.startsWith(`${this.options.cacheFileName}.`)) continue;
      const stat = await fs.stat(full).catch(() => null);
      if (!stat) continue;
      if (!referenced.has(name) && now - stat.mtimeMs > this.options.unreferencedRetentionMs) {
        await fs.unlink(full).catch(() => {});
        continue;
      }
      files.push({ name, size: stat.size, mtimeMs: stat.mtimeMs, referenced: referenced.has(name) });
    }
    let total = files.reduce((sum, file) => sum + file.size, 0);
    if (total > this.options.maxCacheBytes) {
      const ordered = files.filter(file => !file.referenced).sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const file of ordered) {
        if (total <= this.options.maxCacheBytes) break;
        await fs.unlink(path.join(this.cacheDir, file.name)).catch(() => {});
        total -= file.size;
      }
    }
    return { files: files.length, bytes: total };
  }

  async close() {
    this.closed = true;
    for (const controller of this.controllers) controller.abort();
    this.controllers.clear();
    // Wait for every aborted refresh to unwind before the final index write, so
    // shutdown leaves no background file/index operation racing the caller.
    await Promise.allSettled([...this.inFlight.values()]);
    await this.writeIndex().catch(() => {});
    await this.indexWrite.catch(() => {});
  }
}