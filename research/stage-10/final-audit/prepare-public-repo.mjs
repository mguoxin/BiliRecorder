import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const repo = process.cwd();
const sourceZip = path.join(repo, 'final-delivery', 'BiliRecorder-0.5.1-source-setup.zip');
const destination = path.join(repo, 'artifacts', 'github-release', 'BiliRecorder');
const releaseSource = path.join(repo, 'release', '0.5.1');
const identity = ['-c', 'user.name=BiliRecorder Release Agent', '-c', 'user.email=release@local.invalid'];

function run(command, args, cwd = repo) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0 && !(command === 'unzip' && result.status === 1)) {
    throw new Error(`${command} ${args.join(' ')} failed (${result.status}):\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

if (fs.existsSync(destination)) throw new Error(`Destination already exists: ${destination}`);
fs.mkdirSync(path.dirname(destination), { recursive: true });
run('unzip', ['-q', sourceZip, '-d', destination]);
const releaseDestination = path.join(destination, 'release', '0.5.1');
fs.mkdirSync(releaseDestination, { recursive: true });
for (const name of ['README.md', 'RELEASE_NOTES.md', 'GITHUB_RELEASE.md', 'UPLOAD_MANIFEST.md', 'FILE_MANIFEST.md', 'UPSTREAM_AND_MODIFICATIONS.md', 'assets', 'screenshots']) {
  const source = path.join(releaseSource, name);
  if (!fs.existsSync(source)) continue;
  fs.cpSync(source, path.join(releaseDestination, name), { recursive: true });
}
run('git', ['init', '-b', 'main'], destination);
run('git', [...identity, 'add', '-f', '.'], destination);
run('git', [...identity, 'commit', '-m', 'Import BiliRecorder 0.5.1 corresponding source'], destination);
run('git', [...identity, 'tag', '-a', 'v0.5.1', '-m', 'BiliRecorder 0.5.1'], destination);
const commit = run('git', ['rev-parse', 'HEAD'], destination).trim();
const tree = run('git', ['rev-parse', 'HEAD^{tree}'], destination).trim();
const files = run('git', ['ls-files'], destination).split(/\r?\n/).filter(Boolean);
const report = { status: 'PASS', destination, commit, tree, files: files.length, sourceZip, sourceZipSha256: crypto.createHash('sha256').update(fs.readFileSync(sourceZip)).digest('hex') };
fs.writeFileSync(path.join(repo, 'research', 'stage-10', 'final-audit', 'public-repo-import.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(report, null, 2));
