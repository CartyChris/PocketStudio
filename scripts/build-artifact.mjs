// Builds PocketStudio as a static Claude artifact in dist-artifact/:
//   index.html (page content; the artifact host adds the document skeleton), app/ (bundle, CSS, fonts),
//   icons/ and vendor/ (Monaco, esbuild, Pyodide, Brotli, Rust core, EmulatorJS + chosen cores).
// Run `npm run build` first (it prepares public/vendor), e.g. PF_EMU_CORES=mgba,fceumm,... npm run build.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, dirname, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-artifact');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
if (!existsSync(join(root, 'public', 'vendor', 'manifest.json'))) { console.error('Run npm run build first (public/vendor is missing).'); process.exit(1); }

await build({
  entryPoints: { main: join(root, 'artifact', 'main.tsx') },
  outdir: join(out, 'app'), bundle: true, splitting: true, format: 'esm', platform: 'browser', target: ['es2022'],
  minify: true, sourcemap: false, jsx: 'automatic', tsconfig: join(root, 'tsconfig.json'),
  chunkNames: 'chunks/[name]-[hash]', assetNames: 'assets/[name]-[hash]',
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file', '.wasm': 'file' },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  logLevel: 'warning'
});

for (const d of ['icons', 'vendor']) cpSync(join(root, 'public', d), join(out, d), { recursive: true });
rmSync(join(out, 'vendor', 'pocket'), { recursive: true, force: true });   // the terminal tools: an artifact has no terminal
// EmulatorJS sources, translations and docs are not used by the artifact (it loads emulator.min.js, English UI).
for (const d of ['src', 'localization']) rmSync(join(out, 'vendor', 'emulatorjs', d), { recursive: true, force: true });
for (const f of ['vendor/emulatorjs/emulator.css', 'vendor/emulatorjs/compression/README.md', 'vendor/brotli/brotli_dec_wasm.d.ts', 'vendor/brotli/brotli_dec_wasm_bg.wasm.d.ts']) rmSync(join(out, f), { force: true });
// No cross-origin isolation in an artifact, so threaded core builds can never run: leave them out.
const coreDir = join(out, 'vendor', 'emulatorjs', 'cores');
// The artifact hands cores to EmulatorJS without its report file, so it always loads the WebGL 1 ("legacy")
// build; the other build is never used there (only PSP requires WebGL 2, and PSP needs threads anyway).
if (existsSync(coreDir)) for (const n of readdirSync(coreDir)) if (/-thread-/.test(n) || (/-wasm\.data$/.test(n) && !/-legacy-wasm\.data$/.test(n))) rmSync(join(coreDir, n));
// PocketCore (vendor/cores) replaces these; the others stay for discs, Famicom Disk System, DS and Nintendo 64.
const covered = ['mgba', 'gambatte', 'snes9x', 'stella2014'];
if (existsSync(coreDir)) {
  for (const n of readdirSync(coreDir)) if (covered.some((c) => n.startsWith(c + '-'))) rmSync(join(coreDir, n));
  const mf = join(out, 'vendor', 'manifest.json'), m = JSON.parse(readFileSync(mf, 'utf8')); m.emulatorjs.cores = m.emulatorjs.cores.filter((c) => !covered.includes(c)); writeFileSync(mf, JSON.stringify(m));
}
// The gzip-packed compilers, emulators and example games go in unpacked: artifacts serve no archives.
for (const d of ['kits', 'cores', 'starters']) for (const n of readdirSync(join(out, 'vendor', d))) if (n.endsWith('.data')) {
  const p = join(out, 'vendor', d, n); writeFileSync(p.replace(/\.data$/, d === 'starters' || n.endsWith('.sdk.data') ? '.json' : '.wasm'), gunzipSync(readFileSync(p))); rmSync(p);
}
// Artifacts serve no archives, and the stock 7z extractor needs eval(), which an artifact's security policy may
// block. So each core is published as its parts (<core>-legacy/: .js, .wasm, .json, .txt plus files.json), and the
// studio packs them into an uncompressed zip in the browser, which the emulator page reads without eval
// (lib/emu/prepare.ts, lib/emu/page.ts). Python's standard library likewise ships as one JSON file of sources.
// Needs Python with py7zr.
if (existsSync(coreDir)) {
  const py = `
import sys, os, json, zipfile, py7zr
d, pyo = sys.argv[1], sys.argv[2]
for n in sorted(os.listdir(d)):
    if not n.endswith('-legacy-wasm.data'): continue
    p = os.path.join(d, n); target = os.path.join(d, n[:-len('-wasm.data')])
    os.makedirs(target, exist_ok=True)
    with py7zr.SevenZipFile(p, 'r') as z: z.extractall(target)
    names = sorted(os.listdir(target))
    for x in names:
        if x.rsplit('.', 1)[-1] not in ('js', 'wasm', 'json', 'txt'): raise SystemExit('unexpected file in ' + n + ': ' + x)
    with open(os.path.join(target, 'files.json'), 'w') as f: json.dump(names, f)
    os.remove(p)
    print('unpacked', n)
z = zipfile.ZipFile(os.path.join(pyo, 'python_stdlib.zip'))
lib = {i.filename: z.read(i).decode('utf-8') for i in z.infolist() if not i.is_dir()}
with open(os.path.join(pyo, 'python_stdlib.json'), 'w') as f: json.dump(lib, f, separators=(',', ':'))
z.close(); os.remove(os.path.join(pyo, 'python_stdlib.zip'))
print('stdlib', len(lib))
`;
  const r = spawnSync('python3', ['-I', '-c', py, coreDir, join(out, 'vendor', 'pyodide')], { encoding: 'utf8' });
  if (r.status !== 0) { console.error('Could not unpack the emulator cores (pip install py7zr):\n' + r.stderr); process.exit(1); }
  console.log((r.stdout.match(/unpacked/g) || []).length + ' cores unpacked; ' + (r.stdout.match(/stdlib \d+/) || [''])[0] + ' Python files');
  for (const n of ['README.md', 'package.json']) rmSync(join(coreDir, n), { force: true });
}
// The service worker and PWA files do not apply inside an artifact.
const page = `<title>PocketStudio</title>
<meta name="claude:search" content="PocketStudio is a phone-friendly code studio. Write and preview web apps and games, run Unity and Godot web builds, play retro console games, make sound effects and pixel sprites, and ask an AI to change your project. Dark and light themes. Also known as a mobile IDE or game maker.">
<link rel="stylesheet" href="app/main.css">
<style>/* Boot colours are only fallbacks: the studio's theme sets --bg/--text on <html>. A hard-coded colour here is inherited by the whole app and made every light theme render near-white text on white (fixed 2026-12-19; tests/artifact/contrast.test.mjs). */html,body,#pf-root{height:100%;background:var(--bg,#0b0d12);color:var(--text,#e7eaf3)}body{margin:0}.app{height:100%!important}/* Claude's viewers lay the page out below their own toolbar but still report the phone's safe-area insets, so honouring them double-counts (a ~120pt blank band on iPhone). The host owns the safe areas here. */:root{--safe-t:0px!important;--safe-b:0px!important;--safe-l:0px!important;--safe-r:0px!important}#pf-boot{position:fixed;inset:0;display:grid;place-items:center;font:15px/1.5 system-ui,sans-serif;color:var(--muted,#9aa3b8);padding:24px;text-align:center}#pf-boot b{color:var(--text,#e7eaf3)}</style>
<div id="pf-root"></div>
<div id="pf-boot">Opening PocketStudio…</div>
<script>
window.__PF_ARTIFACT__ = true;
document.documentElement.lang = 'en';
(function () {
  var shown = false;
  function fail(msg) { var b = document.getElementById('pf-boot'); if (b && !shown) { shown = true; b.innerHTML = '<div><b>PocketStudio could not start.</b><br>' + String(msg).replace(/[<&]/g, '') + '</div>'; } }
  window.addEventListener('error', function (e) { if (!document.querySelector('#pf-root > *')) fail(e.message || 'A script failed to load.'); });
  var t = setInterval(function () { if (document.querySelector('#pf-root > *')) { clearInterval(t); var b = document.getElementById('pf-boot'); if (b) b.remove(); } }, 100);
  setTimeout(function () { if (!document.querySelector('#pf-root > *')) fail('The app bundle did not load (app/main.js).'); }, 20000);
})();
</script>
<script type="module" src="app/main.js"></script>
`;
writeFileSync(join(out, 'index.html'), page);

// File list for publishing (everything except index.html), with sizes.
const files = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (p !== join(out, 'index.html')) files.push(relative(out, p)); } })(out);
writeFileSync(join(out, '..', 'artifact-files.json'), JSON.stringify(files, null, 1));
const big = files.filter((f) => statSync(join(out, f)).size > 15 * 1024 * 1024);
const total = files.reduce((n, f) => n + statSync(join(out, f)).size, 0);
console.log('dist-artifact: ' + files.length + ' files, ' + (total / 1048576).toFixed(1) + ' MB' + (big.length ? '; over 15 MB: ' + big.join(', ') : ''));
