// The first screen starts with little code: what may not be reachable without a dynamic import, when the other parts
// are fetched ahead of time, and how tests/audit/size.mjs reads a build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { firstScreen } from '../audit/size.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Every module and package that comes along with a file through plain imports (`import type` brings nothing). */
function along(entry) {
  const seen = new Map(), todo = [[join(root, entry), '']];
  const find = (from, s) => { const b = s.startsWith('@/') ? join(root, s.slice(2)) : s.startsWith('.') ? join(dirname(from), s) : ''; if (!b) return s; return ['', '.ts', '.tsx', '/index.ts'].map((e) => b + e).find((p) => existsSync(p) && statSync(p).isFile()) || b; };
  while (todo.length) {
    const [file, by] = todo.pop(), name = file.startsWith(root) ? relative(root, file) : file; if (seen.has(name)) continue;
    seen.set(name, by); if (!/\.tsx?$/.test(file) || !existsSync(file)) continue;
    for (const m of readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:([^;'"]*?)\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      const names = /^\{([^}]*)\}$/.exec((m[2] || '').trim());
      if (m[1] || (names && names[1].split(',').filter((x) => x.trim()).every((x) => /^\s*type\s/.test(x)))) continue;
      todo.push([find(file, m[3]), name]);
    }
  }
  return seen;
}

test('tools, compilers, templates and big libraries stay out of the first screen', () => {
  const first = along('components/Studio.tsx'); assert.ok(first.size > 40 && first.has('components/ProjectsPane.tsx') && first.has('react'), 'the walk works');
  const bad = [...first].filter(([m]) => /^(fflate|acorn|marked|@xterm|monaco|@codemirror)|^lib\/(templates\/bundle|porter|forge\/(?!systems|kit-host)|romtools|kb|assets|agent|level|pixel|audio|playtest|github|preview\/(assemble|frame|shims|devtools|probe)|studio\/(agent|ai|backup)\.ts|ai\/(client|protocol)\.ts|tune\/model)|^components\/(AIPane|TerminalPane|SettingsPane|RomLab|SoundLab|TuneLab|PixelStudio|Level|EngineLab|StarterSheet|PortSheet|ShareSheet|HistorySheet|SearchSheet|GoSheet|PlaytestPanel|SafetyPanel)/.test(m));
  assert.deepEqual(bad.map(([m, by]) => m + ' through ' + by), []);
});

test('ahead of time only on a good connection', async () => {
  const out = join(root, 'tests', '.out', 'thrifty.mjs'); await build({ stdin: { contents: "export { thrifty } from './lib/core/browser'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
  const { thrifty } = await import(out);
  assert.equal(thrifty({}), false, 'Safari and Firefox do not tell'); assert.equal(thrifty({ connection: { effectiveType: '4g', saveData: false } }), false);
  for (const connection of [{ saveData: true, effectiveType: '4g' }, { effectiveType: '3g' }, { effectiveType: 'slow-2g' }]) assert.equal(thrifty({ connection }), true, JSON.stringify(connection));
});

test('the size check finds the page\'s scripts and the studio, from the manifest or from the script that fetches it', () => {
  const next = mkdtempSync(join(tmpdir(), 'pf-size-')), put = (f, t) => { mkdirSync(dirname(join(next, f)), { recursive: true }); writeFileSync(join(next, f), t); }, names = () => firstScreen(next).files.map((f) => f.file.slice(14)).sort();
  put('build-manifest.json', JSON.stringify({ rootMainFiles: ['static/chunks/main.js'] })); put('static/chunks/main.js', 'main');
  put('server/app/index.html', '<script src="/_next/static/chunks/main.js?dpl=1" async=""></script><script src="/_next/static/chunks/page.js" async=""></script><script src="/_next/static/chunks/old.js" noModule=""></script>');
  put('static/chunks/page.js', 'a=["static/chunks/lab.js"].map(l);b=["static/chunks/studio.js","static/chunks/shared.js","static/chunks/s.css"].map(l)');
  put('static/chunks/studio.js', 'x="Search and commands ("'); put('static/chunks/shared.js', 's'); put('static/chunks/lab.js', 'lab'); put('static/chunks/s.css', 'c'); put('static/chunks/old.js', 'o');
  assert.deepEqual(names(), ['main.js', 'page.js', 'shared.js', 'studio.js']); assert.equal(firstScreen(next).how, 'scripts');
  put('server/app/page/react-loadable-manifest.json', JSON.stringify({ 1: { id: 1, files: ['static/chunks/lab.js'] }, 2: { id: 2, files: ['static/chunks/studio.js'] } }));
  assert.deepEqual(names(), ['main.js', 'page.js', 'studio.js']); assert.equal(firstScreen(next).how, 'manifest'); assert.ok(firstScreen(next).files.every((f) => f.gzip > 0));
});
