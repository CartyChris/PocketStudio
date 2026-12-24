// A ToolContext that lives in memory: the same tools the studio uses, for tests, Node and the command line.
import { cleanPath, sortPaths } from '../core/paths';
import { Machine } from '../pocketcore/runtime';
import { coreSystemForFile, CORE_SYSTEMS, type CoreId } from '../pocketcore/systems';
import type { BuiltRom } from '../forge/types';
import type { ToolContext } from './types';

export type Forge = (files: Map<string, string | Uint8Array>) => Promise<BuiltRom>;
export interface MemoryOptions {
  files?: Record<string, string | Uint8Array> | Map<string, string | Uint8Array>;
  /** Returns the bytes of cores/dist/<id>.wasm. Without it, games cannot be played. */
  core?: (id: CoreId) => Promise<BufferSource | WebAssembly.Module>;
  forge?: Forge; signal?: AbortSignal;
}
export interface MemoryContext extends ToolContext { files: Map<string, string | Uint8Array>; forge?: Forge }

let table: Uint32Array | null = null;
function crc32(d: Uint8Array): number {
  if (!table) { table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = table[(c ^ d[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** zlib data without compression, for places that lack CompressionStream. */
export function zlibStored(d: Uint8Array): Uint8Array {
  const n = Math.max(1, Math.ceil(d.length / 65535)), out = new Uint8Array(2 + n * 5 + d.length + 4); let p = 2, a = 1, b = 0;
  out[0] = 0x78; out[1] = 0x01;
  for (let i = 0; i < n; i++) { const s = d.subarray(i * 65535, (i + 1) * 65535); out[p] = i === n - 1 ? 1 : 0; out[p + 1] = s.length; out[p + 2] = s.length >> 8; out[p + 3] = ~s.length; out[p + 4] = ~s.length >> 8; out.set(s, p + 5); p += 5 + s.length; }
  for (let i = 0; i < d.length; i++) { a = (a + d[i]) % 65521; b = (b + a) % 65521; }
  new DataView(out.buffer).setUint32(p, ((b << 16) | a) >>> 0);
  return out;
}
async function zlib(d: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return zlibStored(d);
  return new Uint8Array(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
}
/** RGBA pixels as a PNG file. Alpha is dropped: emulators leave it undefined. */
export async function encodePng(px: Uint8ClampedArray | Uint8Array, w: number, h: number, scale = 1): Promise<Uint8Array> {
  const k = Math.max(1, Math.min(8, Math.round(scale))), W = w * k, H = h * k, stride = W * 3 + 1, raw = new Uint8Array(stride * H);
  for (let y = 0; y < h; y++) {
    const row = y * k * stride;
    for (let x = 0, o = row + 1; x < w; x++) { const s = (y * w + x) * 4; for (let r = 0; r < k; r++) { raw[o++] = px[s]; raw[o++] = px[s + 1]; raw[o++] = px[s + 2]; } }
    for (let r = 1; r < k; r++) raw.copyWithin(row + r * stride, row, row + stride);
  }
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, W); v.setUint32(4, H); head[8] = 8; head[9] = 2;
  const parts: Uint8Array[] = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)];
  for (const [type, data] of [['IHDR', head], ['IDAT', await zlib(raw)], ['IEND', new Uint8Array(0)]] as const) {
    const c = new Uint8Array(12 + data.length), cv = new DataView(c.buffer);
    cv.setUint32(0, data.length); for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i);
    c.set(data, 8); cv.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length))); parts.push(c);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export function toBase64(d: Uint8Array): string { let s = ''; for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000)); return btoa(s); }
export const pngUrl = async (px: Uint8ClampedArray | Uint8Array, w: number, h: number, scale?: number): Promise<string> => 'data:image/png;base64,' + toBase64(await encodePng(px, w, h, scale));

export function memoryContext(o: MemoryOptions = {}): MemoryContext {
  const files = new Map(o.files instanceof Map ? o.files : Object.entries(o.files || {})), compiled = new Map<CoreId, Promise<WebAssembly.Module>>();
  const need = (p: string) => { const c = cleanPath(p); if (!c) throw new Error('"' + p + '" is not a usable file path.'); return c; };
  return {
    files, forge: o.forge, signal: o.signal, png: pngUrl,
    list: () => sortPaths([...files.keys()]),
    readText: (p) => { const v = files.get(cleanPath(p)); return typeof v === 'string' ? v : null; },
    readBytes: async (p) => { const v = files.get(cleanPath(p)); return v === undefined ? null : typeof v === 'string' ? new TextEncoder().encode(v) : v; },
    write: async (p, d) => { files.set(need(p), d); },
    remove: async (p) => { files.delete(cleanPath(p)); },
    async machine(rom, fileName) {
      const system = coreSystemForFile(fileName);
      if (!system) throw new Error('PocketCore cannot play "' + fileName + '". It plays: ' + CORE_SYSTEMS.map((s) => s.name).join(', ') + '.');
      if (!o.core) throw new Error('No emulator is available here.');
      if (!compiled.has(system.core)) compiled.set(system.core, o.core(system.core).then((w) => (w instanceof WebAssembly.Module ? w : WebAssembly.compile(w))));
      const machine = await Machine.create(await compiled.get(system.core)!, { options: system.options, ramBase: system.ramBase });
      machine.load(rom, fileName);
      return { machine, system };
    }
  };
}
