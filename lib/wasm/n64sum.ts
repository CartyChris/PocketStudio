/* The two checksums in a Nintendo 64 header. The console's boot code adds up the first megabyte after itself and stops when
   the numbers differ, so a modded game stays black until they are repaired. Each boot chip (CIC) starts from another number.
   Checked against six ROMs with the 6102 chip; for every other game the repair is made only when the original's own numbers
   come out right, so an unknown chip is left alone. */
import { crc32 } from './patch';
import { n64Order, n64ToZ64 } from './romlab';

const CHIPS: Record<number, [number, number]> = { 0x6170a4a1: [6101, 0xf8ca4ddc], 0x90bb6cb5: [6102, 0xf8ca4ddc], 0x0b050ee0: [6103, 0xa3886759], 0x98bc2c86: [6105, 0xdf26f436], 0xacc8580a: [6106, 0x1fea617a] };
const rol = (v: number, s: number) => ((v << (s & 31)) | (v >>> ((32 - (s & 31)) & 31))) >>> 0;

/** Both numbers for a ROM in the usual byte order, or null when its boot code is not one we know. */
export function n64Sums(z: Uint8Array): [number, number] | null {
  if (z.length < 0x1000) return null; const chip = CHIPS[crc32(z.subarray(0x40, 0x1000))]; return chip ? sumsFor(z, ...chip) : null;
}
export function sumsFor(z: Uint8Array, cic: number, seed: number): [number, number] {
  const at = (i: number) => (((z[i] || 0) << 24) | ((z[i + 1] || 0) << 16) | ((z[i + 2] || 0) << 8) | (z[i + 3] || 0)) >>> 0;
  let t1 = seed, t2 = seed, t3 = seed, t4 = seed, t5 = seed, t6 = seed;
  for (let i = 0x1000; i < 0x101000; i += 4) {
    const d = at(i), r = rol(d, d), sum = (t6 + d) >>> 0; if (sum < t6) t4 = (t4 + 1) >>> 0;
    t6 = sum; t3 = (t3 ^ d) >>> 0; t5 = (t5 + r) >>> 0; t2 = (t2 > d ? t2 ^ r : t2 ^ t6 ^ d) >>> 0;
    t1 = (t1 + ((cic === 6105 ? at(0x750 + (i & 0xff)) ^ d : t5 ^ d) >>> 0)) >>> 0;
  }
  if (cic === 6103) return [(((t6 ^ t4) >>> 0) + t3) >>> 0, (((t5 ^ t2) >>> 0) + t1) >>> 0];
  if (cic === 6106) return [(Math.imul(t6, t4) + t3) >>> 0, (Math.imul(t5, t2) + t1) >>> 0];
  return [(t6 ^ t4 ^ t3) >>> 0, (t5 ^ t2 ^ t1) >>> 0];
}
const usual = (b: Uint8Array) => { const z = b.slice(0, 0x101000); n64ToZ64(z); return z; };
const inHeader = (z: Uint8Array): [number, number] => { const v = new DataView(z.buffer, z.byteOffset); return [v.getUint32(0x10), v.getUint32(0x14)]; };
/** Repairs `mod`, a changed copy of `original`, in place and in its own byte order. True when bytes changed. */
export function fixN64(original: Uint8Array, mod: Uint8Array, sums = n64Sums): boolean {
  const o = usual(original), was = sums(o); if (!was) return false; const said = inHeader(o); if (was[0] !== said[0] || was[1] !== said[1]) return false;
  const z = usual(mod), now = sums(z), has = inHeader(z); if (!now || (now[0] === has[0] && now[1] === has[1])) return false;
  const flip = { z64: 0, v64: 1, n64: 3 }[n64Order(mod)]; for (let i = 0; i < 8; i++) mod[(0x10 + i) ^ flip] = (now[i >> 2] >>> (24 - 8 * (i & 3))) & 255;
  return true;
}
