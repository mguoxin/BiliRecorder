#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const upstreamRoot = path.join(repoRoot, 'project', 'BililiveRecorder');
const staging = path.join(repoRoot, 'artifacts', 'source-bundle', 'BiliRecorder-0.5.1-source');
const output = path.join(repoRoot, 'final-delivery', 'BiliRecorder-0.5.1-source-setup.zip');
const reportPath = path.join(repoRoot, 'research', 'stage-9', 'release-audit', 'final-source-setup-bundle.json');
const expected = {
  upstream: '7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8',
  webui: '08fd0be31c7d4a496f9202199ff3b4a9e05e8d56',
  testData: '28aa6c68ae6abf3242e42db703ef1676ecbb22fd',
};

function run(command, args, cwd = repoRoot) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (${result.status}):\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function git(args, cwd = repoRoot) {
  return run('git', args, cwd);
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function walk(root, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(root, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed in source bundles: ${absolute}`);
    if (entry.isDirectory()) files.push(...walk(absolute, relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files.sort((a, b) => a.localeCompare(b));
}

function archive(repo, destination, label, paths = []) {
  const tarPath = path.join(repoRoot, 'artifacts', 'source-bundle', `${label}.tar`);
  const args = ['archive', '--format=tar', '-o', tarPath, 'HEAD'];
  if (paths.length) args.push('--', ...paths);
  git(args, repo);
  fs.mkdirSync(destination, { recursive: true });
  const tarVersion = run('tar', ['--version'], repo);
  const localArgs = tarVersion.includes('GNU tar') ? ['--force-local'] : [];
  const tarArgument = path.relative(repo, tarPath).replace(/\\/g, '/');
  const destinationArgument = path.relative(repo, destination).replace(/\\/g, '/');
  run('tar', [...localArgs, '-xf', tarArgument, '-C', destinationArgument], repo);
  fs.rmSync(tarPath, { force: true });
}

function requireClean(repo, paths = []) {
  const args = ['status', '--porcelain', '--untracked-files=no'];
  if (paths.length) args.push('--', ...paths);
  const status = git(args, repo).trim();
  if (status) throw new Error(`Tracked source changes must be committed before bundling ${repo}:\n${status}`);
}

function scan(files) {
  const credentialRules = [
    { name: 'private-key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { name: 'sessdata-value', pattern: /SESSDATA\s*[=:]\s*["']?(?!placeholder|example|test-|redacted|<)[A-Za-z0-9_%+-]{16,}/i },
    { name: 'bili-jct-value', pattern: /bili_jct\s*[=:]\s*["']?(?!placeholder|example|test-|redacted|<)[A-Za-z0-9_%+-]{16,}/i },
    { name: 'github-token', pattern: /gh[pousr]_[A-Za-z0-9]{20,}/ },
    { name: 'aws-access-key', pattern: /AKIA[0-9A-Z]{16}/ },
  ];
  const localPathPattern = /C:[/\\]Users[/\\][^/\\\s"']+/i;
  const findings = [];
  const developerPaths = [];
  let scannedTextFiles = 0;
  let skippedLarge = 0;
  for (const relative of files) {
    const absolute = path.join(staging, relative);
    if (fs.statSync(absolute).size > 2 * 1024 * 1024) {
      skippedLarge += 1;
      continue;
    }
    const buffer = fs.readFileSync(absolute);
    if (buffer.includes(0)) continue;
    const text = buffer.toString('utf8');
    scannedTextFiles += 1;
    for (const rule of credentialRules) {
      const match = text.match(rule.pattern);
      if (!match) continue;
      if ((rule.name === 'sessdata-value' || rule.name === 'bili-jct-value') && /test|fake|dummy|placeholder|example|redacted/i.test(match[0])) continue;
      findings.push({ file: relative, rule: rule.name });
    }
    if (localPathPattern.test(text)) developerPaths.push(relative);
  }
  return {
    generatedUtc: new Date().toISOString(),
    files: files.length,
    scannedTextFiles,
    skippedLarge,
    credentialFindings: findings,
    developerPathFiles: [...new Set(developerPaths)],
    status: findings.length || developerPaths.length ? 'FAIL' : 'PASS',
  };
}

try {
  const rootCommit = git(['rev-parse', 'HEAD']).trim();
  const rootBranch = git(['branch', '--show-current']).trim();
  const upstreamCommit = git(['rev-parse', 'HEAD'], upstreamRoot).trim();
  const upstreamBranch = git(['branch', '--show-current'], upstreamRoot).trim();
  const webuiCommit = git(['rev-parse', 'HEAD'], path.join(upstreamRoot, 'webui', 'source')).trim();
  const testDataCommit = git(['rev-parse', 'HEAD'], path.join(upstreamRoot, 'test', 'data')).trim();
  if (upstreamCommit !== expected.upstream || webuiCommit !== expected.webui || testDataCommit !== expected.testData) {
    throw new Error('Upstream or submodule revisions do not match the approved 0.5.1 baseline.');
  }

  const projectSources = git(['ls-tree', '-d', '--name-only', 'HEAD', 'project/'])
    .split(/\r?\n/)
    .filter(name => path.posix.basename(name).startsWith('birecorder-'));
  const included = [
    '.gitignore', 'LICENSE', 'NOTICE.md', 'README.md', 'SECURITY.md',
    'assets', 'docs', 'licenses', 'scripts', 'src', 'tests', 'third-party', 'upstream',
    ...projectSources,
  ].filter(name => name && git(['cat-file', '-e', `HEAD:${name}`], repoRoot) !== undefined);
  requireClean(repoRoot, included);
  requireClean(upstreamRoot);
  requireClean(path.join(upstreamRoot, 'webui', 'source'));
  requireClean(path.join(upstreamRoot, 'test', 'data'));

  fs.mkdirSync(path.dirname(staging), { recursive: true });
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  if (fs.existsSync(output)) {
    const history = path.join(repoRoot, 'final-delivery', 'history', `BiliRecorder-0.5.1-source-setup-${Date.now()}.zip`);
    fs.mkdirSync(path.dirname(history), { recursive: true });
    fs.copyFileSync(output, history);
    fs.rmSync(output, { force: true });
  }

  archive(repoRoot, staging, 'root', included);
  for (const relative of [
    'docs/ACCEPTANCE_MATRIX.md',
    'docs/DECISIONS.md',
    'docs/DEVELOPMENT_AUTHORIZATION.md',
    'docs/DEVELOPMENT_PLAN.md',
    'docs/PROJECT_OVERVIEW.md',
    'docs/ROADMAP.md',
  ]) fs.rmSync(path.join(staging, relative), { force: true });
  const historicalNpmUi = path.join(staging, 'tests', 'stage-2', 'npm-ui');
  if (fs.existsSync(historicalNpmUi)) {
    for (const name of fs.readdirSync(historicalNpmUi)) {
      if (name.startsWith('npm-final-') && name !== 'npm-final-ui-regression.mjs') {
        fs.rmSync(path.join(historicalNpmUi, name), { recursive: true, force: true });
      }
    }
  }
  fs.rmSync(path.join(staging, 'tests', 'stage-3', 'installer', 'results'), { recursive: true, force: true });
  archive(upstreamRoot, path.join(staging, 'project', 'BililiveRecorder'), 'upstream');
  archive(path.join(upstreamRoot, 'webui', 'source'), path.join(staging, 'project', 'BililiveRecorder', 'webui', 'source'), 'webui');
  archive(path.join(upstreamRoot, 'test', 'data'), path.join(staging, 'project', 'BililiveRecorder', 'test', 'data'), 'test-data');

  const manifest = {
    schemaVersion: 1,
    product: 'BiliRecorder',
    version: '0.5.1',
    generatedUtc: new Date().toISOString(),
    root: { repository: 'BiliRecorder', branch: rootBranch, commit: rootCommit },
    upstream: {
      repository: 'https://github.com/BililiveRecorder/BililiveRecorder',
      branch: upstreamBranch,
      commit: upstreamCommit,
      baselineTag: 'v2.20.0',
      baselineCommit: 'a27640a33bcc35e09c76111c14e1d3627805e483',
    },
    submodules: {
      webui: { path: 'webui/source', commit: webuiCommit },
      testData: { path: 'test/data', commit: testDataCommit },
    },
    exclusions: ['final-delivery', 'release', 'research', 'artifacts', 'experiments', 'archives', '.git', 'build output', 'dependency caches', 'user recordings', 'historical test result snapshots', 'internal agent instructions and planning/decision documents'],
  };
  const manifestMarkdown = `# BiliRecorder 0.5.1 Corresponding Source candidate\n\n` +
    `This snapshot is generated from exact Git commits and contains source, build scripts, tests, technical documentation, assets, and licenses. It excludes build output, dependency caches, runtime tokens, user recordings, historical test result snapshots, internal agent instructions and planning/decision documents, release binaries, release checksum documents, and developer .git directories.\n\n` +
    `## Source commits\n\n` +
    `- BiliRecorder root repository: \`${rootCommit}\` on \`${rootBranch}\`\n` +
    `- BililiveRecorder upstream repository: \`${upstreamCommit}\` on \`${upstreamBranch}\`\n` +
    `- Upstream baseline tag: \`v2.20.0\`\n` +
    `- Upstream baseline commit: \`a27640a33bcc35e09c76111c14e1d3627805e483\`\n` +
    `- WebUI submodule: \`${webuiCommit}\`\n` +
    `- test-data submodule: \`${testDataCommit}\`\n\n` +
    `## Layout\n\n` +
    `- \`project/birecorder-*\`: BiliRecorder-added source, including the graphical installer.\n` +
    `- \`project/BililiveRecorder\`: official source plus local Core patches.\n` +
    `- \`project/BililiveRecorder/webui/source\`: official WebUI submodule.\n` +
    `- \`project/BililiveRecorder/test/data\`: official test-data submodule.\n` +
    `- \`assets/\`, \`docs/\`, \`scripts/\`, \`licenses/\`, \`tests/\`: resources, documentation, tools, licenses, and tests.\n\n` +
    `Release binaries, release notes, screenshots, and checksum manifests are distributed separately in \`final-delivery/\` and \`release/\`.\n\n` +
    `## Build\n\n` +
    `See \`docs/BUILD.md\`. Public distribution still requires a clean-machine rebuild, professional secret scanning of the public repository history, exact FFmpeg Corresponding Source or a compliant written offer, complete notice review, and legal review where required.\n`;
  fs.writeFileSync(path.join(staging, 'SOURCE_MANIFEST.md'), manifestMarkdown, 'utf8');

  const filesBeforeJson = walk(staging);
  const fileHashes = {};
  for (const relative of filesBeforeJson) {
    const absolute = path.join(staging, relative);
    fileHashes[relative] = { sha256: sha256(absolute), size: fs.statSync(absolute).size };
  }
  manifest.fileCount = filesBeforeJson.length + 1;
  manifest.files = fileHashes;
  fs.writeFileSync(path.join(staging, 'SOURCE_MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const files = walk(staging);
  const scanResult = scan(files);
  if (scanResult.status !== 'PASS') {
    const failedReport = { status: 'FAIL', generatedUtc: new Date().toISOString(), output, rootCommit, upstreamCommit, webuiCommit, testDataCommit, fileCount: files.length, scan: scanResult };
    fs.writeFileSync(reportPath, `${JSON.stringify(failedReport, null, 2)}\n`, 'utf8');
    throw new Error(`Source bundle scan failed: ${JSON.stringify(scanResult)}`);
  }

  const zipCommand = '& { param($source,$destination) Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($source,$destination,[IO.Compression.CompressionLevel]::Optimal,$false) }';
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', zipCommand, staging, output], repoRoot);
  const report = {
    status: 'PASS',
    generatedUtc: new Date().toISOString(),
    output,
    bytes: fs.statSync(output).size,
    sha256: sha256(output),
    rootCommit,
    upstreamCommit,
    webuiCommit,
    testDataCommit,
    fileCount: files.length,
    scan: scanResult,
  };
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  const report = {
    status: 'FAIL',
    generatedUtc: new Date().toISOString(),
    output,
    error: error.stack || String(error),
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.error(error);
  process.exitCode = 1;
}
