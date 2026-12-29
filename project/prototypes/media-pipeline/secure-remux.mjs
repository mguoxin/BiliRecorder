import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const [sourceArg, outputDirArg, labelArg] = process.argv.slice(2);
if (!sourceArg || !outputDirArg || !labelArg) {
  console.error('usage: node secure-remux.mjs <source> <output-dir> <label>');
  process.exit(2);
}
const source = path.resolve(sourceArg);
const outputDir = path.resolve(outputDirArg);
const label = labelArg.replace(/[^a-zA-Z0-9._-]/g, '_');
const finalPath = path.join(outputDir, `${label}.mp4`);
const tempPath = path.join(outputDir, `.${label}.${process.pid}.tmp.mp4`);
const manifestPath = path.join(outputDir, `${label}.${Date.now()}.${process.pid}.manifest.json`);
const ffmpeg = 'C:/Users/kglpl/Desktop/DouyinLiveRecorder-Desktop/tools/ffmpeg/bin/ffmpeg.exe';
fs.mkdirSync(outputDir, { recursive: true });

const manifest = {
  source,
  outputDir,
  finalPath,
  tempPath,
  tool: ffmpeg,
  toolVersion: null,
  parameters: ['-n', '-hide_banner', '-loglevel', 'error', '-i', source, '-c', 'copy', tempPath],
  sourceHashBefore: null,
  sourceHashAfter: null,
  finalHash: null,
  steps: [],
  success: false,
};

function hashFile(file) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}

function run(args) {
  return new Promise(resolve => {
    const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => stdout += d);
    child.stderr.on('data', d => stderr += d);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
}

try {
  manifest.sourceHashBefore = hashFile(source);
  const version = await run(['-version']);
  manifest.toolVersion = version.stdout.split(/\r?\n/)[0];
  if (fs.existsSync(finalPath)) throw new Error(`final output already exists: ${finalPath}`);
  if (fs.existsSync(tempPath)) throw new Error(`temporary output already exists: ${tempPath}`);

  const remux = await run(manifest.parameters);
  manifest.steps.push({ name: 'remux', exitCode: remux.code, stderr: remux.stderr });
  if (remux.code !== 0) throw new Error(`ffmpeg remux exit ${remux.code}`);
  if (!fs.existsSync(tempPath) || fs.statSync(tempPath).size === 0) throw new Error('remux output missing or empty');

  const probe = await run(['-hide_banner', '-i', tempPath]);
  manifest.steps.push({ name: 'probe', exitCode: probe.code, stdout: probe.stdout, stderr: probe.stderr });
  const info = probe.stdout + probe.stderr;
  if (!/Input #0/.test(info) || !/Video:/.test(info)) throw new Error('container/video track validation failed');
  const hasAudio = /Audio:/.test(info);
  if (!hasAudio) throw new Error('expected audio track missing');

  const decode = await run(['-v', 'error', '-xerror', '-i', tempPath, '-map', '0', '-f', 'null', '-']);
  manifest.steps.push({ name: 'decode', exitCode: decode.code, stderr: decode.stderr });
  if (decode.code !== 0) throw new Error(`full decode exit ${decode.code}`);

  manifest.sourceHashAfter = hashFile(source);
  if (manifest.sourceHashAfter !== manifest.sourceHashBefore) throw new Error('source hash changed during processing');
  fs.renameSync(tempPath, finalPath);
  manifest.finalHash = hashFile(finalPath);
  manifest.success = true;
} catch (error) {
  manifest.error = String(error?.stack || error);
} finally {
  if (!manifest.sourceHashAfter && manifest.sourceHashBefore && fs.existsSync(source)) {
    manifest.sourceHashAfter = hashFile(source);
  }
  if (!manifest.success && fs.existsSync(tempPath)) manifest.failedArtifactPreserved = true;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest, null, 2));
}
process.exitCode = manifest.success ? 0 : 1;
