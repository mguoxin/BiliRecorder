import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class MediaError extends Error {
  constructor(code, message, exitCode = 1, details = undefined) {
    super(message);
    this.name = 'MediaError';
    this.code = code;
    this.exitCode = exitCode;
    this.details = details;
  }
}

export function newId(prefix) {
  const time = new Date().toISOString().replace(/[:.]/g, '-');
  return `${prefix}-${time}-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
}

export async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

export function inspectFile(filePath) {
  const stat = fs.lstatSync(filePath);
  return {
    path: filePath,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    mode: stat.mode,
    dev: stat.dev,
    ino: stat.ino,
    isFile: stat.isFile(),
    isSymbolicLink: stat.isSymbolicLink(),
  };
}

export function atomicWriteJson(filePath, value) {
  const writingPath = `${filePath}.writing-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  let renamed = false;
  try {
    const fd = fs.openSync(writingPath, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // Windows may briefly deny replacement while another process scans the old manifest.
    // Keep the previous valid JSON until an atomic rename succeeds; never truncate it in place.
    let lastError;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        fs.renameSync(writingPath, filePath);
        renamed = true;
        return;
      } catch (error) {
        lastError = error;
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt === 19) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
    throw lastError;
  } finally {
    if (!renamed) {
      try {
        fs.unlinkSync(writingPath);
      } catch (error) {
        if (error.code !== 'ENOENT') {
          // Preserve the original write/rename failure; the orphaned temp name is
          // diagnosable via its .writing-<pid>-<random> suffix.
        }
      }
    }
  }
}

// Readers of atomically replaced JSON files can transiently observe ENOENT/EPERM/EACCES/EBUSY
// on Windows while rename replaces the destination directory entry. Retry only those
// filesystem-visibility errors; JSON syntax errors and other failures surface immediately.
export function readJsonWithRetry(filePath, { attempts = 12, delayMs = 10 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (error) {
      if (!['ENOENT', 'EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt === attempts - 1) {
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
    }
  }
  throw new Error(`unreachable read retry state for ${filePath}`);
}

function boundedText(current, chunk, limit, state) {
  if (state.truncated) return current;
  const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
  const remaining = limit - Buffer.byteLength(current, 'utf8');
  if (Buffer.byteLength(text, 'utf8') <= remaining) return current + text;
  state.truncated = true;
  return current + text.slice(0, Math.max(0, remaining));
}

export async function runTool(binary, args, options) {
  const { spawn } = await import('node:child_process');
  const {
    name,
    timeoutMs,
    signal,
    manifest,
    saveManifest,
    outputLimit = 1024 * 1024,
  } = options;
  const command = {
    name,
    executable: binary,
    arguments: [...args],
    startedAt: new Date().toISOString(),
    pid: null,
    status: 'running',
    exitCode: null,
    signal: null,
    timedOut: false,
    stdout: '',
    stderr: '',
  };
  manifest.commands.push(command);
  await saveManifest();

  if (signal?.aborted) {
    command.status = 'aborted';
    command.finishedAt = new Date().toISOString();
    command.signal = signal.reason || 'SIGTERM';
    await saveManifest();
    throw new MediaError('ABORTED', `operation aborted before ${name}`, 130);
  }

  return new Promise((resolve, reject) => {
    let child;
    let stdoutState = { truncated: false };
    let stderrState = { truncated: false };
    let timer;
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      command.finishedAt = new Date().toISOString();
      command.durationMs = Date.parse(command.finishedAt) - Date.parse(command.startedAt);
      Object.assign(command, result);
      command.status = command.timedOut ? 'timed-out' : command.signal ? 'signalled' : 'finished';
      resolve(command);
    };

    const onAbort = () => {
      command.abortSignal = signal.reason || 'SIGTERM';
      if (child?.pid) child.kill('SIGKILL');
    };

    try {
      child = spawn(binary, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      command.pid = child.pid ?? null;
      child.stdout.on('data', (chunk) => {
        command.stdout = boundedText(command.stdout, chunk, outputLimit, stdoutState);
      });
      child.stderr.on('data', (chunk) => {
        command.stderr = boundedText(command.stderr, chunk, outputLimit, stderrState);
      });
      child.on('error', (error) => {
        finish({ spawnError: { code: error.code, message: error.message } });
      });
      child.on('close', (code, closeSignal) => finish({ exitCode: code, signal: closeSignal }));
      signal?.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        command.timedOut = true;
        if (child.pid) child.kill('SIGKILL');
      }, timeoutMs);
      timer.unref?.();
    } catch (error) {
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    }
  });
}

export function parseProbe(text) {
  const inputSection = text.split(/\bStream mapping:|\bOutput\s+#/i)[0];
  const containerMatch = inputSection.match(/Input\s+#0,\s*(.+?),\s+from\s+/i);
  const tracks = [];
  const lines = inputSection.split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/Stream\s+#0:(\d+)[^\r\n]*?:\s*(Video|Audio):\s*([^\s,]+)/i);
    if (!match) continue;
    tracks.push({
      index: Number(match[1]),
      type: match[2].toLowerCase(),
      codec: match[3].toLowerCase(),
      description: line.trim(),
    });
  }
  return {
    container: containerMatch?.[1]?.trim().toLowerCase() || null,
    tracks,
    videoCount: tracks.filter((track) => track.type === 'video').length,
    audioCount: tracks.filter((track) => track.type === 'audio').length,
  };
}

export function samePath(left, right) {
  const normalize = (value) => path.resolve(value).replace(/[\\/]+$/, '');
  const a = normalize(left);
  const b = normalize(right);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

export function containerMatches(expectedExtension, actualContainer) {
  const aliases = {
    mp4: ['mov', 'mp4', 'm4a', '3gp', '3g2', 'mj2'],
    mkv: ['matroska', 'webm'],
    flv: ['flv'],
    ts: ['mpegts'],
  };
  const detected = String(actualContainer || '').toLowerCase().split(',').map((value) => value.trim());
  return detected.some((value) => aliases[expectedExtension]?.includes(value));
}

export function trackSignature(tracks) {
  const counts = new Map();
  for (const track of tracks) {
    const key = `${track.type}:${track.codec}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function abortableDelay(ms, signal) {
  if (!ms) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new MediaError('ABORTED', 'operation aborted during test hold', 130));
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
}
