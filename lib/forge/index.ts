/* ROM Forge: builds a real, playable cartridge image from the files of a project.
   A project says what to build in rom.json:  { "system": "gba", "title": "My Game" }  */
import { buildArm } from './arm';
import { buildCart, type CartSystem } from './cart';
import type { KitProject, KitSystem } from './kits';
import { BuildError, fail, type AssetLoader, type BuiltRom } from './types';

export { BuildError } from './types';
export type { AssetLoader, BuildIssue, BuiltRom } from './types';

export const MANIFEST = 'rom.json';
export type ForgeSystem = 'gba' | 'nds' | CartSystem | KitSystem;
/** `asm`: our own assembler builds .asm projects at once. `c`: a downloaded compiler builds C projects (lib/forge/kits). */
export const FORGE_SYSTEMS: { id: ForgeSystem; name: string; ext: string; language: string; c?: boolean; asm?: boolean }[] = [
  { id: 'gba', name: 'Game Boy Advance', ext: '.gba', language: 'C', c: true },
  { id: 'nds', name: 'Nintendo DS', ext: '.nds', language: 'C', c: true },
  { id: 'gbc', name: 'Game Boy Color', ext: '.gbc', language: 'C or SM83 assembly', c: true, asm: true },
  { id: 'gb', name: 'Game Boy', ext: '.gb', language: 'C or SM83 assembly', c: true, asm: true },
  { id: 'nes', name: 'NES / Famicom', ext: '.nes', language: 'C or 6502 assembly', c: true, asm: true },
  { id: 'snes', name: 'Super Nintendo', ext: '.sfc', language: 'C', c: true },
  { id: 'genesis', name: 'Genesis / Mega Drive', ext: '.gen', language: 'C', c: true },
  { id: 'n64', name: 'Nintendo 64', ext: '.z64', language: 'C', c: true },
  { id: 'ps1', name: 'PlayStation', ext: '.exe', language: 'C', c: true },
  { id: 'sms', name: 'Master System', ext: '.sms', language: 'C or Z80 assembly', c: true, asm: true },
  { id: 'gg', name: 'Game Gear', ext: '.gg', language: 'C or Z80 assembly', c: true, asm: true },
  { id: 'pce', name: 'PC Engine / TurboGrafx-16', ext: '.pce', language: 'C', c: true },
  { id: 'lynx', name: 'Atari Lynx', ext: '.lnx', language: 'C', c: true },
  { id: 'a7800', name: 'Atari 7800', ext: '.a78', language: 'C', c: true },
  { id: 'a26', name: 'Atari 2600', ext: '.a26', language: '6502 assembly', asm: true }
];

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
