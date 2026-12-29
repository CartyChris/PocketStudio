// Cheat codes in the exported player: reads what someone typed, says what is wrong with it in plain words, and applies it.
// Codes that hold a value in RAM are written by the player before every step, which works the same on every emulator. Codes that change
// the game itself go to the emulator, or straight into its copy of the game where the emulator has no use for them (Game Boy, GBA).
import type { Machine } from '../pocketcore/runtime';
import type { CoreSystem } from '../pocketcore/systems';
import { decodeCheat, encodeGameGenie, type CheatCode } from '../romtools/cheats';
import { poke } from '../romtools/ramsearch';

/** Codes as the emulator wants them (GBA code devices, mostly), next to those this player understands itself. */
export interface Code { parts: CheatCode[]; raw: string[] }

const EXAMPLE: Record<string, string> = {
  nes: 'a Game Genie code such as SXIOPO', gb: 'a Game Genie code such as 00A-17B, a GameShark code such as 010138CD', snes: 'a Game Genie code such as DD62-6DAD, a Pro Action Replay code such as 7E0DBF63',
  segaMD: 'a Game Genie code such as AJDA-AA9T, an Action Replay code such as FFFE120009', segaMS: 'an Action Replay code such as 00C000-09', segaGG: 'a Game Genie code such as 00A-17B', gba: 'a GameShark, Action Replay or CodeBreaker code such as 82003A54 0063', psx: 'a GameShark code such as 800A1234 0063'
};
/** What can be typed for a system, for the hint under the box. */
export const codeHint = (sys: string): string => (EXAMPLE[sys] ? EXAMPLE[sys].replace(/^./, (c) => c.toUpperCase()) + ', or' : 'Use') + ' an address and a value in hex such as ' + (sys === 'gba' ? '02000010:63' : sys === 'psx' ? '800A1234:0063' : sys === 'snes' ? '7E0DBF:63' : sys === 'segaMD' ? 'FFFE12:0009' : sys === 'gb' || sys === 'segaMS' || sys === 'segaGG' ? 'C010:09' : '0075:09') + '. Put several lines for a longer code.';

const ram = (address: number, value: number, size: 1 | 2, format: string): CheatCode => ({ kind: 'ram', address, value, size, format });
export function readCode(sys: string, text: string): Code {
  const lines = text.toUpperCase().split(/[\n;,+]+/).map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean), out: Code = { parts: [], raw: [] };
  if (!lines.length) throw new Error('Type a code first.');
  if (lines.length > 64) throw new Error('That is more than 64 lines. Split it into several cheats.');
  for (const l of lines) {
    const bare = l.replace(/[-\s]/g, ''); let m: RegExpExecArray | null;
    if (sys === 'gba' && (/^[0-9A-F]{16}$/.test(bare) || (/^[0-9A-F]{12}$/.test(bare) && !l.includes(':')))) { out.raw.push(bare.slice(0, 8) + ' ' + bare.slice(8)); continue; }
    if (sys === 'psx' && (m = /^([0-9A-F]{2})([0-9A-F]{6})([0-9A-F]{4})$/.exec(bare))) {
      if (m[1] !== '80' && m[1] !== '30') throw new Error('"' + l + '" starts with ' + m[1] + '. Only codes that start with 80 or 30 work here.');
      out.parts.push(ram(parseInt('80' + m[2], 16), parseInt(m[3], 16) & (m[1] === '30' ? 255 : 65535), m[1] === '30' ? 1 : 2, 'GameShark')); continue;
    }
    if ((sys === 'segaMS' || sys === 'segaGG') && (m = /^00([0-9A-F]{4})([0-9A-F]{2})$/.exec(bare))) { out.parts.push(ram(parseInt(m[1], 16), parseInt(m[2], 16), 1, 'Action Replay')); continue; }
    if (sys === 'nes' && (m = /^([0-9A-F]{4})\?([0-9A-F]{2}):([0-9A-F]{2})$/.exec(l))) { const a = parseInt(m[1], 16); out.parts.push({ kind: a >= 0x8000 ? 'rom' : 'ram', address: a, value: parseInt(m[3], 16), compare: parseInt(m[2], 16), size: 1, format: 'address:value' }); continue; }
    try { out.parts.push(decodeCheat(sys === 'segaMS' ? 'segaGG' : sys, l)); }
    catch { throw new Error('"' + l.slice(0, 40) + '" is not a code for this system. ' + codeHint(sys)); }
  }
  return out;
}

const romKind = (sys: string) => sys === 'gb' || sys === 'gba';
/** Keeps the switched-on codes in force for one running game. */
export class Codes {
  private held: CheatCode[] = []; private undo: (() => void)[] = [];
  constructor(private m: Machine, private sys: CoreSystem, private romSize: number) {}
  get active(): boolean { return this.held.length > 0; }
  /** Replaces everything that is on. Throws when a code cannot reach anything in this game; the others still apply. */
  set(texts: string[]): void {
    for (const f of this.undo.reverse()) f(); this.undo = []; this.held = []; this.m.clearCheats(); let n = 0, bad = '';
    for (const text of texts) {
      let c: Code; try { c = readCode(this.sys.id, text); } catch { this.m.cheat(n++, text); continue; } // a bundled code only the emulator knows
      if (c.raw.length) this.m.cheat(n++, c.raw.join('+'));
      for (const p of c.parts) {
        if (p.kind === 'ram') { if (this.reach(p)) this.held.push(p); else bad = text; }
        else if (romKind(this.sys.id)) { if (!this.patch(p)) bad = text; }
        else this.m.cheat(n++, this.sys.id === 'nes' ? hex(p.address, 4) + (p.compare === undefined ? '' : '?' + hex(p.compare, 2)) + ':' + hex(p.value, 2) : encodeGameGenie(this.sys.id === 'segaMS' ? 'segaGG' : this.sys.id, p.address, p.value, p.compare));
      }
    }
    if (bad) throw new Error('"' + bad.slice(0, 40) + '" points at memory this game does not have. It may be for another version of the game.');
  }
  /** Call before every step: RAM codes hold their values. */
  tick(): void { for (const p of this.held) { if (p.compare !== undefined && this.m.read(p.address, 1)?.[0] !== p.compare) continue; poke(this.m, this.sys, p.address, p.size, p.value); } }
  private reach(p: CheatCode): boolean { return this.m.regions().some((r) => r.writable && p.address >= r.start && p.address + p.size <= r.start + r.size); }
  /** Changes the emulator's own copy of the game, in every bank the code fits, and remembers how to put it back. */
  private patch(p: CheatCode): boolean {
    const gba = this.sys.id === 'gba', base = this.m.regions().find((r) => r.start === (gba ? 0x08000000 : 0) && r.size >= 0x4000); if (!base) return false;
    const rom = this.m.view({ ...base, size: this.romSize }), at: number[] = [];
    if (gba) at.push(p.address - 0x08000000); else if (p.address < 0x4000) at.push(p.address); else for (let o = p.address; o < this.romSize; o += 0x4000) at.push(o);
    let hit = false;
    for (const o of at) for (let i = 0; i < p.size; i++) {
      if (o < 0 || o + i >= this.romSize || (p.compare !== undefined && rom[o] !== p.compare)) continue;
      const was = rom[o + i], ptr = { ...base, ptr: base.ptr + o + i, size: 1 }; this.m.view(ptr)[0] = (p.value >> (8 * i)) & 255; this.undo.push(() => { this.m.view(ptr)[0] = was; }); hit = true;
    }
    return hit;
  }
}
const hex = (v: number, n: number) => v.toString(16).toUpperCase().padStart(n, '0');
