// ============================================================================
// STRIKER 3D — RUGBY LEAGUE 3D Tactical Bot AI
// ============================================================================
window.RugbyAI = (function () {
  const TRY_LINE_X = 37;
  const PITCH_HALF_Z = 26;

  const DIFF = {
    easy:   { speed: 0.74, tackleRate: 0.35, passRate: 0.35, fendRate: 0.15, kickT5: 0.20 },
    normal: { speed: 0.90, tackleRate: 0.65, passRate: 0.65, fendRate: 0.35, kickT5: 0.45 },
    pro:    { speed: 1.00, tackleRate: 0.92, passRate: 0.85, fendRate: 0.58, kickT5: 0.80 }
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function getProf(state, p) {
    const isHumanTeam = (p.team === 0 && !state.isMenuDemo) || (p.team === 1 && !state.redIsBot);
    if (isHumanTeam) return DIFF.normal;
    return DIFF[state.config.botDifficulty] || DIFF.normal;
  }

  function computeCommand(state, p, dt) {
    const b = state.ball;
    const prof = getProf(state, p);
    const attackDir = p.team === 0 ? 1 : -1;
    const enemyTryX = p.team === 0 ? TRY_LINE_X : -TRY_LINE_X;

    const mates = state.players.filter((o) => o.team === p.team);
    const opps = state.players.filter((o) => o.team !== p.team);
    const hasBall = b.ownerId === p.id;
    const carrier = b.ownerId !== -1 ? state.players.find((o) => o.id === b.ownerId) : null;
    const teamHasBall = carrier ? carrier.team === p.team : state.possessionTeam === p.team;

    // Track active ring on Bot team's key player
    if (p.team === 1 && state.redIsBot) {
      if (hasBall) {
        state.activeIds[1] = p.id;
      } else if (!teamHasBall) {
        let closestDef = mates[0];
        let bestD = Infinity;
        mates.forEach((m) => {
          const d = Math.hypot(b.x - m.x, b.z - m.z);
          if (d < bestD) { bestD = d; closestDef = m; }
        });
        if (closestDef && closestDef.id === p.id) state.activeIds[1] = p.id;
      }
    }

    let targetX = p.x;
    let targetZ = p.z;
    let sprint = false;
    let passPressed = false;
    let aiKickPower = 0;
    let aiFend = false;

    if (hasBall) {
      // --- CARRYING THE RUGBY BALL ---
      let nearOpp = null;
      let nearOppDist = Infinity;
      opps.forEach((o) => {
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (d < nearOppDist) { nearOppDist = d; nearOpp = o; }
      });

      // Dodge around defender toward open space toward the Try-Line!
      let dodgeZ = 0;
      if (nearOpp && nearOppDist < 8.0 && (nearOpp.x - p.x) * attackDir > -1.0) {
        dodgeZ = nearOpp.z > p.z ? -9.5 : 9.5;
      }

      targetX = enemyTryX + attackDir * 3;
      targetZ = clamp(p.z + dodgeZ, -PITCH_HALF_Z + 3, PITCH_HALF_Z - 3);
      sprint = p.stamina > 0.22;

      // Last Tackle (Tackle 5): Kick downfield / Grubber / Field Goal if still far from try-line!
      const distToTry = Math.abs(enemyTryX - p.x);
      if (state.tackleCount >= 5 && distToTry > 10 && Math.random() < prof.kickT5 * dt * 2.5) {
        p.facing = Math.atan2(-p.z * 0.6, enemyTryX - p.x);
        // Close to posts & tied/close -> Drop goal attempt; else tactical punt/grubber!
        aiKickPower = distToTry < 24 ? 0.85 : (distToTry < 32 ? 0.36 : 0.65);
      } else if (nearOpp && nearOppDist < 4.4) {
        // Under heavy pressure -> either Pass wide to an open support runner OR Fend!
        const openMate = mates.find((m) =>
          m.id !== p.id &&
          (m.x - p.x) * attackDir <= 2.2 &&
          Math.abs(m.z - p.z) > 4.5 &&
          Math.hypot(m.x - p.x, m.z - p.z) < 18
        );
        if (openMate && Math.random() < prof.passRate * dt * 5.0) {
          p.facing = Math.atan2(openMate.z - p.z, openMate.x - p.x);
          passPressed = true;
        } else if (p.fendCooldown <= 0 && Math.random() < prof.fendRate * dt * 6.0) {
          aiFend = true;
        }
      }
    } else if (b.ownerId === -1) {
      // --- LOOSE BALL (CHASE KICK / CATCH PASS) ---
      let closestMate = mates[0];
      let bestD = Infinity;
      mates.forEach((m) => {
        const d = Math.hypot(b.x - m.x, b.z - m.z);
        if (d < bestD) { bestD = d; closestMate = m; }
      });
      if (closestMate && closestMate.id === p.id) {
        targetX = b.x + b.vx * 0.22;
        targetZ = b.z + b.vz * 0.22;
        sprint = true;
      } else {
        targetX = clamp(b.x - attackDir * 5, -TRY_LINE_X + 2, TRY_LINE_X - 2);
        targetZ = clamp(p.homeZ * 0.65 + b.z * 0.35, -PITCH_HALF_Z + 3, PITCH_HALF_Z - 3);
      }
    } else if (teamHasBall && carrier) {
      // --- ATTACKING SUPPORT RUNNER (Stay slightly behind carrier for legal Rugby League passes!) ---
      const idx = mates.filter((m) => m.id !== carrier.id).findIndex((m) => m.id === p.id);
      const side = idx % 2 === 0 ? -1 : 1;
      const tier = Math.floor(idx / 2) + 1;
      targetX = clamp(carrier.x - attackDir * (2.6 + tier * 2.0), -TRY_LINE_X + 2, TRY_LINE_X - 2);
      targetZ = clamp(carrier.z + side * (7.5 + tier * 3.5), -PITCH_HALF_Z + 3, PITCH_HALF_Z - 3);
      sprint = Math.hypot(targetX - p.x, targetZ - p.z) > 7 && p.stamina > 0.35;
    } else if (carrier) {
      // --- DEFENSIVE LINE (1-2 tacklers rush carrier, others hold defensive wall & fullback sweeps!) ---
      const sortedDefs = mates.slice().sort((a, c) =>
        Math.hypot(a.x - carrier.x, a.z - carrier.z) - Math.hypot(c.x - carrier.x, c.z - carrier.z)
      );
      const rank = sortedDefs.findIndex((m) => m.id === p.id);
      const distToCarrier = Math.hypot(carrier.x - p.x, carrier.z - p.z);

      if (rank === 0 || (rank === 1 && distToCarrier < 9)) {
        // Primary tackler: close down and big-hit tackle!
        targetX = carrier.x + carrier.vx * 0.22;
        targetZ = carrier.z + carrier.vz * 0.22;
        sprint = p.stamina > 0.15;

        if (distToCarrier < 4.1 && distToCarrier > 1.4 && p.tackleCooldown <= 0) {
          if (Math.random() < prof.tackleRate * dt * 6.5) {
            p.facing = Math.atan2(carrier.z - p.z, carrier.x - p.x);
            passPressed = true; // Triggers Rugby Tackle Dive!
          }
        }
      } else if (p.role === 'fullback') {
        // Fullback sweeps 12m behind the defensive line to stop line breaks & kicks!
        targetX = clamp(carrier.x - attackDir * 14, -TRY_LINE_X + 1.5, TRY_LINE_X - 1.5);
        targetZ = clamp(carrier.z * 0.72, -16, 16);
        sprint = Math.hypot(targetX - p.x, targetZ - p.z) > 6;
      } else {
        // Hold flat defensive line across the pitch!
        const defX = clamp(carrier.x - attackDir * 4.5, -TRY_LINE_X + 1.5, TRY_LINE_X - 1.5);
        const laneZ = p.homeZ * 0.7 + carrier.z * 0.3;
        targetX = defX;
        targetZ = clamp(laneZ, -PITCH_HALF_Z + 3, PITCH_HALF_Z - 3);
        sprint = Math.hypot(targetX - p.x, targetZ - p.z) > 8 && p.stamina > 0.3;
      }
    }

    const dx = targetX - p.x;
    const dz = targetZ - p.z;
    const d = Math.hypot(dx, dz);
    let mx = 0, mz = 0;
    if (d > 0.5) {
      const s = prof.speed * Math.min(1, d / 2.0);
      mx = (dx / d) * s;
      mz = (dz / d) * s;
    }

    return {
      mx,
      mz,
      sprint,
      shootHeld: false,
      shootReleased: false,
      passPressed,
      aiKickPower,
      aiFend
    };
  }

  return {
    computeCommand
  };
})();
