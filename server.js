// ============================================================================
// STRIKER 3D — Lightweight WebSocket Room Relay Server (Ploi / Node.js)
// Proxied by Nginx at /ws -> http://127.0.0.1:3001
// ============================================================================
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = '127.0.0.1';

// rooms: Map<roomCode, { host: ws, client: ws | null, hostName: string, createdAt: number }>
const rooms = new Map();

function safeSend(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (e) {}
  }
}

const server = http.createServer((req, res) => {
  if (req.url === '/ws-health' || req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, uptimeSec: Math.round(process.uptime()) }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Striker 3D WebSocket Relay Server is running.\n');
});

const wss = new WebSocketServer({ server });

function cleanupSocket(ws) {
  const code = ws._roomCode;
  if (!code) return;
  const room = rooms.get(code);
  if (!room) return;

  if (room.host === ws) {
    if (room.client) {
      safeSend(room.client, { t: 'bye' });
      room.client._roomCode = null;
    }
    rooms.delete(code);
  } else if (room.client === ws) {
    room.client = null;
    if (room.host) {
      safeSend(room.host, { t: 'bye' });
    }
  }
  ws._roomCode = null;
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws._roomCode = null;
  ws._role = null;

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (e) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    // 1. Host creates a room
    if (msg.t === 'ws_host') {
      cleanupSocket(ws);
      const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) {
        safeSend(ws, { t: 'ws_error', msg: 'Invalid room code.' });
        return;
      }
      if (rooms.has(code)) {
        // Close stale room if previous host disconnected
        const old = rooms.get(code);
        if (!old.host || old.host.readyState !== 1) {
          rooms.delete(code);
        } else {
          safeSend(ws, { t: 'ws_error', msg: 'Room code ' + code + ' is already in use. Click Host again!' });
          return;
        }
      }
      ws._roomCode = code;
      ws._role = 'host';
      rooms.set(code, {
        host: ws,
        client: null,
        hostName: String(msg.name || 'HOST').slice(0, 16),
        createdAt: Date.now()
      });
      safeSend(ws, { t: 'ws_hosted', room: code });
      return;
    }

    // 2. Guest joins an existing room
    if (msg.t === 'ws_join') {
      cleanupSocket(ws);
      const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const room = rooms.get(code);
      if (!room || !room.host || room.host.readyState !== 1) {
        safeSend(ws, { t: 'ws_error', msg: 'Room ' + code + ' not found! Make sure the Host created the room first.' });
        return;
      }
      if (room.client && room.client.readyState === 1) {
        safeSend(ws, { t: 'ws_error', msg: 'Room ' + code + ' is already full.' });
        return;
      }
      ws._roomCode = code;
      ws._role = 'client';
      room.client = ws;

      const guestName = String(msg.name || 'PLAYER 2').slice(0, 16);
      // Pair Host and Guest immediately!
      safeSend(room.host, { t: 'hello', name: guestName });
      safeSend(ws, { t: 'welcome', name: room.hostName });
      return;
    }

    // 3. Relay all gameplay packets directly to the paired peer in this room
    const code = ws._roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    const target = ws._role === 'host' ? room.client : room.host;
    if (target && target.readyState === 1) {
      // Forward raw string directly for ultra-low CPU & latency!
      try { target.send(raw.toString()); } catch (e) {}
    }
  });

  ws.on('close', () => cleanupSocket(ws));
  ws.on('error', () => cleanupSocket(ws));
});

// Keep connections alive through Nginx proxies & prune dead sockets every 25s
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) {
      cleanupSocket(ws);
      return ws.terminate();
    }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) {}
  });
}, 25000);

server.listen(PORT, HOST, () => {
  console.log('Striker 3D WebSocket Relay listening on http://' + HOST + ':' + PORT);
});
