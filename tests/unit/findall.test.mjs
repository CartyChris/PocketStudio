// Search in all files (lib/core/findall.ts): options, patterns that would hang, what is skipped, and exact replacement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'findall.mjs');
await build({ stdin: { contents: "export * from './lib/core/findall'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const F = await import(out);
const Q = (text, o = {}) => ({ text, cased: false, word: false, regex: false, include: '', exclude: '', ...o });
const re = (text, o) => { const c = F.compile(Q(text, o)); assert.ok(c.re, c.error); return c.re; };
const at = (text, q, o) => F.hitsIn(text, re(q, o), 99).hits.map((h) => h.line + ':' + h.col + '+' + h.len);

test('plain text is taken literally; case and whole word', () => {
  assert.deepEqual(at('a.b axb\nA.B', 'a.b'), ['1:1+3', '2:1+3']); assert.deepEqual(at('a.b\nA.B', 'a.b', { cased: true }), ['1:1+3']);
  assert.deepEqual(at('cat concat cat_ cat', 'cat', { word: true }), ['1:1+3', '1:17+3']); assert.deepEqual(at('x $a$ y$a$z', '$a$', { word: true }), ['1:3+3'], 'signs at the ends');
  assert.deepEqual(at('one\r\ntwo one', 'one'), ['1:1+3', '2:5+3'], 'Windows line ends'); assert.deepEqual(at('aaaa', 'aa'), ['1:1+2', '1:3+2']);
  assert.ok(F.compile(Q('')).error);
});

test('patterns: groups, broken ones explained, empty matches do not loop, runaway ones refused', () => {
  assert.deepEqual(at('v1 v22\nx', 'v\\d+', { regex: true }), ['1:1+2', '1:4+3']); assert.deepEqual(at('ab', 'x*', { regex: true }), [], 'empty matches are not results');
  assert.deepEqual(at('  a\nb', '^\\s+', { regex: true }), ['1:1+2']); assert.deepEqual(at('cat concat', 'c.t', { regex: true, word: true }), ['1:1+3']);
  assert.ok(F.compile(Q('(', { regex: true })).error);
  for (const bad of ['(a+)+$', '(\\w*)*x', '(a|a)*b', 'a*a*b', '([a-z]+)*!', '((ab)+c?)+d', '.*.*.*x', '(?:x+){2,}y']) assert.ok(F.compile(Q(bad, { regex: true })).error, bad + ' is refused');
  for (const fine of ['(foo|bar)', '\\s*\\w+\\s*=', '(\\w+)\\.(\\w+)', 'a{2,3}', '[(+)*]+', '\\(a+\\)+', '(ab)+', '(?:foo,)*', '(?<n>x)', '"[^"]*"']) assert.ok(F.compile(Q(fine, { regex: true })).re, fine + ' is allowed');
});

test('a slow pattern on long lines still ends quickly', async () => {
  const files = { 'a.txt': ('a'.repeat(1900) + '\n').repeat(400) }, t = Date.now();
  const r = await F.findAll(files, Q('a*xa*b', { regex: true }), { budget: 300, pause: async () => {} });
  assert.ok(Date.now() - t < 5000); assert.ok(r.outOfTime || r.total === 0);
});

test('file patterns', () => {
  const m = (g, p) => F.globs(g)(p);
  assert.ok(m('*.js', 'a.js') && m('*.js', 'src/a.js') && !m('*.js', 'a.jsx')); assert.ok(m('src/**', 'src/x/a.js') && !m('src/**', 'lib/a.js')); assert.ok(m('src/', 'src/a.js') && m('src', 'src/a.js') && m('src/*.css', 'src/a.css') && !m('src/*.css', 'src/x/a.css'));
  assert.ok(m('*.{ts,tsx}', 'q/a.tsx') && m(' *.css , *.html ', 'a.html') && m('a?.txt', 'a1.txt') && !m('a?.txt', 'a.txt')); assert.ok(!m('a.b', 'axb') && !m('', 'x')); assert.ok(m('./src/a.js', 'src/a.js'));
});

test('all files: grouped, limited, binaries and minified files left out and counted', async () => {
  const files = { 'b.js': 'let hero = 1;\nhero++;', 'a.css': '.hero{}', 'img.png': { bin: true, id: '1', size: 3, mime: 'image/png' }, 'lib.min.js': 'hero', 'big.js': 'hero' + 'x'.repeat(9000), 'pf-emu/x.txt': 'hero' };
  const r = await F.findAll(files, Q('hero'));
  assert.deepEqual(r.files.map((f) => f.path + ':' + f.hits.length), ['a.css:1', 'b.js:2']); assert.equal(r.total, 3); assert.deepEqual([r.binary, r.minified], [1, 2]);
  assert.equal((await F.findAll(files, Q('hero', { include: '*.css' }))).total, 1); assert.equal((await F.findAll(files, Q('hero', { exclude: '*.css' }))).total, 2);
  const many = await F.findAll({ 'x.txt': 'a\n'.repeat(5000) }, Q('a')); assert.equal(many.total, F.MAX_HITS); assert.ok(many.capped);
  let alive = true; const stopped = await F.findAll(files, Q('hero'), { alive: () => alive, budget: 0, pause: async () => { alive = false; } }); assert.ok(stopped === null || stopped.outOfTime);
  assert.equal(await F.findAll(files, Q('hero'), { alive: () => false }), null);
  assert.match((await F.findAll(files, Q('(', { regex: true }))).error, /./);
});

test('long lines are clipped around the match for show only', () => {
  const [h] = F.hitsIn('y'.repeat(400) + 'hero' + 'z'.repeat(400), re('hero'), 9).hits; assert.equal(h.col, 401); assert.equal(h.show.slice(h.at, h.at + h.len), 'hero'); assert.ok(h.show.length < 200); assert.equal(h.now, undefined);
  assert.equal(F.hitsIn('a1', re('a(\\d)', { regex: true }), 9, undefined, { to: '$1b', regex: true }).hits[0].now, '1b');
});

test('replace: all, one, groups, literal dollars, line ends kept', () => {
  assert.deepEqual(F.replaceIn('a b a\r\na', re('a'), 'x$1', false), { text: 'x$1 b x$1\r\nx$1', n: 3 }); assert.deepEqual(F.replaceIn('a b a\na', re('a'), 'X', false, new Set(['1:5'])), { text: 'a b X\na', n: 1 });
  assert.deepEqual(F.replaceIn('foo.bar', re('(\\w+)\\.(?<b>\\w+)', { regex: true }), '$2.$1 $& $$ $<b> $9', true), { text: 'bar.foo foo.bar $ bar $9', n: 1 });
  assert.deepEqual(F.replaceIn('ab', re('x*', { regex: true }), '-', true), { text: 'ab', n: 0 });
});
