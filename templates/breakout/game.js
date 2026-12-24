// Neon Breakout. Tweak CONFIG and LEVELS to mod the game (or ask the AI to).
'use strict';

const CONFIG = {
  width: 360, height: 480,          // logical playfield size (scaled to the screen)
  lives: 3,
  paddleWidth: 64, paddleHeight: 10, paddleY: 448,
  ballRadius: 5, ballSpeed: 260, ballSpeedUpPerHit: 4, ballMaxSpeed: 520,
  brickRows: 8, brickCols: 10, brickTop: 56, brickGap: 4, brickHeight: 14,
  powerUpChance: 0.18,              // chance a broken brick drops a power-up
  powerUpSpeed: 110,
  wideFor: 12, slowFor: 8,          // seconds a power-up lasts
  particles: true, screenShake: true,
  colors: { 1: '#22d3ee', 2: '#a78bfa', 3: '#f472b6', 4: '#facc15', '#': '#64748b' }
};

// One string per brick row. 1-4 = hits needed (and colour), # = unbreakable, . = empty.
const LEVELS = [
  ['..........', '.11111111.', '.12222221.', '.12333321.', '.12222221.', '.11111111.'],
  ['1.1.1.1.1.', '.2.2.2.2.2', '3.3.3.3.3.', '.4.4.4.4.4', '1.1.1.1.1.', '.2.2.2.2.2'],
  ['##......##', '#1111111.#', '.2222222..', '..33333...', '...444....', '....#.....', '2222222222'],
  ['4........4', '34......43', '234....432', '1234..4321', '.1234321..', '..12221...', '...111....']
];

const BEST_KEY = 'neon-breakout-best';
const canvas = document.getElementById('c');
const g = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const ui = { score: $('score'), level: $('level'), lives: $('lives'), best: $('best'), overlay: $('overlay'), title: $('title'), msg: $('msg'), start: $('start'), pause: $('pause'), mute: $('mute') };

let state = 'title';                 // title | serve | playing | paused | over | won
let score = 0, lives = CONFIG.lives, level = 0, combo = 0, shake = 0;
let best = 0;
let paddle, balls, bricks, drops, sparks, effects;
let muted = false, actx = null;
const keys = new Set();

// ---- storage (the preview sandbox can block it, so every access is guarded) ----
try { best = parseInt(localStorage.getItem(BEST_KEY), 10) || 0; } catch (e) { best = 0; }
function saveBest() { try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* memory only */ } }

// ---- sound: tiny beeps made in code ----
function beep(freq, len = 0.06, type = 'square', vol = 0.06) {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), v = actx.createGain(), t = actx.currentTime;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(v).connect(actx.destination); o.start(t); o.stop(t + len);
  } catch (e) { /* no audio */ }
}

// ---- setup ----
function resize() {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = CONFIG.width * dpr; canvas.height = CONFIG.height * dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function buildLevel(n) {
  const map = LEVELS[n % LEVELS.length];
  const w = (CONFIG.width - CONFIG.brickGap * (CONFIG.brickCols + 1)) / CONFIG.brickCols;
  bricks = [];
  map.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch === '.') return;
    const hp = ch === '#' ? Infinity : Number(ch);
    bricks.push({ x: CONFIG.brickGap + c * (w + CONFIG.brickGap), y: CONFIG.brickTop + r * (CONFIG.brickHeight + CONFIG.brickGap), w, h: CONFIG.brickHeight, hp, ch });
  }));
}
function newBall(stuck = true) {
  const s = CONFIG.ballSpeed * (effects.slow > 0 ? 0.65 : 1);
  return { x: paddle.x, y: CONFIG.paddleY - CONFIG.ballRadius - 1, vx: s * 0.35, vy: -s * 0.94, stuck };
}
function resetRound() {
  paddle = paddle || { x: CONFIG.width / 2 };
  effects = effects || { wide: 0, slow: 0 };
  balls = [newBall(true)]; drops = []; state = 'serve';
}
function startGame() {
  score = 0; lives = CONFIG.lives; level = 0; combo = 0;
  paddle = { x: CONFIG.width / 2 }; effects = { wide: 0, slow: 0 }; sparks = [];
  buildLevel(level); resetRound(); hideOverlay(); hud();
}
function hud() { ui.score.textContent = score; ui.level.textContent = level + 1; ui.lives.textContent = lives; ui.best.textContent = best; }
function showOverlay(title, msg, label) { ui.title.textContent = title; ui.msg.textContent = msg; ui.start.textContent = label; ui.overlay.hidden = false; ui.start.focus(); }
function hideOverlay() { ui.overlay.hidden = true; }

// ---- input ----
function launch() { for (const b of balls) if (b.stuck) { b.stuck = false; beep(660, 0.05); } if (state === 'serve') state = 'playing'; }
function toField(e) { const r = canvas.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * CONFIG.width; }
canvas.addEventListener('pointerdown', (e) => { try { canvas.setPointerCapture(e.pointerId); } catch (err) {} if (paddle) paddle.x = toField(e); if (state === 'serve') launch(); });
canvas.addEventListener('pointermove', (e) => { if (paddle && (e.buttons || e.pointerType !== 'mouse' || state === 'playing')) paddle.x = toField(e); });
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); if (state === 'serve') launch(); else if (state === 'playing' || state === 'paused') togglePause(); }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
ui.start.addEventListener('click', () => {
  if (state === 'paused') { togglePause(); return; }
  if (state === 'won') { level++; buildLevel(level); resetRound(); hideOverlay(); hud(); return; }
  startGame();
});
ui.pause.addEventListener('click', togglePause);
ui.mute.addEventListener('click', () => { muted = !muted; ui.mute.textContent = muted ? 'Sound off' : 'Sound on'; ui.mute.setAttribute('aria-pressed', String(muted)); });
function togglePause() {
  if (state === 'playing' || state === 'serve') { state = 'paused'; showOverlay('Paused', 'Take a breath.', 'Resume'); ui.pause.textContent = 'Resume'; }
  else if (state === 'paused') { state = balls.some((b) => b.stuck) ? 'serve' : 'playing'; hideOverlay(); ui.pause.textContent = 'Pause'; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && (state === 'playing' || state === 'serve')) togglePause(); });

// ---- game logic ----
const paddleW = () => CONFIG.paddleWidth * (effects.wide > 0 ? 1.6 : 1);
function burst(x, y, color, n = 10) {
  if (!CONFIG.particles) return;
  for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 160; sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + Math.random() * 0.4, color }); }
}
function hitBrick(b) {
  if (b.hp === Infinity) { beep(220, 0.04, 'triangle'); return; }
  b.hp--; combo++;
  score += 10 * Math.min(8, combo);
  beep(380 + Math.min(combo, 12) * 40, 0.05);
  if (b.hp <= 0) {
    burst(b.x + b.w / 2, b.y + b.h / 2, CONFIG.colors[b.ch], 14);
    if (CONFIG.screenShake) shake = Math.min(6, shake + 2);
    if (Math.random() < CONFIG.powerUpChance) drops.push({ x: b.x + b.w / 2, y: b.y + b.h / 2, kind: ['wide', 'multi', 'slow'][Math.floor(Math.random() * 3)] });
  }
  if (score > best) { best = score; saveBest(); }
  hud();
}
function update(dt) {
  if (keys.has('arrowleft') || keys.has('a')) paddle.x -= 420 * dt;
  if (keys.has('arrowright') || keys.has('d')) paddle.x += 420 * dt;
  const half = paddleW() / 2;
  paddle.x = Math.max(half, Math.min(CONFIG.width - half, paddle.x));
  effects.wide = Math.max(0, effects.wide - dt); effects.slow = Math.max(0, effects.slow - dt);
  shake = Math.max(0, shake - dt * 20);

  for (const b of balls) {
    if (b.stuck) { b.x = paddle.x; b.y = CONFIG.paddleY - CONFIG.ballRadius - 1; continue; }
    const steps = Math.ceil((Math.hypot(b.vx, b.vy) * dt) / 4);   // sub-steps: no tunnelling through bricks
    for (let s = 0; s < steps; s++) moveBall(b, dt / steps);
  }
  balls = balls.filter((b) => b.y - CONFIG.ballRadius < CONFIG.height);
  if (balls.length === 0) {
    lives--; combo = 0; beep(140, 0.3, 'sawtooth', 0.08); hud();
    if (lives <= 0) { state = 'over'; showOverlay('Game over', 'Score ' + score + (score >= best && score > 0 ? ' · new best!' : ''), 'Play again'); return; }
    resetRound();
  }
  for (const d of drops) d.y += CONFIG.powerUpSpeed * dt;
  drops = drops.filter((d) => {
    if (d.y > CONFIG.paddleY - 6 && d.y < CONFIG.paddleY + CONFIG.paddleHeight + 6 && Math.abs(d.x - paddle.x) < paddleW() / 2 + 8) {
      beep(880, 0.12, 'triangle'); score += 50; hud();
      if (d.kind === 'wide') effects.wide = CONFIG.wideFor;
      if (d.kind === 'slow') { effects.slow = CONFIG.slowFor; for (const b of balls) { b.vx *= 0.7; b.vy *= 0.7; } }
      if (d.kind === 'multi') { const extra = balls.slice(0, 2).map((b) => ({ ...b, vx: -b.vx, stuck: false })); balls.push(...extra); }
      return false;
    }
    return d.y < CONFIG.height + 10;
  });
  for (const p of sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; p.life -= dt; }
  sparks = sparks.filter((p) => p.life > 0);
  if (!bricks.some((b) => b.hp !== Infinity)) {
    state = 'won'; score += 500; hud(); beep(990, 0.3, 'triangle');
    showOverlay('Level ' + (level + 1) + ' clear!', 'Bonus +500. Score ' + score + '.', 'Next level');
  }
}
function moveBall(b, dt) {
  const r = CONFIG.ballRadius;
  b.x += b.vx * dt; b.y += b.vy * dt;
  if (b.x < r) { b.x = r; b.vx = Math.abs(b.vx); }
  if (b.x > CONFIG.width - r) { b.x = CONFIG.width - r; b.vx = -Math.abs(b.vx); }
  if (b.y < r) { b.y = r; b.vy = Math.abs(b.vy); }
  // paddle: the hit position sets the bounce angle
  const half = paddleW() / 2;
  if (b.vy > 0 && b.y + r >= CONFIG.paddleY && b.y + r <= CONFIG.paddleY + CONFIG.paddleHeight + 6 && Math.abs(b.x - paddle.x) <= half + r) {
    const t = (b.x - paddle.x) / half, speed = Math.min(CONFIG.ballMaxSpeed, Math.hypot(b.vx, b.vy) + CONFIG.ballSpeedUpPerHit);
    const a = t * 1.05;
    b.vx = speed * Math.sin(a); b.vy = -speed * Math.cos(a); b.y = CONFIG.paddleY - r;
    combo = 0; beep(300, 0.04);
  }
  for (const k of bricks) {
    if (k.hp <= 0) continue;
    if (b.x + r < k.x || b.x - r > k.x + k.w || b.y + r < k.y || b.y - r > k.y + k.h) continue;
    // reflect on the axis of least overlap
    const ox = Math.min(b.x + r - k.x, k.x + k.w - (b.x - r)), oy = Math.min(b.y + r - k.y, k.y + k.h - (b.y - r));
    if (ox < oy) { b.vx = b.x < k.x + k.w / 2 ? -Math.abs(b.vx) : Math.abs(b.vx); } else { b.vy = b.y < k.y + k.h / 2 ? -Math.abs(b.vy) : Math.abs(b.vy); }
    hitBrick(k);
    break;
  }
  bricks = bricks.filter((k) => k.hp > 0);
}

// ---- drawing ----
function glowRect(x, y, w, h, color, blur = 12) { g.shadowColor = color; g.shadowBlur = blur; g.fillStyle = color; g.fillRect(x, y, w, h); g.shadowBlur = 0; }
function draw() {
  g.save();
  if (shake > 0) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  g.fillStyle = '#070a16'; g.fillRect(-10, -10, CONFIG.width + 20, CONFIG.height + 20);
  g.strokeStyle = 'rgba(124,58,237,.12)'; g.lineWidth = 1;
  for (let y = 0; y < CONFIG.height; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(CONFIG.width, y); g.stroke(); }
  for (const k of bricks || []) { glowRect(k.x, k.y, k.w, k.h, CONFIG.colors[k.ch], k.hp === Infinity ? 0 : 10); if (k.hp > 1 && k.hp !== Infinity) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(k.x + 2, k.y + k.h - 4, k.w - 4, 2); } }
  if (paddle) glowRect(paddle.x - paddleW() / 2, CONFIG.paddleY, paddleW(), CONFIG.paddleHeight, effects.wide > 0 ? '#facc15' : '#e879f9', 16);
  for (const b of balls || []) { g.shadowColor = '#fff'; g.shadowBlur = 14; g.fillStyle = '#ffffff'; g.beginPath(); g.arc(b.x, b.y, CONFIG.ballRadius, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0; }
  for (const d of drops || []) { const c = { wide: '#facc15', multi: '#22d3ee', slow: '#a78bfa' }[d.kind]; glowRect(d.x - 10, d.y - 5, 20, 10, c, 12); g.fillStyle = '#05060b'; g.font = 'bold 8px system-ui'; g.textAlign = 'center'; g.fillText({ wide: 'W', multi: '×3', slow: 'S' }[d.kind], d.x, d.y + 3); }
  for (const p of sparks || []) { g.globalAlpha = Math.max(0, p.life); g.fillStyle = p.color; g.fillRect(p.x, p.y, 2.5, 2.5); }
  g.globalAlpha = 1;
  if (state === 'serve') { g.fillStyle = 'rgba(238,242,255,.75)'; g.font = '600 13px system-ui'; g.textAlign = 'center'; g.fillText('Tap or press Space to launch', CONFIG.width / 2, CONFIG.height - 70); }
  g.restore();
}

// ---- loop ----
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (state === 'playing' || state === 'serve') update(dt);
  else if (sparks) { for (const p of sparks) p.life -= dt; sparks = sparks.filter((p) => p.life > 0); }
  draw();
  requestAnimationFrame(frame);
}
resize(); addEventListener('resize', resize);
paddle = { x: CONFIG.width / 2 }; effects = { wide: 0, slow: 0 }; sparks = []; buildLevel(0); balls = []; drops = [];
hud(); requestAnimationFrame(frame);

// Read-only hook for automated tests.
window.__game = { get state() { return state; }, get score() { return score; }, get level() { return level; }, get balls() { return balls.length; }, get bricks() { return bricks.length; }, get ballX() { return balls[0] ? balls[0].x : null; }, get width() { return CONFIG.width; } };
