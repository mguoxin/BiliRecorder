'use strict';

// Independent API-only client process. It has no recorder code or media access.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const [baseUrl, outputPath, durationMs = '1500'] = process.argv.slice(2);
if (!baseUrl || !outputPath) {
  console.error('Usage: node ui-client.js <base-url> <output-jsonl> [duration-ms]');
  process.exit(2);
}

const deadline = Date.now() + Number(durationMs);
let running = true;
process.on('SIGTERM', () => { running = false; });

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers: { Accept: 'application/json' } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 300)}`));
        } else {
          try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
        }
      });
    });
    req.setTimeout(2000, () => req.destroy(new Error('request timeout')));
    req.on('error', reject);
  });
}

(async () => {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const fd = fs.openSync(outputPath, 'a');
  let count = 0;
  try {
    while (running && Date.now() < deadline) {
      const sample = { timestamp: new Date().toISOString(), clientPid: process.pid };
      try {
        sample.version = await getJson(new URL('/api/version', baseUrl));
        sample.rooms = await getJson(new URL('/api/room', baseUrl));
        sample.ok = true;
      } catch (error) {
        sample.ok = false;
        sample.error = String(error && error.stack || error);
      }
      fs.writeSync(fd, JSON.stringify(sample) + '\n');
      count++;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    console.log(`UI client read ${count} API samples`);
  } finally {
    fs.closeSync(fd);
  }
})().catch(error => {
  console.error(error && error.stack || error);
  process.exitCode = 1;
});
