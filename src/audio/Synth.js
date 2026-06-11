// Synth — multi-channel Web Audio synthesis engine.
// Every sound in the game is generated here: no samples, no files.
//
// Signal flow:
//   voices -> musicBus -> lowpass(FX) -> [dry + bitcrush wet] -> compressor -> master -> analyser -> out
//   sfx    -> sfxBus ----------------------------------------------^

const LOOKAHEAD_S = 0.15;   // schedule this far into the future
const TICK_MS = 25;         // scheduler wakeup

export class Synth {
  constructor() {
    this.ctx = null;
    this.unlocked = false;

    this._events = null;
    this._eventIdx = 0;
    this._songStart = 0;     // ctx.currentTime when song t=0
    this._timer = null;
    this._playing = false;
    this._failing = false;

    this._active = new Set(); // live oscillators (for fail pitch-bend)
    this._level = 0;
  }

  // ---------- lifecycle ----------

  unlock() {
    if (this.unlocked) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;

    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 22;
    this.comp.ratio.value = 5;
    this.comp.attack.value = 0.003;
    this.comp.release.value = 0.16;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.55;
    this._fft = new Uint8Array(this.analyser.frequencyBinCount);

    // performance FX bus
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 1;

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 16000;
    this.lowpass.Q.value = 0.8;

    this.crusher = ctx.createWaveShaper();
    this.crusher.curve = makeCrushCurve(6);
    this.crusher.oversample = 'none';
    this.crushWet = ctx.createGain(); this.crushWet.gain.value = 0;
    this.crushDry = ctx.createGain(); this.crushDry.gain.value = 1;

    // harmonic "exciter" highshelf for fever brightness
    this.shelf = ctx.createBiquadFilter();
    this.shelf.type = 'highshelf';
    this.shelf.frequency.value = 3200;
    this.shelf.gain.value = 0;

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.8;

    this.musicBus.connect(this.lowpass);
    this.lowpass.connect(this.crushDry);
    this.lowpass.connect(this.crusher);
    this.crusher.connect(this.crushWet);
    this.crushDry.connect(this.shelf);
    this.crushWet.connect(this.shelf);
    this.shelf.connect(this.comp);
    this.sfxBus.connect(this.comp);
    this.comp.connect(this.master);
    this.master.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    // shared noise buffer (1s white noise)
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.unlocked = true;
  }

  /** Output-compensated "what the player hears right now" song time, in seconds. */
  songTime() {
    if (!this._playing || !this.ctx) return -999;
    const lat = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    return this.ctx.currentTime - this._songStart - lat;
  }

  /** Map a performance.now() timestamp (e.g. raw key event) to song time. */
  songTimeAt(perfMs) {
    const dt = (perfMs - performance.now()) / 1000;
    return this.songTime() + dt;
  }

  play(songData) {
    if (this._wipeTimeout) { clearTimeout(this._wipeTimeout); this._wipeTimeout = null; }
    for (const o of this._active) { try { o.stop(); } catch (_) {} }
    this._active.clear();
    this._events = songData.audioEvents;
    this._eventIdx = 0;
    this._failing = false;
    this._duration = songData.duration;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this._songStart = this.ctx.currentTime + 0.1;
    this._playing = true;
    this.lowpass.frequency.cancelScheduledValues(0);
    this.lowpass.frequency.value = 16000;
    this.crushWet.gain.value = 0;
    this.crushDry.gain.value = 1;
    this.shelf.gain.value = 0;
    this.musicBus.gain.cancelScheduledValues(0);
    this.musicBus.gain.value = 1;
    this._timer = setInterval(() => this._tick(), TICK_MS);
  }

  stop(fadeS = 0.15) {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    this._playing = false;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, t);
    this.musicBus.gain.linearRampToValueAtTime(0, t + fadeS);
    const wipe = setTimeout(() => {
      for (const o of this._active) { try { o.stop(); } catch (_) {} }
      this._active.clear();
      this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
      this.musicBus.gain.value = 1;
    }, fadeS * 1000 + 60);
    this._wipeTimeout = wipe;
  }

  _tick() {
    if (!this._playing || this._failing) return;
    const horizon = this.ctx.currentTime - this._songStart + LOOKAHEAD_S;
    const ev = this._events;
    while (this._eventIdx < ev.length && ev[this._eventIdx].t <= horizon) {
      const e = ev[this._eventIdx++];
      const at = this._songStart + e.t;
      if (at < this.ctx.currentTime - 0.02) continue; // missed scheduling window (tab hidden)
      this._dispatch(e, at);
    }
  }

  _dispatch(e, at) {
    switch (e.type) {
      case 'kick':  this._kick(at); break;
      case 'sub':   this._sub(at, e.freq, e.dur); break;
      case 'hat':   this._hat(at, e.open, e.accent); break;
      case 'snare': this._snare(at, e.soft); break;
      case 'arp':   this._arp(at, e.freq, e.dur, e.bright); break;
      case 'stab':  this._stab(at, e.freqs, e.dur); break;
      case 'pad':   this._pad(at, e.freqs, e.dur); break;
      case 'riser': this._riser(at, e.dur); break;
    }
  }

  // ---------- voice registry ----------

  _osc(type, freq, at) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    this._active.add(o);
    o.onended = () => this._active.delete(o);
    return o;
  }

  _env(at, a, peak, d, sustain = 0, r = 0.01, end = null) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + a);
    g.gain.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), at + a + d);
    if (end !== null) g.gain.exponentialRampToValueAtTime(0.0001, end + r);
    return g;
  }

  // ---------- music voices ----------

  _kick(at) {
    const o = this._osc('sine', 150, at);
    o.frequency.exponentialRampToValueAtTime(44, at + 0.11);
    const g = this._env(at, 0.002, 1.0, 0.24, 0, 0.01, at + 0.26);
    o.connect(g); g.connect(this.musicBus);
    o.start(at); o.stop(at + 0.3);
    // click transient
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const ng = this._env(at, 0.001, 0.25, 0.025, 0, 0.005, at + 0.03);
    const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
    n.connect(hp); hp.connect(ng); ng.connect(this.musicBus);
    n.start(at); n.stop(at + 0.05);
  }

  _sub(at, freq, dur) {
    const o = this._osc('sine', freq, at);
    const o2 = this._osc('triangle', freq * 2.001, at);
    const g = this._env(at, 0.008, 0.55, dur * 0.7, 0.12, 0.05, at + dur);
    const g2 = this.ctx.createGain(); g2.gain.value = 0.18;
    o.connect(g);
    o2.connect(g2); g2.connect(g);
    g.connect(this.musicBus);
    o.start(at); o.stop(at + dur + 0.1);
    o2.start(at); o2.stop(at + dur + 0.1);
  }

  _hat(at, open, accent) {
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    n.playbackRate.value = 1.7;
    const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 8200;
    const dur = open ? 0.22 : 0.045;
    const g = this._env(at, 0.001, (accent ? 0.16 : 0.09) * (open ? 1.4 : 1), dur, 0, 0.01, at + dur);
    n.connect(hp); hp.connect(g); g.connect(this.musicBus);
    n.start(at, Math.random() * 0.4); n.stop(at + dur + 0.05);
  }

  _snare(at, soft) {
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.7;
    const g = this._env(at, 0.001, soft ? 0.22 : 0.42, 0.12, 0, 0.02, at + 0.16);
    n.connect(bp); bp.connect(g); g.connect(this.musicBus);
    n.start(at, Math.random() * 0.3); n.stop(at + 0.2);
    const o = this._osc('triangle', 196, at);
    o.frequency.exponentialRampToValueAtTime(150, at + 0.06);
    const og = this._env(at, 0.001, soft ? 0.14 : 0.3, 0.07, 0, 0.01, at + 0.09);
    o.connect(og); og.connect(this.musicBus);
    o.start(at); o.stop(at + 0.12);
  }

  _arp(at, freq, dur, bright) {
    const o = this._osc('sawtooth', freq, at);
    const o2 = this._osc('sawtooth', freq, at);
    o2.detune.setValueAtTime(9, at);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(bright ? 5200 : 2400, at);
    f.frequency.exponentialRampToValueAtTime(700, at + dur);
    f.Q.value = 5;
    const g = this._env(at, 0.004, 0.16, dur * 0.8, 0.02, 0.02, at + dur);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicBus);
    o.start(at); o.stop(at + dur + 0.05);
    o2.start(at); o2.stop(at + dur + 0.05);
  }

  _stab(at, freqs, dur) {
    for (const fq of freqs) {
      const o = this._osc('square', fq, at);
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime(3000, at);
      f.frequency.exponentialRampToValueAtTime(500, at + dur);
      const g = this._env(at, 0.005, 0.085, dur, 0.01, 0.05, at + dur);
      o.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(at); o.stop(at + dur + 0.1);
    }
  }

  _pad(at, freqs, dur) {
    for (const fq of freqs) {
      const o = this._osc('sawtooth', fq, at);
      const o2 = this._osc('sawtooth', fq, at); o2.detune.value = -7;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200; f.Q.value = 0.5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(0.05, at + dur * 0.3);
      g.gain.setValueAtTime(0.05, at + dur * 0.7);
      g.gain.linearRampToValueAtTime(0.0001, at + dur);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(at); o.stop(at + dur + 0.05);
      o2.start(at); o2.stop(at + dur + 0.05);
    }
  }

  _riser(at, dur) {
    const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.5;
    f.frequency.setValueAtTime(300, at);
    f.frequency.exponentialRampToValueAtTime(7000, at + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.16, at + dur);
    g.gain.linearRampToValueAtTime(0.0001, at + dur + 0.05);
    n.connect(f); f.connect(g); g.connect(this.musicBus);
    n.start(at); n.stop(at + dur + 0.1);
  }

  // ---------- performance-reactive FX bus ----------

  /** combo01: 0..1 normalized combo heat; health01: groove gauge. */
  setPerformance(combo01, health01, fever) {
    if (!this.unlocked || !this._playing || this._failing) return;
    const t = this.ctx.currentTime;
    // muffle when hurt, open up + sparkle on combo
    const cutoff = 500 + Math.pow(health01, 1.6) * (9000 + combo01 * 9000);
    this.lowpass.frequency.setTargetAtTime(cutoff, t, 0.12);
    this.shelf.gain.setTargetAtTime(fever ? 7 : combo01 * 4, t, 0.2);
    const crush = health01 < 0.35 ? (0.35 - health01) * 1.6 : 0;
    this.crushWet.gain.setTargetAtTime(Math.min(crush, 0.6), t, 0.1);
    this.crushDry.gain.setTargetAtTime(1 - Math.min(crush, 0.6) * 0.7, t, 0.1);
  }

  /** Slow-motion vinyl-stop failure: bend every live voice down an octave+. */
  failSequence() {
    if (this._failing) return;
    this._failing = true;
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    const t = this.ctx.currentTime;
    const RAMP = 2.2;
    for (const o of this._active) {
      try {
        o.detune.cancelScheduledValues(t);
        o.detune.setValueAtTime(o.detune.value, t);
        o.detune.linearRampToValueAtTime(o.detune.value - 2400, t + RAMP);
        o.stop(t + RAMP + 0.2);
      } catch (_) {}
    }
    this.lowpass.frequency.cancelScheduledValues(t);
    this.lowpass.frequency.setValueAtTime(this.lowpass.frequency.value, t);
    this.lowpass.frequency.exponentialRampToValueAtTime(180, t + RAMP);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, t);
    this.musicBus.gain.linearRampToValueAtTime(0, t + RAMP + 0.4);
    // dying power-hum
    const o = this._osc('sawtooth', 55, t);
    o.frequency.exponentialRampToValueAtTime(18, t + RAMP);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.linearRampToValueAtTime(0, t + RAMP);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + RAMP + 0.1);
    setTimeout(() => { this._playing = false; }, (RAMP + 0.5) * 1000);
  }

  get failing() { return this._failing; }
  get playing() { return this._playing; }

  /** 0..1 master loudness for visual pulsing. */
  level() {
    if (!this.unlocked) return 0;
    this.analyser.getByteFrequencyData(this._fft);
    let sum = 0;
    const n = Math.min(20, this._fft.length); // bass-weighted
    for (let i = 0; i < n; i++) sum += this._fft[i];
    this._level = this._level * 0.6 + (sum / (n * 255)) * 0.4;
    return this._level;
  }

  // ---------- SFX (UI + judgments) ----------

  _blip(freq, dur, type = 'sine', vol = 0.25, slideTo = null) {
    if (!this.unlocked) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
  }

  hitSfx(judgment) {
    switch (judgment) {
      case 'marvelous': this._blip(1560, 0.09, 'triangle', 0.3); this._blip(2340, 0.14, 'sine', 0.16); break;
      case 'perfect':   this._blip(1180, 0.08, 'triangle', 0.26); break;
      case 'great':     this._blip(820, 0.07, 'triangle', 0.2); break;
    }
  }

  missSfx() { this._blip(190, 0.18, 'sawtooth', 0.18, 70); }
  uiMove()  { this._blip(700, 0.05, 'square', 0.08); }
  uiBack()  { this._blip(420, 0.07, 'square', 0.08, 260); }
  uiConfirm() { this._blip(620, 0.07, 'square', 0.12); this._blip(930, 0.12, 'square', 0.1); }
}

function makeCrushCurve(bits) {
  const n = 4096, curve = new Float32Array(n);
  const steps = Math.pow(2, bits);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.round(x * steps) / steps;
  }
  return curve;
}
