#!/usr/bin/env node
// Build the BiliRecorder Windows portable package (no installer, no TAR, no downloads).
// Usage:
//   node scripts/build-portable.mjs [--version 0.8.3] [--shell <publish>] [--backend <publish>]
//     [--gateway <root>] [--ui <dist-gateway>] [--media <root>] [--runtime <runtime root>]
//     [--output <portable dir>] [--zip <zip path>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptsRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsRoot, '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`${name} requires a value`);
  return args[i + 1];
};
const version = opt('--version', '0.8.3');
const shell = path.resolve(opt('--shell', path.join(repoRoot, 'artifacts/release-v0.8.3-20261229/build/shell')));
const backend = path.resolve(opt('--backend', path.join(repoRoot, 'artifacts/release-v0.8.3-20261229/build/backend')));
const gateway = path.resolve(opt('--gateway', path.join(repoRoot, 'project/birecorder-gateway')));
const ui = path.resolve(opt('--ui', path.join(repoRoot, 'project/birecorder-ui/dist-gateway')));
const media = path.resolve(opt('--media', path.join(repoRoot, 'project/birecorder-media')));
const runtime = path.resolve(opt('--runtime', path.join(repoRoot, 'artifacts/release-v0.8.3-20261229/build/runtime')));
const outDir = path.resolve(opt('--output', path.join(repoRoot, `release/v${version}-portable/BiliRecorder-V${version}-Portable`)));
const zipPath = path.resolve(opt('--zip', path.join(repoRoot, `release/v${version}-portable/BiliRecorder-V${version}-Portable.zip`)));

for (const [label, dir] of [['shell', shell], ['backend', backend], ['gateway', gateway], ['ui', ui], ['media', media], ['runtime', runtime]]) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`missing ${label} directory: ${dir}`);
}
if (outDir === repoRoot || outDir === path.parse(outDir).root) throw new Error('unsafe output directory');
if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(path.dirname(zipPath), { recursive: true });

function copyTree(src, dst, filter = () => false) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (filter(entry.name, entry)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyTree(s, d, filter);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}
function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function git(dir, gitArgs) {
  const r = spawnSync('git', ['-C', dir, ...gitArgs], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : 'unknown';
}

// 1. Real desktop shell at the portable root, renamed to the user-facing entry point.
copyTree(shell, outDir, name => name.endsWith('.pdb') || /^MockGateway(?:\.|$)/i.test(name));
const shellExe = path.join(outDir, 'BiliRecorder.Shell.exe');
if (!fs.existsSync(shellExe)) throw new Error('shell publish is missing BiliRecorder.Shell.exe');
fs.renameSync(shellExe, path.join(outDir, 'BiliRecorder.exe'));
fs.writeFileSync(path.join(outDir, 'portable.flag'), 'BiliRecorder portable layout v1\n', 'utf8');

// 2. Application components, same relative layout expected by the shell/gateway.
copyTree(gateway, path.join(outDir, 'birecorder-gateway'), name =>
  ['node_modules', 'test', 'tests', 'obj', '.runtime', 'scripts'].includes(name) || name.endsWith('.pdb'));
copyTree(ui, path.join(outDir, 'birecorder-ui/dist-gateway'));
copyTree(backend, path.join(outDir, 'backend'), name => name.endsWith('.pdb'));
copyTree(media, path.join(outDir, 'birecorder-media'), name =>
  ['runtime', 'test', 'tests', 'node_modules'].includes(name));

// 3. Private runtimes (Node, .NET 10, FFmpeg) so no global dev toolchain is required.
fs.mkdirSync(path.join(outDir, 'runtime'), { recursive: true });
fs.copyFileSync(path.join(runtime, 'node.exe'), path.join(outDir, 'runtime/node.exe'));
fs.copyFileSync(path.join(runtime, 'dotnet.exe'), path.join(outDir, 'runtime/dotnet.exe'));
copyTree(path.join(runtime, 'ffmpeg'), path.join(outDir, 'runtime/ffmpeg'));
if (fs.existsSync(path.join(runtime, 'host'))) copyTree(path.join(runtime, 'host'), path.join(outDir, 'runtime/host'));
for (const item of ['LICENSE.txt', 'ThirdPartyNotices.txt']) {
  if (fs.existsSync(path.join(runtime, item))) fs.copyFileSync(path.join(runtime, item), path.join(outDir, 'runtime', item));
}
for (const framework of ['Microsoft.NETCore.App', 'Microsoft.AspNetCore.App']) {
  const srcRoot = path.join(runtime, 'shared', framework);
  if (!fs.existsSync(srcRoot)) throw new Error(`runtime missing ${framework}`);
  const selected = fs.readdirSync(srcRoot).filter(v => /^10\.0\.\d+$/.test(v)).sort((a, b) => Number(a.split('.')[2]) - Number(b.split('.')[2])).at(-1);
  if (!selected) throw new Error(`runtime missing 10.0 build for ${framework}`);
  copyTree(path.join(srcRoot, selected), path.join(outDir, 'runtime/shared', framework, selected));
}

// 4. Brand assets, license material, portable documentation and config template.
const brandRoot = path.join(repoRoot, 'project/birecorder-brand/assets');
if (fs.existsSync(brandRoot)) {
  fs.mkdirSync(path.join(outDir, 'brand'), { recursive: true });
  for (const name of ['app.svg', 'app.ico', 'favicon.svg']) if (fs.existsSync(path.join(brandRoot, name))) fs.copyFileSync(path.join(brandRoot, name), path.join(outDir, 'brand', name));
  for (const size of [16, 24, 32, 40, 48, 64, 128, 256]) {
    const p = path.join(brandRoot, 'png', `app-${size}.png`);
    if (fs.existsSync(p)) fs.copyFileSync(p, path.join(outDir, 'brand', `app-${size}.png`));
  }
  if (fs.existsSync(path.join(brandRoot, 'app.ico'))) fs.copyFileSync(path.join(brandRoot, 'app.ico'), path.join(outDir, 'app.ico'));
}
if (fs.existsSync(path.join(repoRoot, 'licenses'))) copyTree(path.join(repoRoot, 'licenses'), path.join(outDir, 'licenses'), name => name === 'inventories');
fs.writeFileSync(path.join(outDir, 'portable-config.example.json'), JSON.stringify({
  _comment: '复制为 portable-config.json 并修改 dataDir 可自定义数据目录；可用绝对路径或相对于 BiliRecorder.exe 的路径。也可使用 --data-dir <目录> 或环境变量 BILIRECORDER_PORTABLE_DATA_DIR。',
  dataDir: 'data'
}, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(outDir, 'README-Portable.txt'), [
  `BiliRecorder ${version} 便携版`,
  '',
  '1. 将整个目录解压到任意可写目录，双击 BiliRecorder.exe 即可使用。',
  '2. 无需安装、无需管理员权限、无需开发工具；内置 Node.js、.NET 10 与 FFmpeg。',
  '3. 界面使用系统 Microsoft Edge WebView2 Runtime；缺失时程序会弹出明确提示和官方安装链接，不会静默退出。',
  '4. 默认数据位置：<解压目录>\\data（runtime、logs、recordings、数据库等）。若解压目录不可写，自动回退到 %LOCALAPPDATA%\\BiliRecorder\\Portable-0.8.3\\data（若存在 0.8.2 回退目录则兼容复用）。',
  '5. 自定义数据位置（任选其一）：命令行 BiliRecorder.exe --data-dir D:\\BiliRecorderData；或将 portable-config.example.json 复制为 portable-config.json 并修改 dataDir；或设置环境变量 BILIRECORDER_PORTABLE_DATA_DIR。',
  '6. 便携版使用独立数据目录与独立单实例键，不与安装版或其他实例共享数据。修改数据位置前请先退出程序；请自行备份数据目录。',
  '7. 本便携版不包含安装器，不写入注册表，不创建快捷方式，不自动启动。',
  '8. 许可证与第三方声明见 licenses 目录。真实 B 站账号录制需要用户自行授权并在界面内操作。',
  ''
].join('\r\n'), 'utf8');

// 5. Integrity manifest for the extracted app.
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.isFile() && path.relative(outDir, p).replace(/\\/g, '/') !== 'portable-sha256.txt') files.push(p);
  }
}
walk(outDir);
let totalBytes = 0;
const lines = [];
for (const p of files.sort()) {
  totalBytes += fs.statSync(p).size;
  lines.push(`${sha256(p)}  ${path.relative(outDir, p).replace(/\\/g, '/')}`);
}
fs.writeFileSync(path.join(outDir, 'portable-sha256.txt'), lines.join('\n') + '\n', 'utf8');
const manifest = {
  schemaVersion: 1,
  product: 'BiliRecorder',
  edition: 'Portable',
  version,
  platform: 'win-x64',
  builtUtc: new Date().toISOString(),
  entrypoint: 'BiliRecorder.exe',
  sourceCommits: { root: git(repoRoot, ['rev-parse', 'HEAD']), core: git(path.join(repoRoot, 'project/BililiveRecorder'), ['rev-parse', 'HEAD']), upstream: 'a27640a33bcc35e09c76111c14e1d3627805e483' },
  fileCount: files.length,
  bytes: totalBytes,
  runtimeDependency: 'Microsoft Edge WebView2 Runtime (system, checked at startup with official download guidance)',
  packagedRuntime: ['node.exe', 'dotnet.exe (10.0)', 'ffmpeg.exe']
};
fs.writeFileSync(path.join(outDir, 'portable-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
// Include the manifest in the checksum list too.
lines.push(`${sha256(path.join(outDir, 'portable-manifest.json'))}  portable-manifest.json`);
fs.writeFileSync(path.join(outDir, 'portable-sha256.txt'), lines.join('\n') + '\n', 'utf8');

// 6. ZIP containing the single top-level directory.
if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
const psQuote = s => "'" + s.replace(/'/g, "''") + "'";
const ps = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory(${psQuote(outDir)},${psQuote(zipPath)},[IO.Compression.CompressionLevel]::Optimal,$true)`;
const zip = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 600000 });
if (zip.status !== 0) throw new Error(`ZIP creation failed: ${zip.stderr || zip.stdout}`);
if (!fs.existsSync(zipPath) || fs.statSync(zipPath).size < 1024 * 1024) throw new Error(`ZIP creation produced invalid archive: ${fs.existsSync(zipPath) ? fs.statSync(zipPath).size : 'missing'}`);
const zipSha = sha256(zipPath);
fs.writeFileSync(`${zipPath}.sha256`, `${zipSha}  ${path.basename(zipPath)}\n`, 'utf8');
const result = { status: 'PASS', version, portableDirectory: outDir, exe: path.join(outDir, 'BiliRecorder.exe'), zip: zipPath, zipBytes: fs.statSync(zipPath).size, zipSha256: zipSha, fileCount: manifest.fileCount, bytes: totalBytes, sourceCommits: manifest.sourceCommits };
console.log(JSON.stringify(result, null, 2));