import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createLogger } from './logger.js';
import { RateLimiter } from './rate-limiter.js';
import {
  corsHeaders, isJsonContentType, isProcessAlive,
  parseCookies, randomSecret, redactJsonText, safeEqual, securityHeaders, stripHopByHop,
} from './security.js';
import {
  acquireInstanceLock, createShutdownPipeName, inspectStaleSession,
  removeControlIfOwned, removeSessionIfOwned, sendShutdownOverPipe, writeControlAtomic, writeSessionAtomic,
} from './runtime.js';
import { createStaticHandler } from './static.js';
import { proxyWebSocket, selectWebSocketProtocol } from './websocket.js';
import { UiAdapter } from './ui-adapter.js';
import { CredentialStore } from './credentials.js';
import { reserveLoopbackPort, startBackend } from './backend.js';
import { BackendHostFileOps } from './file-ops.js';
import { repairMedia } from './media-repair.js';

export const gatewayRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_PREFLIGHT_HEADERS = new Set(['content-type', 'x-brec-token', 'x-brec-csrf', 'x-brec-bootstrap']);

function defaults() {
  return {
    runtimeDir: process.env.BIRECORDER_RUNTIME_DIR ? path.resolve(process.env.BIRECORDER_RUNTIME_DIR) : path.join(gatewayRoot, '.runtime'),
    logDir: process.env.BIRECORDER_LOG_DIR ? path.resolve(process.env.BIRECORDER_LOG_DIR) : path.resolve(gatewayRoot, '../../research/stage-2/logs'),
    staticRoot: path.resolve(gatewayRoot, '../../project/BililiveRecorder/webui/source/dist'),
    appVersion: '0.8.3',
    dotnetPath: process.env.BILIRECORDER_DOTNET ? path.resolve(process.env.BILIRECORDER_DOTNET) : path.resolve(gatewayRoot, '../../experiments/tools/dotnet/dotnet.exe'),
    hostDll: path.join(gatewayRoot, 'BackendHost/bin/Release/net10.0/BackendHost.dll'),
    mediaCliPath: path.resolve(gatewayRoot, '../birecorder-media/media-cli.mjs'),
    ffmpegPath: path.resolve(gatewayRoot, '../runtime/ffmpeg/ffmpeg.exe'),
    cliDll: path.resolve(gatewayRoot, '../../project/BililiveRecorder/BililiveRecorder.Cli/bin/Release/net10.0/BililiveRecorder.Cli.dll'),
    startupTimeoutMs: 30_000,
    gracefulTimeoutMs: 25_000,
    maxBodyBytes: 1024 * 1024,
    maxResponseBytes: 8 * 1024 * 1024,
    maxConcurrentRequests: 32,
    maxWebSockets: 8,
    rateWindowMs: 10_000,
    rateMax: 120,
    backendRestartMax: 3,
    backendRestartWindowMs: 10 * 60_000,
    backendRestartBaseDelayMs: 1000,
  };
}

async function listenWithRetry(server, logger, attempts = 8) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const port = await reserveLoopbackPort();
    try {
      await new Promise((resolve, reject) => {
        const onError = error => reject(error);
        server.once('error', onError);
        server.listen(port, '127.0.0.1', () => {
          server.off('error', onError);
          resolve();
        });
      });
      logger.log('gateway-listen', { port, attempt });
      return port;
    } catch (error) {
      if (!['EADDRINUSE', 'EACCES', 'EPERM'].includes(error?.code) || attempt === attempts) throw error;
      logger.log('gateway-bind-retry', { attempt, code: error.code });
      await new Promise(resolve => setTimeout(resolve, 25 * attempt));
    }
  }
  throw new Error('gateway bind retries exhausted');
}

async function readRequestBody(req, limit) {
  const lengthHeader = req.headers['content-length'];
  if (lengthHeader !== undefined) {
    if (!/^\d+$/.test(String(lengthHeader))) throw Object.assign(new Error('invalid content length'), { statusCode: 400 });
    if (Number(lengthHeader) > limit) throw Object.assign(new Error('request body too large'), { statusCode: 413 });
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (Number(lengthHeader || 0) !== 0) throw Object.assign(new Error('GET body not allowed'), { statusCode: 400 });
    return Buffer.alloc(0);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      req.destroy();
      throw Object.assign(new Error('request body too large'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function createGateway(options = {}) {
  const config = { ...defaults(), ...options };
  const runtimeDir = path.resolve(config.runtimeDir);
  const logDir = path.resolve(config.logDir);
  await fs.mkdir(runtimeDir, { recursive: true });
  await fs.mkdir(logDir, { recursive: true });
  const logger = options.logger || createLogger(logDir);
  const ownsLogger = !options.logger;
  const lock = await acquireInstanceLock(runtimeDir);
  const sessionPath = path.join(runtimeDir, 'gateway-session.json');
  const controlPath = path.join(runtimeDir, 'gateway-control.json');
  const shutdownPipe = createShutdownPipeName(runtimeDir);
  const token = randomSecret(32);
  const csrf = randomSecret(32);
  const bootstrapSecret = randomSecret(32);
  const shutdownSecret = randomSecret(32);
  const bootstrapIssuedAt = Date.now();
  let bootstrapConsumed = false;
  let port;
  let backend;
  let uiAdapter;
  let credentialStore;
  let server;
  let closing = false;
  let closePromise;
  let activeRequests = 0;
  let activeWebSockets = 0;
  let sessionWritten = false;
  let controlWritten = false;
  let backendRestartTimer;
  const backendRestartTimes = [];
  const sseResponses = new Set();
  const upgradeSockets = new Set();
  const backendStartOptions = {
    root: gatewayRoot, runtimeDir, logDir, logger, gatewayPid: process.pid,
    shutdownPipe, shutdownSecret, dotnetPath: path.resolve(config.dotnetPath),
    hostDll: path.resolve(config.hostDll), cliDll: path.resolve(config.cliDll),
    cliArgs: config.cliArgs || [], cwd: config.cwd, startupTimeoutMs: config.startupTimeoutMs,
  };
  const limiter = new RateLimiter({ windowMs: config.rateWindowMs, max: config.rateMax });
  const sweepTimer = setInterval(() => limiter.sweep(), config.rateWindowMs);

  const cleanup = async () => {
    clearInterval(sweepTimer);
    if (uiAdapter) await uiAdapter.close().catch(() => {});
    if (sessionWritten) await removeSessionIfOwned(sessionPath, process.pid).catch(() => {});
    if (controlWritten) await removeControlIfOwned(controlPath, process.pid).catch(() => {});
    await lock.release().catch(() => {});
    if (ownsLogger) logger.close();
  };

  try {
    const stale = await inspectStaleSession(runtimeDir);
    if (stale.stale) {
      if (stale.session && isProcessAlive(stale.session.backendPid)) {
        logger.log('stale-session-backend-alive', { backendPid: stale.session.backendPid });
      }
      await fs.unlink(sessionPath).catch(() => {});
      await fs.unlink(controlPath).catch(() => {});
    }

    credentialStore = new CredentialStore({ runtimeDir, dotnetPath: config.dotnetPath, hostDll: config.hostDll });
    const runtimeCookie = await credentialStore.load();

    if (config.externalBackend) {
      const externalPort = Number(config.externalBackend.port);
      if (!Number.isInteger(externalPort) || externalPort < 1 || externalPort > 65535) throw new Error('invalid external backend port');
      backend = { kind: 'external', port: externalPort, backendPid: config.externalBackend.pid || process.pid };
    } else {
      backend = await startBackend({
        root: gatewayRoot, runtimeDir, logDir, logger, gatewayPid: process.pid,
        shutdownPipe, shutdownSecret, cookie: runtimeCookie,
        dotnetPath: path.resolve(config.dotnetPath), hostDll: path.resolve(config.hostDll),
        cliDll: path.resolve(config.cliDll), cliArgs: config.cliArgs || [],
        cwd: config.cwd, startupTimeoutMs: config.startupTimeoutMs,
      });
    }

    uiAdapter = new UiAdapter({
      backend, runtimeDir, appVersion: config.appVersion, maxResponseBytes: config.maxResponseBytes,
      mediaCliPath: config.mediaCliPath, ffmpegPath: config.ffmpegPath, repairMedia, logger,
      fileOps: config.fileOps || new BackendHostFileOps({
        backendHostPath: path.resolve(config.hostExe || config.hostDll.replace(/\.dll$/i, '.exe')),
      }),
    });
    await uiAdapter.initialize();

    const waitForBackendExit = async (pid, timeoutMs = 10_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline && isProcessAlive(pid)) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return !isProcessAlive(pid);
    };

    const persistBackendIdentity = async current => {
      const nextControl = await writeControlAtomic(runtimeDir, {
        version: 1,
        origin: `http://127.0.0.1:${port}`,
        gatewayPid: process.pid,
        backendPid: current.backendPid,
        token,
        csrf,
        bootstrapSecret,
        shutdownSecret,
        createdAt: controlCreatedAt,
      });
      const nextSession = await writeSessionAtomic(runtimeDir, {
        origin: `http://127.0.0.1:${port}`, gatewayPid: process.pid,
        backendPid: current.backendPid, shutdownPipe,
      });
      controlWritten = true;
      sessionWritten = true;
      return { control: nextControl, session: nextSession };
    };

    const attachBackendMonitor = current => {
      if (current.kind !== 'hosted') return;
      current.host.once('exit', (code, signal) => {
        if (closing || current !== backend) return;
        logger.log('backend-unexpected-exit', { code, signal, backendPid: current.backendPid });
        scheduleBackendRestart();
      });
    };

    const scheduleBackendRestart = () => {
      if (closing || backend.kind !== 'hosted' || backendRestartTimer) return;
      const now = Date.now();
      while (backendRestartTimes.length && now - backendRestartTimes[0] > config.backendRestartWindowMs) {
        backendRestartTimes.shift();
      }
      if (backendRestartTimes.length >= config.backendRestartMax) {
        logger.log('backend-restart-limit', { attempts: backendRestartTimes.length, windowMs: config.backendRestartWindowMs });
        closeGateway('backend-restart-limit').catch(() => {});
        return;
      }
      backendRestartTimes.push(now);
      const attempt = backendRestartTimes.length;
      const delayMs = Math.min(30_000, config.backendRestartBaseDelayMs * (2 ** (attempt - 1)));
      logger.log('backend-restart-scheduled', { attempt, delayMs, previousBackendPid: backend.backendPid });
      backendRestartTimer = setTimeout(async () => {
        backendRestartTimer = undefined;
        if (closing) return;
        const previous = backend;
        try {
          logger.log('backend-restart-start', { attempt, previousBackendPid: previous.backendPid });
          if (!await waitForBackendExit(previous.backendPid)) {
            throw new Error('previous backend did not exit');
          }
          const next = await startBackend({ ...backendStartOptions, cookie: runtimeCookie });
          backend = next;
          uiAdapter.backend = next;
          const restoredRooms = await uiAdapter.restoreRooms();
          const restartedAt = new Date().toISOString();
          attachBackendMonitor(next);
          const persisted = await persistBackendIdentity(next);
          logger.log('backend-restart-complete', {
            attempt, previousBackendPid: previous.backendPid, backendPid: next.backendPid,
            hostPid: next.host.pid, restartedAt, restoredRooms: restoredRooms.restored, sessionAcl: persisted.session.acl.platform,
          });
        } catch (error) {
          logger.log('backend-restart-failed', { attempt, code: error?.code || 'RESTART_FAILED' });
          if (backendRestartTimes.length >= config.backendRestartMax) {
            closeGateway('backend-restart-limit').catch(() => {});
          } else {
            scheduleBackendRestart();
          }
        }
      }, delayMs);
    };

    let serveStatic;

    const finishRequest = res => {
      if (res.locals?.birecorderReleased) return;
      res.locals.birecorderReleased = true;
      activeRequests = Math.max(0, activeRequests - 1);
    };
    const baseHeaders = (requestOrigin, nonce = randomSecret(18)) => ({
      ...securityHeaders(`http://127.0.0.1:${port}`, nonce),
      ...corsHeaders(requestOrigin, `http://127.0.0.1:${port}`),
    });
    const sendText = (req, res, status, text, nonce) => {
      const body = Buffer.from(text);
      res.writeHead(status, { ...baseHeaders(req.headers.origin, nonce), 'content-type': 'text/plain; charset=utf-8', 'content-length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const sendJson = (req, res, status, value) => {
      const body = Buffer.from(JSON.stringify(value));
      res.writeHead(status, { ...baseHeaders(req.headers.origin), 'content-type': 'application/json; charset=utf-8', 'content-length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    };

    const proxyHttp = async (req, res, requestPath, body) => {
      const headers = stripHopByHop(req.headers);
      delete headers.cookie;
      delete headers['x-brec-token'];
      delete headers['x-brec-csrf'];
      delete headers['x-brec-bootstrap'];
      delete headers['content-length'];
      headers.host = `127.0.0.1:${backend.port}`;
      headers.origin = `http://127.0.0.1:${backend.port}`;
      headers['accept-encoding'] = 'identity';
      if (body.length || STATE_CHANGING.has(req.method)) headers['content-length'] = body.length;
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const fail = () => {
          if (!res.headersSent) sendJson(req, res, 502, { error: 'bad gateway' });
          else res.destroy();
          finish();
        };
        const upstream = http.request({
          host: '127.0.0.1', port: backend.port, path: requestPath, method: req.method, headers,
        }, upstreamResponse => {
          const contentEncoding = String(upstreamResponse.headers['content-encoding'] || 'identity').toLowerCase();
          const declaredLength = Number(upstreamResponse.headers['content-length'] || 0);
          if ((contentEncoding !== 'identity' && contentEncoding !== '') || declaredLength > config.maxResponseBytes) {
            upstreamResponse.destroy();
            upstream.destroy();
            fail();
            return;
          }
          const chunks = [];
          let size = 0;
          upstreamResponse.on('data', chunk => {
            size += chunk.length;
            if (size > config.maxResponseBytes) {
              upstreamResponse.destroy();
              upstream.destroy();
              if (!res.headersSent) sendJson(req, res, 502, { error: 'upstream response too large' });
              else res.destroy();
              finish();
              return;
            }
            chunks.push(chunk);
          });
          upstreamResponse.on('error', fail);
          upstreamResponse.on('end', () => {
            if (res.destroyed || res.headersSent) { finish(); return; }
            let output = Buffer.concat(chunks);
            if (isJsonContentType(upstreamResponse.headers['content-type']) || new URL(requestPath, 'http://local').pathname === '/graphql') {
              const redacted = redactJsonText(output.toString('utf8'));
              if (redacted === '"[redacted: invalid JSON]"') { fail(); return; }
              for (const secret of [token, csrf, bootstrapSecret, shutdownSecret]) output = Buffer.from(redacted.replaceAll(secret, '[redacted]'));
            }
            if (output.length > config.maxResponseBytes) { fail(); return; }
            const responseHeaders = stripHopByHop(upstreamResponse.headers);
            delete responseHeaders['content-length'];
            delete responseHeaders['set-cookie'];
            responseHeaders['content-length'] = output.length;
            res.writeHead(upstreamResponse.statusCode || 502, { ...responseHeaders, ...baseHeaders(req.headers.origin) });
            res.end(req.method === 'HEAD' ? undefined : output);
            finish();
          });
        });
        upstream.setTimeout(30_000, () => upstream.destroy());
        upstream.on('error', fail);
        upstream.end(body);
      });
    };

    server = http.createServer(async (req, res) => {
      res.locals = {};
      res.once('finish', () => finishRequest(res));
      res.once('close', () => finishRequest(res));
      const started = Date.now();
      let requestUrl;
      let pathname = '';
      try {
        if (closing) { sendJson(req, res, 503, { error: 'gateway shutting down' }); return; }
        if (activeRequests >= config.maxConcurrentRequests) {
          res.setHeader('retry-after', '1');
          sendJson(req, res, 503, { error: 'concurrency limit reached' });
          logger.log('request-rejected', { reason: 'concurrency', method: req.method });
          return;
        }
        activeRequests += 1;
        const rate = limiter.consume(req.socket.remoteAddress || 'unknown');
        if (!rate.allowed) {
          res.setHeader('retry-after', String(rate.retryAfter));
          sendJson(req, res, 429, { error: 'rate limit exceeded' });
          logger.log('request-rejected', { reason: 'rate', method: req.method });
          return;
        }
        if (req.headers.host !== `127.0.0.1:${port}`) {
          sendJson(req, res, 421, { error: 'host rejected' });
          logger.log('request-rejected', { reason: 'host', method: req.method });
          return;
        }
        if (typeof req.url !== 'string' || !req.url.startsWith('/')) throw Object.assign(new Error('invalid target'), { statusCode: 400 });
        requestUrl = new URL(req.url, `http://127.0.0.1:${port}`);
        pathname = requestUrl.pathname;
        const requestOrigin = req.headers.origin;
        if (requestOrigin && requestOrigin !== `http://127.0.0.1:${port}`) {
          sendJson(req, res, 403, { error: 'origin rejected' });
          logger.log('request-rejected', { reason: 'origin', method: req.method, path: pathname });
          return;
        }
        if (req.headers.expect) {
          sendJson(req, res, 417, { error: 'expect not supported' });
          return;
        }

        if (pathname === '/health') {
          if (!['GET', 'HEAD'].includes(req.method)) { sendJson(req, res, 405, { error: 'method not allowed' }); return; }
          sendJson(req, res, 200, { ok: true, pid: process.pid });
          return;
        }

        if (pathname === '/__bootstrap') {
          if (req.method !== 'POST' || requestOrigin !== `http://127.0.0.1:${port}`) {
            sendJson(req, res, 403, { error: 'bootstrap rejected' }); return;
          }
          if (bootstrapConsumed || Date.now() - bootstrapIssuedAt > 300_000 || !safeEqual(req.headers['x-brec-bootstrap'], bootstrapSecret)) {
            sendJson(req, res, 403, { error: 'bootstrap rejected' }); return;
          }
          // Reserve synchronously before the first await so concurrent requests
          // cannot both redeem the one-time bootstrap secret.
          bootstrapConsumed = true;
          await readRequestBody(req, 4096);
          res.setHeader('set-cookie', `brec_ws=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800`);
          sendJson(req, res, 200, { token, csrf });
          logger.log('bootstrap-issued');
          return;
        }

        if (pathname === '/__renew') {
          if (req.method !== 'POST' || requestOrigin !== `http://127.0.0.1:${port}` ||
              !safeEqual(req.headers['x-brec-token'], token) || !safeEqual(req.headers['x-brec-csrf'], csrf)) {
            sendJson(req, res, 403, { error: 'renewal rejected' }); return;
          }
          await readRequestBody(req, 4096);
          res.setHeader('set-cookie', `brec_ws=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800`);
          sendJson(req, res, 200, { token, csrf });
          logger.log('credentials-renewed');
          return;
        }

        const lowerPath = pathname.toLowerCase();
        if (lowerPath === '/file' || lowerPath.startsWith('/file/') || lowerPath === '/api/file' || lowerPath.startsWith('/api/file/')) {
          sendJson(req, res, 404, { error: 'file browser disabled' });
          logger.log('request-rejected', { reason: 'file-disabled', method: req.method, path: pathname });
          return;
        }

        const isApi = lowerPath.startsWith('/api/');
        const isGraphql = lowerPath === '/graphql' || lowerPath === '/graphql/';
        if (isApi || isGraphql) {
          if (req.method === 'OPTIONS') {
            const requestedMethod = String(req.headers['access-control-request-method'] || '').toUpperCase();
            const requestedHeaders = String(req.headers['access-control-request-headers'] || '')
              .toLowerCase().split(',').map(item => item.trim()).filter(Boolean);
            if (requestOrigin !== `http://127.0.0.1:${port}` || !['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(requestedMethod) ||
                requestedHeaders.some(header => !ALLOWED_PREFLIGHT_HEADERS.has(header))) {
              sendJson(req, res, 403, { error: 'preflight rejected' }); return;
            }
            res.writeHead(204, baseHeaders(requestOrigin));
            res.end();
            return;
          }
          const sameOriginFetch = requestOrigin === undefined && req.headers['sec-fetch-site'] === 'same-origin';
          if (pathname === '/api/v1/events' && req.method === 'GET') {
            const cookieHeader = String(req.headers.cookie || '');
            const cookieToken = cookieHeader.split(';').map(part => part.trim()).find(part => part.startsWith('brec_ws='))?.slice('brec_ws='.length) || '';
            const suppliedToken = String(req.headers['x-brec-token'] || '') || decodeURIComponent(cookieToken);
            if ((requestOrigin !== `http://127.0.0.1:${port}` && !sameOriginFetch) || !safeEqual(suppliedToken, token)) {
              sendJson(req, res, 401, { error: 'unauthorized' });
              return;
            }
            if (activeWebSockets >= config.maxWebSockets) {
              sendJson(req, res, 503, { error: 'too many event streams' });
              return;
            }
            activeWebSockets += 1;
            res.writeHead(200, {
              ...baseHeaders(requestOrigin),
              'content-type': 'text/event-stream; charset=utf-8',
              'cache-control': 'no-store, no-transform',
              'x-accel-buffering': 'no',
              connection: 'keep-alive',
            });
            res.write(': connected\n\n');
            let closed = false;
            const unsubscribe = uiAdapter.product.subscribe(event => {
              if (closed) return;
              try { res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`); } catch { /* stream closed */ }
            });
            const heartbeat = setInterval(() => {
              if (!closed) { try { res.write(': heartbeat\n\n'); } catch { /* stream closed */ } }
            }, 15_000);
            heartbeat.unref?.();
            const finish = () => {
              if (closed) return;
              closed = true;
              clearInterval(heartbeat);
              unsubscribe?.();
              sseResponses.delete(res);
              activeWebSockets = Math.max(0, activeWebSockets - 1);
              try { res.end(); } catch { /* already ended */ }
            };
            sseResponses.add(res);
            req.once('close', finish);
            res.once('close', finish);
            logger.log('sse-connected');
            return;
          }
          if ((requestOrigin !== `http://127.0.0.1:${port}` && !sameOriginFetch) || !safeEqual(req.headers['x-brec-token'], token)) {
            sendJson(req, res, 401, { error: 'unauthorized' });
            logger.log('request-rejected', { reason: requestOrigin || sameOriginFetch ? 'token' : 'origin-required', method: req.method, path: pathname });
            return;
          }
          if (STATE_CHANGING.has(req.method) && !safeEqual(req.headers['x-brec-csrf'], csrf)) {
            sendJson(req, res, 403, { error: 'csrf rejected' });
            logger.log('request-rejected', { reason: 'csrf', method: req.method, path: pathname });
            return;
          }
          const body = await readRequestBody(req, config.maxBodyBytes);
          let parsedBody;
          if (body.length) {
            try { parsedBody = JSON.parse(body.toString('utf8')); }
            catch { throw Object.assign(new Error('invalid JSON body'), { statusCode: 400 }); }
          }
          if (pathname === '/api/v1/credentials') {
            const requestId = randomSecret(6);
            if (req.method === 'GET') {
              sendJson(req, res, 200, { data: await credentialStore.status(), meta: { requestId } });
              return;
            }
            if (req.method === 'PUT') {
              const status = await credentialStore.save(parsedBody?.cookie);
              sendJson(req, res, 200, { data: status, meta: { requestId } });
              logger.log('credential-saved', { restartRequired: true });
              return;
            }
            if (req.method === 'DELETE') {
              const status = await credentialStore.clear();
              sendJson(req, res, 200, { data: status, meta: { requestId } });
              logger.log('credential-cleared', { restartRequired: true });
              return;
            }
            sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '请求方法不受支持。', requestId } });
            return;
          }
          if (pathname === '/api/credentials') {
            if (req.method === 'GET') {
              sendJson(req, res, 200, await credentialStore.status());
              return;
            }
            if (req.method === 'PUT') {
              const status = await credentialStore.save(parsedBody?.cookie);
              sendJson(req, res, 200, status);
              logger.log('credential-saved', { restartRequired: true });
              return;
            }
            if (req.method === 'DELETE') {
              const status = await credentialStore.clear();
              sendJson(req, res, 200, status);
              logger.log('credential-cleared', { restartRequired: true });
              return;
            }
          }
          const adapted = await uiAdapter.handle(req, pathname, requestUrl.searchParams, parsedBody);
          if (adapted) {
            if (adapted.binary) {
              const body = adapted.body || Buffer.alloc(0);
              res.writeHead(adapted.status, {
                'Content-Type': adapted.contentType || 'application/octet-stream',
                'Content-Length': body.length,
                'Cache-Control': 'private, max-age=60, must-revalidate',
                'X-Content-Type-Options': 'nosniff',
                ...(adapted.etag ? { ETag: `"${adapted.etag}"` } : {}),
              });
              res.end(body);
              logger.log('ui-adapter', { method: req.method, path: pathname, status: adapted.status, durationMs: Date.now() - started });
              return;
            }
            if (pathname === '/api/snapshot') adapted.value.credentials = await credentialStore.status();
            sendJson(req, res, adapted.status, adapted.value);
            logger.log('ui-adapter', { method: req.method, path: pathname, status: adapted.status, durationMs: Date.now() - started });
            return;
          }
          await proxyHttp(req, res, requestUrl.pathname + requestUrl.search, body);
          logger.log('proxied-http', { method: req.method, path: pathname, status: res.statusCode, durationMs: Date.now() - started });
          return;
        }

        if (pathname === '/__shutdown') {
          if (req.method !== 'POST' || requestOrigin !== `http://127.0.0.1:${port}` ||
              !safeEqual(req.headers['x-brec-token'], token) || !safeEqual(req.headers['x-brec-csrf'], csrf)) {
            sendJson(req, res, 403, { error: 'shutdown rejected' }); return;
          }
          await readRequestBody(req, 4096);
          sendJson(req, res, 200, { ok: true });
          setImmediate(() => {
            if (typeof config.onHttpShutdown === 'function') {
              try { config.onHttpShutdown(); }
              catch { closeGateway('http-shutdown').catch(() => {}); }
            } else {
              closeGateway('http-shutdown').catch(() => {});
            }
          });
          return;
        }

        const nonce = randomSecret(18);
        await serveStatic(req, res, pathname, nonce);
      } catch (error) {
        const status = error?.statusCode || (requestUrl ? 404 : 400);
        if (!res.headersSent) sendJson(req, res, status, { error: status === 413 ? 'request body too large' : 'request rejected' });
        else res.destroy();
        logger.log('request-error', { method: req.method, path: pathname || null, status, code: error?.code || 'REQUEST_ERROR' });
      }
    });

    server.on('upgrade', async (req, socket, head) => {
      const started = Date.now();
      try {
        if (closing) { socket.destroy(); return; }
        const rate = limiter.consume(`ws:${req.socket.remoteAddress || 'unknown'}`);
        if (!rate.allowed || activeWebSockets >= config.maxWebSockets) {
          socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
          logger.log('ws-rejected', { reason: 'limit' });
          return;
        }
        const protocol = selectWebSocketProtocol(req);
        if (req.headers.host !== `127.0.0.1:${port}` || req.headers.origin !== `http://127.0.0.1:${port}` ||
            !safeEqual(parseCookies(req.headers.cookie).get('brec_ws'), token) || !protocol ||
            new URL(req.url, 'http://local').pathname.replace(/\/$/, '') !== '/graphql') {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
          logger.log('ws-rejected', { reason: 'auth-origin-protocol-path' });
          return;
        }
        activeWebSockets += 1;
        upgradeSockets.add(socket);
        socket.once('close', () => {
          activeWebSockets = Math.max(0, activeWebSockets - 1);
          upgradeSockets.delete(socket);
        });
        await proxyWebSocket({ req, clientSocket: socket, head, backend, origin: `http://127.0.0.1:${port}`, logger, protocol });
      } catch (error) {
        socket.destroy();
        logger.log('ws-error', { code: error?.code || 'WS_ERROR', durationMs: Date.now() - started });
      }
    });
    server.maxConnections = 64;
    server.headersTimeout = 10_000;
    server.requestTimeout = 60_000;
    server.on('clientError', (error, socket) => {
      if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      logger.log('client-error', { code: error?.code || 'CLIENT_ERROR' });
    });

    port = await listenWithRetry(server, logger);
    const origin = `http://127.0.0.1:${port}`;
    serveStatic = await createStaticHandler({ staticRoot: config.staticRoot, origin, backendPort: backend.port });

    const controlCreatedAt = new Date().toISOString();
    const control = await writeControlAtomic(runtimeDir, {
      version: 1,
      origin,
      gatewayPid: process.pid,
      backendPid: backend.backendPid,
      token,
      csrf,
      bootstrapSecret,
      shutdownSecret,
      createdAt: controlCreatedAt,
    });
    controlWritten = true;
    const session = await writeSessionAtomic(runtimeDir, {
      origin, gatewayPid: process.pid, backendPid: backend.backendPid, shutdownPipe,
    });
    sessionWritten = true;
    logger.log('gateway-ready', { port, gatewayPid: process.pid, backendPid: backend.backendPid, sessionAcl: session.acl.platform, controlAcl: control.acl.platform });

    async function closeGateway(reason) {
      if (closePromise) return closePromise;
      closing = true;
      if (backendRestartTimer) clearTimeout(backendRestartTimer);
      logger.log('gateway-close-start', { reason });
      closePromise = (async () => {
        const wsCloses = [];
        for (const socket of upgradeSockets) {
          if (typeof socket.birecorderClose === 'function') wsCloses.push(socket.birecorderClose());
          else socket.destroy();
        }
        await Promise.race([
          Promise.allSettled(wsCloses),
          new Promise(resolve => setTimeout(resolve, 3000)),
        ]);
        const serverClosed = new Promise(resolve => server.close(() => resolve()));
        for (const sse of sseResponses) { try { sse.end(); } catch { /* ignore */ } }
        sseResponses.clear();
        await Promise.race([serverClosed, new Promise(resolve => setTimeout(resolve, 5000))]);
        if (backend.kind === 'hosted' && reason !== 'backend-host-exit') {
          try {
            const acknowledgement = await sendShutdownOverPipe(shutdownPipe, shutdownSecret, 5000);
            logger.log('shutdown-pipe-ack', { acknowledgement });
            if (backend.host.exitCode === null && backend.host.signalCode === null) {
              await Promise.race([
                once(backend.host, 'exit'),
                new Promise(resolve => setTimeout(resolve, config.gracefulTimeoutMs)),
              ]);
            }
          } catch (error) {
            logger.log('shutdown-pipe-error', { code: error?.code || 'PIPE_ERROR' });
          }
          await backend.stop();
        }
        logger.log('gateway-close-complete', { reason });
        await cleanup();
      })();
      return closePromise;
    }

    attachBackendMonitor(backend);
    if (backend.kind === 'hosted' && (backend.host.exitCode !== null || backend.host.signalCode !== null)) {
      scheduleBackendRestart();
    }

    return {
      origin, port, token, csrf, bootstrapSecret, shutdownPipe, shutdownSecret,
      gatewayPid: process.pid,
      get backendPid() { return backend.backendPid; },
      get backendPort() { return backend.port; },
      sessionPath: session.path, controlPath: control.path, sessionAcl: session.acl, controlAcl: control.acl, credentialStore, logger,
      close: reason => closeGateway(reason || 'api-close'),
    };
  } catch (error) {
    closing = true;
    if (server) await new Promise(resolve => server.close(() => resolve())).catch(() => {});
    for (const socket of upgradeSockets) socket.destroy();
    if (backend?.kind === 'hosted') await backend.stop().catch(() => {});
    await cleanup();
    throw error;
  }
}

export function gatewayPaths() {
  return defaults();
}
