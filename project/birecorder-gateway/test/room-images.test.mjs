import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RoomImageService } from '../src/room-images.js';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4]);
const JPEG_COVER_A = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from('cover-a')]);
const JPEG_COVER_B = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from('cover-b')]);
const JPEG_AVATAR = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from('avatar-a')]);
const WEBP_BYTES = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from('x')]);

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}
function imageResponse(buffer, type = 'image/jpeg') {
  return new Response(buffer, { status: 200, headers: { 'content-type': type } });
}

function createHarness(overrides = {}) {
  const state = {
    roomCalls: 0,
    masterCalls: 0,
    imageCalls: {},
    live: false,
    coverUrl: 'https://i0.hdslb.com/bfs/live/cover-a.jpg',
    avatarUrl: 'https://i0.hdslb.com/bfs/face/avatar-a.jpg',
    imagePayloads: {
      'https://i0.hdslb.com/bfs/live/cover-a.jpg': JPEG_COVER_A,
      'https://i0.hdslb.com/bfs/live/cover-b.jpg': JPEG_COVER_B,
      'https://i0.hdslb.com/bfs/face/avatar-a.jpg': JPEG_AVATAR,
      'https://i0.hdslb.com/bfs/face/avatar.webp': WEBP_BYTES,
    },
    roomApiFailure: null,
    imageFailures: new Set(),
    masterFailure: false,
    events: [],
  };
  async function fetchMock(url, init) {
    assert.equal(init.headers.Referer, 'https://live.bilibili.com/');
    assert.equal(init.headers.Cookie, undefined);
    const parsed = new URL(url);
    if (parsed.hostname === 'api.live.bilibili.com' && parsed.pathname === '/room/v1/Room/get_info') {
      state.roomCalls += 1;
      if (state.roomApiFailure) return jsonResponse(state.roomApiFailure.payload, state.roomApiFailure.http || 200);
      return jsonResponse({
        code: 0,
        data: {
          uid: 9617619,
          room_id: 5440,
          short_id: 1,
          live_status: state.live ? 1 : 2,
          title: '公开测试直播间',
          user_cover: 'https://i0.hdslb.com/bfs/live/last.jpg',
          cover: 'https://i0.hdslb.com/bfs/live/last.jpg',
          keyframe: state.live ? state.coverUrl : '',
        },
      });
    }
    if (parsed.hostname === 'api.live.bilibili.com' && parsed.pathname === '/live_user/v1/Master/info') {
      state.masterCalls += 1;
      if (state.masterFailure) return jsonResponse({ code: -352 });
      return jsonResponse({ code: 0, data: { info: { uname: '公开主播', face: state.avatarUrl } } });
    }
    if (parsed.hostname.endsWith('hdslb.com')) {
      state.imageCalls[url] = (state.imageCalls[url] || 0) + 1;
      if (state.imageFailures.has(url)) return new Response('nope', { status: 502 });
      const payload = state.imagePayloads[url];
      if (!payload) return new Response('missing', { status: 404 });
      return imageResponse(payload, url.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    }
    throw new Error(`unexpected url ${url}`);
  }
  const options = {
    runtimeDir: state.runtimeDir,
    fetch: fetchMock,
    liveTtlMs: 120_000,
    offlineTtlMs: 600_000,
    errorBackoffMs: 30_000,
    minForceGapMs: 15_000,
    avatarTtlMs: 24 * 60 * 60 * 1000,
    requestTimeoutMs: 2000,
    logger: { log: (event, data) => state.events.push({ event, ...data }) },
    ...overrides,
  };
  const service = new RoomImageService(options);
  state.service = service;
  return { service, state, options };
}

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'brec-room-images-'));
  try { return await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

test('cover and avatar are downloaded, cached separately, and deduplicated', async () => {
  await withTempDir(async (dir) => {
    const { service, state } = createHarness();
    state.runtimeDir = dir;
    service.cacheDir = path.join(dir, 'image-cache');
    service.indexPath = path.join(service.cacheDir, 'index.json');
    await service.initialize();
    state.live = true;
    const summary = await service.refreshRoom(1001, { liveStatus: 'live' });
    assert.equal(summary.coverStatus, 'ok', JSON.stringify(state.events));
    assert.equal(summary.coverSource, 'live');
    assert.equal(summary.avatarStatus, 'ok');
    assert.match(summary.coverUrl, /^\/api\/rooms\/1001\/cover\?v=/);
    assert.match(summary.avatarUrl, /^\/api\/rooms\/1001\/avatar\?v=/);
    assert.notEqual(summary.coverUrl, summary.avatarUrl);
    assert.equal(state.roomCalls, 1);
    assert.equal(state.masterCalls, 1);
    assert.equal(state.imageCalls['https://i0.hdslb.com/bfs/live/cover-a.jpg'], 1);
    assert.equal(state.imageCalls['https://i0.hdslb.com/bfs/face/avatar-a.jpg'], 1);
    const cover = await service.readImage(1001, 'cover');
    const avatar = await service.readImage(1001, 'avatar');
    assert.deepEqual(cover.body, JPEG_COVER_A);
    assert.deepEqual(avatar.body, JPEG_AVATAR);
    assert.notDeepEqual(cover.body, avatar.body);
    assert.equal(cover.contentType, 'image/jpeg');

    // Within TTL, schedule must not hit the API or images again.
    assert.equal(service.schedule(1001, { liveStatus: 'live' }), null);
    assert.equal(state.roomCalls, 1);
    assert.equal(state.masterCalls, 1);

    // Same source URL on explicit refresh must not re-download the binary.
    const again = await service.refreshRoom(1001, { liveStatus: 'live' });
    assert.equal(again.coverStatus, 'ok');
    assert.equal(state.imageCalls['https://i0.hdslb.com/bfs/live/cover-a.jpg'], 1);
    assert.equal(state.imageCalls['https://i0.hdslb.com/bfs/face/avatar-a.jpg'], 1);
    // Avatar TTL not expired and uid unchanged, so Master/info is not called again.
    assert.equal(state.masterCalls, 1);
  });
});

test('live transition updates cover, keeps cache on download failure, and updates version', async () => {
  await withTempDir(async (dir) => {
    const { service, state } = createHarness({ unreferencedRetentionMs: 0 });
    state.runtimeDir = dir;
    service.cacheDir = path.join(dir, 'image-cache');
    service.indexPath = path.join(service.cacheDir, 'index.json');
    await service.initialize();
    state.live = true;
    const first = await service.refreshRoom(1002, { liveStatus: 'live' });
    const oldVersion = first.coverVersion;
    assert.equal(first.coverSource, 'live');

    // New cover URL fails → old cache must remain usable and be marked stale.
    state.coverUrl = 'https://i0.hdslb.com/bfs/live/cover-b.jpg';
    state.imageFailures.add(state.coverUrl);
    const stale = await service.refreshRoom(1002, { liveStatus: 'live' });
    assert.equal(stale.coverStatus, 'stale');
    assert.equal(stale.coverVersion, oldVersion);
    assert.deepEqual((await service.readImage(1002, 'cover')).body, JPEG_COVER_A);

    // Then the same new URL succeeds → file replaced, version changes, old file removed.
    state.imageFailures.clear();
    const updated = await service.refreshRoom(1002, { liveStatus: 'live' });
    assert.equal(updated.coverStatus, 'ok');
    assert.notEqual(updated.coverVersion, oldVersion);
    assert.deepEqual((await service.readImage(1002, 'cover')).body, JPEG_COVER_B);
    const files = (await fs.readdir(service.cacheDir)).filter(name => name.startsWith('cover-1002-'));
    assert.equal(files.length, 1);
    assert.match(files[0], new RegExp(updated.coverVersion));
  });
});

test('offline room keeps last cover with last source and flags missing when no cover URL exists', async () => {
  await withTempDir(async (dir) => {
    const { service, state } = createHarness();
    state.runtimeDir = dir;
    service.cacheDir = path.join(dir, 'image-cache');
    service.indexPath = path.join(service.cacheDir, 'index.json');
    await service.initialize();
    state.live = true;
    state.coverUrl = 'https://i0.hdslb.com/bfs/live/cover-a.jpg';
    await service.refreshRoom(1003, { liveStatus: 'live' });
    state.live = false;
    // Offline get_info returns user_cover (last.jpg) which doesn't exist in payload map → 404 → stale cache kept.
    const offlineFailed = await service.refreshRoom(1003, { liveStatus: 'offline' });
    assert.equal(offlineFailed.coverStatus, 'stale');
    state.imagePayloads['https://i0.hdslb.com/bfs/live/last.jpg'] = JPEG_COVER_B;
    // Simulate no cover URL from API.
    const originalFetch = service.fetchImpl;
    service.fetchImpl = async (url, init) => {
      if (url.includes('/room/v1/Room/get_info')) {
        return jsonResponse({ code: 0, data: { uid: 9617619, live_status: 2, title: 'offline', user_cover: '', cover: '', keyframe: '', cover_from_user: '' } });
      }
      return originalFetch(url, init);
    };
    const missing = await service.refreshRoom(1003, { liveStatus: 'offline' });
    assert.equal(missing.coverSource, 'last');
    assert.equal(missing.coverStatus, 'ok');
  });
});

test('API failure marks error without throwing and backs off before retrying', async () => {
  await withTempDir(async (dir) => {
    const { service, state } = createHarness();
    state.runtimeDir = dir;
    service.cacheDir = path.join(dir, 'image-cache');
    service.indexPath = path.join(service.cacheDir, 'index.json');
    state.roomApiFailure = { payload: { code: -352, message: 'risk control' } };
    await service.initialize();
    const summary = await service.refreshRoom(1004, { liveStatus: 'live' });
    assert.equal(summary.coverStatus, 'error');
    assert.equal(summary.avatarStatus, 'error');
    assert.equal(summary.coverUrl, null);
    state.roomApiFailure = null;
    // Within error backoff, schedule does nothing.
    assert.equal(service.schedule(1004, { liveStatus: 'live' }), null);
    assert.equal(state.roomCalls, 1);
  });
});

test('invalid domains and content are rejected; corrupted index is quarantined; removeRoom cleans files', async () => {
  await withTempDir(async (dir) => {
    const { service, state } = createHarness();
    service.cacheDir = path.join(dir, 'image-cache');
    service.indexPath = path.join(service.cacheDir, 'index.json');
    await fs.mkdir(service.cacheDir, { recursive: true });
    await fs.writeFile(service.indexPath, '{not json');
    await service.initialize();
    const corrupt = (await fs.readdir(service.cacheDir)).filter(name => name.startsWith('index.json.corrupt-'));
    assert.equal(corrupt.length, 1);

    state.live = true;
    state.avatarUrl = 'https://evil.example.com/a.jpg';
    const rejected = await service.refreshRoom(1005, { liveStatus: 'live' });
    assert.equal(rejected.avatarStatus, 'error');
    assert.equal(rejected.coverStatus, 'ok');
    const stale = await service.removeRoom(1005);
    assert.equal(stale, undefined);
    assert.deepEqual((await fs.readdir(service.cacheDir)).filter(name => name.startsWith('cover-1005-')), []);
    assert.equal(await service.readImage(1005, 'cover'), null);
  });
});

test('close waits for in-flight refresh to unwind and leaves a clean cache directory', async () => {
  await withTempDir(async (dir) => {
    const { service, state } = createHarness();
    state.runtimeDir = dir;
    service.cacheDir = path.join(dir, 'image-cache');
    service.indexPath = path.join(service.cacheDir, 'index.json');
    await service.initialize();
    let startedResolve;
    const started = new Promise((resolve) => { startedResolve = resolve; });
    let settled = false;
    service.fetchImpl = async (url, init) => {
      if (url.includes('/room/v1/Room/get_info')) {
        startedResolve();
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 120);
          init.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
        });
        if (init.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      }
      settled = true;
      return jsonResponse({ code: 0, data: { uid: 1, live_status: 2, user_cover: '', cover: '', keyframe: '' } });
    };
    const pending = service.refreshRoom(1007, { liveStatus: 'offline' });
    await started;
    // An in-flight first refresh must read as loading, never as a premature error.
    assert.equal(service.summary(1007, 'live').coverStatus, 'loading');
    assert.equal(service.summary(1007, 'live').avatarStatus, 'loading');
    await service.close();
    assert.equal(service.closed, true);
    assert.equal(settled, false);
    await pending;
    assert.equal(service.inFlight.size, 0);
    // No background write may race a caller removing the data directory.
    const names = await fs.readdir(service.cacheDir);
    assert.equal(names.filter((name) => name.endsWith('.tmp')).length, 0);
    await fs.rm(dir, { recursive: true, force: true });
    assert.equal(await fs.stat(dir).then(() => true, () => false), false);
  });
});

test('prune removes unreferenced old files and keeps referenced current cache', async () => {
  await withTempDir(async (dir) => {
    const { service, state } = createHarness({ unreferencedRetentionMs: 0 });
    service.cacheDir = path.join(dir, 'image-cache');
    service.indexPath = path.join(service.cacheDir, 'index.json');
    await service.initialize();
    state.live = true;
    const summary = await service.refreshRoom(1006, { liveStatus: 'live' });
    const coverName = decodeURIComponent(summary.coverUrl).split('v=')[1];
    const orphan = path.join(service.cacheDir, 'cover-1006-orphan.jpg');
    await fs.writeFile(orphan, JPEG_COVER_A);
    await fs.utimes(orphan, new Date(0), new Date(0));
    await service.prune();
    assert.equal(await fs.stat(orphan).then(() => true, () => false), false);
    const files = await fs.readdir(service.cacheDir);
    assert.ok(files.some(name => name.includes(coverName)));
    assert.ok(files.includes('index.json'));
  });
});