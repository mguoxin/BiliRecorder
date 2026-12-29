import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { FileIndex } from '../src/file-index.js';
import { ProductDatabase } from '../src/product-db.js';
import { ProductService } from '../src/product-service.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ffmpeg = process.env.BIRECORDER_FFMPEG || path.join(repoRoot, 'project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/ffmpeg/ffmpeg.exe');
const mediaCli = path.join(repoRoot, 'project/birecorder-media/media-cli.mjs');
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

async function makeSource(filePath) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await execFileAsync(ffmpeg, [
    '-n', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', filePath,
  ], { windowsHide: true });
  const old = new Date(Date.now() - 120_000);
  await fs.utimes(filePath, old, old);
}

async function fixture(t, { mediaCliOverride = mediaCli } = {}) {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-phase2-'));
  const service = new ProductService({
    runtimeDir,
    workDir: path.join(runtimeDir, 'recordings'),
    appVersion: '0.6.0-test',
    mediaCliPath: mediaCliOverride,
    ffmpegPath: ffmpeg,
  });
  await service.ready();
  service.updateSettings({ autoRemux: false, remuxStabilityMs: 0, remuxRetryBaseDelayMs: 100, remuxMaxAttempts: 2 });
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

test('VACUUM INTO backup is consistent, hashed and refuses to overwrite an existing destination', async (t) => {
  const { runtimeDir, service } = await fixture(t);
  service.updateSettings({ autoRemux: false });
  service.upsertRoomFromCore({ platformRoomId: 3101, displayName: '备份测试', title: '备份', autoRecord: false, quality: '原画' });
  const backupDir = path.join(runtimeDir, 'backups');
  const backup = service.backupDatabase(path.join(backupDir, 'birecorder-v1.db'));
  assert.equal(backup.integrity, 'ok');
  assert.equal(backup.schemaVersion, 1);
  assert.equal(backup.sha256, sha256(await fs.readFile(backup.path)));
  assert.equal(backup.sizeBytes, (await fs.stat(backup.path)).size);
  for (const table of ['live_rooms', 'recording_history', 'media_artifacts', 'remux_jobs', 'notifications', 'application_settings', 'schema_migrations']) {
    assert.ok(backup.tables.includes(table), `backup missing ${table}`);
  }
  await assert.rejects(async () => service.backupDatabase(backup.path), error => error.code === 'BACKUP_TARGET_EXISTS');
  const restoredRuntime = path.join(runtimeDir, 'restored');
  await fs.mkdir(restoredRuntime, { recursive: true });
  await fs.copyFile(backup.path, path.join(restoredRuntime, 'birecorder.db'));
  const restored = new ProductService({ runtimeDir: restoredRuntime, workDir: path.join(runtimeDir, 'recordings'), appVersion: '0.6.0-test' });
  await restored.ready();
  try {
    assert.equal(restored.getRoomByPlatformId(3101)?.displayName, '备份测试');
    assert.equal(restored.db.get('PRAGMA integrity_check')?.integrity_check, 'ok');
  } finally {
    await restored.close();
  }
});

test('database with a newer schema version is rejected without migration or write', async (t) => {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-phase2-version-'));
  t.after(async () => { await fs.rm(runtimeDir, { recursive: true, force: true }); });
  const first = new ProductDatabase(runtimeDir);
  first.open();
  first.run("INSERT INTO schema_migrations(version, name, checksum, applied_at) VALUES (99, 'future', 'x', ?)", new Date().toISOString());
  first.close();
  const rejected = new ProductDatabase(runtimeDir);
  assert.throws(() => rejected.open(), error => error.code === 'DB_VERSION_TOO_NEW');
  try { rejected.close(); } catch { /* handle was never opened */ }
});

test('unified repair job_type writes verified repair_output and keeps the original byte-identical', async (t) => {
  const { service, index } = await fixture(t);
  await index.initialize();
  const sourcePath = path.join(service.workDir, '6006-修复队列', 'repair_001.mkv');
  await makeSource(sourcePath);
  const sourceHash = sha256(await fs.readFile(sourcePath));
  await service.reconcileArtifacts(await index.scan());
  const artifact = service.listArtifacts({ query: 'repair_001.mkv' })[0];
  assert.ok(artifact);
  const { job, created } = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, jobType: 'repair', requestId: 'repair-1' });
  assert.equal(created, true);
  assert.equal(job.type, 'repair');
  const again = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, jobType: 'repair', requestId: 'repair-1' });
  assert.equal(again.created, false);
  assert.equal(again.job.id, job.id);
  const done = await waitForJob(service, job.id, ['Completed', 'Failed'], 60_000);
  assert.equal(done.state, 'Completed', JSON.stringify(done.error));
  const output = service.getArtifact(done.outputArtifactId);
  assert.equal(output.role, 'repair_output');
  assert.equal(output.source, 'repair');
  assert.equal(output.integrity.state, 'verified');
  assert.equal(output.checksumVerified, true);
  assert.notEqual(output.path, sourcePath);
  assert.equal(sha256(await fs.readFile(sourcePath)), sourceHash);
  assert.equal(sha256(await fs.readFile(output.path)), output.integrity.value);
});

test('ENOSPC schedules retry with disk_low notification and never touches the source', async (t) => {
  const fakeRuntime = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-phase2-fakecli-'));
  t.after(async () => { await fs.rm(fakeRuntime, { recursive: true, force: true }); });
  const fakeCli = path.join(fakeRuntime, 'fake-media-cli.mjs');
  await fs.writeFile(fakeCli, [
    "process.stdout.write(JSON.stringify({ status: 'failed', error: { code: 'ENOSPC', message: 'no space left on device' } }));",
    'process.exit(5);',
  ].join('\n'), 'utf8');
  const { service, index } = await fixture(t, { mediaCliOverride: fakeCli });
  await index.initialize();
  const sourcePath = path.join(service.workDir, '7007-空间不足', 'space_001.mkv');
  await makeSource(sourcePath);
  const sourceHash = sha256(await fs.readFile(sourcePath));
  await service.reconcileArtifacts(await index.scan());
  const artifact = service.listArtifacts({ query: 'space_001.mkv' })[0];
  const { job } = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId: 'enospc-1' });
  const pending = await waitForJob(service, job.id, ['RetryPending', 'Failed'], 30_000);
  assert.equal(pending.state, 'RetryPending', JSON.stringify(pending.error));
  assert.equal(pending.error.code, 'ENOSPC');
  const notes = service.listNotifications({}).notifications;
  assert.ok(notes.some(item => item.kind === 'disk_low' && item.payload?.jobId === job.id));
  assert.equal(sha256(await fs.readFile(sourcePath)), sourceHash);
  assert.ok(await fs.stat(sourcePath));
  const cancelled = service.remuxQueue.cancelJob(job.id);
  assert.equal(cancelled.state, 'Cancelled');
});

test('crash recovery A verifies already-published output without rerunning, C fails safely when source is gone', async (t) => {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-phase2-recover-'));
  const workDir = path.join(runtimeDir, 'recordings');
  const options = { runtimeDir, workDir, appVersion: '0.6.0-test', mediaCliPath: mediaCli, ffmpegPath: ffmpeg };
  const index = new FileIndex(workDir);
  let service = new ProductService(options);
  t.after(async () => {
    try { await service.close(); } catch { /* already closed */ }
    await fs.rm(runtimeDir, { recursive: true, force: true });
  });
  await service.ready();
  service.updateSettings({ autoRemux: false, remuxStabilityMs: 0, remuxMaxAttempts: 2 });
  await index.initialize();
  const sourcePath = path.join(workDir, '8008-崩溃恢复', 'recover_a.mkv');
  await makeSource(sourcePath);
  const sourceHash = sha256(await fs.readFile(sourcePath));
  await service.reconcileArtifacts(await index.scan());
  const artifact = service.listArtifacts({ query: 'recover_a.mkv' })[0];
  const { job } = await service.remuxQueue.enqueueManual({ sourceArtifactId: artifact.id, container: 'mp4', requestId: 'recover-a' });
  const done = await waitForJob(service, job.id, ['Completed', 'Failed']);
  assert.equal(done.state, 'Completed', JSON.stringify(done.error));
  service.db.run("UPDATE remux_jobs SET state='Running', output_artifact_id=NULL, finished_at=NULL, verified_at=NULL WHERE id=?", job.id);
  await service.close();

  service = new ProductService({ ...options });
  await service.ready();
  try {
    const recovered = await waitForJob(service, job.id, ['Completed', 'Failed']);
    assert.equal(recovered.state, 'Completed', JSON.stringify(recovered.error));
    assert.ok(recovered.outputArtifactId);
    assert.equal(recovered.attempt.count, 1, 'published output recovery must not rerun ffmpeg');
    assert.equal(sha256(await fs.readFile(sourcePath)), sourceHash);
    assert.equal(service.getArtifact(recovered.outputArtifactId).checksumVerified, true);

    const missingPath = path.join(workDir, '8008-崩溃恢复', 'recover_c.mkv');
    await makeSource(missingPath);
    await service.reconcileArtifacts(await index.scan());
    const second = service.listArtifacts({ query: 'recover_c.mkv' })[0];
    const created = await service.remuxQueue.enqueueManual({ sourceArtifactId: second.id, container: 'mp4', requestId: 'recover-c' });
    service.db.run("UPDATE remux_jobs SET state='Running', attempt_count=1, started_at=? WHERE id=?", new Date().toISOString(), created.job.id);
    await service.close();
    await fs.unlink(missingPath);
    service = new ProductService({ ...options });
    await service.ready();
    const failed = service.getJob(created.job.id);
    assert.equal(failed.state, 'Failed');
    assert.equal(failed.error.code, 'SOURCE_MISSING');
  } finally {
    await service.close();
  }
});