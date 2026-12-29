import crypto from 'node:crypto';
import http from 'node:http';
import { once } from 'node:events';
import { redactJsonText, stripHopByHop } from './security.js';

const MAX_WS_MESSAGE = 1024 * 1024;
const WS_PROTOCOL = 'graphql-transport-ws';
const LEGACY_WS_PROTOCOL = 'graphql-ws';

export class FrameDecoder {
  constructor(maxMessage = MAX_WS_MESSAGE, expectedMasked = null, { maxFragments = 64, maxFramesPerSecond = 120 } = {}) {
    this.buffer = Buffer.alloc(0);
    this.maxMessage = maxMessage;
    this.expectedMasked = expectedMasked;
    this.maxFragments = maxFragments;
    this.maxFramesPerSecond = maxFramesPerSecond;
    this.frameTimestamps = [];
    this.fragmentOpcode = 0;
    this.fragments = [];
    this.fragmentLength = 0;
    this.fragmentCount = 0;
  }

  push(chunk, onFrame, onMessage) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const fin = Boolean(first & 0x80);
      const rsv = first & 0x70;
      const opcode = first & 0x0f;
      const masked = Boolean(second & 0x80);
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const big = this.buffer.readBigUInt64BE(2);
        if (big > BigInt(this.maxMessage)) throw new Error('websocket message too large');
        length = Number(big);
        offset = 10;
      }
      if (rsv !== 0 || (this.expectedMasked !== null && masked !== this.expectedMasked) ||
          length > this.maxMessage || (opcode >= 0x08 && (!fin || length > 125))) {
        throw new Error('invalid websocket frame');
      }
      const maskOffset = offset;
      offset += masked ? 4 : 0;
      if (this.buffer.length < offset + length) return;
      let payload = this.buffer.subarray(offset, offset + length);
      if (masked) {
        const mask = this.buffer.subarray(maskOffset, maskOffset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
      }
      this.buffer = this.buffer.subarray(offset + length);
      const now = Date.now();
      this.frameTimestamps = this.frameTimestamps.filter(timestamp => now - timestamp < 1000);
      if (this.frameTimestamps.length >= this.maxFramesPerSecond) throw new Error('websocket frame rate exceeded');
      this.frameTimestamps.push(now);
      onFrame({ fin, opcode, payload });

      if (opcode === 0x08) {
        // Close is handled by the proxy callback.
      } else if (opcode === 0x09 || opcode === 0x0a) {
        // Ping/pong are handled immediately by the proxy callback.
      } else if (opcode === 0x01 || opcode === 0x02) {
        if (this.fragmentOpcode) throw new Error('unexpected new websocket message');
        if (fin) onMessage({ opcode, payload });
        else {
          this.fragmentOpcode = opcode;
          this.fragments = [payload];
          this.fragmentLength = payload.length;
          this.fragmentCount = 1;
        }
      } else if (opcode === 0x00) {
        if (!this.fragmentOpcode) throw new Error('unexpected websocket continuation');
        this.fragmentCount += 1;
        if (this.fragmentCount > this.maxFragments) throw new Error('too many websocket fragments');
        this.fragmentLength += payload.length;
        if (this.fragmentLength > this.maxMessage) throw new Error('fragmented websocket message too large');
        this.fragments.push(payload);
        if (fin) {
          onMessage({ opcode: this.fragmentOpcode, payload: Buffer.concat(this.fragments) });
          this.fragmentOpcode = 0;
          this.fragments = [];
          this.fragmentLength = 0;
          this.fragmentCount = 0;
        }
      } else {
        throw new Error('unsupported websocket opcode');
      }
    }
  }
}

export function encodeFrame(opcode, payload, { fin = true, masked = false } = {}) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  if (body.length > MAX_WS_MESSAGE) throw new Error('websocket message too large');
  const maskedBit = masked ? 0x80 : 0;
  let header;
  let offset;
  if (body.length < 126) {
    header = Buffer.alloc(2);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = maskedBit | body.length;
    offset = 2;
  } else if (body.length <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = maskedBit | 126;
    header.writeUInt16BE(body.length, 2);
    offset = 4;
  } else {
    header = Buffer.alloc(10);
    header[0] = (fin ? 0x80 : 0) | opcode;
    header[1] = maskedBit | 127;
    header.writeBigUInt64BE(BigInt(body.length), 2);
    offset = 10;
  }
  if (!masked) return Buffer.concat([header, body]);
  const mask = crypto.randomBytes(4);
  const maskedBody = Buffer.from(body);
  for (let i = 0; i < maskedBody.length; i += 1) maskedBody[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, maskedBody]);
}

export function validClosePayload(payload) {
  if (payload.length === 1) return false;
  if (payload.length >= 2) {
    const code = payload.readUInt16BE(0);
    if (code < 1000 || code > 4999 || [1004, 1005, 1006, 1015].includes(code)) return false;
    try { new TextDecoder('utf-8', { fatal: true }).decode(payload.subarray(2)); }
    catch { return false; }
  }
  return true;
}

function writeRawStatus(socket, statusCode, text) {
  const body = Buffer.from(text);
  socket.write(`HTTP/1.1 ${statusCode} ${statusCode === 101 ? 'Switching Protocols' : 'Rejected'}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.length}\r\n\r\n`);
  socket.end(body);
}

export async function proxyWebSocket({ req, clientSocket, head, backend, origin, logger, protocol }) {
  if (req.headers['sec-websocket-extensions']) {
    writeRawStatus(clientSocket, 400, 'websocket extensions are not supported');
    return;
  }
  const selectedProtocol = protocol || selectWebSocketProtocol(req);
  if (!selectedProtocol) {
    writeRawStatus(clientSocket, 400, 'supported GraphQL WebSocket subprotocol required');
    return;
  }

  const requestPath = req.url;
  const headers = stripHopByHop(req.headers);
  delete headers.cookie;
  delete headers['x-brec-token'];
  delete headers['x-brec-csrf'];
  delete headers['x-brec-bootstrap'];
  headers.host = `127.0.0.1:${backend.port}`;
  headers.origin = `http://127.0.0.1:${backend.port}`;
  headers.connection = 'Upgrade';
  headers.upgrade = 'websocket';
  headers['sec-websocket-protocol'] = selectedProtocol;

  const upstream = http.request({
    host: '127.0.0.1', port: backend.port, path: requestPath, method: 'GET', headers,
  });
  const timeout = setTimeout(() => upstream.destroy(new Error('backend websocket handshake timeout')), 10_000);
  let settled = false;
  const fail = error => {
    clearTimeout(timeout);
    if (settled) return;
    settled = true;
    logger.log('ws-upstream-error', { code: error?.code || 'WS_UPSTREAM_ERROR' });
    writeRawStatus(clientSocket, 502, 'bad gateway');
  };
  upstream.once('error', fail);
  upstream.once('response', upstreamResponse => {
    clearTimeout(timeout);
    if (settled) { upstreamResponse.resume(); return; }
    settled = true;
    upstreamResponse.resume();
    writeRawStatus(clientSocket, 502, 'backend rejected websocket upgrade');
  });
  upstream.once('upgrade', async (upstreamResponse, backendSocket, upstreamHead) => {
    clearTimeout(timeout);
    if (settled) { backendSocket.destroy(); return; }
    if (upstreamResponse.statusCode !== 101) {
      settled = true;
      writeRawStatus(clientSocket, 502, 'backend rejected websocket upgrade');
      return;
    }
    settled = true;
    const selected = String(upstreamResponse.headers['sec-websocket-protocol'] || selectedProtocol);
    const responseHeaders = stripHopByHop(upstreamResponse.headers);
    responseHeaders.upgrade = 'websocket';
    responseHeaders.connection = 'Upgrade';
    responseHeaders['sec-websocket-protocol'] = selected;
    const headText = Object.entries(responseHeaders)
      .map(([name, value]) => `${name}: ${value}`).join('\r\n');
    clientSocket.write(`HTTP/1.1 101 Switching Protocols\r\n${headText}\r\n\r\n`);
    logger.log('ws-upgrade', { path: new URL(requestPath, origin).pathname });

    let closed = false;
    let heartbeat;
    let idleTimer;
    const closeBoth = async (sendClientClose = true, payload = Buffer.alloc(0)) => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearTimeout(idleTimer);
      if (sendClientClose && !clientSocket.destroyed) {
        clientSocket.write(encodeFrame(0x08, payload));
      }
      if (!backendSocket.destroyed) {
        backendSocket.write(encodeFrame(0x08, payload, { masked: true }));
      }
      const waits = [];
      if (!clientSocket.destroyed) waits.push(once(clientSocket, 'close').catch(() => {}));
      if (!backendSocket.destroyed) waits.push(once(backendSocket, 'close').catch(() => {}));
      const closeTimeout = setTimeout(() => {
        clientSocket.destroy();
        backendSocket.destroy();
      }, 2000);
      closeTimeout.unref();
      await Promise.all(waits);
      clearTimeout(closeTimeout);
      clientSocket.destroy();
      backendSocket.destroy();
      logger.log('ws-close');
    };
    clientSocket.birecorderClose = () => closeBoth(true);
    heartbeat = setInterval(() => {
      if (!closed && !backendSocket.destroyed) backendSocket.write(encodeFrame(0x09, crypto.randomBytes(4), { masked: true }));
    }, 30_000);
    heartbeat.unref();
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => closeBoth(true, Buffer.from([0x03, 0xf8])), 90_000); // 1008 policy violation
      idleTimer.unref();
    };
    resetIdle();

    const clientDecoder = new FrameDecoder(MAX_WS_MESSAGE, true);
    const backendDecoder = new FrameDecoder(MAX_WS_MESSAGE, false);
    let clientQueue = Promise.resolve();
    let backendQueue = Promise.resolve();

    const handleClientFrame = async frame => {
      if (closed) return;
      if (frame.opcode === 0x08) {
        if (!validClosePayload(frame.payload)) { await closeBoth(true, Buffer.from([0x03, 0xea])); return; }
        await closeBoth(true, frame.payload); return;
      }
      if (frame.opcode === 0x09) {
        backendSocket.write(encodeFrame(0x0a, frame.payload, { masked: true }));
        return;
      }
      if (frame.opcode === 0x0a) return;
    };
    const handleBackendFrame = async frame => {
      if (closed) return;
      if (frame.opcode === 0x08) {
        if (!validClosePayload(frame.payload)) { await closeBoth(false, Buffer.from([0x03, 0xea])); return; }
        await closeBoth(false, frame.payload); return;
      }
      if (frame.opcode === 0x09) {
        clientSocket.write(encodeFrame(0x0a, frame.payload));
        return;
      }
      if (frame.opcode === 0x0a) return;
    };
    const handleClientMessage = async message => {
      if (closed) return;
      // Outbound GraphQL operations are business input, not log/response data.
      // Redacting fields such as cookie/password here would corrupt valid mutations.
      backendSocket.write(encodeFrame(message.opcode, message.payload, { masked: true }));
    };
    const handleBackendMessage = async message => {
      if (closed) return;
      const payload = message.opcode === 0x01
        ? Buffer.from(redactJsonText(message.payload.toString('utf8')))
        : message.payload;
      clientSocket.write(encodeFrame(message.opcode, payload));
    };

    clientSocket.pause();
    backendSocket.pause();
    const pumpClient = async chunk => {
      resetIdle();
      clientQueue = clientQueue.then(async () => {
        try { clientDecoder.push(chunk, handleClientFrame, handleClientMessage); }
        catch (error) { logger.log('ws-client-error', { message: String(error?.message || 'decode-error') }); await closeBoth(true, Buffer.from([0x03, 0xea])); }
      });
      await clientQueue;
      if (!closed) clientSocket.resume();
    };
    const pumpBackend = async chunk => {
      resetIdle();
      backendQueue = backendQueue.then(async () => {
        try { backendDecoder.push(chunk, handleBackendFrame, handleBackendMessage); }
        catch (error) { logger.log('ws-backend-error', { message: String(error?.message || 'decode-error') }); await closeBoth(false, Buffer.from([0x03, 0xea])); }
      });
      await backendQueue;
      if (!closed) backendSocket.resume();
    };
    clientSocket.on('data', pumpClient);
    backendSocket.on('data', pumpBackend);
    clientSocket.once('error', () => closeBoth(false));
    backendSocket.once('error', () => closeBoth(false));
    clientSocket.once('close', () => closeBoth(false));
    backendSocket.once('close', () => closeBoth(false));
    if (head?.length) await pumpClient(head);
    if (upstreamHead?.length) await pumpBackend(upstreamHead);
    clientSocket.resume();
    backendSocket.resume();
  });
  upstream.end();
}

export function selectWebSocketProtocol(req) {
  const protocols = String(req.headers['sec-websocket-protocol'] || '')
    .split(',').map(item => item.trim());
  if (protocols.includes(WS_PROTOCOL)) return WS_PROTOCOL;
  if (protocols.includes(LEGACY_WS_PROTOCOL)) return LEGACY_WS_PROTOCOL;
  return null;
}
