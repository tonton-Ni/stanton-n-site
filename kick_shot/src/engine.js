/* KICK — engine.js : simulation, feel, waves, camera, decals */
(function (global) {
  'use strict';

  var KICK = global.KICK = global.KICK || {};
  var C = KICK.CONFIG;
  var COL = C.COLORS;
  var PG = C.PLAYER;
  var WP = C.WEAPON;
  var DS = C.DASH;
  var FEEL = C.FEEL;
  var CAM = C.CAMERA;
  var EC = C.ENEMIES;
  var WAVES = C.WAVES;

  var TAU = Math.PI * 2;

  /* ------------------------------------------------------------------ math */

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { return 1 - (1 - t) * (1 - t); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function len2(x, y) { return Math.sqrt(x * x + y * y); }

  /* segment (x1,y1)->(x2,y2) vs circle (cx,cy,r): earliest t in [0,1], or -1 */
  function segmentCircle(x1, y1, x2, y2, cx, cy, r) {
    var dx = x2 - x1, dy = y2 - y1;
    var fx = x1 - cx, fy = y1 - cy;
    var a = dx * dx + dy * dy;
    if (a < 1e-9) return (fx * fx + fy * fy) <= r * r ? 0 : -1;
    var c = fx * fx + fy * fy - r * r;
    if (c <= 0) return 0;                     /* start already inside */
    var b = 2 * (fx * dx + fy * dy);
    if (b > 0) return -1;                      /* moving away, outside */
    var disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    var t = (-b - Math.sqrt(disc)) / (2 * a);
    return (t >= 0 && t <= 1) ? t : -1;
  }

  function storageRead(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      var v = parseInt(raw || '0', 10);
      return isNaN(v) ? fallback : v;
    } catch (e) { return fallback; }
  }
  function storageWrite(key, value) {
    try { global.localStorage.setItem(key, String(value)); } catch (e) { /* ignore */ }
  }

  /* ================================================================ Engine */

  function Engine(renderer, sound) {
    this.renderer = renderer;
    this.sound = sound || null;

    var A = (renderer && renderer.arena) ? renderer.arena : null;
    this.arena = {
      w: (A && A.w) || C.ARENA.MAX_W,
      h: (A && A.h) || C.ARENA.MAX_H
    };

    this.input = {
      moveX: 0, moveY: 0,
      aimX: 0, aimY: 0,
      shootHeld: false, shootPressed: false,
      dashPressed: false, reloadPressed: false,
      hasMouse: false, overUI: false,
      mouseScreenX: 0, mouseScreenY: 0
    };

    this.best = storageRead(C.STORAGE_KEY, 0);
    this.isNewBest = false;
    this.muted = false;
    this.waveBanner = { text: '', life: 0, maxLife: 1 };
    this._bannerText = '';

    this._score = 0;
    this._wave = 0;
    this._combo = 0;
    this._comboTimer = 0;
    this._maxCombo = 0;
    this._shotsFired = 0;
    this._shotsHit = 0;

    /* camera */
    this._camLook = { x: 0, y: 0 };
    this._camKick = { x: 0, y: 0, vx: 0, vy: 0 };
    this._trauma = 0;
    this._shakeTime = 0;

    /* time feel */
    this._hitstop = 0;
    this._slowmo = 0;
    this._slowmoDur = 0;
    this._slowmoScale = 1;
    this._hitSlow = 0;

    /* buffered input */
    this._bufShoot = 0;
    this._bufDash = 0;

    /* internals */
    this._timers = [];
    this._fabAcc = 0;
    this._trailAcc = 0;
    this._ghostAcc = 0;
    this._grazeCd = 0;
    this._burnAcc = 0;
    this._shellAcc = 0;
    this._titleTick = 0;
    this._lastMoveX = 1;
    this._lastMoveY = 0;

    this._spawnQueue = [];
    this._spawnTimer = 0;
    this._waveClearDelay = 0;
    this._waveClearing = false;

    this.state = this._makeState('title');
    this._seedTitleRange();
    this._writeCamera();
  }

  /* ------------------------------------------------------------- getters */

  Object.defineProperty(Engine.prototype, 'score', { get: function () { return this._score; } });
  Object.defineProperty(Engine.prototype, 'wave', { get: function () { return this._wave; } });
  Object.defineProperty(Engine.prototype, 'combo', { get: function () { return this._combo; } });
  Object.defineProperty(Engine.prototype, 'comboTimer', { get: function () { return this._comboTimer; } });
  Object.defineProperty(Engine.prototype, 'maxCombo', { get: function () { return this._maxCombo; } });
  Object.defineProperty(Engine.prototype, 'shotsFired', { get: function () { return this._shotsFired; } });
  Object.defineProperty(Engine.prototype, 'shotsHit', { get: function () { return this._shotsHit; } });
  Object.defineProperty(Engine.prototype, 'hp', { get: function () { return this.state.player.hp; } });
  Object.defineProperty(Engine.prototype, 'maxHp', {
    get: function () { return this.state.player.maxHp || PG.HP; }
  });
  Object.defineProperty(Engine.prototype, 'enemiesLeft', {
    get: function () {
      var n = this._spawnQueue.length;
      var list = this.state.enemies;
      for (var i = 0; i < list.length; i++) if (!list[i].dead) n++;
      return n;
    }
  });
  Object.defineProperty(Engine.prototype, 'accuracy', {
    get: function () {
      if (this._shotsFired <= 0) return 0;
      return clamp(this._shotsHit / this._shotsFired, 0, 1);
    }
  });

  /* ------------------------------------------------------------ state init */

  Engine.prototype._newPlayer = function (x, y) {
    return {
      x: x, y: y,
      vx: 0, vy: 0,
      angle: 0,
      dead: false,
      hp: PG.HP,
      maxHp: PG.HP,
      ammo: WP.CAPACITY,
      reloading: false,
      reloadTimer: 0,
      reloadStun: 0,
      piercingNext: false,
      overcharge: 0,
      dashTimer: 0,
      dashAngle: 0,
      dashCd: 0,
      grace: 0,
      invulnTimer: 0,
      barrelOffset: 0,
      barrelVel: 0,
      spreadHeat: 0,
      fireCd: 0
    };
  };

  Engine.prototype._makeState = function (mode) {
    var w = this.arena.w, h = this.arena.h;
    var prev = this.state;
    var p = this._newPlayer(w * 0.5, h * 0.58);
    if (prev && mode === 'title') {
      p.x = clamp(prev.player.x, 44, w - 44);
      p.y = clamp(prev.player.y, 44, h - 44);
      p.angle = prev.player.angle;
    }
    return {
      mode: mode,
      time: 0,
      camera: { x: 0, y: 0, rot: 0 },
      hurtFlash: 0,
      perfectFlash: 0,
      hitmarker: { time: 0, maxLife: FEEL.HITMARKER_TIME, kind: 'hit' },
      input: this.input,
      player: p,
      ghosts: [],
      enemies: [],
      playerBullets: [],
      enemyBullets: [],
      shells: [],
      particles: [],
      muzzleFlashes: [],
      floaters: [],
      decals: []
    };
  };

  /* ----------------------------------------------------------- lifecycle */

  Engine.prototype.resizeArena = function (w, h) {
    w = Math.max(200, Math.floor(w || C.ARENA.MAX_W));
    h = Math.max(160, Math.floor(h || C.ARENA.MAX_H));
    if (w === this.arena.w && h === this.arena.h) return;
    this.arena.w = w;
    this.arena.h = h;
    var st = this.state;
    st.player.x = clamp(st.player.x, 40, w - 40);
    st.player.y = clamp(st.player.y, 40, h - 40);
    var list = st.enemies;
    for (var i = 0; i < list.length; i++) {
      list[i].x = clamp(list[i].x, 30, w - 30);
      list[i].y = clamp(list[i].y, 30, h - 30);
    }
    this._writeCamera();
  };

  Engine.prototype.startGame = function () {
    this._hardReset('playing');
    this._wave = 0;
    this._banner('READY', 0.9);
    this._startWave(1);
  };

  Engine.prototype.restart = function () {
    this._hardReset('playing');
    this._wave = 0;
    this._banner('READY', 0.9);
    this._startWave(1);
  };

  Engine.prototype._hardReset = function (mode) {
    this.state = this._makeState(mode);
    this.state.player.x = this.arena.w * 0.5;
    this.state.player.y = this.arena.h * 0.52;
    this.state.player.angle = 0;

    this._score = 0;
    this._combo = 0;
    this._comboTimer = 0;
    this._maxCombo = 0;
    this._shotsFired = 0;
    this._shotsHit = 0;
    this.isNewBest = false;

    this._hitstop = 0;
    this._slowmo = 0;
    this._slowmoDur = 0;
    this._slowmoScale = 1;
    this._hitSlow = 0;
    this._bufShoot = 0;
    this._bufDash = 0;
    this._timers.length = 0;
    this._trauma = 0;
    this._camKick.x = 0; this._camKick.y = 0;
    this._camKick.vx = 0; this._camKick.vy = 0;
    this._camLook.x = 0; this._camLook.y = 0;
    this._spawnQueue.length = 0;
    this._spawnTimer = 0;
    this._waveClearDelay = 0;
    this._waveClearing = false;
    this._grazeCd = 0;
    this._fabAcc = 0;
    this._trailAcc = 0;
    this._ghostAcc = 0;
    this._burnAcc = 0;
    this._shellAcc = 0;
    this._bannerText = '';

    if (this.renderer && this.renderer.clearDecals) {
      try { this.renderer.clearDecals(); } catch (e) { /* ignore */ }
    }
    this._writeCamera();
  };

  Engine.prototype.togglePause = function () {
    var st = this.state;
    if (st.mode === 'playing') { st.mode = 'paused'; this.input.shootHeld = false; }
    else if (st.mode === 'paused') { st.mode = 'playing'; }
  };

  Engine.prototype.setMuted = function (m) {
    this.muted = !!m;
    if (this.sound && this.sound.setMuted) {
      try { this.sound.setMuted(this.muted); } catch (e) { /* ignore */ }
    }
  };

  Engine.prototype.toggleMute = function () {
    this.setMuted(!this.muted);
    return this.muted;
  };

  /* ------------------------------------------------------------- helpers */

  Engine.prototype._sfx = function (name) {
    var s = this.sound;
    if (!s || this.muted) return;
    var fn = s[name];
    if (typeof fn !== 'function') return;
    try { fn.apply(s, Array.prototype.slice.call(arguments, 1)); } catch (e) { /* ignore */ }
  };

  Engine.prototype._banner = function (text, life) {
    if (this._bannerText === text && this.waveBanner && this.waveBanner.life > 0) {
      if (this.waveBanner.life < life) this.waveBanner.life = life;
      return;
    }
    this._bannerText = text;
    this.waveBanner = { text: text, life: life, maxLife: life };
  };

  Engine.prototype._after = function (t, fn) { this._timers.push({ t: t, fn: fn, done: false }); };

  Engine.prototype._setHitmarker = function (kind, life) {
    var hm = this.state.hitmarker;
    hm.kind = kind;
    hm.maxLife = life;
    hm.time = life;
  };

  Engine.prototype._float = function (x, y, text, color, size) {
    var list = this.state.floaters;
    if (list.length > 22) list.shift();
    list.push({
      x: x, y: y, text: text, color: color || COL.INK,
      size: size || 12, life: FEEL.FLOATER_TIME, maxLife: FEEL.FLOATER_TIME
    });
  };

  Engine.prototype._decal = function (d) {
    var list = this.state.decals;
    if (list.length > 48) list.shift();
    if (d.life === undefined) d.life = 1;
    d.baked = false;
    list.push(d);
  };

  Engine.prototype._particle = function (p) {
    var list = this.state.particles;
    if (list.length >= FEEL.PARTICLE_CAP) list.splice(0, 1);
    if (p.vx === undefined) p.vx = 0;
    if (p.vy === undefined) p.vy = 0;
    if (p.rot === undefined) p.rot = 0;
    if (p.maxLife === undefined) p.maxLife = p.life;
    list.push(p);
  };

  Engine.prototype._burst = function (x, y, count, opts) {
    opts = opts || {};
    var type = opts.type || 'tri';
    var baseAngle = opts.angle === undefined ? null : opts.angle;
    var spread = opts.spread === undefined ? Math.PI : opts.spread;
    for (var i = 0; i < count; i++) {
      var a = (baseAngle === null ? rand(0, TAU) : baseAngle + rand(-spread, spread));
      var sp = rand(opts.speedMin === undefined ? 90 : opts.speedMin,
        opts.speedMax === undefined ? 300 : opts.speedMax);
      var life = rand(opts.lifeMin === undefined ? 0.26 : opts.lifeMin,
        opts.lifeMax === undefined ? 0.62 : opts.lifeMax);
      this._particle({
        type: type,
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        rot: rand(0, TAU),
        rotV: rand(-9, 9),
        color: opts.color || COL.VERMILION,
        size: rand(opts.sizeMin === undefined ? 3.4 : opts.sizeMin,
          opts.sizeMax === undefined ? 7.2 : opts.sizeMax),
        life: life, maxLife: life,
        alphaMax: opts.alphaMax === undefined ? 0.95 : opts.alphaMax,
        drag: opts.drag === undefined ? 4.2 : opts.drag
      });
    }
  };

  Engine.prototype._ring = function (x, y, r0, r1, color, life, width) {
    var l = life || 0.3;
    this._particle({
      type: 'ring', x: x, y: y, vx: 0, vy: 0, rot: 0,
      color: color || COL.INK, size: 1,
      life: l, maxLife: l,
      lineWidth: width || 1.6, r0: r0, r1: r1, alphaMax: 0.85, drag: 0
    });
  };

  /* ================================================================ update */

  Engine.prototype.update = function (dt) {
    dt = (typeof dt === 'number' && isFinite(dt)) ? clamp(dt, 0, 0.05) : 0.016;
    var st = this.state;

    st.time += dt;

    /* edge-triggered input -> buffers */
    if (this.input.shootPressed) {
      this._bufShoot = FEEL.INPUT_BUFFER_SHOOT;
      this.input.shootPressed = false;
    }
    if (this.input.dashPressed) {
      this._bufDash = FEEL.INPUT_BUFFER_DASH;
      this.input.dashPressed = false;
    }

    /* banner lifetime (real time) */
    if (this.waveBanner && this.waveBanner.life > 0) {
      this.waveBanner.life -= dt;
      if (this.waveBanner.life <= 0) {
        this.waveBanner.life = 0;
        this._bannerText = '';
        this.waveBanner = { text: '', life: 0, maxLife: 1 };
      }
    }

    if (st.mode === 'paused') {
      this._updateFlashes(dt);
      this._writeCamera();
      return;
    }

    /* ---- global time scale: hitstop > slowmo > hit slowmo ---- */
    var scale = 1;
    if (this._hitstop > 0) {
      this._hitstop = Math.max(0, this._hitstop - dt);
      scale = 0;
    } else if (this._slowmo > 0) {
      this._slowmo = Math.max(0, this._slowmo - dt);
      var k = 1 - clamp(this._slowmo / Math.max(0.0001, this._slowmoDur), 0, 1);
      scale = lerp(this._slowmoScale, 1, easeOut(clamp(k, 0, 1)));
    } else if (this._hitSlow > 0) {
      this._hitSlow = Math.max(0, this._hitSlow - dt);
      var j = 1 - clamp(this._hitSlow / PG.HIT_SLOWMO, 0, 1);
      scale = lerp(0.45, 1, easeOut(clamp(j, 0, 1)));
    }
    scale = clamp(scale, 0, 1);
    var gdt = dt * scale;

    this._updateCamera(dt);      /* camera + shake on real dt */
    this._updateFlashes(dt);

    if (gdt > 0) {
      this._tickTimers(gdt);
      this._updateDecalsLife(gdt);
      this._updateParticles(gdt);
      this._updateShells(gdt);
      this._updateFloaters(gdt);
      this._updateMuzzleFlashes(gdt);
      this._updateGhosts(gdt);

      if (st.mode === 'title') this._updateTitle(gdt);
      else if (st.mode === 'playing') this._updatePlaying(gdt);
      else this._updateGameOver(gdt);
    }

    /* buffers decay on real time so they stay responsive during hitstop */
    if (this._bufShoot > 0) this._bufShoot = Math.max(0, this._bufShoot - dt);
    if (this._bufDash > 0) this._bufDash = Math.max(0, this._bufDash - dt);

    this._writeCamera();
  };

  Engine.prototype._tickTimers = function (dt) {
    var list = this._timers;
    for (var i = list.length - 1; i >= 0; i--) {
      var t = list[i];
      if (t.done) { list.splice(i, 1); continue; }
      t.t -= dt;
      if (t.t <= 0) {
        t.done = true;
        try { t.fn(); } catch (e) { /* ignore */ }
      }
    }
  };

  Engine.prototype._updateFlashes = function (dt) {
    var st = this.state;
    if (st.hurtFlash > 0) st.hurtFlash = Math.max(0, st.hurtFlash - dt * 3.2);
    if (st.perfectFlash > 0) st.perfectFlash = Math.max(0, st.perfectFlash - dt * 3.1);
    var hm = st.hitmarker;
    if (hm.time > 0) hm.time = Math.max(0, hm.time - dt);
  };

  /* ------------------------------------------------------------- camera */

  Engine.prototype._updateCamera = function (dt) {
    var p = this.state.player;
    var look = this._camLook;
    var tx = clamp((p.vx || 0) * CAM.LOOKAHEAD, -CAM.LOOKAHEAD_MAX, CAM.LOOKAHEAD_MAX);
    var ty = clamp((p.vy || 0) * CAM.LOOKAHEAD, -CAM.LOOKAHEAD_MAX, CAM.LOOKAHEAD_MAX);
    var s = 1 - Math.exp(-CAM.LOOKAHEAD_SMOOTH * dt);
    look.x += (tx - look.x) * s;
    look.y += (ty - look.y) * s;

    var k = this._camKick;
    var ax = -CAM.SPRING * k.x - CAM.DAMP * k.vx;
    var ay = -CAM.SPRING * k.y - CAM.DAMP * k.vy;
    k.vx += ax * dt;
    k.vy += ay * dt;
    k.x += k.vx * dt;
    k.y += k.vy * dt;
    if (k.x > 220) { k.x = 220; k.vx *= 0; }
    if (k.x < -220) { k.x = -220; k.vx *= 0; }
    if (k.y > 220) { k.y = 220; k.vy *= 0; }
    if (k.y < -220) { k.y = -220; k.vy *= 0; }

    if (this._trauma > 0) this._trauma = Math.max(0, this._trauma - FEEL.SHAKE_DECAY * dt);
    this._shakeTime += dt;
  };

  Engine.prototype._writeCamera = function () {
    var cam = this.state.camera;
    var look = this._camLook;
    var k = this._camKick;
    var tr = this._trauma;
    var sh = tr * tr;
    var ox = 0, oy = 0, rot = 0;
    if (sh > 0.0001) {
      var t = this._shakeTime;
      ox = (Math.sin(t * 61.3) * 0.6 + Math.sin(t * 37.1 + 1.7) * 0.4) * FEEL.SHAKE_MAX_OFFSET * sh;
      oy = (Math.cos(t * 54.9) * 0.6 + Math.sin(t * 43.3 + 0.6) * 0.4) * FEEL.SHAKE_MAX_OFFSET * sh;
      rot = Math.sin(t * 47.7 + 2.1) * FEEL.SHAKE_MAX_ANGLE * sh;
    }
    cam.x = look.x + k.x + ox;
    cam.y = look.y + k.y + oy;
    cam.rot = rot;
  };

  /* ----------------------------------------------------------- fx upkeep */

  Engine.prototype._updateParticles = function (dt) {
    var list = this.state.particles;
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.life -= dt;
      if (p.life <= 0) { list.splice(i, 1); continue; }
      var drag = p.drag === undefined ? 3.4 : p.drag;
      if (drag > 0) {
        var f = Math.exp(-drag * dt);
        p.vx *= f; p.vy *= f;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.rotV) p.rot += p.rotV * dt;
    }
  };

  Engine.prototype._updateFloaters = function (dt) {
    var list = this.state.floaters;
    for (var i = list.length - 1; i >= 0; i--) {
      list[i].life -= dt;
      if (list[i].life <= 0) list.splice(i, 1);
    }
  };

  Engine.prototype._updateMuzzleFlashes = function (dt) {
    var list = this.state.muzzleFlashes;
    for (var i = list.length - 1; i >= 0; i--) {
      list[i].life -= dt;
      if (list[i].life <= 0) list.splice(i, 1);
    }
  };

  Engine.prototype._updateGhosts = function (dt) {
    var list = this.state.ghosts;
    for (var i = list.length - 1; i >= 0; i--) {
      list[i].life -= dt * 4.4;
      if (list[i].life <= 0) list.splice(i, 1);
    }
  };

  Engine.prototype._updateDecalsLife = function (dt) {
    var list = this.state.decals;
    for (var i = list.length - 1; i >= 0; i--) {
      var d = list[i];
      if (d.baked || d.life === 0) { list.splice(i, 1); continue; }
      d.life -= dt * 0.85;
      d.baked = true;   /* renderer already painted it into the persist layer */
      if (d.life <= 0) list.splice(i, 1);
    }
  };

  Engine.prototype._updateShells = function (dt) {
    var list = this.state.shells;
    var A = this.arena;
    for (var i = list.length - 1; i >= 0; i--) {
      var s = list[i];
      if (s.baked) { list.splice(i, 1); continue; }
      s.life -= dt;
      s.vz -= WP.SHELL_GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rot += s.rotV * dt;

      if (s.z <= 0) {
        s.z = 0;
        if (Math.abs(s.vz) > 60) {
          var energy = clamp(Math.abs(s.vz) / 300, 0, 1);
          s.vz = -s.vz * 0.42;
          s.vx *= 0.66; s.vy *= 0.66;
          s.rotV *= 0.6;
          if (energy > 0.1) this._sfx('playShellBounce', energy);
        } else {
          s.vz = 0;
          s.vx *= 0.8; s.vy *= 0.8; s.rotV *= 0.72;
          if (len2(s.vx, s.vy) < 20 || s.life < 0.9) {
            s.baked = true;
            list.splice(i, 1);
            this._decal({ type: 'shell', x: s.x, y: s.y, rot: s.rot, life: 1 });
            continue;
          }
        }
      }
      if (s.life <= 0) {
        s.baked = true;
        list.splice(i, 1);
        this._decal({ type: 'shell', x: s.x, y: s.y, rot: s.rot, life: 1 });
        continue;
      }
      if (s.x < 10) { s.x = 10; s.vx = Math.abs(s.vx) * 0.5; }
      if (s.x > A.w - 10) { s.x = A.w - 10; s.vx = -Math.abs(s.vx) * 0.5; }
      if (s.y < 10) { s.y = 10; s.vy = Math.abs(s.vy) * 0.5; }
      if (s.y > A.h - 10) { s.y = A.h - 10; s.vy = -Math.abs(s.vy) * 0.5; }
    }
  };

  Engine.prototype._spawnShell = function (x, y, angle, power) {
    var list = this.state.shells;
    if (list.length > 24) list.shift();
    power = power || 1;
    var sp = rand(95, 185) * power;
    list.push({
      x: x, y: y,
      z: rand(9, 15),
      vx: Math.cos(angle) * sp + rand(-22, 22),
      vy: Math.sin(angle) * sp + rand(-22, 22),
      vz: rand(120, 205) * power,
      rot: rand(0, TAU),
      rotV: rand(-16, 16),
      life: rand(1.6, 2.4),
      baked: false
    });
  };

  /* ===================================================== title / gameover */

  Engine.prototype._seedTitleRange = function () {
    var A = this.arena;
    var st = this.state;
    st.enemies.length = 0;
    for (var i = 0; i < 4; i++) {
      var type = (i % 2 === 0) ? 'runner' : 'splitter';
      var e = this._newEnemy(type, rand(A.w * 0.14, A.w * 0.86), rand(A.h * 0.12, A.h * 0.86));
      e.spawnTimer = 0;
      e.invulnTimer = 0;
      e.titleBlob = true;
      e.driftAngle = rand(0, TAU);
      e.angle = rand(0, TAU);
      st.enemies.push(e);
    }
  };

  Engine.prototype._updateTitle = function (dt) {
    var st = this.state;
    var p = st.player;
    var A = this.arena;
    var inp = this.input;

    this._titleTick += dt;
    this._updateAim();

    /* gentle free movement so the sandbox feels alive */
    var mx = inp.moveX, my = inp.moveY;
    var mvl = len2(mx, my);
    var targetVx = mvl > 0.05 ? mx * PG.MAX_SPEED * 0.42 : 0;
    var targetVy = mvl > 0.05 ? my * PG.MAX_SPEED * 0.42 : 0;
    var t = clamp(dt / PG.ACCEL_TIME, 0, 1);
    p.vx += (targetVx - p.vx) * t;
    p.vy += (targetVy - p.vy) * t;
    p.x = clamp(p.x + p.vx * dt, 44, A.w - 44);
    p.y = clamp(p.y + p.vy * dt, 44, A.h - 44);
    if (p.x <= 44 || p.x >= A.w - 44) p.vx *= 0.3;
    if (p.y <= 44 || p.y >= A.h - 44) p.vy *= 0.3;

    this._springBarrel(p, dt);
    p.spreadHeat = Math.max(0, p.spreadHeat - WP.SPREAD_HEAT_DOWN * dt);
    if (p.fireCd > 0) p.fireCd = Math.max(0, p.fireCd - dt);

    /* drifting targets */
    for (var i = 0; i < st.enemies.length; i++) {
      var e = st.enemies[i];
      e.driftAngle += rand(-0.5, 0.5) * dt;
      var sp = 22 + (i % 3) * 10;
      e.x += Math.cos(e.driftAngle + this._titleTick * 0.21) * sp * dt;
      e.y += Math.sin(e.driftAngle * 1.4 + this._titleTick * 0.17) * sp * dt;
      var r = e.cfg.radius + 26;
      if (e.x < r) { e.x = r; e.driftAngle = rand(0, TAU); }
      if (e.x > A.w - r) { e.x = A.w - r; e.driftAngle = rand(0, TAU); }
      if (e.y < r) { e.y = r; e.driftAngle = rand(0, TAU); }
      if (e.y > A.h - r) { e.y = A.h - r; e.driftAngle = rand(0, TAU); }
      e.angle += dt * 0.5;
      if (e.flashTimer > 0) e.flashTimer = Math.max(0, e.flashTimer - dt);
      if (e.squash) e.squash = Math.abs(e.squash) < 0.02 ? 0 : e.squash * Math.exp(-9 * dt);
      if (e.invulnTimer > 0) e.invulnTimer = Math.max(0, e.invulnTimer - dt);
    }

    /* live fire */
    if (this._bufShoot > 0 && p.fireCd <= 0) {
      this._bufShoot = 0;
      this._fire(true);
    }

    this._updatePlayerBullets(dt, true);

    /* ambient shell casings */
    this._shellAcc += dt;
    if (this._shellAcc > 0.7) {
      this._shellAcc = 0;
      this._spawnShell(p.x - Math.cos(p.angle) * 10, p.y - Math.sin(p.angle) * 10,
        p.angle + Math.PI * 0.5, 0.7);
    }
  };

  Engine.prototype._updateGameOver = function (dt) {
    var st = this.state;
    var A = this.arena;
    for (var k = 0; k < st.enemies.length; k++) {
      var e = st.enemies[k];
      e.x = clamp(e.x + (e.vx || 8) * dt, 24, A.w - 24);
      e.y = clamp(e.y + (e.vy || 0) * dt, 24, A.h - 24);
    }
    this._updatePlayerBullets(dt, true);
  };

  /* ================================================================ playing */

  Engine.prototype._updatePlaying = function (dt) {
    var st = this.state;
    var p = st.player;
    this._updateAim();

    if (p.dead) { this._updatePlayerBullets(dt, false); return; }

    this._updatePlayerMove(dt);
    this._updatePlayerWeapon(dt);
    this._updatePlayerBullets(dt, false);
    this._updateEnemies(dt);
    this._updateEnemyBullets(dt);
    this._resolvePlayerContact();
    this._updateDirector(dt);
    this._updateCombo(dt);

    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.reloadStun > 0) p.reloadStun = Math.max(0, p.reloadStun - dt);
    if (p.overcharge > 0) p.overcharge = Math.max(0, p.overcharge - dt);
    if (this._grazeCd > 0) this._grazeCd = Math.max(0, this._grazeCd - dt);

    this._emitDashDecals(dt);
    this._emitBurnSparks(dt);
    this._springBarrel(p, dt);
  };

  Engine.prototype._updateAim = function () {
    var st = this.state;
    var p = st.player;
    var inp = this.input;

    if (inp.hasMouse && this.renderer && this.renderer.arena) {
      var ra = this.renderer.arena;
      var sx = inp.mouseScreenX - ra.x;
      var sy = inp.mouseScreenY - ra.y;
      var cam = st.camera || { x: 0, y: 0, rot: 0 };
      var dx = (sx - ra.w / 2) - (cam.x || 0);
      var dy = (sy - ra.h / 2) - (cam.y || 0);
      var cr = Math.cos(-(cam.rot || 0)), sr = Math.sin(-(cam.rot || 0));
      var wx = ra.w / 2 + (dx * cr - dy * sr);
      var wy = ra.h / 2 + (dx * sr + dy * cr);
      var aim = Math.atan2(wy - p.y, wx - p.x);
      var d = aim - p.angle;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      p.angle += d * 0.7;
      inp.aimX = Math.cos(p.angle);
      inp.aimY = Math.sin(p.angle);
    } else {
      var mv = len2(inp.moveX, inp.moveY);
      if (mv > 0.2) {
        p.angle = Math.atan2(inp.moveY, inp.moveX);
        inp.aimX = inp.moveX / mv;
        inp.aimY = inp.moveY / mv;
      }
    }
  };

  Engine.prototype._springBarrel = function (p, dt) {
    var a = -WP.BARREL_SPRING * (p.barrelOffset || 0) - WP.BARREL_DAMP * (p.barrelVel || 0);
    p.barrelVel = (p.barrelVel || 0) + a * dt;
    p.barrelOffset = clamp((p.barrelOffset || 0) + p.barrelVel * dt, -4, 26);
    if (Math.abs(p.barrelOffset) < 0.001 && Math.abs(p.barrelVel) < 0.002) {
      p.barrelOffset = 0; p.barrelVel = 0;
    }
  };

  /* ------------------------------------------------------------ movement */

  Engine.prototype._updatePlayerMove = function (dt) {
    var st = this.state;
    var p = st.player;
    var A = this.arena;
    var inp = this.input;

    if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
    if (p.grace > 0) p.grace = Math.max(0, p.grace - dt);

    var mvx = inp.moveX, mvy = inp.moveY;
    var mvLen = len2(mvx, mvy);
    if (mvLen > 1) { mvx /= mvLen; mvy /= mvLen; }
    if (mvLen > 0.05) { this._lastMoveX = mvx; this._lastMoveY = mvy; }

    /* dash start (buffered) */
    if (this._bufDash > 0 && p.dashCd <= 0 && p.dashTimer <= 0) {
      this._bufDash = 0;
      var ang;
      if (mvLen > 0.2) ang = Math.atan2(mvy, mvx);
      else if (inp.hasMouse) ang = p.angle;
      else ang = Math.atan2(this._lastMoveY, this._lastMoveX);
      p.dashAngle = ang;
      p.dashTimer = DS.DURATION;
      p.dashCd = DS.COOLDOWN;
      p.grace = DS.GRACE;
      this._ghostAcc = DS.GHOST_INTERVAL;   /* emit a ghost immediately */
      this._sfx('playDash');
      this._ring(p.x, p.y, 8, 48, COL.INK, 0.28, 2);
      this._burst(p.x, p.y, 8, {
        type: 'spark', angle: ang + Math.PI, spread: 1.2,
        speedMin: 140, speedMax: 430, color: COL.SLATE,
        sizeMin: 4, sizeMax: 9, lifeMin: 0.12, lifeMax: 0.24, drag: 7
      });
      this._camKick.vx -= Math.cos(ang) * CAM.KICK_IMPULSE * 26;
      this._camKick.vy -= Math.sin(ang) * CAM.KICK_IMPULSE * 26;
    }

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      var dcos = Math.cos(p.dashAngle), dsin = Math.sin(p.dashAngle);
      p.vx = dcos * DS.SPEED;
      p.vy = dsin * DS.SPEED;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      this._ghostAcc += dt;
      if (this._ghostAcc >= DS.GHOST_INTERVAL) {
        this._ghostAcc -= DS.GHOST_INTERVAL;
        var gl = st.ghosts;
        gl.push({ x: p.x, y: p.y, angle: p.angle, life: 1, alpha: 0.26, color: COL.INK });
        while (gl.length > DS.GHOST_COUNT + 3) gl.shift();
      }
    } else {
      var targetX = mvx * PG.MAX_SPEED;
      var targetY = mvy * PG.MAX_SPEED;
      var wanting = mvLen > 0.05;
      var braking = !wanting;
      if (wanting && len2(p.vx, p.vy) > 1) {
        if ((p.vx * mvx + p.vy * mvy) <= 0) braking = true;
      }
      var rate = 1 / Math.max(0.0001, braking ? PG.BRAKE_TIME : PG.ACCEL_TIME);
      var t = clamp(rate * dt, 0, 1);
      var nvx = p.vx + (targetX - p.vx) * t;
      var nvy = p.vy + (targetY - p.vy) * t;
      var dvx = nvx - p.vx, dvy = nvy - p.vy;
      var maxStep = (braking ? PG.MAX_SPEED : PG.MAX_SPEED) * dt;
      var dl = len2(dvx, dvy);
      if (dl > maxStep && dl > 0) { dvx *= maxStep / dl; dvy *= maxStep / dl; }
      p.vx += dvx;
      p.vy += dvy;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    var pad = PG.RADIUS + 2;
    if (p.x < pad) { p.x = pad; if (p.vx < 0) p.vx = 0; }
    if (p.x > A.w - pad) { p.x = A.w - pad; if (p.vx > 0) p.vx = 0; }
    if (p.y < pad) { p.y = pad; if (p.vy < 0) p.vy = 0; }
    if (p.y > A.h - pad) { p.y = A.h - pad; if (p.vy > 0) p.vy = 0; }
  };

  /* --------------------------------------------------------------- weapon */

  Engine.prototype._updatePlayerWeapon = function (dt) {
    var p = this.state.player;

    if (p.fireCd > 0) p.fireCd = Math.max(0, p.fireCd - dt);
    p.spreadHeat = Math.max(0, p.spreadHeat - WP.SPREAD_HEAT_DOWN * dt);

    if (p.reloading) {
      p.reloadTimer += dt / WP.RELOAD_TIME;

      /* both R and left-click try the sweet zone while reloading */
      var trigger = (this.input.reloadPressed || this._bufShoot > 0);
      if (trigger) {
        this.input.reloadPressed = false;
        this._bufShoot = 0;
        if (p.reloadTimer >= WP.PERFECT_START && p.reloadTimer <= WP.PERFECT_END) {
          this._finishReload(true);
          return;
        }
        if (p.reloadStun <= 0) {
          p.reloadStun = WP.PERFECT_MISS_STUN;
          this._sfx('playReloadMiss');
          this._float(p.x, p.y - 28, 'TOO EARLY', COL.SLATE, 10);
        }
      }

      if (p.reloadTimer >= 1) this._finishReload(false);
      return;
    }

    if (this.input.reloadPressed) {
      this.input.reloadPressed = false;
      if (p.ammo < WP.CAPACITY) this._startReload();
    }

    if (this._bufShoot > 0 && p.fireCd <= 0) {
      if (p.ammo > 0) {
        this._bufShoot = 0;
        this._fire(false);
      } else {
        this._startReload();
      }
    }
  };

  Engine.prototype._startReload = function () {
    var p = this.state.player;
    if (p.reloading) return;
    p.reloading = true;
    p.reloadTimer = 0;
    p.reloadStun = 0;
    this._sfx('playReloadStart');
  };

  Engine.prototype._finishReload = function (perfect) {
    var p = this.state.player;
    p.reloading = false;
    p.reloadTimer = 0;
    p.reloadStun = 0;
    p.ammo = WP.CAPACITY;

    if (perfect) {
      p.piercingNext = true;
      this.state.perfectFlash = 1;
      this._sfx('playReloadPerfect');
      this._float(p.x, p.y - 30, 'PERFECT', COL.GOLD, 13);
      this._ring(p.x, p.y, 10, 64, COL.GOLD, 0.32, 2.2);
      this._burst(p.x, p.y, 9, {
        type: 'diamond', speedMin: 80, speedMax: 250,
        color: COL.GOLD, sizeMin: 2.6, sizeMax: 5.2, lifeMin: 0.2, lifeMax: 0.42
      });
    } else {
      this._sfx('playReloadComplete');
    }
  };

  Engine.prototype._fire = function (free) {
    var st = this.state;
    var p = st.player;

    var heavy = !!p.piercingNext;
    var over = p.overcharge > 0;
    var interval = over ? WP.OVERCHARGE_INTERVAL : WP.INTERVAL;

    p.fireCd = interval;
    if (!free) {
      p.ammo = Math.max(0, p.ammo - 1);
      this._shotsFired++;
    }

    var spreadDeg = lerp(WP.SPREAD_MIN, WP.SPREAD_MAX, clamp(p.spreadHeat, 0, 1));
    var spread = (spreadDeg * Math.PI / 180) * rand(-1, 1);
    var ang = p.angle + spread;

    var cosA = Math.cos(p.angle), sinA = Math.sin(p.angle);
    var muzzle = PG.RADIUS * 1.62 - (p.barrelOffset || 0);
    var mx = p.x + cosA * muzzle;
    var my = p.y + sinA * muzzle;

    var speed = WP.BULLET_SPEED;
    st.playerBullets.push({
      x: mx, y: my,
      px: mx, py: my,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      len: heavy ? WP.BULLET_TRAIL * 1.7 : WP.BULLET_TRAIL,
      piercing: heavy,
      damage: (heavy ? WP.PIERCING_DAMAGE : WP.DAMAGE) * (over ? 1.35 : 1),
      life: 1.4,
      hitIds: heavy ? [] : null
    });

    /* recoil: barrel slides back, body nudged opposite to the shot */
    p.barrelOffset = Math.min(24, (p.barrelOffset || 0) + WP.RECOIL_BARREL * (heavy ? 1.7 : 1));
    p.barrelVel = (p.barrelVel || 0) * 0.35;
    p.spreadHeat = clamp(p.spreadHeat + WP.SPREAD_HEAT_UP / 3.8 * (heavy ? 0.55 : 1), 0, 1);
    p.vx -= cosA * (heavy ? 90 : 42);
    p.vy -= sinA * (heavy ? 90 : 42);

    if (heavy) p.piercingNext = false;

    var flashLife = WP.MUZZLE_FLASH * (heavy ? 1.5 : 1);
    st.muzzleFlashes.push({
      x: mx, y: my, angle: p.angle,
      size: heavy ? 1.32 : 0.96,
      heavy: heavy,
      life: flashLife, maxLife: flashLife
    });

    this._burst(mx, my, heavy ? 6 : 3, {
      type: 'spark', angle: p.angle, spread: 0.32,
      speedMin: 260, speedMax: 700,
      color: heavy ? COL.GOLD : COL.INK,
      sizeMin: 4, sizeMax: 8, lifeMin: 0.08, lifeMax: 0.18, drag: 8
    });
    this._ring(mx, my, 3, heavy ? 26 : 15, heavy ? COL.GOLD : COL.SLATE, 0.14, heavy ? 2 : 1.2);

    /* camera spring kick */
    var kick = CAM.KICK_IMPULSE * (heavy ? 1.9 : 1) * (over ? 1.25 : 1);
    this._camKick.vx -= cosA * kick * 26;
    this._camKick.vy -= sinA * kick * 26;
    this._trauma = clamp(this._trauma + (heavy ? 0.14 : 0.06), 0, 1.35);

    /* ejected shell casing */
    this._spawnShell(p.x + cosA * 4, p.y + sinA * 4,
      p.angle + Math.PI * 0.5 + rand(-0.32, 0.32), heavy ? 1.5 : 1);

    /* soot decal at the muzzle */
    this._decal({
      type: 'wall', x: mx, y: my, angle: ang + Math.PI,
      size: 2.1, color: COL.INK, alpha: 0.38, life: 1
    });

    this._sfx('playShot', heavy, over);

    if (!free && p.ammo === 0) {
      this._after(0.08, function () {
        var pl = this.state.player;
        if (this.state.mode === 'playing' && !pl.dead && pl.ammo === 0 && !pl.reloading) {
          this._startReload();
        }
      });
    }
  };

  /* --------------------------------------------------------- player bullets */

  Engine.prototype._updatePlayerBullets = function (dt, free) {
    var st = this.state;
    var A = this.arena;
    var list = st.playerBullets;
    var enemies = st.enemies;

    for (var i = list.length - 1; i >= 0; i--) {
      var b = list[i];
      b.life -= dt;
      if (b.life <= 0) { list.splice(i, 1); continue; }

      var x1 = b.x, y1 = b.y;
      var x2 = x1 + b.vx * dt, y2 = y1 + b.vy * dt;
      var dx = x2 - x1, dy = y2 - y1;

      /* earliest enemy hit along the swept segment */
      var bestT = 2, bestEnemy = null;
      for (var e = 0; e < enemies.length; e++) {
        var en = enemies[e];
        if (en.dead || (en.spawnTimer && en.spawnTimer > 0)) continue;
        if (b.hitIds && b.hitIds.indexOf(en.id) !== -1) continue;
        var rr = en.cfg.radius + WP.BULLET_RADIUS + WP.HIT_TOLERANCE * 0.5;
        var t = segmentCircle(x1, y1, x2, y2, en.x, en.y, rr);
        if (t < 0 || t >= bestT) continue;
        bestT = t;
        bestEnemy = en;
      }

      /* earliest wall hit */
      var wallT = 1;
      if (dx !== 0) {
        if (x2 < 2) wallT = Math.min(wallT, (2 - x1) / dx);
        else if (x2 > A.w - 2) wallT = Math.min(wallT, (A.w - 2 - x1) / dx);
      }
      if (dy !== 0) {
        if (y2 < 2) wallT = Math.min(wallT, (2 - y1) / dy);
        else if (y2 > A.h - 2) wallT = Math.min(wallT, (A.h - 2 - y1) / dy);
      }
      wallT = clamp(wallT, 0, 1);

      if (bestEnemy && bestT <= wallT) {
        var hx = x1 + dx * bestT;
        var hy = y1 + dy * bestT;
        b.px = x1; b.py = y1;
        b.x = hx; b.y = hy;
        this._damageEnemy(bestEnemy, b, hx, hy, free);
        if (!b.piercing) { list.splice(i, 1); continue; }
        /* piercing shot continues through without re-hitting the same target */
        if (b.hitIds) b.hitIds.push(bestEnemy.id);
        continue;
      }

      if (wallT < 1) {
        var wx = clamp(x1 + dx * wallT, 2, A.w - 2);
        var wy = clamp(y1 + dy * wallT, 2, A.h - 2);
        this._wallImpact(wx, wy, b);
        list.splice(i, 1);
        continue;
      }

      b.px = x1; b.py = y1;
      b.x = x2; b.y = y2;
    }
  };

  Engine.prototype._wallImpact = function (x, y, b) {
    var ang = Math.atan2(b.vy, b.vx);
    this._decal({ type: 'wall', x: x, y: y, angle: ang, size: 2.4, color: COL.INK, alpha: 0.5, life: 1 });
    this._decal({
      type: 'wall', x: clamp(x + rand(-7, 7), 2, this.arena.w - 2),
      y: clamp(y + rand(-7, 7), 2, this.arena.h - 2),
      angle: ang + rand(-0.7, 0.7), size: 1.5, color: COL.INK, alpha: 0.3, life: 1
    });
    this._burst(x, y, 4, {
      angle: ang + Math.PI, spread: 0.9, speedMin: 120, speedMax: 350,
      type: 'spark', color: COL.SLATE, sizeMin: 4, sizeMax: 8,
      lifeMin: 0.1, lifeMax: 0.2, drag: 7
    });
  };

  /* -------------------------------------------------------------- enemies */

  var _enemyId = 1;

  Engine.prototype._newEnemy = function (type, x, y) {
    var cfg = EC[type] || EC.runner;
    var e = {
      id: _enemyId++,
      type: type,
      cfg: cfg,
      radius: cfg.radius,
      color: cfg.color,
      x: x, y: y,
      vx: 0, vy: 0,
      kx: 0, ky: 0,
      hp: cfg.hp,
      maxHp: cfg.hp,
      angle: 0,
      flashTimer: 0,
      invulnTimer: 0,
      spawnTimer: cfg.telegraph || 0,
      spawnTotal: cfg.telegraph || 0.0001,
      squash: 0,
      squashAngle: 0,
      dead: false,
      charge: 0,
      locked: false,
      aimAngle: null,
      state: 'idle',
      timer: rand(0.2, 0.9),
      spin: rand(0, TAU),
      telegraph: 0,
      burstLeft: 0,
      burstTimer: 0,
      seed: rand(0, TAU),
      driftAngle: 0
    };
    if (type === 'sniper') e.timer = rand(0.5, cfg.fireCooldown || 1.7);
    else if (type === 'bruiser') e.timer = rand(0.7, cfg.fireInterval || 2.6);
    else if (type === 'runner') e.timer = rand(0.15, cfg.dashInterval || 1.35);
    else if (type === 'prism') e.timer = rand(cfg.minDelay || 18, cfg.maxDelay || 26);
    else if (type === 'mini') e.invulnTimer = cfg.spawnInvuln || 0;
    else if (type === 'splitter') e.invulnTimer = cfg.splitInvuln || 0;
    return e;
  };

  Engine.prototype._updateEnemies = function (dt) {
    var st = this.state;
    var list = st.enemies;
    var p = st.player;

    for (var i = list.length - 1; i >= 0; i--) {
      var e = list[i];
      if (e.dead) { list.splice(i, 1); continue; }

      if (e.flashTimer > 0) e.flashTimer = Math.max(0, e.flashTimer - dt);
      if (e.invulnTimer > 0) e.invulnTimer = Math.max(0, e.invulnTimer - dt);
      if (e.squash) e.squash = Math.abs(e.squash) < 0.02 ? 0 : e.squash * Math.exp(-10 * dt);
      if (e.telegraph > 0) e.telegraph = Math.max(0, e.telegraph - dt);

      if (e.kx || e.ky) {
        var kf = Math.exp(-7.5 * dt);
        e.kx *= kf; e.ky *= kf;
        if (Math.abs(e.kx) < 1 && Math.abs(e.ky) < 1) { e.kx = 0; e.ky = 0; }
      }

      if (e.spawnTimer > 0) {
        e.spawnTimer = Math.max(0, e.spawnTimer - dt);
        e.x += e.kx * dt;
        e.y += e.ky * dt;
        this._clampEnemy(e);
        continue;
      }

      var dx = p.x - e.x, dy = p.y - e.y;
      var dist = len2(dx, dy) || 0.001;
      var ux = dx / dist, uy = dy / dist;
      var bx = 0, by = 0;
      var c = e.cfg;

      if (e.type === 'runner' || e.type === 'mini') {
        e.timer -= dt;
        if (e.state === 'wind') {
          e.angle = Math.atan2(dy, dx);
          e.telegraph = 0.62;
          e.charge = clamp(1 - e.timer / Math.max(0.001, (e.type === 'mini' ? 0.5 : 0.36)), 0, 1);
          if (e.timer <= 0) { e.state = 'dash'; e.timer = c.dashTime || 0.26; }
        } else if (e.state === 'dash') {
          e.telegraph = 0.22;
          var dashSp = c.dashSpeed || c.speed * 1.5;
          bx = Math.cos(e.angle) * dashSp;
          by = Math.sin(e.angle) * dashSp;
          if (e.timer <= 0) {
            e.state = 'idle';
            e.timer = (c.dashInterval || 1.0) * rand(0.85, 1.2);
            e.charge = 0;
            e.telegraph = 0;
          }
        } else {
          e.angle = Math.atan2(dy, dx);
          bx = ux * c.speed;
          by = uy * c.speed;
          if (e.timer <= 0 && !p.dead) {
            e.state = 'wind';
            e.timer = (c.dashInterval || 1.0) * 0.36;
          }
        }
      } else if (e.type === 'sniper') {
        var pref = c.preferredRange || 300;
        e.angle = Math.atan2(dy, dx);
        if (e.state === 'charge') {
          e.timer -= dt;
          e.charge = clamp(1 - e.timer / Math.max(0.001, c.lockTime || 0.22), 0, 1);
          e.aimAngle = Math.atan2(dy, dx);
          bx = -ux * 22; by = -uy * 22;
          if (e.timer <= 0) {
            this._sniperShoot(e);
            e.state = 'idle';
            e.timer = c.fireCooldown || 1.7;
            e.charge = 0; e.locked = false; e.aimAngle = null;
          }
        } else {
          e.timer -= dt;
          e.charge = Math.max(0, e.charge - dt * 2.4);
          if (dist > pref + 40) { bx = ux * c.speed; by = uy * c.speed; }
          else if (dist < pref * 0.72) {
            var rs = c.retreatSpeed || 96;
            bx = -ux * rs; by = -uy * rs;
          }
          if (e.timer <= 0 && !p.dead) {
            e.state = 'charge';
            e.timer = c.lockTime || 0.22;
            e.locked = true;
            e.aimAngle = Math.atan2(dy, dx);
            this._sfx('playSniperLock');
          }
        }
      } else if (e.type === 'bruiser') {
        e.angle = Math.atan2(dy, dx);
        bx = ux * c.speed;
        by = uy * c.speed;
        e.timer -= dt;
        if (e.burstLeft > 0) {
          bx *= 0.25; by *= 0.25;
          e.burstTimer -= dt;
          if (e.burstTimer <= 0) {
            e.burstTimer = 0.075;
            e.burstLeft--;
            var ba = (e.aimAngle === null ? e.angle : e.aimAngle) +
              (e.burstLeft - (c.burstCount || 6) / 2) * 0.17;
            st.enemyBullets.push({
              x: e.x + Math.cos(ba) * (c.radius + 5),
              y: e.y + Math.sin(ba) * (c.radius + 5),
              vx: Math.cos(ba) * c.bulletSpeed,
              vy: Math.sin(ba) * c.bulletSpeed,
              radius: c.bulletRadius, type: 'orb',
              color: c.ringColor || COL.VERMILION,
              life: 4.2, grazed: false
            });
            this._ring(e.x, e.y, c.radius * 0.6, c.radius * 1.4, COL.VERMILION, 0.16, 1.4);
          }
        } else if (e.timer <= 0 && !p.dead) {
          e.timer = c.fireInterval || 2.6;
          e.aimAngle = Math.atan2(dy, dx);
          e.burstLeft = c.burstCount || 6;
          e.burstTimer = 0.22;
          e.telegraph = c.telegraph || 0.55;
        }
      } else if (e.type === 'splitter') {
        var weave = Math.sin(st.time * (c.weaveFrequency || 3.2) + e.seed) * (c.weaveAmplitude || 46);
        e.angle = Math.atan2(dy, dx);
        bx = ux * c.speed - uy * weave;
        by = uy * c.speed + ux * weave;
      } else if (e.type === 'prism') {
        e.angle = Math.atan2(dy, dx);
        var orbit = 215;
        var tang = dist < orbit ? 1 : -0.4;
        var radial = dist > orbit + 70 ? 0.95 : -0.35;
        bx = (-uy * tang + ux * radial) * c.speed;
        by = (ux * tang + uy * radial) * c.speed;
        e.timer -= dt;
        if (e.timer <= 0 && !p.dead) {
          e.timer = rand(c.minDelay || 18, c.maxDelay || 26);
          p.overcharge = Math.max(p.overcharge, c.overchargeTime || 3.5);
          this._sfx('playPrismChime');
          this._sfx('playOvercharge');
          this._float(e.x, e.y - 30, 'OVERCHARGE', COL.GOLD, 13);
          this._ring(e.x, e.y, 8, 200, COL.GOLD, 0.5, 2.2);
          this._burst(e.x, e.y, 18, {
            type: 'diamond', speedMin: 140, speedMax: 480,
            color: COL.GOLD, sizeMin: 2.6, sizeMax: 5.4, lifeMin: 0.3, lifeMax: 0.7
          });
          this._trauma = clamp(this._trauma + 0.14, 0, 1.35);
        }
      }

      /* separation so enemies do not stack */
      var sepX = 0, sepY = 0;
      for (var j = 0; j < list.length; j++) {
        if (j === i) continue;
        var o = list[j];
        if (o.dead || o.spawnTimer > 0) continue;
        var ox = e.x - o.x, oy = e.y - o.y;
        var minD = c.radius + o.cfg.radius + 4;
        var od2 = ox * ox + oy * oy;
        if (od2 < minD * minD && od2 > 0.01) {
          var od = Math.sqrt(od2);
          var push = (minD - od) * 9;
          sepX += (ox / od) * push;
          sepY += (oy / od) * push;
        }
      }

      e.vx = bx + sepX;
      e.vy = by + sepY;
      e.x += (e.vx + e.kx) * dt;
      e.y += (e.vy + e.ky) * dt;
      e.spin += dt * 1.4;

      this._clampEnemy(e);
    }
  };

  Engine.prototype._clampEnemy = function (e) {
    var r = e.cfg.radius + 4;
    var A = this.arena;
    if (e.x < r) { e.x = r; e.kx = Math.abs(e.kx) * 0.5; }
    if (e.x > A.w - r) { e.x = A.w - r; e.kx = -Math.abs(e.kx) * 0.5; }
    if (e.y < r) { e.y = r; e.ky = Math.abs(e.ky) * 0.5; }
    if (e.y > A.h - r) { e.y = A.h - r; e.ky = -Math.abs(e.ky) * 0.5; }
  };

  Engine.prototype._sniperShoot = function (e) {
    var c = e.cfg;
    var a = (e.aimAngle === null || e.aimAngle === undefined) ? e.angle : e.aimAngle;
    this.state.enemyBullets.push({
      x: e.x + Math.cos(a) * (c.radius + 6),
      y: e.y + Math.sin(a) * (c.radius + 6),
      vx: Math.cos(a) * c.bulletSpeed,
      vy: Math.sin(a) * c.bulletSpeed,
      radius: c.bulletRadius, type: 'dart',
      color: c.coreColor || COL.VERMILION,
      life: 4.0, grazed: false
    });
    this._sfx('playSniperShot');
    this._burst(e.x, e.y, 5, {
      angle: a, spread: 0.3, speedMin: 200, speedMax: 520,
      type: 'spark', color: COL.VERMILION, sizeMin: 4, sizeMax: 8,
      lifeMin: 0.1, lifeMax: 0.22, drag: 7
    });
    this._trauma = clamp(this._trauma + 0.05, 0, 1.35);
  };

  Engine.prototype._damageEnemy = function (e, b, hx, hy, free) {
    if (e.dead) return;
    if (e.invulnTimer > 0 && !free) return;

    e.hp -= (b.damage || WP.DAMAGE);
    e.flashTimer = FEEL.FLASH_TIME;
    e.squash = 1;
    e.squashAngle = Math.atan2(b.vy, b.vx);

    if (b.piercing && b.hitIds) b.hitIds.push(e.id);
    if (!free) this._shotsHit++;

    /* knockback then re-clamp inside the arena */
    var dirx = b.vx, diry = b.vy;
    var dl = len2(dirx, diry) || 1;
    dirx /= dl; diry /= dl;
    var kb = 220 * (e.cfg.knockback === undefined ? 1 : e.cfg.knockback) * (b.piercing ? 1.8 : 1);
    e.kx += dirx * kb;
    e.ky += diry * kb;
    e.x += dirx * 2.6;
    e.y += diry * 2.6;
    this._clampEnemy(e);

    if (e.hp <= 0) { this._killEnemy(e, b, hx, hy, free); return; }

    this._sfx('playEnemyHit', clamp(e.hp / Math.max(1, e.maxHp), 0, 1), !!e.cfg.armor);
    this._setHitmarker(b.piercing ? 'pierce' : 'hit', FEEL.HITMARKER_TIME);
    this._trauma = clamp(this._trauma + (b.piercing ? FEEL.HIT_SHAKE * 0.9 : FEEL.HIT_SHAKE * 0.5), 0, 1.35);
    if (b.piercing) this._hitstop = Math.max(this._hitstop, FEEL.HITSTOP_PIERCE);

    this._burst(hx, hy, b.piercing ? 9 : 5, {
      angle: Math.atan2(b.vy, b.vx), spread: 1.5,
      speedMin: 130, speedMax: 430, type: 'tri',
      color: e.cfg.color || COL.VERMILION,
      sizeMin: 3, sizeMax: 6.4, lifeMin: 0.18, lifeMax: 0.4
    });
    this._decal({
      type: 'stain', x: hx, y: hy,
      angle: Math.atan2(b.vy, b.vx), spread: 1.5, dist: 26,
      count: 5, size: 6.5, color: e.cfg.color || COL.VERMILION,
      alpha: 0.42, life: 1
    });

    /* sniper interrupted mid-charge */
    if (e.type === 'sniper' && e.state === 'charge') {
      e.state = 'idle';
      e.timer = (e.cfg.fireCooldown || 1.7) * 0.8;
      e.charge = 0; e.locked = false; e.aimAngle = null;
      this._interruptBonus(e, hx, hy);
    }
  };

  Engine.prototype._interruptBonus = function (e, x, y) {
    this._hitstop = Math.max(this._hitstop, FEEL.HITSTOP_INTERRUPT);
    var bonus = e.cfg.interruptBonus || 80;
    this._score += bonus;
    this._checkBest();
    this._float(x, y - 24, 'INTERRUPT +' + bonus, COL.GOLD, 12);
    this._ring(e.x, e.y, 8, 72, COL.GOLD, 0.3, 2);
    this._sfx('playEnemyKill', 'sniper', this._combo, true);
  };

  Engine.prototype._killEnemy = function (e, b, hx, hy, free) {
    var st = this.state;
    if (e.dead) return;
    e.dead = true;
    e.hp = 0;

    var wasInterrupt = (e.type === 'sniper' && e.state === 'charge');

    this._comboTimer = FEEL.COMBO_WINDOW;
    this._combo = Math.min(999, this._combo + 1);
    this._maxCombo = Math.max(this._maxCombo, this._combo);

    var mult = 1 + (this._combo - 1) * 0.25;
    var gain = Math.round((e.cfg.score || 100) * mult);
    this._score += gain;
    if (wasInterrupt) gain += (e.cfg.interruptBonus || 0);
    this._checkBest();

    var col = e.cfg.color || COL.VERMILION;
    this._setHitmarker(e.cfg.armor ? 'heavy' : 'kill', FEEL.HITMARKER_KILL_TIME);
    this._trauma = clamp(this._trauma + (e.cfg.armor ? FEEL.HEAVY_SHAKE * 0.75 : FEEL.KILL_SHAKE), 0, 1.35);
    this._hitstop = Math.max(this._hitstop,
      wasInterrupt ? Math.max(FEEL.HITSTOP_INTERRUPT, FEEL.HITSTOP_KILL)
        : (e.cfg.armor ? FEEL.HITSTOP_HEAVY : FEEL.HITSTOP_KILL));

    this._float(e.x, e.y - e.cfg.radius - 10,
      '+' + gain + (this._combo >= 2 ? '  x' + this._combo : ''),
      this._combo >= 2 ? COL.GOLD : COL.INK, e.cfg.armor ? 15 : 12);

    this._sfx('playEnemyKill', e.type, this._combo, wasInterrupt);

    /* gore + stain */
    var ang = Math.atan2(b ? b.vy : 0, b ? b.vx : 1);
    this._burst(e.x, e.y, e.cfg.armor ? 18 : 12, {
      angle: ang, spread: 2.8, speedMin: 150, speedMax: 520,
      type: e.type === 'prism' ? 'diamond' : 'tri',
      color: col, sizeMin: 3.2, sizeMax: 8, lifeMin: 0.24, lifeMax: 0.62
    });
    this._ring(e.x, e.y, e.cfg.radius * 0.6, e.cfg.radius * 3.2, col, 0.3, 2);
    this._decal({
      type: 'stain', x: e.x, y: e.y, angle: ang, spread: 2.6,
      dist: e.cfg.radius * 2.4, count: 7,
      size: e.cfg.radius * 0.48, size2: e.cfg.radius * 0.7,
      color: col, alpha: 0.46, life: 1
    });

    /* splitter spawns children */
    if (e.type === 'splitter') {
      var n = e.cfg.splitCount || 2;
      var base = b ? Math.atan2(b.vy, b.vx) : rand(0, TAU);
      for (var i = 0; i < n; i++) {
        var a = base + (i === 0 ? -0.95 : 0.95) * (n > 2 ? (i + 1) : 1);
        var child = this._newEnemy(e.cfg.splitType || 'mini',
          e.x + Math.cos(a) * (e.cfg.radius + 6),
          e.y + Math.sin(a) * (e.cfg.radius + 6));
        child.spawnTimer = 0;
        child.invulnTimer = e.cfg.splitInvuln || 0.25;
        child.angle = a;
        var sp = e.cfg.splitSpeed || 175;
        child.kx = Math.cos(a) * sp * 1.4;
        child.ky = Math.sin(a) * sp * 1.4;
        st.enemies.push(child);
      }
    }

    if (e.type === 'prism') {
      st.player.overcharge = Math.max(st.player.overcharge, 1.4);
      this._sfx('playOvercharge');
    }

    /* kills shave the dash cooldown */
    var pl = st.player;
    if (pl.dashCd > 0) pl.dashCd = Math.max(0, pl.dashCd - WP.KILL_CD_REWARD);

    void hx; void hy; void free;
  };

  /* --------------------------------------------------------- enemy bullets */

  Engine.prototype._updateEnemyBullets = function (dt) {
    var st = this.state;
    var A = this.arena;
    var p = st.player;
    var list = st.enemyBullets;

    for (var i = list.length - 1; i >= 0; i--) {
      var b = list[i];
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.life <= 0 || b.x < -40 || b.y < -40 || b.x > A.w + 40 || b.y > A.h + 40) {
        list.splice(i, 1);
        continue;
      }

      var dx = p.x - b.x, dy = p.y - b.y;
      var d = len2(dx, dy);

      /* graze */
      if (!b.grazed && d < b.radius + PG.RADIUS + WP.GRAZE_RADIUS) {
        b.grazed = true;
        if (!p.dead && this._grazeCd <= 0) {
          this._grazeCd = WP.GRAZE_CD;
          this._score += WP.GRAZE_REWARD;
          this._checkBest();
          this._float(b.x, b.y - 14, 'GRAZE +' + WP.GRAZE_REWARD, COL.GOLD, 11);
          this._sfx('playGraze');
          this._ring(b.x, b.y, 4, 30, COL.GOLD, 0.22, 1.6);
          this._burst(b.x, b.y, 4, {
            type: 'diamond', speedMin: 60, speedMax: 170,
            color: COL.GOLD, sizeMin: 2, sizeMax: 4, lifeMin: 0.16, lifeMax: 0.3
          });
        }
      }

      /* hit the lethal core */
      if (!p.dead && d < b.radius + PG.CORE_RADIUS + 1.5) {
        if (p.invulnTimer <= 0 && p.grace <= 0 && p.dashTimer <= 0) {
          list.splice(i, 1);
          this._damagePlayer((p.x + b.x) * 0.5, (p.y + b.y) * 0.5);
          continue;
        }
      }
    }
  };

  Engine.prototype._resolvePlayerContact = function () {
    var st = this.state;
    var p = st.player;
    if (p.dead) return;
    var list = st.enemies;

    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.dead || e.spawnTimer > 0) continue;
      var dx = p.x - e.x, dy = p.y - e.y;
      var d = len2(dx, dy) || 0.001;
      var minD = e.cfg.radius + PG.RADIUS;
      if (d >= minD) continue;

      var ux = dx / d, uy = dy / d;
      var overlap = minD - d;
      p.x += ux * overlap * 0.74;
      p.y += uy * overlap * 0.74;
      e.x -= ux * overlap * 0.26;
      e.y -= uy * overlap * 0.26;
      this._clampEnemy(e);

      if (p.invulnTimer <= 0 && p.grace <= 0 && p.dashTimer <= 0) {
        this._damagePlayer((p.x + e.x) * 0.5, (p.y + e.y) * 0.5);
        if (p.dead) return;
      }
    }
  };

  Engine.prototype._damagePlayer = function (sx, sy) {
    var st = this.state;
    var p = st.player;
    if (p.dead) return;
    if (p.invulnTimer > 0 || p.grace > 0 || p.dashTimer > 0) return;

    p.hp -= 1;
    p.invulnTimer = PG.HIT_INVULN;
    p.reloading = false;
    p.reloadTimer = 0;
    p.reloadStun = 0;
    p.piercingNext = false;

    /* hitstop 0.06s + slowmo 0.22s eased back from 0.45 -> 1.0 */
    this._hitstop = Math.max(this._hitstop, 0.06);
    this._slowmo = 0.22;
    this._slowmoDur = 0.22;
    this._slowmoScale = 0.45;
    this._hitSlow = PG.HIT_SLOWMO;

    st.hurtFlash = 1;
    this._trauma = clamp(this._trauma + 1, 0, 1.35);
    this._setHitmarker('hit', FEEL.HITMARKER_TIME);
    this._sfx('playPlayerHit');

    /* push attackers away, wipe nearby bullets */
    var enemies = st.enemies;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      var dx = e.x - sx, dy = e.y - sy;
      var d = len2(dx, dy) || 0.001;
      if (d < PG.HIT_KNOCKBACK_RADIUS) {
        var f = 1 - d / PG.HIT_KNOCKBACK_RADIUS;
        var kx = dx / d, ky = dy / d;
        e.kx += kx * 520 * f;
        e.ky += ky * 520 * f;
        if (d < PG.HIT_PUSH_RADIUS) {
          e.x += kx * 28 * f;
          e.y += ky * 28 * f;
        }
        this._clampEnemy(e);
      }
    }
    for (var b = st.enemyBullets.length - 1; b >= 0; b--) {
      var bullet = st.enemyBullets[b];
      if (len2(bullet.x - sx, bullet.y - sy) < PG.HIT_PUSH_RADIUS) {
        this._burst(bullet.x, bullet.y, 3, {
          type: 'spark', speedMin: 80, speedMax: 220,
          color: COL.SLATE, sizeMin: 3, sizeMax: 6, lifeMin: 0.1, lifeMax: 0.2, drag: 7
        });
        st.enemyBullets.splice(b, 1);
      }
    }

    this._ring(sx, sy, 10, 155, COL.VERMILION, 0.42, 3);
    this._burst(sx, sy, 16, {
      type: 'tri', speedMin: 180, speedMax: 560,
      color: COL.VERMILION, sizeMin: 3.4, sizeMax: 8, lifeMin: 0.24, lifeMax: 0.6
    });
    this._decal({
      type: 'stain', x: sx, y: sy, angle: rand(0, TAU), spread: 3.1,
      dist: 48, count: 9, size: 8, size2: 14,
      color: COL.VERMILION, alpha: 0.5, life: 1
    });

    this._combo = 0;
    this._comboTimer = 0;

    var A = this.arena;
    p.x = clamp(p.x, 30, A.w - 30);
    p.y = clamp(p.y, 30, A.h - 30);
    p.vx *= 0.4;
    p.vy *= 0.4;

    if (p.hp <= 0) this._gameOver();
  };

  Engine.prototype._gameOver = function () {
    var st = this.state;
    var p = st.player;
    p.hp = 0;
    p.dead = true;
    st.mode = 'gameover';
    this.input.shootHeld = false;
    this._combo = 0;
    this._comboTimer = 0;
    this._slowmo = 0.95;
    this._slowmoDur = 0.95;
    this._slowmoScale = 0.2;
    this._hitstop = 0;
    this._trauma = clamp(this._trauma + 1, 0, 1.35);
    this._sfx('playGameOver');
    this._checkBest();
  };

  Engine.prototype._checkBest = function () {
    if (this._score > this.best) {
      this.best = this._score;
      this.isNewBest = true;
    }
  };

  /* ================================================================ director */

  Engine.prototype._updateDirector = function (dt) {
    var st = this.state;
    var p = st.player;

    if (this._spawnQueue.length) {
      this._spawnTimer -= dt;
      if (this._spawnTimer <= 0) {
        this._spawnTimer = WAVES.SPAWN_SPACING;
        var type = this._spawnQueue.shift();
        var pos = this._findSpawnPoint();
        var e = this._newEnemy(type, pos.x, pos.y);
        e.spawnTimer = e.cfg.telegraph || 0.001;
        e.spawnTotal = e.spawnTimer;
        st.enemies.push(e);
      }
    }

    if (!this._waveClearing && this._spawnQueue.length === 0 && !p.dead) {
      var alive = 0;
      var list = st.enemies;
      for (var i = 0; i < list.length; i++) if (!list[i].dead) alive++;
      if (alive === 0) {
        this._waveClearing = true;
        this._waveClearDelay = WAVES.CLEAR_DELAY;
      }
    }

    if (this._waveClearing) {
      this._waveClearDelay -= dt;
      if (this._waveClearDelay <= 0) {
        this._waveClearing = false;
        this._sfx('playWaveClear');

        var healEvery = WAVES.HEAL_EVERY || 5;
        if (this._wave > 0 && this._wave % healEvery === 0 && p.hp < (p.maxHp || PG.HP)) {
          p.hp = Math.min(p.maxHp || PG.HP, p.hp + 1);
          this._float(p.x, p.y - 36, '+1 HP', COL.GOLD, 14);
          this._sfx('playHeal');
          this._ring(p.x, p.y, 12, 96, COL.GOLD, 0.44, 2.4);
        }
        this._startWave(this._wave + 1);
      }
    }
  };

  Engine.prototype._startWave = function (n) {
    this._wave = n;
    this._spawnQueue = C.buildWave(n).slice();
    this._spawnTimer = 0.35;
    this._banner('WAVE ' + n, 1.5);
  };

  Engine.prototype._findSpawnPoint = function () {
    var A = this.arena;
    var p = this.state.player;
    var pad = WAVES.SPAWN_EDGE_PAD;
    var best = { x: pad, y: pad };
    var bestD = -1;

    for (var attempt = 0; attempt < 28; attempt++) {
      var side = Math.floor(Math.random() * 4) % 4;
      var x, y;
      if (side === 0) { x = rand(pad, A.w - pad); y = rand(pad, pad + 70); }
      else if (side === 1) { x = rand(A.w - pad - 70, A.w - pad); y = rand(pad, A.h - pad); }
      else if (side === 2) { x = rand(pad, A.w - pad); y = rand(A.h - pad - 70, A.h - pad); }
      else { x = rand(pad, pad + 70); y = rand(pad, A.h - pad); }
      x = clamp(x, pad, A.w - pad);
      y = clamp(y, pad, A.h - pad);

      var occupied = false;
      var enemies = this.state.enemies;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (len2(e.x - x, e.y - y) < e.cfg.radius + 36) { occupied = true; break; }
      }
      if (occupied) continue;

      var d = len2(x - p.x, y - p.y);
      if (d >= WAVES.SPAWN_MIN_DIST) return { x: x, y: y };
      if (d > bestD) { bestD = d; best.x = x; best.y = y; }
    }

    if (bestD < 0) {
      best.x = p.x < A.w / 2 ? A.w - pad : pad;
      best.y = p.y < A.h / 2 ? A.h - pad : pad;
    }
    return best;
  };

  Engine.prototype._updateCombo = function (dt) {
    if (this._comboTimer > 0) {
      this._comboTimer = Math.max(0, this._comboTimer - dt);
      if (this._comboTimer <= 0) this._combo = 0;
    }
  };

  /* ---------------------------------------------------------- decal emitters */

  Engine.prototype._emitDashDecals = function (dt) {
    var p = this.state.player;
    if (p.dashTimer <= 0) return;
    this._trailAcc += dt;
    if (this._trailAcc < 0.035) return;
    this._trailAcc = 0;
    var dcos = Math.cos(p.dashAngle), dsin = Math.sin(p.dashAngle);
    this._decal({
      type: 'trail',
      x1: p.x - dcos * 26, y1: p.y - dsin * 26,
      x2: p.x, y2: p.y,
      alpha: 0.14, color: COL.SLATE, size: 5, life: 1
    });
  };

  Engine.prototype._emitBurnSparks = function (dt) {
    var p = this.state.player;
    if (p.overcharge <= 0) return;
    this._burnAcc += dt;
    if (this._burnAcc < 0.06) return;
    this._burnAcc = 0;
    this._particle({
      type: 'diamond',
      x: p.x + rand(-10, 10), y: p.y + rand(-10, 10),
      vx: rand(-28, 28), vy: rand(-64, -14),
      rot: rand(0, TAU), color: COL.GOLD,
      size: rand(1.8, 3.6), life: rand(0.2, 0.44), maxLife: 0.44,
      alphaMax: 0.9, drag: 2
    });
  };

  KICK.Engine = Engine;
  KICK.Engine.util = {
    segmentCircle: segmentCircle, clamp: clamp, lerp: lerp, easeOut: easeOut
  };
})(window);
