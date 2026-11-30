import crypto from 'node:crypto';
import http from 'node:http';
import { once } from 'node:events';

function encodeClientFrame(payload, opcode = 0x01) {
  const body = Buffer.from(payload);
  const header = body.length < 126 ? Buffer.alloc(2) : Buffer.alloc(4);
  header[0] = 0x80 | opcode;
  if (body.length < 126) header[1] = 0x80 | body.length;
  else { header[1] = 0x80 | 126; header.writeUInt16BE(body.length, 2); }
  const mask = crypto.randomBytes(4);
  const masked = Buffer.from(body);
  for (let i = 0; i < masked.length; i += 1) masked[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

function decodeServerFrame(buffer) {
  if (buffer.length < 2) return null;
  let length = buffer[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2); offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    length = Number(buffer.readBigUInt64BE(2)); offset = 10;
  }
  if (buffer[1] & 0x80) throw new Error('server websocket frame must not be masked');
  if (buffer.length < offset + length) return null;
  return { opcode: buffer[0] & 0x0f, payload: buffer.subarray(offset, offset + length), length: offset + length };
}

export async function openWsClient(url, { origin, cookie, protocols = ['graphql-transport-ws'], timeoutMs = 5000 } = {}) {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: target.hostname, port: target.port, path: target.pathname + target.search,
      headers: {
        connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13',
        'sec-websocket-key': key, origin, 'sec-websocket-protocol': protocols.join(', '),
        ...(cookie ? { cookie } : {}),
      },
    });
    let settled = false;
    const timer = setTimeout(() => finish(new Error('websocket handshake timeout')), timeoutMs);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value);
    };
    req.once('error', error => finish(error));
    req.once('response', res => {
      res.resume();
      finish(new Error(`websocket handshake HTTP ${res.statusCode}`));
    });
    req.once('upgrade', (res, socket, head) => {
      if (res.statusCode !== 101) { socket.destroy(); finish(new Error(`websocket handshake HTTP ${res.statusCode}`)); return; }
      const expected = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      if (res.headers['sec-websocket-accept'] !== expected) { socket.destroy(); finish(new Error('invalid websocket accept')); return; }
      let buffer = Buffer.alloc(0);
      const messages = [];
      const waiters = [];
      const client = {
        socket,
        protocol: res.headers['sec-websocket-protocol'],
        sendJson(value) { socket.write(encodeClientFrame(JSON.stringify(value))); },
        waitFor(predicate, waitMs = timeoutMs) {
          const index = messages.findIndex(predicate);
          if (index >= 0) return Promise.resolve(messages.splice(index, 1)[0]);
          return new Promise((resolveWait, rejectWait) => {
            const waiter = { predicate, resolve: resolveWait, reject: rejectWait, timer: setTimeout(() => {
              const at = waiters.indexOf(waiter); if (at >= 0) waiters.splice(at, 1);
              rejectWait(new Error('websocket message timeout'));
            }, waitMs) };
            waiters.push(waiter);
          });
        },
        close() {
          if (!socket.destroyed) socket.write(encodeClientFrame(Buffer.alloc(0), 0x08));
          socket.end();
        },
      };
      const consume = chunk => {
        buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
        let parsed;
        while ((parsed = decodeServerFrame(buffer))) {
          buffer = buffer.subarray(parsed.length);
          if (parsed.opcode === 0x09) { socket.write(encodeClientFrame(parsed.payload, 0x0a)); continue; }
          if (parsed.opcode === 0x08) { socket.end(); continue; }
          if (parsed.opcode !== 0x01) continue;
          const message = JSON.parse(parsed.payload.toString('utf8'));
          const at = waiters.findIndex(waiter => waiter.predicate(message));
          if (at >= 0) {
            const [waiter] = waiters.splice(at, 1); clearTimeout(waiter.timer); waiter.resolve(message);
          } else messages.push(message);
        }
      };
      socket.on('data', consume);
      socket.on('error', error => {
        for (const waiter of waiters.splice(0)) { clearTimeout(waiter.timer); waiter.reject(error); }
      });
      socket.on('close', () => {
        for (const waiter of waiters.splice(0)) { clearTimeout(waiter.timer); waiter.reject(new Error('websocket closed')); }
      });
      if (head.length) consume(head);
      finish(null, client);
    });
    req.end();
  });
}

export function waitForExit(child, timeoutMs = 30_000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child exit timeout')), timeoutMs);
    child.once('exit', (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
  });
}

export async function waitForProcessExit(pid, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { process.kill(pid, 0); } catch (error) {
      if (error?.code === 'EPERM') throw error;
      return true;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`process ${pid} did not exit`);
}

export { once };
