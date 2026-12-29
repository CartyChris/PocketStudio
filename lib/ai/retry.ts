/* One policy for trouble with an AI provider: what is worth another try, and when. Used by the chat and the agent. */
export type Trouble = 'quota' | 'stall' | 'offline' | 'refused';
export interface Failure { status?: number; code?: Trouble; retryAfter?: number; message?: string }
export interface Tries { limited: number; broken: number; stalled: number }
export const noTries = (): Tries => ({ limited: 0, broken: 0, stalled: 0 });
/** A provider that asks for a longer pause than this has run out for now. */
export const LONGEST_WAIT = 90000;

/** "7", "7.66s", "2m59.56s", "350ms", an HTTP date, an RFC 3339 time or a unix time: milliseconds from now. */
export function waitOf(v: string | null, now: number): number | undefined {
  const s = v?.trim(); if (!s) return undefined;
  if (/^\d+(\.\d+)?$/.test(s)) { const x = Number(s); return x > 1e12 ? Math.max(0, x - now) : x > 1e9 ? Math.max(0, x * 1000 - now) : x * 1000; }
  const m = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?(?:([\d.]+)ms)?$/.exec(s);
  if (m) return ((Number(m[1]) || 0) * 86400 + (Number(m[2]) || 0) * 3600 + (Number(m[3]) || 0) * 60 + (Number(m[4]) || 0)) * 1000 + (Number(m[5]) || 0);
  const t = Date.parse(s); return Number.isNaN(t) ? undefined : Math.max(0, t - now);
}
/** How long the provider asks us to wait. Reset headers count only for a limit that is really used up. */
export function retryAfterOf(h: Headers, now = Date.now()): number | undefined {
  const ms = Number(h.get('retry-after-ms')); if (ms > 0) return ms;
  const asked = waitOf(h.get('retry-after'), now); if (asked !== undefined) return asked;
  const waits: number[] = [];
  for (const k of ['requests', 'tokens', 'input-tokens', 'output-tokens']) for (const [left, reset] of [[`x-ratelimit-remaining-${k}`, `x-ratelimit-reset-${k}`], [`anthropic-ratelimit-${k}-remaining`, `anthropic-ratelimit-${k}-reset`]]) {
    const n = h.get(left), w = waitOf(h.get(reset), now); if (w !== undefined && n !== null && Number(n) <= 0) waits.push(w);
  }
  const plain = h.get('x-ratelimit-remaining') === '0' ? waitOf(h.get('x-ratelimit-reset'), now) : undefined; if (plain !== undefined) waits.push(plain);
  return waits.length ? Math.max(...waits) : undefined;
}

/** The pause before the next try, or null when trying again will not help. Counts the try. */
export function nextWait(e: Failure, t: Tries): number | null {
  const code = e.status ?? -1, asked = e.retryAfter;
  if (e.code === 'stall') return t.stalled++ < 1 ? 0 : null;
  if (e.code || (asked !== undefined && asked > LONGEST_WAIT)) return null;     // quota, offline, refused
  if (code === 429) return t.limited++ < 6 ? (asked !== undefined ? Math.max(500, asked) : Math.min(60000, 4000 * 2 ** (t.limited - 1))) : null;
  if (code === 0 || code === 408 || code >= 500) return t.broken < 3 ? Math.max(asked ?? 0, 2000 * 2 ** t.broken++) : null;
  return null;
}
/** Has this provider run out, so that another one could go on? */
export const ranOut = (e: Failure): boolean => e.code === 'quota' || e.status === 402 || e.status === 429 || e.status === 529 || e.status === 503;

/** A pause that a tap on "Try now" or Stop can end early. */
export function napper(): { nap(ms: number, signal?: AbortSignal): Promise<void>; wake(): void } {
  let wake = () => {};
  return {
    wake: () => wake(),
    nap: (ms, signal) => new Promise<void>((res) => {
      const done = () => { clearTimeout(t); signal?.removeEventListener('abort', done); wake = () => {}; res(); }, t = setTimeout(done, ms);
      wake = done; if (signal?.aborted) done(); else signal?.addEventListener('abort', done, { once: true });
    })
  };
}
