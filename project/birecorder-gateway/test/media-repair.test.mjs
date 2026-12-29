import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { repairMedia } from '../src/media-repair.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ffmpeg = process.env.BIRECORDER_FFMPEG || path.join(repoRoot, 'project/birecorder-installer/.staging/BiliRecorder-0.5.1-final-release/runtime/ffmpeg/ffmpeg.exe');
const mediaCli = path.join(repoRoot, 'project/birecorder-media/media-cli.mjs');

function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

test('media repair creates a new validated file and preserves the source', async (t) => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-repair-'));
  t.after(() => fs.rm(workDir, { recursive: true, force: true }));
  const source = path.join(workDir, 'source.mkv');
  await execFileAsync(ffmpeg, ['-n', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', source], { windowsHide: true });
  const before = hash(await fs.readFile(source));
  const result = await repairMedia({ sourcePath: source, workDir, mediaCliPath: mediaCli, ffmpegPath: ffmpeg });
  assert.equal(result.status, 'succeeded');
  assert.notEqual(result.outputPath, source);
  assert.equal(hash(await fs.readFile(source)), before);
  await fs.access(result.outputPath);
  await fs.access(result.manifestPath);
  assert.equal(result.outputHash, hash(await fs.readFile(result.outputPath)));
});

test('media repair failure preserves a corrupt source and publishes no target', async (t) => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'birecorder-repair-fail-'));
  t.after(() => fs.rm(workDir, { recursive: true, force: true }));
  const source = path.join(workDir, 'corrupt.flv');
  await fs.writeFile(source, 'not-media');
  const before = hash(await fs.readFile(source));
  await assert.rejects(repairMedia({ sourcePath: source, workDir, mediaCliPath: mediaCli, ffmpegPath: ffmpeg }), /原始文件未修改/);
  assert.equal(hash(await fs.readFile(source)), before);
  assert.deepEqual((await fs.readdir(workDir)).filter(name => name.includes('.repaired-')), []);
});
