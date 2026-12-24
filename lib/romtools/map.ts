// Where a byte of the file appears in the console's address space, and back. Header and copier-header aware.
import { snesHeader } from '../wasm/romlab';
import { coreSystem, coreSystemForFile, type CoreSystem } from '../pocketcore/systems';

export interface Place { address: number; bank?: number; note?: string }
export interface RomMap {
  system: string;
  /** Bytes before the ROM proper (iNES header, copier header). */
  header: number;
  /** One line on how this cartridge is laid out. */
  layout: string;
  toCpu(offset: number): Place | null;
  /** Bank matters for switched windows (Game Boy, NES, SMS, 2600, PC Engine); without it the first or fixed bank is meant. */
  toFile(address: number, bank?: number): number | null;
}
const NES_MAPPERS: Record<number, string> = { 0: 'NROM', 1: 'MMC1', 2: 'UxROM', 3: 'CNROM', 4: 'MMC3', 5: 'MMC5', 7: 'AxROM', 9: 'MMC2', 11: 'Color Dreams', 66: 'GxROM', 69: 'FME-7', 71: 'Camerica' };

export function systemOf(rom: Uint8Array, fileName = ''): CoreSystem | undefined {
  const s = coreSystemForFile(fileName);
  if (s) return s;
  if (rom[0] === 0x4e && rom[1] === 0x45 && rom[2] === 0x53 && rom[3] === 0x1a) return coreSystem('nes');
  if (rom[0xb2] === 0x96) return coreSystem('gba');
  if (snesHeader(rom) !== null) return coreSystem('snes');
  return undefined;
}

export function romMap(sys: string, rom: Uint8Array): RomMap {
  const size = rom.length, make = (header: number, layout: string, toCpu: (o: number) => Place | null, toFile: (a: number, bank?: number) => number | null): RomMap => ({
    system: sys, header, layout,
    toCpu: (o) => (o < header || o >= size ? null : toCpu(o - header)),
    toFile: (a, b) => { const o = toFile(a, b); return o === null || o < 0 || o + header >= size ? null : o + header; }
  });
  const copier = (unit: number) => (size % unit === 512 ? 512 : 0);
  if (sys === 'gba') return make(0, 'ROM at 0x08000000 (mirrors at 0x0A000000 and 0x0C000000)', (o) => ({ address: 0x08000000 + o }), (a) => (a >= 0x08000000 && a < 0x0e000000 ? (a & 0x1ffffff) : null));
  if (sys === 'gb') return make(0, 'bank 0 at $0000-$3FFF, the others at $4000-$7FFF', (o) => (o < 0x4000 ? { address: o, bank: 0 } : { address: 0x4000 + (o & 0x3fff), bank: o >> 14 }),
    (a, b) => (a < 0x4000 ? a : a < 0x8000 ? (b ?? 1) * 0x4000 + (a - 0x4000) : null));
  if (sys === 'nes') {
    const head = 16 + (rom[6] & 4 ? 512 : 0), prg = (rom[4] || 1) * 0x4000, mapper = (rom[6] >> 4) | (rom[7] & 0xf0), kind = 'mapper ' + mapper + (NES_MAPPERS[mapper] ? ' (' + NES_MAPPERS[mapper] + ')' : '');
    const win = mapper === 4 || mapper === 5 || mapper === 69 ? 0x2000 : mapper === 7 || mapper === 11 || mapper === 66 ? 0x8000 : 0x4000, fixed = prg - win;
    return make(head, kind + ', ' + prg / 1024 + ' KB program, ' + (rom[5] || 0) * 8 + ' KB graphics', (o) => {
      if (o >= prg) return { address: (o - prg) & 0x1fff, bank: (o - prg) >> 13, note: 'graphics ROM, PPU address' };
      if (prg <= 0x8000) return { address: (prg === 0x4000 ? 0xc000 : 0x8000) + o, bank: 0 };
      if (win === 0x8000) return { address: 0x8000 + (o & 0x7fff), bank: o >> 15 };
      if (o >= fixed) return { address: 0x10000 - win + (o - fixed), bank: Math.floor(o / win), note: 'last bank, usually always mapped' };
      return { address: 0x8000 + (o % win), bank: Math.floor(o / win), note: win === 0x2000 ? 'may also be mapped at $A000 or $C000' : 'switched bank' };
    }, (a, b) => {
      if (a < 0x8000 || a > 0xffff) return null;
      if (prg <= 0x8000) return (a - 0x8000) % prg;
      if (b !== undefined) return b * win + (a % win);
      return a >= 0x10000 - win ? fixed + (a % win) : win === 0x8000 ? a - 0x8000 : a % win;
    });
  }
  if (sys === 'snes') {
    const head = copier(1024), h = snesHeader(rom), at = h === null ? 0x7fc0 : h - head, hi = at === 0xffc0, ex = at === 0x40ffc0, fast = h !== null && rom[h + 0x15] & 0x10 ? 0x800000 : 0;
    if (hi || ex) return make(head, (ex ? 'ExHiROM' : 'HiROM') + ', 64 KB banks from $C0:0000', (o) => ({ address: ex ? (o < 0x400000 ? 0xc00000 + o : 0x400000 + (o - 0x400000)) : 0xc00000 + (o & 0x3fffff), bank: o >> 16 }), (a) => {
      const bank = (a >> 16) & 0xff, lo = a & 0xffff;
      if (bank === 0x7e || bank === 0x7f || ((bank & 0x7f) < 0x40 && lo < 0x8000)) return null;
      return ((bank & 0x3f) << 16 | lo) + (ex && bank < 0x80 ? 0x400000 : 0);
    });
    return make(head, 'LoROM, 32 KB banks at $xx:8000-FFFF', (o) => ({ address: (fast | ((o >> 15) << 16) | 0x8000 | (o & 0x7fff)) >>> 0, bank: o >> 15 }), (a) => {
      const bank = (a >> 16) & 0xff, lo = a & 0xffff;
      return bank === 0x7e || bank === 0x7f || lo < 0x8000 ? null : ((bank & 0x7f) << 15) | (lo & 0x7fff);
    });
  }
  if (sys === 'segaMD') { const head = copier(1024); return make(head, 'flat from $000000', (o) => ({ address: o }), (a) => (a < 0x400000 ? a : null)); }
  if (sys === 'segaMS' || sys === 'segaGG') return make(copier(0x4000), size <= 0xc200 ? 'flat from $0000' : 'three 16 KB windows ($0000, $4000, $8000); high banks usually appear at $8000',
    (o) => (o < 0x8000 || size <= 0xc200 ? { address: o, bank: o >> 14 } : { address: 0x8000 + (o & 0x3fff), bank: o >> 14 }), (a, b) => (a >= 0xc000 ? null : b !== undefined ? b * 0x4000 + (a & 0x3fff) : a));
  if (sys === 'atari2600') return make(0, size <= 0x1000 ? 'flat at $F000 (mirrored every 8 KB)' : size / 4096 + ' banks of 4 KB at $F000', (o) => ({ address: 0xf000 + (size < 0x1000 ? 0x1000 - size : 0) + (o & 0xfff), bank: o >> 12 }),
    (a, b) => (a & 0x1000 ? (b ?? 0) * 0x1000 + ((a & 0xfff) % Math.min(size, 0x1000)) : null));
  // A PS-EXE: 2 KB of header, then one block loaded at the address the header gives.
  if (sys === 'psx') { const at = rom.length > 0x800 ? new DataView(rom.buffer, rom.byteOffset).getUint32(0x18, true) : 0x80010000; return make(0x800, 'program loaded at 0x' + at.toString(16), (o) => ({ address: at + o }), (a) => (a >= at && a - at < rom.length - 0x800 ? a - at : null)); }
  if (sys === 'lynx') return make(rom[0] === 0x4c && rom[1] === 0x59 ? 64 : 0, 'the cartridge is read as a stream: offsets are not CPU addresses', (o) => ({ address: o }), (a) => a);
  if (sys === 'atari7800') { const head = rom[1] === 0x41 && rom[2] === 0x54 ? 128 : 0; return make(head, 'ends at $FFFF', (o) => ({ address: 0x10000 - (rom.length - head) + o }), (a) => (a >= 0x10000 - (rom.length - head) && a < 0x10000 ? a - 0x10000 + rom.length - head : null)); }
  if (sys === 'pce') return make(copier(0x2000), '8 KB pages; the start-up page is mapped at $E000', (o) => ({ address: (o < 0x2000 ? 0xe000 : 0x4000) + (o & 0x1fff), bank: o >> 13, note: o < 0x2000 ? 'start-up page' : 'the game chooses the window' }),
    (a, b) => (b !== undefined ? b * 0x2000 + (a & 0x1fff) : a >= 0xe000 ? a & 0x1fff : null));
  throw new Error('no address map for "' + sys + '"');
}
const hex = (v: number, n: number) => v.toString(16).toUpperCase().padStart(n, '0');
/** An address the way people write it for this console: $4123, 03:$4123, $C0:1234, 0x08001234. */
export function showAddress(sys: string, p: Place): string {
  if (sys === 'gba') return '0x' + hex(p.address, 8);
  if (sys === 'snes') return '$' + hex(p.address >>> 16, 2) + ':' + hex(p.address & 0xffff, 4);
  if (sys === 'segaMD') return '$' + hex(p.address, 6);
  return (p.bank === undefined ? '' : hex(p.bank, 2) + ':') + '$' + hex(p.address, 4);
}
