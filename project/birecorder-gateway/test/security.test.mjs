import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { acquireInstanceLock } from '../src/runtime.js';
import { redactJsonText, redactText } from '../src/security.js';
import { encodeFrame, FrameDecoder, validClosePayload } from '../src/websocket.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function runtimeFixture(t) {
  await fs.mkdir(path.join(projectRoot, '.runtime'), { recursive: true });
  const root = await fs.mkdtemp(path.join(projectRoot, '.runtime', 'security-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('credential redaction covers Bilibili fields, Bearer tokens, and invalid JSON fail-closed', () => {
  const redacted = JSON.parse(redactJsonText(JSON.stringify({ SESSDATA: 'secret', bili_jct: 'secret', harmless: 'visible' })));
  assert.equal(redacted.SESSDATA, '[redacted]');
  assert.equal(redacted.bili_jct, '[redacted]');
  assert.equal(redacted.harmless, 'visible');
  const bearer = redactText('Authorization: Bearer abc.def');
  assert.ok(!bearer.includes('abc.def'));
  assert.match(bearer, /\[redacted\]/);
  assert.equal(redactJsonText('{not-json secret=value'), '"[redacted: invalid JSON]"');
});

test('instance lock uses nonce ownership and does not remove a replacement lock', async (t) => {
  const root = await runtimeFixture(t);
  const first = await acquireInstanceLock(root);
  await assert.rejects(() => acquireInstanceLock(root), error => error?.name === 'InstanceAlreadyRunning');
  await first.release();
  const second = await acquireInstanceLock(root);
  await first.release();
  await fs.access(second.path);
  await second.release();
  await assert.rejects(fs.access(second.path), error => error?.code === 'ENOENT');
});

test('WebSocket decoder bounds empty fragment floods and frame rate', () => {
  const fragments = new FrameDecoder(1024, true, { maxFragments: 64 });
  assert.throws(() => {
    fragments.push(encodeFrame(0x01, Buffer.alloc(0), { fin: false, masked: true }), () => {}, () => {});
    for (let i = 0; i < 64; i += 1) {
      fragments.push(encodeFrame(0x00, Buffer.alloc(0), { fin: i === 63, masked: true }), () => {}, () => {});
    }
  }, /too many websocket fragments/);

  const rate = new FrameDecoder(1024, true, { maxFramesPerSecond: 2 });
  assert.throws(() => {
    for (let i = 0; i < 3; i += 1) rate.push(encodeFrame(0x09, Buffer.alloc(0), { masked: true }), () => {}, () => {});
  }, /frame rate exceeded/);
});

test('WebSocket close payload validation rejects invalid code, length, and UTF-8', () => {
  assert.equal(validClosePayload(Buffer.alloc(0)), true);
  assert.equal(validClosePayload(Buffer.from([0x03, 0xe8])), true);
  assert.equal(validClosePayload(Buffer.from([0x03, 0xed])), false);
  assert.equal(validClosePayload(Buffer.from([0x03])), false);
  assert.equal(validClosePayload(Buffer.from([0x03, 0xe8, 0xff])), false);
});
