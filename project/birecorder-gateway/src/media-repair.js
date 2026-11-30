import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

function safeError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) &&
    !relative.startsWith('../') && !path.isAbsolute(relative));
}

export async function repairMedia({ sourcePath, workDir, mediaCliPath, ffmpegPath, timeoutMs = 180_000 }) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 600_000) {
    throw safeError('REPAIR_INVALID_OPTIONS', '媒体修复超时参数无效。');
  }
  const [root, source] = await Promise.all([fs.realpath(workDir), fs.realpath(sourcePath)]);
  if (!isInside(root, source)) throw safeError('REPAIR_REJECTED', '源文件不在录制根目录内。');
  const stat = await fs.stat(source);
  if (!stat.isFile()) throw safeError('REPAIR_REJECTED', '源文件不是普通文件。');
  const extension = path.extname(source).toLowerCase();
  if (!['.flv', '.mp4', '.ts', '.m4v', '.mkv'].includes(extension)) {
    throw safeError('REPAIR_UNSUPPORTED', '不支持修复此文件类型。');
  }

  const target = path.join(path.dirname(source), `${path.basename(source, extension)}.repaired-${Date.now()}.mp4`);
  try { await fs.access(target); throw safeError('REPAIR_TARGET_EXISTS', '修复目标已存在，未覆盖。'); }
  catch (error) { if (error?.code !== 'ENOENT') throw error; }

  const args = [mediaCliPath, 'remux', source, target, '--ffmpeg', ffmpegPath, '--audio', 'allow', '--timeout-ms', '120000'];
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    let outputBytes = 0;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        if (child.exitCode === null && child.signalCode === null) {
          if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
          else child.kill('SIGKILL');
        }
        reject(error);
      } else resolve(value);
    };
    const timer = setTimeout(() => finish(safeError('REPAIR_TIMEOUT', '媒体修复超时。')), timeoutMs);
    child.stdout.on('data', chunk => {
      outputBytes += chunk.length;
      if (outputBytes > 1024 * 1024) { finish(safeError('REPAIR_OUTPUT_LIMIT', '媒体修复输出超过限制。')); return; }
      stdout.push(chunk);
    });
    child.stderr.on('data', chunk => {
      outputBytes += chunk.length;
      if (outputBytes > 1024 * 1024) finish(safeError('REPAIR_OUTPUT_LIMIT', '媒体修复输出超过限制。'));
      if (stderr.length < 64) stderr.push(chunk);
    });
    child.once('error', () => finish(safeError('REPAIR_SPAWN_FAILED', '媒体修复进程无法启动。')));
    child.once('close', code => finish(null, { code, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') }));
  });

  let summary = null;
  try { summary = JSON.parse(result.stdout); } catch { /* handled below */ }
  if (result.code !== 0 || summary?.status !== 'succeeded') {
    const code = summary?.error?.code || (result.code === 3 ? 'TARGET_EXISTS' : result.code === 4 ? 'LOCK_BUSY' : 'REPAIR_FAILED');
    throw safeError(`REPAIR_${code}`, '媒体修复失败；原始文件未修改。');
  }
  await fs.access(summary.outputPath);
  return {
    status: 'succeeded',
    sourcePath: source,
    outputPath: summary.outputPath,
    outputHash: summary.outputHash,
    manifestPath: summary.manifestPath,
  };
}
