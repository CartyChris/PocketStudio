/* The compiler worker. Bundled by scripts/build-assets.mjs to vendor/kits/worker.js. */
import { buildKit, type KitProject } from './kits';
import { browserKitHost } from './kit-host';
import { BuildError } from './types';

const scope = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(m: unknown, t?: Transferable[]): void };
let host: ReturnType<typeof browserKitHost> | null = null, queue: Promise<unknown> = Promise.resolve();
scope.onmessage = (e: MessageEvent<{ id: number; base: string; raw: boolean; project: KitProject }>) => {
  const { id, base, raw, project } = e.data;
  host ||= browserKitHost(base, raw, (u) => import(u));
  queue = queue.then(async () => {
    try { const r = await buildKit(project, host!); scope.postMessage({ id, ok: r }, [r.rom.buffer as ArrayBuffer]); }
    catch (x) { scope.postMessage({ id, issues: x instanceof BuildError ? x.issues : null, error: (x as Error)?.message || String(x) }); }
  });
};
scope.postMessage({ ready: true });
