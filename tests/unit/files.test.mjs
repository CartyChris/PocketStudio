// The file list (lib/core/filetree.ts) and references that follow a renamed file (lib/core/refs.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'files.mjs');
await build({ stdin: { contents: "export * from './lib/core/filetree'; export * from './lib/core/refs'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const F = await import(out);
const show = (r) => r.map((x) => (x.dir ? (x.open ? 'v ' : '> ') : '  ') + x.depth + ' ' + x.path);

test('rows: files before folders, index.html first, folders open and close', () => {
  const p = ['src/b.js', 'z.css', 'index.html', 'src/img/a.png', 'src/a.js', 'docs/x.md'];
  assert.deepEqual(show(F.treeRows(p, [])), ['  0 index.html', '  0 z.css', 'v 0 docs/', '  1 docs/x.md', 'v 0 src/', '  1 src/a.js', '  1 src/b.js', 'v 1 src/img/', '  2 src/img/a.png']);
  assert.deepEqual(show(F.treeRows(p, ['src/'])), ['  0 index.html', '  0 z.css', 'v 0 docs/', '  1 docs/x.md', '> 0 src/']);
  // A folder that holds nothing but another folder has no line of its own.
  assert.deepEqual(show(F.treeRows(['a/b/c.js'], [])), ['v 0 a/b/', '  1 a/b/c.js']);
  assert.deepEqual(F.foldersOf(p), ['', 'docs/', 'src/', 'src/img/']); assert.deepEqual(F.treeRows([], []), []);
  assert.equal(F.treeRows(p, []).find((r) => r.path === 'src/').count, 3);
});

test('moves: into folders, whole folders, and what is refused', () => {
  const p = ['a.js', 'src/a.js', 'src/b.js', 'src/deep/c.js'];
  assert.deepEqual(F.movesInto(p, ['a.js'], 'lib/'), { moves: [['a.js', 'lib/a.js']], taken: [] }); assert.deepEqual(F.movesInto(p, ['a.js'], 'src/'), { moves: [], taken: ['src/a.js'] });
  assert.deepEqual(F.movesInto(p, ['src/'], 'lib/').moves, [['src/a.js', 'lib/src/a.js'], ['src/b.js', 'lib/src/b.js'], ['src/deep/c.js', 'lib/src/deep/c.js']]);
  assert.deepEqual(F.movesInto(p, ['src/deep/'], '').moves, [['src/deep/c.js', 'deep/c.js']]); assert.deepEqual(F.movesInto(p, ['src/'], 'src/deep/').moves, [], 'not into itself'); assert.deepEqual(F.movesInto(p, ['src/b.js'], 'src/').moves, [], 'already there');
  assert.deepEqual(F.renameMoves(p, 'src/', 'code/').moves, [['src/a.js', 'code/a.js'], ['src/b.js', 'code/b.js'], ['src/deep/c.js', 'code/deep/c.js']]);
  assert.deepEqual(F.movesInto(['x/a.js', 'y/a.js'], ['x/a.js', 'y/a.js'], ''), { moves: [['x/a.js', 'a.js']], taken: ['a.js'] }, 'two files, one name');
  assert.deepEqual(F.expand(p, ['src/deep/', 'a.js', 'src/deep/c.js']), ['a.js', 'src/deep/c.js']);
});

test('copy names', () => {
  assert.equal(F.copyName('src/a.js', ['src/a.js']), 'src/a copy.js'); assert.equal(F.copyName('src/a.js', ['src/a copy.js']), 'src/a copy 2.js'); assert.equal(F.copyName('README', []), 'README copy'); assert.equal(F.copyName('.gitignore', []), '.gitignore copy');
});

const fix = (files, moves) => { const next = {}; const to = new Map(moves); for (const k in files) next[to.get(k) ?? k] = files[k]; const r = F.findRefs(next, moves); return Object.fromEntries(r.map((f) => [f.path, F.applyRefs(next[f.path], f.refs)])); };
test('references: imports, pages and styles follow a renamed file', () => {
  const files = {
    'index.html': '<link href="css/site.css?v=2"><script type="module" src="./src/main.js"></script><img src="img/hero.png" srcset="img/hero.png 1x, img/big.png 2x"><a href="#x">x</a><style>b{background:url(img/hero.png)}</style>',
    'css/site.css': "a{background:url('../img/hero.png#f')} @import \"base.css\";", 'css/base.css': '', 'src/main.js': "import { a } from './util.js';\nimport('./util');\nexport * from \"./util.js\";\nconst s = 'img/hero.png', t = 'not img/hero.png';", 'src/util.js': '', 'img/hero.png': { bin: true, id: '1', size: 1, mime: 'image/png' }, 'img/big.png': { bin: true, id: '2', size: 1, mime: 'image/png' }
  };
  const a = fix(files, [['img/hero.png', 'art/me.png']]);
  assert.match(a['index.html'], /<img src="art\/me.png" srcset="art\/me.png 1x, img\/big.png 2x">/); assert.match(a['index.html'], /url\(art\/me.png\)/); assert.match(a['css/site.css'], /url\('..\/art\/me.png#f'\)/); assert.match(a['src/main.js'], /s = 'art\/me.png', t = 'not img/);
  const b = fix(files, [['src/util.js', 'src/lib/tool.js']]); assert.equal(b['src/main.js'].split('\n').slice(0, 3).join('|'), "import { a } from './lib/tool.js';|import('./lib/tool');|export * from \"./lib/tool.js\";");
  const c = fix(files, [['css/site.css', 'site.css']]); assert.match(c['index.html'], /href="site.css\?v=2"/); assert.match(c['site.css'], /url\('img\/hero.png#f'\)/, 'the moved file reaches the others from its new place'); assert.match(c['site.css'], /@import "css\/base.css"/);
  assert.deepEqual(fix({ 'src/main.js': "import './util.js'", 'src/util.js': '', 'util.js': '' }, [['util.js', 'x.js']]), {}, 'another file with the same name');
  assert.deepEqual(F.findRefs({ 'index.html': '<p>x</p>', 'b.js': '' }, [['a.js', 'b.js']]), []);
});

test('references: a whole folder moved keeps its inner links, index files, TypeScript and console code', () => {
  const m = [['src/a.ts', 'app/a.ts'], ['src/b.ts', 'app/b.ts']];
  assert.deepEqual(fix({ 'src/a.ts': "import './b'; import x from '../util';", 'src/b.ts': '', 'util/index.ts': '' }, m), {}, 'the same distance: nothing to change');
  assert.equal(fix({ 'src/a.ts': "import x from '../util';", 'util/index.ts': '' }, [['src/a.ts', 'src/deep/a.ts']])['src/deep/a.ts'], "import x from '../../util';");
  assert.equal(fix({ 'main.c': '#include "gfx.h"\n#include <stdio.h>', 'gfx.h': '' }, [['gfx.h', 'inc/gfx.h']])['main.c'], '#include "inc/gfx.h"\n#include <stdio.h>');
  assert.equal(fix({ 'main.asm': '.incbin "tiles.chr" ; x', 'tiles.chr': { bin: true, id: '1', size: 1, mime: 'x' } }, [['tiles.chr', 'gfx/tiles.chr']])['main.asm'], '.incbin "gfx/tiles.chr" ; x');
  assert.equal(fix({ 'main.py': 'import foo', 'foo.py': '' }, [['foo.py', 'bar.py']])['main.py'], undefined, 'Python modules are left alone');
  assert.equal(fix({ 'index.html': '<img src="my%20pic.png"><img src="/my%20pic.png">', 'my pic.png': '' }, [['my pic.png', 'img/my pic.png']])['index.html'], '<img src="img/my%20pic.png"><img src="/img/my%20pic.png">');
  const [f] = F.findRefs({ 'a.html': 'x\n<img src="o.png">', 'n.png': '' }, [['o.png', 'n.png']]); assert.deepEqual([f.refs[0].line, f.refs[0].was, f.refs[0].now], [2, 'o.png', 'n.png']);
});

test('an import that took a while keeps what was written meanwhile', () => {
  const before = { 'a.js': '1', 'b.js': '1', 'old.js': 'x' }, after = { ...before, 'a.js': 'imported', 'new.png': { bin: true, id: 'n', size: 1, mime: 'image/png' } };
  const now = { 'a.js': '1', 'b.js': 'typed', 'ai.js': 'by the AI' };      // old.js was deleted meanwhile
  assert.deepEqual(F.onto(now, before, after), { 'a.js': 'imported', 'b.js': 'typed', 'ai.js': 'by the AI', 'new.png': after['new.png'] });
  assert.deepEqual(now, { 'a.js': '1', 'b.js': 'typed', 'ai.js': 'by the AI' }, 'the list itself is not touched');
});
