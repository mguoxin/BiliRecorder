import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { hardenFileForCurrentUser, isProcessAlive, randomSecret, removeFileIfOwned } from './security.js';

export class InstanceAlreadyRunning extends Error {
  constructor(pid) {
    super(`gateway instance already running (pid ${pid})`);
    this.name = 'InstanceAlreadyRunning';
    this.pid = pid;
  }
}

export async function acquireInstanceLock(runtimeDir) {
  await fs.mkdir(runtimeDir, { recursive: true });
  const lockPath = path.join(runtimeDir, 'gateway.lock');
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const nonce = randomSecret(12);
    const tempPath = path.join(runtimeDir, `gateway.lock.claim-${nonce}.tmp`);
    const payload = JSON.stringify({ pid: process.pid, nonce, createdAt: new Date().toISOString() }) + '\n';
    let handle;
    try {
      handle = await fs.open(tempPath, 'wx', 0o600);
      await handle.writeFile(payload, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      // A fully-written temp file is atomically claimed with hardlink. No empty
      // lock window exists for a competing process to misclassify as stale.
      try {
        await fs.link(tempPath, lockPath);
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
        let existing = null;
        try { existing = JSON.parse(await fs.readFile(lockPath, 'utf8')); } catch { existing = null; }
        const pid = Number(existing?.pid);
        if (isProcessAlive(pid)) throw new InstanceAlreadyRunning(pid);
        const lockStat = await fs.stat(lockPath).catch(() => null);
        if (!existing && lockStat && Date.now() - lockStat.mtimeMs < 5_000) {
          throw Object.assign(new Error('gateway lock is being initialized'), { code: 'LOCK_BUSY' });
        }
        const stalePath = path.join(runtimeDir, `gateway.lock.stale-${pid || 'invalid'}-${randomSecret(6)}`);
        try {
          await fs.rename(lockPath, stalePath);
          await fs.unlink(stalePath);
        } catch (renameError) {
          if (renameError?.code !== 'ENOENT') throw renameError;
        }
        continue;
      }
      await hardenFileForCurrentUser(lockPath);
      return {
        path: lockPath,
        release: async () => removeFileIfOwned(lockPath, process.pid, nonce),
      };
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.unlink(tempPath).catch(() => {});
    }
  }
  throw new Error('could not acquire gateway instance lock after stale-PID retries');
}

export async function inspectStaleSession(runtimeDir) {
  const sessionPath = path.join(runtimeDir, 'gateway-session.json');
  try {
    const session = JSON.parse(await fs.readFile(sessionPath, 'utf8'));
    if (!Number.isSafeInteger(session.gatewayPid) || !Number.isSafeInteger(session.backendPid)) {
      throw new Error('session file has invalid PID fields');
    }
    if (isProcessAlive(session.gatewayPid)) {
      throw new InstanceAlreadyRunning(session.gatewayPid);
    }
    return { session, stale: true };
  } catch (error) {
    if (error?.code === 'ENOENT') return { stale: false };
    if (error instanceof SyntaxError) return { stale: true, invalid: true };
    throw error;
  }
}

export async function writeSessionAtomic(runtimeDir, session) {
  const keys = Object.keys(session).sort();
  const expected = ['backendPid', 'gatewayPid', 'origin', 'shutdownPipe'].sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) {
    throw new Error('session schema must contain only origin/gatewayPid/backendPid/shutdownPipe');
  }
  await fs.mkdir(runtimeDir, { recursive: true });
  const sessionPath = path.join(runtimeDir, 'gateway-session.json');
  const tempPath = path.join(runtimeDir, `gateway-session.${randomSecret(8)}.tmp`);
  let handle;
  try {
    handle = await fs.open(tempPath, 'wx', 0o600);
    await hardenFileForCurrentUser(tempPath);
    await handle.writeFile(JSON.stringify(session, null, 2) + '\n', 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(tempPath, sessionPath);
    await hardenFileForCurrentUser(sessionPath);
    return { path: sessionPath, acl: await hardenFileForCurrentUser(sessionPath) };
  } finally {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(tempPath).catch(() => {});
  }
}

export async function removeSessionIfOwned(sessionPath, gatewayPid) {
  return removeFileIfOwned(sessionPath, gatewayPid);
}

export async function writeControlAtomic(runtimeDir, control) {
  const keys = Object.keys(control).sort();
  const expected = ['backendPid', 'bootstrapSecret', 'csrf', 'createdAt', 'gatewayPid', 'origin', 'shutdownSecret', 'token', 'version'].sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) {
    throw new Error('control schema must contain only version/origin/PIDs/credentials/createdAt');
  }
  await fs.mkdir(runtimeDir, { recursive: true });
  const controlPath = path.join(runtimeDir, 'gateway-control.json');
  const tempPath = path.join(runtimeDir, `gateway-control.${randomSecret(8)}.tmp`);
  let handle;
  try {
    handle = await fs.open(tempPath, 'wx', 0o600);
    await hardenFileForCurrentUser(tempPath);
    await handle.writeFile(JSON.stringify(control, null, 2) + '\n', 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(tempPath, controlPath);
    await hardenFileForCurrentUser(controlPath);
    return { path: controlPath, acl: await hardenFileForCurrentUser(controlPath) };
  } finally {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(tempPath).catch(() => {});
  }
}

export async function removeControlIfOwned(controlPath, gatewayPid) {
  return removeFileIfOwned(controlPath, gatewayPid);
}

export function createShutdownPipeName(runtimeDir) {
  if (process.platform !== 'win32') return path.join(runtimeDir, 'gateway-shutdown.pipe');
  const scope = crypto.createHash('sha256').update(path.resolve(runtimeDir)).digest('hex').slice(0, 16);
  return `\\\\.\\pipe\\birecorder-gateway-${scope}-${randomSecret(9)}`;
}

export async function sendShutdownOverPipe(pipeName, secret, timeoutMs = 5000) {
  const net = await import('node:net');
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(pipeName);
    let buffer = '';
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('BackendHost shutdown pipe timeout')), timeoutMs);
    socket.setEncoding('utf8');
    socket.once('connect', () => socket.write(`shutdown ${secret}\n`));
    socket.on('data', chunk => {
      buffer += chunk;
      if (buffer.includes('\n')) finish(null, buffer.split('\n')[0]);
    });
    socket.once('error', error => finish(error));
    socket.once('end', () => finish(new Error('BackendHost shutdown pipe closed without acknowledgement')));
  });
}
