// What a game file really holds: archives, wrong names, things that are no game (lib/emu/container.ts), and how a run is prepared from them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fflate from 'fflate';
import { load, root } from '../rom/harness.mjs';
const C = await load('lib/emu/container'), P = await load('lib/emu/prepare'), RT = await load('lib/pocketcore/runtime'), Imp = await load('lib/pocketcore/systems');
const nes = new Uint8Array(readFileSync(join(root, 'templates', 'nes', 'color-lab.nes'))), gba = new Uint8Array(readFileSync(join(root, 'templates', 'gba', 'spark-catcher.gba')));
const text = (s) => new TextEncoder().encode(s), blobs = new Map(), bin = (id, b) => { blobs.set(id, new Blob([b])); return { bin: true, id, size: b.length, mime: 'application/octet-stream' }; };
const deps = { getBlob: async (id) => blobs.get(id), vendor: 'https://pf.test/vendor/', localCores: ['fceumm'] };
const run = (name, bytes, set = {}) => P.prepareGame({ [name]: bin(name, bytes) }, name, set, deps);
const gb = (fill = {}) => { const b = new Uint8Array(0x8000); b.set([0xce, 0xed, 0x66, 0x66], 0x104); for (const [k, v] of Object.entries(fill)) b.set(v, +k); return b; };

test('things that are no game are named in plain words', () => {
  for (const [bytes, says] of [[new Uint8Array(), /empty/], [text('\n<!DOCTYPE html><html><title>Download</title>'), /web page/], [text('version https://git-lfs.github.com/spec/v1\noid'), /Git LFS/], [text('{"message":"Not Found"}'), /error message/], [text('PATCH\0\0'), /a patch/], [text('Rar!\x1a'), /RAR/], [new Uint8Array([0x89, 0x50, 0x4e, 0x47]), /picture/], [new Uint8Array([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70]), /video/], [text('%PDF-1.4'), /PDF/]]) assert.match(C.notAGame(bytes), says);
  for (const b of [nes, gba, gb(), new Uint8Array(32768)]) assert.equal(C.notAGame(b), '');
});

test('the game inside a ZIP or gzip is found: asked-for kind first, then the biggest', () => {
  const zip = fflate.zipSync({ 'read me.txt': text('hi'), '__MACOSX/x.gb': gb(), 'extra/small.gb': gb().subarray(0, 0x4000), 'extra/Big.gb': gb(), 'other.nes': nes });
  assert.equal(C.openGame(zip, 'thing.gb', fflate).name, 'Big.gb'); assert.equal(C.openGame(zip, 'thing.nes', fflate).name, 'other.nes');
  assert.deepEqual(C.openGame(fflate.gzipSync(nes), 'a.nes.gz', fflate).bytes, nes); assert.equal(C.openGame(nes, 'x/a.nes', fflate).note, undefined);
  assert.equal(C.openGame(fflate.zipSync({ 'rom1.6e': new Uint8Array(9000) }), 'pacman.zip', fflate), null, 'an arcade set stays packed'); assert.equal(C.openGame(zip.subarray(0, 200), 'broken.gb', fflate), null);
});

test('a ZIP named like a cartridge, or a plain ZIP, starts the game inside', async () => {
  const p = await run('My Game.gb', fflate.zipSync({ 'readme.txt': text('x'), 'real.gbc': gb() }));
  assert.equal(p.page.core, 'pocket'); assert.equal(p.page.system, 'gb'); assert.equal(p.page.game, 'pf-emu/real.gbc'); assert.equal(p.page.saveKey, 'My Game', 'saves stay with the name in the project'); assert.match(p.log.join(), /Unpacked real\.gbc/);
  const z = await run('homebrew.zip', fflate.zipSync({ 'game.nes': nes })); assert.equal(z.page.system, 'nes'); assert.equal(z.page.core, 'pocket');
  const arcade = await run('set.zip', fflate.zipSync({ 'a.1': new Uint8Array(99) })); assert.equal(arcade.page.system, 'arcade');
  assert.match((await run('x.gb', fflate.zipSync({ 'a.txt': text('no') }))).message.body, /without a game/);
});

test('a wrong name is corrected, a page saved as a game is explained', async () => {
  const p = await run('oops.gb', nes); assert.equal(p.page.system, 'nes'); assert.equal(p.page.game, 'pf-emu/oops.nes'); assert.match(p.log.join(), /whatever its name says/);
  assert.match((await run('game.nes', text('<html><body>404'))).message.body, /web page/);
  const both = gb({ 0x7ff0: text('TMR SEGA') }); assert.equal((await run('dual.sms', both)).page.system, 'segaMS', 'a cartridge for two consoles keeps its name'); assert.equal((await run('dual.gb', both)).page.system, 'gb');
  assert.equal((await run('a.gb', nes, { system: 'gb' })).page.system, 'gb', 'a system chosen by hand is not overruled');
});

test('cartridges with odd headers start, and the file itself is not changed', () => {
  assert.equal(Imp.coreSystemForFile('Color Lines.cgb').id, 'gb');
  const odd = gb({ 0x104: [0xf6, 0x67, 0xc6, 0x6c] }), fixed = RT.prepareRom(odd, 'gbc'); assert.deepEqual([...fixed.subarray(0x104, 0x108)], [0xce, 0xed, 0x66, 0x66]); assert.equal(odd[0x104], 0xf6);
  const tiny = RT.prepareRom(gb().subarray(0, 0x150), 'gb'); assert.equal(tiny.length, 0x8000); const good = gb(); assert.equal(RT.prepareRom(good, 'gb'), good);
  const g = gba.slice(); g[0xb2] = 0; assert.equal(RT.prepareRom(g, 'gba')[0xb2], 0x96); assert.equal(g[0xb2], 0); assert.equal(RT.prepareRom(new Uint8Array(4096), 'gba').length, 4096);
});

test('a Master System game that switches to 224 lines is shown whole, before and after loading a state', async () => {
  const rom = new Uint8Array(0x8000); // wait half a second, then set VDP register 1 to 50h and register 0 to 06h (the tall mode), stop
  rom.set([0xf3, 0x21, 0, 0, 0x2b, 0x7c, 0xb5, 0x20, 0xfb, 0x3e, 0x50, 0xd3, 0xbf, 0x3e, 0x81, 0xd3, 0xbf, 0x3e, 0x06, 0xd3, 0xbf, 0x3e, 0x80, 0xd3, 0xbf, 0x18, 0xfe]);
  const m = await RT.Machine.create(readFileSync(join(root, 'cores', 'dist', 'genesis.wasm'))); m.load(rom, 'tall.sms');
  m.run(5); assert.equal(m.picture().h, 192); m.run(120); assert.equal(m.picture().h, 224); const s = m.saveState(); m.run(5); assert.ok(m.loadState(s)); m.run(2); assert.equal(m.picture().h, 224);
});

test('N64: header checksums as an independent program computes them, repaired after a mod in any byte order, left alone when unknown', async () => {
  const N = await load('lib/wasm/n64sum'), sums = (z) => N.sumsFor(z, 6102, 0xf8ca4ddc), read = (b) => { const v = new DataView(b.buffer, b.byteOffset); return [v.getUint32(0x10), v.getUint32(0x14)]; };
  const rom = Uint8Array.from({ length: 0x101000 }, (_, i) => Number((BigInt(i) * 2654435761n) >> 13n & 255n)); rom.set([0x80, 0x37, 0x12, 0x40]); assert.deepEqual(sums(rom), [0xf5ce50dc, 0x432fd320]);
  new DataView(rom.buffer).setUint32(0x10, 0xf5ce50dc); new DataView(rom.buffer).setUint32(0x14, 0x432fd320); const mod = rom.slice(); mod[0x2000] ^= 1; assert.ok(N.fixN64(rom, mod, sums)); assert.deepEqual(read(mod), sums(mod)); assert.notDeepEqual(read(mod), read(rom));
  for (const flip of [1, 3]) { const other = rom.map((_, i) => rom[i ^ flip]), m = other.slice(); m[0x2000 ^ flip] ^= 1; assert.ok(N.fixN64(other, m, sums)); assert.deepEqual(m.map((_, i) => m[i ^ flip]), mod); }
  const m = rom.slice(); m[0x2000] ^= 1; assert.equal(N.fixN64(rom, m), false, 'boot code we do not know'); const far = rom.slice(); assert.equal(N.fixN64(rom, far, sums), false, 'nothing to repair');
});
