/* ROM lab: identify the system, read header fields, repair header checksums,
   and find text and colour palettes for modding. Rust core first
   (rust/pf-core/src/romlab.rs), this TypeScript twin as fallback; fixtures keep them identical. */
import { viaWasm, wasmCore } from './patch';

export const SYSTEMS = ['unknown', 'nes', 'gb', 'gba', 'nds', 'n64', 'snes', 'segaMD', 'sega32x', 'segaMS', 'segaGG',
  'lynx', 'atari7800', 'psx', 'psp', 'segaSaturn', 'segaCD', '3do', '3ds', 'gc', 'wii', 'ps2'] as const;
export type SysId = (typeof SYSTEMS)[number];
const idx = (s: string) => Math.max(0, (SYSTEMS as readonly string[]).indexOf(s));

const at = (b: Uint8Array, o: number, pat: number[] | string) => {
  const p = typeof pat === 'string' ? Array.from(pat, (c) => c.charCodeAt(0)) : pat;
  if (b.length < o + p.length) return false;
  for (let i = 0; i < p.length; i++) if (b[o + i] !== p[i]) return false;
  return true;
};
const be32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);

export function snesHeader(b: Uint8Array): number | null {
  const copier = b.length % 1024 === 512 ? 512 : 0;
  for (const base of [0x7fc0, 0xffc0, 0x40ffc0]) {
    const h = copier + base;
    if (b.length < h + 0x20) continue;
    const comp = le16(b, h + 0x1c), sum = le16(b, h + 0x1e), mode = b[h + 0x15];
    let titleOk = true; for (let i = 0; i < 21; i++) if (b[h + i] < 0x20 || b[h + i] >= 0x7f) { titleOk = false; break; }
    if (((comp ^ sum) === 0xffff && (mode & 0xe0) === 0x20) || (titleOk && (mode & 0xe0) === 0x20 && b[h + 0x17] >= 0x07 && b[h + 0x17] <= 0x0d)) return h;
  }
  return null;
}

function sector(b: Uint8Array, n: number): number | null {
  if (at(b, 0, [0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0])) {
    const mode = b.length > 15 ? b[15] : 1, o = n * 2352 + (mode === 2 ? 24 : 16);
    return b.length >= o + 2048 ? o : null;
  }
  const o = n * 2048;
  return b.length >= o + 2048 ? o : null;
}

export function identifyTs(b: Uint8Array): SysId {
  if (at(b, 0, 'NES\x1a')) return 'nes';
  if (at(b, 0, 'LYNX')) return 'lynx';
  if (at(b, 1, 'ATARI7800')) return 'atari7800';
  if (b.length >= 4) { const m = be32(b, 0); if (m === 0x80371240 || m === 0x37804012 || m === 0x40123780) return 'n64'; }
  if (b.length >= 0xc0 && b[0xb2] === 0x96 && b[3] === 0xea) return 'gba';
  if (b.length >= 0x200 && at(b, 0x15c, [0x56, 0xcf])) return 'nds';
  if (at(b, 0x100, 'NCSD') || at(b, 0x100, 'NCCH')) return '3ds';
  if (at(b, 0x104, [0xce, 0xed, 0x66, 0x66])) return 'gb';
  if (at(b, 0x1c, [0xc2, 0x33, 0x9f, 0x3d])) return 'gc';
  if (at(b, 0x18, [0x5d, 0x1c, 0x9e, 0xa3])) return 'wii';
  if (at(b, 0x100, 'SEGA 32X')) return 'sega32x';
  if (at(b, 0x100, 'SEGA') || at(b, 0x101, 'SEGA')) return 'segaMD';
  for (const o of [0x7ff0, 0x3ff0, 0x1ff0]) {
    if (at(b, o, 'TMR SEGA')) { const r = b.length > o + 0xf ? b[o + 0xf] >> 4 : 0; return r >= 5 && r <= 7 ? 'segaGG' : 'segaMS'; }
  }
  for (const o of [0, 0x10]) {
    if (at(b, o, 'SEGA SEGASATURN')) return 'segaSaturn';
    if (at(b, o, 'SEGADISCSYSTEM') || at(b, o, 'SEGABOOTDISC')) return 'segaCD';
  }
  if (at(b, 0, [0x01, 0x5a, 0x5a, 0x5a, 0x5a, 0x5a, 0x01])) return '3do';
  const pvd = sector(b, 16);
  if (pvd !== null && at(b, pvd + 1, 'CD001')) {
    if (at(b, pvd + 8, 'PSP GAME')) return 'psp';
    if (at(b, pvd + 8, 'PLAYSTATION')) return b.length > 900 * 1024 * 1024 && sector(b, 0) === 0 ? 'ps2' : 'psx';
  }
  if (snesHeader(b) !== null) return 'snes';
  return 'unknown';
}

export function crc16(d: Uint8Array): number {
  let c = 0xffff;
  for (const x of d) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; }
  return c;
}
function snesSum(rom: Uint8Array): number {
  const n = rom.length; if (!n) return 0;
  let p = 1; while (p * 2 <= n) p *= 2;
  let s = 0; for (let i = 0; i < p; i++) s += rom[i];
  if (n > p) { let sub = 0; for (let i = p; i < n; i++) sub += rom[i]; s += sub * Math.floor(p / Math.max(1, n - p)); }
  return s % 65536;                      // not `& 0xffff`: sums of big ROMs exceed 32 bits
}

/** Repairs the header checksum in place; true if bytes changed. */
export function fixChecksumTs(sys: SysId, b: Uint8Array): boolean {
  const range: [number, number] | null = sys === 'gba' && b.length >= 0xc0 ? [0xbd, 0xbe] : sys === 'gb' && b.length >= 0x150 ? [0x14d, 0x150]
    : sys === 'nds' && b.length >= 0x160 ? [0x15e, 0x160] : sys === 'segaMD' && b.length >= 0x200 ? [0x18e, 0x190]
    : sys === 'snes' && snesHeader(b) !== null ? [snesHeader(b)! + 0x1c, snesHeader(b)! + 0x20] : null;
  if (!range) return false;
  const before = b.slice(range[0], range[1]);
  if (sys === 'gba') { let s = 0; for (let i = 0xa0; i <= 0xbc; i++) s = (s + b[i]) & 255; b[0xbd] = (256 - ((s + 0x19) & 255)) & 255; }
  else if (sys === 'gb') {
    let x = 0; for (let i = 0x134; i <= 0x14c; i++) x = (x - b[i] - 1) & 255; b[0x14d] = x;
    let g = 0; for (let i = 0; i < b.length; i++) if (i !== 0x14e && i !== 0x14f) g = (g + b[i]) & 0xffff;
    b[0x14e] = g >> 8; b[0x14f] = g & 255;
  } else if (sys === 'nds') { const c = crc16(b.subarray(0, 0x15e)); b[0x15e] = c & 255; b[0x15f] = c >> 8; }
  else if (sys === 'segaMD') { let s = 0; for (let i = 0x200; i + 1 < b.length; i += 2) s = (s + ((b[i] << 8) | b[i + 1])) & 0xffff; b[0x18e] = s >> 8; b[0x18f] = s & 255; }
  else if (sys === 'snes') {
    const h = snesHeader(b)!, copier = b.length % 1024 === 512 ? 512 : 0;
    b.set([0xff, 0xff, 0, 0], h + 0x1c);
    const sum = snesSum(b.subarray(copier)), comp = ~sum & 0xffff;
    b[h + 0x1c] = comp & 255; b[h + 0x1d] = comp >> 8; b[h + 0x1e] = sum & 255; b[h + 0x1f] = sum >> 8;
  }
  const after = b.subarray(range[0], range[1]);
  return before.some((x, i) => x !== after[i]);
}

export function n64Order(b: Uint8Array): 'z64' | 'v64' | 'n64' {
  if (b.length < 4) return 'z64';
  const m = be32(b, 0);
  return m === 0x37804012 ? 'v64' : m === 0x40123780 ? 'n64' : 'z64';
}
export function n64ToZ64(b: Uint8Array): boolean {
  const o = n64Order(b);
  if (o === 'v64') { for (let i = 0; i + 1 < b.length; i += 2) { const t = b[i]; b[i] = b[i + 1]; b[i + 1] = t; } return true; }
  if (o === 'n64') { for (let i = 0; i + 3 < b.length; i += 4) { let t = b[i]; b[i] = b[i + 3]; b[i + 3] = t; t = b[i + 1]; b[i + 1] = b[i + 2]; b[i + 2] = t; } return true; }
  return false;
}

export function headerTs(sys: SysId, b: Uint8Array): [string, string][] {
  const txt = (o: number, n: number) => (b.length < o + n ? '' : Array.from(b.subarray(o, o + n), (c) => (c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : ' ')).join('').trim());
  const hex = (o: number, n: number) => (b.length < o + n ? '' : Array.from(b.subarray(o, o + n), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(''));
  const v: [string, string][] = [];
  if (sys === 'gba') v.push(['title', txt(0xa0, 12)], ['code', txt(0xac, 4)], ['maker', txt(0xb0, 2)], ['version', b.length > 0xbc ? String(b[0xbc]) : '']);
  else if (sys === 'nds') v.push(['title', txt(0, 12)], ['code', txt(0x0c, 4)], ['maker', txt(0x10, 2)], ['unitcode', hex(0x12, 1)]);
  else if (sys === 'gb') v.push(['title', txt(0x134, 11)], ['cgb', hex(0x143, 1)], ['cart', hex(0x147, 1)], ['romsize', hex(0x148, 1)]);
  else if (sys === 'n64') {
    const z = b.slice(0, Math.min(b.length, 0x40)); n64ToZ64(z);
    v.push(['title', z.length >= 0x34 ? Array.from(z.subarray(0x20, 0x34), (c) => (c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : ' ')).join('').trim() : '']);
    v.push(['code', z.length >= 0x40 ? String.fromCharCode(...z.subarray(0x3b, 0x3f)) : '']);
    v.push(['order', n64Order(b)]);
  } else if (sys === 'nes') {
    v.push(['prg16k', b.length > 4 ? String(b[4]) : ''], ['chr8k', b.length > 5 ? String(b[5]) : ''], ['mapper', b.length > 7 ? String((b[6] >> 4) | (b[7] & 0xf0)) : '']);
  } else if (sys === 'snes') { const h = snesHeader(b); if (h !== null) v.push(['title', txt(h, 21)], ['map', hex(h + 0x15, 1)], ['region', hex(h + 0x19, 1)]); }
  else if (sys === 'segaMD' || sys === 'sega32x') v.push(['title', txt(0x150, 48)], ['serial', txt(0x180, 14)], ['region', txt(0x1f0, 3)]);
  else if (sys === 'psx' || sys === 'psp' || sys === 'ps2') { const p = sector(b, 16); if (p !== null) v.push(['volume', txt(p + 40, 32)]); }
  v.push(['size', String(b.length)]);
  return v;
}

const isAlpha = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
export function scanStringsTs(b: Uint8Array, min = 4, cap = 5000): [number, number][] {
  const out: [number, number][] = [];
  min = Math.max(3, min);
  let start = -1;
  for (let i = 0; i <= b.length; i++) {
    const printable = i < b.length && b[i] >= 0x20 && b[i] <= 0x7e;
    if (printable && start < 0) start = i;
    else if (!printable && start >= 0) {
      const len = i - start;
      if (len >= min) {
        let alpha = false, same = true;
        for (let k = start; k < i; k++) { if (k + 1 < i && isAlpha(b[k]) && isAlpha(b[k + 1])) alpha = true; if (b[k] !== b[start]) same = false; }
        if (alpha && !same) { out.push([start, len]); if (out.length >= cap) return out; }
      }
      start = -1;
    }
  }
  return out;
}
export function scanPalettesTs(b: Uint8Array, cap = 300): number[] {
  const out: number[] = [];
  let i = 0;
  const seen = new Uint16Array(16);
  while (i + 32 <= b.length) {
    let ok = true, distinct = 0, bright = 0;
    for (let k = 0; k < 16; k++) {
      const c = le16(b, i + k * 2);
      if (c & 0x8000) { ok = false; break; }
      let dup = false; for (let j = 0; j < distinct; j++) if (seen[j] === c) { dup = true; break; }
      if (!dup) seen[distinct++] = c;
      if ((c & 31) + ((c >> 5) & 31) + ((c >> 10) & 31) >= 24) bright++;
    }
    if (ok && distinct >= 6 && bright >= 4) { out.push(i); if (out.length >= cap) break; i += 32; } else i += 2;
  }
  return out;
}

/* ----- engine selection ----- */
const dec = new TextDecoder();
function u32s(out: Uint8Array): number[] { const dv = new DataView(out.buffer, out.byteOffset, out.byteLength), r: number[] = []; for (let i = 0; i + 4 <= out.length; i += 4) r.push(dv.getUint32(i, true)); return r; }

export function identify(b: Uint8Array): SysId {
  const w = wasmCore();
  if (w?.pf_rom_identify) { let id = 0; viaWasm((put) => { const [p, n] = put(b); id = w.pf_rom_identify!(p, n); return 1; }); return SYSTEMS[id] || 'unknown'; }
  return identifyTs(b);
}
export function header(sys: SysId, b: Uint8Array): [string, string][] {
  const w = wasmCore();
  if (w?.pf_rom_header) {
    const out = viaWasm((put) => { const [p, n] = put(b); return w.pf_rom_header!(p, n, idx(sys)); });
    return dec.decode(out).split('\n').filter(Boolean).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)] as [string, string]; });
  }
  return headerTs(sys, b);
}
/** Returns a repaired copy and whether anything changed. */
export function fixChecksum(sys: SysId, b: Uint8Array): { bytes: Uint8Array; changed: boolean } {
  const w = wasmCore();
  if (w?.pf_rom_fix) {
    let code = 0;
    const out = viaWasm((put) => { const [p, n] = put(b); code = w.pf_rom_fix!(p, n, idx(sys)); return code; });
    return { bytes: out, changed: code === 2 };
  }
  const c = b.slice();
  return { bytes: c, changed: fixChecksumTs(sys, c) };
}
export function scanStrings(b: Uint8Array, min = 4, cap = 5000): [number, number][] {
  const w = wasmCore();
  if (w?.pf_rom_strings) { const r = u32s(viaWasm((put) => { const [p, n] = put(b); return w.pf_rom_strings!(p, n, min, cap); })); const o: [number, number][] = []; for (let i = 0; i + 1 < r.length; i += 2) o.push([r[i], r[i + 1]]); return o; }
  return scanStringsTs(b, min, cap);
}
export function scanPalettes(b: Uint8Array, cap = 300): number[] {
  const w = wasmCore();
  if (w?.pf_rom_palettes) return u32s(viaWasm((put) => { const [p, n] = put(b); return w.pf_rom_palettes!(p, n, cap); }));
  return scanPalettesTs(b, cap);
}

export const SUPPORTED_FIX = new Set<SysId>(['gba', 'gb', 'nds', 'segaMD', 'snes']);
export const bgr555 = (c: number) => '#' + [c & 31, (c >> 5) & 31, (c >> 10) & 31].map((v) => ((v << 3) | (v >> 2)).toString(16).padStart(2, '0')).join('');
export function toBgr555(hex: string): number {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) throw new Error('colour must be #rrggbb: ' + hex);
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => Math.round(parseInt(x, 16) / 255 * 31));
  return r | (g << 5) | (b << 10);
}
