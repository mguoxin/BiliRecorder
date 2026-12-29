// Public Bilibili API verification for real cover/avatar fetch and cache reuse.
// Uses no account, no Cookie and no user-provided credentials. Read-only public endpoints.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RoomImageService } from '../src/room-images.js';

const roomId = Number(process.env.ROOM_IMAGE_LIVE_ROOM || 1);
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'brec-live-images-'));
const calls = [];
const fetchSpy = async (url, init) => {
  calls.push(String(url));
  return globalThis.fetch(url, init);
};
const events = [];
const service = new RoomImageService({
  runtimeDir: dir,
  fetch: fetchSpy,
  logger: { log: (event, data) => events.push({ event, ...data }) },
  requestTimeoutMs: 12_000,
});
try {
  await service.initialize();
  const first = await service.refreshRoom(roomId, { liveStatus: 'offline' });
  const cover = await service.readImage(roomId, 'cover');
  const avatar = await service.readImage(roomId, 'avatar');
  assert.equal(first.coverStatus, 'ok', 'real cover should be cached');
  assert.equal(first.avatarStatus, 'ok', 'real anchor avatar should be cached');
  assert.ok(cover && cover.body.length > 500, 'real cover bytes present');
  assert.ok(avatar && avatar.body.length > 500, 'real avatar bytes present');
  assert.notEqual(first.coverUrl, first.avatarUrl, 'cover and avatar endpoints differ');
  assert.notEqual(cover.etag, avatar.etag, 'cover and avatar content hashes differ');
  assert.match(cover.contentType, /^image\//);
  assert.match(avatar.contentType, /^image\//);
  const before = calls.length;
  const second = await service.refreshRoom(roomId, { liveStatus: 'offline' });
  // Same source URLs should be served from cache without re-downloading binaries.
  const imageCallsAfter = calls.slice(before).filter((url) => url.includes('hdslb.com'));
  assert.equal(imageCallsAfter.length, 0, 'same source URL must not be downloaded again');
  const result = {
    status: 'PASS',
    roomId,
    checkedUtc: new Date().toISOString(),
    publicApi: 'https://api.live.bilibili.com/room/v1/Room/get_info + /live_user/v1/Master/info',
    cookiesUsed: false,
    accountUsed: false,
    first: {
      coverStatus: first.coverStatus,
      coverSource: first.coverSource,
      coverVersion: first.coverVersion,
      avatarStatus: first.avatarStatus,
      avatarVersion: first.avatarVersion,
      coverContentType: cover.contentType,
      avatarContentType: avatar.contentType,
      coverBytes: cover.body.length,
      avatarBytes: avatar.body.length,
      coverSha256: cover.etag,
      avatarSha256: avatar.etag,
      distinctCoverAndAvatar: true,
    },
    second: {
      coverStatus: second.coverStatus,
      avatarStatus: second.avatarStatus,
      binaryDownloadsOnRepeat: imageCallsAfter.length,
    },
    cacheDir: service.cacheDir,
    cacheFiles: await fs.readdir(service.cacheDir),
    events,
  };
  console.log(JSON.stringify(result, null, 2));
  if (process.env.ROOM_IMAGE_LIVE_RESULT) {
    await fs.mkdir(path.dirname(process.env.ROOM_IMAGE_LIVE_RESULT), { recursive: true });
    await fs.writeFile(process.env.ROOM_IMAGE_LIVE_RESULT, `${JSON.stringify(result, null, 2)}\n`);
  }
} finally {
  await service.close();
  await fs.rm(dir, { recursive: true, force: true });
}