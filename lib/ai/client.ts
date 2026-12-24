/* One streaming client for every provider (all speak OpenAI chat completions).
   Calls go straight from the browser to the provider when it allows that; when
   it does not (no CORS, blocked network), the same request goes through this
   site's relay (/api/ai/chat), which forwards it to the provider's fixed URL. */
import { chatRequest, providerById, slimGeneric, type ModelInfo, type ProviderId } from './providers';
import { getBase, getKey } from './keys';
import { slim } from './models';
import { ARTIFACT } from '../core/env';

export type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface Msg { role: 'system' | 'user' | 'assistant'; content: string | Part[] }
export interface StreamHandlers { onText(t: string): void; onReasoning?(t: string): void; onMeta?(m: { model?: string; usage?: any; finish?: string }): void }
export class AIError extends Error { constructor(msg: string, public status = 0) { super(msg); } }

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
  if (status === 401 || status === 403) return name + ' did not accept the key. Check it in AI → Providers.';
  if (status === 402) return 'Your ' + name + ' credits ran out (or this model needs credits). Pick a free model or add credits.';
  if (status === 429) return 'Rate limited by ' + name + '. Free tiers allow only a few requests a minute: wait a moment or switch provider.';
  if (status === 413) return 'Too much context for ' + name + '. Open fewer files or pick a model with a larger context.';
  if (status === 404 && /model/i.test(msg)) return 'That model is not available on ' + name + '. Pick another one.';
  return msg || name + ' error ' + status;
}

async function readSse(res: Response, id: ProviderId, h: StreamHandlers, signal: AbortSignal): Promise<string> {
  if (!res.body) throw new AIError('Empty response from ' + (providerById(id)?.name || 'the provider') + '.');
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', full = '';
  const onAbort = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', onAbort);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, ''); buf = buf.slice(nl + 1);
        if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;     // keep-alive comments, event: lines
        const data = line.slice(5).trim();
        if (data === '[DONE]') return full;
        let j: any; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) { const code = Number(j.error.code) || Number(j.error.status) || 0; throw new AIError(friendly(id, code, j.error.message || 'Stream error'), code); }
        const d = j.choices?.[0]?.delta;
        if (d?.content) { full += d.content; h.onText(d.content); }
        const r = d?.reasoning ?? d?.reasoning_content;
        if (r) h.onReasoning?.(r);
        const finish = j.choices?.[0]?.finish_reason;
        if (j.model || j.usage || finish) h.onMeta?.({ model: j.model, usage: j.usage, finish: finish || undefined });
      }
    }
  } finally { signal.removeEventListener('abort', onAbort); }
  return full;
}

function unreachable(id: ProviderId, base: string): string {
  if (id === 'local') return 'Could not reach ' + base + '. Is Ollama or LM Studio running on this computer, with cross-site requests allowed (OLLAMA_ORIGINS=*)?';
  if (id === 'custom') return 'Could not reach ' + base + ' from the browser. The server may block cross-site requests (CORS).';
  return 'Could not reach ' + (providerById(id)?.name || 'the provider') + '. Check your connection.';
}

/** Streams one chat completion from a provider. */
export async function chat(id: ProviderId, model: string, messages: Msg[], h: StreamHandlers, signal: AbortSignal, opts: { maxTokens?: number } = {}): Promise<string> {
  if (id === 'claude') return claudeChat(model, messages, h, signal);
  const p = providerById(id);
  if (!p) throw new AIError('Unknown AI provider.');
  const key = getKey(id);
  if (p.key === 'required' && !key) throw new AIError('Add your ' + p.name + ' key first (AI → Providers).', 401);
  const base = getBase(id);
  // No max_tokens by default: providers use the model's own output limit; a cut-off reply is reported via finish 'length'.
  const body = JSON.stringify({ model, messages, stream: true, ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}) });
  const relay = () => fetch('/api/ai/chat', { method: 'POST', body, signal, headers: { 'content-type': 'application/json', 'x-pf-provider': id, ...(key ? { 'x-pf-key': key } : {}) } });
  let res: Response;
  if (p.direct && base && !noDirect(id)) {
    const { url, headers } = chatRequest(p, base, key, origin());
    try { res = await fetch(url, { method: 'POST', body, signal, headers }); }
    catch (e) {
      if (signal.aborted) throw e;
      if (!p.relay) throw new AIError(unreachable(id, base));
      markNoDirect(id);
      res = await relay();
    }
  } else if (p.relay) res = await relay();
  else throw new AIError('Set the address for ' + p.name + ' first (AI → Providers).');
  if (!res.ok) {
    let msg = ''; try { const j = await res.json(); msg = j.error?.message || (typeof j.error === 'string' ? j.error : '') || j.message || ''; } catch { /* not JSON */ }
    throw new AIError(friendly(id, res.status, msg), res.status);
  }
  return readSse(res, id, h, signal);
}

/* ----- Claude inside a Claude artifact (the runtime's `sample` capability) ----- */
type SampleTurn = { role: 'user' | 'assistant'; content: string };
type SampleFn = ((input: string | SampleTurn[], opts?: Record<string, unknown>) => Promise<{ text: string; truncated?: boolean }>);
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
async function claudeChat(model: string, messages: Msg[], h: StreamHandlers, signal: AbortSignal): Promise<string> {
  const sample = await claudeSample();
  if (!sample) throw new AIError(ARTIFACT ? 'Claude is not available in this view. Open the artifact in Claude (claude.ai or the Claude app).' : 'Claude is only available inside the Claude artifact version.');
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
      signal, cache: false, modelTier: tier, ...(images.length ? { images } : {}),
      onText: ({ text }: { text: string }) => { if (text.length > seen.length && text.startsWith(seen)) { h.onText(text.slice(seen.length)); seen = text; } }
    });
    if (r.text.length > seen.length) h.onText(r.text.slice(seen.length));
    h.onMeta?.({ model: 'Claude (' + tier + ')', finish: r.truncated ? 'length' : 'stop' });
    return r.text;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err?.code === 'cancelled' || signal.aborted) throw new DOMException('Stopped', 'AbortError');
    throw new AIError(SAMPLE_ERRORS[err?.code || ''] || 'Claude could not answer (' + (err?.code || err?.message || 'unknown error') + ').', err?.code === 'rate_limited' ? 429 : 0);
  }
}

export interface HouseInfo { enabled: boolean; provider: ProviderId; models: string[]; anyFree: boolean; needsCode: boolean; label: string; limit: number }
let house: Promise<HouseInfo> | null = null;
/** The site's built-in AI, if the deployer turned it on (PF_FREE_AI_KEY). */
export function houseInfo(): Promise<HouseInfo> {
  if (ARTIFACT) return Promise.resolve({ enabled: false, provider: 'openrouter' as ProviderId, models: [], anyFree: false, needsCode: false, label: '', limit: 0 });
  house ||= fetch('/api/ai/house').then((r) => (r.ok ? r.json() : { enabled: false })).catch(() => ({ enabled: false }))
    .then((j: Partial<HouseInfo>) => ({ enabled: !!j.enabled, provider: (j.provider || 'openrouter') as ProviderId, models: Array.isArray(j.models) ? j.models : [], anyFree: !!j.anyFree, needsCode: !!j.needsCode, label: j.label || '', limit: Number(j.limit) || 0 }));
  return house;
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
const asInfo = (id: ProviderId) => (s: { id: string; name: string }): ModelInfo => ({ id: s.id, name: s.name, ctx: 0, inPrice: -1, outPrice: -1, vision: false, free: id !== 'openrouter' || s.id.endsWith(':free'), created: 0 });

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
      if (p.direct && base && !noDirect(id)) r = await fetch(base + '/models', { headers: key ? { authorization: 'Bearer ' + key } : {} }).catch(() => null);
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
