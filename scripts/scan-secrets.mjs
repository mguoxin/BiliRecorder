#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const cwdIndex = args.indexOf('--cwd');
const root = path.resolve(cwdIndex >= 0 ? args[cwdIndex + 1] : process.cwd());
const output = cwdIndex >= 0
  ? (args[cwdIndex + 2] || 'release/0.5.1/security-scan.json')
  : (args[0] || 'release/0.5.1/security-scan.json');
const rules = [
  { name: 'private-key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'sessdata-value', pattern: /SESSDATA\s*[=:]\s*["']?(?!placeholder|example|test-|redacted|<)[A-Za-z0-9_%+-]{16,}/i },
  { name: 'bili-jct-value', pattern: /bili_jct\s*[=:]\s*["']?(?!placeholder|example|test-|redacted|<)[A-Za-z0-9_%+-]{16,}/i },
  { name: 'github-token', pattern: /gh[pousr]_[A-Za-z0-9]{20,}/ },
  { name: 'aws-access-key', pattern: /AKIA[0-9A-Z]{16}/ },
];
const historyPatterns = [
  '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----',
  'SESSDATA[[:space:]]*[=:]',
  'bili_jct[[:space:]]*[=:]',
  'gh[pousr]_[A-Za-z0-9]{20,}',
  'AKIA[0-9A-Z]{16}',
];
const privacyHistoryPattern = 'C:[/\\\\]Users[/\\\\]';
const privacyRule = { name: 'local-user-path', pattern: /C:[/\\]Users[/\\][^/\\\s"']+/i };
const textExtensions = new Set(['.js', '.mjs', '.cjs', '.ts', '.vue', '.cs', '.ps1', '.json', '.md', '.txt', '.html', '.css', '.xml', '.config', '.yml', '.yaml', '.gitignore', '.env', '.example']);
const findings = [];
const privacy = [];
let scannedFiles = 0;
let skippedLarge = 0;

function git(argsValue, options = {}) {
  const result = spawnSync('git', argsValue, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) throw new Error(`git ${argsValue.join(' ')} failed: ${result.stderr || result.stdout}`);
  return result;
}

function scanText(relative, text, scope, revision = null) {
  for (const rule of rules) {
    const match = text.match(rule.pattern);
    if (!match) continue;
    if ((rule.name === 'sessdata-value' || rule.name === 'bili-jct-value') && /test|fake|dummy|placeholder|example|redacted/i.test(match[0])) continue;
    findings.push({ scope, file: relative, rule: rule.name, ...(revision ? { revision } : {}) });
  }
  if (privacyRule.pattern.test(text)) privacy.push({ scope, file: relative, rule: privacyRule.name, ...(revision ? { revision } : {}) });
}

const listed = git(['ls-files', '--cached', '--others', '--exclude-standard', '-z']).stdout.split('\0').filter(Boolean);
for (const relative of listed) {
  const absolute = path.join(root, relative);
  let stat;
  try { stat = fs.statSync(absolute); } catch { continue; }
  if (!stat.isFile()) continue;
  const extension = path.extname(relative).toLowerCase();
  if (!textExtensions.has(extension) && !/(?:README|LICENSE|NOTICE|AGENTS)$/i.test(path.basename(relative))) continue;
  if (stat.size > 2 * 1024 * 1024) { skippedLarge += 1; continue; }
  let text;
  try { text = fs.readFileSync(absolute, 'utf8'); } catch { continue; }
  if (text.includes('\0')) continue;
  scannedFiles += 1;
  scanText(relative, text, 'worktree');
}

const revisions = git(['rev-list', '--all']).stdout.trim().split(/\r?\n/).filter(Boolean);
for (const revision of revisions) {
  const grepArgs = ['grep', '-I', '-l', '-E'];
  for (const pattern of historyPatterns) grepArgs.push('-e', pattern);
  grepArgs.push(revision, '--');
  const result = git(grepArgs, { allowFailure: true });
  if (result.status > 1) throw new Error(`git grep failed at ${revision}: ${result.stderr}`);
  for (const file of result.stdout.split(/\r?\n/).filter(Boolean)) {
    const content = git(['show', `${revision}:${file}`], { allowFailure: true });
    if (content.status === 0 && !content.stdout.includes('\0')) scanText(file, content.stdout, 'history', revision);
  }
  const local = git(['grep', '-I', '-l', '-E', privacyHistoryPattern, revision, '--'], { allowFailure: true });
  if (local.status > 1) throw new Error(`git grep privacy scan failed at ${revision}: ${local.stderr}`);
  for (const file of local.stdout.split(/\r?\n/).filter(Boolean)) privacy.push({ scope: 'history', revision, file, rule: privacyRule.name });
}

const report = {
  generatedUtc: new Date().toISOString(),
  scope: 'tracked and non-ignored worktree text files; all reachable root-repository revisions',
  algorithm: 'custom regex scan; no online secret-validation service used',
  status: findings.length ? 'FAIL' : privacy.length ? 'PASS_WITH_PRIVACY_FINDINGS' : 'PASS',
  summary: {
    worktreeCandidates: listed.length,
    scannedTextFiles: scannedFiles,
    skippedLargeFiles: skippedLarge,
    revisions: revisions.length,
    credentialFindings: findings.length,
    privacyFindings: privacy.length,
  },
  findings,
  privacyFindings: privacy.slice(0, 500),
  privacyTruncated: privacy.length > 500,
  limitations: [
    'Regex scanning cannot prove the absence of all secrets.',
    'History scan covers the root repository only; nested upstream repositories require their own scan.',
    'Large files and binary files are not scanned by this script.',
    'Public release should use a clean import and a professional secret scanner in addition to this check.',
  ],
};
fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ status: report.status, ...report.summary, output }, null, 2));
if (findings.length) process.exitCode = 1;
