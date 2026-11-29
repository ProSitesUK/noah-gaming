// ============================================================================
// STRIKER 3D - Ploi WebSocket Server (/ws) + PeerJS WebRTC + BroadcastChannel
// ============================================================================
window.GameNetwork = (function () {
  const ROOM_PREFIX = 'striker3d-room-';
  let role = 'none'; // 'none' | 'host' | 'client'
  let roomCode = '';
  let ws = null;
  let peer = null;
  let conn = null;
  let bc = null;
  let transport = 'none'; // 'ws' | 'peerjs' | 'bc'
  let connected = false;
  let handlers = {};
  let pingMs = 0;
  let pingInterval = null;
  let connectTimeout = null;
  let localUsername = 'PLAYER';
  let remoteUsername = '';

  // Reliable public STUN + TURN ICE servers so connections work across home/mobile/strict NAT routers!
  const PEER_OPTIONS = {
    debug: 1,
    secure: true,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        {
          urls: 'turn:openrelay.metered.ca:80',
          username: 'openrelayproject',
          credential: 'openrelayproject'
        },
        {
          urls: 'turn:openrelay.metered.ca:443',
          username: 'openrelayproject',
          credential: 'openrelayproject'
        },
        {
          urls: 'turn:openrelay.metered.ca:443?transport=tcp',
          username: 'openrelayproject',
          credential: 'openrelayproject'
        }
      ]
    }
  };

  function clearConnectTimeout() {
    if (connectTimeout) {
      clearTimeout(connectTimeout);
      connectTimeout = null;
    }
  }

  function setUsername(name) {
    localUsername = String(name || 'PLAYER').trim().slice(0, 16) || 'PLAYER';
    if (connected) sendRaw({ t: 'profile', name: localUsername });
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

  function emitStatus(msg, isConnected) {
    if (handlers.onStatus) handlers.onStatus(msg, !!isConnected);
  }

  function getWebSocketUrl() {
    if (typeof WebSocket === 'undefined' || !window.location) return null;
    if (window.location.protocol !== 'https:' && window.location.protocol !== 'http:') return null;
    const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    return proto + window.location.host + '/ws';
  }

  function disconnect() {
    connected = false;
    transport = 'none';
    role = 'none';
    clearConnectTimeout();
    if (pingInterval) {
      clearInterval(pingInterval);
      pingInterval = null;
    }
    if (ws) {
      try { ws.onclose = null; ws.onerror = null; ws.close(); } catch (e) {}
      ws = null;
    }
    if (conn) {
      try { conn.close(); } catch (e) {}
      conn = null;
    }
    if (peer) {
      try { peer.destroy(); } catch (e) {}
      peer = null;
    }
    if (bc) {
      try { bc.close(); } catch (e) {}
      bc = null;
    }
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
    if (data.t === 'profile' && data.name) {
      remoteUsername = String(data.name).trim().slice(0, 16);
      if (handlers.onRemoteProfile) handlers.onRemoteProfile(remoteUsername);
      return;
    }
    if (data.t === 'hello' && role === 'host') {
      if (data.name) {
        remoteUsername = String(data.name).trim().slice(0, 16);
        if (handlers.onRemoteProfile) handlers.onRemoteProfile(remoteUsername);
      }
      if (!connected) {
        connected = true;
        sendRaw({ t: 'welcome', config: data.config || null, name: localUsername });
        emitStatus((remoteUsername || 'Player 2') + ' connected! Starting match...', true);
        if (handlers.onPeerConnected) handlers.onPeerConnected();
      }
      return;
    }
    if (data.t === 'welcome' && role === 'client') {
      if (data.name) {
        remoteUsername = String(data.name).trim().slice(0, 16);
        if (handlers.onRemoteProfile) handlers.onRemoteProfile(remoteUsername);
      }
      if (!connected) {
        connected = true;
        emitStatus('Connected to ' + (remoteUsername || 'Host') + '! Entering stadium...', true);
        if (handlers.onPeerConnected) handlers.onPeerConnected();
      }
      return;
    }
    if (data.t === 'bye') {
      connected = false;
      emitStatus('Opponent disconnected.', false);
      if (handlers.onPeerDisconnected) handlers.onPeerDisconnected();
      return;
    }
    if (data.t === 'input' && handlers.onRemoteInput) {
      handlers.onRemoteInput(data.d);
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

  function sendRaw(obj) {
    if (transport === 'ws' && ws && ws.readyState === 1) {
      try { ws.send(JSON.stringify(obj)); } catch (e) {}
    } else if (transport === 'peerjs' && conn && conn.open) {
      try { conn.send(obj); } catch (e) {}
    } else if (transport === 'bc' && bc) {
      try { bc.postMessage({ sender: role, payload: obj }); } catch (e) {}
    }
  }

  function startPingLoop() {
    if (pingInterval) clearInterval(pingInterval);
    pingInterval = setInterval(() => {
      if (connected) sendRaw({ t: 'ping', ts: performance.now() });
    }, 1500);
  }

  function hostRoom(customCode) {
    disconnect();
    role = 'host';
    roomCode = (customCode || generateRoomCode()).toUpperCase().replace(/[^A-Z0-9]/g, '');
    emitStatus('Creating room ' + roomCode + '...', false);

    // 1. Always open BroadcastChannel for instant same-browser 2-tab play!
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(ROOM_PREFIX + roomCode);
      bc.onmessage = (ev) => {
        if (!ev.data || ev.data.sender === role) return;
        if (!connected && ev.data.payload && ev.data.payload.t === 'hello') {
          transport = 'bc';
          clearConnectTimeout();
          startPingLoop();
        }
        handleMessage(ev.data.payload);
      };
    }

    // 2. Try Ploi / Server WebSocket Relay (/ws) FIRST — 100% firewall/NAT-proof!
    const wsUrl = getWebSocketUrl();
    if (wsUrl) {
      let wsOpened = false;
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => {
          wsOpened = true;
          transport = 'ws';
          ws.send(JSON.stringify({ t: 'ws_host', room: roomCode, name: localUsername }));
        };
        ws.onmessage = (ev) => {
          let data;
          try { data = JSON.parse(ev.data); } catch (e) { return; }
          if (data.t === 'ws_hosted') {
            transport = 'ws';
            emitStatus('Online Room READY (Server)! Share code ' + roomCode + ' with Player 2.', false);
            return;
          }
          if (data.t === 'ws_error') {
            emitStatus(data.msg || 'Server error creating room.', false);
            return;
          }
          if (data.t === 'hello') {
            transport = 'ws';
            clearConnectTimeout();
            startPingLoop();
          }
          handleMessage(data);
        };
        ws.onerror = () => {
          if (!wsOpened && role === 'host') {
            try { ws.close(); } catch (e) {}
            ws = null;
            startPeerHostFallback();
          }
        };
        ws.onclose = () => {
          if (wsOpened && connected && transport === 'ws') {
            connected = false;
            emitStatus('Disconnected from game server.', false);
            if (handlers.onPeerDisconnected) handlers.onPeerDisconnected();
          }
        };
      } catch (e) {
        startPeerHostFallback();
      }
    } else {
      startPeerHostFallback();
    }

    return roomCode;
  }

  function startPeerHostFallback() {
    if (role !== 'host') return;
    // Fallback: PeerJS WebRTC for static hosts without /ws backend
    if (typeof window.Peer !== 'undefined') {
      try {
        peer = new window.Peer(ROOM_PREFIX + roomCode, PEER_OPTIONS);
        peer.on('open', () => {
          emitStatus('Online Room READY (P2P)! Share code ' + roomCode + ' with Player 2.', false);
        });
        peer.on('connection', (c) => {
          if (connected) { c.close(); return; }
          conn = c;
          transport = 'peerjs';
          let opened = false;
          const onOpen = () => {
            if (opened) return;
            opened = true;
            connected = true;
            clearConnectTimeout();
            startPingLoop();
            sendRaw({ t: 'welcome', name: localUsername });
            sendRaw({ t: 'profile', name: localUsername });
            emitStatus((remoteUsername || 'Player 2') + ' joined online!', true);
            if (handlers.onPeerConnected) handlers.onPeerConnected();
          };
          conn.on('data', handleMessage);
          conn.on('open', onOpen);
          if (conn.open) onOpen();
          conn.on('close', () => {
            connected = false;
            emitStatus('Player 2 disconnected.', false);
            if (handlers.onPeerDisconnected) handlers.onPeerDisconnected();
          });
          conn.on('error', (err) => {
            if (!connected) emitStatus('Connection error: ' + (err && err.type ? err.type : 'failed'), false);
          });
        });
        peer.on('error', (err) => {
          const kind = err && err.type ? err.type : 'network';
          if (kind === 'unavailable-id') {
            emitStatus('Room code already in use — click Host again for a fresh code!', false);
          } else {
            emitStatus('Online signaling error (' + kind + '). Local 2-Tab still works (' + roomCode + ').', false);
          }
        });
      } catch (e) {
        emitStatus('Online PeerJS init failed — Local 2-Tab ready (' + roomCode + ').', false);
      }
    } else {
      emitStatus('Local 2-Tab ready (' + roomCode + ').', false);
    }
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

    // 1. Try BroadcastChannel immediately (same browser tab)
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(ROOM_PREFIX + roomCode);
      bc.onmessage = (ev) => {
        if (!ev.data || ev.data.sender === role) return;
        if (!connected) {
          transport = 'bc';
          clearConnectTimeout();
          startPingLoop();
        }
        handleMessage(ev.data.payload);
      };
      bc.postMessage({ sender: role, payload: { t: 'hello', name: localUsername } });
    }

    // 2. Try Ploi / Server WebSocket Relay (/ws) FIRST — instant & firewall-proof!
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
          if (data.t === 'ws_error') {
            clearConnectTimeout();
            emitStatus(data.msg || 'Could not join room ' + roomCode, false);
            return;
          }
          if (data.t === 'welcome') {
            transport = 'ws';
            clearConnectTimeout();
            startPingLoop();
          }
          handleMessage(data);
        };
        ws.onerror = () => {
          if (!wsOpened && !connected && role === 'client') {
            try { ws.close(); } catch (e) {}
            ws = null;
            startPeerJoinFallback();
          }
        };
        ws.onclose = () => {
          if (wsOpened && connected && transport === 'ws') {
            connected = false;
            emitStatus('Disconnected from game server.', false);
            if (handlers.onPeerDisconnected) handlers.onPeerDisconnected();
          }
        };
      } catch (e) {
        startPeerJoinFallback();
      }
    } else {
      startPeerJoinFallback();
    }
  }

  function startPeerJoinFallback() {
    if (role !== 'client' || connected) return;
    if (typeof window.Peer === 'undefined') {
      emitStatus('No WebSocket server found on /ws and PeerJS unavailable.', false);
      return;
    }

    try {
      peer = new window.Peer(undefined, PEER_OPTIONS);

      connectTimeout = setTimeout(() => {
        if (!connected) {
          emitStatus('Timed out reaching ' + roomCode + '. Make sure Host clicked Host first & stays on the page, then retry.', false);
        }
      }, 15000);

      peer.on('open', () => {
        if (connected) return;
        emitStatus('Dialing Host room ' + roomCode + ' (P2P fallback)...', false);
        conn = peer.connect(ROOM_PREFIX + roomCode, { reliable: true, serialization: 'json' });
        let opened = false;
        const onOpen = () => {
          if (opened || connected) return;
          opened = true;
          transport = 'peerjs';
          connected = true;
          clearConnectTimeout();
          startPingLoop();
          sendRaw({ t: 'hello', name: localUsername });
          sendRaw({ t: 'profile', name: localUsername });
          emitStatus('Connected online to Host!', true);
          if (handlers.onPeerConnected) handlers.onPeerConnected();
        };
        conn.on('data', handleMessage);
        conn.on('open', onOpen);
        if (conn.open) onOpen();
        conn.on('close', () => {
          connected = false;
          emitStatus('Disconnected from Host.', false);
          if (handlers.onPeerDisconnected) handlers.onPeerDisconnected();
        });
        conn.on('error', (err) => {
          if (!connected) {
            clearConnectTimeout();
            emitStatus('Could not connect to room ' + roomCode + ' (' + (err && err.type ? err.type : 'failed') + ').', false);
          }
        });
      });

      peer.on('error', (err) => {
        if (!connected) {
          const kind = err && err.type ? err.type : 'network';
          if (kind === 'peer-unavailable') {
            clearConnectTimeout();
            emitStatus('Room ' + roomCode + ' not found! Check the code & make sure Host clicked Host first.', false);
          } else {
            emitStatus('Connection error (' + kind + ') for room ' + roomCode + '. Try again.', false);
          }
        }
      });
    } catch (e) {
      clearConnectTimeout();
      emitStatus('Could not start online connection: ' + e.message, false);
    }
  }

  function sendInput(inp) {
    if (!connected) return;
    sendRaw({ t: 'input', d: inp });
  }

  function sendSnapshot(state) {
    if (!connected || role !== 'host') return;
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
    if (!connected || role !== 'host') return;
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
    state.redIsBot = !!snap.rb;
    if (snap.st) state.stats = snap.st;

    const b = snap.b;
    state.ball.x = b[0]; state.ball.y = b[1]; state.ball.z = b[2];
    state.ball.vx = b[3]; state.ball.vy = b[4]; state.ball.vz = b[5];
    state.ball.ownerId = b[6];
    state.ball.rainbowTrail = b[7] || 0;
    state.ball.curveTrail = b[8] || 0;
    state.ball.curveType = b[9] || '';

    // Sync player list if format or sport changed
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
    return { role, roomCode, connected, transport, pingMs, localUsername, remoteUsername };
  }

  return {
    setHandlers,
    setUsername,
    hostRoom,
    joinRoom,
    disconnect,
    sendInput,
    sendSnapshot,
    sendEvent,
    applySnapshot,
    getInfo
  };
})();
