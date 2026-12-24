// Bundles the terminal tools (cli/pocket.ts) into one file, vendor/pocket/pocket.mjs. Its version is a fingerprint of the
// compilers, emulators and example games it was built with, so a new studio version never uses an old cache.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './kit-tools.mjs';

export async function buildPocket(out = join(root, 'public', 'vendor', 'pocket')) {
  const h = createHash('sha256'), vendor = join(root, 'public', 'vendor');
  for (const d of ['kits', 'cores', 'starters', 'forge']) { let names = []; try { names = readdirSync(join(vendor, d)).sort(); } catch { /* not built yet */ } for (const n of names) if (statSync(join(vendor, d, n)).isFile()) h.update(n).update(readFileSync(join(vendor, d, n))); }
  mkdirSync(out, { recursive: true });
  await build({ entryPoints: [join(root, 'cli', 'pocket.ts')], bundle: true, format: 'esm', platform: 'node', target: 'node20', minify: true, legalComments: 'none', banner: { js: '#!/usr/bin/env node\n// PocketStudio game tools. Run: node pocket.mjs help' }, define: { POCKET_VERSION: JSON.stringify(h.digest('hex').slice(0, 12)) }, outfile: join(out, 'pocket.mjs'), logLevel: 'warning' });
  return join(out, 'pocket.mjs');
}
if (process.argv[1] && process.argv[1].endsWith('build-pocket.mjs')) console.log(await buildPocket());
