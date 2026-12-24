/* Text tools for AI edits and reviews: line diff + SEARCH/REPLACE block matching.
   Runs on the Rust core (rust/pf-core/src/text.rs) when the deploy built it,
   otherwise on this TypeScript twin. Same algorithm, same tie-breaking; the
   unit tests compare both against fixtures written by the Rust tests. */
import { viaWasm, wasmCore } from './patch';

export const EQ = 0, DEL = 1, INS = 2;
export type Run = [op: number, count: number];
export const MAX_D = 1500;

export function splitLines(s: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) { out.push(s.slice(start, i + 1)); start = i + 1; }
  if (start < s.length) out.push(s.slice(start));
  return out;
}

function intern(lines: string[], map: Map<string, number>): Int32Array {
  const ids = new Int32Array(lines.length);
  lines.forEach((l, i) => { let v = map.get(l); if (v === undefined) { v = map.size; map.set(l, v); } ids[i] = v; });
  return ids;
}

function myers(x: Int32Array, y: Int32Array, ops: number[]): void {
  const n = x.length, m = y.length;
  const fill = (op: number, k: number) => { for (let i = 0; i < k; i++) ops.push(op); };
  if (n === 0 || m === 0) { fill(DEL, n); fill(INS, m); return; }
  const limit = Math.min(n + m, MAX_D), off = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  outer: for (let d = 0; d <= limit; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const i = k + off;
      let px = k === -d || (k !== d && v[i - 1] < v[i + 1]) ? v[i + 1] : v[i - 1] + 1;
      let py = px - k;
      while (px < n && py < m && x[px] === y[py]) { px++; py++; }
      v[i] = px;
      if (px >= n && py >= m) { found = d; break outer; }
    }
  }
  if (found < 0) { fill(DEL, n); fill(INS, m); return; }
  const rev: number[] = [];
  let px = n, py = m;
  for (let d = found; d > 0; d--) {
    const vd = trace[d], at = (kk: number) => vd[kk + d + 1];
    const k = px - py;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const pk = down ? k + 1 : k - 1;
    const sx = at(pk), sy = sx - pk;
    const mx = down ? sx : sx + 1, my = down ? sy + 1 : sy;
    while (px > mx && py > my) { rev.push(EQ); px--; py--; }
    rev.push(down ? INS : DEL);
    px = sx; py = sy;
  }
  while (px > 0 && py > 0) { rev.push(EQ); px--; py--; }
  for (let i = rev.length - 1; i >= 0; i--) ops.push(rev[i]);
}

function runs(ops: number[]): Run[] {
  const out: Run[] = [];
  let i = 0;
  while (i < ops.length) {
    if (ops[i] === EQ) { const s = i; while (i < ops.length && ops[i] === EQ) i++; out.push([EQ, i - s]); }
    else {
      let del = 0, ins = 0;
      while (i < ops.length && ops[i] !== EQ) { if (ops[i] === DEL) del++; else ins++; i++; }
      if (del) out.push([DEL, del]);
      if (ins) out.push([INS, ins]);
    }
  }
  return out;
}

export function diffLinesTs(a: string, b: string): Run[] {
  const map = new Map<string, number>();
  const x = intern(splitLines(a), map), y = intern(splitLines(b), map);
  const n = x.length, m = y.length;
  let pre = 0; while (pre < n && pre < m && x[pre] === y[pre]) pre++;
  let suf = 0; while (suf < n - pre && suf < m - pre && x[n - 1 - suf] === y[m - 1 - suf]) suf++;
  const ops: number[] = [];
  for (let i = 0; i < pre; i++) ops.push(EQ);
  myers(x.subarray(pre, n - suf), y.subarray(pre, m - suf), ops);
  for (let i = 0; i < suf; i++) ops.push(EQ);
  return runs(ops);
}

const enc = new TextEncoder(), dec = new TextDecoder();

export function diffLines(a: string, b: string): Run[] {
  const w = wasmCore();
  if (w?.pf_diff) {
    const out = viaWasm((put) => { const [ap, an] = put(enc.encode(a)), [bp, bn] = put(enc.encode(b)); return w.pf_diff!(ap, an, bp, bn); });
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength), r: Run[] = [];
    for (let i = 0; i + 8 <= out.length; i += 8) r.push([dv.getUint32(i, true), dv.getUint32(i + 4, true)]);
    return r;
  }
  return diffLinesTs(a, b);
}

/* ----- SEARCH/REPLACE block matching ----- */
export enum Strategy { None = 0, Exact = 1, Loose = 2 }
export interface Found { strategy: Strategy; start: number; end: number; count: number }
const NOT_FOUND: Found = { strategy: Strategy.None, start: 0, end: 0, count: 0 };
const isWs = (c: number) => c === 32 || c === 9 || c === 13 || c === 10 || c === 11 || c === 12;

export function squash(line: string): string {
  let out = '', gap = false;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (isWs(c)) gap = out.length > 0;
    else { if (gap) { out += ' '; gap = false; } out += line[i]; }
  }
  return out;
}

/** UTF-16 offsets. */
export function findBlockTs(hay: string, needle: string): Found {
  if (!needle) return NOT_FOUND;
  const first = hay.indexOf(needle);
  if (first >= 0) {
    let count = 1, at = first + needle.length, p: number;
    while ((p = hay.indexOf(needle, at)) >= 0) { count++; at = p + needle.length; }
    return { strategy: Strategy.Exact, start: first, end: first + needle.length, count };
  }
  const nl = splitLines(needle).map(squash);
  let s = 0, e = nl.length;
  while (s < e && !nl[s]) s++;
  while (e > s && !nl[e - 1]) e--;
  const want = nl.slice(s, e);
  if (!want.length) return NOT_FOUND;
  const hl = splitLines(hay), hs = hl.map(squash);
  const starts: number[] = []; let pos = 0; for (const l of hl) { starts.push(pos); pos += l.length; } starts.push(pos);
  let res: Found = { ...NOT_FOUND };
  for (let i = 0; i + want.length <= hs.length; i++) {
    let ok = true;
    for (let j = 0; j < want.length; j++) if (hs[i + j] !== want[j]) { ok = false; break; }
    if (!ok) continue;
    if (!res.count) {
      const last = hl[i + want.length - 1];
      const trim = last.endsWith('\r\n') ? 2 : last.endsWith('\n') ? 1 : 0;
      res = { strategy: Strategy.Loose, start: starts[i], end: starts[i + want.length] - trim, count: 0 };
    }
    res.count++;
  }
  return res;
}

export function findBlock(hay: string, needle: string): Found {
  const w = wasmCore();
  if (w?.pf_find && needle) {
    const hb = enc.encode(hay);
    const out = viaWasm((put) => { const [hp, hn] = put(hb), [np, nn] = put(enc.encode(needle)); return w.pf_find!(hp, hn, np, nn); });
    const dv = new DataView(out.buffer, out.byteOffset, 16);
    const strategy = dv.getUint32(0, true) as Strategy, sb = dv.getUint32(4, true), eb = dv.getUint32(8, true);
    if (!strategy) return { ...NOT_FOUND };
    const u16 = (b: number) => dec.decode(hb.subarray(0, b)).length;  // byte offset -> string index
    return { strategy, start: u16(sb), end: u16(eb), count: dv.getUint32(12, true) };
  }
  return findBlockTs(hay, needle);
}

const indentOf = (s: string) => /^[ \t]*/.exec(s)![0];

export interface EditResult { ok: boolean; content: string; strategy: Strategy; count: number; message?: string }

/** Applies one SEARCH/REPLACE edit. An empty search means "replace the whole file". */
export function applyEdit(content: string, search: string, replace: string): EditResult {
  if (!search.trim()) return { ok: true, content: replace, strategy: Strategy.Exact, count: 1 };
  const f = findBlock(content, search);
  if (f.strategy === Strategy.None) return { ok: false, content, strategy: f.strategy, count: 0, message: 'SEARCH text not found' };
  let rep = replace;
  if (f.strategy === Strategy.Loose) {
    // Keep the file's indentation: shift the replacement by the difference between the matched and the searched indentation.
    const got = content.slice(f.start, f.end).split('\n').find((l) => l.trim()) ?? '';
    const asked = search.split('\n').find((l) => l.trim()) ?? '';
    const gi = indentOf(got), ai = indentOf(asked);
    const lines = rep.replace(/\r?\n$/, '').split('\n');
    if (gi.length > ai.length && gi.startsWith(ai)) { const extra = gi.slice(ai.length); rep = lines.map((l) => (l.trim() ? extra + l : l)).join('\n'); }
    else if (ai.length > gi.length && ai.startsWith(gi)) { const cut = ai.length - gi.length; rep = lines.map((l) => (indentOf(l).length >= cut ? l.slice(cut) : l.trimStart())).join('\n'); }
    else rep = lines.join('\n');
  }
  return { ok: true, content: content.slice(0, f.start) + rep + content.slice(f.end), strategy: f.strategy, count: f.count, message: f.count > 1 ? 'matched ' + f.count + ' places; changed the first' : undefined };
}

/* ----- review rows (unified view with collapsed context) ----- */
export interface Row { t: ' ' | '-' | '+' | '…'; text: string; a?: number; b?: number; skipped?: number }
export interface DiffStat { add: number; del: number }

export function diffRows(a: string, b: string, context = 3): { rows: Row[]; stat: DiffStat } {
  const la = splitLines(a), lb = splitLines(b), r = diffLines(a, b);
  const rows: Row[] = [], stat = { add: 0, del: 0 };
  let i = 0, j = 0;
  r.forEach(([op, n], idx) => {
    if (op === EQ) {
      const head = idx === 0 ? 0 : Math.min(context, n), tail = idx === r.length - 1 ? 0 : Math.min(context, n - head);
      for (let k = 0; k < head; k++) rows.push({ t: ' ', text: la[i + k], a: i + k + 1, b: j + k + 1 });
      if (n - head - tail > 0) rows.push({ t: '…', text: '', skipped: n - head - tail });
      for (let k = n - tail; k < n; k++) rows.push({ t: ' ', text: la[i + k], a: i + k + 1, b: j + k + 1 });
      i += n; j += n;
    } else if (op === DEL) { for (let k = 0; k < n; k++) rows.push({ t: '-', text: la[i + k], a: i + k + 1 }); i += n; stat.del += n; }
    else { for (let k = 0; k < n; k++) rows.push({ t: '+', text: lb[j + k], b: j + k + 1 }); j += n; stat.add += n; }
  });
  return { rows, stat };
}
