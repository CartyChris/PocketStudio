// Buttons, keys and the clock. The rules are in game.js, the drawing in view.js.
import { GRID, TOWERS, FOES, WAVES } from './config.js';
import { newGame, step, startWave, build, upgrade, sell, upgradePrice, sellPrice, towerAt, canBuild, stats, waveList, isPath } from './game.js';
import { draw, layout } from './view.js';

const $ = (id) => document.getElementById(id), canvas = $('c'), g = canvas.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)');
const KEY = 'hold-the-hill.v1', SPEEDS = [1, 2, 4], STEP = 1 / 60, KINDS = Object.keys(TOWERS);
const ui = { cursor: null, preview: 'sling', sparks: [], calm: calm.matches };
let game = load() || newGame(), speed = 0, left = 0, last = performance.now(), muted = false, warned = false;

/* The game is saved between waves. Come back later and the hill is as you left it. */
function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.phase === 'build' && Array.isArray(s.towers) && s.towers.every((t) => TOWERS[t.kind]?.levels[t.level] && !isPath(t.x, t.y)) && s.wave + s.towers.length > 0 ? { ...newGame(), ...s, foes: [], shots: [], queue: [] } : null; } catch { return null; } }
function save() { try { if (game.phase === 'build') localStorage.setItem(KEY, JSON.stringify(game)); else if (game.phase !== 'wave') localStorage.removeItem(KEY); } catch { /* storage is off */ } }

/* ----- sound: short notes, made here ----- */
let audio = null; const lastPlayed = {};
function note(name) {
  const n = { shoot: [420, 180, .05, 'triangle', .03], lob: [150, 70, .15, 'sine', .08], boom: [110, 35, .28, 'sawtooth', .07], kill: [500, 760, .07, 'square', .025], leak: [200, 70, .35, 'sawtooth', .1], clear: [440, 880, .3, 'triangle', .08], won: [440, 1320, .8, 'triangle', .1], lost: [260, 55, .9, 'sawtooth', .09], build: [260, 390, .1, 'triangle', .08] }[name];
  if (!n || muted || !audio || performance.now() - (lastPlayed[name] || 0) < 60) return; lastPlayed[name] = performance.now();
  const [from, to, len, type, vol] = n, t = audio.currentTime, o = audio.createOscillator(), v = audio.createGain(); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len); v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.0001, t + len); o.connect(v).connect(audio.destination); o.start(t); o.stop(t + len);
}
const wake = () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { audio = null; } };
addEventListener('pointerdown', wake); addEventListener('keydown', wake);

/* ----- what the buttons do ----- */
function place(kind) {
  ui.preview = kind; const c = ui.cursor;
  if (!c || !canBuild(game, c.x, c.y)) { panel(); $('info').textContent = c && isPath(c.x, c.y) ? 'That is the path. Pick a green square.' : 'Tap a free green square first, then a tower.'; return; }
  if (build(game, kind, c.x, c.y)) { note('build'); save(); } else { panel(); $('info').textContent = TOWERS[kind].name + ' costs ' + TOWERS[kind].levels[0].price + ' gold. You have ' + game.gold + '.'; return; }
  panel();
}
const here = () => ui.cursor && towerAt(game, ui.cursor.x, ui.cursor.y);
function better() { const t = here(); if (t && upgrade(game, t)) { note('build'); save(); panel(); } }
function remove() { const t = here(); if (t) { sell(game, t); note('lob'); save(); panel(); } }
function go() { if (startWave(game)) { warned = false; panel(); } }
function faster() { speed = (speed + 1) % SPEEDS.length; $('speed').textContent = SPEEDS[speed] + '×'; }
function restart() { game = newGame(); ui.sparks = []; ui.cursor = null; try { localStorage.removeItem(KEY); } catch { /* storage is off */ } $('over').hidden = true; panel(); }

/* ----- the panel ----- */
const names = (n) => waveList(n).reduce((all, [k, c]) => { const e = all.find((x) => x[0] === k); if (e) e[1] += c; else all.push([k, c]); return all; }, []).map(([k, c]) => c + ' ' + FOES[k].name.toLowerCase() + (c > 1 && !/s$/.test(FOES[k].name) ? 's' : '')).join(', ');
for (const kind of KINDS) {
  const b = document.createElement('button'), dot = document.createElement('i'), n = document.createElement('span'), p = document.createElement('b'); b.type = 'button'; b.dataset.kind = kind; dot.style.background = TOWERS[kind].color; n.textContent = TOWERS[kind].name; p.textContent = TOWERS[kind].levels[0].price; b.append(dot, n, p); b.title = TOWERS[kind].text; b.onclick = () => place(kind);
  b.addEventListener('pointerenter', () => { ui.preview = kind; }); $('shop').append(b);
}
function numbers() {
  $('gold').textContent = game.gold; $('lives').textContent = game.lives; $('wave').textContent = game.wave + (game.endless ? '' : '/' + WAVES.length);
  document.querySelectorAll('[data-kind]').forEach((b) => { b.style.opacity = game.gold < TOWERS[b.dataset.kind].levels[0].price ? .6 : 1; });
  const t = here(), p = t && upgradePrice(t); $('up').disabled = !t || p === null || game.gold < p;
}
function panel() {
  const t = here(); $('shop').hidden = !!t; $('tower').hidden = !t;
  if (t) { const p = upgradePrice(t), s = stats(t); $('info').textContent = TOWERS[t.kind].name + ', level ' + (t.level + 1) + '. Damage ' + s.damage + ', range ' + s.range + (s.slow ? ', slows by ' + Math.round(s.slow * 100) + '%' : '') + '. ' + TOWERS[t.kind].text; $('up').textContent = p === null ? 'Best level' : 'Upgrade, ' + p + ' gold'; $('sell').textContent = 'Sell for ' + sellPrice(t); }
  else if (game.phase === 'build') $('info').textContent = (game.towers.length ? '' : 'Tap a green square, then a tower. ') + 'Next: ' + names(game.wave + 1) + '.';
  else if (game.phase === 'wave') $('info').textContent = 'Wave ' + game.wave + ': ' + names(game.wave) + '.';
  $('go').textContent = game.phase === 'wave' ? 'Wave ' + game.wave + ' is coming' : 'Start wave ' + (game.wave + 1); $('go').disabled = game.phase !== 'build'; numbers();
}
function over(title, text, go) { $('overTitle').textContent = title; $('overText').textContent = text; $('overGo').hidden = !go; $('overGo').textContent = go || ''; $('over').hidden = false; (go ? $('overGo') : $('overNew')).focus({ preventScroll: true }); }
$('go').onclick = go; $('speed').onclick = faster; $('up').onclick = better; $('sell').onclick = remove; $('overNew').onclick = restart;
$('overGo').onclick = () => { game.endless = true; game.phase = 'build'; $('over').hidden = true; save(); panel(); };
$('again').onclick = () => { if (!warned && game.wave) { warned = true; $('info').textContent = 'Press Restart again to begin from the first wave.'; return; } warned = false; restart(); };
$('sound').onclick = () => { muted = !muted; $('sound').textContent = muted ? 'Sound off' : 'Sound on'; };

/* ----- map, keys, gamepad ----- */
canvas.addEventListener('pointerdown', (e) => {
  const r = canvas.getBoundingClientRect(), { cell, ox, oy } = layout(r.width, r.height), x = Math.floor((e.clientX - r.left - ox) / cell), y = Math.floor((e.clientY - r.top - oy) / cell);
  ui.cursor = x < 0 || y < 0 || x >= GRID.w || y >= GRID.h ? null : { x, y }; panel(); if (ui.cursor && canBuild(game, x, y)) $('info').textContent = 'Pick a tower for this square.';
});
const move = (dx, dy) => { const c = ui.cursor || { x: 4, y: 4 }; ui.cursor = { x: Math.max(0, Math.min(GRID.w - 1, c.x + dx)), y: Math.max(0, Math.min(GRID.h - 1, c.y + dy)) }; panel(); };
const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !$('over').hidden) return; const button = document.activeElement?.tagName === 'BUTTON', k = e.key.toLowerCase();
  if (ARROWS[e.key]) move(...ARROWS[e.key]); else if (KINDS[+k - 1]) place(KINDS[+k - 1]); else if (k === 'u') better(); else if (k === 'x') remove(); else if (k === 'f') faster(); else if ((k === 'enter' || k === ' ') && !button) go(); else return;
  e.preventDefault();
});
let was = '';
function pad() {
  let p = null; try { p = [...(navigator.getGamepads?.() || [])].find(Boolean); } catch { /* not allowed here */ } if (!p) return;
  const b = (i) => p.buttons[i]?.pressed, now = b(12) ? 'up' : b(13) ? 'down' : b(14) ? 'left' : b(15) ? 'right' : b(0) ? 'a' : b(2) ? 'x' : b(3) ? 'y' : b(5) ? 'fast' : b(9) ? 'go' : ''; if (now === was) return; was = now;
  if (!$('over').hidden) { if (now === 'a') ($('overGo').hidden ? $('overNew') : $('overGo')).click(); return; }
  if (now === 'up') move(0, -1); if (now === 'down') move(0, 1); if (now === 'left') move(-1, 0); if (now === 'right') move(1, 0);
  if (now === 'a') { if (here()) better(); else place(ui.preview); } if (now === 'x') { ui.preview = KINDS[(KINDS.indexOf(ui.preview) + 1) % KINDS.length]; $('info').textContent = TOWERS[ui.preview].name + ', ' + TOWERS[ui.preview].levels[0].price + ' gold. ' + TOWERS[ui.preview].text; } if (now === 'y') remove(); if (now === 'fast') faster(); if (now === 'go') go();
}

/* ----- the clock ----- */
function size() { const d = Math.min(2, devicePixelRatio || 1); canvas.width = Math.max(1, Math.round(canvas.clientWidth * d)); canvas.height = Math.max(1, Math.round(canvas.clientHeight * d)); g.setTransform(d, 0, 0, d, 0, 0); }
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now; pad();
  if (game.phase === 'wave' && !document.hidden) {
    left += dt * SPEEDS[speed];
    while (left >= STEP && game.phase === 'wave') {
      left -= STEP;
      for (const e of step(game, STEP)) {
        note(e.t); if (['boom', 'chill', 'kill', 'leak'].includes(e.t) && ui.sparks.length < 80) ui.sparks.push({ ...e, age: 0, long: e.t === 'kill' ? .7 : .35 });
        if (e.t === 'clear') { save(); panel(); $('info').textContent = 'Wave ' + game.wave + ' is beaten. Next: ' + names(game.wave + 1) + '.'; }
        if (e.t === 'won') { save(); panel(); over('The hill is yours', 'All ' + WAVES.length + ' waves beaten with ' + game.lives + ' lives left.', 'Go on without end'); }
        if (e.t === 'lost') { save(); panel(); over('The hill is lost', 'They broke through in wave ' + game.wave + '. ' + (new Set(game.towers.map((t) => t.kind)).size < 3 ? 'Try mixing more kinds of towers.' : 'Try upgrading where the path passes twice.')); }
      }
    }
    numbers();
  }
  ui.sparks = ui.sparks.filter((s) => (s.age += dt) < s.long);
  draw(g, canvas.clientWidth, canvas.clientHeight, game, ui); requestAnimationFrame(frame);
}
new ResizeObserver(size).observe(canvas); size(); panel(); requestAnimationFrame(frame);

// Read-only hook for automated tests.
window.__game = { get phase() { return game.phase; }, get wave() { return game.wave; }, get gold() { return game.gold; }, get towers() { return game.towers.length; }, get kills() { return game.kills; }, get lives() { return game.lives; }, square: (x, y) => { const { cell, ox, oy } = layout(canvas.clientWidth, canvas.clientHeight); return { x: ox + (x + .5) * cell, y: oy + (y + .5) * cell }; } };
