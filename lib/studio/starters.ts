// The example games: complete, playable projects in C for each console (vendor/starters, built by scripts/make-starters.mjs).
// People start from them in the gallery; the AI agent lists, reads and copies them.
import { sturdy } from '../core/sturdy';
import { ARTIFACT, vendorBase } from '../core/env';
import { packedFetch } from '../forge/kit-host';
import { FORGE_SYSTEMS } from '../forge/systems';

export interface StarterGame { id: string; title: string; about: string; /** One plain sentence for people. */ blurb?: string; mechanics: string[]; techniques: string[]; shot?: string; fileCount?: number }
export interface StarterSystem { system: string; games: StarterGame[] }
export interface Pack { system: string; licence: string; games: (StarterGame & { files: string[] })[]; files: Record<string, string | { b64: string }>; docs?: Record<string, string> }
export type StarterFiles = Record<string, string | { b64: string }>;

const cache = new Map<string, Promise<unknown>>();
function once<T>(key: string, make: () => Promise<T>): Promise<T> { let p = cache.get(key) as Promise<T> | undefined; if (!p) { p = make(); p.catch(() => cache.delete(key)); cache.set(key, p); } return p; }
export const starterIndex = (): Promise<StarterSystem[]> => once('index', async () => { const r = await sturdy(vendorBase() + 'starters/index.json'); if (!r.ok) throw new Error('The example games could not be loaded (' + r.status + ').'); return r.json() as Promise<StarterSystem[]>; });
export const starterPack = (system: string): Promise<Pack> => once(system, async () => JSON.parse(new TextDecoder().decode(await packedFetch(vendorBase() + 'starters/' + system, '.json', ARTIFACT, 'the example games'))) as Pack);
/** Megabytes a console's compiler takes to download, once: [on a site, in a Claude artifact, which serves no packed files]. Checked by tests/rom/kits.test.mjs. */
export const COMPILER_MB: Record<string, [number, number]> = { nes: [1, 4], pce: [1, 4], lynx: [1, 4], a7800: [1, 4], gb: [1, 4], gbc: [1, 4], sms: [1, 4], gg: [1, 4], snes: [1, 2], genesis: [8, 25], n64: [9, 30], ps1: [9, 27] };
export const compilerMB = (id: string): number => COMPILER_MB[id]?.[ARTIFACT ? 1 : 0] ?? 1;
export const systemName = (id: string): string => FORGE_SYSTEMS.find((s) => s.id === id)?.name || id;

const MIT = `The example game and support files in this project come from romdev (https://github.com/monteslu/romdev).

MIT License. Copyright (c) 2026 Luis Montes

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`;
/** A title the way the games' small fonts can draw it: capitals, digits and spaces, cut between words. */
export function screenTitle(title: string, max = 14): string {
  const t = title.normalize('NFKD').toUpperCase().replace(/['\u2019\u0300-\u036f]/g, '').replace(/[^A-Z0-9 ]+/g, ' ').replace(/ +/g, ' ').trim(); if (t.length <= max) return t;
  const cut = t.slice(0, max + 1).lastIndexOf(' '); return t.slice(0, cut > 3 ? cut : max).trim();
}
/** Every file of a project made from an example, ready to write. */
export const starterFiles = async (system: string, id: string, title?: string): Promise<{ game: StarterGame; files: StarterFiles }> => filesFromPack(await starterPack(system), system, id, title);
export function filesFromPack(p: Pack, system: string, id: string, title?: string): { game: StarterGame; files: StarterFiles } {
  const g = p.games.find((x) => x.id === id); if (!g) throw new Error('There is no ' + id + ' example for ' + systemName(system) + '. Available: ' + p.games.map((x) => x.id).join(', ') + '.');
  const files: StarterFiles = {}; for (const k of g.files) files[k.replace(/#\d+$/, '')] = p.files[k];
  const shown = screenTitle(title || g.title);
  if (shown) for (const [k, v] of Object.entries(files)) if (typeof v === 'string' && /\.[ch]$/.test(k)) files[k] = v.replace(/(#define\s+GAME_TITLE\s+")[^"]*"/, (_m, a) => a + shown + '"').replace(/(\b(?:psx_marquee|n64_logo)\([^"]*")[^"]*"/, (_m, a) => a + shown + '"');
  files['rom.json'] = JSON.stringify({ system, title: title || g.title }, null, 2) + '\n';
  files['README.md'] = `# ${title || g.title}\n\nA complete ${systemName(system)} game in C. Press **Run** in Preview to build and play it.\n\n${g.about}\n\n## Make it yours\n\n- Start in \`${files['game.h'] ? 'game.h' : 'main.c'}\`: names, speeds, goals and scoring.\n- Parts marked HARDWARE IDIOM keep the console happy: change the game around them.\n- Parts marked GAME LOGIC are yours to rewrite.\n- Change one thing, run, look, repeat.\n`;
  files['LICENSE-example.txt'] = MIT + (system === 'genesis' ? '\nGames built from it contain SGDK (https://github.com/Stephane-D/SGDK), Copyright (c) Stephane Dallongeville, under the same MIT terms.\n' : system === 'snes' ? '\nGames built from it contain PVSnesLib (https://github.com/alekmaul/pvsneslib), Copyright (c) 2012-2024 alekmaul, under the same MIT terms.\n' : '');
  return { game: g, files };
}
