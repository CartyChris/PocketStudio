/* AI relay. Used when the browser cannot call a provider directly (the provider
   does not allow cross-site requests, or the network blocks it), and for the
   built-in AI. The user's key arrives in a header, is used for this one request,
   and is never stored or logged. Only providers listed in lib/ai/providers.ts
   are reachable, at their fixed URLs. */
import { TooLarge, json, readText, sameOrigin } from '@/server/access';
import { house, houseModelOk, resolve, takeHouseTurn, upstreamChat, upstreamHeaders, waitHeaders } from '@/server/ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const err = (status: number, message: string) => json({ error: { message } }, status);

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request blocked.' }, 403);
  const r = resolve(req);
  if (!r.ok) return err(r.status, r.message);
  const { t } = r;
  let body: string;
  try { body = await readText(req, 4_000_000); }
  catch (e) { if (e instanceof TooLarge) return err(413, 'Request too large for the relay. Send fewer files.'); throw e; }
  let left = -1;
  if (t.houseModel) {
    let model = '';
    try { model = String(JSON.parse(body).model || ''); } catch { return err(400, 'Bad request.'); }
    if (!houseModelOk(model)) return err(400, 'The built-in AI does not offer ' + model.slice(0, 80) + '. Pick one from the list.');
    const turn = takeHouseTurn(req, house().limit);
    if (!turn.ok) return err(429, 'Built-in AI limit reached for now.');
    left = turn.left;
  }
  const origin = new URL(req.url).origin;
  const upstream = await fetch(upstreamChat(t), { method: 'POST', body, signal: req.signal, headers: upstreamHeaders(t, origin), redirect: 'error' })
    .catch((e) => new Response(JSON.stringify({ error: { message: 'Could not reach ' + t.p.name + ': ' + (e as Error).message } }), { status: 502, headers: { 'content-type': 'application/json' } }));
  const headers: Record<string, string> = { 'content-type': upstream.headers.get('content-type') || 'application/json', 'cache-control': 'no-store', 'x-accel-buffering': 'no', ...waitHeaders(upstream.headers) };
  if (left >= 0) headers['x-pf-left'] = String(left);
  return new Response(upstream.body, { status: upstream.status, headers });
}
