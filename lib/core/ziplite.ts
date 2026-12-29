/* A small ZIP writer and reader for backups. fflate's zip/unzip keep every file in memory at once, which a phone does not
   survive with a few games. Here binary files go in as Blobs (the browser keeps them on disk) and come out as slices of the
   chosen file. The caller hands in fflate's deflate and inflate for the text parts. Up to 4 GB and 65,534 files. */

const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
/** CRC-32; pass the previous result to go on with the next piece. */
export function crc32(b: Uint8Array, before = 0): number { let c = ~before; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
const CHUNK = 4 * 1024 * 1024;
export async function blobCrc(b: Blob): Promise<number> {
  let c = 0;
  for (let i = 0; i < b.size; i += CHUNK) c = crc32(new Uint8Array(await b.slice(i, i + CHUNK).arrayBuffer()), c);
  return c;
}

export interface ZipEntry { name: string; method: number; crc: number; packed: number; size: number; offset: number }
const MAX = 0xffffffff, UTF8 = 0x800, enc = new TextEncoder();

export class ZipWriter {
  private parts: BlobPart[] = [];
  private dir: Uint8Array[] = [];
  private at = 0;
  constructor(private deflate: (b: Uint8Array) => Uint8Array, private when = new Date()) {}
  async add(name: string, body: Uint8Array | Blob): Promise<{ size: number; crc: number }> {
    const size = body instanceof Blob ? body.size : body.length, crc = body instanceof Blob ? await blobCrc(body) : crc32(body);
    let data = body, method = 0;
    if (!(body instanceof Blob)) { const d = this.deflate(body); if (d.length < size) { data = d; method = 8; } }
    const packed = data instanceof Blob ? data.size : data.length, n = enc.encode(name), d = this.when;
    if (this.at + packed + n.length + 200 > MAX || this.dir.length >= 65534) throw new Error('The backup would be larger than one ZIP file can be (4 GB). Leave out checkpoints, or download the largest projects one by one.');
    const head = (sig: number, extra: number) => {
      const h = new Uint8Array(extra + n.length), v = new DataView(h.buffer), o = sig === 0x02014b50 ? 2 : 0;    // the directory entry has one field more in front
      v.setUint32(0, sig, true); if (o) v.setUint16(4, 20, true);
      v.setUint16(4 + o, 20, true); v.setUint16(6 + o, UTF8, true); v.setUint16(8 + o, method, true);
      v.setUint16(10 + o, (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), true);
      v.setUint16(12 + o, (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), true);
      v.setUint32(14 + o, crc, true); v.setUint32(18 + o, packed, true); v.setUint32(22 + o, size, true); v.setUint16(26 + o, n.length, true);
      if (o) v.setUint32(42, this.at, true);
      h.set(n, extra);
      return h;
    };
    const local = head(0x04034b50, 30);
    this.dir.push(head(0x02014b50, 46));
    this.parts.push(local as BlobPart, data as BlobPart);
    this.at += local.length + packed;
    return { size, crc };
  }
  finish(): Blob {
    const size = this.dir.reduce((s, d) => s + d.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
    if (this.at + size > MAX) throw new Error('The backup would be larger than one ZIP file can be (4 GB).');
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, this.dir.length, true); v.setUint16(10, this.dir.length, true); v.setUint32(12, size, true); v.setUint32(16, this.at, true);
    return new Blob([...this.parts, ...(this.dir as BlobPart[]), end as BlobPart], { type: 'application/zip' });
  }
}

const bad = (why: string) => new Error('This ZIP file is damaged or incomplete (' + why + ').');
/** The table of contents. Everything in it is checked against the file before use. */
export async function readDirectory(file: Blob): Promise<Map<string, ZipEntry>> {
  const from = Math.max(0, file.size - 65557), tail = new Uint8Array(await file.slice(from).arrayBuffer()), tv = new DataView(tail.buffer);
  let e = tail.length - 22;
  while (e >= 0 && !(tv.getUint32(e, true) === 0x06054b50 && e + 22 + tv.getUint16(e + 20, true) === tail.length)) e--;
  if (e < 0) throw new Error('This is not a ZIP file, or part of it is missing.');
  const count = tv.getUint16(e + 10, true), size = tv.getUint32(e + 12, true), start = tv.getUint32(e + 16, true);
  if (start + size > from + e || size > 128 * 1024 * 1024) throw bad('contents');
  const dir = new Uint8Array(await file.slice(start, start + size).arrayBuffer()), v = new DataView(dir.buffer), dec = new TextDecoder(), out = new Map<string, ZipEntry>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > size || v.getUint32(p, true) !== 0x02014b50) throw bad('contents');
    const flags = v.getUint16(p + 8, true), n = v.getUint16(p + 28, true), next = p + 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (next > size) throw bad('contents');
    const x: ZipEntry = { name: dec.decode(dir.subarray(p + 46, p + 46 + n)), method: v.getUint16(p + 10, true), crc: v.getUint32(p + 16, true), packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), offset: v.getUint32(p + 42, true) };
    if (flags & 1 || (x.method !== 0 && x.method !== 8) || (x.method === 0 && x.packed !== x.size) || x.offset + 30 + x.packed > start || out.has(x.name)) throw bad(x.name.slice(0, 80));
    out.set(x.name, x); p = next;
  }
  return out;
}
/** One stored file as it lies in the ZIP: no copy is made until something reads it. */
async function packed(file: Blob, x: ZipEntry): Promise<Blob> {
  const h = new DataView(await file.slice(x.offset, x.offset + 30).arrayBuffer());
  if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad(x.name.slice(0, 80));
  const at = x.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
  if (at + x.packed > file.size) throw bad(x.name.slice(0, 80));
  return file.slice(at, at + x.packed);
}
/** The body, checked by size and CRC. `inflate` must never give back more than `size` bytes. */
export async function readEntry(file: Blob, x: ZipEntry, inflate: (b: Uint8Array, size: number) => Uint8Array): Promise<Blob> {
  const raw = await packed(file, x);
  if (x.method === 0) { if ((await blobCrc(raw)) !== x.crc) throw bad(x.name.slice(0, 80)); return raw; }
  let b: Uint8Array;
  try { b = x.size ? inflate(new Uint8Array(await raw.arrayBuffer()), x.size) : new Uint8Array(0); } catch { throw bad(x.name.slice(0, 80)); }
  if (b.length !== x.size || crc32(b) !== x.crc) throw bad(x.name.slice(0, 80));
  return new Blob([b as BlobPart]);
}
