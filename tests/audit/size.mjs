// How much JavaScript the first screen loads, gzipped, from a finished build (.next). Run after `npm run build`:
//   node tests/audit/size.mjs            prints it
//   PF_FIRST_KB=350 node tests/audit/size.mjs   fails above 350 kB instead of BUDGET (0 only reports)
// Counted: the scripts in the page's HTML plus the studio itself, which the page fetches as it starts (components/ClientRoot.tsx).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

/** Kilobytes: the 252.9 measured on GitHub on 2026-12-29 (commit 7a3db2e) plus 8%. */
const BUDGET = 273;

/** A piece of text that only the studio's own file holds (components/Studio.tsx). */
const MARK = 'Search and commands (';

/** @param next the .next folder @returns the first screen's files and how the studio's files were found */
export function firstScreen(next) {
  const json = (f) => { try { return JSON.parse(readFileSync(join(next, f), 'utf8')); } catch { return null; } };
  const files = new Set(json('build-manifest.json')?.rootMainFiles || []);
  const html = join(next, 'server', 'app', 'index.html');
  if (existsSync(html)) for (const m of readFileSync(html, 'utf8').matchAll(/<script\b[^>]*\bsrc="\/_next\/([^"?]+\.js)[^"]*"[^>]*>/g)) if (!/\bnomodule\b/i.test(m[0])) files.add(decodeURI(m[1]));
  const text = (f) => { const p = join(next, f); return existsSync(p) ? readFileSync(p, 'utf8') : ''; };
  const studio = (list) => list.some((f) => f.endsWith('.js') && text(f).includes(MARK));
  // The manifest of parts made with next/dynamic names the studio's files.
  const entries = Object.values(json('server/app/page/react-loadable-manifest.json') || json('react-loadable-manifest.json') || {}).map((e) => e.files || []);
  let found = entries.find(studio), how = 'manifest';
  // Without it: the list of files that the page's own script fetches together, the studio's among them.
  if (!found) {
    how = 'scripts';
    const lists = [...files].flatMap((f) => [...text(f).matchAll(/\[((?:"static\/chunks\/[^"]+",?)+)\]/g)].map((m) => m[1].match(/static\/chunks\/[^"]+/g)));
    found = lists.find(studio);
  }
  for (const f of found || []) if (f.endsWith('.js')) files.add(f);
  return { files: [...files].map((f) => ({ file: f, bytes: existsSync(join(next, f)) ? readFileSync(join(next, f)).length : 0, gzip: existsSync(join(next, f)) ? gzipSync(readFileSync(join(next, f)), { level: 9 }).length : 0 })).sort((a, b) => b.gzip - a.gzip), how: found ? how : studio([...files]) ? 'page' : '' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const next = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.next'), kb = (n) => (n / 1000).toFixed(1).padStart(8) + ' kB';
  if (!existsSync(join(next, 'build-manifest.json'))) { console.error('No build here. Run npm run build first.'); process.exit(1); }
  const { files, how } = firstScreen(next), sum = files.reduce((n, f) => n + f.gzip, 0), budget = Number(process.env.PF_FIRST_KB || BUDGET) || 0;
  for (const f of files) console.log(kb(f.gzip) + kb(f.bytes) + '  ' + f.file);
  const dir = join(next, 'static', 'chunks'), all = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js')).reduce((n, f) => n + gzipSync(readFileSync(join(dir, f)), { level: 9 }).length, 0);
  console.log('\nFirst screen: ' + kb(sum).trim() + ' of JavaScript, gzipped, in ' + files.length + ' files. All of the studio: ' + kb(all).trim() + '. Budget: ' + (budget ? budget + ' kB' : 'none, report only') + '.');
  if (!how) console.log('The files of the studio itself could not be told from this build, so the number above is too low.');
  if (budget && (!how || sum > budget * 1000)) { console.error(how ? 'Over the budget.' : 'The budget cannot be checked.'); process.exit(1); }
}
