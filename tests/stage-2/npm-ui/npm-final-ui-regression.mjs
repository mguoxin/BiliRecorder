import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.resolve(testDir, '../../..');
const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const resultPath = path.join(testDir, 'npm-final-ui-regression.json');
const profileDir = path.join(testDir, 'npm-final-chrome-profile');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const recordingStats = {
  sessionDuration: 0, totalInputBytes: 0, totalOutputBytes: 0, currentFileSize: 0,
  sessionMaxTimestamp: 0, fileMaxTimestamp: 0, addedDuration: 0, passedTime: 0,
  durationRatio: 0, inputVideoBytes: 0, inputAudioBytes: 0, outputVideoBytes: 0,
  outputAudioBytes: 0, outputVideoFrames: 0, outputAudioFrames: 0,
  totalInputVideoBytes: 0, totalInputAudioBytes: 0, totalOutputVideoBytes: 0,
  totalOutputAudioBytes: 0, totalOutputVideoFrames: 0, totalOutputAudioFrames: 0,
};
const ioStats = {
  streamHost: '', startTime: '', endTime: '', duration: 0, networkBytesDownloaded: 0,
  networkMbps: 0, diskWriteDuration: 0, diskBytesWritten: 0, diskMBps: 0,
};
const room = {
  objectId: '00000000-0000-4000-8000-000000000001', roomId: 12345, shortId: 0,
  name: '合成回归房间', title: 'Stage 2 合成 UI 回归样本', areaNameParent: '测试分区',
  areaNameChild: '测试子分区', recording: false, streaming: false,
  danmakuConnected: true, autoRecord: false, autoRecordForThisSession: false,
  recordingStats, ioStats,
};
const defaultConfig = {
  recordMode: 0, cuttingMode: 0, cuttingNumber: 100, cuttingByTitle: false,
  recordDanmaku: false, recordDanmakuRaw: false, recordDanmakuSuperChat: true,
  recordDanmakuGift: false, recordDanmakuGuard: true, saveStreamCover: false,
  recordingQuality: 'avc10000,hevc10000',
  fileNameRecordTemplate: '{{ roomId }}-{{ name }}/录制-{{ title }}.flv',
  flvProcessorDisableSplitOnH264AnnexB: false, flvProcessorSplitOnScriptTag: false,
  flvWriteMetadata: true, titleFilterPatterns: '', webHookUrls: '', webHookUrlsV2: '',
  wpfShowTitleAndArea: true, wpfNotifyStreamStart: false, cookie: '',
  liveApiHost: 'https://api.live.bilibili.com', timingCheckInterval: 180,
  timingApiTimeout: 10000, timingStreamRetry: 6000, timingStreamRetryNoQn: 90,
  timingStreamConnect: 5000, timingDanmakuRetry: 9000, timingWatchdogTimeout: 10000,
  recordDanmakuFlushInterval: 20, danmakuTransport: 3,
  danmakuAuthenticateWithStreamerUid: false, networkTransportUseSystemProxy: false,
  networkTransportAllowedAddressFamily: 0, networkTransportBindAddress: '', userScript: '',
};
const globalConfig = Object.fromEntries(Object.entries(defaultConfig).map(([key, value]) => [
  `optional${key[0].toUpperCase()}${key.slice(1)}`, { hasValue: false, value },
]));
const version = {
  major: '2', minor: '20', patch: '0', preReleaseTag: '', preReleaseTagWithDash: '',
  preReleaseLabel: '', preReleaseLabelWithDash: '', preReleaseNumber: '',
  weightedPreReleaseNumber: '', buildMetaData: '', buildMetaDataPadded: '',
  fullBuildMetaData: '', majorMinorPatch: '2.20.0', semVer: '2.20.0',
  legacySemVer: '2.20.0', legacySemVerPadded: '2.20.0', assemblySemVer: '2.20.0',
  assemblySemFileVer: '2.20.0', fullSemVer: '2.20.0', informationalVersion: '2.20.0',
  branchName: 'stage-2/npm-upgrade', escapedBranchName: 'stage-2-npm-upgrade', sha: 'a27640a3',
  shortSha: 'a27640a3', nuGetVersionV2: '2.20.0', nuGetVersion: '2.20.0',
  nuGetPreReleaseTagV2: '', nuGetPreReleaseTag: '', versionSourceSha: 'a27640a3',
  commitsSinceVersionSource: '0', commitsSinceVersionSourcePadded: '0', uncommittedChanges: '0',
  commitDate: '2026-11-28T00:00:00Z',
};

const apiRequests = [];
function apiResponse(url) {
  const pathname = url.pathname;
  if (pathname === '/api/version') return version;
  if (pathname === '/api/config/default') return defaultConfig;
  if (pathname === '/api/config/global') return globalConfig;
  if (pathname === '/api/misc/networkinterfaces') return [];
  if (pathname === '/api/room') return [room];
  if (pathname.startsWith('/api/room/')) return room;
  if (pathname === '/api/file') return {
    exist: true, path: url.searchParams.get('path') || '/',
    files: [{ isFolder: false, name: 'synthetic-recording.txt', lastModified: '2026-11-28T00:00:00Z', size: 1234, url: '/file/synthetic-recording.txt' }],
  };
  if (pathname === '/api/log/fetch') return {
    continuous: true, cursor: 1,
    logs: [{ '@t': '2026-11-28T00:00:00Z', '@mt': 'Synthetic log {value}', '@l': 'Info', value: 42, SourceContext: 'Synthetic.Context', RoomId: 12345 }],
  };
  if (pathname === '/graphql') return { data: { r: [{
    o: room.objectId, s: false, r: false,
    i: { n: 0 }, r2: { b: 0, t: 0 },
  }] } };
  return null;
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
};
async function startStaticServer(root) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') || url.pathname === '/graphql') {
      apiRequests.push({ method: req.method, path: url.pathname + url.search });
      const data = apiResponse(url);
      res.writeHead(data === null ? 404 : 200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data ?? { code: -1, message: 'Synthetic endpoint not implemented' }));
      return;
    }
    let relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    let filename = path.resolve(root, relative);
    if (!filename.startsWith(path.resolve(root) + path.sep) && filename !== path.resolve(root)) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    if (!existsSync(filename) || !(await stat(filename)).isFile()) {
      filename = path.join(root, 'index.html');
    }
    try {
      const body = await readFile(filename);
      res.writeHead(200, { 'content-type': contentTypes[path.extname(filename)] || 'application/octet-stream' });
      res.end(body);
    } catch (error) {
      res.writeHead(500); res.end(String(error));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.pending = new Map();
    this.listeners = new Map();
    this.nextId = 1;
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        message.error ? pending.reject(new Error(JSON.stringify(message.error))) : pending.resolve(message.result);
      } else {
        for (const listener of this.listeners.get(message.method) || []) listener(message.params);
      }
    });
  }
  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, listener) {
    const list = this.listeners.get(method) || [];
    list.push(listener); this.listeners.set(method, list);
  }
  close() { this.ws.close(); }
}

const result = {
  startedAt: new Date().toISOString(), status: 'RUNNING', chrome: {}, suites: [],
  limitations: [
    'API and GitHub release responses are synthetic; no real account, cookie, live room, or external service is used.',
    'The official router has no standalone History route; recorded-file browsing and logs are tested instead.',
    'The embedded HTML retains the upstream hard-coded <base href="/">; this regression serves it from a virtual host root and does not prove file:// loading.',
  ],
};

async function evaluate(cdp, expression, awaitPromise = false) {
  const response = await cdp.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text + ' ' + JSON.stringify(response.exceptionDetails.exception));
  return response.result.value;
}
async function waitFor(cdp, expression, description, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await evaluate(cdp, expression)) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}`);
}
async function setViewport(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
}
async function clickText(cdp, text, selector = 'button') {
  const clicked = await evaluate(cdp, `(() => {
    const element = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)});
    if (!element) return false; element.click(); return true;
  })()`);
  if (!clicked) throw new Error(`Click target not found: ${selector} text=${text}`);
}
async function setInput(cdp, selector, value) {
  const changed = await evaluate(cdp, `(() => {
    const element = document.querySelector(${JSON.stringify(selector)}); if (!element) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(element, ${JSON.stringify(value)}); element.dispatchEvent(new Event('input', { bubbles: true })); return true;
  })()`);
  if (!changed) throw new Error(`Input not found: ${selector}`);
}
async function inspectPage(cdp, suite, name, expectedPath, expectedText) {
  try {
    await waitFor(cdp, `document.readyState === 'complete' && document.querySelector('#app')?.children.length > 0 && location.pathname === ${JSON.stringify(expectedPath)} && document.querySelector('#content-scrollbar')?.textContent.includes(${JSON.stringify(expectedText)})`, `${suite}/${name}`);
  } catch (error) {
    const diagnostic = await evaluate(cdp, `({ url: location.href, readyState: document.readyState, body: document.body.innerText.slice(0, 2000), html: document.documentElement.outerHTML.slice(0, 4000), resources: performance.getEntriesByType('resource').map((entry) => ({ name: entry.name, duration: entry.duration, transferSize: entry.transferSize })) })`);
    error.message += '\n' + JSON.stringify(diagnostic);
    throw error;
  }
  await delay(350);
  const metrics = await evaluate(cdp, `(() => {
    const width = document.documentElement.clientWidth;
    const overflow = [...document.querySelectorAll('body *')].map((element) => {
      const rect = element.getBoundingClientRect();
      return { tag: element.tagName, class: typeof element.className === 'string' ? element.className : '', text: (element.textContent || '').trim().slice(0, 80), left: rect.left, right: rect.right, width: rect.width };
    }).filter((item) => item.width > 1 && (item.right > width + 1 || item.left < -1)).slice(0, 12);
    return {
      url: location.href, path: location.pathname, title: document.title,
      heading: document.querySelector('h1,h2')?.textContent.trim() || '',
      viewport: { width, height: innerHeight },
      scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth,
      horizontalOverflow: document.documentElement.scrollWidth > width + 1 || document.body.scrollWidth > width + 1,
      overflowElements: overflow, appMounted: !!document.querySelector('#app')?.children.length,
      navLinks: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((href) => href && (href.startsWith('/recorder/') || ['/', '/about', '/toolbox'].includes(href))).slice(0, 30),
    };
  })()`);
  const screenshot = path.join(testDir, `npm-final-ui-${suite}-${name}-${metrics.viewport.width}.png`);
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(screenshot, Buffer.from(shot.data, 'base64'));
  return { ...metrics, screenshot: path.relative(repoDir, screenshot), screenshotSha256: createHash('sha256').update(Buffer.from(shot.data, 'base64')).digest('hex') };
}

async function run() {
  if (!existsSync(chromePath)) throw new Error(`Chrome not found: ${chromePath}`);
  await rm(profileDir, { recursive: true, force: true });
  await mkdir(profileDir, { recursive: true });
  const regular = await startStaticServer(path.join(testDir, 'dist-regular'));
  const embedded = await startStaticServer(path.join(testDir, 'dist-embedded'));
  const chrome = spawn(chromePath, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`,
    '--window-size=1440,900', '--force-device-scale-factor=1', 'about:blank',
  ], { stdio: 'ignore' });
  let cdp;
  try {
    const portFile = path.join(profileDir, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await delay(100);
    if (!existsSync(portFile)) throw new Error('Chrome DevToolsActivePort was not created');
    const port = Number((await readFile(portFile, 'utf8')).split(/\r?\n/)[0]);
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find((target) => target.type === 'page');
    if (!page) throw new Error('No Chrome page target');
    cdp = new Cdp(page.webSocketDebuggerUrl); await cdp.open();
    result.chrome = { executable: chromePath, version: await evaluate(cdp, 'navigator.userAgent'), debuggingPort: port, profile: path.relative(repoDir, profileDir) };
    const consoleErrors = [], exceptions = [], networkFailures = [], failedResponses = [], warnings = [], interceptedExternal = [];
    cdp.on('Runtime.consoleAPICalled', (event) => {
      const text = event.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
      if (event.type === 'error') consoleErrors.push(text);
      if (event.type === 'warning') warnings.push(text);
    });
    cdp.on('Runtime.exceptionThrown', (event) => exceptions.push(event.exceptionDetails.exception?.description || event.exceptionDetails.text));
    cdp.on('Log.entryAdded', (event) => { if (event.entry.level === 'error') consoleErrors.push(event.entry.text); });
    cdp.on('Network.loadingFailed', (event) => networkFailures.push({ requestId: event.requestId, type: event.type, error: event.errorText, canceled: event.canceled }));
    cdp.on('Network.responseReceived', (event) => { if (event.response.status >= 400) failedResponses.push({ url: event.response.url, status: event.response.status }); });
    cdp.on('Fetch.requestPaused', async (event) => {
      if (event.request.url.includes('api.github.com')) {
        interceptedExternal.push(event.request.url);
        const release = { tag_name: 'v2.20.0', published_at: '2026-11-28T00:00:00Z', body: 'Synthetic release', html_url: 'https://github.com/BililiveRecorder/BililiveRecorder/releases/tag/v2.20.0' };
        await cdp.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }, { name: 'access-control-allow-origin', value: '*' }], body: Buffer.from(JSON.stringify(release)).toString('base64') });
      } else {
        await cdp.send('Fetch.continueRequest', { requestId: event.requestId });
      }
    });
    await cdp.send('Runtime.enable'); await cdp.send('Page.enable'); await cdp.send('Log.enable'); await cdp.send('Network.enable');
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*api.github.com*', requestStage: 'Request' }] });
    await setViewport(cdp, 1440, 900);

    const regularSuite = { name: 'regular', origin: regular.origin, status: 'RUNNING', pages: [], checks: {} };
    result.suites.push(regularSuite);
    await cdp.send('Page.navigate', { url: regular.origin + '/' });
    regularSuite.pages.push(await inspectPage(cdp, 'regular', 'home', '/', 'mikufans录播姬 WebUI'));
    regularSuite.checks.homeNavLinks = await evaluate(cdp, `[...document.querySelectorAll('a[href]')].some((a) => a.getAttribute('href') === '/about') && [...document.querySelectorAll('a[href]')].some((a) => a.getAttribute('href') === '/toolbox')`);
    await clickText(cdp, '添加录播姬');
    await waitFor(cdp, `document.querySelector('input[placeholder="http://localhost:8000/"]')`, 'add-server modal');
    await setInput(cdp, 'input[placeholder="录播姬名称"]', '合成本地服务');
    await setInput(cdp, 'input[placeholder="http://localhost:8000/"]', regular.origin + '/');
    await clickText(cdp, '验证并保存');
    await waitFor(cdp, `document.querySelector('.server') && !document.querySelector('.n-modal')`, 'server verification and modal close');
    regularSuite.checks.addServer = await evaluate(cdp, `JSON.parse(localStorage.getItem('brec.servers') || '[]').some((s) => s.name === '合成本地服务' && s.path === ${JSON.stringify(regular.origin + '/')})`);
    await evaluate(cdp, `document.querySelector('.server').click()`);
    await waitFor(cdp, `location.pathname.startsWith('/recorder/') && document.body.innerText.includes('mikufans录播姬')`, 'synthetic server dashboard navigation');
    // The generated server id is random; derive it from the current route for subsequent pages.
    const recorderId = await evaluate(cdp, `location.pathname.split('/')[2]`);
    regularSuite.pages.push(await inspectPage(cdp, 'regular', 'dashboard', `/recorder/${recorderId}`, 'mikufans录播姬'));
    for (const [name, suffix, text] of [
      ['rooms', '/rooms', '房间列表'], ['files', '/files', '工作目录'],
      ['settings', '/settings', '全局设置'], ['logs', '/logs', '日志'],
    ]) {
      await cdp.send('Page.navigate', { url: `${regular.origin}/recorder/${recorderId}${suffix}` });
      regularSuite.pages.push(await inspectPage(cdp, 'regular', name, `/recorder/${recorderId}${suffix}`, text));
    }
    await cdp.send('Page.navigate', { url: regular.origin + '/toolbox' });
    regularSuite.pages.push(await inspectPage(cdp, 'regular', 'toolbox', '/toolbox', '没想好怎么弄的页面呢'));
    await cdp.send('Page.navigate', { url: regular.origin + '/' });
    await waitFor(cdp, `document.querySelector('a[href="/about"]')`, 'regular home main navigation');
    await evaluate(cdp, `document.querySelector('a[href="/about"]').click()`);
    regularSuite.pages.push(await inspectPage(cdp, 'regular', 'about-via-nav', '/about', '关于'));
    regularSuite.checks.aboutViaMainNav = true;
    regularSuite.consoleErrors = consoleErrors.splice(0);
    regularSuite.exceptions = exceptions.splice(0);
    regularSuite.networkFailures = networkFailures.splice(0);
    regularSuite.failedResponses = failedResponses.splice(0);
    regularSuite.warnings = warnings.splice(0);
    regularSuite.status = regularSuite.consoleErrors.length === 0 && regularSuite.exceptions.length === 0 && regularSuite.networkFailures.length === 0 && regularSuite.failedResponses.length === 0 && regularSuite.pages.every((page) => page.appMounted && !page.horizontalOverflow) ? 'PASS' : 'FAIL';

    const embeddedSuite = { name: 'embedded', origin: embedded.origin, status: 'RUNNING', pages: [], checks: {} };
    result.suites.push(embeddedSuite);
    await cdp.send('Page.navigate', { url: embedded.origin + '/' });
    embeddedSuite.pages.push(await inspectPage(cdp, 'embedded', 'dashboard', '/recorder/local', 'mikufans录播姬'));
    for (const [name, suffix, text] of [
      ['rooms', '/rooms', '房间列表'], ['files', '/files', '工作目录'],
      ['settings', '/settings', '全局设置'], ['logs', '/logs', '日志'],
    ]) {
      await cdp.send('Page.navigate', { url: `${embedded.origin}/recorder/local${suffix}` });
      embeddedSuite.pages.push(await inspectPage(cdp, 'embedded', name, `/recorder/local${suffix}`, text));
    }
    await cdp.send('Page.navigate', { url: embedded.origin + '/about' });
    embeddedSuite.pages.push(await inspectPage(cdp, 'embedded', 'about', '/about', '关于'));
    const roomsHref = await evaluate(cdp, `!!document.querySelector('a[href="/recorder/local/rooms"]')`);
    await evaluate(cdp, `document.querySelector('a[href="/recorder/local/rooms"]').click()`);
    embeddedSuite.pages.push(await inspectPage(cdp, 'embedded', 'rooms-via-nav', '/recorder/local/rooms', '房间列表'));
    embeddedSuite.checks.roomsViaMainNav = roomsHref;

    await setViewport(cdp, 390, 844);
    for (const [name, suffix, text] of [
      ['dashboard', '', 'mikufans录播姬'], ['rooms', '/rooms', '房间列表'], ['settings', '/settings', '全局设置'],
    ]) {
      await cdp.send('Page.navigate', { url: `${embedded.origin}/recorder/local${suffix}` });
      embeddedSuite.pages.push(await inspectPage(cdp, 'embedded', `${name}-mobile`, `/recorder/local${suffix}`, text));
    }
    await setViewport(cdp, 1440, 900);

    const finalEmbeddedSuite = result.suites.find((suite) => suite.name === 'embedded');
    finalEmbeddedSuite.consoleErrors = consoleErrors.splice(0);
    finalEmbeddedSuite.exceptions = exceptions.splice(0);
    finalEmbeddedSuite.networkFailures = networkFailures.splice(0);
    finalEmbeddedSuite.failedResponses = failedResponses.splice(0);
    finalEmbeddedSuite.warnings = warnings.splice(0);
    finalEmbeddedSuite.status = finalEmbeddedSuite.consoleErrors.length === 0 && finalEmbeddedSuite.exceptions.length === 0 && finalEmbeddedSuite.networkFailures.length === 0 && finalEmbeddedSuite.failedResponses.length === 0 && finalEmbeddedSuite.pages.every((page) => page.appMounted && !page.horizontalOverflow) ? 'PASS' : 'FAIL';
    result.interceptedExternal = interceptedExternal;
    result.apiRequests = apiRequests.splice(0);
    result.status = result.suites.every((suite) => suite.status === 'PASS') ? 'PASS' : 'FAIL';
  } catch (error) {
    result.status = 'FAIL'; result.error = error.stack || String(error);
    if (cdp) {
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        const filename = path.join(testDir, 'npm-final-ui-failure.png');
        await writeFile(filename, Buffer.from(shot.data, 'base64'));
        result.failureScreenshot = path.relative(repoDir, filename);
      } catch { /* Preserve the original failure if screenshot capture also fails. */ }
    }
    for (const suite of result.suites) if (suite.status === 'RUNNING') suite.status = 'FAIL';
  } finally {
    result.finishedAt = new Date().toISOString();
    if (cdp) cdp.close();
    chrome.kill();
    await Promise.all([new Promise((resolve) => regular.server.close(resolve)), new Promise((resolve) => embedded.server.close(resolve))]);
    await writeFile(resultPath, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify({ status: result.status, error: result.error, suites: result.suites.map((suite) => ({ name: suite.name, status: suite.status, pages: suite.pages.length, consoleErrors: suite.consoleErrors, exceptions: suite.exceptions, networkFailures: suite.networkFailures, failedResponses: suite.failedResponses, overflow: suite.pages.filter((page) => page.horizontalOverflow).map((page) => page.path) })) }, null, 2));
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}

await run();
