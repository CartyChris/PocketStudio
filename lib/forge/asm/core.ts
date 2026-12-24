/* A small two-pass assembler shared by the 8-bit consoles. The CPU modules only turn one
   instruction into bytes; labels, expressions, directives and tile art live here. */
import { BuildError, type BuildIssue } from '../types';

export interface Expr { value: number; early: boolean }               // early: every name in it was defined above
export interface Ctx { pc: number; ev(text: string): Expr; byte(text: string): number; word(text: string): number; rel(text: string, nextPc: number): number }
export interface Cpu {
  /** Bytes for one instruction, or null when the mnemonic is not one of this CPU's. Must return the same length in both passes. */
  encode(mnemonic: string, operand: string, ctx: Ctx): number[] | null;
  /** One 8x8 tile from eight rows of colour indices, in this console's format. */
  tile(rows: number[][]): number[];
  maxColor: number;
}
export interface Segment { org: number; bytes: number[] }
export interface Assembled { sections: Map<string, Segment[]>; symbols: Map<string, number>; lines: number }
export interface AsmOptions { files: Map<string, string | Uint8Array>; entry: string; cpu: Cpu; font?: (code: number) => number[][] | null }

/** Splits on top-level commas (not inside quotes or parentheses). */
export function splitArgs(s: string): string[] {
  const out: string[] = []; let cur = '', depth = 0, q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === '\\' && i + 1 < s.length) cur += s[++i]; else if (c === q) q = ''; continue; }
    if (c === '"' || (c === "'" && s[i + 2] === "'")) { q = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++; if (c === ')' || c === ']') depth--;
    if (c === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  if (cur.trim() || out.length) out.push(cur.trim());
  return out;
}
const stripComment = (line: string) => {
  let q = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; }
    else if (c === '"' || (c === "'" && line[i + 2] === "'")) q = c;
    else if (c === ';') return line.slice(0, i);
  }
  return line;
};

/** Numbers: 12, $1F, 0x1F, %0101, 'A'. Operators: + - * / & | ^ << >> ~ ( ) and < > for the low/high byte. $ alone is the current address. */
function evaluate(text: string, look: (name: string) => Expr, pc: number): Expr {
  const toks = text.match(/\$[0-9A-Fa-f]+|0[xX][0-9A-Fa-f]+|%[01]+|'(?:\\.|.)'|\d+|[A-Za-z_.@][\w.@]*|<<|>>|[-+*/&|^~()<>$]/g) || [];
  if (toks.join('') !== text.replace(/\s+/g, '') && toks.join('').length !== text.replace(/\s+/g, '').length) throw new Error('cannot read "' + text + '"');
  let i = 0, early = true;
  const peek = () => toks[i];
  const primary = (): number => {
    const t = toks[i++];
    if (t === undefined) throw new Error('a value is missing in "' + text + '"');
    if (t === '(') { const v = or(); if (toks[i++] !== ')') throw new Error('missing ) in "' + text + '"'); return v; }
    if (t === '-') return -primary();
    if (t === '+') return primary();
    if (t === '~') return ~primary();
    if (t === '<') return primary() & 255;
    if (t === '>') return (primary() >> 8) & 255;
    if (t === '$') return pc;
    if (t[0] === '$') return parseInt(t.slice(1), 16);
    if (t[0] === '%') return parseInt(t.slice(1), 2);
    if (/^0[xX]/.test(t)) return parseInt(t.slice(2), 16);
    if (t[0] === "'") return t.length === 4 ? t.charCodeAt(2) : t.charCodeAt(1);
    if (/^\d/.test(t)) return Number(t);
    if (/^[A-Za-z_.@]/.test(t)) { const s = look(t); if (!s.early) early = false; return s.value; }
    throw new Error('unexpected "' + t + '" in "' + text + '"');
  };
  const level = (next: () => number, ops: Record<string, (a: number, b: number) => number>) => (): number => {
    let v = next();
    while (peek() !== undefined && Object.prototype.hasOwnProperty.call(ops, peek()!)) { const op = toks[i++]; v = ops[op](v, next()); }
    return v;
  };
  const mul = level(primary, { '*': (a, b) => a * b, '/': (a, b) => (b ? Math.trunc(a / b) : 0) });
  const add = level(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const shift = level(add, { '<<': (a, b) => a << b, '>>': (a, b) => a >> b });
  const and = level(shift, { '&': (a, b) => a & b });
  const xor = level(and, { '^': (a, b) => a ^ b });
  const or: () => number = level(xor, { '|': (a, b) => a | b });
  const value = or();
  if (i !== toks.length) throw new Error('unexpected "' + toks[i] + '" in "' + text + '"');
  return { value, early };
}

interface Line { file: string; n: number; text: string }
function gather(files: AsmOptions['files'], entry: string, seen: string[] = []): Line[] {
  const src = files.get(entry);
  if (typeof src !== 'string') throw new BuildError([{ file: seen[seen.length - 1] || entry, line: 0, severity: 'error', message: 'file not found: ' + entry }]);
  if (seen.includes(entry) || seen.length > 8) throw new BuildError([{ file: entry, line: 0, severity: 'error', message: '.include loops back to ' + entry }]);
  const out: Line[] = [];
  src.split('\n').forEach((raw, i) => {
    const m = /^\s*\.?include\s+"([^"]+)"\s*(;.*)?$/i.exec(raw);
    if (m) out.push(...gather(files, resolvePath(entry, m[1]), [...seen, entry]));
    else out.push({ file: entry, n: i + 1, text: raw });
    if (out.length > 60000) throw new BuildError([{ file: entry, line: i + 1, severity: 'error', message: 'the source is too long' }]);
  });
  return out;
}
export const resolvePath = (from: string, rel: string) => (from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '') + rel.replace(/^\.\//, '');

export function assemble(o: AsmOptions): Assembled {
  const lines = gather(o.files, o.entry);
  const symbols = new Map<string, { value: number; at: number }>();
  let sections = new Map<string, Segment[]>();
  const issues: BuildIssue[] = [];
  for (const pass of [1, 2]) {
    sections = new Map();
    let section = 'code', scope = '', pc = 0;
    const pcs = new Map<string, number>();
    let seg: Segment | null = null, rows: number[][] = [];
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const full = (name: string) => (name[0] === '.' || name[0] === '@' ? scope + name : name);
      const look = (name: string): Expr => {
        const s = symbols.get(full(name));
        if (s) return { value: s.value, early: s.at < idx };
        if (pass === 2) throw new Error('unknown name "' + name + '"');
        return { value: pc, early: false };                          // a forward reference: size it as a full address
      };
      const ev = (t: string) => evaluate(t, look, pc);
      const range = (t: string, lo: number, hi: number, what: string) => {
        const v = ev(t).value;
        if (pass === 2 && (v < lo || v > hi)) throw new Error('"' + t + '" = ' + v + ' does not fit in ' + what);
        return v;
      };
      const ctx: Ctx = {
        get pc() { return pc; }, ev,
        byte: (t) => range(t, -128, 255, 'one byte') & 255,
        word: (t) => range(t, -32768, 65535, 'two bytes') & 0xffff,
        rel: (t, nextPc) => { const d = ev(t).value - nextPc; if (pass === 2 && (d < -128 || d > 127)) throw new Error('branch to "' + t + '" is too far (' + d + ' bytes; use a jump)'); return d & 255; }
      };
      const emit = (bytes: number[]) => {
        if (!bytes.length) return;
        if (!seg) { seg = { org: pc, bytes: [] }; if (!sections.has(section)) sections.set(section, []); sections.get(section)!.push(seg); }
        for (const b of bytes) seg.bytes.push(b & 255);
        pc += bytes.length;
        if (seg.bytes.length > 4 * 1024 * 1024) throw new Error('more than 4 MB of output');
      };
      const define = (name: string, value: number) => {
        const key = full(name), old = symbols.get(key);
        if (old && old.at !== idx) throw new Error('"' + name + '" is defined twice');
        symbols.set(key, { value, at: idx });
      };
      try {
        let text = stripComment(line.text).trim();
        const label = /^([A-Za-z_.@][\w.@]*):(?!:)\s*(.*)$/.exec(text);
        if (label) { if (label[1][0] !== '.' && label[1][0] !== '@') scope = label[1]; define(label[1], pc); text = label[2].trim(); }
        if (!text) continue;
        const eq = /^([A-Za-z_]\w*)\s*(?:=|\s+equ\s+)\s*(.+)$/i.exec(text);
        if (eq) { define(eq[1], ev(eq[2]).value); continue; }
        const m = /^(\S+)\s*(.*)$/.exec(text)!, word = m[1].toLowerCase(), rest = m[2].trim();
        const dir = word.replace(/^\./, ''), isDir = word[0] === '.' || ['org', 'db', 'dw', 'ds', 'incbin'].includes(word);
        if (isDir) {
          if (dir === 'org') { pc = ev(rest).value; seg = null; }
          else if (dir === 'segment') { pcs.set(section, pc); section = rest.replace(/"/g, '').toLowerCase() || 'code'; pc = pcs.get(section) || 0; seg = null; }
          else if (dir === 'byte' || dir === 'db' || dir === 'asciiz' || dir === 'ascii') {
            const out: number[] = [];
            for (const a of splitArgs(rest)) {
              const s = /^"((?:\\.|[^"\\])*)"$/.exec(a);
              if (s) for (const c of s[1].replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')) out.push(c.charCodeAt(0) & 255);
              else out.push(ctx.byte(a));
            }
            if (dir === 'asciiz') out.push(0);
            emit(out);
          } else if (dir === 'word' || dir === 'dw') { const out: number[] = []; for (const a of splitArgs(rest)) { const v = ctx.word(a); out.push(v & 255, v >> 8); } emit(out); }
          else if (dir === 'res' || dir === 'ds') { const [n, fill] = splitArgs(rest); const count = ev(n).value; if (count < 0 || count > 1 << 20) throw new Error('bad size'); emit(new Array(count).fill(fill ? ctx.byte(fill) : 0)); }
          else if (dir === 'align') { const a = ev(rest).value; if (a > 0) emit(new Array((a - (pc % a)) % a).fill(0)); }
          else if (dir === 'pad') { const to = ev(rest).value; if (to < pc) throw new Error('already past ' + rest); emit(new Array(to - pc).fill(0)); }
          else if (dir === 'incbin') { const name = rest.replace(/"/g, ''), data = o.files.get(resolvePath(line.file, name)); if (data === undefined) throw new Error('file not found: ' + name); emit(Array.from(typeof data === 'string' ? new TextEncoder().encode(data) : data)); }
          else if (dir === 'row') {
            const s = /^"(.*)"$/.exec(rest)?.[1];
            if (s === undefined || s.length !== 8) throw new Error('.row needs a string of exactly 8 pixels, e.g. "..1221.."');
            rows.push([...s].map((c) => { const v = c === '.' || c === ' ' ? 0 : parseInt(c, 16); if (!(v >= 0 && v <= o.cpu.maxColor)) throw new Error('"' + c + '" is not a colour here (use . or 0-' + o.cpu.maxColor.toString(16).toUpperCase() + ')'); return v; }));
            if (rows.length === 8) { emit(o.cpu.tile(rows)); rows = []; }
          } else if (dir === 'font') {
            if (!o.font) throw new Error('.font is not available for this system');
            const [from, to] = rest ? splitArgs(rest).map((a) => ev(a).value) : [32, 95];
            for (let c = from; c <= to; c++) emit(o.cpu.tile(o.font(c) || Array.from({ length: 8 }, () => new Array(8).fill(0))));
          } else throw new Error('unknown directive ' + word);
          continue;
        }
        const bytes = o.cpu.encode(word.toUpperCase(), rest, ctx);
        if (!bytes) throw new Error('unknown instruction "' + m[1] + '"');
        emit(bytes);
      } catch (e) {
        if (e instanceof BuildError) throw e;
        issues.push({ file: line.file, line: line.n, severity: 'error', message: (e as Error).message });
        if (issues.length >= 20) break;
      }
    }
    if (rows.length) issues.push({ file: o.entry, line: 0, severity: 'error', message: 'a tile needs 8 .row lines; ' + rows.length + ' left over' });
    if (issues.length) throw new BuildError(issues);
  }
  return { sections, symbols: new Map([...symbols].map(([k, v]) => [k, v.value])), lines: lines.length };
}
