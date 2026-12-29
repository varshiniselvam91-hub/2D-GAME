(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  let width = 0;
  let height = 0;
  const ARENA_PADDING = 28;

  function resizeCanvas() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;

    if (player && gameState) {
      const bounds = getArenaBounds();
      player.x = Math.max(bounds.left + player.radius + 6, Math.min(bounds.right - player.radius - 6, player.x));
      player.y = Math.max(bounds.top + player.radius + 6, Math.min(bounds.bottom - player.radius - 6, player.y));
    }
  }

  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();

  // Persistent Settings
  const SETTINGS_KEY = "arenaSurvivorSettings";
  const settings = (() => {
    const defaults = { soundEnabled: true, musicVolume: 0.5, graphics: "HIGH" };
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      return saved ? { ...defaults, ...saved } : defaults;
    } catch {
      return defaults;
    }
  })();

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }

  // Web Audio API Sound & Music Engine
  const AudioEngine = (() => {
    let ctx = null;
    let masterGain = null;
    let enabled = settings.soundEnabled;
    let musicVolume = settings.musicVolume;
    let musicTimer = null;
    let noteIndex = 0;
    const bassNotes = [110, 110, 130.81, 146.83, 110, 110, 98, 130.81];

    function init() {
      if (ctx) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = enabled ? 0.35 : 0;
      masterGain.connect(ctx.destination);
    }

    function unlock() {
      init();
      if (ctx && ctx.state === "suspended") {
        ctx.resume();
      }
    }

    function toggle() {
      enabled = !enabled;
      settings.soundEnabled = enabled;
      saveSettings();
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(enabled ? 0.35 : 0, ctx.currentTime, 0.03);
      }
      return enabled;
    }

    function setMusicVolume(vol) {
      musicVolume = Math.max(0, Math.min(1, vol));
      settings.musicVolume = musicVolume;
      saveSettings();
    }

    function isEnabled() {
      return enabled;
    }

    function playTone(freq, duration, type = "sine", volume = 0.2, slideTo = null) {
      if (!enabled || !ctx || !masterGain) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration);
      }
      gain.gain.setValueAtTime(volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    }

    function startMusic() {
      if (musicTimer) return;
      musicTimer = setInterval(() => {
        if (!enabled || musicVolume <= 0 || !ctx || gameState.screen !== "PLAYING") return;
        const freq = bassNotes[noteIndex % bassNotes.length];
        noteIndex++;
        playTone(freq, 0.22, "triangle", 0.14 * musicVolume, freq * 0.98);
      }, 260);
    }

    return {
      unlock,
      toggle,
      setMusicVolume,
      isEnabled: () => enabled,
      startMusic,
      playShoot: () => playTone(620, 0.09, "square", 0.12, 220),
      playHit: () => playTone(180, 0.08, "sawtooth", 0.12, 90),
      playDefeat: () => playTone(320, 0.16, "triangle", 0.18, 120),
      playDamage: () => playTone(140, 0.22, "sawtooth", 0.25, 65),
      playUpgrade: () => {
        playTone(440, 0.12, "sine", 0.18, 660);
        setTimeout(() => playTone(660, 0.18, "sine", 0.18, 880), 90);
      },
    };
  })();

  // Input state
  const keys = new Set();
  const mouse = { x: width / 2, y: height / 2, down: false };
  const touchState = { active: false, id: null, startX: 0, startY: 0, dx: 0, dy: 0 };

  window.addEventListener("keydown", (e) => {
    AudioEngine.unlock();
    const key = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
      e.preventDefault();
    }
    if (key === "m") {
      AudioEngine.toggle();
    }
    keys.add(key);

    if (key === "escape" || key === "p") {
      if (gameState.screen === "PLAYING") {
        gameState.screen = "PAUSED";
        mouse.down = false;
      } else if (gameState.screen === "PAUSED") {
        gameState.screen = "PLAYING";
      }
    } else if (gameState.screen === "MENU" && (key === "enter" || key === " ")) {
      startGame();
    } else if (gameState.screen === "UPGRADE" && ["1", "2", "3"].includes(key)) {
      applyUpgrade(Number(key) - 1);
    } else if (gameState.screen === "LEVEL_COMPLETE" && (key === "enter" || key === " ")) {
      startLevel2();
    } else if (
      (gameState.screen === "GAME_OVER" || gameState.screen === "VICTORY") &&
      (key === "r" || key === " " || key === "enter")
    ) {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.key.toLowerCase());
  });

  window.addEventListener("mousemove", (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  });

  window.addEventListener("mousedown", (e) => {
    AudioEngine.unlock();
    AudioEngine.startMusic();
    mouse.down = true;

    // Check Sound On/Off button in HUD
    const soundBtn = getSoundButtonRect();
    if (
      e.clientX >= soundBtn.x &&
      e.clientX <= soundBtn.x + soundBtn.w &&
      e.clientY >= soundBtn.y &&
      e.clientY <= soundBtn.y + soundBtn.h
    ) {
      AudioEngine.toggle();
      return;
    }
    if (gameState.screen === "MENU") {
      const sBtn = getMenuSettingsButtonRect();
      if (
        e.clientX >= sBtn.x &&
        e.clientX <= sBtn.x + sBtn.w &&
        e.clientY >= sBtn.y &&
        e.clientY <= sBtn.y + sBtn.h
      ) {
        gameState.settingsReturnTo = "MENU";
        gameState.screen = "SETTINGS";
      } else {
        startGame();
      }
    } else if (gameState.screen === "SETTINGS") {
      const btns = getSettingsButtonRects();
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
          if (i === 0) {
            AudioEngine.toggle();
          } else if (i === 1) {
            const steps = [0, 0.25, 0.5, 0.75, 1.0];
            const idx = steps.findIndex((v) => Math.abs(v - settings.musicVolume) < 0.05);
            AudioEngine.setMusicVolume(steps[(idx + 1) % steps.length]);
          } else if (i === 2) {
            settings.graphics = settings.graphics === "HIGH" ? "LOW" : "HIGH";
            saveSettings();
          } else if (i === 3) {
            gameState.screen = gameState.settingsReturnTo || "MENU";
          }
          break;
        }
      }
    } else if (gameState.screen === "UPGRADE") {
      const cards = getUpgradeCardRects();
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        if (e.clientX >= c.x && e.clientX <= c.x + c.w && e.clientY >= c.y && e.clientY <= c.y + c.h) {
          applyUpgrade(i);
          break;
        }
      }
    } else if (gameState.screen === "PAUSED") {
      const btns = getPauseButtonRects();
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
          if (i === 0) gameState.screen = "PLAYING";
          else if (i === 1) {
            gameState.settingsReturnTo = "PAUSED";
            gameState.screen = "SETTINGS";
          } else if (i === 2) startGame();
          else if (i === 3) resetGame("MENU");
          break;
        }
      }
    } else if (gameState.screen === "LEVEL_COMPLETE") {
      startLevel2();
    } else if (gameState.screen === "GAME_OVER" || gameState.screen === "VICTORY") {
      const btn = getRestartButtonRect();
      if (
        e.clientX >= btn.x &&
        e.clientX <= btn.x + btn.w &&
        e.clientY >= btn.y &&
        e.clientY <= btn.y + btn.h
      ) {
        startGame();
      }
    }
  });

  window.addEventListener("mouseup", () => {
    mouse.down = false;
  });

  // Mobile Touch Controls (Virtual Joystick + Menu Tap)
  canvas.addEventListener(
    "touchstart",
    (e) => {
      e.preventDefault();
      AudioEngine.unlock();
      AudioEngine.startMusic();
      const t = e.changedTouches[0];
      if (!t) return;

      if (gameState.screen !== "PLAYING") {
        // Forward tap to menu/HUD buttons
        window.dispatchEvent(
          new MouseEvent("mousedown", { clientX: t.clientX, clientY: t.clientY })
        );
        return;
      }

      if (!touchState.active) {
        touchState.active = true;
        touchState.id = t.identifier;
        touchState.startX = t.clientX;
        touchState.startY = t.clientY;
        touchState.dx = 0;
        touchState.dy = 0;
      }
    },
    { passive: false }
  );

  canvas.addEventListener(
    "touchmove",
    (e) => {
      e.preventDefault();
      if (!touchState.active) return;
      for (const t of e.changedTouches) {
        if (t.identifier === touchState.id) {
          const rawDx = t.clientX - touchState.startX;
          const rawDy = t.clientY - touchState.startY;
          const dist = Math.hypot(rawDx, rawDy);
          const maxR = 50;
          if (dist > maxR) {
            touchState.dx = (rawDx / dist) * maxR;
            touchState.dy = (rawDy / dist) * maxR;
          } else {
            touchState.dx = rawDx;
            touchState.dy = rawDy;
          }
          break;
        }
      }
    },
    { passive: false }
  );

  function endTouch(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === touchState.id) {
        touchState.active = false;
        touchState.id = null;
        touchState.dx = 0;
        touchState.dy = 0;
        break;
      }
    }
  }

  canvas.addEventListener("touchend", endTouch);
  canvas.addEventListener("touchcancel", endTouch);

  // Enemy spawn areas (4 perimeter portals: Top, Right, Bottom, Left)
  function getSpawnZones() {
    const cx = width / 2;
    const cy = height / 2;
    return [
      { id: "N", x: cx, y: ARENA_PADDING + 14, angle: Math.PI / 2 },
      { id: "E", x: width - ARENA_PADDING - 14, y: cy, angle: Math.PI },
      { id: "S", x: cx, y: height - ARENA_PADDING - 14, angle: -Math.PI / 2 },
      { id: "W", x: ARENA_PADDING + 14, y: cy, angle: 0 },
    ];
  }

  // Game state
  let player;
  let bullets;
  let enemyBullets;
  let enemies;
  let obstacles;
  let powerUps;
  let particles;
  let shockwaves;
  let floatingTexts;
  let gameState;

  function resetGame(initialScreen = "MENU") {
    player = {
      x: width / 2,
      y: height / 2,
      vx: 0,
      vy: 0,
      radius: 18,
      width: 36,
      height: 36,
      speed: 300,
      accel: 18,
      angle: 0,
      hp: 100,
      maxHp: 100,
      displayHp: 100,
      fireCooldown: 0,
      fireRate: 0.2,
      recoil: 0,
      damage: 1,
      attackRange: 360,
      invulnTimer: 0,
      shieldTimer: 0,
      boostTimer: 0,
    };
    bullets = [];
    enemyBullets = [];
    enemies = [];
    obstacles = [];
    powerUps = [];
    particles = [];
    shockwaves = [];
    floatingTexts = [];
    gameState = {
      screen: initialScreen, // MENU | PLAYING | WAVE_COMPLETE | UPGRADE | LEVEL_COMPLETE | VICTORY | GAME_OVER
      score: 0,
      kills: 0,
      level: 1,
      wave: 1,
      enemiesToSpawn: 5,
      transitionTimer: 0,
      elapsed: 0,
      levelTimer: 0,
      spawnTimer: 0.6,
      powerUpTimer: 10,
      damageFlash: 0,
      shakeTimer: 0,
    };
  }

  function startGame() {
    mouse.down = false;
    resetGame("PLAYING");
  }

  function startLevel2() {
    mouse.down = false;
    gameState.level = 2;
    gameState.wave = 1;
    gameState.enemiesToSpawn = 8;
    gameState.levelTimer = 90;
    gameState.spawnTimer = 0.5;
    gameState.screen = "PLAYING";
    bullets = [];
    enemyBullets = [];
    enemies = [];
    initLevel2Obstacles();
  }

  resetGame("MENU");

  const ENEMY_TYPES = {
    scout: {
      type: "scout",
      radius: 12,
      speed: 170,
      hp: 1,
      damage: 12,
      score: 15,
      color: "#f59e0b",
    },
    soldier: {
      type: "soldier",
      radius: 15,
      speed: 105,
      hp: 2,
      damage: 20,
      score: 10,
      color: "#ef4444",
    },
    brute: {
      type: "brute",
      radius: 22,
      speed: 68,
      hp: 5,
      damage: 35,
      score: 30,
      color: "#a855f7",
    },
    boss: {
      type: "boss",
      radius: 34,
      speed: 60,
      hp: 28,
      damage: 40,
      score: 150,
      color: "#ec4899",
    },
  };

  function getSafeSpawnPosition(radius) {
    const minDistFromPlayer = 180;
    const inset = ARENA_PADDING + radius + 10;
    let bestPos = { x: inset, y: inset };
    let bestDist = -1;

    for (let attempt = 0; attempt < 12; attempt++) {
      const side = Math.floor(Math.random() * 4);
      let x = 0;
      let y = 0;

      if (side === 0) {
        // Top edge
        x = inset + Math.random() * Math.max(1, width - inset * 2);
        y = inset;
      } else if (side === 1) {
        // Right edge
        x = width - inset;
        y = inset + Math.random() * Math.max(1, height - inset * 2);
      } else if (side === 2) {
        // Bottom edge
        x = inset + Math.random() * Math.max(1, width - inset * 2);
        y = height - inset;
      } else if (e.type === "boss") {
        // Boss: steady advance + alternating Radial Nova & 3-shot Spread
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = 2.1;
          e.attackAnim = 1;
          if (e.attackPattern % 2 === 0) {
            // Pattern 1: 8-way Radial Nova
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI * 2) / 8 + gameState.elapsed;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 210,
                vy: Math.sin(a) * 210,
                radius: 6.5,
                damage: 15,
              });
            }
          } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
            // Pattern 2: 3-shot Targeted Spread
            const baseAngle = Math.atan2(dy, dx);
            for (const offset of [-0.25, 0, 0.25]) {
              const a = baseAngle + offset;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 270,
                vy: Math.sin(a) * 270,
                radius: 6.5,
                damage: 18,
              });
            }
          }
          e.attackPattern += 1;
        }
      } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Left edge
        x = inset;
        y = inset + Math.random() * Math.max(1, height - inset * 2);
      }

      const dist = Math.hypot(x - player.x, y - player.y);
      if (dist >= minDistFromPlayer) {
        return { x, y };
      }
      if (dist > bestDist) {
        bestDist = dist;
        bestPos = { x, y };
      }
    }

    return bestPos;
  }

  const POWERUP_TYPES = [
    { type: "heal", label: "+30 HP", symbol: "+", color: "#22c55e" },
    { type: "shield", label: "SHIELD 6s", symbol: "S", color: "#38bdf8" },
    { type: "boost", label: "ATK BOOST 6s", symbol: "⚡", color: "#f59e0b" },
  ];

  function spawnPowerUp() {
    const bounds = getArenaBounds();
    const pad = 60;
    const x = bounds.left + pad + Math.random() * Math.max(1, bounds.right - bounds.left - pad * 2);
    const y = bounds.top + pad + Math.random() * Math.max(1, bounds.bottom - bounds.top - pad * 2);
    const t = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
    powerUps.push({
      x,
      y,
      radius: 14,
      type: t.type,
      label: t.label,
      symbol: t.symbol,
      color: t.color,
    });
  }

  function spawnBoss() {
    const t = ENEMY_TYPES.boss;
    const { x, y } = getSafeSpawnPosition(t.radius);
    const bossHp = t.hp + (gameState.level - 1) * 14;
    enemies.push({
      x,
      y,
      type: t.type,
      radius: t.radius,
      speed: t.speed,
      hp: bossHp,
      maxHp: bossHp,
      damage: t.damage,
      score: t.score,
      color: t.color,
      angle: 0,
      hitFlash: 0,
      attackAnim: 0,
      fireCooldown: 1.8,
      attackPattern: 0,
      animPhase: 0,
    });
    spawnParticles(x, y, t.color, 20);
  }

  function spawnEnemy() {
    const difficulty = 1 + (gameState.wave - 1) * 0.08 + (gameState.level - 1) * 0.25;
    let template = ENEMY_TYPES.soldier;

    if (gameState.level === 1 && gameState.wave === 1) {
      // Level 1 Wave 1: basic enemies only for comfortable learning
      template = ENEMY_TYPES.soldier;
    } else if (gameState.level === 1 && gameState.wave === 2) {
      // Wave 2: introduce fast scouts alongside soldiers
      template = Math.random() < 0.3 ? ENEMY_TYPES.scout : ENEMY_TYPES.soldier;
    } else {
      // Wave 3+ & Level 2: full challenging enemy variety
      const roll = Math.random();
      const scoutChance = gameState.level >= 2 ? 0.35 : 0.28;
      const soldierCap = gameState.level >= 2 ? 0.72 : 0.85;
      template =
        roll < scoutChance
          ? ENEMY_TYPES.scout
          : roll < soldierCap
          ? ENEMY_TYPES.soldier
          : ENEMY_TYPES.brute;
    }

    const { x, y } = getSafeSpawnPosition(template.radius);
    const waveSpeedScale =
      gameState.level === 1 && gameState.wave === 1 ? 0.85 : Math.min(difficulty, 2.2);

    enemies.push({
      x,
      y,
      type: template.type,
      radius: template.radius,
      speed: template.speed * waveSpeedScale,
      hp: template.hp,
      maxHp: template.hp,
      damage: template.damage,
      score: template.score,
      color: template.color,
      angle: 0,
      hitFlash: 0,
      attackAnim: 0,
      fireCooldown: 1.5 + Math.random(),
      animPhase: Math.random() * Math.PI * 2,
    });

    spawnParticles(x, y, template.color, 6);
  }

  function spawnParticles(x, y, color, count = 8) {
    if (particles.length > 150) return;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 150;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        radius: 2 + Math.random() * 2.5,
        color,
      });
    }
  }

  const UPGRADE_OPTIONS = [
    {
      title: "Attack Damage",
      desc: "+1 Projectile Damage",
      accent: "#38bdf8",
      apply: () => {
        player.damage += 1;
      },
    },
    {
      title: "Movement Speed",
      desc: "+40 Move Speed",
      accent: "#f59e0b",
      apply: () => {
        player.speed += 40;
      },
    },
    {
      title: "Max Health",
      desc: "+25 Max HP & Heal",
      accent: "#22c55e",
      apply: () => {
        player.maxHp += 25;
        player.hp = Math.min(player.maxHp, player.hp + 25);
        player.displayHp = player.hp;
      },
    },
  ];

  function getUpgradeCardRects() {
    const cardW = 210;
    const cardH = 140;
    const gap = 24;
    const totalW = cardW * 3 + gap * 2;
    const startX = (width - totalW) / 2;
    const startY = height / 2 - cardH / 2 + 20;

    return UPGRADE_OPTIONS.map((_, i) => ({
      x: startX + i * (cardW + gap),
      y: startY,
      w: cardW,
      h: cardH,
    }));
  }

  function getArenaBounds() {
    const shift =
      gameState.level >= 2 ? Math.sin(gameState.elapsed * 0.85) * 14 : 0;
    const pad = ARENA_PADDING + Math.max(0, shift);
    return {
      left: pad,
      right: width - pad,
      top: pad,
      bottom: height - pad,
    };
  }

  function resolveCircleRect(circle, rect) {
    const halfW = rect.w / 2;
    const halfH = rect.h / 2;
    const closestX = Math.max(rect.x - halfW, Math.min(circle.x, rect.x + halfW));
    const closestY = Math.max(rect.y - halfH, Math.min(circle.y, rect.y + halfH));
    const dx = circle.x - closestX;
    const dy = circle.y - closestY;
    const dist = Math.hypot(dx, dy);

    if (dist < circle.radius) {
      if (dist > 0.0001) {
        const overlap = circle.radius - dist;
        circle.x += (dx / dist) * overlap;
        circle.y += (dy / dist) * overlap;
      } else if (e.type === "boss") {
        // Boss: steady advance + alternating Radial Nova & 3-shot Spread
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = 2.1;
          e.attackAnim = 1;
          if (e.attackPattern % 2 === 0) {
            // Pattern 1: 8-way Radial Nova
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI * 2) / 8 + gameState.elapsed;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 210,
                vy: Math.sin(a) * 210,
                radius: 6.5,
                damage: 15,
              });
            }
          } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
            // Pattern 2: 3-shot Targeted Spread
            const baseAngle = Math.atan2(dy, dx);
            for (const offset of [-0.25, 0, 0.25]) {
              const a = baseAngle + offset;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 270,
                vy: Math.sin(a) * 270,
                radius: 6.5,
                damage: 18,
              });
            }
          }
          e.attackPattern += 1;
        }
      } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Center is inside rect; push out along shortest axis
        const leftPen = circle.x - (rect.x - halfW);
        const rightPen = rect.x + halfW - circle.x;
        const topPen = circle.y - (rect.y - halfH);
        const bottomPen = rect.y + halfH - circle.y;
        const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
        if (minPen === leftPen) circle.x = rect.x - halfW - circle.radius;
        else if (minPen === rightPen) circle.x = rect.x + halfW + circle.radius;
        else if (minPen === topPen) circle.y = rect.y - halfH - circle.radius;
        else circle.y = rect.y + halfH + circle.radius;
      }
    }
  }

  function initLevel2Obstacles() {
    obstacles = [
      { x: width * 0.28, y: height * 0.3, w: 72, h: 24, vx: 95, vy: 45 },
      { x: width * 0.72, y: height * 0.3, w: 24, h: 72, vx: -60, vy: 95 },
      { x: width * 0.28, y: height * 0.7, w: 24, h: 72, vx: 75, vy: -85 },
      { x: width * 0.72, y: height * 0.7, w: 72, h: 24, vx: -95, vy: -55 },
    ];
  }

  function getMenuSettingsButtonRect() {
    return { x: width / 2 - 110, y: height / 2 + 86, w: 220, h: 42 };
  }

  function getSettingsButtonRects() {
    const w = 280;
    const h = 44;
    const gap = 14;
    const startY = height / 2 - 70;
    return [
      { x: width / 2 - w / 2, y: startY, w, h },
      { x: width / 2 - w / 2, y: startY + (h + gap), w, h },
      { x: width / 2 - w / 2, y: startY + (h + gap) * 2, w, h },
      { x: width / 2 - w / 2, y: startY + (h + gap) * 3 + 8, w, h },
    ];
  }

  function getPauseButtonRects() {
    const w = 220;
    const h = 44;
    const gap = 12;
    const startY = height / 2 - 48;
    return [
      { label: "RESUME", x: width / 2 - w / 2, y: startY, w, h },
      { label: "SETTINGS", x: width / 2 - w / 2, y: startY + (h + gap), w, h },
      { label: "RESTART", x: width / 2 - w / 2, y: startY + (h + gap) * 2, w, h },
      { label: "MAIN MENU", x: width / 2 - w / 2, y: startY + (h + gap) * 3, w, h },
    ];
  }

  function getSoundButtonRect() {
    return {
      x: width - 138,
      y: 78,
      w: 90,
      h: 24,
    };
  }

  function getRestartButtonRect() {
    return {
      x: width / 2 - 110,
      y: height / 2 + 42,
      w: 220,
      h: 46,
    };
  }

  function applyUpgrade(index) {
    if (gameState.screen !== "UPGRADE" || !UPGRADE_OPTIONS[index]) return;
    mouse.down = false;
    UPGRADE_OPTIONS[index].apply();
    AudioEngine.playUpgrade();
    gameState.wave += 1;
    const baseCount = gameState.level === 1 ? 5 : 8;
    const perWave = gameState.level === 1 ? 3 : 4;
    gameState.enemiesToSpawn = baseCount + (gameState.wave - 1) * perWave;
    gameState.spawnTimer = 0.4;
    gameState.screen = "PLAYING";
  }

  function findNearestEnemy(maxRange) {
    let nearest = null;
    let bestDist = maxRange;

    for (const e of enemies) {
      const dist = Math.hypot(e.x - player.x, e.y - player.y);
      if (dist <= bestDist) {
        bestDist = dist;
        nearest = e;
      }
    }

    return nearest;
  }

  function shootAt(targetX, targetY) {
    const dx = targetX - player.x;
    const dy = targetY - player.y;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = 600;

    const muzzleX = player.x + (dx / dist) * (player.radius + 8);
    const muzzleY = player.y + (dy / dist) * (player.radius + 8);
    bullets.push({
      x: muzzleX,
      y: muzzleY,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      radius: 4.5,
      damage: player.damage + (player.boostTimer > 0 ? 1 : 0),
    });
    spawnParticles(muzzleX, muzzleY, "#38bdf8", 3);
    player.recoil = 1;
    AudioEngine.playShoot();
  }

  function update(dt) {
    if (gameState.screen === "WAVE_COMPLETE") {
      gameState.transitionTimer -= dt;
      if (gameState.transitionTimer <= 0) {
        if (gameState.wave >= 3) {
          gameState.screen = gameState.level === 1 ? "LEVEL_COMPLETE" : "VICTORY";
        } else if (e.type === "boss") {
        // Boss: steady advance + alternating Radial Nova & 3-shot Spread
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = 2.1;
          e.attackAnim = 1;
          if (e.attackPattern % 2 === 0) {
            // Pattern 1: 8-way Radial Nova
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI * 2) / 8 + gameState.elapsed;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 210,
                vy: Math.sin(a) * 210,
                radius: 6.5,
                damage: 15,
              });
            }
          } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
            // Pattern 2: 3-shot Targeted Spread
            const baseAngle = Math.atan2(dy, dx);
            for (const offset of [-0.25, 0, 0.25]) {
              const a = baseAngle + offset;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 270,
                vy: Math.sin(a) * 270,
                radius: 6.5,
                damage: 18,
              });
            }
          }
          e.attackPattern += 1;
        }
      } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
          gameState.screen = "UPGRADE";
        }
      }
      return;
    }

    if (gameState.screen !== "PLAYING") return;

    gameState.elapsed += dt;
    if (gameState.level >= 2) {
      gameState.levelTimer = Math.max(0, gameState.levelTimer - dt);
      if (gameState.levelTimer <= 0) {
        gameState.screen = "GAME_OVER";
        return;
      }
    }

    // Player movement
    let moveX = 0;
    let moveY = 0;
    if (keys.has("w") || keys.has("arrowup")) moveY -= 1;
    if (keys.has("s") || keys.has("arrowdown")) moveY += 1;
    if (keys.has("a") || keys.has("arrowleft")) moveX -= 1;
    if (keys.has("d") || keys.has("arrowright")) moveX += 1;

    if (touchState.active) {
      moveX = touchState.dx / 50;
      moveY = touchState.dy / 50;
    }

    let targetVx = 0;
    let targetVy = 0;
    if (moveX !== 0 || moveY !== 0) {
      const len = Math.hypot(moveX, moveY);
      targetVx = (moveX / len) * player.speed;
      targetVy = (moveY / len) * player.speed;
    }

    // Frame-rate independent smooth acceleration & deceleration
    const blend = 1 - Math.exp(-player.accel * dt);
    player.vx += (targetVx - player.vx) * blend;
    player.vy += (targetVy - player.vy) * blend;

    if (Math.abs(player.vx) < 0.5) player.vx = 0;
    if (Math.abs(player.vy) < 0.5) player.vy = 0;

    player.x += player.vx * dt;
    player.y += player.vy * dt;

    // Subtle movement thruster trail particles
    if ((player.vx !== 0 || player.vy !== 0) && Math.random() < 0.35) {
      particles.push({
        x: player.x - Math.cos(player.angle) * player.radius,
        y: player.y - Math.sin(player.angle) * player.radius,
        vx: -player.vx * 0.15 + (Math.random() - 0.5) * 20,
        vy: -player.vy * 0.15 + (Math.random() - 0.5) * 20,
        life: 0.2,
        maxLife: 0.2,
        radius: 2,
        color: "#38bdf8",
      });
    }

    // Clamp player inside shifting arena bounds and slide cleanly along walls
    const bounds = getArenaBounds();
    const minX = bounds.left + player.radius + 6;
    const maxX = bounds.right - player.radius - 6;
    const minY = bounds.top + player.radius + 6;
    const maxY = bounds.bottom - player.radius - 6;

    if (player.x < minX) {
      player.x = minX;
      player.vx = 0;
    } else if (player.x > maxX) {
      player.x = maxX;
      player.vx = 0;
    }

    if (player.y < minY) {
      player.y = minY;
      player.vy = 0;
    } else if (player.y > maxY) {
      player.y = maxY;
      player.vy = 0;
    }

    const nearestEnemy = findNearestEnemy(player.attackRange);
    if (mouse.down) {
      player.angle = Math.atan2(mouse.y - player.y, mouse.x - player.x);
    } else if (nearestEnemy) {
      player.angle = Math.atan2(nearestEnemy.y - player.y, nearestEnemy.x - player.x);
    } else {
      player.angle = Math.atan2(mouse.y - player.y, mouse.x - player.x);
    }

    if (player.invulnTimer > 0) {
      player.invulnTimer -= dt;
    }
    if (player.shieldTimer > 0) {
      player.shieldTimer = Math.max(0, player.shieldTimer - dt);
    }
    if (player.boostTimer > 0) {
      player.boostTimer = Math.max(0, player.boostTimer - dt);
    }
    if (player.recoil > 0) {
      player.recoil = Math.max(0, player.recoil - dt * 8);
    }

    // Smoothly catch up trailing HP bar
    player.displayHp += (player.hp - player.displayHp) * Math.min(1, 8 * dt);

    if (gameState.damageFlash > 0) {
      gameState.damageFlash = Math.max(0, gameState.damageFlash - dt * 2.8);
    }
    if (gameState.shakeTimer > 0) {
      gameState.shakeTimer = Math.max(0, gameState.shakeTimer - dt);
    }

    // Shooting (manual mouse fire or automatic attack on nearby enemies)
    const activeFireRate = player.boostTimer > 0 ? player.fireRate * 0.55 : player.fireRate;
    player.fireCooldown -= dt;
    if (player.fireCooldown <= 0) {
      if (mouse.down) {
        shootAt(mouse.x, mouse.y);
        player.fireCooldown = activeFireRate;
      } else if (nearestEnemy) {
        shootAt(nearestEnemy.x, nearestEnemy.y);
        player.fireCooldown = activeFireRate;
      }
    }

    // Power-up spawning & collection
    gameState.powerUpTimer -= dt;
    if (gameState.powerUpTimer <= 0 && powerUps.length < 2) {
      spawnPowerUp();
      gameState.powerUpTimer = 12;
    }
    for (let i = powerUps.length - 1; i >= 0; i--) {
      const pu = powerUps[i];
      if (Math.hypot(player.x - pu.x, player.y - pu.y) < player.radius + pu.radius) {
        if (pu.type === "heal") {
          player.hp = Math.min(player.maxHp, player.hp + 30);
          player.displayHp = player.hp;
        } else if (pu.type === "shield") {
          player.shieldTimer = 6;
        } else if (pu.type === "boost") {
          player.boostTimer = 6;
        }
        AudioEngine.playUpgrade();
        spawnParticles(pu.x, pu.y, pu.color, 12);
        floatingTexts.push({
          x: pu.x,
          y: pu.y - 12,
          text: pu.label,
          color: pu.color,
          life: 0.85,
          maxLife: 0.85,
        });
        powerUps.splice(i, 1);
      }
    }

    // Wave-based enemy spawning
    if (gameState.enemiesToSpawn > 0) {
      const spawnInterval = Math.max(0.28, 1.15 - gameState.wave * 0.08);
      gameState.spawnTimer -= dt;
      if (gameState.spawnTimer <= 0) {
        if (gameState.wave % 3 === 0 && gameState.enemiesToSpawn === 1) {
          spawnBoss();
        } else if (e.type === "boss") {
        // Boss: steady advance + alternating Radial Nova & 3-shot Spread
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = 2.1;
          e.attackAnim = 1;
          if (e.attackPattern % 2 === 0) {
            // Pattern 1: 8-way Radial Nova
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI * 2) / 8 + gameState.elapsed;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 210,
                vy: Math.sin(a) * 210,
                radius: 6.5,
                damage: 15,
              });
            }
          } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
            // Pattern 2: 3-shot Targeted Spread
            const baseAngle = Math.atan2(dy, dx);
            for (const offset of [-0.25, 0, 0.25]) {
              const a = baseAngle + offset;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 270,
                vy: Math.sin(a) * 270,
                radius: 6.5,
                damage: 18,
              });
            }
          }
          e.attackPattern += 1;
        }
      } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
          spawnEnemy();
        }
        gameState.enemiesToSpawn -= 1;
        gameState.spawnTimer = spawnInterval;
      }
    } else if (enemies.length === 0) {
      gameState.screen = "WAVE_COMPLETE";
      gameState.transitionTimer = 1.2;
      mouse.down = false;
    }

    // Update moving obstacles (Level 2)
    for (const obs of obstacles) {
      obs.x += obs.vx * dt;
      obs.y += obs.vy * dt;

      if (obs.x - obs.w / 2 < bounds.left + 8) {
        obs.x = bounds.left + 8 + obs.w / 2;
        obs.vx = Math.abs(obs.vx);
      } else if (obs.x + obs.w / 2 > bounds.right - 8) {
        obs.x = bounds.right - 8 - obs.w / 2;
        obs.vx = -Math.abs(obs.vx);
      }

      if (obs.y - obs.h / 2 < bounds.top + 8) {
        obs.y = bounds.top + 8 + obs.h / 2;
        obs.vy = Math.abs(obs.vy);
      } else if (obs.y + obs.h / 2 > bounds.bottom - 8) {
        obs.y = bounds.bottom - 8 - obs.h / 2;
        obs.vy = -Math.abs(obs.vy);
      }

      // Player-obstacle collision
      resolveCircleRect(player, obs);
    }

    // Re-clamp player inside arena bounds after obstacle resolution
    player.x = Math.max(minX, Math.min(maxX, player.x));
    player.y = Math.max(minY, Math.min(maxY, player.y));

    // Update bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      let hitObstacle = false;
      for (const obs of obstacles) {
        if (
          b.x + b.radius > obs.x - obs.w / 2 &&
          b.x - b.radius < obs.x + obs.w / 2 &&
          b.y + b.radius > obs.y - obs.h / 2 &&
          b.y - b.radius < obs.y + obs.h / 2
        ) {
          spawnParticles(b.x, b.y, "#38bdf8", 4);
          bullets.splice(i, 1);
          hitObstacle = true;
          break;
        }
      }
      if (hitObstacle) continue;

      if (
        b.x < bounds.left ||
        b.x > bounds.right ||
        b.y < bounds.top ||
        b.y > bounds.bottom
      ) {
        bullets.splice(i, 1);
      }
    }

    // Update enemies & collisions
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;

      e.angle = Math.atan2(dy, dx);

      // Unique movement & attack behaviours per enemy type
      if (e.type === "scout") {
        // Scout: weaves and dashes faster when within 180px
        const dashMult = dist < 180 ? 1.45 : 1.0;
        const weave = Math.sin(gameState.elapsed * 7 + e.animPhase) * 0.35;
        e.x += (nx - ny * weave) * e.speed * dashMult * dt;
        e.y += (ny + nx * weave) * e.speed * dashMult * dt;
      } else if (e.type === "brute") {
        // Brute: heavy advance + fires plasma orb every 2.4s when in range
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0 && dist < 360) {
          e.fireCooldown = 2.4;
          e.attackAnim = 1;
          enemyBullets.push({
            x: e.x + nx * (e.radius + 4),
            y: e.y + ny * (e.radius + 4),
            vx: nx * 240,
            vy: ny * 240,
            radius: 6,
            damage: 15,
          });
        }
      } else if (e.type === "boss") {
        // Boss: steady advance + alternating Radial Nova & 3-shot Spread
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = 2.1;
          e.attackAnim = 1;
          if (e.attackPattern % 2 === 0) {
            // Pattern 1: 8-way Radial Nova
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI * 2) / 8 + gameState.elapsed;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 210,
                vy: Math.sin(a) * 210,
                radius: 6.5,
                damage: 15,
              });
            }
          } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
            // Pattern 2: 3-shot Targeted Spread
            const baseAngle = Math.atan2(dy, dx);
            for (const offset of [-0.25, 0, 0.25]) {
              const a = baseAngle + offset;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 270,
                vy: Math.sin(a) * 270,
                radius: 6.5,
                damage: 18,
              });
            }
          }
          e.attackPattern += 1;
        }
      } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Soldier: steady direct pursuit
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
      }

      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
      if (e.attackAnim > 0) e.attackAnim = Math.max(0, e.attackAnim - dt * 5);

      // Enemy-obstacle collision
      for (const obs of obstacles) {
        resolveCircleRect(e, obs);
      }

      // Bullet-enemy collision
      let destroyed = false;
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (Math.hypot(b.x - e.x, b.y - e.y) < b.radius + e.radius) {
          bullets.splice(j, 1);
          e.hp -= b.damage;
          e.hitFlash = 1;
          spawnParticles(b.x, b.y, e.color, 5);
          if (e.hp <= 0) {
            AudioEngine.playDefeat();
            spawnParticles(e.x, e.y, e.color, 16);
            shockwaves.push({
              x: e.x,
              y: e.y,
              radius: e.radius,
              maxRadius: e.radius * 2.6,
              color: e.color,
              life: 0.28,
              maxLife: 0.28,
            });
            floatingTexts.push({
              x: e.x,
              y: e.y - e.radius,
              text: `+${e.score}`,
              color: "#fbbf24",
              life: 0.65,
              maxLife: 0.65,
            });
            enemies.splice(i, 1);
            gameState.score += e.score;
            gameState.kills += 1;
            destroyed = true;
            break;
          }
        }
      }
      if (destroyed) continue;

      // Enemy-player collision
      if (dist < player.radius + e.radius && player.invulnTimer <= 0 && player.shieldTimer <= 0) {
        const damage = e.damage;
        e.attackAnim = 1;
        player.hp = Math.max(0, player.hp - damage);
        player.invulnTimer = 0.55;
        gameState.damageFlash = 0.85;
        gameState.shakeTimer = 0.2;
        AudioEngine.playDamage();
        spawnParticles(player.x, player.y, "#ef4444", 14);
        floatingTexts.push({
          x: player.x,
          y: player.y - player.radius - 8,
          text: `-${damage}`,
          life: 0.75,
          maxLife: 0.75,
        });
        if (player.hp <= 0) {
          gameState.screen = "GAME_OVER";
        }
      }
    }

    // Update enemy projectiles (Brute plasma orbs)
    for (let i = enemyBullets.length - 1; i >= 0; i--) {
      const eb = enemyBullets[i];
      eb.x += eb.vx * dt;
      eb.y += eb.vy * dt;

      let removed = false;
      for (const obs of obstacles) {
        if (
          eb.x + eb.radius > obs.x - obs.w / 2 &&
          eb.x - eb.radius < obs.x + obs.w / 2 &&
          eb.y + eb.radius > obs.y - obs.h / 2 &&
          eb.y - eb.radius < obs.y + obs.h / 2
        ) {
          spawnParticles(eb.x, eb.y, "#c084fc", 5);
          enemyBullets.splice(i, 1);
          removed = true;
          break;
        }
      }
      if (removed) continue;

      if (eb.x < bounds.left || eb.x > bounds.right || eb.y < bounds.top || eb.y > bounds.bottom) {
        enemyBullets.splice(i, 1);
        continue;
      }

      if (
        Math.hypot(eb.x - player.x, eb.y - player.y) < eb.radius + player.radius &&
        player.invulnTimer <= 0 &&
        player.shieldTimer <= 0
      ) {
        player.hp = Math.max(0, player.hp - eb.damage);
        player.invulnTimer = 0.55;
        gameState.damageFlash = 0.85;
        gameState.shakeTimer = 0.2;
        AudioEngine.playDamage();
        spawnParticles(player.x, player.y, "#c084fc", 10);
        floatingTexts.push({
          x: player.x,
          y: player.y - player.radius - 8,
          text: `-${eb.damage}`,
          life: 0.75,
          maxLife: 0.75,
        });
        enemyBullets.splice(i, 1);
        if (player.hp <= 0) {
          gameState.screen = "GAME_OVER";
        }
      }
    }

    // Update shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        shockwaves.splice(i, 1);
      }
    }

    // Update floating damage/score texts
    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 36 * dt;
      ft.life -= dt;
      if (ft.life <= 0) {
        floatingTexts.splice(i, 1);
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
      }
    }
  }

  function drawArenaBackground(now) {
    const cx = width / 2;
    const cy = height / 2;

    // Deep radial arcade backdrop
    const bgGrad = ctx.createRadialGradient(cx, cy, 80, cx, cy, Math.max(width, height) * 0.75);
    bgGrad.addColorStop(0, "#111827");
    bgGrad.addColorStop(0.6, "#0b0f19");
    bgGrad.addColorStop(1, "#06080e");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle metallic floor tiles & tactical grid inside arena
    const gridSize = 48;
    const bounds = getArenaBounds();
    if (settings.graphics === "HIGH") {
      ctx.fillStyle = "rgba(255, 255, 255, 0.015)";
      for (let x = bounds.left, col = 0; x < bounds.right; x += gridSize, col++) {
        for (let y = bounds.top, row = 0; y < bounds.bottom; y += gridSize, row++) {
          if ((col + row) % 2 === 0) {
            ctx.fillRect(
              x,
              y,
              Math.min(gridSize, bounds.right - x),
              Math.min(gridSize, bounds.bottom - y)
            );
          }
        }
      }
    }

    ctx.strokeStyle =
      gameState.level >= 2 ? "rgba(245, 158, 11, 0.06)" : "rgba(56, 189, 248, 0.055)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = bounds.left; x < bounds.right; x += gridSize) {
      ctx.moveTo(x, bounds.top);
      ctx.lineTo(x, bounds.bottom);
    }
    for (let y = bounds.top; y < bounds.bottom; y += gridSize) {
      ctx.moveTo(bounds.left, y);
      ctx.lineTo(bounds.right, y);
    }
    ctx.stroke();

    // Decorative center-arena tactical sector ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle =
      gameState.level >= 2 ? "rgba(245, 158, 11, 0.09)" : "rgba(56, 189, 248, 0.09)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 140, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.moveTo(Math.cos(a) * 125, Math.sin(a) * 125);
      ctx.lineTo(Math.cos(a) * 155, Math.sin(a) * 155);
    }
    ctx.stroke();
    ctx.restore();

    // Double-layered neon arena border (shifts in Level 2)
    ctx.strokeStyle =
      gameState.level >= 2 ? "rgba(245, 158, 11, 0.16)" : "rgba(56, 189, 248, 0.16)";
    ctx.lineWidth = 6;
    ctx.strokeRect(
      bounds.left - 3,
      bounds.top - 3,
      bounds.right - bounds.left + 6,
      bounds.bottom - bounds.top + 6
    );
    ctx.strokeStyle =
      gameState.level >= 2 ? "rgba(245, 158, 11, 0.55)" : "rgba(56, 189, 248, 0.45)";
    ctx.lineWidth = 2;
    ctx.strokeRect(
      bounds.left,
      bounds.top,
      bounds.right - bounds.left,
      bounds.bottom - bounds.top
    );

    // Corner brackets
    const bLen = 18;
    const p = ARENA_PADDING;
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(p, p + bLen);
    ctx.lineTo(p, p);
    ctx.lineTo(p + bLen, p);
    // Top-right
    ctx.moveTo(width - p - bLen, p);
    ctx.lineTo(width - p, p);
    ctx.lineTo(width - p, p + bLen);
    // Bottom-right
    ctx.moveTo(width - p, height - p - bLen);
    ctx.lineTo(width - p, height - p);
    ctx.lineTo(width - p - bLen, height - p);
    // Bottom-left
    ctx.moveTo(p + bLen, height - p);
    ctx.lineTo(p, height - p);
    ctx.lineTo(p, height - p - bLen);
    ctx.stroke();

    // Player spawn position (center pad)
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.004);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = `rgba(56, 189, 248, ${0.18 + pulse * 0.14})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 42, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "rgba(56, 189, 248, 0.45)";
    ctx.font = "600 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SPAWN", 0, 56);
    ctx.restore();

    // Enemy spawn areas (perimeter portals)
    const zones = getSpawnZones();
    for (const z of zones) {
      ctx.save();
      ctx.translate(z.x, z.y);
      ctx.rotate(z.angle);

      ctx.fillStyle = `rgba(239, 68, 68, ${0.12 + pulse * 0.1})`;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(239, 68, 68, ${0.45 + pulse * 0.25})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 22, -Math.PI * 0.65, Math.PI * 0.65);
      ctx.stroke();

      // Inward warning chevron
      ctx.strokeStyle = "#f87171";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-4, -7);
      ctx.lineTo(5, 0);
      ctx.lineTo(-4, 7);
      ctx.stroke();
      ctx.restore();
    }
  }

  function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function drawHUD() {
    const hudTop = 44;

    // Top-left: Health bar & Wave badge
    const barW = 200;
    const barH = 14;
    const barX = 48;
    const barY = hudTop;

    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(barX - 8, barY - 22, barW + 16, 48);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.3)";
    ctx.lineWidth = 1;
    ctx.strokeRect(barX - 8, barY - 22, barW + 16, 48);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 11px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`HP  ${player.hp} / ${player.maxHp}`, barX, barY - 6);

    ctx.fillStyle = "#38bdf8";
    ctx.textAlign = "right";
    ctx.fillText(`WAVE ${gameState.wave}`, barX + barW, barY - 6);

    ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
    ctx.fillRect(barX, barY, barW, barH);
    // Trailing damage-ghost bar
    ctx.fillStyle = "rgba(239, 68, 68, 0.55)";
    ctx.fillRect(barX, barY, barW * (player.displayHp / player.maxHp), barH);
    // Main HP fill
    const hpRatio = player.hp / player.maxHp;
    ctx.fillStyle = hpRatio > 0.6 ? "#22c55e" : hpRatio > 0.3 ? "#f59e0b" : "#ef4444";
    ctx.fillRect(barX, barY, barW * hpRatio, barH);

    // Active power-up duration badges (below top-left HP panel)
    let puY = hudTop + 34;
    if (player.shieldTimer > 0) {
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(barX - 8, puY, 130, 22);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1;
      ctx.strokeRect(barX - 8, puY, 130, 22);
      ctx.fillStyle = "#38bdf8";
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`SHIELD  ${player.shieldTimer.toFixed(1)}s`, barX, puY + 15);
      puY += 28;
    }
    if (player.boostTimer > 0) {
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(barX - 8, puY, 130, 22);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1;
      ctx.strokeRect(barX - 8, puY, 130, 22);
      ctx.fillStyle = "#f59e0b";
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`BOOST   ${player.boostTimer.toFixed(1)}s`, barX, puY + 15);
    }

    // Top-center: Arcade Title & Survival Timer
    const cx = width / 2;
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(cx - 125, hudTop - 22, 250, 48);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
    ctx.strokeRect(cx - 125, hudTop - 22, 250, 48);

    ctx.fillStyle = gameState.level >= 2 ? "#f59e0b" : "#38bdf8";
    ctx.textAlign = "center";
    ctx.font = "800 14px system-ui, sans-serif";
    ctx.fillText(`ARENA SURVIVOR  •  LVL ${gameState.level}`, cx, barY - 4);

    const timerVal = gameState.level >= 2 ? gameState.levelTimer : gameState.elapsed;
    ctx.fillStyle = gameState.level >= 2 && gameState.levelTimer <= 20 ? "#ef4444" : "#f8fafc";
    ctx.font = "700 16px system-ui, sans-serif";
    ctx.fillText(formatTime(timerVal), cx, barY + 15);

    // Top-right: Score & Kills
    const rightX = width - 48;
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(rightX - 168, hudTop - 22, 176, 48);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.3)";
    ctx.strokeRect(rightX - 168, hudTop - 22, 176, 48);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 11px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("SCORE", rightX - 156, barY - 6);
    ctx.textAlign = "right";
    ctx.fillText("KILLS", rightX, barY - 6);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 17px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`${gameState.score}`, rightX - 156, barY + 14);
    ctx.fillStyle = "#f59e0b";
    ctx.textAlign = "right";
    ctx.fillText(`${gameState.kills}`, rightX, barY + 14);

    // Sound On/Off toggle button
    const sBtn = getSoundButtonRect();
    const sHover =
      mouse.x >= sBtn.x && mouse.x <= sBtn.x + sBtn.w && mouse.y >= sBtn.y && mouse.y <= sBtn.y + sBtn.h;
    ctx.fillStyle = sHover ? "rgba(30, 41, 59, 0.95)" : "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(sBtn.x, sBtn.y, sBtn.w, sBtn.h);
    ctx.strokeStyle = AudioEngine.isEnabled() ? "rgba(56, 189, 248, 0.45)" : "rgba(239, 68, 68, 0.45)";
    ctx.lineWidth = 1;
    ctx.strokeRect(sBtn.x, sBtn.y, sBtn.w, sBtn.h);
    ctx.fillStyle = AudioEngine.isEnabled() ? "#38bdf8" : "#f87171";
    ctx.font = "700 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(AudioEngine.isEnabled() ? "SOUND: ON" : "SOUND: OFF", sBtn.x + sBtn.w / 2, sBtn.y + 16);

    // Boss large health bar (shown when Boss is active)
    const activeBoss = enemies.find((e) => e.type === "boss");
    if (activeBoss) {
      const bBarW = Math.min(360, width - 120);
      const bBarH = 14;
      const bBarX = cx - bBarW / 2;
      const bBarY = height - 56;

      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fillRect(bBarX - 10, bBarY - 22, bBarW + 20, 44);
      ctx.strokeStyle = "rgba(236, 72, 153, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bBarX - 10, bBarY - 22, bBarW + 20, 44);

      ctx.fillStyle = "#f472b6";
      ctx.font = "800 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`BOSS  •  ARENA OVERLORD (${activeBoss.hp} / ${activeBoss.maxHp})`, cx, bBarY - 6);

      ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
      ctx.fillRect(bBarX, bBarY, bBarW, bBarH);
      ctx.fillStyle = "#ec4899";
      ctx.fillRect(bBarX, bBarY, bBarW * (activeBoss.hp / activeBoss.maxHp), bBarH);
    }

    // Bottom-left active player stats
    ctx.fillStyle = "rgba(148, 163, 184, 0.75)";
    ctx.font = "600 12px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`DMG ${player.damage}   •   SPD ${player.speed}   •   MAX HP ${player.maxHp}`, 48, height - 10);

    // Bottom-center controls / Level 1 onboarding hint
    ctx.fillStyle = "rgba(148, 163, 184, 0.7)";
    ctx.font = "500 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    let hintText = "WASD / Arrows: Move   •   Auto-Fires at Nearby Enemies (or Hold Click)";
    if (gameState.wave === 1 && gameState.elapsed < 8) {
      hintText = "Move with WASD or Arrow Keys — your unit auto-fires at nearby enemies!";
    } else if (gameState.wave === 1) {
      hintText = "Defeat all enemies in the wave to unlock your first upgrade!";
    }
    ctx.fillText(hintText, cx, height - 10);
    ctx.textAlign = "left";
  }

  function draw(now) {
    ctx.save();
    if (gameState.shakeTimer > 0) {
      const mag = 6 * (gameState.shakeTimer / 0.2);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    drawArenaBackground(now);

    // Power-ups inside the arena
    for (const pu of powerUps) {
      const pulse = 1 + Math.sin(now * 0.006) * 0.1;
      ctx.save();
      ctx.translate(pu.x, pu.y);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.beginPath();
      ctx.arc(0, 0, pu.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pu.color;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = pu.color;
      ctx.font = "800 14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pu.symbol, 0, 1);
      ctx.restore();
    }
    ctx.textBaseline = "alphabetic";

    // Moving obstacles (Level 2)
    for (const obs of obstacles) {
      ctx.fillStyle = "rgba(30, 41, 59, 0.92)";
      ctx.fillRect(obs.x - obs.w / 2, obs.y - obs.h / 2, obs.w, obs.h);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.strokeRect(obs.x - obs.w / 2, obs.y - obs.h / 2, obs.w, obs.h);
    }

    // Shockwaves (enemy defeat rings)
    for (const sw of shockwaves) {
      const progress = 1 - sw.life / sw.maxLife;
      const r = sw.radius + (sw.maxRadius - sw.radius) * progress;
      ctx.globalAlpha = Math.max(0, sw.life / sw.maxLife) * 0.8;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Enemy projectiles (Brute plasma orbs)
    for (const eb of enemyBullets) {
      ctx.fillStyle = "#c084fc";
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#f3e8ff";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Bullets
    ctx.fillStyle = "#38bdf8";
    for (const b of bullets) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Enemies (distinct 2D arcade characters with movement, attack & damage animations)
    for (const e of enemies) {
      const movePulse = 1 + Math.sin(now * (e.type === "scout" ? 0.018 : 0.01) + e.animPhase) * 0.06;
      const hitScale = 1 + e.hitFlash * 0.18 + e.attackAnim * 0.25;
      const totalScale = movePulse * hitScale;

      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle);
      ctx.scale(totalScale, totalScale);
      ctx.fillStyle = e.hitFlash > 0.35 ? "#ffffff" : e.color;
      ctx.strokeStyle = e.attackAnim > 0.2 ? "#fef08a" : "rgba(255, 255, 255, 0.45)";
      ctx.lineWidth = e.attackAnim > 0.2 ? 2.6 : 1.8;

      if (e.type === "scout") {
        // Fast triangular dart
        ctx.beginPath();
        ctx.moveTo(e.radius + 2, 0);
        ctx.lineTo(-e.radius, -e.radius * 0.85);
        ctx.lineTo(-e.radius * 0.5, 0);
        ctx.lineTo(-e.radius, e.radius * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (e.type === "brute") {
        // Heavy armored octagon/tank
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Inner core
        ctx.fillStyle = "#f3e8ff";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === "boss") {
        // Boss: steady advance + alternating Radial Nova & 3-shot Spread
        e.x += nx * e.speed * dt;
        e.y += ny * e.speed * dt;
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          e.fireCooldown = 2.1;
          e.attackAnim = 1;
          if (e.attackPattern % 2 === 0) {
            // Pattern 1: 8-way Radial Nova
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI * 2) / 8 + gameState.elapsed;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 210,
                vy: Math.sin(a) * 210,
                radius: 6.5,
                damage: 15,
              });
            }
          } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
            // Pattern 2: 3-shot Targeted Spread
            const baseAngle = Math.atan2(dy, dx);
            for (const offset of [-0.25, 0, 0.25]) {
              const a = baseAngle + offset;
              enemyBullets.push({
                x: e.x + Math.cos(a) * (e.radius + 4),
                y: e.y + Math.sin(a) * (e.radius + 4),
                vx: Math.cos(a) * 270,
                vy: Math.sin(a) * 270,
                radius: 6.5,
                damage: 18,
              });
            }
          }
          e.attackPattern += 1;
        }
      } else if (e.type === "boss") {
        // Boss: octagonal dreadnought with rotating outer ring
        const r = e.radius;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Rotating outer shield ring
        ctx.save();
        ctx.rotate(now * 0.002);
        ctx.strokeStyle = "#fbcfe8";
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Glowing boss core
        ctx.fillStyle = "#fdf2f8";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Soldier diamond hunter
        ctx.beginPath();
        ctx.moveTo(e.radius + 1, 0);
        ctx.lineTo(0, -e.radius * 0.9);
        ctx.lineTo(-e.radius, 0);
        ctx.lineTo(0, e.radius * 0.9);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // Mini health bar for damaged multi-HP enemies
      if (e.hp < e.maxHp) {
        const bw = e.radius * 2;
        const bh = 4;
        ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
        ctx.fillRect(e.x - bw / 2, e.y - e.radius - 10, bw, bh);
        ctx.fillStyle = e.color;
        ctx.fillRect(e.x - bw / 2, e.y - e.radius - 10, bw * (e.hp / e.maxHp), bh);
      }
    }

    // Player character (2D arcade unit with idle, walking & attack animations)
    const isMoving = Math.hypot(player.vx, player.vy) > 15;
    const idleScale = isMoving ? 1 : 1 + Math.sin(now * 0.005) * 0.035;
    const walkBob = isMoving ? Math.sin(now * 0.022) * 1.8 : 0;
    const recoilOffset = player.recoil * 6;

    ctx.save();
    ctx.translate(player.x, player.y + walkBob);

    // Subtle auto-attack range indicator
    ctx.strokeStyle = "rgba(56, 189, 248, 0.08)";
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, player.attackRange, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // High-visibility outer aura (or active Shield ring)
    if (player.shieldTimer > 0) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, player.radius + 8, 0, Math.PI * 2);
      ctx.stroke();
    }
    const aura = ctx.createRadialGradient(0, 0, player.radius * 0.4, 0, 0, player.radius * 2.1);
    aura.addColorStop(0, "rgba(56, 189, 248, 0.28)");
    aura.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, player.radius * 2.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(player.angle);
    ctx.scale(idleScale, idleScale);

    // Walking animation: twin thruster flames
    if (isMoving) {
      const flicker = 6 + Math.sin(now * 0.045) * 4;
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.moveTo(-player.radius + 2, -6);
      ctx.lineTo(-player.radius - 10 - flicker, 0);
      ctx.lineTo(-player.radius + 2, 6);
      ctx.closePath();
      ctx.fill();
    }

    // Attack animation: recoiling front cannon barrel + muzzle glow
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(6 - recoilOffset, -4, player.radius + 8, 8);
    if (player.recoil > 0.2) {
      ctx.fillStyle = `rgba(56, 189, 248, ${player.recoil * 0.85})`;
      ctx.beginPath();
      ctx.arc(player.radius + 15 - recoilOffset, 0, 5 * player.recoil, 0, Math.PI * 2);
      ctx.fill();
    }

    // Armored hull (chevron/fighter shape)
    ctx.fillStyle = player.invulnTimer > 0 ? "#bae6fd" : "#0ea5e9";
    ctx.strokeStyle = "#e0f2fe";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(player.radius + 2, 0);
    ctx.lineTo(-player.radius + 4, -player.radius + 2);
    ctx.lineTo(-player.radius + 9, 0);
    ctx.lineTo(-player.radius + 4, player.radius - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing cockpit core (pulses gently when idle)
    ctx.fillStyle = isMoving ? "#ffffff" : `rgba(255, 255, 255, ${0.75 + Math.sin(now * 0.006) * 0.25})`;
    ctx.beginPath();
    ctx.arc(2, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Floating damage & score numbers
    for (const ft of floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = ft.color || "#f87171";
      ctx.font = "800 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";

    ctx.restore();

    // Screen-edge red damage flash
    if (gameState.damageFlash > 0) {
      ctx.fillStyle = `rgba(239, 68, 68, ${gameState.damageFlash * 0.28})`;
      ctx.fillRect(0, 0, width, height);
    }

    drawHUD();

    // Virtual Joystick overlay on touch
    if (touchState.active && gameState.screen === "PLAYING") {
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
      ctx.fillStyle = "rgba(15, 23, 42, 0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(touchState.startX, touchState.startY, 50, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "rgba(56, 189, 248, 0.75)";
      ctx.beginPath();
      ctx.arc(
        touchState.startX + touchState.dx,
        touchState.startY + touchState.dy,
        20,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();
    }

    if (gameState.screen === "MENU") {
      ctx.fillStyle = "rgba(6, 8, 14, 0.86)";
      ctx.fillRect(0, 0, width, height);

      ctx.textAlign = "center";
      ctx.fillStyle = "#38bdf8";
      ctx.font = "900 52px system-ui, sans-serif";
      ctx.fillText("ARENA SURVIVOR", width / 2, height / 2 - 60);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 17px system-ui, sans-serif";
      ctx.fillText(
        "WASD / Arrows to Move  •  Auto-Fires at Nearby Enemies  •  Survive & Upgrade",
        width / 2,
        height / 2 - 15
      );

      ctx.fillStyle = "#0ea5e9";
      ctx.fillRect(width / 2 - 110, height / 2 + 25, 220, 48);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "800 18px system-ui, sans-serif";
      ctx.fillText("START GAME", width / 2, height / 2 + 55);

      const sBtn = getMenuSettingsButtonRect();
      ctx.fillStyle = "rgba(15, 23, 42, 0.95)";
      ctx.fillRect(sBtn.x, sBtn.y, sBtn.w, sBtn.h);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sBtn.x, sBtn.y, sBtn.w, sBtn.h);
      ctx.fillStyle = "#38bdf8";
      ctx.font = "700 16px system-ui, sans-serif";
      ctx.fillText("SETTINGS", width / 2, sBtn.y + 27);
      ctx.textAlign = "left";
    } else if (gameState.screen === "SETTINGS") {
      ctx.fillStyle = "rgba(6, 8, 14, 0.88)";
      ctx.fillRect(0, 0, width, height);

      ctx.textAlign = "center";
      ctx.fillStyle = "#38bdf8";
      ctx.font = "900 38px system-ui, sans-serif";
      ctx.fillText("SETTINGS", width / 2, height / 2 - 105);

      const labels = [
        `SOUND: ${settings.soundEnabled ? "ON" : "OFF"}`,
        `MUSIC VOLUME: ${Math.round(settings.musicVolume * 100)}%`,
        `GRAPHICS: ${settings.graphics}`,
        "BACK",
      ];
      const btns = getSettingsButtonRects();
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        const hovered =
          mouse.x >= b.x && mouse.x <= b.x + b.w && mouse.y >= b.y && mouse.y <= b.y + b.h;
        ctx.fillStyle = hovered ? "#0284c7" : "rgba(15, 23, 42, 0.95)";
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = hovered ? "#e0f2fe" : "rgba(56, 189, 248, 0.45)";
        ctx.lineWidth = hovered ? 2 : 1.5;
        ctx.strokeRect(b.x, b.y, b.w, b.h);

        ctx.fillStyle = "#f8fafc";
        ctx.font = "700 15px system-ui, sans-serif";
        ctx.fillText(labels[i], width / 2, b.y + 28);
      }
      ctx.textAlign = "left";
    } else if (gameState.screen === "PAUSED") {
      ctx.fillStyle = "rgba(6, 8, 14, 0.82)";
      ctx.fillRect(0, 0, width, height);

      ctx.textAlign = "center";
      ctx.fillStyle = "#38bdf8";
      ctx.font = "900 42px system-ui, sans-serif";
      ctx.fillText("PAUSED", width / 2, height / 2 - 70);

      const btns = getPauseButtonRects();
      for (const b of btns) {
        const hovered =
          mouse.x >= b.x && mouse.x <= b.x + b.w && mouse.y >= b.y && mouse.y <= b.y + b.h;
        ctx.fillStyle = hovered ? "#0284c7" : "rgba(15, 23, 42, 0.95)";
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.strokeStyle = hovered ? "#e0f2fe" : "rgba(56, 189, 248, 0.45)";
        ctx.lineWidth = hovered ? 2 : 1.5;
        ctx.strokeRect(b.x, b.y, b.w, b.h);

        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 16px system-ui, sans-serif";
        ctx.fillText(b.label, width / 2, b.y + 28);
      }
      ctx.textAlign = "left";
    } else if (gameState.screen === "WAVE_COMPLETE") {
      ctx.fillStyle = "rgba(6, 8, 14, 0.45)";
      ctx.fillRect(0, 0, width, height);
      ctx.textAlign = "center";
      ctx.fillStyle = "#38bdf8";
      ctx.font = "800 36px system-ui, sans-serif";
      ctx.fillText(`WAVE ${gameState.wave} CLEARED!`, width / 2, height / 2);
      ctx.textAlign = "left";
    } else if (gameState.screen === "UPGRADE") {
      ctx.fillStyle = "rgba(6, 8, 14, 0.82)";
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "#38bdf8";
      ctx.textAlign = "center";
      ctx.font = "800 32px system-ui, sans-serif";
      ctx.fillText(`WAVE ${gameState.wave} CLEARED!`, width / 2, height / 2 - 115);

      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 16px system-ui, sans-serif";
      ctx.fillText("Select ONE upgrade to continue (Click or press 1, 2, 3)", width / 2, height / 2 - 80);

      const cards = getUpgradeCardRects();
      for (let i = 0; i < UPGRADE_OPTIONS.length; i++) {
        const opt = UPGRADE_OPTIONS[i];
        const c = cards[i];
        const hovered =
          mouse.x >= c.x && mouse.x <= c.x + c.w && mouse.y >= c.y && mouse.y <= c.y + c.h;

        ctx.fillStyle = hovered ? "rgba(30, 41, 59, 0.98)" : "rgba(15, 23, 42, 0.95)";
        ctx.fillRect(c.x, c.y, c.w, c.h);

        ctx.strokeStyle = hovered ? opt.accent : "rgba(148, 163, 184, 0.35)";
        ctx.lineWidth = hovered ? 2.5 : 1.5;
        ctx.strokeRect(c.x, c.y, c.w, c.h);

        ctx.fillStyle = opt.accent;
        ctx.font = "800 13px system-ui, sans-serif";
        ctx.fillText(`[${i + 1}]`, c.x + c.w / 2, c.y + 30);

        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 18px system-ui, sans-serif";
        ctx.fillText(opt.title, c.x + c.w / 2, c.y + 68);

        ctx.fillStyle = "#94a3b8";
        ctx.font = "600 14px system-ui, sans-serif";
        ctx.fillText(opt.desc, c.x + c.w / 2, c.y + 100);
      }
      ctx.textAlign = "left";
    } else if (gameState.screen === "PAUSED") {
      const btns = getPauseButtonRects();
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
          if (i === 0) gameState.screen = "PLAYING";
          else if (i === 1) {
            gameState.settingsReturnTo = "PAUSED";
            gameState.screen = "SETTINGS";
          } else if (i === 2) startGame();
          else if (i === 3) resetGame("MENU");
          break;
        }
      }
    } else if (gameState.screen === "LEVEL_COMPLETE") {
      ctx.fillStyle = "rgba(6, 8, 14, 0.86)";
      ctx.fillRect(0, 0, width, height);

      ctx.textAlign = "center";
      ctx.fillStyle = "#22c55e";
      ctx.font = "800 42px system-ui, sans-serif";
      ctx.fillText("LEVEL 1 COMPLETE!", width / 2, height / 2 - 40);

      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 17px system-ui, sans-serif";
      ctx.fillText(
        "Next: Level 2 — Shifting Arena, Moving Obstacles & 90s Countdown",
        width / 2,
        height / 2 + 4
      );

      ctx.fillStyle = "#f59e0b";
      ctx.font = "800 18px system-ui, sans-serif";
      ctx.fillText("Click or press Enter to Start Level 2", width / 2, height / 2 + 52);
      ctx.textAlign = "left";
    } else if (gameState.screen === "VICTORY") {
      ctx.fillStyle = "rgba(6, 8, 14, 0.88)";
      ctx.fillRect(0, 0, width, height);

      ctx.textAlign = "center";
      ctx.fillStyle = "#fbbf24";
      ctx.font = "900 48px system-ui, sans-serif";
      ctx.fillText("VICTORY!", width / 2, height / 2 - 40);

      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 18px system-ui, sans-serif";
      ctx.fillText(
        `Arena Conquered!   Score: ${gameState.score}   •   Kills: ${gameState.kills}`,
        width / 2,
        height / 2 + 8
      );

      const btn = getRestartButtonRect();
      const hovered =
        mouse.x >= btn.x && mouse.x <= btn.x + btn.w && mouse.y >= btn.y && mouse.y <= btn.y + btn.h;
      ctx.fillStyle = hovered ? "#0284c7" : "#0ea5e9";
      ctx.fillRect(btn.x, btn.y, btn.w, btn.h);
      ctx.strokeStyle = "#e0f2fe";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);

      ctx.fillStyle = "#f8fafc";
      ctx.font = "800 17px system-ui, sans-serif";
      ctx.fillText("PLAY AGAIN", width / 2, btn.y + 29);
      ctx.textAlign = "left";
    } else if (gameState.screen === "GAME_OVER") {
      ctx.fillStyle = "rgba(6, 8, 14, 0.86)";
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "#ef4444";
      ctx.textAlign = "center";
      ctx.font = "800 44px system-ui, sans-serif";
      ctx.fillText("GAME OVER", width / 2, height / 2 - 26);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 18px system-ui, sans-serif";
      ctx.fillText(
        `Level ${gameState.level} • Wave ${gameState.wave} • Score: ${gameState.score} • Kills: ${gameState.kills}`,
        width / 2,
        height / 2 + 14
      );

      const btn = getRestartButtonRect();
      const hovered =
        mouse.x >= btn.x && mouse.x <= btn.x + btn.w && mouse.y >= btn.y && mouse.y <= btn.y + btn.h;
      ctx.fillStyle = hovered ? "#0284c7" : "#0ea5e9";
      ctx.fillRect(btn.x, btn.y, btn.w, btn.h);
      ctx.strokeStyle = "#e0f2fe";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);

      ctx.fillStyle = "#f8fafc";
      ctx.font = "800 17px system-ui, sans-serif";
      ctx.fillText("RESTART GAME", width / 2, btn.y + 29);
      ctx.textAlign = "left";
    }
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt);
    draw(now);
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
