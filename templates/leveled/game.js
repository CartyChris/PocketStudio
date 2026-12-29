// A small platformer that plays every level listed in levels/index.json. Change the levels in Level Studio (open a .level.json
// file), or the feel of the game here in FEEL. levels/level-kit.js does the loading, drawing and moving.
'use strict';

const FEEL = {};                     // for example { jump: 380, run: 140, gravity: 1400 }; see LevelKit.FEEL for every name
const VIEW_H = 208;                  // how many pixels of the level fit from top to bottom
const BEST_KEY = 'level-pack-best';

const $ = (id) => document.getElementById(id);
const canvas = $('c'), g = canvas.getContext('2d');
const ui = { level: $('level'), coins: $('coins'), time: $('time'), mute: $('mute'), pause: $('pause'), overlay: $('overlay'), title: $('title'), msg: $('msg'), start: $('start'), sign: $('sign') };

let pack = { title: document.title, levels: [] }, levels = [], at = 0, game = null;
let state = 'loading';               // loading | title | playing | paused | clear | won
let tick = 0, total = 0, coins = 0, muted = false, actx = null, sparks = [];
let best = null;
try { best = Number(localStorage.getItem(BEST_KEY)) || null; } catch (e) { /* the preview keeps nothing */ }

// ----- sound: tiny Web Audio beeps, started by the first tap -----
function tone(f, d, type, vol, slide) {
  if (muted) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), a = actx.createGain(), t = actx.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
    a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(a); a.connect(actx.destination); o.start(t); o.stop(t + d + 0.02);
  } catch (e) { /* sound is optional */ }
}
const SOUND = {
  jump: () => tone(300, 0.14, 'square', 0.04, 360), coin: () => { tone(988, 0.07, 'square', 0.04); setTimeout(() => tone(1319, 0.12, 'square', 0.04), 60); },
  stomp: () => tone(200, 0.12, 'sawtooth', 0.06, -90), hurt: () => tone(180, 0.3, 'sawtooth', 0.07, -120), back: () => tone(420, 0.1, 'triangle', 0.05),
  door: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.15, 'triangle', 0.06), i * 90))
};

// ----- buttons -----
const held = { left: false, right: false, up: false, down: false, jump: false };
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'jump', KeyZ: 'jump', KeyK: 'jump' };
const release = () => { for (const k in held) held[k] = false; document.querySelectorAll('.pad-btn.on').forEach((b) => b.classList.remove('on')); };
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'KeyP' || e.code === 'Escape') { pause(state === 'playing'); return; }
  const k = KEYS[e.code]; if (!k || state !== 'playing') return;
  held[k] = true; e.preventDefault();
});
addEventListener('keyup', (e) => { const k = KEYS[e.code]; if (k) held[k] = false; });
document.querySelectorAll('.pad-btn').forEach((b) => {
  const on = (v) => (e) => { e.preventDefault(); held[b.dataset.k] = v; b.classList.toggle('on', v); if (v) { try { b.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ } } };
  b.addEventListener('pointerdown', on(true)); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, on(false));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});
function buttons() {
  const k = Object.assign({}, held);
  for (const p of (navigator.getGamepads ? navigator.getGamepads() : [])) {
    if (!p) continue; const b = (i) => !!(p.buttons[i] && p.buttons[i].pressed), x = p.axes[0] || 0, y = p.axes[1] || 0;
    k.left = k.left || b(14) || x < -0.4; k.right = k.right || b(15) || x > 0.4; k.up = k.up || b(12) || y < -0.5; k.down = k.down || b(13) || y > 0.5; k.jump = k.jump || b(0) || b(1);
  }
  return k;
}

// ----- the game -----
function begin(n) { at = n; game = LevelKit.play(levels[n], FEEL); sparks = []; state = 'playing'; ui.overlay.hidden = true; ui.pause.textContent = 'Pause'; canvas.setAttribute('aria-label', levels[n].name); release(); hud(); }
function show(title, text, button) { ui.title.textContent = title; ui.msg.textContent = text; ui.start.textContent = button; ui.start.disabled = false; ui.overlay.hidden = false; ui.sign.hidden = true; release(); }
function pause(on) {
  if (on && state === 'playing') { state = 'paused'; ui.pause.textContent = 'Resume'; show('Paused', levels[at].name, 'Resume'); }
  else if (!on && state === 'paused') { state = 'playing'; ui.pause.textContent = 'Pause'; ui.overlay.hidden = true; }
}
/** A door with a "to" goes to the level with that name; any other door goes to the next one. */
function nextLevel() { const to = game.exit.toLowerCase(), i = to ? levels.findIndex((l, n) => l.name.toLowerCase() === to || pack.levels[n].toLowerCase().endsWith('/' + to + '.level.json')) : -1; return i >= 0 ? i : at + 1; }
function finish() {
  total += game.time; coins += game.got;
  if (nextLevel() < levels.length) { state = 'clear'; show(levels[at].name + ' done', 'Time ' + game.time.toFixed(1) + ' s, coins ' + game.got + ' of ' + game.total + '.', 'Next level'); return; }
  state = 'won'; const record = best === null || total < best, old = best;
  if (record) { best = Number(total.toFixed(2)); try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) { /* the preview keeps nothing */ } }
  show('You made it', 'Total time ' + total.toFixed(1) + ' s with ' + coins + ' coins. ' + (record ? 'That is the best time so far.' : 'Best time ' + old.toFixed(1) + ' s.'), 'Play again');
}
ui.start.addEventListener('click', () => {
  if (state === 'paused') pause(false);
  else if (state === 'clear') begin(nextLevel());
  else if (state === 'title' || state === 'won') { total = 0; coins = 0; begin(0); }
  tone(1, 0.01, 'sine', 0.0001);     // phones allow sound only after a tap
});
ui.pause.addEventListener('click', () => { pause(state === 'playing'); ui.pause.blur(); });
ui.mute.addEventListener('click', () => { muted = !muted; ui.mute.textContent = muted ? 'Sound off' : 'Sound on'; ui.mute.setAttribute('aria-pressed', String(muted)); ui.mute.blur(); });
addEventListener('blur', () => pause(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });

let shown = '';
function hud() {
  const now = (at + 1) + '|' + game.got + '/' + game.total + '|' + game.time.toFixed(1) + '|' + game.sign; if (now === shown) return; shown = now;
  ui.level.textContent = at + 1 + '/' + levels.length; ui.coins.textContent = game.got + '/' + game.total; ui.time.textContent = game.time.toFixed(1);
  if (ui.sign.textContent !== game.sign) ui.sign.textContent = game.sign; ui.sign.hidden = !game.sign;
}
function step(dt) {
  tick += dt;
  for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 500 * dt; s.life -= dt; } sparks = sparks.filter((s) => s.life > 0);
  if (state !== 'playing') return;
  for (const e of LevelKit.step(game, buttons(), dt)) {
    if (SOUND[e]) SOUND[e]();
    const p = game.player, color = { coin: '#ffe066', stomp: '#ff8f6b', hurt: '#ffffff' }[e];
    if (color) for (let i = 0; i < 8; i++) sparks.push({ x: p.x + p.w / 2, y: p.y + p.h / 2, vx: Math.cos(i * 0.8) * 70, vy: Math.sin(i * 0.8) * 70 - 60, life: 0.4, color });
  }
  hud(); if (game.state === 'won') finish();
}

// ----- drawing -----
function eyes(x, y, w, face) { g.fillStyle = '#fff'; const e = face > 0 ? x + w - 7 : x + 1; g.fillRect(e, y + 4, 2, 4); g.fillRect(e + 4, y + 4, 2, 4); g.fillStyle = '#10152a'; g.fillRect(e + (face > 0 ? 1 : 0), y + 5, 1, 2); g.fillRect(e + 4 + (face > 0 ? 1 : 0), y + 5, 1, 2); }
function drawPlayer(p) {
  const x = Math.round(p.x), y = Math.round(p.y), w = Math.round(p.w), h = Math.round(p.h), moving = Math.abs(p.vx) > 10 || (p.climbing && p.vy), leg = moving && (p.ground || p.climbing || game.level.mode === 'topdown') ? Math.floor(tick * 12) % 2 : p.ground ? -1 : 1;
  g.fillStyle = '#10152a'; g.fillRect(x, y - 1, w, h); g.fillRect(x - 1, y, w + 2, h - 3);
  g.fillStyle = '#ff9f43'; g.fillRect(x, y, w, h - 4); g.fillStyle = '#ffc27a'; g.fillRect(x + 1, y, w - 2, 1);
  g.fillStyle = '#2f6fde'; g.fillRect(x, y + h - 6, w, 3);
  g.fillStyle = '#10152a'; g.fillRect(x + 1, y + h - 3, 3, leg === 0 ? 2 : 3); g.fillRect(x + w - 4, y + h - 3, 3, leg === 1 ? 2 : 3);
  eyes(x, y, w, p.face);
}
function drawFoe(e) { const x = Math.round(e.x), y = Math.round(e.y), w = e.w, h = e.h, s = Math.floor(tick * 6) % 2; g.fillStyle = '#10152a'; g.fillRect(x - 1, y, w + 2, h); g.fillStyle = '#b84bd6'; g.fillRect(x, y + 1, w, h - 3); g.fillStyle = '#d98cf0'; g.fillRect(x + 1, y + 1, w - 2, 1); g.fillStyle = '#10152a'; g.fillRect(x + (s ? 1 : 3), y + h - 2, 2, 2); g.fillRect(x + w - (s ? 5 : 3), y + h - 2, 2, 2); eyes(x, y - 1, w, e.speed > 0 ? 1 : -1); }
/** Objects that have no tile of their own are drawn here, so a level looks right even without decoration. */
function drawThings(T) {
  const l = game.level, bare = (o) => !LevelKit.tileAt(l, 'main', o.x, o.y) && !LevelKit.tileAt(l, 'background', o.x, o.y);
  for (const d of game.doors) if (bare(d.object)) { g.fillStyle = '#10152a'; g.fillRect(d.x + 1, d.y - T / 2, T - 2, T * 1.5); g.fillStyle = '#ffd84d'; g.fillRect(d.x + 3, d.y - T / 2 + 2, T - 6, T * 1.5 - 2); }
  for (const s of game.signs) if (bare(s.object)) { g.fillStyle = '#6b4423'; g.fillRect(s.x + T / 2 - 1, s.y + T / 2, 2, T / 2); g.fillStyle = '#dca468'; g.fillRect(s.x + 2, s.y + 3, T - 4, T / 2 - 1); }
  for (const c of game.coins) if (!c.gone) { const w = Math.abs(Math.cos(tick * 3 + c.x)) * T * 0.3 + 1; g.fillStyle = '#ffd84d'; g.beginPath(); g.ellipse(c.x + T / 2, c.y + T / 2, w, T * 0.34, 0, 0, 7); g.fill(); g.strokeStyle = '#8f5a10'; g.stroke(); }
}
function draw() {
  const stage = canvas.parentElement, sw = stage.clientWidth, sh = stage.clientHeight; if (!sw || !sh) return;
  // A whole number of level pixels, with at least 240 across so a tall phone still sees what is coming.
  const scale = Math.min(sh / VIEW_H, sw / 240), w = Math.ceil(sw / scale), h = Math.ceil(sh / scale);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if (!game) return;
  const cam = LevelKit.camera(game, w, h); cam.x = Math.round(cam.x); cam.y = Math.round(cam.y);
  g.fillStyle = game.level.background; g.fillRect(0, 0, w, h);
  LevelKit.draw(g, game.level, cam, 'back', game.taken);
  g.save(); g.translate(-cam.x, -cam.y);
  drawThings(game.size); for (const e of game.foes) if (!e.gone) drawFoe(e);
  if (game.state !== 'dead') drawPlayer(game.player);
  for (const s of sparks) { g.fillStyle = s.color; g.fillRect(Math.round(s.x), Math.round(s.y), 2, 2); }
  g.restore();
  LevelKit.draw(g, game.level, cam, 'front', game.taken);
}
let last = 0, rest = 0;
function frame(t) { rest += Math.min(0.1, (t - last) / 1000 || 0); last = t; while (rest >= 1 / 60) { step(1 / 60); rest -= 1 / 60; } draw(); requestAnimationFrame(frame); }

fetch('levels/index.json').then((r) => r.json()).then((p) => { pack = p; return Promise.all(p.levels.map(LevelKit.load)); }).then((list) => {
  levels = list; game = LevelKit.play(levels[0], FEEL); state = 'title'; hud(); ui.sign.hidden = true;
  show(pack.title, levels.length === 1 ? 'Reach the door.' : 'Reach the door in each of the ' + levels.length + ' levels.' + (best ? ' Best time ' + best.toFixed(1) + ' s.' : ''), 'Start');
}).catch((e) => { ui.title.textContent = 'The levels did not load'; ui.msg.textContent = e.message + ' Games with level files need a web server: run this in PocketStudio or put the folder online.'; });
requestAnimationFrame(frame);

// Handy for tests and tinkering in the console.
window.__game = { get state() { return state; }, get level() { return at + 1; }, get levels() { return levels.length; }, get x() { return game ? game.player.x : 0; }, get y() { return game ? game.player.y : 0; }, get coins() { return game ? game.got : 0; }, get play() { return game; } };
