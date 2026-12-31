/* ROM mods as data: mods/<game>.mod.json describes edits that are applied to a
   copy of the ROM each time the game runs. Every edit states what it expects to
   find, so an edit aimed at the wrong place (a typo, or an AI guess) is refused
   instead of corrupting the game. Text files mean the normal AI edit/review
   flow, history and diffs all work on mods. */
import { baseName, type FileMap } from '../core/paths';
import { fixN64 } from '../wasm/n64sum';
import { fixChecksum, SUPPORTED_FIX, toBgr555, bgr555, type SysId } from '../wasm/romlab';
import { baseOf } from './systems';

export type ModOp =
  | { type: 'text'; at?: string | number; find?: string; from?: string; to: string; pad?: string; note?: string }
  | { type: 'bytes'; at: string | number; from: string; to: string; note?: string }
  | { type: 'color'; at: string | number; index?: number; from?: string; to: string; note?: string }
  | { type: 'palette'; at: string | number; from?: string[]; to: string[]; note?: string };
export interface Cheat { desc: string; code: string; enabled?: boolean; verified?: boolean }
export interface ModFile { rom?: string; enabled?: boolean; fixChecksum?: boolean; ops?: ModOp[]; cheats?: Cheat[]; title?: string; notes?: string }

export interface ModResult { bytes: Uint8Array; applied: number; errors: string[]; log: string[]; checksumFixed: boolean }

export const MOD_DIR = 'mods/';
export const modPathFor = (rom: string) => MOD_DIR + baseOf(rom) + '.mod.json';

/** Finds the mod file for a ROM: mods/<base>.mod.json, or any mods/*.mod.json whose "rom" names it. */
export function findMod(files: FileMap, rom: string): string | null {
  const direct = modPathFor(rom);
  if (typeof files[direct] === 'string') return direct;
  for (const p of Object.keys(files)) {
    if (!p.startsWith(MOD_DIR) || !p.endsWith('.mod.json') || typeof files[p] !== 'string') continue;
    try { const j = JSON.parse(files[p] as string); if (j && (j.rom === rom || j.rom === baseName(rom))) return p; } catch { /* reported when run */ }
  }
  return null;
}

export function parseMod(text: string): { mod: ModFile | null; error?: string } {
  try {
    const j = JSON.parse(text);
    if (!j || typeof j !== 'object' || Array.isArray(j)) return { mod: null, error: 'A mod file must be a JSON object.' };
    if (j.ops !== undefined && !Array.isArray(j.ops)) return { mod: null, error: '"ops" must be a list.' };
    if (j.cheats !== undefined && !Array.isArray(j.cheats)) return { mod: null, error: '"cheats" must be a list.' };
    return { mod: j as ModFile };
  } catch (e) { return { mod: null, error: 'Mod file is not valid JSON: ' + (e as Error).message }; }
}

export function offset(v: string | number | undefined): number {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return v;
  if (typeof v === 'string' && /^(0x[0-9a-f]+|\d+)$/i.test(v.trim())) return Number(v.trim());
  throw new Error('offset must be a number or "0x…" hex: ' + JSON.stringify(v));
}
const hexBytes = (h: string) => {
  const s = String(h).replace(/[\s,]/g, '').replace(/^0x/i, '');
  if (!/^([0-9a-f]{2})*$/i.test(s) || !s.length) throw new Error('bytes must be hex pairs: ' + JSON.stringify(h));
  return Uint8Array.from(s.match(/../g)!, (x) => parseInt(x, 16));
};
const ascii = (s: string) => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 0x20 || c > 0x7e) throw new Error('text must be plain ASCII (character ' + JSON.stringify(s[i]) + ')'); out[i] = c; }
  return out;
};
const show = (b: Uint8Array) => Array.from(b, (c) => (c >= 0x20 && c <= 0x7e ? String.fromCharCode(c) : '.')).join('');
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
const sameColor = (a: string, b: string) => bgr555(toBgr555(a)) === bgr555(toBgr555(b));

function indexOfAll(hay: Uint8Array, needle: Uint8Array, max = 3): number[] {
  const out: number[] = [];
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    if (hay[i] !== needle[0]) continue;
    for (let k = 1; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
    out.push(i);
    if (out.length >= max) break;
  }
  return out;
}

/** Applies the ops to a copy of the ROM. Bad ops are skipped and reported; good ones still apply. */
export function applyMod(rom: Uint8Array, mod: ModFile, sys: SysId): ModResult {
  const b = rom.slice(), errors: string[] = [], log: string[] = [];
  let applied = 0;
  (mod.ops || []).forEach((op, i) => {
    const tag = 'Edit ' + (i + 1) + ' (' + (op?.type || '?') + ')';
    try {
      if (!op || typeof op !== 'object') throw new Error('not an object');
      if (op.type === 'text') {
        const to = ascii(String(op.to ?? ''));
        let at: number, from: Uint8Array;
        if (op.at !== undefined) {
          at = offset(op.at);
          if (op.from === undefined) throw new Error('"from" is required with "at" (the text expected there)');
          from = ascii(op.from);
        } else if (op.find) {
          from = ascii(op.find);
          const hits = indexOfAll(b, from);
          if (!hits.length) throw new Error('"' + op.find + '" was not found in the ROM');
          if (hits.length > 1) throw new Error('"' + op.find + '" appears more than once; use "at" with one of 0x' + hits.map((h) => h.toString(16)).join(', 0x'));
          at = hits[0];
        } else throw new Error('needs "find" or "at"');
        if (at + from.length > b.length) throw new Error('past the end of the ROM');
        const cur = b.subarray(at, at + from.length);
        if (cur.some((x, k) => x !== from[k])) throw new Error('expected "' + show(from) + '" at 0x' + at.toString(16) + ' but found "' + show(cur) + '"');
        if (to.length > from.length) throw new Error('new text is ' + to.length + ' characters; the space holds ' + from.length + ' (shorten it)');
        const pad = op.pad === undefined ? 0x20 : op.pad === 'zero' || op.pad === '' ? 0 : ascii(op.pad)[0];   // "zero" pads with 0x00
        for (let k = 0; k < from.length; k++) b[at + k] = k < to.length ? to[k] : pad;
        log.push(tag + ': "' + show(from) + '" → "' + show(to) + '" at 0x' + at.toString(16));
      } else if (op.type === 'bytes') {
        const at = offset(op.at), from = hexBytes(op.from), to = hexBytes(op.to);
        if (from.length !== to.length) throw new Error('"from" and "to" must be the same length');
        if (at + from.length > b.length) throw new Error('past the end of the ROM');
        const cur = b.subarray(at, at + from.length);
        if (cur.some((x, k) => x !== from[k])) throw new Error('expected ' + hex(from) + ' at 0x' + at.toString(16) + ' but found ' + hex(cur));
        b.set(to, at);
        log.push(tag + ': ' + hex(from) + ' → ' + hex(to) + ' at 0x' + at.toString(16));
      } else if (op.type === 'color' || op.type === 'palette') {
        const base = offset(op.at);
        const list = op.type === 'color' ? [{ i: op.index ?? 0, from: op.from, to: op.to }] : op.to.map((t, k) => ({ i: k, from: op.from?.[k], to: t }));
        if (op.type === 'palette' && (op.to.length < 1 || op.to.length > 256)) throw new Error('"to" must list 1–256 colours');
        for (const c of list) {
          const at = base + c.i * 2;
          if (!Number.isInteger(c.i) || c.i < 0 || at + 2 > b.length) throw new Error('colour index out of range');
          const cur = b[at] | (b[at + 1] << 8);
          if (cur & 0x8000) throw new Error('0x' + at.toString(16) + ' does not hold a 15-bit colour');
          if (c.from !== undefined && !sameColor(c.from, bgr555(cur))) throw new Error('expected ' + c.from + ' at 0x' + at.toString(16) + ' but found ' + bgr555(cur));
          if (op.type === 'color' && c.from === undefined) throw new Error('"from" is required (the colour expected there)');
          const v = toBgr555(c.to);
          b[at] = v & 255; b[at + 1] = v >> 8;
        }
        log.push(tag + ': ' + list.length + ' colour' + (list.length > 1 ? 's' : '') + ' at 0x' + base.toString(16));
      } else throw new Error('unknown type (use text, bytes, color or palette)');
      applied++;
    } catch (e) { errors.push(tag + ': ' + (e as Error).message); }
  });
  let checksumFixed = false, out: Uint8Array = b;
  if (applied && mod.fixChecksum !== false && SUPPORTED_FIX.has(sys)) {
    const r = fixChecksum(sys, b);
    out = r.bytes; checksumFixed = r.changed;
    if (r.changed) log.push('Header checksum repaired.');
  }
  if (applied && mod.fixChecksum !== false && sys === 'n64' && fixN64(rom, b)) { checksumFixed = true; log.push('Header checksum repaired.'); }
  return { bytes: out, applied, errors, log, checksumFixed };
}

/** EmulatorJS cheat list: [description, code] pairs for enabled cheats. */
export function cheatsOf(mod: ModFile | null): [string, string][] {
  return (mod?.cheats || []).filter((c) => c && c.enabled !== false && typeof c.code === 'string' && c.code.trim())
    .map((c) => [String(c.desc || 'Cheat').slice(0, 80), c.code.trim().slice(0, 2000)]);
}

export function newModText(rom: string): string {
  return JSON.stringify({ rom: baseName(rom), enabled: true, fixChecksum: true, ops: [], cheats: [] }, null, 2) + '\n';
}

/** Returns the mod file text with extra ops (and/or cheats) appended; creates the file if needed. */
/** The bytes an edit covers in the original ROM, or null when that cannot be told. */
export function opSpan(rom: Uint8Array, op: ModOp): [number, number] | null {
  try {
    if (op.type === 'text') { const from = ascii(String(op.at !== undefined ? op.from ?? '' : op.find ?? '')), at = op.at !== undefined ? offset(op.at) : indexOfAll(rom, from)[0]; return at === undefined || !from.length ? null : [at, at + from.length]; }
    if (op.type === 'bytes') { const at = offset(op.at); return [at, at + hexBytes(op.from).length]; }
    const base = offset(op.at) + (op.type === 'color' ? (op.index ?? 0) * 2 : 0); return [base, base + (op.type === 'color' ? 2 : op.to.length * 2)];
  } catch { return null; }
}
/** Earlier edits that touch the same bytes as a new one. Both cannot stay: each quotes the original bytes. */
export function overlapping(rom: Uint8Array, old: ModOp[], add: ModOp): ModOp[] {
  const n = opSpan(rom, add); return n ? old.filter((o) => { const s = opSpan(rom, o); return !!s && s[0] < n[1] && n[0] < s[1]; }) : [];
}
/** Adds edits to a mod file. Pass the original ROM's bytes so that edits of the same place are replaced instead of refused later. */
export function withAdditions(text: string | null, rom: string, ops: ModOp[], cheats: Cheat[] = [], bytes?: Uint8Array): string {
  const parsed = text ? parseMod(text).mod : null;
  const m: ModFile = parsed || { rom: baseName(rom), enabled: true, fixChecksum: true, ops: [], cheats: [] };
  const gone = new Set(bytes ? ops.flatMap((o) => overlapping(bytes, m.ops || [], o)) : []);
  m.ops = [...(m.ops || []).filter((o) => !gone.has(o)), ...ops];
  m.cheats = [...(m.cheats || []), ...cheats];
  if (ops.length || cheats.length) m.enabled = true;          // adding an edit means you want the mod on
  return JSON.stringify(m, null, 2) + '\n';
}
export function withChanges(text: string, change: (m: ModFile) => void): string {
  const { mod } = parseMod(text);
  if (!mod) throw new Error('The mod file is not valid JSON; fix it in Code first.');
  change(mod);
  return JSON.stringify(mod, null, 2) + '\n';
}
