// AI protocol: reply parsing (complete and streaming), planning against a project, context budget, OAuth/SSE client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '_ai-entry.ts'), "export * as P from '../../lib/ai/protocol';\nexport * as OR from '../../lib/ai/openrouter';\n");
await build({ entryPoints: [join(out, '_ai-entry.ts')], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'ai.mjs'), logLevel: 'warning' });
const { P, OR } = await import(pathToFileURL(join(out, 'ai.mjs')).href);

const reply = `I'll add a score counter.

<pf-file path="index.html">
<!doctype html><p id="s">0</p>
</pf-file>

<pf-edit path="game.js">
<<<<<<< SEARCH
let score = 0;
=======
let score = 10;
>>>>>>> REPLACE
<<<<<<< SEARCH
  draw();
=======
  draw();
  hud();
>>>>>>> REPLACE
</pf-edit>
<pf-delete path="old.css"/>
<pf-file path="../evil.js">x</pf-file>
Try tapping the screen.`;

test('parseReply: files, edits, deletes, prose; unsafe paths dropped', () => {
  const { prose, ops } = P.parseReply(reply);
  assert.equal(prose, "I'll add a score counter.\n\nTry tapping the screen.");
  assert.deepEqual(ops.map((o) => o.kind + ':' + o.path), ['file:index.html', 'edit:game.js', 'delete:old.css']);
  assert.equal(ops[0].content, '<!doctype html><p id="s">0</p>\n');
  assert.equal(ops[1].blocks.length, 2);
  assert.deepEqual(ops[1].blocks[1], { search: '  draw();', replace: '  draw();\n  hud();' });
});

test('parseReply: streaming prefix shows a partial file and hides half tags; fences stripped', () => {
  const partial = reply.slice(0, reply.indexOf('</pf-file>') - 5);
  const r = P.parseReply(partial);
  assert.equal(r.ops.length, 1); assert.equal(r.ops[0].done, false);
  assert.equal(P.parseReply('Working <pf-fi').prose, 'Working');
  const fenced = P.parseReply('<pf-file path="a.js">\n```js\nconsole.log(1)\n```\n</pf-file>');
  assert.equal(fenced.ops[0].content, 'console.log(1)\n');
});

test('plan: create/modify/delete with diff stats, failing edits reported, binaries protected', () => {
  const files = { 'game.js': 'let score = 0;\nfunction loop() {\n  draw();\n}\n', 'old.css': 'p{}', 'index.html': '<p>old</p>\n', 'art.png': { bin: true, id: 'x', size: 3, mime: 'image/png' } };
  const { ops } = P.parseReply(reply + '\n<pf-edit path="game.js">\n<<<<<<< SEARCH\nnot there\n=======\nx\n>>>>>>> REPLACE\n</pf-edit><pf-file path="art.png">nope</pf-file>');
  const ch = P.plan(files, ops);
  const by = Object.fromEntries(ch.map((c) => [c.path, c]));
  assert.equal(by['index.html'].status, 'modify'); assert.deepEqual([by['index.html'].add, by['index.html'].del], [1, 1]);
  assert.equal(by['game.js'].after, 'let score = 10;\nfunction loop() {\n  draw();\n  hud();\n}\n');
  assert.match(by['game.js'].problems.join(' '), /Edit 1 did not match/);
  assert.equal(by['old.css'].status, 'delete');
  assert.equal(by['art.png'].noop, true); assert.match(by['art.png'].problems[0], /Binary/);
  assert.equal(P.plan(files, P.parseReply('<pf-delete path="art.png"/>').ops)[0].status, 'delete', 'binary files can be deleted');
  assert.equal(P.plan(files, P.parseReply('<pf-edit path="game.js">\n<<<<<<< SEARCH\nnope\n=======\nx\n>>>>>>> REPLACE\n</pf-edit>').ops)[0].noop, true, 'a failed-only edit is not offered as a change');
  const next = P.applyChanges(files, ch);
  assert.equal(next['old.css'], undefined); assert.equal(next['art.png'].bin, true); assert.match(next['game.js'], /hud\(\)/);
});

test('buildContext: instructions first, current file prioritised, budget respected, minified skipped', () => {
  const files = { 'AGENTS.md': 'Use tabs.', 'index.html': '<p>hi</p>', 'big.js': 'x'.repeat(50000), 'lib.min.js': 'a;'.repeat(5000), 'cur.js': 'current()', 'package-lock.json': '{}' };
  const c = P.buildContext({ files, current: 'cur.js', budget: { chars: 24000 }, errors: ['TypeError at cur.js:1'] });
  assert.match(c.text, /Project instructions \(AGENTS\.md\)[\s\S]*Use tabs\./);
  assert.ok(c.text.indexOf('path="cur.js"') < c.text.indexOf('path="index.html"'));
  assert.deepEqual(c.included.sort(), ['cur.js', 'index.html']);
  assert.deepEqual(c.omitted, ['big.js']);
  assert.ok(!c.text.includes('path="lib.min.js"') && c.text.includes('- lib.min.js'), 'minified: listed in the tree, body never sent');
  assert.match(c.text, /TypeError at cur\.js:1/);
  assert.equal(P.budgetFor(200000).chars, 315000);
});

test('locatePicked finds the defining file and line', () => {
  const files = { 'index.html': '<main>\n  <button id="go" class="btn big">Start</button>\n</main>', 'app.js': 'x' };
  assert.deepEqual(P.locatePicked(files, { selector: '#go', tag: 'button', html: '', text: 'Start', id: 'go', cls: 'btn big', w: 1, h: 1 }), { file: 'index.html', line: 2 });
});

test('openrouter: SSE stream parsing incl. comments, errors mid-stream, proxy fallback', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  globalThis.location = { origin: 'https://pf.test' };
  OR.setKey('sk-or-v1-' + 'b'.repeat(40));
  const sse = (s) => new Response(new ReadableStream({ start(c) { for (const part of s) c.enqueue(new TextEncoder().encode(part)); c.close(); } }));
  let calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    if (String(url).startsWith('https://openrouter.ai')) throw new TypeError('Failed to fetch');
    return sse([': OPENROUTER PROCESSING\n\n', 'data: {"choices":[{"delta":{"content":"Hel"}}]}\n', '\ndata: {"choices":[{"delta":{"content":"lo"},"finish_reason":"stop"}]}\n\n', 'data: [DONE]\n\n']);
  };
  let got = '', meta = [];
  const full = await OR.streamChat('m', [{ role: 'user', content: 'hi' }], { onText: (t) => (got += t), onMeta: (m) => meta.push(m) }, new AbortController().signal);
  assert.equal(full, 'Hello'); assert.equal(got, 'Hello');
  assert.deepEqual(calls, ['https://openrouter.ai/api/v1/chat/completions', '/api/ai/chat']);
  assert.equal(meta.at(-1).finish, 'stop');
  globalThis.fetch = async () => sse(['data: {"choices":[{"delta":{"content":"a"}}]}\n\n', 'data: {"error":{"code":402,"message":"no credits"}}\n\n']);
  await assert.rejects(OR.streamChat('m', [], { onText() {} }, new AbortController().signal), /credits ran out/);
  globalThis.fetch = async () => new Response('{"error":{"message":"bad key"}}', { status: 401 });
  await assert.rejects(OR.streamChat('m', [], { onText() {} }, new AbortController().signal), /did not accept the key/);
});

test('buildContext: files the request is about come first, and long ones show the right parts', () => {
  const long = Array.from({ length: 3000 }, (_, i) => (i === 1500 ? 'function jumpHeight() { return 12; }' : '  row(' + i + ');')).join('\n');
  const files = { 'a.js': 'x'.repeat(2000) + '\n', 'enemy.js': 'const speed = 3;\n' + 'y'.repeat(2500) + '\n', 'world.js': long }, words = P.keywords('Raise `jumpHeight` and make the enemy faster, please');
  assert.deepEqual(words.map((w) => [w.word, w.weight]).slice(0, 2), [['raise', 1], ['jumpheight', 4]]); assert.ok(!words.some((w) => w.word === 'please'));
  const c = P.buildContext({ files, budget: { chars: 12000 }, prompt: 'Raise `jumpHeight` and make the enemy faster' });
  assert.ok(c.text.indexOf('path="enemy.js"') < c.text.indexOf('path="a.js"')); assert.deepEqual(c.parts, ['world.js']); assert.deepEqual(c.omitted, []);
  assert.match(c.text, /\[lines 1495 to 1515 of 3000\]\n  row\(1494\);[\s\S]*function jumpHeight\(\) \{ return 12; \}\n/); assert.ok(c.text.length < 12000);
  const plain = P.buildContext({ files, budget: { chars: 12000 } }); assert.deepEqual(plain.omitted, ['world.js']); assert.deepEqual(plain.parts, []);
});
