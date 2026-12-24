/* A compact, factual description of a ROM for the AI: system, header, checksum,
   the text it contains and its colour palettes, each with exact offsets. The AI
   may only aim mod edits at things listed here; lib/emu/mods.ts re-checks them. */
import { baseName, fmtBytes, isBin, type FileMap } from '../core/paths';
import { bgr555, header, identify, scanPalettes, scanStrings, SUPPORTED_FIX, fixChecksum, type SysId } from '../wasm/romlab';
import { byId, systemForPath } from './systems';
import { findMod, modPathFor } from './mods';

export interface RomFacts { path: string; system: string; name: string; size: number; header: [string, string][]; checksum: 'valid' | 'invalid' | 'n/a'; strings: [number, string][]; after: Record<number, string>; palettes: [number, string[]][]; modPath: string; modExists: boolean }

const PAL_SYSTEMS = new Set(['gba', 'nds', 'snes']);
const MAX_SCAN = 64 * 1024 * 1024;

export async function romFacts(files: FileMap, path: string, getBlob: (id: string) => Promise<Blob | undefined>): Promise<RomFacts | null> {
  const e = files[path];
  if (!isBin(e)) return null;
  const blob = await getBlob(e.id);
  if (!blob) return null;
  const bytes = new Uint8Array(await blob.slice(0, MAX_SCAN).arrayBuffer());
  const byExt = systemForPath(path);
  const sniffed = identify(bytes);
  const sys = sniffed !== 'unknown' ? sniffed : byExt && byExt !== 'auto' ? byExt : 'unknown';
  const hdr = sniffed !== 'unknown' ? header(sniffed as SysId, bytes) : [['size', String(e.size)] as [string, string]];
  const checksum = SUPPORTED_FIX.has(sys as SysId) ? (fixChecksum(sys as SysId, bytes).changed ? 'invalid' : 'valid') : 'n/a';
  const dec = new TextDecoder('latin1');
  const strings = scanStrings(bytes, 4, 4000).map(([o, l]) => [o, dec.decode(bytes.subarray(o, o + l))] as [number, string]);
  // Labels ending in ':' (as in "PALETTE:") usually introduce data: show the 16 bytes that follow.
  const after: Record<number, string> = {};
  for (const [o, s] of strings) if (s.endsWith(':')) { const at = o + s.length; after[o] = Array.from(bytes.subarray(at, at + 16), (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' '); }
  const palettes = PAL_SYSTEMS.has(sys) ? scanPalettes(bytes, 200).map((o) => [o, Array.from({ length: 16 }, (_, k) => bgr555(bytes[o + k * 2] | (bytes[o + k * 2 + 1] << 8)))] as [number, string[]]) : [];
  const modPath = findMod(files, path) || modPathFor(path);
  return { path, system: sys, name: byId(sys)?.name || sys, size: e.size, header: hdr, checksum, strings, after, palettes, modPath, modExists: typeof files[modPath] === 'string' };
}

/** Rank text: words with spaces and letters first (menus, dialogue), long code-like runs last. */
function score(s: string): number {
  const letters = (s.match(/[A-Za-z]/g) || []).length, spaces = (s.match(/ /g) || []).length;
  return letters / s.length + Math.min(spaces, 4) * 0.15 - (/[{}<>\\|^~`]/.test(s) ? 0.5 : 0) - (s.length > 80 ? 0.3 : 0);
}

export function factsText(f: RomFacts, budget = 9000): string {
  const hex = (n: number) => '0x' + n.toString(16).padStart(6, '0');
  let t = '# ROM: ' + f.path + ' (' + f.name + ', ' + fmtBytes(f.size) + ')\n';
  t += 'Header: ' + f.header.map(([k, v]) => k + '=' + v).join(', ') + '\nHeader checksum: ' + f.checksum + (f.checksum !== 'n/a' ? ' (repaired automatically after mods)' : '') + '\n';
  t += 'Mod file: ' + f.modPath + (f.modExists ? ' (exists: edit it)' : ' (does not exist yet: create it)') + '\n';
  const best = f.strings.slice().sort((a, b) => score(b[1]) - score(a[1]) || a[0] - b[0]);
  const shown: [number, string][] = [];
  let used = 0;
  for (const s of best) { const line = s[1].slice(0, 120); if (used + line.length + 14 > budget) break; shown.push([s[0], line]); used += line.length + 14; }
  shown.sort((a, b) => a[0] - b[0]);
  t += '\n## Text in the ROM (' + shown.length + ' of ' + f.strings.length + ' runs, offset: "text")\n' + shown.map(([o, s]) => hex(o) + ': ' + JSON.stringify(s) + (f.after[o] ? '  then bytes at ' + hex(o + s.length) + ': ' + f.after[o] : '')).join('\n') + '\n';
  if (f.palettes.length) t += '\n## Colour palettes (BGR555, 16 colours each; index 0 is usually transparent)\n' + f.palettes.slice(0, 24).map(([o, c]) => hex(o) + ': ' + c.join(' ')).join('\n') + '\n';
  return t;
}

/** ROM-like files the AI should know about: the current file first, then the game being previewed. */
export function romCandidates(files: FileMap, current: string | null, page: string): string[] {
  const out: string[] = [];
  const ok = (p: string | null) => !!p && isBin(files[p]) && !!systemForPath(p) && !/(^|\/)(saves|bios|pf-emu)\//.test(p);
  if (ok(current)) out.push(current!);
  if (ok(page) && !out.includes(page)) out.push(page);
  for (const p of Object.keys(files)) if (out.length < 2 && ok(p) && !out.includes(p)) out.push(p);
  return out.slice(0, 2);
}
export const romLabel = (p: string) => baseName(p);
