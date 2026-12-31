/* Claude artifact: Pyodide's runtime files, fetched by the studio (same origin) and handed to the preview
   frame as project files under pf-py/, since the frame may not read the page's files across origins. */
import { remember, sturdy } from '../core/sturdy';
import { strToU8, zipSync } from 'fflate';
import type { BinRef, FileMap } from '../core/paths';

const NAMES: [string, string][] = [['pyodide.js', 'text/javascript'], ['pyodide.asm.mjs', 'text/javascript'], ['pyodide.asm.wasm', 'application/wasm'], ['python_stdlib.zip', 'application/zip'], ['pyodide-lock.json', 'application/json']];
/** Artifacts serve no archives, so the standard library ships as JSON ({path: source}) and is zipped here. */
async function stdlibZip(url: string): Promise<Blob | null> {
  const r = await sturdy(url.replace(/\.zip$/, '.json'));
  if (!r.ok) { const z = await sturdy(url); return z.ok ? z.blob() : null; }
  const lib = (await r.json()) as Record<string, string>, z: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(lib)) z[k] = strToU8(v);
  return new Blob([zipSync(z, { level: 0 }) as BlobPart], { type: 'application/zip' });
}
const cache = new Map<string, Promise<Blob | null>>();

export async function pyodideFiles(vendor: string): Promise<{ files: FileMap; blobs: Map<string, Blob> }> {
  const files: FileMap = {}, blobs = new Map<string, Blob>();
  for (const [name, mime] of NAMES) {
    const url = vendor + 'pyodide/' + name;
    const b = await remember(cache, url, () => (name === 'python_stdlib.zip' ? stdlibZip(url) : sturdy(url).then((r) => (r.ok ? r.blob() : null))).then((x) => (x ? new Blob([x], { type: mime }) : null)));
    if (!b) continue;
    const id = '__py_' + name;
    blobs.set(id, b);
    files['pf-py/' + name] = { bin: true, id, size: b.size, mime } as BinRef;
  }
  return { files, blobs };
}
