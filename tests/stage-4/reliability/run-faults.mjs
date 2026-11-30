import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startMockBilibili } from '../../stage-3/integration/mock-bilibili.js';
import {
  apiRequest, generateFlv, isAlive, listMedia, logRoot, makeRunRoot, readSession,
  runSync, shellArgs, shellExe, shutdownGateway, startProcess, stopProcess, validateMedia,
  waitFor, waitForGrowth,
} from './harness.mjs';

const startedAt = new Date().toISOString();
const runId = `faults-${startedAt.replace(/[:.]/g, '-')}`;
const resultPath = path.join(logRoot, `${runId}-result.json`);
const checks = [];
const processes = [];
let mock;

function record(name, detail, data) {
  checks.push({ name, status: 'PASS', detail, ...(data ? { data } : {}) });
  console.log(`[PASS] ${name}: ${detail}`);
}

async function startShell(runtimeDir, logDir, roomId, mockUrl, extra = [], includeRoom = true) {
  const entry = await startProcess('shell', shellExe, shellArgs(runtimeDir, logDir, roomId, mockUrl, extra, includeRoom));
  processes.push(entry);
  return entry;
}

async function waitRecording(runtimeDir, roomId) {
  return waitFor('official room recording', async () => {
    const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
    return snapshot.rooms.some(room => room.roomId === roomId && room.recording) ? snapshot : false;
  }, 45_000);
}

async function cleanup(runtimeDir, shellEntries) {
  for (const entry of shellEntries) await stopProcess(entry, false).catch(() => {});
  try {
    const session = await readSession(runtimeDir);
    if (isAlive(session.gatewayPid)) await shutdownGateway(runtimeDir);
    await waitFor('gateway exit', () => !isAlive(session.gatewayPid), 20_000);
    await waitFor('backend exit', () => !isAlive(session.backendPid), 20_000);
  } catch {}
}

async function scenario(name, roomId, fn) {
  const root = await makeRunRoot(name);
  const sourceFlv = path.join(root, 'source.flv');
  await generateFlv(sourceFlv, 120);
  mock = await startMockBilibili({ flvFile: sourceFlv, roomId, loop: true });
  const runtimeDir = path.join(root, 'data', 'runtime');
  const logDir = path.join(root, 'data', 'logs');
  const shellEntries = [];
  try {
    await fn({ root, sourceFlv, runtimeDir, logDir, roomId, mockUrl: mock.baseUrl, shellEntries });
  } finally {
    await cleanup(runtimeDir, shellEntries);
    await mock.close();
    mock = undefined;
  }
}

try {
  await scenario('core-kill-recovery', 987654401, async ({ runtimeDir, logDir, roomId, mockUrl, shellEntries }) => {
    const shell = await startShell(runtimeDir, logDir, roomId, mockUrl);
    shellEntries.push(shell);
    await waitRecording(runtimeDir, roomId);
    await waitForGrowth(path.join(runtimeDir, 'recordings'));
    const before = await readSession(runtimeDir);
    process.kill(before.backendPid, 'SIGKILL');
    const after = await waitFor('backend PID replacement', async () => {
      const session = await readSession(runtimeDir);
      return session.backendPid !== before.backendPid && isAlive(session.backendPid) ? session : false;
    }, 30_000);
    await waitFor('recording resumed after Core kill', async () => {
      const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
      return snapshot.rooms.some(room => room.roomId === roomId && room.recording);
    }, 30_000);
    await waitForGrowth(path.join(runtimeDir, 'recordings'));
    assert.equal(isAlive(before.backendPid), false);

    const duplicate = await startShell(runtimeDir, logDir, roomId, mockUrl);
    shellEntries.push(duplicate);
    await waitFor('duplicate shell exit', () => duplicate.child.exitCode !== null, 10_000);
    assert.equal(duplicate.child.exitCode, 0);
    assert.equal(isAlive(shell.child.pid), true);
    record('core-kill-recovery-and-duplicate-start', 'Core killed; gateway restarted it, recording resumed, duplicate shell was rejected', {
      previousBackendPid: before.backendPid, backendPid: after.backendPid,
    });
  });

  await scenario('ui-room-persists-core-restart', 987654406, async ({ runtimeDir, logDir, roomId, mockUrl, shellEntries }) => {
    const shell = await startShell(runtimeDir, logDir, roomId, mockUrl, [], false);
    shellEntries.push(shell);
    await waitFor('gateway session', () => readSession(runtimeDir), 30_000);
    const created = await apiRequest(runtimeDir, '/api/rooms', { method: 'POST', body: { roomId, autoRecord: true } });
    assert.equal(created.roomId, roomId);
    await waitRecording(runtimeDir, roomId);
    const before = await readSession(runtimeDir);
    process.kill(before.backendPid, 'SIGKILL');
    await waitFor('backend PID replacement', async () => {
      const session = await readSession(runtimeDir);
      return session.backendPid !== before.backendPid && isAlive(session.backendPid) ? session : false;
    }, 30_000);
    await waitFor('UI-created room restored', async () => {
      const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
      return snapshot.rooms.some(room => room.roomId === roomId && room.recording) ? snapshot : false;
    }, 30_000);
    const saved = JSON.parse(await fs.readFile(path.join(runtimeDir, 'rooms.json'), 'utf8'));
    assert.ok(saved.some(room => room.roomId === roomId && room.autoRecord === true));
    record('ui-room-persists-core-restart', 'Room created through UI API survived Core termination and automatic restore', {
      previousBackendPid: before.backendPid, backendPid: (await readSession(runtimeDir)).backendPid,
    });
  });

  await scenario('gateway-crash-recovery', 987654402, async ({ runtimeDir, logDir, roomId, mockUrl, shellEntries }) => {
    const shell = await startShell(runtimeDir, logDir, roomId, mockUrl);
    shellEntries.push(shell);
    await waitRecording(runtimeDir, roomId);
    await waitForGrowth(path.join(runtimeDir, 'recordings'));
    const before = await readSession(runtimeDir);
    process.kill(before.gatewayPid, 'SIGKILL');
    const after = await waitFor('gateway PID replacement', async () => {
      const session = await readSession(runtimeDir);
      return session.gatewayPid !== before.gatewayPid && isAlive(session.gatewayPid) ? session : false;
    }, 30_000);
    await waitFor('old backend cleanup', () => !isAlive(before.backendPid), 20_000);
    await waitFor('recording resumed after gateway kill', async () => {
      const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
      return snapshot.rooms.some(room => room.roomId === roomId && room.recording);
    }, 30_000);
    await waitForGrowth(path.join(runtimeDir, 'recordings'));
    record('gateway-crash-recovery', 'Gateway killed; shell restarted it, old backend cleaned up, recording resumed', {
      previousGatewayPid: before.gatewayPid, gatewayPid: after.gatewayPid, previousBackendPid: before.backendPid, backendPid: after.backendPid,
    });
  });

  await scenario('shell-crash-recovery', 987654403, async ({ runtimeDir, logDir, roomId, mockUrl, shellEntries }) => {
    const shell = await startShell(runtimeDir, logDir, roomId, mockUrl);
    shellEntries.push(shell);
    await waitRecording(runtimeDir, roomId);
    await waitForGrowth(path.join(runtimeDir, 'recordings'));
    const before = await readSession(runtimeDir);
    await stopProcess(shell, false);
    assert.equal(isAlive(before.gatewayPid), true);
    assert.equal(isAlive(before.backendPid), true);
    await waitForGrowth(path.join(runtimeDir, 'recordings'));
    const restarted = await startShell(runtimeDir, logDir, roomId, mockUrl);
    shellEntries.push(restarted);
    await waitFor('shell adoption', async () => {
      const session = await readSession(runtimeDir);
      return session.gatewayPid === before.gatewayPid && (await apiRequest(runtimeDir, '/api/snapshot')).rooms.length === 1;
    }, 30_000);
    record('shell-crash-recovery', 'Shell killed; gateway/Core survived and restarted shell adopted the same session', {
      gatewayPid: before.gatewayPid, backendPid: before.backendPid,
    });
  });

  await scenario('chinese-long-path-and-junction', 987654404, async ({ root, runtimeDir, logDir, roomId, mockUrl, shellEntries }) => {
    const longRuntime = path.join(root, '中文录制目录', 'a'.repeat(70), 'b'.repeat(70), 'runtime');
    assert.ok(longRuntime.length > 200);
    const outside = path.join(root, 'outside');
    await fs.mkdir(outside, { recursive: true });
    await fs.writeFile(path.join(outside, 'outside-secret.flv'), 'not-indexed');
    await fs.mkdir(path.join(longRuntime, 'recordings'), { recursive: true });
    await fs.symlink(outside, path.join(longRuntime, 'recordings', 'outside-junction'), 'junction');
    const shell = await startShell(longRuntime, logDir, roomId, mockUrl);
    shellEntries.push(shell);
    await waitRecording(longRuntime, roomId);
    await waitForGrowth(path.join(longRuntime, 'recordings'));
    const snapshot = await apiRequest(longRuntime, '/api/snapshot');
    assert.ok(snapshot.fileIndexStatus.rejectedLinks >= 1);
    assert.equal(snapshot.files.some(file => file.name.includes('outside-secret')), false);
    await apiRequest(longRuntime, `/api/rooms/${snapshot.rooms[0].id}/record`, { method: 'POST', body: { action: 'stop' } });
    const media = (await listMedia(path.join(longRuntime, 'recordings')))[0];
    const validation = await validateMedia(media.path);
    await stopProcess(shell, false);
    const session = await readSession(longRuntime);
    if (isAlive(session.gatewayPid)) await shutdownGateway(longRuntime);
    await waitFor('long-path gateway exit', async () => {
      if (!isAlive(session.gatewayPid)) return true;
      return fs.access(path.join(longRuntime, 'gateway-session.json')).then(() => false, () => true);
    }, 20_000);
    await waitFor('long-path backend exit', () => !isAlive(session.backendPid), 20_000);
    record('chinese-long-path-and-junction', `Recorded under ${longRuntime.length}-character Chinese path; junction target excluded; media decoded`, {
      pathLength: longRuntime.length, rejectedLinks: snapshot.fileIndexStatus.rejectedLinks, ...validation,
    });
  });

  await scenario('acl-write-failure-recovery', 987654405, async ({ runtimeDir, logDir, roomId, mockUrl, shellEntries }) => {
    const recordings = path.join(runtimeDir, 'recordings');
    await fs.mkdir(recordings, { recursive: true });
    const user = process.env.USERNAME;
    const shell = await startShell(runtimeDir, logDir, roomId, mockUrl, [], false);
    shellEntries.push(shell);
    await waitFor('gateway session before write denial', () => readSession(runtimeDir), 30_000);
    runSync('icacls.exe', [recordings, '/deny', `${user}:(W)`]);
    let room;
    try {
      room = await apiRequest(runtimeDir, '/api/rooms', { method: 'POST', body: { roomId, autoRecord: true } });
      await new Promise(resolve => setTimeout(resolve, 8000));
      assert.equal(isAlive(shell.child.pid), true);
      const session = await readSession(runtimeDir);
      assert.equal(isAlive(session.gatewayPid), true);
      const logText = (await Promise.all((await fs.readdir(logDir)).map(async name => {
        try { return await fs.readFile(path.join(logDir, name), 'utf8'); } catch { return ''; }
      }))).join('\n');
      assert.match(logText, /拒绝访问|denied|Unauthorized|硬盘空间|disk full|IOException|DirectoryNotFound|发生IO错误/i);
    } finally {
      runSync('icacls.exe', [recordings, '/remove:d', user]);
    }
    await waitFor('recording recovered after ACL restore', async () => {
      const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
      return snapshot.rooms.some(item => item.roomId === roomId && item.recording);
    }, 15_000).catch(async () => {
      await apiRequest(runtimeDir, `/api/rooms/${room.id}/record`, { method: 'POST', body: { action: 'start' } });
      return waitFor('manual recording recovery', async () => {
        const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
        return snapshot.rooms.some(item => item.roomId === roomId && item.recording);
      }, 20_000);
    });
    await waitForGrowth(recordings);
    record('acl-write-failure-recovery', 'Write-denied recordings directory produced explicit I/O failure without killing gateway; recording recovered after ACL restore');
  });

} catch (error) {
  checks.push({ name: 'fault-suite', status: 'FAIL', detail: error.stack || String(error) });
  console.error(error);
} finally {
  for (const entry of [...processes].reverse()) await stopProcess(entry, false).catch(() => {});
  await mock?.close().catch(() => {});
  const result = {
    status: checks.some(check => check.status === 'FAIL') ? 'FAIL' : 'PASS',
    scope: '0.4.1 isolated recording fault injection',
    realBilibiliVerified: false,
    realBilibiliStatus: 'WAITING_FOR_USER_AUTHORIZATION',
    startedAt,
    finishedAt: new Date().toISOString(),
    checks,
  };
  await fs.mkdir(logRoot, { recursive: true });
  await fs.writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Evidence: ${resultPath}`);
  if (result.status !== 'PASS') process.exitCode = 1;
}
