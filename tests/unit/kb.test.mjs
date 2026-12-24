// The knowledge base: every document is well formed, every code snippet really builds, and search finds the right page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, root } from '../rom/harness.mjs';
import { readDocs, render } from '../../scripts/gen-kb.mjs';

const { buildRom } = await load('lib/forge/index');
const { KB, kbIndex, kbRead, kbSearch, kbSections } = await load('lib/kb/index');
const { kbTools } = await load('lib/kb/tools');
const asset = async (n) => new Uint8Array(readFileSync(root + '/toolchain/dist/' + n));
const docs = readDocs();

/** Code blocks whose first line is "// build: gba" or "; build: nes". */
export function snippets(body) {
  const out = [];
  for (const m of body.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    const b = /^\s*(?:\/\/|;)\s*build:\s*([a-z0-9]+)\s*\n/.exec(m[1]);
    if (b) out.push({ system: b[1], code: m[1] });
  }
  return out;
}
/** A snippet with no entry point gets the smallest program around it. */
export function wrap({ system, code }) {
  if (system === 'gba' || system === 'nds') {
    const src = (code.includes('pocket.h') ? '' : '#include <pocket.h>\n') + code;
    return { 'main.c': /\bmain\s*\(/.test(code) ? src : src + '\nint main(void) { pk_init(); for (;;) pk_flip(); }\n' };
  }
  if (/^(reset|main):/m.test(code)) return { 'main.asm': code };
  const head = { nes: '.org $C000\nreset:\n  jmp reset\n', a26: '.org $F000\nreset:\n  jmp reset\n', gb: '.org $0150\nmain:\n  jr main\n', sms: '.org 0\n  di\n  im 1\n  jp main\n.org $0080\nmain:\n  jr main\n' };
  head.gbc = head.gb; head.gg = head.sms;
  assert.ok(head[system], 'no wrapper for ' + system);
  return { 'main.asm': head[system] + code };
}

test('the bundle is up to date and complete', () => {
  assert.equal(readFileSync(root + '/lib/kb/bundle.generated.ts', 'utf8'), render(docs), 'run: node scripts/gen-kb.mjs');
  assert.equal(new Set(docs.map((d) => d.id)).size, docs.length);
  for (const d of docs) {
    assert.ok(['playbook', 'system', 'craft'].includes(d.kind), d.id + ' kind');
    assert.ok(d.when.length <= 170, d.id + ': "when" is too long for the index (' + d.when.length + ')');
    assert.ok(d.tags.length && d.body.length > 800, d.id + ' is a stub');
    assert.equal((d.body.match(/```/g) || []).length % 2, 0, d.id + ': unclosed code block');
    assert.ok((d.body.match(/^## /gm) || []).length >= 3, d.id + ' needs sections');
  }
});

let count = 0;
for (const d of docs) {
  const list = snippets(d.body);
  if (!list.length) continue;
  test(d.id + ': ' + list.length + ' snippet(s) build', async () => {
    const wrong = [];
    for (const [i, s] of list.entries()) {
      const files = new Map([['rom.json', JSON.stringify({ system: s.system, title: 'Snippet' })], ...Object.entries(wrap(s))]);
      try { const r = await buildRom(files, asset); assert.ok(r.rom.length >= 4096); count++; } catch (e) { wrong.push('#' + (i + 1) + ' (' + s.system + '): ' + e.message); }
    }
    assert.deepEqual(wrong, []);
  });
}
test('snippet total', () => { console.log('# ' + count + ' snippets build'); assert.ok(count > 0); });

test('links between documents point somewhere', () => {
  const ids = new Set(docs.map((d) => d.id));
  for (const d of docs) for (const m of d.body.matchAll(/kb:([a-z0-9-]+)/g)) assert.ok(ids.has(m[1]), d.id + ' links to kb:' + m[1]);
});

test('index, read and search', async () => {
  const index = kbIndex();
  for (const d of KB) assert.ok(index.includes('- ' + d.id + ': '), d.id);
  assert.ok(index.length < 6500, 'the index costs too much prompt: ' + index.length);
  assert.equal(kbRead('nope'), null);
  assert.equal(kbRead(KB[0].id, 'no such heading'), null);
  assert.ok(kbRead(KB[0].id).includes(KB[0].body.slice(0, 80)));
  for (const d of KB) for (const h of kbSections(d.id)) assert.ok(kbRead(d.id, h).includes('## ' + h), d.id + ' > ' + h);
  const wants = [['nes sprite limit per line', 'nes'], ['coyote time', 'game-feel'], ['port a rom to a single html file', 'port-rom-to-html'], ['fix checksum after changing text', 'mod-a-game'], ['gba palette address', 'gba'], ['atari 2600 scanline kernel', 'a2600'], ['virtual dpad touch', 'touch-controls']];
  for (const [q, id] of wants) if (KB.some((d) => d.id === id)) assert.ok(kbSearch(q, 3).some((h) => h.id === id), q + ' -> ' + JSON.stringify(kbSearch(q, 3).map((h) => h.id)));
  assert.deepEqual(kbSearch('the of'), []);
  const [search, read] = kbTools;
  assert.equal(search.name, 'kb.search'); assert.equal(read.name, 'kb.read');
  assert.equal((await search.run({ query: 'sprite' }, {})).ok, true);
  assert.equal((await search.run({}, {})).ok, false);
  assert.match((await read.run({ id: 'zzz' }, {})).text, /no document/);
  assert.match((await read.run({ id: KB[0].id, section: 'zzz' }, {})).text, /Sections:/);
});
