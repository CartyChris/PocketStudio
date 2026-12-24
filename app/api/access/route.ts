/* Access code for features that cost the deployer money (cloud terminals). */
import { accessCode, allowAttempt, checkCode, cookieHeader, hasAccess, json, makeCookie, sameOrigin, COOKIE, readJson, TooLarge } from '@/server/access';
import { configured } from '@/server/sandbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return json({ enabled: !!accessCode(), unlocked: hasAccess(req), sandbox: configured() });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request blocked.' }, 403);
  if (!accessCode()) return json({ error: 'Terminals are turned off on this deployment (no PF_ACCESS_CODE set).' }, 404);
  if (!allowAttempt(req)) return json({ error: 'Too many attempts. Try again in 10 minutes.' }, 429);
  let body: { code?: unknown } = {};
  try { body = await readJson<{ code: unknown }>(req, 4096); } catch (e) { if (e instanceof TooLarge) return json({ error: 'Request too large.' }, 413); }
  if (!checkCode(body.code)) return json({ error: 'That code is not right.' }, 401);
  const secure = new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
  return json({ ok: true }, 200, { 'set-cookie': cookieHeader(makeCookie(), secure) });
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request blocked.' }, 403);
  return json({ ok: true }, 200, { 'set-cookie': COOKIE + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' });
}
