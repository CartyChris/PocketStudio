/* Shared server code for the AI relay: provider lookup (fixed hosts only),
   the built-in AI's key and limits, and a per-IP hourly counter. */
import { houseAllows, houseConfig, providerById, RELAY_IDS, type Provider, type ProviderId } from '@/lib/ai/providers';
import { hasAccess } from './access';

export const house = () => houseConfig(process.env);

export interface Target { p: Provider; key: string | null; houseModel?: boolean }
export type Resolved = { ok: true; t: Target } | { ok: false; status: number; message: string };

const KEY_RE = /^[\w.~+\/=:-]{8,400}$/;

/** Which provider a relay request is for, with the key to use. Never a user-supplied URL. */
export function resolve(req: Request): Resolved {
  const id = (req.headers.get('x-pf-provider') || 'openrouter') as ProviderId;
  // Older clients sent the OpenRouter key in x-openrouter-key.
  const key = req.headers.get('x-pf-key') || req.headers.get('x-openrouter-key') || '';
  if (id === 'house') {
    const h = house();
    if (!h.enabled) return { ok: false, status: 404, message: 'The built-in AI is not turned on for this site.' };
    if (h.needsCode && !hasAccess(req)) return { ok: false, status: 403, message: 'The built-in AI needs the access code. Enter it in the Terminal tab.' };
    return { ok: true, t: { p: providerById(h.provider)!, key: (process.env.PF_FREE_AI_KEY || '').trim(), houseModel: true } };
  }
  if (!RELAY_IDS.includes(id)) return { ok: false, status: 400, message: 'This provider cannot be relayed.' };
  const p = providerById(id)!;
  if (key && !KEY_RE.test(key)) return { ok: false, status: 401, message: 'Malformed key.' };
  if (p.key === 'required' && !key) return { ok: false, status: 401, message: 'Missing ' + p.name + ' key.' };
  if (p.id === 'openrouter' && !/^[\w-]{20,200}$/.test(key)) return { ok: false, status: 401, message: 'Missing or malformed OpenRouter key.' };
  return { ok: true, t: { p, key: key || null } };
}

export function upstreamHeaders(t: Target, origin: string): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (t.p.wire === 'anthropic') { h['anthropic-version'] = '2023-06-01'; if (t.key) h['x-api-key'] = t.key; return h; }
  if (t.key) h.authorization = 'Bearer ' + t.key;
  if (t.p.id === 'openrouter') { h['HTTP-Referer'] = origin; h['X-Title'] = 'PocketStudio'; }
  return h;
}

/** The one address a chat request may go to: the provider's fixed base plus its fixed path. */
export const upstreamChat = (t: Target): string => t.p.base + (t.p.wire === 'anthropic' ? '/messages' : '/chat/completions');
/** Tells the browser how long to wait. Only these headers of the provider's answer are passed on. */
export function waitHeaders(up: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['retry-after', 'retry-after-ms', 'x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens', 'x-should-retry']) { const v = up.get(k); if (v && v.length < 60) out[k] = v; }
  return out;
}

/* Best-effort per-IP limit for the built-in AI (per server instance; Vercel may run several). */
const used = new Map<string, { n: number; at: number }>();
export function ipOf(req: Request): string { return (req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'local').split(',')[0].trim(); }
export function takeHouseTurn(req: Request, limit: number): { ok: boolean; left: number } {
  const ip = ipOf(req), now = Date.now(), hour = 3600 * 1000;
  let u = used.get(ip);
  if (!u || now - u.at > hour) { u = { n: 0, at: now }; used.set(ip, u); }
  if (used.size > 20000) used.clear();
  if (u.n >= limit) return { ok: false, left: 0 };
  u.n += 1;
  return { ok: true, left: limit - u.n };
}
export const houseModelOk = (model: string) => houseAllows(house(), model);
