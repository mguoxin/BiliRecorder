import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const stageRoot = path.join(repoRoot, 'tests/stage-4/reliability');
export const logRoot = path.join(repoRoot, 'research/stage-4/logs');
export const ffmpeg = process.env.BIRECORDER_FFMPEG || path.join(repoRoot, 'project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/ffmpeg/ffmpeg.exe');
export const shellExe = process.env.BIRECORDER_SHELL_EXE || path.join(repoRoot, 'project/birecorder-shell/bin/Release/net8.0-windows/BiliRecorder.Shell.exe');
export const gatewayScript = process.env.BIRECORDER_GATEWAY_SCRIPT || path.join(repoRoot, 'project/birecorder-gateway/gateway.js');
export const nodeExe = process.execPath;
export const dotnetExe = process.env.BIRECORDER_DOTNET_EXE || path.join(repoRoot, 'experiments/tools/dotnet/dotnet.exe');
export const cliDll = process.env.BIRECORDER_CLI_DLL || path.join(repoRoot, 'project/BililiveRecorder-reliability/.artifacts/backend-reliability/BililiveRecorder.Cli.dll');

export function runSync(file, args, options = {}) {
  const result = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${file} exited ${result.status}: ${result.stderr || result.stdout}`);
  return result;
}

export async function makeRunRoot(name) {
  const root = path.join(stageRoot, 'runs', `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  await fs.mkdir(root, { recursive: true });
  await fs.mkdir(logRoot, { recursive: true });
  return root;
}

export async function generateFlv(file, durationSeconds = 90) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  runSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100',
    '-t', String(durationSeconds), '-c:v', 'libopenh264', '-b:v', '400k',
    '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', '-b:a', '64k', '-f', 'flv', file,
  ]);
}

export async function startProcess(name, file, args, options = {}) {
  const stdoutPath = path.join(logRoot, `${name}-${Date.now()}-stdout.log`);
  const stderrPath = path.join(logRoot, `${name}-${Date.now()}-stderr.log`);
  const out = await fs.open(stdoutPath, 'w');
  const err = await fs.open(stderrPath, 'w');
  const child = spawn(file, args, {
    cwd: options.cwd || repoRoot,
    env: { ...process.env, BILIRECORDER_BACKGROUND: '1', ...(options.env || {}) },
    stdio: ['ignore', out, err],
    windowsHide: true,
  });
  await out.close();
  await err.close();
  return { name, child, stdoutPath, stderrPath };
}

export async function waitFor(label, predicate, timeoutMs = 30_000, intervalMs = 200) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) { lastError = error; }
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timeout waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

export async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

export function isAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export async function stopProcess(entry, tree = false) {
  if (!entry || entry.child.exitCode !== null || entry.child.signalCode !== null) return;
  if (process.platform === 'win32') {
    runSync('taskkill.exe', ['/PID', String(entry.child.pid), ...(tree ? ['/T'] : []), '/F']);
  } else entry.child.kill('SIGKILL');
  await waitFor(`${entry.name} exit`, () => entry.child.exitCode !== null || entry.child.signalCode !== null, 10_000);
}

export function shellArgs(runtimeDir, logDir, roomId, mockBaseUrl, extra = [], includeRoom = true) {
  return [
    '--runtime-dir', runtimeDir, '--log-dir', logDir,
    '--gateway-script', gatewayScript, '--node', nodeExe, '--cli', cliDll, '--dotnet', dotnetExe,
    ...(includeRoom ? ['--cli-arg', String(roomId)] : []),
    '--cli-arg', '--live-api-host', '--cli-arg', mockBaseUrl,
    '--cli-arg', '--danmaku', '--cli-arg', 'None', ...extra,
  ];
}

export async function readSession(runtimeDir) {
  return readJson(path.join(runtimeDir, 'gateway-session.json'));
}

export async function readControl(runtimeDir) {
  return readJson(path.join(runtimeDir, 'gateway-control.json'));
}

export async function apiRequest(runtimeDir, pathname, { method = 'GET', body } = {}) {
  const session = await readSession(runtimeDir);
  const control = await readControl(runtimeDir);
  const response = await fetch(new URL(pathname, session.origin), {
    method,
    headers: {
      origin: session.origin.replace(/\/$/, ''),
      'x-brec-token': control.token,
      ...(method !== 'GET' ? { 'x-brec-csrf': control.csrf } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  let value;
  try { value = JSON.parse(text); } catch { value = { raw: text }; }
  if (!response.ok) throw new Error(`API ${method} ${pathname} returned ${response.status}: ${text.slice(0, 300)}`);
  return value;
}

export async function listMedia(dir) {
  const result = [];
  async function walk(current) {
    let entries;
    try { entries = await fs.readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.flv')) {
        const stat = await fs.stat(full);
        result.push({ path: full, size: stat.size, mtimeMs: stat.mtimeMs });
      }
    }
  }
  await walk(dir);
  return result.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export async function waitForGrowth(dir, minimumMs = 1200, timeoutMs = 20_000) {
  const first = await waitFor('FLV file', async () => (await listMedia(dir))[0] || false);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, Math.min(500, Math.max(1, deadline - Date.now()))));
    const files = await listMedia(dir);
    const sameFileGrowth = files.find(file => file.path === first.path && file.size > first.size);
    const replacementFile = files.find(file => file.path !== first.path && file.size > 0);
    const second = sameFileGrowth || replacementFile;
    if (second && Date.now() >= deadline - timeoutMs + minimumMs) return { first, second, newFile: !sameFileGrowth };
  }
  const files = await listMedia(dir);
  throw new Error(`FLV did not grow within ${timeoutMs}ms: ${first.size} -> ${files[0]?.size}`);
}

export function observeMediaGrowth(media, previous = new Map()) {
  const next = new Map();
  let grew = false;
  let newFiles = 0;
  let totalBytes = 0;
  for (const file of media) {
    const before = previous.get(file.path);
    if (!before) newFiles += 1;
    if (!before || file.size > before.size || file.mtimeMs > before.mtimeMs) grew = true;
    next.set(file.path, { size: file.size, mtimeMs: file.mtimeMs });
    totalBytes += file.size;
  }
  return { previous: next, grew, newFiles, totalBytes };
}

export async function shutdownGateway(runtimeDir) {
  const session = await readSession(runtimeDir);
  const control = await readControl(runtimeDir);
  const response = await fetch(new URL('/__shutdown', session.origin), {
    method: 'POST',
    headers: {
      origin: session.origin.replace(/\/$/, ''),
      'x-brec-token': control.token,
      'x-brec-csrf': control.csrf,
      'content-type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(10_000),
  });
  await response.arrayBuffer();
  assert.equal(response.ok, true);
}

export async function validateMedia(file) {
  const hash = crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
  runSync(ffmpeg, ['-hide_banner', '-v', 'warning', '-i', file, '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-']);
  return { hash, decodeExitCode: 0 };
}
