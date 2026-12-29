// The AI connection when things go wrong: replies cut into any pieces, thinking mixed into the answer, cut-off replies
// fetched in parts, limits, stalls, another provider taking over, and token counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..'), out = join(root, 'tests', '.out');
mkdirSync(out, { recursive: true });
await build({ stdin: { contents: "export * as S from './lib/ai/stream';\nexport * as R from './lib/ai/retry';\nexport * as U from './lib/ai/usage';\nexport * as A from './lib/ai/anthropic';\nexport * as X from './lib/ai/complete';\nexport * as C from './lib/ai/client';\nexport * as K from './lib/ai/keys';\nexport * as P from './lib/ai/protocol';\nexport * as PV from './lib/ai/providers';", resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: join(out, 'ai-resilience.mjs'), logLevel: 'warning' });
const { S, R, U, A, X, C, K, P, PV } = await import(pathToFileURL(join(out, 'ai-resilience.mjs')).href);

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
globalThis.localStorage = mem(); globalThis.sessionStorage = mem(); globalThis.location = { origin: 'https://pf.test' };
const bytes = (s) => new TextEncoder().encode(s), stream = (...parts) => new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(typeof p === 'string' ? bytes(p) : p); c.close(); } }), { headers: { 'content-type': 'text/event-stream' } });
const delta = (d, more = {}) => 'data: ' + JSON.stringify({ choices: [{ delta: d, ...more }] }) + '\n\n';
const signal = () => new AbortController().signal, user = (t) => [{ role: 'user', content: t }];

test('stream: the same answer however the bytes are cut, including inside an emoji and a tag', async () => {
  K.setKey('gemini', 'AIza' + 'x'.repeat(35));
  const raw = bytes(': keep-alive\r\n\r\n' + delta({ content: '<thi' }) + delta({ content: 'nk>plan é 🎮</think>\n\nHi 🎮 ' }) + delta({ content: '<pf-file path="a.js">\nconst t = "<think>";\n</pf-file>' }, { finish_reason: 'stop' }) + 'data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2}}\n\ndata: [DONE]\n\n');
  const want = 'Hi 🎮 <pf-file path="a.js">\nconst t = "<think>";\n</pf-file>';
  for (let i = 0; i <= raw.length; i++) {
    globalThis.fetch = async () => stream(raw.slice(0, i), raw.slice(i));
    let shown = '', thought = '', use;
    const full = await C.chat('gemini', 'm', user('x'), { onText: (t) => (shown += t), onReasoning: (t) => (thought += t), onMeta: (m) => { use = m.usage || use; } }, signal());
    assert.equal(full, want, 'cut at ' + i); assert.equal(shown, want); assert.equal(thought, 'plan é 🎮'); assert.deepEqual(use, { in: 5, out: 2, cached: 0 });
  }
});

test('thinking: anywhere, unclosed, without its opening tag, never in the files', () => {
  const run = (text, cut, inFile) => { let r = ''; const s = S.thinkSplitter(() => {}, (t) => (r += t), inFile); s.push(text.slice(0, cut)); s.push(text.slice(cut)); s.end(); return [s.text(), r]; };
  for (const [text, answer, thought] of [
    ['a <thinking>b</thinking> c', 'a  c', 'b'],
    ['Hello <think>never closed <pf-file path="x.js">draft</pf-file>', 'Hello ', 'never closed <pf-file path="x.js">draft</pf-file>'],
    ['so I should do X\n</think>\n\nDone.', 'Done.', ''],
    ['if (a < b && c <t) x', 'if (a < b && c <t) x', ''],
    ['<pf-file path="think.js">\n<think>kept</think>\n</pf-file><think>gone</think>ok', '<pf-file path="think.js">\n<think>kept</think>\n</pf-file>ok', 'gone'],
    ['ends with <thin', 'ends with <thin', '']
  ]) for (let i = 0; i <= text.length; i++) { const [a, r] = run(text, i); assert.equal(a, answer, text + ' cut at ' + i); assert.equal(r, thought); }
  assert.equal(run('x = "<think>";\n</pf-file><think>z</think>', 5, true)[0], 'x = "<think>";\n</pf-file>', 'a reply that goes on inside a file');
});

test('stitch: any cut point of a reply with a file and an edit is put back together, with and without repeats', () => {
  const whole = 'Two changes.\n<pf-file path="src/a.js">\nconst alpha = 1;\nfunction draw() {\n  paint(alpha);\n}\n</pf-file>\n<pf-edit path="b.js">\n<<<<<<< SEARCH\nlet speed = 4;\n=======\nlet speed = 9;\n>>>>>>> REPLACE\n</pf-edit>\nTry it.';
  for (let i = 45; i < whole.length; i++) {
    const a = whole.slice(0, i), line = a.lastIndexOf('\n') + 1;
    assert.equal(S.stitch(a, whole.slice(i)), whole, 'exact, cut at ' + i);
    if ((a.slice(line).match(/[a-z_]/gi) || []).length >= 3) assert.equal(S.stitch(a, whole.slice(line)), whole, 'repeats its last line, cut at ' + i);
  }
  const at = whole.indexOf('paint'), a = whole.slice(0, at), open = '<pf-file path="src/a.js">\n';
  assert.equal(S.stitch(a, open + whole.slice(at)), whole, 'opens the block again and goes on');
  assert.equal(S.stitch(a, 'Continuing:\n' + whole.slice(whole.indexOf('<pf-file'))), whole, 'starts the file over');
  assert.equal(S.stitch('x\n0,0,0,0,\n', '0,0,0,0,\n1,1,1,1,\n'), 'x\n0,0,0,0,\n0,0,0,0,\n1,1,1,1,\n', 'equal rows of data are not an overlap');
  assert.match(S.continuePrompt(a), /inside <pf-file path="src\/a\.js">[\s\S]*close it with <\/pf-file>/);
  assert.doesNotMatch(S.continuePrompt('Just some words'), /inside/);
});

test('wait times: seconds, dates, durations and used-up limits', () => {
  const now = Date.parse('2026-12-29T00:00:00Z');
  for (const [v, ms] of [['7', 7000], ['7.5s', 7500], ['2m59s', 179000], ['350ms', 350], ['2026-12-29T00:00:20Z', 20000], ['Tue, 29 Dec 2026 00:01:00 GMT', 60000], [String(now + 5000), 5000], ['soon', undefined], [null, undefined]]) assert.equal(R.waitOf(v, now), ms, String(v));
  const h = (o) => R.retryAfterOf(new Headers(o), now);
  assert.equal(h({ 'retry-after': '12', 'x-ratelimit-remaining-tokens': '0', 'x-ratelimit-reset-tokens': '40s' }), 12000);
  assert.equal(h({ 'x-ratelimit-remaining-requests': '3', 'x-ratelimit-reset-requests': '40s', 'x-ratelimit-remaining-tokens': '0', 'x-ratelimit-reset-tokens': '8s' }), 8000);
  assert.equal(h({ 'anthropic-ratelimit-tokens-remaining': '0', 'anthropic-ratelimit-tokens-reset': '2026-12-29T00:00:30Z' }), 30000);
  assert.equal(h({ 'x-ratelimit-remaining-requests': '3', 'x-ratelimit-reset-requests': '40s' }), undefined);
  const t = R.noTries(); assert.deepEqual([1, 2].map(() => R.nextWait({ status: 429 }, t)), [4000, 8000]); assert.equal(R.nextWait({ status: 429, retryAfter: 15000 }, t), 15000);
  assert.equal(R.nextWait({ status: 429, retryAfter: 3600000 }, R.noTries()), null); assert.equal(R.nextWait({ status: 401 }, R.noTries()), null); assert.equal(R.nextWait({ status: 429, code: 'quota' }, R.noTries()), null);
  const s = R.noTries(); assert.equal(R.nextWait({ status: 0, code: 'stall' }, s), 0); assert.equal(R.nextWait({ status: 0, code: 'stall' }, s), null);
  assert.equal(R.nextWait({ status: 529 }, R.noTries()), 2000);
});

test('a pause ends early on "Try now" and on Stop', async () => {
  const n = R.napper(), c = new AbortController(), t0 = Date.now();
  const a = n.nap(60000); n.wake(); await a; const b = n.nap(60000, c.signal); c.abort(); await b; assert.ok(Date.now() - t0 < 2000);
});

/** A provider that follows a script: text pieces, a finish reason, or an error. */
const fake = (script, asked = []) => async (id, model, messages, h, sig, opts) => {
  asked.push({ id, model, messages, opts }); const s = script[Math.min(asked.length, script.length) - 1]; let t = '';
  for (const p of s.text || []) { t += p; h.onText(p); }
  if (s.fail) throw Object.assign(new Error('no'), s.fail);
  h.onMeta({ finish: s.finish || 'stop', usage: { in: 100, out: 10, cached: 0 } }); return t;
};
const ask = (script, more = {}, asked = []) => X.complete({ provider: 'groq', model: 'm', messages: user('go'), signal: signal(), chat: fake(script, asked), nap: async () => {}, ...more });
const long = '<pf-file path="a.js">\nconst first = "a long enough line to keep";\n';

test('a cut-off reply is fetched in parts, at most four more, and joined', async () => {
  const asked = [], seen = [], notices = [];
  const r = await ask([{ text: [long], finish: 'length' }, { text: ['const second', ' = 2;\n'], finish: 'length' }, { text: ['</pf-file>\nDone.'] }], { onText: (t) => seen.push(t), notice: (n) => n && notices.push(n.text) }, asked);
  assert.equal(r.text, long + 'const second = 2;\n</pf-file>\nDone.'); assert.equal(r.finish, 'stop'); assert.equal(r.parts, 3); assert.equal(P.parseReply(r.text).ops[0].done, true);
  assert.equal(asked[1].opts.inFile, true); assert.equal(asked[1].messages.at(-2).content, long); assert.match(asked[1].messages.at(-1).content, /cut off/); assert.equal(asked[2].messages.length, 3, 'one part, not a growing chain');
  assert.ok(seen.every((t) => (long + 'const second = 2;\n</pf-file>\nDone.').startsWith(t)), 'the text on screen only grows'); assert.equal(notices.length, 2);
  assert.deepEqual(r.usage, { in: 300, out: 30, cached: 0 });
  const many = []; const e = await ask([{ text: [long], finish: 'length' }, ...Array(9).fill({ text: ['more lines of it\n'], finish: 'length' })], {}, many); assert.equal(many.length, 5); assert.equal(e.finish, 'length', 'still cut: the person is told');
});

test('limits are waited out as long as the provider says; a dropped line goes on from the same point', async () => {
  const waits = [], notes = [], asked = [];
  const r = await ask([{ fail: { status: 429, retryAfter: 3000 } }, { text: [long], fail: { status: 0 } }, { text: ['ok();\n</pf-file>'] }], { nap: async (ms) => { waits.push(ms); }, now: () => 1000, notice: (n) => notes.push(n) }, asked);
  assert.deepEqual(waits, [3000, 2000]); assert.equal(r.text, long + 'ok();\n</pf-file>'); assert.equal(asked[2].messages.length, 3); assert.equal(notes[0].until, 4000); assert.equal(notes.at(-1), null);
  await assert.rejects(ask([{ fail: { status: 401 } }]), (e) => e.tried === true);
  const once = []; await assert.rejects(ask([{ fail: { status: 0, code: 'stall' } }], {}, once)); assert.equal(once.length, 2, 'a stall is tried once more');
});

test('a provider that ran out: another one carries on from the same point, or the work so far is handed back', async () => {
  const asked = [], from = [];
  const r = await ask([{ text: [long], fail: { status: 429, code: 'quota' } }, { text: ['x();\n</pf-file>'] }], { another: async (e, seat) => { from.push(seat.provider); return { provider: 'gemini', model: 'g' }; } }, asked);
  assert.deepEqual(from, ['groq']); assert.equal(r.provider, 'gemini'); assert.equal(asked[1].id, 'gemini'); assert.equal(asked[1].messages.at(-2).content, long); assert.equal(r.text, long + 'x();\n</pf-file>');
  await assert.rejects(ask([{ text: [long], fail: { status: 402, code: 'quota' } }], { another: async () => null }), (e) => e.partial === long);
  let called = 0; await assert.rejects(ask([{ fail: { status: 401 } }], { another: async () => { called++; return null; } })); assert.equal(called, 0, 'a wrong key is not a limit');
});

test('a silent connection is dropped after the timeout, Stop is not a stall, limits carry their wait', async () => {
  const hang = () => new Response(new ReadableStream({ start(c) { c.enqueue(bytes(delta({ content: 'Hi' }))); } }));
  globalThis.fetch = async (u, init) => { const r = hang(); init.signal.addEventListener('abort', () => {}); return r; };
  await assert.rejects(C.chat('gemini', 'm', user('x'), { onText() {} }, signal(), { patience: { first: 50, next: 30 } }), (e) => e.code === 'stall' && /stopped answering/.test(e.message));
  globalThis.fetch = (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('x', 'AbortError'))));
  await assert.rejects(C.chat('gemini', 'm', user('x'), { onText() {} }, signal(), { patience: { first: 20, next: 30 } }), (e) => e.code === 'stall');
  const c = new AbortController(); setTimeout(() => c.abort(), 20); await assert.rejects(C.chat('gemini', 'm', user('x'), { onText() {} }, c.signal), (e) => e.name === 'AbortError');
  globalThis.fetch = async () => Response.json({ error: { message: 'slow' } }, { status: 429, headers: { 'retry-after': '9' } });
  await assert.rejects(C.chat('gemini', 'm', user('x'), { onText() {} }, signal()), (e) => e.status === 429 && e.retryAfter === 9000 && e.code === undefined);
  globalThis.fetch = async () => Response.json({ error: { message: 'Rate limit reached: free-models-per-day' } }, { status: 429 });
  await assert.rejects(C.chat('gemini', 'm', user('x'), { onText() {} }, signal()), (e) => e.code === 'quota');
});

test('a server that repeats the key in its error text does not get it into the chat', async () => {
  const had = localStorage.getItem('pforge.ai.keys'), key = 'AIza' + 'k3Y_'.repeat(9); localStorage.setItem('pforge.ai.keys', JSON.stringify({ gemini: key }));
  for (const f of [async () => Response.json({ error: { message: 'Bad key ' + key + ' for this model' } }, { status: 400 }), async () => stream('data: ' + JSON.stringify({ error: { message: 'Bad key ' + key } }) + '\n\n')]) {
    globalThis.fetch = f; await assert.rejects(C.chat('gemini', 'm', user('x'), { onText() {} }, signal()), (e) => /Bad key …/.test(e.message) && !e.message.includes(key));
  }
  if (had) localStorage.setItem('pforge.ai.keys', had); else localStorage.removeItem('pforge.ai.keys');
});
test('limits told in words: a minute limit is waited out, a day limit and missing credit are not', async () => {
  const fail = async (status, body) => { globalThis.fetch = async () => Response.json(body, { status }); return C.chat('gemini', 'm', user('x'), { onText() {} }, signal()).then(() => null, (e) => e); };
  const minute = await fail(429, [{ error: { message: 'You exceeded your current quota, please check your plan. Please retry in 23.4s.' } }]); assert.equal(minute.code, undefined); assert.equal(minute.retryAfter, 23400); assert.match(minute.message, /Rate limited by Google Gemini/);
  const day = await fail(429, { error: { message: 'You exceeded your current quota, please check your plan.' } }); assert.equal(day.code, 'quota'); assert.match(day.message, /ran out/);
  const long = await fail(429, { error: { message: 'Rate limit reached on tokens per day (TPD). Please try again in 2h3m7.5s.' } }); assert.equal(long.code, 'quota');
  assert.equal((await fail(429, { error: { message: 'no', code: 'insufficient_quota' } })).code, 'quota');
});

test('Claude: request format, caching marks, pictures, and no empty or doubled turns', () => {
  const b = A.claudeBody('claude-x', [{ role: 'system', content: 'rules' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b', cache: true }, { role: 'assistant', content: ' ' }, { role: 'assistant', content: 'c' }, { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }], { info: { maxOut: 8000, thinks: true } });
  assert.deepEqual(b.system, [{ type: 'text', text: 'rules', cache_control: { type: 'ephemeral' } }]); assert.equal(b.max_tokens, 8000); assert.equal(b.stream, true); assert.deepEqual(b.thinking, { type: 'adaptive', display: 'summarized' });
  assert.deepEqual(b.messages.map((m) => [m.role, m.content.length]), [['user', 2], ['assistant', 1], ['user', 2]]);
  assert.deepEqual(b.messages[0].content[1].cache_control, { type: 'ephemeral' }); assert.deepEqual(b.messages[2].content[1].source, { type: 'base64', media_type: 'image/png', data: 'AAAA' });
  const ends = A.claudeBody('m', [{ role: 'assistant', content: 'x' }]); assert.deepEqual(ends.messages.map((m) => m.role), ['user', 'assistant', 'user']); assert.equal(ends.max_tokens, 32000); assert.equal(ends.thinking, undefined);
  assert.equal(A.pickClaude([{ id: 'claude-opus-9', created: 9 }, { id: 'claude-sonnet-7', created: 5 }, { id: 'claude-sonnet-8', created: 7 }]), 'claude-sonnet-8');
  assert.equal(PV.pickOpenAI([{ id: 'gpt-7-mini', created: 9 }, { id: 'gpt-7', created: 8 }, { id: 'gpt-6.5', created: 5 }]), 'gpt-7');
});

test('Claude: a live stream cut at every byte, cut-off, refusal, overload, and the relay when browsers are not allowed', async () => {
  K.setKey('anthropic', 'sk-ant-' + 'x'.repeat(40));
  const ev = (type, o) => 'event: ' + type + '\ndata: ' + JSON.stringify({ type, ...o }) + '\n\n', run = async (h = {}) => { const got = { text: '', think: '', finish: '', usage: null }; const full = await C.chat('anthropic', 'claude-x', [{ role: 'system', content: 's' }, ...user('x')], { onText: (t) => (got.text += t), onReasoning: (t) => (got.think += t), onMeta: (m) => { if (m.finish) got.finish = m.finish; if (m.usage) got.usage = m.usage; } }, signal()); return { ...got, full }; };
  const raw = bytes(ev('message_start', { message: { model: 'claude-x-1', usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 0, output_tokens: 1 } } }) + ev('ping', {}) + ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } }) + ev('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: 'hm ✓' } }) + ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'zz' } }) + ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: 'Hé 🎲' } }) + ev('message_delta', { delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 25 } }) + ev('message_stop', {}));
  let call; for (let i = 0; i <= raw.length; i += 1) { globalThis.fetch = async (u, init) => { call = [String(u), init]; return stream(raw.slice(0, i), raw.slice(i)); }; assert.deepEqual(await run(), { text: 'Hé 🎲', think: 'hm ✓', finish: 'length', usage: { in: 100, out: 25, cached: 90 }, full: 'Hé 🎲' }, 'cut at ' + i); }
  assert.equal(call[0], 'https://api.anthropic.com/v1/messages'); assert.equal(call[1].headers['x-api-key'], 'sk-ant-' + 'x'.repeat(40)); assert.equal(call[1].headers.authorization, undefined); assert.ok(!call[1].body.includes('sk-ant'));
  globalThis.fetch = async () => stream(ev('message_delta', { delta: { stop_reason: 'refusal' }, usage: { output_tokens: 1 } })); await assert.rejects(run(), (e) => e.code === 'refused' && /declined/.test(e.message));
  globalThis.fetch = async () => stream(ev('error', { error: { type: 'overloaded_error', message: 'Overloaded' } })); await assert.rejects(run(), (e) => e.status === 529 && /overloaded/.test(e.message));
  globalThis.fetch = async () => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the API.' } }, { status: 400 }); await assert.rejects(run(), (e) => e.code === 'quota' && !/sk-ant/.test(e.message));
  const urls = []; globalThis.fetch = async (u) => { urls.push(String(u)); return urls.length === 1 ? Response.json({ error: { message: 'CORS requests are not allowed for this Organization' } }, { status: 401 }) : stream(raw); };
  assert.equal((await run()).full, 'Hé 🎲'); assert.deepEqual(urls, ['https://api.anthropic.com/v1/messages', '/api/ai/chat']);
});

test('usage: only what is known, estimates are called estimates', () => {
  assert.equal(U.readUsage(undefined), undefined); assert.equal(U.readUsage({}), undefined); assert.equal(U.usageText(undefined), '');
  const a = U.readUsage({ prompt_tokens: 12300, completion_tokens: 900, prompt_tokens_details: { cached_tokens: 4000 } }); assert.equal(U.usageText(a), '12.3k tokens in (4k from cache), 900 out');
  const b = U.priced(a, { inPrice: 3, outPrice: 15 }); assert.match(U.usageText(b), /, about \$0\.05 \(estimate from list prices\)$/); assert.equal(U.priced(a, { inPrice: -1, outPrice: -1 }).cost, undefined);
  const real = { in: 10, out: 1, cached: 0, cost: 0.02 }; assert.equal(U.usageText(real), '10 tokens in, 1 out, $0.02'); assert.match(U.usageText(U.addUsage(real, a)), /at least \$0\.02$/);
  assert.match(U.usageText({ in: 1, out: 1, cached: 0, cost: 0 }), /\$0$/);
});

test('who can take over: largest first, a local model last, paid ones are named as paid', () => {
  assert.deepEqual(PV.takeOver(['openrouter', 'groq', 'cerebras', 'local', 'gemini'], 'gemini', new Set(['cerebras'])), ['openrouter', 'groq', 'local']);
  assert.deepEqual(['anthropic', 'openai', 'custom', 'groq', 'house'].map(PV.isPaid), [true, true, true, false, false]);
});
