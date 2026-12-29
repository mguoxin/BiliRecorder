#!/usr/bin/env node
/**
 * BiliRecorder 品牌资源校验脚本（0.7.0 品牌升级后）。
 *
 * 历史上本脚本用代码光栅化旧版深色砖图标并直接覆盖 app.ico/PNG。
 * 当前正式标识为 03-A「视频流帧序列型·比例精修」，由
 * design/brand-logo/final-03a/src/build_final_03a.py 参数化生成，
 * 经负责人确认后通过 deploy_03a.py 部署到 assets/。本脚本不绘制或覆盖图标，
 * 只校验交付资源的完整性与 ICO 帧。
 *
 * 色彩与资源说明见 design/brand-logo/final-03a/品牌色彩规范.md。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const assets = path.join(root, 'assets');
const requiredPng = [16, 24, 32, 40, 48, 64, 128, 256];
const errors = [];

function exists(rel) {
  const p = path.join(assets, rel);
  if (!fs.existsSync(p)) errors.push(`缺少资源: ${rel}`);
  return p;
}

exists('app.svg');
exists('favicon.svg');
const icoPath = exists('app.ico');
for (const s of requiredPng) exists(path.join('png', `app-${s}.png`));

let frames = [];
if (icoPath && fs.existsSync(icoPath)) {
  const buf = fs.readFileSync(icoPath);
  // ICONDIR: reserved(u16)=0, type(u16)=1, count(u16)
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) {
    errors.push('app.ico 不是合法 ICO 文件');
  } else {
    const count = buf.readUInt16LE(4);
    for (let i = 0; i < count; i++) {
      const off = 6 + i * 16;
      const w = buf[off] === 0 ? 256 : buf[off];
      const h = buf[off + 1] === 0 ? 256 : buf[off + 1];
      frames.push(`${w}x${h}`);
    }
    for (const s of [16, 24, 32, 48, 64, 128, 256]) {
      if (!frames.includes(`${s}x${s}`)) errors.push(`ICO 缺少帧: ${s}`);
    }
  }
}

if (errors.length) {
  console.error(JSON.stringify({ status: 'FAIL', errors, frames }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ status: 'PASS', icoFrames: frames, png: requiredPng.map(s => `app-${s}.png`) }));
