(function (global) {
  'use strict';

  var KICK = global.KICK = global.KICK || {};

  var COLORS = {
    BG: '#F4EFE6',
    OUTER_BG: '#E7E0D3',
    GRID_DOT: 'rgba(24,25,28,0.085)',
    BORDER: 'rgba(24,25,28,0.24)',
    INK: '#18191C',
    SLATE: '#6E737D',
    VERMILION: '#E8412C',
    RUST: '#D95F2B',
    GOLD: '#D98A1C',
    ARMOR: '#2B2E35',
    FLASH: '#FFFFFF',
    SHADOW: 'rgba(24,25,28,0.11)'
  };

  var PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];

  var ENEMIES = {
    runner: {
      type: 'runner',
      radius: 11,
      hp: 1,
      speed: 132,
      dashSpeed: 196,
      dashInterval: 1.35,
      dashTime: 0.28,
      score: 100,
      color: COLORS.VERMILION,
      telegraph: 0.65,
      armor: false,
      knockback: 1,
      shape: 'triangle'
    },
    sniper: {
      type: 'sniper',
      radius: 15,
      hp: 2,
      speed: 74,
      preferredRange: 300,
      telegraph: 1.05,
      lockTime: 0.22,
      fireCooldown: 1.7,
      bulletSpeed: 620,
      bulletRadius: 4,
      retreatSpeed: 96,
      score: 200,
      interruptBonus: 80,
      color: COLORS.INK,
      coreColor: COLORS.VERMILION,
      armor: false,
      knockback: 0.7,
      shape: 'diamond'
    },
    bruiser: {
      type: 'bruiser',
      radius: 22,
      hp: 6,
      speed: 44,
      telegraph: 0.55,
      fireInterval: 2.6,
      burstCount: 6,
      bulletSpeed: 250,
      bulletRadius: 6,
      score: 350,
      color: COLORS.ARMOR,
      ringColor: COLORS.VERMILION,
      armor: true,
      knockback: 0.35,
      shape: 'hexagon'
    },
    splitter: {
      type: 'splitter',
      radius: 14,
      hp: 3,
      speed: 98,
      weaveAmplitude: 46,
      weaveFrequency: 3.2,
      telegraph: 0.65,
      score: 220,
      color: COLORS.RUST,
      armor: false,
      knockback: 0.9,
      splitCount: 2,
      splitType: 'mini',
      splitSpeed: 175,
      splitInvuln: 0.25,
      shape: 'splitter'
    },
    mini: {
      type: 'mini',
      radius: 8,
      hp: 1,
      speed: 188,
      score: 60,
      color: COLORS.RUST,
      telegraph: 0,
      armor: false,
      knockback: 1.15,
      spawnInvuln: 0.25,
      shape: 'triangle'
    },
    prism: {
      type: 'prism',
      radius: 12,
      hp: 2,
      speed: 176,
      score: 500,
      color: COLORS.GOLD,
      telegraph: 0.65,
      minDelay: 18,
      maxDelay: 26,
      minWave: 2,
      overchargeTime: 3.5,
      armor: false,
      knockback: 1.2,
      shape: 'prism'
    }
  };

  var WAVES = {
    CLEAR_DELAY: 1.4,
    SPAWN_SPACING: 0.16,
    SPAWN_MIN_DIST: 190,
    SPAWN_EDGE_PAD: 46,
    HEAL_EVERY: 5
  };

  // Wave 5+ 预算编排：runner 1 / sniper 3 / bruiser 6 / splitter 4
  var WAVE_COSTS = {
    runner: 1,
    sniper: 3,
    bruiser: 6,
    splitter: 4
  };

  function repeat(type, count, list) {
    for (var i = 0; i < count; i++) list.push(type);
    return list;
  }

  function buildWave(n) {
    var wave = Math.max(1, Math.floor(Number(n) || 1));

    if (wave === 1) {
      return repeat('runner', 5, []);
    }
    if (wave === 2) {
      return repeat('runner', 6, repeat('sniper', 2, []));
    }
    if (wave === 3) {
      var w3 = repeat('runner', 7, []);
      repeat('sniper', 2, w3);
      repeat('bruiser', 1, w3);
      return w3;
    }
    if (wave === 4) {
      var w4 = repeat('runner', 6, []);
      repeat('sniper', 2, w4);
      repeat('bruiser', 1, w4);
      repeat('splitter', 2, w4);
      return w4;
    }

    var budget = 8 + wave * 4;
    var remaining = budget;

    var bruisers = Math.min(4, Math.floor(wave / 3));
    var snipers = Math.min(5, 1 + Math.floor(wave / 4));
    var splitters = Math.min(4, Math.floor((wave - 1) / 3));

    var counts = { runner: 0, sniper: 0, bruiser: 0, splitter: 0 };

    function take(type, max) {
      while (max > 0 && remaining >= WAVE_COSTS[type]) {
        counts[type]++;
        remaining -= WAVE_COSTS[type];
        max--;
      }
    }

    take('bruiser', bruisers);
    take('sniper', snipers);
    take('splitter', splitters);
    counts.runner = remaining; // runner 单价为 1，用尽剩余预算

    // 轮转交错生成出生顺序，避免同类扎堆
    var order = ['runner', 'sniper', 'runner', 'splitter', 'runner', 'bruiser'];
    var result = [];
    var cursor = 0;
    var remainingTotal = counts.runner + counts.sniper + counts.bruiser + counts.splitter;
    var guard = 0;
    while (result.length < remainingTotal && guard < remainingTotal * 8 + 32) {
      var type = order[cursor % order.length];
      cursor++;
      guard++;
      if (counts[type] > 0) {
        result.push(type);
        counts[type]--;
      }
    }
    return result;
  }

  KICK.CONFIG = {
    COLORS: COLORS,
    ARENA: {
      MAX_W: 1280,
      MAX_H: 800,
      MIN_W: 640,
      MIN_H: 440,
      GUTTER: 22,
      GRID: 48
    },
    PLAYER: {
      HP: 3,
      RADIUS: 14,
      CORE_RADIUS: 5,
      MAX_SPEED: 310,
      ACCEL_TIME: 0.055,
      BRAKE_TIME: 0.065,
      BODY_PUSH: 65,
      HIT_INVULN: 1.3,
      HIT_SLOWMO: 0.35,
      HIT_SLOWMO_SCALE: 0.2,
      HIT_PUSH_RADIUS: 160,
      HIT_KNOCKBACK_RADIUS: 210
    },
    WEAPON: {
      CAPACITY: 6,
      INTERVAL: 0.135,
      OVERCHARGE_INTERVAL: 0.105,
      BULLET_SPEED: 1180,
      BULLET_RADIUS: 3.2,
      BULLET_TRAIL: 28,
      DAMAGE: 1,
      PIERCING_DAMAGE: 2.5,
      SPREAD_MIN: 0.9,
      SPREAD_MAX: 3.8,
      SPREAD_HEAT_UP: 0.7,
      SPREAD_HEAT_DOWN: 5.5,
      RECOIL_BARREL: 9,
      BARREL_SPRING: 260,
      BARREL_DAMP: 24,
      MUZZLE_FLASH: 0.034,
      RELOAD_TIME: 0.95,
      PERFECT_START: 0.56,
      PERFECT_END: 0.72,
      PERFECT_MISS_STUN: 0.18,
      GRAZE_RADIUS: 26,
      GRAZE_REWARD: 30,
      GRAZE_CD: 0.12,
      HIT_TOLERANCE: 2,
      KILL_CD_REWARD: 0.22,
      SHELL_GRAVITY: 980
    },
    DASH: {
      SPEED: 920,
      DURATION: 0.14,
      COOLDOWN: 0.85,
      GRACE: 0.06,
      GHOST_INTERVAL: 0.024,
      GHOST_COUNT: 5,
      SCALE_X: 1.38,
      SCALE_Y: 0.72
    },
    FEEL: {
      HITSTOP_KILL: 0.025,
      HITSTOP_INTERRUPT: 0.045,
      HITSTOP_PIERCE: 0.045,
      HITSTOP_HEAVY: 0.065,
      HITSTOP_PLAYER: 0.11,
      INPUT_BUFFER_SHOOT: 0.09,
      INPUT_BUFFER_DASH: 0.12,
      FLASH_TIME: 0.045,
      HIT_SHAKE: 0.16,
      KILL_SHAKE: 0.22,
      HEAVY_SHAKE: 0.55,
      SHAKE_DECAY: 2.4,
      SHAKE_MAX_OFFSET: 13,
      SHAKE_MAX_ANGLE: 0.014,
      HITMARKER_TIME: 0.16,
      HITMARKER_KILL_TIME: 0.24,
      FLOATER_TIME: 0.62,
      PARTICLE_CAP: 420,
      COMBO_WINDOW: 2.7
    },
    CAMERA: {
      LOOKAHEAD: 0.08,
      LOOKAHEAD_MAX: 58,
      LOOKAHEAD_SMOOTH: 6,
      KICK_IMPULSE: 5.5,
      SPRING: 150,
      DAMP: 18
    },
    ENEMIES: ENEMIES,
    WAVES: WAVES,
    PENTATONIC: PENTATONIC,
    STORAGE_KEY: 'kick_shooter_best_v1',
    buildWave: buildWave
  };
})(window);
