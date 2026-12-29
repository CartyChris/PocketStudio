/* The studio's half of the console and network list: checks what the page sent, turns values into text, joins repeated
   lines, filters, and explains failed requests in plain words. No DOM, no React. */

export type Level = 'log' | 'warn' | 'error' | 'result' | 'info' | 'debug';
export interface Loc { file: string; line: number; col: number }
/** A logged value: s text, p plain value, f function, e error, x element, c only a caption, o object, a list. */
export interface LogNode { t: 's' | 'p' | 'f' | 'e' | 'x' | 'c' | 'o' | 'a'; v: string; e?: [string, LogNode][]; /** Entries not sent. */ m?: number; /** No space before it. */ j?: boolean; css?: Record<string, string> }
export interface LogEntry {
  level: Level; text: string; loc: Loc | null; at: number;
  id?: number; /** How often it came in a row. */ n?: number; parts?: LogNode[]; /** How many groups it is inside. */ group?: number;
  kind?: 'group' | 'table'; shut?: boolean; table?: { head: string[]; rows: string[][] }; /** An error the page did not catch. */ uncaught?: boolean;
}

const LEVELS: readonly Level[] = ['log', 'warn', 'error', 'result', 'info', 'debug'];
const str = (v: unknown, n: number) => (typeof v === 'string' ? (v.length > n ? v.slice(0, n) + '…' : v) : '');
const int = (v: unknown, max: number) => { const n = Math.floor(Number(v)); return n > 0 ? Math.min(n, max) : 0; };

/** Only harmless text styling from %c, never addresses, sizes or positions. */
export function cleanCss(css: unknown): Record<string, string> | undefined {
  const out: Record<string, string> = {}, names: Record<string, string> = { color: 'color', 'background-color': 'backgroundColor', background: 'backgroundColor', 'font-weight': 'fontWeight', 'font-style': 'fontStyle', 'text-decoration': 'textDecoration' };
  for (const rule of str(css, 300).split(';')) {
    const at = rule.indexOf(':'), key = names[rule.slice(0, at).trim().toLowerCase()], v = rule.slice(at + 1).trim();
    if (at > 0 && key && /^(#[0-9a-f]{3,8}|[a-z -]{2,30}|\d{3}|(rgb|hsl)a?\([\d.,%/ deg]+\))$/i.test(v)) out[key] = v;
  }
  return Object.keys(out).length ? out : undefined;
}
export function cleanNode(d: unknown, deep = 6, left = { n: 600 }): LogNode {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
  const t = (['s', 'p', 'f', 'e', 'x', 'c', 'o', 'a'] as const).find((x) => x === o.t) || 'c';
  const n: LogNode = { t, v: str(o.v, t === 's' || t === 'e' ? 8000 : 400) };
  if (o.j) n.j = true;
  const css = o.css ? cleanCss(o.css) : undefined; if (css) n.css = css;
  if (Array.isArray(o.e) && deep > 0) { n.e = []; for (const p of o.e.slice(0, 60)) { if (left.n-- <= 0) break; if (Array.isArray(p)) n.e.push([str(p[0], 100), cleanNode(p[1], deep - 1, left)]); } }
  if (o.m) n.m = int(o.m, 1e12);
  return n;
}
/** One value on one line, much like JSON. */
export function nodeText(n: LogNode, top = true, room = 2000): string {
  if (n.t === 's') return top ? n.v : JSON.stringify(n.v);
  if (n.t === 'f') return 'function ' + n.v;
  if (n.t !== 'o' && n.t !== 'a') return n.v + (n.t === 'e' && n.e?.length ? '\n' + n.e.map(([k, v]) => k + ': ' + nodeText(v)).join('\n') : '');
  let out = '', cut = !!n.m;
  for (const [k, v] of n.e || []) { const s = (n.t === 'a' ? '' : (/^[\w$]+$/.test(k) ? '"' + k + '"' : k.startsWith('"') ? k : JSON.stringify(k)) + ':') + nodeText(v, false, room / 2); if (out.length + s.length > room) { cut = true; break; } out += (out ? ',' : '') + s; }
  const body = out + (cut ? (out ? ',' : '') + '…' : ''), name = /^(Object|Array\(\d+\))$/.test(n.v) ? '' : n.v + ' ';
  return name + (n.t === 'a' ? '[' + body + ']' : '{' + body + '}');
}
export const partsText = (parts: LogNode[]) => parts.map((p, i) => (i && !p.j ? ' ' : '') + nodeText(p)).join('').slice(0, 8000);

/** Checks one console message from the page. `locOf` maps a place to the user's file, or refuses it. */
export function cleanLog(d: unknown, at: number, locOf: (file: unknown, line: unknown, col: unknown) => Loc | null): LogEntry | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>, level = LEVELS.find((l) => l === o.l);
  if (!level || !Array.isArray(o.p)) return null;
  const left = { n: 600 }, parts = o.p.slice(0, 60).map((p) => cleanNode(p, 6, left)), place = Array.isArray(o.at) ? o.at : [];
  // Error stacks name our own copies of the scripts ("pf:@inline/1.js:6:15"): show the file and line the person wrote.
  for (const p of parts) if (p.t === 'e') p.v = p.v.replace(/pf:([^\s:()]+):(\d+):(\d+)/g, (all, f, l, c) => { const at = locOf(f, Number(l), Number(c)); return at ? at.file + ':' + at.line + ':' + at.col : all; });
  const e: LogEntry = { level, text: partsText(parts), loc: place.length ? locOf(place[0], place[1], place[2]) : null, at };
  if (parts.some((p) => p.t !== 's' || p.css)) e.parts = parts;
  if (int(o.n, 1e9) > 1) e.n = int(o.n, 1e9);
  if (int(o.g, 20)) e.group = int(o.g, 20);
  if (o.x) e.uncaught = true;
  const tb = o.tb as { h?: unknown; r?: unknown } | undefined;
  if (o.k === 'group') { e.kind = 'group'; if (o.shut) e.shut = true; }
  else if (o.k === 'table' && tb && Array.isArray(tb.h) && Array.isArray(tb.r)) {
    const head = tb.h.slice(0, 14).map((c) => str(c, 80));
    e.kind = 'table'; e.table = { head, rows: tb.r.slice(0, 100).map((r) => head.map((_h, i) => str(Array.isArray(r) ? r[i] : '', 100))) };
    e.text = [head, ...e.table.rows].map((r) => r.join('\t')).join('\n');
  }
  return e;
}

const same = (a: LogEntry, b: LogEntry) => a.level === b.level && a.text === b.text && !a.kind && !b.kind && (a.group || 0) === (b.group || 0) && a.loc?.file === b.loc?.file && a.loc?.line === b.loc?.line;
let nextId = 1;
/** Adds messages to the list: repeated ones are counted, and only the newest `max` stay. */
export function addLogs(list: LogEntry[], add: LogEntry[], max = 500): LogEntry[] {
  const out = list.slice();
  for (const e of add) { const last = out[out.length - 1]; if (last && same(last, e)) out[out.length - 1] = { ...last, n: (last.n || 1) + (e.n || 1), at: e.at }; else out.push({ ...e, id: nextId++ }); }
  return out.length > max ? out.slice(-Math.floor(max * 0.8)) : out;
}

export type Filter = 'all' | 'error' | 'warn' | 'log' | 'debug';
export const filterOf = (l: Level): Exclude<Filter, 'all'> => (l === 'error' || l === 'warn' || l === 'debug' ? l : 'log');
export function countLogs(list: LogEntry[]): Record<Filter, number> {
  const c: Record<Filter, number> = { all: 0, error: 0, warn: 0, log: 0, debug: 0 };
  for (const e of list) { c.all += e.n || 1; c[filterOf(e.level)] += e.n || 1; }
  return c;
}
/** What to show: the chosen level, the search words, and nothing inside a closed group (a search looks inside). */
export function shownLogs(list: LogEntry[], level: Filter, find: string, closed: (e: LogEntry) => boolean): LogEntry[] {
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean), plain = level === 'all' && !words.length;
  let hide = Infinity;
  return list.filter((e) => {
    const g = e.group || 0;
    if (plain) { if (g > hide) return false; hide = e.kind === 'group' && closed(e) ? g : Infinity; return true; }
    if (level !== 'all' && filterOf(e.level) !== level) return false;
    const hay = (e.text + ' ' + (e.loc ? e.loc.file + ':' + e.loc.line : '')).toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
export const copyLogs = (list: LogEntry[]) => list.map((e) => '  '.repeat(e.group || 0) + (e.level === 'log' ? '' : e.level + ': ') + e.text + (e.n && e.n > 1 ? ' (' + e.n + ' times)' : '') + (e.loc ? ' [' + e.loc.file + ':' + e.loc.line + ']' : '')).join('\n');

/* ----- network ----- */
export interface NetEntry { id: number; method: string; url: string; /** Project file, a project address with no file, or outside. */ own: 'file' | 'missing' | 'outside'; via: string; status: number; ok: boolean | null; ms: number; bytes: number; note: string }

/** Removes sign-in details and secrets from an address before it is kept or shown. */
export function cleanUrl(url: string): string {
  let u = url.replace(/#[\s\S]*$/, '').replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/?@]*@/i, '$1');
  u = u.replace(/([?&;])([^=&;]*)=([^&;]*)/g, (all, sep, k, v) => (v && (/key|token|secret|pass|pwd|auth|sig|code|session|jwt|credential|api/i.test(k.replace(/keywords?|keyboard/i, '')) || /^[\w-]{40,}$/.test(v)) ? sep + k + '=•••' : all));
  return u.length > 400 ? u.slice(0, 400) + '…' : u;
}
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
/** The project file someone most likely meant. */
export function didYouMean(path: string, files: string[]): string {
  const want = path.replace(/[?#].*$/, '').replace(/^\/+/, '').slice(0, 200).toLowerCase(), base = want.split('/').pop() || '';
  if (!base) return '';
  let best = '', score = Infinity;
  for (const f of files.slice(0, 5000)) {
    const low = f.toLowerCase(), name = low.split('/').pop()!;
    if (Math.abs(name.length - base.length) > 4) continue;
    const s = low === want ? 0 : name === base ? 1 + distance(low, want) / 100 : 2 + distance(name, base);
    if (s < score) { score = s; best = f; }
  }
  return score <= 2 + Math.max(1, Math.floor(base.length / 4)) ? best : '';
}
export function cleanNet(d: unknown, id: number, files: string[]): NetEntry | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>; if (typeof o.u !== 'string' || !/^[A-Z]{1,10}$/.test(String(o.m))) return null;
  const own = o.own === 1 ? 'file' : o.own === 2 ? 'missing' : 'outside', url = cleanUrl(o.u.slice(0, 4000)) || '/', raw = Number(o.s) || 0, num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  const e: NetEntry = { id, method: String(o.m), url, own, via: str(o.via, 12).replace(/[^\w-]/g, ''), status: raw > 0 && raw < 1000 ? Math.floor(raw) : 0, ok: null, ms: num(o.ms), bytes: num(o.b), note: '' };
  if (own === 'missing') { const hint = didYouMean(url, files); e.ok = false; e.note = 'This file is not in the project.' + (hint ? ' Did you mean ' + hint + '?' : ''); return e; }
  if (raw === -1) { e.note = 'Sent with "no-cors", so the answer cannot be read.'; return e; }
  if (raw === -2) return { ...e, ok: true };
  if (e.status) { e.ok = e.status < 400; if (!e.ok) e.note = STATUS[e.status] || (e.status >= 500 ? 'The other site had a problem of its own.' : 'The other site refused the request.'); return e; }
  e.ok = false;
  e.note = o.why === 'abort' ? 'The page stopped this request.' : o.why === 'timeout' ? 'No answer came in the time the page allowed.' : o.why === 'offline' ? 'This device is offline.'
    : own === 'file' ? 'The file is in the project, but could not be read.' : /^http:/i.test(url) ? 'Not reachable. The address starts with http:, and secure pages may only load https:.' : 'No answer the page may read. The address may be wrong or down, or that site does not allow other pages to use it (CORS).';
  return e;
}
const STATUS: Record<number, string> = {
  400: 'The other site did not understand the request.', 401: 'The other site wants a sign-in or a key.', 403: 'The other site does not allow this.', 404: 'Nothing exists at this address.', 405: 'This address does not accept this method.',
  408: 'The other site gave up waiting.', 413: 'What was sent is too large.', 415: 'The other site does not accept this kind of content.', 422: 'The other site could not use what was sent.', 429: 'Too many requests. Wait a little, then try again.', 503: 'The other site is busy or closed for maintenance.', 504: 'The other site took too long.'
};
export const sizeText = (n: number) => (!n ? '' : n < 1000 ? n + ' B' : n < 1e6 ? (n / 1000).toFixed(n < 1e4 ? 1 : 0) + ' kB' : (n / 1e6).toFixed(1) + ' MB');
export const timeText = (ms: number) => (ms < 1 ? '' : ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s');
