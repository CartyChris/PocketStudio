/* QR codes (ISO/IEC 18004), byte mode, versions 1 to 40, error correction levels L and M. Text in, square of dark
   modules out. Written for share links: no other modes, no splitting into several codes. */

export type Level = 'L' | 'M';
export interface Qr { size: number; version: number; level: Level; mask: number; dark: Uint8Array /* row by row, 1 = dark */ }

/* Per level, by version (index 0 is version 1): error correction codewords in each block, and the number of blocks. */
const EC = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28]
}, BLOCKS = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49]
};

/** Centres of the small alignment squares, the same for rows and columns. */
export function alignment(v: number): number[] {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, last = v * 4 + 10, step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => last - step * (n - 2 - i))];
}
/** Bits left for data and error correction. */
function rawBits(v: number): number {
  const size = v * 4 + 17, a = v === 1 ? 0 : Math.floor(v / 7) + 2;
  const align = v === 1 ? 0 : (a * a - 3) * 25 - (a - 2) * 2 * 5;                       // where they cross a timing line, 5 modules are shared
  return size * size - 3 * 64 - 2 * (size - 16) - align - 31 - (v >= 7 ? 36 : 0);
}
const dataWords = (v: number, l: Level): number => (rawBits(v) >> 3) - EC[l][v - 1] * BLOCKS[l][v - 1];
/** How many bytes fit. */
export const capacity = (v: number, l: Level): number => Math.floor((dataWords(v, l) * 8 - 4 - (v < 10 ? 8 : 16)) / 8);
export const smallest = (bytes: number, l: Level): number => { for (let v = 1; v <= 40; v++) if (capacity(v, l) >= bytes) return v; return 0; };

/* ----- Reed-Solomon over GF(256), polynomial 0x11d ----- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a: number, b: number): number => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
export function reedSolomon(data: Uint8Array, n: number): Uint8Array {
  let gen = new Uint8Array([1]);
  for (let i = 0; i < n; i++) { const g = new Uint8Array(gen.length + 1); gen.forEach((c, j) => { g[j] ^= c; g[j + 1] ^= mul(c, EXP[i]); }); gen = g; }
  const rem = new Uint8Array(n);
  for (const d of data) { const f = d ^ rem[0]; rem.copyWithin(0, 1); rem[n - 1] = 0; for (let i = 0; i < n; i++) rem[i] ^= mul(gen[i + 1], f); }
  return rem;
}

const bch = (v: number, bits: number, poly: number): number => { let r = v << bits; for (let i = 31 - Math.clz32(r); i >= bits; i--) if (r & (1 << i)) r ^= poly << (i - bits); return (v << bits) | r; };
/** The 15 format bits: level and mask, protected, then masked with a fixed pattern. */
export const formatBits = (l: Level, mask: number): number => bch(((l === 'L' ? 1 : 0) << 3) | mask, 10, 0x537) ^ 0x5412;
/** The 18 version bits, used from version 7 on. */
export const versionBits = (v: number): number => bch(v, 12, 0x1f25);

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
];

/** Header, bytes, padding, error correction, and the blocks woven together. */
export function codewords(bytes: Uint8Array, v: number, l: Level): Uint8Array {
  const total = rawBits(v) >> 3, room = dataWords(v, l), data = new Uint8Array(room), long = v >= 10;
  let at = 0;
  const put = (x: number, n: number) => { for (let i = n - 1; i >= 0; i--, at++) if ((x >> i) & 1) data[at >> 3] |= 128 >> (at & 7); };
  put(4, 4); put(bytes.length, long ? 16 : 8); for (const b of bytes) put(b, 8);
  // The four closing zero bits always fit: 4 + 8 (or 16) header bits leave half a byte over.
  for (let i = (at + 4 + 7) >> 3, k = 0; i < room; i++, k++) data[i] = k % 2 ? 0x11 : 0xec;
  const nb = BLOCKS[l][v - 1], ne = EC[l][v - 1], short = Math.floor(room / nb), firstLong = nb - (room % nb);
  const blocks: { d: Uint8Array; e: Uint8Array }[] = [];
  for (let i = 0, o = 0; i < nb; i++) { const n = short + (i >= firstLong ? 1 : 0), d = data.subarray(o, o + n); o += n; blocks.push({ d, e: reedSolomon(d, ne) }); }
  const out = new Uint8Array(total); let o = 0;
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.d.length) out[o++] = b.d[i];
  for (let i = 0; i < ne; i++) for (const b of blocks) out[o++] = b.e[i];
  return out;
}

/** The standard's four penalty rules; the mask with the lowest sum is the easiest to scan. */
export function penalty(m: Uint8Array, size: number): number {
  let sum = 0, dark = 0;
  for (const across of [true, false]) for (let a = 0; a < size; a++) {
    const at = (b: number): number => (b < 0 || b >= size ? 0 : across ? m[a * size + b] : m[b * size + a]);
    for (let b = 0, run = 0; b < size; b++) {
      run = b && at(b) === at(b - 1) ? run + 1 : 1;
      if (run === 5) sum += 3; else if (run > 5) sum++;
      // 1:1:3:1:1 like a corner square, with four light modules (or the edge) on one side
      if (at(b) && !at(b + 1) && at(b + 2) && at(b + 3) && at(b + 4) && !at(b + 5) && at(b + 6) && b + 6 < size) {
        const light = (f: number) => !at(f) && !at(f + 1) && !at(f + 2) && !at(f + 3);
        if (light(b - 4)) sum += 40;
        if (light(b + 7)) sum += 40;
      }
    }
  }
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const i = r * size + c; dark += m[i];
    if (r + 1 < size && c + 1 < size && m[i] === m[i + 1] && m[i] === m[i + size] && m[i] === m[i + size + 1]) sum += 3;
  }
  return sum + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
}

/** Makes a code, or returns null when the bytes do not fit in version 40. `force` is for tests. */
export function encodeQr(bytes: Uint8Array, level: Level, force: { version?: number; mask?: number } = {}): Qr | null {
  const version = force.version || smallest(bytes.length, level);
  if (!version || capacity(version, level) < bytes.length) return null;
  const size = version * 4 + 17, base = new Uint8Array(size * size), fixed = new Uint8Array(size * size);
  const put = (m: Uint8Array, r: number, c: number, on: boolean | number) => { m[r * size + c] = on ? 1 : 0; fixed[r * size + c] = 1; };
  for (let i = 0; i < size; i++) { put(base, 6, i, i % 2 === 0); put(base, i, 6, i % 2 === 0); }
  for (const [y, x] of [[3, 3], [3, size - 4], [size - 4, 3]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const r = y + dy, c = x + dx, d = Math.max(Math.abs(dy), Math.abs(dx));
    if (r >= 0 && c >= 0 && r < size && c < size) put(base, r, c, d !== 2 && d !== 4);
  }
  const al = alignment(version), end = al[al.length - 1];
  for (const y of al) for (const x of al) if (!((y === 6 && x === 6) || (y === 6 && x === end) || (y === end && x === 6)))
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) put(base, y + dy, x + dx, Math.max(Math.abs(dy), Math.abs(dx)) !== 1);
  const format = (m: Uint8Array, mask: number) => {
    const f = formatBits(level, mask), bit = (i: number) => (f >> i) & 1;
    for (let i = 0; i < 6; i++) put(m, i, 8, bit(i));
    put(m, 7, 8, bit(6)); put(m, 8, 8, bit(7)); put(m, 8, 7, bit(8));
    for (let i = 9; i < 15; i++) put(m, 8, 14 - i, bit(i));
    for (let i = 0; i < 8; i++) put(m, 8, size - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) put(m, size - 15 + i, 8, bit(i));
    put(m, size - 8, 8, 1);
  };
  format(base, 0);
  if (version >= 7) { const b = versionBits(version); for (let i = 0; i < 18; i++) { const r = Math.floor(i / 3), c = size - 11 + (i % 3); put(base, r, c, (b >> i) & 1); put(base, c, r, (b >> i) & 1); } }
  // Data runs in two-wide columns from the right, up and down in turn, stepping over the timing column.
  const words = codewords(bytes, version, level); let k = 0;
  for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) for (const c of [right, right - 1]) {
      const at = (up ? size - 1 - i : i) * size + c;
      if (!fixed[at]) { base[at] = k < words.length * 8 ? (words[k >> 3] >> (7 - (k & 7))) & 1 : 0; k++; }
    }
  }
  const skip = fixed.slice();
  let best: Qr | null = null, low = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    if (force.mask !== undefined && force.mask !== mask) continue;
    const m = base.slice();
    for (let i = 0; i < m.length; i++) if (!skip[i] && MASKS[mask](Math.floor(i / size), i % size)) m[i] ^= 1;
    format(m, mask);
    const p = penalty(m, size);
    if (p < low) { low = p; best = { size, version, level, mask, dark: m }; }
  }
  return best;
}

/** Longest link that still makes a code a phone camera reads from a screen. */
export const QR_MOST = 2300;
/** A code for a link, with the stronger level while that keeps it small. Null when the link is too long. */
export function linkQr(url: string): Qr | null {
  const b = new TextEncoder().encode(url);
  return b.length > QR_MOST ? null : encodeQr(b, smallest(b.length, 'M') && smallest(b.length, 'M') <= 15 ? 'M' : 'L');
}
/** Always black on white, whatever the theme, with the 4 light modules around it that scanners need. */
export function qrSvg(q: Qr): string {
  let d = '';
  for (let r = 0; r < q.size; r++) for (let c = 0; c < q.size; c++) if (q.dark[r * q.size + c]) {
    let n = 1; while (c + n < q.size && q.dark[r * q.size + c + n]) n++;
    d += 'M' + (c + 4) + ' ' + (r + 4) + 'h' + n + 'v1h-' + n + 'z'; c += n;
  }
  const s = q.size + 8;
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + s + ' ' + s + '" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h' + s + 'v' + s + 'H0z"/><path fill="#000" d="' + d + '"/></svg>';
}
