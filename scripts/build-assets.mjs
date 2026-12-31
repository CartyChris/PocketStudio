// Builds the static vendor assets the browser loads on demand:
//   public/vendor/monaco/   Monaco editor (ESM) + language workers, self-hosted (desktop only)
//   public/vendor/esbuild/  esbuild.wasm for compiling TS / TSX / JSX in the browser
//   public/vendor/npm/      React, for projects that need no other npm package
//   public/vendor/pyodide/  Python runtime for .py projects
//   public/vendor/pf-core.wasm  Rust core (optional; see build-wasm.mjs)
// Runs before `next build` and `next dev`. Safe to re-run.
import { build, transform } from 'esbuild';
import { cpSync, mkdirSync, existsSync, rmSync, writeFileSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const out = join(root, 'public', 'vendor');
mkdirSync(out, { recursive: true });

async function monaco() {
  const dir = join(out, 'monaco');
  rmSync(dir, { recursive: true, force: true });
  const ed = join(nm, 'monaco-editor', 'esm', 'vs');
  await build({
    entryPoints: {
      'editor': join(root, 'scripts', 'monaco-entry.js'),
      'editor.worker': join(ed, 'editor', 'editor.worker.js'),
      'json.worker': join(ed, 'languages', 'features', 'json', 'json.worker.js'),
      'css.worker': join(ed, 'languages', 'features', 'css', 'css.worker.js'),
      'html.worker': join(ed, 'languages', 'features', 'html', 'html.worker.js'),
      'ts.worker': join(ed, 'languages', 'features', 'typescript', 'ts.worker.js')
    },
    bundle: true, format: 'esm', minify: true, outdir: dir, target: 'es2022',
    loader: { '.ttf': 'file' }, assetNames: '[name]-[hash]', logLevel: 'warning', legalComments: 'none'
  });
}

function copyIf(from, to) {
  if (!existsSync(from)) { console.warn('[assets] missing ' + from); return; }
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
}

await monaco();
copyIf(join(nm, 'esbuild-wasm', 'esbuild.wasm'), join(out, 'esbuild', 'esbuild.wasm'));
copyIf(join(nm, 'esbuild-wasm', 'esm', 'browser.min.js'), join(out, 'esbuild', 'browser.min.js'));
const py = join(nm, 'pyodide');
for (const f of ['pyodide.js', 'pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) copyIf(join(py, f), join(out, 'pyodide', f));
copyIf(join(nm, 'brotli-dec-wasm', 'pkg'), join(out, 'brotli'));
await (await import('./react-assets.mjs')).buildReact(root, out);
// ROM Forge: the C compiler (TinyCC, wasm), runtime objects and headers for building cartridges in the browser.
rmSync(join(out, 'forge'), { recursive: true, force: true });
// The runtime objects travel as one JSON file of base64 text, so every static host (and artifacts) will serve them.
{
  const from = join(root, 'toolchain', 'dist'), to = join(out, 'forge');
  mkdirSync(to, { recursive: true });
  const objects = {};
  for (const f of readdirSync(from)) { if (f.endsWith('.o')) objects[f] = readFileSync(join(from, f)).toString('base64'); else cpSync(join(from, f), join(to, f)); }
  writeFileSync(join(to, 'runtime.json'), JSON.stringify(objects));
  // TinyCC is LGPL: its licence and the exact source revision ship with the compiled compiler.
  writeFileSync(join(to, 'tinycc-license.txt'), 'tcc-arm.wasm is TinyCC (https://repo.or.cz/tinycc.git, commit 3d75aa81765c1231b00a54249e3febb3619f0fb0), built unmodified by scripts/build-toolchain.mjs.\n\n' + readFileSync(join(root, 'toolchain', 'src', 'TINYCC-COPYING.LGPL'), 'utf8'));
}
// The list of free games in Discover (scripts/make-library.mjs).
rmSync(join(out, 'library'), { recursive: true, force: true }); cpSync(join(root, 'library'), join(out, 'library'), { recursive: true });
// Console compilers, PocketCore emulators, the single-file player and the example games.
await (await import('./build-kits.mjs')).buildKits(out);
// Optional: self-host EmulatorJS and any installed cores (npm run emu:install -- mgba fceumm …).
// Without them the emulator page loads from the EmulatorJS CDN.
const emuCores = [];
const ejs = join(nm, '@emulatorjs', 'emulatorjs', 'data');
if (existsSync(ejs)) {
  const dir = join(out, 'emulatorjs');
  rmSync(dir, { recursive: true, force: true });
  cpSync(ejs, dir, { recursive: true });
  mkdirSync(join(dir, 'cores', 'reports'), { recursive: true });
  // Only the cores you chose: PF_EMU_CORES="mgba,fceumm" (or "all"), else the core-* packages listed in package.json.
  // (@emulatorjs/emulatorjs pulls every core into node_modules, about 330 MB, so copying all is opt-in.)
  const listed = Object.keys(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies || {}).filter((d) => d.startsWith('@emulatorjs/core-')).map((d) => d.slice('@emulatorjs/core-'.length));
  const pick = (process.env.PF_EMU_CORES || '').split(',').map((s) => s.trim()).filter(Boolean);
  const chosen = pick.length ? pick : listed;
  for (const pkg of readdirSync(join(nm, '@emulatorjs'))) {
    if (!pkg.startsWith('core-') || !(chosen.includes('all') || chosen.includes(pkg.slice(5)))) continue;
    const src = join(nm, '@emulatorjs', pkg);
    for (const f of readdirSync(src)) {
      if (/\.(data|zip)$/.test(f)) cpSync(join(src, f), join(dir, 'cores', f));
    }
    if (existsSync(join(src, 'reports'))) for (const f of readdirSync(join(src, 'reports'))) { cpSync(join(src, 'reports', f), join(dir, 'cores', 'reports', f)); emuCores.push(f.replace(/\.json$/, '')); }
  }
  const missing = chosen.filter((c) => c !== 'all' && !existsSync(join(dir, 'cores', c + '-legacy-wasm.data')));
  if (missing.length) throw new Error('These emulator cores were asked for but are not installed: ' + missing.join(', '));
  // The npm package ships sources only; build the minified bundle its loader asks for first.
  const order = ['emulator.js', 'nipplejs.js', 'shaders.js', 'storage.js', 'gamepad.js', 'GameManager.js', 'socket.io.min.js', 'compression.js'];
  const joined = order.map((f) => readFileSync(join(dir, 'src', f), 'utf8')).join('\n;\n');
  writeFileSync(join(dir, 'emulator.min.js'), (await transform(joined, { minify: true, loader: 'js', target: 'es2020', legalComments: 'inline' })).code);
  writeFileSync(join(dir, 'emulator.min.css'), (await transform(readFileSync(join(dir, 'emulator.css'), 'utf8'), { minify: true, loader: 'css' })).code);
  console.log('[assets] EmulatorJS self-hosted with ' + emuCores.length + ' core(s): ' + emuCores.join(', '));
}
let total = 0;
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); const s = statSync(p); if (s.isDirectory()) walk(p); else total += s.size; } })(out);
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ builtAt: new Date().toISOString(), bytes: total, emulatorjs: existsSync(ejs) ? { cores: emuCores } : null }, null, 2));
console.log('[assets] vendor ready: ' + (total / 1048576).toFixed(1) + ' MB');
