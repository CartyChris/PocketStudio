// Motorola 68000 (Genesis / Mega Drive).
import { h2, h4, h8, s8, s16, type Raw } from './types';

const D = (n: number) => 'd' + n, A = (n: number) => 'a' + n, SZ = ['b', 'w', 'l'];
const CC = ['ra', 'sr', 'hi', 'ls', 'cc', 'cs', 'ne', 'eq', 'vc', 'vs', 'pl', 'mi', 'ge', 'lt', 'gt', 'le'];
const hx = (v: number) => (v < 0 ? '-$' : '$') + Math.abs(v).toString(16);
class Odd extends Error {}

export function dis68k(b: Uint8Array, o: number, pc: number, name: (v: number, s: string) => string): Raw {
  const bad: Raw = { len: Math.min(2, b.length - o), text: 'dc.w ' + h4((b[o] << 8) | (b[o + 1] ?? 0)), valid: false };
  let p = o, target: number | undefined;
  const w16 = () => { if (p + 2 > b.length) throw new Odd(); const v = (b[p] << 8) | b[p + 1]; p += 2; return v; };
  const w32 = () => ((w16() << 16) | w16()) >>> 0;
  const index = () => { const x = w16(); if (x & 0x700) throw new Odd(); return { d: s8(x & 255), r: (x & 0x8000 ? A : D)((x >> 12) & 7) + (x & 0x800 ? '.l' : '.w') }; };
  const immed = (size: number) => (size === 0 ? '#$' + (w16() & 255).toString(16) : size === 1 ? '#$' + w16().toString(16) : '#$' + w32().toString(16));
  /** allow: letters of the modes this instruction takes: d a i(ndirect) + - x(displacement, index) w(absolute) p(c) #  */
  const ea = (m: number, r: number, size: number, allow: string): string => {
    const need = (k: string) => { if (!allow.includes(k)) throw new Odd(); };
    switch (m) {
      case 0: need('d'); return D(r);
      case 1: need('a'); if (size === 0) throw new Odd(); return A(r);
      case 2: need('i'); return '(' + A(r) + ')';
      case 3: need('+'); return '(' + A(r) + ')+';
      case 4: need('-'); return '-(' + A(r) + ')';
      case 5: need('x'); return hx(s16(w16())) + '(' + A(r) + ')';
      case 6: { need('x'); const x = index(); return hx(x.d) + '(' + A(r) + ', ' + x.r + ')'; }
      default:
        if (r === 0) { need('w'); const v = s16(w16()) >>> 0; target = v & 0xffffff; return name(target, '$' + v.toString(16)) + '.w'; }
        if (r === 1) { need('w'); const v = w32(); target = v & 0xffffff; return name(target, '$' + v.toString(16)) + '.l'; }
        if (r === 2) { need('p'); const at = pc + (p - o); target = (at + s16(w16())) & 0xffffff; return name(target, '$' + target.toString(16)) + '(pc)'; }
        if (r === 3) { need('p'); const at = pc + (p - o), x = index(); target = (at + x.d) & 0xffffff; return name(target, '$' + target.toString(16)) + '(pc, ' + x.r + ')'; }
        if (r === 4) { need('#'); return immed(size); }
        throw new Odd();
    }
  };
  const ANY = 'dai+-xwp#', DATA = 'di+-xwp#', ALTER = 'di+-xw', MEM = 'i+-xw', CTRL = 'ixwp';
  const done = (text: string, flow?: Raw['flow'], t = target): Raw => ({ len: p - o, text, target: t, flow: flow ?? (t !== undefined ? 'data' : undefined) });
  const regs = (mask: number, rev: boolean) => {
    const on = (i: number) => mask & (1 << (rev ? 15 - i : i)), parts: string[] = [];
    for (const [base, f] of [[0, D], [8, A]] as const) for (let i = 0; i < 8; i++) if (on(base + i)) { let j = i; while (j < 7 && on(base + j + 1)) j++; parts.push(j > i ? f(i) + '-' + f(j) : f(i)); i = j; }
    return parts.join('/');
  };
  try {
    const w = w16(), m = (w >> 3) & 7, r = w & 7, x = (w >> 9) & 7, size = (w >> 6) & 3, line = w >> 12;
    if (line === 0) {
      if (w & 0x100 || (w & 0xf00) === 0x800) {
        if (m === 1 && w & 0x100) { const d = hx(s16(w16())) + '(' + A(r) + ')', k = size & 1 ? 'l' : 'w'; return done('movep.' + k + ' ' + (size & 2 ? D(x) + ', ' + d : d + ', ' + D(x))); }
        const n = w & 0x100 ? D(x) : immed(0); return done(['btst', 'bchg', 'bclr', 'bset'][size] + (m === 0 ? '.l ' : '.b ') + n + ', ' + ea(m, r, 0, size === 0 ? (w & 0x100 ? DATA : 'di+-xwp') : ALTER));
      }
      const k = ['ori', 'andi', 'subi', 'addi', '', 'eori', 'cmpi', ''][x];
      if (!k || size === 3) return bad;
      if ((w & 0x3f) === 0x3c && [0, 1, 5].includes(x) && size < 2) return done(k + (size ? '.w ' : '.b ') + immed(size) + ', ' + (size ? 'sr' : 'ccr'));
      const v = immed(size); return done(k + '.' + SZ[size] + ' ' + v + ', ' + ea(m, r, size, ALTER));
    }
    if (line < 4) {
      const s = line === 1 ? 0 : line === 3 ? 1 : 2, src = ea(m, r, s, ANY), dm = (w >> 6) & 7;
      if (dm === 1) { if (!s) return bad; return done('movea.' + SZ[s] + ' ' + src + ', ' + A(x)); }
      return done('move.' + SZ[s] + ' ' + src + ', ' + ea(dm, x, s, ALTER));
    }
    if (line === 4) {
      if (w === 0x4e70) return done('reset'); if (w === 0x4e71) return done('nop'); if (w === 0x4e72) return done('stop ' + immed(1));
      if (w === 0x4e73) return done('rte', 'ret'); if (w === 0x4e75) return done('rts', 'ret'); if (w === 0x4e76) return done('trapv'); if (w === 0x4e77) return done('rtr', 'ret'); if (w === 0x4afc) return done('illegal');
      if (w >> 4 === 0x4e4) return done('trap #$' + (w & 15).toString(16));
      if ((w & 0xfff8) === 0x4e50) return done('link.w ' + A(r) + ', #' + hx(s16(w16()))); if ((w & 0xfff8) === 0x4e58) return done('unlk ' + A(r));
      if ((w & 0xfff0) === 0x4e60) return done('move.l ' + (w & 8 ? 'usp, ' + A(r) : A(r) + ', usp'));
      if ((w & 0xffc0) === 0x4e80) { const e = ea(m, r, 2, CTRL); return done('jsr ' + e, 'call'); }
      if ((w & 0xffc0) === 0x4ec0) { const e = ea(m, r, 2, CTRL); return done('jmp ' + e, 'jump'); }
      if ((w & 0x1c0) === 0x1c0) { const e = ea(m, r, 2, CTRL); return done('lea.l ' + e + ', ' + A(x)); }
      if ((w & 0x1c0) === 0x180) return done('chk.w ' + ea(m, r, 1, DATA) + ', ' + D(x));
      if ((w & 0xfff8) === 0x4840) return done('swap ' + D(r)); if ((w & 0xffc0) === 0x4840) return done('pea.l ' + ea(m, r, 2, CTRL));
      if ((w & 0xffb8) === 0x4880) return done('ext.' + (w & 0x40 ? 'l ' : 'w ') + D(r));
      if ((w & 0xfb80) === 0x4880) { const s = w & 0x40 ? 2 : 1, mask = w16(); if (!mask) return bad; return done('movem.' + SZ[s] + ' ' + (w & 0x400 ? ea(m, r, s, 'i+xwp') + ', ' + regs(mask, false) : regs(mask, m === 4) + ', ' + ea(m, r, s, 'i-xw'))); }
      if ((w & 0xffc0) === 0x40c0) return done('move.w sr, ' + ea(m, r, 1, ALTER)); if ((w & 0xffc0) === 0x44c0) return done('move.w ' + ea(m, r, 1, DATA) + ', ccr'); if ((w & 0xffc0) === 0x46c0) return done('move.w ' + ea(m, r, 1, DATA) + ', sr');
      if ((w & 0xffc0) === 0x4800) return done('nbcd.b ' + ea(m, r, 0, ALTER)); if ((w & 0xffc0) === 0x4ac0) return done('tas.b ' + ea(m, r, 0, ALTER));
      const k = ({ 0: 'negx', 2: 'clr', 4: 'neg', 6: 'not', 10: 'tst' } as Record<number, string>)[(w >> 8) & 15];
      return !k || size === 3 ? bad : done(k + '.' + SZ[size] + ' ' + ea(m, r, size, ALTER));
    }
    if (line === 5) {
      if (size === 3) { if (m === 1) { const at = pc + 2, t = (at + s16(w16())) & 0xffffff; return done('db' + ((w >> 8) & 15 ? (((w >> 8) & 15) === 1 ? 'f' : CC[(w >> 8) & 15]) : 't') + ' ' + D(r) + ', ' + name(t, '$' + t.toString(16)), 'branch', t); } const k = (w >> 8) & 15; return done('s' + (k === 0 ? 't' : k === 1 ? 'f' : CC[k]) + '.b ' + ea(m, r, 0, ALTER)); }
      return done((w & 0x100 ? 'subq.' : 'addq.') + SZ[size] + ' #$' + (x || 8) + ', ' + ea(m, r, size, 'dai+-xw'));
    }
    if (line === 6) {
      const at = pc + 2, k = CC[(w >> 8) & 15], short = w & 255; if (short === 255) return bad;
      const t = (at + (short ? s8(short) : s16(w16()))) & 0xffffff;
      return done('b' + k + (short ? '.b ' : '.w ') + name(t, '$' + t.toString(16)), k === 'ra' ? 'jump' : k === 'sr' ? 'call' : 'branch', t);
    }
    if (line === 7) return w & 0x100 ? bad : done('moveq #' + hx(s8(w & 255)) + ', ' + D(x));
    if (line === 14) {
      const K = ['as', 'ls', 'rox', 'ro'];
      if (size === 3) return x > 3 ? bad : done(K[x] + (w & 0x100 ? 'l.w ' : 'r.w ') + ea(m, r, 1, MEM));
      return done(K[(w >> 3) & 3] + (w & 0x100 ? 'l.' : 'r.') + SZ[size] + ' ' + (w & 0x20 ? D(x) : '#$' + (x || 8)) + ', ' + D(r));
    }
    if (line === 10 || line === 15) return bad;
    if (size === 3) {
      if (line === 8 || line === 12) return done((line === 8 ? 'div' : 'mul') + (w & 0x100 ? 's' : 'u') + '.w ' + ea(m, r, 1, DATA) + ', ' + D(x));
      const s = w & 0x100 ? 2 : 1; return done((line === 9 ? 'suba.' : line === 11 ? 'cmpa.' : 'adda.') + SZ[s] + ' ' + ea(m, r, s, ANY) + ', ' + A(x));
    }
    const k = { 8: 'or', 9: 'sub', 11: 'cmp', 12: 'and', 13: 'add' }[line]!;
    if (!(w & 0x100)) return done(k + '.' + SZ[size] + ' ' + ea(m, r, size, line === 8 || line === 12 ? DATA : ANY) + ', ' + D(x));
    if (line === 11) return m === 1 ? done('cmpm.' + SZ[size] + ' (' + A(r) + ')+, (' + A(x) + ')+') : done('eor.' + SZ[size] + ' ' + D(x) + ', ' + ea(m, r, size, ALTER));
    if (m < 2) {
      if ((line === 8 || line === 12) && size === 0) { const n = line === 8 ? 'sbcd' : 'abcd'; return done(n + '.b ' + (m ? '-(' + A(r) + '), -(' + A(x) + ')' : D(r) + ', ' + D(x))); }
      if (line === 12) return (w & 0x1f8) === 0x140 ? done('exg ' + D(x) + ', ' + D(r)) : (w & 0x1f8) === 0x148 ? done('exg ' + A(x) + ', ' + A(r)) : (w & 0x1f8) === 0x188 ? done('exg ' + D(x) + ', ' + A(r)) : bad;
      if (line === 8) return bad;
      return done((line === 9 ? 'subx.' : 'addx.') + SZ[size] + ' ' + (m ? '-(' + A(r) + '), -(' + A(x) + ')' : D(r) + ', ' + D(x)));
    }
    return done(k + '.' + SZ[size] + ' ' + D(x) + ', ' + ea(m, r, size, MEM));
  } catch (e) { if (e instanceof Odd) return bad; throw e; }
}
export const dcb = (v: number) => 'dc.b ' + h2(v), dcl = (v: number) => 'dc.l ' + h8(v);
