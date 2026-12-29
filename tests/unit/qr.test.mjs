// QR codes (lib/share/qr.ts): tables against the capacities the standard prints, known error correction words, format
// and version bits, the fixed patterns, and a small reader written from the reading side that gets every code back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'qr.mjs');
await build({ stdin: { contents: "export * from './lib/share/qr'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const Q = await import(out);
const bytes = (s) => new TextEncoder().encode(s);

// Byte mode capacities, versions 1 to 40, as printed in the standard's table 7.
const CAP = {
  L: [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858, 929, 1003, 1091, 1171, 1273, 1367, 1465, 1528, 1628, 1732, 1840, 1952, 2068, 2188, 2303, 2431, 2563, 2699, 2809, 2953],
  M: [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666, 711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989, 2099, 2213, 2331]
};
test('capacities and alignment positions match the published tables', () => {
  for (const l of ['L', 'M']) assert.deepEqual(CAP[l].map((_, i) => Q.capacity(i + 1, l)), CAP[l]);
  const at = { 1: [], 2: [6, 18], 7: [6, 22, 38], 15: [6, 26, 48, 70], 22: [6, 26, 50, 74, 98], 32: [6, 34, 60, 86, 112, 138], 36: [6, 24, 50, 76, 102, 128, 154], 39: [6, 26, 54, 82, 110, 138, 166], 40: [6, 30, 58, 86, 114, 142, 170] };
  for (const v in at) assert.deepEqual(Q.alignment(+v), at[v], 'version ' + v);
});
test('known error correction words', () => {
  // The standard's own example ("01234567", version 1-M), and the widely published "HELLO WORLD" one.
  assert.deepEqual([...Q.reedSolomon(Uint8Array.from([16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17]), 10)], [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
  assert.deepEqual([...Q.reedSolomon(Uint8Array.from([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]), 10)], [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});
test('format and version bits', () => {
  const f = (l, m) => Q.formatBits(l, m).toString(2).padStart(15, '0');
  assert.equal(f('L', 0), '111011111000100'); assert.equal(f('L', 4), '110011000101111'); assert.equal(f('M', 0), '101010000010010'); assert.equal(f('M', 5), '100000011001110');
  assert.equal(Q.versionBits(7).toString(2).padStart(18, '0'), '000111110010010100');
  const all = []; for (let v = 7; v <= 40; v++) all.push(Q.versionBits(v));
  for (const a of all) for (const b of all) if (a !== b) { let n = 0; for (let x = a ^ b; x; x &= x - 1) n++; assert.ok(n >= 8, 'version words differ in at least 8 places'); }
});

/* ----- a reader, written from the reading side ----- */
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x * 2 ^ (x > 127 ? 0x11d : 0); }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
// [error correction words per block, blocks of the first kind, their data words, blocks of the second kind], copied for a few versions from the standard's table 9.
const TABLE = { '1L': [7, 1, 19, 0], '1M': [10, 1, 16, 0], '5L': [26, 1, 108, 0], '5M': [24, 2, 43, 0], '7M': [18, 4, 31, 0], '8M': [22, 2, 38, 2], '10L': [18, 2, 68, 2], '10M': [26, 4, 43, 1], '14L': [30, 3, 115, 1], '20M': [26, 3, 41, 13], '25L': [26, 8, 106, 4], '32L': [30, 17, 115, 0], '35L': [30, 12, 121, 7], '40L': [30, 19, 118, 6], '40M': [28, 18, 47, 31] };
function read(q, shape) {
  const n = q.size, at = (r, c) => q.dark[r * n + c], v = (n - 17) / 4;
  // Format, read twice.
  let a = 0, b = 0;
  for (const [r, c] of [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]]) a = a * 2 + at(r, c);
  for (let i = 0; i < 7; i++) b = b * 2 + at(n - 1 - i, 8);
  for (let i = 8; i > 0; i--) b = b * 2 + at(8, n - i);
  assert.equal(a, b, 'both copies of the format agree');
  const fmt = (a ^ 0b101010000010010) >> 10, level = { 1: 'L', 0: 'M' }[fmt >> 3], mask = fmt & 7;
  assert.equal(level, q.level); assert.equal(mask, q.mask);
  const flip = [(i, j) => (i + j) % 2, (i) => i % 2, (_, j) => j % 3, (i, j) => (i + j) % 3, (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2, (i, j) => (i * j) % 2 + (i * j) % 3, (i, j) => ((i * j) % 2 + (i * j) % 3) % 2, (i, j) => ((i * j) % 3 + (i + j) % 2) % 2][mask];
  const al = Q.alignment(v), last = n - 7;
  const reserved = (r, c) => r === 6 || c === 6 || (r < 9 && (c < 9 || c >= n - 8)) || (r >= n - 8 && c < 9) || (v >= 7 && ((r < 6 && c >= n - 11) || (c < 6 && r >= n - 11))) ||
    al.some((y) => al.some((x) => Math.abs(r - y) < 3 && Math.abs(c - x) < 3 && !((y === 6 && x === 6) || (y === 6 && x === last) || (y === last && x === 6))));
  const bits = [];
  let col = n - 1, dir = -1;
  while (col > 0) {
    if (col === 6) col--;
    for (let r = dir < 0 ? n - 1 : 0; r >= 0 && r < n; r += dir) for (const c of [col, col - 1]) if (!reserved(r, c)) bits.push(at(r, c) ^ (flip(r, c) === 0 ? 1 : 0));
    dir = -dir; col -= 2;
  }
  const words = []; for (let i = 0; i + 8 <= bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  const [ne, n1, d1, n2] = shape, nb = n1 + n2, blocks = Array.from({ length: nb }, () => []); let k = 0;
  assert.equal(words.length, nb * ne + n1 * d1 + n2 * (d1 + 1), 'words in the picture');
  for (let i = 0; i <= d1; i++) for (let j = 0; j < nb; j++) if (i < d1 || j >= n1) blocks[j].push(words[k++]);
  const data = blocks.flat();
  for (let i = 0; i < ne; i++) for (let j = 0; j < nb; j++) blocks[j].push(words[k++]);
  // Every block must divide by the generator: all syndromes are zero.
  for (const bl of blocks) for (let i = 0; i < ne; i++) assert.equal(bl.reduce((s, w) => mul(s, EXP[i]) ^ w, 0), 0, 'error correction');
  const s = data.map((w) => w.toString(2).padStart(8, '0')).join(''), lb = v < 10 ? 8 : 16;
  assert.equal(s.slice(0, 4), '0100', 'byte mode');
  const len = parseInt(s.slice(4, 4 + lb), 2), got = new Uint8Array(len);
  for (let i = 0; i < len; i++) got[i] = parseInt(s.slice(4 + lb + i * 8, 12 + lb + i * 8), 2);
  const rest = s.slice(4 + lb + len * 8);
  assert.match(rest, /^0{4,}/, 'closing zeros'); assert.ok(('1110110000010001'.repeat(1500)).startsWith(rest.slice(4)), 'padding');
  return got;
}
/** The block layout worked out from the capacities the standard prints, for versions not in TABLE. */
function shapeOf(q) {
  const key = q.version + q.level; if (TABLE[key]) return TABLE[key];
  const n = q.size, v = q.version, al = Q.alignment(v).length; let free = n * n - 3 * 64 - 31 - 2 * (n - 16) - (v > 6 ? 36 : 0) - (al ? (al * al - 3) * 25 - (al - 2) * 10 : 0); free = Math.floor(free / 8);
  const data = CAP[q.level][v - 1] + (v < 10 ? 2 : 3), ec = free - data;
  for (let nb = 1; nb <= 60; nb++) if (ec % nb === 0 && ec / nb <= 30 && ec / nb >= 7 && [7, 10, 15, 16, 18, 20, 22, 24, 26, 28, 30].includes(ec / nb) && (ec / nb) * nb === ec) { try { const s = [ec / nb, nb - (data % nb), Math.floor(data / nb), data % nb]; read(q, s); return s; } catch { /* the next split */ } }
  assert.fail('no block layout reads ' + key);
}
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const junk = (n) => Uint8Array.from({ length: n }, () => Math.floor(rnd() * 256));

test('fixed patterns are where a camera looks for them', () => {
  for (const version of [1, 2, 7, 14, 40]) {
    const q = Q.encodeQr(junk(10), 'L', { version }), n = q.size, row = (r, c, k) => [...q.dark.slice(r * n + c, r * n + c + k)].join('');
    assert.equal(n, version * 4 + 17);
    for (const [r, c] of [[0, 0], [0, n - 7], [n - 7, 0]]) assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((i) => row(r + i, c, 7)), ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111']);
    assert.equal(row(7, 0, 8), '00000000'); assert.equal(row(6, 8, n - 16), '10'.repeat(n).slice(0, n - 16)); assert.equal(q.dark[(n - 8) * n + 8], 1, 'the module that is always dark');
    if (version > 1) assert.deepEqual([0, 1, 2, 3, 4].map((i) => row(n - 9 + i, n - 9, 5)), ['11111', '10001', '10101', '10001', '11111']);
    if (version >= 7) { let x = 0, y = 0; for (let i = 17; i >= 0; i--) { x = x * 2 + q.dark[Math.floor(i / 3) * n + n - 11 + (i % 3)]; y = y * 2 + q.dark[(n - 11 + (i % 3)) * n + Math.floor(i / 3)]; } assert.equal(x, Q.versionBits(version)); assert.equal(y, x); }
  }
});
test('every version, both levels, full and nearly empty, reads back', () => {
  for (const level of ['L', 'M']) for (let version = 1; version <= 40; version++) for (const n of [CAP[level][version - 1], 3]) {
    const b = junk(n), q = Q.encodeQr(b, level, { version, mask: version % 8 });
    assert.deepEqual(read(q, shapeOf(q)), b, version + level);
  }
});
test('many random texts read back with every mask', () => {
  for (let i = 0; i < 160; i++) {
    const level = i % 2 ? 'L' : 'M', b = junk(1 + Math.floor(rnd() * 200)), q = Q.encodeQr(b, level, { mask: i % 8 });
    assert.equal(q.version, CAP[level].findIndex((c) => c >= b.length) + 1, 'the smallest version');
    assert.deepEqual(read(q, shapeOf(q)), b);
  }
});
test('the chosen mask has the lowest penalty, counted a second way', () => {
  const count = (q) => {
    const n = q.size, lines = []; for (let i = 0; i < n; i++) { lines.push([...q.dark.slice(i * n, i * n + n)].join('')); lines.push(Array.from({ length: n }, (_, r) => q.dark[r * n + i]).join('')); }
    let s = 0; for (const l of lines) { for (const m of l.match(/0{5,}|1{5,}/g) || []) s += m.length - 2; const p = '0000' + l + '0000'; for (let i = 0; i < p.length; i++) for (const w of ['00001011101', '10111010000']) if (p.startsWith(w, i)) s += 40; }
    for (let r = 0; r + 1 < n; r++) for (let c = 0; c + 1 < n; c++) if (new Set([q.dark[r * n + c], q.dark[r * n + c + 1], q.dark[r * n + n + c], q.dark[r * n + n + c + 1]]).size === 1) s += 3;
    const share = q.dark.reduce((a, b) => a + b, 0) / (n * n) * 100; return s + Math.floor(Math.abs(share - 50) / 5 + 1e-9) * 10;
  };
  for (const t of ['https://example.com/#s=1.abc', 'x'.repeat(200), '\u0000'.repeat(100)]) {
    const all = [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => count(Q.encodeQr(bytes(t), 'M', { mask }))), q = Q.encodeQr(bytes(t), 'M');
    assert.equal(count(q), Math.min(...all)); assert.equal(Q.penalty(q.dark, q.size), count(q));
  }
});
test('links: long ones get no code, and the picture is black on white with its margin', () => {
  assert.equal(Q.linkQr('x'.repeat(2301)), null); assert.equal(Q.linkQr('x'.repeat(2300)).level, 'L'); assert.equal(Q.linkQr('x'.repeat(100)).level, 'M');
  assert.equal(Q.encodeQr(new Uint8Array(2954), 'L'), null); assert.equal(Q.encodeQr(new Uint8Array(2332), 'M'), null);
  const q = Q.linkQr('https://example.com/#s=1.abc'), svg = Q.qrSvg(q), s = q.size + 8;
  assert.ok(svg.includes(`viewBox="0 0 ${s} ${s}"`) && svg.includes('fill="#fff"') && svg.includes('fill="#000"') && !/var\(|currentColor/.test(svg));
  const seen = new Uint8Array(q.size * q.size);
  for (const [, c, r, w, back] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) { assert.equal(w, back); for (let i = 0; i < +w; i++) seen[(r - 4) * q.size + +c - 4 + i]++; }
  assert.deepEqual(seen, q.dark, 'the picture shows exactly the code');
});
