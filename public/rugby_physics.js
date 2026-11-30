// ============================================================================
// STRIKER 3D — RUGBY LEAGUE 3D Physics, 6-Tackle Sets, Tries & Conversions
// ============================================================================
window.RugbyPhysics = (function () {
  const PITCH_HALF_X = 44;   // Dead-ball line at ±44
  const TRY_LINE_X = 37;     // Try-line & H-posts at ±37 (7m in-goal zone!)
  const PITCH_HALF_Z = 26;
  const POST_HALF_Z = 3.2;   // Width between H-post uprights (6.4m)
  const CROSSBAR_Y = 3.2;    // Height of crossbar
  const BALL_RADIUS = 0.44;
  const PLAYER_RADIUS = 0.74;
  const GRAVITY = 25.0;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function createMatchState(config) {
    const cfg = Object.assign({
      sport: 'rugby',
      mode: 'bot',
      format: 5, // 3, 5, or 7 players per side
      botDifficulty: 'normal',
      durationSec: 180,
      goalLimit: 0,
      redIsBot: true
    }, config || {});

    const state = {
      sport: 'rugby',
      config: cfg,
      redIsBot: cfg.mode === 'bot' ? true : (cfg.mode === 'local2p' || cfg.mode === 'online_host' || cfg.mode === 'online_client' ? false : !!cfg.redIsBot),
      phase: 'countdown', // 'countdown' | 'playing' | 'play_the_ball' | 'try_celebration' | 'conversion' | 'goal' | 'finished'
      countdown: 2.4,
      goalTimer: 0,
      ptbTimer: 0,
      ptbX: 0,
      ptbZ: 0,
      ptbTeam: 0,
      timeRemaining: cfg.durationSec > 0 ? cfg.durationSec : 0,
      elapsed: 0,
      isOvertime: false,
      scores: [0, 0],
      lastGoalTeam: 0,
      lastScorerName: '',
      lastScoreType: 'TRY (+4)',
      lastTouchTeam: 0,
      lastTouchPlayerId: -1,
      possessionTeam: 0,
      tackleCount: 0, // 0..6 (handover on 6!)
      handoverBannerTimer: 0,
      handoverTeam: 0,
      scrumTimer: 0,
      scrumTeam: 0,
      scrumX: 0,
      scrumZ: 0,
      scrumReason: 'KICKED INTO TOUCH',
      scrumHalfId: -1,
      conversion: {
        active: false,
        team: 0,
        kicked: false,
        timer: 0,
        cursor: 0,   // -1..+1 oscillating aim meter
        cursorDir: 1,
        result: ''   // 'GOOD' | 'MISS' | ''
      },
      activeIds: [0, 0],
      ball: {
        x: 0, y: BALL_RADIUS, z: 0,
        vx: 0, vy: 0, vz: 0,
        spinY: 0,
        ownerId: -1,
        isPass: false,
        isKick: false,
        passTargetId: -1,
        passTimer: 0,
        isForwardPass: false,
        forwardPassTimer: 0,
        forwardPassX: 0,
        forwardPassZ: 0,
        forwardPassTeam: 0
      },
      players: [],
      stats: {
        shots: [0, 0],   // Tries scored
        saves: [0, 0],   // Conversions & Field Goals
        tackles: [0, 0], // Tackles made
        possessionTime: [0.001, 0.001]
      },
      kickoffTeam: 0
    };

    buildRoster(state);
    resetPositionsForKickoff(state, 0);
    return state;
  }

  function buildRoster(state) {
    const fmt = state.config.format === 3 ? 3 : (state.config.format === 7 ? 7 : 5);
    const formations = {
      3: [
        { role: 'half', num: 7, x: -7, z: 0 },
        { role: 'wing', num: 2, x: -13, z: -10 },
        { role: 'wing', num: 5, x: -13, z: 10 }
      ],
      5: [
        { role: 'half', num: 7, x: -6, z: 0 },
        { role: 'prop', num: 8, x: -10, z: -6 },
        { role: 'prop', num: 10, x: -10, z: 6 },
        { role: 'wing', num: 2, x: -15, z: -15 },
        { role: 'fullback', num: 1, x: -24, z: 0 }
      ],
      7: [
        { role: 'half', num: 7, x: -6, z: 0 },
        { role: 'prop', num: 8, x: -9, z: -5 },
        { role: 'prop', num: 10, x: -9, z: 5 },
        { role: 'centre', num: 3, x: -13, z: -11 },
        { role: 'centre', num: 4, x: -13, z: 11 },
        { role: 'wing', num: 2, x: -17, z: -18 },
        { role: 'fullback', num: 1, x: -26, z: 0 }
      ]
    };

    const players = [];
    let nextId = 101; // Distinct ID space from Football for clean renderer caching

    for (let team = 0; team <= 1; team++) {
      const sign = team === 0 ? 1 : -1;
      const slots = formations[fmt];
      slots.forEach((s, idx) => {
        players.push({
          id: nextId++,
          team,
          role: s.role,
          number: s.num,
          name: (team === 0 ? 'NZ #' : 'AUS #') + s.num,
          homeX: s.x * sign,
          homeZ: s.z * sign,
          x: s.x * sign,
          z: s.z * sign,
          vx: 0,
          vz: 0,
          facing: team === 0 ? 0 : Math.PI,
          stamina: 1.0,
          charge: 0,
          charging: false,
          kickCooldown: 0,
          kickAnim: 0,
          tackleTimer: 0,
          tackleCooldown: 0,
          floorTimer: 0,
          stunTimer: 0,
          fendTimer: 0,
          fendCooldown: 0,
          diveTimer: 0,
          diveDir: 0,
          inScrum: false,
          aiDecisionTimer: idx * 0.06
        });
      });
    }

    state.players = players;
    const b0 = players.find((p) => p.team === 0);
    const r0 = players.find((p) => p.team === 1);
    state.activeIds = [b0.id, r0.id];
  }

  function resetPositionsForKickoff(state, kickoffTeam) {
    state.kickoffTeam = kickoffTeam;
    state.possessionTeam = kickoffTeam;
    state.tackleCount = 0;
    state.conversion.active = false;
    state.conversion.kicked = false;
    state.conversion.result = '';

    const b = state.ball;
    const sign = kickoffTeam === 0 ? -1 : 1;
    b.x = sign * 3.5;
    b.y = BALL_RADIUS + 0.05;
    b.z = 0;
    b.vx = 0; b.vy = 0; b.vz = 0;
    b.spinY = 0;
    b.isPass = false;
    b.isKick = false;
    b.passTargetId = -1;
    b.passTimer = 0;

    state.players.forEach((p) => {
      p.x = p.homeX;
      p.z = p.homeZ;
      p.vx = 0; p.vz = 0;
      p.facing = p.team === 0 ? 0 : Math.PI;
      p.stamina = 1.0;
      p.charge = 0; p.charging = false;
      p.kickCooldown = 0; p.kickAnim = 0;
      p.tackleTimer = 0; p.tackleCooldown = 0;
      p.floorTimer = 0;
      p.stunTimer = 0; p.fendTimer = 0; p.fendCooldown = 0;
      p.diveTimer = 0; p.inScrum = false;
    });

    // Place kickoff team's #7 right on the ball so play starts cleanly!
    const carrier = state.players.find((p) => p.team === kickoffTeam && p.role === 'half') || state.players.find((p) => p.team === kickoffTeam);
    if (carrier) {
      carrier.x = sign * 4.5;
      carrier.z = 0;
      b.ownerId = carrier.id;
      state.activeIds[kickoffTeam] = carrier.id;
      state.lastTouchTeam = kickoffTeam;
      state.lastTouchPlayerId = carrier.id;
    }

    const opp = state.players.find((p) => p.team !== kickoffTeam && p.role === 'half') || state.players.find((p) => p.team !== kickoffTeam);
    if (opp) state.activeIds[kickoffTeam === 0 ? 1 : 0] = opp.id;
  }

  function setupPlayTheBall(state, team, markX, markZ, isHandover, emitEvent) {
    state.possessionTeam = team;
    state.ptbTeam = team;
    state.ptbX = clamp(markX, -(TRY_LINE_X - 4), TRY_LINE_X - 4);
    state.ptbZ = clamp(markZ, -(PITCH_HALF_Z - 4), PITCH_HALF_Z - 4);
    state.phase = 'play_the_ball';
    state.ptbTimer = isHandover ? 1.5 : 0.68;

    const attackDir = team === 0 ? 1 : -1;
    const attPlayers = state.players.filter((p) => p.team === team);
    const defPlayers = state.players.filter((p) => p.team !== team);

    // Put nearest attacker at dummy-half slightly behind the mark with the ball
    attPlayers.sort((a, b) => Math.hypot(a.x - markX, a.z - markZ) - Math.hypot(b.x - markX, b.z - markZ));
    const dh = attPlayers[0];
    dh.x = clamp(state.ptbX - attackDir * 1.4, -(TRY_LINE_X - 2), TRY_LINE_X - 2);
    dh.z = state.ptbZ;
    dh.vx = 0; dh.vz = 0;
    dh.facing = team === 0 ? 0 : Math.PI;
    dh.stunTimer = 0; dh.tackleTimer = 0; dh.floorTimer = 0;

    // Fan attacking teammates into a realistic Rugby League attacking V-line behind dummy-half
    for (let i = 1; i < attPlayers.length; i++) {
      const m = attPlayers[i];
      const side = i % 2 === 1 ? -1 : 1;
      const tier = Math.ceil(i / 2);
      m.x = clamp(state.ptbX - attackDir * (3.5 + tier * 2.4), -(TRY_LINE_X - 2), TRY_LINE_X - 2);
      m.z = clamp(state.ptbZ + side * tier * 7.2, -(PITCH_HALF_Z - 2.5), PITCH_HALF_Z - 2.5);
      m.vx = 0; m.vz = 0;
      m.facing = team === 0 ? 0 : Math.PI;
      m.stunTimer = 0; m.tackleTimer = 0; m.floorTimer = 0;
    }

    // Defensive team retreats 8m onside across the field (authentic Rugby League 10m rule!)
    const defLineX = clamp(state.ptbX + attackDir * 8.5, -(TRY_LINE_X - 1.5), TRY_LINE_X - 1.5);
    defPlayers.forEach((d, idx) => {
      const spread = defPlayers.length > 1 ? ((idx / (defPlayers.length - 1)) - 0.5) * 32 : 0;
      d.x = d.role === 'fullback'
        ? clamp(defLineX + attackDir * 11, -(TRY_LINE_X - 1.5), TRY_LINE_X - 1.5)
        : defLineX;
      d.z = d.role === 'fullback'
        ? clamp(state.ptbZ * 0.5, -12, 12)
        : clamp(state.ptbZ * 0.45 + spread, -(PITCH_HALF_Z - 2.5), PITCH_HALF_Z - 2.5);
      d.vx = 0; d.vz = 0;
      d.facing = team === 0 ? Math.PI : 0;
      d.stunTimer = 0; d.tackleTimer = 0; d.floorTimer = 0;
    });

    state.ball.x = dh.x;
    state.ball.y = 1.15;
    state.ball.z = dh.z;
    state.ball.vx = 0; state.ball.vy = 0; state.ball.vz = 0;
    state.ball.ownerId = dh.id;
    state.ball.isPass = false;
    state.ball.isKick = false;

    state.activeIds[team] = dh.id;
    // Pick nearest defender facing the ball as active defender
    defPlayers.sort((a, b) => Math.hypot(a.x - dh.x, a.z - dh.z) - Math.hypot(b.x - dh.x, b.z - dh.z));
    if (defPlayers[0]) state.activeIds[team === 0 ? 1 : 0] = defPlayers[0].id;

    state.lastTouchTeam = team;
    state.lastTouchPlayerId = dh.id;

    if (isHandover) {
      state.tackleCount = 0;
      state.handoverBannerTimer = 1.65;
      state.handoverTeam = team;
      emitEvent('handover', { team });
      emitEvent('whistle', { long: false });
    } else {
      emitEvent('tackle_call', { count: state.tackleCount });
    }
  }

  function setupScrum(state, feedTeam, outX, outZ, emitEvent, reason) {
    // Pack a 3D Rugby League Scrum (7m in from touchline or at the spot of a forward pass!)
    const scrumX = clamp(outX, -(TRY_LINE_X - 9), TRY_LINE_X - 9);
    const scrumZ = clamp(outZ, -(PITCH_HALF_Z - 7), PITCH_HALF_Z - 7);
    const feedDir = feedTeam === 0 ? 1 : -1;

    state.phase = 'scrum';
    state.scrumTimer = 2.25;
    state.scrumTeam = feedTeam;
    state.scrumX = scrumX;
    state.scrumZ = scrumZ;
    state.scrumReason = reason || 'KICKED INTO TOUCH';
    state.possessionTeam = feedTeam;
    state.tackleCount = 0;

    const feedPlayers = state.players.filter((p) => p.team === feedTeam);
    const oppPlayers = state.players.filter((p) => p.team !== feedTeam);

    // Clear timers on everyone
    state.players.forEach((p) => {
      p.vx = 0; p.vz = 0;
      p.stunTimer = 0; p.tackleTimer = 0; p.floorTimer = 0; p.diveTimer = 0;
      p.charge = 0; p.charging = false; p.inScrum = false;
    });

    // Feeding team: #7 (halfback) stands beside the scrum to feed & scoop the ball!
    const halfback = feedPlayers.find((p) => p.role === 'half') || feedPlayers[0];
    state.scrumHalfId = halfback.id;
    const feedSideZ = scrumZ >= 0 ? -1 : 1; // Stand on the open-field side of the scrum
    halfback.x = scrumX - feedDir * 0.9;
    halfback.z = scrumZ + feedSideZ * 3.1;
    halfback.facing = Math.atan2(scrumZ - halfback.z, scrumX - halfback.x);
    halfback.inScrum = false;

    // Pack feeding team's remaining forwards tightly into front & second row
    const feedPack = feedPlayers.filter((p) => p.id !== halfback.id);
    const frontOffsets = [0, -1.15, 1.15];
    const backOffsets = [-0.6, 0.6, -1.7, 1.7];
    feedPack.forEach((p, idx) => {
      const isFront = idx < 3;
      const rowDist = isFront ? 1.15 : 2.35;
      const latZ = isFront ? frontOffsets[idx] : backOffsets[(idx - 3) % backOffsets.length];
      p.x = scrumX - feedDir * rowDist;
      p.z = scrumZ + latZ;
      p.facing = feedTeam === 0 ? 0 : Math.PI;
      p.inScrum = true;
    });

    // Opposing team: pack their forwards directly head-to-head against the feeding pack!
    const oppSweeper = oppPlayers.find((p) => p.role === 'fullback') || oppPlayers[oppPlayers.length - 1];
    const oppPack = oppPlayers.length > 2
      ? oppPlayers.filter((p) => p.id !== oppSweeper.id)
      : oppPlayers;

    oppPack.forEach((p, idx) => {
      const isFront = idx < 3;
      const rowDist = isFront ? 1.15 : 2.35;
      const latZ = isFront ? frontOffsets[idx] : backOffsets[(idx - 3) % backOffsets.length];
      p.x = scrumX + feedDir * rowDist;
      p.z = scrumZ + latZ;
      p.facing = feedTeam === 0 ? Math.PI : 0;
      p.inScrum = true;
    });

    if (oppPlayers.length > 2 && oppSweeper) {
      oppSweeper.x = clamp(scrumX + feedDir * 8.5, -(TRY_LINE_X - 2), TRY_LINE_X - 2);
      oppSweeper.z = scrumZ * 0.65;
      oppSweeper.facing = feedTeam === 0 ? Math.PI : 0;
      oppSweeper.inScrum = false;
    }

    // Place rugby ball in halfback's hands ready to feed into the tunnel
    state.ball.x = halfback.x;
    state.ball.y = 1.1;
    state.ball.z = halfback.z;
    state.ball.vx = 0; state.ball.vy = 0; state.ball.vz = 0;
    state.ball.ownerId = -1;
    state.ball.isKick = false;
    state.ball.isPass = false;
    state.ball.passTargetId = -1;
    state.ball.passTimer = 0;
    state.ball.isForwardPass = false;
    state.ball.forwardPassTimer = 0;

    state.activeIds[feedTeam] = halfback.id;
    state.activeIds[feedTeam === 0 ? 1 : 0] = (oppSweeper || oppPlayers[0]).id;
    state.lastTouchTeam = feedTeam;
    state.lastTouchPlayerId = halfback.id;

    emitEvent('scrum', { team: feedTeam, reason: state.scrumReason });
    emitEvent('whistle', { long: false });
  }

  function switchActivePlayer(state, team) {
    const squad = state.players.filter((p) => p.team === team);
    if (squad.length <= 1) return;
    const curId = state.activeIds[team];
    const b = state.ball;

    // Pick closest standing teammate to ball who isn't already selected
    let best = null;
    let bestDist = Infinity;
    squad.forEach((p) => {
      if (p.id === curId) return;
      const d = Math.hypot(p.x - b.x, p.z - b.z) + (p.floorTimer > 0 ? 50 : 0);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    });
    if (best) state.activeIds[team] = best.id;
  }

  function findRugbyPassTarget(state, passer) {
    // Picks teammate best aligned with passer's facing direction (with mild tie-break for legal lateral/backwards runners)
    const attackDir = passer.team === 0 ? 1 : -1;
    const mates = state.players.filter((p) => p.team === passer.team && p.id !== passer.id && p.floorTimer <= 0);
    if (mates.length === 0) return null;

    const fx = Math.cos(passer.facing);
    const fz = Math.sin(passer.facing);
    const isHumanPasser = (passer.team === 0 && !state.isMenuDemo && state.activeIds[0] === passer.id) ||
                          (passer.team === 1 && !state.redIsBot && state.activeIds[1] === passer.id);

    let best = null;
    let bestScore = -Infinity;
    mates.forEach((m) => {
      const dx = m.x - passer.x;
      const dz = m.z - passer.z;
      const dist = Math.hypot(dx, dz) || 1;
      const forwardDelta = dx * attackDir;
      const align = (dx * fx + dz * fz) / dist;
      const rangeScore = -Math.abs(dist - 10) * 0.06;
      // For humans: aiming directly toward a teammate ahead WILL pass forward (triggering Forward Pass Scrum!)
      // For AI: strongly prefer legal lateral/backwards passes so bots play smart Rugby League
      const legalityBias = isHumanPasser
        ? (forwardDelta <= 1.2 ? 0.45 : 0)
        : (forwardDelta <= 1.2 ? 3.2 : -3.5);
      const score = legalityBias + align * 2.4 + rangeScore;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    });
    return best;
  }

  function executeRugbyPass(state, p, emitEvent) {
    if (state.ball.ownerId !== p.id) return false;
    const target = findRugbyPassTarget(state, p);
    if (!target) return false;

    const b = state.ball;
    const attackDir = p.team === 0 ? 1 : -1;
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const spd = 27;

    // Check Authentic Rugby League Forward Pass Rule: passing ahead toward the opponent's try-line!
    const forwardDelta = dx * attackDir;
    const isForward = !state.isMenuDemo && forwardDelta > 1.25;

    b.x = p.x + (dx / d) * 0.85;
    b.y = 1.25;
    b.z = p.z + (dz / d) * 0.85;
    b.vx = (dx / d) * spd;
    b.vz = (dz / d) * spd;
    b.vy = 0;
    b.ownerId = -1;
    b.isPass = true;
    b.isKick = false;
    b.passTargetId = target.id;
    b.passTimer = 0.9;
    b.isForwardPass = isForward;
    b.forwardPassTimer = isForward ? 0.24 : 0;
    b.forwardPassX = p.x;
    b.forwardPassZ = p.z;
    b.forwardPassTeam = p.team;

    p.kickCooldown = 0.34;
    state.lastTouchTeam = p.team;
    state.lastTouchPlayerId = p.id;

    // Transfer active control to receiver immediately!
    if (state.activeIds[p.team] === p.id) {
      state.activeIds[p.team] = target.id;
    }

    emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: 0.35 });
    return true;
  }

  function executeRugbyKick(state, p, power, emitEvent) {
    const b = state.ball;
    if (b.ownerId !== p.id && Math.hypot(b.x - p.x, b.z - p.z) > 2.2) return false;

    const pwr = clamp(power, 0.25, 1.0);
    const attackDir = p.team === 0 ? 1 : -1;
    const enemyPostX = p.team === 0 ? TRY_LINE_X : -TRY_LINE_X;

    let dirX = Math.cos(p.facing);
    let dirZ = Math.sin(p.facing);

    // If charging >= 72% near opponent 30m and facing posts, assist Field Goal / Drop Goal!
    const distToPosts = Math.hypot(enemyPostX - p.x, -p.z);
    if (pwr >= 0.72 && distToPosts < 28 && dirX * attackDir > 0.45) {
      const gx = enemyPostX - p.x;
      const gz = -p.z * 0.85;
      const gl = Math.hypot(gx, gz) || 1;
      dirX = dirX * 0.45 + (gx / gl) * 0.55;
      dirZ = dirZ * 0.45 + (gz / gl) * 0.55;
      const nl = Math.hypot(dirX, dirZ) || 1;
      dirX /= nl; dirZ /= nl;
    }

    let speed, loft;
    if (pwr < 0.42) {
      // Low rolling Grubber Kick behind the line!
      speed = 19 + pwr * 12;
      loft = 2.0;
    } else if (pwr < 0.76) {
      // Tactical Punt downfield
      speed = 23 + pwr * 14;
      loft = 10.5 + pwr * 4.5;
    } else {
      // Towering Bomb / Drop-Goal attempt!
      speed = 26 + pwr * 12;
      loft = 14.5 + pwr * 4.5;
    }

    b.x = p.x + dirX * 0.9;
    b.y = 1.0;
    b.z = p.z + dirZ * 0.9;
    b.vx = dirX * speed;
    b.vz = dirZ * speed;
    b.vy = loft;
    b.ownerId = -1;
    b.isPass = false;
    b.isKick = true;

    p.kickCooldown = 0.38;
    p.kickAnim = 0.24;
    state.lastTouchTeam = p.team;
    state.lastTouchPlayerId = p.id;

    emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: pwr });
    return true;
  }

  function executeFend(state, p, emitEvent) {
    if (p.fendCooldown > 0 || p.fendTimer > 0) return false;
    p.fendTimer = 0.34;
    p.fendCooldown = 1.5;
    p.stamina = Math.max(0, p.stamina - 0.14);
    // Quick sidestep agility burst!
    const side = (Math.random() < 0.5 ? -1 : 1);
    const perpX = -Math.sin(p.facing) * side;
    const perpZ = Math.cos(p.facing) * side;
    p.vx += (Math.cos(p.facing) * 6 + perpX * 8);
    p.vz += (Math.sin(p.facing) * 6 + perpZ * 8);
    emitEvent('tackle', { x: p.x, z: p.z });
    return true;
  }

  function executeRugbyTackleDive(state, p, emitEvent) {
    if (p.tackleCooldown > 0 || p.tackleTimer > 0 || p.floorTimer > 0 || p.stunTimer > 0) return false;
    p.tackleTimer = 0.36;
    p.tackleCooldown = 2.6;
    // Slight homing lunge toward ball carrier if nearby
    const carrier = state.players.find((o) => o.id === state.ball.ownerId && o.team !== p.team);
    if (carrier && Math.hypot(carrier.x - p.x, carrier.z - p.z) < 7.0) {
      p.facing = Math.atan2(carrier.z - p.z, carrier.x - p.x);
    }
    p.vx = Math.cos(p.facing) * 20.5;
    p.vz = Math.sin(p.facing) * 20.5;
    p.stamina = Math.max(0, p.stamina - 0.15);
    emitEvent('tackle', { x: p.x, z: p.z });
    return true;
  }

  function startConversionKick(state, team) {
    const sign = team === 0 ? 1 : -1;
    const kickX = sign * (TRY_LINE_X - 18);
    // Authentic Rugby League rule: take the conversion directly in line with where the try was scored!
    const kickZ = clamp(state.ptbZ, -(PITCH_HALF_Z - 1.2), PITCH_HALF_Z - 1.2);
    const angleFactor = Math.min(1, Math.abs(kickZ) / (PITCH_HALF_Z - 2));
    const sweetHalf = +(0.34 - angleFactor * 0.19).toFixed(3);
    const needleSpeed = 1.9 + angleFactor * 0.85;
    const angleLabel = angleFactor < 0.22 ? 'IN FRONT' : (angleFactor > 0.68 ? 'SIDELINE ANGLE' : 'ANGLED');

    state.phase = 'conversion';
    state.conversion = {
      active: true,
      team,
      kicked: false,
      timer: 4.0,
      cursor: -0.9,
      cursorDir: 1,
      sweetHalf,
      needleSpeed,
      kickX,
      kickZ,
      angleLabel,
      result: ''
    };

    const kicker = state.players.find((p) => p.team === team && p.role === 'half') || state.players.find((p) => p.team === team);
    const postX = sign * TRY_LINE_X;
    const toPostX = postX - kickX;
    const toPostZ = 0 - kickZ;
    const toPostLen = Math.hypot(toPostX, toPostZ) || 1;

    // Position kicker directly behind the tee along the line to the H-posts
    if (kicker) {
      kicker.x = clamp(kickX - (toPostX / toPostLen) * 2.4, -(PITCH_HALF_X - 1), PITCH_HALF_X - 1);
      kicker.z = clamp(kickZ - (toPostZ / toPostLen) * 2.4, -(PITCH_HALF_Z - 0.8), PITCH_HALF_Z - 0.8);
      kicker.vx = 0; kicker.vz = 0;
      kicker.facing = Math.atan2(toPostZ, toPostX);
      state.activeIds[team] = kicker.id;
    }

    state.ball.x = kickX;
    state.ball.y = BALL_RADIUS + 0.08;
    state.ball.z = kickZ;
    state.ball.vx = 0; state.ball.vy = 0; state.ball.vz = 0;
    state.ball.ownerId = -1;
    state.ball.isKick = true;
  }

  function launchConversionBall(state, accuracyOffset, emitEvent) {
    const conv = state.conversion;
    if (conv.kicked) return;
    conv.kicked = true;
    conv.timer = 2.15;

    const sign = conv.team === 0 ? 1 : -1;
    const sweetHalf = conv.sweetHalf || 0.26;
    const isGood = Math.abs(accuracyOffset) <= sweetHalf;

    // Aim along true diagonal toward H-posts; green zone passes inside uprights, outside flies wide!
    const postX = sign * TRY_LINE_X;
    const targetZ = (accuracyOffset / sweetHalf) * (POST_HALF_Z - 0.35);
    const dx = (postX + sign * 3) - state.ball.x;
    const dz = targetZ - state.ball.z;
    const dist = Math.hypot(dx, dz) || 1;

    // Scale speed & loft to distance so even 30m touchline kicks clear the crossbar cleanly!
    const flightTime = clamp(dist / 23.5, 0.9, 1.45);
    state.ball.vx = dx / flightTime;
    state.ball.vz = dz / flightTime;
    state.ball.vy = (6.8 + 0.5 * GRAVITY * flightTime * flightTime) / flightTime;

    const kicker = state.players.find((p) => p.id === state.activeIds[conv.team]);
    if (kicker) kicker.kickAnim = 0.25;

    conv.result = isGood ? 'GOOD' : 'MISS';
    if (isGood) {
      state.scores[conv.team] += 2;
      state.stats.saves[conv.team]++;
      state.lastScoreType = 'CONVERSION (+2)';
      emitEvent('goal', { team: conv.team, scorer: 'CONVERSION GOOD! +2', scores: state.scores.slice() });
    } else {
      emitEvent('kick', { x: state.ball.x, y: state.ball.y, z: state.ball.z, power: 0.7 });
    }
  }

  function step(state, dt, inputs, emitEvent) {
    emitEvent = emitEvent || function () {};
    const stepDt = Math.min(dt, 0.033);
    state.handoverBannerTimer = Math.max(0, state.handoverBannerTimer - stepDt);

    if (state.phase === 'countdown') {
      const prev = Math.ceil(state.countdown);
      state.countdown -= stepDt;
      const cur = Math.ceil(state.countdown);
      if (cur < prev && cur >= 1) emitEvent('beep', { high: false });
      if (state.countdown <= 0) {
        state.phase = 'playing';
        emitEvent('whistle', { long: false });
      }
      return;
    }

    if (state.phase === 'play_the_ball') {
      state.ptbTimer -= stepDt;
      if (state.ptbTimer <= 0) {
        state.phase = 'playing';
      }
      return;
    }

    if (state.phase === 'scrum') {
      state.scrumTimer -= stepDt;
      const hb = state.players.find((p) => p.id === state.scrumHalfId);
      const feedDir = state.scrumTeam === 0 ? 1 : -1;

      // Animate ball feeding into the scrum tunnel, then popping cleanly out to the feeding team!
      if (state.scrumTimer > 1.35 && hb) {
        state.ball.x = hb.x;
        state.ball.y = 1.05;
        state.ball.z = hb.z;
      } else if (state.scrumTimer > 0.45) {
        // Ball rolls into center of the locked scrum tunnel
        state.ball.x += (state.scrumX - state.ball.x) * Math.min(1, stepDt * 9);
        state.ball.y = BALL_RADIUS + 0.05;
        state.ball.z += (state.scrumZ - state.ball.z) * Math.min(1, stepDt * 9);
      } else if (hb) {
        // Ball heels cleanly out the back of the scrum to the feeding team's halfback!
        const backX = state.scrumX - feedDir * 3.2;
        hb.x += (backX - hb.x) * Math.min(1, stepDt * 8);
        hb.z += (state.scrumZ - hb.z) * Math.min(1, stepDt * 8);
        hb.facing = state.scrumTeam === 0 ? 0 : Math.PI;
        state.ball.x += (hb.x - state.ball.x) * Math.min(1, stepDt * 12);
        state.ball.y = 1.0;
        state.ball.z += (hb.z - state.ball.z) * Math.min(1, stepDt * 12);
      }

      if (state.scrumTimer <= 0) {
        state.players.forEach((p) => { p.inScrum = false; });
        if (hb) {
          state.ball.ownerId = hb.id;
          state.activeIds[state.scrumTeam] = hb.id;
          state.lastTouchTeam = state.scrumTeam;
          state.lastTouchPlayerId = hb.id;
        }
        state.possessionTeam = state.scrumTeam;
        state.tackleCount = 0;
        state.phase = 'playing';
        emitEvent('beep', { high: true });
      }
      return;
    }

    if (state.phase === 'try_celebration') {
      state.goalTimer -= stepDt;
      if (state.goalTimer <= 0) {
        if (state.isOvertime) {
          state.phase = 'finished';
          emitEvent('whistle', { long: true });
          return;
        }
        startConversionKick(state, state.lastGoalTeam);
      }
      return;
    }

    if (state.phase === 'conversion') {
      const conv = state.conversion;
      conv.timer -= stepDt;

      if (!conv.kicked) {
        // Oscillate conversion aim needle (faster from tight sideline angles!)
        conv.cursor += conv.cursorDir * stepDt * (conv.needleSpeed || 2.15);
        if (conv.cursor > 1) { conv.cursor = 1; conv.cursorDir = -1; }
        if (conv.cursor < -1) { conv.cursor = -1; conv.cursorDir = 1; }

        const isBotKicker = (conv.team === 1 && state.redIsBot) || state.isMenuDemo;
        if (isBotKicker) {
          if (conv.timer < 2.6) {
            const diff = state.config.botDifficulty;
            const spread = diff === 'easy' ? 0.56 : diff === 'pro' ? 0.22 : 0.36;
            launchConversionBall(state, (Math.random() - 0.5) * 2 * spread, emitEvent);
          }
        } else {
          let inp = inputs[conv.team];
          if (state.slotToPlayerId && inputs && inputs.bySlot) {
            const kickerSlot = conv.team === 0 ? '0' : '1';
            if (inputs.bySlot[kickerSlot]) inp = inputs.bySlot[kickerSlot];
          }
          if ((inp && (inp.shootHeld || inp.shootReleased || inp.passPressed)) || conv.timer <= 0) {
            launchConversionBall(state, conv.cursor, emitEvent);
          }
        }
      } else {
        // Ball flies toward & through H-posts!
        stepBallPhysics(state, stepDt, emitEvent, true);
        if (conv.timer <= 0) {
          const gl = state.config.goalLimit;
          if (gl > 0 && (state.scores[0] >= gl || state.scores[1] >= gl)) {
            state.phase = 'finished';
            emitEvent('whistle', { long: true });
            return;
          }
          // Team that conceded restarts
          resetPositionsForKickoff(state, conv.team === 0 ? 1 : 0);
          state.phase = 'countdown';
          state.countdown = 1.5;
        }
      }
      return;
    }

    if (state.phase === 'goal') {
      // Field Goal celebration
      state.goalTimer -= stepDt;
      stepBallPhysics(state, stepDt, emitEvent, true);
      if (state.goalTimer <= 0) {
        const gl = state.config.goalLimit;
        if (state.isOvertime || (gl > 0 && (state.scores[0] >= gl || state.scores[1] >= gl))) {
          state.phase = 'finished';
          emitEvent('whistle', { long: true });
          return;
        }
        resetPositionsForKickoff(state, state.lastGoalTeam === 0 ? 1 : 0);
        state.phase = 'countdown';
        state.countdown = 1.5;
      }
      return;
    }

    if (state.phase === 'finished') return;

    // Match Clock
    state.elapsed += stepDt;
    if (state.config.durationSec > 0 && !state.isOvertime) {
      state.timeRemaining = Math.max(0, state.timeRemaining - stepDt);
      if (state.timeRemaining <= 0) {
        if (state.scores[0] === state.scores[1]) {
          state.isOvertime = true;
          emitEvent('overtime', {});
          emitEvent('whistle', { long: false });
        } else {
          state.phase = 'finished';
          emitEvent('whistle', { long: true });
          return;
        }
      }
    }

    // Handle Q / RightShift: Fend if carrying ball, Switch Defender if off-ball!
    if (state.slotToPlayerId && inputs && inputs.bySlot) {
      for (const sKey in state.slotToPlayerId) {
        const inp = inputs.bySlot[sKey];
        if (!inp || !inp.switchPressed) continue;
        const pid = state.slotToPlayerId[sKey];
        const act = state.players.find((p) => p.id === pid);
        if (act && state.ball.ownerId === act.id) {
          executeFend(state, act, emitEvent);
        }
      }
    } else {
      [0, 1].forEach((team) => {
        const inp = inputs[team];
        if (!inp || !inp.switchPressed) return;
        if (team === 1 && state.redIsBot) return;
        const act = state.players.find((p) => p.id === state.activeIds[team]);
        if (act && state.ball.ownerId === act.id) {
          executeFend(state, act, emitEvent);
        } else {
          switchActivePlayer(state, team);
        }
      });
    }

    // Update Players
    state.players.forEach((p) => {
      p.kickCooldown = Math.max(0, p.kickCooldown - stepDt);
      p.kickAnim = Math.max(0, p.kickAnim - stepDt);
      p.tackleCooldown = Math.max(0, p.tackleCooldown - stepDt);
      p.stunTimer = Math.max(0, p.stunTimer - stepDt);
      p.fendTimer = Math.max(0, p.fendTimer - stepDt);
      p.fendCooldown = Math.max(0, p.fendCooldown - stepDt);
      p.diveTimer = Math.max(0, p.diveTimer - stepDt);

      let cmd = null;
      if (state.slotToPlayerId && inputs && inputs.bySlot) {
        let ownerSlot = null;
        for (const sKey in state.slotToPlayerId) {
          if (state.slotToPlayerId[sKey] === p.id) {
            ownerSlot = sKey;
            break;
          }
        }
        if (ownerSlot !== null && inputs.bySlot[ownerSlot]) {
          cmd = inputs.bySlot[ownerSlot];
        } else if (window.RugbyAI) {
          cmd = window.RugbyAI.computeCommand(state, p, stepDt);
        } else {
          cmd = { mx: 0, mz: 0 };
        }
      } else {
        const isTeamHuman = (p.team === 0 && !state.isMenuDemo) || (p.team === 1 && !state.redIsBot);
        const isActive = state.activeIds[p.team] === p.id;

        if (isTeamHuman && isActive) {
          cmd = inputs[p.team] || { mx: 0, mz: 0 };
        } else if (window.RugbyAI) {
          cmd = window.RugbyAI.computeCommand(state, p, stepDt);
        } else {
          cmd = { mx: 0, mz: 0 };
        }
      }

      applyPlayerCommand(state, p, cmd, stepDt, emitEvent);
    });

    // Player Collisions & Tackles!
    if (resolveTacklesAndCollisions(state, emitEvent)) {
      return; // Play-the-ball triggered this frame
    }

    // Loose Ball Pickup / Catch & Try Grounding!
    if (resolveBallCarrierAndTry(state, emitEvent)) {
      return; // Try scored!
    }

    // Step 3D Oval Ball Physics & Field Goal detection
    stepBallPhysics(state, stepDt, emitEvent, false);

    if (state.possessionTeam === 0 || state.possessionTeam === 1) {
      state.stats.possessionTime[state.possessionTeam] += stepDt;
    }
  }

  function applyPlayerCommand(state, p, cmd, dt, emitEvent) {
    if (p.tackleTimer > 0) {
      p.tackleTimer = Math.max(0, p.tackleTimer - dt);
      p.vx *= Math.pow(0.28, dt);
      p.vz *= Math.pow(0.28, dt);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      clampPlayerToField(p);
      // After dive tackle finishes, stay down on the floor for 2 seconds!
      if (p.tackleTimer <= 0) {
        p.floorTimer = 2.0;
      }
      return;
    }

    if (p.floorTimer > 0) {
      p.floorTimer = Math.max(0, p.floorTimer - dt);
      p.vx *= Math.pow(0.02, dt);
      p.vz *= Math.pow(0.02, dt);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.charge = 0; p.charging = false;
      clampPlayerToField(p);
      return;
    }

    if (p.stunTimer > 0) {
      p.vx *= Math.pow(0.08, dt);
      p.vz *= Math.pow(0.08, dt);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.charge = 0; p.charging = false;
      clampPlayerToField(p);
      return;
    }

    let mx = cmd.mx || 0;
    let mz = cmd.mz || 0;
    const mLen = Math.hypot(mx, mz);
    if (mLen > 1) { mx /= mLen; mz /= mLen; }

    const isMoving = mLen > 0.08;
    const sprinting = !!(cmd.sprint && isMoving && p.stamina > 0.05);
    if (sprinting) p.stamina = Math.max(0, p.stamina - dt * 0.32);
    else p.stamina = Math.min(1, p.stamina + dt * (isMoving ? 0.16 : 0.34));

    const roleBonus = p.role === 'wing' || p.role === 'fullback' ? 1.07 : (p.role === 'prop' ? 0.96 : 1.02);
    const baseSpeed = 11.2 * roleBonus;
    const maxSpeed = sprinting ? baseSpeed * 1.36 : baseSpeed;
    const carrierFactor = state.ball.ownerId === p.id ? 0.94 : 1.0;

    const blend = Math.min(1, dt * (isMoving ? 14.0 : 11.0));
    p.vx += (mx * maxSpeed * carrierFactor - p.vx) * blend;
    p.vz += (mz * maxSpeed * carrierFactor - p.vz) * blend;

    p.x += p.vx * dt;
    p.z += p.vz * dt;
    clampPlayerToField(p);

    if (isMoving) {
      const targetAngle = Math.atan2(mz, mx);
      let diff = targetAngle - p.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.facing += diff * Math.min(1, dt * 15);
    }

    // Kick Charge (Space / Enter)
    if (cmd.shootHeld && state.ball.ownerId === p.id) {
      p.charging = true;
      p.charge = Math.min(1, p.charge + dt * 1.55);
    } else if (cmd.shootReleased || (p.charging && !cmd.shootHeld)) {
      const pwr = Math.max(0.28, p.charge);
      p.charging = false; p.charge = 0;
      executeRugbyKick(state, p, pwr, emitEvent);
    } else if (cmd.aiKickPower && cmd.aiKickPower > 0) {
      executeRugbyKick(state, p, cmd.aiKickPower, emitEvent);
    }

    // Pass (F) and Dive Tackle (E) — separated for P1/Online Guest, context-sensitive for P2 (/) & AI
    if (cmd.tacklePressed !== undefined) {
      if (cmd.passPressed && state.ball.ownerId === p.id) {
        executeRugbyPass(state, p, emitEvent);
      }
      if (cmd.tacklePressed && state.ball.ownerId !== p.id) {
        executeRugbyTackleDive(state, p, emitEvent);
      }
    } else if (cmd.passPressed) {
      if (state.ball.ownerId === p.id) {
        executeRugbyPass(state, p, emitEvent);
      } else {
        executeRugbyTackleDive(state, p, emitEvent);
      }
    }

    if (cmd.aiFend && state.ball.ownerId === p.id) {
      executeFend(state, p, emitEvent);
    }
  }

  function clampPlayerToField(p) {
    p.x = clamp(p.x, -(PITCH_HALF_X - 0.8), PITCH_HALF_X - 0.8);
    p.z = clamp(p.z, -(PITCH_HALF_Z - 0.7), PITCH_HALF_Z - 0.7);
  }

  function resolveTacklesAndCollisions(state, emitEvent) {
    const ps = state.players;
    const minDist = PLAYER_RADIUS * 2.05;

    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i];
        const b = ps[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);

        // Physical body separation
        if (dist > 0.001 && dist < minDist) {
          const overlap = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          a.x -= nx * overlap; a.z -= nz * overlap;
          b.x += nx * overlap; b.z += nz * overlap;
        }

        // Tackle check (Dive Tackles get full outstretched arm wrap reach!)
        if (a.team !== b.team && dist < minDist + 0.58) {
          const carrier = state.ball.ownerId === a.id ? a : (state.ball.ownerId === b.id ? b : null);
          const defender = carrier === a ? b : (carrier === b ? a : null);
          if (carrier && defender && defender.stunTimer <= 0 && defender.floorTimer <= 0) {
            const hitDist = defender.tackleTimer > 0 ? minDist + 0.55 : minDist * 0.94;
            if (dist < hitDist) {
              // Fend palm-off check (works against standing tackles; diving low beats a fend!)
              if (carrier.fendTimer > 0 && defender.tackleTimer <= 0) {
                defender.stunTimer = 0.65;
                defender.vx = (defender.x - carrier.x) * 8;
                defender.vz = (defender.z - carrier.z) * 8;
                emitEvent('tackle', { x: defender.x, z: defender.z });
                continue;
              }
              state.stats.tackles[defender.team]++;
              state.tackleCount++;
              emitEvent('tackle', { x: carrier.x, z: carrier.z });

              if (state.tackleCount >= 6) {
                // 6TH TACKLE HANDOVER -> Ball switches to the opponent (defending team)!
                setupPlayTheBall(state, defender.team, carrier.x, carrier.z, true, emitEvent);
              } else {
                // Play-the-ball for attacking team (Tackle 1..5)
                setupPlayTheBall(state, carrier.team, carrier.x, carrier.z, false, emitEvent);
              }
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  function resolveBallCarrierAndTry(state, emitEvent) {
    const b = state.ball;

    // If ball is currently carried, keep it tucked cleanly on carrier's side and check Try-Line!
    if (b.ownerId !== -1) {
      const carrier = state.players.find((p) => p.id === b.ownerId);
      if (carrier) {
        const rightX = -Math.sin(carrier.facing);
        const rightZ = Math.cos(carrier.facing);
        b.x = carrier.x + Math.cos(carrier.facing) * 0.42 + rightX * 0.36;
        b.y = 1.15;
        b.z = carrier.z + Math.sin(carrier.facing) * 0.42 + rightZ * 0.36;
        b.vx = carrier.vx; b.vy = 0; b.vz = carrier.vz;

        // Check Try Scored! (Carry over opponent's Try-Line ±37m!)
        if ((carrier.team === 0 && carrier.x >= TRY_LINE_X + 0.3) ||
            (carrier.team === 1 && carrier.x <= -(TRY_LINE_X + 0.3))) {
          registerTry(state, carrier, emitEvent);
          return true;
        }
        return false;
      } else {
        b.ownerId = -1;
      }
    }

    // Loose ball (pass or kick) pickup!
    let picker = null;
    let bestD = Infinity;
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      if (p.kickCooldown > 0 || p.stunTimer > 0 || p.floorTimer > 0) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      const catchReach = (b.isPass && b.passTargetId === p.id) ? 2.0 : 1.45;
      if (d < catchReach && b.y < 2.25 && d < bestD) {
        bestD = d;
        picker = p;
      }
    }

    if (picker) {
      // Forward pass caught by teammate -> Blow whistle for FORWARD PASS SCRUM to the opponent!
      if (b.isForwardPass && picker.team === b.forwardPassTeam) {
        const otherTeam = b.forwardPassTeam === 0 ? 1 : 0;
        setupScrum(state, otherTeam, b.forwardPassX, b.forwardPassZ, emitEvent, 'FORWARD PASS');
        return true;
      }

      // If opposing team picks up a kick or intercepts a pass -> reset tackle count to 0!
      if (picker.team !== state.possessionTeam) {
        state.possessionTeam = picker.team;
        state.tackleCount = 0;
      }
      b.ownerId = picker.id;
      b.isPass = false;
      b.isKick = false;
      b.passTargetId = -1;
      b.passTimer = 0;
      b.isForwardPass = false;
      b.forwardPassTimer = 0;
      state.lastTouchTeam = picker.team;
      state.lastTouchPlayerId = picker.id;

      // Auto-switch human active player to whoever caught the ball!
      if ((picker.team === 0 && !state.isMenuDemo) || (picker.team === 1 && !state.redIsBot)) {
        state.activeIds[picker.team] = picker.id;
      }

      // Diving try grounding on a grubber/bomb kick inside the opponent's in-goal!
      if ((picker.team === 0 && picker.x >= TRY_LINE_X) ||
          (picker.team === 1 && picker.x <= -TRY_LINE_X)) {
        registerTry(state, picker, emitEvent);
        return true;
      }
    }
    return false;
  }

  function stepBallPhysics(state, dt, emitEvent, conversionFlight) {
    const b = state.ball;
    if (b.ownerId !== -1) return;

    // Straight laser pass homing directly into the target teammate's hands!
    if (b.isPass && b.passTargetId > 0 && b.passTimer > 0) {
      b.passTimer -= dt;
      if (b.isForwardPass) {
        b.forwardPassTimer -= dt;
        if (b.forwardPassTimer <= 0) {
          const otherTeam = b.forwardPassTeam === 0 ? 1 : 0;
          setupScrum(state, otherTeam, b.forwardPassX, b.forwardPassZ, emitEvent, 'FORWARD PASS');
          return;
        }
      }
      const target = state.players.find((p) => p.id === b.passTargetId);
      if (target) {
        const dx = target.x - b.x;
        const dz = target.z - b.z;
        const d = Math.hypot(dx, dz) || 1;
        const spd = 28;
        b.vx = (dx / d) * spd;
        b.vz = (dz / d) * spd;
        b.vy = 0;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.y = 1.22;
        return;
      } else {
        b.passTargetId = -1;
      }
    }

    const prevX = b.x;
    b.vy -= GRAVITY * dt;

    const onGround = b.y <= BALL_RADIUS + 0.04;
    const drag = onGround ? Math.pow(0.30, dt) : Math.pow(0.84, dt);
    b.vx *= drag;
    b.vz *= drag;

    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;

    // Oval rugby ball slightly lively bounce!
    if (b.y < BALL_RADIUS) {
      b.y = BALL_RADIUS;
      if (b.vy < -2.4) {
        b.vy = -b.vy * 0.56;
        // Authentic subtle oval rugby bounce quirk on kicks
        if (b.isKick && !conversionFlight) {
          b.vz += (Math.random() - 0.5) * 2.8;
        }
      } else {
        b.vy = 0;
      }
    }

    // Check Open-Play Field Goal / Drop Goal (+1 pt) crossing opponent H-posts!
    if (!conversionFlight && b.isKick && b.y >= CROSSBAR_Y && Math.abs(b.z) < POST_HALF_Z - 0.25) {
      if (prevX < TRY_LINE_X && b.x >= TRY_LINE_X && state.lastTouchTeam === 0) {
        registerFieldGoal(state, 0, emitEvent);
        return;
      }
      if (prevX > -TRY_LINE_X && b.x <= -TRY_LINE_X && state.lastTouchTeam === 1) {
        registerFieldGoal(state, 1, emitEvent);
        return;
      }
    }

    // H-Post vertical upright collisions
    [-TRY_LINE_X, TRY_LINE_X].forEach((gx) => {
      [-POST_HALF_Z, POST_HALF_Z].forEach((pz) => {
        if (b.y < 11.5) {
          const dx = b.x - gx;
          const dz = b.z - pz;
          const d = Math.hypot(dx, dz);
          const minR = 0.22 + BALL_RADIUS;
          if (d > 0.001 && d < minR) {
            const nx = dx / d; const nz = dz / d;
            b.x = gx + nx * minR; b.z = pz + nz * minR;
            const dot = b.vx * nx + b.vz * nz;
            if (dot < 0) {
              b.vx -= 1.75 * dot * nx;
              b.vz -= 1.75 * dot * nz;
              emitEvent('post', { x: gx, y: b.y, z: pz });
            }
          }
        }
      });
    });

    // Check if a kicked ball goes out over the side of the stadium (touchline) -> SCRUM to the other team!
    if (!conversionFlight && b.isKick && Math.abs(b.z) >= PITCH_HALF_Z - 0.15) {
      const otherTeam = state.lastTouchTeam === 0 ? 1 : 0;
      setupScrum(state, otherTeam, b.x, b.z, emitEvent, 'KICKED INTO TOUCH');
      return;
    }

    // Keep loose ball inside arena boards
    const wallX = PITCH_HALF_X - BALL_RADIUS;
    const wallZ = PITCH_HALF_Z - BALL_RADIUS;
    if (b.z > wallZ) { b.z = wallZ; b.vz = -Math.abs(b.vz) * 0.65; }
    if (b.z < -wallZ) { b.z = -wallZ; b.vz = Math.abs(b.vz) * 0.65; }
    if (b.x > wallX) { b.x = wallX; b.vx = -Math.abs(b.vx) * 0.5; }
    if (b.x < -wallX) { b.x = -wallX; b.vx = Math.abs(b.vx) * 0.5; }
  }

  function registerTry(state, scorer, emitEvent) {
    const team = scorer.team;
    state.scores[team] += 4;
    state.stats.shots[team]++;
    state.lastGoalTeam = team;
    state.lastScorerName = scorer.name;
    state.lastScoreType = 'TRY! (+4 PTS)';
    state.ptbZ = scorer.z;
    state.phase = 'try_celebration';
    state.goalTimer = 2.1;
    scorer.diveTimer = 0.9;
    scorer.diveDir = 0;

    emitEvent('goal', {
      team,
      scorer: scorer.name + ' — TRY! (+4)',
      scores: state.scores.slice()
    });
  }

  function registerFieldGoal(state, team, emitEvent) {
    state.scores[team] += 1;
    state.stats.saves[team]++;
    state.lastGoalTeam = team;
    state.lastScorerName = team === 0 ? 'NZ DROP GOAL' : 'AUS DROP GOAL';
    state.lastScoreType = 'FIELD GOAL! (+1 PT)';
    state.phase = 'goal';
    state.goalTimer = 2.2;

    emitEvent('goal', {
      team,
      scorer: 'FIELD GOAL! (+1)',
      scores: state.scores.slice()
    });
  }

  return {
    PITCH_HALF_X,
    TRY_LINE_X,
    PITCH_HALF_Z,
    POST_HALF_Z,
    CROSSBAR_Y,
    BALL_RADIUS,
    createMatchState,
    resetPositionsForKickoff,
    switchActivePlayer,
    step
  };
})();
