// ============================================================================
// STRIKER 3D — Multiplayer WebSocket Relay + Activity Tracker + Admin Backend
// - WebSocket Multiplayer: /ws & /ws-health (1v1 / 2v2 / 3v3 lobbies + bots)
// - Public Activity Tracking: POST /api/track, POST /api/heartbeat
// - Private Owner-Only Admin Backend: /admin & /api/admin/*
// - Unified Database: SQLite locally (Node 24 node:sqlite), MySQL on Ploi
// ============================================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = '127.0.0.1';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const COOKIE_NAME = 'striker_admin_sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PUBLIC_DIR = path.join(__dirname, 'public');

// Safe static files allowed to be served from ./public when testing locally on :3001
const PUBLIC_STATIC_FILES = new Set([
  'index.html', 'style.css', 'game.js', 'renderer.js', 'physics.js', 'ai.js',
  'rugby_physics.js', 'rugby_ai.js', 'audio.js', 'network.js', 'tracker.js',
  'admin.html', 'admin.css', 'admin.js'
]);
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

// In-memory brute-force rate limit for /api/admin/login (IP -> { count, resetAt })
const loginRateLimit = new Map();
// In-memory light rate limit for /api/track (IP -> { count, resetAt })
const trackRateLimit = new Map();

// rooms: Map<roomCode, { code, host, sport, format, maxPlayers, started, slots: Map<slotIdx, {slot, team, name, client}> }>
const rooms = new Map();
const clients = new Set();

// ============================================================================
// Password Hashing, Cookie Parsing & Request Helpers
// ============================================================================
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return 'scrypt$' + salt + '$' + derived;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = parts[1];
  const expectedHex = parts[2];
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch (e) {
    return false;
  }
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function getClientIp(req) {
  const cf = req.headers['cf-connecting-ip'];
  if (cf && typeof cf === 'string') return cf.trim().slice(0, 64);
  const xff = req.headers['x-forwarded-for'];
  if (xff && typeof xff === 'string') return xff.split(',')[0].trim().slice(0, 64);
  const raw = (req.socket && req.socket.remoteAddress) || '';
  return raw.replace(/^::ffff:/, '').slice(0, 64);
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  raw.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
  });
  return out;
}

function buildSessionCookie(req, token, maxAgeSec) {
  const isHttps = req.headers['x-forwarded-proto'] === 'https' ||
    (req.headers['cf-visitor'] && String(req.headers['cf-visitor']).includes('https'));
  const parts = [
    COOKIE_NAME + '=' + encodeURIComponent(token),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + maxAgeSec
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function readJsonBody(req, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        try { req.destroy(); } catch (e) {}
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, obj, extraHeaders) {
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, extraHeaders || {});
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(obj));
}

function checkRateLimit(map, key, maxHits, windowMs) {
  const now = Date.now();
  let rec = map.get(key);
  if (!rec || rec.resetAt <= now) {
    rec = { count: 0, resetAt: now + windowMs };
    map.set(key, rec);
  }
  rec.count++;
  return rec.count <= maxHits;
}

async function getAuthenticatedAdmin(req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[COOKIE_NAME];
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);
  return db.getAdminSession(tokenHash);
}

function getActiveRoomsSummary() {
  const list = [];
  rooms.forEach((room) => {
    list.push({
      code: room.code,
      sport: room.sport,
      format: room.format + 'v' + room.format,
      maxPlayers: room.maxPlayers,
      started: room.started,
      players: serializeSlots(room).map((s) => ({ slot: s.slot, team: s.team, name: s.name }))
    });
  });
  return list;
}

function safeLogDb(entry) {
  db.logActivity(entry).catch((e) => {
    console.warn('[DB] Activity log error:', e.message);
  });
}

// ============================================================================
// WebSocket Frame Helpers & Multi-Player Room Server
// ============================================================================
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

function createClient(socket, ip) {
  const c = {
    socket,
    ip: ip || '',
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
  const slots = serializeSlots(room);
  broadcastRoom(room, {
    t: 'ws_start',
    room: room.code,
    sport: room.sport,
    format: room.format,
    maxPlayers: room.maxPlayers,
    withBots: !!withBots,
    slots
  });
  safeLogDb({
    username: room.host ? room.host.name : 'HOST',
    eventType: withBots ? 'ws_start_bots' : 'ws_start_full',
    sport: room.sport,
    mode: 'online',
    roomCode: room.code,
    details: { format: room.format + 'v' + room.format, humans: slots.length, maxPlayers: room.maxPlayers, players: slots.map((s) => s.name) },
    ip: room.host ? room.host.ip : ''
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
    broadcastRoom(room, { t: 'bye', reason: 'Host closed the room.' }, c);
    room.slots.forEach((entry) => {
      if (entry.client) entry.client.roomCode = null;
    });
    rooms.delete(code);
    safeLogDb({
      username: c.name,
      eventType: 'ws_room_closed',
      sport: room.sport,
      mode: 'online',
      roomCode: code,
      details: { reason: 'host_left' },
      ip: c.ip
    });
  } else {
    room.slots.delete(c.slot);
    safeLogDb({
      username: c.name,
      eventType: 'ws_leave',
      sport: room.sport,
      mode: 'online',
      roomCode: code,
      details: { slot: c.slot },
      ip: c.ip
    });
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
    safeLogDb({
      username: name,
      eventType: 'ws_host',
      sport,
      mode: 'online',
      roomCode: code,
      details: { format: format + 'v' + format, maxPlayers },
      ip: c.ip
    });
    return;
  }

  if (msg.t === 'ws_join') {
    cleanupClient(c);
    clients.add(c);
    const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const room = rooms.get(code);
    if (!room || !room.host || !room.host.open) {
      c.sendJson({ t: 'ws_error', msg: 'Room ' + code + ' not found! Make sure Host clicked Host first.' });
      return;
    }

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
    safeLogDb({
      username: guestName,
      eventType: 'ws_join',
      sport: room.sport,
      mode: 'online',
      roomCode: code,
      details: { slot: assignedSlot, team: c.team, joinedCount: room.slots.size, maxPlayers: room.maxPlayers },
      ip: c.ip
    });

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
      startRoomMatch(room, false);
    }
    return;
  }

  if (msg.t === 'ws_start_bots') {
    const room = c.roomCode ? rooms.get(c.roomCode) : null;
    if (!room || room.host !== c) return;
    startRoomMatch(room, true);
    return;
  }

  const code = c.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  if (!room) return;

  if (msg.t === 'ping') {
    c.sendJson({ t: 'pong', ts: msg.ts });
    return;
  }

  if (c.role === 'host') {
    broadcastRoom(room, msg, c);
  } else {
    if (room.host && room.host.open) {
      msg.slot = c.slot;
      room.host.sendJson(msg);
    }
  }
}

// ============================================================================
// HTTP Request Router (/ws-health, /api/track, /api/admin/*, /admin, static)
// ============================================================================
async function handleHttpRequest(req, res) {
  const urlObj = new URL(req.url, 'http://localhost');
  const pathname = urlObj.pathname;
  const method = (req.method || 'GET').toUpperCase();
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || '').slice(0, 250);

  // Health check
  if (pathname === '/ws-health' || pathname === '/health') {
    return sendJson(res, 200, {
      ok: true,
      rooms: rooms.size,
      clients: clients.size,
      db: db.getDriverInfo().driver,
      uptimeSec: Math.round(process.uptime())
    });
  }

  // --- Public Game Telemetry: POST /api/track ---
  if (pathname === '/api/track' && method === 'POST') {
    if (!checkRateLimit(trackRateLimit, ip, 120, 60 * 1000)) {
      return sendJson(res, 429, { error: 'Rate limit exceeded' });
    }
    let body;
    try { body = await readJsonBody(req, 6144); } catch (e) { return sendJson(res, 400, { error: e.message }); }

    const sessionId = String(body.sessionId || '').trim().slice(0, 64);
    const username = String(body.username || 'GUEST').trim().slice(0, 40) || 'GUEST';
    const eventType = String(body.eventType || 'event').trim().slice(0, 48);
    const sport = String(body.sport || '').trim().slice(0, 24);
    const mode = String(body.mode || '').trim().slice(0, 24);
    const roomCode = String(body.roomCode || '').trim().slice(0, 16);
    const page = String(body.page || '').trim().slice(0, 48);
    const details = body.details && typeof body.details === 'object' ? body.details : {};

    if (sessionId) {
      await db.upsertPlayerSession({
        sessionId,
        username,
        ip,
        userAgent: ua,
        page: page || undefined,
        sport: sport || undefined,
        mode: mode || undefined,
        roomCode,
        incMatch: eventType === 'match_start',
        incGoal: eventType === 'goal_scored' || eventType === 'try_scored',
        incEvent: true
      });
    }

    await db.logActivity({
      sessionId,
      username,
      eventType,
      sport,
      mode,
      roomCode,
      details,
      ip
    });

    return sendJson(res, 200, { ok: true });
  }

  // --- Public Presence Heartbeat: POST /api/heartbeat ---
  if (pathname === '/api/heartbeat' && method === 'POST') {
    if (!checkRateLimit(trackRateLimit, ip + ':hb', 30, 60 * 1000)) {
      return sendJson(res, 200, { ok: true });
    }
    let body;
    try { body = await readJsonBody(req, 2048); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const sessionId = String(body.sessionId || '').trim().slice(0, 64);
    if (sessionId) {
      await db.upsertPlayerSession({
        sessionId,
        username: String(body.username || 'GUEST').trim().slice(0, 40),
        ip,
        userAgent: ua,
        page: String(body.page || 'menu').trim().slice(0, 48),
        sport: String(body.sport || 'football').trim().slice(0, 24),
        mode: String(body.mode || 'bot').trim().slice(0, 24),
        roomCode: String(body.roomCode || '').trim().slice(0, 16),
        incEvent: false
      });
    }
    return sendJson(res, 200, { ok: true });
  }

  // --- Admin Auth: GET /api/admin/status ---
  if (pathname === '/api/admin/status' && method === 'GET') {
    const adminCount = await db.countAdmins();
    const session = adminCount > 0 ? await getAuthenticatedAdmin(req) : null;
    return sendJson(res, 200, {
      needsSetup: adminCount === 0,
      requiresSetupKey: adminCount === 0 && Boolean(process.env.ADMIN_SETUP_KEY),
      authenticated: Boolean(session),
      admin: session ? { username: session.username } : null,
      db: { driver: db.getDriverInfo().driver }
    });
  }

  // --- Admin One-Time Owner Setup: POST /api/admin/setup ---
  if (pathname === '/api/admin/setup' && method === 'POST') {
    const adminCount = await db.countAdmins();
    if (adminCount > 0) {
      return sendJson(res, 403, { error: 'Admin account is already configured and locked.' });
    }
    let body;
    try { body = await readJsonBody(req, 4096); } catch (e) { return sendJson(res, 400, { error: e.message }); }

    const expectedKey = process.env.ADMIN_SETUP_KEY || '';
    if (expectedKey && String(body.setupKey || '') !== expectedKey) {
      return sendJson(res, 403, { error: 'Invalid setup key.' });
    }

    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (username.length < 3 || username.length > 32 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
      return sendJson(res, 400, { error: 'Username must be 3–32 characters (letters, numbers, . _ -).' });
    }
    if (password.length < 8 || password.length > 128) {
      return sendJson(res, 400, { error: 'Password must be at least 8 characters long.' });
    }

    const created = await db.createAdmin(username, hashPassword(password));
    const rawToken = crypto.randomBytes(32).toString('hex');
    await db.createAdminSession(sha256Hex(rawToken), created.id, ip, ua, SESSION_TTL_MS);

    return sendJson(res, 201, { ok: true, admin: { username: created.username } }, {
      'Set-Cookie': buildSessionCookie(req, rawToken, Math.floor(SESSION_TTL_MS / 1000))
    });
  }

  // --- Admin Login: POST /api/admin/login ---
  if (pathname === '/api/admin/login' && method === 'POST') {
    if (!checkRateLimit(loginRateLimit, ip, 8, 15 * 60 * 1000)) {
      return sendJson(res, 429, { error: 'Too many login attempts. Please try again in 15 minutes.' });
    }
    let body;
    try { body = await readJsonBody(req, 4096); } catch (e) { return sendJson(res, 400, { error: e.message }); }

    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const admin = await db.getAdminByUsername(username);
    if (!admin || !verifyPassword(password, admin.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid username or password.' });
    }

    // Successful login -> reset rate limit for this IP
    loginRateLimit.delete(ip);
    await db.touchAdminLogin(admin.id);

    const rawToken = crypto.randomBytes(32).toString('hex');
    await db.createAdminSession(sha256Hex(rawToken), admin.id, ip, ua, SESSION_TTL_MS);

    return sendJson(res, 200, { ok: true, admin: { username: admin.username } }, {
      'Set-Cookie': buildSessionCookie(req, rawToken, Math.floor(SESSION_TTL_MS / 1000))
    });
  }

  // --- Admin Logout: POST /api/admin/logout ---
  if (pathname === '/api/admin/logout' && method === 'POST') {
    const cookies = parseCookies(req);
    if (cookies[COOKIE_NAME]) {
      await db.deleteAdminSession(sha256Hex(cookies[COOKIE_NAME]));
    }
    return sendJson(res, 200, { ok: true }, {
      'Set-Cookie': buildSessionCookie(req, '', 0)
    });
  }

  // --- Protected Admin Data Routes ---
  if (pathname.startsWith('/api/admin/')) {
    const session = await getAuthenticatedAdmin(req);
    if (!session) {
      return sendJson(res, 401, { error: 'Unauthorized. Please log in.' });
    }

    if (pathname === '/api/admin/overview' && method === 'GET') {
      const overview = await db.getOverviewStats(getActiveRoomsSummary());
      overview.admin = { username: session.username };
      return sendJson(res, 200, overview);
    }

    if (pathname === '/api/admin/players' && method === 'GET') {
      const q = urlObj.searchParams.get('q') || '';
      const limit = urlObj.searchParams.get('limit') || '100';
      const players = await db.listPlayers({ q, limit });
      return sendJson(res, 200, { players });
    }

    if (pathname === '/api/admin/events' && method === 'GET') {
      const q = urlObj.searchParams.get('q') || '';
      const type = urlObj.searchParams.get('type') || 'all';
      const username = urlObj.searchParams.get('username') || '';
      const limit = urlObj.searchParams.get('limit') || '150';
      const offset = urlObj.searchParams.get('offset') || '0';
      const events = await db.listEvents({ q, type, username, limit, offset });
      return sendJson(res, 200, { events });
    }

    if (pathname === '/api/admin/clear-logs' && method === 'POST') {
      await db.clearLogs();
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'Admin endpoint not found' });
  }

  // --- Serve Private Admin Page (/admin) & Safe Public Static Files ---
  let fileName = null;
  if (pathname === '/admin' || pathname === '/admin/') {
    fileName = 'admin.html';
  } else if (pathname === '/' || pathname === '/index.html') {
    fileName = 'index.html';
  } else {
    const candidate = pathname.replace(/^\/+/, '');
    if (PUBLIC_STATIC_FILES.has(candidate)) {
      fileName = candidate;
    }
  }

  if (fileName) {
    const fullPath = path.join(PUBLIC_DIR, fileName);
    if (fs.existsSync(fullPath)) {
      const ext = path.extname(fileName).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(fullPath).pipe(res);
      return;
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found\n');
}

const server = http.createServer((req, res) => {
  handleHttpRequest(req, res).catch((err) => {
    console.error('[HTTP] Error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal server error' });
    }
  });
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

  const client = createClient(socket, getClientIp(req));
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

// Prune expired admin sessions every hour
setInterval(() => {
  db.pruneExpiredSessions().catch(() => {});
}, 60 * 60 * 1000);

// Boot DB then listen
db.init()
  .then(() => {
    server.listen(PORT, HOST, () => {
      const info = db.getDriverInfo();
      console.log('Striker 3D Server listening on http://' + HOST + ':' + PORT + ' (DB: ' + info.driver + ')');
    });
  })
  .catch((err) => {
    console.error('[FATAL] Failed to initialize database:', err);
    process.exit(1);
  });
