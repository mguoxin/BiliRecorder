import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultBackendHost = path.join(projectRoot, 'BackendHost', 'bin', 'Release', 'net10.0', 'BackendHost.exe');
const maxPathCharacters = 32_767;
const defaultMaxInputBytes = 65_536;
const localDrivePath = /^[A-Za-z]:[\\/]/;
const reservedName = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:[ .]|$)/i;
const controlCharacters = /[\u0000-\u001f]/;
const invalidFileNameCharacters = /["<>|]/;
const operations = new Set(['file-open', 'file-recycle', 'file-play', 'file-closed-check']);

export const FILE_OPS_LIMITS = Object.freeze({
  maxPathCharacters,
  maxInputBytes: defaultMaxInputBytes,
  defaultTimeoutMs: 15_000,
  defaultMaxOutputBytes: 16_384,
});

export class FileOpsError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FileOpsError';
    this.code = code;
  }
}

function rejected(message = 'File operation input was rejected.') {
  return new FileOpsError('FILE_OPS_REJECTED', message);
}

function normalizePath(value, field) {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxPathCharacters ||
      controlCharacters.test(value) || !localDrivePath.test(value) ||
      value.startsWith('\\\\') || (value.match(/:/g)?.length ?? 0) !== 1) {
    throw rejected(`${field} must be a local absolute Windows path.`);
  }

  let candidate = value;
  while (candidate.length > 3 && /[\\/]$/.test(candidate)) candidate = candidate.slice(0, -1);
  const segments = candidate.slice(3).split(/[\\/]/).filter(Boolean);
  if (segments.some(segment => segment === '.' || segment === '..' ||
      segment.endsWith('.') || segment.endsWith(' ') ||
      invalidFileNameCharacters.test(segment) || reservedName.test(segment))) {
    throw rejected(`${field} contains an unsafe path component.`);
  }

  const normalized = path.win32.normalize(candidate);
  if (!path.win32.isAbsolute(normalized) || !localDrivePath.test(normalized)) {
    throw rejected(`${field} must be a local absolute Windows path.`);
  }
  return path.win32.parse(normalized).root === normalized
    ? normalized
    : normalized.replace(/[\\/]+$/, '');
}

function validateInput(operation, input) {
  if (!operations.has(operation)) throw rejected('File operation is not supported.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw rejected('File operation input must be an object.');
  }
  const keys = Object.keys(input).sort();
  if (keys.length !== 2 || keys[0] !== 'path' || keys[1] !== 'root') {
    throw rejected('File operation input must contain only path and root.');
  }

  const root = normalizePath(input.root, 'root');
  const target = normalizePath(input.path, 'path');
  const relative = path.win32.relative(root, target);
  const samePath = relative === '';
  if ((!samePath && (!relative || relative === '..' || relative.startsWith(`..${path.win32.sep}`) ||
      relative.startsWith('../') || path.win32.isAbsolute(relative))) ||
      (samePath && operation !== 'file-open')) {
    throw rejected(operation === 'file-open'
      ? 'File operation path must be inside root.'
      : 'File operation path must be strictly inside root.');
  }
  return { operation, input: { path: target, root } };
}

function validateOptions(options) {
  const timeoutMs = options?.timeoutMs ?? FILE_OPS_LIMITS.defaultTimeoutMs;
  const maxOutputBytes = options?.maxOutputBytes ?? FILE_OPS_LIMITS.defaultMaxOutputBytes;
  const maxInputBytes = options?.maxInputBytes ?? FILE_OPS_LIMITS.maxInputBytes;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new TypeError('timeoutMs must be an integer from 1 to 120000.');
  }
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > 1024 * 1024) {
    throw new TypeError('maxOutputBytes must be an integer from 1 to 1048576.');
  }
  if (!Number.isSafeInteger(maxInputBytes) || maxInputBytes < 2 || maxInputBytes > FILE_OPS_LIMITS.maxInputBytes) {
    throw new TypeError(`maxInputBytes must be an integer from 2 to ${FILE_OPS_LIMITS.maxInputBytes}.`);
  }
  return { timeoutMs, maxOutputBytes, maxInputBytes };
}

function safeFailure(code, message) {
  return new FileOpsError(code, message);
}

function parseResult(operation, text) {
  let value;
  try { value = JSON.parse(text); }
  catch { throw safeFailure('FILE_OPS_INVALID_RESPONSE', 'BackendHost returned invalid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.operation !== operation ||
      !['file', 'directory'].includes(value.targetType)) {
    throw safeFailure('FILE_OPS_INVALID_RESPONSE', 'BackendHost returned an invalid result.');
  }

  if (operation === 'file-open') {
    const expectedOpened = value.targetType === 'directory' ? 'directory' : 'parent-directory';
    if (value.opened !== expectedOpened || value.selected !== (value.targetType === 'file')) {
      throw safeFailure('FILE_OPS_INVALID_RESPONSE', 'BackendHost returned an invalid result.');
    }
    return { operation, targetType: value.targetType, opened: value.opened, selected: value.selected };
  }

  if (operation === 'file-closed-check') {
    if (value.targetType !== 'file' || typeof value.closed !== 'boolean') {
      throw safeFailure('FILE_OPS_INVALID_RESPONSE', 'BackendHost returned an invalid result.');
    }
    return { operation, targetType: 'file', closed: value.closed, reason: value.closed ? 'NO_WRITER' : 'WRITER_OPEN' };
  }

  if (operation === 'file-recycle') {
    if (value.recycled !== true) {
      throw safeFailure('FILE_OPS_INVALID_RESPONSE', 'BackendHost returned an invalid result.');
    }
    return { operation, targetType: value.targetType, recycled: true };
  }

  if (value.played !== true) {
    throw safeFailure('FILE_OPS_INVALID_RESPONSE', 'BackendHost returned an invalid result.');
  }
  return { operation, targetType: value.targetType, played: true };
}

export class BackendHostFileOps {
  constructor(options = {}) {
    const limits = validateOptions(options);
    this.backendHostPath = options.backendHostPath ?? defaultBackendHost;
    if (typeof this.backendHostPath !== 'string' || !path.isAbsolute(this.backendHostPath)) {
      throw new TypeError('backendHostPath must be an absolute path.');
    }
    this.timeoutMs = limits.timeoutMs;
    this.maxOutputBytes = limits.maxOutputBytes;
    this.maxInputBytes = limits.maxInputBytes;
  }

  async open(input) {
    return this.#run('file-open', input);
  }

  async recycle(input) {
    return this.#run('file-recycle', input);
  }

  async play(input) {
    return this.#run('file-play', input);
  }

  async checkClosed(input) {
    return this.#run('file-closed-check', input);
  }

  #run(operation, input) {
    const request = validateInput(operation, input);
    const payload = Buffer.from(JSON.stringify(request.input), 'utf8');
    if (payload.length > this.maxInputBytes) {
      throw rejected('File operation input is too large.');
    }

    return new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn(this.backendHostPath, [operation], {
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch {
        reject(safeFailure('FILE_OPS_SPAWN_FAILED', 'BackendHost could not be started.'));
        return;
      }

      let settled = false;
      let outputBytes = 0;
      const stdout = [];
      const finishError = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { child.kill(); } catch { /* Process may already have exited. */ }
        reject(error);
      };
      const timer = setTimeout(() => {
        finishError(safeFailure('FILE_OPS_TIMEOUT', 'File operation timed out.'));
      }, this.timeoutMs);

      child.stdout.on('data', (chunk) => {
        if (settled) return;
        outputBytes += chunk.length;
        if (outputBytes > this.maxOutputBytes) {
          finishError(safeFailure('FILE_OPS_OUTPUT_LIMIT', 'BackendHost output exceeded the limit.'));
          return;
        }
        stdout.push(chunk);
      });
      child.stderr.on('data', (chunk) => {
        if (settled) return;
        outputBytes += chunk.length;
        if (outputBytes > this.maxOutputBytes) {
          finishError(safeFailure('FILE_OPS_OUTPUT_LIMIT', 'BackendHost output exceeded the limit.'));
        }
        // stderr is deliberately discarded: native errors can contain paths.
      });
      child.on('error', () => {
        finishError(safeFailure('FILE_OPS_SPAWN_FAILED', 'BackendHost could not be started.'));
      });
      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code === 2) {
          reject(rejected('BackendHost rejected the file operation.'));
          return;
        }
        if (code === 4) {
          reject(safeFailure('FILE_OPS_CANCELLED', 'File operation was cancelled.'));
          return;
        }
        if (code !== 0) {
          reject(safeFailure('FILE_OPS_FAILED', 'BackendHost file operation failed.'));
          return;
        }
        try {
          resolve(parseResult(operation, Buffer.concat(stdout).toString('utf8')));
        } catch (error) {
          reject(error);
        }
      });
      child.stdin.on('error', () => {
        // Let close report the stable exit-code mapping instead of exposing EPIPE details.
      });
      child.stdin.end(payload);
    });
  }
}

export function createFileOps(options) {
  return new BackendHostFileOps(options);
}

export async function openFile(input, options) {
  return new BackendHostFileOps(options).open(input);
}

export async function recycleFile(input, options) {
  return new BackendHostFileOps(options).recycle(input);
}

export async function playFile(input, options) {
  return new BackendHostFileOps(options).play(input);
}
