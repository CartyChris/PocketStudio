// ROM tools on homebrew only: RAM search, disassemblers, address maps, tiles, searches, cheat codes, and the agent tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load, root } from '../rom/harness.mjs';

const { Machine } = await load('lib/pocketcore/runtime'), { coreSystem, coreSystemForFile } = await load('lib/pocketcore/systems');
const { RamSearch, parseScript, play, watch, freezeTest, peek } = await load('lib/romtools/ramsearch');
const { disassemble } = await load('lib/romtools/disasm/index'), { romMap, showAddress } = await load('lib/romtools/map');
const G = await load('lib/romtools/gfx'), S = await load('lib/romtools/search'), C = await load('lib/romtools/cheats'), { applyMod } = await load('lib/emu/mods');
const { romTools } = await load('lib/romtools/tools'), { buildRom } = await load('lib/forge/index'), { assemble } = await load('lib/forge/asm/core');
const { m6502 } = await load('lib/forge/asm/m6502'), { z80, sm83 } = await load('lib/forge/asm/z80');
const golden = (n) => JSON.parse(readFileSync(`${root}/tests/rom/golden/${n}.json`)), bytes = (h) => new Uint8Array(Buffer.from(h, 'hex'));
const asset = async (n) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + n));
const starter = async (id) => (await buildRom(new Map(readdirSync(`${root}/templates/make-${id}`).filter((f) => f !== 'template.json').map((f) => [f, readFileSync(`${root}/templates/make-${id}/${f}`, 'utf8')])), asset)).rom;
const boot = async (rom, sys) => { const m = await Machine.create(readFileSync(`${root}/cores/dist/${sys.core}.wasm`), { options: sys.options, ramBase: sys.ramBase }); m.load(rom, 'game.' + sys.exts[0]); return m; };
const nes = await starter('nes'), NES = coreSystem('nes');

for (const [name, cpu] of [['m6502', m6502], ['z80', z80], ['sm83', sm83]]) test(name + ' disassembly assembles back to the same bytes', () => {
  const wrong = [];
  for (const [line, hex] of golden(name)) {
    const i = disassemble(name === 'm6502' ? '6502' : name, bytes(hex), 0, 1)[0];
    try { const got = Buffer.from(assemble({ files: new Map([['t.asm', i.text]]), entry: 't.asm', cpu }).sections.get('code')[0].bytes).toString('hex'); if (got !== hex) wrong.push(`${line} (${hex}) → ${i.text} → ${got}`); } catch (e) { wrong.push(`${line} (${hex}) → ${i.text}: ${e.message.slice(0, 80)}`); }
  }
  assert.deepEqual(wrong.slice(0, 12), [], wrong.length + ' differ');
});
const norm = (s) => s.toLowerCase().replace(/\s+/g, '').replace(/\.l\b(?=,|$|\))/g, '');
for (const [name, cpu, pc] of [['arm', 'arm', 0x08000000], ['thumb', 'thumb', 0x08000000], ['m68k', '68000', 0x1000]]) test(name + ' disassembly agrees with capstone', () => {
  const list = golden('dis-' + name), wrong = []; let refused = 0;
  for (const [want, hex] of list) { const i = disassemble(cpu, bytes(hex), pc, 1)[0]; if (!i.valid) { refused++; if (process.env.SHOW && name !== 'arm') console.log('refused', hex, want); continue; } if (/#\d+, #\d+$/.test(want)) continue; if (norm(i.text) !== norm(want)) wrong.push(`${hex}: want ${want} got ${i.text}`); }
  if (process.env.SHOW) console.log(name, list.length, 'refused', refused, 'wrong', wrong.length, '\n' + wrong.slice(0, 25).join('\n'));
  assert.ok(wrong.length <= list.length * 0.1, wrong.length + ' of ' + list.length + ': ' + wrong.slice(0, 5).join(' | '));
});
test('65816 follows the accumulator and index width', () => {
  assert.deepEqual(disassemble('65816', bytes('c230a93412a20001e220a905'), 0x8000, 9).map((i) => i.text), ['REP #$30', 'LDA #$1234', 'LDX #$0100', 'SEP #$20', 'LDA #$05']);
});

test('RAM search finds the NES starter player and a freeze proves it', async () => {
  const m = await boot(nes, NES); play(m, parseScript('30'));
  const s = new RamSearch(m, NES), start = s.count;
  for (let i = 0; i < 2; i++) { play(m, parseScript('right:5')); s.filter({ op: 'increased' }); play(m, parseScript('10')); s.filter({ op: 'unchanged' }); play(m, parseScript('left:4')); s.filter({ op: 'decreased' }); }
  const hits = s.list(); assert.ok(hits.some((h) => h.address === 0), JSON.stringify(hits)); assert.ok(hits.length < 8 && start > 1000, hits.length + ' of ' + start);
  const w = watch(m, NES, [0], 1, parseScript('right:6'), 1); assert.ok(w.series[0].at(-1) > w.series[0][0]);
  const f = freezeTest(m, NES, 0, 1, 40, parseScript('right:10')); assert.equal(f.before, f.before | 0); assert.ok(f.normal !== f.held && f.pixels > 0, JSON.stringify([f.normal, f.held, f.pixels]));
});
test('Genesis memory reads in console order', async () => {
  const rom = new Uint8Array(0x20000), sys = coreSystem('segaMD');
  rom.set(bytes('00fffe0000000200')); rom.set(new TextEncoder().encode('SEGA MEGA DRIVE '), 0x100);
  rom.set(bytes('13fc001200ff000133fc345600ff0010527900ff002060f8'), 0x200);      // move.b, move.w, then addq.w #1,$FF0020 forever
  const m = await boot(rom, sys); m.run(3, false);
  assert.deepEqual([peek(m, sys, 0xff0001, 1), peek(m, sys, 0xff0010, 2), peek(m, sys, 0xff0010, 1)], [0x12, 0x3456, 0x34]);
  const s = new RamSearch(m, sys, 2); m.run(1, false); s.filter({ op: 'changed' }); assert.deepEqual(s.list().map((h) => h.address), [0xff0020]);
});
test('maps go both ways', async () => {
  for (const [id, sys] of [['nes', 'nes'], ['gbc', 'gb'], ['sms', 'segaMS'], ['a26', 'atari2600'], ['gba', 'gba']]) { const rom = await starter(id), m = romMap(sys, rom); for (const o of [m.header, m.header + 0x123, m.header + 0xfff]) { const p = m.toCpu(o); assert.equal(m.toFile(p.address, p.bank), o, id + ' ' + o.toString(16) + ' ' + showAddress(sys, p)); } }
  assert.equal(romMap('nes', nes).toFile(0xc000), 16);
});
test('tiles round trip in every format', () => {
  for (const f of G.TILE_FORMATS) { const px = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + (i >> 3)) % G.tileColors(f)); assert.deepEqual(G.decodeTile(G.encodeTile(px, f), 0, f), px, f); }
  const s = G.tileSheet(nes, 16 + 0x4000, 32, 'nes'); assert.equal(s.data.length, s.w * s.h * 4);
});
test('searches', () => {
  assert.deepEqual(S.findBytes(bytes('a9018d0020a9028d0020'), 'A9 ?? 8D 00 20'), [0, 5]);
  const odd = Uint8Array.from([9, 9, ...Array.from('SCORE', (c) => c.charCodeAt(0) - 55), 9]), hit = S.relativeSearch(odd, 'SCORE')[0]; assert.equal(hit.offset, 2); assert.equal(hit.table.A, 10); assert.equal(S.decodeText(odd, 2, 5, hit.table), 'SCORE');
  const d = S.diffRoms(bytes('0001020304050607'), bytes('0009020304050907')); assert.equal(d.bytes, 2); assert.ok(S.freeSpace(nes).length);
});
test('Game Genie codes decode, encode and become edits', () => {
  assert.deepEqual([C.decodeCheat('nes', 'SXIOPO').address, C.decodeCheat('nes', 'SXIOPO').value], [0x91d9, 0xad]);
  for (const [sys, a, v, k] of [['nes', 0x9123, 0x5a], ['nes', 0xc123, 0xa5, 0x3c], ['gb', 0x4a17, 0x12], ['gb', 0x1234, 0xfe, 0x77], ['snes', 0x80c123, 0x9d], ['segaMD', 0x012344, 0x4e71]]) { const c = C.decodeCheat(sys, C.encodeGameGenie(sys, a, v, k)); assert.deepEqual([c.address, c.value, c.compare], [a, v, k], sys); }
  const ops = C.cheatToOps('nes', nes, C.decodeCheat('nes', C.encodeGameGenie('nes', 0xc000, 0xea, nes[16]))); const r = applyMod(nes, { ops }, 'nes'); assert.deepEqual(r.errors, []); assert.equal(r.bytes[16], 0xea);
});
test('the agent tools work end to end', async () => {
  const files = new Map([['game.nes', nes]]), T = Object.fromEntries(romTools.map((t) => [t.name, t]));
  const ctx = { list: () => [...files.keys()], readText: (p) => (typeof files.get(p) === 'string' ? files.get(p) : null), readBytes: async (p) => files.get(p) || null, write: async (p, d) => { files.set(p, d); }, remove: async () => {}, machine: async (rom, n) => ({ machine: await boot(rom, coreSystemForFile(n)), system: coreSystemForFile(n) }), png: async () => 'data:image/png;base64,' };
  const go = async (n, a) => { const r = await T[n].run({ rom: 'game.nes', ...a }, ctx); if (process.env.SHOW) console.log('--', n, '\n' + r.text); assert.notEqual(r.ok, false, n + ': ' + r.text); return r.text; };
  assert.match(await go('rom.info', {}), /NES/); assert.match(await go('rom.disassemble', { at: '$C000', count: 6 }), /SEI/); assert.match(await go('rom.find_text', { text: 'SCORE' }), /0x/); await go('rom.free_space', {}); await go('rom.tiles', {}); await go('rom.find_bytes', { pattern: '78 D8' }); await go('rom.find_pointers', { at: '0x10' });
  await go('ram.search', { step: 'start', script: '30' }); await go('ram.search', { step: 'filter', script: 'right:5', op: 'increased' }); await go('ram.search', { step: 'filter', script: 'left:4', op: 'decreased' }); assert.match(await go('ram.search', { step: 'list' }), /\$0000/); await go('ram.search', { step: 'watch', address: '$00', script: 'right:8' }); assert.match(await go('ram.search', { step: 'freeze', address: '$00', value: 40, script: 'right:10' }), /pixel/);
  await go('rom.make_mod_op', { at: '$C000', to: 'EA' }); assert.match(files.get('mods/game.mod.json'), /"from": "78"/); await go('rom.cheat', { code: '0000:28' });
});
