#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const installerRoot = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(installerRoot, '../..');

function usage() {
  console.log(`BiliRecorder Windows package builder (no downloads)\n\n` +
    `node build-package.mjs --version <x.y.z> [options]\n` +
    `  --shell <self-contained publish dir>       (env BIRECORDER_SHELL_PUBLISH)\n` +
    `  --backend <framework-dependent publish>   (env BIRECORDER_BACKEND_PUBLISH)\n` +
    `  --gateway <gateway source root>            (env BIRECORDER_GATEWAY_ROOT)\n` +
    `  --ui <dist-gateway dir>                    (env BIRECORDER_UI_DIST)\n` +
    `  --node <node.exe>                          (env BIRECORDER_NODE)\n` +
    `  --dotnet <dotnet.exe or runtime root>      (env BIRECORDER_DOTNET_ROOT)\n` +
    `  --ffmpeg <ffmpeg.exe>                      (env BIRECORDER_FFMPEG)\n` +
    `  --media <media source root>                (env BIRECORDER_MEDIA_ROOT)\n` +
    `  --output <archive output dir>              (default dist)\n` +
    `  --staging <staging dir>                    (default .staging/BiliRecorder-<version>)\n` +
    `  --license <label=file>                     (repeatable; extra license/notice)\n` +
    `  --upstream-commit <sha>                    (recorded source provenance)\n` +
    `  --core-commit <sha>                        (local Core patch commit)\n` +
    `  --root-commit <sha>                        (explicit root source commit; default: repo HEAD)\n` +
    `  --dotnet-runtime <8.0.x>                   (default highest installed 8.0 runtime)\n`);
}

function parseArgs(argv) {
  const values = { licenses: [] };
  const names = new Map([
    ['--version', 'version'], ['--shell', 'shell'], ['--backend', 'backend'],
    ['--gateway', 'gateway'], ['--ui', 'ui'], ['--node', 'node'], ['--dotnet', 'dotnet'],
    ['--ffmpeg', 'ffmpeg'], ['--media', 'media'], ['--output', 'output'], ['--staging', 'staging'],
    ['--upstream-commit', 'upstreamCommit'], ['--core-commit', 'coreCommit'], ['--root-commit', 'rootCommit'], ['--dotnet-runtime', 'dotnetRuntime'],
  ]);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { usage(); process.exit(0); }
    if (arg === '--license') {
      const value = argv[++i];
      if (!value) throw new Error('--license requires label=file.');
      values.licenses.push(value);
      continue;
    }
    const key = names.get(arg);
    if (!key) throw new Error(`Unknown argument: ${arg}`);
    const value = argv[++i];
    if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value.`);
    values[key] = value;
  }
  return values;
}

function full(value, label) {
  if (!value) throw new Error(`Missing required input: ${label}`);
  const result = path.resolve(value);
  if (!fs.existsSync(result)) throw new Error(`${label} does not exist: ${result}`);
  return result;
}

function directory(value, label) {
  const result = full(value, label);
  if (!fs.statSync(result).isDirectory()) throw new Error(`${label} is not a directory: ${result}`);
  return result;
}

function file(value, label) {
  const result = full(value, label);
  if (!fs.statSync(result).isFile()) throw new Error(`${label} is not a file: ${result}`);
  return result;
}

function sha256(value) {
  return crypto.createHash('sha256').update(fs.readFileSync(value)).digest('hex');
}

function normalizeRuntimeList(value) {
  return value.split(/\r?\n/).map(line => line.replace(/\s*\[[^\]]*\]\s*$/, '').trim()).filter(Boolean).join('\n');
}

function run(command, args, label) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw new Error(`${label} could not start (${command}): ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}: ${(result.stderr || result.stdout || '').trim()}`);
  }
  return (result.stdout || '').trim();
}

function copyTree(source, destination, filter = () => true) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (!filter(entry.name, entry)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed in publish inputs: ${from}`);
    if (entry.isDirectory()) copyTree(from, to, filter);
    else if (entry.isFile()) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); }
    else throw new Error(`Unsupported publish input: ${from}`);
  }
}

function listFiles(root, prefix = '') {
  const result = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`Symbolic link is not packageable: ${path.join(root, entry.name)}`);
    if (entry.isDirectory()) result.push(...listFiles(path.join(root, entry.name), relative));
    else if (entry.isFile()) result.push(relative);
  }
  return result.sort((a, b) => a.localeCompare(b));
}

function addLicense(staging, spec, automatic = []) {
  const split = spec.indexOf('=');
  const label = (split >= 0 ? spec.slice(0, split) : path.basename(spec)).replace(/[^A-Za-z0-9._-]+/g, '-');
  const source = file(split >= 0 ? spec.slice(split + 1) : spec, `License ${label}`);
  const name = `${String(automatic.length + 1).padStart(2, '0')}-${label}${path.extname(source) || '.txt'}`;
  const destination = path.join(staging, 'licenses', name);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  automatic.push({ component: label, file: `licenses/${name}`, sha256: sha256(source) });
}

function licenseSpecs(root, prefix = '') {
  if (!fs.existsSync(root)) return [];
  const result = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) result.push(...licenseSpecs(absolute, relative));
    else if (entry.isFile()) result.push(`${relative}=${absolute}`);
  }
  return result.sort();
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (process.platform !== 'win32') throw new Error('This package is Windows-only; build it on Windows.');
  if (!args.version || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(args.version)) {
    throw new Error('A safe semantic version is required, for example --version 0.3.0.');
  }

  const shell = directory(args.shell || process.env.BIRECORDER_SHELL_PUBLISH, 'Self-contained shell publish (--shell)');
  const backend = directory(args.backend || process.env.BIRECORDER_BACKEND_PUBLISH, 'Framework-dependent backend publish (--backend)');
  const gateway = directory(args.gateway || process.env.BIRECORDER_GATEWAY_ROOT || path.join(projectRoot, 'project/birecorder-gateway'), 'Gateway source root (--gateway)');
  const ui = directory(args.ui || process.env.BIRECORDER_UI_DIST || path.join(projectRoot, 'project/birecorder-ui/dist-gateway'), 'UI dist-gateway (--ui)');
  const media = directory(args.media || process.env.BIRECORDER_MEDIA_ROOT || path.join(projectRoot, 'project/birecorder-media'), 'Media source root (--media)');
  const nodeExe = file(args.node || process.env.BIRECORDER_NODE, 'Node executable (--node)');
  const dotnetInput = full(args.dotnet || process.env.BIRECORDER_DOTNET_ROOT, '.NET executable or runtime root (--dotnet)');
  const dotnetExe = fs.statSync(dotnetInput).isDirectory() ? file(path.join(dotnetInput, 'dotnet.exe'), '.NET host') : dotnetInput;
  const dotnetRoot = path.dirname(dotnetExe);
  const ffmpegExe = file(args.ffmpeg || process.env.BIRECORDER_FFMPEG, 'FFmpeg executable (--ffmpeg)');

  file(path.join(shell, 'BiliRecorder.Shell.exe'), 'Shell executable');
  const shellRuntime = JSON.parse(fs.readFileSync(path.join(shell, 'BiliRecorder.Shell.runtimeconfig.json'), 'utf8'));
  if (!shellRuntime.runtimeOptions?.includedFrameworks?.length) throw new Error('Shell publish is not self-contained (includedFrameworks is missing). Rebuild shell with --self-contained true.');
  file(path.join(backend, 'BililiveRecorder.Cli.dll'), 'Official CLI assembly');
  const cliRuntime = JSON.parse(fs.readFileSync(path.join(backend, 'BililiveRecorder.Cli.runtimeconfig.json'), 'utf8'));
  if (cliRuntime.runtimeOptions?.includedFrameworks?.length) throw new Error('Backend publish must be framework-dependent, not self-contained.');
  file(path.join(gateway, 'gateway.js'), 'Gateway entry script');
  directory(path.join(gateway, 'src'), 'Gateway src');
  file(path.join(gateway, 'BackendHost/bin/Release/net8.0/BackendHost.dll'), 'BackendHost publish');
  file(path.join(ui, 'index.html'), 'UI index.html');
  file(path.join(media, 'media-cli.mjs'), 'Media CLI');
  directory(path.join(dotnetRoot, 'host/fxr'), 'dotnet hostfxr directory');
  for (const framework of ['Microsoft.NETCore.App', 'Microsoft.AspNetCore.App']) {
    const frameworkRoot = path.join(dotnetRoot, 'shared', framework);
    const versions = fs.existsSync(frameworkRoot) ? fs.readdirSync(frameworkRoot).filter(v => /^8\.0\.\d+$/.test(v)).sort((a, b) => {
      const av = a.split('.').map(Number), bv = b.split('.').map(Number);
      return av[2] - bv[2];
    }) : [];
    const selected = args.dotnetRuntime || versions.at(-1);
    if (!selected || !versions.includes(selected)) {
      throw new Error(`Missing required .NET 8 runtime ${framework}${selected ? ` ${selected}` : ''} under ${frameworkRoot}. Supply a complete local runtime root; no download is attempted.`);
    }
    if (!fs.statSync(path.join(frameworkRoot, selected)).isDirectory()) throw new Error(`Invalid .NET runtime directory: ${path.join(frameworkRoot, selected)}`);
  }

  const toolVersions = {
    node: run(nodeExe, ['--version'], 'Node version check'),
    dotnet: normalizeRuntimeList(run(dotnetExe, ['--list-runtimes'], '.NET runtime check')),
    ffmpeg: run(ffmpegExe, ['-version'], 'FFmpeg version check').split(/\r?\n/)[0],
  };
  if (!toolVersions.dotnet.includes('Microsoft.NETCore.App 8.0.') || !toolVersions.dotnet.includes('Microsoft.AspNetCore.App 8.0.')) {
    throw new Error('Packaged dotnet.exe cannot resolve both required .NET 8 runtimes.');
  }

  const output = path.resolve(args.output || path.join(installerRoot, 'dist'));
  const staging = path.resolve(args.staging || path.join(installerRoot, '.staging', `BiliRecorder-${args.version}`));
  if (staging === path.parse(staging).root || staging === installerRoot || staging === projectRoot) throw new Error(`Unsafe staging path: ${staging}`);
  fs.mkdirSync(output, { recursive: true });
  if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });

  copyTree(shell, path.join(staging, 'app/birecorder-shell'), name =>
    !name.endsWith('.pdb') && !/^MockGateway(?:\.|$)/i.test(name));
  fs.renameSync(path.join(staging, 'app/birecorder-shell/BiliRecorder.Shell.exe'), path.join(staging, 'app/birecorder-shell/birecorder-shell.exe'));
  const brandRoot = path.join(projectRoot, 'project/birecorder-brand/assets');
  fs.mkdirSync(path.join(staging, 'brand'), { recursive: true });
  for (const name of ['app.svg', 'app.ico', 'favicon.svg']) {
    if (fs.existsSync(path.join(brandRoot, name))) fs.copyFileSync(path.join(brandRoot, name), path.join(staging, 'brand', name));
  }
  for (const size of [16, 24, 32, 40, 48, 64, 128, 256]) fs.copyFileSync(path.join(brandRoot, 'png', `app-${size}.png`), path.join(staging, 'brand', `app-${size}.png`));
  fs.copyFileSync(path.join(brandRoot, 'app.ico'), path.join(staging, 'app.ico'));
  copyTree(gateway, path.join(staging, 'app/birecorder-gateway'), (name, entry) =>
    !['node_modules', 'test', 'tests', 'obj', '.runtime', 'scripts'].includes(name) && !name.endsWith('.pdb'));
  copyTree(ui, path.join(staging, 'app/birecorder-ui/dist-gateway'));
  copyTree(backend, path.join(staging, 'app/backend'), name => !name.endsWith('.pdb'));
  copyTree(media, path.join(staging, 'app/birecorder-media'), name => !['runtime', 'test', 'node_modules'].includes(name));
  fs.mkdirSync(path.join(staging, 'runtime'), { recursive: true });
  fs.copyFileSync(nodeExe, path.join(staging, 'runtime/node.exe'));
  fs.copyFileSync(dotnetExe, path.join(staging, 'runtime/dotnet.exe'));
  copyTree(path.dirname(ffmpegExe), path.join(staging, 'runtime/ffmpeg'));
  copyTree(path.join(dotnetRoot, 'host'), path.join(staging, 'runtime/host'));
  for (const item of ['LICENSE.txt', 'ThirdPartyNotices.txt']) {
    if (fs.existsSync(path.join(dotnetRoot, item))) fs.copyFileSync(path.join(dotnetRoot, item), path.join(staging, 'runtime', item));
  }
  for (const framework of ['Microsoft.NETCore.App', 'Microsoft.AspNetCore.App']) {
    const selected = args.dotnetRuntime || fs.readdirSync(path.join(dotnetRoot, 'shared', framework)).filter(v => /^8\.0\.\d+$/.test(v)).sort((a, b) => {
      const av = a.split('.').map(Number), bv = b.split('.').map(Number); return av[2] - bv[2];
    }).at(-1);
    const source = path.join(dotnetRoot, 'shared', framework);
    const destination = path.join(staging, 'runtime/shared', framework);
    fs.mkdirSync(destination, { recursive: true });
    copyTree(path.join(source, selected), path.join(destination, selected));
  }
  for (const script of fs.readdirSync(installerRoot).filter(name => name.endsWith('.ps1'))) {
    fs.copyFileSync(path.join(installerRoot, script), path.join(staging, script));
  }

  const licenses = [];
  for (const spec of [...licenseSpecs(path.join(projectRoot, 'licenses')), ...args.licenses]) addLicense(staging, spec, licenses);
  for (const [label, candidate] of [
    ['dotnet', path.join(dotnetRoot, 'LICENSE.txt')],
    ['dotnet-third-party', path.join(dotnetRoot, 'ThirdPartyNotices.txt')],
    ['ffmpeg', path.join(path.dirname(ffmpegExe), 'LICENSE')],
    ['upstream', path.join(projectRoot, 'project/BililiveRecorder/LICENSE')],
  ]) {
    if (fs.existsSync(candidate)) addLicense(staging, `${label}=${candidate}`, licenses);
  }
  const notices = [
    'BiliRecorder third-party notices',
    `Package version: ${args.version}`,
    'This file is an inventory, not a replacement for the accompanying license texts.',
    `Node: ${toolVersions.node}; license: https://nodejs.org/en/about/open-source-license`,
    `FFmpeg: ${toolVersions.ffmpeg}; build-specific license text should be supplied with --license.`,
    'WebView2 SDK/runtime: Microsoft Edge WebView2; https://www.microsoft.com/web/webview2/',
    'Official BililiveRecorder core: GPL-3.0; baseline v2.20.0.',
    `Upstream commit: ${args.upstreamCommit || 'not supplied'}`,
    ...licenses.map(item => `- ${item.component}: ${item.file} (SHA-256 ${item.sha256})`),
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(staging, 'licenses/THIRD_PARTY_NOTICES.txt'), notices, 'utf8');

  const files = listFiles(staging);
  const hashes = {};
  let totalBytes = 0;
  for (const relative of files) {
    const absolute = path.join(staging, relative);
    const size = fs.statSync(absolute).size;
    totalBytes += size;
    hashes[relative] = { sha256: sha256(absolute), size };
  }
  fs.writeFileSync(path.join(staging, 'sha256.json'), JSON.stringify({ algorithm: 'SHA256', generatedUtc: new Date().toISOString(), files: hashes }, null, 2) + '\n', 'utf8');
  const manifest = {
    schemaVersion: 1,
    product: 'BiliRecorder',
    version: args.version,
    platform: 'win-x64',
    builtUtc: new Date().toISOString(),
    entrypoint: 'app/birecorder-shell/birecorder-shell.exe',
    packageFileCount: files.length + 2,
    uncompressedBytes: totalBytes + fs.statSync(path.join(staging, 'sha256.json')).size,
    requirements: { nodeMajor: 20, dotnet: '8.0', webView2: 'read-only detection; never downloaded by installer' },
    upstream: { repository: 'https://github.com/BililiveRecorder/BililiveRecorder', tag: 'v2.20.0', commit: args.upstreamCommit || null },
    sourceCommits: { root: args.rootCommit || run('git', ['-C', projectRoot, 'rev-parse', 'HEAD'], 'Root source commit').trim(), core: args.coreCommit || null },
    toolVersions,
    inputs: [
      { component: 'shell', sha256: sha256(path.join(shell, 'BiliRecorder.Shell.exe')) },
      { component: 'backend', sha256: sha256(path.join(backend, 'BililiveRecorder.Cli.dll')) },
      { component: 'gateway', sha256: sha256(path.join(gateway, 'gateway.js')) },
      { component: 'ui', sha256: sha256(path.join(ui, 'index.html')) },
      { component: 'node', sha256: sha256(nodeExe) },
      { component: 'dotnet', sha256: sha256(dotnetExe), runtimeVersion: args.dotnetRuntime || 'highest local 8.0.x' },
      { component: 'ffmpeg', sha256: sha256(ffmpegExe) },
    ],
  };
  fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  manifest.uncompressedBytes = totalBytes + fs.statSync(path.join(staging, 'sha256.json')).size + fs.statSync(path.join(staging, 'manifest.json')).size;
  fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  const base = path.join(output, `BiliRecorder-${args.version}-win-x64`);
  const zipPath = `${base}.zip`;
  const tarPath = `${base}.tar`;
  for (const archive of [zipPath, tarPath]) if (fs.existsSync(archive)) fs.rmSync(archive);
  const zipCommand = '& { param($source,$destination) Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($source,$destination,[IO.Compression.CompressionLevel]::Optimal,$false) }';
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', zipCommand, staging, zipPath], 'ZIP creation');
  const tarVersion = run('tar', ['--version'], 'TAR version check');
  const tarArgs = tarVersion.includes('GNU tar') ? ['--force-local', '-cf', tarPath, '-C', staging, '.'] : ['-cf', tarPath, '-C', staging, '.'];
  run('tar', tarArgs, 'TAR creation');
  console.log(JSON.stringify({ status: 'PASS', version: args.version, staging, zip: zipPath, tar: tarPath, files: manifest.packageFileCount, uncompressedBytes: manifest.uncompressedBytes, zipSha256: sha256(zipPath), tarSha256: sha256(tarPath) }, null, 2));
} catch (error) {
  console.error(`PACKAGE FAILED: ${error.stack || error.message}`);
  process.exitCode = 1;
}
