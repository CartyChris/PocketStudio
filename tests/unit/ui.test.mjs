// Theme legibility: every theme, after `accessible`, gives text, line numbers and syntax colours at least
// 4.5:1 contrast (WCAG AA) on the surfaces they are drawn on, and buttons on the accent colour are readable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
await build({ entryPoints: [join(root, 'lib', 'core', 'themes.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'themes.mjs'), logLevel: 'warning' });
const T = await import(pathToFileURL(join(out, 'themes.mjs')).href);

test('contrast maths matches WCAG reference values', () => {
  assert.equal(Math.round(T.contrast('#000000', '#ffffff') * 10) / 10, 21);
  assert.equal(Math.round(T.contrast('#777777', '#ffffff') * 100) / 100, 4.48);
  assert.equal(T.ensureContrast('#5b6378', ['#12151d'], 4.5, 'dark') !== '#5b6378', true);
  assert.equal(T.ensureContrast('#ffffff', ['#000000'], 4.5, 'dark'), '#ffffff', 'already fine: unchanged');
});

test('every theme is legible after adjustment', () => {
  const bad = [];
  for (const raw of T.THEMES) {
    const t = T.themeById(raw.id);
    for (const k of ['text', 'muted', 'faint']) for (const bg of [t.bg, t.panel, t.panel2]) { const c = T.contrast(t[k], bg); if (c < 4.5) bad.push(raw.id + ' ' + k + ' ' + c.toFixed(2)); }
    for (const k of ['kw', 'str', 'num', 'com', 'fn', 'prop', 'type', 'tag', 'attr', 'op']) { const c = T.contrast(t[k], t.panel); if (c < 4.5) bad.push(raw.id + ' ' + k + ' ' + c.toFixed(2)); }
    const ink = T.contrast(t.accent, T.inkFor(t.accent)); if (ink < 4.5) bad.push(raw.id + ' accent ink ' + ink.toFixed(2));
    assert.equal(t.scheme, raw.scheme); assert.equal(t.accent, raw.accent, 'accent untouched');
  }
  assert.deepEqual(bad, []);
});

await build({ entryPoints: [join(root, 'lib', 'core', 'fuzzy.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'fuzzy.mjs'), logLevel: 'warning' });
const F = await import(pathToFileURL(join(out, 'fuzzy.mjs')).href);

test('fuzzy: order matters, substrings and word starts rank first, positions are reported', () => {
  assert.equal(F.fuzzy('xyz', 'Export ZIP'), null);
  assert.equal(F.fuzzy('zipx', 'Export ZIP'), null, 'characters must appear in order');
  assert.deepEqual(F.fuzzy('zip', 'Export ZIP').at, [7, 8, 9]);
  const files = ['src/main.tsx', 'src/components/Menu.tsx', 'styles.css', 'mods/color-lab.mod.json', 'README.md'];
  assert.equal(F.rank('main', files, (f) => [f])[0].item, 'src/main.tsx');
  assert.equal(F.rank('mt', files, (f) => [f])[0].item, 'src/main.tsx', 'word starts beat scattered letters');
  assert.equal(F.rank('clm', files, (f) => [f])[0].item, 'mods/color-lab.mod.json');
  assert.equal(F.rank('css', files, (f) => [f])[0].item, 'styles.css');
  const cmds = [{ l: 'Run', k: 'play start' }, { l: 'Export ZIP', k: 'download archive' }, { l: 'Format document', k: 'prettier beautify' }];
  assert.equal(F.rank('download', cmds, (c) => [c.l, c.k])[0].item.l, 'Export ZIP', 'keywords are searched too');
  assert.equal(F.rank('', cmds, (c) => [c.l]).length, 3, 'empty query keeps everything');
});
