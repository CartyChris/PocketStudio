// Tune Lab (lib/tune): notes, theory, the generator, sound, MIDI, files, and every console player, played in its emulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { load, root } from '../rom/harness.mjs';
const Mu = await load('lib/assets/music'), T = await load('lib/tune/theory'), M = await load('lib/tune/model'), G = await load('lib/tune/gen'), R = await load('lib/tune/render'), X = await load('lib/tune/export'), Mi = await load('lib/tune/midi'), L = await load('lib/tune/live');
const { buildRom } = await load('lib/forge/index'), { Machine } = await load('lib/pocketcore/runtime'), { assetTools } = await load('lib/assets/tools');
const hash = (x) => createHash('sha256').update(x).digest('hex').slice(0, 16);
const rms = (a, from = 0, to = a.length) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, to - from)); };
const n = (s, p, l = 1, v = 12) => ({ s, n: p, l, v });
/** A tune with one plain note. */
const one = (ch, note, inst = {}) => { const t = M.newTune(); t.patterns = [M.emptyPattern(16)]; t.patterns[0].tracks[ch] = [note]; t.inst = t.inst.map((i) => ({ ...i, vib: 0, slide: 0, arp: [], echo: 0, ...inst })); return t; };
/** Pitch by counting upward zero crossings. */
const pitch = (a, rate) => { let c = 0, first = -1, last = 0; for (let i = 1; i < a.length; i++) if (a[i - 1] < 0 && a[i] >= 0) { if (first < 0) first = i; else c++; last = i; } return (c * rate) / (last - first); };

test('the built-in songs and what the converters make of them have not changed', () => {
  assert.equal(hash(JSON.stringify(Mu.SONGS)), 'f6347b1a12a2d289');
  assert.equal(hash(Mu.SONGS.map(Mu.toWebAudio).join('')), '67308212d954634d');
  assert.equal(hash(Mu.SONGS.map(Mu.toPocketC).join('')), 'e0f2c6c8316a9f69');
  assert.equal(hash(Mu.SONGS.map(Mu.toNesAsm).join('')), '915f8d75c6fdd28b');
});

test('theory: names, scales, snapping, scale steps and chords', () => {
  assert.equal(T.noteName(60), 'C4'); assert.equal(T.noteName(69), 'A4'); assert.equal(Math.round(T.hz(69)), 440);
  assert.equal(T.snap(61, 0, 'major'), 60); assert.equal(T.snap(66, 0, 'major'), 65); assert.equal(T.snap(61, 1, 'major'), 61);
  assert.equal(T.shift(60, 1, 0, 'major'), 62); assert.equal(T.shift(60, -1, 0, 'major'), 59); assert.equal(T.shift(60, 7, 0, 'major'), 72);
  assert.equal(T.degree(7, 0, 'major', 60), 72); assert.equal(T.degree(-1, 0, 'major', 60), 59); assert.equal(T.degree(0, 9, 'minor', 60), 69);
  assert.deepEqual([0, 1, 4, 6].map((d) => T.chordName(d, 0, 'major')), ['C', 'Dm', 'G', 'Bdim']); assert.equal(T.chordName(0, 9, 'minorPentatonic'), 'Am');
});

test('notes: one at a time, moves stop at the edges, ranges copy and paste, transpose keeps to the scale', () => {
  assert.deepEqual(M.tidy([n(4, 60, 8), n(0, 62, 8)], 16, 0), [n(0, 62, 4), n(4, 60, 8)]);
  assert.deepEqual(M.put([n(0, 60, 4), n(4, 62, 4)], [n(2, 64, 4)], 16, 0), [n(0, 60, 2), n(2, 64, 4)]);
  assert.deepEqual(M.move([n(0, 60), n(4, 62)], [0, 4], -5, 0, 16, 0), [n(0, 60), n(4, 62)], 'the shape is kept at the edge');
  assert.deepEqual(M.move([n(0, 60), n(4, 62)], [4], 2, 1, 16, 0), [n(0, 60), n(6, 63)]);
  assert.deepEqual(M.eraseRange([n(0, 60, 8)], 4, 6), [n(0, 60, 4)]);
  const clip = M.copyRange([n(0, 60, 2), n(4, 64, 8)], 4, 8, 0); assert.deepEqual(clip.notes, [n(0, 64, 4)]);
  assert.deepEqual(M.paste([n(0, 60, 16)], clip, 8, 16, 0), [n(0, 60, 8), n(8, 64, 4)]);
  assert.equal(M.paste([], clip, 0, 16, 3).length, 0, 'a melody does not paste into the drums');
  assert.deepEqual(M.transpose([n(0, 64)], [0], 1, { key: 0, scale: 'major' }), [n(0, 65)]); assert.deepEqual(M.transpose([n(0, 64)], [0], 1, null), [n(0, 65)]);
  assert.deepEqual(M.transpose([n(0, M.HIGH)], [0], 12, null), [n(0, M.HIGH)], 'stays in range');
});

test('undo gives back the very same tune, and a drag is one step', () => {
  const a = M.newTune(), h = new M.History(a), text = M.saveTune(a);
  const b = M.setTrack(a, 0, 0, [n(0, 60, 4)]); h.set(b); h.set(M.setTrack(b, 0, 0, [n(0, 61, 4)]), true); h.set({ ...h.now, bpm: 90 });
  assert.equal(h.undo().bpm, 150); assert.equal(h.undo(), a); assert.equal(M.saveTune(h.now), text, 'edits never touch the old tune'); assert.equal(h.canUndo, false); assert.equal(h.undo(), a);
  assert.equal(h.redo().patterns[0].tracks[0][0].n, 61); h.redo(); assert.equal(h.now.bpm, 90); assert.equal(h.canRedo, false);
});

test('files: a round trip keeps everything, and bad files are refused or put right', () => {
  for (const mood of G.MOODS) { const t = G.makeTune(mood, 3); assert.deepEqual(M.parseTune(M.saveTune(t)), t); }
  for (const bad of ['', '{', '[]', 'null', '{"format":"pocket-tune"}', '{"format":"pocket-tune","version":2,"patterns":[{}]}']) assert.throws(() => M.parseTune(bad), /tune/i, bad);
  assert.throws(() => M.parseTune(' '.repeat(M.MAX.bytes + 1)), /too large/);
  const t = M.parseTune(JSON.stringify({ format: 'pocket-tune', version: 1, bpm: 1e9, swing: 'x', scale: '__proto__', key: -4, order: [0, 7, -1, 1.5], loop: 99, title: 'a\nb', inst: [{ duty: 9, arp: [1e9, 3, 'x'] }], patterns: [{ len: 1e9, tracks: [[[0, 1e9, 1e9, 1e9], [2, 60], 'x', [-5, 60, 1, 1], [0.4, null, 1, 1]], 5, null] }] }));
  assert.equal(t.bpm, 300); assert.equal(t.scale, 'chromatic'); assert.deepEqual(t.order, [0]); assert.equal(t.loop, 0); assert.equal(t.patterns[0].len, 64); assert.deepEqual(t.patterns[0].tracks[0], [n(0, M.HIGH, 64, 15)]); assert.deepEqual(t.inst[0].arp, [3]); assert.equal(t.title, 'a b');
  assert.ok(R.render(t, { rate: 8000 }).every(Number.isFinite));
});

test('sound: right pitch, right length, silent ends, no clicks', () => {
  const rate = 44100;
  for (const [ch, p] of [[0, 69], [1, 60], [2, 45], [2, 57]]) {
    const a = R.render(one(ch, n(0, p, 16)), { rate, seamless: true });
    assert.equal(a.length, Math.round(16 * 0.1 * rate));
    const f = pitch(a.subarray(2000, 60000), rate); assert.ok(Math.abs(1200 * Math.log2(f / T.hz(p))) < 6, `channel ${ch}: ${f} for ${T.hz(p)}`);
  }
  // A click is a jump between neighbours that the wave itself does not have: the triangle has none at all.
  const tri = R.render(one(2, n(4, 57, 4)), { rate }); let jump = 0; for (let i = 1; i < tri.length; i++) jump = Math.max(jump, Math.abs(tri[i] - tri[i - 1]));
  assert.ok(jump < 0.02, 'largest step ' + jump); assert.equal(rms(tri, 0, Math.floor(0.39 * rate)), 0, 'silent before the note'); assert.equal(rms(tri, Math.ceil(0.82 * rate)), 0, 'silent after it');
  for (let d = 0; d < 4; d++) { const a = R.render(one(3, n(0, d)), { rate }); assert.ok(rms(a, 0, 2000) > 0.01, M.DRUMS[d]); assert.ok(Math.abs(a[a.length - 1]) < 0.001); }
});

test('sound: instruments do what they say, echo and swing land in time, quiet notes are quieter', () => {
  const rate = 22050, plain = R.render(one(0, n(0, 69, 4)), { rate });
  for (const change of [{ duty: 0.125 }, { attack: 0.2 }, { decay: 0.03, sustain: 0 }, { vib: 0.8 }, { slide: -5 }, { arp: [0, 12] }, { echo: 0.5 }]) assert.notDeepEqual(R.render(one(0, n(0, 69, 4), change), { rate }), plain, JSON.stringify(change));
  const e = R.render(one(0, n(0, 69, 1), { echo: 0.5 }), { rate }), at = (s) => rms(e, Math.round(s * rate), Math.round((s + 0.08) * rate));
  assert.ok(at(0.3) > at(0) * 0.4 && at(0.3) < at(0) * 0.6 && at(0.15) < 1e-6);
  const s = one(0, n(1, 69, 1)); s.swing = 0.6; const sw = R.render(s, { rate }); assert.ok(rms(sw, 0, Math.floor(0.139 * rate)) === 0 && rms(sw, Math.ceil(0.14 * rate), Math.ceil(0.16 * rate)) > 0.01);
  assert.ok(rms(R.render(one(0, n(0, 69, 4, 3)), { rate })) < rms(plain) / 3);
  assert.equal(rms(R.render(one(0, n(0, 69, 4)), { rate, mute: [true] })), 0);
});

test('the loop file is exactly the loop, and holds what rings over from its end', () => {
  const t = one(0, n(15, 69, 1), { echo: 0.6 }); t.patterns.push(M.emptyPattern(16)); t.order = [1, 0]; t.loop = 1;
  const a = R.render(t, { rate: 22050, seamless: true }); assert.equal(a.length, Math.round(1.6 * 22050)); assert.ok(rms(a, Math.round(0.2 * 22050), Math.round(0.25 * 22050)) > 0.01, 'the echo comes round');
  assert.deepEqual([R.after(t, { at: 0, step: 15 }, false), R.after(t, { at: 1, step: 15 }, false), R.after(t, { at: 1, step: 15 }, true), R.after({ ...t, loop: -1 }, { at: 1, step: 15 }, false)], [{ at: 1, step: 0 }, { at: 1, step: 0 }, { at: 1, step: 0 }, null]);
  assert.throws(() => R.render({ ...G.makeTune('calm', 1), bpm: 40, order: new Array(128).fill(0) }), /ten minutes/);
});

test('generator: 200 seeds stay in key and in range, repeat exactly, and differ from each other', () => {
  const seen = new Set();
  for (const mood of G.MOODS) for (let seed = 1; seed <= 200; seed++) {
    const t = G.makeTune(mood, seed);
    for (const p of t.patterns) {
      p.tracks.forEach((notes, ch) => { assert.deepEqual(M.tidy(notes, p.len, ch), notes, mood + ' ' + seed); if (ch < 3) for (const x of notes) assert.ok(T.inScale(x.n, t.key, t.scale) && x.n >= M.LOW && x.n <= M.HIGH, `${mood} ${seed}: ${T.noteName(x.n)} in ${t.scale}`); });
      assert.ok(p.tracks[0].length >= 4 && p.tracks[2].length >= 4, mood + ' ' + seed + ' has a melody and a bass');
      const high = Math.max(...p.tracks[0].map((x) => x.n)), low = Math.min(...p.tracks[0].map((x) => x.n)); assert.ok(high > low && high - low <= 26, mood + ' ' + seed + ' range ' + (high - low));
    }
    seen.add(JSON.stringify(t.patterns[0].tracks[0].map((x) => [x.s, x.n - t.key])));
  }
  assert.ok(seen.size > 1100, seen.size + ' different melodies of 1200');
  assert.deepEqual(G.makeTune('battle', 42), G.makeTune('battle', 42));
  const p = G.makeTune('menu', 5, { key: 2, scale: 'minorPentatonic' }); assert.ok(p.patterns.every((x) => x.tracks.slice(0, 3).flat().every((y) => T.inScale(y.n, 2, 'minorPentatonic'))));
});

test('generator: comes home, loud enough, never clips', () => {
  for (const mood of G.MOODS) for (const seed of [1, 2, 3, 9]) {
    const t = G.makeTune(mood, seed), last = t.patterns[t.order[t.order.length - 1]].tracks[0].at(-1);
    assert.equal(last.n % 12, t.key, mood + ' ' + seed + ' ends on the key note');
    const a = R.render({ ...t, order: [0] }, { rate: 16000 }); let top = 0; for (const v of a) top = Math.max(top, Math.abs(v));
    assert.ok(top < 1 && rms(a) > 0.03, `${mood} ${seed}: peak ${top.toFixed(2)}, rms ${rms(a).toFixed(3)}`);
  }
});

test('vary, bass, harmony and drums: in key, and never the same pattern back', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const t = G.makeTune(G.MOODS[seed % 6], seed), p = t.patterns[0], v = G.vary(p, t, seed);
    assert.notDeepEqual(v.tracks[0], p.tracks[0]); assert.deepEqual(v.tracks[0].filter((x) => x.s % 16 === 0).map((x) => x.n), p.tracks[0].filter((x) => x.s % 16 === 0).map((x) => x.n));
    for (const x of [...v.tracks[0], ...v.tracks[1], ...G.bassFor(p, t, seed), ...G.harmonyFor(p, t, seed)]) assert.ok(T.inScale(x.n, t.key, t.scale));
    assert.ok(G.bassFor({ ...p, len: 24 }, t, seed).every((x) => x.s + x.l <= 24)); assert.ok(G.drums(G.MOODS[seed % 6], 24, seed).every((x) => x.s < 24 && x.n <= 3));
  }
  const line = M.emptyPattern(64); line.tracks[0] = [[0, 60], [4, 64], [8, 67], [16, 65], [20, 69], [24, 72], [32, 67], [36, 71], [40, 74], [48, 60], [56, 64]].map(([s, p]) => n(s, p, 4));
  assert.deepEqual(G.chordsFor(line, { key: 0, scale: 'major' }), [0, 3, 4, 0]);
  assert.deepEqual(G.chordRun(0, { key: 0, scale: 'major' }, 61, 4, 2).map((x) => [x.s, x.n]), [[4, 60], [6, 64], [8, 67], [10, 72]]);
  assert.deepEqual(G.vary(M.emptyPattern(16), { key: 0, scale: 'major' }, 1), M.emptyPattern(16));
});

const asset = async (f) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + f));
const build = (system, files) => buildRom(new Map(Object.entries({ 'rom.json': JSON.stringify({ system, title: 'T' }), ...files })), asset);
/** The main program around a player, as its "how to call it" lines describe. */
const HOST = {
  gba: (o) => ({ 'main.c': `#include <pocket.h>\n#include "${o.path}"\nint main(void){ pk_init(); song_start(); for(;;){ song_update(); pk_flip(); } }\n`, [o.path]: o.text }),
  nes: (o) => ({ 'main.asm': `.org $C000\nreset:\n sei\n cld\n ldx #$FF\n txs\nw1: bit $2002\n bpl w1\nw2: bit $2002\n bpl w2\n jsr song_init\n lda #$80\n sta $2000\nloop: jmp loop\nirq: rti\nnmi:\n pha\n txa\n pha\n tya\n pha\n jsr song_update\n pla\n tay\n pla\n tax\n pla\n rti\n.include "${o.path}"\n.org $FFFA\n.word nmi, reset, irq\n`, [o.path]: o.text }),
  gbc: (o) => ({ 'main.asm': `.org $0150\nmain:\n di\n ld sp,$FFFE\n call song_init\nloop:\n ldh a,[$FF44]\n cp 144\n jr nz,loop\n call song_update\nw: ldh a,[$FF44]\n cp 144\n jr z,w\n jr loop\n.include "${o.path}"\n`, [o.path]: o.text }),
  sms: (o) => ({ 'main.asm': `.org 0\n di\n im 1\n jp main\n.org $100\nmain:\n ld sp,$DFF0\n call song_init\nloop:\n in a,($7E)\n cp 193\n jr nz,loop\n call song_update\nw: in a,($7E)\n cp 193\n jr z,w\n jr loop\n.include "${o.path}"\n`, [o.path]: o.text })
};
HOST.gb = HOST.gbc; HOST.gg = HOST.sms;
const CORE = { gba: 'mgba', gb: 'mgba', gbc: 'mgba', nes: 'fceumm', sms: 'genesis', gg: 'genesis' };
/** Left-channel sound of so many frames, and its rate. The emulator keeps 8192 samples a run at most, so runs are single frames. */
async function play(system, t, frames) {
  const o = X.consoleSource(t, system, false), { rom, name } = await build(system, HOST[system](o));
  const m = await Machine.create(readFileSync(`${root}/cores/dist/${CORE[system]}.wasm`)); m.load(rom, name || 'a.' + system);
  const out = []; for (let f = 0; f < frames; f++) { m.run(1, false, true); const a = m.audio(); for (let i = 0; i < a.length; i += 2) out.push(a[i]); } return { a: out, rate: (out.length * m.fps) / frames };
}
const swing_ = (a) => { let lo = 1e9, hi = -1e9; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };

test('every console player builds and plays generated tunes; silence stays silent', { timeout: 120000 }, async () => {
  for (const system of Object.keys(HOST)) {
    for (const [mood, seed] of [['adventure', 1], ['victory', 2], ['calm', 3]]) { const { a } = await play(system, G.makeTune(mood, seed), 180); assert.ok(swing_(a.slice(a.length / 2)) > 1000, `${system} ${mood}: ${swing_(a)}`); }
    const { a: quiet } = await play(system, M.newTune(), 180); assert.ok(swing_(quiet.slice(quiet.length / 2)) < 700, system + ' silence: ' + swing_(quiet.slice(quiet.length / 2)));
  }
});

test('consoles play the right notes', { timeout: 120000 }, async () => {
  for (const system of Object.keys(HOST)) for (const [ch, p] of [[0, 69], [1, 76], [2, 57]]) {
    const t = one(ch, n(0, p, 8)); t.patterns[0].tracks[ch] = [n(0, p, 8), n(8, p, 8)];
    const { a, rate } = await play(system, t, 150), size = Math.floor(rate / 14), start = Math.floor(rate * 1.2);
    // The loudest stretch: notes fade on some of these chips.
    let best = 0, at = start; for (let i = start; i + size < a.length; i += size >> 2) { const e = swing_(a.slice(i, i + size)); if (e > best) { best = e; at = i; } }
    const w = a.slice(at, at + size), mean = w.reduce((s, v) => s + v, 0) / size, got = pitch(w.map((v) => v - mean), rate), cents = 1200 * Math.log2(got / T.hz(p));
    assert.ok(Math.abs(cents) < 45, `${system} channel ${ch}: ${got.toFixed(1)} Hz for ${T.hz(p).toFixed(1)}`);
  }
});

test('console songs: what is lost is said, long tunes are squeezed or cut on a pattern, other consoles say no', () => {
  for (const s of Mu.SONGS) {
    const back = X.toSong(X.fromSong(s)).song; assert.equal(back.speed, s.speed, s.name); assert.equal(back.loop, s.loop, s.name);
    for (const k of ['pulse1', 'pulse2', 'wave', 'noise']) assert.deepEqual(back[k], s[k].map((v, i) => (v === 1 && (i === 0 || back[k][i - 1] === 0) ? 0 : v)), s.name + ' ' + k);
    assert.ok(M.parseTune(M.saveTune(X.fromSong(s))));
  }
  const t = M.setTrack({ ...M.newTune(), order: new Array(10).fill(0), loop: 4 }, 0, 0, [n(0, 60, 4)]), half = X.toSong(t, 256); assert.equal(half.song.pulse1.length, 160); assert.equal(half.song.speed, 12); assert.equal(half.song.loop, 64); assert.ok(!half.lost.some((x) => /fits/.test(x)));
  const cut = X.toSong(M.setTrack(t, 0, 0, [n(1, 60, 1)]), 256); assert.equal(cut.song.pulse1.length, 256); assert.ok(cut.lost.some((x) => /first 80% fits/.test(x)));
  assert.match(X.consoleSource({ ...G.makeTune('menu', 2), swing: 0.3, bpm: 100.5 }, 'nes', false).lost.join(' '), /Swing.*instruments/);
  for (const s of ['snes', 'genesis', 'ps1', 'n64', 'nds', 'a26', 'pce', 'lynx', 'a7800']) assert.throws(() => X.consoleSource(t, s, true), /no music player/);
  const evil = X.consoleSource({ ...t, title: '*/ system("x"); /*\n.byte 1 `${1}`' }, 'gba', true); assert.equal(evil.text.split('*/')[0].includes('\n.byte'), false); assert.ok(!evil.path.includes('..') && /^music\/[\w-]+\.h$/.test(evil.path));
});

test('the JavaScript player draws the same sound as the studio', () => {
  for (const [mood, seed] of [['adventure', 4], ['calm', 2], ['spooky', 7], ['battle', 1]]) {
    const t = G.makeTune(mood, seed); t.order = [0]; if (seed === 7) t.swing = 0.3;
    const js = X.toPlayerJs(t), box = { Float32Array, Math }; vm.runInNewContext(js.replace(/^const /m, 'globalThis.player='), box);
    const a = box.player.render(16000, [0], 3), b = R.render(t, { rate: 16000 }); let worst = 0; for (let i = 0; i < b.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    assert.ok(a.length > 16000 && worst < 0.002, `${mood}: off by ${worst}`); assert.ok(js.length < 16000, js.length + ' characters');
  }
});

test('the JavaScript player starts, loops from the loop point, stops, fades', () => {
  const t = { ...G.makeTune('menu', 3), bpm: 150, loop: 1 }; const made = [];
  const param = () => ({ value: 1, setTargetAtTime() {}, setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() { this.ramped = true; } });
  class Ctx { currentTime = 1; destination = {}; resume() {} createGain() { return { gain: param(), connect() {}, disconnect() {} }; } createBuffer(_c, len, rate) { const d = new Float32Array(len); return { getChannelData: () => d, rate, len, d }; } createBufferSource() { const s = { connect() {}, start() { s.on = true; }, stop(x) { s.stopped = x; } }; made.push(s); return s; } }
  const box = { window: { AudioContext: Ctx }, Float32Array, Math }; vm.runInNewContext(X.toPlayerJs(t), box); const p = box.window[X.jsName(t)];
  p.start(); assert.equal(p.playing, true); const s = made[0], S = 15 / t.bpm; assert.ok(s.loop && Math.abs(s.loopStart - 256 * S) < 1e-6 && Math.abs(s.loopEnd - (256 + 192) * S) < 1e-6);
  const at = (sec) => Math.round(sec * 32000); let diff = 0; for (let i = 0; i < 20000; i++) diff = Math.max(diff, Math.abs(s.buffer.d[at(64 * S) + 40000 + i] - s.buffer.d[at(256 * S) + 40000 + i])); assert.ok(diff < 0.05, 'the second time round is the loop: ' + diff);
  p.volume(0.2); p.fade(2); assert.ok(Math.abs(s.stopped - 3.02) < 1e-9); p.stop(); assert.equal(p.playing, false); p.start({ loop: false }); assert.ok(!made[1].loop);
});

test('MIDI: a round trip keeps notes, loudness, tempo and title', () => {
  for (const mood of G.MOODS) {
    const t = G.makeTune(mood, 6), back = Mi.fromMidi(Mi.toMidi(t)); assert.deepEqual(back.notes, [], mood);
    assert.equal(back.tune.title, t.title); assert.ok(Math.abs(back.tune.bpm - t.bpm) < 0.02);
    const flat = (x) => x.order.map((o) => x.patterns[o].tracks); assert.deepEqual(flat(back.tune), flat(t), mood);
  }
});
test('MIDI: format 0, running status, many parts, odd pitches; broken and hostile files are refused quickly', () => {
  const chunk = (d) => [0x4d, 0x54, 0x72, 0x6b, 0, 0, d.length >> 8, d.length & 255, ...d], file = (fmt, tracks, div = 96) => Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, fmt, 0, tracks.length, div >> 8, div & 255, ...tracks.flatMap(chunk)]);
  const z = Mi.fromMidi(file(0, [[0, 0x90, 60, 127, 0, 64, 127, 0, 67, 127, 0, 48, 127, 96, 60, 0, 0, 64, 0, 0, 67, 0, 0, 48, 0, 0, 0xff, 0x2f, 0]]));
  assert.deepEqual(z.tune.patterns[0].tracks.map((x) => x.map((y) => [y.s, y.n, y.l])), [[[0, 67, 4]], [[0, 64, 4]], [[0, 48, 4]], []]); assert.match(z.notes.join(), /1 note was left out/); assert.equal(z.tune.bpm, 120);
  const five = Mi.fromMidi(file(1, [90, 70, 60, 40, 10].map((p, i) => [0, 0x90 | i, p, 100, 96, 0x80 | i, p, 0, 0, 0xff, 0x2f, 0]))); assert.match(five.notes.join(' '), /5 parts.*octaves/s); assert.equal(five.tune.patterns[0].tracks[2][0].n, 46);
  // A setup message (here: General MIDI on) at the start takes no time.
  const gm = Mi.fromMidi(file(0, [[0, 0xf0, 5, 0x7e, 0x7f, 9, 1, 0xf7, 0, 0x90, 60, 100, 96, 0x80, 60, 0, 0, 0xff, 0x2f, 0]])); assert.deepEqual(gm.tune.patterns[gm.tune.order[0]].tracks.flat().map((y) => [y.s, y.n, y.l]), [[0, 60, 4]]);
  const ok = Mi.toMidi(G.makeTune('menu', 1));
  assert.throws(() => Mi.fromMidi(new Uint8Array(3)), /not a MIDI/); assert.throws(() => Mi.fromMidi(new Uint8Array(Mi.MIDI_LIMITS.bytes + 1)), /2 MB/); assert.throws(() => Mi.fromMidi(file(2, [[0]])), /format 2/); assert.throws(() => Mi.fromMidi(file(1, [[0]], 0xe728)), /film/); assert.throws(() => Mi.fromMidi(file(0, [[0, 0xff, 0x2f, 0]])), /no notes/);
  const far = Mi.fromMidi(file(0, [[0, 0x90, 60, 100, 10, 60, 0, 0xff, 0xff, 0xff, 0x7f, 60, 100, 10, 60, 0, 0, 0xff, 0x2f, 0]])); assert.ok(far.tune.order.length <= M.MAX.order); assert.match(far.notes.join(), /Only the first/);
  // Damage every kind of byte: it reads or it says why, but it never hangs or gives a tune that cannot be played.
  for (let i = 0; i < 400; i++) { const b = ok.slice(0, i % 3 ? ok.length : 20 + i * 5); for (let k = 0; k < 4; k++) b[(i * 7919 + k * 104729) % b.length] = (i * 31 + k * 77) & 255; try { const t = Mi.fromMidi(b).tune; assert.deepEqual(M.parseTune(M.saveTune(t)).patterns.length, t.patterns.length); } catch (e) { assert.match(e.message, /MIDI/, String(e.stack)); } }
});

test("the AI's music tool lists tunes made here and converts them", async () => {
  const t = G.makeTune('battle', 8), out = new Map([['music/fight.tune.json', M.saveTune(t)], ['music/bad.tune.json', '{']]), ctx = { list: () => [...out.keys()], readText: (p) => out.get(p) ?? null, write: async (p, d) => void out.set(p, d) }, run = (a) => assetTools.find((x) => x.name === 'assets.music').run(a, ctx);
  const list = (await run({})).text; assert.match(list, /music\/fight\.tune\.json — "/); assert.match(list, /bad\.tune\.json — cannot be read/); assert.match(list, /dungeon/);
  assert.equal((await run({ name: 'fight', path: 'song.js' })).ok, true); assert.match(out.get('song.js'), /const tune_/);
  for (const format of ['gba', 'nes', 'gb', 'sms']) { const r = await run({ name: 'music/fight.tune.json', format, path: 'song.' + format }); assert.equal(r.ok, true, r.text); assert.match(r.text, /same loudness/); assert.ok(!r.text.includes('music/')); }
  assert.match((await run({ name: 'fight', format: 'snes' })).text, /no music player/); assert.equal((await run({ name: 'music/bad.tune.json' })).ok, false); assert.equal((await run({ name: 'boss' })).ok, true);
});

/** Just enough Web Audio to mix what the live player schedules. */
function fakeAudio(rate = 16000) {
  const c = { sampleRate: rate, currentTime: 0, state: 'suspended', destination: { name: 'out' }, sources: [], resume() { c.state = 'running'; return Promise.resolve(); }, close: () => Promise.resolve(),
    createGain() { const g = { to: [], gain: { value: 1, setTargetAtTime(v) { g.gain.value = v; } }, connect(x) { g.to.push(x); return x; }, disconnect() { g.to = []; } }; return g; },
    createAnalyser() { return { getFloatTimeDomainData(b) { b.fill(0.1); } }; }, createBuffer(_n, len) { const d = new Float32Array(len); return { getChannelData: () => d, d }; },
    createBufferSource() { const s = { connect(x) { s.to = x; }, disconnect() {}, start(t) { s.at = t; }, stop(t) { s.stopped = t; } }; c.sources.push(s); return s; } };
  return c;
}
test('live playback matches the WAV, sample for sample', () => {
  const t = { ...G.makeTune('menu', 4), bpm: 150, swing: 0, order: [0, 1], loop: -1 }, c = fakeAudio(), live = new L.Live(t, () => c), vol = new Map(); let ended = 0; live.onEnd = () => { ended++; };
  live.play({ at: 0, step: 0 }, false); const gaps = [0.01, 0.12, 0.03, 0.09]; let i = 0;
  while (live.playing && i < 5000) { for (const s of c.sources) if (!vol.has(s)) vol.set(s, s.to.gain.value); c.currentTime += gaps[i++ % 4]; live.pump(); }
  assert.equal(ended, 1, 'a tune that plays once ends itself');
  const wav = R.render(t, { rate: 16000 }), mix = new Float32Array(wav.length + 64000);
  for (const s of c.sources) { const at = Math.round((s.at - 0.06) * 16000), k = vol.get(s) ?? s.to.gain.value; s.buffer.d.forEach((v, j) => { mix[at + j] += v * k; }); }
  let worst = 0; for (let k = 0; k < wav.length - 100; k++) worst = Math.max(worst, Math.abs(wav[k] - mix[k])); assert.ok(worst < 0.001, 'off by ' + worst);
});
test('live playback: loops, follows edits, mutes, does not burst after sleep, stops', () => {
  const c = fakeAudio(), t = one(0, n(0, 60, 1)), live = new L.Live(t, () => c), S = 0.1; assert.equal(live.where(), null);
  live.play({ at: 0, step: 0 }, true); assert.equal(c.state, 'running'); const until = (x) => { while (c.currentTime < x) { c.currentTime += 0.02; live.pump(); } };
  until(1.7); assert.equal(c.sources.length, 2, 'second time round'); assert.deepEqual(live.where(), { at: 0, step: 0 });
  live.set(M.setTrack(t, 0, 0, [n(4, 72)])); until(2.3); assert.equal(c.sources.length, 3); assert.ok(Math.abs(c.sources[2].at - (0.06 + 20 * S)) < 1e-6);
  const out = c.sources[2].to; live.mute[0] = true; live.mix(); assert.equal(out.gain.value, 0); live.mute[0] = false; live.solo[1] = true; live.mix(); assert.equal(out.gain.value, 0); live.solo[1] = false; live.mix(); assert.ok(out.gain.value > 0);
  const before = c.sources.length; c.currentTime += 60; live.pump(); assert.ok(c.sources.length <= before + 1, 'no burst');
  live.stop(); assert.equal(live.where(), null); assert.ok(c.sources.filter((s) => s.stopped).length > 0); const all = c.sources.length; c.currentTime += 1; live.pump(); assert.equal(c.sources.length, all);
  live.press('a', 0, 60); assert.equal(c.sources.length, all + 1); live.release('a'); assert.ok(c.sources[all].stopped); live.close();
});
test('played-in notes land on the nearest step, across the end of the pattern too', () => {
  const marks = Array.from({ length: 16 }, (_, i) => ({ at: 0, step: i, t: i * 0.1 })), q = (t) => L.quantise(marks, t, 0.1, () => 16)?.step;
  assert.equal(q(0.34), 3); assert.equal(q(0.36), 4); assert.equal(q(1.56), 0); assert.equal(q(-1), undefined);
});

test('the C players for NES, Game Boy and Master System: strict C89, right pitches at the right frames, silence at the end', { skip: spawnSync('cc', ['--version']).status !== 0 && 'no C compiler here' }, () => {
  mkdirSync(root + '/tests/.out', { recursive: true });
  for (const system of ['nes', 'gb', 'gbc', 'sms', 'gg']) {
    const t = one(0, n(0, 69, 4)); t.patterns[0].tracks = [[n(0, 69, 4), n(8, 76, 4)], [n(4, 64, 2)], [n(0, 57, 16)], [n(4, 1)]]; t.loop = -1;
    const o = X.consoleSource(t, system, true), src = root + '/tests/.out/song-' + system + '.c', bin = src.replace('.c', '.bin');
    // The chip becomes an array (or a log of what goes to the sound port); everything else is the file as exported.
    const h = o.text.replace(/\(\*\(volatile unsigned char \*\)\(a\)\)/, '(regs[a])').replace(/__sfr[^\n]*\n#define[^\n]*\n/, 'static void SONG_OUT(unsigned char v) { port(v); }\n');
    writeFileSync(src, `#include <stdio.h>\nstatic volatile unsigned char regs[65536];\nstatic int latch, tone[4], vol[4];\nstatic void port(unsigned char v) { if (v & 128) { latch = v; if (v & 16) vol[(v >> 5) & 3] = v & 15; else tone[(v >> 5) & 3] = v & 15; } else tone[(latch >> 5) & 3] |= v << 4; }\n${h}\nint main(void) { int f; song_start(); (void)port; for (f = 0; f < 110; f++) { song_update(); printf("${system === 'nes' ? '%d %d %d %d\\n", regs[0x4002] | (regs[0x4003] & 7) << 8, regs[0x400A] | (regs[0x400B] & 7) << 8, regs[0x4000], regs[0x4015]' : system.startsWith('g') && system !== 'gg' ? '%d %d %d %d\\n", regs[0xFF13] | (regs[0xFF14] & 7) << 8, regs[0xFF1D] | (regs[0xFF1E] & 7) << 8, regs[0xFF12], regs[0xFF1A]' : '%d %d %d %d\\n", tone[0], tone[2], vol[0], vol[2]'}); } return 0; }\n`);
    const cc = spawnSync('cc', ['-std=c89', '-pedantic', '-Wall', '-Wextra', '-Werror', '-Wno-type-limits', src, '-o', bin], { encoding: 'utf8' }); assert.equal(cc.status, 0, system + ' ' + cc.stderr);
    const rows = spawnSync(bin, { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number)), nes = system === 'nes', gb = system === 'gb' || system === 'gbc';
    const f0 = (v) => (nes ? 1789773 / (16 * (v + 1)) : gb ? 131072 / (2048 - v) : 3579545 / (32 * v)), f2 = (v) => (nes ? 1789773 / (32 * (v + 1)) : gb ? 65536 / (2048 - v) : 3579545 / (32 * v)), near = (a, b, m) => assert.ok(Math.abs(1200 * Math.log2(a / b)) < 12, `${system} ${m}: ${a} for ${b}`);
    near(f0(rows[2][0]), 440, 'lead'); near(f2(rows[2][1]), 220, 'bass'); near(f0(rows[50][0]), T.hz(76), 'second note');             // six frames a step
    const silent = nes ? 0x30 : gb ? 0 : 15; assert.notEqual(rows[2][2], silent); assert.equal(rows[26][2], silent, system + ' rest'); assert.equal(rows[109][3], gb || nes ? 0 : 15, system + ' silent after the end');
  }
});
