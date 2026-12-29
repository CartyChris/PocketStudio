/* Decides which project files leave the device for a link or for GitHub, and says why the others stay. */
import { LIMITS, cleanPath, entrySize, fmtBytes, isBin, type FileMap } from '../core/paths';
import { findSecrets, secretName } from './secrets';

export interface Item { path: string; bytes: Uint8Array; text?: string }
/** A file that stays here. `may`: the person can look at it and include it after all. */
export interface Left { path: string; why: string; may: boolean }
export interface Picked { take: Item[]; left: Left[]; bytes: number }

const IMAGE = /^image\/(png|jpeg|gif|webp|avif|x-icon|bmp)$/;
export const LINK_IMAGE = 24 * 1024;                     // per picture in a link
export const REPO_FILE = 30 * 1024 * 1024;               // GitHub refuses much larger request bodies

export async function pickFiles(files: FileMap, read: (id: string) => Promise<Uint8Array | null>, where: 'link' | 'github', allow: ReadonlySet<string> = new Set()): Promise<Picked> {
  const take: Item[] = [], left: Left[] = [], enc = new TextEncoder();
  const stay = (path: string, why: string, may = false) => { left.push({ path, why, may }); };
  for (const path of Object.keys(files).sort()) {
    const e = files[path], name = secretName(path);
    if (cleanPath(path) !== path) { stay(path, 'has a name that cannot be shared'); continue; }
    if (name) { stay(path, name); continue; }
    // unpackLink refuses the whole link for these, so they stay here.
    if (where === 'link') {
      if (/(^|\/)(__proto__|constructor|prototype)(\/|$)/.test(path)) { stay(path, 'has a name that cannot be shared'); continue; }
      if (typeof files[path] === 'string' && entrySize(files[path]) > LIMITS.textBytes) { stay(path, 'is over ' + fmtBytes(LIMITS.textBytes)); continue; }
      if (take.some((t) => t.path.toLowerCase() === path.toLowerCase())) { stay(path, 'has the same name as another file, apart from capital letters'); continue; }
    }
    if (/^saves\//.test(path)) { stay(path, 'is your saved game'); continue; }
    if (/(^|\/)bios\//.test(path)) { stay(path, 'is a console system file'); continue; }
    if (/(^|\/)pf-emu\//.test(path)) { stay(path, 'is made again when the project runs'); continue; }
    if (isBin(e)) {
      if (where === 'link' && !IMAGE.test(e.mime)) { stay(path, 'is too big or not a picture (' + fmtBytes(e.size) + '), and links carry text and small pictures'); continue; }
      if (where === 'link' && e.size > LINK_IMAGE) { stay(path, 'is ' + fmtBytes(e.size) + ', and pictures in a link can be ' + fmtBytes(LINK_IMAGE)); continue; }
      if (e.size > REPO_FILE) { stay(path, 'is ' + fmtBytes(e.size) + ', over the ' + fmtBytes(REPO_FILE) + ' limit for saving from here'); continue; }
      const bytes = await read(e.id);
      if (!bytes) { stay(path, 'has no stored data'); continue; }
      // Keys can sit as plain text inside a binary file too. Byte for byte as characters is enough to see them.
      if (!allow.has(path) && bytes.length <= 4 * 1024 * 1024) { const s = findSecrets(new TextDecoder('latin1').decode(bytes))[0]; if (s) { stay(path, 'seems to hold a key (' + s.kind + ')', true); continue; } }
      take.push({ path, bytes }); continue;
    }
    const s = allow.has(path) ? undefined : findSecrets(e)[0];
    if (s) { stay(path, 'seems to hold a key (' + s.kind + ', line ' + s.line + ')', true); continue; }
    take.push({ path, bytes: enc.encode(e), text: e });
  }
  return { take, left, bytes: take.reduce((n, f) => n + f.bytes.length, 0) };
}
