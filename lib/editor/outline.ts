/* A simple outline of a file: functions, classes, selectors, elements with an id, labels. Made by reading lines, not by parsing. */
import { extOf } from '../core/paths';

export interface Sym { name: string; kind: string; line: number; depth: number }

/** The same text with comments and strings blanked out, so nothing inside them counts. Lines and columns stay. */
function mask(s: string, o: { line?: string; block?: boolean; quotes: string }): string {
  const out = s.split(''), n = s.length, gone = (a: number, b: number) => { for (let i = a; i < b && i < n; i++) if (out[i] !== '\n') out[i] = ' '; };
  for (let i = 0; i < n; i++) {
    if (o.block && s[i] === '/' && s[i + 1] === '*') { let e = s.indexOf('*/', i + 2); e = e < 0 ? n : e + 2; gone(i, e); i = e - 1; }
    else if (o.line && s.startsWith(o.line, i)) { let e = s.indexOf('\n', i); if (e < 0) e = n; gone(i, e); i = e - 1; }
    else if (o.quotes.includes(s[i])) {
      let e = i + 1; for (; e < n && s[e] !== s[i] && (s[i] === '`' || s[e] !== '\n'); e++) if (s[e] === '\\') e++;
      gone(i + 1, e); i = e;
    }
  }
  return out.join('');
}
const NOT = /^(if|for|while|switch|catch|return|function|do|else|with|await|new|typeof|super)$/;

function script(text: string, first = 1): Sym[] {
  const out: Sym[] = []; let depth = 0;
  mask(text, { line: '//', block: true, quotes: '"\'`' }).split('\n').forEach((l, i) => {
    const add = (name: string, kind: string) => out.push({ name, kind, line: first + i, depth: Math.min(depth, 3) });
    let m: RegExpExecArray | null;
    if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)/.exec(l))) add(m[1], 'function');
    else if ((m = /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([\w$]+)/.exec(l))) add(m[1], 'class');
    else if ((m = /^\s*(?:export\s+)?(?:declare\s+)?(interface|enum|type|namespace)\s+([\w$]+)(?=[\s<{=])/.exec(l))) add(m[2], m[1]);
    else if ((m = /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)[^=]*=\s*(?:async\s*)?(?:function\b|\([^()]*\)[^=]*=>|[\w$]+\s*=>)/.exec(l))) add(m[1], 'function');
    else if (depth && (m = /^\s+(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*\*?([\w$#]+)\s*(?:=\s*(?:async\s*)?\([^()]*\)\s*=>|(?:<[^>]*>)?\([^()]*(?:\([^()]*\)[^()]*)*\)[^;={]*\{)/.exec(l)) && !NOT.test(m[1])) add(m[1], 'method');
    for (const c of l) if (c === '{') depth++; else if (c === '}') depth = Math.max(0, depth - 1);
  });
  return out;
}

function styles(text: string, first = 1): Sym[] {
  const s = mask(text, { block: true, quotes: '"\'' }), out: Sym[] = []; let line = first, head = '', at = 0, depth = 0;
  for (const c of s) {
    if (c === '\n') { line++; if (head) head += ' '; continue; }
    if (c === '{') { const name = head.replace(/\s+/g, ' ').trim(); if (name) out.push({ name: name.slice(0, 120), kind: name[0] === '@' ? 'rule' : 'selector', line: at, depth }); head = ''; depth++; }
    else if (c === '}') { head = ''; depth = Math.max(0, depth - 1); }
    else if (c === ';') head = '';
    else if (head || /\S/.test(c)) { if (!head) at = line; head += c; }
  }
  return out;
}

function page(text: string): Sym[] {
  const out: Sym[] = [], re = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>([\s\S]*?)<\/\1>|<(h[1-6])\b[^>]*>([^\n]*?)<\/\3>|<([a-zA-Z][\w-]*)\b([^>]*)>/g; let line = 1, pos = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    for (let i = text.indexOf('\n', pos); i >= 0 && i < m.index; i = text.indexOf('\n', i + 1)) { line++; pos = i + 1; }
    if (m[1]) { const at = line + m[0].slice(0, m[0].indexOf('>') + 1).split('\n').length - 1; out.push(...(m[1] === 'script' ? script : styles)(m[2], at)); }
    else if (m[3]) { const name = m[4].replace(/<[^>]*>/g, '').trim(); if (name) out.push({ name: name.slice(0, 120), kind: 'heading', line, depth: Number(m[3][1]) - 1 }); }
    else if (m[5]) { const id = /\sid\s*=\s*["']?([^\s"'>]+)/i.exec(m[6]); if (id) out.push({ name: m[5].toLowerCase() + ' #' + id[1], kind: 'element', line, depth: 0 }); }
  }
  return out;
}

function lines(text: string, each: (l: string) => [name: string, kind: string, depth?: number] | null): Sym[] {
  const out: Sym[] = [];
  text.split('\n').forEach((l, i) => { const r = each(l); if (r) out.push({ name: r[0], kind: r[1], line: i + 1, depth: r[2] || 0 }); });
  return out;
}

function c(text: string): Sym[] {
  const src = mask(text, { line: '//', block: true, quotes: '"\'' }).split('\n'), out: Sym[] = []; let depth = 0, open = -1;
  src.forEach((l, i) => {
    let m: RegExpExecArray | null;
    if ((m = /^\s*#\s*define\s+(\w+)/.exec(l))) out.push({ name: m[1], kind: 'define', line: i + 1, depth: 0 });
    else if (!depth) {
      if ((m = /^\s*(?:typedef\s+)?(struct|enum|union)\s*(\w*)\s*(?:\{|$)/.exec(l))) { if (m[2]) out.push({ name: m[2], kind: m[1], line: i + 1, depth: 0 }); else open = i; }
      else if ((m = /^(?!\s*(?:typedef|return|else)\b)[\w\s*]*?\b(\w+)\s*\([^;]*$/.exec(l)) && !NOT.test(m[1]) && (l.includes('{') || /^\s*\{/.test(src[i + 1] || '') || !l.includes(')'))) out.push({ name: m[1], kind: 'function', line: i + 1, depth: 0 });
    }
    for (const ch of l) if (ch === '{') depth++; else if (ch === '}') depth = Math.max(0, depth - 1);
    if (!depth && open >= 0 && (m = /\}\s*(\w+)/.exec(l))) { out.push({ name: m[1], kind: 'struct', line: open + 1, depth: 0 }); open = -1; }
  });
  return out;
}

const SCRIPT = /^(m?js|cjs|jsx|m?ts|cts|tsx)$/, PAGE = /^(html?|vue|svelte|astro|svg|xml)$/, ASM = /^(asm|s|inc|z80|65s)$/;
export function outline(path: string, text: string): Sym[] {
  const e = extOf(path);
  if (SCRIPT.test(e)) return script(text);
  if (/^(css|scss|less)$/.test(e)) return styles(text);
  if (PAGE.test(e)) return page(text);
  if (/^(c|h|cpp|hpp|cc)$/.test(e)) return c(text);
  if (e === 'py' || e === 'gd') return lines(text, (l) => { const m = /^(\s*)(?:async\s+)?(def|func|class)\s+(\w+)/.exec(l); return m && [m[3], m[2] === 'class' ? 'class' : 'function', Math.min(3, Math.ceil(m[1].replace(/\t/g, '    ').length / 4))]; });
  if (ASM.test(e)) return lines(text, (l) => { const m = /^\s*\.(?:proc|macro|scope)\s+([\w@.]+)/i.exec(l) || /^([@\w.$]+):/.exec(l) || /^(\w+)\s*(?:=|\.?equ\b)/i.exec(l); return m && [m[1], m[0].endsWith(':') ? 'label' : 'name', m[1][0] === '@' || m[1][0] === '.' ? 1 : 0]; });
  if (e === 'md' || e === 'markdown') { let code = false; return lines(text, (l) => { if (/^\s*```/.test(l)) code = !code; const m = code ? null : /^(#{1,6})\s+(.+?)\s*#*$/.exec(l); return m && [m[2], 'heading', m[1].length - 1]; }); }
  return [];
}

/** "12", "12:5", or "-1" for the last line. */
export function parseLine(s: string, lines_: number): [number, number] | null {
  const m = /^\s*(-?\d+)(?:\s*[:,]\s*(\d+))?\s*$/.exec(s); if (!m) return null;
  const n = Number(m[1]), at = n < 0 ? lines_ + 1 + n : n;
  return [Math.max(1, Math.min(lines_, at)), Math.max(1, Number(m[2] || 1))];
}

/** The file name in quotes or url() around a column of a line; columns count from 1. */
export function refAt(line: string, col: number): { ref: string; from: number; to: number } | null {
  for (const m of line.slice(0, 5000).matchAll(/["'`(]([^"'`()]{1,240}\.(?:png|jpe?g|gif|webp|avif|bmp|ico))(?=["'`)?#])/gi)) {
    const from = m.index! + 2, to = from + m[1].length;
    if (col >= from && col <= to) return { ref: m[1], from, to };
  }
  return null;
}
