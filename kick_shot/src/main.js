/* KICK — main.js : boot, input, UI wiring */
(function () {
  'use strict';

  var KICK = (window.KICK = window.KICK || {});
  var CONFIG = KICK.CONFIG || {};
  var STORAGE_KEY = CONFIG.STORAGE_KEY || 'kick_shooter_best_v1';

  function pick() {
    for (var i = 0; i < arguments.length; i++) {
      var el = document.getElementById(arguments[i]);
      if (el) return el;
    }
    return null;
  }

  /* ---- ui object created FIRST, ui.overlays assigned after (no TDZ) ---- */
  var ui = {
    canvas: pick('game-canvas', 'game', 'canvas'),
    hud: pick('hud'),
    score: pick('hud-score', 'score'),
    comboWrap: pick('hud-combo-wrap'),
    combo: pick('hud-combo', 'combo'),
    comboBar: pick('hud-combo-bar'),
    wave: pick('hud-wave', 'wave'),
    enemies: pick('hud-enemies', 'enemies-left'),
    hp: pick('hud-hp', 'hp'),
    banner: pick('wave-banner'),
    titleOverlay: pick('title-overlay', 'overlay-title'),
    pauseOverlay: pick('pause-overlay', 'overlay-pause'),
    gameoverOverlay: pick('gameover-overlay', 'overlay-gameover'),
    titleBest: pick('title-best', 'best'),
    bestHud: pick('best'),
    accuracyHud: pick('accuracy'),
    ammoHud: pick('ammo'),
    finalScore: pick('final-score'),
    finalNewBest: pick('final-new-best', 'new-best'),
    finalBest: pick('final-best'),
    finalWave: pick('final-wave'),
    finalCombo: pick('final-combo'),
    finalAccuracy: pick('final-accuracy'),
    overlays: {},
    buttons: {}
  };

  ui.overlays = {
    title: ui.titleOverlay,
    paused: ui.pauseOverlay,
    gameover: ui.gameoverOverlay
  };

  ui.buttons = {
    start: pick('btn-start', 'start-btn'),
    resume: pick('resume-btn', 'btn-resume'),
    restart: pick('restart-btn', 'btn-restart'),
    mute: pick('mute-btn', 'btn-mute'),
    gameoverRestart: pick('gameover-restart-btn', 'btn-gameover-restart'),
    muteHud: pick('btn-mute-hud'),
    pauseHud: pick('btn-pause-hud')
  };

  /* ---- runtime ---- */
  var renderer = null;
  var engine = null;
  var sound = null;

  var keys = Object.create(null);
  var hoverCount = 0;
  var lastSavedBest = 0;
  var lastBannerText = null;
  var lastBannerVisible = null;
  var mutedClassApplied = null;
  var dpr = 1;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function setText(el, value) {
    if (el && el.textContent !== value) el.textContent = value;
  }

  function toggle(el, on) {
    if (!el) return;
    if (on) {
      el.classList.remove('hidden');
      if (el.style.display === 'none') el.style.display = '';
    } else {
      el.classList.add('hidden');
      el.style.display = 'none';
    }
  }

  /* ---- storage: read always, write ONLY on new best ---- */
  function readBest() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      var v = parseInt(raw || '0', 10);
      return isNaN(v) ? 0 : v;
    } catch (e) { return 0; }
  }
  function writeBest(v) {
    try { window.localStorage.setItem(STORAGE_KEY, String(v)); } catch (e) { /* ignore */ }
  }

  /* ---- layout / DPR ---- */
  function layout() {
    var A = CONFIG.ARENA || { MAX_W: 1280, MAX_H: 800, MIN_W: 640, MIN_H: 440, GUTTER: 22 };
    var gutter = A.GUTTER || 0;
    var availW = Math.max(240, window.innerWidth - gutter * 2);
    var availH = Math.max(180, window.innerHeight - gutter * 2);
    var w = clamp(availW, A.MIN_W || 640, A.MAX_W || 1280);
    var h = clamp(availH, A.MIN_H || 440, A.MAX_H || 800);

    dpr = clamp(window.devicePixelRatio || 1, 1, 2);

    if (renderer && renderer.resize) renderer.resize(w, h, dpr);
    if (engine && engine.resizeArena) engine.resizeArena(w, h);
  }

  /* ---- input helpers ---- */
  function clearKeys() {
    for (var k in keys) delete keys[k];
    if (engine && engine.input) {
      var i = engine.input;
      i.moveX = 0; i.moveY = 0;
      i.shootHeld = false;
      i.shootPressed = false;
      i.dashPressed = false;
      i.reloadPressed = false;
    }
  }

  function applyMove() {
    var i = engine.input;
    var mx = 0, my = 0;
    if (keys.KeyA || keys.ArrowLeft) mx -= 1;
    if (keys.KeyD || keys.ArrowRight) mx += 1;
    if (keys.KeyW || keys.ArrowUp) my -= 1;
    if (keys.KeyS || keys.ArrowDown) my += 1;
    var len = Math.sqrt(mx * mx + my * my);
    if (len > 1) { mx /= len; my /= len; }
    i.moveX = mx; i.moveY = my;
    i.overUI = hoverCount > 0;
  }

  function modeOf() {
    return (engine && engine.state && engine.state.mode) || 'title';
  }

  function toggleMute() {
    if (!engine) return;
    engine.toggleMute();
    syncMute();
  }

  function syncMute() {
    var muted = !!(engine && engine.muted);
    if (mutedClassApplied === muted) return;
    mutedClassApplied = muted;
    var btns = [ui.buttons.mute, ui.buttons.muteHud];
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!b) continue;
      b.classList.toggle('muted', muted);
      b.setAttribute('aria-pressed', muted ? 'true' : 'false');
    }
  }

  function unlockAudio() {
    if (sound && sound.unlock) { try { sound.unlock(); } catch (e) { /* ignore */ } }
  }

  function pauseIfPlaying() {
    if (modeOf() === 'playing') engine.togglePause();
  }

  /* ---- keyboard ---- */
  function isGameKey(code) {
    return code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown' ||
      code === 'ArrowLeft' || code === 'ArrowRight' || code === 'Enter';
  }

  function onKeyDown(e) {
    var code = e.code;
    if (isGameKey(code)) e.preventDefault();
    unlockAudio();

    if (e.repeat) { keys[code] = true; return; }
    keys[code] = true;

    var mode = modeOf();

    if (code === 'KeyM') { toggleMute(); return; }

    if (code === 'KeyP' || code === 'Escape') {
      if (mode === 'playing' || mode === 'paused') engine.togglePause();
      return;
    }

    if (code === 'Enter') {
      if (mode === 'title') engine.startGame();
      else if (mode === 'gameover') engine.restart();
      else if (mode === 'paused') engine.togglePause();
      return;
    }

    if (code === 'KeyR') {
      if (mode === 'gameover') { engine.restart(); return; }
      if (mode === 'playing') { engine.input.reloadPressed = true; }
      return;
    }

    if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
      if (mode === 'playing') engine.input.dashPressed = true;
      return;
    }
  }

  function onKeyUp(e) {
    delete keys[e.code];
  }

  /* ---- mouse ---- */
  function canvasRect() {
    if (!ui.canvas || !ui.canvas.getBoundingClientRect) return { left: 0, top: 0 };
    return ui.canvas.getBoundingClientRect();
  }

  function onMouseMove(e) {
    var rect = canvasRect();
    var i = engine.input;
    i.mouseScreenX = e.clientX - rect.left;
    i.mouseScreenY = e.clientY - rect.top;
    i.hasMouse = true;
  }

  function onCanvasMouseDown(e) {
    unlockAudio();
    var mode = modeOf();
    if (mode !== 'playing') return;

    if (e.button === 0) {
      if (hoverCount > 0) return;
      var p = engine.state && engine.state.player;
      if (p && p.reloading) {
        /* left click inside sweet zone = perfect reload, never a shot */
        engine.input.reloadPressed = true;
      } else {
        engine.input.shootHeld = true;
        engine.input.shootPressed = true;
      }
      e.preventDefault();
    } else if (e.button === 2) {
      engine.input.dashPressed = true;
      e.preventDefault();
    }
  }

  function onWindowMouseUp(e) {
    if (e.button === 0 && engine && engine.input) engine.input.shootHeld = false;
  }

  /* ---- hover tracking for overUI ---- */
  function bindHover(el) {
    if (!el) return;
    el.addEventListener('mouseenter', function () { hoverCount++; });
    el.addEventListener('mouseleave', function () { hoverCount = Math.max(0, hoverCount - 1); });
  }

  function bindClick(el, fn) {
    if (!el) return;
    el.addEventListener('click', function (e) {
      e.preventDefault();
      unlockAudio();
      if (sound && sound.playUiClick) sound.playUiClick();
      fn();
      if (el.blur) el.blur();
    });
  }

  function bindUi() {
    var overlays = [ui.overlays.title, ui.overlays.paused, ui.overlays.gameover];
    for (var i = 0; i < overlays.length; i++) bindHover(overlays[i]);

    var btns = ui.buttons;
    for (var k in btns) if (Object.prototype.hasOwnProperty.call(btns, k)) bindHover(btns[k]);

    bindClick(btns.start, function () { engine.startGame(); });
    bindClick(btns.resume, function () { if (modeOf() === 'paused') engine.togglePause(); });
    bindClick(btns.restart, function () { engine.restart(); });
    bindClick(btns.gameoverRestart, function () { engine.restart(); });
    bindClick(btns.mute, function () { toggleMute(); });
    bindClick(btns.muteHud, function () { toggleMute(); });
    bindClick(btns.pauseHud, function () { pauseIfPlaying(); });
  }

  /* ---- HUD / DOM sync ---- */
  function syncUi() {
    var st = engine.state || {};
    var mode = st.mode || 'title';

    toggle(ui.overlays.title, mode === 'title');
    toggle(ui.overlays.paused, mode === 'paused');
    toggle(ui.overlays.gameover, mode === 'gameover');

    if (ui.hud) {
      var hudDisplay = mode === 'title' ? 'none' : '';
      if (ui.hud.style.display !== hudDisplay) ui.hud.style.display = hudDisplay;
    }

    setText(ui.score, String(Math.round(engine.score || 0)));
    setText(ui.wave, String(engine.wave || 1));
    setText(ui.enemies, 'ENEMY ' + (engine.enemiesLeft || 0));

    var combo = engine.combo || 0;
    if (ui.comboWrap) {
      var cw = combo >= 2 ? '' : 'none';
      if (ui.comboWrap.style.display !== cw) ui.comboWrap.style.display = cw;
    }
    setText(ui.combo, 'x' + combo);
    if (ui.comboBar) {
      var win = (CONFIG.FEEL && CONFIG.FEEL.COMBO_WINDOW) || 2.7;
      var pct = clamp((engine.comboTimer || 0) / win, 0, 1) * 100;
      ui.comboBar.style.width = pct.toFixed(1) + '%';
    }

    if (ui.hp) {
      var hp = Math.max(0, engine.hp | 0);
      var maxHp = Math.max(1, engine.maxHp | 0) || ((CONFIG.PLAYER && CONFIG.PLAYER.HP) || 3);
      if (!maxHp) maxHp = 3;
      var s = '';
      for (var i = 0; i < maxHp; i++) s += i < hp ? '\u2665' : '\u2661';
      setText(ui.hp, s);
    }

    /* wave banner: DOM text updated only when the text actually changes */
    var raw = engine.waveBanner;
    var text = typeof raw === 'string' ? raw : (raw && raw.text) ? String(raw.text) : '';
    if (text !== lastBannerText) {
      lastBannerText = text;
      if (ui.banner) ui.banner.textContent = text;
    }
    if (ui.banner) {
      var visible = text !== '';
      if (visible !== lastBannerVisible) {
        lastBannerVisible = visible;
        ui.banner.classList.toggle('show', visible);
        ui.banner.style.opacity = visible ? '1' : '0';
      }
    }

    if (ui.bestHud) {
      setText(ui.bestHud, 'BEST ' + Math.max(readBest(), engine.best || 0));
    }
    if (ui.accuracyHud) {
      var ha = engine.accuracy;
      var han = typeof ha === 'number' ? ha : 0;
      setText(ui.accuracyHud, (han <= 1 ? Math.round(han * 100) : Math.round(han)) + '%');
    }
    if (ui.ammoHud && st.player) {
      var cap = (CONFIG.WEAPON && CONFIG.WEAPON.CAPACITY) || 6;
      setText(ui.ammoHud, st.player.overcharge > 0 ? '∞/' + cap : (st.player.ammo | 0) + '/' + cap);
    }

    if (mode === 'title') {
      setText(ui.titleBest, 'BEST ' + readBest());
    }

    if (mode === 'gameover') {
      var acc = engine.accuracy;
      var accNum = typeof acc === 'number' ? acc : 0;
      var accText = accNum <= 1 ? Math.round(accNum * 100) + '%' : Math.round(accNum) + '%';
      setText(ui.finalScore, String(Math.round(engine.score || 0)));
      setText(ui.finalBest, String(Math.max(readBest(), engine.best || 0)));
      setText(ui.finalWave, String(engine.wave || 0));
      setText(ui.finalCombo, 'x' + (engine.maxCombo || 0));
      setText(ui.finalAccuracy, accText);
      if (ui.finalNewBest) {
        ui.finalNewBest.classList.toggle('hidden', !engine.isNewBest);
        ui.finalNewBest.style.display = engine.isNewBest ? '' : 'none';
      }
    }

    syncMute();
  }

  /* ---- main loop ---- */
  var lastTime = 0;

  function frame(now) {
    if (!lastTime) lastTime = now;
    var dt = (now - lastTime) / 1000;
    lastTime = now;
    if (dt < 0) dt = 0;
    if (dt > 0.05) dt = 0.05;

    applyMove();

    engine.update(dt);

    /* edge-triggered flags: make sure they are consumed exactly once */
    var i = engine.input;
    i.shootPressed = false;
    i.dashPressed = false;
    i.reloadPressed = false;

    renderer.render(engine.state, dt);

    /* persist best score only when it was actually improved */
    if (engine.isNewBest && engine.score > lastSavedBest) {
      lastSavedBest = engine.score;
      writeBest(lastSavedBest);
    }

    syncUi();

    window.requestAnimationFrame(frame);
  }

  /* ---- boot ---- */
  function boot() {
    if (!ui.canvas) {
      ui.canvas = document.createElement('canvas');
      ui.canvas.id = 'game';
      document.body.appendChild(ui.canvas);
    }

    /* sound: support both singleton object and constructor */
    if (typeof KICK.SoundEngine === 'function') {
      sound = new KICK.SoundEngine();
    } else {
      sound = KICK.SoundEngine || {
        muted: false, unlock: function () {}, setMuted: function () {}, toggleMute: function () {}
      };
    }

    renderer = new KICK.Renderer(ui.canvas);
    engine = new KICK.Engine(renderer, sound);

    lastSavedBest = readBest();
    try {
      if (typeof engine.best !== 'number' || engine.best < lastSavedBest) {
        engine.best = lastSavedBest;
      }
    } catch (e) { /* read-only best: engine owns it */ }

    layout();
    bindUi();

    window.addEventListener('resize', layout);
    window.addEventListener('orientationchange', layout);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);

    ui.canvas.addEventListener('mousedown', onCanvasMouseDown);
    ui.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    ui.canvas.addEventListener('mouseenter', function () { engine.input.hasMouse = true; });

    window.addEventListener('blur', function () {
      clearKeys();
      pauseIfPlaying();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        clearKeys();
        pauseIfPlaying();
      } else {
        lastTime = 0;
      }
    });

    syncUi();
    window.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
