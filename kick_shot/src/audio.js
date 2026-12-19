/* KICK — procedural Web Audio foley engine (no external assets). */
(function () {
  'use strict';

  window.KICK = window.KICK || {};

  var PENTA_FALLBACK = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];
  var MASTER_LEVEL = 0.85;
  var REVERB_MIX = 0.12;
  var LP_NORMAL = 18000;
  var LP_HIT = 480;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ±5% random variation so repeated triggers never sound mechanical. */
  function rnd5() { return 0.95 + Math.random() * 0.1; }

  function SoundEngine() {
    this.muted = false;
    this.ctx = null;
    this.sfxBus = null;
    this.masterLowPass = null;
    this.compressor = null;
    this.masterGain = null;
    this.convolver = null;
    this.wetGain = null;
    this._noiseBuffer = null;
    this._lastShell = -1;
    this._init();
  }

  SoundEngine.prototype._init = function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      var ctx = new AC();
      this.ctx = ctx;

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 1;

      this.masterLowPass = ctx.createBiquadFilter();
      this.masterLowPass.type = 'lowpass';
      this.masterLowPass.frequency.value = LP_NORMAL;
      this.masterLowPass.Q.value = 0.7;

      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -18;
      this.compressor.knee.value = 14;
      this.compressor.ratio.value = 5;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.14;

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = MASTER_LEVEL;

      this.convolver = ctx.createConvolver();
      this.convolver.buffer = this._buildImpulse(ctx);
      this.wetGain = ctx.createGain();
      this.wetGain.gain.value = REVERB_MIX;

      /* Sources -> sfxBus -> masterLowPass -> compressor -> masterGain -> out
         with a parallel short convolver send for tight "indoor range" air. */
      this.sfxBus.connect(this.masterLowPass);
      this.masterLowPass.connect(this.compressor);
      this.masterLowPass.connect(this.convolver);
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);
    } catch (e) {
      this.ctx = null;
      this.sfxBus = null;
      this.masterLowPass = null;
      this.compressor = null;
      this.masterGain = null;
      this.convolver = null;
      this.wetGain = null;
    }
  };

  /* 0.20s exponentially decaying stereo noise impulse response. */
  SoundEngine.prototype._buildImpulse = function (ctx) {
    var sr = ctx.sampleRate || 44100;
    var len = Math.max(1, Math.floor(sr * 0.2));
    var buf = ctx.createBuffer(2, len, sr);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        var x = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - x, 3.2) * Math.exp(-3.2 * x);
      }
    }
    return buf;
  };

  SoundEngine.prototype._getNoise = function () {
    if (this._noiseBuffer) return this._noiseBuffer;
    var ctx = this.ctx;
    var len = Math.max(1, Math.floor((ctx.sampleRate || 44100) * 1));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._noiseBuffer = buf;
    return buf;
  };

  SoundEngine.prototype._ready = function () {
    return !!(this.ctx && this.sfxBus && !this.muted && this.ctx.state === 'running');
  };

  SoundEngine.prototype.unlock = function () {
    if (!this.ctx) this._init();
    if (!this.ctx) return;
    try {
      if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
        var p = this.ctx.resume();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) { /* graceful degradation */ }
  };

  SoundEngine.prototype.setMuted = function (m) {
    this.muted = !!m;
    var g = this.masterGain;
    if (g && this.ctx) {
      try {
        var t = this.ctx.currentTime;
        var target = this.muted ? 0 : MASTER_LEVEL;
        g.gain.cancelScheduledValues(t);
        if (g.gain.setTargetAtTime) g.gain.setTargetAtTime(target, t, 0.015);
        else g.gain.value = target;
      } catch (e) {
        try { g.gain.value = this.muted ? 0 : MASTER_LEVEL; } catch (e2) {}
      }
    }
  };

  SoundEngine.prototype.toggleMute = function () {
    this.setMuted(!this.muted);
    return this.muted;
  };

  /* ---- synth primitives ------------------------------------------------ */

  SoundEngine.prototype._env = function (t, peak, attack, dur) {
    var ctx = this.ctx;
    var g = ctx.createGain();
    attack = Math.max(0.0005, Math.min(attack, dur * 0.5));
    var p = Math.max(0.0002, peak);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(p, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.sfxBus);
    return g;
  };

  SoundEngine.prototype._tone = function (type, f0, f1, t, dur, peak, opts) {
    var ctx = this.ctx;
    opts = opts || {};
    var r = opts.r || rnd5();
    var a0 = Math.max(1, f0 * r);
    var a1 = Math.max(1, f1 * r);
    var o = ctx.createOscillator();
    o.type = type;
    try { o.frequency.setValueAtTime(a0, t); } catch (e) { o.frequency.value = a0; }
    if (Math.abs(a1 - a0) > 0.01) {
      try { o.frequency.exponentialRampToValueAtTime(a1, t + dur); } catch (e) {}
    }
    var node = o;
    if (opts.filter) {
      var f = ctx.createBiquadFilter();
      f.type = opts.filter;
      f.frequency.setValueAtTime(Math.max(20, opts.freq || 1000), t);
      if (opts.freqTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqTo), t + dur);
      f.Q.value = opts.q == null ? 0.7 : opts.q;
      o.connect(f);
      node = f;
    }
    var g = this._env(t, peak, opts.attack || Math.min(0.004, dur * 0.25), dur);
    node.connect(g);
    try { o.start(t); o.stop(t + dur + 0.03); } catch (e) {}
  };

  SoundEngine.prototype._noise = function (t, dur, peak, ftype, f0, f1, q, opts) {
    var ctx = this.ctx;
    opts = opts || {};
    var r = opts.r || rnd5();
    var buf = this._getNoise();
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var f = ctx.createBiquadFilter();
    f.type = ftype || 'bandpass';
    var a0 = Math.max(20, f0 * r);
    var a1 = Math.max(20, (f1 || f0) * r);
    f.frequency.setValueAtTime(a0, t);
    if (opts.midF) {
      var midT = t + dur * (opts.midT == null ? 0.32 : opts.midT);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, opts.midF * r), midT);
      f.frequency.exponentialRampToValueAtTime(a1, t + dur);
    } else if (Math.abs(a1 - a0) > 0.01) {
      f.frequency.exponentialRampToValueAtTime(a1, t + dur);
    }
    f.Q.value = q == null ? 1 : q;
    src.connect(f);
    var g = this._env(t, peak, opts.attack || Math.min(0.003, dur * 0.25), dur);
    f.connect(g);
    var offset = Math.random() * 0.35;
    try {
      src.start(t, offset, dur + 0.02);
      src.stop(t + dur + 0.04);
    } catch (e) {}
  };

  SoundEngine.prototype._penta = function () {
    var cfg = window.KICK && window.KICK.CONFIG;
    var p = cfg && cfg.PENTATONIC;
    if (p && p.length) return p;
    return PENTA_FALLBACK;
  };

  /* ---- gunplay --------------------------------------------------------- */

  SoundEngine.prototype.playShot = function (isPiercing, isOvercharge) {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var heavy = !!(isPiercing || isOvercharge);
    var rr = rnd5();

    /* hammer transient: high-passed noise, 14ms */
    this._noise(t, 0.014, 0.34, 'highpass', 2600, 2600, 0.7, { r: rr });
    /* chamber low kick */
    if (heavy) {
      this._tone('sine', 175, 34, t, 0.13, 0.64, { r: rr });
      this._tone('triangle', 120, 40, t, 0.09, 0.2, { r: rr });
    } else {
      this._tone('sine', 230, 48, t, 0.09, 0.5, { r: rr });
    }
    /* air crack: band-passed noise sweep */
    this._noise(t, 0.105, 0.28, 'bandpass', 1100, 3200, 1.4, { r: rr });
    /* piercing / overcharge metallic ping */
    if (heavy) {
      this._tone('triangle', 1180, 1180, t, 0.07, 0.16, { r: rr });
      this._tone('sine', 2360, 2360, t, 0.05, 0.07, { r: rr });
    }
  };

  SoundEngine.prototype.playShellBounce = function (energy) {
    if (!this._ready()) return;
    var now = this.ctx.currentTime;
    if (this._lastShell >= 0 && (now - this._lastShell) < 0.045) return;
    this._lastShell = now;
    var e = clamp(typeof energy === 'number' && isFinite(energy) ? energy : 0.6, 0.05, 1);
    var t = now + 0.001;
    var f = 3900 + Math.random() * 1300;
    this._tone('sine', f, f * 0.94, t, 0.018, 0.05 + 0.12 * e);
    this._tone('sine', f * 1.52, f * 1.5, t, 0.013, 0.03 + 0.04 * e);
  };

  SoundEngine.prototype.playEnemyHit = function (hpRatio, isArmored) {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var hr = clamp(typeof hpRatio === 'number' && isFinite(hpRatio) ? hpRatio : 1, 0, 1);
    var pitch = 1 + (1 - hr) * 0.42;
    if (isArmored) {
      this._tone('triangle', 185 * pitch, 92 * pitch, t, 0.09, 0.36);
      this._tone('sine', 96 * pitch, 58 * pitch, t, 0.065, 0.22);
      this._noise(t, 0.028, 0.18, 'bandpass', 760 * pitch, 520 * pitch, 2.2);
      this._noise(t, 0.012, 0.1, 'highpass', 3200, 3200, 0.7);
    } else {
      this._noise(t, 0.022, 0.22, 'bandpass', 1550 * pitch, 900 * pitch, 2.6);
      this._tone('triangle', 780 * pitch, 420 * pitch, t, 0.032, 0.18);
    }
  };

  SoundEngine.prototype.playEnemyKill = function (type, combo, isInterrupt) {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    var penta = this._penta();
    var c = (typeof combo === 'number' && isFinite(combo)) ? Math.floor(combo) : 1;
    var idx = clamp(c - 1, 0, penta.length - 1);
    var f = penta[idx];

    /* burst noise pulse */
    this._noise(t, 0.16, 0.4, 'lowpass', 2400, 320, 0.8, { r: rr });
    this._noise(t, 0.05, 0.22, 'highpass', 3200, 3200, 0.7, { r: rr });
    this._tone('sine', 150, 48, t, 0.13, 0.3, { r: rr });

    /* pentatonic bell overtone */
    this._tone('triangle', f, f, t, 0.24, 0.25, { r: rr, attack: 0.003 });
    this._tone('sine', f * 2, f * 2, t, 0.17, 0.09, { r: rr, attack: 0.003 });
    this._tone('sine', f * 3, f * 3, t, 0.09, 0.035, { r: rr, attack: 0.002 });

    if (type === 'bruiser') {
      this._tone('sine', 95, 28, t, 0.3, 0.68, { r: rr });
      this._noise(t + 0.03, 0.045, 0.16, 'lowpass', 1200, 500, 1.2, { r: rr });
      this._noise(t + 0.1, 0.04, 0.12, 'bandpass', 900, 600, 1.6, { r: rr });
      this._noise(t + 0.17, 0.05, 0.09, 'highpass', 1800, 1400, 1);
    }

    if (isInterrupt) {
      this._noise(t, 0.085, 0.26, 'highpass', 5200, 6600, 1.2, { r: rr });
      this._tone('triangle', 2900, 3400, t, 0.07, 0.13, { r: rr });
      this._noise(t + 0.035, 0.05, 0.14, 'bandpass', 7400, 6200, 3);
    }

    if (type === 'prism') {
      var chord = [1046.5, 1318.51, 1567.98];
      for (var i = 0; i < chord.length; i++) {
        var tt = t + i * 0.055;
        this._tone('triangle', chord[i], chord[i], tt, 0.2, 0.2 - i * 0.02, { r: rr, attack: 0.003 });
        this._tone('sine', chord[i] * 2, chord[i] * 2, tt, 0.14, 0.075, { r: rr, attack: 0.003 });
      }
    }
  };

  /* ---- reload foley ---------------------------------------------------- */

  SoundEngine.prototype.playReloadStart = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    this._noise(t, 0.028, 0.2, 'highpass', 1900, 2500, 0.8);
    this._tone('square', 250, 140, t, 0.055, 0.11, { filter: 'bandpass', freq: 620, q: 1.6 });
    this._tone('triangle', 190, 120, t + 0.02, 0.06, 0.1);
    this._noise(t + 0.05, 0.035, 0.15, 'bandpass', 950, 700, 2.0);
  };

  SoundEngine.prototype.playReloadPerfect = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    var fA = 1318.51 * rr;
    var fB = fA * 1.4983; /* perfect fifth */
    /* TINK */
    this._noise(t, 0.012, 0.15, 'highpass', 4600, 4600, 0.7, { r: rr });
    this._tone('triangle', fA, fA, t, 0.075, 0.26, { r: rr, attack: 0.002 });
    this._tone('sine', fA * 2, fA * 2, t, 0.055, 0.085, { r: rr, attack: 0.002 });
    /* CHAK */
    var t2 = t + 0.085;
    this._noise(t2, 0.014, 0.17, 'highpass', 5000, 5000, 0.7, { r: rr });
    this._tone('triangle', fB, fB, t2, 0.1, 0.3, { r: rr, attack: 0.002 });
    this._tone('sine', fB * 2, fB * 2, t2, 0.07, 0.095, { r: rr, attack: 0.002 });
    this._tone('sine', fB * 0.5, fB * 0.5, t2, 0.09, 0.09, { r: rr, attack: 0.003 });
  };

  SoundEngine.prototype.playReloadComplete = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    this._noise(t, 0.035, 0.3, 'bandpass', 1400, 700, 1.4);
    this._noise(t, 0.018, 0.2, 'highpass', 2700, 2700, 0.7);
    this._tone('square', 155, 85, t, 0.06, 0.15, { filter: 'lowpass', freq: 620, q: 0.7 });
    this._tone('triangle', 330, 180, t + 0.01, 0.055, 0.12);
  };

  SoundEngine.prototype.playReloadMiss = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    this._tone('sine', 112, 52, t, 0.11, 0.32);
    this._noise(t, 0.05, 0.12, 'lowpass', 420, 220, 0.7);
  };

  /* ---- movement & feedback --------------------------------------------- */

  SoundEngine.prototype.playDash = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    this._noise(t, 0.14, 0.34, 'bandpass', 240, 320, 2.2, { midF: 1100, midT: 0.34, attack: 0.018 });
    this._tone('sine', 120, 70, t, 0.14, 0.12, { attack: 0.02 });
  };

  SoundEngine.prototype.playGraze = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    this._tone('triangle', 1850, 3000, t, 0.055, 0.2, { r: rr, attack: 0.002 });
    this._tone('sine', 3700, 6000, t, 0.045, 0.075, { r: rr, attack: 0.002 });
    this._noise(t, 0.05, 0.12, 'bandpass', 2400, 4300, 12, { r: rr, attack: 0.002 });
  };

  SoundEngine.prototype.playSniperLock = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var freqs = [1320, 1560];
    for (var i = 0; i < 2; i++) {
      var tt = t + i * 0.075;
      var f = freqs[i];
      this._tone('square', f, f, tt, 0.055, 0.09, { attack: 0.002, filter: 'bandpass', freq: f, q: 4 });
      this._tone('sine', f, f, tt, 0.055, 0.13, { attack: 0.002 });
    }
  };

  SoundEngine.prototype.playSniperShot = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    this._noise(t, 0.012, 0.34, 'highpass', 3600, 4200, 0.7, { r: rr });
    this._noise(t, 0.12, 0.32, 'bandpass', 3200, 700, 1.2, { r: rr });
    this._tone('triangle', 1800, 420, t, 0.1, 0.16, { r: rr });
    this._tone('sine', 190, 55, t, 0.09, 0.3, { r: rr });
  };

  SoundEngine.prototype.playPlayerHit = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    /* thick muffled impact */
    this._tone('sine', 165, 42, t, 0.32, 0.62, { r: rr });
    this._tone('triangle', 98, 38, t, 0.24, 0.32, { r: rr });
    this._noise(t, 0.2, 0.32, 'lowpass', 900, 160, 0.8, { r: rr });
    /* master low-pass sweep 18000 -> 480 -> 18000 over 0.45s */
    var lp = this.masterLowPass;
    if (lp) {
      try {
        var p = lp.frequency;
        if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t);
        else p.cancelScheduledValues(t);
        p.setValueAtTime(LP_NORMAL, t);
        p.exponentialRampToValueAtTime(LP_HIT, t + 0.045);
        p.setValueAtTime(LP_HIT, t + 0.09);
        p.exponentialRampToValueAtTime(LP_NORMAL, t + 0.45);
      } catch (e) {}
    }
  };

  /* ---- UI / meta sounds ------------------------------------------------ */

  SoundEngine.prototype.playWaveClear = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    this._tone('triangle', 783.99, 783.99, t, 0.16, 0.22, { r: rr, attack: 0.004 });
    this._tone('sine', 1567.98, 1567.98, t, 0.12, 0.07, { r: rr, attack: 0.004 });
    var t2 = t + 0.11;
    this._tone('triangle', 1046.5, 1046.5, t2, 0.22, 0.24, { r: rr, attack: 0.004 });
    this._tone('sine', 2093, 2093, t2, 0.16, 0.07, { r: rr, attack: 0.004 });
  };

  SoundEngine.prototype.playHeal = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    var notes = [523.25, 659.25, 783.99];
    for (var i = 0; i < notes.length; i++) {
      var tt = t + i * 0.075;
      this._tone('sine', notes[i], notes[i], tt, 0.28, 0.16, { r: rr, attack: 0.02 });
      this._tone('triangle', notes[i], notes[i], tt, 0.16, 0.065, { r: rr, attack: 0.015 });
    }
    this._tone('sine', 1567.98, 1567.98, t + 0.15, 0.22, 0.05, { r: rr, attack: 0.03 });
  };

  SoundEngine.prototype.playUiClick = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    this._noise(t, 0.012, 0.16, 'highpass', 3000, 3000, 0.8);
    this._tone('square', 1250, 900, t, 0.026, 0.075, { attack: 0.001, filter: 'bandpass', freq: 1500, q: 1.5 });
  };

  SoundEngine.prototype.playGameOver = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    var seq = [392, 329.63, 261.63, 196];
    for (var i = 0; i < seq.length; i++) {
      var tt = t + i * 0.17;
      this._tone('triangle', seq[i], seq[i], tt, 0.26, 0.2 - i * 0.025, {
        r: rr, attack: 0.006, filter: 'lowpass', freq: 1400, q: 0.7
      });
      this._tone('sine', seq[i] * 0.5, seq[i] * 0.5, tt, 0.3, 0.1, { r: rr, attack: 0.01 });
    }
    this._tone('sine', 110, 55, t, 0.4, 0.3, { r: rr, attack: 0.005 });
  };

  SoundEngine.prototype.playPrismChime = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    this._tone('triangle', 1567.98, 1567.98, t, 0.18, 0.19, { r: rr, attack: 0.002 });
    this._tone('sine', 2093, 2093, t, 0.13, 0.09, { r: rr, attack: 0.002 });
    this._tone('sine', 3135.96, 3135.96, t + 0.055, 0.17, 0.075, { r: rr, attack: 0.002 });
    this._tone('sine', 1567.98, 1567.98, t + 0.12, 0.16, 0.08, { r: rr, attack: 0.003 });
  };

  SoundEngine.prototype.playOvercharge = function () {
    if (!this._ready()) return;
    var t = this.ctx.currentTime + 0.001;
    var rr = rnd5();
    var chord = [523.25, 659.25, 783.99, 1046.5];
    for (var i = 0; i < chord.length; i++) {
      var tt = t + i * 0.055;
      this._tone('triangle', chord[i], chord[i], tt, 0.25, 0.2 - i * 0.015, { r: rr, attack: 0.004 });
      this._tone('sine', chord[i] * 2, chord[i] * 2, tt, 0.16, 0.07, { r: rr, attack: 0.004 });
    }
    this._noise(t, 0.3, 0.2, 'bandpass', 400, 3200, 2.0, { r: rr, attack: 0.05 });
    this._tone('sine', 130.81, 523.25, t, 0.32, 0.16, { r: rr, attack: 0.04 });
  };

  window.KICK.SoundEngine = SoundEngine;
})();
