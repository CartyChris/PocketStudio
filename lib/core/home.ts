/* What the first screen decides without a browser: what kind of thing a project is, which projects show in what
   order, the cover of a project that has no picture yet, and how the templates are grouped. */
import type { FileMap } from './paths';

export const HOME_KEY = 'pf.home.v1';
export const TOOLS_FROM = 5;             // search, sort and filter appear with this many projects
export const FIRST = 6;                  // so many show under the last project, the rest after "Show all"

/* ----- what a project is ----- */
export type Kind = 'web' | 'game' | 'console' | 'python' | 'other';
export const KINDS: readonly [Kind, string][] = [['web', 'Web app'], ['game', 'Web game'], ['console', 'Console game'], ['python', 'Python'], ['other', 'Other']];
export const kindName = (k: Kind | undefined): string => (KINDS.find(([id]) => id === k) || KINDS[4])[1];

/** Short names, by the ids of the example games, of rom.json and of the emulators. */
export const SYSTEMS: Record<string, string> = {
  snes: 'SNES', genesis: 'Genesis', segaMD: 'Genesis', nes: 'NES', gbc: 'Game Boy Color', gb: 'Game Boy', gba: 'Game Boy Advance', nds: 'Nintendo DS',
  ps1: 'PlayStation', psx: 'PlayStation', n64: 'N64', sms: 'Master System', segaMS: 'Master System', gg: 'Game Gear', segaGG: 'Game Gear',
  pce: 'PC Engine', lynx: 'Lynx', a7800: 'Atari 7800', atari7800: 'Atari 7800', a26: 'Atari 2600', atari2600: 'Atari 2600'
};

/** A page counts as a game when it draws every frame, listens to the player and talks about playing. Reads at most `room` characters. */
function playsLikeAGame(files: FileMap, room = 240000): boolean {
  const names = Object.keys(files); if (names.some((n) => /\.(pck|unityweb)$/i.test(n))) return true;
  let draws = false, listens = false, plays = false;
  for (const n of names) {
    const t = files[n]; if (typeof t !== 'string' || !/\.(html?|m?js|jsx|tsx?)$/i.test(n) || (room -= t.length) < 0) continue;
    draws ||= /requestAnimationFrame/.test(t); listens ||= /keydown|pointerdown|touchstart/.test(t); plays ||= /\b(score|lives|enem(y|ies)|player|game ?over|high-?score)\b/i.test(t);
    if (draws && listens && plays) return true;
  }
  return false;
}
/** `target` is what lib/preview/runtimes.ts detectTarget says about the files. */
export function kindOf(files: FileMap, target: { kind: string; system?: string }): { kind: Kind; system?: string } {
  if (target.kind === 'emulator') {
    let id = target.system; const rom = files['rom.json'];
    if (!id && typeof rom === 'string') try { const s = (JSON.parse(rom) as { system?: unknown } | null)?.system; if (typeof s === 'string') id = s; } catch { /* a half-typed rom.json */ }
    return { kind: 'console', system: id && Object.hasOwn(SYSTEMS, id) ? SYSTEMS[id] : undefined };
  }
  if (target.kind === 'python') return { kind: 'python' };
  if (target.kind === 'web' || target.kind === 'app') return { kind: playsLikeAGame(files) ? 'game' : 'web' };
  return { kind: 'other' };
}

/* ----- finding and ordering ----- */
export const SORTS = [['changed', 'Last changed'], ['name', 'Name'], ['size', 'Largest first'], ['kind', 'Kind']] as const;
export type Sort = typeof SORTS[number][0];
export interface HomePrefs { sort: Sort; kind: Kind | 'all'; pins: string[]; /** The welcome was closed for good. */ welcomed: boolean }
export const HOME_DEFAULTS: HomePrefs = { sort: 'changed', kind: 'all', pins: [], welcomed: false };
/** Whatever was stored, as settings that make sense. */
export function cleanHome(v: unknown): HomePrefs {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof HomePrefs, unknown>>;
  return {
    sort: SORTS.find(([id]) => id === o.sort)?.[0] ?? 'changed', kind: KINDS.find(([id]) => id === o.kind)?.[0] ?? 'all',
    pins: Array.isArray(o.pins) ? [...new Set(o.pins.filter((x): x is string => typeof x === 'string' && x.length <= 80))].slice(0, 500) : [], welcomed: o.welcomed === true
  };
}
export const togglePin = (pins: string[], id: string): string[] => (pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id]);

export interface HomeItem { id: string; name: string; updatedAt: number; bytes: number; kind?: Kind; system?: string }
/** The projects that match, in the chosen order, pinned ones first. */
export function arrange<T extends HomeItem>(list: readonly T[], o: { q?: string; sort: Sort; kind: Kind | 'all'; pins: readonly string[] }): T[] {
  const words = (o.q || '').toLowerCase().split(/\s+/).filter(Boolean), pinned = new Set(o.pins), rank = (p: T) => KINDS.findIndex(([k]) => k === (p.kind || 'other'));
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }), byTime = (a: T, b: T) => b.updatedAt - a.updatedAt;
  const order: Record<Sort, (a: T, b: T) => number> = { changed: byTime, name: byName, size: (a, b) => b.bytes - a.bytes || byTime(a, b), kind: (a, b) => rank(a) - rank(b) || (a.system || '').localeCompare(b.system || '') || byName(a, b) };
  return list.filter((p) => {
    if (o.kind !== 'all' && (p.kind || 'other') !== o.kind) return false;
    const t = (p.name + ' ' + kindName(p.kind) + ' ' + (p.system || '')).toLowerCase(); return words.every((w) => t.includes(w));
  }).sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)) || order[o.sort](a, b));
}
export const kindsIn = (list: readonly HomeItem[]): Kind[] => KINDS.map(([k]) => k).filter((k) => list.some((p) => (p.kind || 'other') === k));

/* ----- covers ----- */
/** A picture for a project without one: a small mirrored figure on a quiet colour. The same name and kind always give the same cover. */
export function cover(name: string, kind: Kind = 'other'): { bg: string; fg: string; cells: [number, number][] } {
  let h = 2166136261; for (const c of kind + ':' + name.trim().toLowerCase()) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  const next = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return h >>> 0; };
  next(); const hue = next() % 360, cells: [number, number][] = [];
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (next() % 100 < 52 || (x === 2 && y === 2)) { cells.push([x, y]); if (x < 2) cells.push([4 - x, y]); }
  return { bg: `hsl(${hue} 32% 24%)`, fg: `hsl(${hue} 52% 72%)`, cells };
}

/* ----- templates ----- */
export type TplGroup = 'games' | 'apps' | 'learn' | 'console';
export const TPL_GROUPS: readonly [TplGroup, string][] = [['games', 'Games'], ['apps', 'Apps'], ['learn', 'Learn'], ['console', 'Console']];
/** By tag, so a new template finds its place by itself. */
export function groupOf(tags: readonly string[]): TplGroup {
  const has = (...l: string[]) => l.some((t) => tags.includes(t));
  return has('Make a ROM', 'Emulator', 'Emulators') ? 'console' : has('Canvas', 'Game loop', 'Levels', 'Game') ? 'games' : has('Python', 'WASM', 'Modules', 'WebGL') ? 'learn' : 'apps';
}

/** Whether the last backup holds this project as it is now. */
export function backupLine(p: { createdAt?: number; updatedAt: number }, last: number): 'never' | 'before' | 'current' {
  return !last || last < (p.createdAt || p.updatedAt) ? 'never' : last < p.updatedAt ? 'before' : 'current';
}
