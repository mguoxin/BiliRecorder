import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const artifactDir = process.env.UI_GATEWAY_TEST_ARTIFACT_DIR || join(projectRoot, '.runtime', 'gateway-ui-e2e');
const resultPath = process.env.UI_GATEWAY_TEST_RESULT || join(artifactDir, 'result.json');
const chromePath = process.env.UI_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const checks = [];
const consoleErrors = [];
const settings = {
  theme: 'system', autoRecord: false, closeToTray: true, minimizeToTray: true,
  defaultQuality: '原画', segmentMinutes: 60, autoReconnect: true, maxRetries: 4,
  retryDelaySeconds: 3, storagePath: 'D:\\BiliRecorder\\recordings', retainOriginals: true,
  confirmDestructive: true, logLevel: 'info',
  autoRemux: true, remuxConcurrency: 1, remuxStabilityMs: 5000, remuxMaxAttempts: 3,
  remuxRetryBaseDelayMs: 2000, notificationsEnabled: true,
};
let rooms = [];
let credentialConfigured = false;

function snapshot() {
  return {
    rooms,
    recordings: [{
      id: 'recording-1', roomId: 123456, roomTitle: '测试标题', anchor: '测试主播',
      startedAt: new Date().toISOString(), endedAt: new Date().toISOString(), durationSeconds: 12,
      sizeBytes: 1024, status: 'completed', format: 'flv', segmentNumber: 1,
      fileName: '测试主播_001.flv', path: 'D:\\BiliRecorder\\recordings\\测试主播_001.flv', favorite: false,
    }],
    files: [{
      id: 'file-1', recordingId: 'recording-1', name: '测试主播_001.flv',
      path: 'D:\\BiliRecorder\\recordings\\测试主播_001.flv', sizeBytes: 1024,
      modifiedAt: new Date().toISOString(), status: 'complete', checksumVerified: false,
      format: 'flv', roomTitle: '测试标题',
    }],
    logs: [{ id: 'log-1', timestamp: new Date().toISOString(), level: 'info', source: 'core', message: '合成网关 UI 测试' }],
    settings: { ...settings },
    credentials: { configured: credentialConfigured, updatedAt: credentialConfigured ? new Date().toISOString() : '', requiresRestart: true },
    status: {
      version: '2.20.0',
      gateway: { connected: true, transport: 'http', baseUrl: '/api', latencyMs: 1, lastHeartbeat: new Date().toISOString() },
      core: { running: true, pid: 123, version: '2.20.0', uptimeSeconds: 10 },
      tray: { available: true, closeToTray: true }, recordingCount: 0, monitoringCount: rooms.length,
      disk: { totalBytes: 1024 ** 3, freeBytes: 512 * 1024 ** 2 }, startedAt: new Date().toISOString(),
    },
  };
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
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
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
        else pending.resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(message.params.exceptionDetails?.text || 'exception');
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        consoleErrors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '));
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    const promise = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.socket.send(JSON.stringify({ id, method, params }));
    return promise;
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  async waitFor(expression, timeout = 8000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await this.evaluate(`Boolean(${expression})`)) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(`timeout: ${expression}`);
  }
  close() { this.socket.close(); }
}

let api;
let preview;
let chrome;
let cdp;
const startedAt = new Date().toISOString();
try {
  await rm(artifactDir, { recursive: true, force: true });
  await mkdir(artifactDir, { recursive: true });
  const apiPort = await freePort();
  api = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    const json = (status, value) => {
      const output = Buffer.from(JSON.stringify(value));
      res.writeHead(status, { 'content-type': 'application/json', 'content-length': output.length });
      res.end(output);
    };
    if (url.pathname === '/api/snapshot') return json(200, snapshot());
    if (url.pathname === '/api/logs') return json(200, snapshot().logs);
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      const room = {
        id: `00000000-0000-4000-8000-${String(body.roomId).padStart(12, '0')}`,
        roomId: body.roomId, title: '测试标题', anchor: '测试主播', avatarText: '测', avatarColor: '#E11D48',
        liveStatus: 'offline', monitoring: true, recording: false, autoRecord: body.autoRecord === true,
        viewers: 0, durationSeconds: 0, bitrateKbps: 0, droppedFrames: 0, fps: 0,
        lastCheckedAt: new Date().toISOString(), quality: '原画', savePath: settings.storagePath,
      };
      rooms = [room];
      return json(200, room);
    }
    if (url.pathname === '/api/settings' && req.method === 'PUT') {
      Object.assign(settings, body);
      return json(200, settings);
    }
    if (url.pathname === '/api/credentials' && req.method === 'PUT') {
      credentialConfigured = typeof body.cookie === 'string' && body.cookie.length > 0;
      return json(200, { configured: credentialConfigured, updatedAt: new Date().toISOString(), requiresRestart: true });
    }
    if (url.pathname === '/api/credentials' && req.method === 'DELETE') {
      credentialConfigured = false;
      return json(200, { configured: false, updatedAt: '', requiresRestart: true });
    }
    return json(404, { message: 'not found' });
  });
  await new Promise((resolve, reject) => { api.once('error', reject); api.listen(apiPort, '127.0.0.1', resolve); });

  const previewPort = await freePort();
  const viteBin = join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
  preview = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(previewPort), '--strictPort', '--outDir', 'dist-gateway'], {
    cwd: projectRoot,
    env: { ...process.env, VITE_GATEWAY_URL: `http://127.0.0.1:${apiPort}` },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const origin = `http://127.0.0.1:${previewPort}`;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(origin)).ok) break; } catch { /* Vite preview is still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  const debugPort = await freePort();
  chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${join(artifactDir, 'chrome-profile')}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1360,900', 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let target;
  const debugDeadline = Date.now() + 15_000;
  while (Date.now() < debugDeadline) {
    try {
      target = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(item => item.type === 'page');
      if (target) break;
    } catch { /* DevTools endpoint is still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(target?.webSocketDebuggerUrl);
  cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `${origin}/#/rooms` });
  await cdp.waitFor("document.querySelector('.sidebar__status')?.textContent.includes('网关已连接')");
  assert.equal(await cdp.evaluate("!!document.querySelector('.mock-pill')"), false);
  checks.push({ name: 'gateway-mode-load', status: 'PASS', detail: '非 mock UI 经同源代理连接合成官方契约 API。' });

  await cdp.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('添加直播间')).click()");
  await cdp.waitFor("document.querySelector('[role=dialog]') !== null");
  assert.equal(await cdp.evaluate("document.querySelectorAll('[role=dialog] input:not([type=checkbox])').length"), 1);
  await cdp.evaluate(`(()=>{const input=document.querySelector('[role=dialog] input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'123456');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await cdp.evaluate("document.querySelector('[role=dialog] button[type=submit]').click()");
  await cdp.waitFor("document.querySelectorAll('.room-card').length === 1");
  assert.match(await cdp.evaluate("document.querySelector('.room-card').textContent"), /测试主播/);
  checks.push({ name: 'room-id-only-create', status: 'PASS', detail: '真实网关模式新增表单只需房间号，返回官方形态房间卡片。' });

  for (const [label, heading] of [['录制管理', '录制管理'], ['自动封装', '自动封装'], ['媒体管理', '媒体管理'], ['数据统计', '数据统计'], ['运行日志', '运行日志'], ['关于', '关于'], ['设置', '设置']]) {
    if (label === '关于') await cdp.evaluate("document.querySelector('.sidebar__about').click()");
    else await cdp.evaluate(`[...document.querySelectorAll('.nav-item')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`);
    await cdp.waitFor(`document.querySelector('h1')?.textContent === ${JSON.stringify(heading)}`);
  }
  checks.push({ name: 'gateway-pages', status: 'PASS', detail: '8 个统一信息架构页面均消费合成网关快照。' });

  await cdp.evaluate(`(()=>{const select=[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.text==='超清'));if(!select)throw new Error('quality select missing');select.value='超清';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await cdp.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('保存设置')).click()");
  await cdp.waitFor("document.body.textContent.includes('设置已保存')");
  assert.equal(settings.defaultQuality, '超清');
  checks.push({ name: 'settings-save', status: 'PASS', detail: '设置页通过 GatewayApi 保存默认清晰度。' });

  await cdp.evaluate(`(()=>{const field=[...document.querySelectorAll('.field')].find(f=>f.textContent.includes('最大尝试次数'));if(!field)throw new Error('automation field missing');const input=field.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'5');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await cdp.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('保存设置')).click()");
  const automationDeadline = Date.now() + 5000;
  while (Date.now() < automationDeadline && settings.remuxMaxAttempts !== 5) await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(settings.remuxMaxAttempts, 5);
  checks.push({ name: 'settings-automation-save', status: 'PASS', detail: '设置页“自动封装与通知”分区可保存 remuxMaxAttempts 并回写网关。' });

  await cdp.evaluate(`(()=>{const input=document.querySelector('input[type=password]');if(!input)throw new Error('credential input missing');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'SESSDATA=TEST-ONLY; bili_jct=TEST-ONLY');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await cdp.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('加密保存')).click()");
  await cdp.waitFor("document.body.textContent.includes('凭据已加密保存')");
  assert.equal(credentialConfigured, true);
  assert.equal(await cdp.evaluate("document.querySelector('input[type=password]').value"), '');
  await cdp.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('清除凭据')).click()");
  await cdp.waitFor("document.querySelector('[role=alertdialog]') !== null");
  await cdp.evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find(b=>b.textContent.includes('确认清除')).click()");
  await cdp.waitFor("document.body.textContent.includes('本机凭据已清除')");
  assert.equal(credentialConfigured, false);
  checks.push({ name: 'credential-save-clear', status: 'PASS', detail: '凭据输入后清空，仅显示配置状态；清除需二次确认。' });

  const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(artifactDir, 'gateway-ui-settings.png'), Buffer.from(screenshot.data, 'base64'));
  assert.deepEqual(consoleErrors, []);
  checks.push({ name: 'runtime-console', status: 'PASS', detail: '无 console.error 或未捕获异常。' });
} catch (error) {
  checks.push({ name: 'gateway-ui-suite', status: 'FAIL', detail: error.stack || String(error) });
  console.error(error);
} finally {
  cdp?.close();
  if (chrome && chrome.exitCode === null) {
    await new Promise(resolve => {
      const killer = spawn('taskkill.exe', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      killer.once('exit', resolve);
    });
  }
  if (api) await new Promise(resolve => api.close(resolve));
  if (preview && preview.exitCode === null) preview.kill();
  const result = {
    status: checks.some(check => check.status === 'FAIL') ? 'FAIL' : 'PASS',
    scope: 'custom-ui-gateway-mode-with-synthetic-official-api-contract',
    realBilibiliVerified: false,
    startedAt,
    finishedAt: new Date().toISOString(),
    checks,
    consoleErrors,
  };
  await mkdir(artifactDir, { recursive: true });
  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`Evidence: ${resultPath}`);
  if (result.status !== 'PASS') process.exitCode = 1;
}
