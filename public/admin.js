// ============================================================================
// STRIKER 3D — Private Admin Dashboard Client
// ============================================================================
(function () {
  let autoRefresh = true;
  let refreshTimer = null;
  let selectedUsername = '';

  const el = {
    loadingView: document.getElementById('loading-view'),
    setupView: document.getElementById('setup-view'),
    loginView: document.getElementById('login-view'),
    dashboardView: document.getElementById('dashboard-view'),
    setupDbBadge: document.getElementById('setup-db-badge'),
    loginDbBadge: document.getElementById('login-db-badge'),
    dashDbPill: document.getElementById('dash-db-pill'),
    dashAdminPill: document.getElementById('dash-admin-pill'),
    setupForm: document.getElementById('setup-form'),
    setupUser: document.getElementById('setup-user'),
    setupPass: document.getElementById('setup-pass'),
    setupPass2: document.getElementById('setup-pass2'),
    setupKeyWrap: document.getElementById('setup-key-wrap'),
    setupKey: document.getElementById('setup-key'),
    setupError: document.getElementById('setup-error'),
    loginForm: document.getElementById('login-form'),
    loginUser: document.getElementById('login-user'),
    loginPass: document.getElementById('login-pass'),
    loginError: document.getElementById('login-error'),
    btnAutoRefresh: document.getElementById('btn-auto-refresh'),
    btnRefresh: document.getElementById('btn-refresh'),
    btnLogout: document.getElementById('btn-logout'),
    kpiOnline: document.getElementById('kpi-online'),
    kpiUnique: document.getElementById('kpi-unique'),
    kpiLogins: document.getElementById('kpi-logins'),
    kpiMatches: document.getElementById('kpi-matches'),
    kpiRooms: document.getElementById('kpi-rooms'),
    kpiEvents: document.getElementById('kpi-events'),
    roomsSection: document.getElementById('rooms-section'),
    roomsCountMeta: document.getElementById('rooms-count-meta'),
    roomsGrid: document.getElementById('rooms-grid'),
    playerSearch: document.getElementById('player-search'),
    playersTbody: document.getElementById('players-tbody'),
    eventTypeFilter: document.getElementById('event-type-filter'),
    eventSearch: document.getElementById('event-search'),
    userFilterChip: document.getElementById('user-filter-chip'),
    userFilterName: document.getElementById('user-filter-name'),
    btnClearUserFilter: document.getElementById('btn-clear-user-filter'),
    btnClearLogs: document.getElementById('btn-clear-logs'),
    eventsTbody: document.getElementById('events-tbody')
  };

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function showView(name) {
    el.loadingView.classList.toggle('hidden', name !== 'loading');
    el.setupView.classList.toggle('hidden', name !== 'setup');
    el.loginView.classList.toggle('hidden', name !== 'login');
    el.dashboardView.classList.toggle('hidden', name !== 'dashboard');
  }

  function timeAgo(iso) {
    if (!iso) return '-';
    const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
    if (isNaN(diffSec)) return iso;
    if (diffSec < 10) return 'just now';
    if (diffSec < 60) return diffSec + 's ago';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + 'm ago';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + 'h ago';
    return Math.floor(diffSec / 86400) + 'd ago';
  }

  function formatTimeShort(iso) {
    if (!iso) return '-';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) +
        ' • ' + d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    } catch (e) {
      return iso;
    }
  }

  function badgeClass(evType) {
    const t = String(evType || '');
    if (t === 'login' || t === 'username_change') return 'ev-login';
    if (t.startsWith('match_') || t === 'sport_switch') return 'ev-match';
    if (t.includes('goal') || t.includes('try') || t.includes('conversion')) return 'ev-score';
    if (t.startsWith('lobby_') || t.startsWith('ws_host') || t.startsWith('ws_join') || t.startsWith('ws_start')) return 'ev-lobby';
    if (t === 'skill_move') return 'ev-skill';
    if (t.includes('leave') || t.includes('closed') || t.includes('exit')) return 'ev-leave';
    return '';
  }

  function formatDetails(details) {
    if (!details || typeof details !== 'object') return '-';
    const entries = Object.entries(details).filter(([, v]) => v !== '' && v !== null && v !== undefined);
    if (entries.length === 0) return '-';
    return entries.map(([k, v]) => {
      const val = Array.isArray(v) ? v.join(', ') : (typeof v === 'object' ? JSON.stringify(v) : String(v));
      return '<strong>' + esc(k) + ':</strong> ' + esc(val);
    }).join(' &nbsp;•&nbsp; ');
  }

  async function api(path, opts) {
    const res = await fetch(path, Object.assign({
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }
    }, opts || {}));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || ('HTTP ' + res.status));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function checkStatus() {
    try {
      const st = await api('/api/admin/status');
      const dbText = 'DB: ' + String((st.db && st.db.driver) || 'sqlite').toUpperCase();
      el.setupDbBadge.textContent = dbText;
      el.loginDbBadge.textContent = dbText;
      el.dashDbPill.textContent = dbText;

      if (st.needsSetup) {
        el.setupKeyWrap.classList.toggle('hidden', !st.requiresSetupKey);
        showView('setup');
        return;
      }
      if (!st.authenticated) {
        showView('login');
        return;
      }

      el.dashAdminPill.textContent = '👤 ' + ((st.admin && st.admin.username) || 'Admin');
      showView('dashboard');
      await refreshAll();
      startAutoRefresh();
    } catch (e) {
      el.loginError.textContent = 'Could not reach Admin API: ' + e.message;
      el.loginError.classList.remove('hidden');
      showView('login');
    }
  }

  function startAutoRefresh() {
    stopAutoRefresh();
    if (!autoRefresh) return;
    refreshTimer = setInterval(() => {
      if (!el.dashboardView.classList.contains('hidden')) {
        refreshAll();
      }
    }, 5000);
  }

  function stopAutoRefresh() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  async function refreshAll() {
    try {
      const pq = encodeURIComponent(el.playerSearch.value.trim());
      const eq = encodeURIComponent(el.eventSearch.value.trim());
      const etype = encodeURIComponent(el.eventTypeFilter.value);
      const euser = encodeURIComponent(selectedUsername);

      const [ov, plData, evData] = await Promise.all([
        api('/api/admin/overview'),
        api('/api/admin/players?q=' + pq + '&limit=100'),
        api('/api/admin/events?q=' + eq + '&type=' + etype + '&username=' + euser + '&limit=150')
      ]);

      renderOverview(ov);
      renderPlayers(plData.players || []);
      renderEvents(evData.events || []);
    } catch (err) {
      if (err.status === 401) {
        stopAutoRefresh();
        showView('login');
      }
    }
  }

  function renderOverview(ov) {
    const k = (ov && ov.kpis) || {};
    el.kpiOnline.textContent = k.onlineNow || 0;
    el.kpiUnique.textContent = k.uniquePlayers || 0;
    el.kpiLogins.textContent = k.logins24h || 0;
    el.kpiMatches.textContent = k.matchesPlayed || 0;
    el.kpiRooms.textContent = k.activeRooms || 0;
    el.kpiEvents.textContent = k.totalEvents || 0;

    if (ov && ov.db && ov.db.driver) {
      el.dashDbPill.textContent = 'DB: ' + ov.db.driver.toUpperCase();
    }

    const rooms = (ov && ov.activeRooms) || [];
    el.roomsSection.classList.toggle('hidden', rooms.length === 0);
    el.roomsCountMeta.textContent = rooms.length + ' active';
    el.roomsGrid.innerHTML = rooms.map((r) => {
      const pNames = (r.players || []).map((p) => esc(p.name)).join(', ') || 'Empty';
      const stateTag = r.started ? '🟢 In Match' : '⏳ Waiting Lobby';
      return '<div class="room-card">' +
        '<div class="room-card-head"><span class="room-code-pill">' + esc(r.code) + '</span><span>' + stateTag + '</span></div>' +
        '<div style="color:#cbd5e1;margin-bottom:4px;">' + esc(r.format) + ' ' + esc(r.sport).toUpperCase() + ' (' + (r.players ? r.players.length : 0) + '/' + r.maxPlayers + ')</div>' +
        '<div class="muted">' + pNames + '</div>' +
        '</div>';
    }).join('');
  }

  function renderPlayers(players) {
    if (!players.length) {
      el.playersTbody.innerHTML = '<tr><td colspan="9" class="empty-cell">No matching players yet.</td></tr>';
      return;
    }
    el.playersTbody.innerHTML = players.map((p) => {
      const statusHtml = p.isOnline
        ? '<span class="status-pill online">● Online</span>'
        : '<span class="status-pill offline">○ Offline</span>';
      const activity = [p.currentPage, p.currentSport, p.currentMode, p.roomCode ? ('Room ' + p.roomCode) : '']
        .filter(Boolean).join(' • ');
      return '<tr>' +
        '<td>' + statusHtml + '</td>' +
        '<td><strong>' + esc(p.username) + '</strong></td>' +
        '<td>' + esc(activity || '-') + '</td>' +
        '<td>' + p.totalMatches + '</td>' +
        '<td>' + p.totalGoals + '</td>' +
        '<td>' + p.totalEvents + '</td>' +
        '<td class="ip-cell">' + esc(p.ip || '-') + '</td>' +
        '<td title="' + esc(p.lastSeenAt) + '">' + esc(timeAgo(p.lastSeenAt)) + '</td>' +
        '<td><button class="btn-mini" data-inspect="' + esc(p.username) + '">Inspect →</button></td>' +
        '</tr>';
    }).join('');

    el.playersTbody.querySelectorAll('[data-inspect]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedUsername = btn.getAttribute('data-inspect') || '';
        el.userFilterName.textContent = selectedUsername;
        el.userFilterChip.classList.toggle('hidden', !selectedUsername);
        refreshAll();
      });
    });
  }

  function renderEvents(events) {
    if (!events.length) {
      el.eventsTbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No matching activity logs yet.</td></tr>';
      return;
    }
    el.eventsTbody.innerHTML = events.map((ev) => {
      const spMode = [ev.sport, ev.mode].filter(Boolean).join(' / ') || '-';
      return '<tr>' +
        '<td style="white-space:nowrap;" title="' + esc(ev.createdAt) + '">' + esc(formatTimeShort(ev.createdAt)) + '</td>' +
        '<td><strong>' + esc(ev.username) + '</strong></td>' +
        '<td><span class="ev-badge ' + badgeClass(ev.eventType) + '">' + esc(ev.eventType) + '</span></td>' +
        '<td>' + esc(spMode) + '</td>' +
        '<td>' + (ev.roomCode ? '<span class="room-code-pill">' + esc(ev.roomCode) + '</span>' : '-') + '</td>' +
        '<td class="details-cell">' + formatDetails(ev.details) + '</td>' +
        '<td class="ip-cell">' + esc(ev.ip || '-') + '</td>' +
        '</tr>';
    }).join('');
  }

  // --- Form & Control Listeners ---
  el.setupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    el.setupError.classList.add('hidden');
    const username = el.setupUser.value.trim();
    const password = el.setupPass.value;
    const pass2 = el.setupPass2.value;
    if (password !== pass2) {
      el.setupError.textContent = 'Passwords do not match.';
      el.setupError.classList.remove('hidden');
      return;
    }
    try {
      const res = await api('/api/admin/setup', {
        method: 'POST',
        body: JSON.stringify({ username, password, setupKey: el.setupKey.value })
      });
      el.dashAdminPill.textContent = '👤 ' + ((res.admin && res.admin.username) || username);
      showView('dashboard');
      await refreshAll();
      startAutoRefresh();
    } catch (err) {
      el.setupError.textContent = err.message;
      el.setupError.classList.remove('hidden');
    }
  });

  el.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    el.loginError.classList.add('hidden');
    try {
      const res = await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username: el.loginUser.value.trim(), password: el.loginPass.value })
      });
      el.loginPass.value = '';
      el.dashAdminPill.textContent = '👤 ' + ((res.admin && res.admin.username) || 'Admin');
      showView('dashboard');
      await refreshAll();
      startAutoRefresh();
    } catch (err) {
      el.loginError.textContent = err.message;
      el.loginError.classList.remove('hidden');
    }
  });

  el.btnLogout.addEventListener('click', async () => {
    stopAutoRefresh();
    try { await api('/api/admin/logout', { method: 'POST' }); } catch (e) {}
    showView('login');
  });

  el.btnRefresh.addEventListener('click', refreshAll);

  el.btnAutoRefresh.addEventListener('click', () => {
    autoRefresh = !autoRefresh;
    el.btnAutoRefresh.textContent = autoRefresh ? '🟢 Live: 5s' : '⚪ Live: Off';
    el.btnAutoRefresh.classList.toggle('active', autoRefresh);
    if (autoRefresh) startAutoRefresh();
    else stopAutoRefresh();
  });

  let searchDebounce = null;
  function onFilterChange() {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(refreshAll, 220);
  }

  el.playerSearch.addEventListener('input', onFilterChange);
  el.eventSearch.addEventListener('input', onFilterChange);
  el.eventTypeFilter.addEventListener('change', refreshAll);

  el.btnClearUserFilter.addEventListener('click', () => {
    selectedUsername = '';
    el.userFilterChip.classList.add('hidden');
    refreshAll();
  });

  el.btnClearLogs.addEventListener('click', async () => {
    if (!confirm('Clear all activity log entries? (Player summary records are kept.)')) return;
    try {
      await api('/api/admin/clear-logs', { method: 'POST' });
      await refreshAll();
    } catch (e) {}
  });

  checkStatus();
})();
