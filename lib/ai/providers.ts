/* AI providers. All but Claude's own API speak the OpenAI chat-completions format,
   so one client handles them all (lib/ai/anthropic.ts translates for Claude). Shared by the browser and the server relay: the
   relay only ever talks to the fixed `base` of a provider listed here.

   Free tiers change often; the `free` lines describe them as of October 2026
   and the UI links to each provider's own page. */

export type ProviderId = 'claude' | 'house' | 'openrouter' | 'anthropic' | 'openai' | 'gemini' | 'groq' | 'cerebras' | 'mistral' | 'nvidia' | 'huggingface' | 'ovh' | 'pollinations' | 'local' | 'custom';
export type Tag = 'free' | 'uncensored' | 'code' | 'vision';
export interface Suggest { id: string; name: string; note?: string }
export interface Provider {
  id: ProviderId; name: string; base: string;
  /** required: a key is needed; none: never sends one; optional: works without, a key raises limits. */
  key: 'required' | 'none' | 'optional';
  keyUrl?: string; keyLabel?: string; keyRe?: RegExp;
  /** One line about what is free. */
  free: string;
  /** Try the browser → provider call first (provider allows CORS, or might). */
  direct: boolean;
  /** The server relay may call this provider's fixed base URL. */
  relay: boolean;
  /** Most context to send, in tokens: free tiers have small per-minute token caps. */
  maxInput: number;
  defaultModel: string;
  models: Suggest[];
  /** The request format when it is not OpenAI chat completions. */
  wire?: 'anthropic';
  /** Accepts stream_options, which makes the last chunk carry the token counts. */
  counts?: boolean;
  group: 'built-in' | 'free-key' | 'paid-key' | 'no-key' | 'local' | 'custom';
  note?: string;
}

export const PROVIDERS: Provider[] = [
  {
    id: 'claude', name: 'Claude', base: '', key: 'none', free: 'Built into this Claude artifact: runs on your own Claude account, no key. Claude asks you once to allow it.',
    direct: false, relay: false, maxInput: 90000, defaultModel: 'default', group: 'built-in',
    models: [{ id: 'default', name: 'Claude (balanced)' }, { id: 'complex', name: 'Claude (most capable, slower)' }, { id: 'quick', name: 'Claude (quick)', note: 'fast, for small changes' }]
  },
  {
    id: 'house', name: 'Built-in AI', base: '', key: 'none', free: 'Free, no account: provided by this site (shared daily limits).',
    direct: false, relay: true, maxInput: 24000, defaultModel: '', models: [], group: 'built-in'
  },
  {
    id: 'openrouter', name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: 'required', keyUrl: 'https://openrouter.ai/keys', keyLabel: 'sk-or-v1-…',
    keyRe: /^(sk-or-[\w-]{16,190}|[\w-]{32,200})$/,
    free: 'Free account. Models marked free cost nothing (about 50 requests a day; 1,000 after a one-time $10 top-up). Hundreds of paid models too.',
    direct: true, relay: true, maxInput: 200000, defaultModel: '~anthropic/claude-sonnet-latest', group: 'free-key', counts: true,
    models: [
      { id: 'cognitivecomputations/dolphin-mistral-24b-venice-edition:free', name: 'Venice Uncensored (Dolphin Mistral 24B)', note: 'good for cheats and ROM hacking' },
      { id: '~anthropic/claude-sonnet-latest', name: 'Claude Sonnet (always latest)', note: 'paid, best for building apps' }
    ]
  },
  {
    id: 'gemini', name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', key: 'required', keyUrl: 'https://aistudio.google.com/apikey', keyLabel: 'AIza…',
    keyRe: /^AIza[\w-]{30,}$/,
    free: 'Free tier with a Google account: Flash models with daily caps. Outside the EU/UK, free-tier prompts may be used to improve Google products.',
    direct: true, relay: true, maxInput: 200000, defaultModel: 'gemini-flash-latest', group: 'free-key', counts: true,
    models: [{ id: 'gemini-flash-latest', name: 'Gemini Flash (latest)', note: 'fast, large context' }]
  },
  {
    id: 'groq', name: 'Groq', base: 'https://api.groq.com/openai/v1', key: 'required', keyUrl: 'https://console.groq.com/keys', keyLabel: 'gsk_…',
    keyRe: /^gsk_\w{20,}$/,
    free: 'Free tier, no card: about 1,000 requests a day per model and very fast replies, but only ~8,000 tokens a minute, so big projects get trimmed context.',
    direct: false, relay: true, maxInput: 5000, defaultModel: 'openai/gpt-oss-120b', group: 'free-key', counts: true,
    models: [{ id: 'openai/gpt-oss-120b', name: 'GPT-OSS 120B' }, { id: 'openai/gpt-oss-20b', name: 'GPT-OSS 20B', note: 'faster' }]
  },
  {
    id: 'cerebras', name: 'Cerebras', base: 'https://api.cerebras.ai/v1', key: 'required', keyUrl: 'https://cloud.cerebras.ai', keyLabel: 'csk-…',
    keyRe: /^csk-[\w-]{20,}$/,
    free: 'Free trial tier: up to 1M tokens a day at 5 requests a minute. Extremely fast.',
    direct: true, relay: true, maxInput: 24000, defaultModel: 'gpt-oss-120b', group: 'free-key', counts: true,
    models: [{ id: 'gpt-oss-120b', name: 'GPT-OSS 120B' }]
  },
  {
    id: 'mistral', name: 'Mistral', base: 'https://api.mistral.ai/v1', key: 'required', keyUrl: 'https://console.mistral.ai/api-keys', keyLabel: 'Mistral API key',
    keyRe: /^[\w-]{24,64}$/,
    free: 'Free plan with a monthly allowance (rate-limited). Includes Codestral for code.',
    direct: true, relay: true, maxInput: 100000, defaultModel: 'mistral-small-latest', group: 'free-key',
    models: [{ id: 'mistral-small-latest', name: 'Mistral Small' }, { id: 'codestral-latest', name: 'Codestral', note: 'code' }, { id: 'mistral-medium-latest', name: 'Mistral Medium' }]
  },
  {
    id: 'nvidia', name: 'NVIDIA', base: 'https://integrate.api.nvidia.com/v1', key: 'required', keyUrl: 'https://build.nvidia.com/settings/api-keys', keyLabel: 'nvapi-…',
    keyRe: /^nvapi-[\w-]{20,}$/,
    free: 'Free developer credits (1,000, up to 5,000 on request), 40 requests a minute. Big open models such as DeepSeek and Kimi. Meant for prototyping.',
    direct: false, relay: true, maxInput: 100000, defaultModel: 'deepseek-ai/deepseek-v3.1', group: 'free-key',
    models: [{ id: 'deepseek-ai/deepseek-v3.1', name: 'DeepSeek V3.1' }, { id: 'moonshotai/kimi-k2', name: 'Kimi K2' }, { id: 'meta/llama-3.1-70b-instruct', name: 'Llama 3.1 70B' }]
  },
  {
    id: 'huggingface', name: 'Hugging Face', base: 'https://router.huggingface.co/v1', key: 'required', keyUrl: 'https://huggingface.co/settings/tokens', keyLabel: 'hf_…',
    keyRe: /^hf_\w{20,}$/,
    free: 'Free account with a small monthly credit, routed to many open models. Use a token with "Make calls to Inference Providers".',
    direct: true, relay: true, maxInput: 60000, defaultModel: 'openai/gpt-oss-120b:cheapest', group: 'free-key',
    models: [{ id: 'openai/gpt-oss-120b:cheapest', name: 'GPT-OSS 120B (cheapest host)' }]
  },
  {
    id: 'pollinations', name: 'Pollinations', base: 'https://gen.pollinations.ai/v1', key: 'required', keyUrl: 'https://enter.pollinations.ai', keyLabel: 'pk_… or sk_…',
    keyRe: /^(pk|sk)_[\w-]{8,}$/,
    free: 'Free tier with a daily allowance after signing in. Open-source project.',
    direct: true, relay: true, maxInput: 30000, defaultModel: 'openai', group: 'free-key',
    models: [{ id: 'openai', name: 'Default model' }]
  },
  {
    id: 'anthropic', name: 'Claude (Anthropic)', base: 'https://api.anthropic.com/v1', key: 'required', keyUrl: 'https://platform.claude.com/settings/keys', keyLabel: 'sk-ant-…',
    keyRe: /^sk-ant-[\w-]{20,}$/,
    free: 'Paid: Claude straight from Anthropic, billed to your own API account. A Claude subscription does not include it.',
    direct: true, relay: true, maxInput: 200000, defaultModel: 'claude-sonnet-5-6', group: 'paid-key', wire: 'anthropic', models: []
  },
  {
    id: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', key: 'required', keyUrl: 'https://platform.openai.com/api-keys', keyLabel: 'sk-…',
    keyRe: /^sk-(?!ant-|or-)[\w-]{20,}$/,
    free: 'Paid: GPT models, billed to your own API account. A ChatGPT subscription does not include it.',
    direct: true, relay: true, maxInput: 200000, defaultModel: 'gpt-5', group: 'paid-key', counts: true, models: []
  },
  {
    id: 'ovh', name: 'OVHcloud (no key)', base: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1', key: 'optional',
    free: 'No account needed: 2 requests a minute per model from your connection. Good for trying things out.',
    direct: true, relay: true, maxInput: 24000, defaultModel: 'Qwen3-Coder-30B-A3B-Instruct', group: 'no-key',
    models: [{ id: 'Qwen3-Coder-30B-A3B-Instruct', name: 'Qwen3 Coder 30B', note: 'code' }, { id: 'Meta-Llama-3_3-70B-Instruct', name: 'Llama 3.3 70B' }]
  },
  {
    id: 'local', name: 'Your computer (Ollama / LM Studio)', base: 'http://localhost:11434/v1', key: 'none',
    free: 'Free and private. Run any open model you like, including uncensored ones, on your own computer.',
    direct: true, relay: false, maxInput: 16000, defaultModel: 'dolphin3', group: 'local',
    note: 'Ollama: start it with OLLAMA_ORIGINS=* so this site may call it. LM Studio: use http://localhost:1234/v1 and turn on CORS in its server settings. Works on the computer running the model; your browser may ask to allow access to local network devices.',
    models: [{ id: 'dolphin3', name: 'Dolphin 3 (Llama 3.1 8B)', note: 'uncensored' }, { id: 'dolphin-mistral', name: 'Dolphin Mistral', note: 'uncensored' }, { id: 'qwen2.5-coder:14b', name: 'Qwen2.5 Coder 14B', note: 'code' }]
  },
  {
    id: 'custom', name: 'Any OpenAI-compatible API', base: '', key: 'optional', free: 'DeepSeek, Together, Venice, a self-hosted server… any base URL that serves /chat/completions.',
    direct: true, relay: false, maxInput: 60000, defaultModel: '', group: 'custom', models: []
  }
];

export const providerById = (id: string): Provider | undefined => PROVIDERS.find((p) => p.id === id);
export const PROVIDER_IDS = PROVIDERS.map((p) => p.id);
/** Providers the server relay may reach (fixed hosts only, never a user-supplied URL). */
export const RELAY_IDS = PROVIDERS.filter((p) => p.relay && p.base).map((p) => p.id);

const UNCENSORED = /dolphin|venice|uncensored|abliterat|hermes|lumimaid|mythomax|thedrummer|euryale|wizard-?vicuna|nous-?capybara/i;
const CODE = /cod(er|estral|e-)|devstral|starcoder|deepseek-coder/i;
/** Labels for a model: free, fewer refusals (uncensored fine-tunes), code-focused, sees images. */
export function tagsFor(provider: ProviderId, id: string, meta: { free?: boolean; vision?: boolean } = {}): Tag[] {
  const t: Tag[] = [];
  const freeProvider = provider === 'claude' || provider === 'house' || provider === 'ovh' || provider === 'local';
  if (meta.free || freeProvider || (provider === 'openrouter' && id.endsWith(':free'))) t.push('free');
  if (UNCENSORED.test(id)) t.push('uncensored');
  if (CODE.test(id)) t.push('code');
  if (meta.vision) t.push('vision');
  return t;
}

/** Model ids: letters, digits and . _ : / - @ ~ (no spaces or URLs). */
export const MODEL_RE = /^~?[\w.:\/@+-]{1,160}$/;
/** Custom/local base URLs: http(s), no credentials, no fragment. */
export function cleanBase(u: string): string | null {
  try {
    const x = new URL(u.trim());
    if (!/^https?:$/.test(x.protocol) || x.username || x.password) return null;
    if (x.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname)) return null;   // plain http only for this computer
    return (x.origin + x.pathname).replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  } catch { return null; }
}

export interface Built { url: string; headers: Record<string, string> }
/** URL and headers for a chat call straight to a provider. */
export function chatRequest(p: Provider, base: string, key: string | null, origin: string): Built {
  // Anthropic asks browser apps to say so with the last header; the key is the visitor's own.
  if (p.wire === 'anthropic') return { url: base + '/messages', headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } };
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (key) headers.authorization = 'Bearer ' + key;
  if (p.id === 'openrouter') { headers['HTTP-Referer'] = origin; headers['X-Title'] = 'PocketStudio'; }
  return { url: base + '/chat/completions', headers };
}

/** Normalises a provider's /models reply into the app's model list. */
export interface ModelInfo { id: string; name: string; ctx: number; inPrice: number; outPrice: number; vision: boolean; free: boolean; created: number; /** Longest reply, in tokens. */ maxOut?: number; /** Takes adaptive thinking. */ thinks?: boolean }
const NOT_CHAT = /embed|whisper|tts|speech|transcri|moderation|guard|rerank|image-?gen|dall-?e|imagen|veo|audio|ocr|clip|bge-|e5-|sdxl|flux|stable-diffusion|parakeet|canary/i;
export function slimGeneric(provider: ProviderId, data: unknown): ModelInfo[] {
  const list = Array.isArray(data) ? data : Array.isArray((data as { data?: unknown[] })?.data) ? (data as { data: unknown[] }).data : Array.isArray((data as { models?: unknown[] })?.models) ? (data as { models: unknown[] }).models : [];
  const out: ModelInfo[] = [];
  for (const m of list as Record<string, any>[]) {
    if (!m || typeof m !== 'object') continue;
    let id = typeof m.id === 'string' ? m.id : typeof m.name === 'string' ? m.name : '';
    if (provider === 'gemini') id = id.replace(/^models\//, '');
    if (!id || !MODEL_RE.test(id) || NOT_CHAT.test(id)) continue;
    if (m.active === false || m.lifecycle === 'retired') continue;
    if (provider === 'openai' && /realtime|instruct|davinci|babbage|codex|deep-research|-pro\b|search|computer-use|sora/i.test(id)) continue;   // not for chat completions
    const can = m.capabilities as Record<string, any> | undefined;
    const ctx = Number(m.context_length ?? m.context_window ?? m.max_context_length ?? m.max_input_tokens ?? m.inputTokenLimit ?? 0) || 0;
    out.push({ id, name: String(m.display_name || m.displayName || id).slice(0, 80), ctx, inPrice: -1, outPrice: -1, vision: !!can?.image_input?.supported || /vision|vl\b|-vl-|gemini|gpt-4o|pixtral|llava/i.test(id), free: provider !== 'openrouter' && providerById(provider)?.group !== 'paid-key', created: Number(m.created) || Math.floor(Date.parse(m.created_at) / 1000) || 0,
      ...(Number(m.max_tokens) > 0 ? { maxOut: Number(m.max_tokens) } : {}), ...(can?.thinking?.types?.adaptive?.supported ? { thinks: true } : {}) });
  }
  return out.sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
}

/** Providers that could take over, the ones that take most text first. */
export function takeOver(ready: ProviderId[], from: ProviderId, spent: Set<ProviderId>): ProviderId[] {
  const size = (id: ProviderId) => (id === 'local' ? 1 : providerById(id)?.maxInput || 0);
  return ready.filter((id) => id !== from && !spent.has(id)).sort((a, b) => size(b) - size(a));
}
export const isPaid = (id: ProviderId): boolean => providerById(id)?.group === 'paid-key' || id === 'custom';

/** The newest plain GPT of a live list ("gpt-5.2", not its mini, dated or chat variants). */
export function pickOpenAI(list: ModelInfo[]): string {
  return list.filter((m) => m.created && /^gpt-\d+(\.\d+)?$/.test(m.id)).sort((a, b) => b.created - a.created)[0]?.id || '';
}

/** Built-in AI (house key) settings, read from the server environment. */
export interface HouseConfig { enabled: boolean; provider: ProviderId; models: string[]; anyFree: boolean; limit: number; needsCode: boolean; label: string }
export function houseConfig(env: Record<string, string | undefined>): HouseConfig {
  const key = (env.PF_FREE_AI_KEY || '').trim();
  const pid = (env.PF_FREE_AI_PROVIDER || 'openrouter').trim() as ProviderId;
  const p = providerById(pid);
  const ok = !!key && !!p && p.relay && !!p.base && pid !== 'house' && p.group !== 'paid-key';     // visitors must not spend on a paid-only account
  const models = (env.PF_FREE_AI_MODELS || '').split(',').map((s) => s.trim()).filter((s) => MODEL_RE.test(s));
  // With OpenRouter and no list, any free (":free") model is allowed, so the deployer's credits are never spent.
  const anyFree = pid === 'openrouter' && !models.length;
  const list = models.length ? models : anyFree ? [] : p ? [p.defaultModel] : [];
  const limit = Math.max(1, Math.min(10000, Number(env.PF_FREE_AI_LIMIT) || 30));
  return { enabled: ok, provider: ok ? pid : 'openrouter', models: list, anyFree, limit, needsCode: env.PF_FREE_AI_CODE === '1', label: ok ? p!.name : '' };
}
export function houseAllows(c: HouseConfig, model: string): boolean {
  if (!c.enabled || !MODEL_RE.test(model)) return false;
  if (c.models.includes(model)) return true;
  return c.anyFree && model.endsWith(':free');
}
