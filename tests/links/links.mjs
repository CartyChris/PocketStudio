// Opens every website and data source that Discover links to or asks, from a machine with internet. Fails when a site of
// our list is gone (404, 410 or no such address). Sites that only refuse robots (403, 429, 503) are listed, not failed.
import { load } from '../rom/harness.mjs';
const { SITES } = await load('lib/library/sites');
const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142 Safari/537.36 PocketStudio-link-check', accept: 'text/html,application/json;q=0.9,*/*;q=0.8', 'accept-language': 'en' };
const open = async (url, extra = {}) => { const t = Date.now(); try { const r = await fetch(url, { headers: { ...UA, ...extra }, signal: AbortSignal.timeout(25000) }); const text = await r.text(); return { status: r.status, url: r.url, cors: r.headers.get('access-control-allow-origin'), type: r.headers.get('content-type'), len: text.length, text, ms: Date.now() - t }; } catch (e) { return { status: 0, error: String(e.cause?.code || e.message) }; } };
let bad = 0;
for (let i = 0; i < SITES.length; i += 8) await Promise.all(SITES.slice(i, i + 8).map(async (s) => {
  const r = await open(s.url), gone = r.status === 404 || r.status === 410 || (r.status === 0 && /ENOTFOUND/.test(r.error)); if (gone) bad++;
  const title = /<title[^>]*>([^<]*)/i.exec(r.text || '')?.[1]?.trim().slice(0, 70) || '';
  console.log(`${gone ? 'GONE' : r.status === 200 ? 'ok  ' : 'look'} ${r.status} ${s.name} | ${s.url}${r.url && r.url !== s.url ? ' -> ' + r.url : ''} | ${r.error || title}`);
}));
if (process.env.PROBE) for (const [name, url, show = 300] of JSON.parse(process.env.PROBE)) { const r = await open(url, { origin: 'https://pocket-studio-one.vercel.app' }); console.log(`PROBE ${name}: ${r.status} cors=${r.cors} type=${r.type} len=${r.len} ${r.ms}ms ${r.error || ''}\n   ${(r.text || '').replace(/\s+/g, ' ').slice(0, show)}`); }
if (bad) { console.error(bad + ' site(s) are gone.'); process.exitCode = 1; }
