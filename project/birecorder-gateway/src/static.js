import fs from 'node:fs/promises';
import path from 'node:path';
import { corsHeaders, securityHeaders } from './security.js';

const MAX_STATIC_FILE = 5 * 1024 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function decodeStaticPath(requestUrl) {
  const raw = String(requestUrl || '').split('?')[0];
  if (!raw.startsWith('/') || /%(?:2f|5c|00|25)/i.test(raw)) return null;
  let decoded;
  try { decoded = decodeURIComponent(raw); } catch { return null; }
  if (decoded.includes('\\') || decoded.includes('\0') || /[\u0000-\u001f\u007f]/.test(decoded)) return null;
  const segments = decoded.split('/');
  if (segments.some(segment => segment === '.' || segment === '..' || segment.includes('%'))) return null;
  return decoded;
}

async function assertNoSymlinks(root, relative) {
  const parts = relative.split(path.sep).filter(Boolean);
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    const stat = await fs.lstat(current);
    if (stat.isSymbolicLink()) throw Object.assign(new Error('symbolic link rejected'), { code: 'STATIC_LINK' });
  }
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}

function injectBootstrap(html, nonce) {
  const script = `<script nonce="${nonce}">(()=>{const run=async()=>{const p=new URLSearchParams(location.hash.slice(1));const key=p.get('bootstrap');let c=null;if(key){history.replaceState(null,'',location.pathname+location.search);const r=await fetch('/__bootstrap',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'X-BRec-Bootstrap':key}});if(!r.ok)throw new Error('bootstrap rejected');c=await r.json();}else{const t=sessionStorage.getItem('brec.token'),s=sessionStorage.getItem('brec.csrf');if(t&&s){const r=await fetch('/__renew',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'X-BRec-Token':t,'X-BRec-CSRF':s}});if(r.ok)c=await r.json();}}if(c){sessionStorage.setItem('brec.token',c.token);sessionStorage.setItem('brec.csrf',c.csrf);}return c;};const ready=run();const original=window.fetch.bind(window);window.fetch=(input,init={})=>{const request=input instanceof Request?input.url:String(input);const u=new URL(request,location.href);const needsAuth=u.origin===location.origin&&(u.pathname.startsWith('/api/')||u.pathname==='/graphql'||u.pathname==='/graphql/');if(!needsAuth)return original(input,init);return ready.then(c=>{if(!c)return original(input,init);const h=new Headers(init.headers||(input instanceof Request?input.headers:undefined));h.set('X-BRec-Token',c.token);if(!['GET','HEAD','OPTIONS'].includes((init.method||'GET').toUpperCase()))h.set('X-BRec-CSRF',c.csrf);return original(input,{...init,headers:h});});};ready.catch(()=>console.error('BiliRecorder authentication bootstrap failed'));})();</script>`;
  if (/<head(?:\s[^>]*)?>/i.test(html)) return html.replace(/<head(?:\s[^>]*)?>/i, match => `${match}${script}`);
  return script + html;
}

export async function createStaticHandler({ staticRoot, origin, backendPort }) {
  const root = await fs.realpath(path.resolve(staticRoot));
  const rootStat = await fs.stat(root);
  if (!rootStat.isDirectory()) throw new Error('static root is not a directory');

  return async function serveStatic(req, res, pathname, nonce) {
    const headers = { ...securityHeaders(origin, nonce), ...corsHeaders(req.headers.origin, origin) };
    const redirect = pathname === '/ui' ? '/ui/' : pathname === '/' ? '/ui/' : null;
    if (redirect) {
      res.writeHead(302, { ...headers, location: redirect });
      res.end();
      return;
    }
    const decoded = decodeStaticPath(req.url);
    const officialAssetAlias = decoded?.startsWith('/assets/') ?? false;
    if (!decoded || (!decoded.startsWith('/ui/') && !officialAssetAlias)) {
      res.writeHead(404, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const relative = decoded === '/ui/' ? 'index.html' : decoded.startsWith('/ui/') ? decoded.slice(4) : decoded.slice(1);
    const candidate = path.resolve(root, relative);
    const fromRoot = path.relative(root, candidate);
    if (!fromRoot || fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) {
      res.writeHead(403, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
      res.end('forbidden');
      return;
    }

    let real;
    let before;
    try {
      await assertNoSymlinks(root, fromRoot);
      real = await fs.realpath(candidate);
      const realRelative = path.relative(root, real);
      if (!realRelative || realRelative.startsWith('..') || path.isAbsolute(realRelative)) throw new Error('outside root');
      before = await fs.stat(real);
      if (!before.isFile() || before.size > MAX_STATIC_FILE) throw new Error('not a bounded regular file');
    } catch (error) {
      const status = error?.code === 'STATIC_LINK' || error.message === 'outside root' ? 403 : 404;
      res.writeHead(status, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
      res.end(status === 403 ? 'forbidden' : 'not found');
      return;
    }

    let handle;
    try {
      handle = await fs.open(real, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      const opened = await handle.stat();
      if (!opened.isFile() || opened.size > MAX_STATIC_FILE || !sameFile(opened, before)) throw new Error('file changed while opening');
      const buffer = Buffer.alloc(MAX_STATIC_FILE + 1);
      let length = 0;
      while (length <= MAX_STATIC_FILE) {
        const { bytesRead: read } = await handle.read(buffer, length, MAX_STATIC_FILE + 1 - length, null);
        if (read === 0) break;
        length += read;
      }
      if (length > MAX_STATIC_FILE) throw new Error('static file too large');
      let body = buffer.subarray(0, length);
      const after = await fs.stat(real);
      if (!sameFile(opened, after) || after.size !== opened.size || after.size > MAX_STATIC_FILE) throw new Error('file changed while reading');
      if (path.extname(real).toLowerCase() === '.html') {
        let html = body.toString('utf8');
        // Official Vite output uses base "/"; the gateway exposes it below /ui/.
        html = html.replace(/<base\s+href=["']\/["']\s*\/?>/i, '<base href="/ui/">');
        if (backendPort) html = html.replaceAll(`http://127.0.0.1:${backendPort}`, origin);
        body = Buffer.from(injectBootstrap(html, nonce));
      }
      res.writeHead(200, {
        ...headers,
        'content-type': MIME[path.extname(real).toLowerCase()] || 'application/octet-stream',
        'content-length': body.length,
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      if (!res.headersSent) {
        res.writeHead(404, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
        res.end('not found');
      } else res.destroy();
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  };
}
