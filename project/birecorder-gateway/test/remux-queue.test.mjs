import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { BackendHostFileOps } from '../src/file-ops.js';
import { FileIndex } from '../src/file-index.js';
import { ProductService } from '../src/product-service.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ffmpeg = process.env.BIRECORDER_FFMPEG || path.join(repoRoot, 'project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/ffmpeg/ffmpeg.exe');
const mediaCli = path.join(repoRoot, 'project/birecorder-media/media-cli.mjs');
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

async function makeSource(filePath, { oldMtime = true } = {}) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await execFileAsync(ffmpeg, [
    '-n', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', filePath,
  ], { windowsHide: true });
  if (oldMtime) {
    const old = new Date(Date.now() - 120_000);
    await fs.utimes(filePath, old, old);
  }
}

async function fixture(t) {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-remux-'));
  const service = new ProductService({
    runtimeDir,
    workDir: path.join(runtimeDir, 'recordings'),
    appVersion: '0.6.0-test',
    mediaCliPath: mediaCli,
    ffmpegPath: ffmpeg,
  });
  await service.ready();
  service.updateSettings({ autoRemux: true, remuxStabilityMs: 0, remuxRetryBaseDelayMs: 100, remuxMaxAttempts: 2 });
  t.after(async () => {
    await service.close();
    await fs.rm(runtimeDir, { recursive: true, force: true });
  });
  return { runtimeDir, service, index: new FileIndex(path.join(runtimeDir, 'recordings')) };
}

async function waitForJob(service, id, states, timeoutMs = 90_000) {
  await service.remuxQueue.tick().catch(() => {});
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = service.getJob(id);
    if (states.includes(job?.state)) return job;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(`job ${id} did not reach ${states.join('/')}; last=${JSON.stringify(service.getJob(id))}`);
}

test('manual remux produces independently verified MP4, preserves source and deduplicates repeated requests', async (t) => {
  const { service, index } = await fixture(t);
  await index.initialize();
  const sourcePath = path.join(service.workDir, '1001-主播', 'source_001.mkv');
  await makeSource(sourcePath);
  const sourceHash = sha256(await fs.readFile(sourcePath));
  await service.reconcileArtifacts(await index.scan());
  const artifact = service.listArtifacts({ query: 'source_001.mkv' })[0];
  assert.ok(artifact);
  assert.equal(artifact.integrity.state, 'unverified');

  const requestId = 'req-manual-1';
  const { job, created } = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId });
  assert.equal(created, true);
  const duplicate = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId });
  assert.equal(duplicate.created, false);
  assert.equal(duplicate.job.id, job.id);
  await assert.rejects(
    service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId: 'req-manual-2' }),
    error => error.code === 'JOB_EXISTS' && error.statusCode === 409,
  );

  const done = await waitForJob(service, job.id, ['Completed', 'Failed']);
  assert.equal(done.state, 'Completed', JSON.stringify(done.error));
  assert.equal(done.outputContainer, 'mp4');
  assert.equal(done.attempt.count, 1);
  assert.ok(done.outputArtifactId);
  const output = service.getArtifact(done.outputArtifactId);
  assert.equal(output.role, 'remux_output');
  assert.equal(output.integrity.state, 'verified');
  assert.equal(output.checksumVerified, true);
  const outputBytes = await fs.readFile(output.path);
  assert.equal(sha256(outputBytes), output.integrity.value);
  assert.equal(sha256(await fs.readFile(sourcePath)), sourceHash, 'original recording must remain byte-identical');
  assert.notEqual(output.path, sourcePath);
  const checks = service.db.all("SELECT * FROM integrity_checks WHERE artifact_id=? AND check_type='remux_manifest'", output.id);
  assert.equal(checks.length, 1);
  assert.equal(checks[0].result, 'verified');
  assert.ok(service.listNotifications({}).notifications.some(item => item.kind === 'remux_completed'));
  assert.throws(() => service.remuxQueue.retryJob(job.id), error => error.code === 'INVALID_STATE_TRANSITION');
});

test('MP4 remux failure falls back to MKV without re-encoding and preserves the source', async (t) => {
  const { service, runtimeDir, index } = await fixture(t);
  await index.initialize();
  const sourceDir = path.join(service.workDir, '1002-回退测试');
  await fs.mkdir(sourceDir, { recursive: true });
  const sourcePath = path.join(sourceDir, 'fallback_001.flv');
  await execFileAsync(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=2',
    '-c:v', 'flv', '-c:a', 'libmp3lame', '-shortest', sourcePath,
  ], { windowsHide: true });
  const old = new Date(Date.now() - 120_000);
  await fs.utimes(sourcePath, old, old);
  const sourceHash = sha256(await fs.readFile(sourcePath));
  await service.reconcileArtifacts(await index.scan());
  const artifact = service.listArtifacts({ query: 'fallback_001.flv' })[0];
  assert.ok(artifact);
  const { job } = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId: 'fallback-test' });
  const done = await waitForJob(service, job.id, ['Completed', 'Failed']);
  assert.equal(done.state, 'Completed', JSON.stringify(done.error));
  assert.equal(done.outputContainer, 'mkv');
  const output = service.getArtifact(done.outputArtifactId);
  assert.equal(output.role, 'remux_output');
  assert.equal(output.integrity.state, 'verified');
  assert.equal(path.extname(output.path), '.mkv');
  assert.equal(sha256(await fs.readFile(sourcePath)), sourceHash, 'original FLV must remain byte-identical');
  const logText = await fs.readFile(path.join(runtimeDir, 'remux-logs', `${job.id}.log`), 'utf8');
  assert.match(logText, /mp4 failure .*retrying with MKV remux without re-encoding/);
});

test('auto remux is triggered only after the recording session ends and keeps the source on corrupt input', async (t) => {
  const { service, index } = await fixture(t);
  await index.initialize();
  const room = service.upsertRoomFromCore({ platformRoomId: 2002, displayName: '自动封装测试', title: '自动封装', autoRecord: true, quality: '原画' });
  const started = service.startObservedSession(room);
  const livePath = path.join(service.workDir, '2002-自动封装测试', 'live_001.mkv');
  await makeSource(livePath, { oldMtime: false });
  await service.reconcileArtifacts(await index.scan({ activeRoomIds: [2002] }));
  let linked = service.listArtifacts({ historyId: started.historyId }).filter(item => item.role === 'original_segment');
  assert.equal(linked.length, 1);
  await assert.rejects(
    service.remuxQueue.enqueueManual({ sourceArtifactId: linked[0].id, container: 'mp4', requestId: 'active-test' }),
    error => error.code === 'ARTIFACT_ACTIVE',
  );
  service.finalizeSession(room.id, { status: 'completed', stopReason: 'core_stop' });
  await new Promise(resolve => setTimeout(resolve, 30));
  const jobs = service.listJobs({ historyId: started.historyId });
  assert.equal(jobs.length, 1);
  assert.ok(['Pending', 'Running', 'Verifying', 'Completed'].includes(jobs[0].state));
  const done = await waitForJob(service, jobs[0].id, ['Completed', 'Failed']);
  assert.equal(done.state, 'Completed', JSON.stringify(done.error));
  assert.ok(await fs.stat(livePath));

  const corruptRoom = service.upsertRoomFromCore({ platformRoomId: 2003, displayName: '损坏测试', title: '损坏', autoRecord: false, quality: '原画' });
  const corruptDir = path.join(service.workDir, '2003-损坏测试');
  await fs.mkdir(corruptDir, { recursive: true });
  const corruptPath = path.join(corruptDir, 'corrupt_001.flv');
  const corruptBytes = Buffer.from('not-media');
  await fs.writeFile(corruptPath, corruptBytes);
  const old = new Date(Date.now() - 120_000);
  await fs.utimes(corruptPath, old, old);
  await service.reconcileArtifacts(await index.scan());
  const corrupt = service.listArtifacts({ query: 'corrupt_001.flv' })[0];
  const failed = await service.remuxQueue.enqueueManual({ sourceArtifactId: corrupt.id, container: 'mp4', requestId: 'corrupt-test' });
  const failedJob = await waitForJob(service, failed.job.id, ['Failed', 'Completed']);
  assert.equal(failedJob.state, 'Failed');
  assert.ok(failedJob.error?.code);
  assert.deepEqual(await fs.readFile(corruptPath), corruptBytes, 'corrupt source must be preserved untouched');
  assert.equal(service.getArtifact(corrupt.id).integrity.state, 'unverified');
  assert.ok(corruptRoom.id);
});

test('file-closed-check gate defers remux while a writer holds the source and runs after it closes', async (t) => {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-remux-probe-'));
  const workDir = path.join(runtimeDir, 'recordings');
  const fileOps = new BackendHostFileOps();
  const service = new ProductService({
    runtimeDir, workDir, appVersion: '0.6.0-test', mediaCliPath: mediaCli, ffmpegPath: ffmpeg,
    fileClosedCheck: async sourcePath => (await fileOps.checkClosed({ path: sourcePath, root: workDir })).closed === true,
  });
  await service.ready();
  service.updateSettings({ autoRemux: true, remuxStabilityMs: 0, remuxRetryBaseDelayMs: 100, remuxMaxAttempts: 2 });
  t.after(async () => {
    await service.close();
    await fs.rm(runtimeDir, { recursive: true, force: true });
  });
  const index = new FileIndex(workDir);
  await index.initialize();
  const sourcePath = path.join(workDir, '3003-写入检测', 'held_001.mkv');
  await makeSource(sourcePath);
  await service.reconcileArtifacts(await index.scan());
  const artifact = service.listArtifacts({ query: 'held_001.mkv' })[0];
  const fd = fsSync.openSync(sourcePath, 'r+');
  try {
    const { job } = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId: 'held-writer' });
    await service.remuxQueue.tick();
    await new Promise(resolve => setTimeout(resolve, 200));
    const pending = service.getJob(job.id);
    assert.equal(pending.state, 'Pending');
    assert.equal(pending.attempt.count, 0);
    const logText = await fs.readFile(path.join(runtimeDir, 'remux-logs', `${job.id}.log`), 'utf8');
    assert.match(logText, /file still held by writer/);
    fsSync.closeSync(fd);
    const done = await waitForJob(service, job.id, ['Completed', 'Failed']);
    assert.equal(done.state, 'Completed', JSON.stringify(done.error));
    assert.equal(done.attempt.count, 1);
  } finally {
    try { fsSync.closeSync(fd); } catch { /* already closed */ }
  }
});

test('pending job can be cancelled and manually retried to verified completion', async (t) => {
  const { service, index } = await fixture(t);
  await index.initialize();
  const sourcePath = path.join(service.workDir, '4004-取消重试', 'cancel_001.mkv');
  await makeSource(sourcePath);
  await service.reconcileArtifacts(await index.scan());
  const artifact = service.listArtifacts({}).find(item => item.name === 'cancel_001.mkv');
  assert.ok(artifact);
  const { job } = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId: 'cancel-retry' });
  const cancelled = service.remuxQueue.cancelJob(job.id);
  assert.equal(cancelled.state, 'Cancelled');
  assert.equal(cancelled.error.code, 'USER_CANCELLED');
  assert.throws(() => service.remuxQueue.cancelJob(job.id), error => error.code === 'INVALID_STATE_TRANSITION');
  const retried = service.remuxQueue.retryJob(job.id);
  assert.equal(retried.state, 'RetryPending');
  const done = await waitForJob(service, job.id, ['Completed', 'Failed']);
  assert.equal(done.state, 'Completed', JSON.stringify(done.error));
  assert.equal(done.attempt.count, 1);
  assert.ok(await fs.stat(sourcePath));
});

test('restart recovers an interrupted Running job to RetryPending and completes without touching source', async (t) => {
  const { runtimeDir, service, index } = await fixture(t);
  await index.initialize();
  const sourcePath = path.join(service.workDir, '5005-中断恢复', 'resume_001.mkv');
  await makeSource(sourcePath);
  const sourceHash = sha256(await fs.readFile(sourcePath));
  await service.reconcileArtifacts(await index.scan());
  const artifact = service.listArtifacts({}).find(item => item.name === 'resume_001.mkv');
  assert.ok(artifact);
  const { job } = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId: 'resume-one' });
  service.db.run("UPDATE remux_jobs SET state='Running', attempt_count=1, started_at=? WHERE id=?", new Date().toISOString(), job.id);
  await service.close();

  const reopened = new ProductService({
    runtimeDir, workDir: path.join(runtimeDir, 'recordings'), appVersion: '0.6.0-test',
    mediaCliPath: mediaCli, ffmpegPath: ffmpeg,
  });
  await reopened.ready();
  try {
    const recovered = reopened.getJob(job.id);
    assert.ok(['RetryPending', 'Pending', 'Running', 'Verifying', 'Completed'].includes(recovered.state), recovered.state);
    const done = await waitForJob(reopened, job.id, ['Completed', 'Failed'], 60_000);
    assert.equal(done.state, 'Completed', JSON.stringify(done.error));
    assert.equal(done.attempt.count, 2);
    assert.equal(sha256(await fs.readFile(sourcePath)), sourceHash);
  } finally {
    await reopened.close();
  }
});