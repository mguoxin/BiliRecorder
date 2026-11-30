import assert from 'node:assert/strict';
import { observeMediaGrowth } from './harness.mjs';

const initial = [
  { path: 'segment-1.flv', size: 17_756_877, mtimeMs: 1000 },
];
const first = observeMediaGrowth(initial);
assert.equal(first.grew, true);
assert.equal(first.newFiles, 1);
assert.equal(first.totalBytes, 17_756_877);

const sameFile = observeMediaGrowth([
  { path: 'segment-1.flv', size: 17_900_000, mtimeMs: 2000 },
], first.previous);
assert.equal(sameFile.grew, true);
assert.equal(sameFile.newFiles, 0);

const rotated = [
  { path: 'segment-1.flv', size: 17_756_877, mtimeMs: 2000 },
  { path: 'segment-2.flv', size: 2_500_000, mtimeMs: 3000 },
];
const newSegment = observeMediaGrowth(rotated, sameFile.previous);
assert.equal(newSegment.grew, true);
assert.equal(newSegment.newFiles, 1);
assert.equal(newSegment.totalBytes, 20_256_877);
assert.ok(newSegment.totalBytes < sameFile.totalBytes + initial[0].size,
  'A smaller active segment must still count as growth.');

const idle = observeMediaGrowth(rotated, newSegment.previous);
assert.equal(idle.grew, false);
assert.equal(idle.newFiles, 0);

console.log('PASS media growth: same-file growth, smaller rotated segment, total bytes, and idle detection.');
