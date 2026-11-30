// ============================================================================
// STRIKER 3D - Procedural Web Audio Sound Engine
// ============================================================================
window.GameAudio = (function () {
  let ctx = null;
  let muted = false;
  let crowdNode = null;
  let crowdGain = null;

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function setMuted(m) {
    muted = !!m;
    if (crowdGain && ctx) {
      crowdGain.gain.setTargetAtTime(muted ? 0 : 0.035, ctx.currentTime, 0.1);
    }
  }

  function isMuted() {
    return muted;
  }

  function startCrowdAmbience() {
    const c = ensureContext();
    if (!c || crowdNode) return;
    try {
      const bufferSize = c.sampleRate * 3;
      const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.015) * 0.6;
      }
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 520;
      filter.Q.value = 0.8;

      const gain = c.createGain();
      gain.gain.value = muted ? 0 : 0.035;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(c.destination);
      src.start();

      crowdNode = src;
      crowdGain = gain;
    } catch (e) {}
  }

  function playKick(power = 0.6) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const p = Math.max(0.15, Math.min(1.2, power));

    // Low thump
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150 + p * 80, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.13);

    gain.gain.setValueAtTime(0.32 * p, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    // Crisp leather slap noise
    const bufLen = Math.floor(c.sampleRate * 0.06);
    const buf = c.createBuffer(1, bufLen, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.25));
    }
    const nSrc = c.createBufferSource();
    nSrc.buffer = buf;
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 900 + p * 700;
    const nGain = c.createGain();
    nGain.gain.setValueAtTime(0.18 * p, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    nSrc.connect(filt);
    filt.connect(nGain);
    nGain.connect(c.destination);
    nSrc.start(now);
  }

  function playPostHit() {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    [520, 785, 1180].forEach((freq, idx) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.16 / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.46);
    });
  }

  function playTackle() {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const bufLen = Math.floor(c.sampleRate * 0.18);
    const buf = c.createBuffer(1, bufLen, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.sin((i / bufLen) * Math.PI);
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const filt = c.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(1400, now);
    filt.frequency.exponentialRampToValueAtTime(300, now + 0.18);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filt);
    filt.connect(gain);
    gain.connect(c.destination);
    src.start(now);
  }

  function playWhistle(long = false) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const dur = long ? 0.55 : 0.24;

    const osc = c.createOscillator();
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    const gain = c.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(2850, now);
    lfo.frequency.value = 34;
    lfoGain.gain.value = 110;

    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.02);
    gain.gain.setValueAtTime(0.15, now + dur - 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);
  }

  function playGoalRoar() {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;

    // Crowd roar swell
    const dur = 2.2;
    const bufLen = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, bufLen, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufLen; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.06 * w) / 1.06;
      d[i] = last * 3.5;
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(750, now);
    filt.frequency.linearRampToValueAtTime(1150, now + 0.5);
    filt.frequency.linearRampToValueAtTime(550, now + dur);
    filt.Q.value = 0.6;

    const gain = c.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.18);
    gain.gain.setValueAtTime(0.24, now + 1.0);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filt);
    filt.connect(gain);
    gain.connect(c.destination);
    src.start(now);

    // Celebratory stadium horn chord
    [220, 277.18, 329.63, 440].forEach((freq) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.045, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      osc.connect(lp);
      lp.connect(g);
      g.connect(c.destination);
      osc.start(now);
      osc.stop(now + 1.2);
    });
  }

  function playBeep(high = false) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(high ? 880 : 520, now);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  function playRainbowFlick() {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    // Crisp heel flick + rising rainbow chime arpeggio
    playKick(0.5);
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.19);
    });
  }

  function playRonaldoChop() {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    // Crisp tight boot snap + rapid directional turf cut
    playKick(0.45);
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.11);
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 1100;
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(filt);
    filt.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  function playCurveShot(isTrivela) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime;
    playKick(isTrivela ? 0.95 : 0.72);
    // Crisp curling whip swoosh
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = isTrivela ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(isTrivela ? 420 : 640, now);
    osc.frequency.exponentialRampToValueAtTime(isTrivela ? 980 : 1220, now + 0.16);
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = isTrivela ? 900 : 1400;
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(filt);
    filt.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  return {
    ensureContext,
    setMuted,
    isMuted,
    startCrowdAmbience,
    playKick,
    playPostHit,
    playTackle,
    playWhistle,
    playGoalRoar,
    playBeep,
    playRainbowFlick,
    playRonaldoChop,
    playCurveShot
  };
})();
