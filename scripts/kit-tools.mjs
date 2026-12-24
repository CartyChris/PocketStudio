// The WebAssembly console compilers (npm packages published by romdev), made ready for the browser. Shared by
// build-kits.mjs (copies them into public/vendor/kits), make-kits.mjs (rebuilds the SDK packs), tests and the CLI.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CC65 = 'romdev-toolchain-cc65', SDCC = 'romdev-toolchain-sdcc', SNES = 'romdev-platform-snes', M68K = 'romdev-toolchain-m68k-gcc', MIPS = 'romdev-toolchain-mips-gcc';
/** tool name → [package, file in its wasm/ folder] */
export const TOOLS = {
  cc65: [CC65, 'cc65.js'], ca65: [CC65, 'ca65.js'], ld65: [CC65, 'ld65.js'],
  mcpp: [SDCC, 'mcpp.js'], sdcc: [SDCC, 'sdcc.js'], sdasgb: [SDCC, 'sdasgb.js'], sdasz80: [SDCC, 'sdasz80.js'], sdld: [SDCC, 'sdld.js'],
  tcc816: [SNES, 'tcc816.js'], 'wla-65816': [SNES, 'wla-65816.js'], wlalink: [SNES, 'wlalink.js'],
  'cc1-m68k': [M68K, 'cc1-m68k.mjs'], 'm68k-elf-as': [M68K, 'm68k-elf-as.mjs'], 'm68k-elf-ld': [M68K, 'm68k-elf-ld.mjs'], 'm68k-elf-objcopy': [M68K, 'm68k-elf-objcopy.mjs'],
  'cc1-mips': [MIPS, 'cc1.mjs'], 'mips-elf-as': [MIPS, 'mips-elf-as.mjs'], 'mips-elf-ld': [MIPS, 'mips-elf-ld.mjs'], 'mips-elf-objcopy': [MIPS, 'mips-elf-objcopy.mjs']
};
export const packageDir = (pkg) => join(process.env.ROMDEV_DIR || join(root, 'node_modules'), pkg);
export const available = (tool) => existsSync(join(packageDir(TOOLS[tool][0]), 'wasm', TOOLS[tool][1]));
/** Some builds assume Node; with the module handed in ready-made, nothing Node-specific is needed any more. */
export const patchGlue = (js) => js.replace(/ENVIRONMENT_IS_NODE\s*=\s*(true|typeof process\s*===?\s*"object"[^;,]*?(?=[;,]))/, 'ENVIRONMENT_IS_NODE=false');
/** Drops debug information and names from a WebAssembly file; the code is untouched. SDCC ships 17.7 MB of it. */
export function stripWasm(b) {
  let i = 8; const keep = [b.subarray(0, 8)];
  const leb = () => { let r = 0, s = 0, c; do { c = b[i++]; r += (c & 127) * 2 ** s; s += 7; } while (c & 128); return r; };
  while (i < b.length) { const from = i, id = b[i++], n = leb(), end = i + n; if (id) keep.push(b.subarray(from, end)); i = end; }
  return Buffer.concat(keep);
}
export function readTool(name) {
  const [pkg, file] = TOOLS[name], js = join(packageDir(pkg), 'wasm', file);
  return { js: patchGlue(readFileSync(js, 'utf8')), wasm: stripWasm(readFileSync(js.replace(/\.m?js$/, '.wasm'))) };
}
/** A KitHost for Node: the same patched glue the browser gets, straight from the packages. */
export function nodeKitHost(packs = join(root, 'toolchain', 'kits')) {
  const tools = new Map(), sdk = new Map();
  return {
    cache: new Map(),
    tool(name) {
      if (!tools.has(name)) tools.set(name, (async () => {
        if (!TOOLS[name] || !available(name)) throw new Error('The compiler "' + name + '" is not installed (npm install).');
        const { js, wasm } = readTool(name);
        return { factory: (await import('data:text/javascript;base64,' + Buffer.from(js.replaceAll('import.meta.url', '"file:///tool.js"')).toString('base64'))).default, module: await WebAssembly.compile(wasm) };
      })());
      return tools.get(name);
    },
    async pack(name) { if (!sdk.has(name)) sdk.set(name, JSON.parse(readFileSync(join(packs, name + '.json'), 'utf8'))); return sdk.get(name); }
  };
}
export const fileUrl = pathToFileURL;
