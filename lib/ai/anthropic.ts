/* The Claude API's own wire format (POST /v1/messages), turned into and out of the app's OpenAI-style messages.
   No network in here. Facts checked against platform.claude.com on 2026-12-29: max_tokens is required, the system
   prompt is its own field, a conversation must end with the user, thinking counts towards max_tokens. */
import type { Msg } from './client';
import type { ModelInfo } from './providers';
import type { Usage } from './usage';

type Block = { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } | { type: 'url'; url: string } };
export interface ClaudeBody { model: string; max_tokens: number; stream: true; system?: Block[]; messages: { role: 'user' | 'assistant'; content: Block[] }[]; thinking?: { type: 'adaptive'; display: 'summarized' }; tools?: { type: 'web_search_20250305'; name: 'web_search'; max_uses: number }[] }
const CACHE = { type: 'ephemeral' } as const;

function blocks(c: Msg['content']): Block[] {
  if (typeof c === 'string') return c.trim() ? [{ type: 'text', text: c }] : [];
  return c.flatMap((p): Block[] => {
    if (p.type === 'text') return p.text.trim() ? [{ type: 'text', text: p.text }] : [];
    const m = /^data:(image\/[a-z+.-]+);base64,(.*)$/i.exec(p.image_url.url);
    return [{ type: 'image', source: m ? { type: 'base64', media_type: m[1], data: m[2] } : { type: 'url', url: p.image_url.url } }];
  });
}

/** The request body. The parts that stay the same between requests (the system prompt, older turns marked `cache`) are cached. */
export function claudeBody(model: string, messages: Msg[], opts: { maxTokens?: number; info?: ModelInfo; /** Let Claude search the web, at most five times. */ web?: boolean } = {}): ClaudeBody {
  const system = messages.filter((m) => m.role === 'system').flatMap((m) => blocks(m.content)), out: ClaudeBody['messages'] = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    const role = m.role === 'assistant' ? 'assistant' as const : 'user' as const, content = blocks(m.content), last = out[out.length - 1];
    if (!content.length) continue;                                             // the API refuses empty text
    const end = content[content.length - 1]; if (m.cache && end.type === 'text') end.cache_control = CACHE;
    if (last?.role === role) last.content.push(...content); else out.push({ role, content });
  }
  if (!out.length || out[0].role !== 'user') out.unshift({ role: 'user', content: [{ type: 'text', text: '(conversation start)' }] });
  if (out[out.length - 1].role !== 'user') out.push({ role: 'user', content: [{ type: 'text', text: 'Continue.' }] });
  const end = system[system.length - 1]; if (end?.type === 'text') end.cache_control = CACHE;
  // A long reply is fetched in parts (see complete.ts), so there is no need to ask for the model's whole 128k at once.
  const max = opts.maxTokens || Math.min(32000, opts.info?.maxOut || 32000);
  return { model, max_tokens: max, stream: true, ...(system.length ? { system } : {}), messages: out, ...(opts.info?.thinks ? { thinking: { type: 'adaptive', display: 'summarized' } as const } : {}), ...(opts.web ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] } : {}) };
}

const STOP: Record<string, string> = { end_turn: 'stop', stop_sequence: 'stop', max_tokens: 'length', pause_turn: 'length', model_context_window_exceeded: 'context', refusal: 'refusal' };
const STATUS: Record<string, number> = { overloaded_error: 529, rate_limit_error: 429, api_error: 500, timeout_error: 504, authentication_error: 401, permission_error: 403, billing_error: 402, request_too_large: 413, not_found_error: 404, invalid_request_error: 400 };
export interface Piece { text?: string; reasoning?: string; model?: string; finish?: string; usage?: Usage; sources?: { url: string; title: string }[]; search?: string; error?: { status: number; message: string } }

/** Reads the events of one stream. Token counts arrive in two halves, so one reader keeps them for the whole reply. */
export function claudeReader(): (j: any) => Piece {
  let use = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const usage = (u: Record<string, unknown> | undefined): Usage => {
    for (const k of Object.keys(use) as (keyof typeof use)[]) if (typeof u?.[k] === 'number') use = { ...use, [k]: u[k] as number };
    return { in: use.input_tokens + use.cache_read_input_tokens + use.cache_creation_input_tokens, out: use.output_tokens, cached: use.cache_read_input_tokens };
  };
  let ask: string | null = null;                                               // the search being written, as JSON in pieces
  return (j) => {
    switch (j?.type) {
      case 'message_start': return { model: j.message?.model, usage: usage(j.message?.usage) };
      case 'content_block_start': { const b = j.content_block; ask = b?.type === 'server_tool_use' ? '' : null; return b?.type === 'text' && b.text ? { text: b.text } : {}; }
      case 'content_block_stop': { const q = ask; ask = null; try { const s = q && JSON.parse(q).query; return s ? { search: String(s) } : {}; } catch { return {}; } }
      case 'content_block_delta': if (ask !== null && j.delta?.type === 'input_json_delta') { ask += j.delta.partial_json || ''; return {}; }
        if (j.delta?.type === 'citations_delta') { const c = j.delta.citation; return c?.url ? { sources: [{ url: c.url, title: c.title || '' }] } : {}; }
        return j.delta?.type === 'text_delta' ? { text: j.delta.text } : j.delta?.type === 'thinking_delta' ? { reasoning: j.delta.thinking } : {};
      case 'message_delta': return { finish: j.delta?.stop_reason ? STOP[j.delta.stop_reason] || j.delta.stop_reason : undefined, usage: j.usage ? usage(j.usage) : undefined };
      case 'error': return { error: { status: STATUS[j.error?.type] || 500, message: j.error?.message || 'Stream error' } };
      default: return {};                                                      // ping, message_stop, new event kinds
    }
  };
}

/** The newest balanced model of a live list: Sonnet first, then Opus, then whatever is newest. */
export function pickClaude(list: ModelInfo[]): string {
  const live = [...list].filter((m) => m.created).sort((a, b) => b.created - a.created), of = (re: RegExp) => live.find((m) => re.test(m.id));
  return (of(/sonnet/i) || of(/opus/i) || live[0])?.id || '';
}
