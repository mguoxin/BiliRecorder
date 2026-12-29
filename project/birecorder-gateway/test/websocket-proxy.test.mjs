import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import { encodeFrame, proxyWebSocket } from '../src/websocket.js';

function acceptKey(key) {
  return crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
}

function decodeMaskedClientFrame(buffer) {
  if (buffer.length < 6) return null;
  assert.equal(buffer[1] & 0x80, 0x80, 'proxy frame sent to backend must be masked');
  const length = buffer[1] & 0x7f;
  if (length >= 126 || buffer.length < 6 + length) return null;
  const mask = buffer.subarray(2, 6);
  const payload = Buffer.from(buffer.subarray(6, 6 + length));
  for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
  return { opcode: buffer[0] & 0x0f, payload, consumed: 6 + length };
}

test('WebSocket proxy masks client frames sent to the backend', async t => {
  let resolveBackend;
  const backendReceived = new Promise(resolve => { resolveBackend = resolve; });
  const backend = http.createServer();
  backend.on('upgrade', (req, socket) => {
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey(req.headers['sec-websocket-key'])}`,
      'Sec-WebSocket-Protocol: graphql-ws',
      '', '',
    ].join('\r\n'));
    let buffer = Buffer.alloc(0);
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      const parsed = decodeMaskedClientFrame(buffer);
      if (!parsed) return;
      resolveBackend(parsed);
      socket.write(encodeFrame(0x01, Buffer.from(JSON.stringify({ type: 'connection_ack', payload: null }))));
    });
  });
  await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve));
  t.after(() => backend.close());

  const front = http.createServer();
  front.on('upgrade', (req, socket, head) => {
    void proxyWebSocket({
      req, clientSocket: socket, head,
      backend: { port: backend.address().port, pid: process.pid },
      origin: 'http://127.0.0.1', protocol: 'graphql-ws',
      logger: { log() {} },
    });
  });
  await new Promise(resolve => front.listen(0, '127.0.0.1', resolve));
  t.after(() => front.close());

  const received = await new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: '127.0.0.1', port: front.address().port, path: '/graphql',
      headers: {
        connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13',
        'sec-websocket-key': key, origin: 'http://127.0.0.1', 'sec-websocket-protocol': 'graphql-ws',
      },
    });
    req.once('error', reject);
    req.once('response', res => reject(new Error(`unexpected HTTP ${res.statusCode}`)));
    req.once('upgrade', (res, socket) => {
      assert.equal(res.statusCode, 101);
      assert.equal(res.headers['sec-websocket-protocol'], 'graphql-ws');
      let buffer = Buffer.alloc(0);
      socket.on('data', chunk => {
        buffer = Buffer.concat([buffer, chunk]);
        if (buffer.length < 2) return;
        const length = buffer[1] & 0x7f;
        if (length >= 126 || buffer.length < 2 + length) return;
        const message = JSON.parse(buffer.subarray(2, 2 + length).toString('utf8'));
        socket.destroy();
        resolve(message);
      });
      socket.write(encodeFrame(0x01, Buffer.from(JSON.stringify({ type: 'connection_init', payload: {} })), { masked: true }));
    });
    req.end();
  });
  const clientFrame = await backendReceived;
  assert.equal(clientFrame.opcode, 0x01);
  assert.deepEqual(JSON.parse(clientFrame.payload.toString('utf8')), { type: 'connection_init', payload: {} });
  assert.deepEqual(received, { type: 'connection_ack', payload: null });
});