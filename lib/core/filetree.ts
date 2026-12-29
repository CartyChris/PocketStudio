/* The project's flat list of paths as folders: rows for the file list, and what a move or a rename does to the paths. */
import { baseName, dirOf, sortPaths, type FileMap } from './paths';

/** A line of the file list. Folder paths end with a slash. */
export interface Row { path: string; dir: boolean; depth: number; open: boolean; /** Files inside a folder. */ count: number }

const byName = (a: string, b: string) => a.localeCompare(b);

/** Each folder's files before its subfolders; index.html first at the root. A folder with only one subfolder shares its line. */
export function treeRows(paths: string[], closed: Iterable<string>): Row[] {
  const shut = new Set(closed), files = new Map<string, string[]>(), subs = new Map<string, Set<string>>(), count = new Map<string, number>();
  for (const p of paths) {
    const d = dirOf(p); files.set(d, [...(files.get(d) || []), p]);
    for (let at = d; at; at = dirOf(at.slice(0, -1))) { const up = dirOf(at.slice(0, -1)); subs.set(up, (subs.get(up) || new Set()).add(at)); count.set(at, (count.get(at) || 0) + 1); }
  }
  const out: Row[] = [];
  const walk = (dir: string, depth: number) => {
    for (const p of dir ? (files.get(dir) || []).sort(byName) : sortPaths(files.get('') || [])) out.push({ path: p, dir: false, depth, open: false, count: 0 });
    for (let d of [...(subs.get(dir) || [])].sort(byName)) {
      while (!files.get(d) && subs.get(d)?.size === 1) d = [...subs.get(d)!][0];
      const open = !shut.has(d);
      out.push({ path: d, dir: true, depth, open, count: count.get(d) || 0 });
      if (open) walk(d, depth + 1);
    }
  };
  walk('', 0);
  return out;
}
/** Every folder there is, the project itself ('') first. */
export function foldersOf(paths: string[]): string[] {
  const s = new Set(['']);
  for (const p of paths) for (let d = dirOf(p); d; d = dirOf(d.slice(0, -1))) s.add(d);
  return [...s].sort(byName);
}
/** The files behind a selection of files and folders. */
export function expand(paths: string[], picked: Iterable<string>): string[] {
  const all = [...picked];
  return paths.filter((p) => all.some((x) => x === p || (x.endsWith('/') && p.startsWith(x))));
}

export interface Moves { moves: [string, string][]; /** Names that are in use already; those files stay where they are. */ taken: string[] }
function check(paths: string[], list: [string, string][]): Moves {
  const going = new Set(list.map(([f]) => f)), used = new Set(paths.filter((p) => !going.has(p))), out: Moves = { moves: [], taken: [] };
  for (const [from, to] of list) { if (from === to) { used.add(to); continue; } if (used.has(to)) { out.taken.push(to); used.add(from); continue; } used.add(to); out.moves.push([from, to]); }
  return out;
}
/** Moves files and folders into a folder ('' is the project itself). */
export function movesInto(paths: string[], picked: string[], dir: string): Moves {
  const list = new Map<string, string>();
  for (const x of picked) {
    if (!x.endsWith('/')) { list.set(x, dir + baseName(x)); continue; }
    if (dir.startsWith(x)) continue;
    const up = dirOf(x.slice(0, -1));
    for (const p of paths) if (p.startsWith(x)) list.set(p, dir + p.slice(up.length));
  }
  return check(paths, [...list]);
}
/** A file or a folder gets a new path. */
export function renameMoves(paths: string[], from: string, to: string): Moves {
  return check(paths, from.endsWith('/') ? paths.filter((p) => p.startsWith(from)).map((p) => [p, to + p.slice(from.length)]) : [[from, to]]);
}
/** Puts what an import added or replaced (`after`, made from `before`) onto the files as they are now, so edits made meanwhile stay. */
export function onto(now: FileMap, before: FileMap, after: FileMap): FileMap {
  const out = { ...now }; for (const k in after) if (after[k] !== before[k]) out[k] = after[k];
  return out;
}
export function copyName(path: string, paths: string[]): string {
  const name = baseName(path), dot = name.lastIndexOf('.'), stem = dirOf(path) + (dot > 0 ? name.slice(0, dot) : name), ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 1; ; i++) { const to = stem + ' copy' + (i > 1 ? ' ' + i : '') + ext; if (!paths.includes(to)) return to; }
}
