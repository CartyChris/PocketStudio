/* Runs one command-line compiler tool (an Emscripten build) in memory: files in, files out, nothing else.
   Each run gets a fresh instance, so a crash cannot poison the next build; the compiled module itself is reused. */
export type EmModule = { FS: { mkdir(p: string): void; writeFile(p: string, d: Uint8Array): void; readFile(p: string): Uint8Array }; callMain(argv: string[]): number };
export type EmFactory = (options: Record<string, unknown>) => Promise<EmModule>;
export interface Tool { factory: EmFactory; module: WebAssembly.Module }
/** Files an SDK contributes: text as is, binaries as base64. Keys are absolute paths inside the tool's file system. */
export interface Pack { text: Record<string, string>; bin: Record<string, string> }
export interface KitHost { tool(name: string): Promise<Tool>; pack(name: string): Promise<Pack>; /** Object files kept between builds. */ cache?: Map<string, Uint8Array> }
export type InputFile = readonly [path: string, data: string | Uint8Array];
export interface RunResult { code: number; log: string; out: Record<string, Uint8Array | null> }

const enc = new TextEncoder();
export const fromB64 = (s: string): Uint8Array => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
const packed = new WeakMap<Pack, InputFile[]>();
/** A pack as input files; decoded once. */
export function packFiles(p: Pack): InputFile[] {
  let f = packed.get(p);
  if (!f) { f = [...Object.entries(p.text), ...Object.entries(p.bin).map(([k, v]): InputFile => [k, fromB64(v)])]; packed.set(p, f); }
  return f;
}

export async function runTool(host: KitHost, name: string, argv: string[], inputs: readonly InputFile[], outputs: string[], stdin?: string): Promise<RunResult> {
  const { factory, module } = await host.tool(name);
  const input = stdin === undefined ? null : enc.encode(stdin); let at = 0, log = '', code: number | null = null;
  const m = await factory({
    noInitialRun: true, print: (l: string) => { log += l + '\n'; }, printErr: (l: string) => { log += l + '\n'; },
    stdin: () => (input && at < input.length ? input[at++] : null),
    quit: (status: number, e: unknown) => { code = status; throw e ?? new Error('exit'); }, onExit: (status: number) => { code = status; },
    instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => { WebAssembly.instantiate(module, imports).then((i) => done(i, module)); return {}; }
  });
  const made = new Set<string>();
  const parent = (p: string) => { const parts = p.split('/').slice(1, -1); let d = ''; for (const x of parts) { d += '/' + x; if (!made.has(d)) { made.add(d); try { m.FS.mkdir(d); } catch { /* exists */ } } } };
  for (const [p, d] of inputs) { parent(p); m.FS.writeFile(p, typeof d === 'string' ? enc.encode(d) : d); }
  for (const p of outputs) parent(p);
  try { const r = m.callMain(argv); if (code === null) code = typeof r === 'number' ? r : 0; }
  catch (e) {
    const status = (e as { status?: number })?.status;
    if (typeof status === 'number') code = status; else if (code === null) { code = 1; log += name + ' stopped: ' + ((e as Error)?.message || e) + '\n'; }
  }
  const out: Record<string, Uint8Array | null> = {};
  for (const p of outputs) { try { out[p] = m.FS.readFile(p); } catch { out[p] = null; } }
  return { code: code ?? 0, log, out };
}
