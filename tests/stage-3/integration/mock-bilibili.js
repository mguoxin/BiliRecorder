import fs from 'node:fs';
import http from 'node:http';

export async function startMockBilibili({ flvFile, roomId, onRequest = () => {}, loop = false }) {
  const stat = fs.statSync(flvFile);
  const sockets = new Set();
  const responses = new Set();
  let paused = false;
  const requests = [];

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const record = { at: new Date().toISOString(), method: req.method, path: url.pathname, query: url.search };
    requests.push(record);
    onRequest(record);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');

    if (url.pathname === '/x/web-interface/nav') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 0, message: '0', ttl: 1, data: { isLogin: false, wbi_img: {
        img_url: 'https://local.invalid/wbi/7cd084941338484aae1ad2745f840c9.png',
        sub_url: 'https://local.invalid/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
      } } }));
      return;
    }
    if (url.pathname === '/xlive/web-room/v1/index/getInfoByRoom') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 0, message: '0', ttl: 1, data: {
        room_info: { uid: 123456789, room_id: roomId, short_id: roomId, live_status: 1, area_id: 1, parent_area_id: 0, area_name: 'Synthetic', parent_area_name: 'Test', title: 'Offline integration stream', cover: '' },
        anchor_info: { base_info: { uname: 'OfflineIntegration' } },
      } }));
      return;
    }
    if (url.pathname === '/xlive/web-room/v1/index/getDanmuInfo') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 0, message: '0', ttl: 1, data: { token: 'synthetic-mock-token', host_list: [{ host: '127.0.0.1', port: 9, ws_port: 9, wss_port: 9 }] } }));
      return;
    }
    if (url.pathname === '/xlive/web-room/v2/index/getRoomPlayInfo') {
      const host = `http://127.0.0.1:${server.address().port}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 0, message: '0', ttl: 1, data: {
        live_status: 1, encrypted: false, playurl_info: { playurl: { stream: [{
          protocol_name: 'http_stream', format: [{ format_name: 'flv', codec: [{
            codec_name: 'avc', current_qn: 10000, accept_qn: [10000], base_url: '/synthetic.flv',
            url_info: [{ host, extra: '' }],
          }] }],
        }] } },
      } }));
      return;
    }
    if (url.pathname === '/__pause') {
      paused = true;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ paused: true }));
      return;
    }
    if (url.pathname === '/__resume') {
      paused = false;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ paused: false }));
      return;
    }
    if (url.pathname === '/__status') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ paused, requests: requests.length }));
      return;
    }
    if (url.pathname === '/synthetic.flv' && ['GET', 'HEAD'].includes(req.method)) {
      if (paused) {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'synthetic network interruption' }));
        return;
      }
      res.writeHead(200, {
        'content-type': 'video/x-flv',
        ...(loop ? {} : { 'content-length': stat.size }),
        'accept-ranges': 'none',
      });
      if (req.method === 'HEAD') { res.end(); return; }
      let offset = 0;
      const timer = setInterval(() => {
        if (res.destroyed) { clearInterval(timer); res.end(); return; }
        if (offset >= stat.size) {
          if (!loop) { clearInterval(timer); res.end(); return; }
          offset = 0;
        }
        const length = Math.min(16 * 1024, stat.size - offset);
        const chunk = Buffer.allocUnsafe(length);
        const fd = fs.openSync(flvFile, 'r');
        try { fs.readSync(fd, chunk, 0, length, offset); } finally { fs.closeSync(fd); }
        offset += length;
        res.write(chunk);
      }, 100);
      responses.add(res);
      res.on('close', () => { clearInterval(timer); responses.delete(res); });
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: -404, message: 'mock route not found' }));
  });

  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    requests,
    async close() {
      for (const response of [...responses]) response.destroy();
      for (const socket of [...sockets]) socket.destroy();
      await new Promise(resolve => server.close(resolve));
    },
  };
}
