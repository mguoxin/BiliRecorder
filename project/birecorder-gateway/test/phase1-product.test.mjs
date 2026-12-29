import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FileIndex } from '../src/file-index.js';
import { ProductDatabase } from '../src/product-db.js';
import { ProductService } from '../src/product-service.js';
import { UiAdapter } from '../src/ui-adapter.js';
import { startMockBackend } from './mock-backend.js';

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

async function tempDir(t, prefix = 'birecorder-phase1-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  return dir;
}

async function productFixture(t) {
  const runtimeDir = await tempDir(t);
  const service = new ProductService({
    runtimeDir,
    workDir: path.join(runtimeDir, 'recordings'),
    appVersion: '0.6.0-test',
  });
  await service.ready();
  service.updateSettings({ autoRemux: false, remuxStabilityMs: 0 });
  t.after(async () => {
    await service.close();
    await fs.rm(runtimeDir, { recursive: true, force: true });
  });
  return { runtimeDir, service };
}

test('SQLite schema migrates idempotently with WAL and all seven product entities', async (t) => {
  const { runtimeDir, service } = await productFixture(t);
  assert.equal(service.db.get('PRAGMA journal_mode')?.journal_mode, 'wal');
  const tables = service.db.all("SELECT name FROM sqlite_master WHERE type='table'").map(row => row.name);
  for (const table of ['live_rooms', 'recording_sessions', 'recording_history', 'media_artifacts',
    'remux_jobs', 'notifications', 'application_settings', 'integrity_checks', 'schema_migrations']) {
    assert.ok(tables.includes(table), `missing table ${table}`);
  }
  const migration = service.db.get('SELECT * FROM schema_migrations WHERE version=1');
  assert.equal(migration.name, 'dplus-v1-product-core');
  assert.equal(migration.checksum.length, 64);
  await service.close();
  const again = new ProductService({ runtimeDir, workDir: path.join(runtimeDir, 'recordings') });
  await again.ready();
  assert.equal(again.db.migrationReport.applied.length, 0);
  assert.deepEqual(again.db.migrationReport.skipped, [1]);
  assert.equal(again.getSettings().theme, 'dark');
  assert.equal(again.getSettings().autoRemux, false);
  await again.close();
});

test('room session lifecycle persists history, notifications and recovers interrupted sessions on restart', async (t) => {
  const runtimeDir = await tempDir(t);
  let service = new ProductService({ runtimeDir, workDir: path.join(runtimeDir, 'recordings') });
  await service.ready();
  service.updateSettings({ autoRemux: false });
  const room = service.upsertRoomFromCore({ platformRoomId: 1001, displayName: '测试主播', title: '测试标题', autoRecord: true, quality: '原画' });
  const started = service.startObservedSession(room);
  assert.equal(started.created, true);
  const active = service.historyQuery({ status: 'recording' });
  assert.equal(active.length, 1);
  assert.equal(active[0].status, 'recording');
  assert.equal(active[0].title ?? active[0].roomTitle, '测试标题');
  service.finalizeSession(room.id, { status: 'completed', stopReason: 'manual_stop' });
  const finished = service.getHistory(started.historyId);
  assert.equal(finished.status, 'completed');
  assert.ok(finished.endedAt);
  assert.equal(service.unreadNotificationCount(), 1);
  const second = service.startObservedSession(room);
  assert.equal(second.created, true);
  await service.close();

  service = new ProductService({ runtimeDir, workDir: path.join(runtimeDir, 'recordings') });
  await service.ready();
  const interrupted = service.getHistory(second.historyId);
  assert.equal(interrupted.status, 'interrupted');
  assert.equal(interrupted.failure.code, 'PROCESS_INTERRUPTED');
  assert.equal(service.db.get("SELECT state FROM recording_sessions WHERE id=?", second.session.id).state, 'interrupted');
  assert.equal(service.historyCounts().completed, 1);
  assert.equal(service.historyCounts().interrupted, 1);
  await service.close();
  await fs.rm(runtimeDir, { recursive: true, force: true });
});

test('checksumVerified is derived from persisted verification records across the full four-state lifecycle', async (t) => {
  const { service } = await productFixture(t);
  const roomDir = path.join(service.workDir, '1001-测试主播');
  await fs.mkdir(roomDir, { recursive: true });
  const filePath = path.join(roomDir, '录制_001.flv');
  const original = Buffer.from('phase1-integrity-fixture');
  await fs.writeFile(filePath, original);
  const old = new Date(Date.now() - 120_000);
  await fs.utimes(filePath, old, old);
  const index = new FileIndex(service.workDir);
  await index.initialize();
  await service.reconcileArtifacts(await index.scan());
  let artifact = service.listArtifacts({ query: '录制_001.flv' })[0];
  assert.equal(artifact.integrity.state, 'unverified');
  assert.equal(artifact.checksumVerified, false);
  assert.equal(service.db.get("SELECT COUNT(*) AS c FROM recording_history").c, 0, 'scan must not invent history');

  const first = await service.verifyArtifact(artifact.id);
  assert.equal(first.artifact.integrity.state, 'verified');
  assert.equal(first.artifact.checksumVerified, true);
  assert.equal(first.artifact.integrity.value, sha256(original));
  assert.equal(first.contentChanged, false);
  const checks = service.db.all('SELECT * FROM integrity_checks WHERE artifact_id=? ORDER BY checked_at', artifact.id);
  assert.equal(checks.length, 1);
  assert.equal(checks[0].check_type, 'sha256');
  assert.equal(checks[0].object_path, await fs.realpath(filePath));
  assert.equal(checks[0].result, 'verified');

  await fs.writeFile(filePath, Buffer.from('phase1-integrity-fixture-mutated'));
  await fs.utimes(filePath, old, old);
  await service.reconcileArtifacts(await index.scan());
  artifact = service.getArtifact(artifact.id);
  assert.equal(artifact.integrity.state, 'failed');
  assert.equal(artifact.integrity.errorCode, 'FILE_CHANGED');
  assert.equal(artifact.checksumVerified, false);

  const second = await service.verifyArtifact(artifact.id);
  assert.equal(second.artifact.integrity.state, 'verified');
  assert.equal(second.contentChanged, true);
  assert.equal(second.artifact.integrity.value, sha256(Buffer.from('phase1-integrity-fixture-mutated')));

  await fs.unlink(filePath);
  await service.reconcileArtifacts(await index.scan());
  artifact = service.getArtifact(artifact.id);
  assert.equal(artifact.integrity.state, 'error');
  assert.equal(artifact.integrity.errorCode, 'FILE_MISSING');
  assert.equal(artifact.checksumVerified, false);
  const missing = await service.verifyArtifact(artifact.id);
  assert.equal(missing.artifact.integrity.state, 'error');
  assert.equal(missing.artifact.checksumVerified, false);
  const allChecks = service.db.all('SELECT * FROM integrity_checks WHERE artifact_id=?', artifact.id);
  assert.ok(allChecks.some(check => check.result === 'error' && check.error_code === 'FILE_MISSING'));
});

test('P0 regression: UI command/status contracts and checksum source are fixed through the adapter', async (t) => {
  const mock = await startMockBackend();
  const runtimeDir = await tempDir(t);
  const adapter = new UiAdapter({
    backend: { port: mock.port, backendPid: process.pid },
    runtimeDir,
    fileOps: { async open() { return { opened: true }; } },
    appVersion: '0.6.0-test',
    pollingIntervalMs: 60_000,
  });
  await adapter.initialize();
  t.after(async () => {
    await adapter.close();
    await mock.stop();
    await fs.rm(runtimeDir, { recursive: true, force: true });
  });

  const invalid = await adapter.handle({ method: 'POST' }, '/api/rooms/1001/record', {}, { action: 'segment' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.value.code, 'INVALID_RECORDING_COMMAND');
  const created = await adapter.handle({ method: 'POST' }, '/api/rooms', {}, { roomId: 1001, autoRecord: true });
  assert.equal(created.status, 200);
  const roomDb = adapter.product.getRoomByPlatformId(1001);
  assert.ok(roomDb);

  const badV1 = await adapter.handle({ method: 'POST' }, `/api/v1/rooms/${roomDb.id}/commands`, {}, { command: 'segment' });
  assert.equal(badV1.status, 400);
  assert.equal(badV1.value.error.code, 'INVALID_RECORDING_COMMAND');
  const split = await adapter.handle({ method: 'POST' }, `/api/v1/rooms/${roomDb.id}/commands`, {}, { command: 'split' });
  assert.equal(split.status, 202);
  assert.equal(split.value.data.accepted, true);

  const start = await adapter.handle({ method: 'POST' }, '/api/rooms/1001/record', {}, { action: 'start' });
  assert.equal(start.status, 200);
  const snap = await adapter.snapshot();
  assert.equal(snap.recordings.length, 1);
  assert.equal(snap.recordings[0].status, 'recording');
  assert.equal(snap.recordings[0].legacyInferred, false);
  assert.equal(snap.fileIndexStatus.statusInferred, false);

  const stop = await adapter.handle({ method: 'POST' }, '/api/rooms/1001/record', {}, { action: 'stop' });
  assert.equal(stop.status, 200);
  await adapter.snapshot();
  const recordings = await adapter.handle({ method: 'GET' }, '/api/recordings', {}, {});
  assert.equal(recordings.status, 200);
  assert.equal(recordings.value.length, 1);
  assert.equal(recordings.value[0].status, 'completed');
  assert.ok(!['complete', 'incomplete'].includes(recordings.value[0].status));

  const files = await adapter.handle({ method: 'GET' }, '/api/v1/artifacts', {}, {});
  assert.equal(files.status, 200);
  for (const artifact of files.value.data) {
    assert.equal(typeof artifact.checksumVerified, 'boolean');
    assert.equal(artifact.checksumVerified, artifact.integrity.state === 'verified' && Boolean(artifact.integrity.value));
  }
  const status = await adapter.handle({ method: 'GET' }, '/api/v1/status', {}, {});
  assert.equal(status.status, 200);
  assert.equal(status.value.data.database.engine, 'sqlite');
  const badStatus = await adapter.handle({ method: 'GET' }, '/api/v1/recordings', new URLSearchParams('status=complete'), {});
  assert.equal(badStatus.value.meta.counts.all >= 1, true);
  assert.notEqual(badStatus.value.error?.code, 'INVALID_HISTORY_STATUS');
});

test('product database opens and backs up under Windows long Chinese path (>260)', async t => {
  const base = await tempDir(t, 'birecorder-longpath-');
  const runtimeDir = path.join(base, '中文录制目录', 'a'.repeat(95), 'b'.repeat(95), 'runtime');
  assert.ok(path.join(runtimeDir, 'birecorder.db').length > 260);
  await fs.mkdir(runtimeDir, { recursive: true });
  t.after(async () => { await fs.rm(base, { recursive: true, force: true }); });
  const db = new ProductDatabase(runtimeDir);
  try {
    db.open();
    assert.ok(db.get("SELECT count(*) AS c FROM sqlite_master WHERE type='table'").c >= 9);
    const backup = db.backupTo(path.join(runtimeDir, 'backup', 'birecorder-backup.db'));
    assert.equal(backup.integrity, 'ok');
    assert.equal(backup.schemaVersion, 1);
    assert.ok(backup.sizeBytes > 0);
  } finally {
    db.close();
  }
});