// 03-A 生产 UI 实际渲染取证：静态服务 dist-gateway + 系统 Chrome CDP。
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { spawn } from 'node:child_process';

const repo = 'C:/Users/kglpl/Desktop/BiliRecorder';
const root = join(repo, 'project/birecorder-ui/dist-gateway');
const out = join(repo, 'design/brand-logo/final-03a/verify');
const shotDir = join(out, 'screenshots');
const profile = join(out, 'chrome-profile-tmp');
const port = 8801;
const cdpPort = 9334;
await mkdir(shotDir, { recursive: true });
try { await rm(profile, { recursive: true, force: true }); } catch {}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf'
};

const server = createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url.startsWith('/api') || url.startsWith('/ws')) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'static-screenshot-only' }));
      return;
    }
    let path = normalize(join(root, url === '/' ? 'index.html' : url));
    if (!path.startsWith(root)) { res.writeHead(403); return res.end(); }
    let data;
    try { data = await readFile(path); }
    catch { data = await readFile(join(root, 'index.html')); path = join(root, 'index.html'); }
    res.writeHead(200, { 'content-type': MIME[extname(path).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  } catch (error) {
    res.writeHead(500);
    res.end(String(error));
  }
});
await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));

const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const proc = spawn(chrome, [
  '--headless=new', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
  '--hide-scrollbars', '--force-device-scale-factor=2', '--window-size=1440,900',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${cdpPort}`, 'about:blank'
], { stdio: 'ignore' });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function getTarget() {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await response.json();
      const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('CDP target not found');
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 0;
const pending = new Map();
ws.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
};
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise(resolve => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.result?.exceptionDetails) return { error: result.result.exceptionDetails.text };
  return result.result?.result?.value;
}
async function screenshot(name) {
  const result = await cdp('Page.captureScreenshot', { format: 'png' });
  if (!result.result?.data) throw new Error(`screenshot failed: ${name}`);
  await writeFile(join(shotDir, name), Buffer.from(result.result.data, 'base64'));
}

await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/` });
await sleep(4000);

const overview = await evaluate(`(() => {
  const images = [...document.querySelectorAll('img')].map(img => {
    const rect = img.getBoundingClientRect();
    return {
      src: (img.currentSrc || img.src || '').split('/').slice(-2).join('/'),
      complete: img.complete,
      natural: [img.naturalWidth, img.naturalHeight],
      box: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)]
    };
  });
  const styles = getComputedStyle(document.documentElement);
  return {
    title: document.title,
    h1: document.querySelector('h1,h2,.page-title')?.textContent?.trim() || '',
    bodyBackground: getComputedStyle(document.body).backgroundColor,
    accent: styles.getPropertyValue('--accent').trim(),
    brandPink: styles.getPropertyValue('--brand-pink').trim(),
    images
  };
})()`);
await screenshot('01-overview-dark.png');

const clicked = await evaluate(`(() => {
  const candidates = [...document.querySelectorAll('button,a,[role=button],.nav-item,[class*=nav] *')];
  const target = candidates.find(e => e.children.length <= 2 && e.textContent.trim() === '关于')
    || candidates.find(e => e.textContent.trim() === '关于');
  if (!target) return { ok: false };
  (target.closest('button,a,[role=button]') || target).click();
  return { ok: true, tag: target.tagName, className: target.className };
})()`);
await sleep(1600);

const aboutDark = await evaluate(`(() => {
  const logo = document.querySelector('img.about-logo-img');
  const rect = logo?.getBoundingClientRect();
  const styles = getComputedStyle(document.documentElement);
  return {
    hasLogo: !!logo,
    logo: logo ? {
      src: (logo.currentSrc || logo.src).split('/').slice(-2).join('/'),
      complete: logo.complete,
      natural: [logo.naturalWidth, logo.naturalHeight],
      box: rect ? [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)] : null
    } : null,
    heading: [...document.querySelectorAll('h1,h2,h3')].map(h => h.textContent.trim()).filter(Boolean).slice(0, 6),
    accent: styles.getPropertyValue('--accent').trim(),
    bodyBackground: getComputedStyle(document.body).backgroundColor
  };
})()`);
await screenshot('02-about-dark.png');

await evaluate(`document.documentElement.dataset.theme='light'`);
await sleep(700);
const aboutLight = await evaluate(`(() => ({
  bodyBackground: getComputedStyle(document.body).backgroundColor,
  surface: getComputedStyle(document.querySelector('.about-hero')).backgroundColor,
  accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
  logoComplete: document.querySelector('img.about-logo-img')?.complete === true
}))()`);
await screenshot('03-about-light.png');

await evaluate(`[...document.querySelectorAll('button,a,[role=button],.nav-item')].find(e => e.textContent.trim()==='总览')?.click()`);
await sleep(900);
const overviewLight = await evaluate(`({bodyBackground:getComputedStyle(document.body).backgroundColor})`);
await screenshot('04-overview-light.png');

const favicon = await evaluate(`(async () => {
  const href = document.querySelector('link[rel="icon"]')?.href;
  if (!href) return { ok:false };
  const response = await fetch(href);
  const text = await response.text();
  return { href: href.split('/').slice(-2).join('/'), status: response.status, hasPink: text.includes('#FB7299'), bytes: text.length };
})()`);

const report = { overview, clicked, aboutDark, aboutLight, overviewLight, favicon };
await writeFile(join(out, 'ui-dom-report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report, null, 2));

ws.close();
proc.kill();
server.close();
await sleep(500);
try { await rm(profile, { recursive: true, force: true }); } catch {}
process.exit(0);
