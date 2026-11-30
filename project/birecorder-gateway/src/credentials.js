import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomSecret, hardenFileForCurrentUser } from './security.js';

function runCredentialHost(dotnetPath, hostDll, mode, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(dotnetPath, [hostDll, mode], {
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    const stdout = [];
    const stderr = [];
    let size = 0;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('credential host timeout')), 10_000);
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > 131_072) { finish(new Error('credential host output limit exceeded')); return; }
      stdout.push(chunk);
    });
    child.stderr.on('data', chunk => {
      if (stderr.join('').length < 8192) stderr.push(chunk.toString('utf8'));
    });
    child.once('error', finish);
    child.once('exit', (code, signal) => {
      if (code !== 0) finish(new Error(`credential host failed (${code ?? signal})`));
      else finish(null, Buffer.concat(stdout));
    });
    child.stdin.end(input);
  });
}

export class CredentialStore {
  constructor({ runtimeDir, dotnetPath, hostDll }) {
    this.runtimeDir = path.resolve(runtimeDir);
    this.dotnetPath = path.resolve(dotnetPath);
    this.hostDll = path.resolve(hostDll);
    this.filePath = path.join(this.runtimeDir, 'credentials.dpapi');
  }

  validateCookie(cookie) {
    if (typeof cookie !== 'string' || !cookie.trim()) throw Object.assign(new Error('Cookie 不能为空。'), { statusCode: 400 });
    if (Buffer.byteLength(cookie, 'utf8') > 16_384) throw Object.assign(new Error('Cookie 长度超过限制。'), { statusCode: 413 });
    if (/[\u0000-\u001f\u007f]/.test(cookie)) throw Object.assign(new Error('Cookie 包含非法控制字符。'), { statusCode: 400 });
    return cookie.trim();
  }

  async status() {
    try {
      const value = JSON.parse(await fs.readFile(this.filePath, 'utf8'));
      return { configured: value?.version === 1 && typeof value.payload === 'string', updatedAt: value?.updatedAt || '', requiresRestart: true };
    } catch (error) {
      if (error?.code === 'ENOENT') return { configured: false, updatedAt: '', requiresRestart: true };
      throw error;
    }
  }

  async load() {
    try {
      const value = JSON.parse(await fs.readFile(this.filePath, 'utf8'));
      if (value?.version !== 1 || typeof value.payload !== 'string') throw new Error('invalid credential file');
      const protectedBytes = Buffer.from(value.payload, 'base64');
      const plaintext = await runCredentialHost(this.dotnetPath, this.hostDll, 'credential-unprotect', protectedBytes);
      return this.validateCookie(plaintext.toString('utf8'));
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw new Error(`无法解密本机凭据：${error.message}`);
    }
  }

  async save(cookie) {
    const clean = this.validateCookie(cookie);
    const protectedBytes = await runCredentialHost(this.dotnetPath, this.hostDll, 'credential-protect', Buffer.from(clean, 'utf8'));
    await fs.mkdir(this.runtimeDir, { recursive: true });
    const temp = path.join(this.runtimeDir, `credentials.${randomSecret(8)}.tmp`);
    const value = { version: 1, algorithm: 'Windows-DPAPI-CurrentUser', updatedAt: new Date().toISOString(), payload: protectedBytes.toString('base64') };
    await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    await hardenFileForCurrentUser(temp);
    await fs.rename(temp, this.filePath);
    await hardenFileForCurrentUser(this.filePath);
    return this.status();
  }

  async clear() {
    await fs.unlink(this.filePath).catch(error => {
      if (error?.code !== 'ENOENT') throw error;
    });
    return { configured: false, updatedAt: '', requiresRestart: true };
  }
}
