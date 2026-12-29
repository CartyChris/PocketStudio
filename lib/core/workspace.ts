/* The arrangement of the studio on this device: how wide the panes are, which files are open and where the cursor was.
   Pure logic only; lib/studio/workspace.ts keeps it in localStorage. */

export type Only = 'both' | 'main' | 'preview';
/** Line, column and scroll offset. */
export type Place = [number, number, number];
export interface ProjectSpace { tabs: string[]; closed: string[]; pos: Record<string, Place> }
export interface Workspace {
  /** Width of the left pane in percent, per view. */ split: { code: number; ai: number };
  /** Width of the AI column when three panes show. */ third: number; three: boolean;
  only: { code: Only; ai: Only };
  /** The files column beside the editor. */ files: boolean;
  projects: Record<string, ProjectSpace>;
}

export const EMPTY: Workspace = { split: { code: 50, ai: 40 }, third: 26, three: false, only: { code: 'both', ai: 'both' }, files: true, projects: {} };
export const NO_SPACE: ProjectSpace = { tabs: [], closed: [], pos: {} };
export const MAX_TABS = 30, MAX_PROJECTS = 30, MAX_PLACES = 200;
/** Smallest pane widths in pixels. app/globals.css has the same numbers. */
export const MIN = { code: 360, files: 240, ai: 380, preview: 320, third: 340 };
export const WIDE = 1000, FILES_FROM = 1400, THREE_FROM = 1700;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const pct = (v: unknown, d: number) => (typeof v === 'number' && v >= 10 && v <= 90 ? v : d);
const words = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 260))].slice(0, max) : []);
const only = (v: unknown): Only => (v === 'main' || v === 'preview' ? v : 'both');

export function sanitizeWorkspace(raw: unknown): Workspace {
  const o = obj(raw), split = obj(o.split), on = obj(o.only), projects: Record<string, ProjectSpace> = {};
  for (const [id, v] of Object.entries(obj(o.projects)).slice(-MAX_PROJECTS)) {
    if (!v || typeof v !== 'object') continue;
    const p = obj(v), pos: Record<string, Place> = {};
    for (const [f, at] of Object.entries(obj(p.pos)).slice(-MAX_PLACES)) {
      if (Array.isArray(at) && at.length === 3 && at.every((n) => typeof n === 'number' && Number.isFinite(n))) pos[f] = [Math.max(1, at[0]), Math.max(1, at[1]), Math.max(0, at[2])];
    }
    projects[id] = { tabs: words(p.tabs, MAX_TABS), closed: words(p.closed, 500), pos };
  }
  return {
    split: { code: pct(split.code, EMPTY.split.code), ai: pct(split.ai, EMPTY.split.ai) }, third: pct(o.third, EMPTY.third), three: o.three === true,
    only: { code: only(on.code), ai: only(on.ai) }, files: o.files !== false, projects
  };
}

/* ----- divider ----- */
/** The lowest and highest percentage that leave `a` pixels on the left and `b` on the right. */
export function splitLimits(total: number, a: number, b: number): [number, number] {
  if (!total) return [20, 80];
  const lo = 100 * a / total, hi = 100 - 100 * b / total;
  return lo <= hi ? [lo, hi] : [100 * a / (a + b), 100 * a / (a + b)];
}
export const clampTo = (v: number, [lo, hi]: [number, number]): number => Math.min(hi, Math.max(lo, v));
/** Where a key moves the divider; null: not a key for it. */
export function splitKey(key: string, big: boolean, at: number, limits: [number, number]): number | null {
  const step = big ? 10 : 2;
  const to = key === 'ArrowLeft' ? at - step : key === 'ArrowRight' ? at + step : key === 'Home' ? limits[0] : key === 'End' ? limits[1] : null;
  return to === null ? null : clampTo(to, limits);
}

/* ----- tabs ----- */
/** Adds a file next to the one that was active. With too many open, the ones furthest left give way. */
export function openTab(tabs: string[], file: string, active: string | null): string[] {
  if (tabs.includes(file)) return tabs;
  const at = active ? tabs.indexOf(active) : -1, out = tabs.slice();
  out.splice(at < 0 ? out.length : at + 1, 0, file);
  while (out.length > MAX_TABS) out.splice(out.findIndex((t) => t !== file && t !== active), 1);
  return out;
}
/** Closes a tab. When it was the active one, its right (else left) neighbour is next. */
export function closeTab(tabs: string[], file: string, active: string | null): { tabs: string[]; file: string | null } {
  const i = tabs.indexOf(file), left = tabs.filter((t) => t !== file);
  return { tabs: left, file: file !== active ? active : left[Math.min(Math.max(i, 0), left.length - 1)] ?? null };
}
export function moveTab(tabs: string[], file: string, to: number): string[] {
  if (!tabs.includes(file)) return tabs;
  const out = tabs.filter((t) => t !== file);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, file);
  return out;
}
export function nextTab(tabs: string[], active: string | null, by: 1 | -1): string | null {
  if (!tabs.length) return null;
  const i = active ? tabs.indexOf(active) : -1;
  return tabs[i < 0 ? 0 : (i + by + tabs.length) % tabs.length];
}
/** Open tabs and cursor places move along with renamed files. */
export function followMoves(p: ProjectSpace, moves: [string, string][]): ProjectSpace {
  const to = new Map(moves), at = (f: string) => to.get(f) ?? f;
  return { ...p, tabs: [...new Set(p.tabs.map(at))], pos: Object.fromEntries(Object.entries(p.pos).map(([f, v]) => [at(f), v])) };
}
