import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  BackendHostFileOps,
  FileOpsError,
  createFileOps,
  openFile,
  recycleFile,
} from '../src/file-ops.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backendHostDir = path.join(projectRoot, 'BackendHost');
const backendHost = path.join(backendHostDir, 'bin', 'Release', 'net10.0', 'BackendHost.exe');


function isSymlinkUnavailable(error, link, existingTargets) {
  if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) return true;
  if (process.platform === 'win32' && error.code === 'ENOENT') {
    // Current Windows can surface ERROR_FILE_NOT_FOUND instead of ERROR_PRIVILEGE_NOT_HELD
    // when a non-elevated token has no SeCreateSymbolicLinkPrivilege. Classify it as a
    // privilege limitation only when the link parent and every target already exist.
    return existingTargets.every(target => fsSync.existsSync(target))
      && fsSync.existsSync(path.dirname(link))
      && !fsSync.existsSync(link);
  }
  return false;
}

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(backendHostDir, '.file-ops-test-'));
  const root = path.join(base, 'allowed');
  const outside = path.join(base, 'outside');
  await fs.mkdir(root);
  await fs.mkdir(outside);
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  return { base, root, outside };
}

function runBackend(mode, input, { timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(backendHost, [mode], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    let outputBytes = 0;
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('BackendHost test invocation timed out.'));
    }, timeoutMs);
    child.stdout.on('data', chunk => {
      outputBytes += chunk.length;
      if (outputBytes > 128 * 1024) {
        child.kill();
        reject(new Error('BackendHost test output exceeded the limit.'));
      } else stdout.push(chunk);
    });
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') });
    });
    child.stdin.end(typeof input === 'string' || Buffer.isBuffer(input) ? input : JSON.stringify(input));
  });
}

async function expectRejected(result, sensitiveValues = []) {
  assert.equal(result.code, 2, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^file-operation-rejected\r?\n$/);
  for (const value of sensitiveValues) assert.ok(!result.stderr.includes(value));
}

test('file-open opens the parent directory and selects a file inside root', async (t) => {
  const { root } = await fixture(t);
  const target = path.join(root, 'sample-recording.flv');
  await fs.writeFile(target, Buffer.alloc(64));
  const result = await runBackend('file-open', { path: target, root });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    operation: 'file-open',
    targetType: 'file',
    opened: 'parent-directory',
    selected: true,
  });
});

test('file-recycle sends an existing file inside root to the Recycle Bin', async (t) => {
  const { root } = await fixture(t);
  const target = path.join(root, 'recycle-me.txt');
  await fs.writeFile(target, 'disposable test fixture');
  const result = await runBackend('file-recycle', { path: target, root });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    operation: 'file-recycle',
    targetType: 'file',
    recycled: true,
  });
  await assert.rejects(fs.access(target), error => error.code === 'ENOENT');
});

test('file-open rejects an existing target outside root without leaking its path', async (t) => {
  const { root, outside } = await fixture(t);
  const target = path.join(outside, 'outside-secret-name.txt');
  await fs.writeFile(target, 'outside');
  const result = await runBackend('file-open', { path: target, root });
  await expectRejected(result, [target, outside, 'outside-secret-name.txt']);
});

test('file-open rejects parent traversal even when it normalizes outside root', async (t) => {
  const { root, outside } = await fixture(t);
  const target = path.join(outside, 'traversal-secret.txt');
  await fs.writeFile(target, 'outside');
  const traversing = `${root}\\..\\outside\\traversal-secret.txt`;
  const result = await runBackend('file-open', { path: traversing, root });
  await expectRejected(result, [traversing, target, 'traversal-secret.txt']);
});

test('file-open rejects a junction that points outside root', async (t) => {
  const { root, outside } = await fixture(t);
  const outsideFile = path.join(outside, 'junction-secret.txt');
  await fs.writeFile(outsideFile, 'outside');
  const link = path.join(root, 'outside-junction');
  try {
    await fs.symlink(outside, link, 'junction');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) {
      t.skip(`junction creation unavailable: ${error.code}`);
      return;
    }
    throw error;
  }
  const target = path.join(link, 'junction-secret.txt');
  const result = await runBackend('file-open', { path: target, root });
  await expectRejected(result, [target, link, 'junction-secret.txt']);
});

test('file-open rejects a file symlink that points outside root', async (t) => {
  const { root, outside } = await fixture(t);
  const outsideFile = path.join(outside, 'symlink-secret.txt');
  await fs.writeFile(outsideFile, 'outside');
  const link = path.join(root, 'outside-file-link.txt');
  let target = link;
  let sensitive = [link, 'symlink-secret.txt'];
  try {
    await fs.symlink(outsideFile, link, 'file');
  } catch (error) {
    // Some Windows builds report ENOENT from Node's symlink wrapper even though the
    // repository reparse point was created. Trust lstat, not the stale error code.
    let linkCreated = false;
    try {
      linkCreated = (await fs.lstat(link)).isSymbolicLink();
    } catch {}
    if (linkCreated) {
      t.diagnostic(`fs.symlink reported ${error.code} after creating the file symlink; verified via lstat`);
    } else if (!isSymlinkUnavailable(error, link, [outsideFile])) {
      throw error;
    } else {
      // Non-elevated Windows without SeCreateSymbolicLinkPrivilege cannot create a file
      // symlink. A directory junction is an unprivileged reparse point and proves the
      // same containment rule: resolving outside root through a reparse point is rejected.
      const junction = path.join(root, 'outside-file-link-junction');
      await fs.symlink(outside, junction, 'junction');
      target = path.join(junction, 'symlink-secret.txt');
      sensitive = [target, junction, 'symlink-secret.txt'];
      t.diagnostic(`file symlink creation unavailable (${error.code}); used directory junction fallback`);
    }
  }
  const result = await runBackend('file-open', { path: target, root });
  await expectRejected(result, sensitive);
});

test('file-play rejects an existing target outside root without leaking its path', async (t) => {
  const { root, outside } = await fixture(t);
  const target = path.join(outside, 'outside-secret-name.txt');
  await fs.writeFile(target, 'outside');
  const result = await runBackend('file-play', { path: target, root });
  await expectRejected(result, [target, outside, 'outside-secret-name.txt']);
});

test('file-open requires the target to exist', async (t) => {
  const { root } = await fixture(t);
  const target = path.join(root, 'missing.txt');
  const result = await runBackend('file-open', { path: target, root });
  await expectRejected(result, [target, 'missing.txt']);
});

test('BackendHost rejects invalid JSON without echoing sensitive input', async () => {
  const result = await runBackend('file-open', '{"path":"sensitive-token-value",');
  await expectRejected(result, ['sensitive-token-value']);
});

test('BackendHost rejects duplicate and unknown JSON properties', async (t) => {
  const { root } = await fixture(t);
  const target = path.join(root, 'sample.txt');
  await fs.writeFile(target, 'sample');
  const duplicate = `{"path":${JSON.stringify(target)},"path":${JSON.stringify(target)},"root":${JSON.stringify(root)}}`;
  const unknown = JSON.stringify({ path: target, root, delete: true });
  await expectRejected(await runBackend('file-open', duplicate), [target]);
  await expectRejected(await runBackend('file-recycle', unknown), [target]);
});

test('BackendHost rejects paths longer than the documented limit', async (t) => {
  const { root } = await fixture(t);
  const target = `C:\\${'a'.repeat(40_000)}.txt`;
  const result = await runBackend('file-open', { path: target, root });
  await expectRejected(result, [target]);
});

test('Node wrapper validates containment and never includes sensitive paths in errors', async (t) => {
  const { root, outside } = await fixture(t);
  const target = path.join(outside, 'wrapper-secret-name.txt');
  await fs.writeFile(target, 'outside');
  const ops = createFileOps();
  await assert.rejects(ops.open({ path: target, root }), error => {
    assert.ok(error instanceof FileOpsError);
    assert.equal(error.code, 'FILE_OPS_REJECTED');
    assert.ok(!error.message.includes(target));
    assert.ok(!error.message.includes(root));
    assert.ok(!JSON.stringify(error).includes('wrapper-secret-name.txt'));
    return true;
  });
  await assert.rejects(openFile({ path: `${root}\\..\\outside\\wrapper-secret-name.txt`, root }),
    error => error.code === 'FILE_OPS_REJECTED');
});

test('Node wrapper enforces its timeout', async (t) => {
  const { root } = await fixture(t);
  const target = path.join(root, 'timeout.txt');
  await fs.writeFile(target, 'sample');
  const ops = new BackendHostFileOps({ timeoutMs: 1 });
  await assert.rejects(ops.recycle({ path: target, root }), error => {
    assert.equal(error.code, 'FILE_OPS_TIMEOUT');
    assert.ok(!error.message.includes(target));
    return true;
  });
});

test('Node wrapper enforces the output limit and discards native stderr', async (t) => {
  const { root } = await fixture(t);
  const target = path.join(root, 'missing-output-limit-secret.txt');
  const ops = new BackendHostFileOps({ maxOutputBytes: 1 });
  await assert.rejects(ops.open({ path: target, root }), error => {
    assert.equal(error.code, 'FILE_OPS_OUTPUT_LIMIT');
    assert.ok(!error.message.includes(target));
    return true;
  });
});

test('file-closed-check reports active writer then closed and rejects out-of-root paths', async (t) => {
  const { root, outside } = await fixture(t);
  const target = path.join(root, 'live-record.flv');
  await fs.writeFile(target, 'sample');
  const ops = new BackendHostFileOps();
  const initial = await ops.checkClosed({ path: target, root });
  assert.equal(initial.closed, true);

  const fd = fsSync.openSync(target, 'r+');
  try {
    const held = await ops.checkClosed({ path: target, root });
    assert.equal(held.closed, false);
    assert.equal(held.reason, 'WRITER_OPEN');
  } finally {
    fsSync.closeSync(fd);
  }
  const closed = await ops.checkClosed({ path: target, root });
  assert.equal(closed.closed, true);

  await assert.rejects(
    ops.checkClosed({ path: path.join(outside, 'escape.flv'), root }),
    error => error.code === 'FILE_OPS_REJECTED',
  );
  const directoryResult = await runBackend('file-closed-check', { path: root, root });
  assert.equal(directoryResult.code, 2);
});

test('permanent deletion has no BackendHost mode or Node API', async (t) => {
  const { root } = await fixture(t);
  const target = path.join(root, 'must-not-delete.txt');
  await fs.writeFile(target, 'keep');
  const result = await runBackend('file-delete', { path: target, root });
  assert.equal(result.code, 2);
  await fs.access(target);

  const ops = createFileOps();
  assert.equal('deleteFile' in ops, false);
  assert.equal('permanentDelete' in ops, false);
  assert.equal('remove' in ops, false);
  assert.equal(typeof recycleFile, 'function');
});
