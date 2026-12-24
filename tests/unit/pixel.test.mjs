// Pixel Studio engine (lib/pixel/sprite.ts): real PNGs (signature, IHDR, CRCs, exact pixel round-trip),
// flood fill, gap-free lines, mirror painting, sprite sheets and undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { unzlibSync } from 'fflate';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'pixel.mjs');
await build({ stdin: { contents: "export * from './lib/pixel/sprite'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const P = await import(out);

function chunks(png) {
  const v = new DataView(png.buffer, png.byteOffset), list = [];
  for (let o = 8; o < png.length;) {
    const len = v.getUint32(o), type = String.fromCharCode(...png.slice(o + 4, o + 8)), data = png.slice(o + 8, o + 8 + len);
    list.push({ type, data, crcOk: v.getUint32(o + 8 + len) === P.crc32(png.slice(o + 4, o + 8 + len)) });
    o += 12 + len;
  }
  return list;
}

test('PNG: signature, IHDR, valid CRCs, and pixels round-trip exactly (incl. transparent), with scaling', () => {
  const s = P.blank(3, 2);
  P.setPx(s, 0, 0, 0xff0000ff); P.setPx(s, 2, 0, 0x00ff0080); P.setPx(s, 1, 1, 0x123456ff);
  for (const scale of [1, 3]) {
    const png = P.encodePng(s, scale);
    assert.deepEqual([...png.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    const cs = chunks(png);
    assert.deepEqual(cs.map((c) => c.type), ['IHDR', 'IDAT', 'IEND']);
    assert.ok(cs.every((c) => c.crcOk), 'every chunk CRC is valid');
    const h = new DataView(cs[0].data.buffer, cs[0].data.byteOffset);
    assert.equal(h.getUint32(0), 3 * scale); assert.equal(h.getUint32(4), 2 * scale);
    assert.deepEqual([...cs[0].data.slice(8)], [8, 6, 0, 0, 0], '8-bit RGBA, no interlace');
    const raw = unzlibSync(cs[1].data), W = 3 * scale, H = 2 * scale;
    assert.equal(raw.length, (W * 4 + 1) * H);
    const at = (x, y) => { const o = y * (W * 4 + 1) + 1 + x * 4; return [raw[o], raw[o + 1], raw[o + 2], raw[o + 3]]; };
    for (let y = 0; y < H; y++) assert.equal(raw[y * (W * 4 + 1)], 0, 'filter byte 0');
    assert.deepEqual(at(0, 0), [255, 0, 0, 255]);
    assert.deepEqual(at(2 * scale, 0), [0, 255, 0, 128]);
    assert.deepEqual(at(1 * scale, 1 * scale), [0x12, 0x34, 0x56, 255]);
    assert.deepEqual(at(1 * scale, 0), [0, 0, 0, 0], 'transparent stays transparent');
    assert.deepEqual(at(W - 1, H - 1), [0, 0, 0, 0]);
  }
  assert.equal(P.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('flood fill fills the enclosed region only, and is a no-op with the same colour', () => {
  const s = P.blank(6, 6), wall = 0x000000ff, red = 0xff0000ff;
  for (let i = 0; i < 6; i++) P.setPx(s, 3, i, wall); // vertical wall at x=3
  assert.equal(P.floodFill(s, 0, 0, red), 18, 'left side 3x6');
  for (let y = 0; y < 6; y++) { assert.equal(P.getPx(s, 2, y), red); assert.equal(P.getPx(s, 4, y), 0, 'right side untouched'); assert.equal(P.getPx(s, 3, y), wall); }
  assert.equal(P.floodFill(s, 0, 0, red), 0, 'same colour: no-op');
  assert.equal(P.floodFill(s, 9, 9, red), 0, 'outside: no-op');
  const diag = P.blank(3, 3); P.setPx(diag, 1, 0, wall); P.setPx(diag, 0, 1, wall);
  assert.equal(P.floodFill(diag, 0, 0, red), 1, '4-way: does not leak diagonally');
});

test('lines have no gaps for steep and shallow slopes; mirror paints both sides; sheet offsets frames', () => {
  for (const [x0, y0, x1, y1] of [[0, 0, 15, 3], [0, 0, 3, 15], [15, 15, 0, 0], [2, 9, 13, 1], [5, 5, 5, 5]]) {
    const pts = P.linePoints(x0, y0, x1, y1);
    assert.deepEqual(pts[0], [x0, y0]); assert.deepEqual(pts.at(-1), [x1, y1]);
    assert.equal(pts.length, Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) + 1, 'one point per step on the long axis');
    for (let i = 1; i < pts.length; i++) assert.ok(Math.abs(pts[i][0] - pts[i - 1][0]) <= 1 && Math.abs(pts[i][1] - pts[i - 1][1]) <= 1, 'adjacent');
  }
  const m = P.blank(8, 8); P.plot(m, 1, 2, 0xffffffff, true);
  assert.equal(P.getPx(m, 1, 2), 0xffffffff); assert.equal(P.getPx(m, 6, 2), 0xffffffff);
  const a = P.blank(2, 2), b = P.blank(2, 2); P.setPx(a, 1, 1, 0x11111111); P.setPx(b, 0, 0, 0x22222222);
  const sh = P.sheet([a, b]);
  assert.equal(sh.w, 4); assert.equal(sh.h, 2);
  assert.equal(P.getPx(sh, 1, 1), 0x11111111); assert.equal(P.getPx(sh, 2, 0), 0x22222222); assert.equal(P.getPx(sh, 3, 1), 0);
});

test('colour helpers and undo history', () => {
  assert.equal(P.hexToRgba('#ff8800'), 0xff8800ff); assert.equal(P.rgbaToHex(0x12ab34ff), '#12ab34');
  const h = new P.History(3);
  h.push(1); h.push(2); h.push(3); h.push(4);
  assert.equal(h.undo(5), 4); assert.equal(h.undo(4), 3); assert.equal(h.undo(3), 2); assert.equal(h.undo(2), null, 'capped at 3');
  assert.equal(h.redo(2), 3);
  h.push(9); assert.equal(h.canRedo, false, 'a new edit clears redo');
});
