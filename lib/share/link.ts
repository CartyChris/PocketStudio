/* A whole project inside a web address: https://<site>/#s=1.<base64url( CRC-32 of the JSON, then the JSON deflated )>
   The part after # never reaches a server. JSON: { n: name, f: [[path, text] | [path, base64, 1], …] }. An array, not an
   object, so a file called "__proto__" is only a string to us.

   Everything read from a link is untrusted. The limits, in the order they are checked: length of the address, output while
   inflating (a small address can hold gigabytes of zeros), CRC, shape, number of files, every path, size per file.
   The CRC finds links cut short by an app. It proves nothing about who made the link. */
import { crc32 } from '../core/ziplite';
import { BIN_MIME, LIMITS, cleanPath, extOf } from '../core/paths';
import type { Item } from './pick';

export const EVERYWHERE = 32 * 1024, MOST = 200 * 1024;                 // address length: works everywhere, works in most apps
export const MAX_ADDRESS = 1024 * 1024, MAX_RAW = 8 * 1024 * 1024, MAX_FILES = 500;

export interface Shared { name: string; files: Item[]; bytes: number }
export type Deflate = (raw: Uint8Array) => Uint8Array;
/** Must stop with an error as soon as the output passes `cap`, not after. */
export type Inflate = (packed: Uint8Array, cap: number) => Uint8Array;

const b64 = (d: Uint8Array): string => { let s = ''; for (let i = 0; i < d.length; i += 0x4000) s += String.fromCharCode(...d.subarray(i, i + 0x4000)); return btoa(s); };
const unb64 = (t: string): Uint8Array => { const s = atob(t), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; };

/** A project name from outside: one line, no control or direction-changing characters, 60 long. */
export const cleanName = (v: unknown): string => Array.from(String(typeof v === 'string' ? v.slice(0, 500) : '').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, 60).join('').trim() || 'Shared project';

/** The part of the address after "#". */
export function packLink(name: string, files: Item[], deflate: Deflate): string {
  const f = files.map((x) => (x.text !== undefined ? [x.path, x.text] : [x.path, b64(x.bytes), 1]));
  const raw = new TextEncoder().encode(JSON.stringify({ n: cleanName(name), f })), z = deflate(raw), out = new Uint8Array(4 + z.length);
  if (raw.length > MAX_RAW || files.length > MAX_FILES) return '';       // could not be opened again
  new DataView(out.buffer).setUint32(0, crc32(raw)); out.set(z, 4);
  return 's=1.' + b64(out).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const isShareHash = (hash: string): boolean => /^#?s=\d+\./.test(hash);

const DAMAGED = 'This link is damaged or was cut short. Ask for it again, or for a ZIP file.';
const NOT_OURS = 'This link does not hold a project PocketStudio can open.';

/** Reads a link. Throws an Error in plain words; nothing is stored or run here. */
export function unpackLink(hash: string, inflate: Inflate): Shared {
  const m = /^#?s=(\d+)\./.exec(hash);
  if (!m) throw new Error(NOT_OURS);
  if (m[1] !== '1') throw new Error('This link was made with a newer PocketStudio. Reload the page and try again.');
  if (hash.length > MAX_ADDRESS) throw new Error('This link is too long to open safely.');
  const body = hash.slice(m[0].length);
  if (!/^[\w-]{8,}$/.test(body)) throw new Error(DAMAGED);
  let raw: Uint8Array, crc: number;
  try {
    const d = unb64(body.replace(/-/g, '+').replace(/_/g, '/'));
    crc = new DataView(d.buffer).getUint32(0);
    raw = inflate(d.subarray(4), MAX_RAW);
  } catch (e) { throw new Error((e as Error).name === 'TooBig' ? 'This link unpacks to more than 8 MB, so it was not opened.' : DAMAGED); }
  if (raw.length > MAX_RAW) throw new Error('This link unpacks to more than 8 MB, so it was not opened.');
  if (crc32(raw) !== crc) throw new Error(DAMAGED);
  let v: unknown;
  try { v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw new Error(NOT_OURS); }
  const list = v && typeof v === 'object' && Object.hasOwn(v, 'f') ? (v as { f: unknown }).f : null;
  if (!Array.isArray(list) || !list.length) throw new Error(NOT_OURS);
  if (list.length > MAX_FILES) throw new Error('This link holds more than ' + MAX_FILES + ' files, so it was not opened.');
  const files: Item[] = [], seen = new Set<string>(), enc = new TextEncoder(); let bytes = 0;
  for (const e of list as unknown[]) {
    if (!Array.isArray(e) || typeof e[0] !== 'string' || typeof e[1] !== 'string' || (e.length !== 2 && !(e.length === 3 && e[2] === 1))) throw new Error(NOT_OURS);
    const path = cleanPath(e[0]);
    // Refused as a whole, not repaired: a link made here never holds such a name. Lower case, because "A.js" and "a.js" hide each other on many computers.
    if (!path || path !== e[0] || path.split('/').some((s) => s === '__proto__' || s === 'constructor' || s === 'prototype') || seen.has(path.toLowerCase())) throw new Error('This link holds a file name that is not allowed, so it was not opened.');
    seen.add(path.toLowerCase());
    const it: Item = { path, bytes: new Uint8Array(0) };
    if (e.length === 3) {
      if (!(BIN_MIME[extOf(path)] || '').startsWith('image/')) throw new Error('This link holds a kind of file that links cannot carry, so it was not opened.');
      try { it.bytes = unb64(e[1]); } catch { throw new Error(DAMAGED); }
    } else { it.text = e[1]; it.bytes = enc.encode(e[1]); }
    if (it.bytes.length > LIMITS.textBytes) throw new Error('This link holds a file over 2 MB, so it was not opened.');
    bytes += it.bytes.length; files.push(it);
  }
  return { name: cleanName(Object.hasOwn(v as object, 'n') ? (v as { n: unknown }).n : ''), files, bytes };
}

/** How far a link of this length gets. */
export const reach = (length: number): 'everywhere' | 'most' | 'too long' => (length <= EVERYWHERE ? 'everywhere' : length <= MOST ? 'most' : 'too long');

/* ----- inflating with a cap ----- */
type Stream = { push(chunk: Uint8Array, final?: boolean): void };
/** Inflate from a streaming decoder (fflate's Inflate class). Deflate grows at most about 1,000 times, so feeding 1 KB at a
    time means that no more than about 1 MB is unpacked beyond the cap before this stops. */
export const capped = (make: new (ondata: (d: Uint8Array) => void) => Stream): Inflate => (packed, cap) => {
  const parts: Uint8Array[] = []; let n = 0;
  const s = new make((d) => { n += d.length; if (n > cap) throw Object.assign(new Error('too big'), { name: 'TooBig' }); parts.push(d); });
  for (let i = 0; i < packed.length; i += 1024) s.push(packed.subarray(i, i + 1024), i + 1024 >= packed.length);
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
