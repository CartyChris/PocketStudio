// "Surprise me" ideas (lib/core/ideas.ts): well-formed, varied, and repeatable from a seed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'ideas.mjs');
await build({ stdin: { contents: "export * from './lib/core/ideas'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const { rollIdea, seeded, IDEA_PARTS } = await import(out);

test('ideas are complete sentences built from every part list', () => {
  const r = seeded(42), seen = new Set();
  for (let i = 0; i < 400; i++) {
    const s = rollIdea(r);
    assert.match(s, /^[A-Z][^.]*, [^,]+, [^,]+\.$/, s);
    assert.ok(!/undefined|null|\s{2}/.test(s), s);
    assert.ok(s.length < 200, 'fits the box: ' + s);
    seen.add(s);
  }
  assert.ok(seen.size > 380, 'varied: ' + seen.size + ' distinct of 400');
  const all = [...seen].join('\n').toLowerCase();
  for (const [name, list] of Object.entries(IDEA_PARTS)) assert.ok(list.some((x) => all.includes(x)), name + ' is used');
});

test('the same seed gives the same ideas; a different seed does not', () => {
  const roll = (seed) => { const r = seeded(seed); return Array.from({ length: 5 }, () => rollIdea(r)); };
  assert.deepEqual(roll(7), roll(7));
  assert.notDeepEqual(roll(7), roll(8));
  assert.equal(rollIdea(() => 0.999999).endsWith('.'), true, 'edge of the random range stays in bounds');
});
