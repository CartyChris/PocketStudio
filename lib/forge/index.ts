/* ROM Forge: builds a real, playable cartridge image from the files of a project.
   A project says what to build in rom.json:  { "system": "gba", "title": "My Game" }  */
import { buildArm } from './arm';
import { buildCart, type CartSystem } from './cart';
import { FORGE_SYSTEMS, type ForgeSystem } from './systems';
import type { KitProject, KitSystem } from './kits';
import { BuildError, fail, type AssetLoader, type BuiltRom } from './types';

export { BuildError } from './types';
export { FORGE_SYSTEMS, type ForgeSystem } from './systems';
export type { AssetLoader, BuildIssue, BuiltRom } from './types';

export const MANIFEST = 'rom.json';
export interface Manifest { system: ForgeSystem; title: string; name: string; entry: string; mirroring?: 'horizontal' | 'vertical'; /** C projects: the files compiled on their own, when the automatic choice is not right. */ sources?: string[] }

export function parseManifest(text: string): Manifest {
  let j: any;
  try { j = JSON.parse(text); } catch (e) { return fail('not valid JSON: ' + (e as Error).message, MANIFEST); }
  const system = String(j?.system || '').toLowerCase() as ForgeSystem;
  if (!FORGE_SYSTEMS.some((s) => s.id === system)) fail('"system" must be one of ' + FORGE_SYSTEMS.map((s) => s.id).join(', '), MANIFEST);
  const title = String(j.title || 'Homebrew').slice(0, 40);
  const name = (String(j.name || title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game').slice(0, 40);
  return { system, title, name, entry: String(j.entry || (FORGE_SYSTEMS.find((s) => s.id === system)!.asm ? 'main.asm' : 'main.c')), ...(Array.isArray(j.sources) ? { sources: j.sources.map(String) } : {}), mirroring: j.mirroring === 'horizontal' ? 'horizontal' : 'vertical' };
}

/** Builds C projects for the consoles in lib/forge/kits; supplied by the host, because it needs downloaded compilers. */
export type KitBuilder = (p: KitProject) => Promise<BuiltRom>;

/** `files` holds the project's text files and any small binaries (for .incbin), keyed by path. */
export async function buildRom(files: Map<string, string | Uint8Array>, load: AssetLoader, kit?: KitBuilder): Promise<BuiltRom> {
  const manifest = files.get(MANIFEST);
  if (typeof manifest !== 'string') fail('the project has no rom.json');
  const m = parseManifest(manifest as string), info = FORGE_SYSTEMS.find((s) => s.id === m.system)!;
  const hasC = [...files.keys()].some((p) => /\.c$/i.test(p));
  if (m.system === 'gba' || m.system === 'nds') {
    const sources = new Map<string, string>();
    for (const [p, v] of files) if (/\.(c|h)$/i.test(p) && typeof v === 'string') sources.set(p, v);
    if (!sources.size) fail('add a main.c with a main() function');
    return buildArm({ system: m.system, title: m.title, name: m.name, sources }, load);
  }
  if (!info.asm || (hasC && !files.has(m.entry))) {
    if (!hasC) fail('add a main.c with a main() function: ' + info.name + ' games are written in C here');
    if (!kit) fail('C for ' + info.name + ' needs the console compilers, which are not available here');
    return kit!({ system: m.system as KitSystem, title: m.title, name: m.name, files, sources: m.sources });
  }
  return buildCart({ system: m.system as CartSystem, title: m.title, name: m.name, entry: m.entry, files, mirroring: m.mirroring });
}
