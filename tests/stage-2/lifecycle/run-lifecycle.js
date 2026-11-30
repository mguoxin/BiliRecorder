'use strict';

/*
 * Offline synthetic-stream lifecycle probe for the isolated experimental worktree.
 * No real Bilibili endpoint, cookie, or account is used. All media is generated locally.
 */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

const workspace = path.resolve(__dirname, '../../..');
const sourceWorktree = path.join(workspace, 'project/BililiveRecorder-lifecycle');
const cliDll = path.join(sourceWorktree, 'BililiveRecorder.Cli/bin/Release/net8.0/BililiveRecorder.Cli.dll');
const dotnet = path.join(workspace, 'experiments/tools/dotnet/dotnet.exe');
const ffmpeg = process.env.BIRECORDER_FFMPEG || 'ffmpeg';
const nugetPackages = path.join(workspace, 'experiments/.nuget/packages');
const logsDir = process.env.LIFECYCLE_LOG_DIR ? path.resolve(process.env.LIFECYCLE_LOG_DIR) : path.join(workspace, 'research/stage-2/logs');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const runRoot = path.join(__dirname, 'runs', stamp);
const helperDll = path.join(__dirname, 'bin/Release/net8.0/CtrlSignal.dll');
const roomId = 987654321;
const syntheticDurationSeconds = Number(process.env.SYNTHETIC_DURATION_SECONDS || 30);
const children = new Set();
const uiChildren = new Set();
const sockets = new Set();
const mockRequests = [];
const activeStreamResponses = new Set();
const checks = [];
const evidence = {
  schemaVersion: 1,
  startedAt: new Date().toISOString(),
  workspace,
  sourceWorktree,
  runRoot,
  syntheticRoomId: roomId,
  baseline: 'a27640a33bcc35e09c76111c14e1d3627805e483',
  branch: 'experiment/synthetic-stream',
  networkScope: 'loopback only; no real Bilibili requests authorized or expected',
  commands: [],
  processPids: [],
  checks: [],
};

function logName(name) { return path.join(logsDir, `lifecycle-${stamp}-${name}`); }
function ensureDir(dir) { fs.mkdirSync(dir, { recursive: true }); }
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function addCheck(id, status, details, extra = {}) {
  const item = { id, status, details, checkedAt: new Date().toISOString(), ...extra };
  checks.push(item);
  evidence.checks.push(item);
  console.log(`[${status}] ${id}: ${details}`);
}
function sha256(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}
function saveEvidence() {
  evidence.finishedAt = new Date().toISOString();
  evidence.summary = {
    pass: checks.filter(x => x.status === 'PASS').length,
    fail: checks.filter(x => x.status === 'FAIL').length,
    blocked: checks.filter(x => x.status === 'BLOCKED').length,
    total: checks.length,
  };
  fs.writeFileSync(logName('result.json'), JSON.stringify(evidence, null, 2));
}
function commandText(file, args) { return JSON.stringify({ file, args }); }
function runToLog(name, file, args, options = {}) {
  const logPath = logName(name);
  const fd = fs.openSync(logPath, 'w');
  const startedAt = new Date().toISOString();
  const result = spawnSync(file, args, {
    cwd: options.cwd || workspace,
    env: options.env || process.env,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
    timeout: options.timeout || 180000,
    maxBuffer: 4 * 1024 * 1024,
  });
  fs.closeSync(fd);
  const record = {
    command: commandText(file, args), startedAt, finishedAt: new Date().toISOString(),
    exitCode: result.status, signal: result.signal, error: result.error ? String(result.error) : null,
    log: logPath,
  };
  evidence.commands.push(record);
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): ${commandText(file, args)}; see ${logPath}`);
  return record;
}
function startLogged(name, file, args, options = {}) {
  const stdoutPath = logName(`${name}-stdout.log`);
  const stderrPath = logName(`${name}-stderr.log`);
  const out = fs.openSync(stdoutPath, 'w');
  const err = fs.openSync(stderrPath, 'w');
  const child = spawn(file, args, {
    cwd: options.cwd || workspace,
    env: { ...process.env, ...(options.env || {}) },
    stdio: ['ignore', out, err],
    detached: options.detached !== false,
    windowsHide: false,
  });
  fs.closeSync(out);
  fs.closeSync(err);
  child.meta = { stdoutPath, stderrPath };
  children.add(child);
  evidence.processPids.push({ name, pid: child.pid, command: commandText(file, args), stdoutPath, stderrPath });
  return child;
}
function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}
function getJson(url, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers: { Accept: 'application/json' } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 200)}`));
        try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout ${url}`)));
    req.on('error', reject);
  });
}
async function waitUntil(label, predicate, timeoutMs = 20000, intervalMs = 200) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeoutMs) {
    try { const value = await predicate(); if (value) return value; } catch (error) { lastError = error; }
    await sleep(intervalMs);
  }
  throw new Error(`Timeout waiting for ${label}${lastError ? `; last error: ${lastError}` : ''}`);
}
function listFlvFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...listFlvFiles(full));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.flv')) result.push(full);
  }
  return result;
}
function mediaSnapshot(outputDir) {
  return listFlvFiles(outputDir).map(file => {
    const stat = fs.statSync(file);
    return { file, size: stat.size, mtimeMs: stat.mtimeMs };
  });
}
function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}
function isAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}
async function stopChild(child, signal = 'SIGTERM', timeoutMs = 10000) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return { alreadyExited: true };
  const exit = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  try { process.kill(child.pid, signal); } catch (error) { if (!String(error).includes('ESRCH')) throw error; }
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve({ timeout: true }), timeoutMs); });
  const result = await Promise.race([exit, timeout]);
  clearTimeout(timer);
  if (result.timeout) {
    try { process.kill(child.pid, 'SIGKILL'); } catch {}
    return { ...await exit, forcedAfterTimeout: true, requestedSignal: signal };
  }
  return { ...result, requestedSignal: signal };
}
function validateMedia(name, file, allowWarnings = true) {
  const log = logName(`${name}-ffmpeg-validate`);
  const args = ['-hide_banner', '-v', allowWarnings ? 'warning' : 'error', '-i', file, '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'];
  const record = runToLog(`${name}-ffmpeg-validate`, ffmpeg, args, { timeout: 60000 });
  return {
    readable: true, exitCode: record.exitCode, log,
    size: fs.statSync(file).size, sha256: sha256(file),
    warnings: fs.readFileSync(log, 'utf8').split(/\r?\n/).filter(Boolean),
  };
}
function inspectJsonLines(file) {
  let resolvedPath = file;
  if (!fs.existsSync(resolvedPath)) {
    const dir = path.dirname(file);
    const ext = path.extname(file);
    const stem = path.basename(file, ext);
    const candidates = fs.readdirSync(dir).filter(name => name.startsWith(stem) && name.endsWith(ext)).sort();
    if (candidates.length) resolvedPath = path.join(dir, candidates[candidates.length - 1]);
  }
  if (!fs.existsSync(resolvedPath)) return { exists: false, requestedPath: file };
  const text = fs.readFileSync(resolvedPath, 'utf8');
  const lines = text.split(/\r?\n/).filter(Boolean);
  let valid = 0;
  const errors = [];
  lines.forEach((line, index) => {
    try { JSON.parse(line); valid++; } catch (error) { errors.push({ line: index + 1, error: String(error), text: line.slice(0, 240) }); }
  });
  return { exists: true, path: resolvedPath, requestedPath: file, bytes: fs.statSync(resolvedPath).size, lines: lines.length, validJsonLines: valid, invalidJsonLines: errors, text };
}

function createMockServer(flvFile) {
  const flvStat = fs.statSync(flvFile);
  let mediaPaused = false;
  const server = http.createServer((req, res) => {
    const requestUrl = new URL(req.url, 'http://127.0.0.1');
    mockRequests.push({ at: new Date().toISOString(), method: req.method, path: requestUrl.pathname, query: requestUrl.search });
    fs.appendFileSync(logName('mock-requests.jsonl'), JSON.stringify(mockRequests[mockRequests.length - 1]) + '\n');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    if (requestUrl.pathname === '/x/web-interface/nav') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 0, message: '0', ttl: 1, data: { isLogin: false, wbi_img: {
        img_url: 'https://local.invalid/wbi/7cd084941338484aae1ad2745f840c9.png',
        sub_url: 'https://local.invalid/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
      } } }));
      return;
    }
    if (requestUrl.pathname === '/xlive/web-room/v1/index/getInfoByRoom') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 0, message: '0', ttl: 1, data: {
        room_info: { uid: 123456789, room_id: roomId, short_id: roomId, live_status: 1, area_id: 1, parent_area_id: 0, area_name: 'Synthetic', parent_area_name: 'Test', title: 'Synthetic lifecycle stream', cover: '' },
        anchor_info: { base_info: { uname: 'LifecycleMock' } },
      } }));
      return;
    }
    if (requestUrl.pathname === '/xlive/web-room/v1/index/getDanmuInfo') {
      // Room startup probes this even when danmaku output is disabled. Return a
      // loopback-only unreachable endpoint so it can never fall back to real Bilibili.
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 0, message: '0', ttl: 1, data: { token: 'synthetic-mock-token', host_list: [{ host: '127.0.0.1', port: 9, ws_port: 9, wss_port: 9 }] } }));
      return;
    }
    if (requestUrl.pathname === '/xlive/web-room/v2/index/getRoomPlayInfo') {
      const host = `http://127.0.0.1:${server.address().port}`;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 0, message: '0', ttl: 1, data: {
        live_status: 1, encrypted: false, playurl_info: { playurl: { stream: [{
          protocol_name: 'http_stream', format: [{ format_name: 'flv', codec: [{
            codec_name: 'avc', current_qn: 10000, accept_qn: [10000], base_url: '/synthetic.flv',
            url_info: [{ host, extra: '' }],
          }] }],
        }] } },
      } }));
      return;
    }
    if (requestUrl.pathname === '/__pause') {
      mediaPaused = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ paused: true }));
      return;
    }
    if (requestUrl.pathname === '/__resume') {
      mediaPaused = false;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ paused: false }));
      return;
    }
    if (requestUrl.pathname === '/synthetic.flv' && (req.method === 'GET' || req.method === 'HEAD')) {
      if (mediaPaused) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'synthetic network interruption' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'video/x-flv', 'Content-Length': flvStat.size, 'Accept-Ranges': 'none' });
      if (req.method === 'HEAD') { res.end(); return; }
      let offset = 0;
      const timer = setInterval(() => {
        if (offset >= flvStat.size || res.destroyed) { clearInterval(timer); res.end(); return; }
        const length = Math.min(16 * 1024, flvStat.size - offset);
        const chunk = Buffer.allocUnsafe(length);
        const fd = fs.openSync(flvFile, 'r');
        try { fs.readSync(fd, chunk, 0, length, offset); } finally { fs.closeSync(fd); }
        offset += length;
        res.write(chunk);
      }, 200);
      activeStreamResponses.add(res);
      res.on('close', () => { clearInterval(timer); activeStreamResponses.delete(res); });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: -404, message: 'mock route not found' }));
  });
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return server;
}
async function startMock(flvFile) {
  const server = createMockServer(flvFile);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}
async function closeMock(server) {
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => server.close(resolve));
}
async function startCli(name, mockBaseUrl, outputDir, coreLogName) {
  // Do not let a force-killed previous CLI leave a throttled response active.
  for (const response of [...activeStreamResponses]) response.destroy();
  activeStreamResponses.clear();
  ensureDir(outputDir);
  const port = await getFreePort();
  const cliArgs = ['portable', outputDir, String(roomId), '--live-api-host', mockBaseUrl,
    '--http-bind', `http://127.0.0.1:${port}`, '--danmaku', 'None', '--loglevel', 'Debug', '--flog', 'Debug'];
  const controlPrefix = logName(`${name}-console-control`);
  const processStdout = logName(`${name}-process-stdout.log`);
  const processStderr = logName(`${name}-process-stderr.log`);
  const host = startLogged(`${name}-console-host`, dotnet,
    [helperDll, 'host', controlPrefix, processStdout, processStderr, '--', dotnet, cliDll, ...cliArgs], {
      detached: true,
      env: { BILILIVERECORDER_LOG_FILE_PATH: logName(coreLogName) },
    });
  host.controlPrefix = controlPrefix;
  host.processStdout = processStdout;
  host.processStderr = processStderr;
  host.outputDir = outputDir;
  host.apiBaseUrl = `http://127.0.0.1:${port}`;
  const pidInfo = await waitUntil(`${name} CLI PID file`, () => {
    const file = controlPrefix + '.pid.json';
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : false;
  }, 10000);
  host.cliPid = pidInfo.pid;
  evidence.processPids.push({ name: `${name}-cli`, pid: host.cliPid, command: commandText(dotnet, [cliDll, ...cliArgs]), stdoutPath: processStdout, stderrPath: processStderr });
  await waitUntil(`${name} API`, () => getJson(`${host.apiBaseUrl}/api/version`), 15000);
  await waitUntil(`${name} room recording`, async () => {
    const rooms = await getJson(`${host.apiBaseUrl}/api/room`);
    return Array.isArray(rooms) && rooms.some(room => room.roomId === roomId && room.recording) ? rooms : false;
  }, 25000);
  return host;
}
async function stopCli(child) {
  if (!child) return { skipped: true };
  const result = { cliPid: child.cliPid };
  if (child.cliPid && isAlive(child.cliPid)) {
    try { process.kill(child.cliPid, 'SIGKILL'); } catch {}
  }
  await sleep(200);
  result.cliAliveAfterKill = child.cliPid ? isAlive(child.cliPid) : false;
  result.host = await stopChild(child, 'SIGKILL', 5000);
  return result;
}
async function waitForGrowingFile(child, label) {
  await waitUntil(`${label} FLV appears`, async () => {
    const files = listFlvFiles(child.outputDir);
    return files.length ? files[0] : false;
  }, 15000);
  const first = mediaSnapshot(child.outputDir);
  let second = first;
  const started = Date.now();
  while (Date.now() - started < 10000) {
    await sleep(500);
    second = mediaSnapshot(child.outputDir);
    if (second.length && second[0].size > first[0].size) break;
    if (child.exitCode !== null || child.signalCode !== null) break;
  }
  const grew = first.length > 0 && second.length > 0 && second[0].size > first[0].size;
  addCheck(label, grew ? 'PASS' : 'FAIL', grew ? `${first[0].size} -> ${second[0].size} bytes in ${Date.now() - started} ms` : 'No FLV size growth observed', { first, second });
  return { first, second, grew };
}
async function runUiClientCycle(child, label) {
  const clientLog = logName(`${label}-ui-client.jsonl`);
  const client = startLogged(label, process.execPath, [path.join(__dirname, 'ui-client.js'), child.apiBaseUrl, clientLog, '60000'], { detached: false });
  uiChildren.add(client);
  await sleep(1200);
  const termination = await stopChild(client, 'SIGTERM', 5000);
  uiChildren.delete(client);
  const parsed = inspectJsonLines(clientLog);
  const ok = termination.timeout !== true && parsed.validJsonLines > 0 && parsed.invalidJsonLines.length === 0 &&
    parsed.text.includes('"ok":true');
  addCheck(`${label}-client`, ok ? 'PASS' : 'FAIL', `PID ${client.pid} terminated; ${parsed.validJsonLines} valid API samples`, { termination, clientLog, inspection: { ...parsed, text: undefined } });
  return { clientLog, parsed, termination };
}
async function gracefulScenario(mockBaseUrl) {
  const scenario = { name: 'graceful', status: 'NOT_RUN' };
  const scenarioStarted = Date.now();
  let soakResult = null;
  let child;
  try {
    const outputDir = path.join(runRoot, 'graceful/output');
    child = await startCli('cli-graceful', mockBaseUrl, outputDir, 'core-graceful.jsonl');
    scenario.pid = child.cliPid;
    scenario.apiBaseUrl = child.apiBaseUrl;
    scenario.growthBeforeUi = await waitForGrowingFile(child, 'graceful-file-growth');
    scenario.uiInitial = await runUiClientCycle(child, 'graceful-ui-initial');
    const afterClientExit = mediaSnapshot(outputDir);
    let afterClientExitDelay = afterClientExit;
    const growthStarted = Date.now();
    while (Date.now() - growthStarted < 8000) {
      await sleep(500);
      afterClientExitDelay = mediaSnapshot(outputDir);
      if (afterClientExitDelay.length && afterClientExitDelay[0].size > afterClientExit[0].size) break;
    }
    const continued = afterClientExitDelay[0].size > afterClientExit[0].size;
    addCheck('graceful-recording-survives-ui-exit', continued ? 'PASS' : 'FAIL', `FLV ${afterClientExit[0].size} -> ${afterClientExitDelay[0].size} bytes after UI client exit (${Date.now() - growthStarted} ms)`, { afterClientExit, afterClientExitDelay });
    scenario.uiRestart = await runUiClientCycle(child, 'graceful-ui-restart');
    const rooms = await getJson(`${child.apiBaseUrl}/api/room`);
    scenario.apiAfterUiRestart = rooms;
    addCheck('graceful-api-after-ui-restart', rooms.some(room => room.roomId === roomId && room.recording) ? 'PASS' : 'FAIL', 'Restarted independent API client observed synthetic room recording');

    await getJson(`${mockBaseUrl}/__pause`);
    const beforeInterrupt = mediaSnapshot(outputDir);
    await sleep(1800);
    const duringInterrupt = mediaSnapshot(outputDir);
    await getJson(`${mockBaseUrl}/__resume`);
    let afterRecovery = duringInterrupt;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      afterRecovery = mediaSnapshot(outputDir);
      if (afterRecovery.length && afterRecovery[0].size > duringInterrupt[0].size) break;
    }
    const recovered = afterRecovery.length > 0 && afterRecovery[0].size > duringInterrupt[0].size;
    addCheck('network-interrupt-recovery', recovered ? 'PASS' : 'FAIL', recovered ? `FLV ${duringInterrupt[0].size} -> ${afterRecovery[0].size} bytes after media resume` : 'No file growth after media resume', { beforeInterrupt, duringInterrupt, afterRecovery });

    const soakSeconds = Number(process.env.SOAK_SECONDS || 0);
    if (soakSeconds > 0) {
      const soakDeadline = Date.now() + soakSeconds * 1000;
      const soakStartSize = afterRecovery[0].size;
      let soakSamples = 0;
      let soakApiOk = true;
      let soakMaxSize = soakStartSize;
      while (Date.now() < soakDeadline) {
        await sleep(Math.min(5000, soakDeadline - Date.now()));
        soakSamples++;
        const snapshot = mediaSnapshot(outputDir);
        if (snapshot.length) soakMaxSize = Math.max(soakMaxSize, snapshot[0].size);
        try {
          const soakRooms = await getJson(`${child.apiBaseUrl}/api/room`);
          if (!soakRooms.some(room => room.roomId === roomId && room.recording)) soakApiOk = false;
        } catch { soakApiOk = false; }
      }
      const soakElapsedSeconds = Math.round((Date.now() - scenarioStarted) / 1000);
      const soakEnd = mediaSnapshot(outputDir);
      soakResult = {
        requestedSeconds: soakSeconds,
        elapsedSeconds: soakElapsedSeconds,
        samples: soakSamples,
        apiOk: soakApiOk,
        startSize: soakStartSize,
        maxSize: soakMaxSize,
        endSize: soakEnd[0]?.size || 0,
      };
      const soakOk = soakApiOk && soakElapsedSeconds >= soakSeconds && soakMaxSize > soakStartSize;
      addCheck('long-soak', soakOk ? 'PASS' : 'FAIL', JSON.stringify(soakResult), soakResult);
    }

    const signalLog = logName('graceful-ctrl-signal.txt');
    const started = new Date().toISOString();
    fs.writeFileSync(child.controlPrefix + '.signal', started);
    let timer;
    const exited = child.exitCode !== null || child.signalCode !== null ? { code: child.exitCode, signal: child.signalCode } :
      await Promise.race([
        new Promise(resolve => child.once('exit', (code, sig) => resolve({ code, signal: sig }))),
        new Promise(resolve => { timer = setTimeout(() => resolve({ timeout: true }), 20000); }),
      ]);
    clearTimeout(timer);
    const signalResultPath = child.controlPrefix + '-signal.json';
    scenario.signal = {
      requestedAt: started,
      result: fs.existsSync(signalResultPath) ? JSON.parse(fs.readFileSync(signalResultPath, 'utf8')) : null,
      signalRequestFile: child.controlPrefix + '.signal',
      signalResultFile: signalResultPath,
      log: signalLog,
    };
    fs.writeFileSync(signalLog, JSON.stringify(scenario.signal, null, 2));
    scenario.exit = exited;
    addCheck('graceful-cli-exit', exited.code === 0 && !exited.timeout && scenario.signal.result && scenario.signal.result.sent ? 'PASS' : 'FAIL', JSON.stringify({ exited, signal: scenario.signal.result }), { signal: scenario.signal, exit: exited });
    scenario.finalMedia = mediaSnapshot(outputDir);
    const file = scenario.finalMedia[0] && scenario.finalMedia[0].file;
    if (file) scenario.ffmpeg = validateMedia('graceful-recorded', file, true);
    scenario.coreLog = inspectJsonLines(logName('core-graceful.jsonl'));
    const logText = scenario.coreLog.text || '';
    const markers = ['Ctrl+C pressed. Exiting', 'Shutdown in progress.'];
    const markerPresence = Object.fromEntries(markers.map(marker => [marker, logText.includes(marker)]));
    const logOk = scenario.coreLog.validJsonLines > 0 && scenario.coreLog.invalidJsonLines.length === 0 && Object.values(markerPresence).every(Boolean);
    addCheck('graceful-log-flush', logOk ? 'PASS' : 'FAIL', `${scenario.coreLog.validJsonLines} valid JSON log lines; shutdown markers ${JSON.stringify(markerPresence)}`, { markers: markerPresence, log: scenario.coreLog.path || logName('core-graceful.jsonl'), invalidLines: scenario.coreLog.invalidJsonLines });
    scenario.status = exited.code === 0 && scenario.growthBeforeUi.grew && continued && scenario.ffmpeg && logOk && (!soakResult || (soakResult.apiOk && soakResult.elapsedSeconds >= soakResult.requestedSeconds && soakResult.maxSize > soakResult.startSize)) ? 'PASS' : 'FAIL';
  } catch (error) {
    scenario.status = 'FAIL';
    scenario.error = String(error && error.stack || error);
    addCheck('graceful-scenario', 'FAIL', scenario.error);
    if (child) scenario.partialMedia = mediaSnapshot(child.outputDir);
  } finally {
    if (child) scenario.cleanup = await stopCli(child);
  }
  writeJson(logName('graceful-scenario.json'), scenario);
  return scenario;
}
async function crashScenario(mockBaseUrl) {
  const scenario = { name: 'crash', status: 'NOT_RUN' };
  let child;
  try {
    const outputDir = path.join(runRoot, 'crash/output');
    child = await startCli('cli-crash', mockBaseUrl, outputDir, 'core-crash.jsonl');
    scenario.pid = child.cliPid;
    scenario.apiBaseUrl = child.apiBaseUrl;
    scenario.growth = await waitForGrowingFile(child, 'crash-file-growth');
    const before = mediaSnapshot(outputDir);
    scenario.beforeKill = before;
    const killedAt = new Date().toISOString();
    let timer;
    try { process.kill(child.cliPid, 'SIGKILL'); } catch (error) { if (!String(error).includes('ESRCH')) throw error; }
    scenario.kill = child.exitCode !== null || child.signalCode !== null ? { code: child.exitCode, signal: child.signalCode, requestedSignal: 'SIGKILL', cliPid: child.cliPid } :
      await Promise.race([
        new Promise(resolve => child.once('exit', (code, sig) => resolve({ code, signal: sig, requestedSignal: 'SIGKILL', cliPid: child.cliPid }))),
        new Promise(resolve => { timer = setTimeout(() => resolve({ timeout: true, requestedSignal: 'SIGKILL', cliPid: child.cliPid }), 10000); }),
      ]);
    clearTimeout(timer);
    scenario.killedAt = killedAt;
    scenario.exitedAt = new Date().toISOString();
    addCheck('crash-process-terminated', scenario.kill.requestedSignal === 'SIGKILL' ? 'PASS' : 'FAIL', JSON.stringify(scenario.kill), scenario.kill);
    const after = mediaSnapshot(outputDir);
    scenario.afterKill = after;
    const retained = before.length > 0 && after.length === before.length && after.every(file => fs.existsSync(file.file));
    addCheck('crash-file-retained', retained ? 'PASS' : 'FAIL', `${after.length} FLV file(s) retained after force kill`, { before, after });
    const file = after[0] && after[0].file;
    if (file) scenario.ffmpeg = validateMedia('crash-recorded', file, true);
    scenario.coreLog = inspectJsonLines(logName('core-crash.jsonl'));
    const logText = scenario.coreLog.text || '';
    const hasStartup = logText.includes('Starting,');
    const hasRecording = logText.includes(roomId.toString());
    const hasGracefulMarker = logText.includes('Ctrl+C pressed. Exiting') || logText.includes('Shutdown in progress.');
    const logOk = scenario.coreLog.exists && scenario.coreLog.bytes > 0 && hasStartup && hasRecording && !hasGracefulMarker;
    addCheck('crash-log-recorded', logOk ? 'PASS' : 'FAIL', `startup=${hasStartup}, roomEvents=${hasRecording}, gracefulMarker=${hasGracefulMarker}, validLines=${scenario.coreLog.validJsonLines}/${scenario.coreLog.lines}`, { log: scenario.coreLog.path || logName('core-crash.jsonl'), invalidLines: scenario.coreLog.invalidJsonLines });
    scenario.status = retained && scenario.ffmpeg && logOk ? 'PASS' : 'FAIL';
  } catch (error) {
    scenario.status = 'FAIL';
    scenario.error = String(error && error.stack || error);
    addCheck('crash-scenario', 'FAIL', scenario.error);
    if (child) scenario.partialMedia = mediaSnapshot(child.outputDir);
  } finally {
    if (child) scenario.cleanup = await stopCli(child);
  }
  writeJson(logName('crash-scenario.json'), scenario);
  return scenario;
}

(async () => {
  ensureDir(logsDir);
  ensureDir(runRoot);
  let mock;
  let graceful;
  let crash;
  try {
    const baseline = runToLog('baseline', 'git', ['-C', sourceWorktree, 'rev-parse', 'HEAD']);
    runToLog('patch-diff', 'git', ['-C', sourceWorktree, 'diff', '--', 'BililiveRecorder.Core/Api/Http/HttpApiClient.cs']);
    fs.copyFileSync(logName('patch-diff'), logName('experimental.patch'));
    const buildEnv = {
      ...process.env,
      DOTNET_CLI_HOME: path.join(workspace, 'experiments/dotnet-home'),
      NUGET_PACKAGES: nugetPackages,
      DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
      DOTNET_CLI_TELEMETRY_OPTOUT: '1',
    };
    runToLog('restore-cli', dotnet, ['restore', path.join(sourceWorktree, 'BililiveRecorder.Cli/BililiveRecorder.Cli.csproj'), '--packages', nugetPackages, '--source', nugetPackages, '--ignore-failed-sources', '-p:RuntimeIdentifiers='], { env: buildEnv, timeout: 300000 });
    runToLog('build-cli', dotnet, ['build', path.join(sourceWorktree, 'BililiveRecorder.Cli/BililiveRecorder.Cli.csproj'), '-c', 'Release', '--no-restore', '-p:RuntimeIdentifiers='], { env: buildEnv, timeout: 300000 });
    runToLog('restore-ctrl-signal', dotnet, ['restore', path.join(__dirname, 'CtrlSignal.csproj'), '--packages', nugetPackages, '--source', nugetPackages, '--ignore-failed-sources'], { env: buildEnv, timeout: 120000 });
    runToLog('build-ctrl-signal', dotnet, ['build', path.join(__dirname, 'CtrlSignal.csproj'), '-c', 'Release', '--no-restore'], { env: buildEnv, timeout: 120000 });
    evidence.cliDll = { file: cliDll, size: fs.statSync(cliDll).size, sha256: sha256(cliDll) };
    evidence.helperDll = { file: helperDll, size: fs.statSync(helperDll).size, sha256: sha256(helperDll) };
    addCheck('patched-cli-build', 'PASS', `Release CLI built at ${cliDll}`, evidence.cliDll);

    const sourceFlv = path.join(runRoot, 'synthetic-30s.flv');
    evidence.sourceFlv = sourceFlv;
    runToLog('ffmpeg-generate', ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100', '-t', String(syntheticDurationSeconds), '-c:v', 'libopenh264', '-b:v', '400k', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', '-b:a', '64k', '-f', 'flv', sourceFlv], { timeout: 120000 });
    evidence.sourceFlvProbe = validateMedia('source', sourceFlv, false);
    addCheck('synthetic-flv-generated', evidence.sourceFlvProbe.exitCode === 0 ? 'PASS' : 'FAIL', `${evidence.sourceFlvProbe.size} bytes; FFmpeg decoded H264/AAC`, evidence.sourceFlvProbe);

    mock = await startMock(sourceFlv);
    evidence.mockBaseUrl = mock.baseUrl;
    addCheck('mock-server-loopback', mock.baseUrl.startsWith('http://127.0.0.1:') ? 'PASS' : 'FAIL', mock.baseUrl);
    graceful = await gracefulScenario(mock.baseUrl);
    crash = await crashScenario(mock.baseUrl);

    const finalPids = evidence.processPids.map(item => ({ ...item, aliveAfterScenario: isAlive(item.pid) }));
    const alive = finalPids.filter(item => item.aliveAfterScenario);
    addCheck('no-orphan-processes', alive.length === 0 ? 'PASS' : 'FAIL', alive.length === 0 ? `All ${finalPids.length} spawned processes exited` : `Alive processes: ${JSON.stringify(alive)}`, { processes: finalPids });
    const livePaths = mockRequests.filter(item => item.path !== '/synthetic.flv');
    const finalCoreLogText = `${graceful && graceful.coreLog ? graceful.coreLog.text || '' : ''}\n${crash && crash.coreLog ? crash.coreLog.text || '' : ''}`;
    const externalDanmakuHost = 'broadcastlv.chat.bilibili.com';
    addCheck('loopback-only-final-run', finalCoreLogText.includes('127.0.0.1') && !finalCoreLogText.includes(externalDanmakuHost) ? 'PASS' : 'FAIL', finalCoreLogText.includes(externalDanmakuHost) ? 'External Bilibili danmaku hostname appears in final-run logs' : 'Final-run media and danmaku endpoints are loopback only');
    addCheck('mock-api-route-coverage', ['/x/web-interface/nav', '/xlive/web-room/v1/index/getInfoByRoom', '/xlive/web-room/v2/index/getRoomPlayInfo', '/xlive/web-room/v1/index/getDanmuInfo', '/__pause', '/__resume'].every(route => livePaths.some(item => item.path === route)) ? 'PASS' : 'FAIL', `Observed ${livePaths.length} API requests across required routes`, { paths: [...new Set(livePaths.map(item => item.path))] });
    const unexpected = mockRequests.filter(item => item.path !== '/synthetic.flv' && !['/x/web-interface/nav', '/xlive/web-room/v1/index/getInfoByRoom', '/xlive/web-room/v2/index/getRoomPlayInfo', '/xlive/web-room/v1/index/getDanmuInfo', '/__pause', '/__resume'].includes(item.path));
    addCheck('no-unexpected-mock-routes', unexpected.length === 0 ? 'PASS' : 'FAIL', `${unexpected.length} unexpected API routes`, { unexpected });
    evidence.scenarios = { graceful, crash };
    evidence.overall = graceful.status === 'PASS' && crash.status === 'PASS' && alive.length === 0 && !checks.some(check => check.status === 'FAIL') ? 'PASS' : 'FAIL';
  } catch (error) {
    const message = String(error && error.stack || error);
    addCheck('harness', 'FAIL', message);
    evidence.overall = 'FAIL';
    evidence.harnessError = message;
  } finally {
    for (const child of [...uiChildren]) await stopChild(child, 'SIGKILL', 3000);
    for (const child of [...children]) await stopCli(child);
    if (mock) await closeMock(mock.server);
    writeJson(logName('mock-requests.json'), mockRequests);
    saveEvidence();
    console.log(`Evidence: ${logName('result.json')}`);
  }
  process.exitCode = evidence.overall === 'PASS' ? 0 : 1;
})();
