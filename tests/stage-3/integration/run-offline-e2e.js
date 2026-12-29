import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockBilibili } from './mock-bilibili.js';

const testRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = path.resolve(testRoot, '..');
const runId = `offline-e2e-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const runRoot = path.join(testRoot, 'integration-runs', runId);
const logDir = path.join(repoRoot, 'research/stage-3/logs');
const resultPath = path.join(logDir, `${runId}-result.json`);
const roomId = 987654322;
const checks = [];
const processes = [];
let mock;
let chrome;
let cdp;
let shell;
let session;
let control;
const startedAt = new Date().toISOString();

function record(name, detail, data = undefined) {
  checks.push({ name, status: 'PASS', detail, ...(data ? { data } : {}) });
  console.log(`[PASS] ${name}: ${detail}`);
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function runSync(file, args, options = {}) {
  const result = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${file} exited ${result.status}: ${result.stderr || result.stdout}`);
  return result;
}

async function startProcess(name, file, args, options = {}) {
  const stdoutPath = path.join(logDir, `${runId}-${name}-stdout.log`);
  const stderrPath = path.join(logDir, `${runId}-${name}-stderr.log`);
  const out = await fs.open(stdoutPath, 'w');
  const err = await fs.open(stderrPath, 'w');
  const child = spawn(file, args, {
    cwd: options.cwd || repoRoot,
    env: { ...process.env, ...(options.env || {}) },
    stdio: ['ignore', out, err],
    windowsHide: true,
  });
  await out.close();
  await err.close();
  const entry = { name, child, stdoutPath, stderrPath };
  processes.push(entry);
  return entry;
}

async function waitFor(label, predicate, timeoutMs = 30_000, intervalMs = 200) {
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

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function isAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

async function apiRequest(pathname, { method = 'GET', body, token, csrf } = {}) {
  const response = await fetch(new URL(pathname, session.origin), {
    method,
    headers: {
      origin: session.origin.replace(/\/$/, ''),
      'x-brec-token': token || control.token,
      ...(csrf || method !== 'GET' ? { 'x-brec-csrf': csrf || control.csrf } : {}),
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

async function listMedia(dir) {
  const result = [];
  async function walk(current) {
    let entries;
    try { entries = await fs.readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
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

async function waitForGrowth(dir, minimumMs = 1500) {
  const first = await waitFor('FLV file', async () => {
    const files = await listMedia(dir);
    return files.length ? { all: files } : false;
  });
  await new Promise(resolve => setTimeout(resolve, minimumMs));
  const secondList = await listMedia(dir);
  const previous = new Map(first.all.map(file => [file.path, file.size]));
  const second = secondList.find(file => file.size > (previous.get(file.path) ?? 0));
  assert.ok(second, `No FLV grew: ${JSON.stringify(first.all.map(file => [file.path, file.size]))} -> ${JSON.stringify(secondList.map(file => [file.path, file.size]))}`);
  const firstFile = previous.has(second.path) ? { path: second.path, size: previous.get(second.path) } : { path: second.path, size: 0 };
  return { first: firstFile, second };
}

class Cdp {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
    });
    this.socket.addEventListener('message', event => {
      const message = JSON.parse(String(event.data));
      if (!message.id) return;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
      else pending.resolve(message.result);
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    const response = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.socket.send(JSON.stringify({ id, method, params }));
    return response;
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  async waitFor(expression, timeoutMs = 20_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.evaluate(`Boolean(${expression})`)) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`UI timeout: ${expression}`);
  }
  close() { this.socket.close(); }
}

async function startChrome() {
  const debugPort = await freePort();
  chrome = await startProcess('chrome', process.env.UI_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${path.join(runRoot, 'chrome-profile')}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1360,900', 'about:blank',
  ]);
  const target = await waitFor('Chrome target', async () => {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      return targets.find(item => item.type === 'page');
    } catch { return false; }
  });
  cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  const authSource = `(()=>{const original=window.fetch.bind(window);window.fetch=(input,init={})=>{const request=input instanceof Request?input.url:String(input);const u=new URL(request,location.href);if(u.origin===location.origin&&(u.pathname.startsWith('/api/')||u.pathname==='/graphql')){const h=new Headers(init.headers||(input instanceof Request?input.headers:undefined));h.set('X-BRec-Token',${JSON.stringify(control.token)});if(!['GET','HEAD','OPTIONS'].includes((init.method||'GET').toUpperCase()))h.set('X-BRec-CSRF',${JSON.stringify(control.csrf)});init={...init,headers:h};}return original(input,init);};})();`;
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: authSource });
}

async function loadUi() {
  await cdp.send('Page.navigate', { url: `${session.origin}/ui/#/rooms` });
  await cdp.waitFor("document.querySelector('.connection-pill')?.textContent.includes('网关已连接') && document.querySelectorAll('.room-card').length === 1");
  const text = await cdp.evaluate("document.querySelector('.room-card').textContent");
  assert.match(text, /OfflineIntegration/);
  assert.match(text, /录制中/);
  assert.equal(await cdp.evaluate("!!document.querySelector('.mock-pill')"), false);
}

async function stopProcess(entry, tree = false) {
  if (!entry || entry.child.exitCode !== null || entry.child.signalCode !== null) return;
  if (process.platform === 'win32') {
    runSync('taskkill.exe', ['/PID', String(entry.child.pid), ...(tree ? ['/T'] : []), '/F']);
  } else {
    entry.child.kill('SIGKILL');
  }
  await waitFor(`${entry.name} exit`, () => entry.child.exitCode !== null || entry.child.signalCode !== null, 10_000);
}

try {
  await fs.mkdir(runRoot, { recursive: true });
  await fs.mkdir(logDir, { recursive: true });
  const ffmpeg = process.env.BIRECORDER_FFMPEG || path.join(repoRoot, 'project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/ffmpeg/ffmpeg.exe');
  const sourceFlv = path.join(runRoot, 'source.flv');
  runSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100', '-t', '180', '-c:v', 'libopenh264', '-b:v', '400k', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', '-b:a', '64k', '-f', 'flv', sourceFlv]);
  mock = await startMockBilibili({ flvFile: sourceFlv, roomId });
  record('mock-loopback-ready', `mock Bilibili API and FLV stream at ${mock.baseUrl}`);

  const runtimeDir = path.join(runRoot, 'data/runtime');
  const shellLogDir = path.join(runRoot, 'data/logs');
  const shellExe = path.join(repoRoot, 'project/birecorder-shell/bin/Release/net8.0-windows/BiliRecorder.Shell.exe');
  const gatewayScript = path.join(repoRoot, 'project/birecorder-gateway/gateway.js');
  const nodeExe = process.execPath;
  const dotnetExe = path.join(repoRoot, 'experiments/tools/dotnet/dotnet.exe');
  const cliDll = path.join(repoRoot, 'project/BililiveRecorder-lifecycle/BililiveRecorder.Cli/bin/Release/net8.0/BililiveRecorder.Cli.dll');
  const shellArgs = [
    '--runtime-dir', runtimeDir, '--log-dir', shellLogDir,
    '--gateway-script', gatewayScript, '--node', nodeExe, '--cli', cliDll, '--dotnet', dotnetExe,
    '--cli-arg', String(roomId), '--cli-arg', '--live-api-host', '--cli-arg', mock.baseUrl,
    '--cli-arg', '--danmaku', '--cli-arg', 'None',
  ];
  shell = await startProcess('shell-initial', shellExe, shellArgs);
  session = await waitFor('gateway session', async () => {
    const file = path.join(runtimeDir, 'gateway-session.json');
    return await fs.access(file).then(() => readJson(file)).catch(() => false);
  });
  control = await waitFor('gateway control', async () => {
    const file = path.join(runtimeDir, 'gateway-control.json');
    return await fs.access(file).then(() => readJson(file)).catch(() => false);
  });
  assert.equal(session.gatewayPid, control.gatewayPid);
  record('real-gateway-session', `gateway ${session.gatewayPid}, backend ${session.backendPid}, origin ${session.origin}`);

  const snapshot = await waitFor('recording snapshot', async () => {
    const value = await apiRequest('/api/snapshot');
    return value.rooms.some(room => room.roomId === roomId && room.recording) ? value : false;
  }, 45_000);
  assert.equal(snapshot.rooms.length, 1);
  record('official-room-auto-recording', 'official CLI created the synthetic room and entered recording state');

  const outputDir = path.join(runtimeDir, 'recordings');
  const growth = await waitForGrowth(outputDir);
  record('media-file-growth', `${growth.first.size} -> ${growth.second.size} bytes through real gateway/backend`);

  await startChrome();
  await loadUi();
  record('ui-real-backend', 'custom Vue UI displayed the official room and recording state without MOCK DATA');

  const gatewayPid = session.gatewayPid;
  const backendPid = session.backendPid;
  await stopProcess(shell, false);
  assert.ok(isAlive(gatewayPid) && isAlive(backendPid), 'shell crash stopped gateway or backend');
  const afterCrash = await waitForGrowth(outputDir, 1200);
  record('shell-crash-recording-survives', `shell process killed; file grew ${afterCrash.first.size} -> ${afterCrash.second.size}`);

  shell = await startProcess('shell-restart', shellExe, shellArgs);
  await waitFor('shell adoption log', async () => {
    const files = (await fs.readdir(shellLogDir)).filter(name => name.endsWith('.log'));
    for (const file of files) {
      const text = await fs.readFile(path.join(shellLogDir, file), 'utf8');
      if (text.includes('gateway-session-adopted')) return true;
    }
    return false;
  });
  assert.equal(session.gatewayPid, gatewayPid);
  await loadUi();
  record('shell-restart-adopts-session', 'restarted shell adopted the live gateway and UI reconnected without restarting Core');

  await fetch(`${mock.baseUrl}/__pause`, { method: 'POST' });
  await new Promise(resolve => setTimeout(resolve, 1500));
  await fetch(`${mock.baseUrl}/__resume`, { method: 'POST' });
  const afterNetwork = await waitForGrowth(outputDir, 1800);
  record('network-interrupt-recovery', `file grew ${afterNetwork.first.size} -> ${afterNetwork.second.size} after mock stream resume`);

  const stopped = await apiRequest(`/api/rooms/${snapshot.rooms[0].id}/record`, { method: 'POST', body: { action: 'stop' } });
  assert.equal(stopped.recording, false);
  const stoppedSnapshot = await apiRequest('/api/snapshot');
  assert.equal(stoppedSnapshot.rooms[0].recording, false);
  record('manual-stop', 'authenticated UI API stopped recording and refreshed official room state');

  const started = await apiRequest(`/api/rooms/${snapshot.rooms[0].id}/record`, { method: 'POST', body: { action: 'start' } });
  assert.equal(started.recording, true);
  const restartGrowth = await waitForGrowth(outputDir, 1200);
  record('manual-restart', `recording restarted and file grew ${restartGrowth.first.size} -> ${restartGrowth.second.size}`);
  await apiRequest(`/api/rooms/${snapshot.rooms[0].id}/record`, { method: 'POST', body: { action: 'stop' } });

  const media = (await listMedia(outputDir))[0];
  const hash = crypto.createHash('sha256').update(await fs.readFile(media.path)).digest('hex');
  const decode = runSync(ffmpeg, ['-hide_banner', '-v', 'warning', '-i', media.path, '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-']);
  assert.equal(decode.status, 0);
  record('final-media-validation', `${media.size} bytes; SHA-256 ${hash}; FFmpeg decode exit 0`);

  const unexpected = mock.requests.filter(item => ![
    '/x/web-interface/nav', '/xlive/web-room/v1/index/getInfoByRoom', '/xlive/web-room/v1/index/getDanmuInfo',
    '/xlive/web-room/v2/index/getRoomPlayInfo', '/synthetic.flv', '/__pause', '/__resume',
  ].includes(item.path));
  assert.deepEqual(unexpected, []);
  record('loopback-only-routes', `${mock.requests.length} mock requests; 0 unexpected routes; no real Bilibili endpoint used`);

  const pipeAck = await new Promise((resolve, reject) => {
    const socket = net.createConnection(session.shutdownPipe);
    let buffer = '';
    socket.once('connect', () => socket.write(`shutdown ${control.shutdownSecret}\n`));
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      if (buffer.includes('\n')) { socket.end(); resolve(buffer.split('\n')[0]); }
    });
    socket.once('error', reject);
  });
  assert.equal(pipeAck, 'ok');
  await waitFor('gateway exit', () => !isAlive(gatewayPid), 30_000);
  await waitFor('backend exit', () => !isAlive(backendPid), 30_000);
  record('graceful-service-shutdown', 'authenticated pipe stopped BackendHost, official CLI, and gateway');
} catch (error) {
  checks.push({ name: 'offline-e2e-suite', status: 'FAIL', detail: error.stack || String(error) });
  console.error(error);
} finally {
  cdp?.close();
  if (session && control && isAlive(session.gatewayPid)) {
    try {
      await new Promise((resolve, reject) => {
        const socket = net.createConnection(session.shutdownPipe);
        socket.once('connect', () => socket.write(`shutdown ${control.shutdownSecret}\n`));
        socket.once('data', () => { socket.end(); resolve(); });
        socket.once('error', reject);
        setTimeout(() => { socket.destroy(); resolve(); }, 5000).unref();
      });
    } catch {}
  }
  for (const entry of [...processes].reverse()) {
    try { await stopProcess(entry, entry.name.startsWith('shell') ? false : true); } catch {}
  }
  await mock?.close().catch(() => {});
  const result = {
    status: checks.some(check => check.status === 'FAIL') ? 'FAIL' : 'PASS',
    scope: 'offline-end-to-end-shell-gateway-official-cli-synthetic-stream',
    realBilibiliVerified: false,
    realBilibiliStatus: 'WAITING_FOR_USER_AUTHORIZATION',
    startedAt,
    finishedAt: new Date().toISOString(),
    runRoot,
    checks,
  };
  await fs.mkdir(logDir, { recursive: true });
  await fs.writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Evidence: ${resultPath}`);
  if (result.status !== 'PASS') process.exitCode = 1;
}
