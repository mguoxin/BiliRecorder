import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const gatewayRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gatewayScript = path.join(gatewayRoot, 'gateway.js');

test('gateway CLI exits promptly after HTTP shutdown completes cleanup', { timeout: 120_000 }, async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-shutdown-'));
  const runtimeDir = path.join(base, 'runtime');
  const logDir = path.join(base, 'logs');
  const child = spawn(process.execPath, [gatewayScript, '--runtime-dir', runtimeDir, '--log-dir', logDir], {
    cwd: gatewayRoot,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    windowsHide: true,
  });
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    await fs.rm(base, { recursive: true, force: true });
  });
  const stderr = [];
  child.stderr.on('data', chunk => stderr.push(String(chunk)));
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`gateway readiness timeout: ${stderr.join('')}`)), 75_000);
    child.once('message', message => {
      clearTimeout(timer);
      if (message?.type !== 'ready') return reject(new Error('unexpected gateway IPC message'));
      resolve(message);
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`gateway exited before ready: ${code} ${stderr.join('')}`));
    });
  });
  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const response = await fetch(`${ready.origin}/__shutdown`, {
    method: 'POST',
    headers: {
      origin: ready.origin,
      'x-brec-token': ready.token,
      'x-brec-csrf': ready.csrf,
      'content-type': 'application/json',
    },
    body: '{}',
  });
  assert.equal(response.status, 200);
  const started = Date.now();
  const result = await Promise.race([
    exited,
    new Promise(resolve => setTimeout(() => resolve(null), 8_000)),
  ]);
  const elapsedMs = Date.now() - started;
  assert.notEqual(result, null, `gateway did not exit within 8s after shutdown (${stderr.join('')})`);
  assert.equal(result.code, 0);
  assert.ok(elapsedMs < 6_500, `gateway exit took ${elapsedMs}ms after HTTP shutdown`);
});

test('shutdown requested during startup window is honored after gateway becomes ready', { timeout: 120_000 }, async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-shutdown-early-'));
  const runtimeDir = path.join(base, 'runtime');
  const logDir = path.join(base, 'logs');
  const child = spawn(process.execPath, [gatewayScript, '--runtime-dir', runtimeDir, '--log-dir', logDir], {
    cwd: gatewayRoot,
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    await fs.rm(base, { recursive: true, force: true });
  });
  const stderr = [];
  child.stderr.on('data', chunk => stderr.push(String(chunk)));
  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const sessionPath = path.join(runtimeDir, 'gateway-session.json');
  const controlPath = path.join(runtimeDir, 'gateway-control.json');
  let session;
  let control;
  const deadline = Date.now() + 75_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`gateway exited before session appeared: ${child.exitCode} ${stderr.join('')}`);
    try {
      session = JSON.parse(await fs.readFile(sessionPath, 'utf8'));
      control = JSON.parse(await fs.readFile(controlPath, 'utf8'));
      if (session.gatewayPid === child.pid && control.gatewayPid === child.pid) break;
    } catch { /* atomic files may not exist yet */ }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.ok(session && control, `session/control did not appear: ${stderr.join('')}`);
  const started = Date.now();
  const response = await fetch(`${session.origin}/__shutdown`, {
    method: 'POST',
    headers: {
      origin: session.origin,
      'x-brec-token': control.token,
      'x-brec-csrf': control.csrf,
      'content-type': 'application/json',
    },
    body: '{}',
  });
  assert.equal(response.status, 200);
  const result = await Promise.race([
    exited,
    new Promise(resolve => setTimeout(() => resolve(null), 20_000)),
  ]);
  const elapsedMs = Date.now() - started;
  assert.notEqual(result, null, `gateway ignored shutdown requested during startup (${stderr.join('')})`);
  assert.equal(result.code, 0);
  assert.ok(elapsedMs < 20_000, `gateway exit took ${elapsedMs}ms after early HTTP shutdown`);
});