// The screen, the buttons and the saved game. The rules are in game.js.
import { FLOORS, MONSTERS, PALETTE, SIGHT } from './config.js';
import { newGame, act, look, stepTowards, foeAt, score, lastFloor } from './game.js';
import { WALL, at } from './map.js';
import { dailySeed, newSeed } from './random.js';
import { sprite } from './sprites.js';
import { play, sound } from './sound.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c'), g2 = canvas.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const RUN = 'deep-below.run', BEST = 'deep-below.best';
const read = (k, other) => { try { return JSON.parse(localStorage.getItem(k)) ?? other; } catch { return other; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage is off: the run lasts until the page closes */ } };

let game = null, view = new Set(), playing = false;
let walk = null;                      // where a tap sent the hero
let floats = [], flash = null, slide = null, tile = 32;

/* ----- one turn ----- */
function turn(what) {
  if (!playing || !game) return false;
  const from = { x: game.hero.x, y: game.hero.y }, floor = game.floor, events = act(game, what);
  if (!events.length && !what.wait && !what.use) return false;
  view = look(game);
  slide = floor === game.floor && !calm.matches ? { from, t: performance.now() } : null;
  const said = [];
  for (const e of events) {
    if (e.t !== 'step') play(e.t); else if (events.length === 1) play('step');
    const float = (text, color) => floats.push({ x: e.x, y: e.y, text, color, t: performance.now() });
    if (e.t === 'hit') float('-' + e.n, '#fde68a');
    if (e.t === 'ouch') { float('-' + e.n, '#fca5a5'); }
    if (e.t === 'heal') { float('+' + e.n, '#bef264'); said.push('You feel better.'); }
    if (e.t === 'shot' || e.t === 'boom') flash = { ...e, at: performance.now() };
    if (e.t === 'kill') said.push(MONSTERS[e.kind].name + ' defeated.');
    if (e.t === 'split') said.push('The slime splits in two.');
    if (e.t === 'item') said.push(e.kind === 'gold' ? '+' + e.n + ' gold.' : e.name + (e.kind === 'sword' ? ': attack up.' : e.kind === 'shield' ? ': armour up.' : e.kind === 'heart' ? ': full health and more of it.' : ' picked up.'));
    if (e.t === 'floor') said.push(lastFloor(game) ? 'The last floor. The Ember glows somewhere here.' : 'Floor ' + game.floor + '. You catch your breath.');
    if (e.t === 'blink') said.push('The walls blur, and you are elsewhere.');
  }
  if (game.foes.some((m) => m.aim && view.has(m.y * game.map.w + m.x))) said.push('A spitter takes aim. Leave the red line.');
  if (said.length) $('log').textContent = said.slice(-2).join(' ');
  if (game.over) finish(); else write(RUN, game);
  hud(); draw();
  return true;
}
function finish() {
  playing = false; walk = null; write(RUN, null);
  const mine = { score: score(game), floor: game.floor, seed: game.seed, won: game.over === 'won' }, list = read(BEST, []);
  const top = [...(Array.isArray(list) ? list : []), mine].sort((a, b) => b.score - a.score).slice(0, 5);
  write(BEST, top);
  setTimeout(() => showEnd(mine, top), calm.matches ? 0 : 700);
}

/* ----- numbers and buttons ----- */
function hud() {
  if (!game) return;
  const h = game.hero;
  $('lifeBar').style.transform = 'scaleX(' + h.hp / h.max + ')'; $('lifeText').textContent = h.hp + ' / ' + h.max;
  $('life').setAttribute('aria-label', 'Health ' + h.hp + ' of ' + h.max);
  $('floor').textContent = game.floor + '/' + FLOORS; $('gold').textContent = game.gold; $('attack').textContent = h.attack; $('armour').textContent = h.armour;
  for (const k of ['potion', 'bomb', 'blink']) { $(k + 's').textContent = h[k + 's']; document.querySelector('[data-use=' + k + ']').disabled = !h[k + 's']; }
}
function begin(seed) { game = newGame(seed); $('log').textContent = 'Find the way down. The Ember lies on floor ' + FLOORS + '.'; write(RUN, game); resume(); }
function resume() { view = look(game); playing = true; walk = null; $('screen').hidden = true; document.querySelector('.game').inert = false; hud(); size(); canvas.focus({ preventScroll: true }); }

function screen(title, text, choices, facts) {
  playing = false; walk = null;
  $('screenTitle').textContent = title; $('screenText').textContent = text;
  $('choices').replaceChildren(...choices.filter(Boolean).map(([label, run]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = run; return b; }));
  $('facts').hidden = !facts;
  $('facts').replaceChildren(...(facts || []).flatMap(([k, v]) => { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; return [a, b]; }));
  $('screen').hidden = false; document.querySelector('.game').inert = true; $('choices').firstChild.focus({ preventScroll: true });
}
function showTitle() {
  const saved = game && !game.over ? game : read(RUN, null), list = read(BEST, []), best = Array.isArray(list) && list[0];
  screen('Deep Below', 'Six dark floors, one lantern. Bring back the Ember.' + (best ? ' Your best score is ' + best.score + '.' : ''), [
    saved?.map && !saved.over && ['Go on, floor ' + saved.floor, () => { game = saved; resume(); }],
    ['New dungeon', () => begin($('seed').value.trim() || newSeed())],
    ['Dungeon of the day', () => begin(dailySeed())],
    ['Sound is ' + (sound.on ? 'on' : 'off'), (e) => { sound.on = !sound.on; e.target.textContent = 'Sound is ' + (sound.on ? 'on' : 'off'); }]
  ]);
}
function showEnd(mine, top) {
  const won = mine.won, again = game.seed;
  screen(won ? 'You found the Ember' : 'Lost in the dark', won ? 'Its light leads you all the way up.' : game.killer + ' got you on floor ' + game.floor + '.', [
    ['New dungeon', () => begin($('seed').value.trim() || newSeed())], ['Same dungeon again', () => begin(again)], ['Dungeon of the day', () => begin(dailySeed())]
  ], [['Score', mine.score + (top[0].score === mine.score ? ', your best' : '')], ['Floor', game.floor + ' of ' + FLOORS], ['Defeated', game.kills], ['Gold', game.gold], ['Turns', game.turn], ['Dungeon', game.seed], ['Best scores', top.map((b) => b.score).join(', ')]]);
}

/* ----- drawing ----- */
function size() {
  const r = $('stage').getBoundingClientRect(), dpr = Math.min(3, devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(r.width * dpr)); canvas.height = Math.max(1, Math.round(r.height * dpr));
  tile = Math.max(24, Math.min(64, Math.floor(Math.min(r.width / 11, r.height / 9))));
  g2.setTransform(dpr, 0, 0, dpr, 0, 0); g2.imageSmoothingEnabled = false;
  draw();
}
/** Where the hero is drawn: halfway between two places for a moment after each step. */
function eye() {
  const h = game.hero; let k = 1;
  if (slide) { k = Math.min(1, (performance.now() - slide.t) / 90); if (k >= 1) slide = null; }
  return k < 1 ? { x: slide.from.x + (h.x - slide.from.x) * k, y: slide.from.y + (h.y - slide.from.y) * k } : { x: h.x, y: h.y };
}
function draw() {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  g2.fillStyle = '#0a0710'; g2.fillRect(0, 0, W, H);
  if (!game) return;
  const e = eye(), ox = Math.round(W / 2 - (e.x + .5) * tile), oy = Math.round(H / 2 - (e.y + .5) * tile), { map } = game;
  const [wall, ground] = PALETTE[(game.floor - 1) % PALETTE.length], now = performance.now();
  const X = (x) => ox + x * tile, Y = (y) => oy + y * tile;
  const put = (name, x, y) => g2.drawImage(sprite(name), X(x), Y(y), tile, tile);
  for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
    const k = y * map.w + x; if (!game.seen[k]) continue;
    if (X(x) > W || Y(y) > H || X(x) < -tile || Y(y) < -tile) continue;
    const lit = view.has(k), solid = at(map, x, y) === WALL;
    g2.fillStyle = solid ? wall : ground; g2.fillRect(X(x), Y(y), tile, tile);
    if (solid) { if (at(map, x, y + 1) !== WALL && y + 1 < map.h) { g2.fillStyle = 'rgba(0,0,0,.35)'; g2.fillRect(X(x), Y(y) + tile * .7, tile, tile * .3); g2.fillStyle = 'rgba(255,255,255,.12)'; g2.fillRect(X(x), Y(y), tile, 2); } }
    else if ((x * 7 + y * 13) % 5 === 0) { g2.fillStyle = 'rgba(255,255,255,.06)'; g2.fillRect(X(x) + tile * .3, Y(y) + tile * .55, tile * .2, tile * .1); }
    const far = Math.hypot(x - e.x, y - e.y) / SIGHT;
    g2.fillStyle = lit ? 'rgba(251,191,36,' + Math.max(0, .13 - far * .13) + ')' : 'rgba(10,7,16,.62)'; g2.fillRect(X(x), Y(y), tile, tile);
    if (lit && far > .5) { g2.fillStyle = 'rgba(10,7,16,' + (far - .5) * .7 + ')'; g2.fillRect(X(x), Y(y), tile, tile); }
  }
  const seen = (p) => game.seen[p.y * map.w + p.x], lit = (p) => view.has(p.y * map.w + p.x);
  if (seen(map.stairs)) put(lastFloor(game) ? 'ember' : 'stairs', map.stairs.x, map.stairs.y);
  for (const it of game.items) if (seen(it)) { g2.globalAlpha = lit(it) ? 1 : .5; put(it.kind, it.x, it.y); g2.globalAlpha = 1; }
  if (walk) { g2.strokeStyle = 'rgba(251,191,36,.8)'; g2.lineWidth = 2; g2.strokeRect(X(walk.x) + 4, Y(walk.y) + 4, tile - 8, tile - 8); }
  for (const m of game.foes) {
    if (!lit(m)) continue;
    if (m.aim) {                                          // the red line: this is where the shot will go
      g2.fillStyle = 'rgba(239,68,68,.35)';
      for (let i = 1, x = m.x + m.aim[0], y = m.y + m.aim[1]; i <= 8 && at(map, x, y) !== WALL; i++, x += m.aim[0], y += m.aim[1]) g2.fillRect(X(x) + 2, Y(y) + 2, tile - 4, tile - 4);
    }
    put(m.kind, m.x, m.y);
    if (m.hp < m.max) { g2.fillStyle = '#000'; g2.fillRect(X(m.x) + 3, Y(m.y) - 4, tile - 6, 4); g2.fillStyle = '#f87171'; g2.fillRect(X(m.x) + 3, Y(m.y) - 4, (tile - 6) * m.hp / m.max, 4); }
    if (!m.awake || (m.kind === 'guard' && !m.tired)) { g2.fillStyle = '#f4ecd8'; g2.font = '700 ' + Math.round(tile * .3) + 'px system-ui'; g2.textAlign = 'center'; g2.fillText(m.awake ? '…' : 'z', X(m.x) + tile * .85, Y(m.y) + tile * .15); }
  }
  put('hero', e.x, e.y);
  if (flash) {
    const age = now - flash.at;
    if (age > 220) flash = null;
    else if (flash.t === 'shot') { g2.strokeStyle = '#fb923c'; g2.lineWidth = 4; g2.beginPath(); g2.moveTo(X(flash.x + .5), Y(flash.y + .5)); g2.lineTo(X(flash.tx + .5), Y(flash.ty + .5)); g2.stroke(); }
    else { g2.fillStyle = 'rgba(251,146,60,' + (.6 - age / 400) + ')'; g2.beginPath(); g2.arc(X(flash.x + .5), Y(flash.y + .5), tile * (calm.matches ? 2.4 : 1 + age / 150), 0, 7); g2.fill(); }
  }
  g2.textAlign = 'center'; g2.font = '800 ' + Math.round(tile * .5) + 'px system-ui';
  floats = floats.filter((f) => now - f.t < 700);
  for (const f of floats) { const y = Y(f.y) - (calm.matches ? 4 : (now - f.t) / 25); g2.strokeStyle = '#000'; g2.lineWidth = 3; g2.strokeText(f.text, X(f.x + .5), y); g2.fillStyle = f.color; g2.fillText(f.text, X(f.x + .5), y); }
}

/* ----- the clock: walking on after a tap, and small movements ----- */
let lastWalk = 0;
function frame(now) {
  pad(now);
  if (walk && playing && now - lastWalk > 85) {
    lastWalk = now;
    const hp = game.hero.hp, known = game.foes.filter((m) => view.has(m.y * game.map.w + m.x)).length, floor = game.floor;
    const step = stepTowards(game, walk.x, walk.y);
    if (!step || !turn({ move: step })) { if (!step && (walk.x !== game.hero.x || walk.y !== game.hero.y)) $('log').textContent = 'No free way there.'; walk = null; draw(); }
    // Stop when something new comes into sight, bites, or the floor changes.
    else if (game.hero.hp < hp || game.floor !== floor || game.foes.filter((m) => view.has(m.y * game.map.w + m.x)).length > known) walk = null;
  }
  if (slide || flash || floats.length) draw();
  requestAnimationFrame(frame);
}

/* ----- input ----- */
const KEYS = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
addEventListener('keydown', (e) => {
  if (!playing || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase(), button = document.activeElement?.tagName === 'BUTTON';
  if (KEYS[k]) { walk = null; turn({ move: KEYS[k] }); }
  else if (k === ' ' && !button || k === '.') { walk = null; turn({ wait: true }); }
  else if (k === '1' || k === '2' || k === '3') { walk = null; turn({ use: ['potion', 'bomb', 'blink'][k - 1] }); }
  else if (k === 'escape') showTitle(); else return;
  e.preventDefault();
});
let down = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointercancel', () => { down = null; });
canvas.addEventListener('pointerup', (e) => {
  if (!down || !playing) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y; down = null;
  if (Math.hypot(dx, dy) > 24) { walk = null; turn({ move: Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)] }); return; }   // a swipe is one step
  const r = canvas.getBoundingClientRect(), h = game.hero;
  const x = Math.floor((e.clientX - r.left - r.width / 2) / tile + .5) + h.x, y = Math.floor((e.clientY - r.top - r.height / 2) / tile + .5) + h.y;
  if (walk) { walk = null; draw(); return; }                       // a tap while walking stops
  if (x === h.x && y === h.y) { turn({ wait: true }); return; }
  if (Math.abs(x - h.x) + Math.abs(y - h.y) === 1) { turn({ move: [x - h.x, y - h.y] }); return; }
  if (at(game.map, x, y) !== WALL && game.seen[y * game.map.w + x] && !foeAt(game, x, y)) { walk = { x, y }; draw(); }
});
document.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => { walk = null; canvas.focus({ preventScroll: true }); if (b.dataset.use === 'potion' && game.hero.hp >= game.hero.max) { $('log').textContent = 'You are not hurt.'; return; } turn({ use: b.dataset.use }); }));
$('wait').addEventListener('click', () => { walk = null; canvas.focus({ preventScroll: true }); turn({ wait: true }); });
$('menu').addEventListener('click', showTitle);
$('seed').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); begin(e.target.value.trim() || newSeed()); } });

let padAt = 0, padWas = '';
function pad(now) {
  let p = null; try { p = [...(navigator.getGamepads?.() || [])].find(Boolean); } catch { /* not allowed here */ }
  if (!p) return;
  const b = (i) => p.buttons[i]?.pressed, ax = p.axes[0] || 0, ay = p.axes[1] || 0;
  const what = b(12) || ay < -.6 ? 'arrowup' : b(13) || ay > .6 ? 'arrowdown' : b(14) || ax < -.6 ? 'arrowleft' : b(15) || ax > .6 ? 'arrowright' : b(0) ? 'wait' : b(2) ? 'potion' : b(1) ? 'bomb' : b(3) ? 'blink' : b(9) ? 'menu' : '';
  const fresh = what !== padWas; padWas = what;
  if (!what || (!fresh && (!KEYS[what] || now - padAt < 180))) return;
  padAt = now;
  if (!playing) { if (fresh && what === 'wait') $('choices').firstChild?.click(); return; }
  walk = null;
  if (KEYS[what]) turn({ move: KEYS[what] }); else if (what === 'wait') turn({ wait: true }); else if (what === 'menu') showTitle(); else turn({ use: what });
}

/* ----- start ----- */
for (const [kind, m] of Object.entries(MONSTERS)) {
  const li = document.createElement('li'), c = document.createElement('canvas'), p = document.createElement('span');
  c.width = c.height = 8; c.getContext('2d').drawImage(sprite(kind), 0, 0); p.textContent = m.name + '. ' + m.tip;
  li.append(c, p); $('beasts').append(li);
}
new ResizeObserver(size).observe($('stage'));
showTitle(); requestAnimationFrame(frame);

// Read-only hook for automated tests.
window.__game = { get playing() { return playing; }, get turn() { return game?.turn ?? 0; }, get floor() { return game?.floor ?? 0; }, get seed() { return game?.seed; }, get hero() { return game && { ...game.hero }; } };
