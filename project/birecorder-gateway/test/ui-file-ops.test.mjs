import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { UiAdapter } from '../src/ui-adapter.js';

async function fixture(t) {
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-ui-files-'));
  const calls = [];
  const fileOps = {
    async open(input) { calls.push(['open', input]); return { operation: 'file-open', targetType: 'directory', opened: 'directory', selected: false }; },
    async recycle(input) { calls.push(['recycle', input]); await fs.unlink(input.path); return { operation: 'file-recycle', targetType: 'file', recycled: true }; },
    async play(input) { calls.push(['play', input]); return { operation: 'file-play', targetType: 'file', played: true }; },
  };
  const adapter = new UiAdapter({ backend: {}, runtimeDir, fileOps });
  await adapter.initialize();
  adapter.scanFiles = adapter.fileIndex.scan.bind(adapter.fileIndex);
  adapter.fileIndex.stableMs = 0;
  t.after(async () => { await adapter.close(); await fs.rm(runtimeDir, { recursive: true, force: true }); });
  return { adapter, runtimeDir, calls, root: adapter.workDir };
}

async function completedFile(root, name = 'recording_001.flv') {
  const target = path.join(root, name);
  await fs.writeFile(target, 'test-media-fixture');
  const past = new Date(Date.now() - 5000);
  await fs.utimes(target, past, past);
  return target;
}

function request(method) { return { method }; }

test('directory opening accepts the recording root and resolves canonical paths', async (t) => {
  const { adapter, calls, root } = await fixture(t);
  const result = await adapter.handle(request('POST'), '/api/directories/open', {}, { path: root });
  assert.equal(result.status, 200);
  assert.equal(calls[0][1].path, await fs.realpath(root));
  assert.equal(calls[0][1].root, await fs.realpath(root));
});

test('directory opening rejects outside, traversal and missing paths without invoking native code', async (t) => {
  const { adapter, calls, root, runtimeDir } = await fixture(t);
  for (const value of [runtimeDir, path.join(root, '..', 'outside'), path.join(root, 'missing')]) {
    await assert.rejects(adapter.handle(request('POST'), '/api/directories/open', {}, { path: value }));
  }
  assert.equal(calls.length, 0);
});

test('completed indexed media can be sent to the Recycle Bin by opaque id', async (t) => {
  const { adapter, calls, root } = await fixture(t);
  const target = await completedFile(root);
  const indexed = (await adapter.fileIndex.scan()).files[0];
  const result = await adapter.handle(request('DELETE'), `/api/files/${indexed.id}`, {}, {});
  assert.equal(result.status, 200);
  assert.equal(result.value.recycled, true);
  assert.deepEqual(calls[0], ['recycle', { path: target, root: await fs.realpath(root) }]);
  await assert.rejects(fs.access(target), error => error.code === 'ENOENT');
});

test('recycle rejects recording, incomplete, sidecar, unknown and changed files', async (t) => {
  const { adapter, calls, root } = await fixture(t);
  const target = await completedFile(root);
  let indexed = (await adapter.fileIndex.scan()).files[0];
  const scan = adapter.fileIndex.scan.bind(adapter.fileIndex);
  adapter.scanFiles = async () => ({ files: [indexed] });
  await fs.writeFile(target, 'changed-and-growing');
  await assert.rejects(adapter.handle(request('DELETE'), `/api/files/${indexed.id}`, {}, {}), error => error.statusCode === 409);
  adapter.scanFiles = scan;
  adapter.fileIndex.stableMs = 60_000;
  indexed = (await adapter.fileIndex.scan()).files[0];
  assert.equal(indexed.status, 'recording');
  await assert.rejects(adapter.handle(request('DELETE'), `/api/files/${indexed.id}`, {}, {}), error => error.statusCode === 409);

  adapter.fileIndex.stableMs = 0;
  await fs.utimes(target, new Date(Date.now() - 5000), new Date(Date.now() - 5000));
  const sidecar = path.join(root, 'recording.xml');
  await fs.writeFile(sidecar, '<recording />');
  indexed = (await adapter.fileIndex.scan()).files.find(file => file.name === 'recording.xml');
  await assert.rejects(adapter.handle(request('DELETE'), `/api/files/${indexed.id}`, {}, {}), error => error.statusCode === 409);
  await assert.rejects(adapter.handle(request('DELETE'), '/api/files/not-an-id', {}, {}), error => error.statusCode === 404);
  assert.equal(calls.length, 0);
  await fs.access(target);
});

test('completed indexed media can be played through the confined native host', async (t) => {
  const { adapter, calls, root } = await fixture(t);
  const target = await completedFile(root, 'play-me.mp4');
  const indexed = (await adapter.fileIndex.scan()).files[0];
  const result = await adapter.handle({ method: 'POST' }, `/api/files/${indexed.id}/play`, {}, {});
  assert.equal(result.status, 200);
  assert.equal(result.value.played, true);
  assert.deepEqual(calls[0], ['play', { path: target, root: await fs.realpath(root) }]);
});

test('native file-operation failures return stable non-sensitive API errors', async (t) => {
  const { adapter, root } = await fixture(t);
  const target = await completedFile(root, 'secret-name.flv');
  const indexed = (await adapter.fileIndex.scan()).files[0];
  adapter.fileOps.recycle = async () => { throw Object.assign(new Error(target), { code: 'FILE_OPS_FAILED' }); };
  await assert.rejects(adapter.handle(request('DELETE'), `/api/files/${indexed.id}`, {}, {}), error => {
    assert.equal(error.statusCode, 502);
    assert.ok(!error.message.includes('secret-name'));
    return true;
  });
});
