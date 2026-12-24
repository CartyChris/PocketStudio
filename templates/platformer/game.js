// Tiny Platformer. Tweak CONFIG and LEVELS to mod the game (or ask the AI to).
'use strict';

const CONFIG = {
  tile: 16,                          // pixels per tile in the logical view
  view: { w: 288, h: 192 },          // logical size (scaled up, pixelated)
  gravity: 1500, maxFall: 520,
  runSpeed: 118, accel: 900, friction: 1100, airControl: 0.75,
  jumpSpeed: 340,                    // initial jump velocity: higher number = higher jump
  jumpCut: 0.45,                     // releasing early multiplies the upward speed by this (variable jump height)
  coyote: 0.10,                      // seconds you can still jump after leaving a ledge
  buffer: 0.12,                      // seconds a jump press is remembered before landing
  stompBounce: 230, enemySpeed: 28,
  hearts: 3, invulnerable: 1.2,
  player: { w: 10, h: 14 },
  scoreCoin: 1, scoreEnemy: 3,
  colors: { skyTop: '#38bdf8', skyBottom: '#bae6fd', hill: '#86efac', hill2: '#4ade80', dirt: '#7c4a21', dirt2: '#5b3716', grass: '#22c55e', coin: '#facc15', enemy: '#ef4444', player: '#3b82f6', flag: '#f43f5e', spike: '#cbd5e1' }
};

// Legend: # solid  ^ spikes  c coin  E enemy (patrols)  P player start  F flag (goal)  . air
const LEVELS = [
  { name: "Meadow", rows: [
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    ".....................ccc...............#........",
    ".........cc...cc....####.......cc.....##.cc.....",
    "..P.....##................E........E.###.....F..",
    "##############..###############..###############",
    "##############..###############..###############"
  ] },
  { name: "Spike Valley", rows: [
    "........................................................................",
    "........................................................................",
    "........................................................................",
    "........................................................................",
    "........................................................................",
    "........................................................................",
    "........................................................................",
    "...................................cc...........................#.......",
    ".........#....cc......cc..................cc............cc.....##.c.....",
    "..P.....##............E.....^.............##...^..E..^........###...F...",
    "##############..##################...###################..##############",
    "##############..##################...###################..##############"
  ] },
  { name: "Gap Year", rows: [
    "....................................................................................",
    "....................................................................................",
    "....................................................................................",
    "....................................................................................",
    "....................................................................................",
    "....................................................................................",
    "............................................................c.......................",
    "......................#........cc...........................#...............c.......",
    ".......#....cc.......##.................cc........cc.......##.......cc.....#........",
    "..P...##..........^.###...^E.........^..##...E^........^..###..E.^......E.##....F...",
    "############..################...#################..################..##############",
    "############..################...#################..################..##############"
  ] }
];

const BEST_KEY = 'tiny-platformer-best';
const canvas = document.getElementById('c');
const g = canvas.getContext('2d');
canvas.width = CONFIG.view.w; canvas.height = CONFIG.view.h;
const $ = (id) => document.getElementById(id);
const ui = { level: $('level'), score: $('score'), time: $('time'), hearts: $('hearts'), overlay: $('overlay'), title: $('title'), msg: $('msg'), start: $('start'), pause: $('pause'), mute: $('mute') };
const T = CONFIG.tile;

let state = 'title';                 // title | playing | paused | clear | won
let level = 0, score = 0, hearts = CONFIG.hearts, elapsed = 0, totalTime = 0, invuln = 0, shake = 0;
let map, mapW, mapH, coins, enemies, startPos, flagPos, cam = 0, tick = 0;
const p = { x: 0, y: 0, vx: 0, vy: 0, w: CONFIG.player.w, h: CONFIG.player.h, face: 1, ground: false, coyote: 0, buffer: 0, jumping: false, squash: 0 };
let muted = false, actx = null, bot = false, botHold = 0, botRest = 0;
let best = {};
const held = { left: false, right: false, jump: false };   // from keyboard or touch
let jumpWas = false;

try { best = JSON.parse(localStorage.getItem(BEST_KEY) || '{}') || {}; } catch (e) { best = {}; }   // the preview sandbox can block storage
function saveBest() { try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch (e) { /* memory only */ } }

// ---- sound: tiny Web Audio beeps ----
function tone(f, d, type, vol, slide) {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), a = actx.createGain(), t = actx.currentTime;
    o.type = type || 'square'; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
    a.gain.setValueAtTime(vol || 0.06, t); a.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(a); a.connect(actx.destination); o.start(t); o.stop(t + d + 0.02);
  } catch (e) { /* audio is optional */ }
}
const sfx = { jump: () => tone(300, 0.14, 'square', 0.05, 380), coin: () => { tone(880, 0.07, 'square', 0.05); setTimeout(() => tone(1320, 0.1, 'square', 0.05), 60); }, stomp: () => tone(180, 0.12, 'sawtooth', 0.07, -80), hurt: () => tone(160, 0.3, 'sawtooth', 0.08, -110), clear: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.14, 'triangle', 0.07), i * 90)) };

// ---- level loading ----
function load(n) {
  level = n;
  const rows = LEVELS[n].rows;
  mapH = rows.length; mapW = rows[0].length;
  map = []; coins = []; enemies = [];
  for (let y = 0; y < mapH; y++) {
    map.push([]);
    for (let x = 0; x < mapW; x++) {
      const ch = rows[y][x]; let tile = ch === '#' || ch === '^' ? ch : '.';
      if (ch === 'c') coins.push({ x: x * T + T / 2, y: y * T + T / 2, got: false });
      if (ch === 'E') enemies.push({ x: x * T + 2, y: y * T + 4, w: 12, h: 12, vx: -CONFIG.enemySpeed, dead: 0 });
      if (ch === 'P') startPos = { x: x * T + 3, y: y * T + 2 };
      if (ch === 'F') flagPos = { x: x * T, y: y * T - T };
      map[y].push(tile);
    }
  }
  respawn(); elapsed = 0; cam = 0; hearts = CONFIG.hearts;
}
function respawn() { p.x = startPos.x; p.y = startPos.y; p.vx = p.vy = 0; p.ground = false; p.jumping = false; invuln = CONFIG.invulnerable; }

// ---- collision helpers ----
const tileAt = (tx, ty) => (tx < 0 || tx >= mapW ? '#' : ty < 0 ? '.' : ty >= mapH ? '.' : map[ty][tx]);
const solidAt = (px, py) => tileAt(Math.floor(px / T), Math.floor(py / T)) === '#';
function hitsSolid(x, y, w, h) {
  for (let ty = Math.floor(y / T); ty <= Math.floor((y + h - 0.001) / T); ty++)
    for (let tx = Math.floor(x / T); tx <= Math.floor((x + w - 0.001) / T); tx++) if (tileAt(tx, ty) === '#') return true;
  return false;
}
function moveX(o, dx) { const step = Math.sign(dx); let left = Math.abs(dx); while (left > 0) { const s = Math.min(1, left) * step; if (hitsSolid(o.x + s, o.y, o.w, o.h)) return true; o.x += s; left -= 1; } return false; }
function moveY(o, dy) { const step = Math.sign(dy); let left = Math.abs(dy); while (left > 0) { const s = Math.min(1, left) * step; if (hitsSolid(o.x, o.y + s, o.w, o.h)) return true; o.y += s; left -= 1; } return false; }
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// ---- input ----
function input() {
  let l = held.left, r = held.right, j = held.jump;
  if (bot) {                                     // test/demo autopilot: run right, jump at walls, pits, spikes and enemies
    r = true; l = false; const was = botHold; botHold = Math.max(0, botHold - 1 / 60); if (was > 0 && botHold === 0) botRest = 0.05; botRest = Math.max(0, botRest - 1 / 60);
    const dir = 1, cx = p.x + p.w / 2, feet = p.y + p.h;
    const wall = solidAt(cx + dir * 10, feet - 3);
    const pit = !solidAt(cx + dir * 6, feet + 2) && !solidAt(cx + dir * 6, feet + T + 2);
    const spike = tileAt(Math.floor((cx + dir * 14) / T), Math.floor((feet - 2) / T)) === '^' || tileAt(Math.floor((cx + dir * 4) / T), Math.floor((feet - 2) / T)) === '^';
    const foe = enemies.some((e) => !e.dead && Math.abs(e.y - p.y) < 14 && e.x - cx > -6 && e.x - cx < 34);
    if ((p.ground || p.coyote > 0) && botHold <= 0 && botRest <= 0 && (wall || pit || spike || foe)) botHold = 0.36;   // release between jumps so each one is a fresh press
    j = botHold > 0;
  }
  return { l, r, j };
}

// ---- simulation (fixed 60 Hz) ----
function step(dt) {
  tick += dt;
  if (state !== 'playing') return;
  elapsed += dt; invuln = Math.max(0, invuln - dt); shake = Math.max(0, shake - dt);
  const k = input(), air = p.ground ? 1 : CONFIG.airControl;
  const want = (k.r ? 1 : 0) - (k.l ? 1 : 0);
  if (want) { p.vx += want * CONFIG.accel * air * dt; p.face = want; } else { const f = CONFIG.friction * dt * air; p.vx = Math.abs(p.vx) <= f ? 0 : p.vx - Math.sign(p.vx) * f; }
  p.vx = Math.max(-CONFIG.runSpeed, Math.min(CONFIG.runSpeed, p.vx));
  // jump: buffered press + coyote time; releasing early cuts the jump short
  if (k.j && !jumpWas) p.buffer = CONFIG.buffer; else p.buffer = Math.max(0, p.buffer - dt);
  jumpWas = k.j;
  p.coyote = p.ground ? CONFIG.coyote : Math.max(0, p.coyote - dt);
  if (p.buffer > 0 && p.coyote > 0) { p.vy = -CONFIG.jumpSpeed; p.jumping = true; p.buffer = 0; p.coyote = 0; p.ground = false; p.squash = -1; sfx.jump(); }
  if (!k.j && p.jumping && p.vy < 0) { p.vy *= CONFIG.jumpCut; p.jumping = false; }
  p.vy = Math.min(CONFIG.maxFall, p.vy + CONFIG.gravity * dt);
  if (moveX(p, p.vx * dt)) p.vx = 0;
  const was = p.vy;
  if (moveY(p, p.vy * dt)) { if (was > 0) { if (!p.ground) p.squash = 1; p.ground = true; p.jumping = false; } p.vy = 0; } else p.ground = false;
  p.squash *= 0.85;
  if (p.y > mapH * T + 24) { hurt(true); }
  // coins
  for (const c of coins) if (!c.got && Math.abs(c.x - (p.x + p.w / 2)) < 9 && Math.abs(c.y - (p.y + p.h / 2)) < 11) { c.got = true; score += CONFIG.scoreCoin; sfx.coin(); }
  // enemies patrol: turn at walls and ledges
  for (const e of enemies) {
    if (e.dead) { e.dead += dt; continue; }
    const nx = e.x + e.vx * dt, ahead = e.vx < 0 ? nx : nx + e.w;
    const wall = hitsSolid(nx, e.y, e.w, e.h), ledge = !solidAt(ahead, e.y + e.h + 2);
    if (wall || ledge) e.vx = -e.vx; else e.x = nx;
    if (overlap(p, e)) {
      if (p.vy > 0 && p.y + p.h - e.y < 9) { e.dead = 0.0001; p.vy = -CONFIG.stompBounce; p.jumping = false; score += CONFIG.scoreEnemy; shake = 0.12; sfx.stomp(); }
      else if (invuln <= 0) hurt(false, e.x < p.x ? 1 : -1);
    }
  }
  // spikes (lower half of the tile) and the goal
  const bx0 = Math.floor(p.x / T), bx1 = Math.floor((p.x + p.w - 1) / T), by0 = Math.floor(p.y / T), by1 = Math.floor((p.y + p.h - 1) / T);
  for (let ty = by0; ty <= by1; ty++) for (let tx = bx0; tx <= bx1; tx++) if (tileAt(tx, ty) === '^' && p.y + p.h > ty * T + 8 && invuln <= 0) hurt(true);
  if (overlap(p, { x: flagPos.x + 4, y: flagPos.y, w: 8, h: T * 2 })) finishLevel();
  cam = Math.max(0, Math.min(mapW * T - CONFIG.view.w, p.x + p.w / 2 - CONFIG.view.w / 2));
  hud();
}
function hurt(respawnToo, dir) {
  sfx.hurt(); shake = 0.25; hearts--;
  if (hearts <= 0) { load(level); state = 'playing'; msg('Out of hearts: level restarted'); return; }
  if (respawnToo) respawn(); else { p.vy = -200; p.vx = (dir || 1) * 140; p.ground = false; invuln = CONFIG.invulnerable; }
}
function finishLevel() {
  sfx.clear(); totalTime += elapsed;
  const key = String(level), prev = best[key];
  const isBest = prev === undefined || elapsed < prev;
  if (isBest) { best[key] = +elapsed.toFixed(2); saveBest(); }
  if (level + 1 < LEVELS.length) {
    state = 'clear';
    show('Level ' + (level + 1) + ' clear', 'Time ' + elapsed.toFixed(1) + 's' + (isBest ? ' (new best!)' : ' (best ' + prev.toFixed(1) + 's)') + '. Coins ' + score + '.', 'Next level');
  } else {
    state = 'won';
    show('You win!', 'Total time ' + totalTime.toFixed(1) + 's with ' + score + ' coins.', 'Play again');
  }
}

// ---- drawing ----
function draw() {
  const C = CONFIG.colors, W = CONFIG.view.w, H = CONFIG.view.h;
  const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, C.skyTop); sky.addColorStop(1, C.skyBottom);
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  const sx = shake > 0 ? (Math.random() - 0.5) * 4 : 0, sy = shake > 0 ? (Math.random() - 0.5) * 4 : 0;
  g.save(); g.translate(sx, sy);
  for (let i = 0; i < 6; i++) { const hx = ((i * 96 - cam * 0.25) % (W + 96) + (W + 96)) % (W + 96) - 48; g.fillStyle = i % 2 ? C.hill : C.hill2; g.beginPath(); g.ellipse(hx, H - 30, 62, 46 + (i % 3) * 8, 0, Math.PI, 0); g.fill(); }
  g.translate(-Math.round(cam), 0);
  const x0 = Math.max(0, Math.floor(cam / T)), x1 = Math.min(mapW - 1, Math.ceil((cam + W) / T));
  for (let y = 0; y < mapH; y++) for (let x = x0; x <= x1; x++) {
    const t = map[y][x];
    if (t === '#') { g.fillStyle = (x + y) % 2 ? C.dirt : C.dirt2; g.fillRect(x * T, y * T, T, T); if (tileAt(x, y - 1) !== '#') { g.fillStyle = C.grass; g.fillRect(x * T, y * T, T, 4); } }
    else if (t === '^') { g.fillStyle = C.spike; for (let i = 0; i < 2; i++) { g.beginPath(); g.moveTo(x * T + i * 8, y * T + T); g.lineTo(x * T + i * 8 + 4, y * T + 8); g.lineTo(x * T + i * 8 + 8, y * T + T); g.fill(); } }
  }
  g.fillStyle = '#e2e8f0'; g.fillRect(flagPos.x + 7, flagPos.y, 2, T * 2);
  g.fillStyle = C.flag; g.beginPath(); g.moveTo(flagPos.x + 9, flagPos.y + 1); g.lineTo(flagPos.x + 9 + 11, flagPos.y + 5 + Math.sin(tick * 6) * 1.5); g.lineTo(flagPos.x + 9, flagPos.y + 10); g.fill();
  for (const c of coins) if (!c.got) { const w = Math.abs(Math.cos(tick * 4 + c.x)) * 4 + 1; g.fillStyle = C.coin; g.beginPath(); g.ellipse(c.x, c.y, w, 5, 0, 0, 7); g.fill(); }
  for (const e of enemies) {
    if (e.dead) { if (e.dead < 0.4) { g.fillStyle = C.enemy; g.fillRect(e.x, e.y + e.h - 3, e.w, 3); } continue; }
    g.fillStyle = C.enemy; g.fillRect(e.x, e.y, e.w, e.h - 2); g.fillRect(e.x + (Math.floor(tick * 8) % 2) * 6, e.y + e.h - 2, 6, 2);
    g.fillStyle = '#fff'; g.fillRect(e.x + 2, e.y + 3, 3, 3); g.fillRect(e.x + 7, e.y + 3, 3, 3); g.fillStyle = '#111'; g.fillRect(e.x + 3 + (e.vx > 0 ? 1 : 0), e.y + 4, 1, 2); g.fillRect(e.x + 8 + (e.vx > 0 ? 1 : 0), e.y + 4, 1, 2);
  }
  if (!(invuln > 0 && Math.floor(tick * 20) % 2)) {
    const sq = p.squash * 2, w = p.w - sq, h = p.h + sq, px = p.x + (p.w - w) / 2, py = p.y + (p.h - h);
    g.fillStyle = C.player; g.fillRect(px, py, w, h);
    g.fillStyle = '#fff'; g.fillRect(px + (p.face > 0 ? w - 5 : 1), py + 3, 4, 4); g.fillStyle = '#111'; g.fillRect(px + (p.face > 0 ? w - 3 : 1), py + 4, 2, 2);
  }
  g.restore();
}

// ---- UI ----
function hud() { ui.level.textContent = String(level + 1); ui.score.textContent = String(score); ui.time.textContent = elapsed.toFixed(1); ui.hearts.textContent = '♥'.repeat(Math.max(0, hearts)) || '0'; ui.hearts.setAttribute('aria-label', hearts + ' hearts'); }
function msg(t) { ui.msg.textContent = t; }
function show(title, text, btn) { ui.title.textContent = title; ui.msg.textContent = text; ui.start.textContent = btn; ui.overlay.hidden = false; if (!navigator.userActivation || navigator.userActivation.hasBeenActive) ui.start.focus({ preventScroll: true }); }   // focusing before any tap is blocked in sandboxed frames
function hide() { ui.overlay.hidden = true; }
function begin() {
  if (state === 'title' || state === 'won') { score = 0; totalTime = 0; load(0); }
  else if (state === 'clear') load(level + 1);
  state = 'playing'; hide(); hud();
  try { if (actx && actx.state === 'suspended') actx.resume(); else if (!actx && !muted) tone(1, 0.01, 'sine', 0.0001); } catch (e) { /* ignore */ }
}
function pause(on) {
  if (on && state === 'playing') { state = 'paused'; ui.pause.textContent = 'Resume'; show('Paused', 'Take a breath.', 'Resume'); }
  else if (!on && state === 'paused') { state = 'playing'; ui.pause.textContent = 'Pause'; hide(); }
}
ui.start.addEventListener('click', () => { if (state === 'paused') pause(false); else begin(); });
ui.pause.addEventListener('click', () => { if (state === 'playing') pause(true); else if (state === 'paused') pause(false); });
ui.mute.addEventListener('click', () => { muted = !muted; ui.mute.textContent = muted ? 'Sound off' : 'Sound on'; ui.mute.setAttribute('aria-pressed', String(muted)); });
addEventListener('blur', () => pause(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });

// keyboard
const KEYS = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'jump', w: 'jump', W: 'jump', ' ': 'jump' };
addEventListener('keydown', (e) => {
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { pause(state === 'playing'); return; }
  const k = KEYS[e.key]; if (!k) return;
  if (state !== 'playing') { if (e.key === ' ' && ui.overlay.hidden === false) return; }
  held[k] = true; e.preventDefault();
});
addEventListener('keyup', (e) => { const k = KEYS[e.key]; if (k) held[k] = false; });
// touch buttons: each pointer is tracked, so left/right + jump work together (multi-touch)
document.querySelectorAll('.pad-btn').forEach((b) => {
  const k = b.dataset.k, on = (v) => (e) => { e.preventDefault(); held[k] = v; b.classList.toggle('on', v); if (v && e.pointerId !== undefined) { try { b.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } } };
  b.addEventListener('pointerdown', on(true)); b.addEventListener('pointerup', on(false)); b.addEventListener('pointercancel', on(false)); b.addEventListener('lostpointercapture', on(false));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});

// main loop: fixed 60 Hz steps, drawn every frame
let last = 0, acc = 0;
function frame(t) {
  const dt = Math.min(0.1, (t - last) / 1000 || 0); last = t; acc += dt;
  while (acc >= 1 / 60) { step(1 / 60); acc -= 1 / 60; }
  draw(); requestAnimationFrame(frame);
}
load(0); hud(); show('Tiny Platformer', 'Reach the flag. Stomp enemies from above, dodge the spikes.', 'Start');
requestAnimationFrame(frame);

// Handy for tests and tinkering in the console: __game.autoplay(true) lets the autopilot play.
window.__game = { get state() { return state; }, get score() { return score; }, get level() { return level + 1; }, get x() { return p.x; }, get y() { return p.y; }, get hearts() { return hearts; }, autoplay(on) { bot = !!on; } };
