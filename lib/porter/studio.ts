// The studio's side of PocketCore: fetches emulators once, makes machines for the AI's test bench, and packs games into
// single HTML files.
import { sturdy } from '../core/sturdy';
import { ARTIFACT } from '../core/env';
import { packedFetch } from '../forge/kit-host';
import { Machine } from '../pocketcore/runtime';
import { coreSystem, coreSystemForFile, type CoreSystem } from '../pocketcore/systems';
import { buildSingleHtml, type SingleOutput } from './single';

const cache = new Map<string, Promise<unknown>>();
function once<T>(key: string, make: () => Promise<T>): Promise<T> { let p = cache.get(key) as Promise<T> | undefined; if (!p) { p = make(); p.catch(() => cache.delete(key)); cache.set(key, p); } return p; }
const text = async (url: string) => { const r = await sturdy(url); if (!r.ok) throw new Error('Could not download part of the player (' + r.status + ').'); return r.text(); };

export const coreBytes = (vendor: string, core: string): Promise<Uint8Array> => once('b:' + core, () => packedFetch(vendor + 'cores/' + core, '.wasm', ARTIFACT, 'the emulator'));
const coreModule = (vendor: string, core: string) => once('m:' + core, async () => WebAssembly.compile((await coreBytes(vendor, core)) as BufferSource));

export async function newMachine(vendor: string, rom: Uint8Array, fileName: string, system?: string): Promise<{ machine: Machine; system: CoreSystem }> {
  const sys = (system && coreSystem(system)) || coreSystemForFile(fileName, rom);
  if (!sys) throw new Error('There is no fast emulator for ' + fileName + '. Use the preview instead.');
  const machine = await Machine.create(await coreModule(vendor, sys.core), { options: sys.options, ramBase: sys.ramBase });
  machine.load(rom, fileName); return { machine, system: sys };
}

export interface PortInput { title: string; fileName: string; rom: Uint8Array; system?: string; save?: Uint8Array; state?: Uint8Array; cheats?: [string, string][]; autoplay?: boolean; studio?: string }
/** One self-contained HTML file with the game, its emulator and touch controls; null when the system has no PocketCore. */
export async function portGame(vendor: string, i: PortInput): Promise<(SingleOutput & { system: CoreSystem }) | null> {
  const sys = (i.system && coreSystem(i.system)) || coreSystemForFile(i.fileName, i.rom); if (!sys) return null;
  const [core, player, licence] = await Promise.all([coreBytes(vendor, sys.core), once('player', () => text(vendor + 'cores/player.js')), once('l:' + sys.core, () => text(vendor + 'cores/' + sys.core + '.license.txt'))]);
  return { ...(await buildSingleHtml({ title: i.title, system: sys.id, rom: i.rom, romName: i.fileName.split('/').pop()!, core, player, licence, save: i.save, state: i.state, cheats: i.cheats, autoplay: i.autoplay, studio: i.studio })), system: sys };
}
/** Emulators whose own licence forbids selling a file that contains them. */
export const NON_COMMERCIAL = ['genesis', 'snes9x'];
