// Which PocketCore emulator plays which system, where its RAM sits, and what its buttons are called.
// Ids match lib/emu/systems.ts. Systems not listed here still run in EmulatorJS (DS, N64, PlayStation, …).
import type { Button } from './runtime';

export type CoreId = 'mgba' | 'fceumm' | 'genesis' | 'snes9x' | 'stella' | 'pce' | 'handy' | 'prosystem' | 'pcsx';
export interface CoreButton { pad: Button; label: string }
export interface CoreSystem {
  id: string; name: string; core: CoreId; exts: string[];
  /** Picture size at start-up (games may switch modes). */
  w: number; h: number;
  /** Address of system RAM as the console's CPU sees it, when the core does not describe its own memory. */
  ramBase: number;
  /** CPU family, for disassembly and code search. */
  cpu: 'arm' | 'sm83' | '6502' | 'z80' | '68000' | '65816' | 'huc6280' | 'mips';
  /** Action buttons, in the order a player's right thumb meets them (outermost last), then the small ones. */
  face: CoreButton[]; shoulder: CoreButton[]; small: CoreButton[];
  options?: Record<string, string>;
}
const b = (pad: Button, label: string): CoreButton => ({ pad, label });
const START = b('start', 'Start'), SELECT = b('select', 'Select');

export const CORE_SYSTEMS: CoreSystem[] = [
  { id: 'gba', name: 'Game Boy Advance', core: 'mgba', exts: ['gba', 'agb'], w: 240, h: 160, ramBase: 0x02000000, cpu: 'arm', face: [b('b', 'B'), b('a', 'A')], shoulder: [b('l', 'L'), b('r', 'R')], small: [SELECT, START] },
  { id: 'gb', name: 'Game Boy / Color', core: 'mgba', exts: ['gb', 'gbc', 'cgb', 'sgb', 'dmg'], w: 160, h: 144, ramBase: 0xc000, cpu: 'sm83', face: [b('b', 'B'), b('a', 'A')], shoulder: [], small: [SELECT, START] },
  { id: 'nes', name: 'NES / Famicom', core: 'fceumm', exts: ['nes', 'unf', 'unif'], w: 256, h: 224, ramBase: 0, cpu: '6502', face: [b('b', 'B'), b('a', 'A')], shoulder: [], small: [SELECT, START] },
  { id: 'snes', name: 'Super Nintendo', core: 'snes9x', exts: ['sfc', 'smc', 'fig', 'swc'], w: 256, h: 224, ramBase: 0x7e0000, cpu: '65816', face: [b('y', 'Y'), b('b', 'B'), b('x', 'X'), b('a', 'A')], shoulder: [b('l', 'L'), b('r', 'R')], small: [SELECT, START] },
  { id: 'segaMD', name: 'Genesis / Mega Drive', core: 'genesis', exts: ['gen', 'smd', 'mdx'], w: 320, h: 224, ramBase: 0xff0000, cpu: '68000', face: [b('y', 'A'), b('b', 'B'), b('a', 'C')], shoulder: [], small: [b('select', 'Mode'), START] },
  { id: 'segaMS', name: 'Master System', core: 'genesis', exts: ['sms'], w: 256, h: 192, ramBase: 0xc000, cpu: 'z80', face: [b('b', '1'), b('a', '2')], shoulder: [], small: [b('start', 'Pause')] },
  { id: 'segaGG', name: 'Game Gear', core: 'genesis', exts: ['gg'], w: 160, h: 144, ramBase: 0xc000, cpu: 'z80', face: [b('b', '1'), b('a', '2')], shoulder: [], small: [START] },
  { id: 'atari2600', name: 'Atari 2600', core: 'stella', exts: ['a26'], w: 160, h: 210, ramBase: 0x80, cpu: '6502', face: [b('b', 'Fire')], shoulder: [], small: [SELECT, b('start', 'Reset')] },
  { id: 'pce', name: 'PC Engine / TurboGrafx-16', core: 'pce', exts: ['pce'], w: 256, h: 232, ramBase: 0x1f0000, cpu: 'huc6280', face: [b('b', 'II'), b('a', 'I')], shoulder: [], small: [SELECT, b('start', 'Run')] },
  { id: 'lynx', name: 'Atari Lynx', core: 'handy', exts: ['lnx', 'lyx'], w: 160, h: 102, ramBase: 0, cpu: '6502', face: [b('b', 'B'), b('a', 'A')], shoulder: [b('l', 'Opt 1'), b('r', 'Opt 2')], small: [b('start', 'Pause')] },
  { id: 'atari7800', name: 'Atari 7800', core: 'prosystem', exts: ['a78'], w: 320, h: 223, ramBase: 0x1800, cpu: '6502', face: [b('b', '1'), b('a', '2')], shoulder: [], small: [SELECT, b('start', 'Reset')] },
  { id: 'psx', name: 'PlayStation', core: 'pcsx', exts: ['psexe', 'psx'], w: 320, h: 240, ramBase: 0x80000000, cpu: 'mips', face: [b('y', '\u25A1'), b('b', '\u2715'), b('x', '\u25B3'), b('a', '\u25CB')], shoulder: [b('l', 'L1'), b('r', 'R1')], small: [SELECT, START],
    options: { pcsx_rearmed_bios: 'HLE', pcsx_rearmed_show_bios_bootlogo: 'disabled' } }
];
/** Names used by project files and other tools for the same systems. */
const ALIAS: Record<string, string> = { gbc: 'gb', a26: 'atari2600', a2600: 'atari2600', a7800: 'atari7800', genesis: 'segaMD', md: 'segaMD', sms: 'segaMS', gg: 'segaGG', ps1: 'psx' };
export const coreSystem = (id: string): CoreSystem | undefined => CORE_SYSTEMS.find((s) => s.id === (ALIAS[id] || id));
/** By file name; the bytes settle the one shared extension (.exe is a PlayStation program only when it says so). */
export function coreSystemForFile(path: string, bytes?: Uint8Array): CoreSystem | undefined {
  const e = (path.split('.').pop() || '').toLowerCase();
  if (e === 'exe') return bytes && String.fromCharCode(...bytes.subarray(0, 8)) === 'PS-X EXE' ? coreSystem('psx') : undefined;
  return CORE_SYSTEMS.find((s) => s.exts.includes(e));
}
