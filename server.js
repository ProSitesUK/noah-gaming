// ============================================================================
// STRIKER 3D — Zero-Dependency Node.js WebSocket Relay Server (Ploi / Nginx)
// Uses ONLY built-in Node.js 'http' & 'crypto' (no npm install required!)
// Proxied by Nginx at /ws -> http://127.0.0.1:3001
// ============================================================================
const http = require('http');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = '127.0.0.1';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// rooms: Map<roomCode, { host: client, client: client | null, hostName: string }>
const rooms = new Map();
const clients = new Set();

function buildFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  return Buffer.concat([header, payloadBuf]);
}

function createClient(socket) {
  const c = {
    socket,
    open: true,
    isAlive: true,
    roomCode: null,
    role: null,
    sendText(str) {
      if (!c.open || socket.destroyed) return;
      try {
        socket.write(buildFrame(0x1, Buffer.from(str, 'utf8')));
      } catch (e) {}
    },
    sendJson(obj) {
      c.sendText(JSON.stringify(obj));
    },
    ping() {
      if (!c.open || socket.destroyed) return;
      try {
        socket.write(buildFrame(0x9, Buffer.alloc(0)));
      } catch (e) {}
    },
    close() {
      if (!c.open) return;
      c.open = false;
      try { socket.write(buildFrame(0x8, Buffer.alloc(0))); } catch (e) {}
      try { socket.end(); } catch (e) {}
    }
  };
  return c;
}

function cleanupClient(c) {
  clients.delete(c);
  const code = c.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  if (!room) {
    c.roomCode = null;
    return;
  }

  if (room.host === c) {
    if (room.client && room.client.open) {
      room.client.sendJson({ t: 'bye' });
      room.client.roomCode = null;
    }
    rooms.delete(code);
  } else if (room.client === c) {
    room.client = null;
    if (room.host && room.host.open) {
      room.host.sendJson({ t: 'bye' });
    }
  }
  c.roomCode = null;
}

function handleTextMessage(c, rawText) {
  let msg;
  try {
    msg = JSON.parse(rawText);
  } catch (e) {
    return;
  }
  if (!msg || typeof msg !== 'object') return;

  // 1. Host creates a room
  if (msg.t === 'ws_host') {
    cleanupClient(c);
    clients.add(c);
    const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!code) {
      c.sendJson({ t: 'ws_error', msg: 'Invalid room code.' });
      return;
    }
    if (rooms.has(code)) {
      const old = rooms.get(code);
      if (!old.host || !old.host.open) {
        rooms.delete(code);
      } else {
        c.sendJson({ t: 'ws_error', msg: 'Room code ' + code + ' is already in use. Click Host again!' });
        return;
      }
    }
    c.roomCode = code;
    c.role = 'host';
    rooms.set(code, {
      host: c,
      client: null,
      hostName: String(msg.name || 'HOST').slice(0, 16)
    });
    c.sendJson({ t: 'ws_hosted', room: code });
    return;
  }

  // 2. Guest joins an existing room
  if (msg.t === 'ws_join') {
    cleanupClient(c);
    clients.add(c);
    const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const room = rooms.get(code);
    if (!room || !room.host || !room.host.open) {
      c.sendJson({ t: 'ws_error', msg: 'Room ' + code + ' not found! Make sure Host clicked Host first.' });
      return;
    }
    if (room.client && room.client.open) {
      c.sendJson({ t: 'ws_error', msg: 'Room ' + code + ' is already full.' });
      return;
    }
    c.roomCode = code;
    c.role = 'client';
    room.client = c;

    const guestName = String(msg.name || 'PLAYER 2').slice(0, 16);
    room.host.sendJson({ t: 'hello', name: guestName });
    c.sendJson({ t: 'welcome', name: room.hostName });
    return;
  }

  // 3. Relay all gameplay packets directly to the paired peer in this room
  const code = c.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  if (!room) return;

  const target = c.role === 'host' ? room.client : room.host;
  if (target && target.open) {
    target.sendText(rawText);
  }
}

const server = http.createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.url === '/ws-health' || req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, clients: clients.size, uptimeSec: Math.round(process.uptime()) }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Striker 3D WebSocket Relay Server is running.\n');
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  socket.setNoDelay(true);

  const client = createClient(socket);
  clients.add(client);

  let buf = Buffer.alloc(0);
  let fragChunks = [];

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let pos = 2;

      if (len === 126) {
        if (buf.length < 4) break;
        len = buf.readUInt16BE(2);
        pos = 4;
      } else if (len === 127) {
        if (buf.length < 10) break;
        len = buf.readUInt32BE(6);
        pos = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buf.length < pos + maskLen + len) break;

      let mask = null;
      if (masked) {
        mask = buf.subarray(pos, pos + 4);
        pos += 4;
      }

      const payload = Buffer.from(buf.subarray(pos, pos + len));
      buf = buf.subarray(pos + len);

      if (masked && mask) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= mask[i & 3];
        }
      }

      if (opcode === 0x8) {
        client.close();
        cleanupClient(client);
        return;
      } else if (opcode === 0x9) {
        // Respond to ping with pong
        try { socket.write(buildFrame(0xA, payload)); } catch (e) {}
      } else if (opcode === 0xA) {
        client.isAlive = true;
      } else if (opcode === 0x1 || opcode === 0x0) {
        if (opcode === 0x1) fragChunks = [payload];
        else fragChunks.push(payload);
        if (fin) {
          const full = fragChunks.length === 1 ? fragChunks[0] : Buffer.concat(fragChunks);
          fragChunks = [];
          handleTextMessage(client, full.toString('utf8'));
        }
      }
    }
  });

  socket.on('close', () => {
    client.open = false;
    cleanupClient(client);
  });
  socket.on('error', () => {
    client.open = false;
    cleanupClient(client);
  });
});

// Heartbeat pings every 25s so Cloudflare & Nginx keep WebSockets alive
setInterval(() => {
  clients.forEach((c) => {
    if (!c.isAlive) {
      c.close();
      cleanupClient(c);
      return;
    }
    c.isAlive = false;
    c.ping();
  });
}, 25000);

server.listen(PORT, HOST, () => {
  console.log('Striker 3D Zero-Dep WebSocket Relay listening on http://' + HOST + ':' + PORT);
});
