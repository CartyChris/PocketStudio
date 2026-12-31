// The studio's own parts over a bad connection, and what happens when the package server is down.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../rom/harness.mjs';
const S = await load('lib/core/sturdy'), D = await load('lib/preview/cdn'), A = await load('lib/preview/assemble'), real = globalThis.fetch;
const answers = (list) => { let n = 0; globalThis.fetch = async () => { const a = list[Math.min(n++, list.length - 1)]; if (a instanceof Error) throw a; return a(); }; return () => n; };
beforeEach(() => { globalThis.fetch = real; D.forgetCdn(); });
test('a short interruption, a busy server and a body that breaks off are tried again; a missing file is not', async () => {
  const cut = () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(3)); c.error(new Error('gone')); } })), ok = () => new Response('all', { headers: { 'content-type': 'text/x' } });
  let n = answers([new TypeError('Failed to fetch'), cut, ok]); const r = await S.sturdy('/x', [1, 1]); assert.equal(await r.text(), 'all'); assert.equal(r.headers.get('content-type'), 'text/x'); assert.equal(n(), 3);
  n = answers([() => new Response('', { status: 503 }), ok]); assert.ok((await S.sturdy('/x', [1, 1])).ok); assert.equal(n(), 2);
  n = answers([() => new Response('no', { status: 404 })]); assert.equal((await S.sturdy('/x', [1, 1])).status, 404); assert.equal(n(), 1);
  n = answers([new TypeError('off')]); await assert.rejects(S.sturdy('/x', [1, 1]), /off/); assert.equal(n(), 3);
});
test('a failure is not remembered, a find is', async () => {
  const m = new Map(); let n = 0; const make = async () => { n++; if (n === 1) throw new Error('x'); return n === 2 ? null : 'part'; };
  assert.equal(await S.remember(m, 'k', make), null); assert.equal(await S.remember(m, 'k', make), null); assert.equal(await S.remember(m, 'k', make), 'part'); assert.equal(await S.remember(m, 'k', make), 'part'); assert.equal(n, 3);
});
test('packages come from jsDelivr while esm.sh is down', async () => {
  let n = answers([new TypeError('x')]); assert.equal(await D.esmShWorks(0), false); assert.equal(await D.esmShWorks(1000), false); assert.equal(n(), 1, 'asked once, not on every run'); answers([() => new Response('ok')]); assert.equal(await D.esmShWorks(130000), true);
  const input = { files: { 'index.html': '<script type="module" src="a.js"></script>', 'a.js': "import c from 'canvas-confetti'; c();" }, mode: 'preview', vendor: 'https://pf.test/vendor/', getBlob: async () => undefined };
  assert.match(JSON.stringify((await A.assemble(input)).imports), /esm\.sh\/canvas-confetti/); assert.match(JSON.stringify((await A.assemble({ ...input, cdn: 'jsdelivr' })).imports), /cdn\.jsdelivr\.net\/npm\/canvas-confetti\/\+esm/);
});
