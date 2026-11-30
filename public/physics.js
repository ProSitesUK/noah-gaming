// ============================================================================
// STRIKER 3D - 3D Football Physics, Match State, Controls & Rules Engine
// ============================================================================
window.GamePhysics = (function () {
  const PITCH_HALF_X = 42;
  const PITCH_HALF_Z = 26;
  const GOAL_HALF_Z = 5.5;
  const GOAL_HEIGHT = 3.8;
  const GOAL_DEPTH = 3.6;
  const PEN_BOX_X = 28.1;
  const PEN_BOX_Z = 14.6;
  const PEN_SPOT_X = 32.35;
  const BALL_RADIUS = 0.52;
  const PLAYER_RADIUS = 0.72;
  const GRAVITY = 26.5;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function createMatchState(config) {
    const cfg = Object.assign({
      mode: 'bot',         // 'bot' | 'local2p' | 'online_host' | 'online_client'
      format: 2,           // outfield players per team: 1, 2, or 3 (plus 1 GK each)
      botDifficulty: 'normal', // 'easy' | 'normal' | 'pro'
      durationSec: 180,    // 0 = first to 5 goals
      goalLimit: 0,        // >0 when first-to-N mode
      redIsBot: true,
      blueName: 'BARCELONA',
      redName: 'REAL MADRID'
    }, config || {});

    const state = {
      config: cfg,
      redIsBot: cfg.mode === 'bot' ? true : (cfg.mode === 'local2p' || cfg.mode === 'online_host' || cfg.mode === 'online_client' ? false : !!cfg.redIsBot),
      phase: 'countdown',  // 'countdown' | 'playing' | 'goal' | 'overtime_banner' | 'finished'
      countdown: 2.6,
      goalTimer: 0,
      timeRemaining: cfg.durationSec > 0 ? cfg.durationSec : 0,
      elapsed: 0,
      isOvertime: false,
      scores: [0, 0],
      lastGoalTeam: 0,
      lastScorerName: '',
      lastTouchTeam: 0,
      lastTouchPlayerId: -1,
      activeIds: [0, 0],
      ball: {
        x: 0, y: BALL_RADIUS, z: 0,
        vx: 0, vy: 0, vz: 0,
        spinY: 0,
        ownerId: -1,
        passTargetId: -1,
        passTimer: 0,
        rainbowTrail: 0,
        curveTrail: 0,
        curveType: '' // '' | 'finesse' | 'trivela'
      },
      players: [],
      referee: {
        x: 0, z: -13,
        vx: 0, vz: 0,
        facing: Math.PI / 2,
        cardTimer: 0
      },
      freeKick: {
        active: false,
        team: 0,
        kickerId: -1,
        x: 0, z: 0,
        readyTimer: 0,
        autoTimer: 0,
        offenderName: ''
      },
      penalty: {
        active: false,
        team: 0,
        kickerId: -1,
        gkId: -1,
        spotX: PEN_SPOT_X,
        goalX: PITCH_HALF_X,
        readyTimer: 0,
        autoTimer: 0,
        aimZ: 0,
        aimY: 1.65,
        kicked: false,
        willSave: false,
        gkTargetZ: 0,
        result: '',
        resultTimer: 0
      },
      stats: {
        shots: [0, 0],
        saves: [0, 0],
        tackles: [0, 0],
        possessionTime: [0.001, 0.001]
      },
      kickoffTeam: 0
    };

    buildRoster(state);
    resetPositionsForKickoff(state, 0);
    return state;
  }

  function buildRoster(state) {
    const fmt = clamp(state.config.format || 2, 1, 3);
    const players = [];
    let nextId = 1;

    const formations = {
      1: [
        { role: 'fwd', num: 9, label: 'STR', x: -11, z: 0 }
      ],
      2: [
        { role: 'fwd', num: 9, label: 'STR', x: -10, z: -4.5 },
        { role: 'mid', num: 10, label: 'MID', x: -20, z: 5.5 }
      ],
      3: [
        { role: 'fwd', num: 9, label: 'STR', x: -9, z: 0 },
        { role: 'wing', num: 7, label: 'WNG', x: -16, z: -10 },
        { role: 'def', num: 4, label: 'DEF', x: -23, z: 8 }
      ]
    };

    for (let team = 0; team <= 1; team++) {
      const sign = team === 0 ? 1 : -1;
      const slots = formations[fmt];
      slots.forEach((s, idx) => {
        players.push({
          id: nextId++,
          team,
          role: s.role,
          number: s.num,
          name: (team === 0 ? 'BARÇA #' : 'MADRID #') + s.num,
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
          rainbowTimer: 0,
          rainbowCooldown: 0,
          chopTimer: 0,
          chopCooldown: 0,
          chopDir: 1,
          stunTimer: 0,
          diveTimer: 0,
          diveDir: 0,
          aiDecisionTimer: idx * 0.08
        });
      });

      // Goalkeeper for each team
      players.push({
        id: nextId++,
        team,
        role: 'gk',
        number: 1,
        name: (team === 0 ? 'BARÇA GK' : 'MADRID GK'),
        homeX: -40.2 * sign,
        homeZ: 0,
        x: -40.2 * sign,
        z: 0,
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
        rainbowTimer: 0,
        rainbowCooldown: 0,
        chopTimer: 0,
        chopCooldown: 0,
        chopDir: 1,
        stunTimer: 0,
        diveTimer: 0,
        diveDir: 0,
        aiDecisionTimer: 0
      });
    }

    state.players = players;
    // Set initial active player per team to their striker (#9)
    const blueStr = players.find((p) => p.team === 0 && p.role !== 'gk');
    const redStr = players.find((p) => p.team === 1 && p.role !== 'gk');
    state.activeIds = [blueStr.id, redStr.id];
  }

  function resetPositionsForKickoff(state, kickoffTeam) {
    state.kickoffTeam = kickoffTeam;
    if (state.penalty) state.penalty.active = false;
    if (state.freeKick) state.freeKick.active = false;
    if (state.celebration) state.celebration.active = false;
    const b = state.ball;
    b.x = 0; b.y = BALL_RADIUS + 0.02; b.z = 0;
    b.vx = 0; b.vy = 0; b.vz = 0;
    b.spinY = 0;
    b.ownerId = -1;

    state.players.forEach((p) => {
      let tx = p.homeX;
      let tz = p.homeZ;
      if (p.role === 'fwd' && p.team === kickoffTeam) {
        tx = p.team === 0 ? -3.2 : 3.2;
        tz = 0;
      } else if (p.role === 'fwd') {
        tx = p.team === 0 ? -9.5 : 9.5;
        tz = 0;
      }
      p.x = tx;
      p.z = tz;
      p.vx = 0;
      p.vz = 0;
      p.facing = p.team === 0 ? 0 : Math.PI;
      p.stamina = 1.0;
      p.charge = 0;
      p.charging = false;
      p.kickCooldown = 0;
      p.kickAnim = 0;
      p.tackleTimer = 0;
      p.tackleCooldown = 0;
      p.rainbowTimer = 0;
      p.rainbowCooldown = 0;
      p.chopTimer = 0;
      p.chopCooldown = 0;
      p.stunTimer = 0;
      p.diveTimer = 0;
    });

    const blueStr = state.players.find((p) => p.team === 0 && p.role === 'fwd') || state.players.find((p) => p.team === 0 && p.role !== 'gk');
    const redStr = state.players.find((p) => p.team === 1 && p.role === 'fwd') || state.players.find((p) => p.team === 1 && p.role !== 'gk');
    if (blueStr) state.activeIds[0] = blueStr.id;
    if (redStr) state.activeIds[1] = redStr.id;

    if (state.referee) {
      state.referee.x = 0;
      state.referee.z = -12;
      state.referee.vx = 0;
      state.referee.vz = 0;
      state.referee.facing = Math.PI / 2;
      state.referee.cardTimer = 0;
    }
    if (state.freeKick) state.freeKick.active = false;
  }

  function updateReferee(state, dt) {
    const ref = state.referee;
    if (!ref) return;
    ref.cardTimer = Math.max(0, ref.cardTimer - dt);

    const b = state.ball;
    let tx, tz;
    if (state.phase === 'freekick' && state.freeKick && state.freeKick.active) {
      // Stand clearly to the side of the free kick spot watching the kicker & wall
      const sideZ = state.freeKick.z >= 0 ? -1 : 1;
      tx = clamp(state.freeKick.x, -34, 34);
      tz = clamp(state.freeKick.z + sideZ * 7.2, -23, 23);
    } else {
      // Classic referee diagonal positioning: stay ~11m off the ball and out of play
      const sideZ = b.z >= 0 ? -1 : 1;
      tx = clamp(b.x * 0.72, -35, 35);
      tz = clamp(b.z + sideZ * 11.5, -23, 23);
    }

    const dx = tx - ref.x;
    const dz = tz - ref.z;
    const dist = Math.hypot(dx, dz);
    const maxSpd = dist > 8 ? 10.5 : 7.2;
    if (dist > 0.6) {
      ref.vx += ((dx / dist) * maxSpd - ref.vx) * Math.min(1, dt * 6);
      ref.vz += ((dz / dist) * maxSpd - ref.vz) * Math.min(1, dt * 6);
    } else {
      ref.vx *= Math.pow(0.05, dt);
      ref.vz *= Math.pow(0.05, dt);
    }
    ref.x = clamp(ref.x + ref.vx * dt, -39, 39);
    ref.z = clamp(ref.z + ref.vz * dt, -24, 24);

    // Always face toward the ball / foul spot
    const lookX = b.x - ref.x;
    const lookZ = b.z - ref.z;
    if (Math.hypot(lookX, lookZ) > 0.2) {
      const targetAng = Math.atan2(lookZ, lookX);
      let diff = targetAng - ref.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      ref.facing += diff * Math.min(1, dt * 10);
    }
  }

  function setupFreeKick(state, fkTeam, foulX, foulZ, tackler, victim, emitEvent) {
    const fx = clamp(foulX, -(PITCH_HALF_X - 8), PITCH_HALF_X - 8);
    const fz = clamp(foulZ, -(PITCH_HALF_Z - 3.5), PITCH_HALF_Z - 3.5);
    const goalX = fkTeam === 0 ? PITCH_HALF_X : -PITCH_HALF_X;
    const toGoalX = goalX - fx;
    const toGoalZ = 0 - fz;
    const toGoalLen = Math.hypot(toGoalX, toGoalZ) || 1;
    const gnx = toGoalX / toGoalLen;
    const gnz = toGoalZ / toGoalLen;

    state.phase = 'freekick';
    state.freeKick = {
      active: true,
      team: fkTeam,
      kickerId: victim.id,
      x: fx,
      z: fz,
      readyTimer: 0.95,
      autoTimer: 6.5,
      offenderName: tackler ? tackler.name : 'OPPONENT'
    };

    // Place ball right on the foul spot
    state.ball.x = fx;
    state.ball.y = BALL_RADIUS + 0.02;
    state.ball.z = fz;
    state.ball.vx = 0; state.ball.vy = 0; state.ball.vz = 0;
    state.ball.spinY = 0;
    state.ball.ownerId = -1;

    // Reset player states
    state.players.forEach((p) => {
      p.vx = 0; p.vz = 0;
      p.tackleTimer = 0; p.stunTimer = 0; p.charge = 0; p.charging = false; p.kickCooldown = 0;
    });

    // Position the Free Kick taker right behind the ball aiming at the opponent's goal!
    const kicker = victim.role !== 'gk' ? victim : state.players.find((p) => p.team === fkTeam && p.role !== 'gk');
    if (kicker) {
      kicker.x = clamp(fx - gnx * 1.45, -(PITCH_HALF_X - 1.5), PITCH_HALF_X - 1.5);
      kicker.z = clamp(fz - gnz * 1.45, -(PITCH_HALF_Z - 1.5), PITCH_HALF_Z - 1.5);
      kicker.facing = Math.atan2(gnz, gnx);
      state.freeKick.kickerId = kicker.id;
      state.activeIds[fkTeam] = kicker.id;
    }

    // Spread kicking team's teammates into dangerous supporting runs
    const fkMates = state.players.filter((p) => p.team === fkTeam && p.role !== 'gk' && p.id !== (kicker && kicker.id));
    fkMates.forEach((m, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      m.x = clamp(fx + gnx * 9.5, -(PITCH_HALF_X - 5), PITCH_HALF_X - 5);
      m.z = clamp(fz + side * 8.5, -(PITCH_HALF_Z - 3), PITCH_HALF_Z - 3);
      m.facing = Math.atan2(gnz, gnx);
    });

    // Offending team forms a 10-yard Defensive Wall between the ball and their goal!
    const defOutfield = state.players.filter((p) => p.team !== fkTeam && p.role !== 'gk');
    const wallDist = Math.min(9.5, toGoalLen * 0.52);
    const perpX = -gnz;
    const perpZ = gnx;
    defOutfield.forEach((d, idx) => {
      const offset = (idx - (defOutfield.length - 1) / 2) * 1.65;
      d.x = clamp(fx + gnx * wallDist + perpX * offset, -(PITCH_HALF_X - 3), PITCH_HALF_X - 3);
      d.z = clamp(fz + gnz * wallDist + perpZ * offset, -(PITCH_HALF_Z - 2), PITCH_HALF_Z - 2);
      d.facing = Math.atan2(-gnz, -gnx);
    });
    if (defOutfield[0]) state.activeIds[fkTeam === 0 ? 1 : 0] = defOutfield[0].id;

    // Referee rushes near the spot and brandishes a Yellow Card!
    if (state.referee) {
      const sideZ = fz >= 0 ? -1 : 1;
      state.referee.x = clamp(fx - gnx * 2.5, -36, 36);
      state.referee.z = clamp(fz + sideZ * 6.5, -23, 23);
      state.referee.facing = Math.atan2(fz - state.referee.z, fx - state.referee.x);
      state.referee.cardTimer = 2.6;
    }

    emitEvent('foul', {
      team: fkTeam,
      offender: tackler ? tackler.name : 'OPPONENT'
    });
    emitEvent('whistle', { long: true });
  }

  function isInsideDefendingPenaltyBox(defendingTeam, x, z) {
    if (Math.abs(z) > PEN_BOX_Z) return false;
    return defendingTeam === 0 ? (x <= -PEN_BOX_X) : (x >= PEN_BOX_X);
  }

  function setupPenaltyKick(state, penTeam, tackler, victim, emitEvent) {
    const attackDir = penTeam === 0 ? 1 : -1;
    const spotX = attackDir * PEN_SPOT_X;
    const goalX = attackDir * PITCH_HALF_X;
    const defTeam = penTeam === 0 ? 1 : 0;

    state.phase = 'penalty';
    if (state.freeKick) state.freeKick.active = false;

    const kicker = (victim && victim.role !== 'gk')
      ? victim
      : state.players.find((p) => p.team === penTeam && p.role !== 'gk');
    const gk = state.players.find((p) => p.team === defTeam && p.role === 'gk');

    state.penalty = {
      active: true,
      team: penTeam,
      kickerId: kicker ? kicker.id : -1,
      gkId: gk ? gk.id : -1,
      spotX,
      goalX,
      readyTimer: 1.15,
      autoTimer: 10.0,
      aimZ: 0,
      aimY: 1.65,
      kicked: false,
      willSave: false,
      gkTargetZ: 0,
      result: '',
      resultTimer: 0
    };

    // Place ball directly on the painted penalty spot
    state.ball.x = spotX;
    state.ball.y = BALL_RADIUS + 0.02;
    state.ball.z = 0;
    state.ball.vx = 0; state.ball.vy = 0; state.ball.vz = 0;
    state.ball.spinY = 0;
    state.ball.ownerId = -1;
    state.ball.passTargetId = -1;
    state.ball.passTimer = 0;
    state.ball.rainbowTrail = 0;
    state.ball.curveTrail = 0;
    state.ball.curveType = '';
    state.ball.gkRollDone = false;

    // Reset all player motion & timers
    state.players.forEach((p) => {
      p.vx = 0; p.vz = 0;
      p.tackleTimer = 0; p.stunTimer = 0; p.charge = 0; p.charging = false;
      p.kickCooldown = 0; p.diveTimer = 0; p.rainbowTimer = 0; p.chopTimer = 0;
    });

    // Position penalty taker behind the spot facing goal
    if (kicker) {
      kicker.x = spotX - attackDir * 2.35;
      kicker.z = 0;
      kicker.facing = penTeam === 0 ? 0 : Math.PI;
      state.activeIds[penTeam] = kicker.id;
    }

    // Position defending goalkeeper centered on the goal line
    if (gk) {
      gk.x = goalX - attackDir * 0.9;
      gk.z = 0;
      gk.facing = penTeam === 0 ? Math.PI : 0;
    }

    // Line up all other outfield players cleanly outside the penalty box
    const others = state.players.filter((p) => p.id !== (kicker && kicker.id) && p.id !== (gk && gk.id));
    others.forEach((p, idx) => {
      if (p.role === 'gk') {
        p.x = -attackDir * (PITCH_HALF_X - 2.2);
        p.z = 0;
        p.facing = penTeam === 0 ? 0 : Math.PI;
      } else {
        const spread = (idx - (others.length - 1) / 2) * 3.4;
        p.x = attackDir * (PEN_BOX_X - 2.2);
        p.z = clamp(spread, -11, 11);
        p.facing = penTeam === 0 ? 0 : Math.PI;
      }
    });

    // Referee stands near edge of box flashing Yellow Card!
    if (state.referee) {
      state.referee.x = attackDir * (PEN_BOX_X - 0.5);
      state.referee.z = -11.5;
      state.referee.vx = 0;
      state.referee.vz = 0;
      state.referee.facing = Math.atan2(0 - state.referee.z, spotX - state.referee.x);
      state.referee.cardTimer = 2.8;
    }

    emitEvent('penalty', {
      team: penTeam,
      offender: tackler ? tackler.name : 'OPPONENT'
    });
    emitEvent('whistle', { long: true });
  }

  function firePenaltyKick(state, pen, kicker, gk, emitEvent) {
    const attackDir = pen.team === 0 ? 1 : -1;
    const b = state.ball;

    pen.kicked = true;
    // Exact 50/50 Goalkeeper save probability!
    pen.willSave = Math.random() < 0.50;

    const targetZ = clamp(pen.aimZ, -(GOAL_HALF_Z - 0.45), GOAL_HALF_Z - 0.45);
    const targetY = clamp(pen.aimY, 0.45, GOAL_HEIGHT - 0.35);
    const flightTime = 0.44;

    b.x = pen.spotX;
    b.y = BALL_RADIUS + 0.02;
    b.z = 0;
    b.vx = (pen.goalX - pen.spotX) / flightTime;
    b.vz = targetZ / flightTime;
    b.vy = (targetY - BALL_RADIUS + 0.5 * GRAVITY * flightTime * flightTime) / flightTime;
    b.spinY = 0;
    b.ownerId = -1;
    b.curveTrail = 0.65;
    b.curveType = 'finesse';

    if (kicker) {
      kicker.x = pen.spotX - attackDir * 0.65;
      kicker.facing = Math.atan2(targetZ, pen.goalX - pen.spotX);
      kicker.kickAnim = 0.35;
      state.lastTouchPlayerId = kicker.id;
    }
    state.lastTouchTeam = pen.team;
    state.stats.shots[pen.team]++;

    if (gk) {
      if (pen.willSave) {
        // Keeper reads the shot and dives straight into its path!
        pen.gkTargetZ = clamp(targetZ * 0.94, -(GOAL_HALF_Z - 0.55), GOAL_HALF_Z - 0.55);
        gk.diveDir = targetZ >= 0 ? 1 : -1;
        gk.diveTimer = 0.68;
      } else {
        // Keeper guesses the wrong side so your aimed shot rockets into the net!
        const wrongDir = targetZ >= 0 ? -1 : 1;
        pen.gkTargetZ = wrongDir * (2.6 + Math.random() * 1.9);
        gk.diveDir = wrongDir;
        gk.diveTimer = 0.68;
      }
    }

    emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: 0.95 });
  }

  function switchActivePlayer(state, team, preferClosest = true) {
    const outfield = state.players.filter((p) => p.team === team && p.role !== 'gk');
    if (outfield.length === 0) return;
    const curId = state.activeIds[team];
    const curIsOutfield = outfield.some((p) => p.id === curId);
    if (outfield.length === 1 && curIsOutfield) return;
    const b = state.ball;

    if (preferClosest) {
      let best = null;
      let bestDist = Infinity;
      outfield.forEach((p) => {
        if (p.id === curId) return;
        const d = Math.hypot(p.x - b.x, p.z - b.z);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      });
      if (best) {
        state.activeIds[team] = best.id;
        return;
      }
    }
    const idx = outfield.findIndex((p) => p.id === curId);
    state.activeIds[team] = outfield[(idx + 1) % outfield.length].id;
  }

  function findPassTarget(state, passer) {
    // Allow passing to outfield teammates OR passing back to your own Goalkeeper!
    const mates = state.players.filter((p) => p.team === passer.team && p.id !== passer.id);
    if (mates.length === 0) return null;
    const fx = Math.cos(passer.facing);
    const fz = Math.sin(passer.facing);
    const isHumanPasser = (passer.team === 0 && !state.isMenuDemo) || (passer.team === 1 && !state.redIsBot);

    let best = null;
    let bestScore = -Infinity;
    mates.forEach((m) => {
      const dx = m.x - passer.x;
      const dz = m.z - passer.z;
      const dist = Math.hypot(dx, dz) || 1;
      const align = (dx * fx + dz * fz) / dist;
      // Only target GK when explicitly aiming back toward your goalkeeper (align > 0.45)!
      if (m.role === 'gk') {
        if (!isHumanPasser || align < 0.45) return;
      }
      const gkAdjust = m.role === 'gk' ? -0.15 : 0.2;
      const score = align * 2.2 - Math.abs(dist - 16) * 0.04 + gkAdjust;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    });
    return best;
  }

  function executeShot(state, p, power, emitEvent, shotStyle) {
    const b = state.ball;
    const dist = Math.hypot(b.x - p.x, b.z - p.z);
    if (dist > 2.45 || b.y > 2.6) return false;

    const style = shotStyle === 'finesse' || shotStyle === 'trivela' ? shotStyle : 'normal';
    const attackDir = p.team === 0 ? 1 : -1;
    const goalX = p.team === 0 ? PITCH_HALF_X : -PITCH_HALF_X;
    let dirX = Math.cos(p.facing);
    let dirZ = Math.sin(p.facing);

    const pwr = clamp(power, 0.25, 1.0);
    let speed = 17.5 + pwr * 21.0;
    let loft = 2.4 + pwr * 8.2;
    let spinY = (dirX * p.vz - dirZ * p.vx) * 0.12;

    if (style === 'finesse' || style === 'trivela') {
      // Far corner relative to player's wing
      const farSide = p.z >= 0 ? -1 : 1;
      // Finesse bends INWARD toward far corner; Trivela whips violently in the OPPOSITE outside-boot curve!
      const curveSign = style === 'finesse' ? farSide : -farSide;
      const targetCornerZ = (style === 'finesse' ? farSide : -farSide * 0.72) * (GOAL_HALF_Z - 1.05);
      // Aim initially wide of the corner so the Magnus banana curl bends straight into the top corner!
      const preCurveOffset = -curveSign * (style === 'trivela' ? 5.8 : 4.6);
      const aimX = goalX - b.x;
      const aimZ = (targetCornerZ + preCurveOffset) - b.z;
      const aimLen = Math.hypot(aimX, aimZ) || 1;
      const gnx = aimX / aimLen;
      const gnz = aimZ / aimLen;

      // Strong curve-shot aim assist toward the bending lane
      const assist = (dirX * attackDir > 0.15) ? 0.78 : 0.25;
      dirX = dirX * (1 - assist) + gnx * assist;
      dirZ = dirZ * (1 - assist) + gnz * assist;
      const len = Math.hypot(dirX, dirZ) || 1;
      dirX /= len;
      dirZ /= len;

      if (style === 'finesse') {
        speed = 21.5 + pwr * 12.5; // Silky placed speed for maximum curve time
        loft = 4.6 + pwr * 5.2;
        spinY = curveSign * attackDir * 5.8;
      } else {
        speed = 25.0 + pwr * 14.5; // Whipped outside-of-the-boot trivela rocket!
        loft = 4.2 + pwr * 5.8;
        spinY = curveSign * attackDir * 7.4;
      }
      b.curveTrail = 1.05;
      b.curveType = style;
      state.stats.shots[p.team]++;
    } else {
      // Subtle smart aim assist for normal shots
      const toGoalX = goalX - b.x;
      const toGoalZ = clamp(p.z * 0.35 + Math.sin(p.facing) * 3.5, -GOAL_HALF_Z + 0.9, GOAL_HALF_Z - 0.9) - b.z;
      const toGoalLen = Math.hypot(toGoalX, toGoalZ) || 1;
      const gnx = toGoalX / toGoalLen;
      const gnz = toGoalZ / toGoalLen;
      const dotGoal = dirX * gnx + dirZ * gnz;

      if (dotGoal > 0.42) {
        const assist = 0.34;
        dirX = dirX * (1 - assist) + gnx * assist;
        dirZ = dirZ * (1 - assist) + gnz * assist;
        const len = Math.hypot(dirX, dirZ) || 1;
        dirX /= len;
        dirZ /= len;
      }
      if (dotGoal > 0.35 && ((p.team === 0 && b.x > -8) || (p.team === 1 && b.x < 8))) {
        state.stats.shots[p.team]++;
      }
      b.curveTrail = 0;
      b.curveType = '';
    }

    b.vx = dirX * speed + p.vx * 0.18;
    b.vz = dirZ * speed + p.vz * 0.18;
    b.vy = loft;
    b.spinY = spinY;
    b.ownerId = -1;
    b.passTargetId = -1;
    b.passTimer = 0;
    b.gkRollDone = false;

    p.kickCooldown = 0.28;
    p.kickAnim = 0.24;
    state.lastTouchTeam = p.team;
    state.lastTouchPlayerId = p.id;

    // If the human just kicked/cleared with their Goalkeeper, automatically switch back to an outfield player!
    if (p.role === 'gk' && state.activeIds[p.team] === p.id) {
      switchActivePlayer(state, p.team, true);
    }

    if (style === 'finesse' || style === 'trivela') {
      emitEvent(style, { x: b.x, y: b.y, z: b.z, power: pwr });
    } else {
      emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: pwr });
    }
    return true;
  }

  function executePassOrLob(state, p, emitEvent) {
    const b = state.ball;
    const dist = Math.hypot(b.x - p.x, b.z - p.z);
    if (dist > 2.45 || b.y > 2.4) return false;

    const target = findPassTarget(state, p);
    if (target) {
      // Crisp pass locked straight to the target teammate!
      const dx = target.x - b.x;
      const dz = target.z - b.z;
      const d = Math.hypot(dx, dz) || 1;
      const spd = 25;
      b.vx = (dx / d) * spd;
      b.vz = (dz / d) * spd;
      b.vy = 0.6;
      b.spinY = 0;
      b.ownerId = -1;
      b.passTargetId = target.id;
      b.passTimer = 1.1;

      p.facing = Math.atan2(dz, dx);
      p.kickCooldown = 0.28;
      p.kickAnim = 0.18;
      state.lastTouchTeam = p.team;
      state.lastTouchPlayerId = p.id;

      // Auto-switch human control to receiving teammate!
      if (state.activeIds[p.team] === p.id) {
        state.activeIds[p.team] = target.id;
      }

      emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: 0.45 });
      return true;
    } else {
      // In 1v1: perform a clever lob/chip shot!
      const dirX = Math.cos(p.facing);
      const dirZ = Math.sin(p.facing);
      b.vx = dirX * 18.5 + p.vx * 0.25;
      b.vz = dirZ * 18.5 + p.vz * 0.25;
      b.vy = 11.2;
      b.ownerId = -1;
      p.kickCooldown = 0.28;
      p.kickAnim = 0.2;
      state.lastTouchTeam = p.team;
      state.lastTouchPlayerId = p.id;
      emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: 0.55 });
      return true;
    }
  }

  function executeTackle(state, p, emitEvent) {
    if (p.tackleCooldown > 0 || p.tackleTimer > 0 || p.stunTimer > 0) return false;
    p.tackleTimer = 0.28;
    p.tackleCooldown = 0.92;
    const speed = 18.5;
    p.vx = Math.cos(p.facing) * speed;
    p.vz = Math.sin(p.facing) * speed;
    p.stamina = Math.max(0, p.stamina - 0.16);
    emitEvent('tackle', { x: p.x, z: p.z });
    return true;
  }

  function executeRainbowFlick(state, p, emitEvent) {
    if (p.role === 'gk' || p.rainbowCooldown > 0 || p.rainbowTimer > 0 || p.stunTimer > 0 || p.tackleTimer > 0) return false;
    const b = state.ball;
    const dist = Math.hypot(b.x - p.x, b.z - p.z);
    if (dist > 2.55 || b.y > 2.3) return false;

    const dirX = Math.cos(p.facing);
    const dirZ = Math.sin(p.facing);

    // Untackleable invulnerability window while flicking over defenders!
    p.rainbowTimer = 0.72;
    p.rainbowCooldown = 1.8;
    p.kickCooldown = 0.34;
    p.stamina = Math.max(0, p.stamina - 0.14);

    // Agile forward burst through/over incoming defenders
    p.vx = dirX * 14.0;
    p.vz = dirZ * 14.0;

    // Flick the ball high up and over the player's own head in a rainbow arc ahead!
    b.x = p.x - dirX * 0.2;
    b.z = p.z - dirZ * 0.2;
    b.y = 0.92;
    b.vx = dirX * 13.8;
    b.vz = dirZ * 13.8;
    b.vy = 11.4;
    b.spinY = 0;
    b.ownerId = -1;
    b.passTargetId = -1;
    b.passTimer = 0;
    b.gkRollDone = false;
    b.rainbowTrail = 0.85;

    state.lastTouchTeam = p.team;
    state.lastTouchPlayerId = p.id;
    emitEvent('rainbow', { x: p.x, y: 1.2, z: p.z });
    return true;
  }

  function executeRonaldoChop(state, p, emitEvent) {
    if (p.role === 'gk' || p.chopCooldown > 0 || p.chopTimer > 0 || p.stunTimer > 0 || p.tackleTimer > 0) return false;
    const b = state.ball;
    const dist = Math.hypot(b.x - p.x, b.z - p.z);
    if (dist > 2.45 || b.y > 2.2) return false;

    // Pick smart cut side: cut away from closest opponent, or cut inside toward goal from the wing!
    const fx = Math.cos(p.facing);
    const fz = Math.sin(p.facing);
    let side = 0;

    let nearOpp = null;
    let nearDist = 9.0;
    state.players.forEach((o) => {
      if (o.team === p.team) return;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < nearDist) {
        nearDist = d;
        nearOpp = o;
      }
    });

    if (nearOpp) {
      // Cross product of facing and vector to defender -> chop to the opposite side!
      const cross = fx * (nearOpp.z - p.z) - fz * (nearOpp.x - p.x);
      side = cross >= 0 ? -1 : 1;
    } else if (Math.abs(p.z) > 6) {
      // Cut sharply inside toward the middle/goal!
      const toCenterZ = -p.z;
      const cross = fx * toCenterZ;
      side = cross >= 0 ? 1 : -1;
    } else {
      side = (p.chopDir || 1) * -1;
    }

    const cutAngle = p.facing + side * 1.12; // ~64° razor-sharp Ronaldo Chop cut!
    const cx = Math.cos(cutAngle);
    const cz = Math.sin(cutAngle);

    p.chopTimer = 0.42;
    p.chopCooldown = 1.2;
    p.chopDir = side;
    p.facing = cutAngle;
    p.kickCooldown = 0.16;
    p.stamina = Math.max(0, p.stamina - 0.11);

    // Explosive lateral acceleration onto the cut path
    p.vx = cx * 15.6;
    p.vz = cz * 15.6;

    // Tight behind-the-heel chop touch staying right in front of the player's new stride!
    b.x = p.x + cx * 1.05;
    b.z = p.z + cz * 1.05;
    b.y = BALL_RADIUS + 0.12;
    b.vx = cx * 15.2;
    b.vz = cz * 15.2;
    b.vy = 1.4;
    b.spinY = side * 2.2;
    b.ownerId = -1;
    b.passTargetId = -1;
    b.passTimer = 0;
    b.gkRollDone = false;

    state.lastTouchTeam = p.team;
    state.lastTouchPlayerId = p.id;
    emitEvent('chop', { x: p.x, y: 0.35, z: p.z, side });
    return true;
  }

  function step(state, dt, inputs, emitEvent) {
    emitEvent = emitEvent || function () {};
    const stepDt = Math.min(dt, 0.033);

    // Phase handling
    if (state.phase === 'countdown') {
      const prevCeil = Math.ceil(state.countdown);
      state.countdown -= stepDt;
      const newCeil = Math.ceil(state.countdown);
      if (newCeil < prevCeil && newCeil >= 1) {
        emitEvent('beep', { high: false });
      }
      if (state.countdown <= 0) {
        state.phase = 'playing';
        emitEvent('whistle', { long: false });
      }
      return;
    }

    if (state.phase === 'penalty') {
      updateReferee(state, stepDt);
      const pen = state.penalty;
      const kicker = state.players.find((p) => p.id === pen.kickerId);
      const gk = state.players.find((p) => p.id === pen.gkId);
      const attackDir = pen.team === 0 ? 1 : -1;

      if (!pen.kicked) {
        pen.readyTimer = Math.max(0, pen.readyTimer - stepDt);
        pen.autoTimer = Math.max(0, pen.autoTimer - stepDt);

        const isBotKicker = (pen.team === 1 && state.redIsBot) || state.isMenuDemo;
        if (isBotKicker) {
          if (pen.readyTimer <= 0) {
            // Bot sweeps its aim target smoothly toward a chosen corner then shoots
            if (!pen._botTargetSet) {
              pen._botTargetSet = true;
              pen._botAimZ = (Math.random() < 0.5 ? -1 : 1) * (2.2 + Math.random() * 2.4);
              pen._botAimY = 0.7 + Math.random() * 2.3;
            }
            pen.aimZ += (pen._botAimZ - pen.aimZ) * Math.min(1, stepDt * 5);
            pen.aimY += (pen._botAimY - pen.aimY) * Math.min(1, stepDt * 5);
            if (pen.autoTimer <= 8.85) {
              firePenaltyKick(state, pen, kicker, gk, emitEvent);
            }
          }
          return;
        }

        // Human Penalty Aiming: Mouse circle tracks directly inside the goal net!
        let inp = inputs[pen.team] || { mx: 0, mz: 0 };
        if (state.slotToPlayerId && inputs && inputs.bySlot && kicker) {
          const slotEntry = Object.entries(state.slotToPlayerId).find(([, pid]) => pid === kicker.id);
          if (slotEntry && inputs.bySlot[slotEntry[0]]) inp = inputs.bySlot[slotEntry[0]];
        }

        if (inp.penAimZ !== undefined && inp.penAimY !== undefined) {
          pen.aimZ = clamp(inp.penAimZ, -(GOAL_HALF_Z - 0.45), GOAL_HALF_Z - 0.45);
          pen.aimY = clamp(inp.penAimY, 0.45, GOAL_HEIGHT - 0.35);
        } else if (Math.abs(inp.mx || 0) > 0.1 || Math.abs(inp.mz || 0) > 0.1) {
          // Keyboard / gamepad fallback aiming
          pen.aimZ = clamp(pen.aimZ + (inp.mz || 0) * stepDt * 6.5, -(GOAL_HALF_Z - 0.45), GOAL_HALF_Z - 0.45);
          pen.aimY = clamp(pen.aimY + (inp.mx || 0) * attackDir * stepDt * 4.5, 0.45, GOAL_HEIGHT - 0.35);
        }

        if (kicker) {
          kicker.facing = Math.atan2(pen.aimZ, pen.goalX - pen.spotX);
        }

        if (pen.readyTimer <= 0 && (inp.penShootPressed || inp.shootReleased || inp.passPressed || pen.autoTimer <= 0)) {
          firePenaltyKick(state, pen, kicker, gk, emitEvent);
        }
        return;
      }

      // Ball is in flight after penalty strike!
      if (kicker) kicker.kickAnim = Math.max(0, kicker.kickAnim - stepDt);
      if (gk) {
        gk.diveTimer = Math.max(0, gk.diveTimer - stepDt);
        gk.z += (pen.gkTargetZ - gk.z) * Math.min(1, stepDt * 9.0);
      }

      const b = state.ball;
      b.curveTrail = Math.max(0, (b.curveTrail || 0) - stepDt);
      b.vy -= GRAVITY * stepDt;
      b.x += b.vx * stepDt;
      b.y += b.vy * stepDt;
      b.z += b.vz * stepDt;
      if (b.y < BALL_RADIUS) {
        b.y = BALL_RADIUS;
        b.vy = b.vy < -2 ? -b.vy * 0.55 : 0;
      }

      if (!pen.result) {
        const gkLineX = pen.goalX - attackDir * 1.15;
        const reachedGkLine = attackDir > 0 ? (b.x >= gkLineX) : (b.x <= gkLineX);
        const crossedGoalLine = attackDir > 0 ? (b.x >= pen.goalX + 0.15) : (b.x <= pen.goalX - 0.15);

        if (pen.willSave && reachedGkLine) {
          pen.result = 'SAVED';
          pen.resultTimer = 1.85;
          if (gk) state.stats.saves[gk.team]++;
          b.x = gkLineX;
          b.vx = -attackDir * 11.5;
          b.vy = 5.4;
          b.vz = (pen.aimZ >= 0 ? 1 : -1) * 6.5;
          emitEvent('penalty_save', { team: gk ? gk.team : (pen.team === 0 ? 1 : 0) });
          emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: 0.78 });
          emitEvent('whistle', { long: false });
          return;
        }

        if (!pen.willSave && crossedGoalLine) {
          pen.result = 'GOAL';
          pen.active = false;
          registerGoal(state, pen.team, emitEvent);
          return;
        }
      } else if (pen.result === 'SAVED') {
        pen.resultTimer -= stepDt;
        if (pen.resultTimer <= 0) {
          pen.active = false;
          resetPositionsForKickoff(state, pen.team === 0 ? 1 : 0);
          state.phase = 'countdown';
          state.countdown = 1.25;
        }
      }
      return;
    }

    if (state.phase === 'freekick') {
      updateReferee(state, stepDt);
      const fk = state.freeKick;
      fk.readyTimer = Math.max(0, fk.readyTimer - stepDt);
      fk.autoTimer = Math.max(0, fk.autoTimer - stepDt);

      const kicker = state.players.find((p) => p.id === fk.kickerId);
      if (!kicker) {
        fk.active = false;
        state.phase = 'playing';
        return;
      }

      if (fk.readyTimer > 0) return;

      const isBotKicker = (fk.team === 1 && state.redIsBot) || state.isMenuDemo;
      if (isBotKicker) {
        if (fk.autoTimer < 5.7) {
          const goalX = fk.team === 0 ? PITCH_HALF_X : -PITCH_HALF_X;
          const aimZ = (Math.random() < 0.5 ? -1 : 1) * (GOAL_HALF_Z - 1.3);
          kicker.facing = Math.atan2(aimZ - fk.z, goalX - fk.x);
          const distToGoal = Math.hypot(goalX - fk.x, -fk.z);
          if (distToGoal < 33) {
            executeShot(state, kicker, clamp(0.62 + distToGoal * 0.008, 0.65, 0.92), emitEvent);
          } else {
            executePassOrLob(state, kicker, emitEvent);
          }
          fk.active = false;
          state.phase = 'playing';
        }
        return;
      }

      // Human Free Kick Controls: Aim with movement keys, Shoot (Space/Enter) or Pass (F//)
      let inp = inputs[fk.team] || { mx: 0, mz: 0 };
      if (state.slotToPlayerId && inputs && inputs.bySlot) {
        const slotEntry = Object.entries(state.slotToPlayerId).find(([, pid]) => pid === kicker.id);
        if (slotEntry && inputs.bySlot[slotEntry[0]]) inp = inputs.bySlot[slotEntry[0]];
      }
      if (Math.hypot(inp.mx || 0, inp.mz || 0) > 0.15) {
        const targetAng = Math.atan2(inp.mz, inp.mx);
        let diff = targetAng - kicker.facing;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        kicker.facing += diff * Math.min(1, stepDt * 6);
        kicker.x = clamp(fk.x - Math.cos(kicker.facing) * 1.45, -(PITCH_HALF_X - 1.5), PITCH_HALF_X - 1.5);
        kicker.z = clamp(fk.z - Math.sin(kicker.facing) * 1.45, -(PITCH_HALF_Z - 1.5), PITCH_HALF_Z - 1.5);
      }

      if (inp.trivelaPressed) {
        const pwr = Math.max(0.76, kicker.charge);
        kicker.charging = false;
        kicker.charge = 0;
        executeShot(state, kicker, pwr, emitEvent, 'trivela');
        fk.active = false;
        state.phase = 'playing';
      } else if (inp.finessePressed && (inp.shootHeld || kicker.charging)) {
        const pwr = Math.max(0.64, kicker.charge);
        kicker.charging = false;
        kicker.charge = 0;
        executeShot(state, kicker, pwr, emitEvent, 'finesse');
        fk.active = false;
        state.phase = 'playing';
      } else if (inp.shootHeld) {
        kicker.charging = true;
        kicker.charge = Math.min(1, kicker.charge + stepDt * 1.55);
      } else if (inp.shootReleased || (kicker.charging && !inp.shootHeld) || fk.autoTimer <= 0) {
        const pwr = Math.max(0.45, kicker.charge);
        kicker.charging = false;
        kicker.charge = 0;
        const style = inp.finesseHeld ? 'finesse' : (inp.trivelaHeld ? 'trivela' : 'normal');
        executeShot(state, kicker, pwr, emitEvent, style);
        fk.active = false;
        state.phase = 'playing';
      } else if (inp.passPressed) {
        kicker.charging = false;
        kicker.charge = 0;
        executePassOrLob(state, kicker, emitEvent);
        fk.active = false;
        state.phase = 'playing';
      }
      return;
    }

    if (state.phase === 'goal') {
      updateReferee(state, stepDt);
      state.goalTimer -= stepDt;
      // Continue light ball physics inside the net for visual realism
      stepBallPhysics(state, stepDt, emitEvent, true);

      // Animate scorer sprinting to the nearest corner flag + teammates mobbing them!
      const cel = state.celebration;
      if (cel && cel.active) {
        cel.timer = (cel.timer || 0) + stepDt;
        const scorer = state.players.find((p) => p.id === cel.scorerId);
        state.players.forEach((p) => {
          if (p.id === cel.scorerId) {
            const dx = cel.flagX - p.x;
            const dz = cel.flagZ - p.z;
            const dist = Math.hypot(dx, dz);
            if (!cel.arrived && dist > 2.3) {
              const spd = 13.8;
              p.vx = (dx / dist) * spd;
              p.vz = (dz / dist) * spd;
              p.x += p.vx * stepDt;
              p.z += p.vz * stepDt;
              p.facing = Math.atan2(dz, dx);
            } else {
              if (!cel.arrived) {
                cel.arrived = true;
                cel.arriveTime = cel.timer;
              }
              if (cel.style === 0 && dist > 0.75) {
                // Knee-slide glide smoothly right up to the corner flag!
                const glide = Math.max(0, 7.5 * (1 - Math.min(1, (cel.timer - cel.arriveTime) / 0.85)));
                p.vx = (dx / (dist || 1)) * glide;
                p.vz = (dz / (dist || 1)) * glide;
                p.x += p.vx * stepDt;
                p.z += p.vz * stepDt;
              } else {
                p.vx *= 0.82;
                p.vz *= 0.82;
                // Face the roaring stadium crowd at the corner!
                p.facing = Math.atan2(cel.flagZ >= 0 ? 1 : -1, cel.flagX >= 0 ? 1 : -1);
              }
            }
            clampPlayerToPitch(p);
          } else if (p.team === cel.team && p.role !== 'gk' && scorer) {
            // Teammates sprint after the scorer to celebrate at the corner flag!
            const tx = cel.flagX - Math.sign(cel.flagX) * 3.8;
            const tz = cel.flagZ - Math.sign(cel.flagZ) * 3.2;
            const dx = tx - p.x;
            const dz = tz - p.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 2.4) {
              const spd = 11.4;
              p.vx = (dx / dist) * spd;
              p.vz = (dz / dist) * spd;
              p.x += p.vx * stepDt;
              p.z += p.vz * stepDt;
              p.facing = Math.atan2(dz, dx);
              clampPlayerToPitch(p);
            } else {
              p.vx *= 0.85;
              p.vz *= 0.85;
              p.facing = Math.atan2(scorer.z - p.z, scorer.x - p.x);
            }
          } else {
            // Conceding team slows to a dejected stop
            p.vx *= 0.86;
            p.vz *= 0.86;
          }
        });
      }

      if (state.goalTimer <= 0) {
        if (state.celebration) state.celebration.active = false;
        // Check win conditions (goal limit or golden goal overtime)
        const gl = state.config.goalLimit;
        if (state.isOvertime || (gl > 0 && (state.scores[0] >= gl || state.scores[1] >= gl))) {
          state.phase = 'finished';
          emitEvent('whistle', { long: true });
          return;
        }
        // Kickoff goes to team that conceded
        resetPositionsForKickoff(state, state.lastGoalTeam === 0 ? 1 : 0);
        state.phase = 'countdown';
        state.countdown = 1.6;
      }
      return;
    }

    if (state.phase === 'finished') {
      return;
    }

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

    // Handle Switch Requests for Human Teams
    [0, 1].forEach((team) => {
      const inp = inputs[team];
      if (!inp) return;
      if (team === 1 && state.redIsBot) return;
      if (inp.switchPressed) {
        switchActivePlayer(state, team, true);
      }
    });

    // Update each player (Human or AI)
    state.ball.rainbowTrail = Math.max(0, (state.ball.rainbowTrail || 0) - stepDt);
    state.ball.curveTrail = Math.max(0, (state.ball.curveTrail || 0) - stepDt);
    state.players.forEach((p) => {
      p.kickCooldown = Math.max(0, p.kickCooldown - stepDt);
      p.kickAnim = Math.max(0, p.kickAnim - stepDt);
      p.tackleCooldown = Math.max(0, p.tackleCooldown - stepDt);
      p.rainbowTimer = Math.max(0, (p.rainbowTimer || 0) - stepDt);
      p.rainbowCooldown = Math.max(0, (p.rainbowCooldown || 0) - stepDt);
      p.chopTimer = Math.max(0, (p.chopTimer || 0) - stepDt);
      p.chopCooldown = Math.max(0, (p.chopCooldown || 0) - stepDt);
      p.stunTimer = Math.max(0, p.stunTimer - stepDt);
      p.diveTimer = Math.max(0, p.diveTimer - stepDt);

      let cmd = null;
      if (state.slotToPlayerId && inputs && inputs.bySlot) {
        // Multi-player Online mode: each connected human slot controls their own dedicated player!
        let ownerSlot = null;
        for (const sKey in state.slotToPlayerId) {
          if (state.slotToPlayerId[sKey] === p.id) {
            ownerSlot = sKey;
            break;
          }
        }
        if (ownerSlot !== null && inputs.bySlot[ownerSlot]) {
          cmd = inputs.bySlot[ownerSlot];
        } else if (window.GameAI) {
          cmd = window.GameAI.computeCommand(state, p, stepDt);
        } else {
          cmd = { mx: 0, mz: 0 };
        }
      } else {
        const isTeamHuman = (p.team === 0) || (p.team === 1 && !state.redIsBot);
        const isActive = state.activeIds[p.team] === p.id;

        if (isTeamHuman && isActive) {
          cmd = inputs[p.team] || { mx: 0, mz: 0, sprint: false, shootHeld: false, shootReleased: false, passPressed: false };
        } else if (window.GameAI) {
          cmd = window.GameAI.computeCommand(state, p, stepDt);
        } else {
          cmd = { mx: 0, mz: 0, sprint: false, shootHeld: false, shootReleased: false, passPressed: false };
        }
      }

      applyPlayerCommand(state, p, cmd, stepDt, emitEvent);
    });

    // Player-to-Player Separation & Tackle Collision (returns true if foul -> freekick!)
    if (resolvePlayerCollisions(state, emitEvent)) {
      return;
    }

    // Update Live 3D Football Referee
    updateReferee(state, stepDt);

    // Ball-to-Player Dribbling, Interception & GK Saves
    resolveBallPlayerInteraction(state, stepDt, emitEvent);

    // Step 3D Ball Physics, Arena Bounds, Goalposts & Scoring
    stepBallPhysics(state, stepDt, emitEvent, false);

    // Possession stat tracking
    if (state.lastTouchTeam === 0 || state.lastTouchTeam === 1) {
      state.stats.possessionTime[state.lastTouchTeam] += stepDt;
    }
  }

  function applyPlayerCommand(state, p, cmd, dt, emitEvent) {
    if (p.tackleTimer > 0) {
      p.tackleTimer = Math.max(0, p.tackleTimer - dt);
      p.vx *= Math.pow(0.25, dt);
      p.vz *= Math.pow(0.25, dt);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      clampPlayerToPitch(p);
      return;
    }

    if (p.stunTimer > 0) {
      p.vx *= Math.pow(0.08, dt);
      p.vz *= Math.pow(0.08, dt);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.charge = 0;
      p.charging = false;
      clampPlayerToPitch(p);
      return;
    }

    if (p.diveTimer > 0 && p.role === 'gk') {
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.vx *= Math.pow(0.2, dt);
      p.vz *= Math.pow(0.2, dt);
      clampPlayerToPitch(p);
      return;
    }

    let mx = cmd.mx || 0;
    let mz = cmd.mz || 0;
    const mLen = Math.hypot(mx, mz);
    if (mLen > 1) {
      mx /= mLen;
      mz /= mLen;
    }

    const isMoving = mLen > 0.08;
    const sprinting = !!(cmd.sprint && isMoving && p.stamina > 0.05);

    if (sprinting) {
      p.stamina = Math.max(0, p.stamina - dt * 0.34);
    } else {
      p.stamina = Math.min(1, p.stamina + dt * (isMoving ? 0.16 : 0.32));
    }

    const baseSpeed = p.role === 'gk' ? 10.6 : 11.4;
    const maxSpeed = sprinting ? baseSpeed * 1.38 : baseSpeed;
    // Slight dribble speed penalty so defenders can catch up
    const hasBall = state.ball.ownerId === p.id;
    const targetSpeed = maxSpeed * (hasBall ? 0.92 : 1.0);

    const targetVx = mx * targetSpeed;
    const targetVz = mz * targetSpeed;
    const accel = isMoving ? 15.0 : 12.0;
    const blend = Math.min(1, dt * accel);
    p.vx += (targetVx - p.vx) * blend;
    p.vz += (targetVz - p.vz) * blend;

    p.x += p.vx * dt;
    p.z += p.vz * dt;
    clampPlayerToPitch(p);

    if (isMoving) {
      const targetAngle = Math.atan2(mz, mx);
      let diff = targetAngle - p.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.facing += diff * Math.min(1, dt * 16);
    }

    // Free Kick Finesse / Trivela support + Normal Shot
    if (cmd.trivelaPressed) {
      const pwr = Math.max(0.74, p.charge);
      p.charging = false;
      p.charge = 0;
      executeShot(state, p, pwr, emitEvent, 'trivela');
    } else if (cmd.finessePressed && (cmd.shootHeld || p.charging)) {
      const pwr = Math.max(0.60, p.charge);
      p.charging = false;
      p.charge = 0;
      executeShot(state, p, pwr, emitEvent, 'finesse');
    } else if (cmd.shootHeld) {
      p.charging = true;
      p.charge = Math.min(1, p.charge + dt * 1.65);
    } else if (cmd.shootReleased || (p.charging && !cmd.shootHeld)) {
      const pwr = Math.max(0.28, p.charge);
      p.charging = false;
      p.charge = 0;
      const style = cmd.finesseHeld ? 'finesse' : (cmd.trivelaHeld ? 'trivela' : 'normal');
      executeShot(state, p, pwr, emitEvent, style);
    } else if (cmd.aiShootPower && cmd.aiShootPower > 0) {
      executeShot(state, p, cmd.aiShootPower, emitEvent, 'normal');
    }

    // Rainbow Flick (Left Click) & Ronaldo Chop (Key 1)
    if (cmd.rainbowPressed) {
      executeRainbowFlick(state, p, emitEvent);
    }
    if (cmd.chopPressed) {
      executeRonaldoChop(state, p, emitEvent);
    }

    // Pass / Lob / Slide Tackle
    if (cmd.passPressed) {
      const b = state.ball;
      const distToBall = Math.hypot(b.x - p.x, b.z - p.z);
      if (distToBall < 2.4 && b.y < 2.3 && (b.ownerId === p.id || b.ownerId === -1 || state.lastTouchTeam === p.team)) {
        executePassOrLob(state, p, emitEvent);
      } else if (p.role !== 'gk') {
        executeTackle(state, p, emitEvent);
      }
    }

    if (cmd.aiDiveDir && p.role === 'gk' && p.diveTimer <= 0) {
      p.diveTimer = 0.45;
      p.diveDir = cmd.aiDiveDir;
      p.vz = cmd.aiDiveDir * 13.5;
      p.vx = 0;
    }
  }

  function clampPlayerToPitch(p) {
    const maxX = p.role === 'gk' ? PITCH_HALF_X - 0.5 : PITCH_HALF_X - 0.6;
    p.x = clamp(p.x, -maxX, maxX);
    p.z = clamp(p.z, -(PITCH_HALF_Z - 0.6), PITCH_HALF_Z - 0.6);
  }

  function isTackleFromBehind(tackler, victim, dist) {
    // Unit vector from victim toward tackler
    const toTacklerX = (tackler.x - victim.x) / (dist || 1);
    const toTacklerZ = (tackler.z - victim.z) / (dist || 1);
    const vfx = Math.cos(victim.facing);
    const vfz = Math.sin(victim.facing);
    // Negative dot means tackler is behind the victim's back
    const posDot = vfx * toTacklerX + vfz * toTacklerZ;
    // Positive facingDot means tackler was lunging in the same direction as the victim (chasing from behind)
    const facingDot = vfx * Math.cos(tackler.facing) + vfz * Math.sin(tackler.facing);
    return posDot < -0.32 || (posDot < -0.12 && facingDot > 0.25);
  }

  function resolvePlayerCollisions(state, emitEvent) {
    const ps = state.players;
    const minDist = PLAYER_RADIUS * 2.0;

    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i];
        const b = ps[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);

        if (dist > 0.001 && dist < minDist) {
          const overlap = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;

          // Slide tackle hit check against opponent
          if (a.team !== b.team) {
            let tackler = null;
            let victim = null;
            if (a.tackleTimer > 0 && b.stunTimer <= 0) {
              tackler = a; victim = b;
            } else if (b.tackleTimer > 0 && a.stunTimer <= 0) {
              tackler = b; victim = a;
            }

            if (tackler && victim) {
              // Rainbow Flick invulnerability: opponents CANNOT tackle you during a Rainbow Flick!
              if (victim.rainbowTimer > 0) {
                continue;
              }

              // Penalty Box Foul Check: ANY slide tackle hit inside the defending penalty box -> PENALTY KICK!
              if (!state.isMenuDemo && victim.role !== 'gk' && isInsideDefendingPenaltyBox(tackler.team, victim.x, victim.z)) {
                setupPenaltyKick(state, victim.team, tackler, victim, emitEvent);
                return true;
              }

              // Referee Foul Check: Slide tackle from behind outside the box -> Free Kick to opponent!
              if (!state.isMenuDemo && victim.role !== 'gk' && isTackleFromBehind(tackler, victim, dist)) {
                setupFreeKick(state, victim.team, victim.x, victim.z, tackler, victim, emitEvent);
                return true;
              }

              // Clean front/side tackle
              victim.stunTimer = 0.55;
              state.stats.tackles[tackler.team]++;
              if (state.ball.ownerId === victim.id) {
                state.ball.ownerId = -1;
                state.ball.vx = Math.cos(tackler.facing) * 14;
                state.ball.vz = Math.sin(tackler.facing) * 14;
                state.ball.vy = 2.4;
                state.lastTouchTeam = tackler.team;
                state.lastTouchPlayerId = tackler.id;
                emitEvent('kick', { x: state.ball.x, y: state.ball.y, z: state.ball.z, power: 0.5 });
              }
            }
          }
        }
      }
    }
    return false;
  }

  function resolveBallPlayerInteraction(state, dt, emitEvent) {
    const b = state.ball;
    let closestClaimer = null;
    let bestScore = Infinity;

    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      if (p.kickCooldown > 0 || p.stunTimer > 0) continue;

      const dx = b.x - p.x;
      const dz = b.z - p.z;
      const dist = Math.hypot(dx, dz);

      // Goalkeeper extended diving save reach!
      const reach = p.role === 'gk' ? (p.diveTimer > 0 ? 2.45 : 1.75) : (p.tackleTimer > 0 ? 1.85 : 1.38);
      const maxH = p.role === 'gk' ? 3.15 : 1.95;

      if (dist < reach && b.y < maxH) {
        if (p.role === 'gk') {
          const isHumanTeam = (p.team === 0 && !state.isMenuDemo) || (p.team === 1 && !state.redIsBot);
          const isBackPassToGK = isHumanTeam && (b.passTargetId === p.id || (state.lastTouchTeam === p.team && b.ownerId === -1));
          const isHumanControlledGK = isHumanTeam && state.activeIds[p.team] === p.id;

          // If the ball was passed to your keeper (or you're currently controlling your keeper), let YOU dribble & play as the GK!
          if (isBackPassToGK || isHumanControlledGK) {
            const score = dist - (b.ownerId === p.id ? 0.25 : 0);
            if (score < bestScore) {
              bestScore = score;
              closestClaimer = p;
            }
            continue;
          }

          // Otherwise: automatic AI Goalkeeper save check (exact 50/50 chance per incoming shot!)
          const ballSpd = Math.hypot(b.vx, b.vz);
          const clearDir = p.team === 0 ? 1 : -1;
          const isIncomingShot = (p.team === 0 && b.vx < -6) || (p.team === 1 && b.vx > 6);
          if (isIncomingShot) {
            if (!b.gkRollDone) {
              b.gkRollDone = true;
              if (Math.random() >= 0.5) {
                // Shot beats the goalkeeper (50% chance) — dramatic dive just past the fingertips!
                p.kickCooldown = 0.55;
                if (p.diveTimer <= 0) {
                  p.diveTimer = 0.45;
                  p.diveDir = (b.z >= p.z ? 1 : -1);
                }
                continue;
              }
            }
            state.stats.saves[p.team]++;
          }
          // Keeper makes the save & parries/clears toward midfield / wing!
          const clearZ = (b.z >= 0 ? 1 : -1) * (4 + Math.random() * 6);
          const clearSpd = Math.max(17, Math.min(24, ballSpd * 0.6 + 13));
          const len = Math.hypot(clearDir * 16, clearZ);
          b.vx = (clearDir * 16 / len) * clearSpd;
          b.vz = (clearZ / len) * clearSpd;
          b.vy = 5.5 + Math.random() * 2.5;
          b.ownerId = -1;
          b.gkRollDone = false;
          p.kickCooldown = 0.4;
          p.kickAnim = 0.2;
          state.lastTouchTeam = p.team;
          state.lastTouchPlayerId = p.id;
          emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: 0.72 });
          return;
        }

        if (p.tackleTimer > 0) {
          // Clean slide tackle poke!
          b.vx = Math.cos(p.facing) * 16.5;
          b.vz = Math.sin(p.facing) * 16.5;
          b.vy = 2.8;
          b.ownerId = -1;
          p.kickCooldown = 0.32;
          state.lastTouchTeam = p.team;
          state.lastTouchPlayerId = p.id;
          emitEvent('kick', { x: b.x, y: b.y, z: b.z, power: 0.55 });
          return;
        }

        // Priority score: slightly favor current owner to avoid jitter
        const score = dist - (b.ownerId === p.id ? 0.22 : 0);
        if (score < bestScore) {
          bestScore = score;
          closestClaimer = p;
        }
      }
    }

    if (closestClaimer) {
      const p = closestClaimer;
      b.ownerId = p.id;
      b.passTargetId = -1;
      b.passTimer = 0;
      b.gkRollDone = false;
      state.lastTouchTeam = p.team;
      state.lastTouchPlayerId = p.id;

      // Auto-switch human team active player when a teammate (or back-passed GK!) picks up the ball
      if (p.team === 0 || !state.redIsBot) {
        state.activeIds[p.team] = p.id;
      }

      // Smooth magnetic dribble right ahead of the player's cleats
      const leadDist = 1.08;
      const targetX = p.x + Math.cos(p.facing) * leadDist;
      const targetZ = p.z + Math.sin(p.facing) * leadDist;
      const pull = Math.min(1, dt * 16);

      b.x += (targetX - b.x) * pull;
      b.z += (targetZ - b.z) * pull;
      b.vx = p.vx * 1.06 + (targetX - b.x) * 4;
      b.vz = p.vz * 1.06 + (targetZ - b.z) * 4;
      if (b.y > BALL_RADIUS + 0.15) {
        b.vy *= 0.5;
      }
    } else {
      b.ownerId = -1;
    }
  }

  function stepBallPhysics(state, dt, emitEvent, postGoalOnly) {
    const b = state.ball;

    // Straight target-locked ground pass directly to the next teammate!
    if (!postGoalOnly && b.ownerId === -1 && b.passTargetId > 0 && b.passTimer > 0) {
      b.passTimer -= dt;
      const target = state.players.find((p) => p.id === b.passTargetId);
      if (target) {
        const dx = target.x - b.x;
        const dz = target.z - b.z;
        const d = Math.hypot(dx, dz) || 1;
        const spd = 25;
        b.vx = (dx / d) * spd;
        b.vz = (dz / d) * spd;
        b.vy = 0;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.y = BALL_RADIUS;
        return;
      } else {
        b.passTargetId = -1;
      }
    }

    // Gravity
    b.vy -= GRAVITY * dt;

    // Magnus banana curve from Finesse / Trivela spin!
    if (Math.abs(b.spinY) > 0.01) {
      const spd = Math.hypot(b.vx, b.vz);
      if (spd > 4) {
        const factor = b.curveTrail > 0 ? 0.30 : 0.22;
        b.vx += -b.vz * b.spinY * dt * factor;
        b.vz += b.vx * b.spinY * dt * factor;
      }
      b.spinY *= Math.pow(b.curveTrail > 0 ? 0.68 : 0.45, dt);
    }

    // Air drag & ground rolling friction
    const onGround = b.y <= BALL_RADIUS + 0.04;
    const drag = onGround ? Math.pow(0.32, dt) : Math.pow(0.78, dt);
    b.vx *= drag;
    b.vz *= drag;

    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;

    // Ground bounce
    if (b.y < BALL_RADIUS) {
      b.y = BALL_RADIUS;
      if (b.vy < -2.2) {
        b.vy = -b.vy * 0.6;
      } else {
        b.vy = 0;
      }
    }

    // Check Goal Scoring BEFORE wall bounce!
    if (!postGoalOnly) {
      const inGoalMouthZ = Math.abs(b.z) < GOAL_HALF_Z - BALL_RADIUS * 0.25;
      const underCrossbar = b.y < GOAL_HEIGHT - BALL_RADIUS * 0.25;

      // Goalposts & Crossbar collisions
      checkGoalFrameCollisions(b, emitEvent);

      if (inGoalMouthZ && underCrossbar) {
        if (b.x > PITCH_HALF_X + BALL_RADIUS * 0.45) {
          registerGoal(state, 0, emitEvent); // Blue scores in right goal!
          return;
        }
        if (b.x < -(PITCH_HALF_X + BALL_RADIUS * 0.45)) {
          registerGoal(state, 1, emitEvent); // Red scores in left goal!
          return;
        }
      }
    }

    // Goal net containment when ball is inside goal pocket
    if (Math.abs(b.x) > PITCH_HALF_X && Math.abs(b.z) <= GOAL_HALF_Z) {
      const maxGoalX = PITCH_HALF_X + GOAL_DEPTH - BALL_RADIUS;
      if (b.x > maxGoalX) { b.x = maxGoalX; b.vx = -Math.abs(b.vx) * 0.25; }
      if (b.x < -maxGoalX) { b.x = -maxGoalX; b.vx = Math.abs(b.vx) * 0.25; }
      if (b.z > GOAL_HALF_Z - BALL_RADIUS) { b.z = GOAL_HALF_Z - BALL_RADIUS; b.vz = -Math.abs(b.vz) * 0.3; }
      if (b.z < -(GOAL_HALF_Z - BALL_RADIUS)) { b.z = -(GOAL_HALF_Z - BALL_RADIUS); b.vz = Math.abs(b.vz) * 0.3; }
      if (b.y > GOAL_HEIGHT - BALL_RADIUS) { b.y = GOAL_HEIGHT - BALL_RADIUS; b.vy = -Math.abs(b.vy) * 0.3; }
      return;
    }

    // Arena Perimeter Boards Rebound (nonstop fluid stadium gameplay!)
    const wallX = PITCH_HALF_X - BALL_RADIUS * 0.2;
    const wallZ = PITCH_HALF_Z - BALL_RADIUS * 0.2;

    if (b.z > wallZ) {
      b.z = wallZ;
      b.vz = -Math.abs(b.vz) * 0.72;
      b.ownerId = -1;
    } else if (b.z < -wallZ) {
      b.z = -wallZ;
      b.vz = Math.abs(b.vz) * 0.72;
      b.ownerId = -1;
    }

    const outsideMouth = Math.abs(b.z) >= GOAL_HALF_Z - BALL_RADIUS * 0.2 || b.y >= GOAL_HEIGHT - BALL_RADIUS * 0.2;
    if (outsideMouth) {
      if (b.x > wallX) {
        b.x = wallX;
        b.vx = -Math.abs(b.vx) * 0.72;
        b.ownerId = -1;
      } else if (b.x < -wallX) {
        b.x = -wallX;
        b.vx = Math.abs(b.vx) * 0.72;
        b.ownerId = -1;
      }
    }
  }

  function checkGoalFrameCollisions(b, emitEvent) {
    const postR = 0.18 + BALL_RADIUS;
    [-PITCH_HALF_X, PITCH_HALF_X].forEach((gx) => {
      // Vertical posts
      [-GOAL_HALF_Z, GOAL_HALF_Z].forEach((pz) => {
        if (b.y <= GOAL_HEIGHT + BALL_RADIUS) {
          const dx = b.x - gx;
          const dz = b.z - pz;
          const d = Math.hypot(dx, dz);
          if (d > 0.001 && d < postR) {
            const nx = dx / d;
            const nz = dz / d;
            b.x = gx + nx * postR;
            b.z = pz + nz * postR;
            const dot = b.vx * nx + b.vz * nz;
            if (dot < 0) {
              b.vx -= 1.82 * dot * nx;
              b.vz -= 1.82 * dot * nz;
              emitEvent('post', { x: gx, y: b.y, z: pz });
            }
          }
        }
      });

      // Crossbar
      if (Math.abs(b.z) <= GOAL_HALF_Z + 0.15) {
        const dx = b.x - gx;
        const dy = b.y - GOAL_HEIGHT;
        const d = Math.hypot(dx, dy);
        if (d > 0.001 && d < postR) {
          const nx = dx / d;
          const ny = dy / d;
          b.x = gx + nx * postR;
          b.y = GOAL_HEIGHT + ny * postR;
          const dot = b.vx * nx + b.vy * ny;
          if (dot < 0) {
            b.vx -= 1.82 * dot * nx;
            b.vy -= 1.82 * dot * ny;
            emitEvent('post', { x: gx, y: GOAL_HEIGHT, z: b.z });
          }
        }
      }
    });
  }

  function registerGoal(state, scoringTeam, emitEvent) {
    state.scores[scoringTeam]++;
    state.lastGoalTeam = scoringTeam;
    state.phase = 'goal';
    state.goalTimer = 3.45;

    const scorer = state.players.find((p) => p.id === state.lastTouchPlayerId && p.team === scoringTeam) ||
      state.players.find((p) => p.team === scoringTeam && p.role !== 'gk');
    state.lastScorerName = scorer ? scorer.name : (scoringTeam === 0 ? 'BARCELONA' : 'REAL MADRID');

    // Set up Corner Flag Celebration Sprint!
    const flagX = scoringTeam === 0 ? (PITCH_HALF_X - 1.5) : -(PITCH_HALF_X - 1.5);
    const flagZ = (scorer && scorer.z >= 0) ? (PITCH_HALF_Z - 1.5) : -(PITCH_HALF_Z - 1.5);
    state.celebration = {
      active: true,
      scorerId: scorer ? scorer.id : -1,
      team: scoringTeam,
      flagX,
      flagZ,
      style: Math.floor(Math.random() * 3), // 0: Airplane -> Knee Slide, 1: Fist-Pump -> SIUUU Leap, 2: Arms-Wide -> Victory Hops
      arrived: false,
      timer: 0,
      arriveTime: 0
    };

    emitEvent('goal', {
      team: scoringTeam,
      scorer: state.lastScorerName,
      scores: state.scores.slice()
    });
  }

  return {
    PITCH_HALF_X,
    PITCH_HALF_Z,
    GOAL_HALF_Z,
    GOAL_HEIGHT,
    GOAL_DEPTH,
    BALL_RADIUS,
    createMatchState,
    resetPositionsForKickoff,
    switchActivePlayer,
    step
  };
})();
