// The exported player's own logic: bindings, turbo, picture sizes, touch layout, slots, palettes and cheat codes,
// with codes, states and second controllers checked in the real emulators on tiny programs written for this test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load, root } from '../rom/harness.mjs';
import { nesRom } from './bare-page.mjs';
const I = await load('lib/porter/input'), L = await load('lib/porter/layout'), K = await load('lib/porter/codes'), S = await load('lib/porter/slots'), P = await load('lib/porter/looks'), V = await load('lib/porter/clip');
const { Machine, maskOf } = await load('lib/pocketcore/runtime'), { coreSystem } = await load('lib/pocketcore/systems'), { encodeGameGenie } = await load('lib/romtools/cheats');
const machine = async (id, rom, name) => { const s = coreSystem(id), m = await Machine.create(new Uint8Array(readFileSync(root + '/cores/dist/' + s.core + '.wasm')), { options: s.options, ramBase: s.ramBase }); m.load(rom, name); m.run(5); return m; };
const kit = async (t) => { const { buildRom } = await load('lib/forge/index'), dir = root + '/templates/make-' + t + '/'; return buildRom(new Map(readdirSync(dir).filter((f) => f !== 'template.json').map((f) => [f, readFileSync(dir + f, 'utf8')])), async (n) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + n))); };

/** SNES: a ROM constant at $7E0010, frames at $7E0011, controllers at $12 and $13. */
function snesRom() {
  const r = new Uint8Array(0x8000); r.set([0x78, 0x18, 0xfb, 0xa9, 0x42, 0x8d, 0x10, 0, 0xee, 0x11, 0, 0xa9, 1, 0x8d, 0, 0x42, 0xad, 0x18, 0x42, 0x8d, 0x12, 0, 0xad, 0x1a, 0x42, 0x8d, 0x13, 0, 0x4c, 3, 0x80]);
  r.set(new TextEncoder().encode('TEST                 '), 0x7fc0); r.set([0x20, 0, 8, 0, 1, 0, 0, 0, 0, 0xff, 0xff], 0x7fd5); r.set([0, 0x80], 0x7ffc); return r;
}
/** Genesis: controllers at $FF0010 and $FF0011, a ROM constant at $FF0012. Returns the address of that constant too. */
function mdRom() {
  const r = new Uint8Array(0x10000), v = new DataView(r.buffer); v.setUint32(0, 0xffff00); v.setUint32(4, 0x200); r.set(new TextEncoder().encode('SEGA MEGA DRIVE '), 0x100); let a = 0x200;
  const w = (...x) => { for (const y of x) { v.setUint16(a, y); a += 2; } }; w(0x13fc, 0x40, 0xa1, 9, 0x13fc, 0x40, 0xa1, 0xb); const loop = a;
  w(0x13fc, 0x40, 0xa1, 3, 0x13fc, 0x40, 0xa1, 5, 0x4e71, 0x4e71, 0x13f9, 0xa1, 3, 0xff, 0x10, 0x13f9, 0xa1, 5, 0xff, 0x11, 0x33fc, 0x4242, 0xff, 0x12); const imm = a - 6; w(0x6000, (loop - (a + 2)) & 0xffff); return { rom: r, imm };
}

test('keys: defaults work, a new key replaces the old one, shared keys are found', () => {
  let c = I.defaultControls(); assert.deepEqual(I.actionsFor(c, 'KeyX'), [[0, 'a']]); assert.deepEqual(I.actionsFor(c, 'Escape'), [[0, 'menu']]); assert.deepEqual(I.actionsFor(c, 'F5'), []);
  assert.deepEqual(I.conflicts(c, 'solo', 'b', 'KeyX'), [{ set: 'solo', action: 'a' }]); assert.deepEqual(I.conflicts(c, 'solo', 'a', 'KeyX'), []);
  c = I.bind(c, 'solo', 'b', 'KeyX'); assert.deepEqual(I.actionsFor(c, 'KeyX').map((x) => x[1]).sort(), ['a', 'b']); assert.deepEqual(I.actionsFor(c, 'KeyZ'), []);
  assert.deepEqual(I.defaultControls().sets.solo.b, ['KeyZ'], 'the defaults themselves never change');
});
test('two people on one keyboard share no key, and every set covers every button', () => {
  const c = { ...I.defaultControls(), players: 'split' }, seen = new Map();
  for (const [id] of I.keyboardSets(c)) for (const [a, list] of Object.entries(c.sets[id])) for (const k of list) { assert.ok(!seen.has(k), k + ' is used twice: ' + a + ' and ' + seen.get(k)); seen.set(k, a); }
  assert.deepEqual(I.actionsFor(c, 'KeyD'), [[0, 'right']]); assert.deepEqual(I.actionsFor(c, 'ArrowRight'), [[1, 'right']]);
  for (const id of ['solo', 'left', 'right', 'pad']) for (const b of ['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select']) assert.ok(c.sets[id][b]?.length, id + ' ' + b);
});
test('saved controls survive storage, and damaged ones fall back', () => {
  const c = I.bind(I.defaultControls(), 'pad', 'a', 'b5'); c.turbo = ['a']; c.players = 'mixed'; const back = I.readControls(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(back, c); assert.equal(I.readControls(c, false).players, 'auto', 'a handheld has one player');
  for (const bad of [null, 5, 'x', [], { sets: 7 }, { sets: { solo: { a: 'KeyQ', nonsense: ['KeyB'], menu: [] } }, turbo: ['fly', 3] }]) assert.deepEqual(I.readControls(bad), I.defaultControls(), JSON.stringify(bad));
});
test('gamepads: sticks and buttons, players by order, names in words', () => {
  const held = I.padInputs({ buttons: [{ pressed: true }, { pressed: false }], axes: [0.9, -0.8, 0.1] }), c = I.defaultControls(); assert.deepEqual(held, ['b0', 'a0+', 'a1-']);
  assert.equal(I.readPad(c.sets.pad, held).mask, maskOf(['b', 'right', 'up'])); assert.deepEqual(I.readPad(c.sets.pad, ['b16']).hot, ['menu']);
  assert.deepEqual([0, 1, 2].map((n) => I.padPlayer(c, n, true)), [0, 1, 0]); assert.equal(I.padPlayer(c, 1, false), 0); assert.equal(I.padPlayer({ ...c, players: 'mixed' }, 0, true), 1);
  assert.equal(I.padName('Pad Pro (STANDARD GAMEPAD Vendor: 1234 Product: 5678)'), 'Pad Pro'); assert.equal(I.padName('045e-02fd-Wireless Pad'), 'Wireless Pad'); assert.equal(I.padName(''), 'Gamepad');
  assert.deepEqual(['KeyA', 'Digit3', 'ArrowUp', 'Numpad4', 'b0', 'a0-', 'a3+', 'b30', 'F5'].map(I.inputName), ['A', '3', 'Up arrow', 'Numpad 4', 'Bottom button', 'Left stick left', 'Right stick down', 'Button 31', 'F5']);
});
test('turbo presses and lets go, and leaves other buttons alone', () => {
  const both = maskOf(['a', 'b']), t = Array.from({ length: 60 }, (_, f) => I.turboMask(both, maskOf(['a']), f)); assert.ok(t.every((m) => m & maskOf(['b'])));
  assert.equal(t.filter((m, i) => m & maskOf(['a']) && !(t[i - 1] & maskOf(['a']))).length, 10);
});

test('picture: original shape, square pixels, fill, whole steps', () => {
  const box = { bw: 390, bh: 500, w: 256, h: 224, dpr: 3 }, real = L.ratio('real', 256, 224, 1.3061, 'nes', 390 / 500); assert.equal(real, 1.3061);
  let f = L.fitPicture({ ...box, ratio: real, whole: false }); assert.equal(f.w, 390); assert.ok(Math.abs(f.w / f.h - real) < 0.01);
  f = L.fitPicture({ ...box, ratio: real, whole: true }); assert.equal(f.ph % 224, 0); assert.ok(f.w <= 390 && Math.abs(f.pw / f.ph - real) < 0.01);
  f = L.fitPicture({ ...box, ratio: L.ratio('square', 256, 224, 1.3, 'nes', 1), whole: true }); assert.deepEqual([f.pw % 256, f.ph % 224, f.pw / 256], [0, 0, f.ph / 224]);
  f = L.fitPicture({ ...box, ratio: L.ratio('fill', 256, 224, 1.3, 'nes', 390 / 500), whole: false }); assert.deepEqual([f.w, f.h], [390, 500]);
  f = L.fitPicture({ bw: 100, bh: 100, w: 256, h: 224, dpr: 1, ratio: 256 / 224, whole: true }); assert.ok(f.w <= 100 && f.w > 98, 'a screen smaller than the game still gets a picture');
  assert.equal(L.ratio('real', 160, 144, 0, 'gb', 1), 10 / 9); assert.equal(L.ratio('real', 320, 224, 0, 'segaMD', 1), 320 / 224);
  for (const s of [[320, 300], [430, 520], [844, 390], [1366, 700], [1920, 1000]]) for (const dpr of [1, 1.25, 2, 3]) for (const whole of [true, false]) { const g = L.fitPicture({ bw: s[0], bh: s[1], w: 240, h: 160, ratio: 1.5, whole, dpr }); assert.ok(g.w <= s[0] && g.h <= s[1]); }
});
test('touch: parts stay in their area, thumbs reach diagonals and two buttons at once', () => {
  const area = { left: 10, top: 500, width: 370, height: 316 }, part = { left: 14, top: 560, width: 154, height: 154 };
  assert.deepEqual(L.clampMove(part, area, -100, 999), [-4, 102]); assert.deepEqual(L.clampMove(part, area, 5, -5), [5, -5]); assert.deepEqual(L.clampMove({ ...part, width: 400 }, area, 50, 0), [0, 0]);
  assert.deepEqual(L.dirsAt(50, 0, 150), ['right']); assert.deepEqual(L.dirsAt(40, 40, 150), ['right', 'down']); assert.deepEqual(L.dirsAt(-40, -38, 150), ['left', 'up']); assert.deepEqual(L.dirsAt(3, 3, 150), []);
  const b = [{ id: 'b', box: { left: 0, top: 0, width: 60, height: 60 } }, { id: 'a', box: { left: 70, top: 0, width: 60, height: 60 } }]; assert.deepEqual(L.hits(65, 30, b), ['b', 'a']); assert.deepEqual(L.hits(20, 30, b), ['b']); assert.deepEqual(L.hits(20, 200, b), []);
  const t = { size: 110, opacity: 60, lefty: true, buzz: false, upright: { dpad: [0.1, -0.2] }, sideways: {} }; assert.deepEqual(L.readTouch(JSON.parse(JSON.stringify(t))), t); assert.deepEqual(L.readTouch({ size: 900, opacity: 'x', upright: { dpad: ['a'] } }), { ...L.defaultTouch(), size: 130 }); assert.deepEqual(L.readTouch(null), L.defaultTouch());
});

test('slots: index, times in words, one file with everything', () => {
  const pic = 'data:image/png;base64,AAAA', now = new Date(2026, 5, 10, 15, 0).getTime(); assert.equal(S.readIndex(null).length, 6); assert.deepEqual(S.readIndex('{broken'), Array(6).fill(null));
  assert.deepEqual(S.readIndex(JSON.stringify([null, { t: 5, pic }, { t: 'x' }, { t: 6, pic: 'javascript:1' }])).slice(0, 4), [null, { t: 5, pic }, null, { t: 6, pic: '' }]);
  assert.equal(S.when(now - 5000, now), 'Just now'); assert.equal(S.when(now - 300000, now), '5 min ago'); assert.match(S.when(now - 3 * 3600000, now, 'en-GB'), /^Today, 12:00/); assert.match(S.when(now - 5 * 86400000, now, 'en-GB'), /^5 Jun, 15:00/); assert.match(S.when(now - 400 * 86400000, now, 'en-GB'), /2025/);
  const b = { game: 'abc', title: 'Moth', sram: 'AAEC', slots: [{ n: 2, t: 7, pic, data: 'BBBB' }] }; assert.deepEqual(S.unpackSaves(S.packSaves(b), 'abc'), b);
  assert.throws(() => S.unpackSaves(S.packSaves(b), 'other'), /another game \(Moth\)/); assert.throws(() => S.unpackSaves('PK..', 'abc'), /not a saves file/); assert.throws(() => S.unpackSaves(S.packSaves({ ...b, sram: '<', slots: [{ n: 9, t: 1, pic, data: 'AA' }] }), 'abc'), /no saves/);
});
test('palettes: eight, readable, applied to the real four greys', async () => {
  assert.equal(P.PALETTES.length, 8); const lum = (c) => ((c >> 16) * 2 + ((c >> 8) & 255) * 5 + (c & 255)) / 8; for (const p of P.PALETTES) assert.ok(p.shades.every((c, i) => !i || lum(c) < lum(p.shades[i - 1]) - 8), p.name + ' goes from light to dark');
  const grey = new Uint32Array([0xfffffbff, 0xffadaaad, 0xff525152, 0xff000000]), out = P.tint({ w: 4, h: 1, data: new Uint8ClampedArray(grey.buffer) }, 'ember'), px = [...new Uint32Array(out.data.buffer)].map((v) => ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255)); assert.deepEqual(px, P.PALETTES.find((p) => p.id === 'ember').shades);
  const rom = (await kit('gbc')).rom.slice(); assert.equal(P.isMono('gb', rom), false); rom[0x143] = 0; assert.equal(P.isMono('gb', rom), true); assert.equal(P.isMono('nes', rom), false);
  const m = await machine('gb', rom, 'mono.gb'); m.run(120); const t = P.tint(m.picture(), 'lagoon'), n = new Set(new Uint32Array(t.data.buffer)).size; assert.ok(n > 1 && n <= 4, n + ' colours');
});
test('clips: mp4 where it can be written, webm next, nothing otherwise', () => {
  assert.match(V.clipType(() => true), /^video\/mp4/); assert.equal(V.clipExt('video/mp4;codecs=x'), '.mp4'); assert.match(V.clipType((t) => /webm/.test(t)), /vp9/); assert.equal(V.clipType(() => false), null); assert.equal(V.clipType(() => { throw new Error('no'); }), null); assert.equal(V.clock(61500), '1:01');
});

test('codes: every format is read, wrong ones are explained with an example', () => {
  assert.deepEqual(K.readCode('nes', 'sxiopo').parts[0].kind, 'rom'); assert.deepEqual(K.readCode('nes', '0075:09\n0076:01').parts.map((p) => [p.kind, p.address, p.value]), [['ram', 0x75, 9], ['ram', 0x76, 1]]);
  assert.deepEqual(K.readCode('gba', '82000000 1234').raw, ['82000000 1234']); assert.deepEqual(K.readCode('gba', '0200000000000012 + 32000000 0012').raw, ['02000000 00000012', '32000000 0012']);
  let p = K.readCode('psx', '800A1234 0063').parts[0]; assert.deepEqual([p.address, p.value, p.size], [0x800a1234, 0x63, 2]); p = K.readCode('psx', '300A1234 0063').parts[0]; assert.deepEqual([p.address, p.size], [0x800a1234, 1]);
  p = K.readCode('segaMS', '00C010-09').parts[0]; assert.deepEqual([p.address, p.value], [0xc010, 9]);
  assert.throws(() => K.readCode('psx', 'D00A1234 0063'), /starts with D0/); assert.throws(() => K.readCode('nes', '  '), /Type a code/);
  for (const s of ['nes', 'gb', 'snes', 'segaMD', 'segaMS', 'segaGG', 'gba', 'psx', 'lynx', 'pce', 'atari2600', 'atari7800']) assert.throws(() => K.readCode(s, 'hello there'), /is not a code for this system\. [A-Z].*such as/, s);
});
test('codes: every example in a hint is a code that works there', () => {
  for (const s of ['nes', 'gb', 'snes', 'segaMD', 'segaMS', 'segaGG', 'gba', 'psx', 'lynx']) { const all = [...K.codeHint(s).matchAll(/such as ([0-9A-Z:-]+(?: [0-9A-F]{4}\b)?)/g)].map((m) => m[1]); assert.ok(all.length >= 1, s); for (const c of all) { const r = K.readCode(s, c); assert.equal(r.parts.length + r.raw.length, 1, s + ' ' + c); } }
});
test('NES: both controllers, codes on and off, and a state that goes on the same', async () => {
  const m = await machine('nes', nesRom(), 't.nes'), z = () => [...m.read(0x10, 4)], c = new K.Codes(m, coreSystem('nes'), 0);
  m.pad(maskOf(['a'])); m.pad(maskOf(['b', 'up']), 1); m.run(3); assert.deepEqual(z().slice(0, 3), [0x80, 0x48, 0x42]); m.pad(0); m.pad(0, 1);
  c.set([encodeGameGenie('nes', 0x8026, 0x55)]); m.run(3); assert.equal(z()[2], 0x55); c.set([encodeGameGenie('nes', 0x8026, 0x66, 0x41)]); m.run(3); assert.equal(z()[2], 0x42, 'a code for another version does nothing');
  c.set(['8026?42:77', '0013:05']); for (let i = 0; i < 5; i++) { c.tick(); m.run(1); } assert.equal(z()[2], 0x77); assert.equal(z()[3], 6, 'held at 5, then the game adds one'); c.set([]); m.run(3); assert.equal(z()[2], 0x42); assert.equal(c.active, false);
  assert.throws(() => c.set(['5000:01', '0013:07']), /does not have/); c.tick(); assert.equal(z()[3], 7, 'the good code still applies');
  const s = m.saveState(); m.run(9); const one = z(); m.loadState(s); m.run(9); assert.deepEqual(z(), one);
  const turbo = maskOf(['a']); let presses = 0, before = 0; for (let f = 0; f < 60; f++) { m.pad(I.turboMask(turbo, turbo, f)); m.run(1); const now = z()[0] & 0x80; if (now && !before) presses++; before = now; } assert.ok(presses >= 9 && presses <= 11, presses + ' presses in a second');
});
test('SNES and Genesis: Game Genie, Action Replay and the second controller', async () => {
  let m = await machine('snes', snesRom(), 't.sfc'), c = new K.Codes(m, coreSystem('snes'), 0); m.pad(maskOf(['a']), 1); m.run(3); assert.deepEqual([...m.read(0x7e0012, 2)], [0, 0x80]);
  c.set([encodeGameGenie('snes', 0x8004, 0x77)]); m.run(3); assert.equal(m.read(0x7e0010, 1)[0], 0x77); c.set(['7E002009']); c.tick(); m.run(2); assert.equal(m.read(0x7e0020, 1)[0], 9); assert.equal(m.read(0x7e0010, 1)[0], 0x42);
  const g = mdRom(); m = await machine('segaMD', g.rom, 't.gen'); c = new K.Codes(m, coreSystem('segaMD'), 0); const rest = m.read(0xff0010, 1)[0]; m.pad(maskOf(['b']), 1); m.run(2); assert.notEqual(m.read(0xff0010, 1)[0], rest);
  c.set([encodeGameGenie('segaMD', g.imm, 0x7777)]); m.run(2); assert.deepEqual([...m.read(0xff0012, 2)], [0x77, 0x77]); c.set([g.imm.toString(16).padStart(6, '0') + ':6666']); m.run(2); assert.deepEqual([...m.read(0xff0012, 2)], [0x66, 0x66]);
  c.set(['FF00201234']); c.tick(); assert.deepEqual([...m.read(0xff0020, 2)], [0x34, 0x12], 'stored as the 68000 keeps it');
});
test('Game Boy, Master System and GBA: codes reach the game and leave it as it was', async () => {
  const gb = await kit('gbc'), hash = (m) => { let h = 0; for (const b of m.picture().data) h = (h * 31 + b) | 0; return h; }, play = async (codes) => { const m = await machine('gb', gb.rom, gb.name), c = new K.Codes(m, coreSystem('gb'), gb.rom.length); m.reset(); c.set(codes); m.reset(); m.run(120); return [m, c, hash(m)]; };
  const [, , plain] = await play([]), [m, c, broken] = await play([encodeGameGenie('gb', 0x150, 0x76, gb.rom[0x150])]); assert.notEqual(broken, plain, 'the code changes the game'); c.set([]); m.reset(); m.run(120); assert.equal(hash(m), plain, 'switched off, the game is whole again');
  c.set(['01AAA0D0']); c.tick(); assert.equal(m.read(0xd0a0, 1)[0], 0xaa); assert.throws(() => c.set([encodeGameGenie('gb', 0x150, 0x76, gb.rom[0x150] ^ 1)]), /another version/);
  const sms = await kit('sms'), s = await machine('segaMS', sms.rom, sms.name), sc = new K.Codes(s, coreSystem('segaMS'), 0); sc.set(['00D000-5A']); sc.tick(); assert.equal(s.read(0xd000, 1)[0], 0x5a);
  const run = async (codes) => { const x = await machine('segaMS', sms.rom, sms.name), k = new K.Codes(x, coreSystem('segaMS'), 0); k.set(codes); x.reset(); x.run(90); return hash(x); }; assert.notEqual(await run([encodeGameGenie('segaGG', 0, 0x76, sms.rom[0])]), await run([]), 'a Game Genie code changes the game (here it halts at the first byte)');
  const gba = await kit('gba'), a = await machine('gba', gba.rom, gba.name), ac = new K.Codes(a, coreSystem('gba'), gba.rom.length); ac.set(['82000000 1234', '02000010:63', '08000100:77']); ac.tick(); a.run(3); assert.deepEqual([...a.read(0x02000000, 2), ...a.read(0x02000010, 1), ...a.read(0x08000100, 1)], [0x34, 0x12, 0x63, 0x77]); ac.set([]); assert.equal(a.read(0x08000100, 1)[0], gba.rom[0x100]);
});
