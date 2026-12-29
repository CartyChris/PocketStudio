// The workspace (lib/core/workspace.ts): pane sizes that never cut anything off, tabs, and stored data that is not trusted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'workspace.mjs');
await build({ stdin: { contents: "export * from './lib/core/workspace'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const W = await import(out);

test('split limits: both sides keep their smallest width at every window size', () => {
  for (const total of [916, 1009, 1282, 1836, 2476]) for (const [a, b] of [[360, 320], [380, 320]]) {
    const [lo, hi] = W.splitLimits(total, a, b);
    assert.ok(lo <= hi, total + ' leaves room');
    assert.ok(lo / 100 * total >= a - .5, 'left side at the lowest'); assert.ok((100 - hi) / 100 * total >= b - .5, 'right side at the highest');
  }
  const [lo, hi] = W.splitLimits(400, 360, 320); assert.equal(lo, hi, 'too narrow for both: one fixed place');
  assert.deepEqual(W.splitLimits(0, 360, 320), [20, 80], 'not measured yet');
});

test('divider keys: arrows, big steps, ends, and nothing for other keys', () => {
  assert.equal(W.splitKey('ArrowRight', false, 50, [30, 70]), 52); assert.equal(W.splitKey('ArrowLeft', false, 50, [30, 70]), 48);
  assert.equal(W.splitKey('ArrowRight', true, 50, [30, 70]), 60); assert.equal(W.splitKey('ArrowRight', true, 65, [30, 70]), 70);
  assert.equal(W.splitKey('Home', false, 50, [30, 70]), 30); assert.equal(W.splitKey('End', false, 50, [30, 70]), 70);
  assert.equal(W.splitKey('a', false, 50, [30, 70]), null);
});

test('stored data is checked field by field', () => {
  assert.deepEqual(W.sanitizeWorkspace(null), W.EMPTY); assert.deepEqual(W.sanitizeWorkspace('x'), W.EMPTY); assert.deepEqual(W.sanitizeWorkspace({ split: 'no', only: 3, projects: [] }), W.EMPTY);
  const w = W.sanitizeWorkspace({ split: { code: 61.5, ai: 900 }, third: NaN, only: { code: 'preview', ai: 'evil' }, three: true, files: false,
    projects: { p1: { tabs: ['a.js', 3, 'b.js', 'a.js'], closed: ['src/', 9], pos: { 'a.js': [3, 4, 120], 'b.js': ['x'], '__proto__x': [1, 2, -5] } }, bad: 7 } });
  assert.equal(w.split.code, 61.5); assert.equal(w.split.ai, W.EMPTY.split.ai); assert.equal(w.third, W.EMPTY.third);
  assert.deepEqual(w.only, { code: 'preview', ai: 'both' }); assert.equal(w.three, true); assert.equal(w.files, false);
  assert.deepEqual(w.projects.p1.tabs, ['a.js', 'b.js']); assert.deepEqual(w.projects.p1.closed, ['src/']);
  assert.deepEqual(w.projects.p1.pos['a.js'], [3, 4, 120]); assert.equal(w.projects.p1.pos['b.js'], undefined); assert.deepEqual(w.projects.p1.pos['__proto__x'], [1, 2, 0]);
  assert.equal(w.projects.bad, undefined);
  const many = {}; for (let i = 0; i < 60; i++) many['p' + i] = { tabs: ['x'] };
  const kept = Object.keys(W.sanitizeWorkspace({ projects: many }).projects); assert.equal(kept.length, W.MAX_PROJECTS); assert.ok(kept.includes('p59'), 'the latest are kept');
});

test('tabs: open beside the active one, close goes to a neighbour, close others, move', () => {
  assert.deepEqual(W.openTab(['a', 'b', 'c'], 'x', 'a'), ['a', 'x', 'b', 'c']); assert.deepEqual(W.openTab(['a', 'b'], 'b', 'a'), ['a', 'b'], 'already open: the order stays');
  assert.deepEqual(W.openTab([], 'a', null), ['a']);
  const lots = Array.from({ length: W.MAX_TABS }, (_, i) => 't' + i), more = W.openTab(lots, 'new', 't3');
  assert.equal(more.length, W.MAX_TABS); assert.ok(more.includes('new') && more.includes('t3'));
  assert.deepEqual(W.closeTab(['a', 'b', 'c'], 'b', 'b'), { tabs: ['a', 'c'], file: 'c' }); assert.deepEqual(W.closeTab(['a', 'b', 'c'], 'c', 'c'), { tabs: ['a', 'b'], file: 'b' });
  assert.deepEqual(W.closeTab(['a', 'b'], 'a', 'b'), { tabs: ['b'], file: 'b' }, 'closing another tab keeps the active file'); assert.deepEqual(W.closeTab(['a'], 'a', 'a'), { tabs: [], file: null });
  assert.deepEqual(W.moveTab(['a', 'b', 'c'], 'a', 2), ['b', 'c', 'a']); assert.deepEqual(W.moveTab(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b']); assert.deepEqual(W.moveTab(['a', 'b'], 'a', 9), ['b', 'a']); assert.deepEqual(W.moveTab(['a'], 'z', 0), ['a']);
  assert.equal(W.nextTab(['a', 'b', 'c'], 'c', 1), 'a'); assert.equal(W.nextTab(['a', 'b', 'c'], 'a', -1), 'c'); assert.equal(W.nextTab([], null, 1), null); assert.equal(W.nextTab(['a'], 'gone', 1), 'a');
});

test('renamed and deleted files carry their tab and place with them', () => {
  const p = { tabs: ['a.js', 'b.js'], closed: ['old/'], pos: { 'a.js': [2, 1, 0], 'b.js': [9, 9, 9] } };
  assert.deepEqual(W.followMoves(p, [['a.js', 'src/a.js']]), { tabs: ['src/a.js', 'b.js'], closed: ['old/'], pos: { 'src/a.js': [2, 1, 0], 'b.js': [9, 9, 9] } });
});
