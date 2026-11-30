import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireLock, assertTargetAvailable } from './lock.mjs';
import {
  MediaError,
  abortableDelay,
  atomicWriteJson,
  containerMatches,
  inspectFile,
  newId,
  parseProbe,
  runTool,
  sha256File,
  trackSignature,
} from './util.mjs';

const SUPPORTED_CONTAINERS = new Set(['mp4', 'mkv', 'flv', 'ts']);
const DEFAULT_FFMPEG = process.env.BIRECORDER_FFMPEG ||
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../runtime/ffmpeg/ffmpeg.exe');

function requireVideo(probe, label) {
  if (probe.videoCount < 1) {
    throw new MediaError('VIDEO_TRACK_MISSING', `${label} has no video track`, 1, { probe });
  }
}

function applyAudioPolicy(probe, policy, label) {
  if (policy === 'require' && probe.audioCount < 1) {
    throw new MediaError('AUDIO_TRACK_MISSING', `${label} has no audio track (policy: require)`, 1, { probe });
  }
  if (policy === 'reject' && probe.audioCount > 0) {
    throw new MediaError('AUDIO_TRACK_FORBIDDEN', `${label} has audio (policy: reject)`, 1, { probe });
  }
}

function assertTracksPreserved(sourceProbe, outputProbe) {
  const sourceTracks = trackSignature(sourceProbe.tracks);
  const outputTracks = trackSignature(outputProbe.tracks);
  if (JSON.stringify(sourceTracks) !== JSON.stringify(outputTracks)) {
    throw new MediaError('TRACKS_CHANGED', 'audio/video track codecs or counts changed during remux', 1, {
      sourceTracks,
      outputTracks,
    });
  }
}

function fsyncFile(filePath) {
  const fd = fs.openSync(filePath, 'r+');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

// Windows Node fs.rename replaces an existing destination. link() is an atomic,
// no-replace publish on the same NTFS volume; unlink() then retires the temp name.
// If the volume cannot create hard links, this fails safely and preserves the temp.
function atomicPublish(tempPath, finalPath) {
  fs.linkSync(tempPath, finalPath);
  let tempRetired = false;
  let cleanupWarning = null;
  try {
    fs.unlinkSync(tempPath);
    tempRetired = true;
  } catch (error) {
    cleanupWarning = `output published, but temporary name was retained: ${error.code || error.message}`;
  }
  return { method: 'same-volume-hardlink-publish-then-unlink', tempRetired, cleanupWarning };
}

export async function runRemux(rawOptions, externalSignal) {
  const options = {
    sourcePath: rawOptions.sourcePath,
    outputPath: rawOptions.outputPath,
    ffmpegPath: rawOptions.ffmpegPath || process.env.BIRECORDER_FFMPEG || DEFAULT_FFMPEG,
    audioPolicy: rawOptions.audioPolicy || 'require',
    timeoutMs: rawOptions.timeoutMs ?? 10 * 60 * 1000,
    simulateOutOfSpace: Boolean(rawOptions.simulateOutOfSpace),
    testHoldAfterRemuxMs: rawOptions.testHoldAfterRemuxMs ?? 0,
  };
  const sourcePath = path.resolve(options.sourcePath);
  const outputPath = path.resolve(options.outputPath);
  const ffmpegPath = path.resolve(options.ffmpegPath);
  const extension = path.extname(outputPath).slice(1).toLowerCase();
  const operationId = newId('remux');
  const outputDir = path.dirname(outputPath);
  const tempPath = path.join(outputDir, `.${operationId}.tmp.${extension}`);
  const manifestPath = path.join(outputDir, `${operationId}.manifest.json`);
  const controller = new AbortController();
  const signal = controller.signal;
  let lock = null;
  let commitAttempted = false;

  const manifest = {
    schemaVersion: '1.0',
    operation: 'remux',
    operationId,
    status: 'running',
    phase: 'initializing',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    durationMs: null,
    process: {
      pid: process.pid,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      hostname: process.env.COMPUTERNAME || process.env.HOSTNAME || null,
    },
    policy: {
      sourceAccess: 'read-only',
      overwrite: 'forbidden',
      audio: options.audioPolicy,
      transcode: 'forbidden; stream copy only',
      tempAndLockVolume: 'same directory as final target',
      commit: 'atomic no-replace hardlink publish, then temp unlink',
    },
    source: { path: sourcePath, hashBefore: null, hashAfter: null, unchanged: null },
    output: {
      path: outputPath,
      tempPath,
      manifestPath,
      extension,
      finalPublished: false,
      size: null,
      hash: null,
    },
    lock: { path: null, acquired: false, released: false, recoveredStaleLocks: [] },
    tools: { ffmpeg: { path: ffmpegPath, version: null, sha256: null } },
    commands: [],
    validation: {},
    artifacts: { sourcePreserved: true, tempPreserved: false, failedArtifactPreserved: false },
    simulation: {
      outOfSpace: options.simulateOutOfSpace,
      testHoldAfterRemuxMs: options.testHoldAfterRemuxMs,
      note: 'simulation never fills or modifies a real disk',
    },
    error: null,
  };

  const saveManifest = () => atomicWriteJson(manifestPath, manifest);
  const execute = async (name, args) => {
    const command = await runTool(ffmpegPath, args, {
      name,
      timeoutMs: options.timeoutMs,
      signal,
      manifest,
      saveManifest,
    });
    if (signal.aborted) {
      throw new MediaError('ABORTED', `operation aborted during ${name}`, 130);
    }
    return command;
  };

  // Keep a direct abort path for the currently running tool without changing its argv.
  const onAbort = () => controller.abort(externalSignal?.reason || 'SIGTERM');
  externalSignal?.addEventListener('abort', onAbort, { once: true });
  if (externalSignal?.aborted) controller.abort(externalSignal.reason || 'SIGTERM');

  try {
    if (!['require', 'allow', 'reject'].includes(options.audioPolicy)) {
      throw new MediaError('INVALID_AUDIO_POLICY', 'audio policy must be require, allow, or reject', 2);
    }
    if (!SUPPORTED_CONTAINERS.has(extension)) {
      throw new MediaError('UNSUPPORTED_CONTAINER', `unsupported target extension: .${extension || '(none)'}`, 2);
    }
    if (!Number.isFinite(options.timeoutMs) || options.timeoutMs < 1) {
      throw new MediaError('INVALID_TIMEOUT', 'timeout must be a positive number', 2);
    }
    if (!Number.isInteger(options.testHoldAfterRemuxMs) || options.testHoldAfterRemuxMs < 0 || options.testHoldAfterRemuxMs > 120000) {
      throw new MediaError('INVALID_TEST_HOLD', 'test hold must be between 0 and 120000 ms', 2);
    }

    fs.mkdirSync(outputDir, { recursive: true });
    await saveManifest();
    assertTargetAvailable(outputPath, sourcePath);

    try {
      const sourceStat = fs.lstatSync(sourcePath);
      if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
        throw new MediaError('SOURCE_NOT_REGULAR', 'source must be a regular, non-symlink file', 2);
      }
      manifest.source.sizeBefore = sourceStat.size;
      manifest.source.mtimeMsBefore = sourceStat.mtimeMs;
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new MediaError('SOURCE_NOT_FOUND', `source does not exist: ${sourcePath}`, 2);
      }
      throw error;
    }

    manifest.phase = 'acquiring-lock';
    lock = acquireLock(outputPath, operationId);
    manifest.lock.path = lock.lockPath;
    manifest.lock.acquired = true;
    manifest.lock.acquiredAt = new Date().toISOString();
    manifest.lock.recoveredStaleLocks = lock.recovered;
    await saveManifest();
    // Recheck after locking to close the cooperative target-exists race.
    assertTargetAvailable(outputPath, sourcePath);

    manifest.phase = 'tool-version';
    const version = await execute('version', ['-version']);
    if (version.exitCode !== 0 || version.spawnError) {
      throw new MediaError('TOOL_VERSION_FAILED', 'FFmpeg version check failed', 1, { command: version });
    }
    const versionText = `${version.stdout}${version.stderr}`.trim();
    manifest.tools.ffmpeg.version = versionText.split(/\r?\n/)[0];
    manifest.tools.ffmpeg.versionDetails = versionText;
    manifest.tools.ffmpeg.sha256 = await sha256File(ffmpegPath);
    await saveManifest();

    manifest.phase = 'hashing-source-before';
    manifest.source.hashBefore = await sha256File(sourcePath);
    await saveManifest();

    if (options.simulateOutOfSpace) {
      throw new MediaError('SIMULATED_ENOSPC', 'simulated disk full: remux was not started', 1, {
        simulation: true,
        realDiskModified: false,
      });
    }

    manifest.phase = 'probing-source';
    const sourceProbeCommand = await execute('probe-source', [
      '-hide_banner', '-nostdin', '-i', sourcePath,
      '-map', '0:v:0', '-c', 'copy', '-frames:v', '0', '-f', 'null', '-',
    ]);
    const sourceProbe = parseProbe(`${sourceProbeCommand.stderr}${sourceProbeCommand.stdout}`);
    if (sourceProbeCommand.exitCode !== 0 || sourceProbeCommand.spawnError) {
      throw new MediaError('SOURCE_PROBE_FAILED', `source probe exited ${sourceProbeCommand.exitCode}`, 1, {
        command: sourceProbeCommand,
        probe: sourceProbe,
      });
    }
    manifest.source.probe = sourceProbe;
    requireVideo(sourceProbe, 'source');
    applyAudioPolicy(sourceProbe, options.audioPolicy, 'source');
    await saveManifest();

    manifest.phase = 'remux';
    const remuxArgs = [
      '-n', '-hide_banner', '-nostdin', '-loglevel', 'error',
      '-i', sourcePath,
      '-map', '0:v?', '-map', '0:a?', '-map_metadata', '0', '-c', 'copy',
    ];
    if (extension === 'mp4') remuxArgs.push('-movflags', '+faststart');
    remuxArgs.push(tempPath);
    const remux = await execute('remux', remuxArgs);
    if (remux.exitCode !== 0 || remux.spawnError) {
      throw new MediaError('REMUX_FAILED', `FFmpeg remux exited ${remux.exitCode}`, 1, { command: remux });
    }
    if (!fs.existsSync(tempPath)) {
      throw new MediaError('REMUX_OUTPUT_MISSING', 'FFmpeg returned 0 but temporary output is missing');
    }
    const remuxStat = fs.statSync(tempPath);
    const remuxSize = remuxStat.size;
    if (remuxSize <= 0) {
      throw new MediaError('REMUX_OUTPUT_EMPTY', 'FFmpeg returned 0 but temporary output is empty');
    }
    manifest.output.sizeAfterRemux = remuxSize;
    manifest.output.mtimeMsAfterRemux = remuxStat.mtimeMs;
    await saveManifest();

    if (options.testHoldAfterRemuxMs) {
      manifest.phase = 'test-hold-after-remux';
      await saveManifest();
      await abortableDelay(options.testHoldAfterRemuxMs, signal);
    }

    manifest.phase = 'probing-output';
    const validationSizeBefore = fs.statSync(tempPath).size;
    const outputProbeCommand = await execute('probe-output', [
      '-hide_banner', '-nostdin', '-i', tempPath,
      '-map', '0:v:0', '-c', 'copy', '-frames:v', '0', '-f', 'null', '-',
    ]);
    const outputProbe = parseProbe(`${outputProbeCommand.stderr}${outputProbeCommand.stdout}`);
    if (outputProbeCommand.exitCode !== 0 || outputProbeCommand.spawnError) {
      throw new MediaError('OUTPUT_PROBE_FAILED', `output probe exited ${outputProbeCommand.exitCode}`, 1, {
        command: outputProbeCommand,
        probe: outputProbe,
      });
    }
    if (!containerMatches(extension, outputProbe.container)) {
      throw new MediaError('CONTAINER_MISMATCH', `expected ${extension}, detected ${outputProbe.container}`, 1, {
        expected: extension,
        detected: outputProbe.container,
      });
    }
    requireVideo(outputProbe, 'output');
    applyAudioPolicy(outputProbe, options.audioPolicy, 'output');
    assertTracksPreserved(sourceProbe, outputProbe);
    manifest.output.probe = outputProbe;
    manifest.validation.container = true;
    manifest.validation.videoTrack = true;
    manifest.validation.audioPolicy = true;
    manifest.validation.tracksPreserved = true;
    await saveManifest();

    manifest.phase = 'full-decode';
    const decode = await execute('full-decode', [
      '-v', 'error', '-xerror', '-nostdin', '-i', tempPath,
      '-map', '0:v?', '-map', '0:a?', '-f', 'null', '-',
    ]);
    if (decode.exitCode !== 0 || decode.spawnError) {
      throw new MediaError('FULL_DECODE_FAILED', `full decode exited ${decode.exitCode}`, 1, { command: decode });
    }
    const validationStat = fs.statSync(tempPath);
    if (validationStat.size <= 0 || validationStat.size !== validationSizeBefore
      || validationStat.mtimeMs !== manifest.output.mtimeMsAfterRemux) {
      throw new MediaError('OUTPUT_SIZE_UNSTABLE', 'temporary output size/mtime is empty or changed during validation', 1, {
        sizeBefore: validationSizeBefore,
        sizeAfter: validationStat.size,
        mtimeBefore: manifest.output.mtimeMsAfterRemux,
        mtimeAfter: validationStat.mtimeMs,
      });
    }
    manifest.output.size = validationStat.size;
    manifest.validation.nonEmptyAndStableSize = true;
    manifest.validation.fullDecode = true;
    await saveManifest();

    manifest.phase = 'rehashing-source';
    manifest.source.hashAfter = await sha256File(sourcePath);
    manifest.source.sizeAfter = fs.statSync(sourcePath).size;
    manifest.source.unchanged = manifest.source.hashAfter === manifest.source.hashBefore
      && manifest.source.sizeAfter === manifest.source.sizeBefore;
    if (!manifest.source.unchanged) {
      throw new MediaError('SOURCE_CHANGED', 'source hash or size changed during processing');
    }
    manifest.validation.sourceUnchanged = true;

    // A non-cooperating writer may create the target during validation. Never rename/link over it.
    assertTargetAvailable(outputPath, sourcePath);
    fsyncFile(tempPath);
    manifest.output.hash = await sha256File(tempPath);
    manifest.phase = 'publishing';
    commitAttempted = true;
    const commitStartedAt = new Date().toISOString();
    await saveManifest();
    const commit = atomicPublish(tempPath, outputPath);
    manifest.commit = { ...commit, startedAt: commitStartedAt, finishedAt: new Date().toISOString() };
    manifest.output.finalPublished = true;
    manifest.output.size = fs.statSync(outputPath).size;
    const finalHash = await sha256File(outputPath);
    if (finalHash !== manifest.output.hash || manifest.output.size !== validationStat.size) {
      throw new MediaError('FINAL_HASH_MISMATCH', 'published output does not match validated temporary output', 1, {
        expectedHash: manifest.output.hash,
        actualHash: finalHash,
      });
    }
    manifest.output.hash = finalHash;
    manifest.validation.atomicPublish = true;
    manifest.validation.finalHash = true;
    manifest.status = 'succeeded';
    manifest.phase = 'completed';
  } catch (error) {
    manifest.status = 'failed';
    manifest.phase = manifest.phase || 'failed';
    if (error?.details?.lockPath && !manifest.lock.path) manifest.lock.path = error.details.lockPath;
    manifest.error = {
      code: error?.code || 'UNEXPECTED_ERROR',
      message: error?.message || String(error),
      exitCode: error?.exitCode ?? 1,
      details: error?.details ?? null,
      stack: error?.stack || null,
    };
  } finally {
    try {
      if (manifest.source.hashBefore && !manifest.source.hashAfter && fs.existsSync(sourcePath)) {
        manifest.source.hashAfter = await sha256File(sourcePath);
        manifest.source.sizeAfter = fs.statSync(sourcePath).size;
        manifest.source.unchanged = manifest.source.hashAfter === manifest.source.hashBefore
          && manifest.source.sizeAfter === manifest.source.sizeBefore;
      }
      if (fs.existsSync(tempPath)) {
        manifest.artifacts.tempPreserved = true;
        manifest.artifacts.failedArtifactPreserved = manifest.status === 'failed';
        manifest.artifacts.temp = inspectFile(tempPath);
        manifest.artifacts.temp.sha256 = await sha256File(tempPath);
      }
      if (commitAttempted && fs.existsSync(outputPath)) {
        manifest.artifacts.final = inspectFile(outputPath);
      }
    } catch (error) {
      manifest.auditCollectionError = { code: error.code, message: error.message };
    }

    if (lock) {
      try {
        const releaseResult = lock.release();
        manifest.lock.released = releaseResult.released;
        manifest.lock.releasedAt = releaseResult.releasedAt || null;
        manifest.lock.releaseNote = releaseResult.reason || null;
      } catch (error) {
        manifest.lock.releaseError = { code: error.code, message: error.message };
      }
    }
    manifest.finishedAt = new Date().toISOString();
    manifest.durationMs = Date.parse(manifest.finishedAt) - Date.parse(manifest.startedAt);
    externalSignal?.removeEventListener('abort', onAbort);
    await saveManifest();
  }

  return {
    exitCode: manifest.status === 'succeeded' ? 0 : manifest.error?.exitCode ?? 1,
    status: manifest.status,
    manifestPath,
    manifest,
  };
}
