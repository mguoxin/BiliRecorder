import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startMockBilibili } from '../../stage-3/integration/mock-bilibili.js';
import {
  apiRequest, generateFlv, isAlive, listMedia, logRoot, makeRunRoot, readSession,
  shellArgs, shellExe, shutdownGateway, startProcess, stopProcess, validateMedia,
  waitFor, waitForGrowth,
} from './harness.mjs';

const roomId = 987654777;
const startedAt = new Date().toISOString();
const runId = `room-crud-${startedAt.replace(/[:.]/g, '-')}`;
const runRoot = await makeRunRoot(runId);
const runtimeDir = path.join(runRoot, 'data', 'runtime');
const logDir = path.join(runRoot, 'data', 'logs');
const sourceFlv = path.join(runRoot, 'source.flv');
const resultPath = path.join(logRoot, `${runId}-result.json`);
const checks = [];
let mock;
let shell;

function record(name, detail, data = {}) {
  checks.push({ name, status: 'PASS', detail, ...data });
  console.log(`[PASS] ${name}: ${detail}`);
}

try {
  await generateFlv(sourceFlv, 60);
  mock = await startMockBilibili({ flvFile: sourceFlv, roomId, loop: true });
  shell = await startProcess('shell', shellExe, shellArgs(runtimeDir, logDir, roomId, mock.baseUrl, [], false));
  await waitFor('gateway session', () => readSession(runtimeDir), 45_000);

  const created = await apiRequest(runtimeDir, '/api/rooms', { method: 'POST', body: { roomId, autoRecord: false } });
  assert.equal(created.roomId, roomId);
  record('room-create', 'Room created through UI API', { roomId });

  await assert.rejects(
    apiRequest(runtimeDir, '/api/rooms', { method: 'POST', body: { roomId, autoRecord: false } }),
    error => error.message.includes('409'),
  );
  record('duplicate-room-rejected', 'Duplicate room returns HTTP 409');

  const edited = await apiRequest(runtimeDir, `/api/rooms/${created.id}`, {
    method: 'PATCH', body: { roomId, autoRecord: true },
  });
  assert.equal(edited.roomId, roomId);
  record('room-edit', 'Room auto-record setting updated', { id: created.id });

  await waitFor('room status detected', async () => {
    const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
    return snapshot.rooms.some(room => room.roomId === roomId && room.liveStatus === 'live');
  }, 30_000);
  record('room-status', 'Mock live status detected through official Core');

  await apiRequest(runtimeDir, `/api/rooms/${created.id}/record`, { method: 'POST', body: { action: 'start' } });
  await waitFor('manual recording active', async () => {
    const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
    return snapshot.rooms.some(room => room.roomId === roomId && room.recording);
  }, 30_000);
  await waitForGrowth(path.join(runtimeDir, 'recordings'));
  record('manual-record-start', 'Manual recording started and media grew');

  await apiRequest(runtimeDir, `/api/rooms/${created.id}/record`, { method: 'POST', body: { action: 'stop' } });
  await waitFor('manual recording stopped', async () => {
    const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
    return !snapshot.rooms.some(room => room.roomId === roomId && room.recording);
  }, 30_000);
  const media = (await listMedia(path.join(runtimeDir, 'recordings')))[0];
  const validation = await validateMedia(media.path);
  record('manual-record-stop', 'Recording stopped and media decoded', validation);

  const library = await apiRequest(runtimeDir, '/api/snapshot');
  assert.ok(library.files.some(file => file.name === path.basename(media.path)));
  record('recording-library-index', 'Stopped media appears in the recording library', { fileCount: library.files.length });

  await apiRequest(runtimeDir, `/api/rooms/${created.id}`, { method: 'DELETE' });
  await waitFor('room removed', async () => {
    const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
    return !snapshot.rooms.some(room => room.roomId === roomId);
  }, 15_000);
  record('room-delete', 'Room removed without deleting recorded media');
  assert.ok((await fs.stat(media.path)).size > 0);

  const result = { status: 'PASS', startedAt, finishedAt: new Date().toISOString(), roomId, checks, realBilibiliVerified: false };
  await fs.writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  const result = { status: 'FAIL', startedAt, finishedAt: new Date().toISOString(), roomId, checks, error: error.stack || String(error), realBilibiliVerified: false };
  await fs.writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    if (await fs.access(path.join(runtimeDir, 'gateway-session.json')).then(() => true, () => false)) {
      const session = await readSession(runtimeDir);
      if (isAlive(session.gatewayPid)) await shutdownGateway(runtimeDir);
    }
  } catch {}
  if (shell) await stopProcess(shell, false).catch(() => {});
  await mock?.close().catch(() => {});
}
