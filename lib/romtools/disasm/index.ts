// disassemble(): bytes → readable instructions for every console CPU PocketCore plays.
import { dis6502, type Flags } from './m6502';
import { disZ80 } from './z80';
import { dis68k } from './m68k';
import { disArm, disThumb } from './arm';
import { disMips } from './mips';
import type { DisCpu, DisOptions, Insn, Raw } from './types';
export type { DisCpu, DisOptions, Insn } from './types';

/** Decodes up to `count` instructions. `address` is where bytes[0] sits in the CPU's address space. */
export function disassemble(cpu: DisCpu, bytes: Uint8Array, address: number, count = 32, opts: DisOptions = {}): Insn[] {
  const out: Insn[] = [], flags: Flags = { m8: opts.m8 ?? true, x8: opts.x8 ?? true }, L = opts.labels;
  const name = (v: number, s: string) => (L ? (L instanceof Map ? L.get(v) : L[v]) ?? s : s);
  for (let o = 0; o < bytes.length && out.length < count;) {
    const pc = address + o;
    const r: Raw = cpu === 'sm83' || cpu === 'z80' ? disZ80(cpu === 'sm83', bytes, o, pc, name) : cpu === '68000' ? dis68k(bytes, o, pc, name)
      : cpu === 'arm' ? disArm(bytes, o, pc, name) : cpu === 'thumb' ? disThumb(bytes, o, pc, name) : cpu === 'mips' ? disMips(bytes, o, pc, name) : dis6502(cpu, bytes, o, pc, flags, name);
    const i: Insn = { address: pc, bytes: bytes.slice(o, o + r.len), text: r.text, valid: r.valid !== false };
    if (r.target !== undefined) i.target = r.target;
    if (r.flow) i.flow = r.flow;
    out.push(i); o += Math.max(1, r.len);
    if (opts.stopAtReturn && r.flow === 'ret') break;
  }
  return out;
}
const hx = (v: number, n: number) => v.toString(16).toUpperCase().padStart(n, '0');
/** A plain listing: address, bytes, instruction. */
export const listing = (code: Insn[], width = 4): string => code.map((i) => hx(i.address, width) + '  ' + Array.from(i.bytes, (b) => hx(b, 2)).join(' ').padEnd(12) + ' ' + i.text).join('\n');
