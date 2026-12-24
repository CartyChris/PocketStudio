/* Game data packs, read and written by hand (no libraries): Godot .pck and Unity WebGL .data ("UnityWebData1.0").
   Editing a pack means: parse -> change entries -> build -> the file in the project is replaced.

   Unity .data   "UnityWebData1.0\0" | u32 headLength | repeat { u32 offset, u32 size, u32 nameLength, name } | file bytes
   Godot .pck    "GDPC" | u32 format | u32 major, minor, patch | [v2+: u32 flags, u64 fileBase] [v3: u64 dirOffset]
                 | 16 x u32 reserved (not in v3) | u32 fileCount | per file { u32 pathLen, path (padded to 4),
                 u64 offset, u64 size, 16 bytes MD5 [v2+: u32 flags] } and the file bytes.
   The Godot layout is written from the format description, not from a Godot install: parsing proves itself by checking each
   file's stored MD5 against its bytes, and `buildPack` re-parses what it wrote before returning it. */

export interface PackEntry { path: string; data: Uint8Array }
export interface Pack { kind: 'unity' | 'godot'; version: string; entries: PackEntry[]; meta?: GodotMeta }
interface GodotMeta { header: Uint8Array; format: number; flags: number; fileBase: number; relative: boolean; entryFlags: number[] }

const te = new TextEncoder(), td = new TextDecoder();
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b: Uint8Array, o: number) => u32(b, o) + u32(b, o + 4) * 4294967296;
function put32(b: Uint8Array, o: number, v: number) { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; }
function put64(b: Uint8Array, o: number, v: number) { put32(b, o, v >>> 0); put32(b, o + 4, Math.floor(v / 4294967296)); }
const pad4 = (n: number) => (n + 3) & ~3;
const MAGIC_UNITY = 'UnityWebData1.0\0';

/** What is this? 'unity' | 'godot' | null, from the first bytes. */
export function sniffPack(b: Uint8Array): 'unity' | 'godot' | null {
  if (b.length >= 16 && td.decode(b.subarray(0, 16)) === MAGIC_UNITY) return 'unity';
  if (b.length >= 4 && u32(b, 0) === 0x43504447) return 'godot';
  return null;
}

/* ----- MD5 (RFC 1321): Godot stores one per file. Small enough to read in one go. ----- */
const K = new Uint32Array(64).map((_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
export function md5(data: Uint8Array): Uint8Array {
  const n = data.length, total = ((n + 8) >> 6) * 64 + 64, m = new Uint8Array(total);
  m.set(data); m[n] = 0x80; put32(m, total - 8, (n << 3) >>> 0); put32(m, total - 4, Math.floor(n / 536870912));
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const w = new Uint32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = u32(m, off + i * 4);
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; } else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) & 15; } else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) & 15; } else { f = c ^ (b | ~d); g = (7 * i) & 15; }
      f = (f + a + K[i] + w[g]) >>> 0; a = d; d = c; c = b; b = (b + ((f << S[i]) | (f >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  const out = new Uint8Array(16); put32(out, 0, a0); put32(out, 4, b0); put32(out, 8, c0); put32(out, 12, d0); return out;
}
export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/* ----- Unity ----- */
function parseUnity(b: Uint8Array): Pack {
  const head = u32(b, 16);
  if (head < 20 || head > b.length) throw new Error('Unity data: bad header length');
  const entries: PackEntry[] = []; let o = 20;
  while (o < head) {
    if (o + 12 > head) throw new Error('Unity data: header is cut off');
    const off = u32(b, o), size = u32(b, o + 4), nl = u32(b, o + 8); o += 12;
    if (o + nl > head || off + size > b.length) throw new Error('Unity data: an entry points outside the file');
    entries.push({ path: td.decode(b.subarray(o, o + nl)), data: b.subarray(off, off + size) }); o += nl;
  }
  return { kind: 'unity', version: 'UnityWebData1.0', entries };
}
function buildUnity(entries: PackEntry[]): Uint8Array {
  const names = entries.map((e) => te.encode(e.path));
  const head = 20 + names.reduce((n, nm) => n + 12 + nm.length, 0);
  const out = new Uint8Array(head + entries.reduce((n, e) => n + e.data.length, 0));
  out.set(te.encode(MAGIC_UNITY), 0); put32(out, 16, head);
  let o = 20, d = head;
  entries.forEach((e, i) => { put32(out, o, d); put32(out, o + 4, e.data.length); put32(out, o + 8, names[i].length); out.set(names[i], o + 12); out.set(e.data, d); o += 12 + names[i].length; d += e.data.length; });
  return out;
}

/* ----- Godot ----- */
function parseGodot(b: Uint8Array): Pack {
  const format = u32(b, 4);
  if (format > 3) throw new Error('Godot pack format ' + format + ' is newer than this editor knows (0 to 3).');
  const ver = u32(b, 8) + '.' + u32(b, 12) + '.' + u32(b, 16);
  let o = 20, flags = 0, fileBase = 0, dirOffset = 0;
  if (format >= 2) { flags = u32(b, o); o += 4; fileBase = u64(b, o); o += 8; }
  if (format >= 3) { dirOffset = u64(b, o); o += 8; }
  if (flags & 1) throw new Error('This pack is encrypted; it cannot be edited.');
  let headerEnd = o;
  if (format < 3) { headerEnd = o + 64; o = headerEnd; } else { o = dirOffset; }
  if (o + 4 > b.length) throw new Error('Godot pack: header is cut off');
  const count = u32(b, o); o += 4;
  const raw: { path: string; ofs: number; size: number; md5: Uint8Array; fl: number }[] = [];
  for (let i = 0; i < count; i++) {
    if (o + 4 > b.length) throw new Error('Godot pack: directory is cut off');
    const pl = u32(b, o); o += 4;
    if (pl > 4096 || o + pl > b.length) throw new Error('Godot pack: bad path length');
    const path = td.decode(b.subarray(o, o + pl)).replace(/\0+$/, ''); o += pad4(pl);
    const ofs = u64(b, o), size = u64(b, o + 8); o += 16;
    const md5 = b.subarray(o, o + 16); o += 16;
    let fl = 0; if (format >= 2) { fl = u32(b, o); o += 4; }
    if (fl & 1) throw new Error('This pack has encrypted files; it cannot be edited.');
    raw.push({ path, ofs, size, md5, fl });
  }
  // Offsets are absolute, or relative to the file base. Whichever interpretation makes the stored MD5s match is the right one.
  const ok = (rel: boolean) => raw.every((r) => { const s = r.ofs + (rel ? fileBase : 0); return s + r.size <= b.length && (r.size > 4e6 || same(md5(b.subarray(s, s + r.size)), r.md5)); });
  const relative = fileBase > 0 && ok(true) && !ok(false) ? true : ok(false) ? false : ok(true) ? true : (() => { throw new Error('Godot pack: file offsets or checksums do not match, so this is not a pack this editor can read safely.'); })();
  const starts = raw.map((r) => r.ofs + (relative ? fileBase : 0));
  const entries = raw.map((r, i) => ({ path: r.path, data: b.subarray(starts[i], starts[i] + r.size) }));
  // v3 keeps its directory after the data, and the bytes between the dirOffset field and the first file (reserved words, padding) are kept as they were.
  if (format >= 3) headerEnd = Math.min(dirOffset, ...starts);
  return { kind: 'godot', version: ver + ' (format ' + format + ')', entries, meta: { header: b.slice(0, headerEnd), format, flags, fileBase, relative, entryFlags: raw.map((r) => r.fl) } };
}
function buildGodot(entries: PackEntry[], meta: GodotMeta): Uint8Array {
  const paths = entries.map((e) => te.encode(e.path));
  const dirSize = 4 + paths.reduce((n, p) => n + 4 + pad4(p.length) + 16 + 16 + (meta.format >= 2 ? 4 : 0), 0);
  const hl = meta.header.length, dataSize = entries.reduce((n, e) => n + e.data.length, 0);
  const v3 = meta.format >= 3, dataStart = v3 ? hl : hl + dirSize, dirStart = v3 ? hl + dataSize : hl;
  const out = new Uint8Array(hl + dirSize + dataSize);
  out.set(meta.header, 0);
  if (v3) put64(out, 32, dirStart);                                          // v3 header: ..., flags @20, fileBase @24, dirOffset @32
  let d = dataStart, o = dirStart; put32(out, o, entries.length); o += 4;
  entries.forEach((e, i) => {
    put32(out, o, paths[i].length); o += 4; out.set(paths[i], o); o += pad4(paths[i].length);
    put64(out, o, d - (meta.relative ? meta.fileBase : 0)); put64(out, o + 8, e.data.length); o += 16;
    out.set(md5(e.data), o); o += 16;
    if (meta.format >= 2) { put32(out, o, meta.entryFlags[i] || 0); o += 4; }
    out.set(e.data, d); d += e.data.length;
  });
  return out;
}

export function parsePack(b: Uint8Array): Pack {
  const k = sniffPack(b);
  if (k === 'unity') return parseUnity(b);
  if (k === 'godot') return parseGodot(b);
  throw new Error('Not a Unity .data or Godot .pck file (unpack Brotli/gzip first).');
}
/** Writes the pack back out, then reads it again and checks every path and byte survived. */
export function buildPack(p: Pack): Uint8Array {
  const out = p.kind === 'unity' ? buildUnity(p.entries) : buildGodot(p.entries, p.meta!);
  const back = parsePack(out);
  if (back.entries.length !== p.entries.length || back.entries.some((e, i) => e.path !== p.entries[i].path || !same(e.data, p.entries[i].data))) throw new Error('Internal check failed: the rebuilt pack does not match. Nothing was saved.');
  return out;
}
export const looksText = (d: Uint8Array): boolean => { const n = Math.min(d.length, 4096); for (let i = 0; i < n; i++) { const c = d[i]; if (c === 0 || (c < 9) || (c > 13 && c < 32)) return false; } try { new TextDecoder('utf-8', { fatal: true }).decode(d.subarray(0, n)); return true; } catch { return false; } };
