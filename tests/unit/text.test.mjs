// Text tools: TypeScript twin vs Rust fixtures, edit application, review rows, wasm glue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '_text-entry.ts'), "export * as text from '../../lib/wasm/text';\nexport * as patch from '../../lib/wasm/patch';\n");
await build({ entryPoints: [join(out, '_text-entry.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'text.mjs'), logLevel: 'warning' });
const { text: T, patch: P } = await import(pathToFileURL(join(out, 'text.mjs')).href);
const bytes = (s) => new TextEncoder().encode(s).length;

const FIX = join(out, 'fixtures', 'text.json');
test('diff + find: TypeScript is identical to the Rust core on 80 fixture cases', { skip: !existsSync(FIX) && 'run node tests/prepare.mjs' }, () => {
  const cases = JSON.parse(readFileSync(FIX, 'utf8'));
  assert.equal(cases.length, 80);
  for (const [i, c] of cases.entries()) {
    assert.deepEqual(T.diffLinesTs(c.a, c.b), c.diff, 'diff case ' + i);
    for (const f of c.find) {
      const r = T.findBlockTs(c.a, f.needle);
      const got = r.strategy ? [r.strategy, bytes(c.a.slice(0, r.start)), bytes(c.a.slice(0, r.end)), r.count] : [0, 0, 0, 0];
      assert.deepEqual(got, f.r, 'find case ' + i + ' needle ' + JSON.stringify(f.needle).slice(0, 60));
    }
  }
});

test('diff: reconstructs b from a and stays minimal on edge cases', () => {
  assert.deepEqual(T.diffLinesTs('', ''), []);
  assert.deepEqual(T.diffLinesTs('a\nb\nc\nd\n', 'b\nc\nd\ne\n'), [[1, 1], [0, 3], [2, 1]]);
  const big = Array.from({ length: 4000 }, (_, i) => 'a' + i + '\n').join(''), big2 = big.replace(/a/g, 'b');
  assert.deepEqual(T.diffLinesTs(big, big2), [[1, 4000], [2, 4000]], 'gives up past MAX_D');
  const a = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n', b = a.replace('two', 'TWO').replace('nine\n', 'nine\nnine-and-a-half\n');
  const { rows, stat } = T.diffRows(a, b, 1);
  assert.deepEqual(stat, { add: 2, del: 1 });
  assert.deepEqual(rows.map((r) => r.t).join(''), ' -+ … + ');
  assert.equal(rows.find((r) => r.t === '…').skipped, 5);
});

test('applyEdit: exact, loose with re-indent, ambiguity, miss, whole file', () => {
  const src = 'function f() {\n  if (x) {\n    go(1);\n    stop();\n  }\n}\n';
  let r = T.applyEdit(src, 'go(1);', 'go(2);');
  assert.equal(r.ok, true); assert.equal(r.strategy, 1); assert.match(r.content, /go\(2\)/);
  r = T.applyEdit(src, 'go(1);\nstop();\n', 'go(3);\nif (y) {\n  stop();\n}\n');
  assert.equal(r.strategy, 2);
  assert.equal(r.content, 'function f() {\n  if (x) {\n    go(3);\n    if (y) {\n      stop();\n    }\n  }\n}\n');
  r = T.applyEdit('a\n        deep();\nb\n', '            deep();\n', '            deeper();\n                more();\n');
  assert.equal(r.content, 'a\n        deeper();\n            more();\nb\n', 'over-indented search is shifted left; relative indent kept');
  r = T.applyEdit('x\nx\n', 'x', 'y');
  assert.equal(r.content, 'y\nx\n'); assert.match(r.message, /2 places/);
  r = T.applyEdit(src, 'nothing like this', 'z');
  assert.equal(r.ok, false); assert.equal(r.content, src);
  assert.equal(T.applyEdit(src, '', 'new file').content, 'new file');
  r = T.applyEdit('a\r\nb\r\nc', 'a\nb', 'A\nB');
  assert.equal(r.content, 'A\nB\r\nc', 'CRLF file: loose match keeps the line ending after the block');
});

test('wasm glue: diff/find decode Rust output and map byte offsets to string offsets (C stub)', async () => {
  const stub = join(out, 'abi-stub.wasm');
  if (!existsSync(stub)) return;
  const orig = globalThis.fetch;
  globalThis.fetch = async () => new Response(readFileSync(stub));
  try { assert.equal(await P.loadCore('stub://x'), 'rust-wasm'); } finally { globalThis.fetch = orig; }
  assert.deepEqual(T.diffLines('a', 'b'), [[0, 1], [2, 3]]);
  const hay = 'é😀Zabc';
  assert.deepEqual(T.findBlock(hay, 'q'), { strategy: 2, start: 3, end: hay.length, count: 1 });
});
