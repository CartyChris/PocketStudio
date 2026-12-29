// Level Studio's engine (lib/level): undo, tools, self-edging ground, the file format as untrusted input, exports that really
// compile and assemble, the play test's physics, and the "Level pack platformer" template that is built from the same parts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), outDir = join(root, 'tests', '.out');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, 'level.mjs');
const parts = ['model', 'autotile', 'tools', 'format', 'tiles', 'physics', 'export', 'newgame', 'view'].map((m) => `export * from './lib/level/${m}';`).join('\n');
await build({ stdin: { contents: parts + "\nexport { assemble } from './lib/forge/asm/core';\nexport { m6502 as cpu6502 } from './lib/forge/asm/m6502';\nexport { z80 } from './lib/forge/asm/z80';", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const L = await import(out);
const tpl = join(root, 'templates', 'leveled');
new Function('window', readFileSync(join(tpl, 'levels', 'level-kit.js'), 'utf8'))(globalThis);
const Kit = globalThis.LevelKit;

const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const make = (w = 20, h = 12, name = 'test') => L.createLevel(name, w, h, L.builtinSheet('meadow'), L.builtinKinds());
/** A level from text: # stone, = one-way, ^ spikes, H ladder, ~ water, c coin, and P E D S for objects. */
function draw(rows, mode = 'platformer') {
  const l = make(rows[0].length, rows.length); l.mode = mode;
  const T = { '#': 'stone', '=': 'platform middle', '^': 'spikes', H: 'ladder', '~': 'water', c: 'coin' }, O = { P: 'start', E: 'enemy', D: 'door', S: 'sign', o: 'coin' };
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (T[c]) l.cells.main[y * l.width + x] = L.tileNo(T[c]); if (O[c]) L.addObject(l, O[c], x, y); }));
  return l;
}
const NONE = { left: false, right: false, up: false, down: false, jump: false }, keys = (s) => ({ left: s.includes('L'), right: s.includes('R'), up: s.includes('U'), down: s.includes('D'), jump: s.includes('J') });
const run = (p, s, n) => { const ev = []; for (let i = 0; i < n; i++) ev.push(...L.stepPlay(p, keys(s), 1 / 60)); return ev; };

function randomEdit(l, r) {
  const at = (n) => Math.floor(r() * n), x = at(l.width), y = at(l.height), layer = L.TILE_LAYERS[at(3)], brush = [0, L.GROUND, 1 + at(48)][at(3)];
  const rect = L.rectOf(x, y, at(l.width + 4) - 2, at(l.height + 4) - 2);
  [
    () => L.drawLine(l, layer, x, y, at(l.width), at(l.height), brush), () => L.fillRect(l, layer, rect, brush), () => L.floodFill(l, layer, x, y, brush),
    () => L.moveRect(l, layer, rect, at(9) - 4, at(9) - 4), () => L.pasteClip(l, layer, L.copyRect(l, 'main', rect), x - 2, y - 2),
    () => L.addObject(l, L.OBJECT_TYPES[at(6)], x, y), () => { if (l.objects.length) l.objects.splice(at(l.objects.length), 1); },
    () => L.resizeLevel(l, 1 + at(40), 1 + at(30), at(3) / 2, at(3) / 2), () => L.setKind(l, 1 + at(48), L.KINDS[at(7)]), () => { l.view[layer].opacity = at(11) / 10; l.name = 'n' + at(99); }
  ][at(10)]();
}

test('undo and redo: random edits go back to exactly the same level, and forward again', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const r = rng(seed), l = make(), h = new L.LevelHistory(500), states = [L.cloneLevel(l)];
    for (let i = 0; i < 60; i++) if (h.run(l, () => { randomEdit(l, r); if (r() < 0.3) randomEdit(l, r); })) states.push(L.cloneLevel(l));
    for (let i = states.length - 2; i >= 0; i--) { assert.ok(h.undo(l)); assert.ok(L.sameLevel(l, states[i]), `seed ${seed}, undo to ${i}`); }
    assert.equal(h.undo(l), false);
    for (let i = 1; i < states.length; i++) { assert.ok(h.redo(l)); assert.ok(L.sameLevel(l, states[i]), `seed ${seed}, redo to ${i}`); }
    assert.equal(h.redo(l), false);
  }
});

test('undo: a stroke is one step, no change is no step, cancel leaves nothing, and a new edit drops the redo steps', () => {
  const l = make(), h = new L.LevelHistory(3), empty = L.cloneLevel(l);
  h.begin(l); for (let x = 0; x < 10; x++) L.drawLine(l, 'main', x, 2, x + 1, 2, 17); assert.ok(h.end(l));
  h.undo(l); assert.ok(L.sameLevel(l, empty)); assert.ok(h.canRedo);
  assert.equal(h.run(l, () => {}), false); assert.ok(h.canRedo, 'nothing happened, so redo is still there');
  h.begin(l); L.fillRect(l, 'main', { x: 0, y: 0, w: 9, h: 9 }, 18); h.cancel(l); assert.ok(L.sameLevel(l, empty)); assert.equal(h.end(l), false);
  h.run(l, () => L.setKind(l, 17, 'hazard')); assert.equal(h.canRedo, false);
  for (let i = 1; i < 9; i++) h.run(l, () => L.drawLine(l, 'main', i, 0, i, 0, i));
  let n = 0; while (h.undo(l)) n++; assert.equal(n, 3, 'the oldest steps are dropped');
});

test('lines have no gaps, rectangles and pastes stop at the edge, and brushes reach only their layer', () => {
  const l = make(), r = rng(3);
  for (let k = 0; k < 40; k++) {
    const m = make(), p = [r() * 20, r() * 12, r() * 20, r() * 12].map(Math.floor); L.drawLine(m, 'main', ...p, 17);
    const n = m.cells.main.reduce((a, v) => a + (v === 17), 0); assert.equal(n, Math.max(Math.abs(p[0] - p[2]), Math.abs(p[1] - p[3])) + 1);
  }
  L.fillRect(l, 'main', L.rectOf(-5, -5, 2, 1), 17); assert.equal(l.cells.main.filter((v) => v).length, 6);
  assert.ok(l.cells.background.every((v) => !v));
  const c = L.copyRect(l, 'main', { x: 1, y: 0, w: 4, h: 3 }); assert.deepEqual([c.w, c.h, ...c.cells], [4, 3, 17, 17, 0, 0, 17, 17, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(L.pasteClip(l, 'main', c, 18, 11), { x: 18, y: 11, w: 2, h: 1 });
  assert.deepEqual(L.moveRect(l, 'main', { x: 0, y: 0, w: 3, h: 2 }, 5, 4), { x: 5, y: 4, w: 3, h: 2 });
  assert.equal(L.tileAt(l, 'main', 0, 0), 0); assert.equal(L.tileAt(l, 'main', 7, 5), 17);
  assert.equal(L.tileAt(l, 'main', -1, 0), 0); assert.equal(L.tileAt(l, 'main', 20, 0), 0);
});

test('fill stays inside its walls and inside the map', () => {
  const l = make(10, 10);
  for (const [x0, y0, x1, y1] of [[2, 2, 7, 2], [2, 7, 7, 7], [2, 2, 2, 7], [7, 2, 7, 7]]) L.drawLine(l, 'main', x0, y0, x1, y1, 17);
  assert.equal(L.floodFill(l, 'main', 4, 4, 18), 16, 'only the inside');
  assert.equal(L.floodFill(l, 'main', 0, 0, 19), 100 - 36, 'all around, corners included, once each');
  assert.equal(L.floodFill(l, 'main', 0, 0, 19), 0, 'the same tile again changes nothing');
  assert.equal(L.floodFill(l, 'main', -1, 0, 19), 0); assert.equal(L.floodFill(l, 'main', 3, 99, 19), 0);
  assert.equal(L.floodFill(l, 'main', 4, 4, L.GROUND), 16); assert.equal(L.floodFill(l, 'main', 5, 5, 0), 16, 'every ground tile counts as the same');
  const big = make(256, 256); assert.equal(L.floodFill(big, 'main', 100, 100, 17), 65536);
});

test('ground: the table is complete, every tile matches its neighbours, and all 16 drawings differ at the edges', () => {
  const seen = new Set();
  for (let m = 0; m < 16; m++) {        // every combination of the four neighbours
    const l = make(5, 5); L.drawLine(l, 'main', 2, 2, 2, 2, L.GROUND);
    [[2, 1, L.UP], [3, 2, L.RIGHT], [2, 3, L.DOWN], [1, 2, L.LEFT]].forEach(([x, y, bit]) => { if (m & bit) L.drawLine(l, 'main', x, y, x, y, L.GROUND); });
    assert.equal(l.cells.main[12], l.sheet.ground + m); seen.add(l.cells.main[12]);
  }
  assert.equal(seen.size, L.GROUND_TILES);
  const r = rng(9), l = make(24, 16);
  for (let k = 0; k < 200; k++) {
    L.fillRect(l, 'main', { x: Math.floor(r() * 24), y: Math.floor(r() * 16), w: 1 + Math.floor(r() * 5), h: 1 + Math.floor(r() * 4) }, [L.GROUND, 0, 18][Math.floor(r() * 3)]);
    l.cells.main.forEach((t, i) => { if (L.isGround(l, t)) assert.equal(t, l.sheet.ground + L.groundMask(l, 'main', i % 24, Math.floor(i / 24))); });
  }
  const s = L.drawSheet('meadow'), pic = (n) => { const o = []; const q = L.tileRect(L.builtinSheet('meadow'), 16, n); for (let y = 0; y < 16; y++) o.push(...s.px.subarray((q.y + y) * s.w + q.x, (q.y + y) * s.w + q.x + 16)); return o.join(); };
  assert.equal(new Set(Array.from({ length: 16 }, (_, i) => pic(i + 1))).size, 16);
  const none = make(5, 5); none.sheet.ground = 0; L.drawLine(none, 'main', 1, 1, 3, 3, L.GROUND); assert.ok(none.cells.main.every((v) => !v), 'a sheet without ground tiles ignores the ground brush');
});

test('the built-in sets: 48 tiles at 16x16 in three moods, none blank, no two the same', () => {
  assert.equal(L.TILE_COUNT, 48);
  const whole = new Set();
  for (const m of ['meadow', 'cave', 'city']) {
    const s = L.drawSheet(m), tiles = new Set(); whole.add(s.px.join()); assert.deepEqual([s.w, s.h], [128, 96]);
    for (let n = 1; n <= 48; n++) { const { x, y } = L.tileRect(L.builtinSheet(m), 16, n); let t = ''; for (let j = 0; j < 16; j++) t += s.px.subarray((y + j) * 128 + x, (y + j) * 128 + x + 16).join() + ';'; assert.match(t, /[1-9]/, m + ' ' + n); tiles.add(t); }
    assert.equal(tiles.size, 48);
    assert.deepEqual(L.fromBytes(s.w, s.h, L.toBytes(s)).px, s.px);
    const f = readFileSync(join(tpl, 'levels', `tiles-${m}.png`)), idat = f.indexOf('IDAT'), raw = inflateSync(f.subarray(idat + 4, idat + 4 + f.readUInt32BE(idat - 4)));
    const px = Uint8Array.from({ length: 128 * 96 * 4 }, (_, i) => raw[Math.floor(i / 512) * 513 + 1 + (i % 512)]);
    assert.deepEqual(L.fromBytes(128, 96, px).px, s.px, `templates/leveled/levels/tiles-${m}.png is out of date`);
  }
  assert.equal(whole.size, 3);
});

test('slicing: sizes, margins and spacing, and adding a drawing keeps the old tile numbers', () => {
  assert.deepEqual(L.sliceSheet(128, 96, 16), { columns: 8, rows: 6, count: 48 });
  assert.deepEqual(L.sliceSheet(2 + 17 * 5 - 1 + 0, 2 + 17 * 3 - 1, 16, 1, 1), { columns: 5, rows: 3, count: 15 });
  assert.equal(L.sliceSheet(10, 10, 16).count, 0);
  const src = { w: 38, h: 20, px: new Uint32Array(38 * 20) }, spec = { image: 'a.png', builtin: null, columns: 2, count: 2, margin: 2, spacing: 2, ground: 0 };
  src.px[2 * 38 + 2] = 0xff0000ff; src.px[2 * 38 + 20] = 0x00ff00ff;
  const art = { w: 32, h: 16, px: new Uint32Array(512).fill(0x0000ffff) }, r = L.appendTiles(src, spec, 16, art);
  assert.deepEqual([r.added, r.spec.count, r.spec.columns, r.spec.margin, r.sheet.w, r.sheet.h], [2, 4, 8, 0, 128, 16]);
  assert.equal(r.sheet.px[0], 0xff0000ff); assert.equal(r.sheet.px[16], 0x00ff00ff); assert.equal(r.sheet.px[32], 0x0000ffff); assert.equal(r.sheet.px[63], 0x0000ffff); assert.equal(r.sheet.px[64], 0);
  assert.equal(L.appendTiles(L.drawSheet('cave'), L.builtinSheet('cave'), 16, art).sheet.px[5], L.drawSheet('cave').px[5]);
  // Another picture of the project is never written over, and tiles already in use keep their places.
  const own = (image, more) => ({ ...spec, builtin: null, image, columns: 8, margin: 0, spacing: 0, ...more }), has = (f) => f === 'levels/cave-tiles.png';
  assert.equal(L.tilesPath(own('art/my-tiles.png', { columns: 10 }), 'cave', has), 'levels/cave-tiles-2.png'); assert.equal(L.tilesPath(own('art/my-tiles.png', { margin: 1 }), 'cliff', has), 'levels/cliff-tiles.png');
  assert.equal(L.tilesPath(L.builtinSheet('cave'), 'cave', has), 'levels/cave-tiles-2.png'); assert.equal(L.tilesPath(own('levels/cave-tiles-2.png'), 'cave', has), 'levels/cave-tiles-2.png');
});

test('resize keeps the anchored side, counts what no longer fits, and moves objects along', () => {
  const l = make(4, 4); L.drawLine(l, 'main', 3, 3, 3, 3, 17); L.addObject(l, 'coin', 0, 0);
  assert.equal(L.resizeLevel(l, 6, 6, 1, 1), 0); assert.equal(L.tileAt(l, 'main', 5, 5), 17); assert.deepEqual([l.objects[0].x, l.objects[0].y], [2, 2]);
  assert.equal(L.resizeLevel(l, 3, 3, 0, 0), 1); assert.equal(l.objects.length, 1); assert.equal(L.resizeLevel(l, 1, 1, 0, 0), 1); assert.equal(l.objects.length, 0);
});

test('files: random levels survive saving and loading, and saving twice gives the same text', () => {
  for (let seed = 50; seed < 80; seed++) {
    const r = rng(seed), l = make(); for (let i = 0; i < 40; i++) randomEdit(l, r);
    if (l.objects[0]) l.objects[0].props = { speed: 2.5, text: 'a "quoted"\\ line', open: false }; if (l.objects.at(-1)?.type === 'custom') l.objects.at(-1).name = 'Lever';
    const text = L.serializeLevel(l), back = L.parseLevel(text);
    assert.ok(L.sameLevel(back, { ...l, objects: l.objects.map((o) => ({ ...o, props: Object.fromEntries(Object.entries(o.props).sort()) })) }) || L.serializeLevel(back) === text);
    assert.equal(L.serializeLevel(back), text); JSON.parse(text);
    for (const k of L.TILE_LAYERS) assert.deepEqual(back.cells[k], l.cells[k]);
  }
  const a = make(), b = L.cloneLevel(a); L.drawLine(b, 'main', 3, 4, 3, 4, 17);
  const la = L.serializeLevel(a).split('\n'), lb = L.serializeLevel(b).split('\n');
  assert.equal(la.filter((x, i) => x !== lb[i]).length, 1, 'one changed tile changes one line');
  assert.equal(L.packRow([0, 0, 0, 5, 6, 6]), '0*3 5 6*2');
});

test('files: anything odd is refused with a plain message or left out', () => {
  const good = JSON.parse(L.serializeLevel(make(4, 2))), bad = (f, re) => { const o = structuredClone(good); f(o); assert.throws(() => L.parseLevel(JSON.stringify(o)), re); };
  assert.throws(() => L.parseLevel('{'), /not valid JSON/); assert.throws(() => L.parseLevel('null'), /missing/); assert.throws(() => L.parseLevel('[]'), /missing/); assert.throws(() => L.parseLevel('x'.repeat(L.MAX_FILE + 1)), /too large/);
  bad((o) => { o.format = 'tiled'; }, /not a Level Studio file/); bad((o) => { o.version = 2; }, /newer version/); bad((o) => { o.width = 257; }, /"width"/); bad((o) => { o.height = 1.5; }, /"height"/); bad((o) => { o.width = '4'; }, /"width"/);
  bad((o) => { o.layers.main.rows[0] = '0*5'; }, /longer than the map/); bad((o) => { o.layers.main.rows[0] = '49'; }, /uses tile 49/); bad((o) => { o.layers.main.rows[1] = '1 x'; }, /row 2 has "x"/); bad((o) => { o.layers.main.rows[0] = '-1'; }, /not a tile number/); bad((o) => { o.layers.main.rows = ['0', '0', '0']; }, /more rows/); bad((o) => { o.layers.main.rows = [5]; }, /line of tile numbers/);
  bad((o) => { o.objects = [{ type: 'bomb', x: 0, y: 0 }]; }, /unknown type/); bad((o) => { o.objects = [{ type: 'coin', x: 4, y: 0 }]; }, /outside the map/); bad((o) => { o.objects = [{ type: 'start', x: 0, y: 0 }, { type: 'start', x: 1, y: 0 }]; }, /one player start/); bad((o) => { o.objects = Array(1001).fill({ type: 'coin', x: 0, y: 0 }); }, /up to 1000/); bad((o) => { delete o.sheet; }, /sheet/);
  const odd = JSON.stringify({ ...good, name: 'a\u0000b', background: 'url(x)', sheet: { ...good.sheet, image: '../../x.png', builtin: 'other' }, kinds: { solid: [1, 'x', 999, -1], toString: [2] }, extra: 1, layers: { main: { opacity: 7, rows: ['3'] } }, objects: [{ type: 'sign', x: 0, y: 0, props: { ok: 'yes', constructor: 'no', nested: {}, 'a b': 1, n: 3 } }] }).replace('"ok"', '"__proto__":{"polluted":1},"ok"');
  const l = L.parseLevel(odd);
  assert.equal(l.name, 'a b'); assert.equal(l.background, '#8fd0f5'); assert.equal(l.sheet.builtin, null); assert.deepEqual(l.kinds, { 1: 'solid' }); assert.equal(l.view.main.opacity, 1);
  assert.equal(l.sheet.image, ''); assert.deepEqual([...l.cells.main], [3, 0, 0, 0, 0, 0, 0, 0], 'short rows and missing rows are empty'); assert.deepEqual(l.objects[0].props, { ok: 'yes', n: 3 }); assert.equal({}.polluted, undefined); assert.equal(l.extra, undefined);
});

test('CSV and run-length packing', () => {
  const l = make(3, 2); L.fillRect(l, 'main', { x: 1, y: 0, w: 2, h: 1 }, 17); assert.equal(L.toCsv(l, 'main'), '0,17,17\n0,0,0\n');
  const r = rng(4); for (let k = 0; k < 30; k++) { const v = Array.from({ length: 1 + Math.floor(r() * 900) }, () => (r() < 0.9 ? 0 : Math.floor(r() * 5))); assert.deepEqual(L.unrle(L.rle(v)), v); }
  assert.deepEqual(L.unrle(L.rle(new Array(600).fill(3))), new Array(600).fill(3)); assert.ok(L.rle(new Array(600).fill(3)).every((n) => n < 256));
  assert.equal(L.levelIdent('My Level: 2!'), 'lvl_my_level_2'); assert.equal(L.levelIdent('***'), 'lvl_level');
});

const gcc = spawnSync('gcc', ['--version']).status === 0;
test('the C header compiles as strict C89 both ways and gives the same map back', { skip: !gcc && 'needs gcc' }, () => {
  const l = make(40, 9, 'Boss */ room\\'), r = rng(8); L.fillRect(l, 'main', { x: 0, y: 7, w: 40, h: 2 }, L.GROUND); for (let i = 0; i < 40; i++) L.drawLine(l, 'foreground', Math.floor(r() * 40), Math.floor(r() * 9), 3, 3, 1 + Math.floor(r() * 48));
  L.addObject(l, 'start', 1, 6); const c = L.addObject(l, 'custom', 5, 6); l.objects[c].name = 'x */ y';
  for (const wide of [false, true]) {
    if (wide) { l.sheet.count = 400; l.cells.main[3] = 300; }
    const n = L.levelIdent(l.name), N = n.toUpperCase(), T = wide ? 'unsigned short' : 'unsigned char'; writeFileSync(join(outDir, 'lvl.h'), L.toCHeader(l));
    for (const packed of [false, true]) {
      // The kits' own type names must accept the tables without a cast.
      writeFileSync(join(outDir, 'lvl.c'), `${packed ? `#define ${N}_PACKED\n` : ''}#include "lvl.h"\n#include <stdio.h>\ntypedef ${T} cell; typedef unsigned char u8;\nstatic cell map[${N}_WIDTH * ${N}_HEIGHT];\nint main(void) {\n  const cell *m = ${n}_main, *f = ${n}_foreground; const u8 *o = ${n}_objects; int i;\n  ${packed ? `${n}_unpack(${n}_main, map); m = map;` : '(void)map;'}\n  (void)f;\n  for (i = 0; i < ${N}_WIDTH * ${N}_HEIGHT; i++) printf("%d ", (int)m[i]);\n  for (; *o != 255; o += 3) printf("(%d %d %d)", o[0], o[1], o[2]);\n  printf(" %d", (int)${n}_kind[1]);\n  return 0;\n}\n`);
      const cc = spawnSync('gcc', ['-std=c89', '-pedantic', '-Wall', '-Werror', '-o', join(outDir, 'lvl'), join(outDir, 'lvl.c')], { encoding: 'utf8' }); assert.equal(cc.status, 0, cc.stderr);
      assert.equal(spawnSync(join(outDir, 'lvl'), { encoding: 'utf8' }).stdout, Array.from(l.cells.main).join(' ') + ' (0 1 6)(5 5 6) 1');
    }
  }
});

test('the assembler tables build with the studio\'s 6502 and Z80 assemblers and hold the map', () => {
  const l = make(12, 5, 'Cave 2'); L.fillRect(l, 'main', { x: 0, y: 3, w: 12, h: 2 }, L.GROUND); L.addObject(l, 'door', 9, 2);
  for (const [cpu, chip, org] of [['6502', L.cpu6502, 0xc000], ['z80', L.z80, 0x100]]) {
    const src = `.org ${org}\n.include "l.inc"\n`, r = L.assemble({ files: new Map([['main.asm', src], ['l.inc', L.toAsm(l, cpu)]]), entry: 'main.asm', cpu: chip });
    const bytes = [...r.sections.values()][0][0].bytes, at = (name) => bytes.slice(r.symbols.get(name) - org);
    assert.deepEqual(at('lvl_cave_2_size').slice(0, 2), [12, 5]); assert.deepEqual(at('lvl_cave_2_main').slice(0, 60), Array.from(l.cells.main));
    assert.deepEqual(L.unrle(at('lvl_cave_2_main_rle')), Array.from(l.cells.main)); assert.deepEqual(at('lvl_cave_2_objects').slice(0, 4), [3, 9, 2, 255]);
  }
});

test('the picture shows the background, tiles, see-through layers and nothing of hidden ones', () => {
  const l = make(2, 1), s = L.drawSheet('meadow'); l.background = '#102030'; L.drawLine(l, 'main', 1, 0, 1, 0, 17);
  let p = L.toPicture(l, s); assert.deepEqual([p.w, p.h], [32, 16]); assert.equal(p.px[0], 0x102030ff); const q = L.tileRect(l.sheet, 16, 17); assert.equal(p.px[5 * 32 + 20], s.px[(q.y + 5) * 128 + q.x + 4]);
  l.view.main.opacity = 0.5; p = L.toPicture(l, s); assert.notEqual(p.px[5 * 32 + 20], s.px[(q.y + 5) * 128 + q.x + 4]); l.view.main.visible = false; assert.equal(L.toPicture(l, s).px[5 * 32 + 20], 0x102030ff);
});

/* ----- the play test ----- */
test('no speed passes through a wall, a floor or a one-way platform', () => {
  for (const size of [8, 16, 32]) {
    const l = draw(['##########', '#........#', '#........#', '#..P.....#', '#........#', '#========#', '#........#', '##########']); l.tileSize = size;
    const p = L.newPlay(l), b = p.player, ok = () => !L.hitsSolid(p, b) && b.x >= size - 0.01 && b.x + b.w <= 9 * size + 0.01;
    for (const v of [p.feel.fall / 60, 5, 40, 333, 5000]) {
      b.x = 4 * size; b.y = 2 * size;
      L.moveX(p, b, v); assert.ok(ok()); assert.ok(v < 333 || Math.abs(b.x + b.w - 9 * size) < 0.01, 'rests against the wall'); L.moveX(p, b, -v * 2); assert.ok(ok());
      b.y = 2 * size; L.moveY(p, b, v * 2, true); assert.ok(ok()); assert.ok(b.y + b.h <= 5 * size + 0.01, 'a one-way platform holds'); L.moveY(p, b, -9999, true); assert.ok(ok()); L.moveY(p, b, 9999, false); assert.ok(Math.abs(b.y + b.h - 7 * size) < 0.01);
    }
  }
  const r = rng(77);          // random walls, random buttons, up to 10 steps' worth of time at once
  for (let k = 0; k < 30; k++) {
    const l = make(30, 16); for (let i = 0; i < 90; i++) L.drawLine(l, 'main', Math.floor(r() * 30), Math.floor(r() * 16), Math.floor(r() * 30), 15, r() < 0.4 ? L.tileNo('platform middle') : r() < 0.3 ? 0 : 17);
    L.fillRect(l, 'main', { x: 2, y: 1, w: 3, h: 3 }, 0); L.addObject(l, 'start', 3, 2); if (k % 3 === 0) l.mode = 'topdown';
    const p = L.newPlay(l); assert.ok(!L.hitsSolid(p, p.player));
    for (let i = 0; i < 400; i++) { L.stepPlay(p, { left: r() < 0.4, right: r() < 0.5, up: r() < 0.2, down: r() < 0.2, jump: r() < 0.5 }, r() < 0.1 ? 1 / 6 : 1 / 60); assert.ok(!L.hitsSolid(p, p.player), `run ${k}, step ${i}`); }
  }
});

test('jumping: 2 tiles up and 3 across, higher when held, a little late and a little early both count', () => {
  const flat = () => { const p = L.newPlay(draw(['................', '................', '................', '................', '................', '................', '.P..............', '################'])); run(p, '', 20); return p; };
  const top = (n) => { const p = flat(), y = p.player.y; let min = y; for (let i = 0; i < 60; i++) { L.stepPlay(p, keys(i < n ? 'J' : ''), 1 / 60); min = Math.min(min, p.player.y); } return (y - min) / 16; };
  assert.ok(top(30) > 2.1 && top(30) < 3, 'full jump ' + top(30)); assert.ok(top(2) < top(30) * 0.6, 'a tap jumps lower');
  { const p = flat(); let jumps = 0; for (let i = 0; i < 120; i++) jumps += L.stepPlay(p, keys('J'), 1 / 60).filter((e) => e === 'jump').length; assert.equal(jumps, 1, 'holding the button jumps once'); }
  const ledge = (late) => { const p = L.newPlay(draw(['.................', '.................', '.P...............', '#####............', '.................'])); run(p, '', 10); while (p.player.ground) L.stepPlay(p, keys('R'), 1 / 60); run(p, 'R', late); return run(p, 'RJ', 1).includes('jump'); };
  assert.ok(ledge(2), 'just after the edge'); assert.ok(!ledge(12), 'long after it');
  const early = (n) => { const p = flat(); run(p, 'J', 12); while (p.player.vy < 0) L.stepPlay(p, NONE, 1 / 60); while (p.player.y < 6 * 16 + 2 - n) L.stepPlay(p, NONE, 1 / 60); return run(p, 'J', 10).includes('jump'); };
  assert.ok(early(8), 'just before landing'); assert.ok(!early(34), 'long before it');
  const gap = (w) => { const p = L.newPlay(draw(['....................', '....................', '....................', 'P...................', '######' + '.'.repeat(w) + '#'.repeat(14 - w), '....................'])); run(p, 'R', 1); let n = 0; while (n++ < 240 && p.state === 'playing' && p.player.x < 15 * 16) L.stepPlay(p, keys(p.player.x > 5 * 16 + 9 ? 'RJ' : 'R'), 1 / 60); return p.player.x >= 15 * 16; };
  assert.ok(gap(3)); assert.ok(!gap(6));
});

test('ladders, one-way platforms, water, coins, hazards, enemies, signs and doors', () => {
  let p = L.newPlay(draw(['..........', '...H......', '###H######', '...H......', '.P.H......', '##########'])); p.player.x = 3 * 16 + 3; run(p, 'U', 90); run(p, '', 30);
  assert.ok(Math.abs(p.player.y + p.player.h - 16) < 0.01, 'stands on the top of the ladder'); run(p, 'D', 90); assert.ok(p.player.y + p.player.h > 4 * 16 + 14, 'and climbs back down');
  p = L.newPlay(draw(['.....', '.P...', '=====', '.....', '#####'])); run(p, '', 20); assert.equal(p.player.y + p.player.h, 32); run(p, 'DJ', 1); run(p, '', 40); assert.equal(p.player.y + p.player.h, 64, 'down and jump drops through'); run(p, 'J', 30); run(p, '', 40); assert.equal(p.player.y + p.player.h, 32, 'and a jump comes up through it');
  p = L.newPlay(draw(['......', '......', '.P....', '#~~~##', '#~~~##', '######'])); run(p, 'R', 8); run(p, '', 60); assert.ok(p.player.swimming); let out = false; for (let i = 0; i < 300 && !out; i++) { L.stepPlay(p, keys(i % 16 < 8 ? 'RJ' : 'R'), 1 / 60); out = p.player.ground && p.player.y + p.player.h <= 48; } assert.ok(out, 'swims out of the water');
  p = L.newPlay(draw(['......', '.Pc.o.', '######'])); assert.equal(p.total, 2); const ev = run(p, 'R', 60); assert.equal(ev.filter((e) => e === 'coin').length, 2); assert.equal(p.got, 2); assert.deepEqual([...p.taken], [8]);
  p = L.newPlay(draw(['......', '.P.^..', '######'])); assert.ok(run(p, 'R', 40).includes('hurt')); assert.equal(p.state, 'dead'); assert.ok(run(p, '', 60).includes('back')); assert.deepEqual([p.falls, p.player.x], [1, p.start.x]);
  p = L.newPlay(draw(['......', '.P....', '##....'])); assert.ok(run(p, 'R', 120).includes('hurt'), 'falling out of the map');
  p = L.newPlay(draw(['.......', '.......', 'P....E.', '#######'])); const e = p.foes[0]; let lo = 99, hi = 0; for (let i = 0; i < 900; i++) { p.player.x = 0; p.player.y = -40; p.player.vy = 0; L.stepPlay(p, NONE, 1 / 60); lo = Math.min(lo, e.x); hi = Math.max(hi, e.x + e.w); } assert.ok(lo < 2 && hi > 110, 'walks from wall to wall');
  p = L.newPlay(draw(['.......', '.......', '..#E#P.', '..###..'])); p.player.x = 3 * 16 + 3; p.player.y = 0; assert.ok(run(p, '', 60).includes('stomp')); assert.ok(p.foes[0].gone); assert.equal(p.state, 'playing');
  p = L.newPlay(draw(['.......', '.PS..D.', '#######'])); p.doors[0].object.props = { to: 'two', coins: 1 }; run(p, 'R', 8); assert.equal(p.sign, 'Hello'); run(p, 'R', 28); assert.equal(p.state, 'playing'); assert.match(p.sign, /1 more coin opens/); p.got = 1; assert.deepEqual(run(p, '', 5), ['door']); assert.deepEqual([p.state, p.exit], ['won', 'two']);
  p = L.newPlay(draw(['######', '#P...#', '#....#', '######'], 'topdown')); run(p, 'DR', 200); assert.ok(Math.abs(p.player.x + p.player.w - 80) < 0.01 && Math.abs(p.player.y + p.player.h - 48) < 0.01, 'top-down stops in the corner');
  const l = make(5, 5); assert.deepEqual(L.startTile(l), { x: 0, y: 0 }); L.fillRect(l, 'main', { x: 1, y: 3, w: 4, h: 1 }, 17); assert.deepEqual(L.startTile(l), { x: 1, y: 2 });
  p = L.newPlay(make(40, 40)); p.player.x = 0; assert.deepEqual(L.camera(p, 320, 180), { x: 0, y: 0 }); assert.deepEqual(L.camera(p, 1000, 1000), { x: -180, y: -180 });
});

/* ----- the template and its kit ----- */
const index = JSON.parse(readFileSync(join(tpl, 'levels', 'index.json'), 'utf8')), packed = index.levels.map((f) => ({ f, text: readFileSync(join(tpl, f), 'utf8') }));
test('level-kit.js reads the same levels and plays them exactly like the editor', () => {
  for (const { f, text } of packed) {
    const l = L.parseLevel(text), k = Kit.parse(JSON.parse(text)); assert.equal(L.serializeLevel(l), text, f + ' is in the form the editor saves');
    for (const id of L.TILE_LAYERS) assert.deepEqual(k.cells[id], l.cells[id]); assert.deepEqual(k.kinds, l.kinds);
    assert.deepEqual(Kit.objects(k, 'door').length, 1); assert.equal(Kit.solidAt(k, 8, l.height * 16 - 8), true); assert.equal(Kit.kindAt(k, -1, 0), 'none');
    for (const mode of ['platformer', 'topdown']) for (let seed = 0; seed < 6; seed++) {
      l.mode = k.mode = mode; const a = L.newPlay(l), b = Kit.play(k), r = rng(seed + 100); let keep = NONE;
      for (let i = 0; i < 1500; i++) {
        if (i % 9 === 0) keep = { left: r() < 0.2, right: r() < 0.6, up: r() < 0.2, down: r() < 0.15, jump: r() < 0.5 };
        assert.deepEqual(L.stepPlay(a, keep, 1 / 60), Kit.step(b, keep, 1 / 60)); const bare = ({ level: _l, ...rest }) => rest;
        if (i % 50 === 0) assert.deepEqual(JSON.stringify(bare(a)), JSON.stringify(bare(b)), `${f} ${mode} ${seed} step ${i}`);
      }
      const c = L.camera(a, 300, 200), d = Kit.camera(b, 300, 200); assert.deepEqual([c.x, c.y], [d.x, d.y]);
    }
  }
  assert.deepEqual(Kit.FEEL, L.FEEL); assert.deepEqual(Kit.KINDS, [...L.KINDS]);
  assert.throws(() => Kit.parse({ format: 'x' }), /not a Level Studio file/);
});

test('level-kit.js draws only what the camera sees, in layer order', () => {
  const l = make(30, 20); L.fillRect(l, 'main', { x: 0, y: 0, w: 30, h: 20 }, 17); L.drawLine(l, 'foreground', 5, 5, 5, 5, 18);
  const k = Kit.parse(JSON.parse(L.serializeLevel(l))), calls = []; k.image = 'img'; const g = { drawImage: (...a) => calls.push(a), globalAlpha: 1, imageSmoothingEnabled: true };
  Kit.draw(g, k, { x: 64, y: 64, w: 48, h: 32 }); assert.equal(calls.length, 4 * 3 + 1); assert.deepEqual(calls.at(-1), ['img', 16, 32, 16, 16, 16, 16, 16, 16]); assert.equal(g.imageSmoothingEnabled, false);
  calls.length = 0; Kit.draw(g, k, { x: 64, y: 64, w: 48, h: 32 }, 'front'); assert.equal(calls.length, 1); calls.length = 0; Kit.draw(g, k, { x: 0, y: 0, w: 8, h: 8 }, 'back', new Set([0])); assert.equal(calls.length, 0);
});

/** Searches for button presses that reach the door, so a level that cannot be finished never ships. */
function solve(l, limit = 250000) {
  const copy = (p) => ({ ...p, kind: p.kind.slice(), taken: new Set(p.taken), player: { ...p.player }, foes: p.foes.map((e) => ({ ...e })), coins: p.coins.map((c) => ({ ...c })) });
  const acts = ['R', 'RJ', 'J', 'L', 'LJ', 'U', 'D', ''], p0 = L.newPlay(l), need = Number(p0.doors[0].object.props.coins ?? 0), seen = new Set(), queue = [{ p: p0, path: null }];
  const key = (p) => [Math.round(p.player.x / 4), Math.round(p.player.y / 4), Math.round(p.player.vy / 90), p.player.ground, p.player.climbing, p.player.held, Math.min(p.got, need)].join();
  for (let i = 0; i < queue.length && i < limit; i++) for (const a of acts) {
    const p = copy(queue[i].p); let dead = false;
    for (let k = 0; k < 7 && !dead; k++) { L.stepPlay(p, keys(a), 1 / 60); if (p.state === 'won') { const path = [a]; for (let q = queue[i]; q?.path; q = q.path.from) path.unshift(q.path.a); return path; } dead = p.state === 'dead'; }
    const id = dead ? '' : key(p); if (dead || seen.has(id)) continue; seen.add(id); queue.push({ p, path: { a, from: queue[i] } });
  }
  return null;
}
const paths = new Map(), solved = (text) => { if (!paths.has(text)) paths.set(text, solve(L.parseLevel(text))); return paths.get(text); };
for (const { f, text } of packed) test(f + ' can be finished, starting from its start', { timeout: 120000 }, () => { const path = solved(text); assert.ok(path, 'no way to the door'); console.log(`# ${f}: door in ${(path.length * 7 / 60).toFixed(1)} s at best`); });

test('the guide for the AI is right: its example loads and can be finished, and its tile numbers match', () => {
  const doc = readFileSync(join(root, 'kb', 'level-format.md'), 'utf8'), l = L.parseLevel(/```json\n([\s\S]*?)```/.exec(doc)[1]);
  assert.ok(solve(l)); assert.deepEqual(l.kinds, L.builtinKinds()); assert.deepEqual(l.sheet, L.builtinSheet('meadow'));
  for (const [n, name] of [[17, 'stone'], [20, 'crate'], [24, 'small platform'], [26, 'rope'], [28, 'ceiling spikes'], [32, 'lava'], [34, 'gem'], [40, 'bush'], [48, 'star']]) assert.equal(L.tileNo(name), n);
  for (const [n, m] of [[15, 14], [16, 15], [7, 6], [13, 12], [12, 11], [6, 5], [1, 0]]) assert.equal(n, 1 + m);
  assert.deepEqual([L.RIGHT | L.DOWN | L.LEFT, L.RIGHT | L.DOWN, L.DOWN | L.LEFT, L.UP | L.RIGHT | L.LEFT, L.UP | L.DOWN], [14, 6, 12, 11, 5]);
});

test('a new game from a level holds the kit, the level, its sheet and nothing of the old levels', () => {
  const files = { 'index.html': readFileSync(join(tpl, 'index.html'), 'utf8'), 'game.js': '1', 'levels/level-kit.js': '2', 'levels/index.json': '{}', 'levels/one.level.json': 'old', 'levels/tiles-cave.png': { b64: 'old' } };
  const g = L.newGameFiles(files, 'Fish & <Chips> $&', { file: 'levels/mine.level.json', text: '{}' }, { path: 'levels/mine.png', b64: 'AA==' });
  assert.deepEqual(Object.keys(g).sort(), ['game.js', 'index.html', 'levels/index.json', 'levels/level-kit.js', 'levels/mine.level.json', 'levels/mine.png']);
  assert.match(g['index.html'], /<title>Fish &amp; &lt;Chips> \$&amp;<\/title>/); assert.deepEqual(JSON.parse(g['levels/index.json']), { title: 'Fish & <Chips> $&', levels: ['levels/mine.level.json'] });
});

/* ----- the editing view ----- */
const fakeCanvas = () => { const n = { images: 0, texts: 0 }, g = new Proxy(n, { get: (t, k) => (k in t ? t[k] : k === 'drawImage' ? () => { n.images++; } : k === 'fillText' ? () => { n.texts++; } : () => {}), set: () => true }); return { n, g, getContext: () => g }; };
test('the view: starts readable, fits the whole level, never loses it off the edge', () => {
  for (const [w, h] of [[320, 300], [390, 420], [1000, 620], [1500, 950]]) for (const [lw, lh] of [[48, 15], [256, 256], [4, 4], [10, 200]]) {
    const l = make(lw, lh), f = L.fitView(l, w, h), s = L.startView(l, w, h), W = lw * 16, H = lh * 16;
    assert.ok(f.x <= 0.01 && f.y <= 0.01 && f.x + w / f.zoom >= W - 0.01 && f.y + h / f.zoom >= H - 0.01, 'everything is in sight');
    assert.ok(s.zoom * 16 >= 15, 'tiles are large enough to hit'); assert.ok(s.y <= 0);
    for (const v of [{ x: 1e6, y: 1e6, zoom: 99 }, { x: -1e6, y: -1e6, zoom: 0 }]) { const c = L.clampView(v, l, w, h), left = -c.x * c.zoom, top = -c.y * c.zoom; assert.ok(left <= w - 47 && left + W * c.zoom >= 47 && top <= h - 47 && top + H * c.zoom >= 47, JSON.stringify(c)); }
  }
});
test('the largest map draws only what is in sight, and the small map repaints only what changed', () => {
  const l = make(256, 256), pic = {}, over = fakeCanvas(); for (const k of L.TILE_LAYERS) L.fillRect(l, k, { x: 0, y: 0, w: 256, h: 256 }, 17);
  globalThis.document = { createElement: () => over };
  try {
    const o = new L.Overview(); o.update(l, pic, 'a'); assert.equal(over.n.images, 3 * 65536); over.n.images = 0; L.drawLine(l, 'main', 3, 3, 5, 3, 18); o.update(l, pic, 'a'); assert.equal(over.n.images, 9, 'three cells of three layers'); over.n.images = 0; o.update(l, pic, 'a'); assert.equal(over.n.images, 0);
    const look = { grid: true, kinds: true, selection: null, cursor: null, picked: -1, dpr: 1, outside: '#000' };
    for (const zoom of [0.1, 0.5, 0.8, 1, 2, 6]) { const g = fakeCanvas(); L.drawEditor(g.g, l, pic, o, { x: 500, y: 500, zoom }, 1920, 1000, look); const seen = (Math.ceil(1920 / 16 / zoom) + 1) * (Math.ceil(1000 / 16 / zoom) + 1); assert.ok(g.n.images <= (16 * zoom <= 12 ? 1 : seen * 3), `zoom ${zoom}: ${g.n.images}`); assert.ok(g.n.images >= 1); }
  } finally { delete globalThis.document; }
});

test('the template\'s game.js: title, all three levels played to the end, best time, and a door that names a level', { timeout: 180000 }, async () => {
  const els = {}, frames = [], listen = {}, store = {};
  const node = (id) => { const on = {}; return { id, hidden: false, disabled: false, textContent: '', dataset: {}, clientWidth: 390, clientHeight: 500, width: 0, height: 0, classList: { toggle() {}, remove() {} }, addEventListener: (k, f) => { on[k] = f; }, click: () => on.click(), setAttribute() {}, blur() {}, getContext: () => fakeCanvas().g, get parentElement() { return el('stage'); } }; };
  const el = (id) => (els[id] ||= node(id)), add = (k, f) => { listen[k] = f; };
  const win = { LevelKit: { ...Kit, picture: undefined, load: async (url) => Object.assign(Kit.parse(JSON.parse(readFileSync(join(tpl, url), 'utf8'))), { image: {} }) } };
  const start = new Function('window', 'document', 'LevelKit', 'addEventListener', 'requestAnimationFrame', 'fetch', 'localStorage', 'navigator', 'setTimeout', readFileSync(join(tpl, 'game.js'), 'utf8'));
  start(win, { title: 'x', getElementById: el, querySelectorAll: () => [], addEventListener: add }, win.LevelKit, add, (f) => frames.push(f), async (u) => ({ json: async () => JSON.parse(readFileSync(join(tpl, u), 'utf8')) }), { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }, {}, () => 0);
  let t = 0; const tick = () => { t += 10; frames.splice(0).forEach((f) => f(t)); };      // 10 ms: never more than one step of the game a frame
  assert.equal(win.__game.state, 'loading'); tick(); for (let i = 0; i < 20; i++) await null; await new Promise((r) => setImmediate(r));
  assert.equal(win.__game.state, 'title'); assert.equal(els.start.disabled, false); assert.match(els.msg.textContent, /3 levels/);
  const CODE = { L: 'ArrowLeft', R: 'ArrowRight', U: 'ArrowUp', D: 'ArrowDown', J: 'Space' }, ev = (code) => ({ code, preventDefault() {} });
  /** Presses the buttons the solver found, on the exact steps it found them for. */
  const playOut = (n) => {
    const path = solved(packed[n].text); let held = ''; assert.equal(win.__game.level, n + 1);
    while (win.__game.state === 'playing') {
      const a = path[Math.floor(Math.round(win.__game.play.time * 60) / 7)] ?? ''; for (const c of held) if (!a.includes(c)) listen.keyup(ev(CODE[c])); for (const c of a) if (!held.includes(c)) listen.keydown(ev(CODE[c]));
      held = a; tick(); assert.ok(win.__game.play.time < 60, 'took too long');
    }
  };
  els.start.click(); playOut(0); assert.equal(win.__game.state, 'clear'); win.__game.play.exit = 'three'; els.start.click(); assert.equal(win.__game.level, 3, '"to" picks a level by its file name');
  playOut(2); assert.equal(win.__game.state, 'won'); assert.match(els.msg.textContent, /best time so far/);
  els.start.click(); for (const n of [0, 1, 2]) { playOut(n); assert.equal(win.__game.state, n < 2 ? 'clear' : 'won'); if (n < 2) els.start.click(); }
  assert.equal(win.__game.state, 'won'); assert.ok(Number(store['level-pack-best']) > 5); assert.match(els.msg.textContent, /Best time \d/, 'the longer way round is not a record');
  els.start.click(); assert.equal(win.__game.level, 1); listen.keydown(ev('KeyP')); assert.equal(win.__game.state, 'paused'); assert.equal(els.title.textContent, 'Paused'); els.start.click(); assert.equal(win.__game.state, 'playing');
});
