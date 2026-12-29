// The first screen's decisions (lib/core/home.ts): kinds, search and order, covers, template groups.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out', 'home.mjs');
await build({ stdin: { contents: "export * from './lib/core/home'; export { READY } from './lib/core/ideas'; export { detectTarget } from './lib/preview/runtimes'", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const { arrange, backupLine, cleanHome, cover, detectTarget, groupOf, HOME_DEFAULTS, kindOf, kindsIn, READY, togglePin } = await import(out);
const tpl = (id) => JSON.parse(readFileSync(join(root, 'templates', id, 'template.json'), 'utf8'));
const templates = readdirSync(join(root, 'templates')).filter((d) => existsSync(join(root, 'templates', d, 'template.json')));
/** The files of a template: text as text, anything else as a stored file. */
function filesOf(id) {
  const top = join(root, 'templates', id), files = {};
  for (const e of readdirSync(top, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || e.name === 'template.json') continue;
    const path = join(e.parentPath, e.name).slice(top.length + 1);
    files[path] = /\.(html|css|m?js|tsx?|json|c|h|asm|py|md|txt|svg)$/.test(path) ? readFileSync(join(top, path), 'utf8') : { bin: true, id: 'x', size: 1, mime: '' };
  }
  return files;
}
const kind = (id) => { const f = filesOf(id); return kindOf(f, detectTarget(f)); };

test('every kind of project is recognised from its files', () => {
  for (const id of ['arcade', 'breakout', 'platformer', 'leveled']) assert.deepEqual(kind(id), { kind: 'game' }, id);
  for (const id of ['blank', 'dashboard', 'todo', 'modules', 'react', 'react-native', 'three']) assert.deepEqual(kind(id), { kind: 'web' }, id);
  assert.equal(kind('python').kind, 'python'); assert.equal(kind('wasi').kind, 'other');
  assert.deepEqual(['make-gba', 'make-nds', 'make-gbc', 'make-nes', 'make-a26', 'nes', 'gba'].map((id) => kind(id).system), ['Game Boy Advance', 'Nintendo DS', 'Game Boy Color', 'NES', 'Atari 2600', 'NES', 'Game Boy Advance']);
  for (const bad of ['{', 'null', '{"system":5}', '{"system":"constructor"}']) assert.deepEqual(kindOf({ 'rom.json': bad }, { kind: 'emulator' }), { kind: 'console', system: undefined }, bad);
  assert.deepEqual(kindOf({}, { kind: 'empty' }), { kind: 'other' });
});

const list = [
  { id: 'a', name: 'Zebra run', updatedAt: 50, bytes: 10, kind: 'game' }, { id: 'b', name: 'level 10', updatedAt: 40, bytes: 900, kind: 'console', system: 'SNES' },
  { id: 'c', name: 'Level 9', updatedAt: 30, bytes: 30, kind: 'console', system: 'NES' }, { id: 'd', name: 'Budget', updatedAt: 20, bytes: 40, kind: 'web' }, { id: 'e', name: 'Old one', updatedAt: 10, bytes: 40 }
];
const ids = (o) => arrange(list, { ...HOME_DEFAULTS, ...o }).map((p) => p.id).join('');

test('search, filter, order and pins', () => {
  assert.equal(ids({}), 'abcde'); assert.equal(ids({ sort: 'name' }), 'dcbea', 'numbers count as numbers, capitals do not matter'); assert.equal(ids({ sort: 'size' }), 'bdeca'); assert.equal(ids({ sort: 'kind' }), 'dacbe');
  assert.equal(ids({ q: 'LEVEL' }), 'bc'); assert.equal(ids({ q: ' snes  level ' }), 'b'); assert.equal(ids({ q: 'console' }), 'bc'); assert.equal(ids({ q: 'nothing' }), '');
  assert.equal(ids({ kind: 'console' }), 'bc'); assert.equal(ids({ kind: 'other' }), 'e');
  assert.equal(ids({ pins: ['e', 'c', 'gone'] }), 'ceabd'); assert.equal(ids({ pins: ['e'], q: 'level' }), 'bc');
  assert.deepEqual(kindsIn(list), ['web', 'game', 'console', 'other']); assert.deepEqual(list.map((p) => p.id).join(''), 'abcde', 'the list itself is not changed');
  assert.deepEqual(togglePin(togglePin([], 'a'), 'b'), ['a', 'b']); assert.deepEqual(togglePin(['a', 'b'], 'a'), ['b']);
});

test('500 projects are put in order quickly', () => {
  const many = Array.from({ length: 500 }, (_, i) => ({ id: 'p' + i, name: 'Project ' + (i * 7919) % 500, updatedAt: i, bytes: i, kind: 'web' })), t = performance.now();
  for (let i = 0; i < 10; i++) arrange(many, { ...HOME_DEFAULTS, sort: 'name', q: 'project', pins: ['p3'] });
  assert.ok(performance.now() - t < 1500, 'ten times in ' + (performance.now() - t) + ' ms');
});

test('stored settings are cleaned', () => {
  for (const v of [null, 5, 'x', [], {}, { sort: 'toString', kind: 'x', pins: 'a', welcomed: 1 }]) assert.deepEqual(cleanHome(v), HOME_DEFAULTS);
  assert.deepEqual(cleanHome({ sort: 'size', kind: 'game', pins: ['a', 4, 'a', 'b', 'x'.repeat(99)], welcomed: true }), { sort: 'size', kind: 'game', pins: ['a', 'b'], welcomed: true });
});

test('covers repeat for the same project, differ between projects, and are mirrored', () => {
  assert.deepEqual(cover('Crag Caper', 'console'), cover(' crag caper', 'console')); assert.notDeepEqual(cover('Crag Caper', 'console'), cover('Crag Caper', 'web'));
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const c = cover('Project ' + i, 'web'), has = new Set(c.cells.map(String)); seen.add(JSON.stringify(c));
    assert.ok(c.cells.length); assert.equal(has.size, c.cells.length); for (const [x, y] of c.cells) assert.ok(x >= 0 && x < 5 && y >= 0 && y < 5 && has.has([4 - x, y] + ''));
  }
  assert.ok(seen.size > 195, seen.size + ' of 200 differ'); assert.ok(cover('', 'other').cells.length && cover('🦊 дом', 'game').bg);
});

test('every template has a group, and the ready ideas open ones that need no download', () => {
  const by = Object.groupBy(templates, (id) => groupOf(tpl(id).tags));
  assert.deepEqual(by.games, ['arcade', 'breakout', 'leveled', 'platformer', 'racer', 'roguelike', 'towers']); assert.deepEqual(by.apps, ['blank', 'budget', 'dashboard', 'react', 'react-native', 'slides', 'synth', 'todo']); assert.deepEqual(by.learn, ['modules', 'python', 'three', 'wasi']);
  assert.equal(by.console.length, templates.length - 19); assert.equal(groupOf([]), 'apps');
  const art = readFileSync(join(root, 'components', 'HomeArt.tsx'), 'utf8'); for (const id of templates) assert.ok(new RegExp("^  .*?'?\\b" + id + "'?: (<|machine)", 'm').test(art), id + ' has its own scene');
  for (const [idea, id] of [...READY, ['play a game', 'breakout']]) { assert.ok(templates.includes(id), idea); assert.ok(!/https?:\/\/(?!www\.w3\.org)|esm\.sh/.test(Object.values(filesOf(id)).filter((x) => typeof x === 'string').join('\n').replace(/README[\s\S]*/, '')), id + ' works offline'); }
});

test('the backup line in Details', () => {
  assert.equal(backupLine({ createdAt: 5, updatedAt: 9 }, 0), 'never'); assert.equal(backupLine({ createdAt: 5, updatedAt: 9 }, 4), 'never');
  assert.equal(backupLine({ createdAt: 5, updatedAt: 9 }, 7), 'before'); assert.equal(backupLine({ updatedAt: 9 }, 9), 'current');
});
