// 用真实生产构建(dist-gateway) + 系统 Chrome(CDP) 截图侧栏/标题栏与关于页。
// 不修改任何源码；仅静态服务 + 浏览器自动化，输出 PNG 与 DOM 加载证据。
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = 'C:/Users/kglpl/Desktop/BiliRecorder';
const root = join(repo, 'project/birecorder-ui/dist-gateway');
const out = join(repo, 'design/brand-logo/verify');
const profile = join(out, 'chrome-profile-tmp');
await mkdir(out, { recursive: true });
try { await rm(profile, { recursive: true, force: true }); } catch {}

const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.mjs':'text/javascript',
  '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.ico':'image/x-icon',
  '.json':'application/json', '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf' };

const server = createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url.startsWith('/api') || url.startsWith('/ws')) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'screenshot-static-only' }));
      return;
    }
    let p = normalize(join(root, url === '/' ? 'index.html' : url));
    if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
    let data;
    try { data = await readFile(p); }
    catch { data = await readFile(join(root, 'index.html')); p = join(root, 'index.html'); }
    res.writeHead(200, { 'content-type': MIME[extname(p).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
await new Promise(r => server.listen(8799, '127.0.0.1', r));

const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const args = ['--headless=new','--disable-extensions','--no-first-run','--no-default-browser-check',
  '--hide-scrollbars','--force-device-scale-factor=2','--window-size=1440,900',
  `--user-data-dir=${profile}`,'--remote-debugging-port=9333','about:blank'];
const proc = spawn(chrome, args, { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getTarget() {
  for (let i=0;i<40;i++){
    try {
      const r = await fetch('http://127.0.0.1:9333/json/list');
      const list = await r.json();
      const page = list.find(t => t.type==='page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('CDP target not found');
}
const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen=res; ws.onerror=rej; });
let mid=0; const pending=new Map();
ws.onmessage = ev => { const m=JSON.parse(ev.data); if(m.id&&pending.has(m.id)){ pending.get(m.id)(m); pending.delete(m.id);} };
function cdp(method, params={}) {
  const id=++mid;
  return new Promise(res => { pending.set(id,res); ws.send(JSON.stringify({id,method,params})); });
}
async function evalJs(expr) {
  const r = await cdp('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.text };
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await cdp('Page.captureScreenshot',{format:'png'});
  if (!r.result?.data) throw new Error('screenshot failed '+JSON.stringify(r).slice(0,300));
  await writeFile(join(out,name), Buffer.from(r.result.data,'base64'));
}

await cdp('Page.enable'); await cdp('Runtime.enable');
await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:2,mobile:false});
await cdp('Page.navigate',{url:'http://127.0.0.1:8799/'});
await sleep(4000);

const imgReport = () => evalJs(`(() => {
  const imgs=[...document.querySelectorAll('img')].map(i=>{
    const r=i.getBoundingClientRect();
    return {src:(i.currentSrc||i.src||'').split('/').slice(-2).join('/'), complete:i.complete,
      natural:[i.naturalWidth,i.naturalHeight], box:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)]};
  });
  return {title:document.title, h1:document.querySelector('h1,h2,.page-title')?.textContent?.trim()||'',
    bodyLen:document.body.innerText.length, imgs};
})()`);

const overview = await imgReport();
await shot('ui-01-overview.png');

const clicked = await evalJs(`(() => {
  const cands=[...document.querySelectorAll('button,a,[role=button],.nav-item,[class*=nav] *')];
  const t=cands.find(e=>e.children.length<=2 && e.textContent.trim()==='关于')
    || cands.find(e=>e.textContent.trim()==='关于');
  if(!t) return {ok:false};
  (t.closest('button,a,[role=button]')||t).click();
  return {ok:true, tag:t.tagName, cls:t.className};
})()`);
await sleep(1600);
const about = await evalJs(`(() => {
  const logo=document.querySelector('img.about-logo-img')||document.querySelector('.about-logo-img');
  const img = logo && logo.tagName==='IMG' ? logo : logo?.querySelector('img');
  const r=(img||logo)?.getBoundingClientRect?.();
  return {
    hasAboutLogoBox:!!logo,
    aboutHeading:[...document.querySelectorAll('h1,h2,h3')].map(h=>h.textContent.trim()).filter(Boolean).slice(0,6),
    logoImg: img ? {complete:img.complete,
      natural:[img.naturalWidth,img.naturalHeight],
      box:r?[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)]:null} : null,
    bodyHasVersion:/0\\.6\\.1|版本/.test(document.body.innerText)
  };
})()`);
await shot('ui-02-about-dark.png');

// 浅色主题：仅切换根属性验证 CSS 令牌与关于页底板（不写后端设置）
await evalJs(`document.documentElement.dataset.theme='light'`);
await sleep(700);
const lightBg = await evalJs(`getComputedStyle(document.body).backgroundColor`);
await shot('ui-03-about-light.png');
await evalJs(`[...document.querySelectorAll('button,a,[role=button],.nav-item')].find(e=>e.textContent.trim()==='总览')?.click()`);
await sleep(900);
await shot('ui-04-overview-light.png');

await writeFile(join(out,'ui-dom-report.json'), JSON.stringify({overview,clicked,about,lightBg},null,2),'utf8');
console.log(JSON.stringify({overview,clicked,about,lightBg},null,2));

ws.close(); proc.kill(); server.close();
await sleep(800);
try { await rm(profile,{recursive:true,force:true}); } catch {}
process.exit(0);
