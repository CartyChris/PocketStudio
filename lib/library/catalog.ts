/* The free games of Discover: library/games.json, made by scripts/make-library.mjs. Every game in it has started, drawn a
   picture and kept running in PocketCore. The games themselves stay with the collections that share them and are fetched
   from there when somebody opens one. */
import { vendorBase } from '../core/env';

export type Kind = 'game' | 'demo' | 'tool' | 'music';
export interface Game {
  id: string; /** Title. */ t: string; /** System, as in lib/emu/systems.ts. */ s: string; /** Game Boy Color. */ c?: 1; /** Kind. */ k: Kind;
  /** Developer. */ d?: string; /** Year. */ y?: number; /** What it is about. */ b?: string; /** Path of the game in its repository. */ p: string; /** Its size in bytes. */ z: number;
  /** Path of a picture. */ i?: string; /** Licence. */ l?: string; /** The makers' page. */ w?: string; /** Source code. */ g?: string; /** Players. */ n?: number; /** One of our picks. */ star?: 1; /** Comes with PocketStudio (scripts/bundle-library.mjs), so it needs no other site. */ have?: 1;
}
interface Source { repo: string; ref: string; name: string; page?: string }
export interface Library { made: string; sources: Record<string, Source>; games: Game[] }

let going: Promise<Library> | null = null, load: () => Promise<Library> = async () => { const r = await fetch(vendorBase() + 'library/games.json'); if (!r.ok) throw new Error('The list of games could not be loaded (' + r.status + ').'); return r.json(); };
/** Tests and the command line read the file themselves. */
export function useLibrary(f: () => Promise<Library>): void { load = f; going = null; }
export const library = (): Promise<Library> => (going ||= load().catch((e) => { going = null; throw e instanceof TypeError ? new Error('The list of games could not be loaded. Check the connection.') : e; }));

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
export const sourceOf = (l: Library, g: Game): Source => l.sources[g.id.slice(0, g.id.indexOf(':'))];
export const fileUrl = (l: Library, g: Game): string => { const s = sourceOf(l, g); return `https://raw.githubusercontent.com/${s.repo}/${s.ref}/${enc(g.p)}`; };
export const pictureUrl = (l: Library, g: Game): string => { const s = sourceOf(l, g); return g.i ? `https://raw.githubusercontent.com/${s.repo}/${s.ref}/${enc(g.i)}` : ''; };
/** A game that comes with PocketStudio: its file and picture as text. */
export async function bundled(g: Game): Promise<{ rom: string; pic: string }> { const r = await fetch(vendorBase() + 'library/bundled/' + g.id.replace(/[^\w-]+/g, '-') + '.json'); if (!r.ok) throw new Error('status ' + r.status); return r.json(); }
/** Where to read more: the collection's page about the game, or its files. */
export const pageUrl = (l: Library, g: Game): string => { const s = sourceOf(l, g); return s.page ? s.page + encodeURIComponent(g.id.slice(g.id.indexOf(':') + 1)) : `https://github.com/${s.repo}/blob/${s.ref}/${enc(g.p)}`; };

export const SYSTEM_NAMES: [string, string][] = [['gba', 'Game Boy Advance'], ['gbc', 'Game Boy Color'], ['gb', 'Game Boy'], ['nes', 'NES'], ['snes', 'SNES'], ['segaMD', 'Genesis'], ['segaMS', 'Master System']];
export const systemKey = (g: Game): string => (g.s === 'gb' && g.c ? 'gbc' : g.s);
export const systemLabel = (g: Game): string => SYSTEM_NAMES.find((s) => s[0] === systemKey(g))?.[1] || g.s;

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
/** Words people use for a console, so "gameboy puzzle" finds Game Boy puzzle games. */
const SAYS: [RegExp, string][] = [[/\b(gba|game ?boy advance|gameboy advance)\b/g, 'gba'], [/\b(gbc|game ?boy colou?r)\b/g, 'gbc'], [/\b(gb|game ?boy|dmg)\b/g, 'gb'], [/\b(snes|super nintendo|super nes|super famicom)\b/g, 'snes'], [/\b(nes|famicom)\b/g, 'nes'], [/\b(genesis|mega ?drive|md)\b/g, 'segaMD'], [/\b(master system|sms)\b/g, 'segaMS']];
/** Everyday words that describe no game. */
const FILLER = new Set('a an the for of to in on with and or me my some any good best great fun free cool nice find show get want play game games rom roms homebrew download that like please can you something new'.split(' '));
export interface Ask { /** Only games that come with PocketStudio. */ have?: boolean; q?: string; system?: string; kind?: Kind | ''; sort?: 'best' | 'new' | 'name' | 'small'; two?: boolean; code?: boolean }

export function readAsk(text: string): { words: string[]; systems: string[] } {
  let t = ' ' + norm(text).replace(/[^a-z0-9+' -]/g, ' ') + ' '; const systems: string[] = [];
  for (const [re, id] of SAYS) if (t.search(re) >= 0) { systems.push(id); t = t.replace(re, ' '); }
  return { words: t.split(/[\s-]+/).filter((w) => w.length > 1 && !FILLER.has(w)), systems };
}
/** Related words: people say one, the makers wrote another. */
const ALSO: Record<string, string[]> = { shooter: ['shmup', 'shoot'], shmup: ['shooter', 'shoot'], platformer: ['platform', 'jump'], racing: ['race', 'racer', 'car'], racer: ['race', 'racing'], scary: ['horror', 'haunted', 'ghost'], horror: ['scary', 'haunted', 'ghost'], rpg: ['role', 'adventure', 'quest'], puzzle: ['puzzler', 'sokoban', 'block'], sports: ['soccer', 'football', 'golf', 'tennis', 'basketball', 'boxing', 'volley'], football: ['soccer', 'footy'], cards: ['card', 'poker', 'solitaire'], fight: ['fighting', 'fighter', 'boxing'], fighting: ['fight', 'fighter'], music: ['synth', 'sound', 'chiptune'], roguelike: ['rogue', 'dungeon'] };
/** Games that fit, best first. With `loose`, a game that fits only some of the words counts too, after the others. */
export function find(l: Library, a: Ask, loose = false): Game[] {
  const { words, systems } = readAsk(a.q || ''), want = a.system ? [a.system] : systems, out: [Game, number][] = [];
  for (const g of l.games) {
    const key = systemKey(g); if (want.length && !want.includes(key) && !(want.includes('gb') && !a.system && key === 'gbc')) continue;
    if (a.kind && g.k !== a.kind) continue; if (a.two && !(g.n && g.n > 1)) continue; if (a.code && !g.g) continue; if (a.have && !g.have) continue;
    const title = norm(g.t), about = norm((g.b || '') + ' ' + (g.d || '')); let score = (g.star ? 3 : 0) + (g.k === 'game' ? 2 : 0) + (g.i ? 1 : 0) + (g.b ? 1 : 0), hit = 0;
    for (const w of words) {
      const near = [w, ...(ALSO[w] || []), ...(w.length > 4 && w.endsWith('s') ? [w.slice(0, -1)] : [])];
      const n = near.reduce((m, x, i) => Math.max(m, (title.startsWith(x) ? 14 : new RegExp('(^|[^a-z0-9])' + x.replace(/[^a-z0-9]/g, '\\$&')).test(title) ? 11 : title.includes(x) && x.length > 3 ? 7 : new RegExp('(^|[^a-z0-9])' + x.replace(/[^a-z0-9]/g, '\\$&')).test(about) ? 5 : 0) - (i ? 2 : 0)), 0);
      if (n) { hit++; score += n; }
    }
    if (words.length && (loose ? !hit : hit < words.length)) continue;
    out.push([g, score + (hit === words.length ? 8 : 0)]);
  }
  const by = a.sort || 'best';
  return out.sort(([x, m], [y, n]) => (by === 'name' ? 0 : by === 'new' ? (y.y || 0) - (x.y || 0) : by === 'small' ? x.z - y.z : n - m) || x.t.localeCompare(y.t)).map((e) => e[0]);
}
export const size = (b: number): string => (b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
