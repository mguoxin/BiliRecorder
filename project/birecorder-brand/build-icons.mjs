import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const pngDir = path.join(root, 'assets/png');
fs.mkdirSync(pngDir, { recursive: true });

function mix(a, b, t) { return a + (b - a) * t; }
function insideRounded(x, y, left, top, width, height, radius) {
  const cx = Math.max(left + radius, Math.min(x, left + width - radius));
  const cy = Math.max(top + radius, Math.min(y, top + height - radius));
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}
function insideTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const w1 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
  const w2 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
  const w3 = 1 - w1 - w2;
  return w1 >= 0 && w2 >= 0 && w3 >= 0;
}
function colorAt(x, y, size) {
  const s = size / 256;
  x /= s; y /= s;
  if (!insideRounded(x, y, 8, 8, 240, 240, 54)) return [0, 0, 0, 0];
  const border = !insideRounded(x, y, 10, 10, 236, 236, 52);
  const t = Math.max(0, Math.min(1, (x + y - 42) / 430));
  let color = border ? [29, 92, 145, 255] : [mix(11, 4, t), mix(43, 16, t), mix(77, 31, t), 255];
  if (insideRounded(x, y, 42, 62, 148, 112, 20)) {
    const st = Math.max(0, Math.min(1, (x - 50 + y - 66) / 280));
    color = [mix(37, 9, st), mix(155, 103, st), mix(255, 210, st), 255];
  }
  if (insideRounded(x, y, 57, 77, 118, 82, 12)) color = [6, 26, 48, 255];
  if (insideTriangle(x, y, 108, 99, 160, 128, 108, 157)) color = [34, 211, 238, 255];
  if ((x - 198) ** 2 + (y - 58) ** 2 <= 11 ** 2) color = [255, 92, 108, 255];
  for (const radius of [35, 54]) {
    const dx = x - 188; const dy = y - 58;
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    if (Math.abs(Math.hypot(dx, dy) - radius) <= 4.5 && angle >= -42 && angle <= 42) color = [34, 211, 238, 255];
  }
  if (y >= 193 && y <= 203 && x >= 82 && x <= 150) color = [111, 194, 255, 255];
  return color;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}
function encodePng(size, pixels) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1); raw[row] = 0;
    pixels.copy(raw, row + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function render(size) {
  const scale = 4;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0, 0];
    for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
      const c = colorAt((x + (sx + 0.5) / scale) * 256 / size, (y + (sy + 0.5) / scale) * 256 / size, 256);
      for (let channel = 0; channel < 4; channel++) sum[channel] += c[channel];
    }
    const offset = (y * size + x) * 4;
    for (let channel = 0; channel < 4; channel++) pixels[offset + channel] = Math.round(sum[channel] / (scale * scale));
  }
  return encodePng(size, pixels);
}
function encodeIco(images) {
  const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length + images.length * 16;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16); entry[0] = size === 256 ? 0 : size; entry[1] = size === 256 ? 0 : size;
    entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6); entry.writeUInt32LE(data.length, 8); entry.writeUInt32LE(offset, 12);
    offset += data.length; return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map(image => image.data)]);
}

const images = [];
for (const size of [16, 32, 48, 256]) {
  const data = render(size);
  fs.writeFileSync(path.join(pngDir, `app-${size}.png`), data);
  images.push({ size, data });
}
fs.writeFileSync(path.join(root, 'assets/app.ico'), encodeIco(images));
console.log(JSON.stringify({ status: 'PASS', png: images.map(image => `app-${image.size}.png`), ico: 'app.ico' }));
