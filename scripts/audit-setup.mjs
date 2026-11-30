#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const executable = path.resolve(process.argv[2] || 'final-delivery/BiliRecorder-Setup-0.5.1.exe');
const expected = process.argv[3]?.toLowerCase();
const output = process.argv[4] || 'research/stage-9/release-audit/setup-audit.json';
const failures = [];

function fail(name, detail) { failures.push({ name, ...detail }); }

try {
  const stat = fs.statSync(executable);
  const fd = fs.openSync(executable, 'r');
  try {
    const header = Buffer.alloc(2);
    fs.readSync(fd, header, 0, 2, 0);
    if (header.toString('ascii') !== 'MZ') fail('pe-header', { actual: header.toString('hex') });
    const footer = Buffer.alloc(16);
    fs.readSync(fd, footer, 0, 16, stat.size - 16);
    const magic = footer.toString('ascii', 8, 16);
    if (magic !== 'BRECSET1') fail('payload-magic', { actual: magic });
    const payloadLength = footer.readBigUInt64LE(0);
    const payloadOffset = BigInt(stat.size) - 16n - payloadLength;
    if (payloadLength <= 0n || payloadOffset < 0n) fail('payload-range', { payloadLength: String(payloadLength), payloadOffset: String(payloadOffset) });
    const hash = crypto.createHash('sha256');
    const buffer = Buffer.alloc(1024 * 1024);
    let remaining = payloadLength;
    let offset = payloadOffset;
    while (remaining > 0n) {
      const chunkLength = remaining < BigInt(buffer.length) ? remaining : BigInt(buffer.length);
      const read = fs.readSync(fd, buffer, 0, Number(chunkLength), Number(offset));
      if (read <= 0) throw new Error('Unexpected end of embedded payload.');
      hash.update(buffer.subarray(0, read));
      remaining -= BigInt(read);
      offset += BigInt(read);
    }
    const executableHash = crypto.createHash('sha256').update(fs.readFileSync(executable)).digest('hex');
    const payloadHash = hash.digest('hex');
    if (expected && payloadHash !== expected) fail('payload-hash', { expected, actual: payloadHash });
    const report = {
      generatedUtc: new Date().toISOString(),
      executable,
      executableBytes: stat.size,
      executableSha256: executableHash,
      payloadMagic: magic,
      payloadOffset: String(payloadOffset),
      payloadBytes: String(payloadLength),
      payloadSha256: payloadHash,
      status: failures.length ? 'FAIL' : 'PASS',
      failures,
    };
    fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
    fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report, null, 2));
    if (failures.length) process.exitCode = 1;
  } finally { fs.closeSync(fd); }
} catch (error) {
  const report = { generatedUtc: new Date().toISOString(), executable, status: 'FAIL', failures: [...failures, { name: 'exception', message: error.stack || String(error) }] };
  fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
  console.error(error);
  process.exitCode = 1;
}
