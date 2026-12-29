/* The consoles ROM Forge builds for: names only, so lists of them need no compiler (lib/forge/index.ts). */
import type { CartSystem } from './cart';
import type { KitSystem } from './kits';

export type ForgeSystem = 'gba' | 'nds' | CartSystem | KitSystem;
/** `asm`: our own assembler builds .asm projects at once. `c`: a downloaded compiler builds C projects (lib/forge/kits). */
export const FORGE_SYSTEMS: { id: ForgeSystem; name: string; ext: string; language: string; c?: boolean; asm?: boolean }[] = [
  { id: 'gba', name: 'Game Boy Advance', ext: '.gba', language: 'C', c: true },
  { id: 'nds', name: 'Nintendo DS', ext: '.nds', language: 'C', c: true },
  { id: 'gbc', name: 'Game Boy Color', ext: '.gbc', language: 'C or SM83 assembly', c: true, asm: true },
  { id: 'gb', name: 'Game Boy', ext: '.gb', language: 'C or SM83 assembly', c: true, asm: true },
  { id: 'nes', name: 'NES / Famicom', ext: '.nes', language: 'C or 6502 assembly', c: true, asm: true },
  { id: 'snes', name: 'Super Nintendo', ext: '.sfc', language: 'C', c: true },
  { id: 'genesis', name: 'Genesis / Mega Drive', ext: '.gen', language: 'C', c: true },
  { id: 'n64', name: 'Nintendo 64', ext: '.z64', language: 'C', c: true },
  { id: 'ps1', name: 'PlayStation', ext: '.exe', language: 'C', c: true },
  { id: 'sms', name: 'Master System', ext: '.sms', language: 'C or Z80 assembly', c: true, asm: true },
  { id: 'gg', name: 'Game Gear', ext: '.gg', language: 'C or Z80 assembly', c: true, asm: true },
  { id: 'pce', name: 'PC Engine / TurboGrafx-16', ext: '.pce', language: 'C', c: true },
  { id: 'lynx', name: 'Atari Lynx', ext: '.lnx', language: 'C', c: true },
  { id: 'a7800', name: 'Atari 7800', ext: '.a78', language: 'C', c: true },
  { id: 'a26', name: 'Atari 2600', ext: '.a26', language: '6502 assembly', asm: true }
];
