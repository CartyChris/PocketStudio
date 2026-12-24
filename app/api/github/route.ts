/* GitHub import. GitHub's zip downloads have no CORS headers, so this route
   streams them through (streamed responses are not subject to the 4.5 MB
   function body limit). Public repos use codeload (no API rate limit); a token
   (user's x-github-token header, or GITHUB_TOKEN env) enables private repos. */
import { json, sameOrigin } from '@/server/access';
import { parseRepo } from '@/server/github';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const MAX = 150 * 1024 * 1024;
function ghHeaders(token: string | null): Record<string, string> {
  const h: Record<string, string> = { accept: 'application/vnd.github+json', 'user-agent': 'PocketStudio', 'x-github-api-version': '2022-11-28' };
  if (token) h.authorization = 'Bearer ' + token;
  return h;
}

export async function GET(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request blocked.' }, 403);
  const u = new URL(req.url);
  const p = parseRepo(u.searchParams.get('repo') || '');
  if (!p) return json({ error: 'Use owner/name, owner/name@branch, or a github.com link.' }, 400);
  const userToken = req.headers.get('x-github-token');
  const token = userToken && /^[\w-]{20,255}$/.test(userToken) ? userToken : process.env.GITHUB_TOKEN || null;

  // Repo info: default branch, size, privacy. Unauthenticated calls share 60/hour per IP, so fall back to HEAD when limited.
  let ref = p.ref, info: { name: string; description: string; stars: number; sizeKb: number; private: boolean } | null = null;
  try {
    const r = await fetch('https://api.github.com/repos/' + p.repo, { headers: ghHeaders(token), cache: 'no-store' });
    if (r.status === 404) return json({ error: 'Repository not found (or private: add a GitHub token in Settings).' }, 404);
    if (r.ok) {
      const j = await r.json();
      info = { name: j.full_name, description: (j.description || '').slice(0, 300), stars: j.stargazers_count || 0, sizeKb: j.size || 0, private: !!j.private };
      ref ||= j.default_branch;
    }
  } catch { /* fall through to codeload */ }
  if (u.searchParams.get('info') === '1') return json({ repo: p.repo, ref: ref || 'HEAD', info });

  const url = token
    ? 'https://api.github.com/repos/' + p.repo + '/zipball/' + encodeURIComponent(ref || '')
    : 'https://codeload.github.com/' + p.repo + '/zip/' + (ref ? ref.split('/').map(encodeURIComponent).join('/') : 'HEAD');
  const z = await fetch(url, { headers: ghHeaders(token), redirect: 'follow', cache: 'no-store' }).catch(() => null);
  if (!z || !z.ok || !z.body) return json({ error: 'Download failed' + (z ? ' (HTTP ' + z.status + ')' : '') + '. Check the branch name.' }, z?.status === 404 ? 404 : 502);
  const len = Number(z.headers.get('content-length') || 0);
  if (len > MAX) return json({ error: 'Repository archive is larger than 150 MB.' }, 413);

  let seen = 0;
  const capped = z.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) { seen += chunk.byteLength; if (seen > MAX) ctl.error(new Error('Archive larger than 150 MB')); else ctl.enqueue(chunk); }
  }));
  return new Response(capped, {
    headers: {
      'content-type': 'application/zip', 'cache-control': 'no-store',
      'x-pf-repo': p.repo, 'x-pf-ref': ref || 'HEAD', ...(len ? { 'x-pf-size': String(len) } : {})
    }
  });
}
