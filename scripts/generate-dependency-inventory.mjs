#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outputRoot = path.join(root, 'licenses', 'inventories');
fs.mkdirSync(outputRoot, { recursive: true });

function npmInventory(lockPath, label) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const rows = [];
  for (const [key, value] of Object.entries(lock.packages || {})) {
    if (!key.startsWith('node_modules/')) continue;
    const name = key.slice('node_modules/'.length);
    rows.push({ name, version: value.version || '', license: value.license || 'UNKNOWN', resolved: value.resolved || '' });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const lines = [
    `# ${label} npm dependency inventory`, '',
    `Generated: ${new Date().toISOString()}`, '',
    `Source: \`${path.relative(root, lockPath).replace(/\\/g, '/')}\``, '',
    'This inventory records lockfile metadata. It does not replace required license texts or notice obligations.', '',
    '| Package | Version | License metadata | Resolved source |', '| --- | --- | --- | --- |',
    ...rows.map(row => `| ${row.name.replaceAll('|', '\\|')} | ${row.version} | ${row.license} | ${row.resolved || '-'} |`), '',
  ];
  fs.writeFileSync(path.join(outputRoot, `${label.replace(/[^A-Za-z0-9._-]+/g, '-').toLowerCase()}-npm.md`), lines.join('\n'));
  return rows.length;
}

function findPackageRoot(id, version) {
  const candidates = [
    path.join(root, 'experiments', '.nuget', 'packages', id.toLowerCase(), version),
    path.join(root, 'project', 'birecorder-shell', '.nuget-packages', id.toLowerCase(), version),
    path.join(root, 'project', 'BililiveRecorder', '.nuget', 'packages', id.toLowerCase(), version),
  ];
  return candidates.find(candidate => fs.existsSync(candidate));
}

function nugetInventory(assetsPath) {
  const assets = JSON.parse(fs.readFileSync(assetsPath, 'utf8'));
  const rows = [];
  const textOutput = path.join(root, 'licenses', 'nuget-texts');
  fs.mkdirSync(textOutput, { recursive: true });
  for (const key of Object.keys(assets.libraries || {})) {
    const split = key.lastIndexOf('/');
    const id = key.slice(0, split);
    const version = key.slice(split + 1);
    const packageRoot = findPackageRoot(id, version);
    let license = 'UNKNOWN';
    let repository = '';
    const licenseFiles = [];
    const copiedLicenseFiles = [];
    if (packageRoot) {
      const nuspec = fs.readdirSync(packageRoot).find(name => name.toLowerCase().endsWith('.nuspec'));
      if (nuspec) {
        const text = fs.readFileSync(path.join(packageRoot, nuspec), 'utf8');
        license = text.match(/<license(?:\s[^>]*)?>([\s\S]*?)<\/license>/i)?.[1]?.trim() ||
          text.match(/<licenseUrl>([\s\S]*?)<\/licenseUrl>/i)?.[1]?.trim() || 'UNKNOWN';
        repository = text.match(/<repository[^>]*url="([^"]+)"/i)?.[1]?.trim() || '';
      }
      for (const entry of fs.readdirSync(packageRoot, { withFileTypes: true })) {
        if (entry.isFile() && /^(license|copying|notice)/i.test(entry.name)) {
          licenseFiles.push(entry.name);
          const safe = `${id}-${version}-${entry.name}`.replace(/[^A-Za-z0-9._-]+/g, '-');
          fs.copyFileSync(path.join(packageRoot, entry.name), path.join(textOutput, safe));
          copiedLicenseFiles.push(`licenses/nuget-texts/${safe}`);
        }
      }
    }
    rows.push({ id, version, license, repository, licenseFiles: licenseFiles.join(', '), copiedLicenseFiles, packageRoot: packageRoot ? path.relative(root, packageRoot).replace(/\\/g, '/') : '' });
  }
  rows.sort((a, b) => a.id.localeCompare(b.id));
  const lines = [
    '# Official CLI NuGet dependency inventory', '',
    `Generated: ${new Date().toISOString()}`, '',
    `Source: \`${path.relative(root, assetsPath).replace(/\\/g, '/')}\``, '',
    'UNKNOWN means the local package metadata did not expose a license identifier or URL. Public release requires manual review and required license texts.', '',
    '| Package | Version | License metadata | Repository | Local license/notice files |', '| --- | --- | --- | --- | --- |',
    ...rows.map(row => `| ${row.id} | ${row.version} | ${row.license.replaceAll('|', '\\|')} | ${row.repository || '-'} | ${row.licenseFiles || '-'} |`), '',
  ];
  fs.writeFileSync(path.join(outputRoot, 'official-cli-nuget.md'), lines.join('\n'));
  return rows;
}

const npmCounts = [];
for (const [lockPath, label] of [
  ['project/birecorder-ui/package-lock.json', 'BiliRecorder UI'],
  ['project/BililiveRecorder/webui/source/package-lock.json', 'Official WebUI'],
]) {
  const absolute = path.join(root, lockPath);
  if (fs.existsSync(absolute)) npmCounts.push({ label, count: npmInventory(absolute, label) });
}
const assetsPath = path.join(root, 'project', 'BililiveRecorder', 'BililiveRecorder.Cli', 'obj', 'project.assets.json');
const nugetRows = fs.existsSync(assetsPath) ? nugetInventory(assetsPath) : [];
console.log(JSON.stringify({ npmCounts, nugetPackages: nugetRows.length, nugetUnknown: nugetRows.filter(row => row.license === 'UNKNOWN').length, outputRoot }, null, 2));
