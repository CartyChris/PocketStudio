/* One search over everything Discover knows: its own games, its list of websites, the guides that come with PocketStudio
   and the free sources on the web. Slow or broken sources are left out instead of holding up the rest. */
import { ARTIFACT } from '../core/env';
import { find as findGames, library, pageUrl, pictureUrl, systemLabel } from '../library/catalog';
import { suggestSites, type SiteGroup } from '../library/sites';
import { ask, sourcesFor, words, type Hit, type Pull, type Topic } from './sources';
import { isPirate, webLink } from './hosts';

export interface Found { hits: Hit[]; /** Sources that were asked. */ asked: string[]; /** Sources that did not answer. */ silent: string[] }
export const canReach = !ARTIFACT;
const PLACES: Record<Topic, SiteGroup[]> = { games: ['games', 'web'], mods: ['mods'], guides: [], making: ['learn', 'art'] };

const LIMIT = 9000;
const later = <T,>(p: Promise<T>, ms: number): Promise<T> => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('too slow')), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });
const pull = (signal?: AbortSignal): Pull => async (url, as) => { const r = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('status ' + r.status); return as === 'json' ? r.json() : r.text(); };
/** Answers of the last quarter of an hour, so asking again costs the free sources nothing. */
const kept = new Map<string, { at: number; hits: Hit[] }>();

export async function look(query: string, topic: Topic, signal?: AbortSignal): Promise<Found> {
  const q = query.trim().slice(0, 160), hits: Hit[] = [], asked: string[] = [], silent: string[] = [];
  if (topic === 'games') {
    asked.push('PocketStudio library');
    try { const l = await library(); let g = findGames(l, { q }); if (!g.length) g = findGames(l, { q }, true); hits.push(...g.slice(0, 8).map((x): Hit => ({ title: x.t, url: pageUrl(l, x), text: `${systemLabel(x)} game${x.d ? ' by ' + x.d : ''}${x.y ? ', ' + x.y : ''}. ${x.b || ''} Opens in PocketStudio with one tap.`.replace(/\s+/g, ' '), from: 'PocketStudio library', topic, image: pictureUrl(l, x) || undefined, game: x.id }))); }
    catch { silent.push('PocketStudio library'); }
  }
  if (topic === 'making') try { const { kbSearch } = await import('../kb/index'); hits.push(...kbSearch(q, 2).map((k): Hit => ({ title: k.title, url: 'guide:' + k.id, text: k.snippet.replace(/\s+/g, ' ').slice(0, 240), from: 'PocketStudio guides', topic }))); } catch { /* the guides are extra */ }
  if (canReach) {
    const web = sourcesFor(topic, q);
    const got = await Promise.all(web.map(async (s) => {
      const key = s.id + '|' + topic + '|' + words(q).join(' '), old = kept.get(key); if (old && Date.now() - old.at < 900_000) return old.hits;
      const site = async (): Promise<Hit[]> => { const r = await fetch(`/api/web?do=find&src=${s.id}&topic=${topic}&q=${encodeURIComponent(q)}`, { signal }); if (!r.ok) throw new Error('status ' + r.status); return (await r.json()).hits; };
      const go = () => (s.relay ? site() : ask(s, q, topic, pull(signal)).catch((e) => { if (signal?.aborted) throw e; return site(); }));
      try { const h = await later(go(), LIMIT); if (kept.size > 200) kept.clear(); kept.set(key, { at: Date.now(), hits: h }); return h; }
      catch (e) { if (signal?.aborted) throw e; silent.push(s.name); return []; }
    }));
    asked.push(...web.map((s) => s.name));
    // One from each source in turn, so the first lines are not all from the same place.
    for (let i = 0; i < 6; i++) for (const g of got) if (g[i]) hits.push(g[i]);
  }
  hits.push(...suggestSites(words(q), PLACES[topic]).slice(0, 4).map((s): Hit => ({ title: s.name, url: s.url, text: s.about + (s.note ? ' ' + s.note : ''), from: 'Websites', topic })));
  const seen = new Set<string>(); return { hits: hits.filter((h) => !seen.has(h.url) && seen.add(h.url)), asked, silent };
}

export interface Page { url: string; title: string; text: string; links: { text: string; url: string }[] }
/** A web page as text. GitHub projects are read through GitHub itself: their README. */
export async function readPage(raw: string, signal?: AbortSignal): Promise<Page> {
  const url = webLink(raw); if (!url) throw new Error('That is not a web address.'); if (isPirate(url)) throw new Error('That site shares copies of commercial games, so it is not opened.');
  if (!canReach) throw new Error('Pages cannot be opened inside Claude.');
  const gh = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/?$/.exec(url);
  if (gh) {
    const r = await fetch(`https://api.github.com/repos/${gh[1]}/${gh[2]}/readme`, { signal, headers: { accept: 'application/vnd.github.raw+json' } }).catch(() => null);
    if (r?.ok) return { url, title: gh[1] + '/' + gh[2], text: (await r.text()).slice(0, 16000), links: [] };
  }
  const r = await fetch('/api/web?do=read&url=' + encodeURIComponent(url), { signal }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The page could not be read (' + r.status + ').');
  return { ...j, links: (j.links || []).filter((l: { url: string }) => !isPirate(l.url)) };
}
