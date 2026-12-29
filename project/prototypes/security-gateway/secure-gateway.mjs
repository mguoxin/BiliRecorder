import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const dotnet = 'C:/Users/kglpl/Desktop/BiliRecorder/experiments/tools/dotnet/dotnet.exe';
const cli = 'C:/Users/kglpl/Desktop/BiliRecorder/project/BililiveRecorder/BililiveRecorder.Cli/bin/Debug/net8.0/BililiveRecorder.Cli.dll';
const staticRoot = 'C:/Users/kglpl/Desktop/BiliRecorder/project/BililiveRecorder/webui/source/dist';
const runtimeArgIndex = process.argv.indexOf('--runtime-dir');
const runtimeDir = runtimeArgIndex >= 0 ? path.resolve(process.argv[runtimeArgIndex + 1]) : 'C:/Users/kglpl/Desktop/BiliRecorder/research/stage-1/runtime/security-gateway';
const logDir = 'C:/Users/kglpl/Desktop/BiliRecorder/research/stage-1/logs';
fs.mkdirSync(runtimeDir, { recursive: true });
fs.mkdirSync(logDir, { recursive: true });

const token = crypto.randomBytes(32).toString('base64url');
const csrf = crypto.randomBytes(32).toString('base64url');
const events = [];
let gatewayPort;
let backendPort;
let shuttingDown = false;
let resolveShutdown;
const shutdownPromise = new Promise(resolve => { resolveShutdown = resolve; });

function record(name, data = {}) {
  const item = { time: new Date().toISOString(), name, ...data };
  events.push(item);
  console.log(JSON.stringify(item));
}

async function freePort() {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => { const p = server.address().port; server.close(() => resolve(p)); });
  });
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = /cookie|userscript|liveapihost|webhook/i.test(k) ? '[redacted]' : redact(v);
    }
    return out;
  }
  return value;
}

function contentType(file) {
  const ext = path.extname(file).toLowerCase();
  return ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' })[ext] || 'application/octet-stream';
}

function injectHtml(html, origin) {
  const bootstrap = `<meta name="brec-token" content="${token}"><meta name="brec-csrf" content="${csrf}"><script>(()=>{const t=document.querySelector('meta[name="brec-token"]').content;const c=document.querySelector('meta[name="brec-csrf"]').content;const f=window.fetch.bind(window);window.fetch=(input,init={})=>{const u=new URL(input,location.href);if(u.origin===location.origin&&u.pathname.startsWith('/api/')){const h=new Headers(init.headers||{});h.set('x-brec-token',t);h.set('x-brec-csrf',c);init={...init,headers:h};}return f(input,init);};})();</script>`;
  return html.replace(/<head([^>]*)>/i, `<head$1>${bootstrap}`).replaceAll('http://127.0.0.1:' + backendPort, origin);
}

function serveStatic(req, res, pathname) {
  if (pathname === '/' || pathname === '/ui') {
    res.writeHead(302, { location: '/ui/' });
    res.end();
    return;
  }
  if (!pathname.startsWith('/ui/')) {
    res.writeHead(404); res.end('not found'); return;
  }
  const rel = pathname === '/ui/' ? 'index.html' : pathname.slice(4);
  const file = path.resolve(staticRoot, rel);
  if (!file.startsWith(path.resolve(staticRoot))) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    const origin = `http://127.0.0.1:${gatewayPort}`;
    if (path.extname(file) === '.html') data = Buffer.from(injectHtml(data.toString('utf8'), origin));
    res.writeHead(200, { 'content-type': contentType(file), 'cache-control': 'no-store' });
    res.end(data);
  });
}

function proxy(req, res, pathname) {
  if (pathname.startsWith('/file/')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'file browser disabled in secure prototype' }));
    return;
  }
  const suppliedToken = req.headers['x-brec-token'];
  if (!suppliedToken || !safeEqual(suppliedToken, token)) {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'unauthorized' }));
    return;
  }
  const origin = req.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${gatewayPort}`) {
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'origin rejected' }));
    return;
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    if (!safeEqual(req.headers['x-brec-csrf'] || '', csrf)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'csrf rejected' }));
      return;
    }
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const headers = { ...req.headers, host: `127.0.0.1:${backendPort}` };
  delete headers['x-brec-token'];
  delete headers['x-brec-csrf'];
  delete headers.origin;
  const upstream = http.request({ host: '127.0.0.1', port: backendPort, path: pathname + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''), method: req.method, headers }, up => {
    const chunks = [];
    up.on('data', d => chunks.push(d));
    up.on('end', () => {
      let body = Buffer.concat(chunks);
      if (pathname === '/api/config/global' && up.statusCode === 200) {
        try { body = Buffer.from(JSON.stringify(redact(JSON.parse(body.toString('utf8'))))); } catch {}
      }
      res.writeHead(up.statusCode || 502, { 'content-type': up.headers['content-type'] || 'application/octet-stream' });
      res.end(body);
    });
  });
  upstream.on('error', () => { res.writeHead(502); res.end('bad gateway'); });
  req.pipe(upstream);
}

backendPort = await freePort();
const backend = spawn(dotnet, [cli, 'portable', '--http-bind', `http://127.0.0.1:${backendPort}`, runtimeDir], {
  cwd: path.dirname(cli),
  env: { ...process.env, DOTNET_ROOT: path.dirname(dotnet), DOTNET_CLI_TELEMETRY_OPTOUT: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const backendLog = fs.createWriteStream(path.join(logDir, '17-security-gateway-backend.log'));
backend.stdout.pipe(backendLog);
backend.stderr.pipe(backendLog);

async function waitBackend() {
  for (let i = 0; i < 60; i++) {
    if (backend.exitCode !== null) throw new Error(`backend exited ${backend.exitCode}`);
    try { const r = await fetch(`http://127.0.0.1:${backendPort}/api/version`); if (r.ok) return; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('backend readiness timeout');
}

record('backend-start', { pid: backend.pid, port: backendPort });

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${gatewayPort}`);
  record('request', { method: req.method, path: url.pathname, origin: req.headers.origin || null, hasToken: Boolean(req.headers['x-brec-token']), hasCsrf: Boolean(req.headers['x-brec-csrf']) });
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true })); return; }
  if (url.pathname === '/__shutdown' && req.method === 'POST') {
    if (!safeEqual(req.headers['x-brec-token'] || '', token) || !safeEqual(req.headers['x-brec-csrf'] || '', csrf)) { res.writeHead(403); res.end(); return; }
    res.writeHead(200); res.end('shutting down'); shuttingDown = true; server.close(); resolveShutdown(); return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname === '/graphql' || url.pathname.startsWith('/file/')) proxy(req, res, url.pathname + url.search);
  else serveStatic(req, res, url.pathname);
});

gatewayPort = await freePort();
await new Promise(resolve => server.listen(gatewayPort, '127.0.0.1', resolve));
record('gateway-listen', { port: gatewayPort, origin: `http://127.0.0.1:${gatewayPort}` });
fs.writeFileSync(path.join(runtimeDir, 'gateway-session.json'), JSON.stringify({ origin: `http://127.0.0.1:${gatewayPort}`, token, csrf, backendPid: backend.pid, gatewayPid: process.pid }, null, 2));

async function selfTest() {
  const origin = `http://127.0.0.1:${gatewayPort}`;
  const results = [];
  const call = async (name, pathname, init = {}) => {
    const r = await fetch(origin + pathname, init);
    const text = await r.text();
    results.push({ name, status: r.status, body: text });
  };
  await call('health', '/health');
  await call('no-token', '/api/version');
  await call('with-token', '/api/version', { headers: { 'x-brec-token': token } });
  await call('redacted-config', '/api/config/global', { headers: { 'x-brec-token': token } });
  await call('evil-preflight', '/api/room', { method: 'OPTIONS', headers: { origin: 'http://evil.invalid', 'x-brec-token': token, 'x-brec-csrf': csrf, 'access-control-request-method': 'POST' } });
  await call('missing-csrf', '/api/room', { method: 'POST', headers: { origin, 'x-brec-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ roomId: 0, autoRecord: false }) });
  await call('with-csrf', '/api/room', { method: 'POST', headers: { origin, 'x-brec-token': token, 'x-brec-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify({ roomId: 0, autoRecord: false }) });
  await call('file-disabled', '/file/', { headers: { 'x-brec-token': token } });
  await call('evil-origin', '/api/version', { headers: { origin: 'http://evil.invalid', 'x-brec-token': token } });
  fs.writeFileSync(path.join(logDir, '18-security-gateway-selftest.json'), JSON.stringify({ origin, results }, null, 2));
  console.log(JSON.stringify({ origin, results }, null, 2));
}

try {
  await waitBackend();
  record('backend-ready', { pid: backend.pid, port: backendPort });
  if (process.argv.includes('--self-test')) await selfTest();
  else await Promise.race([shutdownPromise, new Promise(resolve => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
  })]);
} finally {
  server.close();
  if (backend.exitCode === null) backend.kill();
  await Promise.race([once(backend, 'close'), new Promise(r => setTimeout(r, 5000))]);
  backendLog.end();
  fs.writeFileSync(path.join(logDir, '19-security-gateway-events.json'), JSON.stringify(events, null, 2));
}
