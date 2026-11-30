import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';

function frame(payload, opcode = 0x01) {
  const body = Buffer.from(payload);
  const header = body.length < 126 ? Buffer.alloc(2) : Buffer.alloc(4);
  header[0] = 0x80 | opcode;
  if (body.length < 126) header[1] = body.length;
  else { header[1] = 126; header.writeUInt16BE(body.length, 2); }
  return Buffer.concat([header, body]);
}

function decodeOne(buffer) {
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
  const masked = Boolean(buffer[1] & 0x80);
  if (masked) offset += 4;
  if (buffer.length < offset + length) return null;
  let payload = buffer.subarray(offset, offset + length);
  if (masked) {
    const mask = buffer.subarray(offset - 4, offset);
    payload = Buffer.from(payload);
    for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
  }
  return { opcode: buffer[0] & 0x0f, payload, length: offset + length };
}

export async function startMockBackend() {
  const sockets = new Set();
  const rooms = [];
  let globalConfig = {
    optionalCookie: 'MOCK-COOKIE-SECRET',
    optionalUserScript: 'MOCK-USER-SCRIPT-SECRET',
    optionalLiveApiHost: 'MOCK-LIVE-HOST-SECRET',
    optionalRecordingQuality: { hasValue: true, value: '原画' },
    optionalCuttingMode: { hasValue: false, value: 0 },
    optionalCuttingNumber: { hasValue: false, value: 0 },
    webhook: { url: 'MOCK-WEBHOOK-SECRET' },
    nested: [{ password: 'MOCK-PASSWORD-SECRET' }, { harmless: 'visible' }],
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const json = (status, value) => {
      const output = Buffer.from(JSON.stringify(value));
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': output.length,
        'access-control-allow-origin': '*',
        'access-control-allow-credentials': 'true',
        'set-cookie': 'backend_cookie=must-not-pass; Path=/',
        'x-content-type-options': 'backend-value-must-not-pass',
      });
      res.end(output);
    };
    if (url.pathname === '/api/version') return json(200, { version: 'mock-1.0', majorMinorPatch: '2.20.0', semVer: '2.20.0' });
    if (url.pathname === '/api/room' && req.method === 'GET') return json(200, rooms);
    if (url.pathname === '/api/room' && req.method === 'POST') {
      const draft = JSON.parse(body.toString('utf8') || '{}');
      const room = {
        objectId: `00000000-0000-4000-8000-${String(draft.roomId).padStart(12, '0')}`,
        roomId: Number(draft.roomId), shortId: Number(draft.roomId), autoRecord: draft.autoRecord === true,
        name: 'Mock 主播', title: 'Mock 直播间', streaming: true, recording: false,
        recordingStats: { sessionDuration: 1200 }, ioStats: { networkMbps: 6.28, startTime: new Date().toISOString() },
      };
      rooms.push(room);
      return json(200, room);
    }
    const roomMatch = url.pathname.match(/^\/api\/room\/([^/]+)(?:\/(config|start|stop|split))?$/);
    if (roomMatch) {
      const room = rooms.find(item => item.objectId === roomMatch[1]);
      if (!room) return json(404, { message: 'Room not found' });
      if (!roomMatch[2] && req.method === 'DELETE') {
        rooms.splice(rooms.indexOf(room), 1);
        return json(200, room);
      }
      if (roomMatch[2] === 'config') room.autoRecord = JSON.parse(body.toString('utf8') || '{}').autoRecord === true;
      if (roomMatch[2] === 'start') room.recording = true;
      if (roomMatch[2] === 'stop') room.recording = false;
      return json(200, room);
    }
    if (url.pathname === '/api/log/fetch') return json(200, {
      continuous: true, cursor: 2,
      logs: [
        JSON.stringify({ timestamp: new Date().toISOString(), level: 'info', category: 'core', message: 'mock core log' }),
        JSON.stringify({ timestamp: new Date().toISOString(), level: 'warning', category: 'recorder', message: 'token=mock-log-secret' }),
      ],
    });
    if (url.pathname === '/api/config/global' && req.method === 'GET') return json(200, globalConfig);
    if (url.pathname === '/api/config/global' && req.method === 'POST') {
      globalConfig = { ...globalConfig, ...JSON.parse(body.toString('utf8') || '{}') };
      return json(200, globalConfig);
    }
    if (url.pathname === '/api/echo') return json(200, {
      received: true,
      gatewayTokenLeaked: req.headers['x-brec-token'] || null,
      gatewayCsrfLeaked: req.headers['x-brec-csrf'] || null,
      upstreamSessionHeader: req.headers.cookie || null,
      backendOrigin: req.headers.origin || null,
      body: body.toString('utf8'),
    });
    if (url.pathname === '/api/slow') {
      await new Promise(resolve => setTimeout(resolve, Number(url.searchParams.get('ms') || 200)));
      return json(200, { slow: true });
    }
    if (url.pathname === '/api/invalid-json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{bad cookie=MOCK-INVALID-SECRET');
      return;
    }
    if (url.pathname === '/api/gzip-secret') {
      const body = zlib.gzipSync(JSON.stringify({ cookie: 'MOCK-GZIP-SECRET' }));
      res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip', 'content-length': body.length });
      res.end(body);
      return;
    }
    if (url.pathname === '/graphql') return json(200, {
      data: { __typename: 'Query', optionalCookie: 'MOCK-GRAPHQL-COOKIE', harmless: 'visible' },
    });
    if (url.pathname.startsWith('/file/')) return json(200, { secretFile: 'MOCK-FILE-SECRET' });
    return json(404, { error: 'mock not found' });
  });

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const protocols = String(req.headers['sec-websocket-protocol'] || '').split(',').map(item => item.trim());
    if (url.pathname !== '/graphql' || !protocols.includes('graphql-transport-ws') ||
        req.headers.origin !== `http://127.0.0.1:${server.address().port}`) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const accept = crypto.createHash('sha1')
      .update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: graphql-transport-ws\r\n\r\n`);
    sockets.add(socket);
    let buffer = Buffer.alloc(0);
    socket.on('data', chunk => {
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
      let parsed;
      while ((parsed = decodeOne(buffer))) {
        buffer = buffer.subarray(parsed.length);
        if (parsed.opcode === 0x08) { socket.end(frame(parsed.payload, 0x08)); return; }
        if (parsed.opcode === 0x09) { socket.write(frame(parsed.payload, 0x0a)); continue; }
        if (parsed.opcode !== 0x01) continue;
        const message = JSON.parse(parsed.payload.toString('utf8'));
        if (message.type === 'connection_init') socket.write(frame(JSON.stringify({ type: 'connection_ack' })));
        if (message.type === 'subscribe') socket.write(frame(JSON.stringify({
          type: 'next', id: message.id,
          payload: { data: { optionalCookie: 'MOCK-WS-COOKIE', harmless: 'visible', receivedQuery: message.payload?.query || '' } },
        })));
      }
    });
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    server,
    port: server.address().port,
    async stop() {
      for (const socket of sockets) socket.destroy();
      await new Promise(resolve => server.close(resolve));
    },
  };
}
