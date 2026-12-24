/* What this copy of PocketStudio can use, checked live (shown in Settings → This copy).
   Mainly for the Claude artifact version, whose host rules are not under our control. */
import { asset } from './env';
import { claudeSample } from '../ai/client';

export interface Check { label: string; ok: boolean | null; note: string }
const timeout = <T,>(p: Promise<T>, ms: number, d: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(d), ms))]);

export async function selfCheck(): Promise<Check[]> {
  const out: Check[] = [];
  // Smallest valid WebAssembly module: needed by the compiler, Python, emulators and the Rust core.
  let wasm = false;
  try { await WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); wasm = true; } catch { wasm = false; }
  out.push({ label: 'WebAssembly', ok: wasm, note: wasm ? 'TypeScript compiler, Python, emulators and the Rust core can run.' : 'Blocked: TypeScript/JSX compiling, Python and emulators will not run here.' });
  let worker = false;
  try {
    const u = URL.createObjectURL(new Blob(['postMessage(1)'], { type: 'text/javascript' }));
    const w = new Worker(u);
    worker = await timeout(new Promise<boolean>((r) => { w.onmessage = () => r(true); w.onerror = () => r(false); }), 3000, false);
    w.terminate(); URL.revokeObjectURL(u);
  } catch { worker = false; }
  out.push({ label: 'Background workers', ok: worker, note: worker ? 'Editor IntelliSense and the compiler run off the main thread.' : 'Blocked: the editor falls back to basic mode.' });
  let files = false;
  try { files = (await fetch(asset('vendor/manifest.json'))).ok; } catch { files = false; }
  out.push({ label: 'App files', ok: files, note: files ? 'Editor, compiler, Python and emulator cores load from this page.' : 'The page could not read its own files.' });
  out.push({ label: 'Threads (SharedArrayBuffer)', ok: typeof SharedArrayBuffer === 'function' && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true, note: 'Needed only by PSP, DOS and threaded game builds; the deployed site provides it.' });
  const sample = await timeout(claudeSample(), 11000, null);
  out.push({ label: 'Claude (AI)', ok: !!sample, note: sample ? 'Available. Claude asks you once to allow this page.' : 'Not available in this view (open the artifact inside Claude).' });
  const c = (globalThis as { claude?: { use(n: string): Promise<unknown> } }).claude;
  const dl = c?.use ? await timeout(c.use('downloads').catch(() => null), 11000, null) : null;
  out.push({ label: 'Downloads (ZIP and HTML export)', ok: !!dl, note: dl ? 'Available; you confirm each file.' : 'Not available in this view.' });
  return out;
}
