import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startMockBilibili } from '../../stage-3/integration/mock-bilibili.js';
import {
  apiRequest, generateFlv, isAlive, listMedia, logRoot, makeRunRoot, observeMediaGrowth, readSession,
  runSync, shellArgs, shellExe, shutdownGateway, startProcess, stopProcess, validateMedia,
  waitFor, waitForGrowth,
} from './harness.mjs';

const durationSeconds = Number(process.env.SOAK_SECONDS || 86400);
assert.ok(Number.isInteger(durationSeconds) && durationSeconds >= 60, 'SOAK_SECONDS must be an integer >= 60.');
const roomId = 987654500;
const startedAt = new Date().toISOString();
const runId = `soak-${startedAt.replace(/[:.]/g, '-')}`;
const runRoot = await makeRunRoot(runId);
const runtimeDir = path.join(runRoot, 'data', 'runtime');
const logDir = path.join(runRoot, 'data', 'logs');
const sourceFlv = path.join(runRoot, 'source.flv');
const resultPath = path.join(logRoot, `${runId}-result.json`);
const progressPath = path.join(logRoot, `${runId}-progress.json`);
const processes = [];
const events = [];
const failures = [];
let samples = 0;
let maxBytes = 0;
let totalBytes = 0;
let observedFiles = 0;
let mediaState = new Map();
let lastGrowthAt = Date.now();
let mock;
const metrics = [];
const fastDisruptions = process.env.SOAK_FAST_DISRUPTIONS === '1';

function sampleProcessMetrics(pidList) {
  const script = [
    '$ids = @($env:BREC_PIDS.Split(\',\') | Where-Object { $_ -match \'^[0-9]+$\' })',
    '$result = foreach ($id in $ids) {',
    '  $p = Get-Process -Id ([int]$id) -ErrorAction SilentlyContinue',
    '  if ($p) {',
    '    $c = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue',
    '    [pscustomobject]@{ pid=[int]$id; name=$p.ProcessName; cpuSeconds=if($null -ne $p.CPU){[math]::Round([double]$p.CPU,2)}else{0}; workingSetBytes=[int64]$p.WorkingSet64; privateBytes=[int64]$p.PrivateMemorySize64; readBytes=if($c){[int64]$c.ReadTransferCount}else{0}; writeBytes=if($c){[int64]$c.WriteTransferCount}else{0} }',
    '  }',
    '}',
    '$result | ConvertTo-Json -Compress',
  ].join('\n');
  try {
    const stdout = runSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, BREC_PIDS: pidList.join(','), PSModulePath: '' },
    }).stdout.trim();
    const parsed = JSON.parse(stdout || '[]');
    return Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
  } catch (error) {
    return [{ error: error.message }];
  }
}

function logEvent(type, data = {}) {
  const event = { at: new Date().toISOString(), type, ...data };
  events.push(event);
  console.log(`[EVENT] ${type} ${JSON.stringify(data)}`);
}

async function persist(status, extra = {}) {
  const value = {
    status, scope: process.env.SOAK_SCOPE || '0.5.1 real 24-hour synthetic-stream soak',
    realBilibiliVerified: false, realBilibiliStatus: 'WAITING_FOR_USER_AUTHORIZATION',
    startedAt, updatedAt: new Date().toISOString(), requestedSeconds: durationSeconds,
    elapsedSeconds: Math.round((Date.now() - Date.parse(startedAt)) / 1000),
    runRoot, samples, maxBytes, totalBytes, observedFiles, lastGrowthAt: new Date(lastGrowthAt).toISOString(),
    conditions: { fastDisruptions, sampleIntervalMs: Number(process.env.SOAK_SAMPLE_INTERVAL_MS || (fastDisruptions ? 10000 : 30000)), sourceSeconds: Number(process.env.SOAK_SOURCE_SECONDS || 300) },
    events, failures, metrics, ...extra,
  };
  await fs.writeFile(progressPath, `${JSON.stringify(value, null, 2)}\n`);
  if (status !== 'RUNNING') await fs.writeFile(resultPath, `${JSON.stringify(value, null, 2)}\n`);
}

async function startShell() {
  const entry = await startProcess('soak-shell', shellExe, shellArgs(runtimeDir, logDir, roomId, mock.baseUrl));
  processes.push(entry);
  return entry;
}

async function waitRecording() {
  return waitFor('recording after disruption', async () => {
    const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
    return snapshot.rooms.some(room => room.roomId === roomId && room.recording);
  }, 45_000);
}

try {
  await fs.mkdir(logDir, { recursive: true });
  await generateFlv(sourceFlv, Number(process.env.SOAK_SOURCE_SECONDS || 300));
  mock = await startMockBilibili({ flvFile: sourceFlv, roomId, loop: true });
  let shell = await startShell();
  await waitFor('gateway session', () => readSession(runtimeDir), 45_000);
  await waitRecording();
  await waitForGrowth(path.join(runtimeDir, 'recordings'));
  const initialMedia = await listMedia(path.join(runtimeDir, 'recordings'));
  mediaState = observeMediaGrowth(initialMedia).previous;
  maxBytes = initialMedia[0]?.size || 0;
  totalBytes = initialMedia.reduce((sum, file) => sum + file.size, 0);
  observedFiles = initialMedia.length;
  logEvent('soak-started', { durationSeconds, gatewayPid: (await readSession(runtimeDir)).gatewayPid });
  await persist('RUNNING');

  const deadline = Date.now() + durationSeconds * 1000;
  const sampleIntervalMs = Number(process.env.SOAK_SAMPLE_INTERVAL_MS || (fastDisruptions ? 10000 : 30000));
  const disruptions = (fastDisruptions
    ? [{ at: 15, type: 'network' }, { at: 30, type: 'shell' }, { at: 45, type: 'core' }, { at: 60, type: 'gateway' }, { at: 75, type: 'network' }]
    : [
      { at: 3600, type: 'network' }, { at: 7200, type: 'shell' },
      { at: 14400, type: 'core' }, { at: 21600, type: 'gateway' },
      { at: 43200, type: 'network' }, { at: 64800, type: 'core' },
    ]).filter(item => item.at < durationSeconds);
  let nextDisruption = 0;

  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, Math.min(sampleIntervalMs, deadline - Date.now())));
    samples += 1;
    const elapsedSeconds = Math.round((Date.now() - Date.parse(startedAt)) / 1000);
    try {
      const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
      const media = await listMedia(path.join(runtimeDir, 'recordings'));
      const observed = observeMediaGrowth(media, mediaState);
      mediaState = observed.previous;
      if (observed.grew) lastGrowthAt = Date.now();
      maxBytes = media.reduce((largest, file) => Math.max(largest, file.size), maxBytes);
      totalBytes = observed.totalBytes;
      observedFiles = media.length;
      const session = await readSession(runtimeDir);
      const size = media[0]?.size || 0;
      if (!snapshot.rooms.some(room => room.roomId === roomId && room.recording)) {
        failures.push({ at: new Date().toISOString(), type: 'recording-not-active', elapsedSeconds });
      }
      if (!isAlive(session.gatewayPid) || !isAlive(session.backendPid)) {
        failures.push({ at: new Date().toISOString(), type: 'process-not-alive', elapsedSeconds, session });
      }
      if (Date.now() - lastGrowthAt > 15 * 60_000) {
        failures.push({ at: new Date().toISOString(), type: 'media-growth-stalled', elapsedSeconds, maxBytes, totalBytes, observedFiles });
      }
      const pids = [shell.child.pid, session.gatewayPid, session.backendPid].filter(Boolean);
      const processMetrics = sampleProcessMetrics(pids);
      metrics.push({
        at: new Date().toISOString(), elapsedSeconds, pids,
        processCount: processMetrics.filter(item => !item.error).length,
        processes: processMetrics,
        diskFreeBytes: snapshot.status?.disk?.freeBytes ?? null,
        recordingRooms: snapshot.rooms?.filter(room => room.recording).map(room => room.roomId) ?? [],
        remuxStates: Array.isArray(snapshot.remuxJobs)
          ? snapshot.remuxJobs.map(job => ({ id: job.id, state: job.state }))
          : undefined,
      });
      logEvent('sample', { elapsedSeconds, fileCount: media.length, size, totalBytes: observed.totalBytes, newFiles: observed.newFiles, grew: observed.grew, gatewayPid: session.gatewayPid, backendPid: session.backendPid, processCount: processMetrics.filter(item => !item.error).length });
    } catch (error) {
      failures.push({ at: new Date().toISOString(), type: 'sample-failed', elapsedSeconds, message: error.message });
      logEvent('sample-failed', { elapsedSeconds, message: error.message });
    }

    while (nextDisruption < disruptions.length && elapsedSeconds >= disruptions[nextDisruption].at) {
      const disruption = disruptions[nextDisruption++];
      try {
        if (disruption.type === 'network') {
          await fetch(`${mock.baseUrl}/__pause`, { method: 'POST' });
          await new Promise(resolve => setTimeout(resolve, 5000));
          await fetch(`${mock.baseUrl}/__resume`, { method: 'POST' });
        } else if (disruption.type === 'shell') {
          await stopProcess(shell, false);
          shell = await startShell();
        } else if (disruption.type === 'core') {
          const before = await readSession(runtimeDir);
          process.kill(before.backendPid, 'SIGKILL');
          await waitFor('Core restart', async () => {
            const after = await readSession(runtimeDir);
            return after.backendPid !== before.backendPid && isAlive(after.backendPid);
          }, 45_000);
        } else if (disruption.type === 'gateway') {
          const before = await readSession(runtimeDir);
          process.kill(before.gatewayPid, 'SIGKILL');
          await waitFor('gateway restart', async () => {
            const after = await readSession(runtimeDir);
            return after.gatewayPid !== before.gatewayPid && isAlive(after.gatewayPid);
          }, 45_000);
        }
        await waitRecording();
        await waitForGrowth(path.join(runtimeDir, 'recordings'), 1000, 30_000);
        logEvent('disruption-recovered', { type: disruption.type, atSeconds: disruption.at });
      } catch (error) {
        failures.push({ at: new Date().toISOString(), type: 'disruption-failed', disruption: disruption.type, message: error.message });
        logEvent('disruption-failed', { type: disruption.type, message: error.message });
      }
    }
    await persist('RUNNING');
  }

  const snapshot = await apiRequest(runtimeDir, '/api/snapshot');
  await apiRequest(runtimeDir, `/api/rooms/${snapshot.rooms[0].id}/record`, { method: 'POST', body: { action: 'stop' } });
  const media = (await listMedia(path.join(runtimeDir, 'recordings')))[0];
  const validation = await validateMedia(media.path);
  const unexpected = mock.requests.filter(item => ![
    '/x/web-interface/nav', '/xlive/web-room/v1/index/getInfoByRoom', '/xlive/web-room/v1/index/getDanmuInfo',
    '/xlive/web-room/v2/index/getRoomPlayInfo', '/synthetic.flv', '/__pause', '/__resume',
  ].includes(item.path));
  assert.deepEqual(unexpected, []);
  logEvent('soak-finished', { samples, maxBytes, ...validation });
  await persist(failures.length ? 'FAIL' : 'PASS', { validation, mockRequestCount: mock.requests.length, unexpectedRoutes: unexpected });
} catch (error) {
  failures.push({ at: new Date().toISOString(), type: 'fatal', message: error.stack || String(error) });
  await persist('FAIL');
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    if (mock && await fs.access(path.join(runtimeDir, 'gateway-session.json')).then(() => true, () => false)) {
      const session = await readSession(runtimeDir);
      if (isAlive(session.gatewayPid)) await shutdownGateway(runtimeDir);
    }
  } catch {}
  for (const entry of [...processes].reverse()) await stopProcess(entry, false).catch(() => {});
  await mock?.close().catch(() => {});
}
