// 6502 (NES, 2600), HuC6280 (PC Engine) and 65816 (SNES). One table per CPU: "MNEMONIC mode" for each opcode.
import { h2, h4, h6, s8, s16, type Raw } from './types';

// Modes: i implied, a accumulator, # immediate, z zp, zx, zy, w abs, wx, wy, (w) ind, (zx) indx, (z)y indy, r relative; 65816/HuC extras below.
const N: (string | null)[] = new Array(256).fill(null);
const put = (t: (string | null)[], list: string) => { for (const e of list.trim().split(/\s*;\s*/)) { const m = /^([0-9A-F]{2}) (\S+)(?: (\S+))?$/.exec(e); if (m) t[parseInt(m[1], 16)] = m[2] + ' ' + (m[3] || 'i'); } };
['ORA', 'AND', 'EOR', 'ADC', 'STA', 'LDA', 'CMP', 'SBC'].forEach((n, i) => {
  const b = i * 0x20;
  for (const [o, m] of [[1, '(zx)'], [5, 'z'], [9, '#m'], [0xd, 'w'], [0x11, '(z)y'], [0x15, 'zx'], [0x19, 'wy'], [0x1d, 'wx']] as const) N[b + o] = n + ' ' + m;
});
N[0x89] = null;
['ASL', 'ROL', 'LSR', 'ROR'].forEach((n, i) => { const b = i * 0x20; for (const [o, m] of [[6, 'z'], [0xa, 'a'], [0xe, 'w'], [0x16, 'zx'], [0x1e, 'wx']] as const) N[b + o] = n + ' ' + m; });
['BPL', 'BMI', 'BVC', 'BVS', 'BCC', 'BCS', 'BNE', 'BEQ'].forEach((n, i) => { N[0x10 + i * 0x20] = n + ' r'; });
put(N, 'C6 DEC z;CE DEC w;D6 DEC zx;DE DEC wx;E6 INC z;EE INC w;F6 INC zx;FE INC wx;86 STX z;8E STX w;96 STX zy;84 STY z;8C STY w;94 STY zx;A2 LDX #x;A6 LDX z;AE LDX w;B6 LDX zy;BE LDX wy;A0 LDY #x;A4 LDY z;AC LDY w;B4 LDY zx;BC LDY wx;E0 CPX #x;E4 CPX z;EC CPX w;C0 CPY #x;C4 CPY z;CC CPY w;24 BIT z;2C BIT w;4C JMP j;6C JMP (w);20 JSR j;00 BRK;40 RTI;60 RTS;08 PHP;28 PLP;48 PHA;68 PLA;88 DEY;A8 TAY;C8 INY;E8 INX;18 CLC;38 SEC;58 CLI;78 SEI;98 TYA;B8 CLV;D8 CLD;F8 SED;8A TXA;9A TXS;AA TAX;BA TSX;CA DEX;EA NOP');

// Instructions the 65C02 family added, shared by the HuC6280 and the 65816.
const C02 = '04 TSB z;0C TSB w;14 TRB z;1C TRB w;12 ORA (z);32 AND (z);52 EOR (z);72 ADC (z);92 STA (z);B2 LDA (z);D2 CMP (z);F2 SBC (z);1A INC a;3A DEC a;34 BIT zx;3C BIT wx;89 BIT #m;5A PHY;7A PLY;DA PHX;FA PLX;64 STZ z;74 STZ zx;9C STZ w;9E STZ wx;7C JMP (wx);80 BRA r';
const W = N.slice(); put(W, C02);
put(W, '02 COP #b;42 WDM #b;0B PHD;2B PLD;4B PHK;8B PHB;AB PLB;1B TCS;3B TSC;5B TCD;7B TDC;9B TXY;BB TYX;CB WAI;DB STP;EB XBA;FB XCE;6B RTL;22 JSL l;5C JML l;DC JML [w];FC JSR (wx);62 PER rl;82 BRL rl;F4 PEA pw;D4 PEI (z);44 MVP mv;54 MVN mv;C2 REP #b;E2 SEP #b');
['ORA', 'AND', 'EOR', 'ADC', 'STA', 'LDA', 'CMP', 'SBC'].forEach((n, i) => { const b = i * 0x20; for (const [o, m] of [[3, 'sr'], [7, '[z]'], [0xf, 'lm'], [0x13, '(sr)y'], [0x17, '[z]y'], [0x1f, 'lx']] as const) W[b + o] = n + ' ' + m; });
const H = N.slice(); put(H, C02);
put(H, '02 SXY;22 SAX;42 SAY;62 CLA;82 CLX;C2 CLY;D4 CSH;54 CSL;F4 SET;43 TMA #b;53 TAM #b;03 ST0 #b;13 ST1 #b;23 ST2 #b;44 BSR r;73 TII bl;C3 TDD bl;D3 TIN bl;E3 TIA bl;F3 TAI bl;83 TST #z;93 TST #w;A3 TST #zx;B3 TST #wx');
for (let i = 0; i < 8; i++) { H[7 + i * 16] = 'RMB' + i + ' z'; H[0x87 + i * 16] = 'SMB' + i + ' z'; H[15 + i * 16] = 'BBR' + i + ' zr'; H[0x8f + i * 16] = 'BBS' + i + ' zr'; }

const LEN: Record<string, number> = { i: 1, a: 1, '#b': 2, z: 2, zx: 2, zy: 2, w: 3, wx: 3, wy: 3, j: 3, '(w)': 3, '(wx)': 3, '(zx)': 2, '(z)y': 2, '(z)': 2, r: 2, l: 4, lm: 4, lx: 4, sr: 2, '(sr)y': 2, '[z]': 2, '[z]y': 2, '[w]': 3, rl: 3, pw: 3, mv: 3, bl: 7, zr: 3, '#z': 3, '#w': 4, '#zx': 3, '#wx': 4 };
export interface Flags { m8: boolean; x8: boolean }

export function dis6502(cpu: '6502' | '65816' | 'huc6280', b: Uint8Array, o: number, pc: number, f: Flags, name: (v: number, s: string) => string): Raw {
  const e = (cpu === '6502' ? N : cpu === '65816' ? W : H)[b[o]];
  if (!e) return { len: 1, text: '.byte ' + h2(b[o]), valid: false };
  const [op, mode] = e.split(' '), wide = cpu === '65816' && ((mode === '#m' && !f.m8) || (mode === '#x' && !f.x8));
  const len = mode === '#m' || mode === '#x' ? (wide ? 3 : 2) : LEN[mode];
  if (o + len > b.length) return { len: 1, text: '.byte ' + h2(b[o]), valid: false };
  const v1 = b[o + 1], v2 = v1 | (b[o + 2] << 8), v3 = (v2 | (b[o + 3] << 16)) >>> 0, bank = cpu === '65816' ? pc & 0xff0000 : 0;
  const zpBase = cpu === 'huc6280' ? 0x2000 : 0;
  const Z = () => name(zpBase + v1, h2(v1)), A = () => name(bank | v2, h4(v2));
  const mem = (text: string, target: number): Raw => ({ len, text: op + ' ' + text, target, flow: 'data' });
  switch (mode) {
    case 'i': return { len, text: op, flow: op === 'RTS' || op === 'RTI' || op === 'RTL' ? 'ret' : op === 'BRK' || op === 'STP' ? 'jump' : undefined };
    case 'a': return { len, text: op + ' A' };
    case '#b': if (cpu === '65816' && op === 'REP') { if (v1 & 0x20) f.m8 = false; if (v1 & 0x10) f.x8 = false; } if (cpu === '65816' && op === 'SEP') { if (v1 & 0x20) f.m8 = true; if (v1 & 0x10) f.x8 = true; } return { len, text: op + ' #' + h2(v1) };
    case '#m': case '#x': return { len, text: op + ' #' + (wide ? h4(v2) : h2(v1)) };
    case 'z': return mem(Z(), zpBase + v1);
    case 'zx': return mem(Z() + ',X', zpBase + v1);
    case 'zy': return mem(Z() + ',Y', zpBase + v1);
    case 'w': return mem(A(), bank | v2);
    case 'wx': return mem(A() + ',X', bank | v2);
    case 'wy': return mem(A() + ',Y', bank | v2);
    case 'j': return { len, text: op + ' ' + A(), target: bank | v2, flow: op === 'JSR' ? 'call' : 'jump' };
    case '(w)': return { len, text: op + ' (' + h4(v2) + ')', flow: 'jump' };
    case '[w]': return { len, text: op + ' [' + h4(v2) + ']', flow: 'jump' };
    case '(wx)': return { len, text: op + ' (' + h4(v2) + ',X)', flow: op === 'JSR' ? 'call' : 'jump' };
    case '(zx)': return mem('(' + Z() + ',X)', zpBase + v1);
    case '(z)y': return mem('(' + Z() + '),Y', zpBase + v1);
    case '(z)': return mem('(' + Z() + ')', zpBase + v1);
    case '[z]': return mem('[' + Z() + ']', zpBase + v1);
    case '[z]y': return mem('[' + Z() + '],Y', zpBase + v1);
    case 'sr': return { len, text: op + ' ' + h2(v1) + ',S' };
    case '(sr)y': return { len, text: op + ' (' + h2(v1) + ',S),Y' };
    case 'l': return { len, text: op + ' ' + name(v3, h6(v3)), target: v3, flow: op === 'JSL' ? 'call' : 'jump' };
    case 'lm': return mem(name(v3, h6(v3)), v3);
    case 'lx': return mem(name(v3, h6(v3)) + ',X', v3);
    case 'r': { const t = bank | ((pc + 2 + s8(v1)) & 0xffff); return { len, text: op + ' ' + name(t, h4(t)), target: t, flow: op === 'BRA' ? 'jump' : op === 'BSR' ? 'call' : 'branch' }; }
    case 'rl': { const t = bank | ((pc + 3 + s16(v2)) & 0xffff); return { len, text: op + ' ' + name(t, h4(t)), target: t, flow: op === 'BRL' ? 'jump' : 'data' }; }
    case 'pw': return { len, text: op + ' ' + h4(v2) };
    case 'mv': return { len, text: op + ' ' + h2(b[o + 2]) + ',' + h2(v1) };                    // stored destination first, written source first
    case 'bl': return { len, text: op + ' ' + h4(v2) + ',' + h4(b[o + 3] | (b[o + 4] << 8)) + ',#' + h4(b[o + 5] | (b[o + 6] << 8)) };
    case 'zr': { const t = (pc + 3 + s8(b[o + 2])) & 0xffff; return { len, text: op + ' ' + Z() + ',' + name(t, h4(t)), target: t, flow: 'branch' }; }
    default: { const x = mode.endsWith('x') ? ',X' : '', w = mode[1] === 'w', a = w ? b[o + 2] | (b[o + 3] << 8) : zpBase + b[o + 2]; return { len, text: op + ' #' + h2(v1) + ',' + (w ? h4(a) : h2(a)) + x, target: a, flow: 'data' }; }
  }
}
