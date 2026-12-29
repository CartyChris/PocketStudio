/* Tokens and money, only as far as the provider told us. Nothing is guessed: no usage in the reply means no numbers. */
export interface Usage {
  in: number; out: number; cached: number;
  /** US dollars. `est`: worked out from the listed price, not reported by the provider. */
  cost?: number; est?: boolean;
  /** Some replies came without a known price, so `cost` covers only a part. */
  partial?: boolean;
}

/** The usage block of an OpenAI-style reply. */
export function readUsage(u: any): Usage | undefined {
  if (!u || typeof u.prompt_tokens !== 'number') return undefined;
  const cost = typeof u.cost === 'number' && u.cost >= 0 ? u.cost as number : undefined;
  return { in: u.prompt_tokens, out: Number(u.completion_tokens) || 0, cached: Number(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens) || 0, ...(cost !== undefined ? { cost } : {}) };
}

/** Adds the price of a reply when the provider did not: prices are dollars per million tokens, below 0 means unknown. */
export function priced(u: Usage, price?: { inPrice: number; outPrice: number }): Usage {
  if (u.cost !== undefined || !price || price.inPrice < 0 || price.outPrice < 0) return u;
  return { ...u, cost: (u.in * price.inPrice + u.out * price.outPrice) / 1e6, est: true };
}

export function addUsage(a: Usage | undefined, b: Usage | undefined): Usage | undefined {
  if (!a || !b) return a || b;
  const known = a.cost !== undefined || b.cost !== undefined;
  return {
    in: a.in + b.in, out: a.out + b.out, cached: a.cached + b.cached,
    ...(known ? { cost: (a.cost || 0) + (b.cost || 0) } : {}), ...(a.est || b.est ? { est: true } : {}),
    ...(a.partial || b.partial || (known && (a.cost === undefined || b.cost === undefined)) ? { partial: true } : {})
  };
}

const n = (x: number) => (x < 1000 ? String(x) : x < 99950 ? (x / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : x < 999500 ? Math.round(x / 1000) + 'k' : (x / 1e6).toFixed(1).replace(/\.0$/, '') + 'M');
const usd = (c: number) => (c === 0 ? '$0' : c < 0.005 ? 'under $0.01' : '$' + c.toFixed(2));
/** "12.3k tokens in (4k from cache), 900 out, about $0.05". Empty when nothing is known. */
export function usageText(u: Usage | undefined): string {
  if (!u || !(u.in + u.out)) return '';
  const cost = u.cost === undefined ? '' : ', ' + (u.partial ? 'at least ' : u.est && u.cost ? 'about ' : '') + usd(u.cost);
  return n(u.in) + ' tokens in' + (u.cached ? ' (' + n(u.cached) + ' from cache)' : '') + ', ' + n(u.out) + ' out' + cost + (u.est && u.cost ? ' (estimate from list prices)' : '');
}
