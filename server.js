// ============================================================================
// STRIKER 3D — Zero-Dependency Multi-Player WebSocket Room Server (Ploi)
// Supports 1v1 (2 players), 2v2 (4 players), 3v3 (6 players), Waiting Lobby,
// and "Start with Bots"! Uses ONLY built-in Node.js 'http' & 'crypto'.
// Proxied by Nginx at /ws -> http://127.0.0.1:3001
// ============================================================================
const http = require('http');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = '127.0.0.1';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// rooms: Map<roomCode, { code, host, sport, format, maxPlayers, started, slots: Map<slotIdx, {slot, team, name, client}> }>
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
    slot: -1,
    team: 0,
    name: 'PLAYER',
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

function serializeSlots(room) {
  const out = [];
  for (let s = 0; s < room.maxPlayers; s++) {
    const entry = room.slots.get(s);
    if (entry && entry.client && entry.client.open) {
      out.push({ slot: s, team: s % 2, name: entry.name });
    }
  }
  return out;
}

function broadcastRoom(room, obj, excludeClient) {
  const txt = JSON.stringify(obj);
  room.slots.forEach((entry) => {
    if (entry.client && entry.client.open && entry.client !== excludeClient) {
      entry.client.sendText(txt);
    }
  });
}

function broadcastLobby(room) {
  broadcastRoom(room, {
    t: 'ws_lobby',
    room: room.code,
    sport: room.sport,
    format: room.format,
    maxPlayers: room.maxPlayers,
    started: room.started,
    slots: serializeSlots(room)
  });
}

function startRoomMatch(room, withBots) {
  if (room.started) return;
  room.started = true;
  broadcastRoom(room, {
    t: 'ws_start',
    room: room.code,
    sport: room.sport,
    format: room.format,
    maxPlayers: room.maxPlayers,
    withBots: !!withBots,
    slots: serializeSlots(room)
  });
}

function cleanupClient(c) {
  clients.delete(c);
  const code = c.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  c.roomCode = null;
  if (!room) return;

  if (room.host === c) {
    // Host closed the room -> notify all guests
    broadcastRoom(room, { t: 'bye', reason: 'Host closed the room.' }, c);
    room.slots.forEach((entry) => {
      if (entry.client) entry.client.roomCode = null;
    });
    rooms.delete(code);
  } else {
    room.slots.delete(c.slot);
    if (room.started) {
      if (room.host && room.host.open) {
        room.host.sendJson({ t: 'slot_left', slot: c.slot, name: c.name, slots: serializeSlots(room) });
      }
      broadcastRoom(room, { t: 'ws_lobby', room: room.code, sport: room.sport, format: room.format, maxPlayers: room.maxPlayers, started: true, slots: serializeSlots(room) }, c);
    } else {
      broadcastLobby(room);
    }
  }
}

function handleTextMessage(c, rawText) {
  let msg;
  try {
    msg = JSON.parse(rawText);
  } catch (e) {
    return;
  }
  if (!msg || typeof msg !== 'object') return;

  // 1. Host creates a multi-player room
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

    const sport = msg.sport === 'rugby' ? 'rugby' : 'football';
    const format = Math.max(1, Math.min(7, parseInt(msg.format || 2, 10) || 2));
    // Expected human slots: 1v1=2, 2v2=4, 3v3=6 (cap at 6 for Rugby 5v5/7v7 or 2*format)
    const maxPlayers = Math.max(2, Math.min(6, parseInt(msg.maxPlayers || (format * 2), 10) || 2));
    const name = String(msg.name || 'HOST').trim().slice(0, 16) || 'HOST';

    c.roomCode = code;
    c.role = 'host';
    c.slot = 0;
    c.team = 0;
    c.name = name;

    const room = {
      code,
      host: c,
      sport,
      format,
      maxPlayers,
      started: false,
      slots: new Map()
    };
    room.slots.set(0, { slot: 0, team: 0, name, client: c });
    rooms.set(code, room);

    c.sendJson({ t: 'ws_hosted', room: code, slot: 0, team: 0, maxPlayers, sport, format });
    broadcastLobby(room);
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

    // Find first open slot (balances Team 1, Team 0, Team 1, Team 0...)
    let assignedSlot = -1;
    for (let s = 1; s < room.maxPlayers; s++) {
      const existing = room.slots.get(s);
      if (!existing || !existing.client || !existing.client.open) {
        assignedSlot = s;
        break;
      }
    }
    if (assignedSlot === -1) {
      c.sendJson({ t: 'ws_error', msg: 'Room ' + code + ' is already full (' + room.maxPlayers + '/' + room.maxPlayers + ').' });
      return;
    }

    const guestName = String(msg.name || ('PLAYER ' + (assignedSlot + 1))).trim().slice(0, 16) || 'PLAYER';
    c.roomCode = code;
    c.role = 'client';
    c.slot = assignedSlot;
    c.team = assignedSlot % 2;
    c.name = guestName;

    room.slots.set(assignedSlot, { slot: assignedSlot, team: c.team, name: guestName, client: c });

    c.sendJson({
      t: 'ws_joined',
      room: code,
      slot: assignedSlot,
      team: c.team,
      sport: room.sport,
      format: room.format,
      maxPlayers: room.maxPlayers,
      started: room.started,
      slots: serializeSlots(room)
    });

    broadcastLobby(room);

    // If match already started (e.g. drop-in to an empty bot slot), start this guest immediately!
    if (room.started) {
      c.sendJson({
        t: 'ws_start',
        room: code,
        sport: room.sport,
        format: room.format,
        maxPlayers: room.maxPlayers,
        withBots: true,
        slots: serializeSlots(room)
      });
      if (room.host && room.host.open) {
        room.host.sendJson({ t: 'slot_joined', slot: assignedSlot, team: c.team, name: guestName, slots: serializeSlots(room) });
      }
    } else if (room.slots.size >= room.maxPlayers) {
      // ALL PLAYERS JOINED! Auto-start the match!
      startRoomMatch(room, false);
    }
    return;
  }

  // 3. Host clicks "Start with Bots" before room is full!
  if (msg.t === 'ws_start_bots') {
    const room = c.roomCode ? rooms.get(c.roomCode) : null;
    if (!room || room.host !== c) return;
    startRoomMatch(room, true);
    return;
  }

  // 4. Relay gameplay packets
  const code = c.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  if (!room) return;

  if (msg.t === 'ping') {
    c.sendJson({ t: 'pong', ts: msg.ts });
    return;
  }

  if (c.role === 'host') {
    // Host broadcasts snapshots, events, or config updates to ALL connected guests
    broadcastRoom(room, msg, c);
  } else {
    // Guest sends inputs/profile directly to Host, tagged with their exact slot!
    if (room.host && room.host.open) {
      msg.slot = c.slot;
      room.host.sendJson(msg);
    }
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
  res.end('Striker 3D Multi-Player WebSocket Relay Server is running.\n');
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
  console.log('Striker 3D Multi-Player WebSocket Relay listening on http://' + HOST + ':' + PORT);
});
