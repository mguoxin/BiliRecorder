import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve('research/stage-10/final-audit/source-extracted');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'SOURCE_MANIFEST.json'), 'utf8'));
const failures = [];
const credentialFindings = [];
const privacyFindings = [];
let scannedTextFiles = 0;

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function walk(dir, prefix = '') {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) failures.push(`symlink:${relative}`);
    else if (entry.isDirectory()) result.push(...walk(absolute, relative));
    else if (entry.isFile()) result.push(relative);
  }
  return result.sort();
}

for (const [relative, expected] of Object.entries(manifest.files || {})) {
  const absolute = path.join(root, relative);
  if (!fs.existsSync(absolute) || fs.statSync(absolute).size !== expected.size || sha256(absolute) !== expected.sha256) {
    failures.push(`manifest:${relative}`);
  }
}
const files = walk(root);
for (const relative of files) {
  if (/^(?:final-delivery|release|research|artifacts|experiments)\//.test(relative) || relative.split('/').includes('.git')) {
    failures.push(`excluded-path:${relative}`);
  }
  const absolute = path.join(root, relative);
  if (fs.statSync(absolute).size > 2 * 1024 * 1024) continue;
  const buffer = fs.readFileSync(absolute);
  if (buffer.includes(0)) continue;
  const text = buffer.toString('utf8');
  scannedTextFiles += 1;
  const rules = [
    ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
    ['sessdata-value', /SESSDATA\s*[=:]\s*["']?(?!placeholder|example|test-|redacted|<)[A-Za-z0-9_%+-]{16,}/i],
    ['bili-jct-value', /bili_jct\s*[=:]\s*["']?(?!placeholder|example|test-|redacted|<)[A-Za-z0-9_%+-]{16,}/i],
    ['github-token', /gh[pousr]_[A-Za-z0-9]{20,}/],
    ['aws-access-key', /AKIA[0-9A-Z]{16}/],
  ];
  for (const [rule, pattern] of rules) {
    const match = text.match(pattern);
    if (!match) continue;
    if ((rule === 'sessdata-value' || rule === 'bili-jct-value') && /test|fake|dummy|placeholder|example|redacted|migration/i.test(match[0])) continue;
    credentialFindings.push({ file: relative, rule });
  }
  if (/C:[/\\]Users[/\\]|kglpl/i.test(text)) privacyFindings.push(relative);
}
const expectedCommits = {
  root: '91cadc9d7324e3f0d3279d8e36247f16a247a979',
  upstream: '7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8',
  webui: '08fd0be31c7d4a496f9202199ff3b4a9e05e8d56',
  testData: '28aa6c68ae6abf3242e42db703ef1676ecbb22fd',
};
if (manifest.root.commit !== expectedCommits.root) failures.push('root-commit');
if (manifest.upstream.commit !== expectedCommits.upstream) failures.push('upstream-commit');
if (manifest.submodules.webui.commit !== expectedCommits.webui) failures.push('webui-commit');
if (manifest.submodules.testData.commit !== expectedCommits.testData) failures.push('test-data-commit');
const report = {
  generatedUtc: new Date().toISOString(),
  status: failures.length || credentialFindings.length || privacyFindings.length ? 'FAIL' : 'PASS',
  files: files.length,
  scannedTextFiles,
  manifestFiles: Object.keys(manifest.files || {}).length,
  commits: expectedCommits,
  failures,
  credentialFindings,
  privacyFindings: [...new Set(privacyFindings)],
};
fs.writeFileSync('research/stage-10/final-audit/source-package-audit.json', `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(report, null, 2));
if (report.status !== 'PASS') process.exitCode = 1;
