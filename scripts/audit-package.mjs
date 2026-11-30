#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const packagePath = args[0];
const outputIndex = args.indexOf('--json');
const outputPath = outputIndex >= 0 ? args[outputIndex + 1] : null;
if (!packagePath || outputIndex >= 0 && !outputPath) {
  console.error('Usage: node scripts/audit-package.mjs <package.zip> [--json report.json]');
  process.exit(2);
}

const archive = path.resolve(packagePath);
assert.ok(fs.existsSync(archive), `Package does not exist: ${archive}`);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'birecorder-package-audit-'));
const failures = [];
const warnings = [];
const checks = [];
const findings = [];

function check(name, ok, detail = {}) {
  checks.push({ name, status: ok ? 'PASS' : 'FAIL', ...detail });
  if (!ok) failures.push({ name, ...detail });
}

function runUnzip(argsValue) {
  const result = spawnSync('unzip', argsValue, { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  // Info-ZIP returns 1 for a successful extraction when a Windows-created ZIP uses backslash separators.
  if (result.status !== 0 && result.status !== 1) throw new Error(`unzip failed (${result.status}): ${result.stderr || result.stdout}`);
  return result.stdout;
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function walk(root, prefix = '') {
  const result = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) result.push(...walk(absolute, relative));
    else if (entry.isFile()) result.push(relative);
  }
  return result.sort();
}

try {
  const listing = runUnzip(['-Z1', archive]).split(/\r?\n/).filter(Boolean).map(name => name.replace(/\\/g, '/').replace(/^\.\//, ''));
  check('archive-readable', listing.length > 0, { entries: listing.length });
  const unsafe = listing.filter(name => path.isAbsolute(name) || name.split('/').includes('..'));
  check('archive-paths-safe', unsafe.length === 0, { unsafe: unsafe.slice(0, 20) });
  if (unsafe.length) throw new Error('Unsafe archive paths prevent extraction.');

  const forbidden = listing.filter(name =>
    /\.pdb$/i.test(name) || /(^|\/)MockGateway(?:\.|$)/i.test(name) ||
    /(^|\/)gateway-(control|session)\.json$/i.test(name) || /(^|\/)\.env(?:\.|$)/i.test(name) ||
    /(^|\/)node_modules\//i.test(name) || /(^|\/)\.runtime\//i.test(name) ||
    /\.(flv|mp4)$/i.test(name));
  check('no-debug-runtime-or-media-files', forbidden.length === 0, { forbidden: forbidden.slice(0, 40) });

  runUnzip(['-qq', archive, '-d', temp]);
  const files = walk(temp);
  const required = [
    'install.ps1',
    'app/birecorder-shell/birecorder-shell.exe',
    'app/birecorder-gateway/gateway.js',
    'app/backend/BililiveRecorder.Cli.dll',
    'app/birecorder-ui/dist-gateway/index.html',
    'licenses/THIRD_PARTY_NOTICES.txt',
  ];
  const missing = required.filter(name => !files.includes(name));
  check('required-package-files', missing.length === 0, { missing });
  const licenseComponents = ['upstream', 'node', 'webview2', 'ffmpeg', 'dotnet', 'npm', 'nuget'];
  const missingLicenses = licenseComponents.filter(component => !files.some(name => name.startsWith(`licenses/`) && name.toLowerCase().includes(component)));
  check('required-license-components', missingLicenses.length === 0, { missingLicenses });

  const manifestPath = path.join(temp, 'manifest.json');
  const sumsPath = path.join(temp, 'sha256.json');
  check('manifest-present', fs.existsSync(manifestPath));
  check('internal-sha256-present', fs.existsSync(sumsPath));
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    check('manifest-product-version', manifest.product === 'BiliRecorder' && /^\d+\.\d+\.\d+/.test(manifest.version || ''), {
      product: manifest.product, version: manifest.version,
    });
  }
  if (fs.existsSync(sumsPath)) {
    const sums = JSON.parse(fs.readFileSync(sumsPath, 'utf8'));
    check('internal-sha256-algorithm', sums.algorithm === 'SHA256', { algorithm: sums.algorithm });
    const mismatches = [];
    for (const [relative, expected] of Object.entries(sums.files || {})) {
      const absolute = path.join(temp, relative);
      if (!fs.existsSync(absolute) || sha256(absolute) !== expected.sha256 || fs.statSync(absolute).size !== expected.size) {
        mismatches.push(relative);
      }
    }
    check('internal-sha256-all-files', mismatches.length === 0, { checked: Object.keys(sums.files || {}).length, mismatches: mismatches.slice(0, 20) });
  }

  const textExtensions = new Set(['.js', '.mjs', '.cjs', '.json', '.ps1', '.html', '.css', '.md', '.txt', '.xml', '.config', '.deps', '.runtimeconfig']);
  const credentialPatterns = [
    { name: 'private-key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { name: 'sessdata-value', pattern: /SESSDATA\s*[=:]\s*["']?(?!placeholder|example|test-|redacted|<)[A-Za-z0-9_%+-]{16,}/i },
    { name: 'bili-jct-value', pattern: /bili_jct\s*[=:]\s*["']?(?!placeholder|example|test-|redacted|<)[A-Za-z0-9_%+-]{16,}/i },
  ];
  const localPathPattern = /C:[/\\]Users[/\\][^/\\\s"']+/i;
  let scannedTextFiles = 0;
  for (const relative of files) {
    if (!textExtensions.has(path.extname(relative).toLowerCase())) continue;
    const absolute = path.join(temp, relative);
    if (fs.statSync(absolute).size > 2 * 1024 * 1024) continue;
    const text = fs.readFileSync(absolute, 'utf8');
    scannedTextFiles += 1;
    for (const rule of credentialPatterns) {
      if (rule.pattern.test(text)) findings.push({ type: rule.name, file: relative });
    }
    const localPaths = text.match(localPathPattern);
    if (localPaths) findings.push({ type: 'local-user-path', file: relative, count: localPaths.length });
  }
  check('no-credential-patterns', findings.filter(item => item.type !== 'local-user-path').length === 0, {
    findings: findings.filter(item => item.type !== 'local-user-path').slice(0, 20),
  });
  const localPathFindings = findings.filter(item => item.type === 'local-user-path');
  check('no-local-user-paths', localPathFindings.length === 0, { scannedTextFiles, findings: localPathFindings.slice(0, 20) });

  const report = {
    generatedUtc: new Date().toISOString(),
    package: archive,
    packageBytes: fs.statSync(archive).size,
    packageSha256: sha256(archive),
    status: failures.length ? 'FAIL' : 'PASS',
    checks,
    failures,
    warnings,
    summary: { archiveEntries: listing.length, extractedFiles: files.length, scannedTextFiles, forbiddenCount: forbidden.length, findingCount: findings.length },
  };
  if (outputPath) {
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  console.log(JSON.stringify(report, null, 2));
  if (failures.length) process.exitCode = 1;
} catch (error) {
  const report = {
    generatedUtc: new Date().toISOString(), package: archive, status: 'FAIL',
    checks, failures: [...failures, { name: 'audit-exception', message: error.stack || String(error) }], warnings, findings,
  };
  if (outputPath) fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  console.error(error);
  process.exitCode = 1;
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
