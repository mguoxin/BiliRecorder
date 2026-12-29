import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { artifactPathKey } from '../src/product-db.js';
import { ProductService } from '../src/product-service.js';

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();

async function fixture(t) {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-phase4-'));
  const workDir = path.join(runtimeDir, 'recordings');
  await fs.mkdir(workDir, { recursive: true });
  const service = new ProductService({ runtimeDir, workDir, appVersion: '0.6.0-test' });
  await service.ready();
  service.updateSettings({ autoRemux: false });
  t.after(async () => {
    await service.close();
    await fs.rm(runtimeDir, { recursive: true, force: true });
  });
  return { runtimeDir, workDir, service };
}

async function registerArtifact(service, workDir, { id = crypto.randomUUID(), fileName = 'sample.flv', content = 'ORIGINAL-MEDIA-BYTES' } = {}) {
  const filePath = path.join(workDir, fileName);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
  const stat = await fs.stat(filePath);
  const at = now();
  service.db.run(`INSERT INTO media_artifacts(id, role, canonical_path, path_key, file_name, size_bytes, mtime_utc, format,
                    media_format, sha256, integrity_state, source, created_at, updated_at)
                  VALUES (?, 'original_segment', ?, ?, ?, ?, ?, 'flv', 'flv', ?, 'verified', 'manual', ?, ?)`,
    id, filePath, artifactPathKey(filePath), fileName, stat.size, stat.mtime.toISOString(), sha256(content), at, at);
  return { id, filePath, content };
}

test('relink verifies SHA-256, preserves the new file and rejects mismatches, conflicts and outside-root paths', async (t) => {
  const { workDir, service } = await fixture(t);
  const original = await registerArtifact(service, workDir, { fileName: 'original.flv', content: 'ORIGINAL-MEDIA-BYTES' });
  const moved = path.join(workDir, 'moved-original.flv');
  await fs.rename(original.filePath, moved);

  const relinked = await service.relinkArtifact(original.id, moved, { root: workDir });
  assert.equal(relinked.artifact.path, moved);
  assert.equal(relinked.artifact.integrity.state, 'verified');
  assert.equal(relinked.sha256, sha256(original.content));
  assert.equal(await fs.readFile(moved, 'utf8'), original.content);

  const wrong = await registerArtifact(service, workDir, { fileName: 'wrong-source.flv', content: 'AAAA-BBBB-CCCC-DDDD' });
  const wrongCandidate = path.join(workDir, 'wrong-candidate.flv');
  await fs.writeFile(wrongCandidate, 'XXXX-BBBB-CCCC-DDDD');
  await assert.rejects(() => service.relinkArtifact(wrong.id, wrongCandidate, { root: workDir }), error => error.code === 'RELINK_HASH_MISMATCH');

  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-outside-'));
  t.after(async () => { await fs.rm(outside, { recursive: true, force: true }); });
  const outsideFile = path.join(outside, 'outside.flv');
  await fs.writeFile(outsideFile, original.content);
  const third = await registerArtifact(service, workDir, { fileName: 'third.flv', content: original.content });
  await assert.rejects(() => service.relinkArtifact(third.id, outsideFile, { root: workDir }), error => error.code === 'RELINK_OUTSIDE_ROOT');

  });

test('relink rejects a path already owned by another artifact', async (t) => {
  const { workDir, service } = await fixture(t);
  const first = await registerArtifact(service, workDir, { fileName: 'owned.flv', content: 'OWNED-CONTENT' });
  const second = await registerArtifact(service, workDir, { fileName: 'second.flv', content: 'OWNED-CONTENT' });
  await assert.rejects(() => service.relinkArtifact(first.id, second.filePath, { root: workDir }), error => error.code === 'RELINK_PATH_CONFLICT');
});

test('diagnostics export writes a redacted structured report without secrets or raw logs', async (t) => {
  const { runtimeDir, service } = await fixture(t);
  service.upsertRoomFromCore({ platformRoomId: 4501, displayName: '诊断房间', title: 'test', autoRecord: false, quality: '原画' });
  service.db.run(`INSERT INTO notifications(id, dedupe_key, kind, severity, title, message, created_at)
                  VALUES ('n1', 'd1', 'system', 'error', '失败 token=SUPER_SECRET_COOKIE_VALUE', 'Cookie: SESSDATA=SUPER_SECRET_COOKIE_VALUE', ?)`, now());
  const report = await service.exportDiagnostics(runtimeDir, { appVersion: '0.6.0-test' });
  const raw = await fs.readFile(report.path, 'utf8');
  assert.equal(report.fileName.startsWith('birecorder-diagnostics-'), true);
  assert.equal(raw.includes('SUPER_SECRET_COOKIE_VALUE'), false);
  const parsed = JSON.parse(raw);
  assert.equal(parsed.appVersion, '0.6.0-test');
  assert.equal(parsed.database.rooms, 1);
  assert.equal(typeof parsed.database.schemaVersion, 'number');
  assert.equal('storagePath' in parsed.settings, false);
  assert.equal(Array.isArray(parsed.recentJobs), true);
  assert.equal(parsed.recentNotifications[0].kind, 'system');
  assert.equal(parsed.recentNotifications[0].severity, 'error');
  assert.match(parsed.scope, /不包含 Cookie/);
});

test('orphan media can be manually associated with an ended recording without modifying the file', async (t) => {
  const { workDir, service } = await fixture(t);
  const room = service.upsertRoomFromCore({ platformRoomId: 4601, displayName: '孤儿关联房间', title: 'test', autoRecord: false, quality: '原画' });
  const session = service.startObservedSession(room).session;
  service.finalizeSession(room.id, { status: 'completed', stopReason: 'core_stop' });
  const history = service.db.get('SELECT * FROM recording_history WHERE session_id=?', session.id);
  assert.ok(history);

  const orphanPath = path.join(workDir, '4601-孤儿', 'orphan_001.flv');
  await fs.mkdir(path.dirname(orphanPath), { recursive: true });
  const bytes = Buffer.from('ORPHAN-MEDIA-CONTENT');
  await fs.writeFile(orphanPath, bytes);
  const stat = await fs.stat(orphanPath);
  const orphanId = crypto.randomUUID();
  const at = now();
  service.db.run(`INSERT INTO media_artifacts(id, role, canonical_path, path_key, file_name, size_bytes, mtime_utc, format,
                    media_format, integrity_state, source, created_at, updated_at)
                  VALUES (?, 'orphan', ?, ?, ?, ?, ?, 'flv', 'flv', 'unverified', 'index_scan', ?, ?)`,
    orphanId, orphanPath, artifactPathKey(orphanPath), path.basename(orphanPath), stat.size, stat.mtime.toISOString(), at, at);

  await assert.rejects(() => service.associateOrphanArtifact(orphanId, 'missing-history', { root: workDir }), error => error.code === 'RECORDING_NOT_FOUND');
  const result = await service.associateOrphanArtifact(orphanId, history.id, { root: workDir });
  assert.equal(result.artifact.role, 'original_segment');
  assert.equal(result.artifact.historyId, history.id);
  assert.equal(result.artifact.roomId, room.id);
  assert.equal(result.artifact.source, 'manual');
  assert.equal(result.history.segmentCount, 1);
  assert.equal(result.history.sizeBytes, bytes.length);
  assert.deepEqual(await fs.readFile(orphanPath), bytes);
  await assert.rejects(() => service.associateOrphanArtifact(orphanId, history.id, { root: workDir }), error => error.code === 'ARTIFACT_NOT_ORPHAN');

  const activeRoom = service.upsertRoomFromCore({ platformRoomId: 4602, displayName: '活跃历史', title: 'test', autoRecord: false, quality: '原画' });
  const activeSession = service.startObservedSession(activeRoom).session;
  const activeHistory = service.db.get('SELECT id FROM recording_history WHERE session_id=?', activeSession.id);
  const secondId = crypto.randomUUID();
  const secondPath = path.join(workDir, '4602-active', 'orphan_active.flv');
  await fs.mkdir(path.dirname(secondPath), { recursive: true });
  await fs.writeFile(secondPath, 'ACTIVE');
  service.db.run(`INSERT INTO media_artifacts(id, role, canonical_path, path_key, file_name, size_bytes, mtime_utc, format,
                    media_format, integrity_state, source, created_at, updated_at)
                  VALUES (?, 'orphan', ?, ?, ?, 6, ?, 'flv', 'flv', 'unverified', 'index_scan', ?, ?)`,
    secondId, secondPath, artifactPathKey(secondPath), path.basename(secondPath), stat.mtime.toISOString(), at, at);
  await assert.rejects(() => service.associateOrphanArtifact(secondId, activeHistory.id, { root: workDir }), error => error.code === 'HISTORY_ACTIVE');
});