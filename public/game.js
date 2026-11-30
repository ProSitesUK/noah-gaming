// ============================================================================
// STRIKER 3D — Dual-Sport Controller (Football 3D ⇄ Rugby League 3D)
// ============================================================================
(function () {
  const CAMERA_CYCLE = ['broadcast', 'action', 'split', 'top'];
  const CAMERA_LABELS = {
    broadcast: 'Broadcast',
    action: 'Action 3D',
    split: 'Split 2P',
    top: 'Top-Down'
  };

  // --- Setup Selection State ---
  const setup = {
    sport: 'football',     // 'football' | 'rugby'
    mode: 'bot',           // 'bot' | 'local2p' | 'online'
    footballFormat: 2,     // 1, 2, 3 (+ auto GK)
    rugbyFormat: 5,        // 3, 5, 7
    difficulty: 'normal',  // 'easy' | 'normal' | 'pro'
    duration: '180',       // '120' | '180' | 'goals5'
    camera: 'broadcast',
    theme: 'night'
  };

  let appMode = 'menu'; // 'menu' | 'playing' | 'paused' | 'gameover'
  let matchState = null;
  let onlineRole = 'none'; // 'none' | 'host' | 'client'
  let remoteInputsBySlot = {}; // { [slot]: inputObj }
  let currentLobby = null;
  let playerUsername = '';
  let remoteUsername = '';

  // Keyboard & Mouse tracking
  const keysDown = new Set();
  let leftMouseDown = false;
  let leftMouseTapped = false;
  let pendingPenaltyClick = false;
  let mouseClientX = 0;
  let mouseClientY = 0;
  let hasMousePos = false;
  const prevActions = {
    p1Shoot: false, p1Pass: false, p1Tackle: false, p1Rainbow: false, p1Chop: false, p1Finesse: false, p1Trivela: false, p1Switch: false,
    p2Shoot: false, p2Pass: false, p2Tackle: false, p2Chop: false, p2Finesse: false, p2Trivela: false, p2Switch: false, p2Rainbow: false
  };

  let lastTime = performance.now();
  let timeSec = 0;
  let netSendAccum = 0;
  let toastTimeout = null;
  let bannerKey = '';

  // DOM References
  const el = {
    container: document.getElementById('game-container'),
    hud: document.getElementById('hud'),
    usernameScreen: document.getElementById('username-screen'),
    usernameForm: document.getElementById('username-form'),
    usernameInput: document.getElementById('username-input'),
    usernameError: document.getElementById('username-error'),
    btnEditUsername: document.getElementById('btn-edit-username'),
    menuScreen: document.getElementById('menu-screen'),
    pauseScreen: document.getElementById('pause-screen'),
    gameoverScreen: document.getElementById('gameover-screen'),
    onlinePanel: document.getElementById('online-panel'),
    onlineStatus: document.getElementById('online-status'),
    joinCodeInput: document.getElementById('join-code-input'),
    lobbyScreen: document.getElementById('lobby-screen'),
    lobbyCodeText: document.getElementById('lobby-code-text'),
    lobbyFormatTag: document.getElementById('lobby-format-tag'),
    lobbyCountBadge: document.getElementById('lobby-count-badge'),
    lobbyStatusLine: document.getElementById('lobby-status-line'),
    lobbyProgressFill: document.getElementById('lobby-progress-fill'),
    btnCopyCode: document.getElementById('btn-copy-code'),
    lobbyTeam0Title: document.getElementById('lobby-team0-title'),
    lobbyTeam1Title: document.getElementById('lobby-team1-title'),
    lobbyTeam0List: document.getElementById('lobby-team0-list'),
    lobbyTeam1List: document.getElementById('lobby-team1-list'),
    btnStartWithBots: document.getElementById('btn-start-with-bots'),
    lobbyGuestWait: document.getElementById('lobby-guest-wait'),
    btnLeaveLobby: document.getElementById('btn-leave-lobby'),
    tabFootball: document.getElementById('tab-football'),
    tabRugby: document.getElementById('tab-rugby'),
    menuTitle: document.getElementById('menu-title'),
    menuSubtitle: document.getElementById('menu-subtitle'),
    optFormatLabel: document.getElementById('opt-format-label'),
    optFormatRow: document.getElementById('opt-format-row'),
    optLimitBtn: document.getElementById('opt-limit-btn'),
    menuControlsStrip: document.getElementById('menu-controls-strip'),
    btnKickoff: document.getElementById('btn-kickoff'),
    btnTheme: document.getElementById('btn-theme-toggle'),
    btnHost: document.getElementById('btn-host-room'),
    btnJoin: document.getElementById('btn-join-room'),
    btnFlickSport: document.getElementById('btn-flick-sport'),
    btnToggleBot: document.getElementById('btn-toggle-bot'),
    btnCamera: document.getElementById('btn-camera'),
    btnMute: document.getElementById('btn-mute'),
    btnPause: document.getElementById('btn-pause'),
    btnResume: document.getElementById('btn-resume'),
    btnPauseFlick: document.getElementById('btn-pause-flick'),
    btnPauseToggleBot: document.getElementById('btn-pause-toggle-bot'),
    btnPauseCamera: document.getElementById('btn-pause-camera'),
    btnRestart: document.getElementById('btn-restart'),
    btnQuitMenu: document.getElementById('btn-quit-menu'),
    btnRematch: document.getElementById('btn-rematch'),
    btnFtMenu: document.getElementById('btn-ft-menu'),
    scoreBlue: document.getElementById('hud-score-blue'),
    scoreRed: document.getElementById('hud-score-red'),
    team0Name: document.getElementById('hud-team0-name'),
    team1Name: document.getElementById('hud-team1-name'),
    modeDescBot: document.getElementById('mode-desc-bot'),
    modeDescLocal: document.getElementById('mode-desc-local'),
    modeDescOnline: document.getElementById('mode-desc-online'),
    blueBadge: document.getElementById('hud-blue-badge'),
    redBadge: document.getElementById('hud-red-badge'),
    clockBar: document.getElementById('hud-clock-bar'),
    clock: document.getElementById('hud-clock'),
    tacklePill: document.getElementById('tackle-pill'),
    netPill: document.getElementById('net-pill'),
    p1Title: document.getElementById('p1-card-title'),
    p1StaminaTxt: document.getElementById('p1-stamina-txt'),
    p1StaminaBar: document.getElementById('p1-stamina-bar'),
    p1KeysHint: document.getElementById('p1-keys-hint'),
    p2Title: document.getElementById('p2-card-title'),
    p2StaminaTxt: document.getElementById('p2-stamina-txt'),
    p2StaminaBar: document.getElementById('p2-stamina-bar'),
    p2KeysHint: document.getElementById('p2-keys-hint'),
    radar: document.getElementById('radar-canvas'),
    centerBanner: document.getElementById('center-banner'),
    conversionUI: document.getElementById('conversion-ui'),
    convTitle: document.getElementById('conv-title'),
    convSweet: document.getElementById('conv-sweet'),
    convNeedle: document.getElementById('conv-needle'),
    convSub: document.getElementById('conv-sub'),
    toast: document.getElementById('toast-msg'),
    splitDivider: document.getElementById('split-divider'),
    splitLeft: document.getElementById('split-tag-left'),
    splitRight: document.getElementById('split-tag-right'),
    winnerHeadline: document.getElementById('winner-headline'),
    winnerSub: document.getElementById('winner-sub'),
    ftBlue: document.getElementById('ft-score-blue'),
    ftRed: document.getElementById('ft-score-red'),
    stLabel1: document.getElementById('st-label-1'),
    stLabel4: document.getElementById('st-label-4'),
    stShotsB: document.getElementById('st-shots-blue'),
    stShotsR: document.getElementById('st-shots-red'),
    stPossB: document.getElementById('st-poss-blue'),
    stPossR: document.getElementById('st-poss-red'),
    stTacklesB: document.getElementById('st-tackles-blue'),
    stTacklesR: document.getElementById('st-tackles-red'),
    stSavesB: document.getElementById('st-saves-blue'),
    stSavesR: document.getElementById('st-saves-red')
  };

  function emptyInput() {
    return {
      mx: 0, mz: 0,
      sprint: false,
      shootHeld: false,
      shootReleased: false,
      passPressed: false,
      switchPressed: false
    };
  }

  function getActiveEngine(sport) {
    return sport === 'rugby' ? window.RugbyPhysics : window.GamePhysics;
  }

  function showToast(msg, ms = 2400) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => el.toast.classList.add('hidden'), ms);
  }

  function getTeamMeta(sport) {
    if (sport === 'rugby') {
      return {
        t0Name: 'NEW ZEALAND',
        t1Name: 'AUSTRALIA',
        t1Full: 'AUSTRALIA',
        t0Short: 'NZ',
        t1Short: 'AUS',
        t0Color: '#e2e8f0',
        t1Color: '#4ade80'
      };
    }
    return {
      t0Name: 'BARCELONA',
      t1Name: 'REAL MADRID',
      t1Full: 'REAL MADRID',
      t0Short: 'BARÇA',
      t1Short: 'MADRID',
      t0Color: '#f87171',
      t1Color: '#ffffff'
    };
  }

  // --- Sport Switching ("Flick Between Football & Rugby League") ---
  function selectSport(sport, restartLive) {
    setup.sport = sport === 'rugby' ? 'rugby' : 'football';
    const isRugby = setup.sport === 'rugby';
    const tm = getTeamMeta(setup.sport);

    document.body.classList.toggle('sport-football', !isRugby);
    document.body.classList.toggle('sport-rugby', isRugby);

    el.tabFootball.classList.toggle('active', !isRugby);
    el.tabRugby.classList.toggle('active', isRugby);

    if (el.team0Name) el.team0Name.textContent = tm.t0Name;
    if (el.team1Name) el.team1Name.textContent = tm.t1Name;
    if (el.p1Title) el.p1Title.style.color = tm.t0Color;
    if (el.p2Title) el.p2Title.style.color = tm.t1Color;

    // Update Menu copy & options dynamically
    if (isRugby) {
      el.menuTitle.textContent = 'RUGBY LEAGUE 3D';
      el.menuSubtitle.textContent = 'Trans-Tasman Rugby League — New Zealand (Black) vs Australia (Green)';
      el.optFormatLabel.textContent = 'Team Size (Rugby League)';
      el.optFormatRow.innerHTML =
        '<button class="pill-btn' + (setup.rugbyFormat === 3 ? ' active' : '') + '" data-val="3">3v3</button>' +
        '<button class="pill-btn' + (setup.rugbyFormat === 5 ? ' active' : '') + '" data-val="5">5v5</button>' +
        '<button class="pill-btn' + (setup.rugbyFormat === 7 ? ' active' : '') + '" data-val="7">7v7</button>';
      el.optLimitBtn.textContent = 'First to 24';
      if (el.modeDescBot) el.modeDescBot.textContent = 'You control New Zealand (Black). Smart Bot commands Australia (Green).';
      if (el.modeDescLocal) el.modeDescLocal.textContent = 'Player 1 (New Zealand) vs Player 2 (Australia) on one PC or gamepads.';
      if (el.modeDescOnline) el.modeDescOnline.textContent = 'Host or Join a Room Code. New Zealand vs Australia — wait for everyone or Start with Bots!';
      el.btnHost.textContent = 'Host as New Zealand';
      el.btnHost.style.background = '#111827'; el.btnHost.style.borderColor = '#e2e8f0'; el.btnHost.style.color = '#ffffff';
      el.btnJoin.textContent = 'Join Room';
      el.btnJoin.style.background = '#15803d'; el.btnJoin.style.borderColor = '#4ade80'; el.btnJoin.style.color = '#ffffff';
      el.menuControlsStrip.innerHTML =
        '<div><strong style="color:#e2e8f0;">Player 1 (New Zealand):</strong> WASD Run • Space Kick/Grubber • F Pass • E Dive Tackle • Q Fend/Switch • LShift Sprint</div>' +
        '<div><strong style="color:#4ade80;">Player 2 (Australia):</strong> Arrows Run • Enter Kick/Grubber • / Pass/Dive Tackle • RShift Fend/Switch • RCtrl Sprint</div>';
    } else {
      el.menuTitle.textContent = 'STRIKER 3D';
      el.menuSubtitle.textContent = 'El Clásico 3D Football — Barcelona (Red) vs Real Madrid (White)';
      el.optFormatLabel.textContent = 'Team Size (+ Auto Goalkeepers)';
      el.optFormatRow.innerHTML =
        '<button class="pill-btn' + (setup.footballFormat === 1 ? ' active' : '') + '" data-val="1">1v1</button>' +
        '<button class="pill-btn' + (setup.footballFormat === 2 ? ' active' : '') + '" data-val="2">2v2</button>' +
        '<button class="pill-btn' + (setup.footballFormat === 3 ? ' active' : '') + '" data-val="3">3v3</button>';
      el.optLimitBtn.textContent = 'First to 5';
      if (el.modeDescBot) el.modeDescBot.textContent = 'You control Barcelona (Red). Smart Bot commands Real Madrid (White).';
      if (el.modeDescLocal) el.modeDescLocal.textContent = 'Player 1 (Barcelona) vs Player 2 (Real Madrid) on one PC or gamepads.';
      if (el.modeDescOnline) el.modeDescOnline.textContent = 'Host or Join a Room Code (1v1 / 2v2 / 3v3). Wait for everyone or Start with Bots!';
      el.btnHost.textContent = 'Host as Barcelona';
      el.btnHost.style.background = '#dc2626'; el.btnHost.style.borderColor = '#f87171'; el.btnHost.style.color = '#ffffff';
      el.btnJoin.textContent = 'Join Room';
      el.btnJoin.style.background = '#e2e8f0'; el.btnJoin.style.borderColor = '#ffffff'; el.btnJoin.style.color = '#0f172a';
      el.menuControlsStrip.innerHTML =
        '<div><strong style="color:#f87171;">Player 1 (Barcelona):</strong> WASD Move • L-Click Shoot • L-Click+K Finesse • J Trivela • Space 🌈 • 1 Chop • F Pass • E Tackle</div>' +
        '<div><strong style="color:#ffffff;">Player 2 (Real Madrid):</strong> Arrows Move • Enter Shoot • / Pass/Tackle • ; 🌈 • \' Chop • RShift Switch • RCtrl Sprint</div>';
    }

    // Rebind dynamically rebuilt format pills
    bindFormatPills();
    updateKickoffButtonText();

    // Update HUD Flick button & P1 controls text
    el.btnFlickSport.textContent = isRugby ? '⚽ Football' : '🏉 Rugby';
    if (isRugby) {
      el.p1KeysHint.innerHTML =
        '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Run &nbsp;•&nbsp; <kbd>Space</kbd> Kick (Hold)<br />' +
        '<kbd>F</kbd> Pass &nbsp;•&nbsp; <kbd>E</kbd> Dive Tackle &nbsp;•&nbsp; <kbd>Q</kbd> Fend/Switch &nbsp;•&nbsp; <kbd>LShift</kbd> Sprint';
    } else {
      el.p1KeysHint.innerHTML =
        '<kbd>WASD</kbd> Move • <kbd>L-Click</kbd> Shoot • <kbd>L-Click+K</kbd> Finesse • <kbd>J</kbd> Trivela<br />' +
        '<kbd>Space</kbd> 🌈 • <kbd>1</kbd> Chop • <kbd>F</kbd> Pass • <kbd>E</kbd> Tackle • <kbd>Q</kbd> Switch';
    }

    // Switch 3D stadium pitch, goals, and ball immediately!
    window.GameRenderer.setSport(setup.sport);

    if (restartLive && (appMode === 'playing' || appMode === 'paused')) {
      setPaused(false);
      startMatch(matchState ? matchState.config.mode : setup.mode);
      showToast(isRugby ? '🏉 Switched to RUGBY LEAGUE 3D!' : '⚽ Switched to FOOTBALL 3D!', 2400);
    } else if (appMode === 'menu') {
      startDemoMatch();
    }
  }

  function flickSportLive() {
    if (onlineRole === 'client') return;
    const next = setup.sport === 'football' ? 'rugby' : 'football';
    selectSport(next, true);
  }

  function updateKickoffButtonText() {
    const icon = setup.sport === 'rugby' ? '🏉' : '⚽';
    const label = setup.sport === 'rugby' ? 'RUGBY LEAGUE' : 'FOOTBALL';
    const inUnstartedLobby = setup.mode === 'online' && currentLobby && currentLobby.room && !currentLobby.started;
    if (el.btnKickoff) {
      el.btnKickoff.classList.toggle('hidden', inUnstartedLobby);
      if (setup.mode === 'online') {
        el.btnKickoff.textContent = icon + ' PRACTICE VS BOTS (OFFLINE)';
      } else {
        el.btnKickoff.textContent = icon + ' KICKOFF ' + label;
      }
    }
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function renderLobbyUI(lobby) {
    currentLobby = lobby && lobby.room ? lobby : null;
    if (!el.lobbyScreen) return;

    if (!currentLobby || onlineRole === 'none' || currentLobby.started) {
      el.lobbyScreen.classList.add('hidden');
      if (el.btnStartWithBots) el.btnStartWithBots.classList.add('hidden');
      if (el.lobbyGuestWait) el.lobbyGuestWait.classList.add('hidden');
      if (appMode === 'menu' && el.menuScreen) {
        el.menuScreen.classList.remove('hidden');
      }
      updateKickoffButtonText();
      return;
    }

    const info = window.GameNetwork.getInfo();
    const tm = getTeamMeta(currentLobby.sport);
    const maxPlayers = currentLobby.maxPlayers || 4;
    const perTeam = Math.ceil(maxPlayers / 2);
    const slots = currentLobby.slots || [];
    const slotMap = {};
    slots.forEach((s) => { slotMap[s.slot] = s; });

    // Take player straight into the dedicated Waiting Room Lobby screen!
    if (el.menuScreen) el.menuScreen.classList.add('hidden');
    el.lobbyScreen.classList.remove('hidden');

    if (el.lobbyCodeText) el.lobbyCodeText.textContent = currentLobby.room;
    if (el.lobbyFormatTag) {
      el.lobbyFormatTag.textContent = currentLobby.format + 'v' + currentLobby.format + ' ' +
        (currentLobby.sport === 'rugby' ? 'RUGBY LEAGUE LOBBY' : 'FOOTBALL LOBBY');
    }
    const isFull = slots.length >= maxPlayers;
    if (el.lobbyCountBadge) {
      el.lobbyCountBadge.textContent = isFull
        ? (slots.length + ' / ' + maxPlayers + ' READY!')
        : (slots.length + ' / ' + maxPlayers + ' JOINED');
    }
    if (el.lobbyStatusLine) {
      const remaining = Math.max(0, maxPlayers - slots.length);
      el.lobbyStatusLine.textContent = isFull
        ? '🔥 All ' + maxPlayers + ' players joined — loading match now!'
        : 'Waiting for ' + remaining + ' more player' + (remaining === 1 ? '' : 's') + ' (' + slots.length + '/' + maxPlayers + ') — match loads automatically when full!';
      el.lobbyStatusLine.classList.toggle('ready', isFull);
    }
    if (el.lobbyProgressFill) {
      const pct = Math.min(100, Math.round((slots.length / maxPlayers) * 100));
      el.lobbyProgressFill.style.width = pct + '%';
    }
    if (el.lobbyTeam0Title) el.lobbyTeam0Title.textContent = tm.t0Name;
    if (el.lobbyTeam1Title) el.lobbyTeam1Title.textContent = tm.t1Name;

    function buildTeamRows(teamIdx) {
      let html = '';
      for (let i = 0; i < perTeam; i++) {
        const slotIdx = i * 2 + teamIdx;
        if (slotIdx >= maxPlayers) continue;
        const entry = slotMap[slotIdx];
        if (entry) {
          const isMe = info.mySlot === slotIdx;
          const tags = [];
          if (slotIdx === 0) tags.push('HOST');
          if (isMe) tags.push('YOU');
          html += '<div class="lobby-slot filled' + (isMe ? ' is-me' : '') + '">' +
            '<span>🟢 ' + escapeHtml(entry.name) + '</span>' +
            (tags.length ? '<span class="lobby-slot-tag">' + tags.join(' • ') + '</span>' : '') +
            '</div>';
        } else {
          html += '<div class="lobby-slot empty"><span>⏳ Waiting for player...</span><span style="font-size:10px;opacity:0.75;">Slot ' + (slotIdx + 1) + '</span></div>';
        }
      }
      return html;
    }

    if (el.lobbyTeam0List) el.lobbyTeam0List.innerHTML = buildTeamRows(0);
    if (el.lobbyTeam1List) el.lobbyTeam1List.innerHTML = buildTeamRows(1);

    const isHostWaiting = onlineRole === 'host' && !currentLobby.started;
    const isGuestWaiting = onlineRole === 'client' && !currentLobby.started;
    if (el.btnStartWithBots) el.btnStartWithBots.classList.toggle('hidden', !isHostWaiting);
    if (el.lobbyGuestWait) {
      el.lobbyGuestWait.textContent = '⏳ Waiting for all ' + maxPlayers + ' players to join (or Host to Start with Bots)...';
      el.lobbyGuestWait.classList.toggle('hidden', !isGuestWaiting);
    }
    updateKickoffButtonText();
  }

  function leaveOnlineLobby() {
    window.GameNetwork.disconnect();
    onlineRole = 'none';
    currentLobby = null;
    remoteInputsBySlot = {};
    if (el.onlineStatus) {
      el.onlineStatus.textContent = 'Click Host as Barcelona to open a 4-player lobby (2v2), or enter a friend\'s Room Code to join!';
      el.onlineStatus.className = 'online-status';
    }
    renderLobbyUI(null);
  }

  function assignOnlineSlots(state, slots) {
    if (!state) return;
    const list = Array.isArray(slots) ? slots : [];
    const t0Out = state.players.filter((p) => p.team === 0 && p.role !== 'gk');
    const t1Out = state.players.filter((p) => p.team === 1 && p.role !== 'gk');
    const slotToPlayerId = {};
    const playerNameById = {};

    list.forEach((entry) => {
      const pool = entry.team === 0 ? t0Out : t1Out;
      const idx = Math.floor(entry.slot / 2);
      const pl = pool[idx] || pool[0];
      if (pl) {
        slotToPlayerId[entry.slot] = pl.id;
        playerNameById[pl.id] = entry.name || ('P' + (entry.slot + 1));
      }
    });

    state.slotToPlayerId = slotToPlayerId;
    state.playerNameById = playerNameById;
    state.redIsBot = !list.some((s) => s.team === 1);
    if (slotToPlayerId[0] !== undefined) state.activeIds[0] = slotToPlayerId[0];
    if (slotToPlayerId[1] !== undefined) state.activeIds[1] = slotToPlayerId[1];

    const info = window.GameNetwork.getInfo();
    state.myPlayerId = slotToPlayerId[info.mySlot] !== undefined ? slotToPlayerId[info.mySlot] : null;

    // Keep remoteUsername useful for HUD badges
    const oppEntry = list.find((s) => s.team !== info.myTeam) || list.find((s) => s.slot !== info.mySlot);
    remoteUsername = oppEntry ? oppEntry.name : '';
  }

  function bindFormatPills() {
    el.optFormatRow.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        el.optFormatRow.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const val = parseInt(btn.dataset.val, 10);
        if (setup.sport === 'rugby') setup.rugbyFormat = val;
        else setup.footballFormat = val;
        // If host is alone in an unstarted waiting lobby, seamlessly update room capacity!
        if (onlineRole === 'host' && currentLobby && !currentLobby.started && (currentLobby.slots || []).length <= 1) {
          const maxPlayers = Math.min(6, val * 2);
          const newCode = window.GameNetwork.hostRoom({ sport: setup.sport, format: val, maxPlayers });
          if (el.joinCodeInput) el.joinCodeInput.value = newCode;
        }
      });
    });
  }

  // --- Demo Background Match ---
  function startDemoMatch() {
    const engine = getActiveEngine(setup.sport);
    matchState = engine.createMatchState({
      sport: setup.sport,
      mode: 'bot',
      format: setup.sport === 'rugby' ? 5 : 2,
      botDifficulty: 'normal',
      durationSec: 0,
      goalLimit: 99,
      redIsBot: true
    });
    matchState.sport = setup.sport;
    matchState.isMenuDemo = true;
    matchState.phase = 'playing';
    window.GameRenderer.setSport(setup.sport);
    window.GameRenderer.setCameraMode('broadcast');
  }

  function init() {
    if (typeof window.THREE === 'undefined') {
      el.container.innerHTML =
        '<div style="color:#fff;padding:40px;font-family:sans-serif;text-align:center;">' +
        '<h2>Three.js could not load</h2><p>Please check your internet connection to load Three.js CDN.</p></div>';
      return;
    }

    window.GameRenderer.init(el.container);
    window.GameRenderer.applyTheme(setup.theme);
    bindUsernameUI();
    bindMenuUI();
    bindKeyboard();
    setupNetworkCallbacks();
    selectSport('football', false);

    requestAnimationFrame(loop);
  }

  function applyUsername(name) {
    playerUsername = name;
    try { localStorage.setItem('striker3d_username', name); } catch (e) {}
    if (el.btnEditUsername) el.btnEditUsername.textContent = '👤 ' + name;
    window.GameNetwork.setUsername(name);
    if (window.GameTracker) window.GameTracker.identify(name);
    updateRedControlUI();
  }

  function bindUsernameUI() {
    // Always show the Username creation gate when loading the website!
    try {
      const saved = localStorage.getItem('striker3d_username');
      if (saved && el.usernameInput) el.usernameInput.placeholder = 'e.g. ' + saved;
    } catch (e) {}

    if (el.usernameInput) {
      setTimeout(() => { try { el.usernameInput.focus(); } catch (e) {} }, 60);
    }

    if (el.usernameForm) {
      el.usernameForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const raw = (el.usernameInput ? el.usernameInput.value : '').trim().replace(/\s+/g, ' ');
        if (raw.length < 2 || raw.length > 16) {
          if (el.usernameError) el.usernameError.classList.remove('hidden');
          if (el.usernameInput) el.usernameInput.focus();
          return;
        }
        if (el.usernameError) el.usernameError.classList.add('hidden');
        applyUsername(raw);
        if (el.usernameScreen) el.usernameScreen.classList.add('hidden');
        if (el.menuScreen) el.menuScreen.classList.remove('hidden');
        showToast('Welcome to the stadium, ' + raw + '!', 2200);
      });
    }

    if (el.btnEditUsername) {
      el.btnEditUsername.addEventListener('click', () => {
        if (el.usernameInput) {
          el.usernameInput.value = playerUsername || '';
          setTimeout(() => { try { el.usernameInput.focus(); el.usernameInput.select(); } catch (e) {} }, 40);
        }
        if (el.usernameError) el.usernameError.classList.add('hidden');
        if (el.menuScreen) el.menuScreen.classList.add('hidden');
        if (el.usernameScreen) el.usernameScreen.classList.remove('hidden');
      });
    }
  }

  // --- UI & Menu Binding ---
  function bindMenuUI() {
    // Sport switcher tabs on Main Menu
    el.tabFootball.addEventListener('click', () => {
      selectSport('football', false);
      if (window.GameTracker) {
        window.GameTracker.setPresence({ sport: 'football' });
        window.GameTracker.track('sport_switch', { sport: 'football' });
      }
    });
    el.tabRugby.addEventListener('click', () => {
      selectSport('rugby', false);
      if (window.GameTracker) {
        window.GameTracker.setPresence({ sport: 'rugby' });
        window.GameTracker.track('sport_switch', { sport: 'rugby' });
      }
    });

    // Mode selector cards
    document.querySelectorAll('.mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        document.querySelectorAll('.mode-card').forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
        setup.mode = card.dataset.mode;
        el.onlinePanel.classList.toggle('hidden', setup.mode !== 'online');
        updateKickoffButtonText();
        if (setup.mode === 'local2p') {
          showToast('Local 2P: Player 1 (WASD) vs Player 2 (Arrows) — Try Split-Screen Cam!', 2600);
        }
      });
    });

    // Option pills (excluding dynamic format row handled in bindFormatPills)
    document.querySelectorAll('.pill-row').forEach((row) => {
      const opt = row.dataset.opt;
      if (opt === 'format') return;
      row.querySelectorAll('.pill-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          row.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const val = btn.dataset.val;
          if (opt === 'difficulty') setup.difficulty = val;
          else if (opt === 'duration') setup.duration = val;
          else if (opt === 'camera') setup.camera = val;
        });
      });
    });
    bindFormatPills();

    // Stadium Day/Night toggle
    el.btnTheme.addEventListener('click', () => {
      setup.theme = setup.theme === 'night' ? 'day' : 'night';
      window.GameRenderer.applyTheme(setup.theme);
      el.btnTheme.textContent = setup.theme === 'night' ? '🌙 Night Stadium' : '☀️ Day Stadium';
    });

    // Kickoff button
    el.btnKickoff.addEventListener('click', () => {
      window.GameAudio.ensureContext();
      window.GameAudio.startCrowdAmbience();
      if (setup.mode === 'online') {
        const info = window.GameNetwork.getInfo();
        if (info.role === 'host' && currentLobby && !currentLobby.started) {
          window.GameNetwork.startWithBots();
        } else {
          window.GameNetwork.disconnect();
          onlineRole = 'none';
          currentLobby = null;
          startMatch('bot');
        }
      } else {
        window.GameNetwork.disconnect();
        onlineRole = 'none';
        currentLobby = null;
        startMatch(setup.mode);
      }
    });

    // Online Host / Join / Copy Code / Start with Bots / Leave
    el.btnHost.addEventListener('click', () => {
      window.GameAudio.ensureContext();
      // For Football Online, default to 2v2 (4-player lobby) unless 3v3 is selected; wait for all 4 before auto-loading!
      let format = setup.sport === 'rugby' ? setup.rugbyFormat : setup.footballFormat;
      if (setup.sport === 'football' && format < 2) {
        format = 2;
        setup.footballFormat = 2;
      }
      const maxPlayers = Math.min(6, format * 2);
      onlineRole = 'host';
      const code = window.GameNetwork.hostRoom({
        sport: setup.sport,
        format,
        maxPlayers
      });
      if (el.joinCodeInput) el.joinCodeInput.value = code;
      if (window.GameTracker) {
        window.GameTracker.setPresence({ page: 'lobby', sport: setup.sport, mode: 'online_host', roomCode: code });
        window.GameTracker.track('lobby_host', { format: format + 'v' + format, maxPlayers }, { roomCode: code });
      }
    });

    el.btnJoin.addEventListener('click', () => {
      window.GameAudio.ensureContext();
      const code = el.joinCodeInput.value.trim().toUpperCase();
      if (!code) {
        el.onlineStatus.textContent = 'Enter a Room Code from the Host first!';
        el.onlineStatus.className = 'online-status';
        return;
      }
      onlineRole = 'client';
      window.GameNetwork.joinRoom(code);
      if (window.GameTracker) {
        window.GameTracker.setPresence({ page: 'lobby', sport: setup.sport, mode: 'online_client', roomCode: code });
        window.GameTracker.track('lobby_join', { roomCode: code }, { roomCode: code });
      }
    });

    if (el.btnCopyCode) {
      el.btnCopyCode.addEventListener('click', () => {
        const code = currentLobby && currentLobby.room ? currentLobby.room : '';
        if (!code) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).catch(() => {});
        }
        showToast('📋 Room Code ' + code + ' copied!', 2000);
      });
    }

    if (el.btnStartWithBots) {
      el.btnStartWithBots.addEventListener('click', () => {
        window.GameAudio.ensureContext();
        window.GameAudio.startCrowdAmbience();
        if (window.GameTracker) {
          window.GameTracker.track('lobby_start_bots', {
            joined: currentLobby ? (currentLobby.slots || []).length : 1,
            maxPlayers: currentLobby ? currentLobby.maxPlayers : 4
          });
        }
        window.GameNetwork.startWithBots();
      });
    }

    if (el.btnLeaveLobby) {
      el.btnLeaveLobby.addEventListener('click', () => {
        if (window.GameTracker && currentLobby) {
          window.GameTracker.track('lobby_leave', { roomCode: currentLobby.room });
          window.GameTracker.setPresence({ page: 'menu', roomCode: '' });
        }
        leaveOnlineLobby();
      });
    }

    // HUD Quick Buttons
    el.btnFlickSport.addEventListener('click', flickSportLive);
    el.btnPauseFlick.addEventListener('click', flickSportLive);
    el.btnToggleBot.addEventListener('click', toggleRedBotLive);
    el.btnPauseToggleBot.addEventListener('click', toggleRedBotLive);

    el.btnCamera.addEventListener('click', cycleCamera);
    el.btnPauseCamera.addEventListener('click', cycleCamera);

    el.btnMute.addEventListener('click', toggleMute);
    el.btnPause.addEventListener('click', () => setPaused(true));
    el.btnResume.addEventListener('click', () => setPaused(false));

    el.btnRestart.addEventListener('click', () => {
      setPaused(false);
      startMatch(matchState ? matchState.config.mode : setup.mode);
      if (onlineRole === 'host' && currentLobby) {
        assignOnlineSlots(matchState, currentLobby.slots || []);
        updateRedControlUI();
      }
    });

    el.btnQuitMenu.addEventListener('click', returnToMenu);
    el.btnFtMenu.addEventListener('click', returnToMenu);
    el.btnRematch.addEventListener('click', () => {
      el.gameoverScreen.classList.add('hidden');
      startMatch(matchState ? matchState.config.mode : setup.mode);
      if (onlineRole === 'host' && currentLobby) {
        assignOnlineSlots(matchState, currentLobby.slots || []);
        updateRedControlUI();
      }
    });
  }

  function setupNetworkCallbacks() {
    window.GameNetwork.setHandlers({
      onStatus: (msg, ok) => {
        el.onlineStatus.textContent = msg;
        el.onlineStatus.className = 'online-status' + (ok ? ' ok' : '');
      },
      onPing: (ms) => {
        const fmt = currentLobby ? (' • ' + currentLobby.format + 'v' + currentLobby.format) : '';
        el.netPill.textContent = 'ONLINE • ' + ms + 'ms' + fmt;
      },
      onLobbyUpdate: (lobby) => {
        const info = window.GameNetwork.getInfo();
        onlineRole = info.role;
        renderLobbyUI(lobby);
      },
      onMatchStart: (lobby) => {
        const info = window.GameNetwork.getInfo();
        onlineRole = info.role;
        currentLobby = lobby;
        remoteInputsBySlot = {};

        // Sync sport & team size with the room before building the match!
        if (lobby.sport && lobby.sport !== setup.sport) {
          selectSport(lobby.sport, false);
        }
        if (lobby.format) {
          if (setup.sport === 'rugby') setup.rugbyFormat = lobby.format;
          else setup.footballFormat = lobby.format;
        }

        window.GameAudio.ensureContext();
        window.GameAudio.startCrowdAmbience();

        startMatch(onlineRole === 'host' ? 'online_host' : 'online_client');
        assignOnlineSlots(matchState, lobby.slots || []);
        updateRedControlUI();

        const humanCount = (lobby.slots || []).length;
        const maxPlayers = lobby.maxPlayers || 2;
        if (humanCount < maxPlayers) {
          showToast('🤖 Kickoff with ' + humanCount + ' player' + (humanCount > 1 ? 's' : '') + ' + AI Bots!', 3000);
        } else {
          showToast('🔥 All ' + maxPlayers + ' players joined! Kickoff!', 3000);
        }
      },
      onSlotLeft: (slot, name, slots) => {
        delete remoteInputsBySlot[slot];
        if (currentLobby) currentLobby.slots = slots || [];
        if (matchState) {
          assignOnlineSlots(matchState, slots || []);
          updateRedControlUI();
        }
        showToast((name || 'Player') + ' left — AI Bot took over!', 3200);
      },
      onSlotJoined: (slot, team, name, slots) => {
        if (currentLobby) currentLobby.slots = slots || [];
        if (matchState) {
          assignOnlineSlots(matchState, slots || []);
          updateRedControlUI();
        }
        showToast((name || 'Player') + ' joined the match!', 2600);
      },
      onRoomClosed: (reason) => {
        showToast(reason || 'Room closed.', 3200);
        if (appMode !== 'menu') {
          returnToMenu();
        } else {
          leaveOnlineLobby();
        }
      },
      onRemoteInput: (slot, inp) => {
        remoteInputsBySlot[slot] = Object.assign(emptyInput(), inp || {});
      },
      onStateSnapshot: (snap) => {
        if (onlineRole === 'client' && matchState) {
          if (snap.sp && snap.sp !== setup.sport) {
            selectSport(snap.sp, false);
          }
          window.GameNetwork.applySnapshot(matchState, snap);
          const info = window.GameNetwork.getInfo();
          if (matchState.slotToPlayerId && matchState.slotToPlayerId[info.mySlot] !== undefined) {
            matchState.myPlayerId = matchState.slotToPlayerId[info.mySlot];
          }
          if (matchState.phase === 'finished' && appMode !== 'gameover') {
            showGameOver();
          }
        }
      },
      onRemoteEvent: (name, payload) => {
        handleMatchEvent(name, payload, true);
      }
    });
  }

  // --- Start / Pause / Return to Menu ---
  function startMatch(mode) {
    const isRugby = setup.sport === 'rugby';
    const durationSec = setup.duration === 'goals5' ? 0 : parseInt(setup.duration, 10);
    const goalLimit = setup.duration === 'goals5' ? (isRugby ? 24 : 5) : 0;
    const engine = getActiveEngine(setup.sport);

    matchState = engine.createMatchState({
      sport: setup.sport,
      mode,
      format: isRugby ? setup.rugbyFormat : setup.footballFormat,
      botDifficulty: setup.difficulty,
      durationSec,
      goalLimit,
      redIsBot: mode === 'bot'
    });
    matchState.sport = setup.sport;

    appMode = 'playing';
    bannerKey = '';
    el.menuScreen.classList.add('hidden');
    if (el.lobbyScreen) el.lobbyScreen.classList.add('hidden');
    el.pauseScreen.classList.add('hidden');
    el.gameoverScreen.classList.add('hidden');
    el.conversionUI.classList.add('hidden');
    el.hud.classList.remove('hidden');

    window.GameRenderer.setSport(setup.sport);

    let chosenCam = setup.camera;
    if ((mode === 'online_host' || mode === 'online_client') && chosenCam === 'split') {
      chosenCam = 'action';
    }
    setCameraModeUI(chosenCam);

    const isOnline = mode === 'online_host' || mode === 'online_client';
    el.netPill.classList.toggle('hidden', !isOnline);
    el.btnToggleBot.classList.toggle('hidden', isOnline);
    el.btnFlickSport.classList.toggle('hidden', isOnline);
    el.tacklePill.classList.toggle('hidden', !isRugby);

    updateRedControlUI();
    window.GameAudio.playBeep(false);

    if (window.GameTracker) {
      const fmtVal = isRugby ? setup.rugbyFormat : setup.footballFormat;
      const roomCode = (currentLobby && currentLobby.room) || '';
      window.GameTracker.setPresence({ page: 'playing', sport: setup.sport, mode, roomCode });
      window.GameTracker.track('match_start', {
        format: fmtVal + 'v' + fmtVal,
        difficulty: setup.difficulty,
        duration: setup.duration
      }, { sport: setup.sport, mode, roomCode, page: 'playing' });
    }
  }

  function returnToMenu() {
    if (window.GameTracker && appMode !== 'menu') {
      window.GameTracker.track('leave_match', {
        score: matchState ? (matchState.scores[0] + '-' + matchState.scores[1]) : ''
      });
      window.GameTracker.setPresence({ page: 'menu', roomCode: '' });
    }
    leaveOnlineLobby();
    appMode = 'menu';
    el.hud.classList.add('hidden');
    el.pauseScreen.classList.add('hidden');
    el.gameoverScreen.classList.add('hidden');
    el.centerBanner.classList.add('hidden');
    el.conversionUI.classList.add('hidden');
    el.splitDivider.classList.add('hidden');
    el.splitLeft.classList.add('hidden');
    el.splitRight.classList.add('hidden');
    el.menuScreen.classList.remove('hidden');
    el.container.style.cursor = '';
    startDemoMatch();
  }

  function setPaused(paused) {
    if (appMode !== 'playing' && appMode !== 'paused') return;
    if (onlineRole === 'client') {
      el.pauseScreen.classList.toggle('hidden', !paused);
      return;
    }
    appMode = paused ? 'paused' : 'playing';
    el.pauseScreen.classList.toggle('hidden', !paused);
  }

  function toggleRedBotLive() {
    if (!matchState || onlineRole === 'client') return;
    matchState.redIsBot = !matchState.redIsBot;
    updateRedControlUI();
    const tm = getTeamMeta(setup.sport);
    showToast(
      matchState.redIsBot
        ? '🤖 ' + tm.t1Full + ' is now controlled by AI Bot'
        : '👤 ' + tm.t1Full + ' is now Human Player 2 (Arrow Keys + Enter / Slash)',
      2600
    );
  }

  function updateRedControlUI() {
    if (!matchState) return;
    const isBot = matchState.redIsBot;
    const isClient = onlineRole === 'client';
    const isRugby = setup.sport === 'rugby';
    const tm = getTeamMeta(setup.sport);

    const localLabel = (playerUsername || 'P1').toUpperCase();
    const remoteLabel = (remoteUsername || (isClient ? 'HOST' : 'P2')).toUpperCase();
    el.blueBadge.textContent = isClient ? remoteLabel.slice(0, 8) : localLabel.slice(0, 8);
    el.redBadge.textContent = isBot ? 'BOT' : (isClient ? localLabel.slice(0, 8) : (onlineRole === 'host' ? remoteLabel.slice(0, 8) : 'P2'));

    el.btnToggleBot.textContent = isBot ? ('🤖 ' + tm.t1Short + ': BOT') : ('👤 ' + tm.t1Short + ': P2');
    el.btnToggleBot.classList.toggle('active-bot', isBot);
    el.btnToggleBot.classList.toggle('active-human', !isBot);

    if (isBot) {
      el.p2KeysHint.innerHTML = 'Controlled by Smart AI Bot<br />Click <strong>' + tm.t1Short + ': BOT</strong> above to swap to P2!';
    } else if (isClient) {
      el.p2KeysHint.innerHTML = isRugby
        ? '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or <kbd>Arrows</kbd> Run • <kbd>Space</kbd>/<kbd>Enter</kbd> Kick<br /><kbd>F</kbd>/<kbd>/</kbd> Pass • <kbd>E</kbd>/<kbd>/</kbd> Dive Tackle • <kbd>Q</kbd>/<kbd>RShift</kbd> Fend/Switch'
        : '<kbd>WASD</kbd>/<kbd>Arrows</kbd> Move • <kbd>L-Click</kbd>/<kbd>Enter</kbd> Shoot • <kbd>Space</kbd> 🌈<br /><kbd>F</kbd>/<kbd>/</kbd> Pass • <kbd>E</kbd>/<kbd>/</kbd> Tackle • <kbd>1</kbd> Chop • <kbd>Q</kbd> Switch';
    } else {
      el.p2KeysHint.innerHTML = isRugby
        ? '<kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd> Run &nbsp;•&nbsp; <kbd>Enter</kbd> Kick (Hold)<br /><kbd>/</kbd> Pass/Dive Tackle &nbsp;•&nbsp; <kbd>RShift</kbd> Fend/Switch &nbsp;•&nbsp; <kbd>RCtrl</kbd> Sprint'
        : '<kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd> Move &nbsp;•&nbsp; <kbd>Enter</kbd> Shoot (Hold)<br /><kbd>/</kbd> Pass/Tackle &nbsp;•&nbsp; <kbd>RShift</kbd> Switch &nbsp;•&nbsp; <kbd>RCtrl</kbd> Sprint';
    }
  }

  function setCameraModeUI(mode) {
    window.GameRenderer.setCameraMode(mode);
    el.btnCamera.textContent = '🎥 Cam: ' + (CAMERA_LABELS[mode] || mode);
    const isSplit = mode === 'split' && appMode !== 'menu';
    el.splitDivider.classList.toggle('hidden', !isSplit);
    el.splitLeft.classList.toggle('hidden', !isSplit);
    el.splitRight.classList.toggle('hidden', !isSplit);
    if (isSplit && matchState) {
      const tm = getTeamMeta(setup.sport);
      const p1Label = (playerUsername || 'P1').toUpperCase();
      el.splitLeft.textContent = tm.t0Name + ' (' + p1Label + ')';
      el.splitRight.textContent = tm.t1Full + (matchState.redIsBot ? ' (BOT)' : ' (P2)');
    }
  }

  function cycleCamera() {
    const cur = window.GameRenderer.getCameraMode();
    let idx = (CAMERA_CYCLE.indexOf(cur) + 1) % CAMERA_CYCLE.length;
    if ((onlineRole === 'host' || onlineRole === 'client') && CAMERA_CYCLE[idx] === 'split') {
      idx = (idx + 1) % CAMERA_CYCLE.length;
    }
    setCameraModeUI(CAMERA_CYCLE[idx]);
    showToast('Camera: ' + CAMERA_LABELS[CAMERA_CYCLE[idx]], 1500);
  }

  function toggleMute() {
    const m = !window.GameAudio.isMuted();
    window.GameAudio.setMuted(m);
    el.btnMute.textContent = m ? '🔇' : '🔊';
  }

  // --- Keyboard & Gamepad Input Polling ---
  function bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      keysDown.add(e.code);

      if (e.code === 'Escape' && (appMode === 'playing' || appMode === 'paused')) {
        setPaused(appMode === 'playing');
      } else if (e.code === 'KeyV' && appMode === 'playing') {
        cycleCamera();
      } else if (e.code === 'KeyM' && appMode === 'playing') {
        toggleMute();
      }
    });

    window.addEventListener('keyup', (e) => {
      keysDown.delete(e.code);
    });

    window.addEventListener('blur', () => {
      keysDown.clear();
      leftMouseDown = false;
      leftMouseTapped = false;
      pendingPenaltyClick = false;
    });

    // Track mouse position for Penalty Kick target circle inside the goal net!
    el.container.addEventListener('mousemove', (e) => {
      mouseClientX = e.clientX;
      mouseClientY = e.clientY;
      hasMousePos = true;
    });

    // Left Mouse Click charges & fires Shoot in Football mode (and fires aimed Penalty Kicks!)
    el.container.addEventListener('mousedown', (e) => {
      mouseClientX = e.clientX;
      mouseClientY = e.clientY;
      hasMousePos = true;
      if (e.button === 0 && appMode === 'playing' && matchState && matchState.sport !== 'rugby') {
        if (matchState.phase === 'penalty' && matchState.penalty && !matchState.penalty.kicked && matchState.penalty.readyTimer <= 0) {
          pendingPenaltyClick = true;
        } else {
          leftMouseDown = true;
          leftMouseTapped = true;
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        leftMouseDown = false;
      }
    });
  }

  function mapDirectionalInput(up, down, left, right, team, camMode) {
    let rawX = (right ? 1 : 0) - (left ? 1 : 0);
    let rawY = (down ? 1 : 0) - (up ? 1 : 0);
    if (rawX === 0 && rawY === 0) return { mx: 0, mz: 0 };

    if (camMode === 'split' || camMode === 'action') {
      if (team === 0) return { mx: -rawY, mz: rawX };
      else return { mx: rawY, mz: -rawX };
    }
    return { mx: rawX, mz: rawY };
  }

  function pollGamepad(index) {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    const gp = pads && pads[index];
    if (!gp) return null;
    const ax = Math.abs(gp.axes[0] || 0) > 0.18 ? gp.axes[0] : 0;
    const ay = Math.abs(gp.axes[1] || 0) > 0.18 ? gp.axes[1] : 0;
    return {
      ax, ay,
      shoot: !!(gp.buttons[0] && gp.buttons[0].pressed) || !!(gp.buttons[1] && gp.buttons[1].pressed),
      pass: !!(gp.buttons[2] && gp.buttons[2].pressed),
      sw: !!(gp.buttons[3] && gp.buttons[3].pressed) || !!(gp.buttons[4] && gp.buttons[4].pressed),
      sprint: !!(gp.buttons[5] && gp.buttons[5].pressed) || !!(gp.buttons[7] && gp.buttons[7].pressed)
    };
  }

  function readLocalInputs() {
    const camMode = window.GameRenderer.getCameraMode();
    const isRugby = matchState && matchState.sport === 'rugby';
    const isPenaltyAim = !isRugby && matchState && matchState.phase === 'penalty' && matchState.penalty && !matchState.penalty.kicked;
    let penAim = null;
    if (isPenaltyAim && hasMousePos && window.GameRenderer.projectMouseToGoalPlane) {
      penAim = window.GameRenderer.projectMouseToGoalPlane(mouseClientX, mouseClientY, matchState.penalty.goalX);
    }

    if (onlineRole === 'client') {
      const myTeam = window.GameNetwork.getInfo().myTeam;
      const up = keysDown.has('KeyW') || keysDown.has('ArrowUp');
      const down = keysDown.has('KeyS') || keysDown.has('ArrowDown');
      const left = keysDown.has('KeyA') || keysDown.has('ArrowLeft');
      const right = keysDown.has('KeyD') || keysDown.has('ArrowRight');
      let dir = mapDirectionalInput(up, down, left, right, myTeam, camMode);
      const gp = pollGamepad(0);
      if (gp && (gp.ax !== 0 || gp.ay !== 0)) {
        if (camMode === 'action') {
          dir = myTeam === 0 ? { mx: -gp.ay, mz: gp.ax } : { mx: gp.ay, mz: -gp.ax };
        } else {
          dir = { mx: gp.ax, mz: gp.ay };
        }
      }
      const shootNow = isRugby
        ? (keysDown.has('Space') || keysDown.has('Enter') || keysDown.has('Numpad0') || (gp && gp.shoot))
        : (leftMouseDown || keysDown.has('Enter') || keysDown.has('Numpad0') || (gp && gp.shoot));
      const fastMouseTap = !isRugby && leftMouseTapped && !leftMouseDown;
      const rainbowNow = !isRugby && keysDown.has('Space');
      const passNow = isRugby
        ? (keysDown.has('KeyF') || keysDown.has('Slash') || (gp && gp.pass))
        : (keysDown.has('KeyE') || keysDown.has('KeyF') || keysDown.has('Slash') || (gp && gp.pass));
      const tackleNow = isRugby
        ? (keysDown.has('KeyE') || keysDown.has('Slash') || (gp && gp.pass))
        : false;
      const chopNow = !isRugby && (keysDown.has('Digit1') || keysDown.has('Quote'));
      const finNow = !isRugby && keysDown.has('KeyK');
      const trivNow = !isRugby && keysDown.has('KeyJ');
      const swNow = keysDown.has('KeyQ') || keysDown.has('ShiftRight') || (gp && gp.sw);
      const sprintNow = keysDown.has('ShiftLeft') || keysDown.has('ControlRight') || (gp && gp.sprint);

      const inp = {
        mx: dir.mx, mz: dir.mz,
        sprint: sprintNow,
        shootHeld: shootNow,
        shootReleased: (prevActions.p2Shoot && !shootNow) || fastMouseTap,
        passPressed: !prevActions.p2Pass && passNow,
        tacklePressed: isRugby ? (!prevActions.p2Tackle && tackleNow) : undefined,
        rainbowPressed: !prevActions.p2Rainbow && rainbowNow,
        chopPressed: !prevActions.p2Chop && chopNow,
        finesseHeld: finNow,
        finessePressed: !prevActions.p2Finesse && finNow,
        trivelaHeld: trivNow,
        trivelaPressed: !prevActions.p2Trivela && trivNow,
        switchPressed: !prevActions.p2Switch && swNow,
        penAimZ: penAim ? penAim.z : undefined,
        penAimY: penAim ? penAim.y : undefined,
        penShootPressed: pendingPenaltyClick
      };
      leftMouseTapped = false;
      pendingPenaltyClick = false;
      prevActions.p2Shoot = shootNow;
      prevActions.p2Pass = passNow;
      prevActions.p2Tackle = tackleNow;
      prevActions.p2Rainbow = rainbowNow;
      prevActions.p2Chop = chopNow;
      prevActions.p2Finesse = finNow;
      prevActions.p2Trivela = trivNow;
      prevActions.p2Switch = swNow;
      return [emptyInput(), inp];
    }

    // Player 1 (Blue Team)
    const p1Up = keysDown.has('KeyW') || (matchState && matchState.redIsBot && keysDown.has('ArrowUp'));
    const p1Down = keysDown.has('KeyS') || (matchState && matchState.redIsBot && keysDown.has('ArrowDown'));
    const p1Left = keysDown.has('KeyA') || (matchState && matchState.redIsBot && keysDown.has('ArrowLeft'));
    const p1Right = keysDown.has('KeyD') || (matchState && matchState.redIsBot && keysDown.has('ArrowRight'));
    let d1 = mapDirectionalInput(p1Up, p1Down, p1Left, p1Right, 0, camMode);
    const gp1 = pollGamepad(0);
    if (gp1 && (gp1.ax !== 0 || gp1.ay !== 0)) {
      d1 = (camMode === 'split' || camMode === 'action') ? { mx: -gp1.ay, mz: gp1.ax } : { mx: gp1.ax, mz: gp1.ay };
    }
    const p1ShootNow = isRugby
      ? (keysDown.has('Space') || (gp1 && gp1.shoot))
      : (leftMouseDown || (gp1 && gp1.shoot));
    const p1FastMouseTap = !isRugby && leftMouseTapped && !leftMouseDown;
    const p1RainbowNow = !isRugby && keysDown.has('Space');
    const p1PassNow = isRugby
      ? (keysDown.has('KeyF') || (gp1 && gp1.pass))
      : (keysDown.has('KeyE') || keysDown.has('KeyF') || (gp1 && gp1.pass));
    const p1TackleNow = isRugby
      ? (keysDown.has('KeyE') || (gp1 && gp1.pass))
      : false;
    const p1ChopNow = !isRugby && keysDown.has('Digit1');
    const p1FinNow = !isRugby && keysDown.has('KeyK');
    const p1TrivNow = !isRugby && keysDown.has('KeyJ');
    const p1SwNow = keysDown.has('KeyQ') || (gp1 && gp1.sw);
    const p1Sprint = keysDown.has('ShiftLeft') || (gp1 && gp1.sprint);

    const inp1 = {
      mx: d1.mx, mz: d1.mz,
      sprint: p1Sprint,
      shootHeld: p1ShootNow,
      shootReleased: (prevActions.p1Shoot && !p1ShootNow) || p1FastMouseTap,
      passPressed: !prevActions.p1Pass && p1PassNow,
      tacklePressed: isRugby ? (!prevActions.p1Tackle && p1TackleNow) : undefined,
      rainbowPressed: !prevActions.p1Rainbow && p1RainbowNow,
      chopPressed: !prevActions.p1Chop && p1ChopNow,
      finesseHeld: p1FinNow,
      finessePressed: !prevActions.p1Finesse && p1FinNow,
      trivelaHeld: p1TrivNow,
      trivelaPressed: !prevActions.p1Trivela && p1TrivNow,
      switchPressed: !prevActions.p1Switch && p1SwNow,
      penAimZ: penAim ? penAim.z : undefined,
      penAimY: penAim ? penAim.y : undefined,
      penShootPressed: pendingPenaltyClick
    };
    leftMouseTapped = false;
    pendingPenaltyClick = false;
    prevActions.p1Shoot = p1ShootNow;
    prevActions.p1Pass = p1PassNow;
    prevActions.p1Tackle = p1TackleNow;
    prevActions.p1Rainbow = p1RainbowNow;
    prevActions.p1Chop = p1ChopNow;
    prevActions.p1Finesse = p1FinNow;
    prevActions.p1Trivela = p1TrivNow;
    prevActions.p1Switch = p1SwNow;

    if (onlineRole === 'host') {
      const bySlot = { 0: inp1 };
      Object.keys(remoteInputsBySlot).forEach((sKey) => {
        const src = remoteInputsBySlot[sKey];
        if (!src) return;
        bySlot[sKey] = Object.assign({}, src);
        src.shootReleased = false;
        src.passPressed = false;
        src.tacklePressed = false;
        src.rainbowPressed = false;
        src.chopPressed = false;
        src.finessePressed = false;
        src.trivelaPressed = false;
        src.switchPressed = false;
        src.penShootPressed = false;
      });
      const res = [inp1, bySlot[1] || emptyInput()];
      res.bySlot = bySlot;
      return res;
    }

    // Player 2 (Red Team)
    const p2Up = keysDown.has('ArrowUp');
    const p2Down = keysDown.has('ArrowDown');
    const p2Left = keysDown.has('ArrowLeft');
    const p2Right = keysDown.has('ArrowRight');
    let d2 = mapDirectionalInput(p2Up, p2Down, p2Left, p2Right, 1, camMode);
    const gp2 = pollGamepad(1);
    if (gp2 && (gp2.ax !== 0 || gp2.ay !== 0)) {
      d2 = (camMode === 'split' || camMode === 'action') ? { mx: gp2.ay, mz: -gp2.ax } : { mx: gp2.ax, mz: gp2.ay };
    }
    const p2ShootNow = keysDown.has('Enter') || keysDown.has('Numpad0') || keysDown.has('Period') || (gp2 && gp2.shoot);
    const p2PassNow = keysDown.has('Slash') || keysDown.has('Comma') || keysDown.has('Numpad1') || (gp2 && gp2.pass);
    const p2RainbowNow = !isRugby && (keysDown.has('Semicolon') || keysDown.has('Numpad2'));
    const p2ChopNow = !isRugby && (keysDown.has('Quote') || keysDown.has('Numpad3'));
    const p2SwNow = keysDown.has('ShiftRight') || keysDown.has('KeyL') || (gp2 && gp2.sw);
    const p2Sprint = keysDown.has('ControlRight') || keysDown.has('NumpadEnter') || (gp2 && gp2.sprint);

    const inp2 = {
      mx: d2.mx, mz: d2.mz,
      sprint: p2Sprint,
      shootHeld: p2ShootNow,
      shootReleased: prevActions.p2Shoot && !p2ShootNow,
      passPressed: !prevActions.p2Pass && p2PassNow,
      rainbowPressed: !prevActions.p2Rainbow && p2RainbowNow,
      chopPressed: !prevActions.p2Chop && p2ChopNow,
      switchPressed: !prevActions.p2Switch && p2SwNow,
      penAimZ: (isPenaltyAim && matchState.penalty.team === 1 && penAim) ? penAim.z : undefined,
      penAimY: (isPenaltyAim && matchState.penalty.team === 1 && penAim) ? penAim.y : undefined,
      penShootPressed: (isPenaltyAim && matchState.penalty.team === 1) ? inp1.penShootPressed : false
    };
    prevActions.p2Shoot = p2ShootNow;
    prevActions.p2Pass = p2PassNow;
    prevActions.p2Rainbow = p2RainbowNow;
    prevActions.p2Chop = p2ChopNow;
    prevActions.p2Switch = p2SwNow;

    return [inp1, inp2];
  }

  // --- Match Events ---
  function handleMatchEvent(name, payload, fromNetwork) {
    if (!fromNetwork && onlineRole === 'host') {
      window.GameNetwork.sendEvent(name, payload);
    }

    if (name === 'kick') {
      window.GameAudio.playKick(payload.power || 0.6);
      window.GameRenderer.spawnKickBurst(payload.x, payload.y, payload.z, payload.power || 0.6);
    } else if (name === 'rainbow') {
      window.GameAudio.playRainbowFlick();
      window.GameRenderer.spawnRainbowBurst(payload.x, payload.y, payload.z);
      if (window.GameTracker && !fromNetwork) window.GameTracker.track('skill_move', { move: 'rainbow_flick' });
    } else if (name === 'chop') {
      window.GameAudio.playRonaldoChop();
      window.GameRenderer.spawnChopBurst(payload.x, payload.y, payload.z);
      if (window.GameTracker && !fromNetwork) window.GameTracker.track('skill_move', { move: 'ronaldo_chop' });
    } else if (name === 'finesse') {
      window.GameAudio.playCurveShot(false);
      window.GameRenderer.spawnKickBurst(payload.x, payload.y, payload.z, 0.85);
      showToast('✨ FINESSE SHOT!', 1100);
      if (window.GameTracker && !fromNetwork) window.GameTracker.track('skill_move', { move: 'finesse_shot' });
    } else if (name === 'trivela') {
      window.GameAudio.playCurveShot(true);
      window.GameRenderer.spawnKickBurst(payload.x, payload.y, payload.z, 1.0);
      showToast('🌀 TRIVELA!', 1100);
      if (window.GameTracker && !fromNetwork) window.GameTracker.track('skill_move', { move: 'trivela' });
    } else if (name === 'tackle') {
      window.GameAudio.playTackle();
      window.GameRenderer.spawnTackleDust(payload.x, payload.z);
    } else if (name === 'tackle_call') {
      const c = payload.count || 1;
      if (c === 5) showToast('🏉 TACKLE 5 — LAST TACKLE!', 1700);
      else showToast('🏉 TACKLE ' + c + ' / 6 — Play the ball!', 1100);
    } else if (name === 'handover') {
      const tm = getTeamMeta('rugby');
      const teamLabel = payload.team === 0 ? tm.t0Name : tm.t1Full;
      showToast('🔄 6TH TACKLE HANDOVER! ' + teamLabel + ' BALL!', 2200);
    } else if (name === 'scrum') {
      const tm = getTeamMeta('rugby');
      const teamLabel = payload.team === 0 ? tm.t0Name : tm.t1Full;
      const why = payload.reason || 'KICKED OUT OF BOUNDS';
      showToast('🏉 ' + why + ' — SCRUM! ' + teamLabel + ' FEED!', 2500);
    } else if (name === 'foul') {
      const tm = getTeamMeta('football');
      const teamLabel = payload.team === 0 ? tm.t0Name : tm.t1Full;
      showToast('🟨 FOUL FROM BEHIND! ' + teamLabel + ' FREE KICK!', 2800);
    } else if (name === 'penalty') {
      const tm = getTeamMeta('football');
      const teamLabel = payload.team === 0 ? tm.t0Name : tm.t1Full;
      showToast('🟨 FOUL IN THE BOX! ' + teamLabel + ' PENALTY KICK!', 3000);
      if (window.GameTracker && !fromNetwork) window.GameTracker.track('penalty_awarded', { team: teamLabel });
    } else if (name === 'penalty_save') {
      const tm = getTeamMeta('football');
      const teamLabel = payload.team === 0 ? tm.t0Name : tm.t1Full;
      showToast('🧤 WHAT A SAVE! ' + teamLabel + ' KEEPER STOPPED THE PENALTY!', 2800);
      if (window.GameTracker && !fromNetwork) window.GameTracker.track('penalty_saved', { keeperTeam: teamLabel });
    } else if (name === 'post') {
      window.GameAudio.playPostHit();
    } else if (name === 'whistle') {
      window.GameAudio.playWhistle(payload.long);
    } else if (name === 'beep') {
      window.GameAudio.playBeep(payload.high);
    } else if (name === 'overtime') {
      showToast(
        setup.sport === 'rugby'
          ? '⚡ GOLDEN POINT OVERTIME! NEXT SCORE WINS!'
          : '⚡ GOLDEN GOAL OVERTIME! NEXT GOAL WINS!',
        3600
      );
    } else if (name === 'goal') {
      window.GameAudio.playGoalRoar();
      window.GameRenderer.spawnGoalExplosion(payload.team);
      if (window.GameTracker && !fromNetwork) {
        const isR = matchState && matchState.sport === 'rugby';
        window.GameTracker.track(isR ? 'try_scored' : 'goal_scored', {
          scorer: payload.scorer || '',
          score: payload.scores ? payload.scores.join('-') : ''
        });
      }
    }
  }

  // --- HUD & Tactical Radar ---
  function updateHUD(state) {
    const isRugby = state.sport === 'rugby';
    el.scoreBlue.textContent = state.scores[0];
    el.scoreRed.textContent = state.scores[1];

    if (state.isOvertime) {
      el.clock.textContent = isRugby ? 'GOLDEN POINT' : 'GOLDEN GOAL';
      el.clockBar.classList.add('overtime');
    } else if (state.config.goalLimit > 0) {
      el.clock.textContent = 'FIRST TO ' + state.config.goalLimit;
      el.clockBar.classList.remove('overtime');
    } else {
      const secs = Math.ceil(state.timeRemaining);
      const m = Math.floor(secs / 60);
      const s = secs % 60;
      el.clock.textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
      el.clockBar.classList.remove('overtime');
    }

    // Rugby League 6-Tackle Set Counter (visual dots + count!)
    el.tacklePill.classList.toggle('hidden', !isRugby);
    if (isRugby) {
      const tc = state.tackleCount || 0;
      const tm = getTeamMeta('rugby');
      const poss = state.possessionTeam === 0 ? tm.t0Short : tm.t1Short;
      const dots = '●'.repeat(Math.min(6, tc)) + '○'.repeat(Math.max(0, 6 - tc));
      if (state.handoverBannerTimer > 0) {
        el.tacklePill.textContent = '🔄 HANDOVER • ' + poss + ' BALL';
      } else if (tc >= 5) {
        el.tacklePill.textContent = poss + ' ' + dots + ' LAST!';
      } else {
        el.tacklePill.textContent = poss + ' ' + dots + ' ' + tc + '/6';
      }
      el.tacklePill.classList.toggle('last-tackle', tc >= 5 || state.handoverBannerTimer > 0);
    }

    // Rugby Conversion Kick Meter
    if (isRugby && state.phase === 'conversion' && state.conversion) {
      el.conversionUI.classList.remove('hidden');
      const conv = state.conversion;
      const pct = ((conv.cursor + 1) * 50);
      el.convNeedle.style.left = pct.toFixed(1) + '%';
      const sw = (conv.sweetHalf || 0.28) * 100;
      if (el.convSweet) {
        el.convSweet.style.left = (50 - sw * 0.5).toFixed(1) + '%';
        el.convSweet.style.width = sw.toFixed(1) + '%';
      }
      if (conv.kicked) {
        el.convTitle.textContent = conv.result === 'GOOD' ? '✅ CONVERSION GOOD! (+2 PTS)' : '❌ CONVERSION WIDE!';
        el.convSub.textContent = conv.result === 'GOOD' ? 'Right between the uprights!' : 'Just missed the posts.';
      } else {
        const who = conv.team === 0 ? 'NEW ZEALAND' : (state.redIsBot ? 'AUSTRALIA BOT' : 'AUSTRALIA');
        const ang = conv.angleLabel ? (' • ' + conv.angleLabel) : '';
        el.convTitle.textContent = who + ' CONVERSION' + ang;
        el.convSub.textContent = (conv.team === 1 && state.redIsBot)
          ? 'Bot lining up conversion kick...'
          : 'In line with try spot — Press SPACE / ENTER in green!';
      }
    } else {
      el.conversionUI.classList.add('hidden');
    }

    // Player cards stamina
    const p1 = state.players.find((p) => p.id === state.activeIds[0]);
    const p2 = state.players.find((p) => p.id === state.activeIds[1]);
    const myName = (playerUsername || 'PLAYER 1').toUpperCase();
    const oppName = (remoteUsername || (onlineRole === 'client' ? 'HOST' : 'PLAYER 2')).toUpperCase();
    if (p1) {
      const pct = Math.round(p1.stamina * 100);
      el.p1Title.textContent = (onlineRole === 'client' ? oppName : myName) + ' • ' + p1.name;
      el.p1StaminaTxt.textContent = pct + '%';
      el.p1StaminaBar.style.width = pct + '%';
    }
    if (p2) {
      const pct = Math.round(p2.stamina * 100);
      const tag = state.redIsBot ? 'AI BOT' : (onlineRole === 'client' ? myName : (onlineRole === 'host' ? oppName : 'PLAYER 2'));
      el.p2Title.textContent = tag + ' • ' + p2.name;
      el.p2StaminaTxt.textContent = pct + '%';
      el.p2StaminaBar.style.width = pct + '%';
    }

    // Crosshair cursor when aiming a Football Penalty Kick!
    const isPenHumanAim = !isRugby && state.phase === 'penalty' && state.penalty && !state.penalty.kicked &&
      ((state.penalty.team === 0) || (state.penalty.team === 1 && !state.redIsBot));
    el.container.style.cursor = isPenHumanAim ? 'crosshair' : '';

    // Center Banner (Countdown / PENALTY / FREE KICK / GOAL / TRY / 6th TACKLE HANDOVER!)
    let nextKey = '';
    if (state.phase === 'countdown') {
      const n = Math.max(1, Math.ceil(state.countdown));
      nextKey = 'cd-' + n;
      if (nextKey !== bannerKey) {
        bannerKey = nextKey;
        el.centerBanner.innerHTML = '<div class="countdown-num">' + n + '</div>';
        el.centerBanner.classList.remove('hidden');
      }
    } else if (!isRugby && state.phase === 'penalty' && state.penalty) {
      const pen = state.penalty;
      const tm = getTeamMeta('football');
      const isHumanKicker = (pen.team === 0) || (pen.team === 1 && !state.redIsBot);
      if (pen.result === 'SAVED') {
        nextKey = 'pen-saved-' + pen.team;
        if (nextKey !== bannerKey) {
          bannerKey = nextKey;
          el.centerBanner.innerHTML =
            '<div class="goal-banner" style="border-color:#38bdf8;padding:16px 40px;">' +
            '<h1 style="font-size:48px;">SAVED!</h1>' +
            '<p style="color:#7dd3fc;font-size:16px;">🧤 KEEPER STOPPED THE PENALTY!</p>' +
            '</div>';
          el.centerBanner.classList.remove('hidden');
        }
      } else if (pen.readyTimer > 0) {
        nextKey = 'pen-wait-' + pen.team;
        if (nextKey !== bannerKey) {
          bannerKey = nextKey;
          const teamColor = pen.team === 0 ? tm.t0Color : tm.t1Color;
          const teamLabel = (pen.team === 0 ? tm.t0Name : tm.t1Full) + ' PENALTY';
          el.centerBanner.innerHTML =
            '<div class="goal-banner" style="border-color:#facc15;padding:16px 40px;">' +
            '<h1 style="font-size:48px;">PENALTY!</h1>' +
            '<p style="color:' + teamColor + ';font-size:16px;">🟨 FOUL IN THE BOX — ' + teamLabel + '</p>' +
            '</div>';
          el.centerBanner.classList.remove('hidden');
        }
      } else if (!pen.kicked) {
        if (bannerKey !== 'pen-aim-' + pen.team) {
          bannerKey = 'pen-aim-' + pen.team;
          el.centerBanner.classList.add('hidden');
          if (isHumanKicker) {
            showToast('🎯 PENALTY: Move Mouse to aim circle into the net • Left Click to Shoot!', 4000);
          }
        }
      } else {
        if (bannerKey !== '') {
          bannerKey = '';
          el.centerBanner.classList.add('hidden');
        }
      }
    } else if (!isRugby && state.phase === 'freekick' && state.freeKick) {
      const fk = state.freeKick;
      const tm = getTeamMeta('football');
      const isHumanKicker = (fk.team === 0) || (fk.team === 1 && !state.redIsBot);
      if (fk.readyTimer > 0) {
        nextKey = 'fk-wait-' + fk.team;
        if (nextKey !== bannerKey) {
          bannerKey = nextKey;
          const teamColor = fk.team === 0 ? tm.t0Color : tm.t1Color;
          const teamLabel = (fk.team === 0 ? tm.t0Name : tm.t1Full) + ' FREE KICK';
          el.centerBanner.innerHTML =
            '<div class="goal-banner" style="border-color:#facc15;padding:14px 36px;">' +
            '<h1 style="font-size:40px;">FREE KICK!</h1>' +
            '<p style="color:' + teamColor + ';font-size:15px;">🟨 TACKLE FROM BEHIND — ' + teamLabel + '</p>' +
            '</div>';
          el.centerBanner.classList.remove('hidden');
        }
      } else {
        if (bannerKey !== 'fk-aim-' + fk.team) {
          bannerKey = 'fk-aim-' + fk.team;
          el.centerBanner.classList.add('hidden');
          if (isHumanKicker) {
            showToast('⚽ FREE KICK: Aim with Move keys • Hold L-Click/Enter to Shoot • F / / to Pass!', 3500);
          }
        }
      }
    } else if (isRugby && state.phase === 'scrum') {
      const sTeam = state.scrumTeam || 0;
      const tm = getTeamMeta('rugby');
      const reason = state.scrumReason || 'KICKED INTO TOUCH';
      nextKey = 'scrum-' + sTeam + '-' + reason;
      if (nextKey !== bannerKey) {
        bannerKey = nextKey;
        const teamColor = sTeam === 0 ? tm.t0Color : tm.t1Color;
        const teamLabel = (sTeam === 0 ? tm.t0Name : tm.t1Full) + ' FEED';
        el.centerBanner.innerHTML =
          '<div class="goal-banner" style="border-color:' + teamColor + ';padding:16px 40px;">' +
          '<h1 style="font-size:46px;">SCRUM!</h1>' +
          '<p style="color:' + teamColor + ';">' + reason + ' — ' + teamLabel + '</p>' +
          '</div>';
        el.centerBanner.classList.remove('hidden');
      }
    } else if (isRugby && state.handoverBannerTimer > 0) {
      const hTeam = state.handoverTeam !== undefined ? state.handoverTeam : state.possessionTeam;
      const tm = getTeamMeta('rugby');
      nextKey = 'handover-' + hTeam;
      if (nextKey !== bannerKey) {
        bannerKey = nextKey;
        const teamColor = hTeam === 0 ? tm.t0Color : tm.t1Color;
        const teamLabel = (hTeam === 0 ? tm.t0Name : tm.t1Full) + ' BALL';
        el.centerBanner.innerHTML =
          '<div class="goal-banner" style="border-color:' + teamColor + ';padding:16px 40px;">' +
          '<h1 style="font-size:44px;">HANDOVER!</h1>' +
          '<p style="color:' + teamColor + ';">6TH TACKLE TURNOVER — ' + teamLabel + '</p>' +
          '</div>';
        el.centerBanner.classList.remove('hidden');
      }
    } else if (state.phase === 'goal' || state.phase === 'try_celebration') {
      nextKey = state.phase + '-' + state.scores[0] + '-' + state.scores[1];
      if (nextKey !== bannerKey) {
        bannerKey = nextKey;
        const tm = getTeamMeta(state.sport);
        const teamColor = state.lastGoalTeam === 0 ? tm.t0Color : tm.t1Color;
        const teamLabel = state.lastGoalTeam === 0 ? tm.t0Name : tm.t1Full;
        const headline = isRugby
          ? (state.phase === 'try_celebration' ? 'TRY! +4' : 'FIELD GOAL! +1')
          : 'GOAL!';
        el.centerBanner.innerHTML =
          '<div class="goal-banner" style="border-color:' + teamColor + ';">' +
          '<h1>' + headline + '</h1>' +
          '<p style="color:' + teamColor + ';">' + teamLabel + ' — ' + state.lastScorerName + '</p>' +
          '</div>';
        el.centerBanner.classList.remove('hidden');
      }
    } else {
      if (bannerKey !== '') {
        bannerKey = '';
        el.centerBanner.classList.add('hidden');
      }
    }

    drawRadar(state);
  }

  function drawRadar(state) {
    const isRugby = state.sport === 'rugby';
    const canvas = el.radar;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const pad = 10;
    const pw = W - pad * 2;
    const ph = H - pad * 2;
    const halfX = isRugby ? 44 : 42;

    ctx.clearRect(0, 0, W, H);

    const toX = (x) => pad + ((x + halfX) / (halfX * 2)) * pw;
    const toY = (z) => pad + ((z + 26) / 52) * ph;

    if (isRugby) {
      // Shaded Rugby Try Zones: New Zealand (Black) vs Australia (Green)
      const leftTry = toX(-37);
      const rightTry = toX(37);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.fillRect(pad, pad, leftTry - pad, ph);
      ctx.fillStyle = 'rgba(34, 197, 94, 0.30)';
      ctx.fillRect(rightTry, pad, (W - pad) - rightTry, ph);

      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(pad, pad, pw, ph);

      // Try lines & 50m halfway line
      [leftTry, W / 2, rightTry].forEach((lx) => {
        ctx.beginPath(); ctx.moveTo(lx, pad); ctx.lineTo(lx, H - pad); ctx.stroke();
      });
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(pad, pad, pw, ph);
      ctx.beginPath(); ctx.moveTo(W / 2, pad); ctx.lineTo(W / 2, H - pad); ctx.stroke();
      ctx.beginPath(); ctx.arc(W / 2, H / 2, 16, 0, Math.PI * 2); ctx.stroke();
      // Football goals: Barcelona (Red) on left, Real Madrid (White) on right
      ctx.fillStyle = '#ef4444'; ctx.fillRect(pad - 4, H / 2 - 12, 4, 24);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(W - pad, H / 2 - 12, 4, 24);
    }

    // Players
    state.players.forEach((p) => {
      const rx = toX(p.x);
      const ry = toY(p.z);
      const isAct = p.id === state.activeIds[0] || p.id === state.activeIds[1];
      ctx.beginPath();
      ctx.arc(rx, ry, p.role === 'gk' ? 3.5 : 4.0, 0, Math.PI * 2);
      if (p.role === 'gk') {
        ctx.fillStyle = p.team === 0 ? '#facc15' : '#34d399';
      } else if (isRugby) {
        ctx.fillStyle = p.team === 0 ? '#0f172a' : '#22c55e';
      } else {
        ctx.fillStyle = p.team === 0 ? '#ef4444' : '#ffffff';
      }
      ctx.fill();
      if (isRugby && p.team === 0 && !isAct) {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      } else if (!isRugby && p.team === 1 && !isAct) {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (isAct) {
        ctx.strokeStyle = ((!isRugby && p.team === 1) || (isRugby && p.team === 1)) ? '#facc15' : '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    });

    // Referee dot on Football radar
    if (!isRugby && state.referee) {
      ctx.beginPath();
      ctx.arc(toX(state.referee.x), toY(state.referee.z), 3.3, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Ball
    const bx = toX(state.ball.x);
    const by = toY(state.ball.z);
    ctx.beginPath();
    if (isRugby) ctx.ellipse(bx, by, 4.4, 2.8, 0, 0, Math.PI * 2);
    else ctx.arc(bx, by, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = isRugby ? '#facc15' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function showGameOver() {
    appMode = 'gameover';
    el.centerBanner.classList.add('hidden');
    el.conversionUI.classList.add('hidden');
    el.gameoverScreen.classList.remove('hidden');

    const isRugby = matchState.sport === 'rugby';
    const tm = getTeamMeta(matchState.sport);
    const sb = matchState.scores[0];
    const sr = matchState.scores[1];
    const p1WinnerTag = (onlineRole === 'client' ? (remoteUsername || '') : (playerUsername || '')).toUpperCase();
    const p2WinnerTag = matchState.redIsBot
      ? 'BOT'
      : (onlineRole === 'client' ? (playerUsername || '') : (onlineRole === 'host' ? (remoteUsername || '') : 'P2')).toUpperCase();

    if (sb > sr) {
      el.winnerHeadline.textContent = tm.t0Name + ' WINS!';
      el.winnerHeadline.style.color = tm.t0Color;
      el.winnerSub.textContent = (p1WinnerTag ? p1WinnerTag + ' • ' : '') + (matchState.isOvertime ? (isRugby ? 'GOLDEN POINT VICTORY' : 'GOLDEN GOAL VICTORY') : 'FULL TIME');
    } else if (sr > sb) {
      el.winnerHeadline.textContent = matchState.redIsBot ? (tm.t1Full + ' BOT WINS!') : (tm.t1Full + ' WINS!');
      el.winnerHeadline.style.color = tm.t1Color;
      el.winnerSub.textContent = (p2WinnerTag ? p2WinnerTag + ' • ' : '') + (matchState.isOvertime ? (isRugby ? 'GOLDEN POINT VICTORY' : 'GOLDEN GOAL VICTORY') : 'FULL TIME');
    } else {
      el.winnerHeadline.textContent = 'DRAW!';
      el.winnerHeadline.style.color = '#facc15';
      el.winnerSub.textContent = isRugby ? 'RUGBY LEAGUE FULL TIME' : 'FOOTBALL FULL TIME';
    }

    el.ftBlue.style.color = tm.t0Color;
    el.ftRed.style.color = tm.t1Color;
    el.ftBlue.textContent = sb;
    el.ftRed.textContent = sr;

    el.stLabel1.textContent = isRugby ? 'Tries' : 'Shots';
    el.stLabel4.textContent = isRugby ? 'Goals / Conv' : 'GK Saves';

    const st = matchState.stats;
    el.stShotsB.textContent = st.shots[0];
    el.stShotsR.textContent = st.shots[1];
    const totP = st.possessionTime[0] + st.possessionTime[1];
    const pB = Math.round((st.possessionTime[0] / totP) * 100);
    el.stPossB.textContent = pB + '%';
    el.stPossR.textContent = (100 - pB) + '%';
    el.stTacklesB.textContent = st.tackles[0];
    el.stTacklesR.textContent = st.tackles[1];
    el.stSavesB.textContent = st.saves[0];
    el.stSavesR.textContent = st.saves[1];

    if (window.GameTracker) {
      window.GameTracker.setPresence({ page: 'gameover' });
      window.GameTracker.track('match_end', {
        score: sb + '-' + sr,
        winner: sb > sr ? tm.t0Name : (sr > sb ? tm.t1Full : 'DRAW')
      });
    }
  }

  // --- Main Animation Loop ---
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    timeSec += dt;

    if (matchState) {
      const engine = getActiveEngine(matchState.sport);

      if (appMode === 'menu' && matchState.isMenuDemo) {
        if (matchState.sport === 'rugby') {
          engine.step(matchState, dt, [emptyInput(), emptyInput()], () => {});
        } else {
          const blueActive = matchState.players.find((p) => p.id === matchState.activeIds[0]);
          const aiBlueCmd = blueActive ? window.GameAI.computeCommand(matchState, blueActive, dt) : emptyInput();
          engine.step(matchState, dt, [aiBlueCmd, emptyInput()], () => {});
        }
      } else if (appMode === 'playing') {
        const inputs = readLocalInputs();

        if (onlineRole === 'client') {
          netSendAccum += dt;
          if (netSendAccum >= 0.022 || inputs[1].shootReleased || inputs[1].penShootPressed || inputs[1].passPressed || inputs[1].tacklePressed || inputs[1].rainbowPressed || inputs[1].chopPressed || inputs[1].finessePressed || inputs[1].trivelaPressed || inputs[1].switchPressed) {
            netSendAccum = 0;
            window.GameNetwork.sendInput(inputs[1]);
          }
        } else {
          engine.step(matchState, dt, inputs, (name, payload) => {
            handleMatchEvent(name, payload, false);
          });

          if (onlineRole === 'host') {
            netSendAccum += dt;
            if (netSendAccum >= 0.032) {
              netSendAccum = 0;
              window.GameNetwork.sendSnapshot(matchState);
            }
          }

          if (matchState.phase === 'finished') {
            if (onlineRole === 'host') window.GameNetwork.sendSnapshot(matchState);
            showGameOver();
          }
        }

        updateHUD(matchState);
      }

      const netInfo = (onlineRole === 'host' || onlineRole === 'client') ? window.GameNetwork.getInfo() : null;
      const localTeam = netInfo ? netInfo.myTeam : 0;
      if (netInfo && matchState.slotToPlayerId && matchState.slotToPlayerId[netInfo.mySlot] !== undefined) {
        matchState.myPlayerId = matchState.slotToPlayerId[netInfo.mySlot];
      }
      const myTag = playerUsername || 'P1';
      const oppTag = remoteUsername || (onlineRole === 'client' ? 'HOST' : 'P2');
      matchState.playerLabels = [
        onlineRole === 'client' && localTeam === 1 ? oppTag : myTag,
        matchState.redIsBot ? 'BOT' : (onlineRole === 'client' && localTeam === 1 ? myTag : (onlineRole === 'host' ? oppTag : 'P2'))
      ];
      window.GameRenderer.render(matchState, dt, localTeam, timeSec);
    }

    requestAnimationFrame(loop);
  }

  window.addEventListener('DOMContentLoaded', init);
})();
