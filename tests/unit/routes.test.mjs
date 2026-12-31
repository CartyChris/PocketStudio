// API route handlers, run directly with Request objects. Upstreams (OpenRouter, GitHub,
// Vercel Sandbox, pfterm health) are mocked; the live services are not reachable from CI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
const entry = join(out, '_routes-entry.ts');
writeFileSync(entry, [
  "export * as access from '../../app/api/access/route';",
  "export * as sandbox from '../../app/api/sandbox/route';",
  "export * as chat from '../../app/api/ai/chat/route';",
  "export * as models from '../../app/api/ai/models/route';",
  "export * as github from '../../app/api/github/route';",
  "export * as web from '../../app/api/web/route';",
  "export * as gh from '../../server/github';",
  "export * as sl from '../../lib/ai/models';",
  "export * as mock from '@vercel/sandbox';"
].join('\n'));
await build({
  entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'routes.mjs'), logLevel: 'warning',
  alias: { '@vercel/sandbox': join(root, 'tests', 'mocks', 'vercel-sandbox.mjs') }, tsconfig: join(root, 'tsconfig.json')
});
process.env.PF_ACCESS_CODE = 'open sesame';
process.env.VERCEL = '1';
delete process.env.GITHUB_TOKEN; // the token path is covered separately below
const R = await import(pathToFileURL(join(out, 'routes.mjs')).href);

const H = { host: 'pf.test', origin: 'https://pf.test' };
const req = (path, init = {}) => new Request('https://pf.test' + path, { ...init, headers: { ...H, ...(init.headers || {}) } });
const realFetch = globalThis.fetch;
let routes = [];
globalThis.fetch = async (url, init) => {
  for (const [re, fn] of routes) if (re.test(String(url))) return fn(String(url), init);
  return realFetch(url, init);
};

async function unlock() {
  const r = await R.access.POST(req('/api/access', { method: 'POST', body: JSON.stringify({ code: 'open sesame' }) }));
  assert.equal(r.status, 200);
  const c = r.headers.get('set-cookie');
  assert.match(c, /pf_access=.+HttpOnly; SameSite=Strict/);
  return c.split(';')[0];
}

test('access: status, wrong code, cross-site, right code, cookie verify', async () => {
  let r = await R.access.GET(req('/api/access'));
  assert.deepEqual(await r.json(), { enabled: true, unlocked: false, sandbox: true });
  r = await R.access.POST(req('/api/access', { method: 'POST', body: JSON.stringify({ code: 'nope' }), headers: { 'x-forwarded-for': '9.9.9.1' } }));
  assert.equal(r.status, 401);
  r = await R.access.POST(new Request('https://pf.test/api/access', { method: 'POST', body: '{"code":"open sesame"}', headers: { host: 'pf.test', origin: 'https://evil.test' } }));
  assert.equal(r.status, 403);
  const cookie = await unlock();
  r = await R.access.GET(req('/api/access', { headers: { cookie } }));
  assert.equal((await r.json()).unlocked, true);
  r = await R.access.GET(req('/api/access', { headers: { cookie: cookie.slice(0, -2) + 'xx' } }));
  assert.equal((await r.json()).unlocked, false, 'tampered cookie rejected');
});

test('access: attempt limiter kicks in after 8 tries per IP', async () => {
  let last;
  for (let i = 0; i < 10; i++) last = await R.access.POST(req('/api/access', { method: 'POST', body: '{"code":"x"}', headers: { 'x-forwarded-for': '7.7.7.7' } }));
  assert.equal(last.status, 429);
});

test('sandbox: requires cookie; create/shell/extend/stop flow against SDK double', async () => {
  let r = await R.sandbox.POST(req('/api/sandbox', { method: 'POST', body: '{"action":"create"}' }));
  assert.equal(r.status, 401);
  const cookie = await unlock();
  routes = [[/sb-8080\.example\.test\/health/, () => new Response('{"ok":true}')]];
  r = await R.sandbox.POST(req('/api/sandbox', { method: 'POST', body: '{"action":"create","minutes":999}', headers: { cookie } }));
  assert.equal(r.status, 200);
  const c = await r.json();
  assert.match(c.name, /^pf-[a-z0-9]{14}$/);
  assert.equal(c.bridge, 'https://sb-8080.example.test');
  assert.equal(c.timeoutMs, 300 * 60 * 1000, 'minutes clamped to 300');
  assert.ok(c.bridgeToken.length >= 24);
  const created = R.mock.calls.find((x) => x[0] === 'create')[1];
  assert.deepEqual(created.ports, [8080, 3000, 5173, 8000]);
  const run = R.mock.calls.filter((x) => x[0] === 'runCommand').map((x) => x[1]).find((x) => x.detached);
  assert.equal(run.env.PFTERM_TOKEN, c.bridgeToken, 'bridge gets the token through env, not argv');
  r = await R.sandbox.POST(req('/api/sandbox', { method: 'POST', body: JSON.stringify({ action: 'shell', name: c.name }), headers: { cookie } }));
  assert.deepEqual(await r.json(), { url: 'wss://pty.example.test/x', token: 'tok-' + c.name });
  r = await R.sandbox.POST(req('/api/sandbox', { method: 'POST', body: JSON.stringify({ action: 'shell', name: '../etc' }), headers: { cookie } }));
  assert.equal(r.status, 400);
  r = await R.sandbox.POST(req('/api/sandbox', { method: 'POST', body: JSON.stringify({ action: 'stop', name: 'pf-aaaaaaaaaaaaaa' }), headers: { cookie } }));
  assert.equal(r.status, 502); assert.match((await r.json()).error, /stopped/);
  r = await R.sandbox.POST(req('/api/sandbox', { method: 'POST', body: JSON.stringify({ action: 'stop', name: c.name }), headers: { cookie } }));
  assert.equal(r.status, 200);
});

test('ai chat proxy: key required, forwards stream and headers, never echoes key', async () => {
  let r = await R.chat.POST(req('/api/ai/chat', { method: 'POST', body: '{}' }));
  assert.equal(r.status, 401);
  let seen;
  routes = [[/openrouter\.ai\/api\/v1\/chat/, (u, init) => { seen = init; return new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }); }]];
  const key = 'sk-or-v1-' + 'a'.repeat(40);
  r = await R.chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"x","stream":true}', headers: { 'x-openrouter-key': key } }));
  assert.equal(r.status, 200);
  assert.equal(seen.headers.authorization, 'Bearer ' + key);
  assert.equal(seen.headers['X-Title'], 'PocketStudio');
  const text = await r.text();
  assert.match(text, /\[DONE\]/); assert.ok(!text.includes(key));
});

test('models: slimmed list with prices per million tokens', async () => {
  routes = [[/openrouter\.ai\/api\/v1\/models/, () => Response.json({ data: [
    { id: 'a/b', name: 'B', context_length: 1000, pricing: { prompt: '0.000003', completion: '0.000015' }, architecture: { input_modalities: ['text', 'image'] } },
    { id: 'c/d:free', pricing: { prompt: '0', completion: '0' } }, { bogus: 1 }] })]];
  const r = await R.models.GET();
  const j = await r.json();
  assert.equal(j.models.length, 2);
  assert.deepEqual(j.models[0], { id: 'a/b', name: 'B', ctx: 1000, inPrice: 3, outPrice: 15, vision: true, free: false, created: 0 });
  assert.equal(j.models[1].free, true);
});

test('github: repo parsing accepts links and refs, rejects traversal', () => {
  const p = R.gh.parseRepo;
  assert.deepEqual(p('vercel/next.js'), { repo: 'vercel/next.js', ref: '' });
  assert.deepEqual(p('https://github.com/godotengine/godot-demo-projects/tree/4.3'), { repo: 'godotengine/godot-demo-projects', ref: '4.3' });
  assert.deepEqual(p('git@x'), null);
  assert.deepEqual(p('a/b@feature/x'), { repo: 'a/b', ref: 'feature/x' });
  assert.deepEqual(p('github.com/a/b.git'), { repo: 'a/b', ref: '' });
  assert.equal(p('a/..'), null); assert.equal(p('a/b@../../x'), null); assert.equal(p('a b/c'), null);
});

test('github: streams codeload zip, falls back when API is rate limited, caps size', async () => {
  const zip = new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]);
  let got = [];
  routes = [
    [/api\.github\.com\/repos\/o\/r$/, () => new Response('{"message":"rate limited"}', { status: 403 })],
    [/codeload\.github\.com\/o\/r\/zip\/HEAD/, (u) => { got.push(u); return new Response(zip, { headers: { 'content-length': '7' } }); }]
  ];
  let r = await R.github.GET(req('/api/github?repo=o/r'));
  assert.equal(r.status, 200);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), zip);
  routes = [
    [/api\.github\.com\/repos\/o\/big$/, () => Response.json({ full_name: 'o/big', default_branch: 'main', size: 1 })],
    [/codeload\.github\.com\/o\/big\/zip\/main/, () => new Response(new Uint8Array(10), { headers: { 'content-length': String(200 * 1024 * 1024) } })]
  ];
  r = await R.github.GET(req('/api/github?repo=o/big'));
  assert.equal(r.status, 413);
  routes = [[/api\.github\.com\/repos\/o\/missing$/, () => new Response('{}', { status: 404 })]];
  r = await R.github.GET(req('/api/github?repo=o/missing'));
  assert.equal(r.status, 404);
  r = await R.github.GET(new Request('https://pf.test/api/github?repo=o/r', { headers: { host: 'pf.test', origin: 'https://evil.test' } }));
  assert.equal(r.status, 403);
});

test('github: user token switches to the authenticated zipball API', async () => {
  let auth;
  routes = [
    [/api\.github\.com\/repos\/o\/p$/, () => Response.json({ full_name: 'o/p', default_branch: 'dev', size: 1, private: true })],
    [/api\.github\.com\/repos\/o\/p\/zipball\/dev/, (u, init) => { auth = init.headers.authorization; return new Response(new Uint8Array([1])); }]
  ];
  const r = await R.github.GET(req('/api/github?repo=o/p', { headers: { 'x-github-token': 'ghp_' + 'x'.repeat(36) } }));
  assert.equal(r.status, 200); assert.equal(r.headers.get('x-pf-ref'), 'dev');
  assert.equal(auth, 'Bearer ghp_' + 'x'.repeat(36));
});

test('web: same origin only, fixed jobs, no private or pirate addresses, files only from the list', async () => {
  const go = (q, h = {}) => R.web.GET(req('/api/web?' + q, { headers: h })), err = async (r) => (await r.json()).error;
  assert.equal((await R.web.GET(new Request('https://pf.test/api/web?do=read&url=https://a.org/', { headers: { host: 'pf.test', origin: 'https://evil.org' } }))).status, 403);
  for (const q of ['', 'do=read', 'do=steal&url=https://a.org', 'do=find&src=github&topic=mods&q=x', 'do=find&src=mdn&topic=nope&q=x', 'do=find&src=mdn&topic=making&q=']) assert.equal((await go(q)).status, 400, q);
  let r = await go('do=read&url=' + encodeURIComponent('http://169.254.169.254/latest/meta-data/')); assert.equal(r.status, 400); assert.match(await err(r), /public internet/);
  r = await go('do=read&url=https://vimm.net/vault'); assert.equal(r.status, 403);
  r = await go('do=file&url=https://example.org/game.gb'); assert.equal(r.status, 403); assert.match(await err(r), /download it there/);
});
