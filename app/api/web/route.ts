/* What the browser cannot fetch itself, because most sites do not let other pages read them:
     GET /api/web?do=read&url=…   a web page as plain text, for the research chat and the AI agent
     GET /api/web?do=find&src=…&topic=…&q=…   one of the fixed search sources, for browsers it does not answer
     GET /api/web?do=file&url=…   a game, patch or archive from the hosts in lib/research/hosts.ts
   Same-origin only, limited per visitor, public addresses only (server/web.ts). */
import { Readable } from 'node:stream';
import { json, sameOrigin } from '@/server/access';
import { WebError, get, head, pageText, takeTurn } from '@/server/web';
import { isPirate, relayable } from '@/lib/research/hosts';
import { TOPICS, ask, sourceById, type Topic } from '@/lib/research/sources';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const MAX_FILE = 64 * 1024 * 1024, MAX_PAGE = 1_500_000;

export async function GET(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request blocked.' }, 403);
  const q = new URL(req.url).searchParams, what = q.get('do'), url = (q.get('url') || '').slice(0, 2000);
  if (what === 'find') {
    const src = sourceById(q.get('src') || ''), topic = q.get('topic') as Topic, query = (q.get('q') || '').slice(0, 160);
    if (!src || !TOPICS.some((t) => t[0] === topic) || !query) return json({ error: 'Bad request.' }, 400);
    if (!takeTurn(req, 'find', 90)) return json({ error: 'That was a lot of searches. Wait a few minutes.' }, 429, { 'retry-after': '300' });
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(9000)]);
    const pull = async (u: string, as: 'json' | 'text') => { const r = await get(u, signal, { accept: as === 'json' ? 'application/json' : '*/*' }); if (r.status !== 200) { r.body.destroy(); throw new WebError('status ' + r.status, 502); } const t = (await head(r.body, 2_000_000)).toString('utf8'); return as === 'json' ? JSON.parse(t) : t; };
    // Asked twice: some of these sites drop a request now and then.
    const twice = () => ask(src, query, topic, pull).catch(async (e) => { if (signal.aborted) throw e; await new Promise((r) => setTimeout(r, 500)); return ask(src, query, topic, pull); });
    try { return json({ hits: await twice() }, 200, { 'cache-control': 'private, max-age=900' }); } catch { return json({ error: src.name + ' did not answer.' }, 502); }
  }
  if ((what !== 'read' && what !== 'file') || !url) return json({ error: 'Bad request.' }, 400);
  if (!takeTurn(req, what, what === 'read' ? 60 : 80)) return json({ error: 'That was a lot of requests. Wait a few minutes.' }, 429, { 'retry-after': '300' });
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(what === 'read' ? 20_000 : 55_000)]);
  try {
    if (isPirate(url)) throw new WebError('That site shares copies of commercial games, so it is not opened here.', 403);
    if (what === 'file') {
      const r = await get(url, signal, { may: (u) => relayable(u.href) });
      if (r.status !== 200) { r.body.destroy(); throw new WebError(r.status === 404 ? 'That file no longer exists.' : 'The server answered ' + r.status + '.', r.status === 404 ? 404 : 502); }
      if (r.length > MAX_FILE) { r.body.destroy(); throw new WebError('That file is larger than 64 MB.', 413); }
      let n = 0;
      const capped = (Readable.toWeb(r.body) as unknown as ReadableStream<Uint8Array>).pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(c, ctl) { n += c.byteLength; if (n > MAX_FILE) ctl.error(new Error('larger than 64 MB')); else ctl.enqueue(c); } }));
      // Always a download, never a page of this site, whatever the other server says it is.
      return new Response(capped, { headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600', ...(r.length ? { 'content-length': String(r.length) } : {}) } });
    }
    const r = await get(url, signal, { accept: 'text/html,text/plain;q=0.9,*/*;q=0.5' });
    if (r.status >= 400) { r.body.destroy(); throw new WebError(r.status === 404 ? 'There is no such page (404).' : r.status === 403 || r.status === 429 || r.status === 503 ? 'That site does not let programs read it. Open it in the browser.' : 'The site answered ' + r.status + '.', 502); }
    if (!/^(text\/|application\/(xhtml|json|xml|javascript|rss|atom))/.test(r.type)) { r.body.destroy(); throw new WebError('That is a file (' + (r.type.split(';')[0] || 'unknown kind') + '), not a page to read.', 415); }
    const raw = await head(r.body, MAX_PAGE), charset = /charset=["']?([\w-]+)/i.exec(r.type)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(raw.subarray(0, 2048).toString('latin1'))?.[1] || 'utf-8';
    let text: string; try { text = new TextDecoder(charset).decode(raw); } catch { text = new TextDecoder().decode(raw); }
    const page = /html/.test(r.type) || /^\s*<(!doctype|html)/i.test(text) ? pageText(text, r.url) : { title: '', text: text.slice(0, 16000), links: [] };
    return json({ url: r.url, ...page });
  } catch (e) {
    if (e instanceof WebError) return json({ error: e.message }, e.status);
    return json({ error: signal.aborted ? 'The site took too long to answer.' : 'The page could not be fetched.' }, 502);
  }
}
