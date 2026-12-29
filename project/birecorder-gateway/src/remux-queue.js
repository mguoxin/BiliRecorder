import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { mapArtifactRow, mapJobRow } from './product-db.js';
import { artifactPathKey } from './product-db.js';
import { redactText } from './security.js';

const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const TRANSIENT = new Set(['LOCK_BUSY', 'TARGET_EXISTS', 'ENOSPC', 'EBUSY', 'FFMPEG_TIMEOUT', 'TIMEOUT', 'PROCESS_TIMEOUT']);
const NO_FALLBACK = new Set([
  'SOURCE_MISSING', 'SOURCE_CHANGED', 'ENOSPC', 'LOCK_BUSY', 'TIMEOUT', 'PROCESS_TIMEOUT',
  'USER_CANCELLED', 'MEDIA_CLI_NOT_FOUND', 'FFMPEG_MISSING', 'PERMISSION_DENIED', 'OUTPUT_UNSAFE_PATH',
  'PROCESS_INTERRUPTED',
]);
const MEDIA_FORMATS = new Set(['flv', 'mp4', 'mkv', 'ts', 'm4v']);

function errorInfo(error) {
  return {
    code: String(error?.code || 'REMUX_UNKNOWN_ERROR').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 64),
    message: redactText(String(error?.message || error || '未知错误')).slice(0, 800),
  };
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) &&
    !relative.startsWith('../') && !path.isAbsolute(relative));
}

async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
}

function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    try { spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* ignore */ }
  } else {
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
  }
}

export class RemuxQueue {
  constructor(service, { mediaCliPath, ffmpegPath, workDir, runtimeDir, logger, pollIntervalMs = 800, timeoutMs = 10 * 60 * 1000 }) {
    this.service = service;
    this.db = service.db;
    this.mediaCliPath = mediaCliPath;
    this.ffmpegPath = ffmpegPath;
    this.workDir = workDir;
    this.runtimeDir = runtimeDir;
    this.logger = logger || { log: () => {} };
    this.pollIntervalMs = pollIntervalMs;
    this.maxIdleIntervalMs = Math.max(pollIntervalMs, 5000);
    this.idleDelayMs = pollIntervalMs;
    this.timeoutMs = timeoutMs;
    this.closed = false;
    this.timer = null;
    this.nextDueAt = 0;
    this.ticking = false;
    this.lastTickWorked = false;
    this.activeJobId = null;
    this.child = null;
    this.cancelRequested = false;
    this.workerState = 'idle';
  }

  async initialize() {
    await fs.mkdir(path.join(this.runtimeDir, 'remux-logs'), { recursive: true });
    await this.recover();
    this.schedule(100);
  }

  async close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.child) killTree(this.child);
  }

  schedule(delay = this.pollIntervalMs) {
    if (this.closed) return;
    const wait = Math.max(0, Number(delay) || 0);
    const dueAt = Date.now() + wait;
    if (this.timer) {
      if (dueAt >= this.nextDueAt) return;
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.nextDueAt = dueAt;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.nextDueAt = 0;
      this.tick()
        .catch(error => this.logger.log?.('remux-tick-error', { code: error?.code || 'TICK_ERROR' }))
        .finally(() => {
          if (this.closed) return;
          if (this.lastTickWorked) {
            this.idleDelayMs = this.pollIntervalMs;
            this.schedule(this.pollIntervalMs);
            return;
          }
          const next = Math.min(this.maxIdleIntervalMs, Math.max(this.pollIntervalMs, this.idleDelayMs * 2));
          this.idleDelayMs = next;
          this.schedule(next);
        });
    }, wait);
    this.timer.unref?.();
  }

  notify(...args) {
    return this.service.notify(...args);
  }

  emit(type, data) {
    this.service.emit(type, data);
  }

  log(jobId, line) {
    try {
      const dir = path.join(this.runtimeDir, 'remux-logs');
      const file = path.join(dir, `${jobId}.log`);
      const text = `[${now()}] ${redactText(line)}\n`;
      return fs.mkdir(dir, { recursive: true }).then(() => fs.appendFile(file, text, 'utf8')).then(() => file).catch(() => file);
    } catch {
      return path.join(this.runtimeDir, 'remux-logs', `${jobId}.log`);
    }
  }

  async recover() {
    this.workerState = 'recovering';
    const active = this.db.all("SELECT * FROM remux_jobs WHERE state IN ('Running','Verifying')");
    for (const job of active) {
      this.db.run(`UPDATE remux_jobs SET state='Interrupted', error_code='PROCESS_INTERRUPTED',
                     error_message='上次运行被进程退出中断', updated_at=?, version=version+1 WHERE id=?`,
        now(), job.id);
    }
    const interrupted = this.db.all("SELECT * FROM remux_jobs WHERE state='Interrupted'");
    for (const job of interrupted) {
      await this.recoverOne(job);
    }
    this.workerState = 'idle';
    if (active.length || interrupted.length) {
      this.logger.log?.('remux-recovered', { interrupted: active.length, examined: interrupted.length });
    }
  }

  async recoverOne(job) {
    const source = this.db.get('SELECT * FROM media_artifacts WHERE id=?', job.source_artifact_id);
    if (!source) {
      this.markFailed(job, 'SOURCE_MISSING', '源文件记录不存在，无法恢复封装任务。');
      return;
    }
    if (job.final_path && existsSync(job.final_path) && job.manifest_path && existsSync(job.manifest_path)) {
      const verification = await this.verifyPublishedOutput({
        finalPath: job.final_path,
        manifestPath: job.manifest_path,
        sourceArtifact: source,
      });
      if (verification.ok) {
        const role = job.job_type === 'repair' ? 'repair_output' : 'remux_output';
        const sourceKind = job.job_type === 'repair' ? 'repair' : 'remux';
        this.service.completeRemuxJob(job, {
          finalPath: job.final_path,
          sha256: verification.sha256,
          sizeBytes: verification.sizeBytes,
          mtimeUtc: verification.mtimeUtc,
          manifestPath: job.manifest_path,
          role,
          source: sourceKind,
        });
        await this.log(job.id, 'recovery: final output already published and independently verified; marked Completed');
        return;
      }
      this.markFailed(job, 'COMMIT_VERIFY_FAILED', `恢复时发现已存在的输出未通过独立校验：${verification.errorCode}`);
      return;
    }
    const sourcePath = source.canonical_path;
    let sourceStat = null;
    try { sourceStat = await fs.stat(sourcePath); } catch { /* missing */ }
    if (!sourceStat?.isFile() || sourceStat.size <= 0) {
      this.markFailed(job, 'SOURCE_MISSING', '恢复时源文件不存在或为空，未重新封装。');
      return;
    }
    if (Number(job.attempt_count) < Number(job.max_attempts)) {
      this.db.run(`UPDATE remux_jobs SET state='RetryPending', next_attempt_at=?, error_code='PROCESS_INTERRUPTED_RETRY',
                     error_message='上次运行被进程退出中断，将自动再尝试一次。', updated_at=?, version=version+1 WHERE id=?`,
        now(), now(), job.id);
      this.emit('remux.updated', { jobId: job.id, state: 'RetryPending' });
    } else {
      this.markFailed(job, 'PROCESS_INTERRUPTED', '任务被进程退出中断且已达到最大尝试次数。');
    }
  }

  markFailed(job, code, message, { exitCode = null, retryable = false } = {}) {
    const at = now();
    this.db.run(`UPDATE remux_jobs SET state='Failed', error_code=?, error_message=?, last_exit_code=COALESCE(?, last_exit_code),
                   finished_at=?, updated_at=?, version=version+1 WHERE id=?`,
      code, redactText(message).slice(0, 800), exitCode, at, at, job.id);
    this.emit('remux.updated', { jobId: job.id, state: 'Failed', errorCode: code });
    const artifact = this.db.get('SELECT * FROM media_artifacts WHERE id=?', job.source_artifact_id);
    this.notify({
      dedupeKey: `remux_failed:${job.id}:final`,
      kind: 'remux_failed', severity: 'error', title: '自动封装失败',
      message: `【${artifact?.file_name || '录播文件'}】封装失败：${message || code}。原始文件已保留。`,
      payload: { jobId: job.id, historyId: job.history_id || null, errorCode: code, retryable },
    });
    this.logger.log?.('remux-job-failed', { jobId: job.id, code });
  }

  async enqueueForHistory(historyId) {
    const settings = this.service.getSettings();
    if (!settings.autoRemux) return [];
    const artifacts = this.db.all(`SELECT * FROM media_artifacts WHERE history_id=? AND role='original_segment'
                                   AND integrity_state != 'error'`, historyId);
    const jobs = [];
    for (const artifact of artifacts) {
      try {
        const job = await this.enqueueAuto(artifact.id);
        if (job) jobs.push(job);
      } catch (error) {
        this.logger.log?.('remux-auto-enqueue-skipped', { artifactId: artifact.id, code: error?.code || 'ERROR' });
      }
    }
    return jobs;
  }

  async hasActiveSourceSession(artifact) {
    if (!artifact.live_room_id) return false;
    const session = this.db.get(`SELECT id FROM recording_sessions WHERE live_room_id=?
                                  AND state IN ('starting','recording','stopping')`, artifact.live_room_id);
    return Boolean(session);
  }

  async enqueueAuto(artifactId) {
    const artifact = this.db.get('SELECT * FROM media_artifacts WHERE id=?', artifactId);
    if (!artifact) throw Object.assign(new Error('源文件未登记。'), { code: 'SOURCE_MISSING', statusCode: 404 });
    if (!MEDIA_FORMATS.has(String(artifact.format || '').toLowerCase())) {
      throw Object.assign(new Error('仅媒体文件可自动封装。'), { code: 'SOURCE_NOT_MEDIA', statusCode: 409 });
    }
    if (Number(artifact.size_bytes) <= 0) {
      throw Object.assign(new Error('源文件为空，暂不能封装。'), { code: 'SOURCE_EMPTY', statusCode: 409 });
    }
    if (await this.hasActiveSourceSession(artifact)) {
      throw Object.assign(new Error('源文件仍在录制会话中，不能封装。'), { code: 'ARTIFACT_ACTIVE', statusCode: 409 });
    }
    const dedupeKey = `auto:v1:${artifact.id}:${artifact.size_bytes}:${artifact.mtime_utc}:auto-v1`;
    const existing = this.db.get('SELECT * FROM remux_jobs WHERE dedupe_key=?', dedupeKey);
    if (existing) return mapJobRow(existing);
    const size = Number(artifact.size_bytes) || 0;
    try {
      const stat = await fs.statfs(this.workDir);
      const free = Number(stat.bavail) * Number(stat.bsize);
      if (free < size + 32 * 1024 * 1024) {
        this.service.notify({
          dedupeKey: `disk_low:remux:${artifact.id}`, kind: 'disk_low', severity: 'warning', title: '磁盘空间不足，自动封装已延后',
          message: '当前磁盘可用空间不足以安全生成封装输出，原始录播文件已保留。',
          payload: { artifactId: artifact.id },
        });
        return null;
      }
    } catch { /* capacity is advisory; media-cli will fail safely on ENOSPC */ }
    const at = now();
    const id = uuid();
    const maxAttempts = Math.max(1, Number(this.service.getSettings().remuxMaxAttempts) || 3);
    try {
      this.db.run(`INSERT INTO remux_jobs(id, dedupe_key, job_type, source_artifact_id, history_id, state, attempt_count,
                     max_attempts, priority, created_at, updated_at) VALUES (?, ?, 'remux', ?, ?, 'Pending', 0, ?, 0, ?, ?)`,
        id, dedupeKey, artifact.id, artifact.history_id || null, maxAttempts, at, at);
    } catch (error) {
      if (String(error?.message || '').includes('UNIQUE')) {
        return mapJobRow(this.db.get('SELECT * FROM remux_jobs WHERE dedupe_key=?', dedupeKey));
      }
      throw error;
    }
    this.emit('remux.updated', { jobId: id, state: 'Pending' });
    this.schedule(60);
    return this.service.getJob(id);
  }

  async enqueueManual({ sourceArtifactId, container = null, requestId = null, jobType = 'remux' }) {
    const artifact = this.db.get('SELECT * FROM media_artifacts WHERE id=?', sourceArtifactId);
    if (!artifact) throw Object.assign(new Error('源文件不存在或未登记。'), { code: 'SOURCE_MISSING', statusCode: 404 });
    if (!MEDIA_FORMATS.has(String(artifact.format || '').toLowerCase())) {
      throw Object.assign(new Error('仅媒体文件可创建封装任务。'), { code: 'SOURCE_NOT_MEDIA', statusCode: 409 });
    }
    if (container !== null && !['mp4', 'mkv'].includes(container)) {
      throw Object.assign(new Error('输出容器只能是 mp4 或 mkv。'), { code: 'INVALID_CONTAINER', statusCode: 400 });
    }
    if (await this.hasActiveSourceSession(artifact)) {
      throw Object.assign(new Error('源文件仍在录制会话中，不能封装。'), { code: 'ARTIFACT_ACTIVE', statusCode: 409 });
    }
    const req = String(requestId || uuid()).replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 128);
    const dedupeKey = `${jobType === 'repair' ? 'repair' : 'manual'}:${req}`;
    const existingByRequest = this.db.get('SELECT * FROM remux_jobs WHERE dedupe_key=?', dedupeKey);
    if (existingByRequest) return { job: mapJobRow(existingByRequest), created: false };
    if (jobType === 'remux') {
      const existing = this.db.get(`SELECT * FROM remux_jobs WHERE source_artifact_id=? AND job_type='remux'
                                     AND state NOT IN ('Cancelled','Failed') ORDER BY created_at DESC LIMIT 1`, artifact.id);
      if (existing) throw Object.assign(new Error('该源文件已有封装任务，未重复创建。'), { code: 'JOB_EXISTS', statusCode: 409, details: { jobId: existing.id, state: existing.state } });
    }
    const at = now();
    const id = uuid();
    const settings = this.service.getSettings();
    this.db.run(`INSERT INTO remux_jobs(id, dedupe_key, job_type, source_artifact_id, history_id, state, output_container,
                   attempt_count, max_attempts, priority, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, 'Pending', ?, 0, ?, ?, ?, ?)`,
      id, dedupeKey, jobType, artifact.id, artifact.history_id || null,
      container || (jobType === 'repair' ? 'mp4' : null), Math.max(1, Number(settings.remuxMaxAttempts) || 3), 0, at, at);
    this.emit('remux.updated', { jobId: id, state: 'Pending' });
    this.schedule(60);
    return { job: this.service.getJob(id), created: true };
  }

  retryJob(id) {
    const job = this.db.get('SELECT * FROM remux_jobs WHERE id=?', id);
    if (!job) throw Object.assign(new Error('封装任务不存在。'), { code: 'REMUX_JOB_NOT_FOUND', statusCode: 404 });
    if (!['Failed', 'Cancelled'].includes(job.state)) {
      throw Object.assign(new Error(`当前状态 ${job.state} 不能手动重试。`), { code: 'INVALID_STATE_TRANSITION', statusCode: 409 });
    }
    const source = this.db.get('SELECT * FROM media_artifacts WHERE id=?', job.source_artifact_id);
    if (!source || !existsSync(source.canonical_path)) {
      throw Object.assign(new Error('源文件不存在，无法重试。'), { code: 'SOURCE_MISSING', statusCode: 409 });
    }
    const maxAttempts = Math.max(Number(job.max_attempts), Number(job.attempt_count) + 1);
    this.db.run(`UPDATE remux_jobs SET state='RetryPending', next_attempt_at=?, max_attempts=?, error_code=NULL,
                   error_message=NULL, updated_at=?, version=version+1 WHERE id=?`, now(), maxAttempts, now(), id);
    this.emit('remux.updated', { jobId: id, state: 'RetryPending' });
    this.schedule(50);
    return this.service.getJob(id);
  }

  cancelJob(id) {
    const job = this.db.get('SELECT * FROM remux_jobs WHERE id=?', id);
    if (!job) throw Object.assign(new Error('封装任务不存在。'), { code: 'REMUX_JOB_NOT_FOUND', statusCode: 404 });
    if (['Pending', 'RetryPending', 'Interrupted'].includes(job.state)) {
      const at = now();
      this.db.run(`UPDATE remux_jobs SET state='Cancelled', error_code='USER_CANCELLED', error_message='用户已取消任务。',
                     finished_at=?, updated_at=?, version=version+1 WHERE id=?`, at, at, id);
      this.emit('remux.updated', { jobId: id, state: 'Cancelled' });
      return this.service.getJob(id);
    }
    if (['Running', 'Verifying'].includes(job.state)) {
      if (this.activeJobId !== id) {
        throw Object.assign(new Error('任务正在其他执行流程中，无法取消。'), { code: 'JOB_BUSY', statusCode: 409 });
      }
      this.cancelRequested = true;
      if (this.child) killTree(this.child);
      return this.service.getJob(id);
    }
    throw Object.assign(new Error(`当前状态 ${job.state} 不能取消。`), { code: 'INVALID_STATE_TRANSITION', statusCode: 409 });
  }

  async readJobLog(id, { tail = 200 } = {}) {
    const job = this.db.get('SELECT log_path FROM remux_jobs WHERE id=?', id);
    if (!job) throw Object.assign(new Error('封装任务不存在。'), { code: 'REMUX_JOB_NOT_FOUND', statusCode: 404 });
    if (!job.log_path) return { jobId: id, lines: [], truncated: false };
    try {
      const text = await fs.readFile(job.log_path, 'utf8');
      const lines = redactText(text).split(/\r?\n/).filter(Boolean);
      const max = Math.min(2000, Math.max(1, Number(tail) || 200));
      return { jobId: id, lines: lines.slice(-max), truncated: lines.length > max };
    } catch {
      return { jobId: id, lines: [], truncated: false };
    }
  }

  async selectOutputPath(sourcePath, container, job) {
    const dir = path.dirname(sourcePath);
    const stem = path.basename(sourcePath, path.extname(sourcePath));
    const prefix = job.job_type === 'repair' ? `${stem}.repaired-${Date.now()}` : `${stem}.remux`;
    for (let index = 0; index < 10_000; index += 1) {
      const suffix = index === 0 ? '' : `-${index}`;
      const candidate = path.join(dir, `${prefix}${suffix}.${container}`);
      try { await fs.access(candidate); continue; } catch (error) { if (error?.code === 'ENOENT') return candidate; throw error; }
    }
    throw Object.assign(new Error('无法找到可用的输出文件名。'), { code: 'TARGET_EXISTS' });
  }

  async tick() {
    if (this.closed || this.ticking) return;
    this.ticking = true;
    this.lastTickWorked = false;
    try {
      const candidate = this.db.get(`SELECT j.*, a.canonical_path AS source_path, a.format AS source_format, a.live_room_id AS source_room_id
                                     FROM remux_jobs j JOIN media_artifacts a ON a.id=j.source_artifact_id
                                     WHERE j.state IN ('Pending','RetryPending')
                                       AND (j.next_attempt_at IS NULL OR j.next_attempt_at <= ?)
                                     ORDER BY j.priority DESC, j.created_at ASC LIMIT 1`, now());
      if (!candidate) return;
      this.lastTickWorked = true;
      const gate = await this.gate(candidate);
      if (!gate.ok) {
        if (gate.deferMs) {
          const next = new Date(Date.now() + gate.deferMs).toISOString();
          this.db.run('UPDATE remux_jobs SET next_attempt_at=?, updated_at=? WHERE id=? AND state IN (\'Pending\',\'RetryPending\')', next, now(), candidate.id);
          this.log(candidate.id, `gate deferred: ${gate.reason || 'not ready'}`);
        } else {
          this.markFailed(candidate, gate.code || 'SOURCE_CHANGED', gate.message || '入队门禁未通过。');
        }
        return;
      }
      const claimed = this.db.run(`UPDATE remux_jobs SET state='Running', attempt_count=attempt_count+1,
                                     started_at=COALESCE(started_at, ?), next_attempt_at=NULL, error_code=NULL,
                                     error_message=NULL, progress_json=?, updated_at=?, version=version+1
                                   WHERE id=? AND version=? AND state=?`,
        now(), JSON.stringify({ phase: 'remuxing', percent: null }), now(), candidate.id, candidate.version, candidate.state);
      if (claimed.changes !== 1) return;
      const job = this.db.get('SELECT * FROM remux_jobs WHERE id=?', candidate.id);
      this.activeJobId = job.id;
      this.cancelRequested = false;
      this.workerState = 'running';
      this.emit('remux.updated', { jobId: job.id, state: 'Running' });
      await this.runJob(job, gate);
    } finally {
      this.activeJobId = null;
      this.child = null;
      this.cancelRequested = false;
      this.workerState = 'idle';
      this.ticking = false;
    }
  }

  async gate(job) {
    const source = this.db.get('SELECT * FROM media_artifacts WHERE id=?', job.source_artifact_id);
    if (!source) return { ok: false, code: 'SOURCE_MISSING', message: '源文件记录不存在。' };
    if (source.live_room_id) {
      const active = this.db.get("SELECT id FROM recording_sessions WHERE live_room_id=? AND state IN ('starting','recording','stopping')", source.live_room_id);
      if (active) return { ok: false, deferMs: 1500, reason: 'recording session still active' };
    }
    const sourcePath = path.resolve(source.canonical_path);
    const rootReal = await fs.realpath(this.workDir);
    let sourceReal;
    try { sourceReal = await fs.realpath(sourcePath); } catch { return { ok: false, code: 'SOURCE_MISSING', message: '源文件不存在。' }; }
    if (!isInside(rootReal, sourceReal)) return { ok: false, code: 'OUTPUT_UNSAFE_PATH', message: '源文件不在录制根目录内。' };
    let stat;
    try { stat = await fs.lstat(sourceReal); } catch { return { ok: false, code: 'SOURCE_MISSING', message: '源文件不存在。' }; }
    if (!stat.isFile() || stat.isSymbolicLink()) return { ok: false, code: 'SOURCE_NOT_REGULAR', message: '源文件不是普通文件。' };
    if (stat.size <= 0) return { ok: false, code: 'SOURCE_EMPTY', message: '源文件为空。' };
    if (Number(stat.size) !== Number(source.size_bytes)) {
      return { ok: false, code: 'SOURCE_CHANGED', message: '源文件大小在入队后发生变化。' };
    }
    const stabilityMs = Math.max(0, Number(this.service.getSettings().remuxStabilityMs) || 0);
    const age = Date.now() - Date.parse(job.created_at);
    if (age < stabilityMs) return { ok: false, deferMs: Math.max(100, stabilityMs - age + 50), reason: 'stability window' };
    if (typeof this.service.fileClosedCheck === 'function') {
      try {
        const closed = await this.service.fileClosedCheck(sourceReal);
        if (!closed) return { ok: false, deferMs: 1500, reason: 'file still held by writer' };
      } catch (error) {
        return { ok: false, deferMs: 2000, reason: `close probe unavailable: ${error?.code || 'ERROR'}` };
      }
    }
    return { ok: true, source, sourceReal, sourceStat: stat };
  }

  buildArgs(sourceReal, finalPath) {
    return [
      this.mediaCliPath, 'remux', sourceReal, finalPath,
      '--ffmpeg', this.ffmpegPath, '--audio', 'allow', '--timeout-ms', String(Math.min(this.timeoutMs, 600000)),
    ];
  }

  spawnTool(args, jobId) {
    return new Promise(resolve => {
      let child;
      try {
        child = spawn(process.execPath, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch {
        resolve({ code: -1, stdout: '', stderr: '', spawnError: 'MEDIA_CLI_NOT_FOUND' });
        return;
      }
      this.child = child;
      const stdout = [];
      const stderr = [];
      let bytes = 0;
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const hardTimeout = setTimeout(() => {
        killTree(child);
        finish({ code: -2, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8'), timedOut: true });
      }, this.timeoutMs + 40_000);
      hardTimeout.unref?.();
      const timer = hardTimeout;
      const collect = chunk => {
        bytes += chunk.length;
        if (bytes > 2 * 1024 * 1024) {
          killTree(child);
          finish({ code: -3, stdout: '', stderr: '', outputLimit: true });
          return;
        }
      };
      child.stdout.on('data', chunk => { collect(chunk); stdout.push(chunk); });
      child.stderr.on('data', chunk => { collect(chunk); stderr.push(chunk); });
      child.once('error', () => finish({ code: -1, stdout: '', stderr: '', spawnError: 'MEDIA_CLI_NOT_FOUND' }));
      child.once('close', code => finish({
        code,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      }));
    });
  }

  async runOnce(job, source, sourceReal, container) {
    const finalPath = await this.selectOutputPath(sourceReal, container, job);
    this.db.run('UPDATE remux_jobs SET output_container=?, final_path=?, updated_at=?, version=version+1 WHERE id=?',
      container, finalPath, now(), job.id);
    const logPath = await this.log(job.id, `remux start: container=${container}, source=${path.basename(sourceReal)}, target=${path.basename(finalPath)}`);
    this.db.run('UPDATE remux_jobs SET log_path=?, updated_at=? WHERE id=?', logPath, now(), job.id);
    const result = await this.spawnTool(this.buildArgs(sourceReal, finalPath), job.id);
    let summary = null;
    const stdoutText = result.stdout.trim();
    if (stdoutText) {
      try { summary = JSON.parse(stdoutText); } catch {
        try { summary = JSON.parse(stdoutText.split(/\r?\n/).filter(Boolean).pop() || ''); } catch { summary = null; }
      }
    }
    if (this.cancelRequested) {
      await this.log(job.id, 'remux cancelled by user');
      return { cancelled: true, finalPath };
    }
    if (result.timedOut) {
      await this.log(job.id, 'remux hard timeout');
      return { ok: false, code: 'TIMEOUT', message: '封装进程超时。', exitCode: result.code };
    }
    if (result.code !== 0 || summary?.status !== 'succeeded') {
      const code = String(summary?.error?.code || (result.code === 3 ? 'TARGET_EXISTS' : result.code === 4 ? 'LOCK_BUSY' : result.spawnError || 'REMUX_FAILED'));
      const info = {
        ok: false,
        code,
        message: redactText(summary?.error?.message || result.stderr || `FFmpeg 封装失败（退出码 ${result.code}）。`),
        exitCode: result.code,
        manifestPath: summary?.manifestPath || null,
        finalPath,
      };
      await this.log(job.id, `remux attempt failed: ${code}`);
      return info;
    }
    const manifestPath = summary.manifestPath;
    this.db.run(`UPDATE remux_jobs SET state='Verifying', temp_path=?, manifest_path=?, progress_json=?,
                   updated_at=?, version=version+1 WHERE id=? AND state='Running'`,
      summary.manifest?.output?.tempPath || null, manifestPath, JSON.stringify({ phase: 'verifying', percent: null }), now(), job.id);
    this.emit('remux.updated', { jobId: job.id, state: 'Verifying' });
    const verification = await this.verifyPublishedOutput({
      finalPath: summary.outputPath || finalPath,
      manifestPath,
      sourceArtifact: source,
      expectedHash: summary.outputHash,
      skipDecode: false,
    });
    if (!verification.ok) {
      await this.log(job.id, `verification failed: ${verification.errorCode}`);
      return { ok: false, code: verification.errorCode, message: verification.errorMessage, finalPath, manifestPath, published: true };
    }
    return { ok: true, finalPath: summary.outputPath || finalPath, manifestPath, verification };
  }

  async runJob(job, gate) {
    const { source, sourceReal } = gate;
    const initialContainer = job.output_container || (job.job_type === 'repair' ? 'mp4' : 'mp4');
    let run = await this.runOnce(job, source, sourceReal, initialContainer);
    if (run.cancelled) {
      await this.finishCancelled(job, run.finalPath);
      return;
    }
    if (!run.ok && job.job_type === 'remux' && initialContainer === 'mp4' && !NO_FALLBACK.has(run.code)) {
      await this.log(job.id, `mp4 failure (${run.code}); retrying with MKV remux without re-encoding`);
      run = await this.runOnce(job, source, sourceReal, 'mkv');
      if (run.cancelled) {
        await this.finishCancelled(job, run.finalPath);
        return;
      }
    }
    if (run.ok) {
      try {
        const role = job.job_type === 'repair' ? 'repair_output' : 'remux_output';
        const sourceKind = job.job_type === 'repair' ? 'repair' : 'remux';
        this.service.completeRemuxJob(job, {
          finalPath: run.finalPath,
          sha256: run.verification.sha256,
          sizeBytes: run.verification.sizeBytes,
          mtimeUtc: run.verification.mtimeUtc,
          manifestPath: run.manifestPath,
          role,
          source: sourceKind,
        });
        await this.log(job.id, `remux completed: ${path.basename(run.finalPath)} sha256=${run.verification.sha256.slice(0, 12)}`);
      } catch (error) {
        const info = errorInfo(error);
        this.markFailed(job, 'COMMIT_VERIFY_FAILED', `输出已校验但任务落库失败：${info.message}`);
      }
      return;
    }
    const info = { code: run.code || 'REMUX_FAILED', message: run.message || '封装失败。' };
    const attempt = Number(job.attempt_count) || 0;
    const maxAttempts = Number(job.max_attempts) || 3;
    const transient = TRANSIENT.has(info.code);
    if (transient && attempt < maxAttempts) {
      const base = Math.max(100, Number(this.service.getSettings().remuxRetryBaseDelayMs) || 2000);
      const delay = info.code === 'ENOSPC' ? 60_000 : Math.min(5 * 60_000, base * (2 ** (attempt - 1)));
      const next = new Date(Date.now() + delay).toISOString();
      this.db.run(`UPDATE remux_jobs SET state='RetryPending', next_attempt_at=?, error_code=?, error_message=?,
                     last_exit_code=?, progress_json=NULL, updated_at=?, version=version+1 WHERE id=?`,
        next, info.code, info.message.slice(0, 800), run.exitCode ?? null, now(), job.id);
      this.emit('remux.updated', { jobId: job.id, state: 'RetryPending', errorCode: info.code });
      if (info.code === 'ENOSPC') {
        this.notify({
          dedupeKey: `disk_low:remux:${job.id}:${attempt}`, kind: 'disk_low', severity: 'warning',
          title: '磁盘空间不足，封装将重试', message: '自动封装因空间不足暂未完成，原始文件保持不变。',
          payload: { jobId: job.id, errorCode: info.code },
        });
      }
    } else {
      this.markFailed(job, info.code, info.message, { exitCode: run.exitCode ?? null, retryable: transient });
    }
  }

  async finishCancelled(job, finalPath) {
    if (finalPath && existsSync(finalPath)) {
      const source = this.db.get('SELECT * FROM media_artifacts WHERE id=?', job.source_artifact_id);
      if (job.manifest_path && existsSync(job.manifest_path)) {
        const verify = await this.verifyPublishedOutput({ finalPath, manifestPath: job.manifest_path, sourceArtifact: source });
        if (verify.ok) {
          this.service.completeRemuxJob(job, {
            finalPath, sha256: verify.sha256, sizeBytes: verify.sizeBytes, mtimeUtc: verify.mtimeUtc,
            manifestPath: job.manifest_path, role: 'remux_output', source: 'remux',
          });
          return;
        }
      }
    }
    const at = now();
    this.db.run(`UPDATE remux_jobs SET state='Cancelled', error_code='USER_CANCELLED', error_message='用户已取消任务。',
                   finished_at=?, updated_at=?, version=version+1 WHERE id=? AND state IN ('Running','Verifying')`, at, at, job.id);
    this.emit('remux.updated', { jobId: job.id, state: 'Cancelled' });
  }

  async verifyPublishedOutput({ finalPath, manifestPath, sourceArtifact, expectedHash = null }) {
    try {
      const resolved = path.resolve(finalPath);
      const rootReal = await fs.realpath(this.workDir);
      const real = await fs.realpath(resolved);
      if (!isInside(rootReal, real)) return { ok: false, errorCode: 'OUTPUT_UNSAFE_PATH', errorMessage: '输出文件不在录制根目录内。' };
      const stat = await fs.lstat(real);
      if (!stat.isFile() || stat.isSymbolicLink()) return { ok: false, errorCode: 'OUTPUT_UNSAFE_PATH', errorMessage: '输出不是普通文件。' };
      if (stat.size <= 0) return { ok: false, errorCode: 'OUTPUT_EMPTY', errorMessage: '输出文件为空。' };
      const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
      if (manifest.status !== 'succeeded' || manifest.phase !== 'completed' || manifest.output?.finalPublished !== true) {
        return { ok: false, errorCode: 'OUTPUT_VERIFY_FAILED', errorMessage: '封装 manifest 未标记为完整成功。' };
      }
      const manifestHash = String(manifest.output?.hash || '').toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(manifestHash)) return { ok: false, errorCode: 'OUTPUT_HASH_MISMATCH', errorMessage: 'manifest 缺少有效输出哈希。' };
      if (expectedHash && expectedHash.toLowerCase() !== manifestHash) {
        return { ok: false, errorCode: 'OUTPUT_HASH_MISMATCH', errorMessage: '封装返回哈希与 manifest 不一致。' };
      }
      if (Number(manifest.output?.size) !== stat.size) {
        return { ok: false, errorCode: 'OUTPUT_SIZE_UNSTABLE', errorMessage: '输出文件大小与 manifest 不一致。' };
      }
      const actualHash = await sha256File(real);
      if (actualHash !== manifestHash) return { ok: false, errorCode: 'OUTPUT_HASH_MISMATCH', errorMessage: '独立计算的输出 SHA-256 与 manifest 不一致。' };
      if (manifest.source?.unchanged !== true || manifest.validation?.sourceUnchanged !== true) {
        return { ok: false, errorCode: 'SOURCE_CHANGED', errorMessage: '封装期间源文件发生变化。' };
      }
      if (sourceArtifact) {
        const sourceReal = await fs.realpath(sourceArtifact.canonical_path);
        const sourceStat = await fs.stat(sourceReal);
        if (!sourceStat.isFile() || sourceStat.size !== Number(manifest.source?.sizeBefore)) {
          return { ok: false, errorCode: 'SOURCE_CHANGED', errorMessage: '输出已生成，但源文件大小与封装前不一致。' };
        }
        if (manifest.source?.hashBefore) {
          const sourceHashNow = await sha256File(sourceReal);
          if (sourceHashNow !== manifest.source.hashBefore || sourceHashNow !== manifest.source.hashAfter) {
            return { ok: false, errorCode: 'SOURCE_CHANGED', errorMessage: '输出已生成，但源文件哈希与封装前不一致。' };
          }
        }
      }
      if (!['mp4', 'mkv'].includes(String(manifest.output?.extension || '')) || Number(manifest.output?.probe?.videoCount || 0) < 1) {
        return { ok: false, errorCode: 'OUTPUT_VERIFY_FAILED', errorMessage: '输出缺少视频流或容器不受支持。' };
      }
      const decode = await this.decodeCheck(real);
      if (!decode.ok) return { ok: false, errorCode: 'OUTPUT_VERIFY_FAILED', errorMessage: decode.message };
      return {
        ok: true,
        sha256: actualHash,
        sizeBytes: stat.size,
        mtimeUtc: stat.mtime.toISOString(),
        manifest,
      };
    } catch (error) {
      if (error?.code === 'ENOENT') return { ok: false, errorCode: 'OUTPUT_MISSING', errorMessage: '输出文件或 manifest 不存在。' };
      return { ok: false, errorCode: 'OUTPUT_VERIFY_FAILED', errorMessage: redactText(error?.message || '独立校验失败。') };
    }
  }

  decodeCheck(filePath) {
    return new Promise(resolve => {
      let child;
      try {
        child = spawn(this.ffmpegPath, [
          '-v', 'error', '-xerror', '-nostdin', '-i', filePath, '-map', '0', '-f', 'null', '-',
        ], { shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      } catch {
        resolve({ ok: false, message: 'FFmpeg 无法启动。' });
        return;
      }
      const stderr = [];
      let settled = false;
      const timer = setTimeout(() => { killTree(child); finish({ ok: false, message: '独立解码校验超时。' }); }, 5 * 60_000);
      timer.unref?.();
      const finish = value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      child.stderr.on('data', chunk => { if (stderr.length < 64) stderr.push(chunk); });
      child.once('error', () => finish({ ok: false, message: 'FFmpeg 无法启动。' }));
      child.once('close', code => {
        if (code === 0) finish({ ok: true });
        else finish({ ok: false, message: `独立解码校验失败（退出码 ${code}）：${redactText(Buffer.concat(stderr).toString('utf8').slice(0, 300))}` });
      });
    });
  }
}