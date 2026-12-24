/* Which engine made this web build? Reads file names and the HTML/JS that boots it, never the big binaries.
   Used by the Engine Lab (facts, warnings, pack editor) and by the preview's console notes. */
import { extOf, type FileMap } from '../core/paths';

export type EngineId = 'unity' | 'godot' | 'bevy' | 'macroquad' | 'emscripten' | 'defold' | 'flutter' | 'wasm';
export interface EngineInfo {
  id: EngineId; name: string; version: string;
  entry: string;               // the HTML page that boots it ('' for a bare .wasm)
  facts: string[];             // things that are true and useful
  warnings: string[];          // things that will stop it running in a sandboxed preview
  packs: string[];             // data packs the Pack Editor can open (Unity .data, Godot .pck)
  needsThreads?: boolean;      // exported with thread support: runs only where the page is cross-origin isolated
  threadHelp?: string;         // what to do when it is not
}

const PACK = /(^|\/)[^/]+\.(pck|data(\.br|\.gz)?|unityweb)$/i;
const text = (files: FileMap, p: string): string => (typeof files[p] === 'string' ? files[p] as string : '');
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');

/** The pack files in a project that the Pack Editor understands (by extension; the editor checks the contents). */
export function packFiles(files: FileMap): string[] {
  return Object.keys(files).filter((p) => PACK.test(p) && !/\.html?$/i.test(p) && (/\.pck$/i.test(p) || /(^|\/)Build\//.test(p) || /\.unityweb$/i.test(p))).sort();
}

export function detectEngine(files: FileMap, page?: string): EngineInfo | null {
  const paths = Object.keys(files);
  const htmls = paths.filter((p) => /\.html?$/i.test(p)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const entry = page && htmls.includes(page) ? page : htmls[0] || '';
  const html = entry ? text(files, entry) : '';
  const allJs = paths.filter((p) => /\.js$/i.test(p) && typeof files[p] === 'string').slice(0, 12).map((p) => (files[p] as string).slice(0, 60000)).join('\n');
  const info = (id: EngineId, name: string, version: string, e: string): EngineInfo => ({ id, name, version, entry: e, facts: [], warnings: [], packs: packFiles(files) });

  // ----- Unity WebGL: Build/<name>.loader.js (2020+) or Build/UnityLoader.js (older)
  const loader = paths.find((p) => /(^|\/)Build\/[^/]+\.loader\.js$/.test(p));
  const legacy = paths.find((p) => /(^|\/)Build\/UnityLoader\.js$/.test(p));
  if (loader || legacy) {
    const u = info('unity', 'Unity WebGL', legacy && !loader ? 'legacy loader (2018 or older)' : html.includes('createUnityInstance') ? '2020 or newer' : '', entry);
    const build = dirOf(loader || legacy!);
    const comp = paths.filter((p) => p.startsWith(build) && /\.(br|gz|unityweb)$/.test(p));
    u.facts.push(comp.length ? 'Compressed build files (' + (comp.some((p) => p.endsWith('.br')) ? 'Brotli' : 'gzip') + ') are unpacked automatically for the preview.' : 'Uncompressed build.');
    if (paths.some((p) => /(^|\/)StreamingAssets\//.test(p))) u.facts.push('StreamingAssets folder found: files there are plain files you can replace.');
    if (legacy && !loader) u.warnings.push('The old UnityLoader.js format may not start in current browsers. Re-export with Unity 2020 LTS or newer.');
    if (/WebGPU|webgpu/i.test(html)) u.facts.push('Uses WebGPU where the browser has it.');
    return u;
  }

  // ----- Godot: .pck + engine files, GODOT_CONFIG in the page
  if (/GODOT_CONFIG|new Engine\(|godot\.(?:tools\.)?js/i.test(html) || paths.some((p) => /\.pck$/i.test(p))) {
    const g4 = /gdextensionLibs|GODOT_THREADS_ENABLED|"?GODOT_CONFIG"?\s*=\s*\{[^}]*gdextension/i.test(html);
    const threadFlag = /GODOT_THREADS_ENABLED\s*=\s*(true|false)/.exec(html);
    const threaded = threadFlag ? threadFlag[1] === 'true' : g4;       // 4.0-4.2 had no single-thread option
    const v = g4 ? (threadFlag ? 'Godot 4.3 or newer' : 'Godot 4.x') : /GODOT_CONFIG/.test(html) ? 'Godot 3.x' : '';
    const e = info('godot', 'Godot', v, entry);
    e.facts.push(g4 ? 'Godot 4 web export.' : 'Godot web export.');
    if (g4 && threaded) {
      e.needsThreads = true;
      e.threadHelp = threadFlag
        ? 'Exported WITH thread support, so it needs cross-origin isolation (SharedArrayBuffer). Re-export with "Thread Support" off (Godot 4.3+) and it runs anywhere.'
        : 'Looks like Godot 4.0 to 4.2, whose web export always needs threads (cross-origin isolation). Re-export with Godot 4.3 or newer and Thread Support off, or use Godot 3.';
    } else if (g4) e.facts.push('Single-threaded export: runs without cross-origin isolation.');
    if (e.packs.length) e.facts.push('Data pack: ' + e.packs.filter((p) => /\.pck$/i.test(p)).join(', ') + '.');
    return e;
  }

  // ----- wasm-bindgen family (Bevy, Macroquad ships its own loader, Rust/WebGPU demos)
  if (/mq_js_bundle|miniquad|load\("[^"]+\.wasm"\)/.test(html + allJs)) {
    const m = info('macroquad', 'Macroquad (Rust)', '', entry);
    m.facts.push('Small single .wasm plus mq_js_bundle.js: runs as is.');
    return m;
  }
  if (/__wbindgen|wasm_bindgen|_bg\.wasm/.test(html + allJs) && paths.some((p) => /\.wasm$/.test(p))) {
    const bevy = /bevy/i.test(html + allJs + paths.join(' '));
    const b = info(bevy ? 'bevy' : 'wasm', bevy ? 'Bevy (Rust, wasm-bindgen)' : 'Rust (wasm-bindgen)', '', entry);
    b.facts.push('wasm-bindgen output: loads its .wasm next to the .js glue.');
    if (bevy) b.facts.push('Bevy needs WebGL2 or WebGPU; the first load compiles a large .wasm, so it can take a few seconds.');
    return b;
  }
  if (/dmloader\.js|Defold/i.test(html)) { const d = info('defold', 'Defold', '', entry); d.facts.push('Defold HTML5 bundle.'); return d; }
  if (/flutter(_bootstrap)?\.js|main\.dart\.js/.test(html + paths.join(' '))) {
    const f = info('flutter', 'Flutter web', '', entry);
    f.facts.push('Flutter web app.');
    if (!paths.some((p) => /canvaskit/.test(p))) f.warnings.push('CanvasKit is not in the build, so Flutter would download it from a CDN. Build with --no-web-resources-cdn to bundle it.');
    return f;
  }
  if (/Module\s*=|emscripten/i.test(html) && paths.some((p) => /\.wasm$/.test(p))) {
    const e = info('emscripten', 'Emscripten (C/C++, raylib, SDL…)', '', entry);
    e.facts.push('Emscripten shell page with a .wasm' + (paths.some((p) => /\.data$/.test(p)) ? ' and a preloaded .data file.' : '.'));
    return e;
  }
  // ----- a .wasm with no page at all: the WASI runner handles it
  const wasm = paths.find((p) => extOf(p) === 'wasm');
  if (wasm && !htmls.length) {
    const w = info('wasm', 'WebAssembly module', '', '');
    w.facts.push('No HTML page: the preview runs it with a WASI runner (command line programs from Rust, C, Zig, Go, SwiftWasm).');
    return w;
  }
  return null;
}
