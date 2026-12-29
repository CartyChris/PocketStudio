/* Search and replace in all files of a project. Matches never cross a line. */
import { extOf, isBin, type FileMap } from './paths';

export interface Query { text: string; cased: boolean; word: boolean; regex: boolean; /** File patterns, separated by commas. */ include: string; exclude: string; /** What would go there instead, to show beside each result. */ to?: string }
/** Line and column count from 1. `show` is the line, shortened around the match, which starts at `at`. */
export interface Hit { line: number; col: number; len: number; show: string; at: number; now?: string }
export interface Found { files: { path: string; hits: Hit[] }[]; total: number; /** More results than are shown. */ capped: boolean; outOfTime: boolean; binary: number; minified: number; /** Lines too long for a pattern. */ longLines: number; error?: string }

export const MAX_HITS = 2000, MAX_LINE = 2000;
const NEVER = /(^|\/)pf-emu\//;                                    // emulator files the studio puts there itself

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Repetition inside a repeated group, or a repeated group of alternatives, can take longer than the age of the universe on one line. */
function runaway(src: string): boolean {
  const stack: { loops: boolean; alt: boolean }[] = [{ loops: false, alt: false }];
  let last: { loops: boolean; alt: boolean } | null = null, atom = '', before = '';       // before: what the repetition just in front repeats
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '(') { stack.push({ loops: false, alt: false }); last = null; atom = before = ''; if (src[i + 1] === '?') i += src[i + 2] === '<' && !/[=!]/.test(src[i + 3] || '') ? Math.max(2, src.indexOf('>', i) - i) : src[i + 2] === '<' ? 3 : 2; continue; }
    if (c === ')') { last = stack.length > 1 ? stack.pop()! : null; atom = before = ''; if (last?.loops) stack[stack.length - 1].loops = true; continue; }
    if (c === '|') { stack[stack.length - 1].alt = true; last = null; atom = before = ''; continue; }
    const m = /^(?:[*+]|\{\d*,\d*\})\??/.exec(src.slice(i));
    if (m && !/^\{,?\}/.test(m[0])) {
      const endless = /^[*+]|,\}/.test(m[0]);
      if (endless || Number(/,(\d+)/.exec(m[0])?.[1]) > 20) {
        if (last && (last.loops || last.alt)) return true;
        stack[stack.length - 1].loops = true; if (atom && before && atom === before) return true;
      }
      i += m[0].length - 1; last = null; before = atom; atom = ''; continue;
    }
    const start = i; if (atom) before = '';                       // a plain character between two repetitions keeps them apart
    if (c === '\\') i++;
    else if (c === '[') { i++; if (src[i] === '^') i++; if (src[i] === ']') i++; for (; i < src.length && src[i] !== ']'; i++) if (src[i] === '\\') i++; }
    last = null; atom = src.slice(start, i + 1);
  }
  return false;
}

export function compile(q: Query): { re: RegExp; error?: undefined } | { re?: undefined; error: string } {
  if (!q.text) return { error: 'Type something to look for.' };
  if (q.regex && runaway(q.text)) return { error: 'This pattern could run almost forever, because it repeats a choice or something that already repeats. Try a simpler one.' };
  let src = q.regex ? q.text : literal(q.text);
  if (q.word) src = '(?<![\\w$])(?:' + src + ')(?![\\w$])';
  try { return { re: new RegExp(src, q.cased ? 'g' : 'gi') }; }
  catch (e) { return { error: 'This pattern is not complete: ' + (e as Error).message.replace(/^Invalid regular expression: /, '') }; }
}

/** `*.js`, `src/`, `src/**`, `*.{ts,tsx}`; several with commas. A pattern without a slash matches the name in any folder. */
export function globs(list: string): (path: string) => boolean {
  const res = splitList(list).map((g) => {
    let s = '';
    for (let i = 0; i < g.length; i++) {
      const c = g[i];
      if (c === '*') { if (g[i + 1] === '*') { s += '.*'; i++; if (g[i + 1] === '/') i++; } else s += '[^/]*'; }
      else if (c === '?') s += '[^/]';
      else if (c === '{') { const end = g.indexOf('}', i); if (end < 0) { s += '\\{'; continue; } s += '(?:' + g.slice(i + 1, end).split(',').map((x) => literal(x.trim())).join('|') + ')'; i = end; }
      else s += literal(c);
    }
    return new RegExp('^' + (g.includes('/') ? '' : '(?:.*/)?') + s.replace(/\/$/, '') + '(?:/.*)?$', 'i');
  });
  return (p) => res.some((r) => r.test(p));
}
function splitList(list: string): string[] {
  const out: string[] = []; let cur = '', deep = 0;
  for (const c of list) { if (c === '{') deep++; else if (c === '}') deep--; if (c === ',' && deep <= 0) { out.push(cur); cur = ''; } else cur += c; }
  return [...out, cur].map((s) => s.trim().replace(/^\.?\//, '')).filter(Boolean);
}

/** Code squeezed onto a few huge lines: nobody edits it, and its matches are noise. */
export function isMinified(path: string, text: string): boolean {
  if (/\.min\.(js|css|mjs)$|\.map$/i.test(path)) return true;
  if (!/^(m?js|cjs|css)$/.test(extOf(path)) || text.length < 5000) return false;
  let lines = 1; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lines++;
  return text.length / lines > 500;
}

/** Calls back for every match with something in it; stops when the callback says so. Returns how many lines were too long. */
function scan(text: string, re: RegExp, each: (line: number, start: number, m: RegExpExecArray) => boolean | void, late?: () => boolean): number {
  let line = 1, long = 0;
  const loops = re.source.replace(/\\./g, '').match(/[*+{]/g)?.length || 0, heavy = loops > 0, max = loops > 2 ? MAX_LINE / 4 : MAX_LINE;
  for (let from = 0; from <= text.length; line++) {
    let end = text.indexOf('\n', from); if (end < 0) end = text.length;
    const body = text.slice(from, end > from && text[end - 1] === '\r' ? end - 1 : end);
    if (heavy && body.length > max) long++;
    else {
      re.lastIndex = 0;
      for (let m = re.exec(body); m; m = re.exec(body)) { if (!m[0]) { re.lastIndex++; continue; } if (each(line, from, m) === false) return long; }
    }
    if (heavy && late?.()) return long;
    from = end + 1;
  }
  return long;
}

export function hitsIn(text: string, re: RegExp, max: number, late?: () => boolean, swap?: { to: string; regex: boolean }): { hits: Hit[]; more: boolean; long: number } {
  const hits: Hit[] = []; let more = false;
  const long = scan(text, re, (line, _start, m) => {
    if (hits.length >= max) { more = true; return false; }
    const cut = m.index > 60 ? m.index - 40 : 0, lead = cut ? '…' : m.input.slice(0, m.index).replace(/^\s+/, ''), len = Math.min(m[0].length, 120);
    const before = cut ? lead + m.input.slice(cut, m.index) : lead;
    hits.push({ line, col: m.index + 1, len: m[0].length, show: before + m[0].slice(0, len) + m.input.slice(m.index + m[0].length, m.index + m[0].length + 80), at: before.length, ...(swap ? { now: swap.regex ? expand(swap.to, m) : swap.to } : {}) });
  }, late);
  return { hits, more, long };
}

const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
/** Works in short slices, so typing stays smooth, and gives up after `budget` milliseconds. Null: not wanted any more. */
export async function findAll(files: FileMap, q: Query, { budget = 4000, slice = 12, alive = () => true, pause = breathe }: { budget?: number; slice?: number; alive?: () => boolean; pause?: () => Promise<void> } = {}): Promise<Found | null> {
  const r: Found = { files: [], total: 0, capped: false, outOfTime: false, binary: 0, minified: 0, longLines: 0 };
  const c = compile(q); if (!c.re) return { ...r, error: c.error };
  const inc = q.include.trim() ? globs(q.include) : () => true, exc = globs(q.exclude);
  let used = 0, since = Date.now();
  if (!alive()) return null;
  for (const path of Object.keys(files).sort((a, b) => a.localeCompare(b))) {
    const text = files[path];
    if (NEVER.test(path) || !inc(path) || exc(path)) continue;
    if (isBin(text)) { r.binary++; continue; }
    if (isMinified(path, text)) { r.minified++; continue; }
    if (Date.now() - since > slice) { used += Date.now() - since; await pause(); if (!alive()) return null; since = Date.now(); }
    const late = () => used + Date.now() - since >= budget;
    const f = hitsIn(text, c.re, MAX_HITS - r.total, late, q.to === undefined ? undefined : { to: q.to, regex: q.regex });
    if (f.hits.length) { r.files.push({ path, hits: f.hits }); r.total += f.hits.length; }
    r.longLines += f.long;
    if (f.more) { r.capped = true; break; }
    if (late()) { r.outOfTime = true; break; }
  }
  return r;
}

/** $1, $&, $$ and $<name>, as everywhere else. */
const expand = (to: string, m: RegExpExecArray) => to.replace(/\$(\$|&|\d{1,2}|<[^>]*>)/g, (all, k: string) => k === '$' ? '$' : k === '&' ? m[0] : k[0] === '<' ? m.groups?.[k.slice(1, -1)] ?? '' : Number(k) > 0 && Number(k) < m.length ? m[Number(k)] ?? '' : all);
/** Replaces every match, or only the ones at these places ("line:col"). */
export function replaceIn(text: string, re: RegExp, to: string, regex: boolean, only?: Set<string>): { text: string; n: number } {
  let out = '', last = 0, n = 0;
  scan(text, re, (line, start, m) => {
    if (only && !only.has(line + ':' + (m.index + 1))) return;
    out += text.slice(last, start + m.index) + (regex ? expand(to, m) : to); last = start + m.index + m[0].length; n++;
  });
  return { text: out + text.slice(last), n };
}
