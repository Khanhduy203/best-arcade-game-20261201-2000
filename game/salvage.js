/* Starlight Salvage — an original one-screen arcade game.
   Pilot a salvage drone along the bottom of the screen. Catch the
   star-shards raining from the wreck-field above for points, dodge
   the mines and comets, and clear each wave to face a faster, denser
   next one. Three hulls (lives); a shard that hits the deck breaks
   your combo. Plain canvas 2D, keyboard + mouse, WebAudio synth. */

'use strict';

const W = 1280;
const H = 720;
const HUD_H = 76;
const DRONE_Y = 648;
const DRONE_W = 96;
const DRONE_H = 34;
const MAX_LIVES = 5;

const SHARD_TIERS = [
  { color: '#5fe8ff', glow: '#29b6d8', value: 10, weight: 0.55, r: 13 },
  { color: '#ffc44d', glow: '#d8931a', value: 15, weight: 0.28, r: 12 },
  { color: '#e07bff', glow: '#a93fd8', value: 25, weight: 0.17, r: 11 },
];

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function rand(lo, hi) { return lo + Math.random() * (hi - lo); }
function pickTier() {
  const roll = Math.random();
  let acc = 0;
  for (const t of SHARD_TIERS) {
    acc += t.weight;
    if (roll <= acc) return t;
  }
  return SHARD_TIERS[0];
}

class SalvageGame {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.audio = new SalvageAudio();
    this.state = 'menu';
    this.time = 0;
    this.score = 0;
    this.best = 0;
    try {
      this.best = parseInt(window.localStorage.getItem('starlight-salvage-best') || '0', 10) || 0;
    } catch (err) { this.best = 0; }
    this.lives = 3;
    this.wave = 1;
    this.combo = 0;
    this.caughtThisWave = 0;
    this.finalScore = 0;
    this.shield = false;
    this.invuln = 0;
    this.shake = 0;
    this.spawnTimer = 0;
    this.wavePause = 0;
    this.sweepShards = false;
    this.pendingWaveBanner = false;
    this.newBest = false;
    this.banner = null;
    this.bannerT = 0;
    this.demoMode = false;
    this.drone = { x: W / 2, targetX: W / 2, tilt: 0, flame: 0 };
    this.entities = [];
    this.particles = [];
    this.popups = [];
    this.keys = new Set();
    this.mouseX = null;
    this.mouseSeenAt = 0;
    this.mouseArmed = false;
    this.firstMouseX = null;
    this.playStartedAt = -1;
    this.stars = this.buildStars();
    this.nebulae = this.buildNebulae();
    this.menuDrifters = [];
    this.menuTimer = 0;
    this.last = 0;
    this.bindInput();
    this.applyDemo();
    requestAnimationFrame((t) => this.frame(t));
  }

  buildStars() {
    const layers = [];
    for (let layer = 0; layer < 3; layer++) {
      const stars = [];
      const count = 46 + layer * 34;
      for (let i = 0; i < count; i++) {
        stars.push({
          x: rand(0, W), y: rand(0, H),
          r: 0.6 + layer * 0.55 + Math.random() * 0.7,
          phase: rand(0, Math.PI * 2),
          speed: rand(0.6, 1.8),
          drift: 4 + layer * 7,
        });
      }
      layers.push(stars);
    }
    return layers;
  }

  buildNebulae() {
    return [
      { x: 240, y: 180, r: 260, c1: 'rgba(88, 60, 200, 0.20)', c2: 'rgba(88, 60, 200, 0)' },
      { x: 1050, y: 300, r: 300, c1: 'rgba(20, 140, 160, 0.16)', c2: 'rgba(20, 140, 160, 0)' },
      { x: 620, y: 90, r: 220, c1: 'rgba(200, 60, 140, 0.12)', c2: 'rgba(200, 60, 140, 0)' },
    ];
  }

  waveQuota() { return 10 + this.wave * 2; }
  spawnInterval() { return Math.max(0.34, 0.98 - this.wave * 0.07); }
  fallSpeed() { return 135 + this.wave * 24; }
  comboMult() { return Math.min(5, 1 + Math.floor(this.combo / 4)); }
  mineChance() { return Math.min(0.34, 0.15 + this.wave * 0.02); }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      const k = e.key;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
      if (e.repeat) return;
      this.audio.unlock();
      this.keys.add(k.length === 1 ? k.toLowerCase() : k);
      if (k === 'Enter' || k === ' ') this.confirm();
      if (k === 'p' || k === 'P') this.togglePause();
      if (k === 'r' || k === 'R') this.restart();
      if (k === 'm' || k === 'M') this.audio.muted = !this.audio.muted;
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key;
      this.keys.delete(k.length === 1 ? k.toLowerCase() : k);
    });
    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * W;
      /* Arm steering only after a genuine pointer move: headless shells
         report one synthetic (0,0) position at load, which must not
         drag the drone to the left edge. */
      if (this.firstMouseX === null) this.firstMouseX = x;
      else if (Math.abs(x - this.firstMouseX) > 30) this.mouseArmed = true;
      this.mouseX = x;
      this.mouseSeenAt = this.time;
    });
    this.canvas.addEventListener('mousedown', (e) => {
      this.audio.unlock();
      const rect = this.canvas.getBoundingClientRect();
      this.mouseX = ((e.clientX - rect.left) / rect.width) * W;
      this.mouseSeenAt = this.time;
      this.confirm();
    });
    window.addEventListener('blur', () => {
      if (this.state === 'playing') this.state = 'paused';
    });
  }

  confirm() {
    if (this.state === 'menu' || this.state === 'gameover') {
      this.audio.clickSound();
      this.startGame();
    }
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.audio.stopPad();
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.audio.startPad();
    }
  }

  restart() {
    if (this.state === 'playing' || this.state === 'paused' || this.state === 'gameover') {
      this.startGame();
    }
  }

  startGame() {
    this.state = 'playing';
    this.playStartedAt = this.time;
    this.mouseArmed = false;
    this.firstMouseX = null;
    this.score = 0;
    this.lives = 3;
    this.wave = 1;
    this.combo = 0;
    this.caughtThisWave = 0;
    this.shield = false;
    this.invuln = 0;
    this.shake = 0;
    this.wavePause = 0;
    this.sweepShards = false;
    this.entities = [];
    this.particles = [];
    this.popups = [];
    this.drone.x = W / 2;
    this.drone.targetX = W / 2;
    this.spawnTimer = 0.4;
    this.showBanner('WAVE 1', 'CATCH THE SHARDS  •  DODGE THE MINES');
    this.pendingWaveBanner = false;
    this.newBest = false;
    this.audio.startPad();
  }

  showBanner(main, sub) {
    this.banner = { main, sub: sub || '' };
    this.bannerT = 2.2;
  }

  spawn(kind, x, y) {
    const speed = this.fallSpeed();
    if (kind === 'shard') {
      const t = pickTier();
      this.entities.push({
        kind, x: x !== undefined ? x : rand(40, W - 40), y: y !== undefined ? y : -24,
        vy: speed * rand(0.85, 1.25), vx: rand(-14, 14),
        r: t.r, value: t.value, color: t.color, glow: t.glow, rot: rand(0, Math.PI), spin: rand(-1.6, 1.6),
      });
    } else if (kind === 'gold') {
      this.entities.push({
        kind, x: x !== undefined ? x : rand(60, W - 60), y: y !== undefined ? y : -26,
        vy: speed * 1.35, vx: rand(-20, 20),
        r: 17, value: 50, color: '#ffe066', glow: '#ffb700', rot: 0, spin: 2.4,
      });
    } else if (kind === 'mine') {
      this.entities.push({
        kind, x: x !== undefined ? x : rand(50, W - 50), y: y !== undefined ? y : -26,
        vy: speed * rand(0.8, 1.05), vx: rand(-10, 10),
        r: 19, value: 0, color: '#ff5a5a', glow: '#c81e1e', rot: rand(0, Math.PI), spin: rand(-0.8, 0.8),
      });
    } else if (kind === 'comet') {
      const dir = Math.random() < 0.5 ? -1 : 1;
      this.entities.push({
        kind, x: x !== undefined ? x : rand(120, W - 120), y: y !== undefined ? y : -30,
        vy: speed * 1.9, vx: dir * rand(90, 170),
        r: 15, value: 0, color: '#9be7ff', glow: '#3fa9f5', rot: 0, spin: 0,
      });
    } else if (kind === 'shield') {
      this.entities.push({
        kind, x: x !== undefined ? x : rand(60, W - 60), y: y !== undefined ? y : -24,
        vy: speed * 0.9, vx: 0,
        r: 16, value: 0, color: '#7dff9b', glow: '#22b14c', rot: 0, spin: 1.2,
      });
    }
  }

  pickSpawnKind() {
    const roll = Math.random();
    const mineP = this.mineChance();
    if (roll < 0.045) return 'gold';
    if (roll < 0.045 + 0.02) return 'shield';
    if (roll < 0.045 + 0.02 + mineP) return 'mine';
    if (roll < 0.045 + 0.02 + mineP + 0.09) return 'comet';
    return 'shard';
  }

  update(dt) {
    this.time += dt;
    if (this.bannerT > 0) this.bannerT -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);
    this.updateParticles(dt);
    this.updatePopups(dt);
    this.updateStars(dt);

    if (this.state === 'menu') {
      this.menuTimer -= dt;
      if (this.menuTimer <= 0) {
        this.menuTimer = rand(0.5, 1.1);
        const t = pickTier();
        this.menuDrifters.push({ x: rand(60, W - 60), y: -24, vy: rand(40, 80), r: t.r, color: t.color, glow: t.glow, rot: rand(0, Math.PI), spin: rand(-1, 1) });
      }
      for (const d of this.menuDrifters) { d.y += d.vy * dt; d.rot += d.spin * dt; }
      this.menuDrifters = this.menuDrifters.filter((d) => d.y < H + 30);
      return;
    }
    if (this.state !== 'playing') return;

    /* --- drone movement: keyboard beats mouse --- */
    const left = this.keys.has('ArrowLeft') || this.keys.has('a');
    const right = this.keys.has('ArrowRight') || this.keys.has('d');
    const speed = 560;
    let moved = false;
    if (left) { this.drone.targetX -= speed * dt; moved = true; }
    if (right) { this.drone.targetX += speed * dt; moved = true; }
    if (!moved && this.mouseArmed && this.mouseX !== null && this.mouseSeenAt >= this.playStartedAt && this.time - this.mouseSeenAt < 4) {
      this.drone.targetX = this.mouseX;
    }
    this.drone.targetX = clamp(this.drone.targetX, DRONE_W / 2 + 8, W - DRONE_W / 2 - 8);
    const prevX = this.drone.x;
    this.drone.x += (this.drone.targetX - this.drone.x) * Math.min(1, dt * 14);
    this.drone.tilt = clamp((this.drone.x - prevX) * 0.06, -0.22, 0.22);
    this.drone.flame = 0.6 + Math.random() * 0.4;

    /* --- spawning (off in demo mode: the seeded scene stays composed) --- */
    if (this.wavePause > 0) {
      this.wavePause -= dt;
      if (this.wavePause <= 0 && this.pendingWaveBanner) {
        this.pendingWaveBanner = false;
        this.showBanner('WAVE ' + this.wave, this.wave >= 4 ? 'FASTER  •  DENSER' : 'KEEP SALVAGING');
      }
    } else if (!this.demoMode) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = this.spawnInterval() * rand(0.75, 1.25);
        this.spawn(this.pickSpawnKind());
      }
    }

    /* --- entities --- */
    for (const e of this.entities) {
      e.y += e.vy * dt;
      e.x += e.vx * dt;
      e.rot += e.spin * dt;
      if (e.kind === 'comet') {
        if (e.x < 20 || e.x > W - 20) e.vx = -e.vx;
        e.x = clamp(e.x, 20, W - 20);
      } else {
        e.x = clamp(e.x, 24, W - 24);
      }
    }

    /* --- collisions with the drone's catch claw --- */
    const catchTop = DRONE_Y - DRONE_H / 2 - 16;
    const catchBottom = DRONE_Y + DRONE_H / 2 + 4;
    const catchHalf = DRONE_W / 2 + 10;
    const remaining = [];
    for (const e of this.entities) {
      const dx = Math.abs(e.x - this.drone.x);
      if (e.y > catchTop - e.r && e.y < catchBottom + e.r && dx < catchHalf + e.r) {
        if (e.kind === 'shard' || e.kind === 'gold') {
          this.collectShard(e);
        } else if (e.kind === 'shield') {
          this.shield = true;
          this.audio.shieldSound();
          this.addPopup(e.x, e.y - 20, 'SHIELD UP!', '#7dff9b');
          this.burst(e.x, e.y, '#7dff9b', 12);
        } else if (this.invuln <= 0) {
          this.takeHit(e);
        }
        continue; /* consumed */
      }
      if (e.y > H + 40) {
        if (e.kind === 'shard' || e.kind === 'gold') {
          this.combo = 0; /* a dropped shard breaks the combo */
        }
        continue; /* fell off the deck */
      }
      remaining.push(e);
    }
    this.entities = remaining;
    if (this.sweepShards) {
      this.sweepShards = false;
      this.entities = this.entities.filter((o) => o.kind === 'mine' || o.kind === 'comet');
    }
  }

  collectShard(e) {
    this.combo += 1;
    const mult = this.comboMult();
    const gained = e.value * mult;
    this.score += gained;
    this.caughtThisWave += 1;
    this.addPopup(e.x, e.y - 18, '+' + gained, e.color);
    this.burst(e.x, e.y, e.color, e.kind === 'gold' ? 18 : 10);
    if (e.kind === 'gold') this.audio.goldSound();
    else this.audio.catchSound(this.combo);
    if (this.caughtThisWave >= this.waveQuota()) {
      const bonus = 100 * this.wave;
      this.score += bonus;
      this.showBanner('WAVE ' + this.wave + ' CLEAR!', 'BONUS +' + bonus);
      this.audio.waveSound();
      if (this.wave % 3 === 0 && this.lives < MAX_LIVES) {
        this.lives += 1;
        this.addPopup(this.drone.x, DRONE_Y - 60, '+1 HULL', '#7dff9b');
      }
      this.wave += 1;
      this.caughtThisWave = 0;
      this.wavePause = 1.6;
      this.pendingWaveBanner = true;
      /* Defer the field sweep until the collision loop finishes: the
         loop rebuilds this.entities from `remaining` afterwards, so a
         filter applied here would be overwritten and the shards would
         stay on screen (and count toward the next wave's quota). */
      this.sweepShards = true;
    }
  }

  takeHit(e) {
    this.burst(e.x, e.y, '#ff5a5a', 26);
    this.shake = 14;
    if (this.shield) {
      this.shield = false;
      this.invuln = 1.2;
      this.combo = 0;
      this.audio.hitSound();
      this.addPopup(this.drone.x, DRONE_Y - 60, 'SHIELD DOWN', '#7dff9b');
      return;
    }
    this.lives -= 1;
    this.combo = 0;
    this.invuln = 1.8;
    this.audio.hitSound();
    if (this.lives <= 0) {
      this.gameOver();
    }
  }

  gameOver() {
    this.state = 'gameover';
    this.finalScore = this.score;
    this.newBest = this.score > this.best && this.score > 0;
    if (this.score > this.best) {
      this.best = this.score;
      try { window.localStorage.setItem('starlight-salvage-best', String(this.best)); } catch (err) { /* ignore */ }
    }
    this.audio.stopPad();
    this.audio.overSound();
  }

  burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(40, 260);
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
        life: rand(0.35, 0.8), max: 0.8, color, size: rand(2, 5),
      });
    }
  }

  addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1.0 });
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 320 * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  updatePopups(dt) {
    for (const p of this.popups) {
      p.y -= 46 * dt;
      p.life -= dt * 0.9;
    }
    this.popups = this.popups.filter((p) => p.life > 0);
  }

  updateStars(dt) {
    for (const layer of this.stars) {
      for (const s of layer) {
        s.y += s.drift * dt;
        if (s.y > H) { s.y = -2; s.x = rand(0, W); }
      }
    }
  }

  frame(t) {
    const dt = Math.min(0.033, Math.max(0.001, (t - this.last) / 1000 || 0.016));
    this.last = t;
    this.update(dt);
    this.render();
    requestAnimationFrame((nt) => this.frame(nt));
  }

  /* ============================ drawing ============================ */

  render() {
    const c = this.ctx;
    c.save();
    if (this.shake > 0) {
      c.translate(rand(-this.shake, this.shake) * 0.5, rand(-this.shake, this.shake) * 0.5);
    }
    this.drawBackground(c);
    if (this.state === 'menu') {
      for (const d of this.menuDrifters) this.drawShard(c, d);
      this.drawMenu(c);
    } else {
      for (const e of this.entities) this.drawEntity(c, e);
      this.drawDrone(c);
      this.drawParticles(c);
      this.drawPopups(c);
      this.drawHud(c);
      if (this.bannerT > 0 && this.banner) this.drawBanner(c);
      if (this.state === 'paused') this.drawPaused(c);
      if (this.state === 'gameover') this.drawGameOver(c);
    }
    c.restore();
  }

  drawBackground(c) {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a0f2e');
    g.addColorStop(0.55, '#120a33');
    g.addColorStop(1, '#04050d');
    c.fillStyle = g;
    c.fillRect(-20, -20, W + 40, H + 40);
    for (const n of this.nebulae) {
      const rg = c.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
      rg.addColorStop(0, n.c1);
      rg.addColorStop(1, n.c2);
      c.fillStyle = rg;
      c.fillRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2);
    }
    /* ringed planet, top right, behind the HUD */
    c.save();
    c.globalAlpha = 0.85;
    const pg = c.createRadialGradient(1150, 108, 8, 1150, 118, 52);
    pg.addColorStop(0, '#e8b06a');
    pg.addColorStop(0.7, '#b06a3a');
    pg.addColorStop(1, '#6a3418');
    c.fillStyle = pg;
    c.beginPath();
    c.arc(1150, 118, 46, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(232, 200, 140, 0.55)';
    c.lineWidth = 5;
    c.beginPath();
    c.ellipse(1150, 118, 74, 16, -0.35, 0, Math.PI * 2);
    c.stroke();
    c.restore();
    /* twinkling starfield */
    for (const layer of this.stars) {
      for (const s of layer) {
        const a = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(this.time * s.speed + s.phase));
        c.globalAlpha = a;
        c.fillStyle = '#dfe8ff';
        c.beginPath();
        c.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.globalAlpha = 1;
    /* deck line */
    c.strokeStyle = 'rgba(95, 232, 255, 0.25)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, H - 14);
    c.lineTo(W, H - 14);
    c.stroke();
  }

  drawShard(c, d) {
    c.save();
    c.translate(d.x, d.y);
    c.rotate(d.rot);
    c.shadowColor = d.glow;
    c.shadowBlur = 14;
    c.fillStyle = d.color;
    c.beginPath();
    c.moveTo(0, -d.r);
    c.lineTo(d.r * 0.62, 0);
    c.lineTo(0, d.r);
    c.lineTo(-d.r * 0.62, 0);
    c.closePath();
    c.fill();
    c.shadowBlur = 0;
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.beginPath();
    c.moveTo(0, -d.r * 0.45);
    c.lineTo(d.r * 0.28, 0);
    c.lineTo(0, d.r * 0.45);
    c.lineTo(-d.r * 0.28, 0);
    c.closePath();
    c.fill();
    c.restore();
  }

  drawEntity(c, e) {
    if (e.kind === 'shard' || e.kind === 'gold') {
      this.drawShard(c, e);
      if (e.kind === 'gold') {
        c.save();
        c.translate(e.x, e.y);
        c.strokeStyle = 'rgba(255, 224, 102, 0.7)';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(0, 0, e.r + 7 + Math.sin(this.time * 6) * 2, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
      return;
    }
    if (e.kind === 'mine') {
      c.save();
      c.translate(e.x, e.y);
      c.rotate(e.rot);
      c.shadowColor = e.glow;
      c.shadowBlur = 12;
      c.fillStyle = '#2a2f3a';
      c.strokeStyle = '#ff5a5a';
      c.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        c.beginPath();
        c.moveTo(Math.cos(a) * e.r * 0.7, Math.sin(a) * e.r * 0.7);
        c.lineTo(Math.cos(a) * (e.r + 9), Math.sin(a) * (e.r + 9));
        c.stroke();
      }
      c.beginPath();
      c.arc(0, 0, e.r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.shadowBlur = 0;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 7 + e.x);
      c.fillStyle = pulse > 0.5 ? '#ff2d2d' : '#7a1010';
      c.beginPath();
      c.arc(0, 0, 6, 0, Math.PI * 2);
      c.fill();
      c.restore();
      return;
    }
    if (e.kind === 'comet') {
      c.save();
      c.translate(e.x, e.y);
      const ang = Math.atan2(e.vy, e.vx);
      c.rotate(ang);
      const tg = c.createLinearGradient(0, 0, -90, 0);
      tg.addColorStop(0, 'rgba(155, 231, 255, 0.9)');
      tg.addColorStop(1, 'rgba(63, 169, 245, 0)');
      c.strokeStyle = tg;
      c.lineWidth = 7;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(-90, 0);
      c.stroke();
      c.shadowColor = '#3fa9f5';
      c.shadowBlur = 16;
      c.fillStyle = '#eafaff';
      c.beginPath();
      c.arc(0, 0, e.r * 0.8, 0, Math.PI * 2);
      c.fill();
      c.restore();
      return;
    }
    if (e.kind === 'shield') {
      c.save();
      c.translate(e.x, e.y);
      c.rotate(e.rot);
      c.shadowColor = e.glow;
      c.shadowBlur = 14;
      c.fillStyle = '#12351d';
      c.strokeStyle = e.color;
      c.lineWidth = 2.5;
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const px = Math.cos(a) * e.r;
        const py = Math.sin(a) * e.r;
        if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath();
      c.fill();
      c.stroke();
      c.shadowBlur = 0;
      c.fillStyle = e.color;
      c.font = 'bold 15px monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('S', 0, 1);
      c.restore();
    }
  }

  drawDrone(c) {
    const d = this.drone;
    const blink = this.invuln > 0 && Math.floor(this.time * 14) % 2 === 0;
    c.save();
    c.translate(d.x, DRONE_Y);
    c.rotate(d.tilt);
    if (blink) c.globalAlpha = 0.35;
    /* thruster flame */
    const fl = 16 + d.flame * 14;
    const fg = c.createLinearGradient(0, DRONE_H / 2, 0, DRONE_H / 2 + fl + 10);
    fg.addColorStop(0, 'rgba(255, 200, 80, 0.95)');
    fg.addColorStop(1, 'rgba(255, 80, 40, 0)');
    c.fillStyle = fg;
    c.beginPath();
    c.moveTo(-10, DRONE_H / 2 - 2);
    c.lineTo(0, DRONE_H / 2 + fl);
    c.lineTo(10, DRONE_H / 2 - 2);
    c.closePath();
    c.fill();
    /* claw arms */
    c.strokeStyle = '#8fa8c8';
    c.lineWidth = 4;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-DRONE_W / 2 + 8, -6);
    c.lineTo(-DRONE_W / 2 - 2, -DRONE_H / 2 - 12);
    c.moveTo(DRONE_W / 2 - 8, -6);
    c.lineTo(DRONE_W / 2 + 2, -DRONE_H / 2 - 12);
    c.stroke();
    /* hull */
    const hg = c.createLinearGradient(0, -DRONE_H / 2, 0, DRONE_H / 2);
    hg.addColorStop(0, '#cfe3ff');
    hg.addColorStop(0.5, '#5f7fb8');
    hg.addColorStop(1, '#2c3f66');
    c.fillStyle = hg;
    c.beginPath();
    c.moveTo(-DRONE_W / 2, 6);
    c.lineTo(-DRONE_W / 2 + 14, -DRONE_H / 2 + 4);
    c.lineTo(DRONE_W / 2 - 14, -DRONE_H / 2 + 4);
    c.lineTo(DRONE_W / 2, 6);
    c.lineTo(DRONE_W / 2 - 10, DRONE_H / 2);
    c.lineTo(-DRONE_W / 2 + 10, DRONE_H / 2);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(223, 232, 255, 0.7)';
    c.lineWidth = 1.5;
    c.stroke();
    /* cockpit */
    c.fillStyle = '#5fe8ff';
    c.shadowColor = '#5fe8ff';
    c.shadowBlur = 10;
    c.beginPath();
    c.ellipse(0, -8, 16, 9, 0, 0, Math.PI * 2);
    c.fill();
    c.shadowBlur = 0;
    /* beacon */
    c.fillStyle = Math.floor(this.time * 3) % 2 === 0 ? '#ff5a5a' : '#7a1010';
    c.beginPath();
    c.arc(0, DRONE_H / 2 - 4, 3.5, 0, Math.PI * 2);
    c.fill();
    /* shield ring */
    if (this.shield) {
      c.strokeStyle = 'rgba(125, 255, 155, 0.85)';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(0, 0, DRONE_W / 2 + 12, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  }

  drawParticles(c) {
    for (const p of this.particles) {
      c.globalAlpha = clamp(p.life / p.max, 0, 1);
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  drawPopups(c) {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const p of this.popups) {
      c.globalAlpha = clamp(p.life, 0, 1);
      c.font = 'bold 22px monospace';
      c.fillStyle = p.color;
      c.fillText(p.text, p.x, p.y);
    }
    c.globalAlpha = 1;
  }

  drawHud(c) {
    /* top bar */
    c.fillStyle = 'rgba(4, 6, 16, 0.72)';
    c.fillRect(0, 0, W, HUD_H);
    c.strokeStyle = 'rgba(95, 232, 255, 0.35)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, HUD_H);
    c.lineTo(W, HUD_H);
    c.stroke();

    /* lives, top left */
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = 'bold 15px monospace';
    c.fillStyle = '#8fa8c8';
    c.fillText('HULLS', 24, 24);
    for (let i = 0; i < MAX_LIVES; i++) {
      const x = 100 + i * 30;
      const y = 24;
      c.save();
      c.translate(x, y);
      c.fillStyle = i < this.lives ? '#5fe8ff' : 'rgba(120, 140, 170, 0.25)';
      c.beginPath();
      c.moveTo(-9, 4);
      c.lineTo(-4, -6);
      c.lineTo(4, -6);
      c.lineTo(9, 4);
      c.lineTo(5, 7);
      c.lineTo(-5, 7);
      c.closePath();
      c.fill();
      c.restore();
    }
    c.fillStyle = this.shield ? '#7dff9b' : 'rgba(120, 140, 170, 0.5)';
    c.fillText(this.shield ? 'SHIELD READY' : 'SHIELD —', 24, 52);

    /* score, top centre */
    c.textAlign = 'center';
    c.font = 'bold 15px monospace';
    c.fillStyle = '#8fa8c8';
    c.fillText('SCORE', W / 2, 20);
    c.font = 'bold 34px monospace';
    c.fillStyle = '#ffffff';
    c.shadowColor = '#5fe8ff';
    c.shadowBlur = 12;
    c.fillText(String(this.score), W / 2, 50);
    c.shadowBlur = 0;
    if (this.combo >= 2) {
      c.font = 'bold 16px monospace';
      c.fillStyle = '#ffc44d';
      c.fillText('COMBO x' + this.comboMult() + '  (' + this.combo + ')', W / 2, 68);
    }

    /* wave, top right */
    c.textAlign = 'right';
    c.font = 'bold 15px monospace';
    c.fillStyle = '#8fa8c8';
    c.fillText('WAVE', W - 24, 20);
    c.font = 'bold 34px monospace';
    c.fillStyle = '#ffffff';
    c.fillText(String(this.wave), W - 24, 50);
    /* wave progress: bar on the right, count text to its left */
    const bw = 150;
    const bx = W - 24 - bw;
    const by = 66;
    c.fillStyle = 'rgba(120, 140, 170, 0.3)';
    c.fillRect(bx, by, bw, 6);
    c.fillStyle = '#e07bff';
    c.fillRect(bx, by, bw * clamp(this.caughtThisWave / this.waveQuota(), 0, 1), 6);
    c.font = '11px monospace';
    c.fillStyle = '#8fa8c8';
    c.fillText(this.caughtThisWave + '/' + this.waveQuota() + ' SHARDS', bx - 10, by + 3);

    /* best score, small, bottom left */
    c.textAlign = 'left';
    c.font = '12px monospace';
    c.fillStyle = 'rgba(143, 168, 200, 0.7)';
    c.fillText('BEST ' + this.best, 24, H - 26);
    c.textAlign = 'right';
    c.fillText('P PAUSE   •   R RESTART   •   M MUTE', W - 24, H - 26);
  }

  drawBanner(c) {
    const a = clamp(this.bannerT / 0.4, 0, 1);
    c.save();
    c.globalAlpha = a;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold 54px monospace';
    c.fillStyle = '#ffffff';
    c.shadowColor = '#e07bff';
    c.shadowBlur = 24;
    c.fillText(this.banner.main, W / 2, 250);
    c.shadowBlur = 0;
    if (this.banner.sub) {
      c.font = 'bold 18px monospace';
      c.fillStyle = '#9be7ff';
      c.fillText(this.banner.sub, W / 2, 296);
    }
    c.restore();
  }

  drawMenu(c) {
    c.save();
    c.fillStyle = 'rgba(4, 6, 16, 0.45)';
    c.fillRect(0, 0, W, H);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold 76px monospace';
    c.fillStyle = '#ffffff';
    c.shadowColor = '#5fe8ff';
    c.shadowBlur = 30;
    c.fillText('STARLIGHT', W / 2, 218);
    c.fillText('SALVAGE', W / 2, 296);
    c.shadowBlur = 0;
    c.font = 'bold 20px monospace';
    c.fillStyle = '#ffc44d';
    c.fillText('—  CATCH THE FALLING STAR-SHARDS  •  DODGE THE MINES  —', W / 2, 360);
    c.font = '18px monospace';
    c.fillStyle = '#cfe3ff';
    c.fillText('ARROWS / A D  or  MOUSE  —  steer the salvage drone', W / 2, 420);
    c.fillText('Catch shards to score.  Combos multiply points.', W / 2, 452);
    c.fillText('Mines and comets cost a hull.  3 hulls — then it is over.', W / 2, 484);
    c.fillText('Clear each wave to face a faster, denser one.', W / 2, 516);
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 3.2);
    c.globalAlpha = pulse;
    c.font = 'bold 26px monospace';
    c.fillStyle = '#5fe8ff';
    c.fillText('CLICK  or  PRESS ENTER  TO LAUNCH', W / 2, 592);
    c.globalAlpha = 1;
    c.font = '14px monospace';
    c.fillStyle = 'rgba(143, 168, 200, 0.8)';
    c.fillText('P pause   •   R restart   •   M mute', W / 2, 640);
    if (this.best > 0) {
      c.font = 'bold 18px monospace';
      c.fillStyle = '#ffc44d';
      c.fillText('BEST SCORE  ' + this.best, W / 2, 676);
    }
    c.restore();
  }

  drawPaused(c) {
    c.save();
    c.fillStyle = 'rgba(4, 6, 16, 0.6)';
    c.fillRect(0, 0, W, H);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold 56px monospace';
    c.fillStyle = '#ffffff';
    c.shadowColor = '#5fe8ff';
    c.shadowBlur = 20;
    c.fillText('PAUSED', W / 2, 330);
    c.shadowBlur = 0;
    c.font = '20px monospace';
    c.fillStyle = '#cfe3ff';
    c.fillText('Press P to resume  •  R to restart', W / 2, 392);
    c.restore();
  }

  drawGameOver(c) {
    c.save();
    c.fillStyle = 'rgba(4, 6, 16, 0.72)';
    c.fillRect(0, 0, W, H);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold 68px monospace';
    c.fillStyle = '#ff5a5a';
    c.shadowColor = '#ff2d2d';
    c.shadowBlur = 28;
    c.fillText('GAME OVER', W / 2, 250);
    c.shadowBlur = 0;
    c.font = 'bold 18px monospace';
    c.fillStyle = '#8fa8c8';
    c.fillText('THE DRONE IS SCRAP — THE FIELD KEEPS FALLING', W / 2, 306);
    c.font = 'bold 20px monospace';
    c.fillStyle = '#8fa8c8';
    c.fillText('FINAL SCORE', W / 2, 380);
    c.font = 'bold 64px monospace';
    c.fillStyle = '#ffffff';
    c.shadowColor = '#5fe8ff';
    c.shadowBlur = 18;
    c.fillText(String(this.finalScore), W / 2, 438);
    c.shadowBlur = 0;
    c.font = 'bold 20px monospace';
    c.fillStyle = '#ffc44d';
    const bestLine = this.newBest
      ? 'NEW BEST!'
      : 'BEST  ' + this.best;
    c.fillText(bestLine + '    •    WAVE ' + this.wave, W / 2, 500);
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 3.2);
    c.globalAlpha = pulse;
    c.font = 'bold 24px monospace';
    c.fillStyle = '#5fe8ff';
    c.fillText('PRESS R  OR  CLICK  TO FLY AGAIN', W / 2, 566);
    c.restore();
  }

  /* Screenshot seeding: puts the real game into a real state using the
     same start/spawn paths as normal play. Only reads ?demo=. */
  applyDemo() {
    let mode = 'menu';
    try {
      mode = new URLSearchParams(window.location.search).get('demo') || 'menu';
    } catch (err) { mode = 'menu'; }
    if (mode === 'play') {
      this.startGame();
      this.demoMode = true;
      this.banner = null;
      this.bannerT = 0;
      this.score = 1240;
      this.wave = 3;
      this.lives = 2;
      this.combo = 6;
      this.caughtThisWave = 8;
      this.drone.x = 640;
      this.drone.targetX = 640;
      this.seedScene([
        ['shard', 380, 120], ['shard', 520, 260], ['shard', 700, 90],
        ['shard', 820, 300], ['shard', 940, 160], ['shard', 1060, 280],
        ['shard', 300, 330], ['shard', 1150, 120], ['gold', 640, 60],
        ['mine', 460, 180], ['comet', 1020, 80], ['shield', 240, 200],
      ]);
    } else if (mode === 'storm') {
      this.startGame();
      this.demoMode = true;
      this.banner = null;
      this.bannerT = 0;
      this.score = 2870;
      this.wave = 5;
      this.lives = 1;
      this.combo = 12;
      this.caughtThisWave = 15;
      this.drone.x = 560;
      this.drone.targetX = 560;
      this.seedScene([
        ['shard', 220, 80], ['shard', 340, 200], ['shard', 480, 60],
        ['shard', 600, 240], ['shard', 720, 120], ['shard', 860, 260],
        ['shard', 980, 90], ['shard', 1100, 220], ['shard', 1240, 140],
        ['shard', 160, 280], ['gold', 660, 50], ['mine', 420, 150],
        ['mine', 900, 70], ['mine', 760, 300], ['comet', 200, 60],
        ['comet', 1120, 180], ['shield', 540, 280],
      ]);
    } else if (mode === 'gameover') {
      this.state = 'gameover';
      this.score = 1840;
      this.finalScore = 1840;
      this.best = 1840;
      this.wave = 4;
      this.lives = 0;
      this.seedScene([
        ['shard', 300, 160], ['shard', 900, 120], ['mine', 640, 200],
      ]);
    }
  }

  seedScene(list) {
    for (const item of list) {
      const kind = item[0];
      const x = item[1];
      const y = item[2];
      this.spawn(kind, x, y);
    }
  }
}

const GAME = new SalvageGame(document.getElementById('game'));

/* Test handle for scripted playtesting: observes and sets up scenarios;
   all scoring, damage and wave logic still runs through the real loop. */
window.__salvage = {
  state: () => ({
    state: GAME.state,
    score: GAME.score,
    lives: GAME.lives,
    wave: GAME.wave,
    combo: GAME.combo,
    caughtThisWave: GAME.caughtThisWave,
    quota: GAME.waveQuota(),
    entities: GAME.entities.length,
    droneX: Math.round(GAME.drone.x),
    finalScore: GAME.finalScore,
    best: GAME.best,
  }),
  start: () => GAME.startGame(),
  setLives: (n) => { GAME.lives = n; },
  setProgress: (n) => { GAME.caughtThisWave = n; },
  moveDrone: (x) => { GAME.drone.x = x; GAME.drone.targetX = x; },
  spawn: (kind, x, y) => GAME.spawn(kind, x, y),
  entities: () => GAME.entities.map((e) => ({ kind: e.kind, x: Math.round(e.x), y: Math.round(e.y) })),
};
