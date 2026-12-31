/* Loads the console compilers in a browser: gzip-packed modules under vendor/kits, fetched when a console is first used.
   Used inside the worker (kit-worker.ts) and, where workers are not allowed, on the page itself. */
import { sturdy } from '../core/sturdy';
import type { EmFactory, KitHost, Pack, Tool } from './tool-runner';

export async function gunzipFetch(url: string, what: string): Promise<Uint8Array> {
  const r = await sturdy(url); if (!r.ok) throw new Error('Could not download ' + what + ' (' + r.status + '). Check the connection and try again.');
  const d = new Uint8Array(await r.arrayBuffer());
  if (d[0] !== 0x1f || d[1] !== 0x8b) return d;                       // the server already unpacked it
  if (typeof DecompressionStream === 'undefined') { const { gunzipSync } = await import('fflate'); return gunzipSync(d); }
  return new Uint8Array(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
/** Big files are gzip-packed (.data) on the site. A Claude artifact serves no archives: there the same files lie unpacked. */
export const packedFetch = (path: string, ext: '.wasm' | '.json', raw: boolean, what: string): Promise<Uint8Array> => gunzipFetch(path + (raw ? ext : '.data'), what);
const once = <T>(map: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> => { let p = map.get(key); if (!p) { p = make(); p.catch(() => map.delete(key)); map.set(key, p); } return p; };

export function browserKitHost(base: string, raw: boolean, importUrl: (u: string) => Promise<{ default: EmFactory }>): KitHost {
  const tools = new Map<string, Promise<Tool>>(), packs = new Map<string, Promise<Pack>>();
  return {
    cache: new Map(),
    tool: (n) => once(tools, n, async () => {
      const [glue, module] = await Promise.all([importUrl(base + n + '.js'), packedFetch(base + n, '.wasm', raw, 'the compiler').then((d) => WebAssembly.compile(d as BufferSource))]);
      return { factory: glue.default, module };
    }),
    pack: (n) => once(packs, n, async () => JSON.parse(new TextDecoder().decode(await packedFetch(base + n + '.sdk', '.json', raw, 'the console library'))) as Pack)
  };
}
