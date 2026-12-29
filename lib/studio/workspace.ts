/* Keeps the arrangement of the studio (lib/core/workspace.ts) in this browser and tells the components about it. */
import { useSyncExternalStore } from 'react';
import { EMPTY, MAX_PLACES, MAX_PROJECTS, NO_SPACE, followMoves, sanitizeWorkspace, type Only, type Place, type ProjectSpace, type Workspace } from '../core/workspace';
import { get } from './state';

const KEY = 'pforge.workspace.v1';
let ws: Workspace = EMPTY, timer: ReturnType<typeof setTimeout> | undefined;
if (typeof window !== 'undefined') {
  try { ws = sanitizeWorkspace(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { /* storage off, or broken data: start fresh */ }
  addEventListener('pagehide', store);
}
const subs = new Set<() => void>();
function store(): void { clearTimeout(timer); timer = undefined; try { localStorage.setItem(KEY, JSON.stringify(ws)); } catch { /* storage off or full: this visit only */ } }

export const space = (): Workspace => ws;
export function setSpace(p: Partial<Workspace>, quiet = false): void {
  ws = { ...ws, ...p };
  if (!quiet) subs.forEach((f) => f());
  timer ??= setTimeout(store, 500);
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** Selectors must return primitives or stable references. */
export function useSpace<T>(sel: (w: Workspace) => T): T { return useSyncExternalStore(subscribe, () => sel(ws), () => sel(EMPTY)); }

/* ----- per project ----- */
export const spaceOf = (id: string | undefined): ProjectSpace => (id && ws.projects[id]) || NO_SPACE;
export function setSpaceOf(id: string, p: Partial<ProjectSpace>, quiet = false): void {
  const rest = { ...ws.projects }, now = spaceOf(id); delete rest[id];
  const old = Object.keys(rest); for (const k of old.slice(0, Math.max(0, old.length - MAX_PROJECTS + 1))) delete rest[k];
  setSpace({ projects: { ...rest, [id]: { ...now, ...p } } }, quiet);                  // last in, last to be dropped
}
export function setPlace(id: string, file: string, at: Place): void {
  const pos = { ...spaceOf(id).pos }; delete pos[file]; pos[file] = at;
  const names = Object.keys(pos); if (names.length > MAX_PLACES) delete pos[names[0]];
  setSpaceOf(id, { pos }, true);
}
export function moveInSpace(moves: [string, string][]): void { const id = get().project?.id; if (id) setSpaceOf(id, followMoves(spaceOf(id), moves)); }
/** After "Delete all data": nothing about the old projects stays. */
export function forgetProjects(): void { setSpace({ projects: {} }); store(); }

/* ----- panes ----- */
/** Which of the two panes shows, for the view that is open. */
export function showOnly(only: Only): void { const v = get().view; if (v === 'code' || v === 'ai') setSpace({ only: { ...ws.only, [v]: only } }); }

const queries = new Map<string, MediaQueryList>();
const mq = (px: number) => { const q = '(min-width: ' + px + 'px)'; let m = queries.get(q); if (!m) { m = matchMedia(q); queries.set(q, m); } return m; };
export function useWide(px: number): boolean {
  return useSyncExternalStore((f) => { const m = mq(px); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => mq(px).matches, () => false);
}
export const isWide = (px: number): boolean => mq(px).matches;
