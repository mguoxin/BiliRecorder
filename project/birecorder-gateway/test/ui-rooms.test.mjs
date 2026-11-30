import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { UiAdapter } from '../src/ui-adapter.js';
import { startMockBackend } from './mock-backend.js';

async function fixture(t) {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-rooms-'));
  const mock = await startMockBackend();
  const adapter = new UiAdapter({ backend: { port: mock.port, backendPid: process.pid }, runtimeDir, fileOps: {} });
  t.after(async () => { await mock.stop(); await fs.rm(runtimeDir, { recursive: true, force: true }); });
  return { adapter, runtimeDir };
}

test('corrupt rooms.json is quarantined and startup continues', async (t) => {
  const { adapter, runtimeDir } = await fixture(t);
  await fs.writeFile(path.join(runtimeDir, 'rooms.json'), '{broken');
  const result = await adapter.restoreRooms();
  assert.equal(result.quarantined, true);
  const names = await fs.readdir(runtimeDir);
  assert.ok(names.some(name => name.startsWith('rooms.json.corrupt-')));
});

test('room restore skips invalid entries and duplicates', async (t) => {
  const { adapter, runtimeDir } = await fixture(t);
  await fs.writeFile(path.join(runtimeDir, 'rooms.json'), JSON.stringify([
    { roomId: 10002001, autoRecord: true },
    { roomId: 10002001, autoRecord: false },
    { roomId: -1, autoRecord: true },
    { roomId: 'bad', autoRecord: true },
  ]));
  const result = await adapter.restoreRooms();
  assert.deepEqual(result, { restored: 1, skipped: 3 });
  const rooms = await adapter.requireOk('/api/room');
  assert.equal(rooms.length, 1);
});

test('duplicate room creation returns a clear conflict', async (t) => {
  const { adapter } = await fixture(t);
  const first = await adapter.handle({ method: 'POST' }, '/api/rooms', {}, { roomId: 10002002, autoRecord: true });
  assert.equal(first.status, 200);
  const second = await adapter.handle({ method: 'POST' }, '/api/rooms', {}, { roomId: 10002002, autoRecord: true });
  assert.equal(second.status, 409);
  assert.match(second.value.message, /无需重复添加/);
});
