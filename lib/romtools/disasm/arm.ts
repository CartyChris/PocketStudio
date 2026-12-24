// ARM7TDMI (Game Boy Advance): the 32-bit ARM and 16-bit Thumb instruction sets, in unified syntax.
import type { Raw } from './types';

const R = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'sb', 'sl', 'fp', 'ip', 'sp', 'lr', 'pc'];
const CC = ['eq', 'ne', 'hs', 'lo', 'mi', 'pl', 'vs', 'vc', 'hi', 'ls', 'ge', 'lt', 'gt', 'le', '', 'nv'];
const DP = ['and', 'eor', 'sub', 'rsb', 'add', 'adc', 'sbc', 'rsc', 'tst', 'teq', 'cmp', 'cmn', 'orr', 'mov', 'bic', 'mvn'], SH = ['lsl', 'lsr', 'asr', 'ror'];
const num = (v: number) => (v < 0 ? '-' : '') + (Math.abs(v) > 9 ? '0x' + Math.abs(v).toString(16) : Math.abs(v));
const imm = (v: number) => '#' + num(v), to = (v: number) => '#0x' + (v >>> 0).toString(16);
const list = (mask: number) => { const out: string[] = []; for (let i = 0; i < 16; i++) if (mask & (1 << i)) out.push(R[i]); return '{' + out.join(', ') + '}'; };

export function disArm(b: Uint8Array, o: number, pc: number, name: (v: number, s: string) => string): Raw {
  if (o + 4 > b.length) return { len: 1, text: '.byte 0x' + b[o].toString(16), valid: false };
  const w = (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0, bad: Raw = { len: 4, text: '.word 0x' + w.toString(16).padStart(8, '0'), valid: false };
  const f = (hi: number, lo: number) => (w >>> lo) & (2 ** (hi - lo + 1) - 1), c = CC[f(31, 28)], rn = f(19, 16), rd = f(15, 12), rm = w & 15;
  if (c === 'nv') return bad;
  const ok = (text: string, extra: Partial<Raw> = {}): Raw => ({ len: 4, text, ...extra });
  const shifted = () => {                                           // the register form of operand 2
    const t = f(6, 5), byReg = w & 16, n = f(11, 7);
    if (byReg) return R[rm] + ', ' + SH[t] + ' ' + R[f(11, 8)];
    return n ? R[rm] + ', ' + SH[t] + ' #' + n : t === 0 ? R[rm] : t === 3 ? R[rm] + ', rrx' : R[rm] + ', ' + SH[t] + ' #32';
  };
  const mem = (off: string, zero: boolean) => (w & 0x01000000 ? '[' + R[rn] + (zero && !(w & 0x200000) ? '' : ', ' + off) + ']' + (w & 0x200000 ? '!' : '') : '[' + R[rn] + '], ' + off);
  if ((w & 0x0ffffff0) === 0x012fff10) return ok('bx' + c + ' ' + R[rm], { flow: rm === 14 ? 'ret' : 'jump' });
  if ((w & 0x0fc000f0) === 0x00000090) return ok((w & 0x200000 ? 'mla' : 'mul') + (w & 0x100000 ? 's' : '') + c + ' ' + R[rn] + ', ' + R[rm] + ', ' + R[f(11, 8)] + (w & 0x200000 ? ', ' + R[rd] : ''));
  if ((w & 0x0f8000f0) === 0x00800090) return ok(['umull', 'umlal', 'smull', 'smlal'][f(22, 21)] + (w & 0x100000 ? 's' : '') + c + ' ' + R[rd] + ', ' + R[rn] + ', ' + R[rm] + ', ' + R[f(11, 8)]);
  if ((w & 0x0fb00ff0) === 0x01000090) return ok('swp' + (w & 0x400000 ? 'b' : '') + c + ' ' + R[rd] + ', ' + R[rm] + ', [' + R[rn] + ']');
  if ((w & 0x0e000090) === 0x00000090) {                            // halfwords and signed bytes
    const s = f(6, 5), load = w & 0x100000; if (!s || (!load && s !== 1)) return bad;
    const n = (f(11, 8) << 4) | rm, sign = w & 0x800000 ? '' : '-', lit = rn === 15 && w & 0x400000 && w & 0x01000000 ? pc + 8 + (sign ? -n : n) : undefined;
    return ok((load ? 'ldr' : 'str') + ['', 'h', 'sb', 'sh'][s] + c + ' ' + R[rd] + ', ' + mem(w & 0x400000 ? '#' + sign + num(n) : sign + R[rm], !!(w & 0x400000) && !n && !sign), lit === undefined ? {} : { target: lit, flow: 'data' });
  }
  if ((w & 0x0fbf0fff) === 0x010f0000) return ok('mrs' + c + ' ' + R[rd] + ', ' + (w & 0x400000 ? 'spsr' : 'cpsr'));
  if ((w & 0x0fb0fff0) === 0x0120f000 || (w & 0x0fb0f000) === 0x0320f000) {
    const v = f(7, 0), r = f(11, 8) * 2, val = ((v >>> r) | (v << (32 - r))) >>> 0;
    return ok('msr' + c + ' ' + (w & 0x400000 ? 'spsr' : 'cpsr') + '_' + ['c', 'x', 's', 'f'].filter((_, i) => w & (0x10000 << i)).reverse().join('') + ', ' + (w & 0x02000000 ? '#' + num(r ? val : v) : R[rm]));
  }
  const cls = f(27, 25);
  if (cls < 2) {
    const op = f(24, 21), s = w & 0x100000, test = op > 7 && op < 12; if (test && !s) return bad;
    if (cls === 0 && (w & 0x90) === 0x90) return bad;
    const v = f(7, 0), r = f(11, 8) * 2, val = r ? ((v >>> r) | (v << (32 - r))) >>> 0 : v, src = cls ? '#' + num(val) : shifted(), m = DP[op];
    const jump = rd === 15 && !test ? { flow: (op === 13 && !cls && rm === 14 ? 'ret' : 'jump') as 'ret' | 'jump' } : {};
    if (test) return ok(m + c + ' ' + R[rn] + ', ' + src);
    if (op === 13 && !cls && src.includes(',')) { const [a, how] = src.split(', '), [k, by] = how.split(' '); return ok(k + (s ? 's' : '') + c + ' ' + R[rd] + ', ' + a + (by ? ', ' + (by[0] === '#' ? imm(Number(by.slice(1))) : by) : ''), jump); }
    if (op === 13 || op === 15) return ok(m + (s ? 's' : '') + c + ' ' + R[rd] + ', ' + src, jump);
    return ok(m + (s ? 's' : '') + c + ' ' + R[rd] + ', ' + R[rn] + ', ' + src, cls && rn === 15 ? { target: (pc + 8 + (op === 2 ? -val : val)) >>> 0, flow: 'data' } : jump);
  }
  if (cls === 2 || cls === 3) {
    if (cls === 3 && w & 16) return bad;
    const load = w & 0x100000, n = f(11, 0), sign = w & 0x800000 ? '' : '-', pre = w & 0x01000000, m = (load ? 'ldr' : 'str') + (w & 0x400000 ? 'b' : '') + (!pre && w & 0x200000 ? 't' : '') + c;
    if (cls === 2 && rn === 13 && n === 4 && !(w & 0x400000)) { if (load && !pre && !sign && !(w & 0x200000)) return ok('pop' + c + ' {' + R[rd] + '}', rd === 15 ? { flow: 'ret' } : {}); if (!load && pre && sign && w & 0x200000) return ok('push' + c + ' {' + R[rd] + '}'); }
    const lit = cls === 2 && rn === 15 && pre ? (pc + 8 + (sign ? -n : n)) >>> 0 : undefined;
    return ok(m + ' ' + R[rd] + ', ' + mem(cls === 2 ? '#' + sign + num(n) : sign + shifted(), cls === 2 && !n && !sign), lit !== undefined ? { target: lit, flow: 'data' } : load && rd === 15 ? { flow: 'jump' } : {});
  }
  if (cls === 4) {
    const load = w & 0x100000, wb = w & 0x200000, mode = f(24, 23), regs = list(f(15, 0)), hat = w & 0x400000 ? ' ^' : '', ret = load && w & 0x8000 ? { flow: 'ret' as const } : {};
    if (!f(15, 0)) return bad;
    if (rn === 13 && wb && !hat) { if (load && mode === 1) return ok('pop' + c + ' ' + regs, ret); if (!load && mode === 2) return ok('push' + c + ' ' + regs); }
    return ok((load ? 'ldm' : 'stm') + ['da', '', 'db', 'ib'][mode] + c + ' ' + R[rn] + (wb ? '!' : '') + ', ' + regs + hat, ret);
  }
  if (cls === 5) { const t = (pc + 8 + ((w << 8) >> 6)) >>> 0; return ok('b' + (w & 0x01000000 ? 'l' : '') + c + ' ' + name(t, to(t)), { target: t, flow: w & 0x01000000 ? 'call' : c ? 'branch' : 'jump' }); }
  if (f(27, 24) === 15) return ok('svc' + c + ' ' + '#' + num(f(23, 0)));
  return bad;                                                      // coprocessor: the GBA has none
}

const T_ALU = ['ands', 'eors', 'lsls', 'lsrs', 'asrs', 'adcs', 'sbcs', 'rors', 'tst', 'rsbs', 'cmp', 'cmn', 'orrs', 'muls', 'bics', 'mvns'];
export function disThumb(b: Uint8Array, o: number, pc: number, name: (v: number, s: string) => string): Raw {
  if (o + 2 > b.length) return { len: 1, text: '.byte 0x' + b[o].toString(16), valid: false };
  const w = b[o] | (b[o + 1] << 8), bad: Raw = { len: 2, text: '.short 0x' + w.toString(16).padStart(4, '0'), valid: false };
  const ok = (text: string, extra: Partial<Raw> = {}): Raw => ({ len: 2, text, ...extra });
  const d = R[w & 7], s = R[(w >> 3) & 7], n = R[(w >> 6) & 7], hi = R[(w >> 8) & 7], i5 = (w >> 6) & 31, i8 = w & 255, top = w >> 11;
  const at = (base: string, off: number) => '[' + base + (off ? ', ' + imm(off) : '') + ']';
  if (top < 3) return top === 0 && !i5 ? ok('movs ' + d + ', ' + s) : ok(['lsls', 'lsrs', 'asrs'][top] + ' ' + d + ', ' + s + ', ' + imm(i5 || 32));
  if (top === 3) { const by = w & 0x400 ? imm((w >> 6) & 7) : n; return ok((w & 0x200 ? 'subs ' : 'adds ') + d + ', ' + s + ', ' + by); }
  if (top < 8) return ok(['movs', 'cmp', 'adds', 'subs'][top - 4] + ' ' + hi + ', ' + imm(i8));
  if (w >> 10 === 16) { const k = (w >> 6) & 15; return ok(T_ALU[k] + ' ' + d + ', ' + s + (k === 9 ? ', #0' : k === 13 ? ', ' + d : '')); }
  if (w >> 10 === 17) {
    const k = (w >> 8) & 3, x = R[(w & 7) | ((w >> 4) & 8)], y = R[(w >> 3) & 15];
    if (k === 3) return w & 0x87 ? bad : ok('bx ' + y, { flow: y === 'lr' ? 'ret' : 'jump' });
    return ok(['add', 'cmp', 'mov'][k] + ' ' + x + ', ' + y, k === 2 && x === 'pc' ? { flow: y === 'lr' ? 'ret' : 'jump' } : {});
  }
  if (top === 9) return ok('ldr ' + hi + ', [pc, ' + imm(i8 * 4) + ']', { target: ((pc + 4) & ~3) + i8 * 4, flow: 'data' });
  if (w >> 12 === 5) return ok(['str', 'strh', 'strb', 'ldrsb', 'ldr', 'ldrh', 'ldrb', 'ldrsh'][(w >> 9) & 7] + ' ' + d + ', [' + s + ', ' + n + ']');
  if (w >> 13 === 3) { const byte = w & 0x1000; return ok((w & 0x800 ? 'ldr' : 'str') + (byte ? 'b ' : ' ') + d + ', ' + at(s, byte ? i5 : i5 * 4)); }
  if (w >> 12 === 8) return ok((w & 0x800 ? 'ldrh ' : 'strh ') + d + ', ' + at(s, i5 * 2));
  if (w >> 12 === 9) return ok((w & 0x800 ? 'ldr ' : 'str ') + hi + ', ' + at('sp', i8 * 4));
  if (w >> 12 === 10) return w & 0x800 ? ok('add ' + hi + ', sp, ' + imm(i8 * 4)) : ok('adr ' + hi + ', ' + imm(i8 * 4), { target: ((pc + 4) & ~3) + i8 * 4, flow: 'data' });
  if (w >> 8 === 0xb0) return ok((w & 0x80 ? 'sub' : 'add') + ' sp, ' + imm((w & 0x7f) * 4));
  if ((w & 0xf600) === 0xb400) { const pop = w & 0x800, m = i8 | (w & 0x100 ? (pop ? 0x8000 : 0x4000) : 0); return m ? ok((pop ? 'pop ' : 'push ') + list(m), pop && w & 0x100 ? { flow: 'ret' } : {}) : bad; }
  if (w >> 12 === 12) return i8 ? ok((w & 0x800 ? 'ldm ' : 'stm ') + hi + (w & 0x800 && i8 & (1 << ((w >> 8) & 7)) ? '' : '!') + ', ' + list(i8)) : bad;
  if (w >> 12 === 13) {
    const c = (w >> 8) & 15; if (c === 15) return ok('svc ' + imm(i8)); if (c === 14) return bad;
    const t = (pc + 4 + ((w << 24) >> 23)) >>> 0; return ok('b' + CC[c] + ' ' + name(t, to(t)), { target: t, flow: 'branch' });
  }
  if (top === 28) { const t = (pc + 4 + ((w << 21) >> 20)) >>> 0; return ok('b ' + name(t, to(t)), { target: t, flow: 'jump' }); }
  if (top === 30 && o + 4 <= b.length) {
    const w2 = b[o + 2] | (b[o + 3] << 8);
    if (w2 >> 11 === 31) { const t = (pc + 4 + ((w << 21) >> 9) + ((w2 & 0x7ff) << 1)) >>> 0; return { len: 4, text: 'bl ' + name(t, to(t)), target: t, flow: 'call' }; }
  }
  return bad;
}
