/* The 8-bit cartridges: assemble, place the code, and write each console's header and checksums. */
import { assemble, type Assembled, type Cpu, type Segment } from './asm/core';
import { m6502 } from './asm/m6502';
import { sm83, z80 } from './asm/z80';
import { fontTile } from './font';
import { fail, type BuiltRom } from './types';

export type CartSystem = 'nes' | 'gb' | 'gbc' | 'sms' | 'gg' | 'a26';
export interface CartProject { system: CartSystem; title: string; name: string; entry: string; files: Map<string, string | Uint8Array>; mirroring?: 'horizontal' | 'vertical' }

const CPUS: Record<CartSystem, { cpu: Cpu; ink: number; ext: string; label: string }> = {
  nes: { cpu: m6502, ink: 1, ext: '.nes', label: 'NES' }, a26: { cpu: m6502, ink: 1, ext: '.a26', label: 'Atari 2600' },
  gb: { cpu: sm83, ink: 3, ext: '.gb', label: 'Game Boy' }, gbc: { cpu: sm83, ink: 3, ext: '.gbc', label: 'Game Boy Color' },
  sms: { cpu: z80, ink: 1, ext: '.sms', label: 'Master System' }, gg: { cpu: z80, ink: 1, ext: '.gg', label: 'Game Gear' }
};
const hex = (v: number) => '$' + v.toString(16).toUpperCase().padStart(4, '0');

/** Copies segments into an image covering [base, base + size), refusing overlaps and anything outside. */
function place(segments: Segment[], base: number, size: number, what: string): { image: Uint8Array; used: Uint8Array; bytes: number } {
  const image = new Uint8Array(size), used = new Uint8Array(size);
  let bytes = 0;
  for (const s of segments) {
    const at = s.org - base;
    if (at < 0 || at + s.bytes.length > size) fail(what + ': code at ' + hex(s.org) + '–' + hex(s.org + s.bytes.length - 1) + ' is outside ' + hex(base) + '–' + hex(base + size - 1));
    for (let i = 0; i < s.bytes.length; i++) {
      if (used[at + i]) fail(what + ': two blocks both write ' + hex(s.org + i) + ' (check the .org lines)');
      used[at + i] = 1; image[at + i] = s.bytes[i];
    }
    bytes += s.bytes.length;
  }
  return { image, used, bytes };
}
const label = (a: Assembled, ...names: string[]): number | undefined => {
  for (const [k, v] of a.symbols) if (names.includes(k.toLowerCase())) return v;
  return undefined;
};
const free = (used: Uint8Array, from: number, len: number) => !used.subarray(from, from + len).some(Boolean);
const put16 = (b: Uint8Array, at: number, v: number) => { b[at] = v & 255; b[at + 1] = (v >> 8) & 255; };
const title = (t: string, n: number) => (t.toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').trim() || 'HOMEBREW').slice(0, n);

export function buildCart(p: CartProject): BuiltRom {
  const sys = CPUS[p.system];
  const a = assemble({ files: p.files, entry: p.entry, cpu: sys.cpu, font: (c) => fontTile(c, sys.ink) });
  const code = a.sections.get('code') || [];
  if (!code.length) fail('the source assembles to nothing', p.entry);
  const lowest = Math.min(...code.map((s) => s.org));
  let rom: Uint8Array, bytes = 0, room = 0;

  if (p.system === 'nes') {
    const prgSize = lowest >= 0xc000 ? 16384 : 32768, base = 0x10000 - prgSize;
    const prg = place(code, base, prgSize, 'NES program');
    if (free(prg.used, prgSize - 6, 6)) {
      const reset = label(a, 'reset', 'main', 'start');
      if (reset === undefined) fail('add a label called reset: (where the program starts), or your own vectors at $FFFA', p.entry);
      const nmi = label(a, 'nmi') ?? label(a, 'ignore_irq') ?? reset!, irq = label(a, 'irq') ?? nmi;
      put16(prg.image, prgSize - 6, nmi); put16(prg.image, prgSize - 4, reset!); put16(prg.image, prgSize - 2, irq);
    }
    const chrSegs = a.sections.get('chr') || [];
    const chr = chrSegs.length ? place(chrSegs, 0, 8192, 'NES graphics (chr)').image : (() => {
      const c = new Uint8Array(8192);
      for (let ch = 33; ch < 127; ch++) c.set(sys.cpu.tile(fontTile(ch, 1)!), ch * 16);       // no graphics given: ASCII font
      return c;
    })();
    rom = new Uint8Array(16 + prgSize + 8192);
    rom.set([0x4e, 0x45, 0x53, 0x1a, prgSize / 16384, 1, p.mirroring === 'horizontal' ? 0 : 1, 0]);
    rom.set(prg.image, 16); rom.set(chr, 16 + prgSize);
    bytes = prg.bytes; room = prgSize;
  } else if (p.system === 'a26') {
    const prg = place(code.map((s) => ({ org: 0xf000 | (s.org & 0x0fff), bytes: s.bytes })), 0xf000, 4096, 'Atari 2600 program');
    if (free(prg.used, 0xffc, 4)) {
      const reset = label(a, 'reset', 'main', 'start');
      if (reset === undefined) fail('add a label called reset: (where the program starts)', p.entry);
      put16(prg.image, 0xffc, reset!); put16(prg.image, 0xffe, reset!);
    }
    rom = prg.image; bytes = prg.bytes; room = 4096;
  } else if (p.system === 'gb' || p.system === 'gbc') {
    const prg = place(code, 0, 32768, 'Game Boy program');
    if (!free(prg.used, 0x104, 0x4c)) fail('leave $0104–$014F empty: the cartridge header goes there (start your code at $0150)', p.entry);
    rom = prg.image;
    if (free(prg.used, 0x100, 4)) {
      const main = label(a, 'main', 'start');
      if (main === undefined) fail('add a label called main: (where the program starts)', p.entry);
      rom.set([0x00, 0xc3, main! & 255, main! >> 8], 0x100);
    }
    const t = title(p.title, p.system === 'gbc' ? 15 : 16);
    for (let i = 0; i < t.length; i++) rom[0x134 + i] = t.charCodeAt(i);
    rom[0x143] = p.system === 'gbc' ? 0x80 : rom[0x143];
    let h = 0; for (let i = 0x134; i <= 0x14c; i++) h = (h - rom[i] - 1) & 0xff;
    rom[0x14d] = h;
    let g = 0; for (let i = 0; i < rom.length; i++) if (i !== 0x14e && i !== 0x14f) g = (g + rom[i]) & 0xffff;
    rom[0x14e] = g >> 8; rom[0x14f] = g & 255;
    bytes = prg.bytes; room = 32768;
  } else {
    const prg = place(code, 0, 32768, 'program');
    if (!free(prg.used, 0x7ff0, 16)) fail('leave $7FF0–$7FFF empty: the cartridge header goes there', p.entry);
    rom = prg.image;
    if (free(prg.used, 0, 3)) {
      const main = label(a, 'main', 'start');
      if (main === undefined) fail('add a label called main:, or put your start-up code at .org 0', p.entry);
      rom.set([0xc3, main! & 255, main! >> 8], 0);
    }
    if (free(prg.used, 0x38, 2)) rom.set([0xed, 0x4d], 0x38);        // interrupt: return
    if (free(prg.used, 0x66, 2)) rom.set([0xed, 0x45], 0x66);        // pause button (NMI): return
    rom.set(new TextEncoder().encode('TMR SEGA'), 0x7ff0);
    let sum = 0; for (let i = 0; i < 0x7ff0; i++) sum = (sum + rom[i]) & 0xffff;
    put16(rom, 0x7ffa, sum);
    rom[0x7fff] = p.system === 'gg' ? 0x7c : 0x4c;
    bytes = prg.bytes; room = 32768;
  }
  const log = [sys.label + ' ROM: ' + Math.ceil(rom.length / 1024) + ' KB (' + bytes.toLocaleString('en-US') + ' of ' + room.toLocaleString('en-US') + ' program bytes used).'];
  return { rom, name: p.name + sys.ext, system: p.system, log, issues: [] };
}
