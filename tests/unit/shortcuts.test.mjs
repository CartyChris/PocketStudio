// Keyboard shortcuts (lib/core/shortcuts.ts): the right symbols per system, exact matches, and no two for the same keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'tests', '.out', 'shortcuts.mjs');
await build({ stdin: { contents: "export * from './lib/core/shortcuts'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const S = await import(out);
const ev = (key, o = {}) => ({ key, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });

test('shown the way each system writes them', () => {
  assert.deepEqual(S.keysOf('Mod+Shift+F', false), ['Ctrl', 'Shift', 'F']); assert.deepEqual(S.keysOf('Mod+Shift+F', true), ['⇧', '⌘', 'F']);
  assert.deepEqual(S.keysOf('Shift+Alt+F', true), ['⌥', '⇧', 'F']); assert.deepEqual(S.keysOf('Ctrl+`', true), ['⌃', '`']); assert.deepEqual(S.keysOf('Mod+Enter', true), ['⌘', '↩']); assert.deepEqual(S.keysOf('Mod+Enter', false), ['Ctrl', 'Enter']); assert.deepEqual(S.keysOf('?', false), ['?']);
});
test('matching is exact: no extra keys, the right key for the system, any keyboard layout for signs', () => {
  assert.ok(S.hits(ev('F', { ctrlKey: true, shiftKey: true }), 'Mod+Shift+F', false)); assert.ok(!S.hits(ev('f', { ctrlKey: true }), 'Mod+Shift+F', false)); assert.ok(!S.hits(ev('F', { ctrlKey: true, shiftKey: true, altKey: true }), 'Mod+Shift+F', false));
  assert.ok(S.hits(ev('F', { metaKey: true, shiftKey: true }), 'Mod+Shift+F', true)); assert.ok(!S.hits(ev('F', { ctrlKey: true, shiftKey: true }), 'Mod+Shift+F', true));
  assert.ok(S.hits(ev('>', { ctrlKey: true, shiftKey: true, code: 'Period' }), 'Mod+Shift+.', false)); assert.ok(S.hits(ev(':', { ctrlKey: true, shiftKey: true, code: 'Period' }), 'Mod+Shift+.', false));
  assert.equal(S.find(ev('&', { altKey: true, code: 'Digit1' }), false)?.id, 'view-projects', 'a French keyboard'); assert.equal(S.find(ev('™', { altKey: true, code: 'Digit2' }), true)?.id, 'view-code', 'Option writes another sign on a Mac'); assert.ok(S.hits(ev('g', { ctrlKey: true }), 'Ctrl+G', true)); assert.ok(S.hits(ev('`', { ctrlKey: true, code: 'Backquote' }), 'Ctrl+`', false));
});
test('switching browser tabs stays with the browser, and signs that need Option can still be typed', () => {
  for (const n of [1, 2, 3, 4, 5]) for (const mac of [true, false]) assert.equal(S.find(ev(String(n), { [mac ? 'metaKey' : 'ctrlKey']: true, code: 'Digit' + n }), mac), undefined);
  assert.equal(S.find(ev('2', { ctrlKey: true, altKey: true, code: 'Digit2' }), false), undefined, 'AltGr on Windows');
  assert.ok(S.writes(ev('[', { altKey: true, code: 'Digit5' })), 'German Mac'); assert.ok(S.writes(ev('#', { altKey: true, code: 'Digit3' })), 'British Mac'); assert.ok(!S.writes(ev('£', { altKey: true, code: 'Digit3' }))); assert.ok(!S.writes(ev('3', { altKey: true, code: 'Digit3' })));
});
test('the table: every entry has a name, and studio-wide keys are unique on both systems', () => {
  for (const mac of [true, false]) { const all = S.SHORTCUTS.filter((s) => s.id).map((s) => S.keysOf(s.keys, mac).join('')); assert.equal(new Set(all).size, all.length); }
  assert.equal(new Set(S.SHORTCUTS.map((s) => s.group + s.label)).size, S.SHORTCUTS.length);
  for (const s of S.SHORTCUTS) { assert.match(s.label, /^[A-Z]/); assert.ok(!/[.!]$/.test(s.label)); }
  // Keys a browser keeps for itself or that people rely on in every page.
  const never = ['Mod+T', 'Mod+N', 'Mod+W', 'Mod+R', 'Mod+L', 'Mod+C', 'Mod+V', 'Mod+X', 'Mod+A', 'Mod+Shift+T', 'Mod+Shift+N', 'Mod+Shift+I', 'Mod+Shift+J', 'Mod+Shift+C', 'Mod+Shift+R', 'Mod+1', 'Mod+2', 'Mod+3', 'Mod+4', 'Mod+5'];
  for (const s of S.SHORTCUTS) assert.ok(!never.includes(s.keys), s.keys);
  assert.equal(S.find(ev('?', { shiftKey: true }), false)?.id, 'shortcuts'); assert.equal(S.find(ev('x'), false), undefined); assert.equal(S.find(ev('F', { ctrlKey: true, shiftKey: true }), false)?.id, 'search');
});
