// ============================================================================
// STRIKER 3D — Unified Database Layer (SQLite locally + MySQL/MariaDB on Ploi)
// - DB_DRIVER=sqlite (default): Uses Node.js v24 built-in `node:sqlite`
// - DB_DRIVER=mysql           : Uses `mysql2/promise` connection pool
// ============================================================================
const fs = require('fs');
const path = require('path');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch (e) {
    console.warn('[DB] Could not read .env file:', e.message);
  }
}

loadEnvFile();

const DRIVER = (process.env.DB_DRIVER || 'sqlite').toLowerCase() === 'mysql' ? 'mysql' : 'sqlite';
const SQLITE_PATH = path.resolve(__dirname, process.env.SQLITE_PATH || './data/striker3d.sqlite');

let sqliteDb = null;
let mysqlPool = null;

function nowIso() {
  return new Date().toISOString();
}

function agoIso(ms) {
  return new Date(Date.now() - ms).toISOString();
}

async function init() {
  if (DRIVER === 'mysql') {
    let mysql;
    try {
      mysql = require('mysql2/promise');
    } catch (e) {
      throw new Error('DB_DRIVER=mysql requires mysql2. Run `npm install` on your server first.');
    }

    const dbHost = process.env.DB_HOST || '127.0.0.1';
    const isLocalLoopback = dbHost === '127.0.0.1' || dbHost === 'localhost' || dbHost === '::1';
    const poolConfig = {
      host: dbHost,
      port: parseInt(process.env.DB_PORT || '3306', 10),
      database: process.env.DB_NAME || process.env.DB_DATABASE || 'striker3d',
      user: process.env.DB_USER || process.env.DB_USERNAME || 'root',
      password: process.env.DB_PASS || process.env.DB_PASSWORD || '',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      charset: 'utf8mb4',
      // MySQL 8 caching_sha2_password over local loopback (127.0.0.1) requires allowPublicKeyRetrieval
      allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL
        ? process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true'
        : isLocalLoopback
    };
    if (process.env.DB_SSL === 'true') {
      poolConfig.ssl = { rejectUnauthorized: false };
    }
    mysqlPool = mysql.createPool(poolConfig);

    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS admin_users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(64) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        last_login_at VARCHAR(40) DEFAULT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash VARCHAR(64) PRIMARY KEY,
        admin_id INT NOT NULL,
        ip VARCHAR(64) DEFAULT '',
        user_agent VARCHAR(255) DEFAULT '',
        created_at VARCHAR(40) NOT NULL,
        expires_at VARCHAR(40) NOT NULL,
        INDEX idx_admin_sessions_exp (expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS player_sessions (
        session_id VARCHAR(64) PRIMARY KEY,
        username VARCHAR(40) NOT NULL,
        ip VARCHAR(64) DEFAULT '',
        user_agent VARCHAR(255) DEFAULT '',
        current_page VARCHAR(48) DEFAULT 'menu',
        current_sport VARCHAR(24) DEFAULT 'football',
        current_mode VARCHAR(24) DEFAULT 'bot',
        room_code VARCHAR(16) DEFAULT '',
        first_seen_at VARCHAR(40) NOT NULL,
        last_seen_at VARCHAR(40) NOT NULL,
        total_matches INT NOT NULL DEFAULT 0,
        total_goals INT NOT NULL DEFAULT 0,
        total_events INT NOT NULL DEFAULT 0,
        INDEX idx_ps_last_seen (last_seen_at),
        INDEX idx_ps_username (username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        session_id VARCHAR(64) DEFAULT '',
        username VARCHAR(40) DEFAULT '',
        event_type VARCHAR(48) NOT NULL,
        sport VARCHAR(24) DEFAULT '',
        mode VARCHAR(24) DEFAULT '',
        room_code VARCHAR(16) DEFAULT '',
        details TEXT,
        ip VARCHAR(64) DEFAULT '',
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_al_created (created_at),
        INDEX idx_al_type (event_type),
        INDEX idx_al_username (username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    console.log('[DB] Connected to MySQL/MariaDB:', process.env.DB_NAME || 'striker3d');
    return;
  }

  // Default: Local SQLite using Node.js v24 built-in `node:sqlite`
  const dir = path.dirname(SQLITE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const { DatabaseSync } = require('node:sqlite');
  sqliteDb = new DatabaseSync(SQLITE_PATH);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA busy_timeout = 5000;');

  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      ip TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_sessions_exp ON admin_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS player_sessions (
      session_id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      ip TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      current_page TEXT DEFAULT 'menu',
      current_sport TEXT DEFAULT 'football',
      current_mode TEXT DEFAULT 'bot',
      room_code TEXT DEFAULT '',
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      total_matches INTEGER NOT NULL DEFAULT 0,
      total_goals INTEGER NOT NULL DEFAULT 0,
      total_events INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_ps_last_seen ON player_sessions(last_seen_at);
    CREATE INDEX IF NOT EXISTS idx_ps_username ON player_sessions(username);

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT DEFAULT '',
      username TEXT DEFAULT '',
      event_type TEXT NOT NULL,
      sport TEXT DEFAULT '',
      mode TEXT DEFAULT '',
      room_code TEXT DEFAULT '',
      details TEXT DEFAULT '{}',
      ip TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_al_created ON activity_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_al_type ON activity_logs(event_type);
    CREATE INDEX IF NOT EXISTS idx_al_username ON activity_logs(username);
  `);

  console.log('[DB] Using local SQLite database:', SQLITE_PATH);
}

// Unified query helpers
async function queryAll(sql, params = []) {
  if (DRIVER === 'mysql') {
    const [rows] = await mysqlPool.execute(sql, params);
    return rows;
  }
  const stmt = sqliteDb.prepare(sql);
  return stmt.all(...params);
}

async function queryOne(sql, params = []) {
  const rows = await queryAll(sql, params);
  return rows[0] || null;
}

async function execSql(sql, params = []) {
  if (DRIVER === 'mysql') {
    const [res] = await mysqlPool.execute(sql, params);
    return { insertId: res.insertId, changes: res.affectedRows };
  }
  const stmt = sqliteDb.prepare(sql);
  const res = stmt.run(...params);
  return { insertId: Number(res.lastInsertRowid || 0), changes: Number(res.changes || 0) };
}

function getDriverInfo() {
  return {
    driver: DRIVER,
    target: DRIVER === 'mysql'
      ? (process.env.DB_HOST || '127.0.0.1') + '/' + (process.env.DB_NAME || 'striker3d')
      : SQLITE_PATH
  };
}

// --- Admin Users & Sessions ---
async function countAdmins() {
  const row = await queryOne('SELECT COUNT(*) AS cnt FROM admin_users');
  return Number(row ? row.cnt : 0);
}

async function createAdmin(username, passwordHash) {
  const ts = nowIso();
  const res = await execSql(
    'INSERT INTO admin_users (username, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?)',
    [username, passwordHash, ts, ts]
  );
  return { id: res.insertId, username, created_at: ts };
}

async function getAdminByUsername(username) {
  return queryOne('SELECT id, username, password_hash, created_at, last_login_at FROM admin_users WHERE LOWER(username) = LOWER(?)', [username]);
}

async function getAdminById(id) {
  return queryOne('SELECT id, username, created_at, last_login_at FROM admin_users WHERE id = ?', [id]);
}

async function touchAdminLogin(id) {
  await execSql('UPDATE admin_users SET last_login_at = ? WHERE id = ?', [nowIso(), id]);
}

async function createAdminSession(tokenHash, adminId, ip, userAgent, ttlMs) {
  const created = nowIso();
  const expires = new Date(Date.now() + ttlMs).toISOString();
  await execSql(
    'INSERT INTO admin_sessions (token_hash, admin_id, ip, user_agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [tokenHash, adminId, ip || '', (userAgent || '').slice(0, 250), created, expires]
  );
  return { created, expires };
}

async function getAdminSession(tokenHash) {
  const row = await queryOne(
    `SELECT s.token_hash, s.admin_id, s.expires_at, u.username
     FROM admin_sessions s
     INNER JOIN admin_users u ON u.id = s.admin_id
     WHERE s.token_hash = ?`,
    [tokenHash]
  );
  if (!row) return null;
  if (row.expires_at <= nowIso()) {
    await deleteAdminSession(tokenHash);
    return null;
  }
  return row;
}

async function deleteAdminSession(tokenHash) {
  await execSql('DELETE FROM admin_sessions WHERE token_hash = ?', [tokenHash]);
}

async function pruneExpiredSessions() {
  await execSql('DELETE FROM admin_sessions WHERE expires_at <= ?', [nowIso()]);
}

// --- Player Sessions & Activity Tracking ---
async function upsertPlayerSession(data) {
  const ts = nowIso();
  const sid = String(data.sessionId || '').slice(0, 64);
  if (!sid) return;

  const existing = await queryOne('SELECT session_id, total_matches, total_goals, total_events FROM player_sessions WHERE session_id = ?', [sid]);
  const addMatches = data.incMatch ? 1 : 0;
  const addGoals = data.incGoal ? 1 : 0;
  const addEvents = data.incEvent ? 1 : 0;

  if (!existing) {
    await execSql(
      `INSERT INTO player_sessions
       (session_id, username, ip, user_agent, current_page, current_sport, current_mode, room_code, first_seen_at, last_seen_at, total_matches, total_goals, total_events)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sid,
        String(data.username || 'GUEST').slice(0, 40),
        String(data.ip || '').slice(0, 64),
        String(data.userAgent || '').slice(0, 250),
        String(data.page || 'menu').slice(0, 48),
        String(data.sport || 'football').slice(0, 24),
        String(data.mode || 'bot').slice(0, 24),
        String(data.roomCode || '').slice(0, 16),
        ts,
        ts,
        addMatches,
        addGoals,
        addEvents
      ]
    );
  } else {
    await execSql(
      `UPDATE player_sessions
       SET username = COALESCE(NULLIF(?, ''), username),
           ip = COALESCE(NULLIF(?, ''), ip),
           current_page = COALESCE(NULLIF(?, ''), current_page),
           current_sport = COALESCE(NULLIF(?, ''), current_sport),
           current_mode = COALESCE(NULLIF(?, ''), current_mode),
           room_code = ?,
           last_seen_at = ?,
           total_matches = total_matches + ?,
           total_goals = total_goals + ?,
           total_events = total_events + ?
       WHERE session_id = ?`,
      [
        data.username ? String(data.username).slice(0, 40) : '',
        data.ip ? String(data.ip).slice(0, 64) : '',
        data.page ? String(data.page).slice(0, 48) : '',
        data.sport ? String(data.sport).slice(0, 24) : '',
        data.mode ? String(data.mode).slice(0, 24) : '',
        data.roomCode !== undefined ? String(data.roomCode || '').slice(0, 16) : '',
        ts,
        addMatches,
        addGoals,
        addEvents,
        sid
      ]
    );
  }
}

async function logActivity(entry) {
  const ts = nowIso();
  const detailsStr = typeof entry.details === 'string'
    ? entry.details.slice(0, 1500)
    : JSON.stringify(entry.details || {}).slice(0, 1500);

  await execSql(
    `INSERT INTO activity_logs
     (session_id, username, event_type, sport, mode, room_code, details, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(entry.sessionId || '').slice(0, 64),
      String(entry.username || 'GUEST').slice(0, 40),
      String(entry.eventType || 'event').slice(0, 48),
      String(entry.sport || '').slice(0, 24),
      String(entry.mode || '').slice(0, 24),
      String(entry.roomCode || '').slice(0, 16),
      detailsStr,
      String(entry.ip || '').slice(0, 64),
      ts
    ]
  );
}

// --- Admin Analytics Queries ---
async function getOverviewStats(activeRoomsList) {
  const onlineCutoff = agoIso(65 * 1000); // Active heartbeat within last 65s
  const dayCutoff = agoIso(24 * 60 * 60 * 1000);

  const [
    onlineRow,
    uniquePlayersRow,
    totalSessionsRow,
    logins24hRow,
    matchesRow,
    totalEventsRow,
    sportBreakdown,
    eventBreakdown
  ] = await Promise.all([
    queryOne('SELECT COUNT(*) AS cnt FROM player_sessions WHERE last_seen_at >= ?', [onlineCutoff]),
    queryOne('SELECT COUNT(DISTINCT LOWER(username)) AS cnt FROM player_sessions'),
    queryOne('SELECT COUNT(*) AS cnt FROM player_sessions'),
    queryOne("SELECT COUNT(*) AS cnt FROM activity_logs WHERE event_type = 'login' AND created_at >= ?", [dayCutoff]),
    queryOne("SELECT COUNT(*) AS cnt FROM activity_logs WHERE event_type = 'match_start'"),
    queryOne('SELECT COUNT(*) AS cnt FROM activity_logs'),
    queryAll("SELECT sport, COUNT(*) AS cnt FROM activity_logs WHERE event_type = 'match_start' AND sport != '' GROUP BY sport"),
    queryAll('SELECT event_type, COUNT(*) AS cnt FROM activity_logs GROUP BY event_type ORDER BY cnt DESC LIMIT 10')
  ]);

  return {
    db: getDriverInfo(),
    kpis: {
      onlineNow: Number(onlineRow ? onlineRow.cnt : 0),
      uniquePlayers: Number(uniquePlayersRow ? uniquePlayersRow.cnt : 0),
      totalSessions: Number(totalSessionsRow ? totalSessionsRow.cnt : 0),
      logins24h: Number(logins24hRow ? logins24hRow.cnt : 0),
      matchesPlayed: Number(matchesRow ? matchesRow.cnt : 0),
      totalEvents: Number(totalEventsRow ? totalEventsRow.cnt : 0),
      activeRooms: (activeRoomsList || []).length
    },
    activeRooms: activeRoomsList || [],
    sportBreakdown: sportBreakdown || [],
    eventBreakdown: eventBreakdown || []
  };
}

async function listPlayers({ q = '', limit = 100 } = {}) {
  const onlineCutoff = agoIso(65 * 1000);
  const lim = Math.max(1, Math.min(250, parseInt(limit, 10) || 100));
  const search = String(q || '').trim();

  let rows;
  if (search) {
    const like = '%' + search.toLowerCase() + '%';
    rows = await queryAll(
      `SELECT * FROM player_sessions
       WHERE LOWER(username) LIKE ? OR LOWER(ip) LIKE ? OR LOWER(room_code) LIKE ?
       ORDER BY last_seen_at DESC
       LIMIT ${lim}`,
      [like, like, like]
    );
  } else {
    rows = await queryAll(
      `SELECT * FROM player_sessions
       ORDER BY last_seen_at DESC
       LIMIT ${lim}`
    );
  }

  return rows.map((r) => ({
    sessionId: r.session_id,
    username: r.username,
    ip: r.ip,
    userAgent: r.user_agent,
    currentPage: r.current_page,
    currentSport: r.current_sport,
    currentMode: r.current_mode,
    roomCode: r.room_code,
    firstSeenAt: r.first_seen_at,
    lastSeenAt: r.last_seen_at,
    totalMatches: Number(r.total_matches || 0),
    totalGoals: Number(r.total_goals || 0),
    totalEvents: Number(r.total_events || 0),
    isOnline: r.last_seen_at >= onlineCutoff
  }));
}

async function listEvents({ q = '', type = '', username = '', limit = 120, offset = 0 } = {}) {
  const lim = Math.max(1, Math.min(300, parseInt(limit, 10) || 120));
  const off = Math.max(0, parseInt(offset, 10) || 0);
  const where = [];
  const params = [];

  if (type && type !== 'all') {
    where.push('event_type = ?');
    params.push(String(type));
  }
  if (username) {
    where.push('LOWER(username) = LOWER(?)');
    params.push(String(username));
  }
  if (q && String(q).trim()) {
    const like = '%' + String(q).trim().toLowerCase() + '%';
    where.push('(LOWER(username) LIKE ? OR LOWER(event_type) LIKE ? OR LOWER(room_code) LIKE ? OR LOWER(details) LIKE ? OR LOWER(ip) LIKE ?)');
    params.push(like, like, like, like, like);
  }

  const clause = where.length ? ('WHERE ' + where.join(' AND ')) : '';
  const rows = await queryAll(
    `SELECT id, session_id, username, event_type, sport, mode, room_code, details, ip, created_at
     FROM activity_logs
     ${clause}
     ORDER BY id DESC
     LIMIT ${lim} OFFSET ${off}`,
    params
  );

  return rows.map((r) => {
    let parsedDetails = {};
    try { parsedDetails = r.details ? JSON.parse(r.details) : {}; } catch (e) { parsedDetails = { raw: r.details }; }
    return {
      id: Number(r.id),
      sessionId: r.session_id,
      username: r.username,
      eventType: r.event_type,
      sport: r.sport,
      mode: r.mode,
      roomCode: r.room_code,
      details: parsedDetails,
      ip: r.ip,
      createdAt: r.created_at
    };
  });
}

async function clearLogs() {
  await execSql('DELETE FROM activity_logs');
  return { cleared: true };
}

module.exports = {
  init,
  getDriverInfo,
  countAdmins,
  createAdmin,
  getAdminByUsername,
  getAdminById,
  touchAdminLogin,
  createAdminSession,
  getAdminSession,
  deleteAdminSession,
  pruneExpiredSessions,
  upsertPlayerSession,
  logActivity,
  getOverviewStats,
  listPlayers,
  listEvents,
  clearLogs
};
