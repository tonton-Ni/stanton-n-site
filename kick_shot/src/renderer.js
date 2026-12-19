(function (global) {
  'use strict';

  var KICK = global.KICK = global.KICK || {};
  var C = KICK.CONFIG;
  var COL = C.COLORS;
  var ARENA = C.ARENA;
  var PG = C.PLAYER;
  var WP = C.WEAPON;
  var DS = C.DASH;
  var FEEL = C.FEEL;
  var TAU = Math.PI * 2;

  /* ---------------------------------------------------------------- utils */

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { return 1 - (1 - t) * (1 - t); }
  function easeOutCubic(t) { var u = 1 - t; return 1 - u * u * u; }

  function rgba(hex, a) {
    if (!hex) return 'rgba(24,25,28,' + a + ')';
    if (hex.charAt(0) !== '#') return hex;
    var h = hex.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function poly(ctx, points, close) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (var i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    if (close !== false) ctx.closePath();
  }

  function regPoly(ctx, cx, cy, r, sides, rot) {
    ctx.beginPath();
    for (var i = 0; i < sides; i++) {
      var a = rot + i * TAU / sides;
      var x = cx + Math.cos(a) * r;
      var y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function star(ctx, cx, cy, points, rOuter, rInner, rot) {
    ctx.beginPath();
    var n = points * 2;
    for (var i = 0; i < n; i++) {
      var a = rot + i * Math.PI / points;
      var r = (i % 2 === 0) ? rOuter : rInner;
      var x = cx + Math.cos(a) * r;
      var y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function shadowOn(ctx) {
    ctx.shadowColor = COL.SHADOW;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 4;
    ctx.shadowBlur = 0;
  }
  function shadowOff(ctx) {
    ctx.shadowColor = 'transparent';
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowBlur = 0;
  }

  /* ------------------------------------------------------- paper / grain */

  function makePaperTile() {
    var size = 128;
    var cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    var g = cv.getContext('2d');
    g.fillStyle = COL.BG;
    g.fillRect(0, 0, size, size);
    var img = g.getImageData(0, 0, size, size);
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var n = Math.random();
      // 极细腻暖灰噪点，透明度 2% ~ 4%
      var noise = (n - 0.5) * 2;
      var a = 0.02 + Math.random() * 0.022;
      var v = 24 + Math.random() * 12;
      d[i] = lerp(d[i], v, a * noise);
      d[i + 1] = lerp(d[i + 1], v - 2, a * noise);
      d[i + 2] = lerp(d[i + 2], v - 6, a * noise);
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  /* ============================================================= Renderer */

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.cssW = 1;
    this.cssH = 1;
    this.arena = { x: 0, y: 0, w: 1, h: 1 };

    this.paperTile = makePaperTile();
    this.paperPattern = null;
    this.decalCanvas = document.createElement('canvas');
    this.decalCtx = this.decalCanvas.getContext('2d');
    this.decalFadeAcc = 0;
    this.decalFadeFrames = 0;

    this.time = 0;
    this.frame = 0;
    this._crossPulse = 0;
    this._lastSpread = WP.SPREAD_MIN;
    this._reloadSpin = 0;
    this._titleOrbs = [];
    for (var i = 0; i < 7; i++) {
      this._titleOrbs.push({
        x: Math.random(), y: Math.random(),
        r: 26 + Math.random() * 78,
        sides: 3 + (i % 4),
        rot: Math.random() * TAU,
        spin: (Math.random() - 0.5) * 0.42,
        vx: (Math.random() - 0.5) * 0.012,
        vy: (Math.random() - 0.5) * 0.012,
        a: 0.05 + Math.random() * 0.06
      });
    }
  }

  /* --------------------------------------------------------------- resize */

  Renderer.prototype.resize = function (cssW, cssH, dpr) {
    this.cssW = Math.max(1, Math.floor(cssW));
    this.cssH = Math.max(1, Math.floor(cssH));
    this.dpr = dpr || 1;
    this.canvas.width = Math.max(1, Math.round(this.cssW * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.cssH * this.dpr));
    this.canvas.style.width = this.cssW + 'px';
    this.canvas.style.height = this.cssH + 'px';

    var gutter = ARENA.GUTTER;
    var availW = Math.max(120, this.cssW - gutter * 2);
    var availH = Math.max(120, this.cssH - gutter * 2);
    var w = Math.min(ARENA.MAX_W, Math.max(ARENA.MIN_W, availW));
    var h = Math.min(ARENA.MAX_H, Math.max(ARENA.MIN_H, availH));
    // 不超出可用空间（小屏铺满）
    if (w > availW) w = availW;
    if (h > availH) h = availH;
    this.arena = {
      x: Math.round((this.cssW - w) / 2),
      y: Math.round((this.cssH - h) / 2),
      w: Math.round(w),
      h: Math.round(h)
    };

    this.decalCanvas.width = this.arena.w;
    this.decalCanvas.height = this.arena.h;
    this.clearDecals();
    this.paperPattern = null;
    return this.arena;
  };

  Renderer.prototype.clearDecals = function () {
    var d = this.decalCtx;
    var a = this.arena;
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.clearRect(0, 0, this.decalCanvas.width, this.decalCanvas.height);
    d.fillStyle = COL.BG;
    d.fillRect(0, 0, this.decalCanvas.width, this.decalCanvas.height);
    this.decalFadeAcc = 0;
    this.decalFadeFrames = 0;
    void a;
  };

  /* ================================================================= main */

  Renderer.prototype.render = function (state, realDt) {
    if (!state) return;
    realDt = realDt || 0;
    this.time = state.time || 0;
    this.frame++;

    var ctx = this.ctx;
    var A = this.arena;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 图纸外暗面
    ctx.fillStyle = COL.OUTER_BG;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    if (!this.paperPattern) {
      this.paperPattern = ctx.createPattern(this.paperTile, 'repeat');
    }

    // 竞技场纸面
    ctx.save();
    ctx.beginPath();
    ctx.rect(A.x, A.y, A.w, A.h);
    ctx.clip();

    ctx.fillStyle = COL.BG;
    ctx.fillRect(A.x, A.y, A.w, A.h);
    if (this.paperPattern) {
      ctx.fillStyle = this.paperPattern;
      ctx.fillRect(A.x, A.y, A.w, A.h);
    }

    this._drawGrid(ctx, A);
    this._drawDecals(ctx, A, realDt);
    this._drawArenaFx(ctx, A, state);

    // ------- world space -------
    ctx.save();
    ctx.beginPath();
    ctx.rect(A.x, A.y, A.w, A.h);
    ctx.clip();
    ctx.translate(A.x, A.y);

    var cam = state.camera || { x: 0, y: 0, rot: 0 };
    ctx.save();
    ctx.translate(A.w / 2, A.h / 2);
    ctx.rotate(cam.rot || 0);
    ctx.translate(-A.w / 2 + (cam.x || 0), -A.h / 2 + (cam.y || 0));

    if (state.mode === 'title') this._drawTitleOrbs(ctx, A);

    this._drawDecalLive(ctx, state);
    this._drawGhosts(ctx, state);
    this._drawShells(ctx, state);
    this._drawSniperLasers(ctx, state);
    this._drawSpawnTeleports(ctx, state);
    this._drawEnemies(ctx, state);
    this._drawEnemyBullets(ctx, state);
    this._drawPlayerBullets(ctx, state);
    if (!state.player.dead) this._drawPlayer(ctx, state);
    this._drawMuzzleFlashes(ctx, state);
    this._drawParticles(ctx, state);
    this._drawFloaters(ctx, state);

    ctx.restore();
    ctx.restore();

    // 屏幕空间：边框、角标、状态覆盖
    this._drawFrame(ctx, A, state);
    this._drawScreenFlash(ctx, A, state);

    ctx.restore();

    // 竞技场外框
    ctx.strokeStyle = COL.BORDER;
    ctx.lineWidth = 1;
    ctx.strokeRect(A.x + 0.5, A.y + 0.5, A.w - 1, A.h - 1);
    this._drawCornerMarks(ctx, A);

    // 准星（屏幕空间，事件光标）
    this._drawCrosshair(ctx, state, realDt);
  };

  /* ---------------------------------------------------------- arena paper */

  Renderer.prototype._drawGrid = function (ctx, A) {
    var g = ARENA.GRID;
    var dot = 1.5;
    ctx.fillStyle = COL.GRID_DOT;
    for (var x = g; x < A.w; x += g) {
      for (var y = g; y < A.h; y += g) {
        ctx.fillRect(A.x + x - dot / 2, A.y + y - dot / 2, dot, dot);
      }
    }
  };

  Renderer.prototype._drawCornerMarks = function (ctx, A) {
    var len = 20;
    var off = 6;
    ctx.strokeStyle = COL.BORDER;
    ctx.lineWidth = 1;
    ctx.beginPath();
    // TL
    ctx.moveTo(A.x - off, A.y - off + len); ctx.lineTo(A.x - off, A.y - off); ctx.lineTo(A.x - off + len, A.y - off);
    // TR
    ctx.moveTo(A.x + A.w + off - len, A.y - off); ctx.lineTo(A.x + A.w + off, A.y - off); ctx.lineTo(A.x + A.w + off, A.y - off + len);
    // BL
    ctx.moveTo(A.x - off, A.y + A.h + off - len); ctx.lineTo(A.x - off, A.y + A.h + off); ctx.lineTo(A.x - off + len, A.y + A.h + off);
    // BR
    ctx.moveTo(A.x + A.w + off - len, A.y + A.h + off); ctx.lineTo(A.x + A.w + off, A.y + A.h + off); ctx.lineTo(A.x + A.w + off, A.y + A.h + off - len);
    ctx.stroke();
  };

  Renderer.prototype._drawFrame = function (ctx, A, state) {
    // 过载暖金脉冲边
    if (state.player && state.player.overcharge > 0) {
      var t = clamp(state.player.overcharge / 1.2, 0, 1);
      var pulse = 0.5 + 0.5 * Math.sin(this.time * 9);
      var a = (0.10 + 0.14 * pulse) * Math.min(1, t * 4);
      var grad = ctx.createLinearGradient(A.x, A.y, A.x + A.w, A.y + A.h);
      grad.addColorStop(0, rgba(COL.GOLD, a));
      grad.addColorStop(1, rgba(COL.GOLD, a * 0.35));
      ctx.save();
      ctx.strokeStyle = grad;
      ctx.lineWidth = 5;
      ctx.strokeRect(A.x + 2.5, A.y + 2.5, A.w - 5, A.h - 5);
      ctx.restore();
    }
  };

  Renderer.prototype._drawScreenFlash = function (ctx, A, state) {
    if (state.hurtFlash > 0) {
      var a = clamp(state.hurtFlash, 0, 1);
      ctx.fillStyle = rgba(COL.VERMILION, a * 0.16);
      ctx.fillRect(A.x, A.y, A.w, A.h);
      ctx.strokeStyle = rgba(COL.VERMILION, a * 0.5);
      ctx.lineWidth = 3;
      ctx.strokeRect(A.x + 1.5, A.y + 1.5, A.w - 3, A.h - 3);
    }
    if (state.perfectFlash > 0) {
      var b = clamp(state.perfectFlash, 0, 1);
      ctx.strokeStyle = rgba(COL.GOLD, b * 0.42);
      ctx.lineWidth = 2.5;
      ctx.strokeRect(A.x + 1.25, A.y + 1.25, A.w - 2.5, A.h - 2.5);
    }
  };

  Renderer.prototype._drawArenaFx = function (ctx, A, state) {
    // 受击：边缘朱红内晕
    if (state.hurtFlash > 0) {
      var a = clamp(state.hurtFlash, 0, 1) * 0.5;
      var g = ctx.createRadialGradient(A.x + A.w / 2, A.y + A.h / 2, Math.min(A.w, A.h) * 0.32,
        A.x + A.w / 2, A.y + A.h / 2, Math.max(A.w, A.h) * 0.72);
      g.addColorStop(0, 'rgba(232,65,44,0)');
      g.addColorStop(1, rgba(COL.VERMILION, a * 0.55));
      ctx.fillStyle = g;
      ctx.fillRect(A.x, A.y, A.w, A.h);
    }
  };

  /* ------------------------------------------------------ decal (persist) */

  Renderer.prototype._drawDecals = function (ctx, A, realDt) {
    var dCtx = this.decalCtx;
    var W = this.decalCanvas.width, H = this.decalCanvas.height;

    // 每 3 帧极缓慢淡出
    this.decalFadeFrames++;
    if (this.decalFadeFrames >= 3) {
      this.decalFadeFrames = 0;
      dCtx.setTransform(1, 0, 0, 1, 0, 0);
      dCtx.globalAlpha = 0.0045;
      dCtx.fillStyle = COL.BG;
      dCtx.fillRect(0, 0, W, H);
      dCtx.globalAlpha = 1;
    }

    ctx.drawImage(this.decalCanvas, A.x, A.y, A.w, A.h, A.x, A.y, A.w, A.h);
    void realDt;
  };

  Renderer.prototype._drawDecalLive = function (ctx, state) {
    var decals = state.decals;
    if (!decals || !decals.length) return;
    var dCtx = this.decalCtx;
    var A = this.arena;
    for (var i = 0; i < decals.length; i++) {
      var d = decals[i];
      if (!d) continue;
      if (d.baked) continue;
      if (d.type === 'shell') {
        this._bakeShell(dCtx, d);
      } else {
        this._paintDecal(dCtx, d);
      }
      // 立即反馈（当帧可见）
      if (d.type === 'shell') this._drawShellDecal(ctx, d);
      else this._paintDecal(ctx, d, 1);
      d.life = 0; // 已固化到持久层，等待引擎清理
    }
    void A;
  };

  Renderer.prototype._paintDecal = function (target, d, alphaMul) {
    var am = alphaMul === undefined ? 1 : alphaMul;
    target.save();
    if (d.type === 'stain') {
      var life = d.life === undefined ? 1 : clamp(d.life, 0, 1);
      target.globalAlpha = am * (d.alpha !== undefined ? d.alpha : 0.5) * life;
      target.fillStyle = d.color || COL.VERMILION;
      var n = d.count || 5;
      for (var i = 0; i < n; i++) {
        var ang = (d.angle || 0) + (d.spread || 0) * (i / Math.max(1, n - 1) - 0.5) * 2;
        var dist = (d.dist || 0) * (0.35 + 0.65 * (i / Math.max(1, n)));
        var r = (d.size || 7) * (0.55 + ((i * 37) % 11) / 11 * 0.9);
        var cx = d.x + Math.cos(ang) * dist;
        var cy = d.y + Math.sin(ang) * dist;
        target.beginPath();
        target.arc(cx, cy, r, 0, TAU);
        target.fill();
      }
      if (d.size2) {
        target.globalAlpha = am * 0.35 * life;
        target.beginPath();
        target.arc(d.x, d.y, d.size2, 0, TAU);
        target.fill();
      }
    } else if (d.type === 'trail') {
      target.globalAlpha = am * (d.alpha !== undefined ? d.alpha : 0.16);
      target.strokeStyle = d.color || COL.SLATE;
      target.lineWidth = d.size || 6;
      target.lineCap = 'round';
      target.beginPath();
      target.moveTo(d.x1, d.y1);
      target.lineTo(d.x2, d.y2);
      target.stroke();
    } else if (d.type === 'wall') {
      target.globalAlpha = am * (d.alpha !== undefined ? d.alpha : 0.55);
      target.fillStyle = d.color || COL.INK;
      target.beginPath();
      target.arc(d.x, d.y, d.size || 2.4, 0, TAU);
      target.fill();
      target.globalAlpha = am * 0.28;
      target.strokeStyle = d.color || COL.INK;
      target.lineWidth = 1;
      var a = d.angle || 0;
      var l = (d.size || 2.4) * 3.6;
      target.beginPath();
      target.moveTo(d.x - Math.cos(a) * l, d.y - Math.sin(a) * l);
      target.lineTo(d.x + Math.cos(a) * l * 0.4, d.y + Math.sin(a) * l * 0.4);
      target.stroke();
    }
    target.restore();
  };

  Renderer.prototype._drawShellDecal = function (ctx, d) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot || 0);
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = COL.GOLD;
    ctx.fillRect(-3.2, -1.3, 6.4, 2.6);
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = COL.INK;
    ctx.fillRect(-3.2, 0.7, 6.4, 0.7);
    ctx.restore();
  };

  Renderer.prototype._bakeShell = function (dCtx, d) {
    dCtx.save();
    dCtx.setTransform(1, 0, 0, 1, 0, 0);
    dCtx.translate(d.x, d.y);
    dCtx.rotate(d.rot || 0);
    dCtx.globalAlpha = 0.32;
    dCtx.fillStyle = COL.GOLD;
    dCtx.fillRect(-3.2, -1.3, 6.4, 2.6);
    dCtx.globalAlpha = 0.18;
    dCtx.fillStyle = COL.INK;
    dCtx.fillRect(-3.2, 0.7, 6.4, 0.7);
    dCtx.restore();
  };

  /* --------------------------------------------------------------- ghosts */

  Renderer.prototype._drawGhosts = function (ctx, state) {
    var ghosts = state.ghosts;
    if (!ghosts || !ghosts.length) return;
    for (var i = 0; i < ghosts.length; i++) {
      var g = ghosts[i];
      var life = g.life === undefined ? 1 : clamp(g.life, 0, 1);
      if (life <= 0) continue;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle || 0);
      ctx.globalAlpha = (g.alpha !== undefined ? g.alpha : 0.26) * life;
      ctx.fillStyle = g.color || COL.INK;
      this._playerSilhouette(ctx, (DS.SCALE_X - 1) * life * 0.5 + 1, 1 - (1 - DS.SCALE_Y) * life * 0.45);
      ctx.fill();
      ctx.restore();
    }
  };

  Renderer.prototype._playerSilhouette = function (ctx, sx, sy) {
    var r = PG.RADIUS;
    ctx.save();
    ctx.scale(sx, sy);
    ctx.beginPath();
    ctx.moveTo(r * 1.62, 0);
    ctx.lineTo(-r * 0.30, r * 0.86);
    ctx.lineTo(-r * 0.78, r * 0.52);
    ctx.lineTo(-r * 0.44, 0);
    ctx.lineTo(-r * 0.78, -r * 0.52);
    ctx.lineTo(-r * 0.30, -r * 0.86);
    ctx.closePath();
    ctx.restore();
  };

  /* --------------------------------------------------------------- shells */

  Renderer.prototype._drawShells = function (ctx, state) {
    var shells = state.shells;
    if (!shells || !shells.length) return;
    for (var i = 0; i < shells.length; i++) {
      var s = shells[i];
      if (s.baked) continue;
      var z = Math.max(0, s.z || 0);
      ctx.save();
      if (z > 0.5) {
        ctx.globalAlpha = 0.18 * clamp(1 - z / 42, 0.15, 1);
        ctx.fillStyle = COL.INK;
        ctx.beginPath();
        ctx.ellipse(s.x + 1.5, s.y + z * 0.22, 3.4, 1.5, 0, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.translate(s.x, s.y - z);
      ctx.rotate(s.rot || 0);
      ctx.fillStyle = COL.GOLD;
      ctx.fillRect(-3.4, -1.4, 6.8, 2.8);
      ctx.fillStyle = rgba(COL.INK, 0.35);
      ctx.fillRect(-3.4, 0.66, 6.8, 0.74);
      ctx.restore();
    }
  };

  /* ------------------------------------------------------- sniper lasers */

  Renderer.prototype._drawSniperLasers = function (ctx, state) {
    var enemies = state.enemies;
    if (!enemies || !enemies.length) return;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.type !== 'sniper' && e.type !== 'mini') continue;
      var aim = e.aimAngle;
      if (aim === undefined || aim === null) continue;
      var charge = clamp(e.charge || 0, 0, 1);
      if (charge <= 0) continue;
      var locked = e.locked || charge >= 0.86;
      var ex = e.x + Math.cos(aim) * 1400;
      var ey = e.y + Math.sin(aim) * 1400;

      ctx.save();
      if (locked) {
        var flick = 0.62 + 0.38 * Math.sin(this.time * 46);
        ctx.globalAlpha = 0.55 + 0.42 * flick;
        ctx.strokeStyle = COL.VERMILION;
        ctx.lineWidth = 1.7;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y); ctx.lineTo(ex, ey);
        ctx.stroke();
        // 终点十字
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.moveTo(ex - 260, ey); ctx.lineTo(ex + 260, ey);
        ctx.stroke();
      } else {
        ctx.globalAlpha = lerp(0.10, 0.44, charge);
        ctx.strokeStyle = COL.SLATE;
        ctx.lineWidth = 1;
        ctx.setLineDash([9, 7]);
        ctx.lineDashOffset = -this.time * 46;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(aim) * (e.radius + 3), e.y + Math.sin(aim) * (e.radius + 3));
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }
  };

  /* ------------------------------------------------- spawn telegraph rings */

  Renderer.prototype._drawSpawnTeleports = function (ctx, state) {
    var enemies = state.enemies;
    if (!enemies || !enemies.length) return;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      var tp = e.spawnTimer;
      if (tp === undefined || tp === null || tp <= 0) continue;
      var cfg = C.ENEMIES[e.type] || C.ENEMIES.runner;
      var total = cfg.telegraph || 0.65;
      var t = clamp(1 - tp / total, 0, 1);
      var r = lerp(cfg.radius * 3.4, cfg.radius, easeOut(t));
      ctx.save();
      ctx.globalAlpha = lerp(0.20, 0.72, t);
      ctx.strokeStyle = cfg.color || COL.VERMILION;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, this.time * 2.2, this.time * 2.2 + TAU * (0.25 + t * 0.75));
      ctx.stroke();
      ctx.globalAlpha = lerp(0.10, 0.4, t);
      ctx.beginPath();
      ctx.arc(e.x, e.y, r * 1.55, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = lerp(0.06, 0.22, t);
      ctx.fillStyle = cfg.color || COL.VERMILION;
      star(ctx, e.x, e.y, 4, cfg.radius * (0.3 + t * 0.4), cfg.radius * 0.12, this.time * 3);
      ctx.fill();
      ctx.restore();
    }
  };

  /* -------------------------------------------------------------- enemies */

  Renderer.prototype._drawEnemies = function (ctx, state) {
    var enemies = state.enemies;
    if (!enemies || !enemies.length) return;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.spawnTimer !== undefined && e.spawnTimer !== null && e.spawnTimer > 0) continue;
      if (e.dead) continue;
      var cfg = C.ENEMIES[e.type] || C.ENEMIES.runner;
      var flash = (e.flashTimer || 0) > 0;
      var hp = e.hp === undefined ? cfg.hp : e.hp;
      var maxHp = e.maxHp || cfg.hp;

      ctx.save();
      ctx.translate(e.x, e.y);

      // 受击形变：沿弹道压扁
      if (e.squash !== undefined && e.squash !== 0) {
        var sa = e.squashAngle || 0;
        ctx.rotate(sa);
        ctx.scale(1 + e.squash * 0.34, 1 - e.squash * 0.22);
        ctx.rotate(-sa);
      }

      var invuln = (e.invulnTimer || 0) > 0;
      if (invuln) ctx.globalAlpha = 0.45 + 0.35 * Math.sin(this.time * 30);

      shadowOn(ctx);
      ctx.fillStyle = flash ? COL.FLASH : (cfg.color || COL.VERMILION);
      ctx.strokeStyle = flash ? COL.INK : (cfg.color || COL.VERMILION);

      var R = cfg.radius;

      if (e.type === 'runner' || e.type === 'mini') {
        var facing = e.angle === undefined ? 0 : e.angle;
        var widen = 1 + (e.telegraph || 0) * 0.42;
        ctx.rotate(facing);
        poly(ctx, [[R * 1.15, 0], [-R * 0.72, R * 0.78 * widen], [-R * 0.36, 0], [-R * 0.72, -R * 0.78 * widen]]);
        ctx.fill();
        shadowOff(ctx);
        ctx.lineWidth = 1;
        ctx.stroke();
        if (!flash) {
          ctx.fillStyle = rgba(COL.BG, 0.85);
          ctx.beginPath();
          ctx.moveTo(R * 0.42, 0);
          ctx.lineTo(-R * 0.16, R * 0.26);
          ctx.lineTo(-R * 0.16, -R * 0.26);
          ctx.closePath();
          ctx.fill();
        }
      } else if (e.type === 'sniper') {
        ctx.save();
        ctx.rotate(e.angle === undefined ? 0 : e.angle);
        var lockPulse = e.locked ? (0.7 + 0.3 * Math.sin(this.time * 40)) : 1;
        poly(ctx, [[R * 1.5, 0], [0, R], [-R * 1.5, 0], [0, -R]]);
        ctx.fillStyle = flash ? COL.FLASH : COL.INK;
        ctx.strokeStyle = flash ? COL.INK : COL.INK;
        ctx.fill();
        shadowOff(ctx);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        // 朱红脉冲核心
        var cch = clamp(e.charge || 0, 0, 1);
        var cr = R * (0.30 + 0.16 * Math.sin(this.time * 8) + cch * 0.30 * lockPulse);
        ctx.fillStyle = flash ? COL.INK : COL.VERMILION;
        ctx.globalAlpha *= 0.55 + 0.45 * cch;
        poly(ctx, [[cr * 1.4, 0], [0, cr], [-cr * 1.4, 0], [0, -cr]]);
        ctx.fill();
        ctx.restore();
      } else if (e.type === 'bruiser') {
        ctx.save();
        ctx.rotate((e.angle === undefined ? 0 : e.angle) * 0.25 + (e.spin || 0));
        regPoly(ctx, 0, 0, R, 6, Math.PI / 6);
        ctx.fillStyle = flash ? COL.FLASH : COL.ARMOR;
        ctx.fill();
        shadowOff(ctx);
        ctx.strokeStyle = flash ? COL.INK : COL.ARMOR;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // 装甲内环：随 HP 逐格熄灭
        var segs = maxHp || 6;
        var lit = Math.ceil(clamp(hp / Math.max(1, maxHp), 0, 1) * segs);
        var ringR = R * 0.62;
        for (var s = 0; s < segs; s++) {
          var a0 = -Math.PI / 2 + (s / segs) * TAU + 0.10;
          var a1 = -Math.PI / 2 + ((s + 1) / segs) * TAU - 0.10;
          ctx.beginPath();
          ctx.arc(0, 0, ringR, a0, a1);
          ctx.lineWidth = 3.0;
          ctx.strokeStyle = s < lit ? (flash ? COL.INK : COL.VERMILION) : rgba(COL.FLASH, 0.12);
          ctx.stroke();
        }
        // 核心
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.20, 0, TAU);
        ctx.fillStyle = flash ? COL.INK : COL.VERMILION;
        ctx.fill();

        // HP 裂纹
        var cracks = Math.max(0, segs - lit);
        if (cracks > 0) {
          ctx.strokeStyle = rgba(COL.FLASH, 0.85);
          ctx.lineWidth = 1.2;
          for (var c = 0; c < cracks; c++) {
            var ca = (c / segs) * TAU + 0.4;
            ctx.beginPath();
            ctx.moveTo(Math.cos(ca) * R * 0.30, Math.sin(ca) * R * 0.30);
            ctx.lineTo(Math.cos(ca + 0.16) * R * 0.62, Math.sin(ca + 0.16) * R * 0.62);
            ctx.lineTo(Math.cos(ca - 0.06) * R * 0.92, Math.sin(ca + 0.05) * R * 0.95);
            ctx.stroke();
          }
        }
        ctx.restore();
      } else if (e.type === 'splitter') {
        ctx.save();
        ctx.rotate((e.angle === undefined ? 0 : e.angle));
        poly(ctx, [[R * 1.35, 0], [R * 0.25, R * 0.86], [-R * 1.1, 0], [-R * 0.42, R * 0.86]]);
        ctx.fill();
        poly(ctx, [[R * 1.35, 0], [R * 0.25, -R * 0.86], [-R * 1.1, 0], [-R * 0.42, -R * 0.86]]);
        ctx.fill();
        shadowOff(ctx);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        if (!flash) {
          ctx.fillStyle = rgba(COL.BG, 0.9);
          ctx.beginPath();
          ctx.arc(0, 0, R * 0.24, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      } else if (e.type === 'prism') {
        ctx.save();
        ctx.rotate(e.angle === undefined ? 0 : e.angle);
        var tw = 0.6 + 0.4 * Math.sin(this.time * 12);
        // 外层旋转菱形
        ctx.save();
        ctx.rotate(this.time * 1.6);
        poly(ctx, [[R * 1.5, 0], [0, R * 1.5], [-R * 1.5, 0], [0, -R * 1.5]]);
        ctx.fillStyle = flash ? COL.FLASH : COL.GOLD;
        ctx.fill();
        shadowOff(ctx);
        poly(ctx, [[R * 0.78, 0], [0, R * 0.78], [-R * 0.78, 0], [0, -R * 0.78]]);
        ctx.fillStyle = COL.BG;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.30 * tw, 0, TAU);
        ctx.fillStyle = flash ? COL.INK : COL.GOLD;
        ctx.fill();
        ctx.restore();
        ctx.restore();
      }
      shadowOff(ctx);
      ctx.restore();
    }
  };

  /* --------------------------------------------------------- enemy bullets */

  Renderer.prototype._drawEnemyBullets = function (ctx, state) {
    var list = state.enemyBullets;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      var col = b.color || COL.VERMILION;
      ctx.save();
      ctx.translate(b.x, b.y);
      if (b.type === 'dart') {
        var ang = Math.atan2(b.vy, b.vx);
        ctx.rotate(ang);
        ctx.fillStyle = col;
        shadowOn(ctx);
        ctx.beginPath();
        ctx.moveTo(b.radius * 2.1, 0);
        ctx.lineTo(-b.radius * 1.2, b.radius * 0.85);
        ctx.lineTo(-b.radius * 0.3, 0);
        ctx.lineTo(-b.radius * 1.2, -b.radius * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        // 拖尾线
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(ang);
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-b.radius * 1.4, 0);
        ctx.lineTo(-b.radius * 6.2, 0);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      // orb
      ctx.fillStyle = col;
      shadowOn(ctx);
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, TAU);
      ctx.fill();
      shadowOff(ctx);
      ctx.strokeStyle = rgba(COL.FLASH, 0.55);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius - 1.2, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  };

  /* -------------------------------------------------------- player bullets */

  Renderer.prototype._drawPlayerBullets = function (ctx, state) {
    var list = state.playerBullets;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      var sp = Math.hypot(b.vx, b.vy) || 1;
      var ux = b.vx / sp, uy = b.vy / sp;
      var len = b.len || WP.BULLET_TRAIL;
      var tail = Math.max(4, len - Math.hypot(b.x - (b.px === undefined ? b.x : b.px), b.y - (b.py === undefined ? b.y : b.py)));
      var px = b.x - ux * tail, py = b.y - uy * tail;

      ctx.save();
      if (b.piercing) {
        var grd = ctx.createLinearGradient(px, py, b.x, b.y);
        grd.addColorStop(0, rgba(COL.GOLD, 0));
        grd.addColorStop(1, COL.GOLD);
        ctx.strokeStyle = grd;
        ctx.lineWidth = 4.4;
        ctx.beginPath();
        ctx.moveTo(px, py); ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.fillStyle = COL.GOLD;
        star(ctx, b.x, b.y, 3, 6.4, 2.2, Math.atan2(uy, ux));
        ctx.fill();
        ctx.fillStyle = rgba(COL.INK, 0.9);
        ctx.beginPath();
        ctx.arc(b.x, b.y, 1.8, 0, TAU);
        ctx.fill();
      } else {
        var grd2 = ctx.createLinearGradient(px, py, b.x, b.y);
        grd2.addColorStop(0, rgba(COL.INK, 0));
        grd2.addColorStop(1, COL.INK);
        ctx.strokeStyle = grd2;
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(px, py); ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.fillStyle = COL.INK;
        ctx.beginPath();
        ctx.arc(b.x, b.y, WP.BULLET_RADIUS * 0.72, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  };

  /* --------------------------------------------------------------- player */

  Renderer.prototype._drawPlayer = function (ctx, state) {
    var p = state.player;
    var R = PG.RADIUS;

    ctx.save();
    ctx.translate(p.x, p.y);

    var invulnBlink = (p.invulnTimer || 0) > 0;
    if (invulnBlink) ctx.globalAlpha = 0.42 + 0.42 * Math.abs(Math.sin(this.time * 24));

    var dashing = (p.dashTimer || 0) > 0;
    ctx.save();
    ctx.rotate(p.angle || 0);

    if (dashing) {
      var dt01 = clamp((p.dashTimer || 0) / DS.DURATION, 0, 1);
      ctx.scale(DS.SCALE_X * 0.72 + DS.SCALE_Y * 0.28, 1 + (DS.SCALE_Y - 1) * dt01);
    }

    // 枪管（独立挂载，带后坐弹簧偏移）
    var rec = (p.barrelOffset || 0);
    var barrelLen = R * 1.62;
    ctx.save();
    ctx.translate(-rec, 0);
    ctx.fillStyle = COL.INK;
    ctx.fillRect(R * 0.55, -2.6, barrelLen - R * 0.2, 5.2);
    ctx.fillStyle = rgba(COL.INK, 0.55);
    ctx.fillRect(R * 0.55 + barrelLen - R * 0.2 - 4, -3.4, 4, 6.8);
    ctx.restore();

    // 本体
    shadowOn(ctx);
    ctx.fillStyle = p.overcharge > 0 ? COL.INK : COL.INK;
    this._playerSilhouette(ctx, 1, 1);
    ctx.fill();
    shadowOff(ctx);

    ctx.strokeStyle = p.overcharge > 0 ? COL.GOLD : rgba(COL.INK, 0.9);
    ctx.lineWidth = p.overcharge > 0 ? 2 : 1.2;
    ctx.stroke();

    // 机翼细线
    ctx.globalAlpha *= 0.7;
    ctx.strokeStyle = rgba(COL.BG, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-R * 0.30, R * 0.52); ctx.lineTo(R * 0.30, R * 0.22);
    ctx.moveTo(-R * 0.30, -R * 0.52); ctx.lineTo(R * 0.30, -R * 0.22);
    ctx.stroke();
    ctx.globalAlpha /= 0.7;

    ctx.restore(); // rotate

    // 致命核心受击圆点（半径 5，白边）
    ctx.beginPath();
    ctx.arc(0, 0, PG.CORE_RADIUS, 0, TAU);
    ctx.fillStyle = p.overcharge > 0 ? COL.GOLD : COL.VERMILION;
    ctx.fill();
    ctx.strokeStyle = COL.FLASH;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore(); // translate

    // ------- Diegetic UI -------
    if (state.mode === 'playing' || state.mode === 'paused') {
      this._drawAmmoDots(ctx, p);
      this._drawReloadBar(ctx, state, p);
      this._drawDashLine(ctx, p);
    }
  };

  Renderer.prototype._drawAmmoDots = function (ctx, p) {
    var cap = WP.CAPACITY;
    var R = PG.RADIUS;
    var rectifiedAngle = p.angle || 0;

    if (p.overcharge > 0) {
      // 过载：连续发光金弧
      var t = clamp(p.overcharge / 1.2, 0, 1);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(rectifiedAngle);
      ctx.globalAlpha = 0.5 + 0.4 * Math.sin(this.time * 14);
      ctx.strokeStyle = COL.GOLD;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, R + 10, Math.PI * 0.58, Math.PI * 1.42);
      ctx.stroke();
      ctx.globalAlpha = 0.85 * t;
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(rectifiedAngle);
    var radius = R + 11;
    var spread = Math.PI * 0.92;
    var start = Math.PI / 2 - spread / 2;
    for (var i = 0; i < cap; i++) {
      var a = start + (i / (cap - 1)) * spread;
      var cx = Math.cos(a) * radius;
      var cy = Math.sin(a) * radius;
      var filled = i < (p.ammo || 0);
      ctx.beginPath();
      ctx.arc(cx, cy, 1.9, 0, TAU);
      if (filled) {
        ctx.fillStyle = (p.piercingNext && i === (p.ammo || 0) - 1) ? COL.GOLD : COL.INK;
        ctx.fill();
      } else {
        ctx.strokeStyle = rgba(COL.INK, 0.32);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  Renderer.prototype._drawReloadBar = function (ctx, state, p) {
    if (!p.reloading) return;
    var t = clamp(p.reloadTimer || 0, 0, 1);
    var w = 46, h = 3;
    var x = p.x - w / 2;
    var y = p.y + PG.RADIUS + 24;
    var shake = (p.reloadStun || 0) > 0 ? Math.sin(this.time * 90) * 2.2 : 0;
    x += shake;

    ctx.save();
    ctx.globalAlpha = 0.95;
    // 轨道
    ctx.fillStyle = rgba(COL.INK, 0.14);
    ctx.fillRect(x, y, w, h);
    // 甜区
    var sx = x + w * WP.PERFECT_START;
    var sw = w * (WP.PERFECT_END - WP.PERFECT_START);
    ctx.fillStyle = rgba(COL.GOLD, 0.9);
    ctx.fillRect(sx, y - 1, sw, h + 2);
    // 进度
    ctx.fillStyle = COL.INK;
    ctx.fillRect(x, y, w * t, h);
    // 游标
    ctx.fillStyle = COL.INK;
    ctx.fillRect(x + w * t - 1, y - 3, 2, h + 6);

    if ((p.reloadStun || 0) > 0) {
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = COL.VERMILION;
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 2, y - 3, w + 4, h + 6);
    }
    ctx.restore();
  };

  Renderer.prototype._drawDashLine = function (ctx, p) {
    var cd = p.dashCd || 0;
    if (cd <= 0.001) return;
    var t = clamp(cd / DS.COOLDOWN, 0, 1);
    var w = 26;
    var x = p.x - w / 2;
    var y = p.y + PG.RADIUS + 18;
    ctx.save();
    ctx.globalAlpha = 0.5 + 0.3 * (1 - t);
    ctx.fillStyle = rgba(COL.INK, 0.16);
    ctx.fillRect(x, y, w, 1.6);
    ctx.fillStyle = t > 0.85 ? COL.VERMILION : COL.SLATE;
    ctx.fillRect(x, y, w * (1 - t), 1.6);
    ctx.restore();
  };

  /* -------------------------------------------------------- muzzle flashes */

  Renderer.prototype._drawMuzzleFlashes = function (ctx, state) {
    var list = state.muzzleFlashes;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var life = m.maxLife ? clamp(m.life / m.maxLife, 0, 1) : 1;
      var size = (m.size || 1) * PG.RADIUS * 2.1;
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle || 0);
      ctx.globalAlpha = Math.pow(life, 0.6);
      ctx.fillStyle = m.heavy ? COL.GOLD : COL.INK;
      // 楔形枪口焰
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(size * 1.7 * (0.4 + 0.6 * life), 0);
      ctx.lineTo(size * 0.5, size * 0.34 * (0.5 + life));
      ctx.lineTo(size * 0.12, 0);
      ctx.lineTo(size * 0.5, -size * 0.34 * (0.5 + life));
      ctx.closePath();
      ctx.fill();
      // 星芒
      ctx.globalAlpha *= 0.9;
      star(ctx, size * 0.42, 0, 5, size * 0.52 * (0.5 + life * 0.6), size * 0.14, this.time * 8 + i);
      ctx.fill();
      if (!m.heavy) {
        ctx.globalAlpha *= 0.5;
        ctx.fillStyle = COL.SLATE;
      }
      ctx.restore();
    }
  };

  /* ------------------------------------------------------------ particles */

  Renderer.prototype._drawParticles = function (ctx, state) {
    var list = state.particles;
    if (!list || !list.length) return;
    var cap = Math.max(1, Math.min(list.length, FEEL.PARTICLE_CAP));
    for (var i = 0; i < cap; i++) {
      var p = list[i];
      var life = p.maxLife ? clamp(p.life / p.maxLife, 0, 1) : 1;
      if (life <= 0) continue;
      var aMax = p.alphaMax === undefined ? 1 : p.alphaMax;
      ctx.save();
      ctx.globalAlpha = aMax * life;

      if (p.type === 'ring') {
        var rr = lerp(p.r0 === undefined ? 4 : p.r0, p.r1 === undefined ? 40 : p.r1, easeOutCubic(1 - life));
        ctx.strokeStyle = p.color || COL.INK;
        ctx.lineWidth = p.lineWidth || 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, 0, TAU);
        ctx.stroke();
      } else if (p.type === 'spark') {
        var sp = Math.hypot(p.vx || 0, p.vy || 0) || 1;
        var ux = (p.vx || 0) / sp, uy = (p.vy || 0) / sp;
        var sl = (p.size || 5) * (0.4 + life * 0.9);
        ctx.strokeStyle = p.color || COL.GOLD;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - ux * sl, p.y - uy * sl);
        ctx.stroke();
      } else if (p.type === 'tri') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.fillStyle = p.color || COL.VERMILION;
        var s = (p.size || 5) * (0.35 + life * 0.75);
        poly(ctx, [[s, 0], [-s * 0.72, s * 0.72], [-s * 0.72, -s * 0.72]]);
        ctx.fill();
      } else if (p.type === 'diamond') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.fillStyle = p.color || COL.GOLD;
        var d2 = (p.size || 5) * (0.35 + life * 0.8);
        poly(ctx, [[d2, 0], [0, d2], [-d2, 0], [0, -d2]]);
        ctx.fill();
      }
      ctx.restore();
    }
  };

  /* ------------------------------------------------------------- floaters */

  Renderer.prototype._drawFloaters = function (ctx, state) {
    var list = state.floaters;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      var life = f.maxLife ? clamp(f.life / f.maxLife, 0, 1) : 1;
      if (life <= 0) continue;
      var rise = (1 - life) * 22;
      ctx.save();
      ctx.globalAlpha = Math.min(1, life * 1.8);
      ctx.fillStyle = f.color || COL.INK;
      ctx.font = '700 ' + (f.size || 12) + 'px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.text, f.x, f.y - rise);
      ctx.restore();
    }
  };

  /* ---------------------------------------------------- title decorations */

  Renderer.prototype._drawTitleOrbs = function (ctx, A) {
    var dt = 1 / 60;
    for (var i = 0; i < this._titleOrbs.length; i++) {
      var o = this._titleOrbs[i];
      o.x += o.vx * dt * 60;
      o.y += o.vy * dt * 60;
      o.rot += o.spin * dt;
      if (o.x < -0.2) o.x = 1.2; if (o.x > 1.2) o.x = -0.2;
      if (o.y < -0.2) o.y = 1.2; if (o.y > 1.2) o.y = -0.2;
      var cx = o.x * A.w;
      var cy = o.y * A.h;
      ctx.save();
      ctx.globalAlpha = o.a;
      ctx.strokeStyle = COL.INK;
      ctx.lineWidth = 1.2;
      regPoly(ctx, cx, cy, o.r, o.sides, o.rot + this.time * o.spin * 0.4);
      ctx.stroke();
      ctx.restore();
    }
  };

  /* ------------------------------------------------------------ crosshair */

  Renderer.prototype._drawCrosshair = function (ctx, state, realDt) {
    var input = state.input || {};
    if (input.overUI) return;
    if (!input.hasMouse) return;
    var A = this.arena;
    var mx = input.mouseScreenX;
    var my = input.mouseScreenY;
    if (mx === undefined || my === undefined) return;
    if (mx < A.x || my < A.y || mx > A.x + A.w || my > A.y + A.h) return;

    var p = state.player;
    var heat = p ? clamp((p.spreadHeat || 0), 0, 1) : 0;
    var spread = lerp(WP.SPREAD_MIN, WP.SPREAD_MAX, heat);
    var gap = 7 + spread * 2.6;

    ctx.save();
    ctx.translate(mx, my);

    var reloading = p && p.reloading && (state.mode === 'playing');
    var gold = p && p.overcharge > 0;
    var col = gold ? COL.GOLD : COL.INK;

    // 四向短准星线
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(gap, 0); ctx.lineTo(gap + 6, 0);
    ctx.moveTo(-gap, 0); ctx.lineTo(-gap - 6, 0);
    ctx.moveTo(0, gap); ctx.lineTo(0, gap + 6);
    ctx.moveTo(0, -gap); ctx.lineTo(0, -gap - 6);
    ctx.stroke();

    // 中心点
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, 1.15, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 换弹旋转细圈
    if (reloading) {
      this._reloadSpin += (realDt || 0.016) * 5.4;
      var t = clamp(p.reloadTimer || 0, 0, 1);
      var inSweet = t >= WP.PERFECT_START && t <= WP.PERFECT_END;
      var rr = 18;
      ctx.strokeStyle = rgba(COL.INK, 0.16);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, TAU);
      ctx.stroke();

      ctx.strokeStyle = inSweet ? COL.GOLD : COL.INK;
      ctx.lineWidth = inSweet ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, rr, this._reloadSpin, this._reloadSpin + TAU * (inSweet ? 1 : t));
      ctx.stroke();

      if (inSweet) {
        ctx.globalAlpha = 0.55 + 0.35 * Math.sin(this.time * 26);
        ctx.strokeStyle = COL.GOLD;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, rr + 4.5, this._reloadSpin * 0.6, this._reloadSpin * 0.6 + TAU * 0.34);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // 甜区金环（强化精准装填完成闪金）
      if (state.perfectFlash > 0) {
        ctx.globalAlpha = clamp(state.perfectFlash, 0, 1);
        ctx.strokeStyle = COL.GOLD;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, rr + 8 * (1 - clamp(state.perfectFlash, 0, 1)), 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    // Hitmarker
    var hm = state.hitmarker;
    if (hm && hm.time > 0 && hm.maxLife > 0) {
      var hl = clamp(hm.time / hm.maxLife, 0, 1);
      var kill = hm.kind === 'kill' || hm.kind === 'pierce' || hm.kind === 'heavy';
      var gold2 = hm.kind === 'pierce' || hm.kind === 'heavy';
      var hcol = gold2 ? COL.GOLD : (kill ? COL.VERMILION : COL.INK);
      var pop = 1 - easeOut(hl);
      var inner = 6 + pop * 5;
      var outer = inner + (kill ? 9 : 6) * (0.5 + pop * 0.7);
      ctx.globalAlpha = Math.min(1, hl * 1.6);
      ctx.strokeStyle = hcol;
      ctx.lineWidth = kill ? 2.6 : 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      // X 形短刻线
      ctx.moveTo(inner, inner); ctx.lineTo(outer, outer);
      ctx.moveTo(-inner, inner); ctx.lineTo(-outer, outer);
      ctx.moveTo(inner, -inner); ctx.lineTo(outer, -outer);
      ctx.moveTo(-inner, -inner); ctx.lineTo(-outer, -outer);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  };

  KICK.Renderer = Renderer;
})(window);
