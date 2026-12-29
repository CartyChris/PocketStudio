// The C compilers and the example games: one game per console is compiled with the code the app ships (same compilers,
// same SDK packs), started in PocketCore, and must draw and react to buttons. Nintendo 64 is only compiled: PocketCore has no N64 core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { load, root } from './harness.mjs';
import { nodeKitHost } from '../../scripts/kit-tools.mjs';
const { buildKit } = await load('lib/forge/kits'), { Machine, maskOf, hashPicture } = await load('lib/pocketcore/runtime'), { coreSystem } = await load('lib/pocketcore/systems');
const base = nodeKitHost(), { COMPILER_MB } = await load('lib/studio/starters'), kits = join(root, 'public', 'vendor', 'kits');
// Notes which compiler files a console really uses, to check the download size the app shows.
let used = new Set(); const host = { cache: base.cache, tool: (n) => { used.add(n + '.js').add(n + '.data'); return base.tool(n); }, pack: (n) => { used.add(n + '.sdk.data'); return base.pack(n); } };
const dir = join(root, 'toolchain', 'starters'), out = join(root, 'tests', '.out', 'roms'); mkdirSync(out, { recursive: true });
const only = process.env.KIT_SYSTEMS?.split(','), genre = process.env.KIT_GAME || 'platformer';

for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'index.json')) {
  const pack = JSON.parse(readFileSync(join(dir, f), 'utf8')); if (only && !only.includes(pack.system)) continue;
  test(`${pack.system}: ${genre} compiles, draws and reacts`, { timeout: 120000 }, async () => {
    const g = pack.games.find((x) => x.id === genre), files = new Map();
    for (const k of g.files) { const v = pack.files[k]; files.set(k.replace(/#\d+$/, ''), typeof v === 'string' ? v : new Uint8Array(Buffer.from(v.b64, 'base64'))); }
    used = new Set(); const r = await buildKit({ system: pack.system, title: g.title, name: genre, files }, host);
    if (existsSync(kits)) { const mb = [...used].reduce((n, f) => n + statSync(join(kits, f)).size, 0) / 1e6; assert.ok(Math.abs(mb - COMPILER_MB[pack.system][0]) < 0.6, `the app says ${COMPILER_MB[pack.system][0]} MB, the compiler is ${mb.toFixed(2)} MB`); }
    assert.ok(r.rom.length > 4096, r.rom.length + ' bytes'); writeFileSync(join(out, pack.system + '-' + r.name), r.rom);
    const sys = coreSystem(pack.system); if (!sys) { assert.equal(pack.system, 'n64'); return; }
    const m = await Machine.create(readFileSync(join(root, 'cores', 'dist', sys.core + '.wasm')), { options: sys.options }); m.load(r.rom, r.name);
    const count = () => { const p = m.picture(); return new Set(new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h)).size; };
    let first = 0; while (m.frames < 600 && count() < 3) { m.run(10); if (count() >= 3) first = m.frames; }
    assert.ok(first, 'draws within 10 seconds'); m.run(120);
    let reacts = false;
    for (const b of ['start', 'a', 'b', 'right', 'left']) { const s = m.saveState(); m.pad(maskOf([b])); m.run(20); m.pad(0); m.run(20); const h = hashPicture(m.picture()); m.loadState(s); m.run(40); if (hashPicture(m.picture()) !== h) { reacts = true; break; } }
    assert.ok(reacts, 'a button changes the picture'); console.log(`${pack.system}: ${r.rom.length} bytes, first picture at frame ${first}`);
  });
}

test('library art as C compiles for every console, sprite and converted picture alike', { timeout: 240000, skip: only ? 'only some systems asked for' : false }, async () => {
  const { spriteToC, pictureToC, C_CONSOLES } = await load('lib/assets/c-art'), { art } = await load('lib/assets/sprites'), { quantize } = await load('lib/assets/convert');
  const px = new Uint8ClampedArray(32 * 32 * 4); for (let i = 0; i < 1024; i++) px.set([(i % 32) * 8, (i >> 5) * 8, 128, 255], i * 4); const q = quantize(px, 32, 32, 4, false, '15bit', false);
  for (const sys of C_CONSOLES) {
    const pack = JSON.parse(readFileSync(join(dir, sys + '.json'), 'utf8')), g = pack.games.find((x) => x.id === 'platformer'), files = new Map();
    for (const k of g.files) { const v = pack.files[k]; files.set(k.replace(/#\d+$/, ''), typeof v === 'string' ? v : new Uint8Array(Buffer.from(v.b64, 'base64'))); }
    const name = sys === 'pce' ? 'knight_cells' : sys === 'ps1' || sys === 'n64' ? 'knight_tex_0' : 'knight_tiles', picture = !/ps1|n64/.test(sys);
    files.set('lib_art.h', spriteToC(art('knight'), sys) + (picture ? pictureToC(q.tiles, q.palette, q.map.map((m) => m.tile), q.tilesWide, sys) : ''));
    files.set('lib_use.c', `#include "lib_art.h"\nint lib_use(int i) { return (int)(${name}[i]${picture ? ' + image_tiles[i] + image_map[i] + image_pal[1]' : ''} + knight_w); }\n`);
    const r = await buildKit({ system: sys, title: 'x', name: 'x', files }, host); assert.ok(r.rom.length > 4096, sys);
  }
});

test('a Tune Lab song as C compiles for every console it is offered for', { timeout: 240000, skip: only ? 'only some systems asked for' : false }, async () => {
  const { consoleSource } = await load('lib/tune/export'), { makeTune } = await load('lib/tune/gen');
  for (const sys of ['nes', 'gb', 'gbc', 'sms', 'gg']) {
    const pack = JSON.parse(readFileSync(join(dir, sys + '.json'), 'utf8')), g = pack.games.find((x) => x.id === 'platformer'), files = new Map();
    for (const k of g.files) { const v = pack.files[k]; files.set(k.replace(/#\d+$/, ''), typeof v === 'string' ? v : new Uint8Array(Buffer.from(v.b64, 'base64'))); }
    files.set('lib_song.h', consoleSource(makeTune('victory', 1), sys, true).text); files.set('lib_use.c', '#include "lib_song.h"\nvoid lib_use(void) { song_start(); song_update(); song_stop(); }\n');
    const r = await buildKit({ system: sys, title: 'x', name: 'x', files }, host); assert.ok(r.rom.length > 4096, sys);
  }
});
