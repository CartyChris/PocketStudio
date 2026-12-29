/* OpenRouter client: bring-your-own-key (OAuth PKCE or pasted key, kept in this
   browser only), model list, and streaming chat with a same-origin proxy
   fallback for networks that block openrouter.ai from the browser. */
import type { Model } from './models';
import { getKey as keyOf, setKey as storeKey } from './keys';
import type { Msg, Part, StreamHandlers } from './client';
export type { Msg, Part, StreamHandlers };

const PKCE = 'pforge.or.pkce';
const API = 'https://openrouter.ai/api/v1';

export const getKey = (): string | null => keyOf('openrouter');
export const setKey = (k: string | null): boolean => storeKey('openrouter', k);
export function validKeyShape(k: string): boolean { return /^sk-or-[\w-]{16,190}$/.test(k.trim()) || /^[\w-]{32,200}$/.test(k.trim()); }

const b64url = (a: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(a as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Step 1: redirect to OpenRouter. The verifier and state wait in sessionStorage. */
export async function startOAuth(): Promise<void> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem(PKCE, JSON.stringify({ verifier, state, at: Date.now() }));
  const cb = location.origin + '/';
  location.assign('https://openrouter.ai/auth?callback_url=' + encodeURIComponent(cb) + '&code_challenge=' + challenge +
    '&code_challenge_method=S256&state=' + state + '&key_label=' + encodeURIComponent('PocketStudio (' + location.host + ')'));
}

/** Step 2+3: on return, exchange ?code= for a key. Returns null when this page load is not a callback. */
export async function finishOAuth(): Promise<{ ok: boolean; error?: string } | null> {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  let saved: { verifier: string; state: string; at: number } | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(PKCE) || 'null'); } catch { saved = null; }
  if (!code || !saved) return null;
  sessionStorage.removeItem(PKCE);
  history.replaceState(null, '', location.pathname);           // drop ?code from the address bar
  if (q.get('state') && q.get('state') !== saved.state) return { ok: false, error: 'Sign-in state did not match. Try again.' };
  if (Date.now() - saved.at > 10 * 60 * 1000) return { ok: false, error: 'Sign-in took too long. Try again.' };
  try {
    const r = await fetch(API + '/auth/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: saved.verifier, code_challenge_method: 'S256' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.key !== 'string') return { ok: false, error: (j.error?.message || j.message || 'OpenRouter returned ' + r.status) };
    setKey(j.key);
    return { ok: true };
  } catch (e) { return { ok: false, error: 'Could not reach OpenRouter: ' + (e as Error).message }; }
}

/** Back-compat wrappers: OpenRouter through the shared multi-provider client. */
export const listModels = async (): Promise<Model[]> => (await import('./client')).modelsFor('openrouter');
export async function streamChat(model: string, messages: Msg[], h: StreamHandlers, signal: AbortSignal, opts: { maxTokens?: number } = {}): Promise<string> {
  return (await import('./client')).chat('openrouter', model, messages, h, signal, opts);
}

/** Key status: credits and limits (shown in Settings). */
export async function keyInfo(): Promise<{ label?: string; usage?: number; limit?: number | null; free?: boolean } | null> {
  const key = getKey(); if (!key) return null;
  try {
    const r = await fetch(API + '/key', { headers: { authorization: 'Bearer ' + key } });
    if (!r.ok) return null;
    const d = (await r.json()).data || {};
    return { label: d.label, usage: d.usage, limit: d.limit, free: d.is_free_tier };
  } catch { return null; }
}
