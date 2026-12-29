import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { atomicWriteJson, readJsonWithRetry } from '../src/util.mjs';

const execFileAsync = promisify(execFile);
const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(projectDir, 'media-cli.mjs');
const ffmpegPath = process.env.BIRECORDER_FFMPEG || path.resolve(projectDir, '../birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/ffmpeg/ffmpeg.exe');
const runtimeRoot = path.join(projectDir, 'runtime');
fs.mkdirSync(runtimeRoot, { recursive: true });
const runtimeDir = fs.mkdtempSync(path.join(runtimeRoot, 'media-test-'));
const fixtureDir = path.join(runtimeDir, 'fixtures');
fs.mkdirSync(fixtureDir, { recursive: true });

function hashFile(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, message, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await delay(20);
  }
  throw new Error(`timeout waiting for ${message}`);
}

function startCli(args) {
  const child = spawn(process.execPath, [cliPath, ...args, '--ffmpeg', ffmpegPath], {
    cwd: projectDir,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`CLI timed out: ${args.join(' ')}`));
    }, 60000);
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      let summary = null;
      try { summary = JSON.parse(stdout); } catch { /* summary is checked by caller */ }
      resolve({ code, signal, stdout, stderr, summary });
    });
  });
  return { child, done };
}

async function runCli(args) {
  return startCli(args).done;
}

async function waitForTestHold(dir) {
  return waitFor(() => {
    const value = manifests(dir).find((manifest) => manifest.status === 'running'
      && manifest.phase === 'test-hold-after-remux');
    return value || null;
  }, 'completed remux and test-hold checkpoint');
}

function caseDir(name) {
  const dir = path.join(runtimeDir, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function manifests(dir) {
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.manifest.json'))
    .map((name) => readJsonWithRetry(path.join(dir, name)));
}

function oneManifest(dir) {
  const values = manifests(dir);
  assert.equal(values.length, 1, `expected one manifest in ${dir}`);
  return values[0];
}

function findPrefix(dir, prefix) {
  const name = fs.readdirSync(dir).find((entry) => entry.startsWith(prefix));
  return name ? path.join(dir, name) : null;
}

async function generateFixtures() {
  const avSource = path.join(fixtureDir, 'av-source.mkv');
  const silentSource = path.join(fixtureDir, 'silent-source.mkv');
  await execFileAsync(ffmpegPath, [
    '-n', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'mpeg4', '-g', '10', '-c:a', 'aac', '-b:a', '32k', '-shortest', avSource,
  ], { windowsHide: true });
  await execFileAsync(ffmpegPath, [
    '-n', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2',
    '-an', '-c:v', 'mpeg4', '-g', '10', silentSource,
  ], { windowsHide: true });
  return { avSource, silentSource };
}

const fixtures = await generateFixtures();
console.log(`AUDIT_RUNTIME_DIR=${runtimeDir}`);

await test('BiliRecorder 阶段 2 任务 5：媒体文件保护', async (t) => {
  await t.test('成功：只读源、Remux、容器/轨道/完整解码、哈希与原子发布', async () => {
    const dir = caseDir('success');
    const source = path.join(dir, 'source.mkv');
    const target = path.join(dir, 'result.mp4');
    fs.copyFileSync(fixtures.avSource, source);
    fs.chmodSync(source, 0o444);
    const before = hashFile(source);
    const result = await runCli(['remux', source, target, '--audio', 'require']);
    assert.equal(result.code, 0, result.stderr || result.stdout);
    assert.equal(result.summary.status, 'succeeded');
    assert.ok(fs.existsSync(target));
    const manifest = oneManifest(dir);
    assert.equal(manifest.status, 'succeeded');
    assert.equal(manifest.source.hashBefore, before);
    assert.equal(manifest.source.hashAfter, before);
    assert.equal(manifest.source.unchanged, true);
    assert.equal(manifest.output.hash, hashFile(target));
    assert.ok(manifest.output.size > 0);
    assert.equal(manifest.tools.ffmpeg.sha256, hashFile(ffmpegPath));
    assert.match(manifest.tools.ffmpeg.version, /^ffmpeg version /);
    assert.deepEqual(manifest.commands.map((command) => command.name), [
      'version', 'probe-source', 'remux', 'probe-output', 'full-decode',
    ]);
    const remux = manifest.commands.find((command) => command.name === 'remux');
    assert.ok(remux.arguments.includes('-n'));
    assert.ok(remux.arguments.includes('copy'));
    assert.ok(!remux.arguments.includes('-y'));
    assert.ok(remux.pid > 0 && manifest.process.pid > 0);
    assert.equal(manifest.validation.fullDecode, true);
    assert.equal(manifest.validation.tracksPreserved, true);
    assert.equal(manifest.output.probe.videoCount, 1);
    assert.equal(manifest.output.probe.audioCount, 1);
    assert.equal(manifest.commit.method, 'same-volume-hardlink-publish-then-unlink');
    assert.equal(manifest.commit.tempRetired, true);
    assert.equal(manifest.artifacts.tempPreserved, false);
    assert.equal(fs.existsSync(manifest.output.tempPath), false);
    assert.equal(manifest.lock.released, true);
    assert.equal(fs.existsSync(manifest.lock.path), false);
    assert.equal(fs.statSync(source).mode & 0o222, 0);
  });

  await t.test('非法输入：损坏媒体被拒绝，源哈希不变并保留失败清单', async () => {
    const dir = caseDir('invalid-input');
    const source = path.join(dir, 'invalid.mp4');
    const target = path.join(dir, 'result.mkv');
    fs.writeFileSync(source, 'this is not a media container');
    const before = hashFile(source);
    const result = await runCli(['remux', source, target]);
    assert.equal(result.code, 1, result.stdout);
    const manifest = oneManifest(dir);
    assert.equal(manifest.status, 'failed');
    assert.equal(manifest.error.code, 'SOURCE_PROBE_FAILED');
    assert.equal(manifest.source.hashBefore, before);
    assert.equal(manifest.source.hashAfter, before);
    assert.equal(fs.existsSync(target), false);
    assert.equal(manifest.commands.some((command) => command.name === 'remux'), false);
    assert.equal(manifest.lock.released, true);
  });

  await t.test('禁覆盖：已有目标逐字节保留，默认拒绝且不调用 FFmpeg', async () => {
    const dir = caseDir('no-overwrite');
    const source = path.join(dir, 'source.mkv');
    const target = path.join(dir, 'existing.mp4');
    fs.copyFileSync(fixtures.avSource, source);
    fs.writeFileSync(target, 'DO NOT OVERWRITE');
    const before = hashFile(target);
    const result = await runCli(['remux', source, target]);
    assert.equal(result.code, 3, result.stdout);
    const manifest = oneManifest(dir);
    assert.equal(manifest.error.code, 'TARGET_EXISTS');
    assert.equal(manifest.commands.length, 0);
    assert.equal(hashFile(target), before);
  });

  await t.test('并发竞争：同目标仅一个持有锁，另一个明确 LOCK_BUSY', async () => {
    const dir = caseDir('concurrency');
    const source = path.join(dir, 'source.mkv');
    const target = path.join(dir, 'result.mp4');
    fs.copyFileSync(fixtures.avSource, source);
    const first = startCli(['remux', source, target, '--test-hold-after-remux-ms', '1500']);
    const lockPath = await waitFor(() => findPrefix(dir, '.birecorder-media-'), 'first lock');
    const second = await runCli(['remux', source, target]);
    assert.equal(second.code, 4, second.stdout);
    assert.equal(second.summary.error.code, 'LOCK_BUSY');
    const firstResult = await first.done;
    assert.equal(firstResult.code, 0, firstResult.stderr || firstResult.stdout);
    const values = manifests(dir);
    assert.equal(values.length, 2);
    assert.equal(values.filter((value) => value.status === 'succeeded').length, 1);
    assert.equal(values.filter((value) => value.error?.code === 'LOCK_BUSY').length, 1);
    assert.equal(fs.existsSync(lockPath), false);
    assert.ok(fs.existsSync(target));
  });

  await t.test('强制终止：保留临时产物/运行清单/源；重启回收陈旧锁且不删除残留', async () => {
    const dir = caseDir('forced-kill');
    const source = path.join(dir, 'source.mkv');
    const target = path.join(dir, 'result.mkv');
    fs.copyFileSync(fixtures.avSource, source);
    const sourceBefore = hashFile(source);
    const first = startCli(['remux', source, target, '--test-hold-after-remux-ms', '15000']);
    const holdManifest = await waitForTestHold(dir);
    const tempPath = holdManifest.output.tempPath;
    const lockPath = await waitFor(() => findPrefix(dir, '.birecorder-media-'), 'lock before kill');
    const tempBefore = hashFile(tempPath);
    await execFileAsync('taskkill', ['/PID', String(first.child.pid), '/F', '/T'], { windowsHide: true });
    const killed = await first.done;
    assert.notEqual(killed.code, 0);
    assert.equal(fs.existsSync(target), false);
    assert.equal(fs.existsSync(tempPath), true);
    assert.equal(fs.existsSync(lockPath), true);
    assert.equal(hashFile(tempPath), tempBefore);
    assert.equal(hashFile(source), sourceBefore);
    const interruptedManifest = manifests(dir)[0];
    assert.equal(interruptedManifest.status, 'running');
    assert.equal(interruptedManifest.phase, 'test-hold-after-remux');

    const recovered = await runCli(['remux', source, target]);
    assert.equal(recovered.code, 0, recovered.stdout);
    const succeeded = manifests(dir).find((value) => value.status === 'succeeded');
    assert.ok(succeeded);
    assert.equal(succeeded.lock.recoveredStaleLocks.length, 1);
    assert.equal(fs.existsSync(succeeded.lock.recoveredStaleLocks[0].preservedLockPath), true);
    assert.equal(fs.existsSync(tempPath), true);
    assert.equal(hashFile(tempPath), tempBefore);
    assert.equal(hashFile(source), sourceBefore);
    assert.ok(fs.existsSync(target));
    assert.equal(fs.existsSync(lockPath), false);
  });

  await t.test('磁盘不足模拟：SIMULATED_ENOSPC 安全停止，不启动 Remux、不生成目标', async () => {
    const dir = caseDir('disk-full-simulation');
    const source = path.join(dir, 'source.mkv');
    const target = path.join(dir, 'result.mp4');
    fs.copyFileSync(fixtures.avSource, source);
    const before = hashFile(source);
    const result = await runCli(['remux', source, target, '--simulate-out-of-space']);
    assert.equal(result.code, 1, result.stdout);
    const manifest = oneManifest(dir);
    assert.equal(manifest.error.code, 'SIMULATED_ENOSPC');
    assert.equal(manifest.simulation.outOfSpace, true);
    assert.equal(manifest.commands.some((command) => command.name === 'remux'), false);
    assert.equal(manifest.source.hashAfter, before);
    assert.equal(fs.existsSync(target), false);
    assert.equal(fs.existsSync(manifest.output.tempPath), false);
  });

  await t.test('无音频 allow：视频轨保留且完整解码后成功', async () => {
    const dir = caseDir('silent-allow');
    const source = path.join(dir, 'source.mkv');
    const target = path.join(dir, 'result.mp4');
    fs.copyFileSync(fixtures.silentSource, source);
    const result = await runCli(['remux', source, target, '--audio', 'allow']);
    assert.equal(result.code, 0, result.stdout);
    const manifest = oneManifest(dir);
    assert.equal(manifest.status, 'succeeded');
    assert.equal(manifest.source.probe.audioCount, 0);
    assert.equal(manifest.output.probe.audioCount, 0);
    assert.equal(manifest.output.probe.videoCount, 1);
    assert.equal(manifest.validation.fullDecode, true);
  });

  await t.test('无音频 require：默认策略拒绝；reject：拒绝带音频输入', async () => {
    {
      const dir = caseDir('silent-require');
      const source = path.join(dir, 'source.mkv');
      const target = path.join(dir, 'result.mp4');
      fs.copyFileSync(fixtures.silentSource, source);
      const before = hashFile(source);
      const result = await runCli(['remux', source, target, '--audio', 'require']);
      assert.equal(result.code, 1, result.stdout);
      const manifest = oneManifest(dir);
      assert.equal(manifest.status, 'failed');
      assert.equal(manifest.error.code, 'AUDIO_TRACK_MISSING');
      assert.equal(manifest.source.hashAfter, before);
      assert.equal(fs.existsSync(target), false);
    }
    {
      const dir = caseDir('audio-reject');
      const source = path.join(dir, 'source.mkv');
      const target = path.join(dir, 'result.mp4');
      fs.copyFileSync(fixtures.avSource, source);
      const before = hashFile(source);
      const result = await runCli(['remux', source, target, '--audio', 'reject']);
      assert.equal(result.code, 1, result.stdout);
      const manifest = oneManifest(dir);
      assert.equal(manifest.status, 'failed');
      assert.equal(manifest.error.code, 'AUDIO_TRACK_FORBIDDEN');
      assert.equal(manifest.source.hashAfter, before);
      assert.equal(fs.existsSync(target), false);
    }
  });

  await t.test('验证失败：临时产物被截断时不发布，保留源/临时文件/失败清单', async () => {
    const dir = caseDir('validation-failure');
    const source = path.join(dir, 'source.mkv');
    const target = path.join(dir, 'result.mp4');
    fs.copyFileSync(fixtures.avSource, source);
    const sourceBefore = hashFile(source);
    const running = startCli(['remux', source, target, '--test-hold-after-remux-ms', '3000']);
    const holdManifest = await waitForTestHold(dir);
    const tempPath = holdManifest.output.tempPath;
    const size = fs.statSync(tempPath).size;
    fs.truncateSync(tempPath, Math.max(64, Math.floor(size * 0.7)));
    const corruptedHash = hashFile(tempPath);
    const result = await running.done;
    assert.equal(result.code, 1, result.stdout);
    const manifest = oneManifest(dir);
    assert.equal(manifest.status, 'failed');
    assert.ok(['OUTPUT_PROBE_FAILED', 'FULL_DECODE_FAILED'].includes(manifest.error.code), manifest.error.code);
    assert.equal(manifest.commands.some((command) => command.name === 'full-decode'), true);
    assert.equal(fs.existsSync(target), false);
    assert.equal(fs.existsSync(tempPath), true);
    assert.equal(hashFile(tempPath), corruptedHash);
    assert.equal(hashFile(source), sourceBefore);
    assert.equal(manifest.artifacts.failedArtifactPreserved, true);
  });

  await t.test('提交前竞态：验证期间出现目标也拒绝覆盖，保留临时产物', async () => {
    const dir = caseDir('commit-race');
    const source = path.join(dir, 'source.mkv');
    const target = path.join(dir, 'result.mp4');
    fs.copyFileSync(fixtures.avSource, source);
    const running = startCli(['remux', source, target, '--test-hold-after-remux-ms', '2500']);
    const holdManifest = await waitForTestHold(dir);
    const tempPath = holdManifest.output.tempPath;
    fs.writeFileSync(target, 'EXTERNAL TARGET MUST SURVIVE');
    const targetBefore = hashFile(target);
    const result = await running.done;
    assert.equal(result.code, 3, result.stdout);
    const manifest = oneManifest(dir);
    assert.equal(manifest.error.code, 'TARGET_EXISTS');
    assert.equal(manifest.output.finalPublished, false);
    assert.equal(hashFile(target), targetBefore);
    assert.equal(fs.existsSync(tempPath), true);
    assert.equal(manifest.artifacts.failedArtifactPreserved, true);
  });

  await t.test('路径保护：源与目标同路径被拒绝', async () => {
    const dir = caseDir('same-path');
    const source = path.join(dir, 'source.mkv');
    fs.copyFileSync(fixtures.avSource, source);
    const before = hashFile(source);
    const result = await runCli(['remux', source, source]);
    assert.equal(result.code, 2, result.stdout);
    const manifest = oneManifest(dir);
    assert.equal(manifest.error.code, 'SOURCE_IS_TARGET');
    assert.equal(hashFile(source), before);
  });

  await t.test('清单原子性：并发替换下只观察到完整 JSON，失败时清理临时文件', async () => {
    const dir = caseDir('manifest-atomicity');
    const manifestPath = path.join(dir, 'atomic.manifest.json');
    const padding = 'x'.repeat(2048);
    atomicWriteJson(manifestPath, { seq: 0, padding });
    const utilUrl = pathToFileURL(path.join(projectDir, 'src', 'util.mjs')).href;
    const writerScript = `
      import { atomicWriteJson } from ${JSON.stringify(utilUrl)};
      const target = process.env.BIRECORDER_ATOMIC_TEST_TARGET;
      const padding = 'x'.repeat(2048);
      for (let seq = 1; seq <= 80; seq += 1) atomicWriteJson(target, { seq, padding });
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', writerScript], {
      cwd: projectDir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, BIRECORDER_ATOMIC_TEST_TARGET: manifestPath },
    });
    let stderr = '';
    let closed = false;
    let exitCode = null;
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { closed = true; exitCode = error; });
    child.on('close', (code) => { closed = true; exitCode = code; });

    let reads = 0;
    let transient = 0;
    let parseErrors = 0;
    let badShape = 0;
    let lastSeq = 0;
    let regressions = 0;
    while (!closed) {
      for (const name of fs.readdirSync(dir).filter((entry) => entry.endsWith('.manifest.json'))) {
        try {
          const value = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
          reads += 1;
          if (!Number.isInteger(value.seq) || typeof value.padding !== 'string' || value.padding.length !== 2048) {
            badShape += 1;
          } else {
            if (value.seq < lastSeq) regressions += 1;
            lastSeq = value.seq;
          }
        } catch (error) {
          if (['ENOENT', 'EPERM', 'EACCES', 'EBUSY'].includes(error.code)) transient += 1;
          else if (error instanceof SyntaxError) parseErrors += 1;
          else throw error;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.equal(exitCode, 0, stderr || String(exitCode));
    const final = readJsonWithRetry(manifestPath);
    assert.equal(final.seq, 80);
    assert.equal(final.padding.length, 2048);
    assert.ok(reads > 0, 'reader must observe the manifest during replacement');
    assert.equal(parseErrors, 0, 'atomic replacement must never expose partial JSON');
    assert.equal(badShape, 0, 'every observed manifest must be a complete document');
    assert.equal(regressions, 0, 'manifest sequence must never move backwards');
    t.diagnostic(`atomic manifest reads=${reads}, transient filesystem retries observed=${transient}`);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes('.writing-')), []);

    const blockedTarget = path.join(dir, 'blocked.manifest.json');
    fs.mkdirSync(blockedTarget);
    assert.throws(() => atomicWriteJson(blockedTarget, { seq: 1 }));
    assert.equal(fs.existsSync(blockedTarget), true);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes('.writing-')), []);
  });

});
