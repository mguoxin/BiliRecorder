#!/usr/bin/env node
// BiliRecorder storage lifecycle manager.
//
// Default mode is read-only: it reports disk usage and lists regenerable build
// candidates. Deletion requires `prune --apply`, respects the age threshold,
// protects deliverables/evidence/caches, and skips any path still referenced by
// project documentation, scripts, or tests.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_DIR = path.join(ROOT, 'docs', 'storage-reports');

const PROTECTED_PREFIXES = [
  '.git', 'final-delivery', 'docs', 'HANDOVER', 'research', 'release', 'licenses',
  'tests', 'src', 'upstream', 'third-party', 'assets',
  'project/birecorder-ui/.npm-cache', 'project/birecorder-ui/package.json',
  'project/birecorder-ui/package-lock.json', 'project/birecorder-ui/dist-gateway',
  'project/birecorder-shell/.nuget-packages', 'project/birecorder-installer/.staging',
  'project/BililiveRecorder/.artifacts', 'artifacts', 'project/birecorder-media/runtime',
];

const EXPLICIT_CANDIDATES = new Set([
  'project/birecorder-ui/node_modules', 'project/birecorder-ui/dist',
  'project/birecorder-gateway/BackendHost/bin', 'project/birecorder-gateway/BackendHost/obj',
  'project/birecorder-shell/bin', 'project/birecorder-shell/obj',
  'project/birecorder-shell/test-fixtures/MockGateway/bin',
  'project/birecorder-shell/test-fixtures/MockGateway/obj',
  'project/birecorder-setup/bin', 'project/birecorder-setup/obj',
  'project/birecorder-brand/bin', 'project/birecorder-brand/obj',
]);

const PROTECTED_SUMMARY_PATHS = [
  'final-delivery', 'final-delivery/history', 'docs/regression', 'HANDOVER', 'research',
  'release', 'project/birecorder-ui/.npm-cache', 'project/birecorder-shell/.nuget-packages',
];

function parseArgs(argv) {
  const args = { _: [], apply: false, write: false, json: false, minAgeDays: 7 };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--apply') args.apply = true;
    else if (token === '--write') args.write = true;
    else if (token === '--json') args.json = true;
    else if (token === '--min-age-days') args.minAgeDays = Number(argv[++i]);
    else if (token.startsWith('--min-age-days=')) args.minAgeDays = Number(token.split('=')[1]);
    else args._.push(token);
  }
  if (!Number.isFinite(args.minAgeDays) || args.minAgeDays < 0) throw new Error('--min-age-days must be a non-negative number');
  return args;
}

const norm = (rel) => rel.replace(/\\/g, '/');
const isWithinRoot = (abs) => {
  const rel = path.relative(ROOT, abs);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const isProtected = (rel) => {
  const p = norm(rel);
  return PROTECTED_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
};

function collectReferenceTexts() {
  const files = [];
  const add = (abs) => { if (fs.existsSync(abs)) files.push(abs); };
  for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    // Historical/generated reports describe paths; they are not active build references.
    if (entry.name.endsWith('_REPORT.md')) continue;
    add(path.join(ROOT, entry.name));
  }
  const walkDocs = (dirAbs, depth = 0) => {
    if (depth > 4 || !fs.existsSync(dirAbs)) return;
    for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
      const full = path.join(dirAbs, entry.name);
      const relFromRoot = norm(path.relative(ROOT, full));
      if (relFromRoot === 'docs/regression' || relFromRoot === 'docs/storage-reports') continue;
      if (entry.isDirectory()) walkDocs(full, depth + 1);
      else if (relFromRoot === 'docs/SPACE_MANAGEMENT.md') continue;
      else if (/\.(md|mjs|js|json|ps1|cmd|bat|txt|yml|yaml)$/i.test(entry.name)) files.push(full);
    }
  };
  for (const rel of ['docs', 'scripts', 'HANDOVER', 'tests', 'release']) walkDocs(path.join(ROOT, rel));
  const projectDir = path.join(ROOT, 'project');
  for (const top of fs.readdirSync(projectDir, { withFileTypes: true })) {
    if (!top.isDirectory()) continue;
    add(path.join(projectDir, top.name, 'package.json'));
    const scriptDir = path.join(projectDir, top.name, 'scripts');
    if (fs.existsSync(scriptDir)) walkDocs(scriptDir, 2);
  }
  return files.map((file) => {
    try { return `${norm(path.relative(ROOT, file))}\n${fs.readFileSync(file, 'utf8').replace(/\\/g, '/')}`; }
    catch { return ''; }
  }).join('\n').toLowerCase();
}

function isCandidateDirectory(rel) {
  if (EXPLICIT_CANDIDATES.has(rel)) return true;
  if (/^project\/birecorder-gateway\/BackendHost\/\.file-ops-test-[^/]+$/.test(rel)) return true;
  if (!/^project\/BililiveRecorder[^/]*\//.test(rel)) return false;
  if (rel.includes('/.git/') || rel.includes('/.artifacts/') || rel.includes('/node_modules/')) return false;
  return /(^|\/)(bin|obj)$/.test(rel);
}

function subtreeSize(abs) {
  let bytes = 0;
  let files = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) { bytes += fs.statSync(full).size; files += 1; }
    }
  };
  walk(abs);
  return { bytes, files };
}

function buildSnapshot(minAgeDays) {
  const refs = collectReferenceTexts();
  const now = Date.now();
  const topMap = new Map();
  const projectMap = new Map();
  const protectedMap = new Map();
  const candidates = [];
  let totalBytes = 0;
  let totalFiles = 0;

  const addAggregate = (rel, bytes, files) => {
    totalBytes += bytes;
    totalFiles += files;
    const parts = rel.split('/');
    if (parts[0] !== '.git') {
      const top = parts[0];
      const cur = topMap.get(top) || { bytes: 0, files: 0 };
      cur.bytes += bytes; cur.files += files; topMap.set(top, cur);
    }
    if (parts[0] === 'project' && parts.length >= 2) {
      const pkey = `project/${parts[1]}`;
      const cur = projectMap.get(pkey) || { bytes: 0, files: 0 };
      cur.bytes += bytes; cur.files += files; projectMap.set(pkey, cur);
    }
    for (const p of PROTECTED_SUMMARY_PATHS) {
      if (rel === p || rel.startsWith(`${p}/`)) {
        const cur = protectedMap.get(p) || { bytes: 0, files: 0 };
        cur.bytes += bytes; cur.files += files; protectedMap.set(p, cur);
      }
    }
  };

  const walk = (absDir) => {
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      const abs = path.join(absDir, entry.name);
      const rel = norm(path.relative(ROOT, abs));
      if (entry.isSymbolicLink()) continue;
      if (entry.isFile()) {
        addAggregate(rel, fs.statSync(abs).size, 1);
        continue;
      }
      if (!entry.isDirectory()) continue;
      if (isCandidateDirectory(rel)) {
        const stat = fs.lstatSync(abs);
        const size = subtreeSize(abs);
        addAggregate(rel, size.bytes, size.files);
        const ageDays = Math.max(0, (now - stat.mtimeMs) / 86400000);
        const reasons = [];
        if (isProtected(rel)) reasons.push('protected-path');
        const needle = rel.toLowerCase();
        if (refs.includes(needle)) reasons.push('referenced-by-docs-or-scripts');
        candidates.push({ rel, abs, bytes: size.bytes, files: size.files, ageDays: Number(ageDays.toFixed(2)), reasons, ready: reasons.length === 0 });
        continue;
      }
      walk(abs);
    }
  };
  walk(ROOT);

  const topLevel = [...topMap.entries()].map(([name, value]) => ({ name, ...value })).sort((a, b) => b.bytes - a.bytes);
  const projectBreakdown = [...projectMap.entries()].map(([name, value]) => ({ name, ...value })).sort((a, b) => b.bytes - a.bytes);
  const protectedSummary = [...protectedMap.entries()].map(([rel, value]) => ({ rel, ...value }));
  candidates.sort((a, b) => a.rel.localeCompare(b.rel));
  const reportCandidates = candidates.map((item) => ({ ...item, meetsAge: item.ageDays >= minAgeDays }));
  return {
    generatedAt: reportDateTime(), root: ROOT, minAgeDays,
    total: { bytes: totalBytes, files: totalFiles },
    topLevel, projectBreakdown, candidates: reportCandidates, protectedSummary,
  };
}

function formatBytes(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function reportDateTime() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}
const reportDate = () => reportDateTime().slice(0, 10);

function renderMarkdown(snapshot, pruneResult = null) {
  const lines = [];
  lines.push('# BiliRecorder 磁盘占用与生命周期报告');
  lines.push('');
  lines.push(`- 生成时间：${snapshot.generatedAt}`);
  lines.push(`- 项目根：\`${snapshot.root}\``);
  lines.push(`- 总占用：${formatBytes(snapshot.total.bytes)}（${snapshot.total.bytes.toLocaleString('en-US')} 字节，${snapshot.total.files.toLocaleString('en-US')} 个文件）`);
  lines.push(`- 临时构建产物保留阈值：${snapshot.minAgeDays} 天`);
  lines.push('');
  lines.push('## 目录占用');
  lines.push('');
  lines.push('| 目录 | 占用 | 文件数 |');
  lines.push('| --- | ---: | ---: |');
  for (const item of snapshot.topLevel) lines.push(`| ${item.name} | ${formatBytes(item.bytes)} | ${item.files} |`);
  lines.push('');
  lines.push('## project 子目录占用');
  lines.push('');
  lines.push('| 目录 | 占用 | 文件数 |');
  lines.push('| --- | ---: | ---: |');
  for (const item of snapshot.projectBreakdown) lines.push(`| ${item.name} | ${formatBytes(item.bytes)} | ${item.files} |`);
  lines.push('');
  lines.push('## 永久保护内容');
  lines.push('');
  lines.push('| 路径 | 占用 | 文件数 |');
  lines.push('| --- | ---: | ---: |');
  for (const item of snapshot.protectedSummary) lines.push(`| ${item.rel} | ${formatBytes(item.bytes)} | ${item.files} |`);
  lines.push('');
  lines.push('## 可再生产构建产物候选');
  lines.push('');
  lines.push('| 路径 | 占用 | 年龄(天) | 状态 | 说明 |');
  lines.push('| --- | ---: | ---: | --- | --- |');
  for (const item of snapshot.candidates) {
    const status = item.ready && item.meetsAge ? '可清理' : (item.reasons.length ? '跳过' : `保留(未满${snapshot.minAgeDays}天)`);
    lines.push(`| ${item.rel} | ${formatBytes(item.bytes)} | ${item.ageDays} | ${status} | ${item.reasons.join(', ') || '-'} |`);
  }
  lines.push('');
  lines.push('## 生命周期策略');
  lines.push('');
  lines.push('- `final-delivery/`、历史版本、`docs/regression/`、`HANDOVER/`、`research/`、离线缓存和唯一测试证据永久保留，脚本不会作为候选清理。');
  lines.push('- 构建中间目录（`bin`/`obj`/`node_modules`/临时测试目录）只允许在超过保留阈值、未被文档/脚本引用且不在保护列表时清理。');
  lines.push('- 默认 `report` 只读；清理必须显式执行 `node scripts/storage-lifecycle.mjs prune --apply`，并在执行前输出引用检查结果。');
  lines.push('- 历史稳定候选归档于 `final-delivery/history/`，按版本保留；正式交付包与哈希清单不得自动删除。');
  lines.push('- 建议每周运行 `node scripts/storage-lifecycle.mjs report --write` 并复核 `--apply` 候选。');
  if (pruneResult) {
    lines.push('');
    lines.push(pruneResult.applied ? '## 本次清理结果' : '## 清理候选评估（dry-run，未删除）');
    lines.push('');
    lines.push(`- 模式：${pruneResult.applied ? '已执行删除' : 'dry-run（未删除）'}`);
    lines.push(pruneResult.applied
      ? `- 删除目录：${pruneResult.deleted.length} 个，释放 ${formatBytes(pruneResult.bytesFreed)}`
      : `- 可清理目录：${pruneResult.deleted.length} 个，预计可释放 ${formatBytes(pruneResult.bytesFreed)}（未实际删除）`);
    for (const item of pruneResult.deleted) lines.push(`  - ${item.rel}（${formatBytes(item.bytes)}）`);
    if (pruneResult.skipped.length) {
      lines.push(`- 跳过：${pruneResult.skipped.length} 个`);
      for (const item of pruneResult.skipped) lines.push(`  - ${item.rel}：${item.reasons.join(', ') || `未满${snapshot.minAgeDays}天`}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

function writeReport(markdown) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const file = path.join(REPORT_DIR, `storage-report-${reportDate()}.md`);
  fs.writeFileSync(file, markdown, 'utf8');
  return path.relative(ROOT, file);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] || 'report';
  if (command === 'report' || command === 'scan') {
    const snapshot = buildSnapshot(args.minAgeDays);
    const md = renderMarkdown(snapshot);
    if (args.write) {
      const reportFile = writeReport(md);
      if (args.json) console.log(JSON.stringify({ reportFile, snapshot }, null, 2));
      else console.log(`report written: ${reportFile}`);
      return;
    }
    if (args.json) console.log(JSON.stringify(snapshot, null, 2));
    else console.log(md);
    return;
  }
  if (command === 'prune') {
    const snapshot = buildSnapshot(args.minAgeDays);
    const eligible = snapshot.candidates.filter((item) => item.ready && item.meetsAge);
    const skipped = snapshot.candidates.filter((item) => !(item.ready && item.meetsAge));
    const deleted = [];
    let bytesFreed = 0;
    if (args.apply) {
      for (const item of eligible) {
        if (isProtected(item.abs) || !isWithinRoot(item.abs)) {
          skipped.push({ ...item, reasons: ['protected-or-outside-root'] });
          continue;
        }
        const stat = fs.lstatSync(item.abs);
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
          skipped.push({ ...item, reasons: ['not-a-real-directory'] });
          continue;
        }
        fs.rmSync(item.abs, { recursive: true, force: true });
        deleted.push({ rel: item.rel, bytes: item.bytes });
        bytesFreed += item.bytes;
      }
    }
    let reportFile;
    if (args.write) {
      const md = renderMarkdown(snapshot, {
        applied: args.apply,
        deleted: args.apply ? deleted : eligible.map(({ rel, bytes }) => ({ rel, bytes })),
        bytesFreed: args.apply ? bytesFreed : eligible.reduce((sum, item) => sum + item.bytes, 0),
        skipped,
      });
      reportFile = writeReport(md);
      if (args.apply && deleted.length) {
        const log = JSON.stringify({ at: reportDateTime(), deleted, bytesFreed }, null, 2);
        fs.appendFileSync(path.join(REPORT_DIR, 'lifecycle-actions.jsonl'), `${log}\n`, 'utf8');
      }
    }
    const payload = {
      report: snapshot,
      mode: args.apply ? 'apply' : 'dry-run',
      eligible: eligible.map(({ rel, bytes, ageDays }) => ({ rel, bytes, ageDays })),
      deleted,
      bytesFreed: args.apply ? bytesFreed : eligible.reduce((sum, item) => sum + item.bytes, 0),
      skipped: skipped.map(({ rel, reasons, ageDays, bytes }) => ({ rel, reasons, ageDays, bytes })),
      ...(reportFile ? { reportFile } : {}),
    };
    if (args.json) console.log(JSON.stringify(payload, null, 2));
    else {
      console.log(`mode=${payload.mode} eligible=${eligible.length} deleted=${deleted.length} freed=${formatBytes(payload.bytesFreed)}`);
      for (const item of payload.skipped) console.log(`skip ${item.rel}: ${item.reasons.join(', ') || `age<${args.minAgeDays}d`}`);
      if (reportFile) console.log(`report written: ${reportFile}`);
    }
    return;
  }
  throw new Error(`unknown command: ${command}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}