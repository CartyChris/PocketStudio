/* Model lists. GET: OpenRouter's public list, slimmed and cached.
   POST: another provider's list, using the caller's key (relayed once, not stored). */
import { json, sameOrigin } from '@/server/access';
import { slim } from '@/lib/ai/models';
import { slimGeneric } from '@/lib/ai/providers';
import { resolve, upstreamHeaders } from '@/server/ai';

export const runtime = 'nodejs';
export const revalidate = 3600;

export async function GET() {
  try {
    const r = await fetch('https://openrouter.ai/api/v1/models', { next: { revalidate: 3600 } });
    if (!r.ok) return json({ error: 'OpenRouter returned ' + r.status }, 502);
    const j = await r.json();
    return json({ models: slim(j.data || []) }, 200, { 'cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400' });
  } catch (e) {
    return json({ error: 'Could not reach OpenRouter: ' + (e as Error).message }, 502);
  }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request blocked.' }, 403);
  const r = resolve(req);
  if (!r.ok) return json({ error: r.message }, r.status);
  if (r.t.houseModel) return json({ error: 'Use /api/ai/house for the built-in models.' }, 400);
  try {
    const up = await fetch(r.t.p.base + '/models' + (r.t.p.wire === 'anthropic' ? '?limit=100' : ''), { headers: upstreamHeaders(r.t, new URL(req.url).origin), cache: 'no-store', redirect: 'error' });
    if (!up.ok) return json({ error: r.t.p.name + ' returned ' + up.status }, up.status === 401 || up.status === 403 ? 401 : 502);
    return json({ models: slimGeneric(r.t.p.id, await up.json()) });
  } catch (e) {
    return json({ error: 'Could not reach ' + r.t.p.name + ': ' + (e as Error).message }, 502);
  }
}
