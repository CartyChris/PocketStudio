// Emulation layer: system registry, verified ROM mods, game preparation (discs, BIOS, saves, cheats), host page, AI facts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unzipSync, strToU8 } from 'fflate';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '_emu-entry.ts'), ["export * as S from '../../lib/emu/systems';", "export * as M from '../../lib/emu/mods';", "export * as P from '../../lib/emu/prepare';",
  "export * as G from '../../lib/emu/page';", "export * as A from '../../lib/emu/analyze';", "export * as RT from '../../lib/preview/runtimes';", "export * as R from '../../lib/wasm/romlab';"].join('\n'));
await build({ entryPoints: [join(out, '_emu-entry.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'emu.mjs'), logLevel: 'warning' });
const { S, M, P, G, A, RT, R } = await import(pathToFileURL(join(out, 'emu.mjs')).href);

const nes = new Uint8Array(readFileSync(join(root, 'templates', 'nes', 'color-lab.nes')));
const gba = new Uint8Array(readFileSync(join(root, 'templates', 'gba', 'spark-catcher.gba')));
const blobs = new Map();
const bin = (id, bytes, mime = 'application/octet-stream') => { blobs.set(id, new Blob([bytes])); return { bin: true, id, size: bytes.length, mime }; };
const deps = { getBlob: async (id) => blobs.get(id), vendor: 'https://pf.test/vendor/', localCores: ['fceumm'] };

test('registry: every EmulatorJS 4.2.3 system, extensions, shared extensions, game files', () => {
  const ids = S.SYSTEMS.map((s) => s.id);
  for (const id of ['nes', 'snes', 'gb', 'gba', 'nds', 'n64', 'psx', 'psp', 'segaMD', 'segaCD', 'segaSaturn', 'arcade', 'dos', '3do', 'atari2600', 'lynx', 'ws', 'ngp', 'pce', 'c64', 'amiga']) assert.ok(ids.includes(id), id);
  assert.equal(S.systemForPath('a/b.gba'), 'gba');
  assert.equal(S.systemForPath('x.z64'), 'n64');
  assert.equal(S.systemForPath('README.md'), null, 'markdown is not a Mega Drive ROM');
  assert.equal(S.systemForPath('game.cue'), 'auto');
  assert.equal(S.byId('psp').threads, true);
  assert.match(S.byId('3ds').unsupported, /3DS/);
  const files = ['disc/game.cue', 'disc/game (Track 1).bin', 'disc/game (Track 2).bin', 'bios/scph5501.bin', 'other.bin', 'run.exe'];
  assert.deepEqual(files.filter((f) => S.isGameFile(f, files)), ['disc/game.cue', 'other.bin']);
  const t = RT.detectTarget({ 'README.md': '# hi', 'color-lab.nes': bin('n', nes), 'mods/color-lab.mod.json': '{}' });
  assert.equal(t.kind, 'emulator'); assert.equal(t.system, 'nes'); assert.equal(t.path, 'color-lab.nes');
});

test('mods: text by find/at, bytes, colours and palettes apply; wrong quotes are refused and reported', () => {
  const bg = Buffer.from(nes).indexOf(Buffer.from('BGCOLORS:')) + 9;
  const r = M.applyMod(nes, { ops: [
    { type: 'text', find: 'POCKETFORGE NES', to: 'MY MOD' },
    { type: 'bytes', at: '0x' + bg.toString(16), from: '0F010914', to: '0F122A16' },
    { type: 'text', find: 'NOT IN THIS ROM', to: 'X' },
    { type: 'text', at: 16, from: 'WRONG', to: 'X' },
    { type: 'text', find: 'PRESS A', to: 'THIS IS FAR TOO LONG TEXT' },
    { type: 'bytes', at: bg, from: 'FFFF', to: '0000' },
    { type: 'warp' }
  ] }, 'nes');
  assert.equal(r.applied, 2);
  assert.equal(r.errors.length, 5);
  assert.match(r.errors[0], /not found/); assert.match(r.errors[1], /expected "WRONG"/); assert.match(r.errors[2], /space holds 7/);
  assert.match(r.errors[3], /expected FFFF/); assert.match(r.errors[4], /unknown type/);
  assert.equal(new TextDecoder().decode(r.bytes.subarray(16, 31)), 'MY MOD         ');
  assert.deepEqual(Array.from(r.bytes.subarray(bg, bg + 4)), [0x0f, 0x12, 0x2a, 0x16]);
  assert.equal(nes[16], 'P'.charCodeAt(0), 'the original ROM is never modified');
  const dup = new Uint8Array(64); dup.set(strToU8('ABCDABCD'), 0);
  assert.match(M.applyMod(dup, { ops: [{ type: 'text', find: 'ABCD', to: 'Z' }] }, 'unknown').errors[0], /more than once; use "at" with one of 0x0, 0x4/);
  const mod = JSON.parse(readFileSync(join(root, 'templates', 'gba', 'mods', 'spark-catcher.mod.json'), 'utf8'));
  const g = M.applyMod(gba, mod, 'gba');
  assert.equal(g.applied, 2, g.errors.join('; '));
  assert.equal(g.checksumFixed, false, 'colour bytes are outside the header, so the GBA complement is unchanged');
  const at = Number(mod.ops[0].at);
  assert.equal(R.bgr555(g.bytes[at] | (g.bytes[at + 1] << 8)), R.bgr555(R.toBgr555('#ff5fb4')));
  const title = M.applyMod(gba, { ops: [{ type: 'text', find: 'SPARKCATCHER', to: 'SPARKMODDED!' }] }, 'gba');
  assert.equal(title.checksumFixed, true, 'editing the GBA header title repairs its checksum');
  assert.equal(R.fixChecksum('gba', title.bytes).changed, false);
  assert.match(M.applyMod(gba, { ops: [{ type: 'color', at: at, index: 0, from: '#000000', to: '#ffffff' }] }, 'gba').errors[0], /expected #000000/);
  assert.deepEqual(M.cheatsOf({ cheats: [{ desc: 'Lives', code: 'SXIOPO' }, { desc: 'off', code: 'X', enabled: false }, { code: '' }] }), [['Lives', 'SXIOPO']]);
  assert.match(M.parseMod('{oops').error, /not valid JSON/);
});

test('prepare: mod + patch applied to a copy, cheats, saves, local core vs CDN', async () => {
  const mod = JSON.stringify({ rom: 'color-lab.nes', ops: [{ type: 'text', find: 'POCKETFORGE NES', to: 'HELLO' }], cheats: [{ desc: 'Test', code: 'AAAAAA' }] });
  const files = { 'color-lab.nes': bin('rom', nes), 'mods/color-lab.mod.json': mod, 'saves/color-lab.state': bin('st', new Uint8Array([1, 2, 3])), 'saves/color-lab.srm': bin('srm', new Uint8Array([9])) };
  const quick = await P.prepareGame(files, 'color-lab.nes', {}, deps); assert.equal(quick.page.core, 'pocket', 'cartridges start in PocketCore'); assert.equal(quick.modded, true); assert.equal(quick.page.srm, 'saves/color-lab.srm');
  const p = await P.prepareGame(files, 'color-lab.nes', { core: 'fceumm' }, deps);
  assert.equal(p.message, undefined);
  assert.equal(p.page.core, 'fceumm'); assert.equal(p.page.dataPath, 'https://pf.test/vendor/emulatorjs/', 'self-hosted core');
  assert.equal(p.page.game, 'pf-emu/color-lab.nes'); assert.equal(p.modded, true);
  const modded = new Uint8Array(await p.blobs.get('__emu_game__').arrayBuffer());
  assert.equal(new TextDecoder().decode(modded.subarray(16, 21)), 'HELLO');
  assert.deepEqual(p.page.cheats, [['Test', 'AAAAAA']]);
  assert.equal(p.page.state, 'saves/color-lab.state'); assert.equal(p.page.srm, 'saves/color-lab.srm');
  const noResume = await P.prepareGame(files, 'color-lab.nes', { core: 'fceumm', resume: false, mods: false }, { ...deps, localCores: [] });
  assert.equal(noResume.page.state, undefined); assert.equal(noResume.page.game, 'color-lab.nes'); assert.equal(noResume.page.dataPath, S.EMU_CDN);
  const html = G.emulatorHtml(p.page);
  assert.match(html, /window\.EJS_core="fceumm"/); assert.match(html, /EJS_gameUrl="__PFURL__\(pf-emu\/color-lab\.nes\)"/);
  assert.match(html, /EJS_loadStateURL="__PFURL__\(saves\/color-lab\.state\)"/); assert.match(html, /EJS_cheats=\[\["Test","AAAAAA"\]\]/);
  assert.match(html, /emulatorjs\/loader\.js/); assert.match(html, /emu-save/);
});

test('prepare: cue/bin discs are zipped, system sniffed from bytes, BIOS picked from bios/, unsupported systems explained', async () => {
  const raw = new Uint8Array(18 * 2352); raw.set([0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0]); raw[15] = 2;
  const pv = 16 * 2352 + 24; raw.set(strToU8('CD001'), pv + 1); raw.set(strToU8('PLAYSTATION'), pv + 8);
  const cue = 'FILE "Game (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\nFILE "Game (Track 2).bin" BINARY\n  TRACK 02 AUDIO\n';
  const files = { 'ps1/Game.cue': cue, 'ps1/Game (Track 1).bin': bin('t1', raw), 'ps1/Game (Track 2).bin': bin('t2', new Uint8Array(4704)), 'bios/scph5501.bin': bin('b1', new Uint8Array(512)), 'bios/other.bin': bin('b2', new Uint8Array(4)) };
  const p = await P.prepareGame(files, 'ps1/Game.cue', {}, { ...deps, localCores: [] });
  assert.equal(p.system.id, 'psx');
  assert.match(p.log.join(' '), /Detected PlayStation from the file contents/);
  assert.equal(p.page.game, 'pf-emu/Game.zip');
  const z = unzipSync(new Uint8Array(await p.blobs.get('__emu_disc__').arrayBuffer()));
  assert.deepEqual(Object.keys(z).sort(), ['Game (Track 1).bin', 'Game (Track 2).bin', 'Game.cue']);
  assert.equal(p.page.bios, 'bios/scph5501.bin', 'the known BIOS name wins over other files');
  const cd = await P.prepareGame({ 'x.iso': bin('x', new Uint8Array(4096).fill(0).map((_, i) => i < 14 ? 'SEGADISCSYSTEM'.charCodeAt(i) : 0)) }, 'x.iso', {}, deps);
  assert.equal(cd.system.id, 'segaCD'); assert.match(cd.errors.join(' '), /needs a BIOS file you own/);
  const n3 = await P.prepareGame({ 'g.3ds': bin('3', new Uint8Array(16)) }, 'g.3ds', {}, deps);
  assert.match(n3.message.title, /not supported yet/);
  const ps2 = await P.prepareGame({ 'g.iso': bin('p', new Uint8Array(16)) }, 'g.iso', { system: 'ps2' }, deps);
  assert.equal(ps2.message.link.url, 'https://playjs.purei.org/');
});

test('AI facts: system, header, checksum, text with offsets, palettes, mod path', async () => {
  const f = await A.romFacts({ 'color-lab.nes': bin('rom2', nes) }, 'color-lab.nes', deps.getBlob);
  assert.equal(f.system, 'nes'); assert.equal(f.modPath, 'mods/color-lab.mod.json'); assert.equal(f.modExists, false);
  const t = A.factsText(f);
  assert.match(t, /0x000010: "POCKETFORGE NES"/); assert.match(t, /BGCOLORS:"  then bytes at 0x00007e: 0F 01 09 14/); assert.match(t, /does not exist yet/);
  const g = await A.romFacts({ 'spark-catcher.gba': bin('g2', gba) }, 'spark-catcher.gba', deps.getBlob);
  assert.equal(g.checksum, 'valid');
  assert.match(A.factsText(g), /Header: title=SPARKCATCHER/);
  assert.deepEqual(A.romCandidates({ 'a.gba': bin('a', gba), 'saves/a.state': bin('s', gba), 'x.txt': 'hi' }, 'x.txt', ''), ['a.gba']);
});

test('a second edit of the same place replaces the first one; edits elsewhere stay', () => {
  const rom = new Uint8Array(64); rom.set([...'PRESS START'].map((c) => c.charCodeAt(0)), 8);
  const { withAdditions, applyMod } = M, one = withAdditions(null, 'g.nes', [{ type: 'text', at: '0x8', from: 'PRESS START', to: 'PUSH START' }, { type: 'bytes', at: '0x30', from: '00', to: '01' }], [], rom);
  const two = JSON.parse(withAdditions(one, 'g.nes', [{ type: 'text', find: 'START', to: 'GO' }], [], rom)); assert.deepEqual(two.ops.map((o) => o.type + (o.find || o.at)), ['bytes0x30', 'textSTART']);
  assert.equal(applyMod(rom, two, 'nes').errors.length, 0); assert.equal(JSON.parse(withAdditions(one, 'g.nes', [{ type: 'text', find: 'START', to: 'GO' }])).ops.length, 3, 'without the ROM nothing is dropped');
});
