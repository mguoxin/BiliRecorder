import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { FileIndex } from '../src/file-index.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function fixture(t) {
  await fs.mkdir(path.join(projectRoot, '.runtime'), { recursive: true });
  const root = await fs.mkdtemp(path.join(projectRoot, '.runtime', 'file-index-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('indexes media and metadata without inventing checksum or duration', async (t) => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, '主播'));
  await fs.writeFile(path.join(root, '主播', '主播_20261129_标题_001.flv'), Buffer.alloc(128));
  await fs.writeFile(path.join(root, '主播', '主播_20261129_标题_001.xml'), '<i></i>');
  const index = new FileIndex(root);
  await index.initialize();
  const result = await index.scan();
  assert.equal(result.files.length, 2);
  assert.equal(result.recordings.length, 1);
  assert.equal(result.recordings[0].segmentNumber, 1);
  assert.equal(result.recordings[0].durationSeconds, 0);
  assert.equal(result.recordings[0].durationKnown, false);
  const mediaFile = result.files.find(file => file.name.endsWith('.flv'));
  assert.equal(Object.hasOwn(mediaFile, 'checksumVerified'), false);
  assert.equal(mediaFile.status, 'recording');
  assert.equal(result.recordings[0].status, 'recording');
  assert.equal(result.recordings[0].legacyStatus, 'recording');
  assert.equal(result.statusInferred, true);
});

test('maps legacy scan-only recording statuses into the single canonical history vocabulary', async (t) => {
  const root = await fixture(t);
  const complete = path.join(root, 'old_001.flv');
  const incomplete = path.join(root, 'partial_001.flv');
  await fs.writeFile(complete, Buffer.alloc(64));
  await fs.writeFile(incomplete, Buffer.alloc(64));
  const old = new Date(Date.now() - 120_000);
  await fs.utimes(complete, old, old);
  await fs.utimes(incomplete, old, old);
  const index = new FileIndex(root, { stableMs: 30_000 });
  await index.initialize();
  const result = await index.scan({ activeRoomIds: [123] });
  for (const recording of result.recordings) {
    assert.ok(['recording', 'completed', 'interrupted', 'failed'].includes(recording.status));
    assert.ok(!['complete', 'incomplete'].includes(recording.status));
  }
  assert.ok(result.files.some(file => file.status === 'complete'));
});

test('uses recent mtime as inferred recording state and old mtime as complete', async (t) => {
  const root = await fixture(t);
  const active = path.join(root, 'active.flv');
  const complete = path.join(root, 'complete.mp4');
  await fs.writeFile(active, Buffer.alloc(64));
  await fs.writeFile(complete, Buffer.alloc(64));
  const old = new Date(Date.now() - 120_000);
  await fs.utimes(complete, old, old);
  const index = new FileIndex(root, { stableMs: 30_000 });
  await index.initialize();
  const result = await index.scan();
  assert.equal(result.files.find((file) => file.name === 'active.flv').status, 'recording');
  assert.equal(result.files.find((file) => file.name === 'complete.mp4').status, 'complete');
});

test('active Core room keeps an old file in recording state during a stream outage', async (t) => {
  const root = await fixture(t);
  const directory = path.join(root, '987654321-OfflineIntegration');
  await fs.mkdir(directory);
  const file = path.join(directory, '录制_001.flv');
  await fs.writeFile(file, Buffer.alloc(128));
  const old = new Date(Date.now() - 300_000);
  await fs.utimes(file, old, old);
  const index = new FileIndex(root, { stableMs: 30_000 });
  await index.initialize();
  const result = await index.scan({ activeRoomIds: [987654321] });
  assert.equal(result.files[0].status, 'recording');
  assert.equal(result.recordings[0].status, 'recording');
});

test('enforces entry limit and reports truncation', async (t) => {
  const root = await fixture(t);
  for (let i = 0; i < 5; i += 1) await fs.writeFile(path.join(root, `${i}.flv`), Buffer.alloc(1));
  const index = new FileIndex(root, { maxEntries: 2 });
  await index.initialize();
  const result = await index.scan();
  assert.equal(result.files.length, 2);
  assert.equal(result.truncated, true);
});
