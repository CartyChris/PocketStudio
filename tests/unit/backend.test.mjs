// Server hardening: capped body reading (declared and streamed sizes), 413s on every route that reads a body,
// the health endpoint (features only, never secrets), and the anti-framing header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
await build({
  stdin: { contents: ["export * as access from './server/access';", "export * as accessRoute from './app/api/access/route';", "export * as sandbox from './app/api/sandbox/route';",
    "export * as chat from './app/api/ai/chat/route';", "export * as health from './app/api/health/route';", "export { default as nextConfig } from './next.config';"].join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'backend.mjs'), logLevel: 'error', tsconfig: join(root, 'tsconfig.json'), external: ['@vercel/sandbox', 'next']
});
const M = await import(pathToFileURL(join(out, 'backend.mjs')).href);
const H = { host: 'pf.test', origin: 'https://pf.test' };
const streamOf = (n) => new ReadableStream({ start(c) { for (let i = 0; i < n; i += 65536) c.enqueue(new Uint8Array(Math.min(65536, n - i)).fill(120)); c.close(); } });
const req = (path, body, headers = {}) => new Request('https://pf.test' + path, { method: 'POST', body, headers: { ...H, ...headers }, duplex: 'half' });

test('readText: refuses by declared length, by actual stream length, and reads normal bodies', async () => {
  assert.equal(await M.access.readText(req('/x', 'hello'), 10), 'hello');
  await assert.rejects(M.access.readText(req('/x', 'x'.repeat(11)), 10), M.access.TooLarge);
  // No Content-Length (streamed body): still capped while reading.
  const r = req('/x', streamOf(300000));
  assert.equal(r.headers.get('content-length'), null);
  await assert.rejects(M.access.readText(r, 100000), M.access.TooLarge);
  assert.deepEqual(await M.access.readJson(req('/x', '[1,2]')), {}, 'arrays are not accepted as objects');
  assert.deepEqual(await M.access.readJson(req('/x', 'not json')), {});
});

test('routes answer 413 to oversized bodies instead of buffering them', async () => {
  process.env.PF_ACCESS_CODE = 'open sesame';
  let r = await M.accessRoute.POST(req('/api/access', streamOf(50000)));
  assert.equal(r.status, 413);
  r = await M.accessRoute.POST(req('/api/access', JSON.stringify({ code: 'open sesame' })));
  assert.equal(r.status, 200, 'normal bodies still work');
  const cookie = M.access.COOKIE + '=' + M.access.makeCookie();
  r = await M.sandbox.POST(req('/api/sandbox', streamOf(50000), { cookie }));
  assert.ok([413, 501].includes(r.status), 'sandbox: 413, or 501 when sandboxes are not configured before the body is read');
  r = await M.chat.POST(req('/api/ai/chat', streamOf(4_100_000), { 'x-pf-provider': 'ovh' }));
  assert.equal(r.status, 413);
  delete process.env.PF_ACCESS_CODE;
});

test('health: reports switches, never secrets', async () => {
  Object.assign(process.env, { PF_ACCESS_CODE: 'super-secret-code', PF_FREE_AI_KEY: 'gsk_' + 'k'.repeat(40), PF_FREE_AI_PROVIDER: 'groq' });
  const r = await M.health.GET();
  const text = await r.text(), j = JSON.parse(text);
  assert.equal(j.ok, true); assert.equal(j.features.builtInAI, true); assert.equal(j.features.builtInAIProvider, 'groq');
  assert.equal(typeof j.features.terminal, 'boolean');
  assert.ok(!text.includes('super-secret-code') && !text.includes('kkkkkkkk'), 'no secrets in the health report');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  for (const k of ['PF_ACCESS_CODE', 'PF_FREE_AI_KEY', 'PF_FREE_AI_PROVIDER']) delete process.env[k];
});

test('pages are not frameable by other sites; preview files stay shareable with the frame', async () => {
  const rules = await M.nextConfig.headers();
  const all = rules.find((r) => r.source === '/:path*').headers;
  assert.equal(all.find((h) => h.key === 'X-Frame-Options')?.value, 'SAMEORIGIN');
  assert.ok(!all.some((h) => h.key === 'Content-Security-Policy'), 'no page CSP: it would be inherited by the srcdoc preview');
  const vendor = rules.find((r) => r.source === '/vendor/:path*').headers;
  assert.equal(vendor.find((h) => h.key === 'Access-Control-Allow-Origin')?.value, '*');
});
