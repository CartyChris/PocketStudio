// MIPS I, little endian: the PlayStation's R3000A. Written from the instruction formats; checked against Capstone.
import { h8, s16, type Raw } from './types';

const R = 'zero at v0 v1 a0 a1 a2 a3 t0 t1 t2 t3 t4 t5 t6 t7 s0 s1 s2 s3 s4 s5 s6 s7 t8 t9 k0 k1 gp sp fp ra'.split(' ').map((n) => '$' + n);
const SPECIAL: Record<number, string> = { 0: 'sll', 2: 'srl', 3: 'sra', 4: 'sllv', 6: 'srlv', 7: 'srav', 8: 'jr', 9: 'jalr', 12: 'syscall', 13: 'break', 16: 'mfhi', 17: 'mthi', 18: 'mflo', 19: 'mtlo', 24: 'mult', 25: 'multu', 26: 'div', 27: 'divu', 32: 'add', 33: 'addu', 34: 'sub', 35: 'subu', 36: 'and', 37: 'or', 38: 'xor', 39: 'nor', 42: 'slt', 43: 'sltu' };
const IMM: Record<number, string> = { 8: 'addi', 9: 'addiu', 10: 'slti', 11: 'sltiu', 12: 'andi', 13: 'ori', 14: 'xori' };
const MEM: Record<number, string> = { 32: 'lb', 33: 'lh', 34: 'lwl', 35: 'lw', 36: 'lbu', 37: 'lhu', 38: 'lwr', 40: 'sb', 41: 'sh', 42: 'swl', 43: 'sw', 46: 'swr', 50: 'lwc2', 58: 'swc2' };
const num = (v: number) => (v < 0 ? '-' : '') + '0x' + Math.abs(v).toString(16);

export function disMips(b: Uint8Array, o: number, pc: number, name: (v: number, s: string) => string): Raw {
  if (o + 4 > b.length) return { len: b.length - o, text: '.byte', valid: false };
  const w = (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0, op = w >>> 26, rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31, sh = (w >>> 6) & 31, imm = s16(w);
  const bad: Raw = { len: 4, text: '.word 0x' + w.toString(16).padStart(8, '0'), valid: false }, at = (v: number) => name(v >>> 0, h8(v)), near = (pc + 4 + imm * 4) >>> 0;
  if (w === 0) return { len: 4, text: 'nop' };
  if (op === 0) {
    const f = w & 63, n = SPECIAL[f]; if (!n) return bad;
    if (f < 4) return { len: 4, text: `${n} ${R[rd]}, ${R[rt]}, ${sh}` };
    if (f < 8) return { len: 4, text: `${n} ${R[rd]}, ${R[rt]}, ${R[rs]}` };
    if (f === 8) return { len: 4, text: 'jr ' + R[rs], flow: rs === 31 ? 'ret' : 'jump' };
    if (f === 9) return { len: 4, text: 'jalr ' + (rd === 31 ? '' : R[rd] + ', ') + R[rs], flow: 'call' };
    if (f === 12 || f === 13) return { len: 4, text: n };
    if (f === 16 || f === 18) return { len: 4, text: n + ' ' + R[rd] };
    if (f === 17 || f === 19) return { len: 4, text: n + ' ' + R[rs] };
    if (f >= 24 && f < 28) return { len: 4, text: `${n} ${R[rs]}, ${R[rt]}` };
    if (rt === 0 && (f === 33 || f === 37)) return { len: 4, text: `move ${R[rd]}, ${R[rs]}` };
    return { len: 4, text: `${n} ${R[rd]}, ${R[rs]}, ${R[rt]}` };
  }
  if (op === 1) { const n = ({ 0: 'bltz', 1: 'bgez', 16: 'bltzal', 17: 'bgezal' } as Record<number, string>)[rt]; return n ? { len: 4, text: `${n} ${R[rs]}, ${at(near)}`, target: near, flow: rt > 1 ? 'call' : 'branch' } : bad; }
  if (op === 2 || op === 3) { const t = (((pc + 4) & 0xf0000000) | ((w & 0x3ffffff) << 2)) >>> 0; return { len: 4, text: (op === 2 ? 'j ' : 'jal ') + at(t), target: t, flow: op === 2 ? 'jump' : 'call' }; }
  if (op === 4 || op === 5) return rs === 0 && rt === 0 && op === 4 ? { len: 4, text: 'b ' + at(near), target: near, flow: 'jump' } : { len: 4, text: `${op === 4 ? 'beq' : 'bne'} ${R[rs]}, ${R[rt]}, ${at(near)}`, target: near, flow: 'branch' };
  if (op === 6 || op === 7) return rt ? bad : { len: 4, text: `${op === 6 ? 'blez' : 'bgtz'} ${R[rs]}, ${at(near)}`, target: near, flow: 'branch' };
  if (op === 15) return { len: 4, text: `lui ${R[rt]}, 0x${(w & 0xffff).toString(16)}` };
  if (IMM[op]) return rs === 0 && (op === 9 || op === 13) ? { len: 4, text: `li ${R[rt]}, ${num(op === 13 ? w & 0xffff : imm)}` } : { len: 4, text: `${IMM[op]} ${R[rt]}, ${R[rs]}, ${num(op > 11 ? w & 0xffff : imm)}` };
  if (MEM[op]) return { len: 4, text: `${MEM[op]} ${op >= 50 ? '$' + rt : R[rt]}, ${num(imm)}(${R[rs]})`, flow: 'data' };
  if (op === 16 || op === 18) {
    const z = op - 16;
    if (op === 16 && w === 0x42000010) return { len: 4, text: 'rfe' };
    if (rs < 16 && !(w & 0x7ff)) { const n = ({ 0: 'mfc', 2: 'cfc', 4: 'mtc', 6: 'ctc' } as Record<number, string>)[rs]; if (n) return { len: 4, text: `${n}${z} ${R[rt]}, $${rd}` }; }
    if (op === 18 && rs >= 16) return { len: 4, text: 'cop2 0x' + (w & 0x1ffffff).toString(16) };           // geometry engine command
  }
  return bad;
}
