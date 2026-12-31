// The bridge between the studio and ROM Forge: builds a project's rom.json into a cartridge image.
import { sturdy } from '../core/sturdy';
import { ARTIFACT } from '../core/env';
import { isBin, type FileMap } from '../core/paths';
import { buildRom, type KitBuilder } from './index';
import type { KitProject } from './kits';
import { BuildError, type AssetLoader, type BuildIssue, type BuiltRom } from './types';

const cache = new Map<string, Promise<Uint8Array>>();
/** Toolchain files from vendor/forge, fetched once. */
export function forgeAssets(vendor: string): AssetLoader {
  const load = (name: string): Promise<Uint8Array> => {
    let p = cache.get(name);
    if (!p) {
      p = sturdy(vendor.replace(/\/?$/, '/') + 'forge/' + name).then(async (r) => {
        if (!r.ok) throw new Error('The ROM toolchain file ' + name + ' is missing (' + r.status + ').');
        return new Uint8Array(await r.arrayBuffer());
      });
      p.catch(() => cache.delete(name));
      cache.set(name, p);
    }
    return p;
  };
  // Object files are packed together in runtime.json (see scripts/build-assets.mjs).
  return async (name) => {
    if (!name.endsWith('.o')) return load(name);
    const b64 = (JSON.parse(new TextDecoder().decode(await load('runtime.json'))) as Record<string, string>)[name];
    if (!b64) throw new Error('The ROM toolchain file ' + name + ' is missing.');
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  };
}

interface Reply { id: number; ok?: BuiltRom; issues?: BuildIssue[] | null; error?: string; ready?: boolean }
let worker: Promise<Worker | null> | null = null, jobs = 0, idle: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<number, (r: Reply) => void>();
/** The compiler worker, or null where the page may not start one. */
function compilerWorker(url: string): Promise<Worker | null> {
  return (worker ||= new Promise((res) => {
    let w: Worker; const give = (x: Worker | null) => { clearTimeout(t); if (!x) { try { w?.terminate(); } catch { /* never started */ } } res(x); }, t = setTimeout(() => give(null), 6000);
    try {
      w = new Worker(url, { type: 'module' });
      w.onmessage = (e: MessageEvent<Reply>) => { if (e.data.ready) return give(w); waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); };
      w.onerror = (e) => { e.preventDefault?.(); give(null); worker = null; for (const f of waiting.values()) f({ id: 0, error: 'The compiler stopped unexpectedly. Build again; if it keeps happening, the device may be out of memory.' }); waiting.clear(); };
    } catch { give(null); }
  }));
}
/** C for the consoles in lib/forge/kits, compiled off the main thread when possible. */
export function kitBuilder(vendor: string): KitBuilder {
  const base = vendor.replace(/\/?$/, '/') + 'kits/'; let here: Promise<KitBuilder> | null = null;
  return async (project: KitProject) => {
    const w = await compilerWorker(base + 'worker.js'), onPage = async () => {
      here ||= Promise.all([import('./kits'), import('./kit-host')]).then(([k, h]) => { const host = h.browserKitHost(base, ARTIFACT, (u) => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ u)); return (p) => k.buildKit(p, host); });
      return (await here)(project);
    };
    if (!w) return onPage();
    clearTimeout(idle);
    const id = ++jobs, r = await new Promise<Reply>((res) => { waiting.set(id, res); w.postMessage({ id, base, raw: ARTIFACT, project }); });
    // A compiler can hold 100 MB or more. After three quiet minutes it is let go; the next build loads it again from the cache.
    clearTimeout(idle); if (!waiting.size) idle = setTimeout(() => { if (!waiting.size) { w.terminate(); worker = null; } }, 180000);
    if (r.ok) return r.ok;
    if (r.issues) throw new BuildError(r.issues);
    // The compiler itself broke in the worker (a page's security rules may allow it only here): try once on the page.
    const built = await onPage().catch((e) => { if (e instanceof BuildError) throw e; throw new Error(r.error || (e as Error).message || 'The build failed.'); });
    w.terminate(); worker = Promise.resolve(null); return built;
  };
}

/** The most recent successful build, for "Download ROM". */
export let lastBuild: BuiltRom | null = null;
/** Lets other builders of the same project (the AI agent) offer their result for download too. */
export const setLastBuild = (b: BuiltRom): void => { lastBuild = b; };

export async function buildProject(files: FileMap, vendor: string, getBlob: (id: string) => Promise<Blob | undefined | null>): Promise<BuiltRom> {
  const sources = new Map<string, string | Uint8Array>();
  for (const [path, entry] of Object.entries(files)) {
    if (typeof entry === 'string') sources.set(path, entry);
    else if (isBin(entry) && entry.size <= 4 * 1024 * 1024) {
      const b = await getBlob(entry.id);
      if (b) sources.set(path, new Uint8Array(await b.arrayBuffer()));
    }
  }
  return (lastBuild = await buildRom(sources, forgeAssets(vendor), kitBuilder(vendor)));
}
