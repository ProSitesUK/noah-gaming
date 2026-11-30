// ============================================================================
// STRIKER 3D - Multi-Player Lobby Network Layer (Ploi /ws + BroadcastChannel)
// Supports 1v1 (2P), 2v2 (4P), 3v3 (6P) Waiting Lobbies + "Start with Bots"
// ============================================================================
window.GameNetwork = (function () {
  const ROOM_PREFIX = 'striker3d-room-';
  let role = 'none'; // 'none' | 'host' | 'client'
  let roomCode = '';
  let ws = null;
  let bc = null;
  let transport = 'none'; // 'ws' | 'bc'
  let connected = false;
  let started = false;
  let handlers = {};
  let pingMs = 0;
  let pingInterval = null;
  let localUsername = 'PLAYER';
  let mySlot = 0;
  let myTeam = 0;
  let lobbyState = {
    room: '',
    sport: 'football',
    format: 2,
    maxPlayers: 4,
    started: false,
    slots: [] // [{ slot, team, name }]
  };

  function setUsername(name) {
    localUsername = String(name || 'PLAYER').trim().slice(0, 16) || 'PLAYER';
  }

  function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 5; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function setHandlers(h) {
    handlers = h || {};
  }

  function emitStatus(msg, isOk) {
    if (handlers.onStatus) handlers.onStatus(msg, !!isOk);
  }

  function emitLobby() {
    if (handlers.onLobbyUpdate) handlers.onLobbyUpdate(Object.assign({}, lobbyState));
  }

  function getWebSocketUrl() {
    if (typeof WebSocket === 'undefined' || !window.location) return null;
    if (window.location.protocol !== 'https:' && window.location.protocol !== 'http:') return null;
    const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    return proto + window.location.host + '/ws';
  }

  function disconnect() {
    connected = false;
    started = false;
    transport = 'none';
    role = 'none';
    mySlot = 0;
    myTeam = 0;
    lobbyState = { room: '', sport: 'football', format: 2, maxPlayers: 4, started: false, slots: [] };
    if (pingInterval) {
      clearInterval(pingInterval);
      pingInterval = null;
    }
    if (ws) {
      try { ws.onclose = null; ws.onerror = null; ws.close(); } catch (e) {}
      ws = null;
    }
    if (bc) {
      try { bc.close(); } catch (e) {}
      bc = null;
    }
  }

  function sendRaw(obj) {
    if (transport === 'ws' && ws && ws.readyState === 1) {
      try { ws.send(JSON.stringify(obj)); } catch (e) {}
    } else if (transport === 'bc' && bc) {
      try { bc.postMessage({ senderSlot: mySlot, senderRole: role, payload: obj }); } catch (e) {}
    }
  }

  function startPingLoop() {
    if (pingInterval) clearInterval(pingInterval);
    pingInterval = setInterval(() => {
      if (connected || (transport === 'ws' && ws && ws.readyState === 1)) {
        sendRaw({ t: 'ping', ts: performance.now() });
      }
    }, 1500);
  }

  function handleMessage(data) {
    if (!data || typeof data !== 'object') return;

    if (data.t === 'ping') {
      sendRaw({ t: 'pong', ts: data.ts });
      return;
    }
    if (data.t === 'pong') {
      pingMs = Math.max(1, Math.round((performance.now() - data.ts) * 0.5));
      if (handlers.onPing) handlers.onPing(pingMs);
      return;
    }
    if (data.t === 'ws_error') {
      emitStatus(data.msg || 'Server error.', false);
      return;
    }
    if (data.t === 'ws_hosted') {
      connected = true;
      mySlot = 0;
      myTeam = 0;
      lobbyState = {
        room: data.room,
        sport: data.sport,
        format: data.format,
        maxPlayers: data.maxPlayers,
        started: false,
        slots: [{ slot: 0, team: 0, name: localUsername }]
      };
      startPingLoop();
      emitStatus('Lobby READY (' + data.room + ') — Waiting for players (1/' + data.maxPlayers + ')', true);
      emitLobby();
      return;
    }
    if (data.t === 'ws_joined') {
      connected = true;
      mySlot = data.slot;
      myTeam = data.team;
      lobbyState = {
        room: data.room,
        sport: data.sport,
        format: data.format,
        maxPlayers: data.maxPlayers,
        started: !!data.started,
        slots: data.slots || []
      };
      startPingLoop();
      emitStatus('Joined room ' + data.room + ' — Waiting for lobby (' + lobbyState.slots.length + '/' + lobbyState.maxPlayers + ')', true);
      emitLobby();
      return;
    }
    if (data.t === 'ws_lobby') {
      lobbyState = {
        room: data.room || roomCode,
        sport: data.sport || lobbyState.sport,
        format: data.format || lobbyState.format,
        maxPlayers: data.maxPlayers || lobbyState.maxPlayers,
        started: !!data.started,
        slots: data.slots || []
      };
      if (!lobbyState.started) {
        emitStatus('Room ' + lobbyState.room + ' — Players in lobby: ' + lobbyState.slots.length + ' / ' + lobbyState.maxPlayers, true);
      }
      emitLobby();
      return;
    }
    if (data.t === 'ws_start') {
      started = true;
      lobbyState = {
        room: data.room || roomCode,
        sport: data.sport || lobbyState.sport,
        format: data.format || lobbyState.format,
        maxPlayers: data.maxPlayers || lobbyState.maxPlayers,
        started: true,
        slots: data.slots || lobbyState.slots
      };
      emitStatus('Match starting! (' + lobbyState.slots.length + ' humans' + (lobbyState.slots.length < lobbyState.maxPlayers ? ' + Bots' : '') + ')', true);
      emitLobby();
      if (handlers.onMatchStart) handlers.onMatchStart(Object.assign({}, lobbyState));
      return;
    }
    if (data.t === 'slot_left') {
      lobbyState.slots = data.slots || lobbyState.slots;
      emitLobby();
      if (handlers.onSlotLeft) handlers.onSlotLeft(data.slot, data.name, lobbyState.slots);
      return;
    }
    if (data.t === 'slot_joined') {
      lobbyState.slots = data.slots || lobbyState.slots;
      emitLobby();
      if (handlers.onSlotJoined) handlers.onSlotJoined(data.slot, data.team, data.name, lobbyState.slots);
      return;
    }
    if (data.t === 'bye') {
      connected = false;
      started = false;
      emitStatus(data.reason || 'Disconnected from room.', false);
      if (handlers.onRoomClosed) handlers.onRoomClosed(data.reason || 'Host closed the room.');
      return;
    }
    if (data.t === 'input' && handlers.onRemoteInput) {
      handlers.onRemoteInput(data.slot !== undefined ? data.slot : 1, data.d);
      return;
    }
    if (data.t === 'snap' && handlers.onStateSnapshot) {
      handlers.onStateSnapshot(data.d);
      return;
    }
    if (data.t === 'event' && handlers.onRemoteEvent) {
      handlers.onRemoteEvent(data.name, data.payload);
      return;
    }
  }

  function hostRoom(opts) {
    disconnect();
    const cfg = opts || {};
    role = 'host';
    mySlot = 0;
    myTeam = 0;
    roomCode = (cfg.code || generateRoomCode()).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const sport = cfg.sport === 'rugby' ? 'rugby' : 'football';
    const format = Math.max(1, Math.min(7, parseInt(cfg.format || 2, 10) || 2));
    const maxPlayers = Math.max(2, Math.min(6, parseInt(cfg.maxPlayers || (format * 2), 10) || 2));

    lobbyState = {
      room: roomCode,
      sport,
      format,
      maxPlayers,
      started: false,
      slots: [{ slot: 0, team: 0, name: localUsername }]
    };
    emitStatus('Creating room ' + roomCode + '...', false);
    emitLobby();

    // Local same-browser BroadcastChannel fallback (for testing on localhost without /ws)
    setupLocalBroadcastHost();

    // Primary: Ploi /ws WebSocket server!
    const wsUrl = getWebSocketUrl();
    if (wsUrl) {
      let wsOpened = false;
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => {
          wsOpened = true;
          transport = 'ws';
          ws.send(JSON.stringify({
            t: 'ws_host',
            room: roomCode,
            sport,
            format,
            maxPlayers,
            name: localUsername
          }));
        };
        ws.onmessage = (ev) => {
          let data;
          try { data = JSON.parse(ev.data); } catch (e) { return; }
          handleMessage(data);
        };
        ws.onerror = () => {
          if (!wsOpened && role === 'host') {
            try { ws.close(); } catch (e) {}
            ws = null;
            transport = 'bc';
            connected = true;
            emitStatus('Local 2-Tab Lobby READY (' + roomCode + ') — ' + lobbyState.slots.length + '/' + maxPlayers + ' players', true);
            emitLobby();
          }
        };
        ws.onclose = () => {
          if (wsOpened && connected && transport === 'ws') {
            connected = false;
            started = false;
            emitStatus('Disconnected from game server.', false);
            if (handlers.onRoomClosed) handlers.onRoomClosed('Disconnected from game server.');
          }
        };
      } catch (e) {
        transport = 'bc';
        connected = true;
      }
    } else {
      transport = 'bc';
      connected = true;
    }

    return roomCode;
  }

  function setupLocalBroadcastHost() {
    if (typeof BroadcastChannel === 'undefined') return;
    bc = new BroadcastChannel(ROOM_PREFIX + roomCode);
    bc.onmessage = (ev) => {
      if (!ev.data || ev.data.senderRole === 'host') return;
      const p = ev.data.payload;
      if (!p) return;
      if (p.t === 'bc_join') {
        transport = 'bc';
        connected = true;
        // Assign next open slot
        let freeSlot = -1;
        for (let s = 1; s < lobbyState.maxPlayers; s++) {
          if (!lobbyState.slots.some((sl) => sl.slot === s)) {
            freeSlot = s;
            break;
          }
        }
        if (freeSlot === -1) {
          bc.postMessage({ senderRole: 'host', targetTag: p.tag, payload: { t: 'ws_error', msg: 'Room is full!' } });
          return;
        }
        const entry = { slot: freeSlot, team: freeSlot % 2, name: String(p.name || 'PLAYER').slice(0, 16) };
        lobbyState.slots.push(entry);
        lobbyState.slots.sort((a, b) => a.slot - b.slot);
        bc.postMessage({
          senderRole: 'host',
          targetTag: p.tag,
          payload: {
            t: 'ws_joined',
            room: roomCode,
            slot: entry.slot,
            team: entry.team,
            sport: lobbyState.sport,
            format: lobbyState.format,
            maxPlayers: lobbyState.maxPlayers,
            started: lobbyState.started,
            slots: lobbyState.slots
          }
        });
        bc.postMessage({ senderRole: 'host', payload: { t: 'ws_lobby', ...lobbyState } });
        emitLobby();
        if (lobbyState.started) {
          bc.postMessage({ senderRole: 'host', targetTag: p.tag, payload: { t: 'ws_start', ...lobbyState, withBots: true } });
          if (handlers.onSlotJoined) handlers.onSlotJoined(entry.slot, entry.team, entry.name, lobbyState.slots);
        } else if (lobbyState.slots.length >= lobbyState.maxPlayers) {
          startWithBots();
        }
        return;
      }
      handleMessage(p);
    };
  }

  function joinRoom(code) {
    disconnect();
    role = 'client';
    roomCode = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!roomCode) {
      emitStatus('Please enter a valid Room Code.', false);
      return;
    }
    emitStatus('Connecting to room ' + roomCode + '...', false);

    const myTag = 'c-' + Math.random().toString(36).slice(2, 8);
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(ROOM_PREFIX + roomCode);
      bc.onmessage = (ev) => {
        if (!ev.data || ev.data.senderRole !== 'host') return;
        if (ev.data.targetTag && ev.data.targetTag !== myTag) return;
        if (transport === 'none') transport = 'bc';
        handleMessage(ev.data.payload);
      };
    }

    const wsUrl = getWebSocketUrl();
    if (wsUrl) {
      let wsOpened = false;
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => {
          wsOpened = true;
          transport = 'ws';
          ws.send(JSON.stringify({ t: 'ws_join', room: roomCode, name: localUsername }));
        };
        ws.onmessage = (ev) => {
          let data;
          try { data = JSON.parse(ev.data); } catch (e) { return; }
          handleMessage(data);
        };
        ws.onerror = () => {
          if (!wsOpened && role === 'client') {
            try { ws.close(); } catch (e) {}
            ws = null;
            if (bc) {
              transport = 'bc';
              bc.postMessage({ senderRole: 'client', payload: { t: 'bc_join', tag: myTag, name: localUsername } });
            } else {
              emitStatus('Could not reach multiplayer server on /ws.', false);
            }
          }
        };
        ws.onclose = () => {
          if (wsOpened && connected && transport === 'ws') {
            connected = false;
            started = false;
            emitStatus('Disconnected from game server.', false);
            if (handlers.onRoomClosed) handlers.onRoomClosed('Disconnected from game server.');
          }
        };
      } catch (e) {
        if (bc) {
          transport = 'bc';
          bc.postMessage({ senderRole: 'client', payload: { t: 'bc_join', tag: myTag, name: localUsername } });
        }
      }
    } else if (bc) {
      transport = 'bc';
      bc.postMessage({ senderRole: 'client', payload: { t: 'bc_join', tag: myTag, name: localUsername } });
    }
  }

  function startWithBots() {
    if (role !== 'host') return;
    if (transport === 'ws' && ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ t: 'ws_start_bots' }));
    } else {
      lobbyState.started = true;
      started = true;
      if (bc) bc.postMessage({ senderRole: 'host', payload: { t: 'ws_start', ...lobbyState, withBots: true } });
      emitLobby();
      if (handlers.onMatchStart) handlers.onMatchStart(Object.assign({}, lobbyState));
    }
  }

  function sendInput(inp) {
    if (!started || role !== 'client') return;
    sendRaw({ t: 'input', slot: mySlot, d: inp });
  }

  function sendSnapshot(state) {
    if (!started || role !== 'host') return;
    const snap = {
      sp: state.sport || 'football',
      ph: state.phase,
      cd: +state.countdown.toFixed(2),
      gt: +state.goalTimer.toFixed(2),
      tr: +state.timeRemaining.toFixed(2),
      ot: state.isOvertime ? 1 : 0,
      sc: state.scores,
      lg: state.lastGoalTeam,
      ls: state.lastScorerName,
      lt: state.lastTouchTeam,
      lst: state.lastScoreType || '',
      tc: state.tackleCount || 0,
      pt: state.possessionTeam || 0,
      hb: +(state.handoverBannerTimer || 0).toFixed(2),
      ht: state.handoverTeam || 0,
      scT: state.scrumTeam || 0,
      scX: +(state.scrumX || 0).toFixed(1),
      scZ: +(state.scrumZ || 0).toFixed(1),
      scR: state.scrumReason || '',
      rf: state.referee ? [
        +state.referee.x.toFixed(2), +state.referee.z.toFixed(2),
        +(state.referee.vx || 0).toFixed(2), +(state.referee.vz || 0).toFixed(2),
        +state.referee.facing.toFixed(2), +(state.referee.cardTimer || 0).toFixed(2)
      ] : null,
      fk: state.freeKick && state.freeKick.active ? {
        a: 1, tm: state.freeKick.team, rt: +(state.freeKick.readyTimer || 0).toFixed(2)
      } : null,
      pn: state.penalty && (state.penalty.active || state.phase === 'penalty') ? {
        a: state.penalty.active ? 1 : 0,
        tm: state.penalty.team,
        k: state.penalty.kicked ? 1 : 0,
        rt: +(state.penalty.readyTimer || 0).toFixed(2),
        sx: +(state.penalty.spotX || 0).toFixed(2),
        gx: +(state.penalty.goalX || 0).toFixed(2),
        az: +(state.penalty.aimZ || 0).toFixed(2),
        ay: +(state.penalty.aimY || 1.65).toFixed(2),
        res: state.penalty.result || ''
      } : null,
      cel: state.celebration && state.celebration.active ? {
        a: 1,
        sid: state.celebration.scorerId,
        tm: state.celebration.team,
        fx: +(state.celebration.flagX || 0).toFixed(2),
        fz: +(state.celebration.flagZ || 0).toFixed(2),
        st: state.celebration.style || 0,
        ar: state.celebration.arrived ? 1 : 0,
        t: +(state.celebration.timer || 0).toFixed(2),
        at: +(state.celebration.arriveTime || 0).toFixed(2)
      } : null,
      cv: state.conversion ? {
        a: state.conversion.active ? 1 : 0,
        tm: state.conversion.team,
        k: state.conversion.kicked ? 1 : 0,
        c: +(state.conversion.cursor || 0).toFixed(2),
        sh: +(state.conversion.sweetHalf || 0.28).toFixed(3),
        kx: +(state.conversion.kickX || 0).toFixed(2),
        kz: +(state.conversion.kickZ || 0).toFixed(2),
        al: state.conversion.angleLabel || '',
        r: state.conversion.result || ''
      } : null,
      ac: state.activeIds,
      slm: state.slotToPlayerId || null,
      pln: state.playerNameById || null,
      rb: state.redIsBot ? 1 : 0,
      st: state.stats,
      b: [
        +state.ball.x.toFixed(2), +state.ball.y.toFixed(2), +state.ball.z.toFixed(2),
        +state.ball.vx.toFixed(2), +state.ball.vy.toFixed(2), +state.ball.vz.toFixed(2),
        state.ball.ownerId,
        +(state.ball.rainbowTrail || 0).toFixed(2),
        +(state.ball.curveTrail || 0).toFixed(2),
        state.ball.curveType || ''
      ],
      p: state.players.map((pl) => [
        pl.id, pl.team, pl.role, pl.number,
        +pl.x.toFixed(2), +pl.z.toFixed(2),
        +pl.vx.toFixed(2), +pl.vz.toFixed(2),
        +pl.facing.toFixed(2),
        +pl.charge.toFixed(2),
        +pl.stamina.toFixed(2),
        +pl.kickAnim.toFixed(2),
        +pl.tackleTimer.toFixed(2),
        +pl.diveTimer.toFixed(2),
        pl.diveDir,
        +(pl.fendTimer || 0).toFixed(2),
        +(pl.floorTimer || 0).toFixed(2),
        pl.inScrum ? 1 : 0,
        +(pl.rainbowTimer || 0).toFixed(2),
        +(pl.chopTimer || 0).toFixed(2),
        pl.chopDir || 1
      ])
    };
    sendRaw({ t: 'snap', d: snap });
  }

  function sendEvent(name, payload) {
    if (!started || role !== 'host') return;
    sendRaw({ t: 'event', name, payload });
  }

  function applySnapshot(state, snap) {
    if (!snap || !state) return;
    state.sport = snap.sp || 'football';
    state.phase = snap.ph;
    state.countdown = snap.cd;
    state.goalTimer = snap.gt;
    state.timeRemaining = snap.tr;
    state.isOvertime = !!snap.ot;
    state.scores = snap.sc;
    state.lastGoalTeam = snap.lg;
    state.lastScorerName = snap.ls;
    state.lastTouchTeam = snap.lt;
    if (snap.lst !== undefined) state.lastScoreType = snap.lst;
    if (snap.tc !== undefined) state.tackleCount = snap.tc;
    if (snap.pt !== undefined) state.possessionTeam = snap.pt;
    if (snap.hb !== undefined) state.handoverBannerTimer = snap.hb;
    if (snap.ht !== undefined) state.handoverTeam = snap.ht;
    if (snap.scT !== undefined) state.scrumTeam = snap.scT;
    if (snap.scX !== undefined) state.scrumX = snap.scX;
    if (snap.scZ !== undefined) state.scrumZ = snap.scZ;
    if (snap.scR !== undefined) state.scrumReason = snap.scR;
    if (snap.rf) {
      state.referee = {
        x: snap.rf[0], z: snap.rf[1], vx: snap.rf[2], vz: snap.rf[3],
        facing: snap.rf[4], cardTimer: snap.rf[5]
      };
    }
    if (snap.fk) {
      state.freeKick = { active: !!snap.fk.a, team: snap.fk.tm, readyTimer: snap.fk.rt };
    } else if (state.freeKick) {
      state.freeKick.active = false;
    }
    if (snap.pn) {
      state.penalty = {
        active: !!snap.pn.a,
        team: snap.pn.tm,
        kicked: !!snap.pn.k,
        readyTimer: snap.pn.rt,
        spotX: snap.pn.sx,
        goalX: snap.pn.gx,
        aimZ: snap.pn.az,
        aimY: snap.pn.ay,
        result: snap.pn.res || ''
      };
    } else if (state.penalty) {
      state.penalty.active = false;
    }
    if (snap.cel) {
      state.celebration = {
        active: !!snap.cel.a,
        scorerId: snap.cel.sid,
        team: snap.cel.tm,
        flagX: snap.cel.fx,
        flagZ: snap.cel.fz,
        style: snap.cel.st,
        arrived: !!snap.cel.ar,
        timer: snap.cel.t,
        arriveTime: snap.cel.at
      };
    } else if (state.celebration) {
      state.celebration.active = false;
    }
    if (snap.cv) {
      state.conversion = {
        active: !!snap.cv.a,
        team: snap.cv.tm,
        kicked: !!snap.cv.k,
        cursor: snap.cv.c,
        sweetHalf: snap.cv.sh,
        kickX: snap.cv.kx,
        kickZ: snap.cv.kz,
        angleLabel: snap.cv.al,
        result: snap.cv.r
      };
    }
    state.activeIds = snap.ac;
    if (snap.slm) state.slotToPlayerId = snap.slm;
    if (snap.pln) state.playerNameById = snap.pln;
    state.redIsBot = !!snap.rb;
    if (snap.st) state.stats = snap.st;

    const b = snap.b;
    state.ball.x = b[0]; state.ball.y = b[1]; state.ball.z = b[2];
    state.ball.vx = b[3]; state.ball.vy = b[4]; state.ball.vz = b[5];
    state.ball.ownerId = b[6];
    state.ball.rainbowTrail = b[7] || 0;
    state.ball.curveTrail = b[8] || 0;
    state.ball.curveType = b[9] || '';

    const needsRebuild = state.players.length !== snap.p.length ||
      (snap.p.length > 0 && state.players[0] && state.players[0].id !== snap.p[0][0]);

    if (needsRebuild) {
      const isF = state.sport !== 'rugby';
      state.players = snap.p.map((arr) => ({
        id: arr[0], team: arr[1], role: arr[2], number: arr[3],
        name: (isF ? (arr[1] === 0 ? 'BARÇA #' : 'MADRID #') : (arr[1] === 0 ? 'NZ #' : 'AUS #')) + arr[3],
        x: arr[4], z: arr[5], vx: arr[6], vz: arr[7], facing: arr[8],
        charge: arr[9], stamina: arr[10], kickAnim: arr[11],
        tackleTimer: arr[12], diveTimer: arr[13], diveDir: arr[14],
        fendTimer: arr[15] || 0,
        floorTimer: arr[16] || 0,
        inScrum: !!arr[17],
        rainbowTimer: arr[18] || 0,
        chopTimer: arr[19] || 0,
        chopDir: arr[20] || 1,
        stunTimer: 0, kickCooldown: 0, tackleCooldown: 0
      }));
    } else {
      for (let i = 0; i < snap.p.length; i++) {
        const arr = snap.p[i];
        const pl = state.players[i];
        pl.x += (arr[4] - pl.x) * 0.55;
        pl.z += (arr[5] - pl.z) * 0.55;
        pl.vx = arr[6];
        pl.vz = arr[7];
        pl.facing = arr[8];
        pl.charge = arr[9];
        pl.stamina = arr[10];
        pl.kickAnim = arr[11];
        pl.tackleTimer = arr[12];
        pl.diveTimer = arr[13];
        pl.diveDir = arr[14];
        pl.fendTimer = arr[15] || 0;
        pl.floorTimer = arr[16] || 0;
        pl.inScrum = !!arr[17];
        pl.rainbowTimer = arr[18] || 0;
        pl.chopTimer = arr[19] || 0;
        pl.chopDir = arr[20] || 1;
      }
    }
  }

  function getInfo() {
    return {
      role,
      roomCode,
      connected,
      started,
      transport,
      pingMs,
      localUsername,
      mySlot,
      myTeam,
      lobby: Object.assign({}, lobbyState)
    };
  }

  return {
    setHandlers,
    setUsername,
    hostRoom,
    joinRoom,
    startWithBots,
    disconnect,
    sendInput,
    sendSnapshot,
    sendEvent,
    applySnapshot,
    getInfo
  };
})();
