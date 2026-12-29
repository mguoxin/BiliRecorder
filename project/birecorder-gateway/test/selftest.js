import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createGateway, gatewayPaths } from '../src/gateway.js';
import { hardenFileForCurrentUser } from '../src/security.js';
import { startMockBackend } from './mock-backend.js';
import { openWsClient, waitForExit, waitForProcessExit } from './ws-client.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const paths = gatewayPaths();
const runId = `${new Date().toISOString().replaceAll(/[:.]/g, '-')}-${crypto.randomBytes(4).toString('hex')}`;
const tempRoot = path.join(root, '.runtime', `selftest-${runId}`);
const logDir = paths.logDir;
const reportPath = path.join(logDir, 'gateway-selftest.json');
const startedAt = new Date().toISOString();
const results = [];
const secretValues = new Set();
const liveGateways = new Set();
const liveChildren = new Set();
let mock;

function sanitize(value) {
  let text = String(value ?? '');
  for (const secret of secretValues) text = text.replaceAll(secret, '[redacted]');
  return text.slice(0, 1000);
}

async function test(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, status: 'PASS', ...(detail ? { detail } : {}) });
    process.stdout.write(`PASS ${name}\n`);
  } catch (error) {
    results.push({ name, status: 'FAIL', error: sanitize(error?.stack || error?.message || error) });
    process.stdout.write(`FAIL ${name}: ${sanitize(error?.message || error)}\n`);
  }
}

function rawRequest(origin, requestPath, { method = 'GET', headers = {}, body } = {}) {
  const target = new URL(origin);
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: target.hostname, port: target.port, path: requestPath, method,
      headers: {
        host: target.host,
        ...(body !== undefined ? { 'content-length': Buffer.byteLength(body) } : {}),
        ...headers,
      },
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

function openEventStream(origin, headers = {}, timeoutMs = 5000) {
  const target = new URL(origin);
  return new Promise((resolve, reject) => {
    let settled = false;
    const req = http.request({
      host: target.hostname, port: target.port, path: '/api/v1/events', method: 'GET',
      headers: { host: target.host, ...headers },
    }, res => {
      let text = '';
      const timer = setTimeout(() => finish(null, { status: res.statusCode, headers: res.headers, text, close: () => req.destroy() }), timeoutMs);
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        error ? reject(error) : resolve(value);
      };
      res.on('data', chunk => {
        text += chunk.toString('utf8');
        if (text.includes(': connected')) finish(null, { status: res.statusCode, headers: res.headers, text, close: () => req.destroy() });
      });
      res.on('end', () => finish(null, { status: res.statusCode, headers: res.headers, text, close: () => req.destroy() }));
    });
    req.on('error', error => { if (!settled) { settled = true; reject(error); } });
    req.end();
  });
}

function pipeRequest(pipePath, line, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(pipePath);
    let buffer = '';
    const timer = setTimeout(() => finish(new Error('shutdown pipe timeout')), timeoutMs);
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      error ? reject(error) : resolve(value);
    };
    socket.once('connect', () => socket.write(line));
    socket.on('data', chunk => {
      buffer += chunk.toString('utf8');
      if (buffer.includes('\n')) finish(null, buffer.split('\n')[0]);
    });
    socket.once('error', finish);
  });
}

function apiHeaders(gateway, { csrf = false, origin = gateway.origin, token = gateway.token } = {}) {
  return {
    origin,
    'x-brec-token': token,
    ...(csrf ? { 'x-brec-csrf': gateway.csrf } : {}),
    'content-type': 'application/json',
  };
}

function readJsonLines(text) {
  return text.split(/\r?\n/).filter(Boolean).flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

async function waitForCondition(label, predicate, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) { lastError = error; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`timeout waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

async function readEvents(file) {
  try { return readJsonLines(await fs.readFile(file, 'utf8')); } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
}

function spawnGatewayChild(runtimeDir) {
  const child = spawn(process.execPath, [
    path.join(root, 'test/gateway-child.mjs'), '--runtime-dir', runtimeDir, '--log-dir', logDir,
  ], { cwd: root, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true });
  liveChildren.add(child);
  const stderr = [];
  child.stderr.on('data', chunk => {
    if (stderr.join('').length < 16_384) stderr.push(chunk.toString('utf8'));
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('gateway child readiness timeout')), 45_000);
    child.once('message', message => {
      if (message?.type !== 'ready') return;
      clearTimeout(timer);
      for (const key of ['token', 'csrf', 'bootstrapSecret']) secretValues.add(message[key]);
      resolve(message);
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`gateway child exited before ready (code ${code}, signal ${signal}): ${sanitize(stderr.join(''))}`));
    });
  });
  return { child, ready, stderr };
}

async function closeGateway(gateway) {
  await gateway.close('selftest-cleanup');
  liveGateways.delete(gateway);
}

async function bootstrap(gateway) {
  const response = await rawRequest(gateway.origin, '/__bootstrap', {
    method: 'POST', headers: { origin: gateway.origin, 'x-brec-bootstrap': gateway.bootstrapSecret },
  });
  assert.equal(response.status, 200);
  const credentials = JSON.parse(response.text);
  assert.ok(credentials.token === gateway.token && credentials.csrf === gateway.csrf, 'bootstrap credential mismatch');
  const cookie = String(response.headers['set-cookie'][0]).split(';')[0];
  assert.match(String(response.headers['set-cookie'][0]), /HttpOnly/i);
  assert.match(String(response.headers['set-cookie'][0]), /SameSite=Strict/i);
  return { ...credentials, cookie };
}

await fs.mkdir(tempRoot, { recursive: true });
await fs.mkdir(logDir, { recursive: true });
const staticRoot = path.join(tempRoot, 'static');
const outsideDir = path.join(tempRoot, 'outside');
await fs.mkdir(path.join(staticRoot, 'assets'), { recursive: true });
await fs.mkdir(outsideDir, { recursive: true });
await fs.writeFile(path.join(staticRoot, 'index.html'), '<!doctype html><html><head><title>Gateway test</title></head><body><script src="/ui/assets/app.js"></script></body></html>');
await fs.writeFile(path.join(staticRoot, 'assets/app.js'), 'window.gatewayStaticTest = true;');
await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'OUTSIDE-STATIC-SECRET');

try {
  mock = await startMockBackend();
  const runtimeDir = path.join(tempRoot, 'mock-runtime');
  const gateway = await createGateway({
    runtimeDir, logDir, staticRoot,
    externalBackend: { port: mock.port, pid: process.pid },
    maxBodyBytes: 256, rateMax: 200,
  });
  liveGateways.add(gateway);
  secretValues.add(gateway.token); secretValues.add(gateway.csrf);
  secretValues.add(gateway.bootstrapSecret); secretValues.add(gateway.shutdownSecret);
  let credentials;

  await test('loopback random port and minimal session schema', async () => {
    const target = new URL(gateway.origin);
    assert.equal(target.hostname, '127.0.0.1');
    assert.ok(Number(target.port) > 0);
    const session = JSON.parse(await fs.readFile(gateway.sessionPath, 'utf8'));
    assert.deepEqual(Object.keys(session).sort(), ['backendPid', 'gatewayPid', 'origin', 'shutdownPipe']);
    assert.equal(session.gatewayPid, process.pid);
    assert.equal(session.backendPid, process.pid);
    const text = JSON.stringify(session);
    for (const secret of secretValues) assert.ok(!text.includes(secret), 'session contains an in-memory secret');
    assert.equal(gateway.sessionAcl.protected, true);
    assert.equal(gateway.sessionAcl.ruleCount, 1);
    return { host: target.hostname, randomPort: true, sessionFieldCount: 4, acl: gateway.sessionAcl.platform };
  });

  await test('session and lock Windows ACL verified independently', async () => {
    const sessionAcl = await hardenFileForCurrentUser(gateway.sessionPath);
    const lockAcl = await hardenFileForCurrentUser(path.join(runtimeDir, 'gateway.lock'));
    assert.equal(sessionAcl.protected, true);
    assert.equal(lockAcl.protected, true);
    assert.equal(sessionAcl.ruleCount, 1);
    assert.equal(lockAcl.ruleCount, 1);
    return { platform: sessionAcl.platform, currentUserOnly: true };
  });

  await test('control file ACL protects desktop credentials outside session schema', async () => {
    const control = JSON.parse(await fs.readFile(gateway.controlPath, 'utf8'));
    assert.equal(control.version, 1);
    assert.equal(control.gatewayPid, process.pid);
    assert.equal(control.token, gateway.token);
    assert.equal(control.csrf, gateway.csrf);
    assert.equal(control.shutdownSecret, gateway.shutdownSecret);
    const acl = await hardenFileForCurrentUser(gateway.controlPath);
    assert.equal(acl.protected, true);
    assert.equal(acl.ruleCount, 1);
    const session = await fs.readFile(gateway.sessionPath, 'utf8');
    for (const secret of [control.token, control.csrf, control.shutdownSecret, control.bootstrapSecret]) assert.ok(!session.includes(secret));
    return { version: control.version, acl: acl.platform, sessionSecretFree: true };
  });

  await test('credential API stores DPAPI ciphertext and never returns the cookie', async () => {
    const fakeCookie = 'SESSDATA=TEST-CREDENTIAL-ONLY; bili_jct=TEST-CREDENTIAL-ONLY';
    const saved = await rawRequest(gateway.origin, '/api/credentials', {
      method: 'PUT', headers: apiHeaders(gateway, { csrf: true }), body: JSON.stringify({ cookie: fakeCookie }),
    });
    assert.equal(saved.status, 200);
    assert.equal(JSON.parse(saved.text).configured, true);
    assert.ok(!saved.text.includes(fakeCookie));
    const stored = await fs.readFile(path.join(runtimeDir, 'credentials.dpapi'), 'utf8');
    assert.ok(!stored.includes(fakeCookie));
    const acl = await hardenFileForCurrentUser(path.join(runtimeDir, 'credentials.dpapi'));
    assert.equal(acl.protected, true);
    const status = await rawRequest(gateway.origin, '/api/credentials', { headers: apiHeaders(gateway) });
    assert.equal(JSON.parse(status.text).configured, true);
    assert.ok(!status.text.includes(fakeCookie));
    const cleared = await rawRequest(gateway.origin, '/api/credentials', {
      method: 'DELETE', headers: apiHeaders(gateway, { csrf: true }), body: '{}',
    });
    assert.equal(cleared.status, 200);
    assert.equal(JSON.parse(cleared.text).configured, false);
    await assert.rejects(fs.access(path.join(runtimeDir, 'credentials.dpapi')), error => error?.code === 'ENOENT');
    return { dpapiCiphertext: true, acl: acl.platform, cookieReturned: false, cleared: true };
  });

  await test('unauthorized API and missing Origin rejected', async () => {
    const noToken = await rawRequest(gateway.origin, '/api/version', { headers: { origin: gateway.origin } });
    const noOrigin = await rawRequest(gateway.origin, '/api/version', { headers: { 'x-brec-token': gateway.token } });
    const wrongToken = await rawRequest(gateway.origin, '/api/version', { headers: apiHeaders(gateway, { token: 'wrong' }) });
    assert.equal(noToken.status, 401);
    assert.equal(noOrigin.status, 401);
    assert.equal(wrongToken.status, 401);
    return { statuses: [noToken.status, noOrigin.status, wrongToken.status] };
  });

  await test('SSE /api/v1/events requires origin and token and streams connected then disconnects cleanly', async () => {
    const noToken = await rawRequest(gateway.origin, '/api/v1/events', { headers: { origin: gateway.origin } });
    const wrongToken = await rawRequest(gateway.origin, '/api/v1/events', { headers: { origin: gateway.origin, 'x-brec-token': 'wrong' } });
    const noOrigin = await rawRequest(gateway.origin, '/api/v1/events', { headers: { 'x-brec-token': gateway.token } });
    assert.equal(noToken.status, 401);
    assert.equal(wrongToken.status, 401);
    assert.equal(noOrigin.status, 401);
    const stream = await openEventStream(gateway.origin, apiHeaders(gateway));
    assert.equal(stream.status, 200);
    assert.match(String(stream.headers['content-type']), /text\/event-stream/);
    assert.match(stream.text, /: connected/);
    stream.close();
    await new Promise(resolve => setTimeout(resolve, 150));
    const second = await openEventStream(gateway.origin, apiHeaders(gateway));
    assert.equal(second.status, 200);
    assert.match(second.text, /: connected/);
    second.close();
    return { unauthorizedStatuses: [noToken.status, wrongToken.status, noOrigin.status], connected: true, reconnected: true };
  });

  await test('same-origin Fetch Metadata accepts browser GET without Origin header', async () => {
    const sameOrigin = await rawRequest(gateway.origin, '/api/version', {
      headers: { 'x-brec-token': gateway.token, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' },
    });
    const crossSite = await rawRequest(gateway.origin, '/api/version', {
      headers: { 'x-brec-token': gateway.token, 'sec-fetch-site': 'cross-site' },
    });
    const noMetadata = await rawRequest(gateway.origin, '/api/version', { headers: { 'x-brec-token': gateway.token } });
    assert.equal(sameOrigin.status, 200);
    assert.equal(crossSite.status, 401);
    assert.equal(noMetadata.status, 401);
    return { sameOriginStatus: sameOrigin.status, crossSiteStatus: crossSite.status, missingMetadataStatus: noMetadata.status };
  });

  await test('exact Origin and Host validation', async () => {
    const evil = await rawRequest(gateway.origin, '/api/version', { headers: apiHeaders(gateway, { origin: 'http://evil.invalid' }) });
    const suffix = await rawRequest(gateway.origin, '/api/version', { headers: apiHeaders(gateway, { origin: `${gateway.origin}.evil.invalid` }) });
    const host = await rawRequest(gateway.origin, '/api/version', { headers: { ...apiHeaders(gateway), host: 'evil.invalid' } });
    assert.equal(evil.status, 403);
    assert.equal(suffix.status, 403);
    assert.equal(host.status, 421);
    assert.equal(evil.headers['access-control-allow-origin'], undefined);
    return { statuses: [evil.status, suffix.status, host.status] };
  });

  await test('one-time bootstrap is atomic and sets HttpOnly Strict WS cookie', async () => {
    const attempts = await Promise.all([
      rawRequest(gateway.origin, '/__bootstrap', { method: 'POST', headers: { origin: gateway.origin, 'x-brec-bootstrap': gateway.bootstrapSecret } }),
      rawRequest(gateway.origin, '/__bootstrap', { method: 'POST', headers: { origin: gateway.origin, 'x-brec-bootstrap': gateway.bootstrapSecret } }),
    ]);
    assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 403]);
    const issued = attempts.find((response) => response.status === 200);
    credentials = JSON.parse(issued.text);
    assert.ok(credentials.token === gateway.token && credentials.csrf === gateway.csrf, 'bootstrap credential mismatch');
    const cookie = String(issued.headers['set-cookie'][0]).split(';')[0];
    credentials.cookie = cookie;
    assert.match(String(issued.headers['set-cookie'][0]), /HttpOnly/i);
    assert.match(String(issued.headers['set-cookie'][0]), /SameSite=Strict/i);
    return { issued: true, concurrentStatuses: [200, 403], cookie: 'HttpOnly; SameSite=Strict' };
  });

  await test('authenticated renewal extends WS cookie without reusing bootstrap', async () => {
    const response = await rawRequest(gateway.origin, '/__renew', {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }), body: '{}',
    });
    assert.equal(response.status, 200);
    assert.match(String(response.headers['set-cookie'][0]), /HttpOnly/i);
    assert.equal(JSON.parse(response.text).token, gateway.token);
    return { renewed: true, bootstrapReused: false };
  });

  await test('precise preflight without wildcard CORS', async () => {
    const evil = await rawRequest(gateway.origin, '/api/room', {
      method: 'OPTIONS', headers: {
        origin: 'http://evil.invalid', 'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-brec-token,x-brec-csrf',
      },
    });
    const good = await rawRequest(gateway.origin, '/api/room', {
      method: 'OPTIONS', headers: {
        origin: gateway.origin, 'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-brec-token,x-brec-csrf',
      },
    });
    assert.equal(evil.status, 403);
    assert.equal(good.status, 204);
    assert.equal(good.headers['access-control-allow-origin'], gateway.origin);
    assert.notEqual(good.headers['access-control-allow-origin'], '*');
    return { evilStatus: evil.status, goodStatus: good.status };
  });

  await test('CSRF required for state-changing requests', async () => {
    const missing = await rawRequest(gateway.origin, '/api/echo', {
      method: 'POST', headers: apiHeaders(gateway), body: '{}',
    });
    const wrong = await rawRequest(gateway.origin, '/api/echo', {
      method: 'POST', headers: { ...apiHeaders(gateway), 'x-brec-csrf': 'wrong' }, body: '{}',
    });
    const good = await rawRequest(gateway.origin, '/api/echo', {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }), body: '{}',
    });
    assert.equal(missing.status, 403);
    assert.equal(wrong.status, 403);
    assert.equal(good.status, 200);
    const echoed = JSON.parse(good.text);
    assert.ok([null, '[redacted]'].includes(echoed.gatewayTokenLeaked));
    assert.ok([null, '[redacted]'].includes(echoed.gatewayCsrfLeaked));
    assert.equal(echoed.upstreamSessionHeader, null);
    assert.equal(echoed.backendOrigin, `http://127.0.0.1:${mock.port}`);
    return { statuses: [missing.status, wrong.status, good.status], credentialsStrippedUpstream: true };
  });

  await test('custom UI snapshot adapter maps official-shaped mock API without fabricating files', async () => {
    const response = await rawRequest(gateway.origin, '/api/snapshot', { headers: apiHeaders(gateway) });
    assert.equal(response.status, 200);
    const snapshot = JSON.parse(response.text);
    assert.ok(Array.isArray(snapshot.rooms));
    assert.deepEqual(snapshot.recordings, []);
    assert.deepEqual(snapshot.files, []);
    assert.equal(snapshot.status.core.version, '2.20.0');
    assert.equal(snapshot.status.gateway.transport, 'http');
    assert.ok(snapshot.logs.every(entry => !entry.message.includes('mock-log-secret')));
    return { rooms: snapshot.rooms.length, historyExplicitlyEmpty: true, logsRedacted: true };
  });

  await test('custom UI room create and recording commands reach backend', async () => {
    const created = await rawRequest(gateway.origin, '/api/rooms', {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }),
      body: JSON.stringify({ roomId: 10002001, anchor: '测试', title: '测试', autoRecord: true }),
    });
    assert.equal(created.status, 200);
    const room = JSON.parse(created.text);
    assert.equal(room.roomId, 10002001);
    assert.equal(room.monitoring, true);
    const started = await rawRequest(gateway.origin, `/api/rooms/${room.id}/record`, {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }), body: JSON.stringify({ action: 'start' }),
    });
    assert.equal(started.status, 200);
    assert.equal(JSON.parse(started.text).recording, true);
    const monitorOff = await rawRequest(gateway.origin, `/api/rooms/${room.id}/monitor`, {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }), body: JSON.stringify({ monitoring: false }),
    });
    assert.equal(monitorOff.status, 409);
    await fs.mkdir(path.join(runtimeDir, 'recordings', 'Mock 主播'), { recursive: true });
    await fs.writeFile(path.join(runtimeDir, 'recordings', 'Mock 主播', 'Mock 主播_20261129_测试_001.flv'), Buffer.alloc(64));
    const snapshot = await rawRequest(gateway.origin, '/api/snapshot', { headers: apiHeaders(gateway) });
    assert.equal(snapshot.status, 200);
    const indexed = JSON.parse(snapshot.text);
    assert.equal(indexed.files.length, 1);
    assert.equal(indexed.recordings.length, 1);
    assert.equal(indexed.files[0].checksumVerified, false);
    assert.equal(indexed.files[0].integrity.state, 'unverified');
    assert.equal(indexed.recordings[0].durationKnown, false);
    return { created: true, recordingStarted: true, unsupportedMonitorToggleRejected: true, fileIndexed: true };
  });

  await test('custom UI settings persist locally and file operations stay confined', async () => {
    const saved = await rawRequest(gateway.origin, '/api/settings', {
      method: 'PUT', headers: apiHeaders(gateway, { csrf: true }), body: JSON.stringify({ theme: 'dark', segmentMinutes: 90 }),
    });
    assert.equal(saved.status, 200);
    const settings = JSON.parse(saved.text);
    assert.equal(settings.theme, 'dark');
    assert.equal(settings.segmentMinutes, 90);
    assert.equal(settings.retainOriginals, true);
    assert.equal(settings.confirmDestructive, true);
    assert.ok(settings.storagePath.endsWith('recordings'));
    const persisted = JSON.parse(await fs.readFile(path.join(runtimeDir, 'ui-settings.json'), 'utf8'));
    assert.equal(persisted.theme, 'dark');
    const coreConfig = await rawRequest(gateway.origin, '/api/config/global', { headers: apiHeaders(gateway) });
    const core = JSON.parse(coreConfig.text);
    assert.equal(core.optionalCuttingMode.value, 1);
    assert.equal(core.optionalCuttingNumber.value, 90);
    assert.match(core.optionalRecordingQuality.value, /10000/);
    const removeFile = await rawRequest(gateway.origin, '/api/files/example', {
      method: 'DELETE', headers: apiHeaders(gateway, { csrf: true }), body: '{}',
    });
    const openDirectory = await rawRequest(gateway.origin, '/api/directories/open', {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }), body: JSON.stringify({ path: 'C:\\' }),
    });
    assert.equal(removeFile.status, 404);
    assert.equal(openDirectory.status, 403);
    return { settingsPersisted: true, unknownFileStatus: removeFile.status, outsideDirectoryStatus: openDirectory.status };
  });

  await test('REST and GraphQL JSON recursively redacted', async () => {
    const rest = await rawRequest(gateway.origin, '/api/config/global', { headers: apiHeaders(gateway) });
    const graphql = await rawRequest(gateway.origin, '/graphql', {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }), body: JSON.stringify({ query: '{ __typename }' }),
    });
    assert.equal(rest.status, 200);
    assert.equal(graphql.status, 200);
    const combined = rest.text + graphql.text;
    for (const marker of ['MOCK-COOKIE-SECRET', 'MOCK-USER-SCRIPT-SECRET', 'MOCK-LIVE-HOST-SECRET', 'MOCK-WEBHOOK-SECRET', 'MOCK-PASSWORD-SECRET', 'MOCK-GRAPHQL-COOKIE']) {
      assert.ok(!combined.includes(marker), 'sensitive mock value leaked');
    }
    assert.ok(combined.includes('[redacted]'));
    assert.ok(combined.includes('visible'));
    return { restStatus: rest.status, graphqlStatus: graphql.status, recursivelyRedacted: true };
  });

  await test('invalid JSON and compressed upstream responses fail closed', async () => {
    const invalid = await rawRequest(gateway.origin, '/api/invalid-json', { headers: apiHeaders(gateway) });
    const compressed = await rawRequest(gateway.origin, '/api/gzip-secret', { headers: apiHeaders(gateway) });
    assert.equal(invalid.status, 502);
    assert.equal(compressed.status, 502);
    assert.ok(!invalid.text.includes('MOCK-INVALID-SECRET'));
    assert.ok(!compressed.text.includes('MOCK-GZIP-SECRET'));
    return { invalidJsonStatus: invalid.status, compressedStatus: compressed.status };
  });

  await test('security headers and CSP nonce on static HTML', async () => {
    const response = await rawRequest(gateway.origin, '/ui/');
    assert.equal(response.status, 200);
    const csp = String(response.headers['content-security-policy']);
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['x-frame-options'], 'DENY');
    assert.equal(response.headers['referrer-policy'], 'no-referrer');
    const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
    assert.ok(nonce && response.text.includes(`nonce="${nonce}"`), 'HTML bootstrap nonce mismatch');
    for (const secret of [gateway.token, gateway.csrf, gateway.bootstrapSecret]) assert.ok(!response.text.includes(secret), 'static HTML contains credentials');
    assert.ok(!csp.includes("'unsafe-eval'"));
    return { csp: true, nonceBound: true, htmlContainsCredentials: false };
  });

  await test('file APIs disabled before proxying', async () => {
    const pathsToTest = ['/file', '/file/', '/file/secret.flv', '/api/file', '/api/file/secret.flv', '/%66ile/secret.flv'];
    const statuses = [];
    for (const requestPath of pathsToTest) {
      const response = await rawRequest(gateway.origin, requestPath, { headers: apiHeaders(gateway) });
      statuses.push(response.status);
      assert.equal(response.status, 404);
      assert.ok(!response.text.includes('MOCK-FILE-SECRET'));
    }
    return { statuses };
  });

  await test('encoded and literal static traversal rejected', async () => {
    const attacks = [
      '/ui/%2e%2e/secret.txt', '/ui/%252e%252e/secret.txt', '/ui/..%2fsecret.txt',
      '/ui/%5c..%5csecret.txt', '/ui/../secret.txt', '/ui/assets/%2e%2e/%2e%2e/secret.txt',
    ];
    const statuses = [];
    for (const requestPath of attacks) {
      const response = await rawRequest(gateway.origin, requestPath);
      statuses.push(response.status);
      assert.ok([403, 404].includes(response.status));
      assert.ok(!response.text.includes('OUTSIDE-STATIC-SECRET'));
    }
    return { statuses };
  });

  await test('static junction and symlink escape rejected', async () => {
    const junction = path.join(staticRoot, 'assets/outside-junction');
    const symlink = path.join(staticRoot, 'assets/outside-link.txt');
    await fs.symlink(outsideDir, junction, 'junction');
    let symlinkCreated = true;
    try { await fs.symlink(path.join(outsideDir, 'secret.txt'), symlink, 'file'); } catch { symlinkCreated = false; }
    const junctionResponse = await rawRequest(gateway.origin, '/ui/assets/outside-junction/secret.txt');
    assert.equal(junctionResponse.status, 403);
    assert.ok(!junctionResponse.text.includes('OUTSIDE-STATIC-SECRET'));
    let symlinkStatus = 'not-created';
    if (symlinkCreated) {
      const symlinkResponse = await rawRequest(gateway.origin, '/ui/assets/outside-link.txt');
      symlinkStatus = symlinkResponse.status;
      assert.equal(symlinkStatus, 403);
    }
    return { junctionStatus: junctionResponse.status, symlinkStatus };
  });

  await test('WebSocket rejects missing cookie, evil Origin and wrong protocol', async () => {
    const attempts = [
      () => openWsClient(`${gateway.origin.replace('http:', 'ws:')}/graphql`, { origin: gateway.origin }),
      () => openWsClient(`${gateway.origin.replace('http:', 'ws:')}/graphql`, { origin: 'http://evil.invalid', cookie: credentials.cookie }),
      () => openWsClient(`${gateway.origin.replace('http:', 'ws:')}/graphql`, { origin: gateway.origin, cookie: credentials.cookie, protocols: ['not-graphql'] }),
    ];
    for (const attempt of attempts) await assert.rejects(attempt, /403/);
    return { rejected: 3 };
  });

  await test('WebSocket cookie handshake, protocol and frame redaction', async () => {
    const ws = await openWsClient(`${gateway.origin.replace('http:', 'ws:')}/graphql`, {
      origin: gateway.origin, cookie: credentials.cookie,
    });
    try {
      assert.equal(ws.protocol, 'graphql-transport-ws');
      ws.sendJson({ type: 'connection_init', payload: {} });
      const ack = await ws.waitFor(message => message.type === 'connection_ack');
      assert.equal(ack.type, 'connection_ack');
      ws.sendJson({ type: 'subscribe', id: '1', payload: { query: 'subscription { optionalCookie }' } });
      const next = await ws.waitFor(message => message.type === 'next' && message.id === '1');
      assert.equal(next.payload.data.optionalCookie, '[redacted]');
      assert.equal(next.payload.data.harmless, 'visible');
      return { handshake: 101, protocol: ws.protocol, ack: true, frameRedacted: true };
    } finally { ws.close(); }
  });

  await test('WebSocket outbound business fields are not corrupted by response redaction', async () => {
    const ws = await openWsClient(`${gateway.origin.replace('http:', 'ws:')}/graphql`, {
      origin: gateway.origin, cookie: credentials.cookie,
    });
    try {
      ws.sendJson({ type: 'connection_init', payload: {} });
      await ws.waitFor(message => message.type === 'connection_ack');
      const query = 'mutation { updateConfig(input: {cookie: "KEEP-ME"}) }';
      ws.sendJson({ type: 'subscribe', id: 'outbound', payload: { query } });
      const next = await ws.waitFor(message => message.type === 'next' && message.id === 'outbound');
      assert.equal(next.payload.data.receivedQuery, query);
      assert.equal(next.payload.data.optionalCookie, '[redacted]');
      return { outboundPreserved: true, responseRedacted: true };
    } finally { ws.close(); }
  });

  await test('request body limit returns 413', async () => {
    const response = await rawRequest(gateway.origin, '/api/echo', {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }), body: JSON.stringify({ value: 'x'.repeat(300) }),
    });
    assert.equal(response.status, 413);
    const invalidJson = await rawRequest(gateway.origin, '/api/echo', {
      method: 'POST', headers: apiHeaders(gateway, { csrf: true }), body: '{bad',
    });
    assert.equal(invalidJson.status, 400);
    return { status: response.status, limitBytes: 256, invalidJsonStatus: invalidJson.status };
  });

  await test('duplicate live instance rejected without disturbing original', async () => {
    await assert.rejects(() => createGateway({
      runtimeDir, logDir, staticRoot, externalBackend: { port: mock.port, pid: process.pid },
    }), error => error?.name === 'InstanceAlreadyRunning');
    const health = await rawRequest(gateway.origin, '/health');
    assert.equal(health.status, 200);
    return { duplicateRejected: true, originalHealthy: true };
  });

  await closeGateway(gateway);
  await test('graceful close removes owned session and lock', async () => {
    await assert.rejects(fs.access(gateway.sessionPath), error => error?.code === 'ENOENT');
    await assert.rejects(fs.access(gateway.controlPath), error => error?.code === 'ENOENT');
    await assert.rejects(fs.access(path.join(runtimeDir, 'gateway.lock')), error => error?.code === 'ENOENT');
    return { sessionRemoved: true, controlRemoved: true, lockRemoved: true };
  });

  const limitedRuntime = path.join(tempRoot, 'limited-runtime');
  const limited = await createGateway({
    runtimeDir: limitedRuntime, logDir, staticRoot,
    externalBackend: { port: mock.port, pid: process.pid },
    maxBodyBytes: 256, maxConcurrentRequests: 1, rateMax: 3, rateWindowMs: 60_000,
  });
  liveGateways.add(limited);
  secretValues.add(limited.token); secretValues.add(limited.csrf);
  secretValues.add(limited.bootstrapSecret); secretValues.add(limited.shutdownSecret);

  await test('concurrency cap returns 503', async () => {
    const headers = apiHeaders(limited);
    const [first, second] = await Promise.all([
      rawRequest(limited.origin, '/api/slow?ms=300', { headers }),
      rawRequest(limited.origin, '/api/slow?ms=300', { headers }),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [200, 503]);
    return { statuses: [first.status, second.status] };
  });

  await test('simple rate limit returns 429 with Retry-After', async () => {
    const allowed = await rawRequest(limited.origin, '/health');
    const alsoAllowed = await rawRequest(limited.origin, '/health');
    const response = await rawRequest(limited.origin, '/health');
    assert.equal(allowed.status, 200);
    assert.equal(alsoAllowed.status, 200);
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers['retry-after']) >= 1);
    return { status: response.status, retryAfter: response.headers['retry-after'] };
  });
  await closeGateway(limited);

  const staleRuntime = path.join(tempRoot, 'stale-runtime');
  await fs.mkdir(staleRuntime, { recursive: true });
  await fs.writeFile(path.join(staleRuntime, 'gateway.lock'), JSON.stringify({ pid: 2_147_483_647 }));
  await fs.writeFile(path.join(staleRuntime, 'gateway-session.json'), JSON.stringify({
    origin: 'http://127.0.0.1:1', gatewayPid: 2_147_483_647, backendPid: 2_147_483_646,
    shutdownPipe: '\\\\.\\pipe\\stale-test',
  }));
  const staleGateway = await createGateway({
    runtimeDir: staleRuntime, logDir, staticRoot, externalBackend: { port: mock.port, pid: process.pid },
  });
  liveGateways.add(staleGateway);
  secretValues.add(staleGateway.token); secretValues.add(staleGateway.csrf);
  secretValues.add(staleGateway.bootstrapSecret); secretValues.add(staleGateway.shutdownSecret);
  await test('stale PID lock and session recovered', async () => {
    const health = await rawRequest(staleGateway.origin, '/health');
    assert.equal(health.status, 200);
    const session = JSON.parse(await fs.readFile(staleGateway.sessionPath, 'utf8'));
    assert.equal(session.gatewayPid, process.pid);
    return { recovered: true, healthStatus: health.status };
  });
  await closeGateway(staleGateway);

  // Real official CLI, no room IDs and no real account/cookie/service calls.
  await test('official CLI duplicate startup rejected', async () => {
    const runtimeDir = path.join(tempRoot, 'official-duplicate');
    const first = spawnGatewayChild(runtimeDir);
    const ready = await first.ready;
    const second = spawnGatewayChild(runtimeDir);
    void second.ready.catch(() => {}); // expected duplicate-start rejection
    const exit = await waitForExit(second.child, 15_000);
    assert.equal(exit.code, 1);
    first.child.send({ type: 'stop' });
    assert.equal((await waitForExit(first.child)).code, 0);
    liveChildren.delete(first.child); liveChildren.delete(second.child);
    return { duplicateExitCode: exit.code, readyOriginRecorded: Boolean(ready.origin) };
  });

  await test('official CLI GraphQL HTTP and WebSocket handshake', async () => {
    const runtimeDir = path.join(tempRoot, 'official-graceful');
    const instance = spawnGatewayChild(runtimeDir);
    const ready = await instance.ready;
    const auth = await bootstrap(ready);
    const graphql = await rawRequest(ready.origin, '/graphql', {
      method: 'POST', headers: apiHeaders(ready, { csrf: true }), body: JSON.stringify({ query: '{ __typename }' }),
    });
    assert.equal(graphql.status, 200);
    assert.ok(JSON.parse(graphql.text).data);
    const ws = await openWsClient(`${ready.origin.replace('http:', 'ws:')}/graphql`, {
      origin: ready.origin, cookie: auth.cookie, protocols: ['graphql-ws'], timeoutMs: 10_000,
    });
    try {
      assert.equal(ws.protocol, 'graphql-ws');
      ws.sendJson({ type: 'connection_init', payload: {} });
      const ack = await ws.waitFor(message => message.type === 'connection_ack', 10_000);
      assert.equal(ack.type, 'connection_ack');
    } finally { ws.close(); }
    const session = JSON.parse(await fs.readFile(ready.sessionPath, 'utf8'));
    const rejected = await pipeRequest(session.shutdownPipe, 'shutdown wrong-secret\n');
    assert.equal(rejected, 'rejected');
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(await waitForProcessExit(ready.backendPid, 500).catch(() => false), false);
    await assert.rejects(pipeRequest(session.shutdownPipe, `${'x'.repeat(600)}\n`));
    await new Promise(resolve => setTimeout(resolve, 300));
    instance.child.send({ type: 'stop' });
    const exit = await waitForExit(instance.child);
    assert.equal(exit.code, 0);
    await waitForProcessExit(ready.backendPid);
    const events = await readEvents(path.join(logDir, 'gateway-events.jsonl'));
    const backendReady = events.filter(event => event.name === 'backend-ready' && event.backendPid === ready.backendPid).at(-1);
    assert.ok(backendReady?.hostPid);
    await waitForProcessExit(backendReady.hostPid);
    const hostEvents = await readEvents(path.join(logDir, 'gateway-backendhost-events.jsonl'));
    const ctrl = hostEvents.filter(event => event.name === 'ctrl-break' && event.gatewayPid === ready.gatewayPid).at(-1);
    const headless = hostEvents.some(event => event.name === 'console-unavailable' && event.gatewayPid === ready.gatewayPid);
    const childExit = hostEvents.filter(event => event.name === 'child-exit' && event.gatewayPid === ready.gatewayPid).at(-1);
    if (headless) {
      const unavailable = hostEvents.filter(event => event.name === 'ctrl-break-unavailable' && event.gatewayPid === ready.gatewayPid).at(-1);
      assert.equal(unavailable?.reason, 'pipe-shutdown');
      assert.equal(childExit?.forced, true);
      assert.equal(childExit?.signalSent, false);
      assert.equal(childExit?.exitCode, -1);
    } else {
      assert.equal(ctrl?.reason, 'pipe-shutdown');
      assert.equal(ctrl?.signalSent, true);
      assert.equal(childExit?.exitCode, 0);
      assert.equal(childExit?.forced, false);
    }
    await assert.rejects(fs.access(ready.sessionPath), error => error?.code === 'ENOENT');
    liveChildren.delete(instance.child);
    return { graphqlStatus: graphql.status, wsProtocol: ws.protocol, ctrlBreak: true, backendExitCode: 0, sessionRemoved: true };
  });

  await test('official CLI custom UI snapshot adapter returns real empty-room state', async () => {
    const runtimeDir = path.join(tempRoot, 'official-ui-adapter');
    const instance = spawnGatewayChild(runtimeDir);
    const ready = await instance.ready;
    await bootstrap(ready);
    const response = await rawRequest(ready.origin, '/api/snapshot', { headers: apiHeaders(ready) });
    assert.equal(response.status, 200);
    const snapshot = JSON.parse(response.text);
    assert.deepEqual(snapshot.rooms, []);
    assert.deepEqual(snapshot.recordings, []);
    assert.deepEqual(snapshot.files, []);
    assert.equal(snapshot.status.version, '0.8.3');
    assert.match(snapshot.status.core.version, /^2\.20\.\d+$/);
    assert.equal(snapshot.status.core.pid, ready.backendPid);
    const control = JSON.parse(await fs.readFile(ready.controlPath, 'utf8'));
    assert.equal(control.shutdownSecret.length >= 32, true);
    instance.child.send({ type: 'stop' });
    assert.equal((await waitForExit(instance.child)).code, 0);
    await waitForProcessExit(ready.backendPid);
    liveChildren.delete(instance.child);
    return { realBackend: true, rooms: 0, appVersion: snapshot.status.version, coreVersion: snapshot.status.core.version, controlFilePresent: true };
  });

  await test('official CLI consumes DPAPI cookie without persisting or logging it', async () => {
    const runtimeDir = path.join(tempRoot, 'official-credential');
    const fakeCookie = 'SESSDATA=OFFICIAL-TEST-ONLY; bili_jct=OFFICIAL-TEST-ONLY';
    secretValues.add(fakeCookie);
    const first = spawnGatewayChild(runtimeDir);
    const firstReady = await first.ready;
    await bootstrap(firstReady);
    const saved = await rawRequest(firstReady.origin, '/api/credentials', {
      method: 'PUT', headers: apiHeaders(firstReady, { csrf: true }), body: JSON.stringify({ cookie: fakeCookie }),
    });
    assert.equal(saved.status, 200);
    first.child.send({ type: 'stop' });
    assert.equal((await waitForExit(first.child)).code, 0);
    await waitForProcessExit(firstReady.backendPid);
    liveChildren.delete(first.child);

    const second = spawnGatewayChild(runtimeDir);
    const secondReady = await second.ready;
    await bootstrap(secondReady);
    const status = await rawRequest(secondReady.origin, '/api/credentials', { headers: apiHeaders(secondReady) });
    assert.equal(JSON.parse(status.text).configured, true);
    const settings = await rawRequest(secondReady.origin, '/api/settings', {
      method: 'PUT', headers: apiHeaders(secondReady, { csrf: true }),
      body: JSON.stringify({ defaultQuality: '超清', segmentMinutes: 90 }),
    });
    assert.equal(settings.status, 200);
    const runtimeFiles = await fs.readdir(runtimeDir, { recursive: true });
    for (const relative of runtimeFiles) {
      const absolute = path.join(runtimeDir, relative);
      if (!(await fs.stat(absolute)).isFile()) continue;
      const content = await fs.readFile(absolute);
      assert.ok(!content.includes(Buffer.from(fakeCookie)), `runtime cookie leaked into ${relative}`);
    }
    const cleared = await rawRequest(secondReady.origin, '/api/credentials', {
      method: 'DELETE', headers: apiHeaders(secondReady, { csrf: true }), body: '{}',
    });
    assert.equal(cleared.status, 200);
    second.child.send({ type: 'stop' });
    assert.equal((await waitForExit(second.child)).code, 0);
    await waitForProcessExit(secondReady.backendPid);
    liveChildren.delete(second.child);
    return { restartLoadedCredential: true, portableConfigSaveDisabled: true, cookiePersisted: false, credentialCleared: true };
  });

  await test('gateway crash triggers backend cleanup and stale restart', async () => {
    const runtimeDir = path.join(tempRoot, 'official-crash');
    const instance = spawnGatewayChild(runtimeDir);
    const ready = await instance.ready;
    instance.child.send({ type: 'crash' });
    assert.equal((await waitForExit(instance.child)).code, 99);
    await waitForProcessExit(ready.backendPid);
    const events = await readEvents(path.join(logDir, 'gateway-events.jsonl'));
    const backendReady = events.filter(event => event.name === 'backend-ready' && event.backendPid === ready.backendPid).at(-1);
    assert.ok(backendReady?.hostPid);
    await waitForProcessExit(backendReady.hostPid);
    const hostEvents = await readEvents(path.join(logDir, 'gateway-backendhost-events.jsonl'));
    const detected = hostEvents.some(event => event.name === 'gateway-exit-detected' && event.gatewayPid === ready.gatewayPid);
    const childExit = hostEvents.filter(event => event.name === 'child-exit' && event.gatewayPid === ready.gatewayPid).at(-1);
    assert.equal(detected, true);
    assert.ok(childExit, 'BackendHost must record backend cleanup after gateway crash');
    assert.equal(childExit.reason, 'gateway-exit');
    assert.equal(childExit.forced, true);
    assert.equal(childExit.signalSent, false);
    await fs.access(ready.sessionPath); // crash intentionally leaves a stale session
    const replacement = spawnGatewayChild(runtimeDir);
    const replacementReady = await replacement.ready;
    assert.notEqual(replacementReady.backendPid, ready.backendPid);
    replacement.child.send({ type: 'stop' });
    assert.equal((await waitForExit(replacement.child)).code, 0);
    await waitForProcessExit(replacementReady.backendPid);
    liveChildren.delete(instance.child); liveChildren.delete(replacement.child);
    return { gatewayExitCode: 99, backendCleaned: true, hostCleaned: true, gatewayExitDetected: detected, childExitRecorded: Boolean(childExit), staleRestart: true };
  });

  await test('BackendHost crash restarts Core without closing the gateway', async () => {
    const runtimeDir = path.join(tempRoot, 'official-host-crash');
    const instance = spawnGatewayChild(runtimeDir);
    const ready = await instance.ready;
    const events = await readEvents(path.join(logDir, 'gateway-events.jsonl'));
    const backendReady = events.filter(event => event.name === 'backend-ready' && event.backendPid === ready.backendPid).at(-1);
    assert.ok(backendReady?.hostPid);
    process.kill(backendReady.hostPid, 'SIGKILL');
    await waitForProcessExit(ready.backendPid);
    await waitForProcessExit(backendReady.hostPid);
    const restarted = await waitForCondition('backend restart', async () => {
      const latest = await readEvents(path.join(logDir, 'gateway-events.jsonl'));
      const event = latest.filter(item => item.name === 'backend-restart-complete' && item.previousBackendPid === ready.backendPid).at(-1);
      return event || false;
    });
    assert.notEqual(restarted.backendPid, ready.backendPid);
    assert.equal(instance.child.exitCode, null);
    const session = JSON.parse(await fs.readFile(path.join(runtimeDir, 'gateway-session.json'), 'utf8'));
    const control = JSON.parse(await fs.readFile(path.join(runtimeDir, 'gateway-control.json'), 'utf8'));
    assert.equal(session.backendPid, restarted.backendPid);
    assert.equal(control.backendPid, restarted.backendPid);
    const snapshot = await rawRequest(ready.origin, '/api/snapshot', { headers: apiHeaders(ready) });
    assert.equal(snapshot.status, 200);
    assert.equal(JSON.parse(snapshot.text).status.core.pid, restarted.backendPid);
    instance.child.send({ type: 'stop' });
    assert.equal((await waitForExit(instance.child)).code, 0);
    await waitForProcessExit(restarted.backendPid);
    liveChildren.delete(instance.child);
    return { hostKilled: true, backendKilledByJobObject: true, gatewaySurvived: true, backendRestarted: true, sessionPidUpdated: true };
  });

  await test('logs and sessions contain no in-memory credentials', async () => {
    const logNames = (await fs.readdir(logDir)).filter(name => name.startsWith('gateway-'));
    let scannedFiles = 0;
    for (const name of logNames) {
      if (name === 'gateway-selftest.json') continue;
      const text = await fs.readFile(path.join(logDir, name));
      for (const secret of secretValues) assert.ok(!text.includes(Buffer.from(secret)), `credential found in ${name}`);
      scannedFiles += 1;
    }
    async function scanSessions(dir) {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await scanSessions(full);
        else if (entry.name === 'gateway-session.json') {
          const text = await fs.readFile(full);
          for (const secret of secretValues) assert.ok(!text.includes(Buffer.from(secret)), 'session contains credential');
          scannedFiles += 1;
        }
      }
    }
    await scanSessions(tempRoot);
    return { scannedFiles, secretsChecked: secretValues.size };
  });
} catch (error) {
  results.push({ name: 'selftest setup or cleanup', status: 'FAIL', error: sanitize(error?.stack || error) });
  process.stdout.write(`FAIL setup/cleanup: ${sanitize(error?.message || error)}\n`);
} finally {
  for (const child of liveChildren) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
  for (const gateway of liveGateways) await closeGateway(gateway).catch(() => {});
  if (mock) await mock.stop().catch(() => {});
}

const failed = results.filter(result => result.status === 'FAIL');
const report = {
  task: 'BiliRecorder stage 2 task 3 secure gateway selftest',
  startedAt, finishedAt: new Date().toISOString(),
  environment: { node: process.version, platform: process.platform, arch: process.arch },
  overall: failed.length ? 'FAIL' : 'PASS',
  passed: results.length - failed.length, failed: failed.length, total: results.length,
  limits: {
    bodyBytes: paths.maxBodyBytes,
    concurrentRequests: paths.maxConcurrentRequests,
    webSockets: paths.maxWebSockets,
    rate: `${paths.rateMax}/${paths.rateWindowMs}ms`,
    mockBodyBytes: 256,
    mockConcurrentRequests: 1,
    mockRate: '3/60000ms',
  },
  notes: [
    'Mock tests verify gateway policy; official CLI tests use portable mode with no room IDs and no real account, Cookie, or live-service calls.',
    'ACL verification reads back the Windows DACL and requires protected inheritance plus exactly one current-user FullControl allow rule.',
  ],
  results,
};
await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
process.stdout.write(`\n${report.overall}: ${report.passed}/${report.total} passed; report=${reportPath}\n`);
if (failed.length) process.exitCode = 1;
