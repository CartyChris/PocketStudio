/* One streaming client for every provider (OpenAI chat completions, and Claude's own format).
   Calls go straight from the browser to the provider when it allows that; when
   it does not (no CORS, blocked network), the same request goes through this
   site's relay (/api/ai/chat), which forwards it to the provider's fixed URL. */
import { chatRequest, pickOpenAI, providerById, slimGeneric, type ModelInfo, type ProviderId } from './providers';
import { claudeBody, claudeReader, pickClaude, type Piece } from './anthropic';
import { LONGEST_WAIT, retryAfterOf, waitOf, type Trouble } from './retry';
import { sseLines, thinkSplitter } from './stream';
import { priced, readUsage, type Usage } from './usage';
import { getBase, getKey } from './keys';
import { slim } from './models';
import { houseInfo } from './house';
import { ARTIFACT } from '../core/env';

export { houseInfo, type HouseInfo } from './house';
export type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface Msg { role: 'system' | 'user' | 'assistant'; content: string | Part[]; /** The conversation up to here stays the same in later requests, so it may be cached. */ cache?: boolean }
export interface StreamHandlers { onText(t: string): void; /** A web page the answer rests on, when the provider searches the web itself. */ onSource?(s: { url: string; title: string }): void; /** What it searches for. */ onSearch?(q: string): void; onReasoning?(t: string): void; onMeta?(m: { model?: string; usage?: Usage; finish?: string }): void }
export class AIError extends Error {
  status: number; code?: Trouble; /** Milliseconds the provider asks us to wait. */ retryAfter?: number;
  constructor(msg: string, status = 0, more: { code?: Trouble; retryAfter?: number } = {}) { super(msg); this.status = status; this.code = more.code; this.retryAfter = more.retryAfter; }
}

const NO_DIRECT = 'pforge.ai.nodirect';
function noDirect(id: ProviderId): boolean { try { return (sessionStorage.getItem(NO_DIRECT) || '').split(',').includes(id); } catch { return false; } }
function markNoDirect(id: ProviderId): void { try { const s = new Set((sessionStorage.getItem(NO_DIRECT) || '').split(',').filter(Boolean)); s.add(id); sessionStorage.setItem(NO_DIRECT, [...s].join(',')); } catch { /* no session storage */ } }
const origin = () => { try { return location.origin; } catch { return ''; } };

export function friendly(id: ProviderId, status: number, msg: string): string {
  const name = providerById(id)?.name || 'The provider';
  if (id === 'house') {
    if (status === 429) return 'The built-in AI limit for you is used up for now. Connect a free provider (AI → Providers) to keep going.';
    if (status === 403) return msg || 'The built-in AI needs the access code. Enter it in the Terminal tab.';
    if (status === 400) return msg || 'The built-in AI does not offer that model. Pick one from the list.';
  }
  if (/credit balance is too low|insufficient_quota|exceeded your current quota/i.test(msg)) return 'Your ' + name + ' credits or quota ran out. Add credits on its site, or go on with another provider.';
  if (status === 401 || status === 403) return name + ' did not accept the key. Check it in AI → Providers.';
  if (status === 402) return 'Your ' + name + ' credits ran out (or this model needs credits). Pick a free model or add credits.';
  if (status === 429 && providerById(id)?.group === 'paid-key') return name + ' is limiting your requests right now. Wait a moment or switch provider.';
  if (status === 529 || status === 503) return name + ' is overloaded right now. Wait a moment or switch provider.';
  if (status === 429) return 'Rate limited by ' + name + '. Free tiers allow only a few requests a minute: wait a moment or switch provider.';
  if (status === 413) return 'Too much context for ' + name + '. Open fewer files or pick a model with a larger context.';
  if (status === 404 && /model/i.test(msg)) return 'That model is not available on ' + name + '. Pick another one.';
  return msg || name + ' error ' + status;
}

/** What is behind an error answer: run out (no point in waiting) or a limit that passes. */
function failure(id: ProviderId, status: number, msg: string, h?: Headers): AIError {
  // Error texts are kept in the chat and go into backups. Some servers repeat the key in them.
  const key = getKey(id); if (key) msg = msg.split(key).join('…');
  // Gemini and Groq say it in words: "Please retry in 23.4s". Gemini names every limit a "quota", also the one per minute.
  const said = /(?:try again|retry) in ((?:\d+(?:\.\d+)?(?:ms|[dhms]))+)/i.exec(msg), retryAfter = (h && retryAfterOf(h)) ?? waitOf(said?.[1] || null, 0), soon = retryAfter !== undefined && retryAfter <= LONGEST_WAIT;
  const out = status === 402 || /credit balance is too low|insufficient_quota/i.test(msg) || (!soon && /exceeded your current quota|per[- ]day|daily limit/i.test(msg)) || (id === 'house' && status === 429) || (retryAfter ?? 0) > LONGEST_WAIT;
  return new AIError(friendly(id, status, soon && status === 429 ? '' : msg), status, { retryAfter, ...(out && status !== 401 ? { code: 'quota' as const } : {}) });
}

/** OpenAI-style chunks. Some providers send thinking as its own field, Mistral as typed parts of the content. */
function openaiPiece(j: any): Piece {
  const cited = (j.choices?.[0]?.delta?.annotations || j.choices?.[0]?.message?.annotations || []).flatMap((a: any) => (a?.type === 'url_citation' ? [{ url: a.url_citation?.url || a.url, title: a.url_citation?.title || a.title || '' }] : []));
  if (j.error) return { error: { status: Number(j.error.code) || Number(j.error.status) || 0, message: j.error.message || 'Stream error' } };
  const c = j.choices?.[0], d = c?.delta, parts = Array.isArray(d?.content) ? d.content : [], words = (x: any): string => (typeof x === 'string' ? x : Array.isArray(x) ? x.map((y) => words(y?.text)).join('') : '');
  return {
    text: typeof d?.content === 'string' ? d.content : parts.filter((p: any) => p?.type === 'text').map((p: any) => words(p.text)).join(''),
    reasoning: words(d?.reasoning ?? d?.reasoning_content) || parts.filter((p: any) => p?.type === 'thinking').map((p: any) => words(p.thinking)).join(''),
    model: j.model, finish: c?.finish_reason || undefined, usage: readUsage(j.usage ?? j.x_groq?.usage), ...(cited.length ? { sources: cited } : {})
  };
}

async function readSse(res: Response, id: ProviderId, h: StreamHandlers, signal: AbortSignal, opts: { inFile?: boolean; alive?(): void }): Promise<string> {
  if (!res.body) throw new AIError('Empty response from ' + (providerById(id)?.name || 'the provider') + '.');
  const reader = res.body.getReader(), dec = new TextDecoder(), read = providerById(id)?.wire === 'anthropic' ? claudeReader() : openaiPiece;
  const split = thinkSplitter((t) => h.onText(t), (t) => h.onReasoning?.(t), opts.inFile);
  let ended = false;
  const lines = sseLines((data) => {
    if (ended) return;
    if (data === '[DONE]') { ended = true; return; }
    let j: any; try { j = JSON.parse(data); } catch { return; }
    const p = read(j);
    if (p.error) throw failure(id, p.error.status, p.error.message);
    if (p.reasoning) h.onReasoning?.(p.reasoning);
    if (p.text) split.push(p.text);
    if (p.search) h.onSearch?.(p.search);
    for (const x of p.sources || []) if (x.url) h.onSource?.(x);
    if (p.model || p.usage || p.finish) h.onMeta?.({ model: p.model, usage: p.usage, finish: p.finish });
    if (p.finish === 'refusal') throw new AIError('Claude declined this request. Change what you ask for, or pick another model.', -1, { code: 'refused' });
  });
  const onAbort = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', onAbort);
  try {
    while (!ended) {
      const { value, done } = await reader.read();
      if (done) break;
      opts.alive?.(); lines.push(dec.decode(value, { stream: true }));
    }
    if (!signal.aborted) lines.end();
    split.end();
  } finally { signal.removeEventListener('abort', onAbort); if (ended) reader.cancel().catch(() => {}); }
  return split.text();
}

function unreachable(id: ProviderId, base: string): string {
  if (id === 'local') return 'Could not reach ' + base + '. Is Ollama or LM Studio running on this computer, with cross-site requests allowed (OLLAMA_ORIGINS=*)?';
  if (id === 'custom') return 'Could not reach ' + base + ' from the browser. The server may block cross-site requests (CORS).';
  return 'Could not reach ' + (providerById(id)?.name || 'the provider') + '. Check your connection.';
}

/** Providers that can search the whole web themselves, and what it costs. Everywhere else lib/research looks things up with
    free sources. Checked in the providers' documentation on 2026-12-30. */
export const SEARCHES: Partial<Record<ProviderId, string>> = { claude: 'on your Claude account', anthropic: 'about 1 cent a search on your Claude key', openai: 'about 1 cent a search on your OpenAI key', openrouter: 'about 1 cent a search from your OpenRouter credits' };
const OPENAI_SEARCH = 'gpt-5-search-api';
/** Longest silence before the first sign of life and between two of them, in ms. Keep-alive lines count as life. */
export const PATIENCE = { first: 75000, next: 45000 };
/** OpenAI sends nothing at all while a model thinks, and a model on one's own computer may first have to load. */
const SLOW = { first: 300000, next: 120000 };
export interface ChatOptions { maxTokens?: number; /** Let the provider search the web itself (see SEARCHES). */ web?: boolean; /** This answer goes on inside a file block. */ inFile?: boolean; patience?: { first: number; next: number } }

/** Streams one chat completion from a provider. */
export async function chat(id: ProviderId, model: string, messages: Msg[], h: StreamHandlers, signal: AbortSignal, opts: ChatOptions = {}): Promise<string> {
  if (id === 'claude') return claudeChat(model, messages, h, signal, opts.web);
  // A connection that went silent is dropped, so the caller can try again.
  const quiet = new AbortController(), wait = opts.patience || (id === 'openai' || id === 'local' || id === 'custom' ? SLOW : PATIENCE), off = () => quiet.abort();
  let timer = setTimeout(off, wait.first), silent = true;
  const alive = (ms = wait.next) => { clearTimeout(timer); timer = setTimeout(off, ms); };
  const stop = () => { silent = false; quiet.abort(); };
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
  try {
    const text = await request(id, model, messages, h, quiet.signal, opts, alive, wait.first);
    if (quiet.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    return text;
  } catch (e) {
    if (quiet.signal.aborted && silent) throw new AIError((providerById(id)?.name || 'The provider') + ' stopped answering. Try again, or switch provider.', 0, { code: 'stall' });
    if (signal.aborted) throw e instanceof DOMException ? e : new DOMException('Stopped', 'AbortError');
    throw e instanceof AIError ? e : new AIError('The connection to ' + (providerById(id)?.name || 'the provider') + ' broke off.', 0);
  } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); }
}

async function request(id: ProviderId, model: string, messages: Msg[], h: StreamHandlers, signal: AbortSignal, opts: ChatOptions, alive: (ms?: number) => void, first: number): Promise<string> {
  const p = providerById(id);
  if (!p) throw new AIError('Unknown AI provider.', -1);
  const key = getKey(id);
  if (p.key === 'required' && !key) throw new AIError('Add your ' + p.name + ' key first (AI → Providers).', 401);
  const base = getBase(id);
  // No max_tokens by default: providers use the model's own output limit; a cut-off reply is reported via finish 'length'.
  // Models that think count it towards the limit, so a short limit would leave no room for the answer.
  const most = opts.maxTokens && (id === 'openai' || p.wire) ? Math.max(8000, opts.maxTokens) : opts.maxTokens;
  const body = JSON.stringify(p.wire === 'anthropic' ? claudeBody(model, messages, { maxTokens: most, info: cache.get(id)?.find((m) => m.id === model), web: opts.web })
    : { model: opts.web && id === 'openai' ? OPENAI_SEARCH : model, messages: messages.map(({ role, content }) => ({ role, content })), stream: true, ...(opts.web && id === 'openai' ? { web_search_options: {} } : opts.web && id === 'openrouter' ? { tools: [{ type: 'openrouter:web_search', parameters: { max_results: 5, max_total_results: 15 } }] } : {}), ...(p.counts ? { stream_options: { include_usage: true } } : {}), ...(most ? { [id === 'openai' ? 'max_completion_tokens' : 'max_tokens']: most } : {}) });
  const relay = () => fetch('/api/ai/chat', { method: 'POST', body, signal, headers: { 'content-type': 'application/json', 'x-pf-provider': id, ...(key ? { 'x-pf-key': key } : {}) } })
    .catch((e) => { throw signal.aborted ? e : new AIError('The connection to ' + p.name + ' broke off.', 0); });   // worth another try: a phone changing networks, or this page being reloaded
  const why = async (r: Response) => { try { const raw = await r.json(), j = Array.isArray(raw) ? raw[0] : raw; return String(j.error?.message || (typeof j.error === 'string' ? j.error : '') || j.message || '') + (j.error?.code === 'insufficient_quota' ? ' (insufficient_quota)' : ''); } catch { return ''; /* not JSON */ } };
  let res: Response, msg: string | null = null;
  if (p.direct && base && !noDirect(id)) {
    const { url, headers } = chatRequest(p, base, key, origin());
    try { res = await fetch(url, { method: 'POST', body, signal, headers }); }
    catch (e) {
      if (signal.aborted) throw e;
      if (!p.relay) throw new AIError(unreachable(id, base), 0, { code: 'offline' });
      markNoDirect(id);
      res = await relay();
    }
    // Some Anthropic organizations refuse calls from browsers; the relay is not one.
    if (p.wire === 'anthropic' && (res.status === 401 || res.status === 403) && /cors|browser/i.test(msg = await why(res))) { markNoDirect(id); msg = null; res = await relay(); }
  } else if (p.relay) res = await relay();
  else throw new AIError('Set the address for ' + p.name + ' first (AI → Providers).', -1);
  alive(first);                                                                // headers are no answer yet
  if (!res.ok) throw failure(id, res.status, msg ?? await why(res), res.headers);
  return readSse(res, id, h, signal, { inFile: opts.inFile, alive });
}

/* ----- Claude inside a Claude artifact (the runtime's `sample` capability) ----- */
type SampleTurn = { role: 'user' | 'assistant'; content: string };
type SampleFn = ((input: string | SampleTurn[], opts?: Record<string, unknown>) => Promise<{ text: string; truncated?: boolean; sources?: { url: string; title?: string }[] }>);
let sampleFn: Promise<SampleFn | null> | null = null;
export function claudeSample(): Promise<SampleFn | null> {
  const c = (globalThis as { claude?: { use(n: string): Promise<unknown> } }).claude;
  sampleFn ||= c?.use ? c.use('sample').then((f) => (typeof f === 'function' ? (f as SampleFn) : null)).catch(() => null) : Promise.resolve(null);
  return sampleFn;
}
let sendsImages = false;
const textOf = (c: Msg['content']) => (typeof c === 'string' ? c : c.map((p) => (p.type === 'text' ? p.text : sendsImages ? '[image attached]' : '[An image was attached but could not be sent to Claude from this view.]')).join('\n'));
/** Pictures of the newest user message, as files. Claude in an artifact takes them on the final turn only. */
export function imagesOf(messages: Msg[]): Blob[] {
  const last = [...messages].reverse().find((m) => m.role === 'user');
  if (!last || typeof last.content === 'string') return [];
  return last.content.flatMap((p) => {
    const m = p.type === 'image_url' ? /^data:(image\/[a-z+.-]+);base64,(.*)$/i.exec(p.image_url.url) : null;
    return m ? [new Blob([Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))], { type: m[1] })] : [];
  });
}
/** Turns the chat into Claude's input: no system role, so the instructions lead the first turn; same-role turns merge. */
export function toSampleTurns(messages: Msg[]): SampleTurn[] {
  const sys = messages.filter((m) => m.role === 'system').map((m) => textOf(m.content)).join('\n\n');
  const out: SampleTurn[] = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user', text = textOf(m.content);
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += '\n\n' + text;
    else out.push({ role, content: text });
  }
  if (!out.length || out[0].role !== 'user') out.unshift({ role: 'user', content: '(conversation start)' });
  if (sys) out[0].content = '<instructions>\n' + sys + '\n</instructions>\n\n' + out[0].content;
  if (out[out.length - 1].role !== 'user') out.push({ role: 'user', content: 'Continue.' });
  return out;
}
const SAMPLE_ERRORS: Record<string, string> = {
  not_granted: 'Claude was not allowed for this page. Reload the page to be asked again.',
  rate_limited: 'Claude is busy for your account right now. Wait a moment and send again.',
  prompt_too_large: 'Too much project context for one request. Open fewer files or start a new chat.',
  session_expired: 'Your Claude session expired. Reload the page.',
  sampling_disabled: 'Using Claude from artifacts is turned off for your account or organization.',
  capability_disabled: 'Using Claude from artifacts is turned off for your account or organization.',
  refused: 'Claude declined this request.',
  images_unavailable: 'Claude cannot look at pictures in this view. Pick a vision model from another provider.',
  image_rejected: 'Claude could not read that picture.',
  empty_completion: 'Claude returned an empty answer. Try again.',
  upstream_error: 'Claude had a problem answering. Try again.',
  queue_overflow: 'Too many requests at once. Wait a moment and send again.'
};
/** Whether Claude may search the web in this artifact. */
export async function sampleSearches(): Promise<boolean> { const f = await claudeSample() as (SampleFn & { limits?: () => Promise<{ webSearch?: unknown }> }) | null; return !!(await f?.limits?.().catch(() => undefined))?.webSearch; }
async function claudeChat(model: string, messages: Msg[], h: StreamHandlers, signal: AbortSignal, web = false): Promise<string> {
  const sample = await claudeSample();
  if (!sample) throw new AIError(ARTIFACT ? 'Claude is not available in this view. Open the artifact in Claude (claude.ai or the Claude app).' : 'Claude is only available inside the Claude artifact version.', -1);
  const tier = model === 'quick' || model === 'complex' ? model : 'default';
  let seen = '', images = imagesOf(messages);
  if (images.length) {
    const limits = await (sample as SampleFn & { limits?: () => Promise<{ images?: { maxCount?: number } }> }).limits?.().catch(() => undefined);
    images = limits?.images ? images.slice(-(limits.images.maxCount || 1)) : [];
    if (!images.length) throw new AIError('Claude cannot look at pictures in this view. Reload the page and allow images, or pick a vision model from another provider.');
  }
  sendsImages = images.length > 0;
  const turns = toSampleTurns(messages);
  sendsImages = false;
  try {
    const r = await sample(turns, {
      signal, cache: false, modelTier: tier, ...(images.length ? { images } : {}), ...(web && (await sampleSearches()) ? { webSearch: true } : {}),
      onText: ({ text }: { text: string }) => { if (text.length > seen.length && text.startsWith(seen)) { h.onText(text.slice(seen.length)); seen = text; } }
    });
    if (r.text.length > seen.length) h.onText(r.text.slice(seen.length));
    for (const x of r.sources || []) if (x?.url) h.onSource?.({ url: x.url, title: x.title || '' });
    h.onMeta?.({ model: 'Claude (' + tier + ')', finish: r.truncated ? 'length' : 'stop' });
    return r.text;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err?.code === 'cancelled' || signal.aborted) throw new DOMException('Stopped', 'AbortError');
    throw new AIError(SAMPLE_ERRORS[err?.code || ''] || 'Claude could not answer (' + (err?.code || err?.message || 'unknown error') + ').', err?.code === 'rate_limited' ? 429 : /^(upstream_error|queue_overflow|empty_completion)$/.test(err?.code || '') ? 500 : -1, err?.code === 'refused' ? { code: 'refused' } : {});
  }
}

const cache = new Map<string, ModelInfo[]>();
async function openrouterModels(): Promise<ModelInfo[]> {
  try {
    const r = await fetch('/api/ai/models');
    if (r.ok) { const j = await r.json(); if (Array.isArray(j.models) && j.models.length) return j.models; }
  } catch { /* try direct */ }
  const r = await fetch('https://openrouter.ai/api/v1/models');
  if (!r.ok) throw new Error('Could not load models (' + r.status + ')');
  return slim((await r.json()).data || []);
}
const asInfo = (id: ProviderId) => (s: { id: string; name: string }): ModelInfo => ({ id: s.id, name: s.name, ctx: 0, inPrice: -1, outPrice: -1, vision: false, free: (id !== 'openrouter' && providerById(id)?.group !== 'paid-key') || s.id.endsWith(':free'), created: 0 });

/** Models a provider offers. Falls back to the suggested list when the provider cannot be asked. */
export async function modelsFor(id: ProviderId): Promise<ModelInfo[]> {
  const hit = cache.get(id); if (hit) return hit;
  const p = providerById(id); if (!p) return [];
  let list: ModelInfo[] = [];
  try {
    if (id === 'claude') list = [];
    else if (id === 'openrouter') list = await openrouterModels();
    else if (id === 'house') {
      const h = await houseInfo();
      const named = h.models.map((m) => asInfo('house')({ id: m, name: m }));
      list = h.anyFree ? [...named, ...(await openrouterModels().catch(() => [] as ModelInfo[])).filter((m) => m.id.endsWith(':free'))] : named;
    } else {
      const key = getKey(id), base = getBase(id);
      let r: Response | null = null;
      if (p.direct && base && !noDirect(id)) {
        const { headers } = chatRequest(p, base, key, origin()); delete headers['content-type'];
        r = await fetch(base + '/models' + (p.wire === 'anthropic' ? '?limit=100' : ''), { headers }).catch(() => null);
      }
      if ((!r || !r.ok) && p.relay) r = await fetch('/api/ai/models', { method: 'POST', headers: { 'content-type': 'application/json', 'x-pf-provider': id, ...(key ? { 'x-pf-key': key } : {}) }, body: '{}' }).catch(() => null);
      if (r && r.ok) { const j = await r.json(); list = Array.isArray(j.models) ? j.models : slimGeneric(id, j); }
    }
  } catch { list = []; }
  const known = new Set(list.map((m) => m.id));
  // Providers often name models by their id; the suggested list has friendlier names.
  for (const m of list) { const s = p.models.find((x) => x.id === m.id); if (s && (!m.name || m.name === m.id)) m.name = s.name; }
  const merged = [...p.models.filter((s) => !known.has(s.id)).map(asInfo(id)), ...list];
  if (list.length || id === 'claude') cache.set(id, merged);
  return merged;
}
/** A current model of a paid provider, from its live list; the registry's default when it cannot be asked. */
export async function liveDefault(id: ProviderId): Promise<string> {
  const list = id === 'anthropic' || id === 'openai' ? await modelsFor(id).catch(() => [] as ModelInfo[]) : [];
  return (id === 'anthropic' ? pickClaude(list) : pickOpenAI(list)) || providerById(id)?.defaultModel || '';
}
/** Adds the listed price to a token count, when this model's price is known and the provider did not say what it cost. */
export const withPrice = (id: ProviderId, model: string, u: Usage | undefined): Usage | undefined => {
  if (!u || id === 'local') return u;
  const real = model.replace(/^~/, ''), m = (id === 'openrouter' ? cache.get(id) : undefined)?.find((x) => x.id === real);
  return priced(u, m && !real.endsWith('-latest') ? m : undefined);
};
export function clearModelCache(id?: ProviderId): void { if (id) cache.delete(id); else cache.clear(); }

/** Tokens of project context to send: the model's window, capped by the provider's free-tier limits. */
export async function contextFor(id: ProviderId, model: string): Promise<number> {
  const p = providerById(id);
  let cap = p?.maxInput || 32000;
  if (id === 'house') cap = providerById((await houseInfo()).provider)?.maxInput || cap;
  let ctx = 0;
  try { const m = (await modelsFor(id)).find((x) => x.id === model || '~' + x.id === model); ctx = m?.ctx || 0; } catch { /* unknown */ }
  return Math.min(ctx || 128000, cap);
}
