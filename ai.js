// ============================================================================
// STRIKER 3D - Tactical Bot AI (Opponent Bot, AI Teammates & Goalkeepers)
// ============================================================================
window.GameAI = (function () {
  const PITCH_HALF_X = 42;
  const PITCH_HALF_Z = 26;
  const GOAL_HALF_Z = 5.5;

  const DIFF_PROFILES = {
    easy: {
      speedScale: 0.72,
      reactionLead: 0.12,
      shootRange: 21,
      shootSpread: 3.4,
      tackleChance: 0.22,
      passChance: 0.25,
      gkDiveSpeed: 0.78
    },
    normal: {
      speedScale: 0.90,
      reactionLead: 0.28,
      shootRange: 25,
      shootSpread: 1.75,
      tackleChance: 0.55,
      passChance: 0.55,
      gkDiveSpeed: 0.94
    },
    pro: {
      speedScale: 1.0,
      reactionLead: 0.42,
      shootRange: 29,
      shootSpread: 0.7,
      tackleChance: 0.82,
      passChance: 0.75,
      gkDiveSpeed: 1.08
    }
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function getProfile(state, p) {
    // AI teammates of human players always play smart ('normal') so they feel helpful
    const isHumanTeam = (p.team === 0) || (p.team === 1 && !state.redIsBot);
    if (isHumanTeam && p.role !== 'gk') return DIFF_PROFILES.normal;
    return DIFF_PROFILES[state.config.botDifficulty] || DIFF_PROFILES.normal;
  }

  function computeCommand(state, p, dt) {
    if (p.role === 'gk') {
      return computeGoalkeeper(state, p, dt);
    }
    return computeOutfield(state, p, dt);
  }

  function computeGoalkeeper(state, p, dt) {
    const b = state.ball;
    const prof = getProfile(state, p);
    const ownGoalX = p.team === 0 ? -PITCH_HALF_X : PITCH_HALF_X;
    const standX = p.team === 0 ? -PITCH_HALF_X + 2.2 : PITCH_HALF_X - 2.2;

    // Predict where incoming ball will cross our goal line
    const incoming = (p.team === 0 && b.vx < -4.5) || (p.team === 1 && b.vx > 4.5);
    let targetZ = clamp(b.z * 0.65, -GOAL_HALF_Z + 1.0, GOAL_HALF_Z - 1.0);
    let targetX = standX;
    let diveDir = 0;

    if (incoming) {
      const timeToGoal = Math.abs((standX - b.x) / (b.vx || 0.001));
      if (timeToGoal > 0 && timeToGoal < 1.3) {
        const predZ = clamp(b.z + b.vz * timeToGoal, -GOAL_HALF_Z + 0.5, GOAL_HALF_Z - 0.5);
        targetZ = predZ;
        // Dive if ball is arriving fast and slightly out of walking reach
        const dz = predZ - p.z;
        if (timeToGoal < 0.48 && Math.abs(dz) > 1.5 && Math.abs(dz) < 5.2 && Math.abs(b.x - standX) < 15) {
          diveDir = dz > 0 ? 1 : -1;
        }
      }
    } else {
      // Rush out slightly if ball is loose inside the 6-yard box
      const distBallToGoal = Math.hypot(b.x - ownGoalX, b.z);
      if (distBallToGoal < 9.5 && b.ownerId === -1) {
        targetX = clamp(b.x, Math.min(ownGoalX, ownGoalX + (p.team === 0 ? 7.5 : -7.5)), Math.max(ownGoalX, ownGoalX + (p.team === 0 ? 7.5 : -7.5)));
        targetZ = clamp(b.z, -GOAL_HALF_Z - 1.5, GOAL_HALF_Z + 1.5);
      }
    }

    const dx = targetX - p.x;
    const dz = targetZ - p.z;
    const d = Math.hypot(dx, dz);
    let mx = 0, mz = 0;
    if (d > 0.35) {
      mx = (dx / d) * Math.min(1, d * 0.8) * prof.gkDiveSpeed;
      mz = (dz / d) * Math.min(1, d * 0.8) * prof.gkDiveSpeed;
    }

    return {
      mx,
      mz,
      sprint: d > 2.2,
      shootHeld: false,
      shootReleased: false,
      passPressed: false,
      aiDiveDir: diveDir
    };
  }

  function computeOutfield(state, p, dt) {
    const b = state.ball;
    const prof = getProfile(state, p);
    const attackDir = p.team === 0 ? 1 : -1;
    const enemyGoalX = p.team === 0 ? PITCH_HALF_X : -PITCH_HALF_X;
    const ownGoalX = -enemyGoalX;

    const teammates = state.players.filter((o) => o.team === p.team && o.role !== 'gk');
    const opponents = state.players.filter((o) => o.team !== p.team && o.role !== 'gk');
    const enemyGK = state.players.find((o) => o.team !== p.team && o.role === 'gk');

    const distToBall = Math.hypot(b.x - p.x, b.z - p.z);
    const hasBall = b.ownerId === p.id;

    // Determine if this AI is the closest outfield player on its team to the ball
    let closestTeammate = p;
    let closestDist = distToBall;
    teammates.forEach((m) => {
      const dm = Math.hypot(b.x - m.x, b.z - m.z);
      if (dm < closestDist) {
        closestDist = dm;
        closestTeammate = m;
      }
    });

    // If team is human-controlled, don't steal chasing duty if human active player is nearly as close
    const isHumanTeam = (p.team === 0) || (p.team === 1 && !state.redIsBot);
    const activeMate = teammates.find((m) => m.id === state.activeIds[p.team]);
    const shouldChase = hasBall || (closestTeammate.id === p.id && (!isHumanTeam || !activeMate || Math.hypot(b.x - activeMate.x, b.z - activeMate.z) > distToBall + 4.5));

    // If this AI is the Bot team's active chaser, sync activeIds[1] so the highlight ring tracks the Bot's focus!
    if (p.team === 1 && state.redIsBot && closestTeammate.id === p.id) {
      state.activeIds[1] = p.id;
    }

    let targetX = p.homeX;
    let targetZ = p.homeZ;
    let sprint = false;
    let aiShootPower = 0;
    let passPressed = false;

    if (hasBall) {
      // --- ATTACKING WITH THE BALL ---
      // Aim toward open corner away from opponent GK
      const gkZ = enemyGK ? enemyGK.z : 0;
      const aimCornerZ = (gkZ > 0 ? -1 : 1) * (GOAL_HALF_Z - 1.45) + (Math.random() - 0.5) * prof.shootSpread;
      const goalDist = Math.hypot(enemyGoalX - p.x, aimCornerZ - p.z);

      // Check pressure from nearest opponent
      let nearestOpp = null;
      let nearestOppDist = Infinity;
      opponents.forEach((o) => {
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (d < nearestOppDist) {
          nearestOppDist = d;
          nearestOpp = o;
        }
      });

      // Dodge laterally around closely pressing opponent
      let dodgeZ = 0;
      if (nearestOpp && nearestOppDist < 6.5) {
        const oppAhead = (nearestOpp.x - p.x) * attackDir > -0.5;
        if (oppAhead) {
          dodgeZ = nearestOpp.z > p.z ? -8 : 8;
        }
      }

      targetX = enemyGoalX - attackDir * 4;
      targetZ = clamp(aimCornerZ + dodgeZ, -PITCH_HALF_Z + 4, PITCH_HALF_Z - 4);
      sprint = goalDist > 13 && p.stamina > 0.25;

      // Face shooting angle when in range
      const angToGoal = Math.atan2(aimCornerZ - p.z, enemyGoalX - p.x);
      const facingDiff = Math.abs(Math.atan2(Math.sin(angToGoal - p.facing), Math.cos(angToGoal - p.facing)));

      // Decide to SHOOT if within shooting zone and aligned!
      if (goalDist < prof.shootRange && facingDiff < 0.72 && Math.abs(p.z) < 17) {
        p.facing = angToGoal;
        aiShootPower = clamp(0.52 + (goalDist / 32) * 0.45, 0.52, 0.96);
      } else if (nearestOppDist < 4.2 && teammates.length > 1 && Math.random() < prof.passChance * dt * 5) {
        // Under heavy pressure -> pass to a forward open teammate!
        const openMate = teammates.find((m) => m.id !== p.id && (m.x - p.x) * attackDir > 2);
        if (openMate) {
          p.facing = Math.atan2(openMate.z - p.z, openMate.x - p.x);
          passPressed = true;
        }
      }
    } else if (shouldChase) {
      // --- CHASE / INTERCEPT BALL ---
      const leadX = clamp(b.x + b.vx * prof.reactionLead, -PITCH_HALF_X + 2, PITCH_HALF_X - 2);
      const leadZ = clamp(b.z + b.vz * prof.reactionLead, -PITCH_HALF_Z + 2, PITCH_HALF_Z - 2);

      // Approach slightly from goal-side when ball is moving toward our goal so we don't kick own goals!
      const ballInOwnHalf = (b.x * attackDir) < -4;
      targetX = ballInOwnHalf ? leadX - attackDir * 1.4 : leadX;
      targetZ = leadZ;
      sprint = distToBall > 5.5 && p.stamina > 0.2;

      // Slide tackle opponent carrying the ball!
      if (b.ownerId !== -1) {
        const owner = state.players.find((o) => o.id === b.ownerId);
        if (owner && owner.team !== p.team && distToBall < 4.2 && distToBall > 1.7 && p.tackleCooldown <= 0) {
          if (Math.random() < prof.tackleChance * dt * 4.5) {
            p.facing = Math.atan2(b.z - p.z, b.x - p.x);
            passPressed = true; // Triggers slide tackle when off-ball
          }
        }
      }
    } else {
      // --- OFF-BALL SUPPORT / DEFENSIVE POSITIONING ---
      const teamHasBall = state.lastTouchTeam === p.team;
      if (teamHasBall) {
        // Make an attacking run into open space ahead of the ball!
        targetX = clamp(b.x + attackDir * 13, -PITCH_HALF_X + 9, PITCH_HALF_X - 9);
        const sideSign = p.homeZ >= 0 ? 1 : -1;
        targetZ = clamp(sideSign * 11 - b.z * 0.25, -PITCH_HALF_Z + 5, PITCH_HALF_Z - 5);
        sprint = Math.hypot(targetX - p.x, targetZ - p.z) > 10 && p.stamina > 0.4;
      } else {
        // Drop back between ball and own goal to protect passing lanes
        targetX = clamp((b.x + ownGoalX) * 0.52, -PITCH_HALF_X + 8, PITCH_HALF_X - 8);
        targetZ = clamp(b.z * 0.55 + p.homeZ * 0.35, -PITCH_HALF_Z + 5, PITCH_HALF_Z - 5);
        sprint = Math.hypot(targetX - p.x, targetZ - p.z) > 9 && p.stamina > 0.35;
      }
    }

    const dx = targetX - p.x;
    const dz = targetZ - p.z;
    const d = Math.hypot(dx, dz);
    let mx = 0, mz = 0;
    if (d > 0.6) {
      const scale = prof.speedScale * Math.min(1, d / 2.2);
      mx = (dx / d) * scale;
      mz = (dz / d) * scale;
    }

    return {
      mx,
      mz,
      sprint,
      shootHeld: false,
      shootReleased: false,
      passPressed,
      aiShootPower
    };
  }

  return {
    computeCommand
  };
})();
