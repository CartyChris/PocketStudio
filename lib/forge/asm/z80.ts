/* Z80 (Master System, Game Gear) and SM83 (Game Boy): the two share most of their encoding. */
import { splitArgs, type Cpu, type Ctx } from './core';

const R = ['B', 'C', 'D', 'E', 'H', 'L', '(HL)', 'A'];
const RP = ['BC', 'DE', 'HL', 'SP'];
const CC = ['NZ', 'Z', 'NC', 'C', 'PO', 'PE', 'P', 'M'];
const ALU = ['ADD', 'ADC', 'SUB', 'SBC', 'AND', 'XOR', 'OR', 'CP'];
const ROT = ['RLC', 'RRC', 'RL', 'RR', 'SLA', 'SRA', 'SLL', 'SRL'];

function make(gb: boolean): Cpu {
  const encode = (name: string, operand: string, ctx: Ctx): number[] | null => {
    const args = operand.trim() ? splitArgs(operand) : [];
    const up = args.map((a) => a.replace(/\s+/g, '').toUpperCase().replace(/^\[(.*)\]$/, '($1)'));
    const [a, b] = up;
    const bad = (): never => { throw new Error(name + ' ' + operand + ' is not a ' + (gb ? 'Game Boy' : 'Z80') + ' instruction'); };
    const inner = (s: string) => s.replace(/^\s*[([](.*)[)\]]\s*$/, '$1');
    const isMem = (s: string | undefined) => !!s && /^\(.*\)$/.test(s);
    const lo = (v: number) => [v & 255, (v >> 8) & 255];
    /** Index-register forms: returns [prefix, displacement] for IX, IY and (IX+d). */
    const idx = (s: string | undefined, raw: string | undefined): [number, number | null] | null => {
      if (!s || gb) return null;
      if (s === 'IX' || s === 'IY') return [s === 'IX' ? 0xdd : 0xfd, null];
      const m = /^\((IX|IY)([+-].*)?\)$/.exec(s);
      if (!m) return null;
      const d = raw!.replace(/^\s*[([]\s*i[xy]/i, '').replace(/[)\]]\s*$/, '').trim();
      const v = d ? ctx.ev('0' + d).value : 0;
      if (v < -128 || v > 127) throw new Error('index offset must be -128..127');
      return [m[1] === 'IX' ? 0xdd : 0xfd, v & 255];
    };
    const reg = (s: string | undefined) => (s === undefined ? -1 : R.indexOf(s));
    const simple: Record<string, number[]> = {
      NOP: [0x00], HALT: [0x76], DI: [0xf3], EI: [0xfb], SCF: [0x37], CCF: [0x3f], CPL: [0x2f], DAA: [0x27], RLCA: [0x07], RRCA: [0x0f], RLA: [0x17], RRA: [0x1f],
      ...(gb ? { RETI: [0xd9], STOP: [0x10, 0x00] } : { EXX: [0xd9], NEG: [0xed, 0x44], RETI: [0xed, 0x4d], RETN: [0xed, 0x45], RRD: [0xed, 0x67], RLD: [0xed, 0x6f],
        LDI: [0xed, 0xa0], CPI: [0xed, 0xa1], INI: [0xed, 0xa2], OUTI: [0xed, 0xa3], LDD: [0xed, 0xa8], CPD: [0xed, 0xa9], IND: [0xed, 0xaa], OUTD: [0xed, 0xab],
        LDIR: [0xed, 0xb0], CPIR: [0xed, 0xb1], INIR: [0xed, 0xb2], OTIR: [0xed, 0xb3], LDDR: [0xed, 0xb8], CPDR: [0xed, 0xb9], INDR: [0xed, 0xba], OTDR: [0xed, 0xbb] })
    };
    // LDI and LDD on the Game Boy are the auto-increment loads through HL.
    if (gb && (name === 'LDI' || name === 'LDD' || name === 'LD')) {
      const hl = name === 'LDI' ? '(HL+)' : name === 'LDD' ? '(HL-)' : null;
      const x = hl && a === '(HL)' ? hl : a === '(HLI)' ? '(HL+)' : a === '(HLD)' ? '(HL-)' : a, y = hl && b === '(HL)' ? hl : b === '(HLI)' ? '(HL+)' : b === '(HLD)' ? '(HL-)' : b;
      if (x === '(HL+)' && y === 'A') return [0x22];
      if (x === '(HL-)' && y === 'A') return [0x32];
      if (x === 'A' && y === '(HL+)') return [0x2a];
      if (x === 'A' && y === '(HL-)') return [0x3a];
      if (name !== 'LD') return bad();
    }
    if (name in simple) return args.length ? bad() : simple[name];

    if (name === 'LD') {
      if (args.length !== 2) return bad();
      const ra = reg(a), rb = reg(b), ix = idx(a, args[0]), iy = idx(b, args[1]);
      if (ra >= 0 && rb >= 0) return ra === 6 && rb === 6 ? bad() : [0x40 | (ra << 3) | rb];
      if (ix && ix[1] !== null) {                                                    // LD (IX+d), r | n
        if (rb >= 0 && rb !== 6) return [ix[0], 0x70 | rb, ix[1]];
        return [ix[0], 0x36, ix[1], ctx.byte(args[1])];
      }
      if (iy && iy[1] !== null) return ra >= 0 && ra !== 6 ? [iy[0], 0x46 | (ra << 3), iy[1]] : bad();
      if (ix) {                                                                      // IX / IY as a pair
        if (isMem(b)) return [ix[0], 0x2a, ...lo(ctx.word(inner(args[1])))];
        return [ix[0], 0x21, ...lo(ctx.word(args[1]))];
      }
      if (iy) {
        if (a === 'SP') return [iy[0], 0xf9];
        if (isMem(a)) return [iy[0], 0x22, ...lo(ctx.word(inner(args[0])))];
        return bad();
      }
      if (a === 'A' && b === '(BC)') return [0x0a];
      if (a === 'A' && b === '(DE)') return [0x1a];
      if (a === '(BC)' && b === 'A') return [0x02];
      if (a === '(DE)' && b === 'A') return [0x12];
      if (gb) {
        if ((a === '(C)' || a === '($FF00+C)') && b === 'A') return [0xe2];
        if (a === 'A' && (b === '(C)' || b === '($FF00+C)')) return [0xf2];
        if (a === 'HL' && /^SP[+-]/.test(b)) { const v = ctx.ev('0' + args[1].replace(/^\s*sp/i, '')).value; return [0xf8, v & 255]; }
        if (isMem(a) && b === 'SP') return [0x08, ...lo(ctx.word(inner(args[0])))];
        if (a === 'A' && isMem(b)) return [0xfa, ...lo(ctx.word(inner(args[1])))];
        if (isMem(a) && b === 'A') return [0xea, ...lo(ctx.word(inner(args[0])))];
      } else {
        if (a === 'I' && b === 'A') return [0xed, 0x47];
        if (a === 'R' && b === 'A') return [0xed, 0x4f];
        if (a === 'A' && b === 'I') return [0xed, 0x57];
        if (a === 'A' && b === 'R') return [0xed, 0x5f];
        if (a === 'A' && isMem(b)) return [0x3a, ...lo(ctx.word(inner(args[1])))];
        if (isMem(a) && b === 'A') return [0x32, ...lo(ctx.word(inner(args[0])))];
        if (a === 'HL' && isMem(b)) return [0x2a, ...lo(ctx.word(inner(args[1])))];
        if (isMem(a) && b === 'HL') return [0x22, ...lo(ctx.word(inner(args[0])))];
        if (RP.includes(a) && isMem(b)) return [0xed, 0x4b | (RP.indexOf(a) << 4), ...lo(ctx.word(inner(args[1])))];
        if (isMem(a) && RP.includes(b)) return [0xed, 0x43 | (RP.indexOf(b) << 4), ...lo(ctx.word(inner(args[0])))];
      }
      if (a === 'SP' && b === 'HL') return [0xf9];
      if (ra >= 0 && !isMem(b)) return [0x06 | (ra << 3), ctx.byte(args[1])];
      if (ra >= 0) return bad();
      if (RP.includes(a)) return [0x01 | (RP.indexOf(a) << 4), ...lo(ctx.word(args[1]))];
      return bad();
    }
    if (gb && name === 'LDH') {
      const high = (s: string) => { const v = ctx.ev(inner(s)).value; if (v > 255 && (v < 0xff00 || v > 0xffff)) throw new Error('LDH reaches only $FF00-$FFFF'); return v & 255; };
      if (a === '(C)' && b === 'A') return [0xe2];
      if (a === 'A' && b === '(C)') return [0xf2];
      if (isMem(a) && b === 'A') return [0xe0, high(args[0])];
      if (a === 'A' && isMem(b)) return [0xf0, high(args[1])];
      return bad();
    }
    const alu = ALU.indexOf(name);
    if (alu >= 0) {
      if (name === 'ADD' && a === 'HL' && RP.includes(b)) return [0x09 | (RP.indexOf(b) << 4)];
      if (gb && name === 'ADD' && a === 'SP') return [0xe8, ctx.byte(args[1])];
      const ix = idx(a, args[0]);
      if (name === 'ADD' && ix && ix[1] === null) { const p = [b === 'BC', b === 'DE', b === a, b === 'SP'].indexOf(true); return p < 0 ? bad() : [ix[0], 0x09 | (p << 4)]; }
      if (!gb && (name === 'ADC' || name === 'SBC') && a === 'HL' && RP.includes(b)) return [0xed, (name === 'ADC' ? 0x4a : 0x42) | (RP.indexOf(b) << 4)];
      const src = args.length === 2 && a === 'A' ? 1 : args.length === 1 ? 0 : -1;
      if (src < 0) return bad();
      const s = up[src], r = reg(s), i = idx(s, args[src]);
      if (r >= 0) return [0x80 | (alu << 3) | r];
      if (i && i[1] !== null) return [i[0], 0x86 | (alu << 3), i[1]];
      if (isMem(s) || i) return bad();
      return [0xc6 | (alu << 3), ctx.byte(args[src])];
    }
    if (name === 'INC' || name === 'DEC') {
      const dec = name === 'DEC' ? 1 : 0, r = reg(a), ix = idx(a, args[0]);
      if (args.length !== 1) return bad();
      if (r >= 0) return [0x04 | dec | (r << 3)];
      if (RP.includes(a)) return [(dec ? 0x0b : 0x03) | (RP.indexOf(a) << 4)];
      if (ix) return ix[1] === null ? [ix[0], dec ? 0x2b : 0x23] : [ix[0], 0x34 | dec, ix[1]];
      return bad();
    }
    const rot = ROT.indexOf(name), bit = ['BIT', 'RES', 'SET'].indexOf(name);
    if (rot >= 0 || bit >= 0 || (gb && name === 'SWAP')) {
      let base: number, target: number;
      if (bit >= 0) { const n = ctx.ev(args[0] || '').value; if (n < 0 || n > 7) throw new Error('bit number must be 0..7'); base = ((bit + 1) << 6) | (n << 3); target = 1; }
      else { if (gb && name === 'SLL') return bad(); base = (gb && name === 'SWAP' ? 6 : rot) << 3; target = 0; }
      if (args.length !== target + 1) return bad();
      const r = reg(up[target]), ix = idx(up[target], args[target]);
      if (r >= 0) return [0xcb, base | r];
      if (ix && ix[1] !== null) return [ix[0], 0xcb, ix[1], base | 6];
      return bad();
    }
    if (name === 'PUSH' || name === 'POP') {
      const p = ['BC', 'DE', 'HL', 'AF'].indexOf(a), ix = idx(a, args[0]);
      if (p >= 0) return [(name === 'PUSH' ? 0xc5 : 0xc1) | (p << 4)];
      if (ix && ix[1] === null) return [ix[0], name === 'PUSH' ? 0xe5 : 0xe1];
      return bad();
    }
    const cond = (s: string) => { const i = CC.indexOf(s); if (i < 0 || (gb && i > 3)) throw new Error('unknown condition "' + s + '"'); return i; };
    if (name === 'JP') {
      if (args.length === 1) {
        if (a === '(HL)' || a === 'HL') return [0xe9];
        const ix = idx(a.replace(/[()]/g, ''), args[0]);
        if (ix) return [ix[0], 0xe9];
        return [0xc3, ...lo(ctx.word(args[0]))];
      }
      return [0xc2 | (cond(a) << 3), ...lo(ctx.word(args[1]))];
    }
    if (name === 'JR') {
      if (args.length === 1) return [0x18, ctx.rel(args[0], ctx.pc + 2)];
      const c = cond(a); if (c > 3) return bad();
      return [0x20 | (c << 3), ctx.rel(args[1], ctx.pc + 2)];
    }
    if (name === 'CALL') return args.length === 1 ? [0xcd, ...lo(ctx.word(args[0]))] : [0xc4 | (cond(a) << 3), ...lo(ctx.word(args[1]))];
    if (name === 'RET') return args.length ? [0xc0 | (cond(a) << 3)] : [0xc9];
    if (name === 'RST') { const v = ctx.ev(args[0] || '').value; if (v % 8 || v < 0 || v > 0x38) throw new Error('RST takes $00, $08 … $38'); return [0xc7 | v]; }
    if (!gb) {
      if (name === 'DJNZ') return [0x10, ctx.rel(args[0] || '', ctx.pc + 2)];
      if (name === 'EX') {
        if (a === 'DE' && b === 'HL') return [0xeb];
        if (a === 'AF' && b === "AF'") return [0x08];
        if (a === '(SP)' && b === 'HL') return [0xe3];
        if (a === '(SP)' && idx(b, args[1])) return [idx(b, args[1])![0], 0xe3];
        return bad();
      }
      if (name === 'IM') { const v = ctx.ev(args[0] || '').value; return v === 0 ? [0xed, 0x46] : v === 1 ? [0xed, 0x56] : v === 2 ? [0xed, 0x5e] : bad(); }
      if (name === 'IN') {
        if (a === 'A' && isMem(b) && b !== '(C)') return [0xdb, ctx.byte(inner(args[1]))];
        if (b === '(C)' && reg(a) >= 0 && reg(a) !== 6) return [0xed, 0x40 | (reg(a) << 3)];
        return bad();
      }
      if (name === 'OUT') {
        if (b === 'A' && isMem(a) && a !== '(C)') return [0xd3, ctx.byte(inner(args[0]))];
        if (a === '(C)' && reg(b) >= 0 && reg(b) !== 6) return [0xed, 0x41 | (reg(b) << 3)];
        return bad();
      }
    }
    return null;
  };
  return {
    encode,
    maxColor: gb ? 3 : 15,
    /** Game Boy: two bit planes interleaved by row. Master System: four planes interleaved by row. */
    tile: (rows) => rows.flatMap((r) => Array.from({ length: gb ? 2 : 4 }, (_, plane) => r.reduce((b, v, x) => b | (((v >> plane) & 1) << (7 - x)), 0)))
  };
}
export const sm83 = make(true);
export const z80 = make(false);
