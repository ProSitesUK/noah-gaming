// ============================================================================
// STRIKER 3D - Three.js 3D Stadium, Players, Ball, Particles & Camera Renderer
// ============================================================================
window.GameRenderer = (function () {
  const PITCH_HALF_X = 42;
  const PITCH_HALF_Z = 26;
  const GOAL_HALF_Z = 5.5;
  const GOAL_HEIGHT = 3.8;
  const GOAL_DEPTH = 3.6;
  const BALL_RADIUS = 0.52;

  let renderer = null;
  let scene = null;
  let camMain = null;
  let camP1 = null;
  let camP2 = null;
  let containerEl = null;

  let ballMesh = null;
  let rugbyBallMesh = null;
  let ballShadow = null;
  let ballQuat = null;
  let pitchMat = null;
  let footballPitchTex = null;
  let rugbyPitchTex = null;
  let footballGoalsGroup = null;
  let rugbyGoalsGroup = null;
  let currentSport = 'football'; // 'football' | 'rugby'
  let playerMeshes = new Map();
  let nameplateCache = new Map();
  let refereeMesh = null;
  let goalNets = { left: null, right: null };
  let netShake = { left: 0, right: 0 };
  let adBoardMaterials = [];
  let cornerFlags = [];
  let crowdMeshes = [];
  let particles = [];
  let trailTimer = 0;

  let stadiumTheme = 'night'; // 'night' | 'day'
  let lights = {};
  let cameraMode = 'broadcast'; // 'broadcast' | 'action' | 'split' | 'top'

  // Smooth camera tracking state (initialized in init() after THREE loads)
  const camState = {
    mainPos: null,
    mainLook: null,
    p1Pos: null,
    p1Look: null,
    p2Pos: null,
    p2Look: null,
    goalFlash: 0,
    goalTeam: 0,
    shake: 0
  };

  // --- Procedural Textures ---
  function createPitchTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1280;
    const ctx = canvas.getContext('2d');

    const W = canvas.width;
    const H = canvas.height;

    // Alternating mowed grass stripes
    const stripes = 18;
    const sw = W / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#2b8a3e' : '#247a35';
      ctx.fillRect(i * sw, 0, sw + 1, H);
    }

    // Subtle grass grain
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let i = 0; i < 6000; i++) {
      const gx = Math.random() * W;
      const gy = Math.random() * H;
      ctx.fillRect(gx, gy, 3, 2);
    }

    // Pitch lines
    const padX = 72;
    const padY = 64;
    const pw = W - padX * 2;
    const ph = H - padY * 2;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer boundary
    ctx.strokeRect(padX, padY, pw, ph);

    // Halfway line
    ctx.beginPath();
    ctx.moveTo(W / 2, padY);
    ctx.lineTo(W / 2, H - padY);
    ctx.stroke();

    // Center circle
    const centerR = ph * 0.175;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, centerR, 0, Math.PI * 2);
    ctx.stroke();

    // Center spot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 10, 0, Math.PI * 2);
    ctx.fill();

    // Penalty boxes & 6-yard boxes
    const penW = pw * 0.165;
    const penH = ph * 0.56;
    const sixW = pw * 0.06;
    const sixH = ph * 0.28;
    const penSpotDist = pw * 0.115;

    // Left penalty area
    ctx.strokeRect(padX, (H - penH) / 2, penW, penH);
    ctx.strokeRect(padX, (H - sixH) / 2, sixW, sixH);
    ctx.beginPath();
    ctx.arc(padX + penSpotDist, H / 2, 7, 0, Math.PI * 2);
    ctx.fill();
    // Left penalty arc
    ctx.beginPath();
    ctx.arc(padX + penSpotDist, H / 2, centerR * 0.85, -0.68, 0.68);
    ctx.stroke();

    // Right penalty area
    ctx.strokeRect(W - padX - penW, (H - penH) / 2, penW, penH);
    ctx.strokeRect(W - padX - sixW, (H - sixH) / 2, sixW, sixH);
    ctx.beginPath();
    ctx.arc(W - padX - penSpotDist, H / 2, 7, 0, Math.PI * 2);
    ctx.fill();
    // Right penalty arc
    ctx.beginPath();
    ctx.arc(W - padX - penSpotDist, H / 2, centerR * 0.85, Math.PI - 0.68, Math.PI + 0.68);
    ctx.stroke();

    // Corner arcs
    const cr = 26;
    ctx.beginPath(); ctx.arc(padX, padY, cr, 0, Math.PI * 0.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(W - padX, padY, cr, Math.PI * 0.5, Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(W - padX, H - padY, cr, Math.PI, Math.PI * 1.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(padX, H - padY, cr, Math.PI * 1.5, Math.PI * 2); ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 8;
    return tex;
  }

  function createRugbyPitchTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1280;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;

    // Alternating mowed grass stripes
    const stripes = 20;
    const sw = W / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#2b8a3e' : '#237532';
      ctx.fillRect(i * sw, 0, sw + 1, H);
    }

    // Subtle grass grain
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let i = 0; i < 5000; i++) {
      ctx.fillRect(Math.random() * W, Math.random() * H, 3, 2);
    }

    // Map world X in [-45.2, +45.2], Z in [-28.8, +28.8] to canvas
    const worldHalfX = PITCH_HALF_X + 3.2; // 45.2
    const worldHalfZ = PITCH_HALF_Z + 2.8; // 28.8
    const toCX = (wx) => ((wx + worldHalfX) / (worldHalfX * 2)) * W;
    const toCZ = (wz) => ((wz + worldHalfZ) / (worldHalfZ * 2)) * H;

    const topY = toCZ(-PITCH_HALF_Z);
    const botY = toCZ(PITCH_HALF_Z);
    const leftDeadX = toCX(-44);
    const rightDeadX = toCX(44);
    const leftTryX = toCX(-37);
    const rightTryX = toCX(37);

    // Subtle team-tinted in-goal Try Zones! (New Zealand Black vs Australia Green)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.40)';
    ctx.fillRect(leftDeadX, topY, leftTryX - leftDeadX, botY - topY);
    ctx.fillStyle = 'rgba(21, 128, 61, 0.36)';
    ctx.fillRect(rightTryX, topY, rightDeadX - rightTryX, botY - topY);

    // Painted "IN-GOAL" vertical watermark text
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.font = '900 46px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate((leftDeadX + leftTryX) / 2, H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('NEW ZEALAND TRY ZONE', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(250,204,21,0.34)';
    ctx.font = '900 46px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate((rightTryX + rightDeadX) / 2, H / 2);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('AUSTRALIA TRY ZONE', 0, 0);
    ctx.restore();

    // Outer Dead-Ball & Touchlines
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 7;
    ctx.strokeRect(leftDeadX, topY, rightDeadX - leftDeadX, botY - topY);

    // Bold Try-Lines (X = ±37)
    ctx.lineWidth = 10;
    [leftTryX, rightTryX].forEach((tx) => {
      ctx.beginPath(); ctx.moveTo(tx, topY); ctx.lineTo(tx, botY); ctx.stroke();
    });

    // Rugby League Meter Lines (10m, 20m, 30m, 40m, 50m Halfway)
    const fieldSpan = rightTryX - leftTryX; // 100m equivalent
    const labels = [
      { frac: 0.1, txt: '10', bold: false },
      { frac: 0.2, txt: '20', bold: false },
      { frac: 0.3, txt: '30', bold: false },
      { frac: 0.4, txt: '40', bold: true },
      { frac: 0.5, txt: '50', bold: true },
      { frac: 0.6, txt: '40', bold: true },
      { frac: 0.7, txt: '30', bold: false },
      { frac: 0.8, txt: '20', bold: false },
      { frac: 0.9, txt: '10', bold: false }
    ];

    ctx.font = '900 44px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    labels.forEach(({ frac, txt, bold }) => {
      const lx = leftTryX + fieldSpan * frac;
      ctx.strokeStyle = bold ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.72)';
      ctx.lineWidth = bold ? 7 : 5;
      ctx.beginPath(); ctx.moveTo(lx, topY); ctx.lineTo(lx, botY); ctx.stroke();

      // Painted yardage numbers near top & bottom touchlines
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.fillText(txt, lx, topY + 75);
      ctx.fillText(txt, lx, botY - 75);
    });

    // Dashed 10m & 20m touch-in-field tramlines
    ctx.setLineDash([18, 18]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    [topY + 145, botY - 145].forEach((ty) => {
      ctx.beginPath(); ctx.moveTo(leftTryX, ty); ctx.lineTo(rightTryX, ty); ctx.stroke();
    });
    ctx.setLineDash([]);

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 8;
    return tex;
  }

  function createRugbyBallTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 256);

    // Classic Steeden-style tip bands
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 34);
    ctx.fillRect(0, 222, 512, 34);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 34, 512, 14);
    ctx.fillRect(0, 208, 512, 14);

    // 4 leather panel seams
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    for (let x = 0; x <= 512; x += 128) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
    }

    // Center bold brand stripe + laces
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(24, 114, 210, 28);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(280, 114, 210, 28);

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    return tex;
  }

  function createSoccerBallTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 256);

    // Subtle hexagon seam lines
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    for (let y = 0; y <= 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    // Classic dark pentagon patches distributed around equirectangular map
    const patches = [
      [64, 64, 24], [192, 64, 24], [320, 64, 24], [448, 64, 24],
      [128, 128, 28], [256, 128, 28], [384, 128, 28], [0, 128, 28], [512, 128, 28],
      [64, 192, 24], [192, 192, 24], [320, 192, 24], [448, 192, 24],
      [256, 16, 26], [256, 240, 26]
    ];

    ctx.fillStyle = '#111827';
    patches.forEach(([cx, cy, r]) => {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    });

    // High-visibility accent stripe so spin reads crisply in motion
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.lineTo(512, 128);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    return tex;
  }

  function createNetTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 3;
    const step = 24;
    for (let x = 0; x <= 256; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
    }
    for (let y = 0; y <= 256; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 2);
    return tex;
  }

  function createAdBoardTexture(text, bg1, bg2) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 1024, 0);
    grad.addColorStop(0, bg1);
    grad.addColorStop(0.5, bg2);
    grad.addColorStop(1, bg1);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 128);

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let x = 0; x < 1024; x += 64) {
      ctx.fillRect(x, 0, 6, 128);
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 48px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 512, 66);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    return tex;
  }

  function createJerseyTexture(primary, stripe, number, numColor, collarColor) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = primary;
    ctx.fillRect(0, 0, 256, 256);

    // Vertical athletic stripes
    ctx.fillStyle = stripe;
    ctx.fillRect(28, 0, 32, 256);
    ctx.fillRect(196, 0, 32, 256);

    // Collar trim
    ctx.fillStyle = collarColor || '#ffffff';
    ctx.fillRect(0, 0, 256, 18);

    // Squad number on back/front
    ctx.fillStyle = numColor || '#ffffff';
    ctx.font = '900 104px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), 128, 138);

    return new THREE.CanvasTexture(canvas);
  }

  function getNameplateTexture(label, team, isRugby) {
    const text = String(label || '').trim().slice(0, 16);
    const key = text + '|' + team + '|' + (isRugby ? 'r' : 'f');
    if (nameplateCache.has(key)) return nameplateCache.get(key);

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, 512, 128);

    const borderCol = isRugby
      ? (team === 0 ? '#e2e8f0' : '#4ade80')
      : (team === 0 ? '#f87171' : '#ffffff');

    // Measure text to size the pill neatly
    ctx.font = '900 54px "Segoe UI", system-ui, sans-serif';
    const textW = Math.min(440, Math.max(150, ctx.measureText(text).width + 68));
    const px = (512 - textW) / 2;
    const py = 18;
    const ph = 88;
    const rad = 44;

    // Rounded pill background
    ctx.beginPath();
    ctx.moveTo(px + rad, py);
    ctx.lineTo(px + textW - rad, py);
    ctx.quadraticCurveTo(px + textW, py, px + textW, py + rad);
    ctx.lineTo(px + textW, py + ph - rad);
    ctx.quadraticCurveTo(px + textW, py + ph, px + textW - rad, py + ph);
    ctx.lineTo(px + rad, py + ph);
    ctx.quadraticCurveTo(px, py + ph, px, py + ph - rad);
    ctx.lineTo(px, py + rad);
    ctx.quadraticCurveTo(px, py, px + rad, py);
    ctx.closePath();

    ctx.fillStyle = 'rgba(9, 14, 28, 0.86)';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = borderCol;
    ctx.stroke();

    // Crisp player name text
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, py + ph / 2 + 2, 420);

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    nameplateCache.set(key, tex);
    return tex;
  }

  // --- Build Stadium ---
  function buildStadium() {
    // Pitch ground (slightly wider than playable lines for turf runoff)
    footballPitchTex = createPitchTexture();
    rugbyPitchTex = createRugbyPitchTexture();
    const pitchGeo = new THREE.PlaneGeometry((PITCH_HALF_X + 3.2) * 2, (PITCH_HALF_Z + 2.8) * 2);
    pitchMat = new THREE.MeshStandardMaterial({
      map: footballPitchTex,
      roughness: 0.88,
      metalness: 0.02
    });
    const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
    pitchMesh.rotation.x = -Math.PI / 2;
    pitchMesh.receiveShadow = true;
    scene.add(pitchMesh);

    // Outer stadium apron / track surround
    const surroundGeo = new THREE.PlaneGeometry(170, 130);
    const surroundMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.95
    });
    const surround = new THREE.Mesh(surroundGeo, surroundMat);
    surround.rotation.x = -Math.PI / 2;
    surround.position.y = -0.04;
    surround.receiveShadow = true;
    scene.add(surround);

    // Perimeter LED Advertising Boards (also serve as visual arena walls)
    const adTexLong = createAdBoardTexture('STRIKER 3D  •  MATCHDAY LIVE', '#0f172a', '#0284c7');
    const adTexShort = createAdBoardTexture('GOAL ARENA  •  PRO CUP', '#1e1b4b', '#dc2626');
    const adMatLong = new THREE.MeshStandardMaterial({
      map: adTexLong,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.35,
      roughness: 0.4
    });
    const adMatShort = new THREE.MeshStandardMaterial({
      map: adTexShort,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.3,
      roughness: 0.4
    });
    adBoardMaterials = [adMatLong, adMatShort];

    const boardH = 1.25;
    const boardThick = 0.4;
    // North & South sideline boards
    const sideLen = PITCH_HALF_X * 2 + 1.2;
    const northBoard = new THREE.Mesh(new THREE.BoxGeometry(sideLen, boardH, boardThick), adMatLong);
    northBoard.position.set(0, boardH / 2, -(PITCH_HALF_Z + 0.6));
    scene.add(northBoard);

    const southBoard = new THREE.Mesh(new THREE.BoxGeometry(sideLen, boardH, boardThick), adMatLong);
    southBoard.position.set(0, boardH / 2, PITCH_HALF_Z + 0.6);
    scene.add(southBoard);

    // Endline boards (left & right of each goal)
    const segLen = PITCH_HALF_Z - GOAL_HALF_Z;
    [-1, 1].forEach((sideX) => {
      [-1, 1].forEach((sideZ) => {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(boardThick, boardH, segLen), adMatShort);
        seg.position.set(
          sideX * (PITCH_HALF_X + 0.6),
          boardH / 2,
          sideZ * (GOAL_HALF_Z + segLen / 2)
        );
        scene.add(seg);
      });
    });

    // Football Goals Group (Left = Blue defends at -X, Right = Red defends at +X)
    footballGoalsGroup = new THREE.Group();
    scene.add(footballGoalsGroup);
    goalNets.left = buildGoal(-1);
    goalNets.right = buildGoal(1);

    // Rugby League H-Shaped Goalposts Group (Hidden until Rugby League mode!)
    rugbyGoalsGroup = new THREE.Group();
    rugbyGoalsGroup.visible = false;
    scene.add(rugbyGoalsGroup);
    buildRugbyPosts(-1);
    buildRugbyPosts(1);

    // Corner flags
    cornerFlags = [];
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, side: THREE.DoubleSide });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    [
      [-PITCH_HALF_X, -PITCH_HALF_Z],
      [PITCH_HALF_X, -PITCH_HALF_Z],
      [-PITCH_HALF_X, PITCH_HALF_Z],
      [PITCH_HALF_X, PITCH_HALF_Z]
    ].forEach(([cx, cz]) => {
      const grp = new THREE.Group();
      grp.position.set(cx, 0, cz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 8), poleMat);
      pole.position.y = 0.95;
      grp.add(pole);
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.45), flagMat);
      cloth.position.set(0.38, 1.65, 0);
      grp.add(cloth);
      scene.add(grp);
      cornerFlags.push(cloth);
    });

    // Stadium Stands (4 sides)
    buildStands();

    // 4 Corner Floodlight Towers
    [
      [-52, -36],
      [52, -36],
      [-52, 36],
      [52, 36]
    ].forEach(([tx, tz]) => buildFloodlightTower(tx, tz));
  }

  function buildGoal(sideX) {
    // sideX = -1 (left goal at X=-42), +1 (right goal at X=+42)
    const group = new THREE.Group();
    const gx = sideX * PITCH_HALF_X;
    const postMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.25,
      metalness: 0.6
    });
    const postR = 0.14;

    // Two vertical posts
    [-GOAL_HALF_Z, GOAL_HALF_Z].forEach((pz) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(postR, postR, GOAL_HEIGHT, 12), postMat);
      post.position.set(gx, GOAL_HEIGHT / 2, pz);
      post.castShadow = true;
      group.add(post);

      // Rear bottom stanchion
      const backBar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, GOAL_DEPTH, 8), postMat);
      backBar.rotation.z = Math.PI / 2;
      backBar.position.set(gx + sideX * (GOAL_DEPTH / 2), 0.08, pz);
      group.add(backBar);

      // Rear top support
      const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, GOAL_DEPTH * 0.8, 8), postMat);
      topBar.rotation.z = Math.PI / 2;
      topBar.position.set(gx + sideX * (GOAL_DEPTH * 0.4), GOAL_HEIGHT, pz);
      group.add(topBar);

      // Rear vertical support
      const backPost = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, GOAL_HEIGHT, 8), postMat);
      backPost.position.set(gx + sideX * GOAL_DEPTH, GOAL_HEIGHT / 2, pz);
      group.add(backPost);
    });

    // Crossbar
    const crossbar = new THREE.Mesh(
      new THREE.CylinderGeometry(postR, postR, GOAL_HALF_Z * 2 + postR * 2, 12),
      postMat
    );
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(gx, GOAL_HEIGHT, 0);
    crossbar.castShadow = true;
    group.add(crossbar);

    // Goal Net group (animated on goal impact)
    const netGroup = new THREE.Group();
    const netTex = createNetTexture();
    const netMat = new THREE.MeshBasicMaterial({
      map: netTex,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    // Back net
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HALF_Z * 2, GOAL_HEIGHT), netMat);
    backNet.position.set(gx + sideX * GOAL_DEPTH, GOAL_HEIGHT / 2, 0);
    backNet.rotation.y = Math.PI / 2;
    netGroup.add(backNet);

    // Roof net
    const roofNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_HALF_Z * 2), netMat);
    roofNet.position.set(gx + sideX * (GOAL_DEPTH / 2), GOAL_HEIGHT, 0);
    roofNet.rotation.x = Math.PI / 2;
    netGroup.add(roofNet);

    // Side nets
    [-1, 1].forEach((sz) => {
      const sideNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_HEIGHT), netMat);
      sideNet.position.set(gx + sideX * (GOAL_DEPTH / 2), GOAL_HEIGHT / 2, sz * GOAL_HALF_Z);
      netGroup.add(sideNet);
    });

    group.add(netGroup);
    footballGoalsGroup.add(group);
    return netGroup;
  }

  function buildRugbyPosts(sideX) {
    // Towering H-Shaped Rugby League Goalposts standing right on the Try-Line (X = ±37)
    const TRY_X = 37;
    const POST_Z = 3.2;
    const CROSSBAR_Y = 3.2;
    const POST_H = 11.5;

    const grp = new THREE.Group();
    const gx = sideX * TRY_X;
    const postMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.55 });
    const padMat = new THREE.MeshStandardMaterial({
      color: sideX < 0 ? 0x111827 : 0x15803d,
      roughness: 0.75
    });
    const topFlagMat = new THREE.MeshBasicMaterial({
      color: sideX < 0 ? 0xf8fafc : 0xfacc15,
      side: THREE.DoubleSide
    });

    [-POST_Z, POST_Z].forEach((pz) => {
      // Tall vertical upright
      const upright = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, POST_H, 12), postMat);
      upright.position.set(gx, POST_H / 2, pz);
      upright.castShadow = true;
      grp.add(upright);

      // Thick padded post protector at the bottom (classic Rugby League look!)
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.2, 0.55), padMat);
      pad.position.set(gx, 1.1, pz);
      pad.castShadow = true;
      grp.add(pad);

      // Top wind pennant
      const pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.35), topFlagMat);
      pennant.position.set(gx + sideX * 0.35, POST_H - 0.15, pz);
      grp.add(pennant);
    });

    // Horizontal Crossbar
    const crossbar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, POST_Z * 2 + 0.2, 12),
      postMat
    );
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(gx, CROSSBAR_Y, 0);
    crossbar.castShadow = true;
    grp.add(crossbar);

    rugbyGoalsGroup.add(grp);
  }

  function buildStands() {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7, metalness: 0.3 });

    const tierCount = 6;
    crowdMeshes = [];

    function createStandSide(length, baseDist, rotY, crowdPalette) {
      const grp = new THREE.Group();
      grp.rotation.y = rotY;
      for (let t = 0; t < tierCount; t++) {
        const y = 1.2 + t * 1.45;
        const z = -(baseDist + t * 2.1);
        const step = new THREE.Mesh(new THREE.BoxGeometry(length, 1.45, 2.2), concreteMat);
        step.position.set(0, y, z);
        grp.add(step);

        // Crowd blocks (instanced-feel stylized spectator strips)
        const count = Math.floor(length / 2.2);
        const crowdRow = new THREE.Group();
        for (let i = 0; i < count; i++) {
          if (Math.random() < 0.16) continue;
          const col = crowdPalette[Math.floor(Math.random() * crowdPalette.length)];
          const fan = new THREE.Mesh(
            new THREE.BoxGeometry(0.9, 1.05, 0.7),
            new THREE.MeshLambertMaterial({ color: col })
          );
          const fx = -length / 2 + 1.5 + i * 2.15 + (Math.random() - 0.5) * 0.4;
          fan.position.set(fx, y + 1.15, z + 0.15);
          fan.userData = { baseY: y + 1.15, phase: Math.random() * Math.PI * 2 };
          crowdRow.add(fan);
        }
        grp.add(crowdRow);
        crowdMeshes.push(crowdRow);
      }

      // Canopy roof
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(length + 4, 0.7, 13), roofMat);
      canopy.position.set(0, 12.5, -(baseDist + 6.5));
      canopy.rotation.x = 0.14;
      grp.add(canopy);

      scene.add(grp);
    }

    // North Stand (opposite main broadcast cam — full height)
    createStandSide(92, 33, 0, [0x38bdf8, 0xf87171, 0xfacc15, 0xe2e8f0, 0x3b82f6, 0xef4444]);
    // West Stand (behind Blue goal — Blue home fans!)
    createStandSide(62, 51, Math.PI / 2, [0x2563eb, 0x38bdf8, 0x60a5fa, 0xffffff, 0x1d4ed8]);
    // East Stand (behind Red goal — Red home fans!)
    createStandSide(62, 51, -Math.PI / 2, [0xdc2626, 0xf87171, 0xfb923c, 0xffffff, 0xb91c1c]);
    // South low stand (kept lower so Broadcast camera never gets blocked!)
    const southWall = new THREE.Mesh(new THREE.BoxGeometry(92, 2.2, 4), concreteMat);
    southWall.position.set(0, 1.1, 33.5);
    scene.add(southWall);
  }

  function buildFloodlightTower(x, z) {
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.4 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 29, 8), poleMat);
    pole.position.y = 14.5;
    grp.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(6.5, 3.2, 1.1), poleMat);
    head.position.set(0, 29.2, 0);
    head.lookAt(0, 0, 0);
    grp.add(head);

    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
    const glowPanel = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 2.4), bulbMat);
    glowPanel.position.set(0, 29.2, 0);
    glowPanel.lookAt(0, 0, 0);
    glowPanel.translateZ(0.6);
    grp.add(glowPanel);

    scene.add(grp);
  }

  // --- Ball Mesh ---
  function buildBall() {
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 24, 24);
    const ballMat = new THREE.MeshStandardMaterial({
      map: createSoccerBallTexture(),
      roughness: 0.35,
      metalness: 0.08
    });
    ballMesh = new THREE.Mesh(ballGeo, ballMat);
    ballMesh.castShadow = true;
    ballMesh.position.set(0, BALL_RADIUS, 0);
    scene.add(ballMesh);

    // 3D Oval Rugby League Ball (Steeden prolate spheroid)
    const rBallGeo = new THREE.SphereGeometry(0.42, 22, 18);
    rBallGeo.scale(1.42, 0.88, 0.88);
    const rBallMat = new THREE.MeshStandardMaterial({
      map: createRugbyBallTexture(),
      roughness: 0.42,
      metalness: 0.05
    });
    rugbyBallMesh = new THREE.Mesh(rBallGeo, rBallMat);
    rugbyBallMesh.castShadow = true;
    rugbyBallMesh.visible = false;
    scene.add(rugbyBallMesh);

    ballQuat = new THREE.Quaternion();

    // Soft ground shadow disc for crystal-clear height perception
    const shGeo = new THREE.CircleGeometry(BALL_RADIUS * 1.18, 20);
    const shMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });
    ballShadow = new THREE.Mesh(shGeo, shMat);
    ballShadow.rotation.x = -Math.PI / 2;
    ballShadow.position.y = 0.03;
    scene.add(ballShadow);
  }

  function createRefereeJerseyTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const stripeW = 32;
    for (let x = 0; x < 256; x += stripeW) {
      ctx.fillStyle = (x / stripeW) % 2 === 0 ? '#111827' : '#f8fafc';
      ctx.fillRect(x, 0, stripeW, 256);
    }
    // Black collar trim
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, 256, 22);
    return new THREE.CanvasTexture(canvas);
  }

  function buildReferee() {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const refJerseyMat = new THREE.MeshStandardMaterial({ map: createRefereeJerseyTexture(), roughness: 0.65 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe0ac69, roughness: 0.7 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
    const cardMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    // Torso & black shorts
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.86, 0.42), refJerseyMat);
    torso.position.y = 1.24;
    torso.castShadow = true;
    body.add(torso);

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.34, 0.40), blackMat);
    pelvis.position.y = 0.78;
    pelvis.castShadow = true;
    body.add(pelvis);

    // Head & hair
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 14), skinMat);
    head.position.y = 1.96;
    head.castShadow = true;
    body.add(head);

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.295, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), hairMat);
    hair.position.y = 1.99;
    body.add(hair);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
    [-0.09, 0.09].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), eyeMat);
      eye.position.set(ex, 1.98, 0.25);
      body.add(eye);
    });

    function buildRefArm(side, withCard) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.48, 1.56, 0);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.095, 0.3, 8), refJerseyMat);
      sleeve.position.y = -0.14;
      pivot.add(sleeve);
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.38, 8), skinMat);
      forearm.position.y = -0.44;
      pivot.add(forearm);
      let card = null;
      if (withCard) {
        // 3D Yellow Card held aloft when calling a foul from behind!
        card = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.04), cardMat);
        card.position.set(0, -0.78, 0.08);
        card.visible = false;
        pivot.add(card);
      }
      body.add(pivot);
      return { pivot, card };
    }

    const leftArmObj = buildRefArm(-1, false);
    const rightArmObj = buildRefArm(1, true);

    function buildRefLeg(side) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.20, 0.68, 0);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.105, 0.34, 8), blackMat);
      thigh.position.y = -0.16;
      pivot.add(thigh);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.08, 0.36, 8), blackMat);
      shin.position.y = -0.48;
      pivot.add(shin);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.30), blackMat);
      boot.position.set(0, -0.64, 0.06);
      pivot.add(boot);
      body.add(pivot);
      return pivot;
    }

    const leftLeg = buildRefLeg(-1);
    const rightLeg = buildRefLeg(1);

    // Contact shadow
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    root.add(shadow);

    scene.add(root);
    refereeMesh = {
      root,
      body,
      leftArm: leftArmObj.pivot,
      rightArm: rightArmObj.pivot,
      yellowCard: rightArmObj.card,
      leftLeg,
      rightLeg,
      walkPhase: 0
    };
  }

  // --- Articulated 3D Player Mesh ---
  function createPlayerMesh(p) {
    const root = new THREE.Group();

    const isTeam0 = p.team === 0;
    const isRugby = currentSport === 'rugby';
    let jerseyHex, stripeHex, shortsCol, sockCol;
    let numColor = '#ffffff';
    let collarColor = '#ffffff';

    if (isRugby) {
      // Rugby League: New Zealand (BLACK) vs Australia (GREEN & GOLD)
      if (isTeam0) {
        jerseyHex = '#111827';
        stripeHex = '#e2e8f0';
        shortsCol = 0x09090b;
        sockCol = 0x18181b;
        numColor = '#ffffff';
        collarColor = '#ffffff';
      } else {
        jerseyHex = '#15803d';
        stripeHex = '#facc15';
        shortsCol = 0x14532d;
        sockCol = 0x166534;
        numColor = '#fef08a';
        collarColor = '#facc15';
      }
    } else {
      // Football: Barcelona (RED) vs Real Madrid (WHITE)
      if (isTeam0) {
        jerseyHex = '#dc2626';
        stripeHex = '#991b1b';
        shortsCol = 0x7f1d1d;
        sockCol = 0xdc2626;
        numColor = '#ffffff';
        collarColor = '#facc15';
      } else {
        jerseyHex = '#f8fafc';
        stripeHex = '#e2e8f0';
        shortsCol = 0xf8fafc;
        sockCol = 0xe2e8f0;
        numColor = '#0f172a';
        collarColor = '#facc15';
      }
    }

    if (p.role === 'gk') {
      jerseyHex = isTeam0 ? '#eab308' : '#10b981';
      stripeHex = isTeam0 ? '#fef08a' : '#6ee7b7';
      shortsCol = 0x111827;
      sockCol = isTeam0 ? 0xca8a04 : 0x059669;
      numColor = '#0f172a';
      collarColor = '#ffffff';
    }

    const skinPalette = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
    const hairPalette = [0x1c1917, 0x451a03, 0x78350f, 0xd97706, 0x111827];
    const skinCol = skinPalette[p.id % skinPalette.length];
    const hairCol = hairPalette[(p.id * 3) % hairPalette.length];

    const skinMat = new THREE.MeshStandardMaterial({ color: skinCol, roughness: 0.7 });
    const hairMat = new THREE.MeshStandardMaterial({ color: hairCol, roughness: 0.85 });
    const jerseyMat = new THREE.MeshStandardMaterial({
      map: createJerseyTexture(jerseyHex, stripeHex, p.number, numColor, collarColor),
      roughness: 0.6
    });
    const shortsMat = new THREE.MeshStandardMaterial({ color: shortsCol, roughness: 0.7 });
    const sockMat = new THREE.MeshStandardMaterial({ color: sockCol, roughness: 0.75 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });

    // Body container (allows diving/leaning/jumping animations cleanly)
    const body = new THREE.Group();
    root.add(body);

    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.86, 0.42), jerseyMat);
    torso.position.y = 1.24;
    torso.castShadow = true;
    body.add(torso);

    // Shorts / pelvis
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.34, 0.4), shortsMat);
    pelvis.position.y = 0.78;
    pelvis.castShadow = true;
    body.add(pelvis);

    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.29, 14, 14), skinMat);
    head.position.y = 1.96;
    head.castShadow = true;
    body.add(head);

    // Hair cap
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.305, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
    hair.position.y = 1.99;
    body.add(hair);

    // Subtle eyes/visor orientation markers on front (+Z in local model space)
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
    [-0.1, 0.1].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), eyeMat);
      eye.position.set(ex, 1.98, 0.26);
      body.add(eye);
    });

    // Arms (pivoted at shoulders)
    function buildArm(side) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.5, 1.56, 0);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.3, 8), jerseyMat);
      sleeve.position.y = -0.14;
      pivot.add(sleeve);
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.38, 8), skinMat);
      forearm.position.y = -0.44;
      pivot.add(forearm);
      if (p.role === 'gk') {
        const glove = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.16), gloveMat);
        glove.position.y = -0.66;
        pivot.add(glove);
      }
      body.add(pivot);
      return pivot;
    }
    const leftArm = buildArm(-1);
    const rightArm = buildArm(1);

    // Legs (pivoted at hips)
    function buildLeg(side) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.21, 0.68, 0);
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.34, 8), shortsMat);
      thigh.position.y = -0.16;
      pivot.add(thigh);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.36, 8), sockMat);
      shin.position.y = -0.48;
      pivot.add(shin);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.32), bootMat);
      boot.position.set(0, -0.64, 0.07);
      boot.castShadow = true;
      pivot.add(boot);
      body.add(pivot);
      return pivot;
    }
    const leftLeg = buildLeg(-1);
    const rightLeg = buildLeg(1);

    // Contact shadow
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.65, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    root.add(shadow);

    // Selection ring (illuminated when active controlled player)
    const defaultRingCol = isRugby
      ? (isTeam0 ? 0xe2e8f0 : 0x4ade80)
      : (isTeam0 ? 0xef4444 : 0xffffff);
    const ringMat = new THREE.MeshBasicMaterial({
      color: defaultRingCol,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.05, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    root.add(ring);

    // Direction chevron attached to ring
    const arrowGeo = new THREE.ConeGeometry(0.24, 0.42, 3);
    const arrow = new THREE.Mesh(arrowGeo, ringMat);
    arrow.rotation.x = Math.PI / 2;
    arrow.position.set(0, 0.06, 1.25);
    root.add(arrow);

    // Overhead triangle indicator for active players
    const markerMat = new THREE.MeshBasicMaterial({ color: defaultRingCol });
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.42, 4), markerMat);
    marker.rotation.x = Math.PI;
    marker.position.y = 2.75;
    root.add(marker);

    // Floating 3D Username Nameplate Sprite (always faces active camera!)
    const nameMat = new THREE.SpriteMaterial({
      transparent: true,
      depthTest: false
    });
    const nameSprite = new THREE.Sprite(nameMat);
    nameSprite.position.set(0, 3.45, 0);
    nameSprite.scale.set(3.2, 0.8, 1);
    nameSprite.visible = false;
    root.add(nameSprite);

    // Shot charge ring / arc (visible when charging kick)
    const chargeBg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.22),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    chargeBg.position.set(0, 2.42, 0);
    chargeBg.visible = false;
    root.add(chargeBg);

    const chargeFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.42, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide })
    );
    chargeFill.position.set(0, 0, 0.01);
    chargeBg.add(chargeFill);

    scene.add(root);

    return {
      root,
      body,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      ring,
      ringMat,
      arrow,
      marker,
      markerMat,
      nameSprite,
      nameMat,
      lastNameKey: '',
      chargeBg,
      chargeFill,
      walkPhase: Math.random() * 6
    };
  }

  // --- Particle System (Confetti, Kick Turf, Power Trail) ---
  function spawnParticle(x, y, z, vx, vy, vz, color, size, life, gravity = 12) {
    const geo = new THREE.BoxGeometry(size, size, size);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    particles.push({
      mesh,
      vx,
      vy,
      vz,
      life,
      maxLife: life,
      gravity,
      rotSpeed: (Math.random() - 0.5) * 12
    });
  }

  function spawnGoalExplosion(team) {
    const isRugby = currentSport === 'rugby';
    const colors = isRugby
      ? (team === 0 ? [0x111827, 0xffffff, 0xcbd5e1, 0x94a3b8] : [0x22c55e, 0x15803d, 0xfacc15, 0xffffff])
      : (team === 0 ? [0xef4444, 0xdc2626, 0xfacc15, 0xffffff] : [0xffffff, 0xf8fafc, 0xfacc15, 0xcbd5e1]);
    const gx = team === 0 ? PITCH_HALF_X : -PITCH_HALF_X;

    for (let i = 0; i < 65; i++) {
      const col = colors[i % colors.length];
      const ang = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 14;
      spawnParticle(
        gx,
        1.5 + Math.random() * 2.5,
        (Math.random() - 0.5) * GOAL_HALF_Z * 1.8,
        Math.cos(ang) * spd * 0.6,
        6 + Math.random() * 12,
        Math.sin(ang) * spd,
        col,
        0.24 + Math.random() * 0.22,
        1.6 + Math.random() * 1.2,
        10
      );
    }

    if (team === 0) netShake.right = 1.0;
    else netShake.left = 1.0;

    camState.goalFlash = 2.6;
    camState.goalTeam = team;
    camState.shake = 0.55;
  }

  function spawnKickBurst(x, y, z, power) {
    const count = Math.floor(4 + power * 8);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1.5 + Math.random() * 4 * power;
      spawnParticle(
        x,
        Math.max(0.15, y),
        z,
        Math.cos(a) * s,
        1.5 + Math.random() * 3.5,
        Math.sin(a) * s,
        power > 0.75 ? 0xfacc15 : 0x86efac,
        0.13,
        0.35 + Math.random() * 0.25,
        14
      );
    }
    if (power > 0.8) camState.shake = Math.max(camState.shake, 0.22);
  }

  function spawnTackleDust(x, z) {
    for (let i = 0; i < 8; i++) {
      spawnParticle(
        x + (Math.random() - 0.5) * 0.6,
        0.15,
        z + (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * 3,
        1.2 + Math.random() * 2,
        (Math.random() - 0.5) * 3,
        0x4ade80,
        0.16,
        0.4,
        10
      );
    }
  }

  const RAINBOW_COLORS = [0xff3b30, 0xff9500, 0xfacc15, 0x22c55e, 0x38bdf8, 0xa855f7];

  function spawnRainbowBurst(x, y, z) {
    for (let i = 0; i < 18; i++) {
      const col = RAINBOW_COLORS[i % RAINBOW_COLORS.length];
      const ang = (i / 18) * Math.PI * 2;
      spawnParticle(
        x, y, z,
        Math.cos(ang) * 3.8,
        3.0 + Math.random() * 4.5,
        Math.sin(ang) * 3.8,
        col,
        0.2,
        0.55,
        8
      );
    }
  }

  function spawnChopBurst(x, y, z) {
    for (let i = 0; i < 12; i++) {
      const col = i % 2 === 0 ? 0xfacc15 : 0x4ade80;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 4.2;
      spawnParticle(
        x, Math.max(0.15, y), z,
        Math.cos(ang) * spd,
        1.8 + Math.random() * 3.0,
        Math.sin(ang) * spd,
        col,
        0.16,
        0.38,
        12
      );
    }
  }

  // --- Lighting & Theme ---
  function setupLights() {
    lights.hemi = new THREE.HemisphereLight(0xdbeafe, 0x166534, 0.68);
    scene.add(lights.hemi);

    lights.sun = new THREE.DirectionalLight(0xfff7ed, 1.15);
    lights.sun.position.set(22, 46, 26);
    lights.sun.castShadow = true;
    lights.sun.shadow.mapSize.width = 2048;
    lights.sun.shadow.mapSize.height = 2048;
    lights.sun.shadow.camera.near = 10;
    lights.sun.shadow.camera.far = 130;
    const d = 54;
    lights.sun.shadow.camera.left = -d;
    lights.sun.shadow.camera.right = d;
    lights.sun.shadow.camera.top = d;
    lights.sun.shadow.camera.bottom = -d;
    lights.sun.shadow.bias = -0.0005;
    scene.add(lights.sun);

    lights.fill = new THREE.DirectionalLight(0x93c5fd, 0.4);
    lights.fill.position.set(-30, 26, -24);
    scene.add(lights.fill);

    applyTheme(stadiumTheme);
  }

  function applyTheme(theme) {
    stadiumTheme = theme === 'day' ? 'day' : 'night';
    if (!scene) return;
    if (stadiumTheme === 'day') {
      scene.background = new THREE.Color(0x60a5fa);
      scene.fog = new THREE.Fog(0x7dd3fc, 95, 195);
      lights.hemi.intensity = 0.88;
      lights.sun.intensity = 1.25;
      lights.sun.color.setHex(0xfffbeb);
    } else {
      scene.background = new THREE.Color(0x071022);
      scene.fog = new THREE.Fog(0x071022, 90, 185);
      lights.hemi.intensity = 0.58;
      lights.sun.intensity = 1.18;
      lights.sun.color.setHex(0xe0f2fe);
    }
  }

  // --- Init ---
  function init(container) {
    containerEl = container;
    scene = new THREE.Scene();

    camState.mainPos = new THREE.Vector3(0, 30, 44);
    camState.mainLook = new THREE.Vector3(0, 0, 0);
    camState.p1Pos = new THREE.Vector3(-25, 11, 0);
    camState.p1Look = new THREE.Vector3(0, 1, 0);
    camState.p2Pos = new THREE.Vector3(25, 11, 0);
    camState.p2Look = new THREE.Vector3(0, 1, 0);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    camMain = new THREE.PerspectiveCamera(46, w / h, 0.5, 260);
    camP1 = new THREE.PerspectiveCamera(54, (w / 2) / h, 0.5, 260);
    camP2 = new THREE.PerspectiveCamera(54, (w / 2) / h, 0.5, 260);

    setupLights();
    buildStadium();
    buildBall();
    buildReferee();
    buildPenaltyTarget();

    window.addEventListener('resize', handleResize);
  }

  let penaltyTargetGroup = null;
  let penaltyRingMat = null;
  let penRaycaster = null;

  function buildPenaltyTarget() {
    penRaycaster = new THREE.Raycaster();
    penaltyTargetGroup = new THREE.Group();

    // Translucent glow interior
    const fillGeo = new THREE.CircleGeometry(0.45, 32);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthTest: false
    });
    const fillMesh = new THREE.Mesh(fillGeo, fillMat);
    fillMesh.renderOrder = 998;
    penaltyTargetGroup.add(fillMesh);

    // Crisp outer target ring
    const ringGeo = new THREE.RingGeometry(0.44, 0.59, 36);
    penaltyRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthTest: false
    });
    const ringMesh = new THREE.Mesh(ringGeo, penaltyRingMat);
    ringMesh.renderOrder = 999;
    penaltyTargetGroup.add(ringMesh);

    // Center bullseye dot
    const dotGeo = new THREE.CircleGeometry(0.11, 20);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      depthTest: false
    });
    const dotMesh = new THREE.Mesh(dotGeo, dotMat);
    dotMesh.renderOrder = 1000;
    penaltyTargetGroup.add(dotMesh);

    // 4 subtle crosshair ticks
    const tickMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false });
    [
      [0, 0.68, 0.06, 0.2],
      [0, -0.68, 0.06, 0.2],
      [0.68, 0, 0.2, 0.06],
      [-0.68, 0, 0.2, 0.06]
    ].forEach(([tx, ty, tw, th]) => {
      const tm = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), tickMat);
      tm.position.set(tx, ty, 0);
      tm.renderOrder = 1000;
      penaltyTargetGroup.add(tm);
    });

    penaltyTargetGroup.rotation.y = Math.PI / 2;
    penaltyTargetGroup.visible = false;
    scene.add(penaltyTargetGroup);
  }

  function projectMouseToGoalPlane(clientX, clientY, goalX) {
    if (!renderer || !camMain || !penRaycaster) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    camMain.updateMatrixWorld();
    penRaycaster.setFromCamera(ndc, camMain);
    const ray = penRaycaster.ray;
    if (Math.abs(ray.direction.x) < 0.0001) return null;
    const t = (goalX - ray.origin.x) / ray.direction.x;
    if (t <= 0) return null;
    const hitY = ray.origin.y + ray.direction.y * t;
    const hitZ = ray.origin.z + ray.direction.z * t;
    return {
      y: Math.max(0.45, Math.min(GOAL_HEIGHT - 0.35, hitY)),
      z: Math.max(-(GOAL_HALF_Z - 0.45), Math.min(GOAL_HALF_Z - 0.45, hitZ))
    };
  }

  function handleResize() {
    if (!renderer || !containerEl) return;
    const w = containerEl.clientWidth || window.innerWidth;
    const h = containerEl.clientHeight || window.innerHeight;
    renderer.setSize(w, h);
    camMain.aspect = w / h;
    camMain.updateProjectionMatrix();
    camP1.aspect = (w / 2) / h;
    camP1.updateProjectionMatrix();
    camP2.aspect = (w / 2) / h;
    camP2.updateProjectionMatrix();
  }

  function playerKey(p) {
    return currentSport + ':' + p.id + ':' + p.team + ':' + p.role + ':' + p.number;
  }

  function syncPlayers(players) {
    const validKeys = new Set(players.map(playerKey));
    for (const [key, entry] of playerMeshes.entries()) {
      if (!validKeys.has(key)) {
        scene.remove(entry.root);
        playerMeshes.delete(key);
      }
    }
    players.forEach((p) => {
      const k = playerKey(p);
      if (!playerMeshes.has(k)) {
        playerMeshes.set(k, createPlayerMesh(p));
      }
    });
  }

  function setSport(sport) {
    currentSport = sport === 'rugby' ? 'rugby' : 'football';
    if (!pitchMat) return;
    const isRugby = currentSport === 'rugby';
    pitchMat.map = isRugby ? rugbyPitchTex : footballPitchTex;
    pitchMat.needsUpdate = true;
    if (footballGoalsGroup) footballGoalsGroup.visible = !isRugby;
    if (rugbyGoalsGroup) rugbyGoalsGroup.visible = isRugby;
    if (ballMesh) ballMesh.visible = !isRugby;
    if (rugbyBallMesh) rugbyBallMesh.visible = isRugby;
  }

  function setCameraMode(mode) {
    cameraMode = mode;
  }

  function getCameraMode() {
    return cameraMode;
  }

  // --- Per-Frame Render & Animation ---
  function render(state, dt, localTeamPerspective = 0, timeSec = 0) {
    if (!renderer || !scene) return;

    syncPlayers(state.players);

    // 1. Update Ball mesh + true rolling / spiral rotation
    const b = state.ball;
    const isRugby = state.sport === 'rugby' || currentSport === 'rugby';
    if (isRugby !== (currentSport === 'rugby')) setSport(isRugby ? 'rugby' : 'football');

    const activeBallMesh = isRugby ? rugbyBallMesh : ballMesh;
    activeBallMesh.position.set(b.x, b.y, b.z);

    if (isRugby) {
      if (b.ownerId !== -1) {
        const carrier = state.players.find((p) => p.id === b.ownerId);
        activeBallMesh.rotation.set(0.25, carrier ? -carrier.facing : 0, 0.35);
      } else {
        const spd = Math.hypot(b.vx, b.vz);
        if (spd > 0.3) {
          activeBallMesh.rotation.y = -Math.atan2(b.vz, b.vx);
          activeBallMesh.rotation.z -= dt * (6 + spd * 0.45);
          activeBallMesh.rotation.x += dt * 4;
        }
      }
    } else {
      const hSpd = Math.hypot(b.vx, b.vz);
      if (hSpd > 0.05) {
        const axis = new THREE.Vector3(b.vz / hSpd, 0, -b.vx / hSpd).normalize();
        const angle = (hSpd * dt) / BALL_RADIUS;
        const dq = new THREE.Quaternion().setFromAxisAngle(axis, angle);
        ballQuat.premultiply(dq);
        ballMesh.quaternion.copy(ballQuat);
      }
    }
    // Ground shadow scales with height
    ballShadow.position.set(b.x, 0.03, b.z);
    const heightFactor = Math.max(0.35, 1 - (b.y - BALL_RADIUS) * 0.08);
    ballShadow.scale.set(isRugby ? heightFactor * 1.25 : heightFactor, heightFactor, 1);
    ballShadow.material.opacity = 0.42 * heightFactor;

    // Rainbow Flick, Finesse (Gold), Trivela (Cyan/Violet), and Power Shot trails
    const totalSpd = Math.hypot(b.vx, b.vy, b.vz);
    if (!isRugby && b.rainbowTrail > 0 && state.phase === 'playing') {
      trailTimer += dt;
      if (trailTimer > 0.016) {
        trailTimer = 0;
        const rCol = RAINBOW_COLORS[Math.floor(timeSec * 24) % RAINBOW_COLORS.length];
        spawnParticle(
          b.x + (Math.random() - 0.5) * 0.16,
          b.y + (Math.random() - 0.5) * 0.16,
          b.z + (Math.random() - 0.5) * 0.16,
          -b.vx * 0.04,
          0.4,
          -b.vz * 0.04,
          rCol,
          0.26,
          0.42,
          0.5
        );
      }
    } else if (!isRugby && b.curveTrail > 0 && state.phase === 'playing') {
      trailTimer += dt;
      if (trailTimer > 0.016) {
        trailTimer = 0;
        const isTriv = b.curveType === 'trivela';
        const cCol = isTriv
          ? (Math.floor(timeSec * 20) % 2 === 0 ? 0x38bdf8 : 0xa855f7)
          : (Math.floor(timeSec * 20) % 2 === 0 ? 0xfacc15 : 0xfef08a);
        spawnParticle(
          b.x + (Math.random() - 0.5) * 0.14,
          b.y + (Math.random() - 0.5) * 0.14,
          b.z + (Math.random() - 0.5) * 0.14,
          -b.vx * 0.04,
          0.2,
          -b.vz * 0.04,
          cCol,
          isTriv ? 0.25 : 0.22,
          0.36,
          0
        );
      }
    } else if (totalSpd > 26 && state.phase === 'playing') {
      trailTimer += dt;
      if (trailTimer > 0.018) {
        trailTimer = 0;
        spawnParticle(
          b.x + (Math.random() - 0.5) * 0.2,
          b.y + (Math.random() - 0.5) * 0.2,
          b.z + (Math.random() - 0.5) * 0.2,
          -b.vx * 0.05,
          0.3,
          -b.vz * 0.05,
          isRugby
            ? (state.lastTouchTeam === 0 ? 0xe2e8f0 : 0x4ade80)
            : (state.lastTouchTeam === 0 ? 0xef4444 : 0xffffff),
          0.22,
          0.28,
          0
        );
      }
    }

    // 2. Update Players & Limb Animations
    const activeCamForBillboard = cameraMode === 'split' ? camMain : camMain;
    state.players.forEach((p) => {
      const m = playerMeshes.get(playerKey(p));
      if (!m) return;

      m.root.position.set(p.x, 0, p.z);
      // In local model space, front is +Z. Facing angle `facing` uses atan2(vx, vz) or atan2(dz, dx).
      // Convention in physics.js: facing = Math.atan2(dirZ, dirX), so +X is angle 0, +Z is PI/2.
      // Three.js rotation.y rotates +Z toward +X by +PI/2: rotY = Math.PI/2 - facing.
      m.root.rotation.y = Math.PI / 2 - p.facing;

      const speed = Math.hypot(p.vx, p.vz);
      if (speed > 0.4) {
        m.walkPhase += dt * (4.5 + speed * 0.85);
      }
      const swing = speed > 0.4 ? Math.sin(m.walkPhase) * Math.min(1, speed / 9) * 0.85 : 0;

      // Reset body pose
      m.body.position.y = 0;
      m.body.rotation.x = 0;
      m.body.rotation.y = 0;
      m.body.rotation.z = 0;
      m.leftArm.rotation.z = 0;
      m.rightArm.rotation.z = 0;
      m.leftLeg.rotation.z = 0;
      m.rightLeg.rotation.z = 0;

      const cel = !isRugby && state.phase === 'goal' && state.celebration && state.celebration.active ? state.celebration : null;
      if (cel && p.id === cel.scorerId) {
        // Scorer Corner-Flag Celebration Animation!
        if (!cel.arrived) {
          // Joyful sprint to the corner flag: Airplane wings or double fist-pump!
          m.walkPhase += dt * 7.5;
          const runSwing = Math.sin(m.walkPhase) * 1.0;
          m.leftLeg.rotation.x = runSwing;
          m.rightLeg.rotation.x = -runSwing;
          m.body.position.y = Math.abs(Math.sin(m.walkPhase)) * 0.16;
          m.body.rotation.x = 0.14;
          if (cel.style === 1) {
            // Double fist-pump sprint!
            m.leftArm.rotation.x = -2.55 + Math.sin(timeSec * 15) * 0.35;
            m.rightArm.rotation.x = -2.55 - Math.sin(timeSec * 15) * 0.35;
            m.leftArm.rotation.z = 0.35;
            m.rightArm.rotation.z = -0.35;
          } else {
            // Iconic Airplane / Arms-Out sprint to the corner flag!
            m.leftArm.rotation.x = -0.25;
            m.rightArm.rotation.x = -0.25;
            m.leftArm.rotation.z = 1.32 + Math.sin(timeSec * 10) * 0.12;
            m.rightArm.rotation.z = -1.32 - Math.sin(timeSec * 10) * 0.12;
            m.body.rotation.z = Math.sin(timeSec * 8) * 0.12;
          }
          // Golden celebration sparkles trailing behind the scorer!
          if (Math.random() < 0.45) {
            spawnParticle(
              p.x + (Math.random() - 0.5) * 0.5,
              0.7 + Math.random() * 0.9,
              p.z + (Math.random() - 0.5) * 0.5,
              (Math.random() - 0.5) * 2.2,
              1.6 + Math.random() * 2.4,
              (Math.random() - 0.5) * 2.2,
              Math.random() < 0.5 ? 0xfacc15 : (p.team === 0 ? 0xef4444 : 0xffffff),
              0.14,
              0.42,
              6
            );
          }
        } else {
          const tDone = Math.max(0, (cel.timer || 0) - (cel.arriveTime || 0));
          if (cel.style === 0) {
            // Iconic Corner-Flag Knee Slide!
            m.body.position.y = -0.44;
            m.body.rotation.x = -0.36;
            m.leftLeg.rotation.x = 1.25;
            m.rightLeg.rotation.x = 1.25;
            m.leftArm.rotation.x = -2.45;
            m.rightArm.rotation.x = -2.45;
            m.leftArm.rotation.z = 0.48;
            m.rightArm.rotation.z = -0.48;
            if (tDone < 0.85 && Math.random() < 0.65) {
              spawnParticle(
                p.x + (Math.random() - 0.5) * 0.4, 0.14, p.z + (Math.random() - 0.5) * 0.4,
                -p.vx * 0.25 + (Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, -p.vz * 0.25 + (Math.random() - 0.5) * 2,
                0x4ade80, 0.14, 0.35, 10
              );
            }
          } else if (cel.style === 1) {
            // Iconic SIUUU Leap & Mid-Air Spin at the Corner Flag!
            const jumpPhase = Math.min(1, tDone / 0.62);
            const jumpY = Math.sin(jumpPhase * Math.PI) * 1.15;
            m.body.position.y = jumpY;
            m.body.rotation.y = jumpPhase * Math.PI;
            if (jumpPhase < 0.95) {
              m.leftArm.rotation.x = -2.6;
              m.rightArm.rotation.x = -2.6;
              m.leftLeg.rotation.x = -0.35;
              m.rightLeg.rotation.x = 0.35;
            } else {
              // Wide power landing stance!
              m.leftArm.rotation.x = 0.25;
              m.rightArm.rotation.x = 0.25;
              m.leftArm.rotation.z = 0.95;
              m.rightArm.rotation.z = -0.95;
              m.leftLeg.rotation.z = 0.35;
              m.rightLeg.rotation.z = -0.35;
            }
          } else {
            // Victory Corner-Flag Hops & Fist Pumps!
            const hop = Math.abs(Math.sin(tDone * 8.5));
            m.body.position.y = hop * 0.62;
            m.leftArm.rotation.x = -2.85 + hop * 0.3;
            m.rightArm.rotation.x = -2.85 + hop * 0.3;
            m.leftArm.rotation.z = 0.35;
            m.rightArm.rotation.z = -0.35;
            m.leftLeg.rotation.x = hop * 0.3;
            m.rightLeg.rotation.x = -hop * 0.3;
          }
        }
      } else if (cel && p.team === cel.team && p.role !== 'gk') {
        // Teammates running to the corner flag cheering with arms raised!
        m.leftLeg.rotation.x = swing;
        m.rightLeg.rotation.x = -swing;
        m.leftArm.rotation.x = -2.5 + Math.sin(timeSec * 12 + p.id) * 0.25;
        m.rightArm.rotation.x = -2.5 - Math.sin(timeSec * 12 + p.id) * 0.25;
        m.leftArm.rotation.z = 0.3;
        m.rightArm.rotation.z = -0.3;
        m.body.position.y = Math.abs(Math.sin(timeSec * 9 + p.id)) * 0.14;
      } else if (cel && p.team !== cel.team && p.role !== 'gk') {
        // Conceding opponents slump slightly in disbelief
        m.body.rotation.x = 0.22;
        m.leftArm.rotation.x = 0.15;
        m.rightArm.rotation.x = 0.15;
        m.leftLeg.rotation.x = 0;
        m.rightLeg.rotation.x = 0;
      } else if (p.tackleTimer > 0) {
        if (isRugby) {
          // Head-first airborne Rugby League Dive Tackle (wrapping arms forward!)
          const diveProg = 1 - Math.min(1, p.tackleTimer / 0.36);
          const arcY = Math.sin(diveProg * Math.PI) * 0.65;
          m.body.position.y = 0.25 + arcY;
          m.body.rotation.x = 1.38;
          m.leftArm.rotation.x = -2.65;
          m.rightArm.rotation.x = -2.65;
          m.leftArm.rotation.z = -0.28;
          m.rightArm.rotation.z = 0.28;
          m.leftLeg.rotation.x = 0.32;
          m.rightLeg.rotation.x = 0.14;
        } else {
          // Football feet-first slide tackle pose
          m.body.position.y = -0.42;
          m.body.rotation.x = -1.05;
          m.leftLeg.rotation.x = -0.8;
          m.rightLeg.rotation.x = 0.5;
          m.leftArm.rotation.x = 0.9;
          m.rightArm.rotation.x = -0.6;
        }
      } else if (isRugby && p.inScrum) {
        // Locked head-to-head crouched 3D Rugby League Scrum bind pose with subtle push heave!
        const heave = Math.sin(timeSec * 14 + p.team * Math.PI) * 0.06;
        m.body.position.y = -0.26 + Math.abs(heave) * 0.4;
        m.body.rotation.x = 1.08 + heave;
        m.leftArm.rotation.x = -1.2;
        m.rightArm.rotation.x = -1.2;
        m.leftArm.rotation.z = -0.85;
        m.rightArm.rotation.z = 0.85;
        m.leftLeg.rotation.x = -0.35;
        m.rightLeg.rotation.x = 0.35;
      } else if (isRugby && p.floorTimer > 0) {
        // Lying flat on the grass for 2s after a Dive Tackle (smooth get-up in final 0.35s)
        const getUp = p.floorTimer < 0.35 ? (1 - p.floorTimer / 0.35) : 0;
        m.body.position.y = 0.22 * (1 - getUp);
        m.body.rotation.x = 1.52 * (1 - getUp);
        m.leftArm.rotation.x = -2.2 * (1 - getUp);
        m.rightArm.rotation.x = -2.0 * (1 - getUp);
        m.leftArm.rotation.z = 0.35 * (1 - getUp);
        m.rightArm.rotation.z = -0.35 * (1 - getUp);
        m.leftLeg.rotation.x = 0.12 * (1 - getUp);
        m.rightLeg.rotation.x = -0.08 * (1 - getUp);
      } else if (p.diveTimer > 0 && p.role === 'gk') {
        // Goalkeeper flying dive pose!
        m.body.position.y = 0.45;
        m.body.rotation.z = p.diveDir * 1.25;
        m.leftArm.rotation.x = -2.6;
        m.rightArm.rotation.x = -2.6;
        m.leftLeg.rotation.x = 0.2;
        m.rightLeg.rotation.x = -0.2;
      } else if (p.diveTimer > 0 && p.role !== 'gk') {
        // Rugby Try-Line Diving Grounding Pose!
        m.body.position.y = -0.52;
        m.body.rotation.x = 1.25;
        m.leftArm.rotation.x = -2.6;
        m.rightArm.rotation.x = -2.6;
        m.leftLeg.rotation.x = 0.4;
        m.rightLeg.rotation.x = 0.4;
      } else if (!isRugby && p.rainbowTimer > 0) {
        // Stylish Rainbow Flick: back-heel flick -> agile invulnerable vault hop!
        if (p.rainbowTimer > 0.42) {
          const flickAmt = (p.rainbowTimer - 0.42) / 0.30;
          m.body.position.y = 0.14;
          m.body.rotation.x = 0.34 * flickAmt;
          m.rightLeg.rotation.x = 1.45 * flickAmt; // Back-heel kick up behind!
          m.leftLeg.rotation.x = -0.35;
          m.leftArm.rotation.x = -0.7;
          m.rightArm.rotation.x = -0.7;
          m.leftArm.rotation.z = -0.55;
          m.rightArm.rotation.z = 0.55;
        } else {
          const hopProg = 1 - (p.rainbowTimer / 0.42);
          m.body.position.y = Math.sin(hopProg * Math.PI) * 0.62;
          m.body.rotation.x = 0.18;
          m.leftLeg.rotation.x = -0.55;
          m.rightLeg.rotation.x = 0.55;
          m.leftArm.rotation.x = -1.2;
          m.rightArm.rotation.x = -1.2;
        }
      } else if (!isRugby && p.chopTimer > 0) {
        // Iconic Cristiano Ronaldo Chop: crisp mini-hop + behind-the-heel crossed leg cut!
        const prog = 1 - Math.min(1, p.chopTimer / 0.42);
        const dir = p.chopDir || 1;
        m.body.position.y = Math.sin(prog * Math.PI) * 0.44;
        m.body.rotation.x = 0.22;
        m.body.rotation.z = -dir * Math.sin(prog * Math.PI) * 0.36;
        m.rightLeg.rotation.x = 0.65 * Math.sin(prog * Math.PI);
        m.rightLeg.rotation.z = dir * 0.75 * Math.sin(prog * Math.PI);
        m.leftLeg.rotation.x = -0.35 * Math.sin(prog * Math.PI);
        m.leftArm.rotation.z = -0.7;
        m.rightArm.rotation.z = 0.7;
        m.leftArm.rotation.x = -0.5;
        m.rightArm.rotation.x = -0.5;
      } else if ((state.phase === 'goal' || state.phase === 'try_celebration') && state.lastGoalTeam === p.team) {
        // Goal / Try celebration jump!
        const jump = Math.abs(Math.sin(timeSec * 8 + p.id)) * 0.85;
        m.body.position.y = jump;
        m.leftArm.rotation.x = -2.7;
        m.rightArm.rotation.x = -2.7;
        m.leftLeg.rotation.x = 0.25;
        m.rightLeg.rotation.x = -0.25;
      } else {
        // Standard running + kick + Rugby fend animation
        m.leftLeg.rotation.x = swing;
        m.rightLeg.rotation.x = -swing;
        m.leftArm.rotation.x = p.fendTimer > 0 ? -1.65 : -swing * 0.75;
        m.rightArm.rotation.x = (isRugby && state.ball.ownerId === p.id) ? -0.95 : swing * 0.75;
        m.body.position.y = Math.abs(Math.sin(m.walkPhase)) * Math.min(0.12, speed * 0.01);

        if (p.kickAnim > 0) {
          m.rightLeg.rotation.x = -1.35 * (p.kickAnim / 0.22);
        }
      }

      // Active highlight ring & overhead marker (supports 1v1, 2v2, and multi-player online!)
      const customLabel = state.playerNameById && state.playerNameById[p.id];
      const isP1Active = p.id === state.activeIds[0];
      const isP2Active = p.id === state.activeIds[1];
      const isControlled = !!customLabel || isP1Active || isP2Active;

      m.ring.visible = isControlled;
      m.arrow.visible = isControlled;
      m.marker.visible = isControlled;

      if (isControlled) {
        if (!isRugby && p.rainbowTimer > 0) {
          // Glowing rainbow invulnerability aura while untackleable!
          const rCol = RAINBOW_COLORS[Math.floor(timeSec * 16) % RAINBOW_COLORS.length];
          m.ringMat.color.setHex(rCol);
          m.markerMat.color.setHex(rCol);
        } else if (!isRugby && p.chopTimer > 0) {
          // Electric gold flash ring during Ronaldo Chop!
          m.ringMat.color.setHex(0xfacc15);
          m.markerMat.color.setHex(0xfacc15);
        } else {
          const col = isRugby
            ? (p.team === 0 ? 0xe2e8f0 : (state.redIsBot ? 0xfacc15 : 0x4ade80))
            : (p.team === 0 ? 0xef4444 : 0xffffff);
          m.ringMat.color.setHex(col);
          m.markerMat.color.setHex(col);
        }
        m.marker.position.y = 2.75 + Math.sin(timeSec * 7) * 0.14;

        // Floating 3D username above active player's head during matches
        const label = customLabel || (state.playerLabels && state.playerLabels[p.team]);
        if (!state.isMenuDemo && label) {
          const nk = label + '|' + p.team + '|' + (isRugby ? 'r' : 'f');
          if (m.lastNameKey !== nk) {
            m.lastNameKey = nk;
            m.nameMat.map = getNameplateTexture(label, p.team, isRugby);
            m.nameMat.needsUpdate = true;
          }
          m.nameSprite.position.y = 3.42 + Math.sin(timeSec * 7) * 0.10;
          m.nameSprite.visible = true;
        } else {
          m.nameSprite.visible = false;
        }
      } else {
        m.nameSprite.visible = false;
      }

      // Shot charge bar above player
      if (p.charge > 0.02 && isControlled) {
        m.chargeBg.visible = true;
        m.chargeBg.lookAt(activeCamForBillboard.position);
        const c = Math.min(1, p.charge);
        m.chargeFill.scale.x = Math.max(0.05, c);
        m.chargeFill.position.x = -0.71 * (1 - c);
        const barCol = c < 0.5 ? 0x22c55e : c < 0.82 ? 0xfacc15 : 0xef4444;
        m.chargeFill.material.color.setHex(barCol);
      } else {
        m.chargeBg.visible = false;
      }
    });

    // 2b. Update 3D Football Referee (visible only in Football mode!)
    if (refereeMesh) {
      const ref = state.referee;
      if (!isRugby && ref) {
        refereeMesh.root.visible = true;
        refereeMesh.root.position.set(ref.x, 0, ref.z);
        refereeMesh.root.rotation.y = Math.PI / 2 - ref.facing;
        const rSpd = Math.hypot(ref.vx || 0, ref.vz || 0);
        if (rSpd > 0.35) refereeMesh.walkPhase += dt * (4.5 + rSpd * 0.8);
        const rSwing = rSpd > 0.35 ? Math.sin(refereeMesh.walkPhase) * Math.min(1, rSpd / 8) * 0.8 : 0;

        refereeMesh.leftLeg.rotation.x = rSwing;
        refereeMesh.rightLeg.rotation.x = -rSwing;
        refereeMesh.leftArm.rotation.x = -rSwing * 0.7;
        refereeMesh.body.position.y = Math.abs(Math.sin(refereeMesh.walkPhase)) * Math.min(0.1, rSpd * 0.01);

        if (ref.cardTimer > 0) {
          // Hold Yellow Card straight up high!
          refereeMesh.rightArm.rotation.x = -3.05;
          refereeMesh.yellowCard.visible = true;
        } else {
          refereeMesh.rightArm.rotation.x = rSwing * 0.7;
          refereeMesh.yellowCard.visible = false;
        }
      } else {
        refereeMesh.root.visible = false;
      }
    }

    // 2c. Update 3D Penalty Aiming Circle right inside the goal mouth!
    if (penaltyTargetGroup) {
      const pen = state.penalty;
      const showAim = !isRugby && state.phase === 'penalty' && pen && !pen.kicked;
      penaltyTargetGroup.visible = showAim;
      if (showAim) {
        const atkDir = pen.team === 0 ? 1 : -1;
        const gx = pen.goalX !== undefined ? pen.goalX : (atkDir * PITCH_HALF_X);
        penaltyTargetGroup.position.set(
          gx - atkDir * 0.14,
          pen.aimY !== undefined ? pen.aimY : 1.65,
          pen.aimZ !== undefined ? pen.aimZ : 0
        );
        const pulse = 1 + Math.sin(timeSec * 10) * 0.08;
        penaltyTargetGroup.scale.set(pulse, pulse, 1);
        if (penaltyRingMat) {
          penaltyRingMat.color.setHex(pen.readyTimer > 0 ? 0x38bdf8 : 0xfacc15);
        }
      }
    }

    // 3. Animate Net Ripple, Corner Flags, Crowd & Ad Boards
    ['left', 'right'].forEach((side) => {
      if (netShake[side] > 0) {
        netShake[side] = Math.max(0, netShake[side] - dt * 1.6);
        const s = netShake[side];
        if (goalNets[side]) {
          goalNets[side].position.x = Math.sin(timeSec * 42) * 0.35 * s;
          goalNets[side].position.y = Math.cos(timeSec * 35) * 0.12 * s;
        }
      } else if (goalNets[side]) {
        goalNets[side].position.set(0, 0, 0);
      }
    });

    cornerFlags.forEach((cloth, idx) => {
      cloth.rotation.y = Math.sin(timeSec * 5 + idx) * 0.35;
    });

    const crowdExcite = camState.goalFlash > 0 ? 0.55 : 0.08;
    const crowdSpeed = camState.goalFlash > 0 ? 14 : 3.2;
    crowdMeshes.forEach((row) => {
      for (let i = 0; i < row.children.length; i++) {
        const fan = row.children[i];
        fan.position.y = fan.userData.baseY + Math.abs(Math.sin(timeSec * crowdSpeed + fan.userData.phase)) * crowdExcite;
      }
    });

    if (camState.goalFlash > 0) {
      camState.goalFlash = Math.max(0, camState.goalFlash - dt);
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 22);
      const col = isRugby
        ? (camState.goalTeam === 0 ? 0xe2e8f0 : 0x22c55e)
        : (camState.goalTeam === 0 ? 0xef4444 : 0xf8fafc);
      adBoardMaterials.forEach((mat) => {
        mat.emissive.setHex(col);
        mat.emissiveIntensity = 0.4 + pulse * 1.1;
      });
    } else {
      adBoardMaterials[0].emissive.setHex(0x0c4a6e);
      adBoardMaterials[0].emissiveIntensity = 0.35;
      adBoardMaterials[1].emissive.setHex(0x7f1d1d);
      adBoardMaterials[1].emissiveIntensity = 0.3;
    }

    // 4. Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        scene.remove(pt.mesh);
        pt.mesh.geometry.dispose();
        pt.mesh.material.dispose();
        particles.splice(i, 1);
        continue;
      }
      pt.vy -= pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += pt.rotSpeed * dt;
      pt.mesh.rotation.y += pt.rotSpeed * dt;
      pt.mesh.material.opacity = Math.min(1, pt.life / pt.maxLife);
    }

    // 5. Update Cameras & Render
    camState.shake = Math.max(0, camState.shake - dt * 1.8);
    const sx = (Math.random() - 0.5) * camState.shake;
    const sy = (Math.random() - 0.5) * camState.shake;

    const w = renderer.domElement.clientWidth || window.innerWidth;
    const h = renderer.domElement.clientHeight || window.innerHeight;
    const lerpAmt = Math.min(1, dt * 6.5);

    const p1 = state.players.find((p) => p.id === state.activeIds[0]) || state.players[0];
    const p2 = state.players.find((p) => p.id === state.activeIds[1]) || state.players[1] || p1;

    if (cameraMode === 'split' && state.phase !== 'penalty') {
      renderer.setScissorTest(true);

      // Left viewport: Blue Team (P1) looking toward +X
      const t1Pos = new THREE.Vector3(p1.x - 15.5, 9.5, p1.z * 0.72 + b.z * 0.2);
      const t1Look = new THREE.Vector3(p1.x * 0.4 + b.x * 0.6 + 6, 1.3, p1.z * 0.4 + b.z * 0.6);
      camState.p1Pos.lerp(t1Pos, lerpAmt);
      camState.p1Look.lerp(t1Look, lerpAmt);
      camP1.position.copy(camState.p1Pos).add(new THREE.Vector3(sx, sy, 0));
      camP1.lookAt(camState.p1Look);

      renderer.setViewport(0, 0, Math.floor(w / 2), h);
      renderer.setScissor(0, 0, Math.floor(w / 2), h);
      renderer.render(scene, camP1);

      // Right viewport: Red Team (P2) looking toward -X
      const t2Pos = new THREE.Vector3(p2.x + 15.5, 9.5, p2.z * 0.72 + b.z * 0.2);
      const t2Look = new THREE.Vector3(p2.x * 0.4 + b.x * 0.6 - 6, 1.3, p2.z * 0.4 + b.z * 0.6);
      camState.p2Pos.lerp(t2Pos, lerpAmt);
      camState.p2Look.lerp(t2Look, lerpAmt);
      camP2.position.copy(camState.p2Pos).add(new THREE.Vector3(sx, sy, 0));
      camP2.lookAt(camState.p2Look);

      renderer.setViewport(Math.floor(w / 2), 0, w - Math.floor(w / 2), h);
      renderer.setScissor(Math.floor(w / 2), 0, w - Math.floor(w / 2), h);
      renderer.render(scene, camP2);

      renderer.setScissorTest(false);
    } else {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);

      let targetPos, targetLook;
      if (!isRugby && state.phase === 'penalty' && state.penalty) {
        // Dramatic behind-the-spot Penalty Kick camera looking right into the goal mouth!
        const pen = state.penalty;
        const atkDir = pen.team === 0 ? 1 : -1;
        const spX = pen.spotX !== undefined ? pen.spotX : (atkDir * 32.35);
        const gX = pen.goalX !== undefined ? pen.goalX : (atkDir * PITCH_HALF_X);
        targetPos = new THREE.Vector3(spX - atkDir * 10.6, 4.1, 0);
        targetLook = new THREE.Vector3(gX, 1.85, 0);
      } else if (state.phase === 'scrum') {
        // Tight broadcast angle framing both teams packed down in the 3D Scrum!
        const sxm = state.scrumX || 0;
        const szm = state.scrumZ || 0;
        targetPos = new THREE.Vector3(sxm, 11.5, szm + 15.5);
        targetLook = new THREE.Vector3(sxm, 1.2, szm);
      } else if (state.phase === 'conversion' && state.conversion) {
        // Behind-the-tee Conversion Kick camera aligned along the true diagonal from try spot to H-posts!
        const sign = state.conversion.team === 0 ? 1 : -1;
        const postX = sign * 37;
        const teeX = state.conversion.kickX !== undefined ? state.conversion.kickX : b.x;
        const teeZ = state.conversion.kickZ !== undefined ? state.conversion.kickZ : b.z;
        const dx = postX - teeX;
        const dz = 0 - teeZ;
        const len = Math.hypot(dx, dz) || 1;
        targetPos = new THREE.Vector3(teeX - (dx / len) * 11.5, 5.4, teeZ - (dz / len) * 11.5);
        targetLook = new THREE.Vector3(postX, 4.4, 0);
      } else if (state.phase === 'goal' || state.phase === 'try_celebration') {
        // Follow the scorer running to the corner flag in Football mode!
        const cel = !isRugby && state.celebration && state.celebration.active ? state.celebration : null;
        const scorer = cel ? state.players.find((p) => p.id === cel.scorerId) : null;
        if (cel && scorer) {
          const atkDir = cel.team === 0 ? 1 : -1;
          const zOff = cel.flagZ >= 0 ? -9.5 : 9.5;
          targetPos = new THREE.Vector3(
            Math.max(-36, Math.min(36, scorer.x - atkDir * 8.2)),
            5.2,
            Math.max(-22, Math.min(22, scorer.z + zOff))
          );
          targetLook = new THREE.Vector3(
            scorer.x * 0.78 + cel.flagX * 0.22,
            1.35,
            scorer.z * 0.78 + cel.flagZ * 0.22
          );
        } else {
          // Dramatic zoom toward scoring goal / try zone celebration
          const gx = state.lastGoalTeam === 0 ? (isRugby ? 37 : PITCH_HALF_X - 6) : (isRugby ? -37 : -PITCH_HALF_X + 6);
          targetPos = new THREE.Vector3(gx * 0.76, 15, 22);
          targetLook = new THREE.Vector3(gx, 2, b.z * 0.4);
        }
      } else if (cameraMode === 'action') {
        const myFocus = state.myPlayerId ? state.players.find((pl) => pl.id === state.myPlayerId) : null;
        const focus = myFocus || (localTeamPerspective === 1 ? p2 : p1);
        const dir = focus.team === 1 ? 1 : -1;
        targetPos = new THREE.Vector3(focus.x + dir * 16.5, 10.5, focus.z * 0.75 + b.z * 0.2);
        targetLook = new THREE.Vector3(
          focus.x * 0.4 + b.x * 0.6 - dir * 7,
          1.4,
          focus.z * 0.45 + b.z * 0.55
        );
      } else if (cameraMode === 'top') {
        targetPos = new THREE.Vector3(b.x * 0.42, 54, b.z * 0.3 + 12);
        targetLook = new THREE.Vector3(b.x * 0.42, 0, b.z * 0.3);
      } else {
        // Broadcast TV Stadium Cam (Default)
        const zoomOut = Math.min(8, Math.abs(b.x) * 0.1 + Math.abs(b.z) * 0.14);
        targetPos = new THREE.Vector3(b.x * 0.62, 27 + zoomOut * 0.45, 39 + b.z * 0.32 + zoomOut * 0.5);
        targetLook = new THREE.Vector3(b.x * 0.72, 0.8, b.z * 0.45);
      }

      camState.mainPos.lerp(targetPos, lerpAmt);
      camState.mainLook.lerp(targetLook, lerpAmt);
      camMain.position.copy(camState.mainPos).add(new THREE.Vector3(sx, sy, 0));
      camMain.lookAt(camState.mainLook);
      renderer.render(scene, camMain);
    }
  }

  return {
    PITCH_HALF_X,
    PITCH_HALF_Z,
    GOAL_HALF_Z,
    GOAL_HEIGHT,
    GOAL_DEPTH,
    BALL_RADIUS,
    init,
    render,
    setSport,
    applyTheme,
    setCameraMode,
    getCameraMode,
    projectMouseToGoalPlane,
    spawnGoalExplosion,
    spawnKickBurst,
    spawnTackleDust,
    spawnRainbowBurst,
    spawnChopBurst
  };
})();
