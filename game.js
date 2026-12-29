(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  let width = 0;
  let height = 0;

  function resizeCanvas() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;
  }

  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();

  // Input state
  const keys = new Set();
  const mouse = { x: width / 2, y: height / 2, down: false };

  window.addEventListener("keydown", (e) => {
    keys.add(e.key.toLowerCase());
    if (gameState.over && (e.key === "r" || e.key === "R" || e.key === " ")) {
      resetGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.key.toLowerCase());
  });

  window.addEventListener("mousemove", (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  });

  window.addEventListener("mousedown", () => {
    mouse.down = true;
    if (gameState.over) {
      resetGame();
    }
  });

  window.addEventListener("mouseup", () => {
    mouse.down = false;
  });

  // Game state
  let player;
  let bullets;
  let enemies;
  let particles;
  let gameState;

  function resetGame() {
    player = {
      x: width / 2,
      y: height / 2,
      radius: 16,
      speed: 260,
      hp: 100,
      maxHp: 100,
      fireCooldown: 0,
      fireRate: 0.16,
      invulnTimer: 0,
    };
    bullets = [];
    enemies = [];
    particles = [];
    gameState = {
      score: 0,
      elapsed: 0,
      spawnTimer: 0,
      over: false,
    };
  }

  resetGame();

  function spawnEnemy() {
    const margin = 40;
    const side = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;

    if (side === 0) {
      x = Math.random() * width;
      y = -margin;
    } else if (side === 1) {
      x = width + margin;
      y = Math.random() * height;
    } else if (side === 2) {
      x = Math.random() * width;
      y = height + margin;
    } else {
      x = -margin;
      y = Math.random() * height;
    }

    const difficulty = 1 + gameState.elapsed * 0.025;
    const isFast = Math.random() < 0.25;

    enemies.push({
      x,
      y,
      radius: isFast ? 11 : 15,
      speed: (isFast ? 155 : 95) * Math.min(difficulty, 2.2),
      hp: isFast ? 1 : 2,
      color: isFast ? "#f59e0b" : "#ef4444",
    });
  }

  function spawnParticles(x, y, color, count = 8) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 140;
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

  function shoot() {
    const dx = mouse.x - player.x;
    const dy = mouse.y - player.y;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = 560;

    bullets.push({
      x: player.x + (dx / dist) * (player.radius + 4),
      y: player.y + (dy / dist) * (player.radius + 4),
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      radius: 4.5,
    });
  }

  function update(dt) {
    if (gameState.over) return;

    gameState.elapsed += dt;

    // Player movement
    let moveX = 0;
    let moveY = 0;
    if (keys.has("w") || keys.has("arrowup")) moveY -= 1;
    if (keys.has("s") || keys.has("arrowdown")) moveY += 1;
    if (keys.has("a") || keys.has("arrowleft")) moveX -= 1;
    if (keys.has("d") || keys.has("arrowright")) moveX += 1;

    if (moveX !== 0 || moveY !== 0) {
      const len = Math.hypot(moveX, moveY);
      player.x += (moveX / len) * player.speed * dt;
      player.y += (moveY / len) * player.speed * dt;
    }

    // Clamp player inside arena
    const pad = player.radius + 8;
    player.x = Math.max(pad, Math.min(width - pad, player.x));
    player.y = Math.max(pad, Math.min(height - pad, player.y));

    if (player.invulnTimer > 0) {
      player.invulnTimer -= dt;
    }

    // Shooting
    player.fireCooldown -= dt;
    if (mouse.down && player.fireCooldown <= 0) {
      shoot();
      player.fireCooldown = player.fireRate;
    }

    // Enemy spawning
    const spawnInterval = Math.max(0.28, 1.2 - gameState.elapsed * 0.015);
    gameState.spawnTimer -= dt;
    if (gameState.spawnTimer <= 0) {
      spawnEnemy();
      gameState.spawnTimer = spawnInterval;
    }

    // Update bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.x < -20 || b.x > width + 20 || b.y < -20 || b.y > height + 20) {
        bullets.splice(i, 1);
      }
    }

    // Update enemies & collisions
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;

      e.x += (dx / dist) * e.speed * dt;
      e.y += (dy / dist) * e.speed * dt;

      // Bullet-enemy collision
      let destroyed = false;
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (Math.hypot(b.x - e.x, b.y - e.y) < b.radius + e.radius) {
          bullets.splice(j, 1);
          e.hp -= 1;
          spawnParticles(b.x, b.y, e.color, 5);
          if (e.hp <= 0) {
            spawnParticles(e.x, e.y, e.color, 12);
            enemies.splice(i, 1);
            gameState.score += 10;
            destroyed = true;
            break;
          }
        }
      }
      if (destroyed) continue;

      // Enemy-player collision
      if (dist < player.radius + e.radius && player.invulnTimer <= 0) {
        player.hp -= 20;
        player.invulnTimer = 0.5;
        spawnParticles(player.x, player.y, "#38bdf8", 10);
        if (player.hp <= 0) {
          player.hp = 0;
          gameState.over = true;
        }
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

  function drawArenaBackground() {
    ctx.fillStyle = "#0b0e14";
    ctx.fillRect(0, 0, width, height);

    // Subtle tactical grid
    const gridSize = 48;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < width; x += gridSize) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y < height; y += gridSize) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Arena border
    ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, width - 12, height - 12);
  }

  function draw() {
    drawArenaBackground();

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Bullets
    ctx.fillStyle = "#38bdf8";
    for (const b of bullets) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Enemies
    for (const e of enemies) {
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player
    const angle = Math.atan2(mouse.y - player.y, mouse.x - player.x);
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(angle);

    // Aiming barrel
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(6, -4, player.radius + 6, 8);

    // Player body
    ctx.fillStyle = player.invulnTimer > 0 ? "#bae6fd" : "#38bdf8";
    ctx.beginPath();
    ctx.arc(0, 0, player.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // HUD
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 16px system-ui, sans-serif";
    ctx.fillText(`Score: ${gameState.score}`, 20, 32);
    ctx.fillText(`Time: ${Math.floor(gameState.elapsed)}s`, 20, 56);

    // Health bar
    const barW = 180;
    const barH = 12;
    const barX = width - barW - 20;
    const barY = 22;
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = player.hp > 35 ? "#22c55e" : "#ef4444";
    ctx.fillRect(barX, barY, barW * (player.hp / player.maxHp), barH);

    if (gameState.over) {
      ctx.fillStyle = "rgba(10, 12, 18, 0.78)";
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "#f8fafc";
      ctx.textAlign = "center";
      ctx.font = "700 42px system-ui, sans-serif";
      ctx.fillText("GAME OVER", width / 2, height / 2 - 20);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 18px system-ui, sans-serif";
      ctx.fillText(
        `Score: ${gameState.score}  •  Click or press R to restart`,
        width / 2,
        height / 2 + 22
      );
      ctx.textAlign = "left";
    }
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
