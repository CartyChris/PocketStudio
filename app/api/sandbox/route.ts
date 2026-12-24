/* Cloud sandbox control. Requires the access cookie; the browser then talks to
   the sandbox directly (WebSocket PTY + pfterm file bridge). */
import { TooLarge, hasAccess, json, readJson, sameOrigin } from '@/server/access';
import { configured, createSandbox, extend, openShell, status, stop, validName } from '@/server/sandbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/* Per-instance creation limiter: a stolen cookie cannot spin up dozens of VMs quickly. */
const created: number[] = [];
function allowCreate(): boolean {
  const now = Date.now();
  while (created.length && now - created[0] > 3600_000) created.shift();
  if (created.length >= 20) return false;
  created.push(now); return true;
}

function message(e: unknown): string {
  const m = (e as Error)?.message || String(e);
  if (/not.?found|404/i.test(m)) return 'That sandbox has stopped. Start a new one.';
  if (/oidc|token|unauthori[sz]ed|401|403/i.test(m)) return 'The server is not allowed to create sandboxes. Check the Vercel project settings (see README).';
  return m.slice(0, 300);
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request blocked.' }, 403);
  if (!hasAccess(req)) return json({ error: 'Enter the access code first.', needCode: true }, 401);
  if (!configured()) return json({ error: 'Cloud sandboxes are not set up on this deployment (see README: Vercel Sandbox).' }, 501);
  let b: { action?: string; name?: unknown; minutes?: unknown; vcpus?: unknown } = {};
  try { b = await readJson(req, 4096); } catch (e) { if (e instanceof TooLarge) return json({ error: 'Request too large.' }, 413); }
  try {
    switch (b.action) {
      case 'create': {
        if (!allowCreate()) return json({ error: 'Too many sandboxes started in the last hour.' }, 429);
        return json(await createSandbox({ minutes: Number(b.minutes) || 30, vcpus: Number(b.vcpus) || 2 }));
      }
      case 'shell': if (!validName(b.name)) break; return json(await openShell(b.name));
      case 'extend': if (!validName(b.name)) break; await extend(b.name, Number(b.minutes) || 10); return json({ ok: true });
      case 'stop': if (!validName(b.name)) break; await stop(b.name); return json({ ok: true });
      case 'status': if (!validName(b.name)) break; return json({ status: await status(b.name) });
      default: return json({ error: 'Unknown action.' }, 400);
    }
    return json({ error: 'Bad sandbox name.' }, 400);
  } catch (e) {
    return json({ error: message(e) }, 502);
  }
}
