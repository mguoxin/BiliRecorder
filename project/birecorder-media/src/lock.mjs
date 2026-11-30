import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MediaError, samePath } from './util.mjs';

function normalizeLockKey(targetPath) {
  const value = path.resolve(targetPath);
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

export function lockPathFor(targetPath) {
  const digest = crypto.createHash('sha256').update(normalizeLockKey(targetPath)).digest('hex');
  return path.join(path.dirname(path.resolve(targetPath)), `.birecorder-media-${digest}.lock`);
}

function readLock(lockPath) {
  try {
    const stat = fs.lstatSync(lockPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024) {
      return { valid: false, reason: 'lock is not a small regular file' };
    }
    const value = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (!Number.isInteger(value.pid) || value.pid <= 0 || typeof value.token !== 'string') {
      return { valid: false, reason: 'lock metadata is invalid' };
    }
    return { valid: true, value };
  } catch (error) {
    if (error.code === 'ENOENT') return { missing: true };
    return { valid: false, reason: `lock cannot be read: ${error.code || error.message}` };
  }
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    if (error.code === 'EPERM') return true;
    return false;
  }
}

export function acquireLock(targetPath, operationId) {
  const lockPath = lockPathFor(targetPath);
  const token = crypto.randomBytes(16).toString('hex');
  const recovered = [];

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const value = {
      schemaVersion: '1.0',
      operationId,
      token,
      targetPath: path.resolve(targetPath),
      pid: process.pid,
      hostname: process.env.COMPUTERNAME || process.env.HOSTNAME || null,
      acquiredAt: new Date().toISOString(),
    };
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      return { lockPath, token, recovered, release: () => release(lockPath, token) };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }

    const current = readLock(lockPath);
    if (current.missing) continue;
    if (current.valid && pidAlive(current.value.pid)) {
      throw new MediaError('LOCK_BUSY', `target is locked by pid ${current.value.pid}`, 4, {
        lockPath,
        ownerPid: current.value.pid,
        ownerOperationId: current.value.operationId,
      });
    }

    // Rename is used only to claim a stale lock to a unique evidence name. A competing
    // reclaimer can win the lock afterwards; the loser retries and then observes it active.
    const stalePath = `${lockPath}.stale-${operationId}`;
    try {
      fs.renameSync(lockPath, stalePath);
      recovered.push({
        previousLockPath: lockPath,
        preservedLockPath: stalePath,
        reason: current.valid ? `pid ${current.value.pid} is not running` : current.reason,
        recoveredAt: new Date().toISOString(),
      });
    } catch (error) {
      if (!['ENOENT', 'EPERM', 'EACCES'].includes(error.code)) throw error;
    }
  }

  throw new MediaError('LOCK_BUSY', 'could not acquire target lock after concurrent changes', 4, { lockPath });
}

function release(lockPath, token) {
  const current = readLock(lockPath);
  if (current.missing) return { released: false, reason: 'lock already absent' };
  if (!current.valid || current.value.token !== token) {
    return { released: false, reason: 'lock ownership changed; file left untouched' };
  }
  try {
    fs.unlinkSync(lockPath);
    return { released: true, releasedAt: new Date().toISOString() };
  } catch (error) {
    if (error.code === 'ENOENT') return { released: false, reason: 'lock already absent' };
    throw error;
  }
}

export function assertTargetAvailable(targetPath, sourcePath) {
  if (samePath(sourcePath, targetPath)) {
    throw new MediaError('SOURCE_IS_TARGET', 'source and target must be different files', 2);
  }
  try {
    const stat = fs.lstatSync(targetPath);
    throw new MediaError('TARGET_EXISTS', `target already exists: ${targetPath}`, 3, {
      target: {
        size: stat.size,
        isFile: stat.isFile(),
        isDirectory: stat.isDirectory(),
        isSymbolicLink: stat.isSymbolicLink(),
      },
    });
  } catch (error) {
    if (error instanceof MediaError) throw error;
    if (error.code !== 'ENOENT') throw error;
  }
}
