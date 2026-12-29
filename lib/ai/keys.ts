/* Provider keys and base URLs, kept in this browser only (localStorage).
   OpenRouter keeps its original storage slot so existing users stay connected. */
import { cleanBase, providerById, type ProviderId } from './providers';
import { ARTIFACT } from '../core/env';

const OR_KEY = 'pforge.or.key';
const KEYS = 'pforge.ai.keys';
const BASES = 'pforge.ai.bases';

function readJson(k: string): Record<string, string> {
  try { const v = JSON.parse(localStorage.getItem(k) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function writeJson(k: string, v: Record<string, string>): boolean {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
}
const KEY_OK = /^[\w.~+\/=:-]{8,400}$/;

export function getKey(id: ProviderId = 'openrouter'): string | null {
  try {
    if (id === 'openrouter') { const k = localStorage.getItem(OR_KEY); return k && /^[\w-]{20,200}$/.test(k) ? k : null; }
    const k = readJson(KEYS)[id];
    return typeof k === 'string' && KEY_OK.test(k) ? k : null;
  } catch { return null; }
}
export function setKey(id: ProviderId, k: string | null): boolean {
  const v = k?.trim() || null;
  try {
    if (id === 'openrouter') { if (v) localStorage.setItem(OR_KEY, v); else localStorage.removeItem(OR_KEY); return true; }
    const all = readJson(KEYS);
    if (v) { if (!KEY_OK.test(v)) return false; all[id] = v; } else delete all[id];
    return writeJson(KEYS, all);
  } catch { return false; }
}
/** Base URL: fixed for hosted providers, chosen by the user for local and custom ones. */
export function getBase(id: ProviderId): string {
  const p = providerById(id);
  if (!p) return '';
  if (id !== 'local' && id !== 'custom') return p.base;
  const saved = readJson(BASES)[id];
  return (saved && cleanBase(saved)) || p.base;
}
export function setBase(id: ProviderId, url: string | null): boolean {
  const all = readJson(BASES);
  if (url) { const c = cleanBase(url); if (!c) return false; all[id] = c; } else delete all[id];
  return writeJson(BASES, all);
}
/** Whether a provider can be used right now from this browser. */
export function isReady(id: ProviderId, houseOn = false): boolean {
  const p = providerById(id);
  if (!p) return false;
  // Inside a Claude artifact only Claude itself is reachable (the page may not call other sites).
  if (ARTIFACT || id === 'claude') return ARTIFACT && id === 'claude';
  if (id === 'house') return houseOn;
  if (id === 'custom') return !!readJson(BASES).custom;
  if (id === 'local') return !!readJson(BASES).local;
  if (id === 'ovh') return readJson(BASES).ovh === 'on' || !!getKey(id);
  return p.key !== 'required' || !!getKey(id);
}
/** Keyless providers are switched on explicitly, so they do not show as connected by default. */
export function enableKeyless(id: ProviderId, on: boolean): void {
  const all = readJson(BASES);
  if (on) all[id] = id === 'ovh' ? 'on' : all[id]; else delete all[id];
  writeJson(BASES, all);
}
export function readyProviders(houseOn: boolean): ProviderId[] {
  return (['claude', 'house', 'openrouter', 'anthropic', 'openai', 'gemini', 'groq', 'cerebras', 'mistral', 'nvidia', 'huggingface', 'pollinations', 'ovh', 'local', 'custom'] as ProviderId[]).filter((id) => isReady(id, houseOn));
}
export function forget(id: ProviderId): void {
  setKey(id, null);
  const all = readJson(BASES); delete all[id]; writeJson(BASES, all);
}
