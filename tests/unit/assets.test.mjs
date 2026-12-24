// The art and music library: valid drawings, converters whose output really builds, songs that really sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { load, root } from '../rom/harness.mjs';
const { ART, art, searchArt } = await load('lib/assets/sprites');
const C = await load('lib/assets/convert');
const Mu = await load('lib/assets/music');
const { assetTools } = await load('lib/assets/tools');
const { buildRom } = await load('lib/forge/index');
const { Machine } = await load('lib/pocketcore/runtime');
const asset = async (n) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + n));
const build = (system, files) => buildRom(new Map(Object.entries({ 'rom.json': JSON.stringify({ system, title: 'T' }), ...files })), asset);
const loud = async (core, rom, name) => { const m = await Machine.create(readFileSync(`${root}/cores/dist/${core}.wasm`)); m.load(rom, name); m.run(60, true, true); m.run(120, true, true); const a = m.audio(); let lo = 32767, hi = -32768; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };

test('every sprite is rectangular, valid and has a name of its own', () => {
  assert.ok(ART.length >= 120, String(ART.length));
  assert.equal(new Set(ART.map((a) => a.name)).size, ART.length);
  for (const a of ART) for (const f of a.frames) { assert.equal(f.length, a.h, a.name); for (const r of f) assert.match(r, new RegExp(`^[0-9A-F.]{${a.w}}$`), a.name); assert.ok(f.some((r) => /[0-9A-F]/.test(r)), a.name + ' has an empty frame'); }
  assert.equal(searchArt('hero')[0].name, 'hero');
});
const some = ['hero', 'slime', 'coin', 'grass', 'tree', 'panel'].map((n) => art(n));
test('C output builds for the GBA', async () => {
  const src = some.map(C.spriteToPocket).join('\n') + some.map(C.spriteToGba4bpp).join('\n');
  const { rom } = await build('gba', { 'main.c': '#include <pocket.h>\n#include "art.h"\nint main(void){ pk_init(); for(;;){ pk_clear(0); pk_sprite(8,8,hero[(pk_frames()/8)%hero_frames],hero_h); pk_pixel(0,0,coin_tiles[0]&15); pk_flip(); } }\n', 'art.h': src });
  assert.ok(rom.length > 4096);
});
const NES = (extra, chr) => `.org $C000\nreset:\n sei\n cld\n ldx #$FF\n txs\nw1: bit $2002\n bpl w1\nw2: bit $2002\n bpl w2\n${extra}\n lda #$80\n sta $2000\nloop: jmp loop\nirq: rti\n${chr ? `.org $FFFA\n.word irq, reset, irq\n.segment chr\n.org 0\n${chr}` : ''}`;
test('asm tiles build for NES, Game Boy Color and Master System', async () => {
  for (const a of some) assert.ok(C.spriteToTiles(a, 'nes').palette.length <= 4 && C.spriteToTiles(a, 'sms').palette.length <= 16);
  await build('nes', { 'main.asm': NES('', C.spriteToTiles(art('hero'), 'nes').asm) });
  await build('gbc', { 'main.asm': '.org $0150\nmain:\n di\nloop: jr loop\n' + C.spriteToTiles(art('hero'), 'gbc').asm });
  await build('sms', { 'main.asm': '.org 0\n di\nloop: jr loop\n.org $100\n' + C.spriteToTiles(art('dragon'), 'sms').asm });
});
test('generated songs make sound on the GBA and the NES', async () => {
  for (const s of [Mu.SONGS[0], Mu.findSong('boss')]) {
    const gba = await build('gba', { 'main.c': '#include <pocket.h>\n#include "song.h"\nint main(void){ pk_init(); song_start(); for(;;){ song_update(); pk_flip(); } }\n', 'song.h': Mu.toPocketC(s) });
    assert.ok(await loud('mgba', gba.rom, 'a.gba') > 1000, s.name + ' is silent on the GBA');
    const nes = await build('nes', { 'main.asm': NES(' jsr song_init') + 'nmi:\n pha\n txa\n pha\n tya\n pha\n jsr song_update\n pla\n tay\n pla\n tax\n pla\n rti\n' + Mu.toNesAsm(s) + '.org $FFFA\n.word nmi, reset, irq\n' });
    assert.ok(await loud('fceumm', nes.rom, 'a.nes') > 1000, s.name + ' is silent on the NES');
  }
});
test('every song is whole, audible and small as JavaScript', () => {
  assert.ok(Mu.SONGS.length >= 10);
  for (const s of Mu.SONGS) {
    for (const k of ['pulse1', 'pulse2', 'wave', 'noise']) assert.equal(s[k].length, s.pulse1.length, s.name + ' ' + k);
    assert.ok(s.pulse1.length <= 255 && s.pulse1.length % 8 === 0, s.name + ' ' + s.pulse1.length);
    assert.ok(Mu.toPcm(s, 8000).some((v) => Math.abs(v) > .1), s.name);
    const js = Mu.toWebAudio(s); assert.ok(js.length < 3072, s.name + ' ' + js.length); new vm.Script(js);
  }
});
test('quantize keeps to the limit and removes repeated and flipped tiles', () => {
  const w = 64, h = 32, px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([x * 4, y * 8, (x ^ y) * 3, 255], (y * w + x) * 4);
  for (const [n, d] of [[4, 'nes'], [16, '9bit'], [16, '6bit'], [16, '15bit'], [16, '12bit']]) for (const dither of [false, true]) { const q = C.quantize(px, w, h, n, dither, d); assert.ok(q.palette.length <= n && q.palette.length > 1, d); assert.ok(q.indices.every((i) => i < q.palette.length)); assert.equal(q.map.length, 32); }
  const half = art('ghost').frames[0], q = C.quantize(C.spriteToPixels(half).data, 16, 16, 16); assert.equal(q.tiles.length, 2); assert.ok(q.map[1].flipX && q.transparent);
});
test('the tools find, return, write and convert', async () => {
  const out = new Map(), ctx = { list: () => [...out.keys()], readText: (p) => out.get(p) ?? null, write: async (p, d) => void out.set(p, d), png: async () => 'data:image/png;base64,AAAA' }, run = (n, a) => assetTools.find((t) => t.name === n).run(a, ctx);
  assert.match((await run('assets.search', { query: 'enemy walk' })).text, /robot|zombie/);
  for (const format of ['pocket', 'gba', 'nes', 'gb', 'gbc', 'sms', 'gg', 'genesis', 'snes', 'png', 'html']) assert.equal((await run('assets.get', { names: 'hero, coin', format, path: 'art.' + format })).ok, true, format);
  assert.equal(out.size, 11); assert.equal((await run('assets.get', { names: 'herro', format: 'nes' })).ok, false);
  for (const system of ['nes', 'gb', 'gbc', 'sms', 'gg', 'gba', 'genesis', 'snes']) assert.equal((await run('assets.convert_image', { image: C.spriteToPixels(art('tree')), system })).ok, true, system);
  const im = (system, path) => run('assets.convert_image', { image: C.spriteToPixels(art('tree')), system, path });
  await im('gba', 'image.h'); await im('sms', 'image.asm'); await im('nes', 'nes.asm');
  await build('gba', { 'main.c': '#include <pocket.h>\n#include "image.h"\nint main(void){ pk_init(); for(;;){ pk_pixel(0,0,image_tiles[0]+image_map[1]+image_pal[1]); pk_flip(); } }\n', 'image.h': out.get('image.h') });
  await build('sms', { 'main.asm': '.org 0\n di\nloop: jr loop\n.org $100\n' + out.get('image.asm') });
  await build('nes', { 'main.asm': NES('', '').replace(/\n$/, '') + '\n' + out.get('nes.asm') + '.org $FFFA\n.word irq, reset, irq\n' });
  assert.match((await run('assets.music', {})).text, /dungeon/); assert.equal((await run('assets.music', { name: 'boss', format: 'nes', path: 's.asm' })).ok, true);
});
