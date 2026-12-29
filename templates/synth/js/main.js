// The buttons, the knobs, the keys and the clock. Sound is made in engine.js, notes and files in music.js.
import { DRUMS, TUNE_COLOR, KNOBS, SOUNDS, MAX_RECORDING } from './config.js';
import { clean, readPattern, noteName, isBlack, stepTime, barLength, nextSlot, isEmpty, wav, joined, clock } from './music.js';
import { makeEngine } from './engine.js';

const $ = (id) => document.getElementById(id), KEY = 'pocket-synth.v1';
const state = clean((() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } })());
let lastNote = null, engine = null, playing = false, timer = 0, step = 0, barAt = 0, waiting = -1, writing = false, rec = null, saveTimer = 0;
const queue = [], held = new Map();   // steps on their way to the screen; keys that are down
const pattern = () => state.patterns[state.slot], say = (t) => { $('say').textContent = t; };
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { say('This browser will not keep your patterns. Save the loop before you leave.'); } }, 300); };
/** Sound may only start after a tap or a key, so the engine is made then. */
function wake() {
  try { if (!engine) { engine = makeEngine(new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }), state.sound); engine.tempo(pattern().bpm); } if (engine.ctx.state !== 'running') engine.ctx.resume(); return true; }
  catch { say('This browser cannot make sound here.'); return false; }
}

/* ----- the clock: every 25 ms, plan the steps of the next 120 ms ----- */
function plan() {
  const now = engine.ctx.currentTime; if (now - barAt > 2) { barAt = now + .05; step = 0; }   // the page was asleep
  for (;;) {
    const p = pattern(), t = barAt + stepTime(step, p.bpm, p.swing); if (t > now + .12) return;
    engine.step(p, step, Math.max(t, now)); queue.push({ step, slot: state.slot, t });
    if (++step === 16) { step = 0; barAt += barLength(p.bpm); const next = waiting >= 0 ? waiting : nextSlot(state.patterns, state.slot, state.chain); waiting = -1; if (next !== state.slot) { state.slot = next; engine.tempo(pattern().bpm); save(); drawPattern(); } drawSlots(); }
  }
}
function start() { if (!wake()) return; playing = true; step = 0; barAt = engine.ctx.currentTime + .06; queue.length = 0; timer = setInterval(plan, 25); plan(); $('play').textContent = 'Stop'; $('play').setAttribute('aria-pressed', 'true'); }
function stop() { playing = false; clearInterval(timer); waiting = -1; queue.length = 0; $('play').textContent = 'Play'; $('play').setAttribute('aria-pressed', 'false'); light(-1); drawSlots(); }
let lit = -1;
function light(n) { if (n === lit) return; lit = n; document.querySelectorAll('[data-step]').forEach((b) => b.classList.toggle('now', +b.dataset.step === n)); }
function frame() { if (playing) { const now = engine.ctx.currentTime; let last = null; while (queue.length && queue[0].t <= now) last = queue.shift(); if (last) light(last.step); } if (rec) { const s = rec.frames / engine.ctx.sampleRate; $('rec').textContent = 'Stop ' + clock(s); if (s >= MAX_RECORDING) finishRecording(); } requestAnimationFrame(frame); }

/* ----- keys ----- */
function press(id, n) {
  if (held.get(id)?.n === n || !wake()) return; release(id); const t = engine.ctx.currentTime; held.set(id, { n, off: engine.note(n, t) });
  document.querySelector('[data-note="' + n + '"]')?.classList.add('down'); lastNote = n;
  if (writing) { const p = pattern(), one = 15 / p.bpm, at = playing ? Math.round((t - barAt) / one + 16) % 16 : writeAt; p.tune[at] = n; if (!playing) writeAt = (writeAt + 1) % 16; save(); drawPattern(); }
}
function release(id) { const h = held.get(id); if (!h) return; held.delete(id); h.off(engine.ctx.currentTime); if (![...held.values()].some((o) => o.n === h.n)) document.querySelector('[data-note="' + h.n + '"]')?.classList.remove('down'); }
const releaseAll = () => { for (const id of [...held.keys()]) release(id); };
let writeAt = 0, low = 48, high = 60;
function drawKeys() {
  releaseAll(); low = (state.octave + 1) * 12; high = low + ($('keys').clientWidth > 620 ? 24 : 12); const whites = []; for (let n = low; n <= high; n++) if (!isBlack(n)) whites.push(n); const w = 100 / whites.length;
  $('keys').replaceChildren(...Array.from({ length: high - low + 1 }, (_, i) => { const n = low + i, k = document.createElement('div'), before = whites.filter((x) => x < n).length; k.className = 'key' + (isBlack(n) ? ' black' : ''); k.dataset.note = n; k.style.left = (isBlack(n) ? before * w - w * .31 : before * w) + '%'; k.style.width = (isBlack(n) ? w * .62 : w) + '%'; k.textContent = n % 12 === 0 ? noteName(n) : ''; return k; }));
  $('octave').textContent = noteName(low) + ' to ' + noteName(high);
}
const under = (e) => { const n = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-note]')?.dataset.note; return n ? +n : null; };
$('keys').addEventListener('pointerdown', (e) => { e.preventDefault(); const n = under(e); if (n !== null) press(e.pointerId, n); });
// Slide over the keys to play a run.
addEventListener('pointermove', (e) => { if (!held.has(e.pointerId)) return; const n = under(e); if (n === null) release(e.pointerId); else press(e.pointerId, n); });
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => release(e.pointerId)); addEventListener('blur', releaseAll);
const COMPUTER = 'awsedftgyhujkolp;';
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return; const k = e.key.toLowerCase(), i = COMPUTER.indexOf(k);
  if (i >= 0 && k.length === 1) press('k' + k, (state.octave + 1) * 12 + i); else if (k === 'z') octave(-1); else if (k === 'x') octave(1); else if (k === ' ' && document.activeElement?.tagName !== 'BUTTON') (playing ? stop : start)(); else return; e.preventDefault();
});
addEventListener('keyup', (e) => release('k' + e.key.toLowerCase()));
function octave(by) { state.octave = Math.max(1, Math.min(6, state.octave + by)); save(); drawKeys(); }

/* ----- knobs and sounds ----- */
function drawSound() {
  document.querySelectorAll('[data-knob]').forEach((k) => { const v = Math.round(state.sound[k.dataset.knob]); k.style.setProperty('--v', v); k.setAttribute('aria-valuenow', v); });
  document.querySelectorAll('[data-sound]').forEach((b) => { const s = SOUNDS[b.dataset.sound]; b.setAttribute('aria-pressed', String(s.wave === state.sound.wave && KNOBS.every((k) => Math.round(state.sound[k.id]) === s[k.id]))); });
}
for (const k of KNOBS) {
  const el = document.createElement('div'), dial = document.createElement('div'), name = document.createElement('b'), text = document.createElement('span'); el.className = 'knob'; el.dataset.knob = k.id; dial.className = 'dial'; name.textContent = k.name; text.textContent = k.text; el.append(dial, name, text);
  for (const [a, v] of Object.entries({ role: 'slider', tabindex: 0, 'aria-label': k.name + ', ' + k.text, 'aria-valuemin': 0, 'aria-valuemax': 100 })) el.setAttribute(a, v);
  const turn = (v) => { state.sound[k.id] = Math.max(0, Math.min(100, v)); drawSound(); save(); }; let from = null;
  el.addEventListener('pointerdown', (e) => { from = { y: e.clientY, x: e.clientX, v: state.sound[k.id] }; try { el.setPointerCapture(e.pointerId); } catch { /* gone already */ } });
  el.addEventListener('pointermove', (e) => { if (from) turn(from.v + (from.y - e.clientY + (e.clientX - from.x)) * .7); }); for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { from = null; });
  el.addEventListener('dblclick', () => turn(50)); el.addEventListener('keydown', (e) => { const d = { ArrowUp: 4, ArrowRight: 4, ArrowDown: -4, ArrowLeft: -4, PageUp: 20, PageDown: -20, Home: -100, End: 100 }[e.key]; if (d) { e.preventDefault(); turn(state.sound[k.id] + d); } });
  $('knobs').append(el);
}
for (const [id, s] of Object.entries(SOUNDS)) { const b = document.createElement('button'); b.type = 'button'; b.dataset.sound = id; b.textContent = s.name; b.onclick = () => { state.sound.wave = s.wave; for (const k of KNOBS) state.sound[k.id] = s[k.id]; drawSound(); save(); if (!playing && wake()) engine.note(60, engine.ctx.currentTime)(engine.ctx.currentTime + .2); }; $('sounds').append(b); }

/* ----- the pattern ----- */
const lanes = {};
for (const d of [...DRUMS, { id: 'tune', name: 'Tune', color: TUNE_COLOR }]) {
  const lane = document.createElement('div'), name = document.createElement('b'), steps = document.createElement('div'); lane.className = 'lane'; steps.className = 'steps'; steps.style.setProperty('--c', d.color); name.textContent = d.name; lanes[d.id] = [];
  for (let i = 0; i < 16; i++) { const b = document.createElement('button'); b.type = 'button'; b.dataset.step = i; b.dataset.lane = d.id; b.onclick = () => tap(d, i); steps.append(b); lanes[d.id].push(b); }
  lane.append(name, steps); $('lanes').append(lane);
}
/** A drum step goes off, loud, soft, off. A tune step takes the last key you played, or lets it go. */
function tap(d, i) {
  const p = pattern(); wake();
  if (d.id === 'tune') { if (p.tune[i] !== null) { lastNote = p.tune[i]; p.tune[i] = null; } else { p.tune[i] = lastNote ?? (state.octave + 1) * 12; if (!playing) engine?.note(p.tune[i], engine.ctx.currentTime)(engine.ctx.currentTime + .15); } writeAt = i; }
  else { p[d.id][i] = [2, 0, 1][p[d.id][i]]; if (p[d.id][i] && !playing) engine?.drums[d.id](engine.ctx.currentTime, p[d.id][i] === 2 ? .8 : .32); }
  save(); drawPattern();
}
function drawPattern() {
  const p = pattern(); $('bpm').value = p.bpm; $('bpmText').textContent = p.bpm; $('swing').value = p.swing; $('swingText').textContent = p.swing + '%';
  for (const d of DRUMS) lanes[d.id].forEach((b, i) => { const v = p[d.id][i]; b.className = (v === 2 ? 'on' : v ? 'soft' : '') + (i === lit ? ' now' : ''); b.setAttribute('aria-label', d.name + ' ' + (i + 1) + ', ' + ['off', 'soft', 'loud'][v]); });
  lanes.tune.forEach((b, i) => { const n = p.tune[i]; b.className = (n !== null ? 'on' : '') + (i === lit ? ' now' : ''); b.textContent = n === null ? '' : noteName(n); b.setAttribute('aria-label', 'Tune ' + (i + 1) + ', ' + (n === null ? 'rest' : noteName(n))); });
}
function drawSlots() { document.querySelectorAll('[data-slot]').forEach((b) => { const n = +b.dataset.slot; b.setAttribute('aria-pressed', String(n === state.slot)); b.classList.toggle('waiting', n === waiting); }); }
'ABCD'.split('').forEach((c, n) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.slot = n; b.textContent = c; b.setAttribute('aria-label', 'Pattern ' + c); b.onclick = () => { if (playing && n !== state.slot) waiting = n; else { state.slot = n; engine?.tempo(pattern().bpm); drawPattern(); save(); } drawSlots(); }; $('slots').append(b); });
$('bpm').oninput = (e) => { const p = pattern(), now = engine?.ctx.currentTime || 0, one = 15 / p.bpm; p.bpm = +e.target.value; if (playing) { barAt = now + (15 / p.bpm) * ((barAt + step * one - now) / one) - (15 / p.bpm) * step; engine.tempo(p.bpm); } drawPattern(); save(); };
$('swing').oninput = (e) => { pattern().swing = +e.target.value; drawPattern(); save(); };
let cleared = null;
$('clear').onclick = () => { if (cleared && cleared.slot === state.slot && isEmpty(pattern())) { state.patterns[state.slot] = cleared.was; cleared = null; $('clear').textContent = 'Clear'; } else { cleared = { slot: state.slot, was: pattern() }; state.patterns[state.slot] = { ...readPattern({ bpm: pattern().bpm, swing: pattern().swing }) }; $('clear').textContent = 'Undo clear'; const mine = cleared; setTimeout(() => { if (cleared === mine) { cleared = null; $('clear').textContent = 'Clear'; } }, 10000); } drawPattern(); save(); };
$('chain').onclick = () => { state.chain = !state.chain; $('chain').setAttribute('aria-pressed', String(state.chain)); save(); };
$('write').onclick = () => { writing = !writing; writeAt = 0; $('write').setAttribute('aria-pressed', String(writing)); say(writing ? (playing ? 'Play: each key lands on the step you hear.' : 'Play: each key fills the next step of the tune.') : 'Your keys are free again.'); };
$('down').onclick = () => octave(-1); $('up').onclick = () => octave(1); $('play').onclick = () => (playing ? stop : start)();

/* ----- WAV files ----- */
function download(bytes, name) { const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })), a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000); }
$('rec').onclick = () => {
  if (rec) { finishRecording(); return; } if (!wake()) return; const { ctx, out } = engine, tap = ctx.createScriptProcessor(4096, 2, 2), mute = ctx.createGain(); mute.gain.value = 0; rec = { tap, mute, left: [], right: [], frames: 0 }; const mine = rec;
  tap.onaudioprocess = (e) => { if (rec !== mine) return; mine.left.push(new Float32Array(e.inputBuffer.getChannelData(0))); mine.right.push(new Float32Array(e.inputBuffer.getChannelData(1))); mine.frames += 4096; };
  out.connect(tap); tap.connect(mute).connect(ctx.destination); $('rec').setAttribute('aria-pressed', 'true'); say('Recording everything you hear. Up to ' + MAX_RECORDING / 60 + ' minutes.');
};
function finishRecording() { const r = rec; rec = null; engine.out.disconnect(r.tap); r.tap.disconnect(); r.mute.disconnect(); $('rec').textContent = 'Record'; $('rec').setAttribute('aria-pressed', 'false'); if (!r.frames) { say('Nothing was recorded.'); return; } download(wav([joined(r.left), joined(r.right)], engine.ctx.sampleRate), 'pocket-synth.wav'); say('Recorded ' + clock(r.frames / engine.ctx.sampleRate) + ' as pocket-synth.wav.'); }
/** The loop is worked out faster than it plays: twice round, and the second time is kept, so the echo runs over the seam. */
$('loop').onclick = async () => {
  const order = [], first = isEmpty(pattern()) ? nextSlot(state.patterns, state.slot, state.chain) : state.slot; let n = first; do { order.push(state.patterns[n]); n = nextSlot(state.patterns, n, state.chain); } while (n !== first && order.length < 4);
  if (order.every(isEmpty)) { say('This pattern is empty.'); return; } $('loop').disabled = true; say('Making the file.');
  try {
    const rate = 44100, long = order.reduce((s, p) => s + barLength(p.bpm), 0), Off = window.OfflineAudioContext || window.webkitOfflineAudioContext, off = new Off(2, Math.ceil(long * 2 * rate), rate), e = makeEngine(off, { ...state.sound }); e.tempo(order[0].bpm); let t = 0;
    for (let round = 0; round < 2; round++) for (const p of order) { for (let i = 0; i < 16; i++) e.step(p, i, t + stepTime(i, p.bpm, p.swing)); t += barLength(p.bpm); }
    const b = await off.startRendering(), from = Math.round(long * rate), cut = (c) => b.getChannelData(c).slice(from, from * 2); download(wav([cut(0), cut(1)], rate), 'pocket-synth-loop.wav'); say('Saved ' + long.toFixed(1) + ' seconds as pocket-synth-loop.wav. It repeats without a gap.');
  } catch { say('The file could not be made in this browser.'); } $('loop').disabled = false;
};

new ResizeObserver(() => { const wide = $('keys').clientWidth > 620; if (wide !== (high - low > 12)) drawKeys(); }).observe($('keys'));
$('chain').setAttribute('aria-pressed', String(state.chain)); drawKeys(); drawSound(); drawPattern(); drawSlots(); requestAnimationFrame(frame);

// Read-only hook for automated tests.
window.__game = { get playing() { return playing; }, get step() { return lit; }, get slot() { return state.slot; }, get held() { return held.size; }, get context() { return engine?.ctx.state || 'none'; }, pattern: () => JSON.parse(JSON.stringify(pattern())) };
