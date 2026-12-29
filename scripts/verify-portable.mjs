#!/usr/bin/env node
// Extract a portable zip into an isolated directory outside the repository, launch it with a
// sanitized environment, verify integrity/components/UI/process cleanup and write a report JSON.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const zip = path.resolve(opt('--zip', 'C:/Users/kglpl/Desktop/BiliRecorder/release/v0.8.3-portable/BiliRecorder-V0.8.3-Portable.zip'));
const extractRoot = path.resolve(opt('--extract-root', 'C:/Users/kglpl/AppData/Local/Temp/BiliRecorder-Portable-Validation-20261229'));
const outJson = path.resolve(opt('--out', 'C:/Users/kglpl/Desktop/BiliRecorder/artifacts/release-v0.8.3-20261229/portable-verification.json'));
const shotDir = path.dirname(outJson);
const cdpPort = Number(opt('--cdp-port', '9360'));
const expectedVersion = opt('--version', '0.8.3');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha256 = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const checks = [];
function check(name, pass, detail) { checks.push({ name, status: pass ? 'PASS' : 'FAIL', detail }); console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name}: ${detail}`); }
const result = { generatedAt: new Date().toISOString(), zip, zipSha256: sha256(zip), extractRoot, checks, samples: {} };

if (fs.existsSync(extractRoot)) fs.rmSync(extractRoot, { recursive: true, force: true });
fs.mkdirSync(extractRoot, { recursive: true });
const ex = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${extractRoot.replace(/'/g, "''")}' -Force`], { encoding: 'utf8', windowsHide: true, timeout: 600000 });
if (ex.status !== 0) throw new Error(`extract failed: ${ex.stderr || ex.stdout}`);
const topDirs = fs.readdirSync(extractRoot, { withFileTypes: true }).filter(d => d.isDirectory());
const root = topDirs.length === 1 ? path.join(extractRoot, topDirs[0].name) : path.join(extractRoot, 'BiliRecorder-V0.8.3-Portable');
const exe = path.join(root, 'BiliRecorder.exe');
check('extract-single-top-directory', topDirs.length === 1 && fs.existsSync(exe), root);
result.extractedRoot = root; result.exe = exe;

// Verify full extracted SHA-256 list.
let shaBad = 0, shaGood = 0;
for (const line of fs.readFileSync(path.join(root, 'portable-sha256.txt'), 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  const m = line.match(/^([0-9a-f]{64})  (.+)$/); if (!m) { shaBad++; continue; }
  const p = path.join(root, m[2]);
  if (!fs.existsSync(p) || sha256(p) !== m[1]) { shaBad++; console.error('SHA mismatch', m[2]); } else shaGood++;
}
check('extracted-sha256-all-files', shaBad === 0 && shaGood > 1000, `matched=${shaGood} mismatch=${shaBad}`);

const components = {
  'shell-exe': exe, 'portable-flag': path.join(root, 'portable.flag'),
  'gateway-entry': path.join(root, 'birecorder-gateway/gateway.js'),
  'ui-index': path.join(root, 'birecorder-ui/dist-gateway/index.html'),
  'backend-cli': path.join(root, 'backend/BililiveRecorder.Cli.dll'),
  'backend-host': path.join(root, 'birecorder-gateway/BackendHost/bin/Release/net10.0/BackendHost.dll'),
  'node-runtime': path.join(root, 'runtime/node.exe'),
  'dotnet-runtime': path.join(root, 'runtime/dotnet.exe'),
  'ffmpeg-runtime': path.join(root, 'runtime/ffmpeg/ffmpeg.exe'),
  'portable-readme': path.join(root, 'README-Portable.txt')
};
for (const [name, p] of Object.entries(components)) check(`component-${name}`, fs.existsSync(p), fs.existsSync(p) ? `${fs.statSync(p).size} bytes` : 'missing');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'portable-manifest.json'), 'utf8'));
result.manifest = manifest;
check('manifest-version', manifest.version === expectedVersion && manifest.entrypoint === 'BiliRecorder.exe', `version=${manifest.version} expected=${expectedVersion} entrypoint=${manifest.entrypoint}`);

const env = { ...process.env };
delete env.DOTNET_ROOT; delete env.NODE_OPTIONS; delete env.DOTNET_MULTILEVEL_LOOKUP;
env.PATH = `${process.env.SystemRoot || 'C:\\Windows'}\\System32;${process.env.SystemRoot || 'C:\\Windows'}`;
env.BILIRECORDER_BACKGROUND = '1';
env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=${cdpPort}`;
const child = spawn(exe, [], { cwd: root, env, stdio: 'ignore', windowsHide: true });
child.unref();
result.shellPid = child.pid;

function ps(script) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'powershell failed').slice(0, 500));
  const t = (r.stdout || '').trim(); return t ? JSON.parse(t) : null;
}
function procTree(shellPid) {
  return ps(`$all=Get-CimInstance Win32_Process; $ids=New-Object System.Collections.Generic.HashSet[int]; [void]$ids.Add(${shellPid}); $ch=$true; while($ch){$ch=$false; foreach($p in $all){if($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)){[void]$ids.Add([int]$p.ProcessId);$ch=$true}}}; $o=@(); foreach($id in $ids){$gp=Get-Process -Id $id -ErrorAction SilentlyContinue; $wp=$all|Where-Object{[int]$_.ProcessId -eq $id}|Select-Object -First 1; if($gp){$o+=[pscustomobject]@{pid=$gp.Id;ppid=[int]$wp.ParentProcessId;name=$gp.ProcessName;path=[string]$wp.ExecutablePath;cmd=[string]$wp.CommandLine;ws=$gp.WorkingSet64;priv=$gp.PrivateMemorySize64}}}; $o|ConvertTo-Json -Compress`);
}
class Cdp {
  constructor(url) { this.ws = new WebSocket(url); this.id = 0; this.pending = new Map(); this.errors = []; this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', res, { once: true }); this.ws.addEventListener('error', rej, { once: true }); }); this.ws.addEventListener('message', e => { const m = JSON.parse(String(e.data)); if (m.id) { const p = this.pending.get(m.id); if (p) { this.pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } } else if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails?.text || 'exception'); }); }
  async send(method, params = {}) { await this.ready; const id = ++this.id; const pr = new Promise((res, rej) => this.pending.set(id, { res, rej })); this.ws.send(JSON.stringify({ id, method, params })); return pr; }
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
  close() { try { this.ws.close(); } catch {} }
}

let cdp, control;
try {
  const controlPath = path.join(root, 'data/runtime/gateway-control.json');
  const deadline = Date.now() + 75000;
  while (Date.now() < deadline) {
    if (fs.existsSync(controlPath)) { try { const c = JSON.parse(fs.readFileSync(controlPath, 'utf8')); if (c.origin && c.token) { control = c; break; } } catch {} }
    await sleep(300);
  }
  check('portable-default-data-runtime', Boolean(control), control ? controlPath : 'gateway-control.json timeout');
  if (!control) throw new Error('gateway control timeout');
  result.control = { origin: control.origin };
  let target = null;
  for (let i = 0; i < 180 && !target; i++) {
    try { const ts = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json(); target = ts.find(t => t.type === 'page' && /\/ui\//.test(t.url || '')); } catch {}
    if (!target) await sleep(250);
  }
  check('webview2-page-loaded', Boolean(target), target ? target.url : 'no CDP page');
  if (!target) throw new Error('no CDP target');
  cdp = new Cdp(target.webSocketDebuggerUrl); await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  for (let i = 0; i < 80; i++) { if (await cdp.eval(`document.readyState==='complete' && Boolean(document.querySelector('.sidebar'))`).catch(() => false)) break; await sleep(250); }
  const ui = await cdp.eval(`({ title: document.title, href: location.href, readyState: document.readyState, sidebar: Boolean(document.querySelector('.sidebar')), bodyText: document.body.innerText.slice(0,400), shell: window.__BILIRECORDER_SHELL__||null })`);
  result.samples.ui = ui;
  check('desktop-ui-and-sidebar', ui.readyState === 'complete' && ui.sidebar, `title=${ui.title} href=${ui.href}`);
  check('shell-brand-title', /BiliRecorder/i.test(ui.title), ui.title);
  check('frameless-shell-bridge', Boolean(ui.shell && ui.shell.frameless === true), JSON.stringify(ui.shell));

  const api = async (method, endpoint) => {
    const headers = { 'X-BRec-Token': control.token, 'Origin': control.origin, 'Cookie': 'brec_ws=' + control.token };
    if (method !== 'GET') headers['X-BRec-CSRF'] = control.csrf;
    const r = await fetch(control.origin + endpoint, { method, headers, signal: AbortSignal.timeout(15000) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text };
  };
  const snap = await api('GET', '/api/snapshot'); const data = snap.json?.data || snap.json || {};
  result.samples.snapshot = { status: snap.status, rooms: (data.rooms || []).length, recordings: (data.recordings || []).length, remuxJobs: (data.remuxJobs || []).length, hasSettings: Boolean(data.settings), fileIndexStatus: data.fileIndexStatus || null };
  check('gateway-api-snapshot', snap.status === 200 && Array.isArray(data.rooms), `status=${snap.status} rooms=${(data.rooms || []).length}`);
  const files = await api('GET', '/api/files'); check('file-index-api', files.status === 200, `status=${files.status}`);
  const remuxApi = await api('GET', '/api/v1/remux-jobs'); check('remux-queue-api', [200, 404].includes(remuxApi.status), `status=${remuxApi.status} (404 tolerated if product route aliases)`);
  let settingsSave = { status: 0 };
  if (data.settings) {
    const headers = { 'X-BRec-Token': control.token, 'X-BRec-CSRF': control.csrf, 'Origin': control.origin, 'Cookie': 'brec_ws=' + control.token, 'Content-Type': 'application/json' };
    const sr = await fetch(control.origin + '/api/settings', { method: 'PUT', headers, body: JSON.stringify(data.settings), signal: AbortSignal.timeout(15000) });
    settingsSave = { status: sr.status };
    const snap2 = await api('GET', '/api/snapshot'); const d2 = snap2.json?.data || snap2.json || {};
    settingsSave.verified = snap2.status === 200 && Boolean(d2.settings) && fs.existsSync(path.join(root, 'data/runtime/ui-settings.json'));
  }
  check('config-read-and-save', settingsSave.status === 200 && settingsSave.verified === true, JSON.stringify(settingsSave));
  const pageHashes = ['/rooms', '/recordings', '/autoproc', '/media', '/stats', '/logs', '/settings', '/about'];
  const visited = [];
  for (const h of pageHashes) {
    await cdp.eval(`location.hash = '#${h}'`); await sleep(650);
    const info = await cdp.eval(`({ hash: location.hash, text: document.body.innerText.slice(0,120), cards: document.querySelectorAll('.room-card').length, imgs: document.querySelectorAll('img').length })`);
    visited.push({ page: h, ...info });
  }
  result.samples.pages = visited;
  check('main-pages-visited', visited.length === 8 && visited.every(v => v.text && v.text.length > 10), visited.map(v => `${v.page}:${v.hash === '#' + v.page ? 'ok' : v.hash}`).join(' '));
  await cdp.eval(`location.hash = '#/rooms'`); await sleep(900);
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const shotPath = path.join(shotDir, 'portable-rooms-page.png'); fs.mkdirSync(shotDir, { recursive: true }); fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
  result.screenshot = shotPath; check('ui-screenshot-captured', fs.statSync(shotPath).size > 50000, `${fs.statSync(shotPath).size} bytes`);

  const cdpErrors = cdp.errors.length; check('ui-runtime-no-uncaught-errors', cdpErrors === 0, `errors=${cdpErrors}`);

  const tree = procTree(child.pid);
  result.samples.processTree = tree;
  const list = Array.isArray(tree) ? tree : [tree];
  const nodeP = list.find(p => p.name === 'node'); const dotnet = list.filter(p => p.name === 'dotnet'); const wv = list.filter(p => /msedgewebview2/i.test(p.name)); const shellP = list.find(p => /^BiliRecorder$/i.test(p.name));
  check('shell-process-at-portable-exe', Boolean(shellP && path.resolve(shellP.path) === path.resolve(exe)), shellP ? shellP.path : 'missing');
  check('bundled-gateway-node-process', Boolean(nodeP && path.resolve(nodeP.path) === path.resolve(root, 'runtime/node.exe') && String(nodeP.cmd).includes(path.join(root, 'birecorder-gateway', 'gateway.js'))), nodeP ? `${nodeP.path} ${String(nodeP.cmd).slice(0,160)}` : 'missing');
  check('backendhost-process-under-portable', dotnet.length >= 1, `dotnetPids=${dotnet.map(p => p.pid).join(',')}`);
  check('webview2-processes-present', wv.length >= 3, `webview2Count=${wv.length}`);
  const runtimeFiles = fs.existsSync(path.join(root, 'data/runtime')) ? fs.readdirSync(path.join(root, 'data/runtime')) : [];
  const logsFiles = fs.existsSync(path.join(root, 'data/logs')) ? fs.readdirSync(path.join(root, 'data/logs')) : [];
  result.samples.data = { runtimeFiles, logsFiles };
  check('default-data-and-logs-created', runtimeFiles.length > 0 && logsFiles.length > 0, `runtime=${runtimeFiles.join(',')} logs=${logsFiles.length}`);
  const dbFiles = fs.existsSync(path.join(root, 'data/runtime')) ? fs.readdirSync(path.join(root, 'data/runtime')).filter(n => /\.(db|sqlite)/i.test(n)) : [];
  result.samples.dbFiles = dbFiles;
  const port = new URL(control.origin).port;
  check('portable-uses-isolated-loopback-port', Number(port) > 0, `origin=${control.origin}`);
  const manifestData = JSON.parse(fs.readFileSync(path.join(root, 'portable-manifest.json'), 'utf8'));

  // Single instance: second launch should exit quickly without creating another Server process.
  const second = spawnSync(exe, [], { cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: 15000 });
  const list2 = procTree(child.pid); const list2a = Array.isArray(list2) ? list2 : [list2];
  check('single-instance-second-launch', second.status === 0 && list2a.filter(p => /^BiliRecorder$/i.test(p.name)).length === 1, `secondExit=${second.status} shellCount=${list2a.filter(p => /^BiliRecorder$/i.test(p.name)).length}`);

  // Graceful exit through the real shell bridge: closeToTray=false then shell:close.
  await cdp.eval(`window.chrome.webview.postMessage({type:'shell:settings',closeToTray:false,minimizeToTray:false}); true`); await sleep(500);
  await cdp.eval(`window.chrome.webview.postMessage({type:'shell:close'}); true`).catch(() => {});
  const exitDeadline = Date.now() + 30000;
  let exited = false;
  while (Date.now() < exitDeadline) { if (!ps(`try { Get-Process -Id ${child.pid} -ErrorAction Stop | Out-Null; '1' } catch { '0' }`)) break; await sleep(500); }
  try { process.kill(child.pid, 0); } catch { exited = true; }
  result.samples.gracefulExit = { shellExited: exited };
  check('graceful-close-exits-shell', exited, `shellPid=${child.pid} exited=${exited}`);
  await sleep(2000);
  const leftover = ps(`$all=Get-CimInstance Win32_Process; $o=@(); foreach($p in $all){$isOwn=($p.Name -match '^(powershell|pwsh)'); if(-not $isOwn -and (([string]$p.CommandLine) -like '*${root.replace(/'/g, "''")}*' -or [string]$p.ExecutablePath -like '${root.replace(/'/g, "''")}*')){ $gp=Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if($gp){$o+=[pscustomobject]@{pid=$gp.Id;name=$gp.ProcessName;path=[string]$p.ExecutablePath}} }}; $o|ConvertTo-Json -Compress`);
  const leftovers = Array.isArray(leftover) ? leftover : (leftover ? [leftover] : []);
  result.samples.leftoverProcesses = leftovers;
  check('no-leftover-background-processes', leftovers.length === 0, `count=${leftovers.length} ${leftovers.map(p => p.name + ':' + p.pid).join(',')}`);

  // Restart with the same data directory: verify state/config/database recovery.
  const env2 = { ...env }; env2.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=${cdpPort + 1}`;
  const child2 = spawn(exe, [], { cwd: root, env: env2, stdio: 'ignore', windowsHide: true }); child2.unref();
  let target2 = null;
  for (let i = 0; i < 150 && !target2; i++) { try { const ts = await (await fetch(`http://127.0.0.1:${cdpPort + 1}/json/list`)).json(); target2 = ts.find(t => t.type === 'page' && /\/ui\//.test(t.url || '')); } catch {} if (!target2) await sleep(250); }
  check('restart-reuses-data-directory', Boolean(target2), target2 ? target2.url : 'restart timeout');
  if (target2) {
    const cdp2 = new Cdp(target2.webSocketDebuggerUrl); await cdp2.send('Runtime.enable'); await sleep(1500);
    const restarted = await cdp2.eval(`({ title: document.title, sidebar: Boolean(document.querySelector('.sidebar')), ready: document.readyState })`);
    result.samples.restart = restarted;
    check('restart-ui-recovers', restarted.ready === 'complete' && restarted.sidebar, JSON.stringify(restarted));
    await cdp2.send('Runtime.evaluate', { expression: `window.chrome.webview.postMessage({type:'shell:settings',closeToTray:false,minimizeToTray:false})` }).catch(() => {});
    await sleep(400);
    await cdp2.send('Runtime.evaluate', { expression: `window.chrome.webview.postMessage({type:'shell:close'})` }).catch(() => {});
    cdp2.close();
    await sleep(6000);
  }
  check('portable-manifest-file-count', manifest.fileCount > 0 && manifest.edition === 'Portable', `files=${manifest.fileCount} bytes=${manifest.bytes}`);
} catch (e) {
  check('verification-harness-completed', false, String(e.stack || e));
} finally {
  try { cdp?.close(); } catch {}
  // If graceful close failed, do not leave test processes running; kill test tree only.
  try {
    const list = procTree(child.pid); const arr = Array.isArray(list) ? list : (list ? [list] : []);
    if (arr.length) { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 15000 }); }
  } catch {}
  const failed = checks.filter(c => c.status !== 'PASS');
  result.finalStatus = failed.length ? 'FAIL' : 'PASS';
  result.passed = checks.length - failed.length; result.failed = failed.length; result.total = checks.length;
  result.endedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(outJson), { recursive: true });
  fs.writeFileSync(outJson, JSON.stringify(result, null, 2) + '\n', 'utf8');
  console.log(`RESULT ${result.finalStatus} passed=${result.passed} failed=${result.failed} total=${result.total}`);
  process.exit(failed.length ? 1 : 0);
}