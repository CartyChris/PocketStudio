// AI providers: registry rules, the multi-provider client (direct vs relay), the relay route
// (fixed hosts only, keys never echoed) and the built-in AI (model allowlist, per-IP limit, access code).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
const entry = join(out, '_providers-entry.ts');
writeFileSync(entry, [
  "export * as PV from '../../lib/ai/providers';",
  "export * as C from '../../lib/ai/client';",
  "export * as K from '../../lib/ai/keys';",
  "export * as chat from '../../app/api/ai/chat/route';",
  "export * as models from '../../app/api/ai/models/route';",
  "export * as house from '../../app/api/ai/house/route';",
  "export * as access from '../../server/access';"
].join('\n'));
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'providers.mjs'), logLevel: 'warning', tsconfig: join(root, 'tsconfig.json') });
const { PV, C, K, chat, models, house, access } = await import(pathToFileURL(join(out, 'providers.mjs')).href);

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
globalThis.localStorage = mem(); globalThis.sessionStorage = mem();
globalThis.location = { origin: 'https://pf.test' };
const sse = (...parts) => new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } }), { headers: { 'content-type': 'text/event-stream' } });
const OK = 'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
const H = { host: 'pf.test', origin: 'https://pf.test', 'x-forwarded-for': '203.0.113.7' };
const req = (path, init = {}) => new Request('https://pf.test' + path, { ...init, headers: { ...H, ...(init.headers || {}) } });

test('registry: relay hosts are fixed https URLs; local and custom are never relayed', () => {
  for (const id of PV.RELAY_IDS) assert.match(PV.providerById(id).base, /^https:\/\/[a-z0-9.-]+\//, id);
  assert.ok(!PV.RELAY_IDS.includes('local') && !PV.RELAY_IDS.includes('custom') && !PV.RELAY_IDS.includes('house'));
  assert.ok(!PV.PROVIDERS.some((p) => /github/i.test(p.base)), 'GitHub Models was retired in July 2026');
  for (const p of PV.PROVIDERS) if (p.defaultModel) assert.match(p.defaultModel, PV.MODEL_RE, p.id);
});

test('registry: tags, base URL cleaning, generic model lists', () => {
  assert.deepEqual(PV.tagsFor('openrouter', 'cognitivecomputations/dolphin-mistral-24b-venice-edition:free'), ['free', 'uncensored']);
  assert.deepEqual(PV.tagsFor('openrouter', 'anthropic/claude-sonnet-5'), []);
  assert.deepEqual(PV.tagsFor('local', 'qwen2.5-coder:14b'), ['free', 'code']);
  assert.ok(PV.tagsFor('openrouter', 'nousresearch/hermes-4-70b').includes('uncensored'));
  assert.equal(PV.cleanBase('http://localhost:11434/v1/'), 'http://localhost:11434/v1');
  assert.equal(PV.cleanBase('https://api.example.com/v1/chat/completions'), 'https://api.example.com/v1');
  assert.equal(PV.cleanBase('http://evil.example/v1'), null, 'plain http only for this computer');
  assert.equal(PV.cleanBase('https://user:pw@x.example/v1'), null);
  assert.equal(PV.cleanBase('javascript:alert(1)'), null);
  const g = PV.slimGeneric('gemini', { data: [{ id: 'models/gemini-flash-latest' }, { id: 'models/gemini-embedding-001' }, { id: 'models/imagen-4' }] });
  assert.deepEqual(g.map((m) => m.id), ['gemini-flash-latest']);
  const q = PV.slimGeneric('groq', { data: [{ id: 'openai/gpt-oss-120b', context_window: 131072, created: 2 }, { id: 'whisper-large-v3' }, { id: 'x', active: false }, { id: 'bad id with spaces' }] });
  assert.deepEqual(q.map((m) => [m.id, m.ctx, m.free]), [['openai/gpt-oss-120b', 131072, true]]);
});

test('built-in AI config: off without a key; OpenRouter allows only free models unless a list is given', () => {
  assert.equal(PV.houseConfig({}).enabled, false);
  assert.equal(PV.houseConfig({ PF_FREE_AI_KEY: 'k'.repeat(20), PF_FREE_AI_PROVIDER: 'local' }).enabled, false, 'local cannot be a house provider');
  const or = PV.houseConfig({ PF_FREE_AI_KEY: 'sk-or-v1-' + 'a'.repeat(40) });
  assert.ok(or.enabled && or.anyFree && or.limit === 30);
  assert.ok(PV.houseAllows(or, 'qwen/qwen3-coder:free')); assert.ok(!PV.houseAllows(or, 'anthropic/claude-opus-5'));
  const gq = PV.houseConfig({ PF_FREE_AI_KEY: 'gsk_' + 'a'.repeat(30), PF_FREE_AI_PROVIDER: 'groq', PF_FREE_AI_MODELS: 'openai/gpt-oss-120b, bad id', PF_FREE_AI_LIMIT: '2' });
  assert.deepEqual([gq.provider, gq.models, gq.limit, gq.anyFree], ['groq', ['openai/gpt-oss-120b'], 2, false]);
  assert.ok(!PV.houseAllows(gq, 'x:free'));
});

test('client: Groq (no CORS) goes straight to the relay; Gemini direct; local failure explains OLLAMA_ORIGINS', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push([String(url), init.headers]); return sse(OK); };
  K.setKey('groq', 'gsk_' + 'g'.repeat(30));
  assert.equal(await C.chat('groq', 'openai/gpt-oss-120b', [], { onText() {} }, new AbortController().signal), 'ok');
  assert.equal(calls[0][0], '/api/ai/chat');
  assert.equal(calls[0][1]['x-pf-provider'], 'groq'); assert.equal(calls[0][1]['x-pf-key'], 'gsk_' + 'g'.repeat(30));
  K.setKey('gemini', 'AIza' + 'x'.repeat(35));
  calls.length = 0;
  await C.chat('gemini', 'gemini-flash-latest', [], { onText() {} }, new AbortController().signal);
  assert.equal(calls[0][0], 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(calls[0][1].authorization, 'Bearer AIza' + 'x'.repeat(35));
  // Reasoning streamed as reasoning_content (Groq, DeepSeek style).
  let reasoning = '';
  globalThis.fetch = async () => sse('data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}\n\n', OK);
  await C.chat('gemini', 'm', [], { onText() {}, onReasoning: (r) => (reasoning += r) }, new AbortController().signal);
  assert.equal(reasoning, 'hmm');
  // Local: direct only, never relayed; a clear message when Ollama refuses the browser.
  assert.ok(K.setBase('local', 'http://localhost:11434/v1'));
  calls.length = 0;
  globalThis.fetch = async (url) => { calls.push([String(url)]); throw new TypeError('Failed to fetch'); };
  await assert.rejects(C.chat('local', 'dolphin3', [], { onText() {} }, new AbortController().signal), /OLLAMA_ORIGINS/);
  assert.deepEqual(calls.map((c) => c[0]), ['http://localhost:11434/v1/chat/completions']);
  // Missing key: a clear message, no network call.
  calls.length = 0;
  await assert.rejects(C.chat('cerebras', 'gpt-oss-120b', [], { onText() {} }, new AbortController().signal), /Add your Cerebras key/);
  assert.equal(calls.length, 0);
  // Ready providers: keyless OVH only once switched on.
  assert.ok(!K.isReady('ovh')); K.enableKeyless('ovh', true); assert.ok(K.isReady('ovh'));
  assert.deepEqual(K.readyProviders(false), ['gemini', 'groq', 'ovh', 'local']);
  assert.match(C.friendly('house', 429, ''), /built-in AI limit/);
});

test('relay route: only listed providers, fixed URLs, key forwarded once and never echoed', async () => {
  let seen = null;
  globalThis.fetch = async (url, init) => { seen = [String(url), init.headers]; return sse(OK); };
  for (const bad of ['custom', 'local', 'evil', 'https://evil.example']) {
    const r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{}', headers: { 'x-pf-provider': bad, 'x-pf-key': 'k'.repeat(30) } }));
    assert.equal(r.status, 400, bad);
  }
  assert.equal(seen, null, 'nothing was fetched for refused providers');
  let r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{}', headers: { 'x-pf-provider': 'groq' } }));
  assert.equal(r.status, 401);
  const key = 'gsk_' + 'z'.repeat(40);
  r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"openai/gpt-oss-120b","stream":true}', headers: { 'x-pf-provider': 'groq', 'x-pf-key': key } }));
  assert.equal(r.status, 200);
  assert.equal(seen[0], 'https://api.groq.com/openai/v1/chat/completions'); assert.equal(seen[1].authorization, 'Bearer ' + key);
  assert.ok(!(await r.text()).includes(key));
  // Keyless OVH relays without an Authorization header.
  r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"m"}', headers: { 'x-pf-provider': 'ovh' } }));
  assert.equal(r.status, 200); assert.equal(seen[1].authorization, undefined);
  // Cross-site requests are refused.
  r = await chat.POST(new Request('https://pf.test/api/ai/chat', { method: 'POST', body: '{}', headers: { host: 'pf.test', origin: 'https://evil.example', 'x-pf-provider': 'ovh' } }));
  assert.equal(r.status, 403);
  // Model lists through the relay.
  globalThis.fetch = async (url, init) => { seen = [String(url), init.headers]; return Response.json({ data: [{ id: 'openai/gpt-oss-20b', context_window: 131072 }, { id: 'whisper-large-v3' }] }); };
  r = await models.POST(req('/api/ai/models', { method: 'POST', body: '{}', headers: { 'x-pf-provider': 'groq', 'x-pf-key': key } }));
  assert.equal(seen[0], 'https://api.groq.com/openai/v1/models');
  assert.deepEqual((await r.json()).models.map((m) => m.id), ['openai/gpt-oss-20b']);
});

test('built-in AI route: off by default; free models only; per-IP hourly limit; optional access code; key hidden', async () => {
  delete process.env.PF_FREE_AI_KEY;
  assert.deepEqual(await (await house.GET()).json(), { enabled: false });
  let r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"a:free"}', headers: { 'x-pf-provider': 'house' } }));
  assert.equal(r.status, 404);
  const secret = 'sk-or-v1-' + 's'.repeat(40);
  Object.assign(process.env, { PF_FREE_AI_KEY: secret, PF_FREE_AI_LIMIT: '2' });
  const info = await (await house.GET()).json();
  assert.deepEqual(info, { enabled: true, provider: 'openrouter', label: 'OpenRouter', models: [], anyFree: true, needsCode: false, limit: 2 });
  assert.ok(!JSON.stringify(info).includes(secret));
  let seen = null;
  globalThis.fetch = async (url, init) => { seen = [String(url), init.headers]; return sse(OK); };
  r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"anthropic/claude-opus-5"}', headers: { 'x-pf-provider': 'house' } }));
  assert.equal(r.status, 400, 'paid models are refused, so the deployer is never billed');
  assert.equal(seen, null);
  const ip = { 'x-forwarded-for': '198.51.100.' + Math.floor(Math.random() * 200) };
  for (let i = 0; i < 2; i++) {
    r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"qwen/qwen3-coder:free"}', headers: { 'x-pf-provider': 'house', ...ip } }));
    assert.equal(r.status, 200); assert.equal(r.headers.get('x-pf-left'), String(1 - i));
    assert.ok(!(await r.text()).includes(secret));
  }
  assert.equal(seen[0], 'https://openrouter.ai/api/v1/chat/completions'); assert.equal(seen[1].authorization, 'Bearer ' + secret);
  r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"qwen/qwen3-coder:free"}', headers: { 'x-pf-provider': 'house', ...ip } }));
  assert.equal(r.status, 429);
  // With PF_FREE_AI_CODE=1 the access cookie is required.
  Object.assign(process.env, { PF_FREE_AI_CODE: '1', PF_ACCESS_CODE: 'open sesame', PF_FREE_AI_LIMIT: '50' });
  r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"a:free"}', headers: { 'x-pf-provider': 'house' } }));
  assert.equal(r.status, 403);
  r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"a:free"}', headers: { 'x-pf-provider': 'house', cookie: access.COOKIE + '=' + access.makeCookie() } }));
  assert.equal(r.status, 200);
  for (const k of ['PF_FREE_AI_KEY', 'PF_FREE_AI_LIMIT', 'PF_FREE_AI_CODE', 'PF_ACCESS_CODE']) delete process.env[k];
});

test('relay: Claude gets its own address and headers, wait headers come back, nothing else does; no house key for paid APIs', async () => {
  const key = 'sk-ant-' + 'x'.repeat(40); let seen = null;
  globalThis.fetch = async (url, init) => { seen = [String(url), init.headers, init.body]; return new Response('{"error":{"message":"slow down"}}', { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '7', 'set-cookie': 'a=b', 'x-internal': 'z' } }); };
  let r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{"model":"claude-x"}', headers: { 'x-pf-provider': 'anthropic', 'x-pf-key': key } }));
  assert.equal(seen[0], 'https://api.anthropic.com/v1/messages'); assert.equal(seen[1]['x-api-key'], key); assert.equal(seen[1]['anthropic-version'], '2023-06-01'); assert.equal(seen[1].authorization, undefined);
  assert.equal(r.status, 429); assert.equal(r.headers.get('retry-after'), '7'); assert.equal(r.headers.get('set-cookie'), null); assert.equal(r.headers.get('x-internal'), null); assert.ok(!(await r.text()).includes(key));
  seen = null; r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{}', headers: { 'x-pf-provider': 'anthropic' } })); assert.equal(r.status, 401); assert.equal(seen, null);
  r = await chat.POST(new Request('https://pf.test/api/ai/chat', { method: 'POST', body: '{}', headers: { host: 'pf.test', origin: 'https://evil.example', 'x-pf-provider': 'anthropic', 'x-pf-key': key } })); assert.equal(r.status, 403); assert.equal(seen, null);
  r = await chat.POST(req('/api/ai/chat', { method: 'POST', body: 'x'.repeat(4_000_001), headers: { 'x-pf-provider': 'anthropic', 'x-pf-key': key } })); assert.equal(r.status, 413); assert.equal(seen, null);
  globalThis.fetch = async (url, init) => { seen = [String(url), init.headers]; return Response.json({ data: [{ id: 'claude-sonnet-9', display_name: 'Claude Sonnet 9', max_input_tokens: 1000000, max_tokens: 128000, created_at: '2026-12-01T00:00:00Z', capabilities: { image_input: { supported: true }, thinking: { types: { adaptive: { supported: true } } } } }, { id: 'claude-opus-1', lifecycle: 'retired' }] }); };
  r = await models.POST(req('/api/ai/models', { method: 'POST', body: '{}', headers: { 'x-pf-provider': 'anthropic', 'x-pf-key': key } }));
  assert.equal(seen[0], 'https://api.anthropic.com/v1/models?limit=100'); assert.equal(seen[1]['x-api-key'], key);
  const list = (await r.json()).models; assert.deepEqual(list.map((m) => [m.id, m.name, m.ctx, m.maxOut, m.thinks, m.vision, m.free]), [['claude-sonnet-9', 'Claude Sonnet 9', 1000000, 128000, true, true, false]]);
  await chat.POST(req('/api/ai/chat', { method: 'POST', body: '{}', headers: { 'x-pf-provider': 'openai', 'x-pf-key': 'sk-' + 'o'.repeat(40) } })); assert.equal(seen[0], 'https://api.openai.com/v1/chat/completions'); assert.equal(seen[1].authorization, 'Bearer sk-' + 'o'.repeat(40));
  for (const p of ['anthropic', 'openai']) assert.equal(PV.houseConfig({ PF_FREE_AI_KEY: 'k'.repeat(30), PF_FREE_AI_PROVIDER: p }).enabled, false);
});
