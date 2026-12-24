// Z80 (Master System, Game Gear) and SM83 (Game Boy), decoded from the opcode's bit fields (x y z p q).
import { h2, h4, s8, type Raw } from './types';

const R = ['B', 'C', 'D', 'E', 'H', 'L', '(HL)', 'A'], RP = ['BC', 'DE', 'HL', 'SP'], RP2 = ['BC', 'DE', 'HL', 'AF'];
const CC = ['NZ', 'Z', 'NC', 'C', 'PO', 'PE', 'P', 'M'], ALU = ['ADD A,', 'ADC A,', 'SUB ', 'SBC A,', 'AND ', 'XOR ', 'OR ', 'CP '];
const ROT = ['RLC', 'RRC', 'RL', 'RR', 'SLA', 'SRA', 'SLL', 'SRL'], ACC = ['RLCA', 'RRCA', 'RLA', 'RRA', 'DAA', 'CPL', 'SCF', 'CCF'];
const BLOCK = ['LDI', 'CPI', 'INI', 'OUTI', 'LDD', 'CPD', 'IND', 'OUTD', 'LDIR', 'CPIR', 'INIR', 'OTIR', 'LDDR', 'CPDR', 'INDR', 'OTDR'];

export function disZ80(gb: boolean, b: Uint8Array, o: number, pc: number, name: (v: number, s: string) => string): Raw {
  const bad: Raw = { len: 1, text: '.db ' + h2(b[o]), valid: false };
  let p = o, ix = '';                                              // ix: IX or IY while a prefix is active
  const at = (i: number) => b[i] ?? 0;
  const done = (text: string, extra: Partial<Raw> = {}): Raw => (p > b.length ? bad : { len: p - o, text, ...extra });
  let op = at(p++);
  if (!gb && (op === 0xdd || op === 0xfd)) { ix = op === 0xdd ? 'IX' : 'IY'; op = at(p++); if (op === 0xdd || op === 0xfd || op === 0xed) return bad; }
  const disp = () => { const d = s8(at(p++)); return '(' + ix + (d < 0 ? '-' : '+') + h2(Math.abs(d)) + ')'; };
  const n8 = () => h2(at(p++)), w = () => { const v = at(p) | (at(p + 1) << 8); p += 2; return v; };
  const rel = () => { const d = s8(at(p++)); return (pc + (p - o) + d) & 0xffff; };
  const x = op >> 6, y = (op >> 3) & 7, z = op & 7, pp = y >> 1, q = y & 1;

  if (op === 0xcb) {
    let mem = '';
    if (ix) mem = disp();
    const c = at(p++), cy = (c >> 3) & 7, cz = c & 7;
    if (ix && cz !== 6) return bad;                                // undocumented copies to a register
    const r = mem || R[cz];
    if (c >> 6) return done(['', 'BIT', 'RES', 'SET'][c >> 6] + ' ' + cy + ',' + r);
    if (cy === 6 && !gb) return bad;                               // SLL is undocumented
    return done((gb && cy === 6 ? 'SWAP' : ROT[cy]) + ' ' + r);
  }
  if (op === 0xed && !gb) {
    const e = at(p++), ey = (e >> 3) & 7, ez = e & 7, ep = ey >> 1, eq = ey & 1;
    if (e >= 0xa0 && e < 0xc0 && ez < 4) return done(BLOCK[((e >> 4) & 1) * 8 + ((e >> 3) & 1) * 4 + ez]);
    if (e >> 6 !== 1) return bad;
    if (ez === 0) return ey === 6 ? bad : done('IN ' + R[ey] + ',(C)');
    if (ez === 1) return ey === 6 ? bad : done('OUT (C),' + R[ey]);
    if (ez === 2) return done((eq ? 'ADC' : 'SBC') + ' HL,' + RP[ep]);
    if (ez === 3) { const v = w(); return done(eq ? 'LD ' + RP[ep] + ',(' + name(v, h4(v)) + ')' : 'LD (' + name(v, h4(v)) + '),' + RP[ep], { target: v, flow: 'data' }); }
    if (e === 0x44) return done('NEG');
    if (e === 0x45) return done('RETN', { flow: 'ret' });
    if (e === 0x4d) return done('RETI', { flow: 'ret' });
    if (e === 0x46 || e === 0x56 || e === 0x5e) return done('IM ' + (e === 0x46 ? 0 : e === 0x56 ? 1 : 2));
    if (ez === 7 && ey < 6) return done(['LD I,A', 'LD R,A', 'LD A,I', 'LD A,R', 'RRD', 'RLD'][ey]);
    return bad;
  }
  const HL = ix || 'HL';
  // With a prefix only the forms that name HL or (HL) mean anything official.
  if (ix && !(z === 6 && x === 0 && y === 6) && ![0x09, 0x19, 0x21, 0x22, 0x23, 0x29, 0x2a, 0x2b, 0x34, 0x35, 0x39, 0xe1, 0xe3, 0xe5, 0xe9, 0xf9].includes(op) && !((x === 1 || x === 2) && z === 6 && op !== 0x76) && !(x === 1 && y === 6 && z !== 6)) return bad;
  const r = (i: number) => (i === 6 && ix ? disp() : R[i]);
  if (x === 1) return op === 0x76 ? done('HALT') : ix ? (y === 6 ? (() => { const m = disp(); return done('LD ' + m + ',' + R[z]); })() : done('LD ' + R[y] + ',' + r(z))) : done('LD ' + R[y] + ',' + R[z]);
  if (x === 2) return done(ALU[y] + r(z));
  if (x === 0) {
    if (z === 0) {
      if (y === 0) return done('NOP');
      if (gb && y === 1) { const v = w(); return done('LD (' + name(v, h4(v)) + '),SP', { target: v, flow: 'data' }); }
      if (gb && y === 2) { if (at(p) !== 0) return bad; p++; return done('STOP'); }
      if (y === 1) return done("EX AF,AF'");
      const t = rel();
      if (y === 2) return done('DJNZ ' + name(t, h4(t)), { target: t, flow: 'branch' });
      return y === 3 ? done('JR ' + name(t, h4(t)), { target: t, flow: 'jump' }) : done('JR ' + CC[y - 4] + ',' + name(t, h4(t)), { target: t, flow: 'branch' });
    }
    if (z === 1) return q ? done('ADD ' + HL + ',' + (pp === 2 ? HL : RP[pp])) : done('LD ' + (pp === 2 ? HL : RP[pp]) + ',' + h4(w()));
    if (z === 2) {
      if (pp < 2) return done(q ? 'LD A,(' + RP[pp] + ')' : 'LD (' + RP[pp] + '),A');
      if (gb) return done(q ? 'LD A,(HL' + (pp === 2 ? '+' : '-') + ')' : 'LD (HL' + (pp === 2 ? '+' : '-') + '),A');
      const v = w(), m = '(' + name(v, h4(v)) + ')', reg = pp === 2 ? HL : 'A';
      return done(q ? 'LD ' + reg + ',' + m : 'LD ' + m + ',' + reg, { target: v, flow: 'data' });
    }
    if (z === 3) return done((q ? 'DEC ' : 'INC ') + (pp === 2 ? HL : RP[pp]));
    if (z === 4 || z === 5) return done((z === 4 ? 'INC ' : 'DEC ') + r(y));
    if (z === 6) { const m = r(y); return done('LD ' + m + ',' + n8()); }
    return done(ACC[y]);
  }
  if (z === 0) {
    if (gb && y > 3) {
      if (y === 4 || y === 6) { const v = 0xff00 | at(p++), m = '(' + name(v, h4(v)) + ')'; return done(y === 4 ? 'LDH ' + m + ',A' : 'LDH A,' + m, { target: v, flow: 'data' }); }
      const d = s8(at(p++));
      return done(y === 5 ? 'ADD SP,' + (d < 0 ? '-' : '') + h2(Math.abs(d)) : 'LD HL,SP' + (d < 0 ? '-' : '+') + h2(Math.abs(d)));
    }
    return done('RET ' + CC[y], { flow: 'branch' });
  }
  if (z === 1) {
    if (!q) return done('POP ' + (pp === 2 ? HL : RP2[pp]));
    if (pp === 0) return done('RET', { flow: 'ret' });
    if (pp === 1) return gb ? done('RETI', { flow: 'ret' }) : done('EXX');
    return pp === 2 ? done('JP (' + HL + ')', { flow: 'jump' }) : done('LD SP,' + HL);
  }
  if (z === 2) {
    if (gb && y > 3) {
      if (y === 4) return done('LD (C),A');
      if (y === 6) return done('LD A,(C)');
      const v = w(), m = '(' + name(v, h4(v)) + ')';
      return done(y === 5 ? 'LD ' + m + ',A' : 'LD A,' + m, { target: v, flow: 'data' });
    }
    const v = w(); return done('JP ' + CC[y] + ',' + name(v, h4(v)), { target: v, flow: 'branch' });
  }
  if (z === 3) {
    if (y === 0) { const v = w(); return done('JP ' + name(v, h4(v)), { target: v, flow: 'jump' }); }
    if (y === 6) return done('DI'); if (y === 7) return done('EI');
    if (gb) return bad;
    if (y === 2) return done('OUT (' + n8() + '),A');
    if (y === 3) return done('IN A,(' + n8() + ')');
    return y === 4 ? done('EX (SP),' + HL) : done('EX DE,HL');
  }
  if (z === 4) { if (gb && y > 3) return bad; const v = w(); return done('CALL ' + CC[y] + ',' + name(v, h4(v)), { target: v, flow: 'call' }); }
  if (z === 5) {
    if (!q) return done('PUSH ' + (pp === 2 ? HL : RP2[pp]));
    if (pp) return bad;
    const v = w(); return done('CALL ' + name(v, h4(v)), { target: v, flow: 'call' });
  }
  if (z === 6) return done(ALU[y] + n8());
  return done('RST ' + h2(y * 8), { target: y * 8, flow: 'call' });
}
