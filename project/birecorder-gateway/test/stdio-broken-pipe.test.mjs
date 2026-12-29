import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const gatewayRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gatewayScript = path.join(gatewayRoot, 'gateway.js');

test('gateway survives a broken stdout/stderr pipe after parent crash', { timeout: 120_000 }, async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-broken-pipe-'));
  const logDir = path.join(base, 'logs');
  const child = spawn(process.execPath, [
    gatewayScript, '--runtime-dir', path.join(base, 'runtime'), '--log-dir', logDir,
  ], {
    cwd: gatewayRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let exited = null;
  child.once('exit', (code, signal) => { exited = { code, signal }; });
  const stderr = [];
  child.stderr.on('data', chunk => stderr.push(String(chunk)));
  t.after(async () => {
    if (child.exitCode === null) {
      try {
        if (process.platform === 'win32') {
          execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } else {
          child.kill('SIGKILL');
        }
      } catch {}
    }
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try { await fs.rm(base, { recursive: true, force: true }); return; } catch {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    }
  });
  // Closing the parent's read ends emulates the Shell being terminated while the gateway starts.
  child.stdout.destroy();
  child.stderr.destroy();

  const eventsPath = path.join(logDir, 'gateway-events.jsonl');
  const deadline = Date.now() + 75_000;
  let events = '';
  while (Date.now() < deadline) {
    if (exited) assert.fail(`gateway exited after pipe break: ${JSON.stringify(exited)} ${stderr.join('')}`);
    events = await fs.readFile(eventsPath, 'utf8').catch(() => '');
    if (events.includes('"name":"gateway-ready"')) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.match(events, /"name":"gateway-ready"/, `gateway did not become ready: ${stderr.join('')}`);
  await new Promise(resolve => setTimeout(resolve, 2_000));
  assert.equal(exited, null, 'gateway must stay alive after writing to a broken stdout/stderr pipe');
  assert.doesNotMatch(events, /uncaught-exception/);
});