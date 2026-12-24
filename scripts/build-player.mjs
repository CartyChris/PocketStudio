// Bundles lib/porter/player.ts into cores/dist/player.js: the one script every exported single-file game carries.
import { build } from 'esbuild';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function buildPlayer(outfile = join(root, 'cores', 'dist', 'player.js')) {
  mkdirSync(dirname(outfile), { recursive: true });
  // ASCII output: the file must survive hosts that guess the wrong character set.
  await build({ entryPoints: [join(root, 'lib', 'porter', 'player.ts')], bundle: true, minify: true, format: 'iife', target: ['es2020', 'safari15'], charset: 'ascii', legalComments: 'none', outfile, logLevel: 'warning' });
  return outfile;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const f = await buildPlayer(); console.log('player.js', (statSync(f).size / 1024).toFixed(1) + ' KB'); }
