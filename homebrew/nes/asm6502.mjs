// A tiny two-pass 6502 assembler for the NES homebrew (the subset the game uses).
// Syntax: "label:", "OP operand", ".org $C000", ".byte 1,$2F", ".ascii \"TEXT\"", ".asciiz \"TEXT\"", ".word label", ".pad $FFFA".
const OPS = {
  LDA: { imm: 0xa9, zp: 0xa5, abs: 0xad, absx: 0xbd }, LDX: { imm: 0xa2, zp: 0xa6, abs: 0xae }, LDY: { imm: 0xa0, zp: 0xa4 },
  STA: { zp: 0x85, abs: 0x8d, absx: 0x9d }, STX: { zp: 0x86, abs: 0x8e }, STY: { zp: 0x84, abs: 0x8c },
  INC: { zp: 0xe6 }, DEC: { zp: 0xc6 }, CPX: { imm: 0xe0 }, CPY: { imm: 0xc0 }, CMP: { imm: 0xc9, zp: 0xc5 },
  AND: { imm: 0x29 }, ORA: { imm: 0x09 }, EOR: { zp: 0x45, imm: 0x49 }, ADC: { imm: 0x69 }, SBC: { imm: 0xe9 },
  BIT: { abs: 0x2c }, ROL: { zp: 0x26, acc: 0x2a }, LSR: { acc: 0x4a }, ASL: { acc: 0x0a },
  JMP: { abs: 0x4c }, JSR: { abs: 0x20 },
  BNE: { rel: 0xd0 }, BEQ: { rel: 0xf0 }, BPL: { rel: 0x10 }, BMI: { rel: 0x30 }, BCC: { rel: 0x90 }, BCS: { rel: 0xb0 },
  RTS: { imp: 0x60 }, RTI: { imp: 0x40 }, SEI: { imp: 0x78 }, CLD: { imp: 0xd8 }, CLC: { imp: 0x18 }, SEC: { imp: 0x38 }, TXS: { imp: 0x9a },
  TAX: { imp: 0xaa }, TXA: { imp: 0x8a }, TAY: { imp: 0xa8 }, TYA: { imp: 0x98 }, INX: { imp: 0xe8 }, INY: { imp: 0xc8 }, DEX: { imp: 0xca }, DEY: { imp: 0x88 },
  PHA: { imp: 0x48 }, PLA: { imp: 0x68 }, NOP: { imp: 0xea }
};
const num = (s, labels, pass) => {
  s = s.trim();
  if (/^\$[0-9a-f]+$/i.test(s)) return parseInt(s.slice(1), 16);
  if (/^%[01]+$/.test(s)) return parseInt(s.slice(1), 2);
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const m = /^([<>]?)([A-Za-z_]\w*)([+-]\d+)?$/.exec(s);
  if (m) {
    if (!(m[2] in labels)) { if (pass === 2) throw new Error('unknown label ' + m[2]); return 0x1234; }
    let v = labels[m[2]] + (m[3] ? Number(m[3]) : 0);
    return m[1] === '<' ? v & 255 : m[1] === '>' ? v >> 8 : v;
  }
  throw new Error('bad number ' + s);
};
export function assemble(src) {
  const labels = {};
  let out;
  for (const pass of [1, 2]) {
    let pc = 0, origin = null; out = [];
    const emit = (...b) => { for (const x of b) { out.push(x & 255); pc++; } };
    src.split('\n').forEach((raw, n) => {
      let line = raw.replace(/;.*$/, '').trim();
      try {
        const lm = /^([A-Za-z_]\w*):\s*(.*)$/.exec(line);
        if (lm) { if (pass === 1) { if (lm[1] in labels) throw new Error('duplicate label'); labels[lm[1]] = pc; } line = lm[2].trim(); }
        if (!line) return;
        const [op, ...rest] = line.split(/\s+/); const arg = rest.join(' ');
        const OP = op.toUpperCase();
        if (OP === '.ORG') { pc = num(arg, labels, pass); if (origin === null) origin = pc; return; }
        if (OP === '.PAD') { const to = num(arg, labels, pass); while (pc < to) emit(0xff); return; }
        if (OP === '.BYTE') { arg.split(',').forEach((v) => emit(num(v, labels, pass))); return; }
        if (OP === '.WORD') { arg.split(',').forEach((v) => { const w = num(v, labels, pass); emit(w, w >> 8); }); return; }
        if (OP === '.ASCII' || OP === '.ASCIIZ') { const t = JSON.parse(arg); for (const c of t) emit(c.charCodeAt(0)); if (OP === '.ASCIIZ') emit(0); return; }
        const modes = OPS[OP];
        if (!modes) throw new Error('unknown op ' + op);
        if (!arg) { if (modes.imp !== undefined) return emit(modes.imp); if (modes.acc !== undefined) return emit(modes.acc); throw new Error('needs operand'); }
        if (arg.toUpperCase() === 'A' && modes.acc !== undefined) return emit(modes.acc);
        if (modes.rel !== undefined) {
          const t = num(arg, labels, pass), d = t - (pc + 2);
          if (pass === 2 && (d < -128 || d > 127)) throw new Error('branch out of range');
          return emit(modes.rel, d);
        }
        if (arg.startsWith('#')) return emit(modes.imm ?? (() => { throw new Error('no immediate'); })(), num(arg.slice(1), labels, pass));
        const xm = /^(.*),\s*[xX]$/.exec(arg);
        if (xm) { const v = num(xm[1], labels, pass); return emit(modes.absx ?? (() => { throw new Error('no abs,x'); })(), v, v >> 8); }
        const v = num(arg, labels, pass);
        const isZp = /^\$[0-9a-f]{1,2}$/i.test(arg.trim()) && modes.zp !== undefined;
        if (isZp) return emit(modes.zp, v);
        if (modes.abs === undefined) throw new Error('no absolute mode');
        emit(modes.abs, v, v >> 8);
      } catch (e) { throw new Error('line ' + (n + 1) + ': ' + raw.trim() + ' -> ' + e.message); }
    });
  }
  return Uint8Array.from(out);
}
