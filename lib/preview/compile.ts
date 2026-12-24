/* TypeScript / TSX / JSX compilation with esbuild-wasm (MIT), loaded lazily
   the first time a project needs it. The esbuild instance is injectable so
   unit tests can run it under Node. */
import { extOf } from '../core/paths';

export interface Compiled { code: string; map: { mappings: string } | null }
export interface EsbuildLike {
  transform(input: string, opts: Record<string, unknown>): Promise<{ code: string; map: string }>;
}

let esbuildPromise: Promise<EsbuildLike> | null = null;
let injected: EsbuildLike | null = null;
export function injectEsbuild(e: EsbuildLike) { injected = e; }

export function needsCompile(path: string): boolean {
  const e = extOf(path);
  return e === 'ts' || e === 'tsx' || e === 'jsx' || e === 'mts' || e === 'cts';
}

async function getEsbuild(vendorBase: string): Promise<EsbuildLike> {
  if (injected) return injected;
  if (!esbuildPromise) {
    esbuildPromise = (async () => {
      const mod: any = await import('esbuild-wasm');
      const es = mod.default && mod.default.initialize ? mod.default : mod;
      await es.initialize({ wasmURL: vendorBase + 'esbuild/esbuild.wasm', worker: true });
      return es as EsbuildLike;
    })();
    esbuildPromise.catch(() => { esbuildPromise = null; });
  }
  return esbuildPromise;
}

export interface CompileOptions { jsxImportSource?: string; vendorBase: string; jsxFactory?: string }

export async function compileModule(code: string, path: string, opts: CompileOptions): Promise<Compiled> {
  const es = await getEsbuild(opts.vendorBase);
  const e = extOf(path);
  const loader = e === 'tsx' ? 'tsx' : e === 'jsx' ? 'jsx' : e === 'js' || e === 'mjs' ? 'js' : 'ts';
  const res = await es.transform(code, {
    loader, format: 'esm', target: 'es2022', sourcemap: 'external', sourcefile: path,
    jsx: opts.jsxFactory ? 'transform' : 'automatic',
    jsxImportSource: opts.jsxImportSource || 'react',
    ...(opts.jsxFactory ? { jsxFactory: opts.jsxFactory } : {}),
    define: {
      'process.env.NODE_ENV': '"development"',
      'import.meta.env': '{"MODE":"development","DEV":true,"PROD":false,"SSR":false,"BASE_URL":"/"}'
    },
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true, useDefineForClassFields: true, verbatimModuleSyntax: false } }
  });
  let map: { mappings: string } | null = null;
  try { map = res.map ? JSON.parse(res.map) : null; } catch { map = null; }
  return { code: res.code, map };
}
