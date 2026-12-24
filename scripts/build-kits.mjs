// Prepares public/vendor for ROM building and playing: the console compilers and SDK packs (vendor/kits), PocketCore
// emulators and the single-file player (vendor/cores), and the example games (vendor/starters). Everything heavy is
// gzip-packed, so any static host serves it small. Called by build-assets.mjs.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { TOOLS, available, packageDir, readTool, root } from './kit-tools.mjs';
import { buildPlayer } from './build-player.mjs';
import { buildPocket } from './build-pocket.mjs';

const pack = (to, data) => writeFileSync(to, gzipSync(data, { level: 9 }));
export async function buildKits(out = join(root, 'public', 'vendor')) {
  const kits = join(out, 'kits'), cores = join(out, 'cores'), starters = join(out, 'starters'), done = [];
  for (const d of [kits, cores, starters]) { rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); }
  const missing = Object.keys(TOOLS).filter((t) => !available(t));
  if (missing.length) console.warn('[kits] compilers not installed, left out: ' + missing.join(', '));
  for (const t of Object.keys(TOOLS)) if (!missing.includes(t)) { const { js, wasm } = readTool(t); writeFileSync(join(kits, t + '.js'), js); pack(join(kits, t + '.data'), wasm); done.push(t); }
  for (const f of readdirSync(join(root, 'toolchain', 'kits'))) if (f.endsWith('.json')) pack(join(kits, f.replace('.json', '.sdk.data')), readFileSync(join(root, 'toolchain', 'kits', f)));
  await build({ entryPoints: [join(root, 'lib', 'forge', 'kit-worker.ts')], bundle: true, format: 'esm', minify: true, target: 'es2022', outfile: join(kits, 'worker.js'), logLevel: 'warning', splitting: false });
  // Each compiler keeps its licence; the packages name the exact upstream versions and build recipes.
  const libs = readdirSync(join(root, 'toolchain', 'licenses')).sort().map((f) => '==== ' + f.replace('.txt', '') + ' (linked into games, or example code) ====\n' + readFileSync(join(root, 'toolchain', 'licenses', f), 'utf8'));
  writeFileSync(join(kits, 'licenses.txt'), [...new Set(Object.values(TOOLS).map(([p]) => p))].filter((p) => existsSync(packageDir(p))).map((p) => { const j = JSON.parse(readFileSync(join(packageDir(p), 'package.json'), 'utf8')); return `==== ${j.name} ${j.version} (${j.license}) ====\nSource and build recipes: https://github.com/monteslu/romdev (${j.repository?.directory || ''})\n\n${readFileSync(join(packageDir(p), 'README.md'), 'utf8')}`; }).join('\n\n') + '\n\n' + libs.join('\n\n'));
  for (const f of readdirSync(join(root, 'cores', 'dist'))) { if (f.endsWith('.wasm')) pack(join(cores, f.replace('.wasm', '.data')), readFileSync(join(root, 'cores', 'dist', f))); else if (f.endsWith('.license.txt')) cpSync(join(root, 'cores', 'dist', f), join(cores, f)); }
  await buildPlayer(join(cores, 'player.js'));
  const index = [], blurbs = JSON.parse(readFileSync(join(root, 'toolchain', 'starter-blurbs.json'), 'utf8'));
  for (const f of readdirSync(join(root, 'toolchain', 'starters')).sort()) {
    const j = JSON.parse(readFileSync(join(root, 'toolchain', 'starters', f), 'utf8')); pack(join(starters, f.replace('.json', '.data')), JSON.stringify(j));
    index.push({ system: j.system, games: j.games.map(({ files, ...g }) => ({ ...g, blurb: blurbs[j.system + '/' + g.id], fileCount: files.length })) });
  }
  writeFileSync(join(starters, 'index.json'), JSON.stringify(index));
  await buildPocket(join(out, 'pocket'));
  const size = (d) => readdirSync(d).reduce((n, f) => n + statSync(join(d, f)).size, 0);
  console.log(`[kits] ${done.length} compiler tools, ${(size(kits) / 1048576).toFixed(1)} MB; emulators ${(size(cores) / 1048576).toFixed(1)} MB; ${index.reduce((n, s) => n + s.games.length, 0)} example games ${(size(starters) / 1048576).toFixed(1)} MB`);
}
if (process.argv[1] && process.argv[1].endsWith('build-kits.mjs')) await buildKits();
