/* References between project files, so that renaming or moving a file can offer to update the ones that point at it. */
import { dirOf, extOf, relativeFrom, resolveRef, type FileMap } from './paths';

export interface Ref { from: number; to: number; line: number; was: string; now: string }
export interface FileRefs { path: string; refs: Ref[] }

type Kind = 'module' | 'url' | 'page' | 'include';
/** Group 1 is what stands in front of the reference, group 2 the reference. */
const JS: [RegExp, Kind][] = [
  [/(\b(?:from|import)\s*\(?\s*["'])([^"'\n]+)(?=["'])/g, 'module'], [/(\brequire\s*\(\s*["'])([^"'\n]+)(?=["'])/g, 'module'], [/(\bnew\s+URL\(\s*["'])([^"'\n]+)(?=["']\s*,\s*import\.meta)/g, 'url'],
  [/(["'`])([^"'`\n\\$]*\.[A-Za-z0-9]{1,11}(?:[?#][^"'`\n]*)?)(?=["'`])/g, 'page']                                                                  // img.src = 'art/hero.png' counts from the page
];
const CSS: [RegExp, Kind][] = [[/(\burl\(\s*["']?)([^"')\s]+)(?=["']?\s*\))/g, 'url'], [/(@import\s+["'])([^"'\n]+)(?=["'])/g, 'url']];
const HTML: [RegExp, Kind][] = [[/(\s(?:src|href|poster|data|data-src|action|content)\s*=\s*["'])([^"'\n]+)(?=["'])/gi, 'url'], [/(\ssrcset\s*=\s*["'](?:[^"']*,\s*)?)([^"'\s,]+)(?=[^"']*["'])/gi, 'url'], ...CSS, ...JS];
const RULES: Record<string, [RegExp, Kind][]> = {
  html: HTML, htm: HTML, vue: HTML, svelte: HTML, astro: HTML, svg: HTML, css: CSS, scss: CSS, less: CSS, js: JS, mjs: JS, cjs: JS, jsx: JS, ts: JS, mts: JS, cts: JS, tsx: JS,
  md: [[/(\]\()([^)\s]+)(?=[)\s])/g, 'url'], ...HTML.slice(0, 1)]
};
const INCLUDE: [RegExp, Kind][] = [[/(^[ \t]*[#.]?(?:include|incbin|incsrc|import)\s+")([^"\n]+)(?=")/gim, 'include']];
for (const e of ['c', 'h', 'cpp', 'hpp', 'asm', 's', 'inc']) RULES[e] = INCLUDE;
const TRY = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.json', '/index.ts', '/index.tsx', '/index.js'];

/** `files` is the project after the move. Lists every reference that the moves broke, with what it should say now. */
export function findRefs(files: FileMap, moves: [string, string][]): FileRefs[] {
  const to = new Map(moves), was = new Map(moves.map(([a, b]) => [b, a]));
  /** Did this path exist before the move? Then where is it now. */
  const now = (p: string): string | null => to.get(p) ?? (files[p] !== undefined && !was.has(p) ? p : null);
  const out: FileRefs[] = [];
  for (const [path, text] of Object.entries(files)) {
    const rules = RULES[extOf(path)]; if (typeof text !== 'string' || !rules) continue;
    const before = was.get(path) ?? path, refs = new Map<number, Ref>(), seen = new Set<number>();
    for (const [re, kind] of rules) {
      re.lastIndex = 0;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        const at = m.index + m[1].length, ref = m[2];
        for (const [k, r] of /^\ssrcset/i.test(m[1]) ? srcset(text, m.index) : [[at, ref] as const]) {
          if (seen.has(k)) continue;                                                       // the first rule that fits says what kind it is
          seen.add(k);
          const next = follow(r, kind, before, path, now); if (next !== null && next !== r) refs.set(k, { from: k, to: k + r.length, line: 0, was: r, now: next });
        }
      }
    }
    if (!refs.size) continue;
    const list = [...refs.values()].sort((a, b) => a.from - b.from);
    let line = 1, pos = 0; for (const r of list) { for (let i = text.indexOf('\n', pos); i >= 0 && i < r.from; i = text.indexOf('\n', i + 1)) { line++; pos = i + 1; } r.line = line; }
    out.push({ path, refs: list });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** The addresses of a srcset attribute that starts at `at`. */
function srcset(text: string, at: number): (readonly [number, string])[] {
  const m = /^\ssrcset\s*=\s*(["'])([^"']*)/i.exec(text.slice(at, at + 4000)); if (!m) return [];
  const start = at + m[0].length - m[2].length, out: (readonly [number, string])[] = [];
  for (const x of m[2].matchAll(/(?:^|,)\s*([^\s,]+)/g)) out.push([start + x.index! + x[0].length - x[1].length, x[1]]);
  return out;
}

function follow(ref: string, kind: Kind, before: string, path: string, now: (p: string) => string | null): string | null {
  if (kind === 'module' && !/^\.{0,2}\//.test(ref)) return null;                         // a package, not a file
  const from = kind === 'page' ? '' : before, target = resolveRef(from, ref); if (!target) return null;
  let tail = ''; const hit = (kind === 'module' ? TRY : ['']).map((x) => ({ x, p: now(target + x) })).find((r) => r.p !== null); if (!hit) return null;
  if (kind !== 'module') tail = /[?#].*$/.exec(ref)?.[0] || '';
  if (hit.p === target + hit.x && (kind === 'page' || before === path)) return ref;        // neither end moved
  let next = hit.p!;
  if (hit.x) next = next.endsWith(hit.x) ? next.slice(0, -hit.x.length) : hit.x.startsWith('/index') && dirOf(next) === '' ? '' : next.replace(/\.[a-z]+$/, '');
  if (ref.startsWith('/')) next = '/' + next;
  else { if (kind !== 'page') next = relativeFrom(path, next); if ((kind === 'module' || ref.startsWith('./')) && !next.startsWith('.')) next = './' + next; }
  if (/%[0-9a-f]{2}/i.test(ref)) next = encodeURI(next);
  // The same place written another way is not a change.
  return resolveRef(kind === 'page' ? '' : path, next) === resolveRef(kind === 'page' ? '' : path, ref) ? ref : next + tail;
}

export function applyRefs(text: string, refs: Ref[]): string {
  let out = '', last = 0;
  for (const r of refs) { if (text.slice(r.from, r.to) !== r.was) continue; out += text.slice(last, r.from) + r.now; last = r.to; }
  return out + text.slice(last);
}
