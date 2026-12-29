// The clock, the controls and the screens. The race itself is in race.js, the drawing in view.js.
import { CARS, TRACKS, LAPS, TOP_SPEED } from './config.js';
import { newRace, step, autopilot, clock, medal, isGhost, ghostTime } from './race.js';
import { pieceAt } from './track.js';
import { draw } from './view.js';
import { sound, wake, hum, note } from './sound.js';

const $ = (id) => document.getElementById(id), canvas = $('c'), g = canvas.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)');
const KEY = 'night-circuit.v1', MEDALS = ['gold', 'silver', 'bronze'], STEP = 1 / 60;
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const pref = { track: TRACKS[saved.track] ? saved.track : 'harbour', car: CARS[saved.car] ? saved.car : 'swift', gas: saved.gas !== false, sound: saved.sound !== false, ghosts: {} };
for (const t in TRACKS) if (isGhost(saved.ghosts?.[t])) pref.ghosts[t] = saved.ghosts[t];
sound.on = pref.sound;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* storage is off: times last until the page closes */ } };

let race = newRace(pref.track, pref.car), state = 'title', count = 0, turn = 0, left = 0, last = performance.now(), braking = false, bigUntil = 0;
const held = new Set();

function start() {
  wake(); race = newRace(pref.track, pref.car, pref.ghosts[pref.track] || null); state = 'count'; count = 3.2; held.clear();
  $('screen').hidden = true; for (const id of ['hud', 'speedBox', 'pads']) $(id).hidden = false; $('game').inert = false; $('pause').focus({ preventScroll: true });
}
function pause() { if (state !== 'race' && state !== 'count') return; race.was = state; state = 'paused'; held.clear(); hum(0, true); show('Paused', 'The night can wait.', 'Drive on'); }
function show(title, text, go, laps) {
  $('title').textContent = title; $('text').textContent = text; $('go').textContent = go; $('laps').hidden = !laps; $('other').hidden = state === 'title'; $('setup').hidden = state !== 'title';
  $('laps').replaceChildren(...(laps || []).map((t) => { const li = document.createElement('li'); li.textContent = clock(t) + (t === Math.min(...laps) ? ', your fastest' : ''); return li; }));
  $('screen').hidden = false; $('game').inert = true; $('go').focus({ preventScroll: true }); menu();
}
function title() { state = 'title'; for (const id of ['hud', 'speedBox', 'pads']) $(id).hidden = true; $('big').textContent = ''; show('Night Circuit', 'Three laps, from daylight into the night.', 'Race'); }
function finish() {
  state = 'done'; hum(0, true); const best = Math.min(...race.laps), m = medal(race.trackId, best), goals = TRACKS[race.trackId].medals;
  if (race.newBest) { pref.ghosts[race.trackId] = race.newBest; save(); }
  const next = m === 0 ? 'Gold. Nobody drives it faster than this.' : (m > 0 ? 'A ' + MEDALS[m] + ' lap. ' : 'No medal yet. ') + 'A lap of ' + clock(goals[m < 0 ? 2 : m - 1]) + ' is ' + MEDALS[m < 0 ? 2 : m - 1] + '.';
  setTimeout(() => { if (state === 'done') show(race.newBest ? 'New best lap' : 'Finished', next + ' Whole race ' + clock(race.time) + '.', 'Race again', race.laps); }, 1600);
}
function say(text, seconds = 1.2) { $('big').textContent = text; bigUntil = performance.now() + seconds * 1000; }

/* ----- the menu ----- */
function menu() {
  const choice = (id, list, kind, extra) => $(id).replaceChildren(...Object.entries(list).map(([k, v]) => {
    const b = document.createElement('button'), n = document.createElement('b'), s = document.createElement('span'); b.type = 'button'; n.textContent = v.name; s.textContent = v.text + extra(k);
    if (v.color) { const i = document.createElement('i'); i.style.background = v.color; n.prepend(i); }
    b.append(n, s); b.setAttribute('aria-pressed', String(pref[kind] === k)); b.onclick = () => { pref[kind] = k; save(); race = newRace(pref.track, pref.car); menu(); }; return b;
  }));
  choice('tracks', TRACKS, 'track', (k) => { const t = pref.ghosts[k]?.time, m = t ? medal(k, t) : -1; return t ? ' Best ' + clock(t) + (m >= 0 ? ', ' + MEDALS[m] : '') + '.' : ''; });
  choice('cars', CARS, 'car', () => '');
  $('gas').textContent = 'Gas: ' + (pref.gas ? 'automatic' : 'by hand'); $('sound').textContent = 'Sound: ' + (pref.sound ? 'on' : 'off');
}
$('go').onclick = () => { if (state === 'paused') { wake(); state = race.was; $('screen').hidden = true; $('game').inert = false; } else start(); };
$('other').onclick = title; $('pause').onclick = pause;
$('gas').onclick = () => { pref.gas = !pref.gas; save(); menu(); }; $('sound').onclick = () => { pref.sound = sound.on = !pref.sound; save(); menu(); };

/* ----- controls ----- */
const KEYS = { arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowup: 'gas', w: 'gas', arrowdown: 'brake', s: 'brake', ' ': 'brake' };
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase(); if (k === 'escape' || k === 'p') { if (state === 'paused' && !e.repeat) $('go').click(); else pause(); return; }
  if ((state === 'race' || state === 'count') && KEYS[k]) { held.add(KEYS[k]); e.preventDefault(); }
});
addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); if (KEYS[k]) { held.delete(KEYS[k]); if (k === ' ' && state === 'race') e.preventDefault(); } });
addEventListener('blur', () => { held.clear(); pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
document.querySelectorAll('[data-hold]').forEach((b) => {
  const k = b.dataset.hold, off = () => { held.delete(k); b.classList.remove('held'); };
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); wake(); try { b.setPointerCapture(e.pointerId); } catch { /* gone already */ } held.add(k); b.classList.add('held'); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, off);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});
let padPause = false;
function wishes() {
  let steer = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0), brake = held.has('brake'), gas = pref.gas || held.has('gas'), p = null;
  try { p = [...(navigator.getGamepads?.() || [])].find(Boolean); } catch { /* not allowed here */ }
  if (p) {
    const b = (i) => !!p.buttons[i]?.pressed; if (Math.abs(p.axes[0] || 0) > .12) steer = p.axes[0]; if (b(14)) steer = -1; if (b(15)) steer = 1;
    brake ||= b(1) || b(2) || b(6); gas ||= b(0) || b(7);
    const start = b(9) || (b(0) && !['race', 'count'].includes(state)); if (start && !padPause) { if (['race', 'count'].includes(state)) pause(); else if (!$('screen').hidden) $('go').click(); } padPause = start;
  }
  return { steer, brake, gas: gas && !brake };
}

/* ----- the clock ----- */
function size() { const d = Math.min(2, devicePixelRatio || 1); canvas.width = Math.max(1, Math.round(canvas.clientWidth * d)); canvas.height = Math.max(1, Math.round(canvas.clientHeight * d)); g.setTransform(d, 0, 0, d, 0, 0); }
function tick(want) {
  const demo = state === 'title' || state === 'done'; if (demo) want = autopilot(race, .5);
  braking = want.brake; const events = step(race, want, STEP); turn -= pieceAt(race.track, race.z).bend * (race.speed / TOP_SPEED) * STEP * .5;
  if (state !== 'race') return;
  for (const e of events) {
    if (e === 'bump') { note(160, 60, .2, 'sawtooth', .1); if (!calm.matches) navigator.vibrate?.(40); }
    if (e === 'lap' && !race.over) { const t = race.laps.at(-1); say((race.best === t ? 'Best lap ' : 'Lap ') + clock(t) + (race.lap === LAPS ? '\nLast lap' : ''), 2); note(520, 780, .25); }
    if (e === 'finish') { say('Finish', 1.6); note(520, 1560, .7); finish(); }
  }
}
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now; const want = wishes();
  if (state === 'count') { const was = Math.ceil(count); count -= dt; const n = Math.ceil(count); if (count <= 0) { state = 'race'; say('Go', .8); note(880, 880, .4); } else if (n !== was || $('big').textContent === '') { if (n <= 3) { say(String(n), 1.1); note(440, 440, .15); } } }
  if (['race', 'title', 'done'].includes(state) && !(state === 'title' && calm.matches)) { left += dt; while (left >= STEP) { left -= STEP; tick(want); } }
  if (bigUntil && now > bigUntil) { bigUntil = 0; $('big').textContent = ''; }
  const done = (race.lap - 1 + race.z / race.track.length) / LAPS;
  draw(g, canvas.clientWidth, canvas.clientHeight, race, { light: state === 'title' ? .55 : done, turn, ghost: state !== 'title', scenery: TRACKS[race.trackId].scenery, brake: braking, calm: calm.matches, now });
  if (state === 'race') {
    hum(Math.min(1, race.speed / TOP_SPEED)); $('lap').textContent = Math.min(LAPS, race.lap) + '/' + LAPS; $('time').textContent = clock(race.lapTime); $('best').textContent = clock(race.best); $('speed').textContent = Math.round(race.speed / 45);
    $('gap').hidden = !race.ghost; if (race.ghost) { const d = race.lapTime - ghostTime(race.ghost, race.z); $('gapText').textContent = (d < 0 ? '-' : '+') + Math.abs(d).toFixed(2); $('gapText').className = d <= 0 ? 'good' : 'bad'; }
  }
  requestAnimationFrame(frame);
}
new ResizeObserver(size).observe(canvas); size(); title(); requestAnimationFrame(frame);

// Read-only hook for automated tests.
window.__game = { get state() { return state; }, get speed() { return race.speed; }, get x() { return race.x; }, get z() { return race.z; }, get lap() { return race.lap; }, get laps() { return race.laps.length; } };
