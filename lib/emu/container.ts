/* What a game file really holds. Downloads are often not what their name says: a ZIP called game.gb, a cartridge with
   the wrong extension, a web page saved in place of the game. The bytes decide, so the game starts, or the person is
   told in plain words what they have. No DOM and no network in here. */
import type { Unzipped } from 'fflate';
import { baseName, extOf } from '../core/paths';
import { identify, type SysId } from '../wasm/romlab';
import { SYSTEMS } from './systems';

const starts = (b: Uint8Array, sig: string | number[], at = 0): boolean => { for (let i = 0; i < sig.length; i++) if (b[at + i] !== (typeof sig === 'string' ? sig.charCodeAt(i) : sig[i])) return false; return b.length >= at + sig.length; };
export const isZip = (b: Uint8Array): boolean => starts(b, [0x50, 0x4b, 3, 4]) || starts(b, [0x50, 0x4b, 5, 6]);
export const isGzip = (b: Uint8Array): boolean => starts(b, [0x1f, 0x8b, 8]);

/** What the bytes are when they are surely no game, as the end of the sentence "This file is …". Empty when they may be one. */
export function notAGame(b: Uint8Array): string {
  if (!b.length) return 'empty. Download it again.';
  const head = new TextDecoder('latin1').decode(b.subarray(0, 300)).replace(/^\u00ef\u00bb\u00bf/, '').trimStart().toLowerCase();
  if (/^(<!doctype html|<html|<head|<\?xml[^>]*>\s*<!doctype html)/.test(head)) return 'a web page, not a game: the site sent a page in place of the download. Open it in the browser and download the game itself.';
  if (head.startsWith('version https://git-lfs')) return 'only a pointer to a file kept elsewhere (Git LFS). Download the file itself.';
  if (/^\{\s*"(message|error|status)"/.test(head)) return 'an error message from a server, not a game.';
  if (starts(b, 'PATCH') || starts(b, 'UPS1') || starts(b, 'BPS1')) return 'a patch, not a game. Add the original game to the project too, then choose the patch in Preview.';
  if (starts(b, 'Rar!')) return 'a RAR archive. Unpack it first, then add the game inside.';
  if (starts(b, [0x89, 0x50, 0x4e, 0x47]) || starts(b, [0xff, 0xd8, 0xff]) || starts(b, 'GIF8')) return 'a picture, not a game.';
  if (starts(b, 'ftyp', 4) || starts(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'a video, not a game.';
  if (starts(b, '%PDF')) return 'a PDF document, not a game.';
  return '';
}

const CARTS = new Set(SYSTEMS.filter((s) => !s.unsupported && !/^(dos|amiga|c64|c128|vic20|plus4|pet|arcade|mame|psx|psp)$/.test(s.id)).flatMap((s) => s.exts));
/** Extensions of single-file games. The Commodore, DOS and disc formats are left out: those stay packed as they are. */
export const isCartFile = (name: string): boolean => CARTS.has(extOf(name));

/** The one game a ZIP is about: the same extension as asked for first, then the same name, then the biggest. */
export function pickGame(names: { name: string; size: number }[], asked: string): string | null {
  const want = extOf(asked), stem = baseName(asked).replace(/\.[^.]+$/, '').toLowerCase();
  const list = names.filter((f) => f.size > 0 && !/(^|\/)(__MACOSX|\.)/.test(f.name) && (isCartFile(f.name) || (/^(bin|md)$/.test(extOf(f.name)) && f.size >= 8192)));
  const score = (f: { name: string; size: number }) => (extOf(f.name) === want ? 4 : 0) + (isCartFile(f.name) ? 2 : 0) + (baseName(f.name).toLowerCase().startsWith(stem) ? 1 : 0);
  return list.sort((a, b) => score(b) - score(a) || b.size - a.size)[0]?.name || null;
}

export interface Opened { name: string; bytes: Uint8Array; /** What was done, for the log. */ note?: string }
type Zipper = { unzipSync(b: Uint8Array, o?: { filter?(f: { name: string; originalSize: number }): boolean }): Unzipped; gunzipSync(b: Uint8Array): Uint8Array };
const LIMIT = 600 * 1024 * 1024;

/** Unpacks a ZIP or gzip around a game. Null when the archive holds no single-file game (an arcade set, for example). */
export function openGame(bytes: Uint8Array, name: string, z: Zipper): Opened | null {
  if (isGzip(bytes)) {
    let out: Uint8Array; try { out = z.gunzipSync(bytes); } catch { return null; }
    const inner = baseName(name).replace(/\.gz$/i, ''); return { name: inner, bytes: out, note: 'Unpacked ' + inner + '.' };
  }
  if (!isZip(bytes)) return { name: baseName(name), bytes };
  const seen: { name: string; size: number }[] = [];
  try {
    z.unzipSync(bytes, { filter: (f) => { seen.push({ name: f.name, size: f.originalSize }); return false; } });
    const pick = pickGame(seen, name); if (!pick) return null;
    const data = z.unzipSync(bytes, { filter: (f) => f.name === pick && f.originalSize <= LIMIT })[pick];
    return data ? { name: baseName(pick), bytes: data, note: 'Unpacked ' + baseName(pick) + ' from the archive.' } : null;
  } catch { return null; }
}

/** Systems whose first bytes cannot be mistaken, with the extension their emulator expects. */
const SURE: Partial<Record<SysId, string>> = { nes: 'nes', gb: 'gb', gba: 'gba', nds: 'nds', n64: 'z64', segaMD: 'gen', lynx: 'lnx', atari7800: 'a78' };
/** The system the bytes prove when the name says another one, else null. */
export function provenSystem(head: Uint8Array, said: string): { system: string; ext: string } | null {
  // A few homebrew cartridges are two games in one, for Master System and Game Boy: the name is right then.
  if (/^sega(MS|GG)$/.test(said) && [0x7ff0, 0x3ff0, 0x1ff0].some((o) => starts(head, 'TMR SEGA', o))) return null;
  const id = identify(head), ext = SURE[id];
  return ext && id !== said && !(id === 'segaMD' && /^sega/.test(said)) ? { system: id, ext } : null;
}
