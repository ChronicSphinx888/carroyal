/**
 * Procedural Web Audio API sound system for CAR ROYALE.
 * Synthesizes engine hum, tire drift screech, nitro boost, gunshots,
 * homing missiles, explosions, collisions, pickups, and victory/defeat stingers.
 */
export function createAudioSystem() {
  let ctx = null;
  let masterGain = null;
  let noiseBuffer = null;
  let muted = false;

  // Continuous synth nodes
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineFilter = null;
  let engineGain = null;
  let driftGain = null;
  let boostGain = null;

  function ensureContext() {
    if (ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.45;
      masterGain.connect(ctx.destination);

      // 1-second reusable white noise buffer
      const length = ctx.sampleRate;
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Continuous Engine Synth
      engineOsc1 = ctx.createOscillator();
      engineOsc1.type = 'sawtooth';
      engineOsc1.frequency.value = 55;

      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'triangle';
      engineOsc2.frequency.value = 110;

      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 260;

      engineGain = ctx.createGain();
      engineGain.gain.value = 0;

      engineOsc1.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(masterGain);
      engineOsc1.start();
      engineOsc2.start();

      // Continuous Drift Tire Screech
      const driftSrc = ctx.createBufferSource();
      driftSrc.buffer = noiseBuffer;
      driftSrc.loop = true;
      const driftFilter = ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.value = 1350;
      driftFilter.Q.value = 5.5;
      driftGain = ctx.createGain();
      driftGain.gain.value = 0;
      driftSrc.connect(driftFilter);
      driftFilter.connect(driftGain);
      driftGain.connect(masterGain);
      driftSrc.start();

      // Continuous Nitro Boost Whoosh
      const boostSrc = ctx.createBufferSource();
      boostSrc.buffer = noiseBuffer;
      boostSrc.loop = true;
      const boostFilter = ctx.createBiquadFilter();
      boostFilter.type = 'bandpass';
      boostFilter.frequency.value = 520;
      boostFilter.Q.value = 1.4;
      boostGain = ctx.createGain();
      boostGain.gain.value = 0;
      boostSrc.connect(boostFilter);
      boostFilter.connect(boostGain);
      boostGain.connect(masterGain);
      boostSrc.start();

      return true;
    } catch {
      return false;
    }
  }

  function unlock() {
    if (!ensureContext()) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  function setMuted(val) {
    muted = Boolean(val);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, ctx.currentTime, 0.03);
    }
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function updateEngine({ speed = 0, boosting = false, drifting = false, active = false }) {
    if (!ctx || !engineGain) return;
    const t = ctx.currentTime;
    if (!active || muted || ctx.state !== 'running') {
      engineGain.gain.setTargetAtTime(0, t, 0.06);
      driftGain.gain.setTargetAtTime(0, t, 0.05);
      boostGain.gain.setTargetAtTime(0, t, 0.05);
      return;
    }

    const norm = Math.min(1.2, speed / 42);
    const baseFreq = 46 + norm * 78 + (boosting ? 26 : 0);
    engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.05);
    engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, t, 0.05);
    engineFilter.frequency.setTargetAtTime(220 + norm * 520 + (boosting ? 350 : 0), t, 0.06);
    engineGain.gain.setTargetAtTime(0.08 + norm * 0.08, t, 0.06);

    driftGain.gain.setTargetAtTime(drifting ? 0.09 : 0, t, 0.04);
    boostGain.gain.setTargetAtTime(boosting ? 0.14 : 0, t, 0.04);
  }

  function playTone(freqStart, freqEnd, duration, type = 'sine', vol = 0.25, delay = 0) {
    if (muted || !ensureContext() || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);
    }
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  function playNoiseBurst(duration, filterFreq, q = 1, vol = 0.25, filterType = 'bandpass') {
    if (muted || !ensureContext() || ctx.state !== 'running' || !noiseBuffer) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, t);
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  function playGunshot() {
    const pitch = 0.92 + Math.random() * 0.16;
    playTone(260 * pitch, 75, 0.065, 'square', 0.18);
    playNoiseBurst(0.055, 1600 * pitch, 1.2, 0.2, 'bandpass');
  }

  function playMissileLaunch() {
    playTone(180, 520, 0.28, 'sawtooth', 0.18);
    playNoiseBurst(0.32, 750, 1.0, 0.26, 'bandpass');
  }

  function playExplosion(scale = 1) {
    const v = Math.min(1.2, scale);
    playTone(115, 28, 0.42, 'sine', 0.42 * v);
    playNoiseBurst(0.45, 360, 0.7, 0.45 * v, 'lowpass');
  }

  function playCollision(intensity = 1) {
    const v = Math.min(1, Math.max(0.25, intensity));
    playTone(145, 45, 0.14, 'triangle', 0.3 * v);
    playNoiseBurst(0.11, 650, 1.1, 0.22 * v, 'lowpass');
  }

  function playPickup(type) {
    if (type === 'gun' || type === 'missile') {
      playTone(440, 660, 0.08, 'triangle', 0.22, 0);
      playTone(660, 880, 0.11, 'triangle', 0.24, 0.07);
    } else if (type === 'nitro') {
      playTone(320, 980, 0.22, 'sawtooth', 0.16, 0);
    } else {
      playTone(523.25, 659.25, 0.09, 'sine', 0.22, 0);
      playTone(783.99, 1046.5, 0.14, 'sine', 0.22, 0.08);
    }
  }

  function playStormWarning() {
    playTone(220, 185, 0.18, 'sawtooth', 0.16, 0);
    playTone(220, 165, 0.22, 'sawtooth', 0.16, 0.22);
  }

  function playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      playTone(n, n, i === 3 ? 0.36 : 0.14, 'triangle', 0.26, i * 0.11);
    });
  }

  function playDefeat() {
    playTone(340, 180, 0.22, 'sawtooth', 0.2, 0);
    playTone(180, 75, 0.36, 'sawtooth', 0.22, 0.2);
  }

  return {
    unlock,
    setMuted,
    toggleMute,
    isMuted: () => muted,
    updateEngine,
    playGunshot,
    playMissileLaunch,
    playExplosion,
    playCollision,
    playPickup,
    playStormWarning,
    playVictory,
    playDefeat,
  };
}
