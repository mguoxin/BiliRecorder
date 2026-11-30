#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(projectRoot, '../..');
const publishRoot = path.join(repoRoot, 'artifacts', 'setup', 'publish');
const buildRoot = path.join(repoRoot, 'artifacts', 'setup', 'build');
const outputRoot = path.join(repoRoot, 'artifacts', 'setup');
const finalPath = path.join(repoRoot, 'final-delivery', 'BiliRecorder-Setup-0.5.1.exe');
const packagePath = path.join(repoRoot, 'final-delivery', 'BiliRecorder-0.5.1-win-x64.zip');
const logPath = path.join(repoRoot, 'research', 'stage-9', 'release-audit', 'setup-051-build.json');
const localDotnet = path.join(repoRoot, 'experiments', 'tools', 'dotnet', 'dotnet.exe');
const dotnet = process.env.DOTNET_EXE || (fs.existsSync(localDotnet) ? localDotnet : 'dotnet');

function run(command, args) {
  const result = spawnSync(command, args, { cwd: repoRoot, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status}):\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

fs.mkdirSync(publishRoot, { recursive: true });
fs.mkdirSync(outputRoot, { recursive: true });
fs.mkdirSync(path.dirname(logPath), { recursive: true });
fs.mkdirSync(path.dirname(finalPath), { recursive: true });
if (!fs.existsSync(packagePath)) throw new Error(`Package not found: ${packagePath}`);

const stdout = run(dotnet, [
  'publish', path.join(projectRoot, 'BiliRecorder.Setup.csproj'),
  '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true',
  '-p:PublishSingleFile=true', '-p:DebugType=None', '-p:DebugSymbols=false',
  '-o', publishRoot, '--artifacts-path', buildRoot,
]);

const publishedExe = path.join(publishRoot, 'BiliRecorder.Setup.exe');
if (!fs.existsSync(publishedExe)) throw new Error(`Published setup executable not found: ${publishedExe}`);
if (fs.existsSync(finalPath)) fs.rmSync(finalPath);
fs.copyFileSync(publishedExe, finalPath);
const payload = fs.readFileSync(packagePath);
const footer = Buffer.alloc(16);
footer.writeBigUInt64LE(BigInt(payload.length), 0);
footer.write('BRECSET1', 8, 'ascii');
fs.appendFileSync(finalPath, payload);
fs.appendFileSync(finalPath, footer);

const report = {
  status: 'PASS',
  generatedUtc: new Date().toISOString(),
  version: '0.5.1',
  executable: finalPath,
  bytes: fs.statSync(finalPath).size,
  sha256: sha256(finalPath),
  embeddedPackage: packagePath,
  embeddedPackageBytes: payload.length,
  embeddedPackageSha256: sha256(packagePath),
  dotnet,
  publishStdout: stdout.trim(),
};
fs.writeFileSync(logPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
