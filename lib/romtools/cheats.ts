// Cheat codes: Game Genie (NES, Game Boy, SNES, Genesis) and raw address:value codes, decoded, encoded, and turned into ROM edits.
import type { ModOp } from '../emu/mods';
import { romMap } from './map';

export interface CheatCode { kind: 'rom' | 'ram'; address: number; value: number; /** Bytes in value. */ size: 1 | 2; /** Only applies while the ROM byte equals this. */ compare?: number; format: string }
const hex = (v: number, n: number) => v.toString(16).toUpperCase().padStart(n, '0');
const NES = 'APZLGITYEOXUKSVN', SNES = 'DF4709156BC8A23E', MD = 'ABCDEFGHJKLMNPRSTVWXYZ0123456789';
const letters = (code: string, set: string) => Array.from(code, (c) => { const i = set.indexOf(c); if (i < 0) throw new Error('"' + c + '" is not used in these codes'); return i; });

export function decodeCheat(sys: string, text: string): CheatCode {
  const code = text.trim().toUpperCase(), bare = code.replace(/[-\s]/g, '');
  let m: RegExpExecArray | null;
  if ((m = /^\$?([0-9A-F]{4,8})\s*[:=]\s*\$?([0-9A-F]{2}|[0-9A-F]{4})$/.exec(code))) {
    const address = parseInt(m[1], 16), rom = sys === 'nes' ? address >= 0x8000 : sys === 'gb' ? address < 0x8000 : sys === 'gba' ? address >= 0x08000000 : sys === 'segaMD' ? address < 0x400000 : sys === 'snes' ? ((address >> 16) & 0xfe) !== 0x7e && (address & 0xffff) >= 0x8000 : false;
    return { kind: rom ? 'rom' : 'ram', address, value: parseInt(m[2], 16), size: m[2].length === 4 ? 2 : 1, format: 'address:value' };
  }
  if (sys === 'nes' && /^[A-Z]{6}([A-Z]{2})?$/.test(bare)) {
    const n = letters(bare, NES), address = 0x8000 | ((n[3] & 7) << 12) | ((n[5] & 7) << 8) | ((n[4] & 8) << 8) | ((n[2] & 7) << 4) | ((n[1] & 8) << 4) | (n[4] & 7) | (n[3] & 8);
    const low = n.length === 8 ? n[7] : n[5], value = ((n[1] & 7) << 4) | ((n[0] & 8) << 4) | (n[0] & 7) | (low & 8);
    return { kind: 'rom', address, value, size: 1, format: 'Game Genie', ...(n.length === 8 ? { compare: ((n[7] & 7) << 4) | ((n[6] & 8) << 4) | (n[6] & 7) | (n[5] & 8) } : {}) };
  }
  if ((sys === 'gb' || sys === 'segaGG') && /^[0-9A-F]{6}([0-9A-F]{3})?$/.test(bare)) {
    const n = Array.from(bare, (c) => parseInt(c, 16)), address = (((n[5] ^ 15) << 12) | (n[2] << 8) | (n[3] << 4) | n[4]) & 0xffff;
    if (n.length === 6) return { kind: 'rom', address, value: (n[0] << 4) | n[1], size: 1, format: 'Game Genie' };
    const c = (n[6] << 4) | n[8];
    return { kind: 'rom', address, value: (n[0] << 4) | n[1], size: 1, format: 'Game Genie', compare: (((c >> 2) | (c << 6)) & 255) ^ 0xba };
  }
  if (sys === 'gb' && /^[0-9A-F]{8}$/.test(bare)) return { kind: 'ram', address: parseInt(bare.slice(6, 8) + bare.slice(4, 6), 16), value: parseInt(bare.slice(2, 4), 16), size: 1, format: 'GameShark' };
  if (sys === 'snes' && /^[0-9A-F]{4}-[0-9A-F]{4}$/.test(code)) {
    const n = letters(bare, SNES), v = (n[0] << 4) | n[1], e = n.slice(2).reduce((a, d) => a * 16 + d, 0);
    // The address bits are shuffled: ijklqrst opabcduv wxefghmn → abcdefgh ijklmnop qrstuvwx
    const b = (i: number) => (e >> (23 - i)) & 1, order = [10, 11, 12, 13, 18, 19, 20, 21, 0, 1, 2, 3, 22, 23, 8, 9, 4, 5, 6, 7, 14, 15, 16, 17];
    return { kind: 'rom', address: order.reduce((a, i) => a * 2 + b(i), 0), value: v, size: 1, format: 'Game Genie' };
  }
  if (sys === 'snes' && /^[0-9A-F]{8}$/.test(bare)) { const a = parseInt(bare.slice(0, 6), 16); return { kind: ((a >> 16) & 0xfe) === 0x7e ? 'ram' : 'rom', address: a, value: parseInt(bare.slice(6), 16), size: 1, format: 'Pro Action Replay' }; }
  if (sys === 'segaMD' && bare.length === 8 && !/[IOQU]/.test(bare)) {
    const n = letters(bare, MD); let bits = 0n; for (const v of n) bits = (bits << 5n) | BigInt(v);
    return genesis(bits);
  }
  if (sys === 'segaMD' && /^[0-9A-F]{10}$/.test(bare)) { const a = parseInt(bare.slice(0, 6), 16); return { kind: a >= 0xe00000 ? 'ram' : 'rom', address: a, value: parseInt(bare.slice(6), 16), size: 2, format: 'Action Replay' }; }
  throw new Error('"' + text + '" is not a code this tool knows for ' + sys + '. Use Game Genie, or address:value in hex such as 0075:09');
}
/** Bit names of a Genesis Game Genie code, first letter first: lower case is the value (a = top bit), upper case the address. */
const MD_BITS = 'ijklmnopIJKLMNOPABCDEFGHdefghabcQRSTUVWX';
function genesis(bits: bigint): CheatCode {
  let address = 0, value = 0;
  Array.from(MD_BITS).forEach((c, i) => { if (!((bits >> BigInt(39 - i)) & 1n)) return; if (c >= 'a') value |= 1 << (15 - (c.charCodeAt(0) - 97)); else address |= 1 << (23 - (c.charCodeAt(0) - 65)); });
  return { kind: 'rom', address, value, size: 2, format: 'Game Genie' };
}

export function encodeGameGenie(sys: string, address: number, value: number, compare?: number): string {
  if (sys === 'nes') {
    if (address < 0x8000 || address > 0xffff) throw new Error('NES Game Genie codes reach $8000-$FFFF');
    const a = address & 0x7fff, long = compare !== undefined, n = [(value & 7) | ((value >> 4) & 8), ((value >> 4) & 7) | ((a >> 4) & 8), ((a >> 4) & 7) | (long ? 8 : 0), (a >> 12) | (a & 8), (a & 7) | ((a >> 8) & 8), (a >> 8) & 7];
    if (long) { n[5] |= compare & 8; n.push((compare & 7) | ((compare >> 4) & 8), ((compare >> 4) & 7) | (value & 8)); } else n[5] |= value & 8;
    return n.map((i) => NES[i]).join('');
  }
  if (sys === 'gb' || sys === 'segaGG') {
    const s = hex(value, 2) + hex((address >> 8) & 15, 1) + hex(address & 255, 2) + hex((address >> 12) ^ 15, 1);
    if (compare === undefined) return s.slice(0, 3) + '-' + s.slice(3);
    const x = compare ^ 0xba, c = ((x << 2) | (x >> 6)) & 255;
    return s.slice(0, 3) + '-' + s.slice(3) + '-' + hex(c >> 4, 1) + hex((c >> 4) ^ 8, 1) + hex(c & 15, 1);
  }
  if (sys === 'snes') {
    const order = [10, 11, 12, 13, 18, 19, 20, 21, 0, 1, 2, 3, 22, 23, 8, 9, 4, 5, 6, 7, 14, 15, 16, 17]; let e = 0;
    order.forEach((to, i) => { if ((address >> (23 - i)) & 1) e |= 1 << (23 - to); });
    const s = Array.from(hex(value, 2) + hex(e, 6), (c) => SNES[parseInt(c, 16)]).join('');
    return s.slice(0, 4) + '-' + s.slice(4);
  }
  if (sys === 'segaMD') {
    let bits = 0n; for (const c of MD_BITS) bits = (bits << 1n) | BigInt(c >= 'a' ? (value >> (15 - (c.charCodeAt(0) - 97))) & 1 : (address >> (23 - (c.charCodeAt(0) - 65))) & 1);
    const s = Array.from({ length: 8 }, (_, i) => MD[Number((bits >> BigInt(35 - i * 5)) & 31n)]).join('');
    return s.slice(0, 4) + '-' + s.slice(4);
  }
  throw new Error('there is no Game Genie format for ' + sys);
}

/** Every file offset a ROM code changes (banked games may have several), as mod edits that quote the current bytes. */
export function cheatToOps(sys: string, rom: Uint8Array, c: CheatCode, max = 8): ModOp[] {
  if (c.kind !== 'rom') throw new Error('that code changes RAM, not the ROM; keep it as a cheat, or find the code that writes $' + hex(c.address, 4) + ' and change that');
  const map = romMap(sys, rom), offsets = new Set<number>(), first = map.toFile(c.address), cur = (o: number) => (c.size === 2 ? (rom[o] << 8) | rom[o + 1] : rom[o]);
  if (first !== null) offsets.add(first);
  if (sys === 'nes' || sys === 'gb' || sys === 'segaGG') for (let bank = 0; bank < 512; bank++) { const o = map.toFile(c.address, bank); if (o === null) break; if (map.toCpu(o)?.address === c.address) offsets.add(o); }
  const hits = [...offsets].filter((o) => c.compare === undefined || cur(o) === c.compare).slice(0, max);
  if (!hits.length) throw new Error(c.compare === undefined ? 'that address is not in this ROM' : 'no bank holds ' + hex(c.compare, 2) + ' at $' + hex(c.address, 4) + '; the code is for another version of the game');
  return hits.map((o) => ({ type: 'bytes', at: '0x' + o.toString(16), from: hex(cur(o), c.size * 2), to: hex(c.value, c.size * 2), note: c.format + ' $' + hex(c.address, 4) }));
}
