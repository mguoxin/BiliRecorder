import fs from 'node:fs';
import path from 'node:path';

export function createLogger(logDir) {
  fs.mkdirSync(logDir, { recursive: true });
  const eventsPath = path.join(logDir, 'gateway-events.jsonl');
  const queue = [];
  let writing = false;
  let closed = false;

  function flush() {
    if (writing || queue.length === 0 || closed) return;
    writing = true;
    const batch = queue.splice(0, Math.min(queue.length, 100));
    fs.appendFile(eventsPath, batch.map(line => `${JSON.stringify(line)}\n`).join(''), error => {
      writing = false;
      if (error && !closed) process.stderr.write('gateway event log write failed\n');
      if (!closed) flush();
    });
  }

  return {
    eventsPath,
    log(name, fields = {}) {
      if (closed) return;
      // Callers pass an allow-list of scalar diagnostics. Never log headers,
      // cookies, request/response bodies, URL queries, tokens or CSRF values.
      const safe = {};
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) continue;
        if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
          safe[key] = typeof value === 'string' ? value.slice(0, 300) : value;
        }
      }
      queue.push({ time: new Date().toISOString(), pid: process.pid, name, ...safe });
      flush();
    },
    close() {
      closed = true;
      if (!writing && queue.length > 0) {
        fs.appendFileSync(eventsPath, queue.splice(0).map(line => `${JSON.stringify(line)}\n`).join(''));
      }
    },
  };
}
