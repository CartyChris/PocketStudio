/* Reading and writing build files the way a web server would: gzip and Brotli in, gzip out. Browser-only helpers. */
import { vendorBase } from '../core/env';

let brotli: Promise<(b: Uint8Array) => Uint8Array> | null = null;
const stream = async (bytes: Uint8Array, t: { readable: ReadableStream; writable: WritableStream }) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(t as unknown as ReadableWritablePair)).arrayBuffer());

export const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
export const gunzip = (b: Uint8Array) => stream(b, new DecompressionStream('gzip'));
export const gzip = (b: Uint8Array) => stream(b, new CompressionStream('gzip'));
export async function unbrotli(b: Uint8Array): Promise<Uint8Array> {
  brotli ||= import('brotli-dec-wasm/web').then(async (m) => { await m.default(vendorBase() + 'brotli/brotli_dec_wasm_bg.wasm'); return m.decompress; });
  return (await brotli)(b);
}
/** The plain bytes of a build file, whatever its extension says (gzip is recognised by its magic bytes first). */
export async function plainBytes(name: string, b: Uint8Array): Promise<Uint8Array> {
  if (isGzip(b)) return gunzip(b);
  if (/\.br$/i.test(name)) return unbrotli(b);
  return b;
}
