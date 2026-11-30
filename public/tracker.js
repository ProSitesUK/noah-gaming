// ============================================================================
// STRIKER 3D — Lightweight Player Login & Activity Tracker
// Silently posts player sessions, heartbeats, and match actions to /api/track
// ============================================================================
window.GameTracker = (function () {
  const STORAGE_KEY = 'striker3d_sid';
  let sessionId = '';
  let username = '';
  let hasLoggedIn = false;
  let hbTimer = null;
  let lastSkillAt = 0;

  const presence = {
    page: 'welcome',
    sport: 'football',
    mode: 'bot',
    roomCode: ''
  };

  function isHttpOrigin() {
    return typeof window !== 'undefined' &&
      window.location &&
      (window.location.protocol === 'http:' || window.location.protocol === 'https:');
  }

  function getSessionId() {
    if (sessionId) return sessionId;
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        sessionId = saved;
        return sessionId;
      }
    } catch (e) {}
    const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    sessionId = 's_' + rand;
    try { sessionStorage.setItem(STORAGE_KEY, sessionId); } catch (e) {}
    return sessionId;
  }

  function postJson(url, payload, useBeacon) {
    if (!isHttpOrigin()) return;
    const body = JSON.stringify(payload);
    if (useBeacon && navigator.sendBeacon) {
      try {
        const blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon(url, blob);
        return;
      } catch (e) {}
    }
    try {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: Boolean(useBeacon)
      }).catch(() => {});
    } catch (e) {}
  }

  function startHeartbeat() {
    if (hbTimer) return;
    hbTimer = setInterval(() => {
      if (!username) return;
      postJson('/api/heartbeat', {
        sessionId: getSessionId(),
        username,
        page: presence.page,
        sport: presence.sport,
        mode: presence.mode,
        roomCode: presence.roomCode
      }, false);
    }, 25000);
  }

  function identify(newName) {
    const clean = String(newName || '').trim().slice(0, 32);
    if (!clean) return;
    const prev = username;
    username = clean;
    startHeartbeat();
    if (!hasLoggedIn) {
      hasLoggedIn = true;
      presence.page = 'menu';
      track('login', { name: clean });
    } else if (prev && prev !== clean) {
      track('username_change', { from: prev, to: clean });
    }
  }

  function setPresence(patch) {
    if (!patch || typeof patch !== 'object') return;
    if (patch.page !== undefined) presence.page = String(patch.page || '');
    if (patch.sport !== undefined) presence.sport = String(patch.sport || '');
    if (patch.mode !== undefined) presence.mode = String(patch.mode || '');
    if (patch.roomCode !== undefined) presence.roomCode = String(patch.roomCode || '');
  }

  function track(eventType, details, meta) {
    if (!isHttpOrigin()) return;
    if (eventType === 'skill_move') {
      const now = Date.now();
      if (now - lastSkillAt < 1800) return;
      lastSkillAt = now;
    }
    const m = meta || {};
    postJson('/api/track', {
      sessionId: getSessionId(),
      username: username || 'GUEST',
      eventType: String(eventType || 'event'),
      sport: m.sport !== undefined ? m.sport : presence.sport,
      mode: m.mode !== undefined ? m.mode : presence.mode,
      roomCode: m.roomCode !== undefined ? m.roomCode : presence.roomCode,
      page: m.page !== undefined ? m.page : presence.page,
      details: details || {}
    }, Boolean(m.beacon));
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', () => {
      if (!username) return;
      track('page_exit', { lastPage: presence.page }, { beacon: true });
    });
  }

  return {
    identify,
    setPresence,
    track
  };
})();
