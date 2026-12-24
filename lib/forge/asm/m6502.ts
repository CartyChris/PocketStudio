/* 6502 (NES, Atari 2600): all official instructions. */
import { splitArgs, type Cpu, type Ctx } from './core';

type Mode = 'imp' | 'acc' | 'imm' | 'zp' | 'zpx' | 'zpy' | 'abs' | 'absx' | 'absy' | 'ind' | 'indx' | 'indy' | 'rel';
const T: Record<string, Partial<Record<Mode, number>>> = {};
const def = (name: string, modes: Partial<Record<Mode, number>>) => { T[name] = modes; };
// The regular groups: ORA AND EOR ADC STA LDA CMP SBC share one layout.
['ORA', 'AND', 'EOR', 'ADC', 'STA', 'LDA', 'CMP', 'SBC'].forEach((n, i) => {
  const b = i * 0x20;
  def(n, { indx: b + 0x01, zp: b + 0x05, imm: b + 0x09, abs: b + 0x0d, indy: b + 0x11, zpx: b + 0x15, absy: b + 0x19, absx: b + 0x1d });
});
delete T.STA.imm;
['ASL', 'ROL', 'LSR', 'ROR'].forEach((n, i) => { const b = i * 0x20; def(n, { zp: b + 0x06, acc: b + 0x0a, abs: b + 0x0e, zpx: b + 0x16, absx: b + 0x1e }); });
def('DEC', { zp: 0xc6, abs: 0xce, zpx: 0xd6, absx: 0xde }); def('INC', { zp: 0xe6, abs: 0xee, zpx: 0xf6, absx: 0xfe });
def('STX', { zp: 0x86, abs: 0x8e, zpy: 0x96 }); def('STY', { zp: 0x84, abs: 0x8c, zpx: 0x94 });
def('LDX', { imm: 0xa2, zp: 0xa6, abs: 0xae, zpy: 0xb6, absy: 0xbe }); def('LDY', { imm: 0xa0, zp: 0xa4, abs: 0xac, zpx: 0xb4, absx: 0xbc });
def('CPX', { imm: 0xe0, zp: 0xe4, abs: 0xec }); def('CPY', { imm: 0xc0, zp: 0xc4, abs: 0xcc }); def('BIT', { zp: 0x24, abs: 0x2c });
def('JMP', { abs: 0x4c, ind: 0x6c }); def('JSR', { abs: 0x20 });
['BPL', 'BMI', 'BVC', 'BVS', 'BCC', 'BCS', 'BNE', 'BEQ'].forEach((n, i) => def(n, { rel: 0x10 + i * 0x20 }));
Object.entries({ BRK: 0x00, RTI: 0x40, RTS: 0x60, PHP: 0x08, PLP: 0x28, PHA: 0x48, PLA: 0x68, DEY: 0x88, TAY: 0xa8, INY: 0xc8, INX: 0xe8, CLC: 0x18, SEC: 0x38, CLI: 0x58, SEI: 0x78,
  TYA: 0x98, CLV: 0xb8, CLD: 0xd8, SED: 0xf8, TXA: 0x8a, TXS: 0x9a, TAX: 0xaa, TSX: 0xba, DEX: 0xca, NOP: 0xea }).forEach(([n, op]) => def(n, { imp: op }));

export const m6502: Cpu = {
  maxColor: 3,
  /** NES pattern format: eight low-plane bytes, then eight high-plane bytes. */
  tile: (rows) => [0, 1].flatMap((plane) => rows.map((r) => r.reduce((b, v, x) => b | (((v >> plane) & 1) << (7 - x)), 0))),
  encode(name, operand, ctx: Ctx) {
    const modes = T[name];
    if (!modes) return null;
    const need = (m: Mode): number => { const op = modes[m]; if (op === undefined) throw new Error(name + ' cannot be used like that'); return op; };
    const text = operand.trim();
    if (modes.rel !== undefined) { if (!text) throw new Error(name + ' needs a target'); return [modes.rel, ctx.rel(text, ctx.pc + 2)]; }
    if (!text || /^a$/i.test(text)) { if (modes.acc !== undefined) return [modes.acc]; return [need('imp')]; }
    if (text[0] === '#') return [need('imm'), ctx.byte(text.slice(1))];
    let m: RegExpExecArray | null;
    if ((m = /^\((.+),\s*x\s*\)$/i.exec(text))) return [need('indx'), ctx.byte(m[1])];
    if ((m = /^\((.+)\)\s*,\s*y$/i.exec(text))) return [need('indy'), ctx.byte(m[1])];
    if (modes.ind !== undefined && (m = /^\((.+)\)$/.exec(text))) { const v = ctx.word(m[1]); return [modes.ind, v & 255, v >> 8]; }
    const parts = splitArgs(text), index = parts[1]?.toLowerCase();
    if (parts.length > 2 || (index && index !== 'x' && index !== 'y')) throw new Error('cannot read operand "' + operand + '"');
    const e = ctx.ev(parts[0]);
    const zp: Mode = index === 'x' ? 'zpx' : index === 'y' ? 'zpy' : 'zp', abs: Mode = index === 'x' ? 'absx' : index === 'y' ? 'absy' : 'abs';
    // Zero page only when the value is already known to be small, so both passes agree on the length.
    if (modes[zp] !== undefined && ((e.early && e.value >= 0 && e.value < 256) || modes[abs] === undefined)) return [modes[zp]!, ctx.byte(parts[0])];
    const v = ctx.word(parts[0]);
    return [need(abs), v & 255, v >> 8];
  }
};
