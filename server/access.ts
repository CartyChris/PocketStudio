/* Access control for features that spend the deployer's money (Vercel Sandbox).
   - PF_ACCESS_CODE: the code people type to unlock terminals. If unset, terminals are disabled.
   - PF_SECRET (optional): HMAC key for the session cookie; defaults to a hash of the access code.
   Cookies are HttpOnly, Secure, SameSite=Strict and expire after 30 days. */
import { createHash, createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

export const COOKIE = 'pf_access';
const MAX_AGE = 30 * 24 * 3600;

export function accessCode(): string { return (process.env.PF_ACCESS_CODE || '').trim(); }
function secret(): Buffer {
  const s = process.env.PF_SECRET || ('pf-access:' + accessCode());
  return createHash('sha256').update(s).digest();
}
function sign(payload: string): string { return createHmac('sha256', secret()).update(payload).digest('base64url'); }
function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function makeCookie(): string {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const nonce = randomBytes(9).toString('base64url');
  const v = exp + '.' + nonce;
  return v + '.' + sign(v);
}
export function cookieHeader(value: string, secure: boolean): string {
  return COOKIE + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + MAX_AGE + (secure ? '; Secure' : '');
}
export function verifyCookie(raw: string | undefined | null): boolean {
  if (!raw || !accessCode()) return false;
  const parts = raw.split('.');
  if (parts.length !== 3) return false;
  const [exp, nonce, mac] = parts;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  return safeEq(mac, sign(exp + '.' + nonce));
}
export function checkCode(code: unknown): boolean {
  const want = accessCode();
  if (!want || typeof code !== 'string' || code.length > 200) return false;
  // Compare digests so length differences do not leak through timing.
  const a = createHash('sha256').update(code.trim()).digest(), b = createHash('sha256').update(want).digest();
  return timingSafeEqual(a, b);
}
export function readCookie(req: Request, name = COOKIE): string | null {
  const c = req.headers.get('cookie') || '';
  for (const part of c.split(/;\s*/)) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1); }
  return null;
}
export function hasAccess(req: Request): boolean { return verifyCookie(readCookie(req)); }

/** Rejects cross-site requests: the Origin (or Referer) must match this deployment. */
export function sameOrigin(req: Request): boolean {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  const origin = req.headers.get('origin') || req.headers.get('referer');
  if (!host || !origin) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

/* Best-effort attempt limiter (per instance): 8 tries per 10 minutes per IP. */
const attempts = new Map<string, { n: number; at: number }>();
export function allowAttempt(req: Request): boolean {
  const ip = (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
  const now = Date.now(), a = attempts.get(ip);
  if (!a || now - a.at > 10 * 60 * 1000) { attempts.set(ip, { n: 1, at: now }); return true; }
  a.n += 1;
  if (attempts.size > 5000) attempts.clear();
  return a.n <= 8;
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
}

/** Reads a request body as text, refusing more than `max` bytes (checked against Content-Length first, then the
    actual stream, so a missing or false header cannot get a large body buffered). */
export class TooLarge extends Error {}
export async function readText(req: Request, max: number): Promise<string> {
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > max) throw new TooLarge('Request body too large.');
  if (!req.body) return '';
  const reader = req.body.getReader(), chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { reader.cancel().catch(() => {}); throw new TooLarge('Request body too large.'); }
    chunks.push(value);
  }
  const all = new Uint8Array(n); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  return new TextDecoder().decode(all);
}
/** Small JSON bodies (forms and commands): parse errors give {}; oversized bodies throw TooLarge. */
export async function readJson<T extends object>(req: Request, max = 16 * 1024): Promise<Partial<T>> {
  const t = await readText(req, max);
  try { const v = JSON.parse(t); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
