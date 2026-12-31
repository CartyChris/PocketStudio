/* Free places to look things up that need no key. Most answer the browser directly; the ones marked `relay` do not, in some
   browser at least, and go through the site (/api/web?do=find). Every adapter turns a few words into hits, and says nothing when it has nothing.
   Checked from GitHub's network on 2026-12-30: see the PROBE list in .github/workflows/links.yml. */
import { isPirate, webLink } from './hosts';

export type Topic = 'games' | 'mods' | 'guides' | 'making';
export const TOPICS: [Topic, string][] = [['games', 'Free games'], ['mods', 'Mods'], ['guides', 'Help with a game'], ['making', 'Making games']];
export interface Hit { title: string; url: string; text: string; from: string; topic: Topic; image?: string; /** A game in Discover's own list. */ game?: string; /** GitHub repository, for Import. */ repo?: string }
/** Fetches an address and gives back JSON or text. */
export type Pull = (url: string, as: 'json' | 'text') => Promise<any>;
interface Source { id: string; name: string; topics: Topic[]; /** Only asked when the question is about this. */ when?: RegExp; /** The other server does not let web pages read it, so the site asks at once. The site is the second way for all others. */ relay?: true; search(q: string, pull: Pull, topic: Topic): Promise<Omit<Hit, 'from' | 'topic'>[]> }

export const plain = (html: string): string => String(html || '').replace(/<pre[\s\S]*?<\/pre>/gi, ' [code] ').replace(/<[^>]*>/g, ' ').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d{2,6});/g, (m, d) => { try { return String.fromCodePoint(+d); } catch { return m; } }).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cut = (s: string, n = 260) => (s.length > n ? s.slice(0, s.lastIndexOf(' ', n) > n / 2 ? s.lastIndexOf(' ', n) : n) + '\u2026' : s);
const E = encodeURIComponent;

/** Words that carry no meaning for a search engine. */
const FILLER = new Set('a an the for of to in on at with and or is are was do does did i me my we you your it its this that these those some any all can could would should will how what where which who why when please help find get got show tell give look search want need like best good great cool nice free new top list about there make made making create creating write writing download downloads play playing link links website websites site suggest recommend similar'.split(' '));
const ABOUT: Record<Topic, RegExp> = {
  games: /\b(games?(?! ?(boy|gear|cube))|roms?|homebrew)\b/gi, mods: /\b(mods?|modding|hacks?|romhacks?|rom hacks?|patch(es)?|cheats?|games?(?! ?(boy|gear|cube)))\b/gi,
  guides: /\b(games?(?! ?(boy|gear|cube))|guides?|walkthroughs?|tutorials?|beat|tips?|tricks?|help|stuck)\b/gi, making: /\b(tutorials?|guides?|learn(ing)?|code|coding|programming|develop(ment|ing)?)\b/gi
};
export const words = (q: string, topic?: Topic): string[] => { const raw = topic ? q.replace(ABOUT[topic], ' ') : q; return raw.toLowerCase().replace(/[^\p{L}\p{N}+#' -]/gu, ' ').split(/\s+/).map((w) => w.replace(/^['-]+|['-]+$/g, '')).filter((w) => w.length > 1 && !FILLER.has(w)); };

/** itch.io only lists by tag, so words are turned into its tags. */
const TAGS: [RegExp, string][] = [
  [/\b(gba|game ?boy advance)\b/i, 'tag-gameboy-advance'], [/\b(gbc?|game ?boy( colou?r)?)\b/i, 'tag-gameboy'], [/\b(snes|super nintendo)\b/i, 'tag-snes'], [/\b(nes|famicom)\b/i, 'tag-nes'], [/\b(genesis|mega ?drive)\b/i, 'tag-sega-genesis'], [/\b(n64|nintendo 64)\b/i, 'tag-nintendo64'], [/\b(ps1|psx|playstation)\b/i, 'tag-ps1'], [/\bpico-?8\b/i, 'tag-pico-8'], [/\b(browser|web|html5?|online)\b/i, 'platform-web'],
  [/\b(rpgs?|role.?playing)\b/i, 'genre-rpg'], [/\bpuzzles?\b/i, 'genre-puzzle'], [/\bplatform(er)?s?\b/i, 'genre-platformer'], [/\b(shooters?|shmups?|shoot)\b/i, 'genre-shooter'], [/\b(horror|scary)\b/i, 'tag-horror'], [/\b(racing|racers?)\b/i, 'genre-racing'], [/\badventures?\b/i, 'genre-adventure'], [/\b(roguelikes?|roguelites?|dungeon)\b/i, 'tag-roguelike'], [/\bmetroidvanias?\b/i, 'tag-metroidvania'], [/\bvisual novels?\b/i, 'genre-visual-novel'], [/\bstrategy\b/i, 'genre-strategy'], [/\bcards?\b/i, 'genre-card-game'], [/\b(multiplayer|co-?op|two.player|2.player)\b/i, 'tag-multiplayer'], [/\bsports?\b/i, 'genre-sports'], [/\bfight(ing|er)s?\b/i, 'genre-fighting'], [/\b(rhythm|music)\b/i, 'genre-rhythm'], [/\b(cozy|cosy|relaxing)\b/i, 'tag-cozy'], [/\b(simulat\w+|farming)\b/i, 'genre-simulation']
];
export const itchTags = (q: string): string[] => { const out: string[] = []; let left = q; for (const [re, tag] of TAGS) if (re.test(left)) { out.push(tag); left = left.replace(re, ' '); } return out.slice(0, 2); };
const tag = (item: string, name: string) => new RegExp('<' + name + '>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</' + name + '>').exec(item)?.[1] || '';

const wiki = (api: string) => async (q: string, pull: Pull) => {
  const j = await pull(`${api}?action=query&generator=search&gsrsearch=${E(q)}&gsrlimit=4&prop=extracts|info&exintro=1&explaintext=1&exchars=320&exlimit=4&inprop=url&format=json&origin=*`, 'json');
  return Object.values((j.query?.pages || {}) as Record<string, any>).sort((a, b) => a.index - b.index).map((p) => ({ title: p.title, url: p.fullurl, text: cut(plain(p.extract || '')) }));
};
const exchange = (site: string) => async (q: string, pull: Pull) => {
  const j = await pull(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${E(q)}&site=${site}&pagesize=4&filter=withbody`, 'json');
  return (j.items || []).map((i: any) => ({ title: plain(i.title), url: i.link, text: (i.accepted_answer_id ? 'Solved. ' : i.answer_count ? i.answer_count + (i.answer_count === 1 ? ' answer. ' : ' answers. ') : 'No answer yet. ') + cut(plain(i.body), 220) }));
};

export const SOURCES: Source[] = [
  { id: 'itch', name: 'itch.io', topics: ['games'], relay: true, async search(q, pull) {
    const t = itchTags(q); if (!t.length) return [];
    const xml: string = await pull('https://itch.io/games/free/' + t.join('/') + '.xml', 'text');
    return xml.split('<item>').slice(1, 8).map((i) => ({ title: plain(tag(i, 'plainTitle') || tag(i, 'title')), url: plain(tag(i, 'link')), image: webLink(plain(tag(i, 'imageurl'))) || undefined, text: cut(plain(tag(i, 'description')), 200) || 'A free game on itch.io.' }));
  } },
  { id: 'gamebanana', name: 'GameBanana', topics: ['mods'], relay: true, async search(q, pull) {
    const j = await pull('https://gamebanana.com/apiv11/Util/Search/Results?_sModelName=Mod&_sOrder=best_match&_sSearchString=' + E(q) + '&_nPage=1', 'json');
    return (j._aRecords || []).filter((r: any) => !r._bHasContentRatings).slice(0, 6).map((r: any) => { const i = r._aPreviewMedia?._aImages?.[0]; return { title: r._sName, url: r._sProfileUrl, image: i ? webLink(i._sBaseUrl + '/' + (i._sFile220 || i._sFile)) || undefined : undefined, text: 'A mod for ' + (r._aGame?._sName || 'a game') + (r._aSubmitter?._sName ? ' by ' + r._aSubmitter._sName : '') + (r._nLikeCount ? ', ' + r._nLikeCount + ' likes' : '') + '.' }; });
  } },
  { id: 'modrinth', name: 'Modrinth', topics: ['mods'], when: /minecraft|shader|fabric|forge|modpack/i, async search(q, pull) {
    const j = await pull('https://api.modrinth.com/v2/search?limit=5&query=' + E(q.replace(/\bminecraft\b/gi, '').trim()), 'json');
    return (j.hits || []).map((h: any) => ({ title: h.title, url: `https://modrinth.com/${h.project_type}/${h.slug}`, image: webLink(h.icon_url) || undefined, text: cut(h.description, 200) + ' Minecraft ' + (h.versions || []).slice(-1) + ', ' + Number(h.downloads).toLocaleString('en') + ' downloads.' }));
  } },
  { id: 'smwcentral', name: 'SMW Central', topics: ['mods'], when: /mario|smw|kaizo/i, relay: true, async search(q, pull) {
    const j = await pull('https://www.smwcentral.net/ajax.php?a=getsectionlist&s=smwhacks&u=0&f[name]=' + E(q.replace(/\b(super|mario|world|smw|snes)\b/gi, '').trim()) + '&n=1', 'json');
    return (j.data || []).slice(0, 6).map((d: any) => ({ title: d.name, url: 'https://www.smwcentral.net/?p=section&a=details&id=' + Number(d.id), image: webLink(d.images?.[0]) || undefined, text: 'A Super Mario World hack' + (d.authors?.[0]?.name ? ' by ' + d.authors[0].name : '') + '. ' + (d.tags || []).slice(0, 6).join(', ') + '. A patch for your own copy of the game.' }));
  } },
  { id: 'github', name: 'GitHub', topics: ['mods', 'making', 'games'], async search(q, pull, topic) {
    const extra = topic === 'mods' ? ' mod' : topic === 'games' ? ' game' : '', j = await pull('https://api.github.com/search/repositories?per_page=6&q=' + E(q + extra), 'json');
    return (j.items || []).map((r: any) => ({ title: r.full_name, url: r.html_url, repo: r.full_name, text: cut(plain(r.description || 'No description'), 200).replace(/[.\s]+$/, '') + '. ' + [r.language, r.stargazers_count + ' stars', r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : 'licence not stated'].filter(Boolean).join(', ') + '.' }));
  } },
  { id: 'strategywiki', name: 'StrategyWiki', topics: ['guides'], search: wiki('https://strategywiki.org/w/api.php') },
  { id: 'arqade', name: 'Arqade', topics: ['guides'], search: exchange('gaming') },
  { id: 'wikipedia', name: 'Wikipedia', topics: ['guides'], search: wiki('https://en.wikipedia.org/w/api.php') },
  { id: 'gamedev', name: 'Game Development', topics: ['making'], search: exchange('gamedev') },
  { id: 'retro', name: 'Retrocomputing', topics: ['making'], when: /\b(nes|snes|gba?|gbc|game ?boy|genesis|mega ?drive|z80|6502|sega|nintendo|assembly|cartridge|rom|n64|ps1)\b/i, search: exchange('retrocomputing') },
  { id: 'mdn', name: 'MDN', topics: ['making'], when: /\b(web|js|javascript|html5?|canvas|css|browser|webgl|audio|gamepad|touch|sprite|collision|phaser)\b/i, relay: true, async search(q, pull) {
    const j = await pull('https://developer.mozilla.org/api/v1/search?locale=en-US&q=' + E(q), 'json');
    return (j.documents || []).slice(0, 4).map((d: any) => ({ title: d.title, url: 'https://developer.mozilla.org' + d.mdn_url, text: cut(plain(d.summary), 220) }));
  } },
  { id: 'hn', name: 'Hacker News links', topics: ['making'], async search(q, pull) {
    const j = await pull('https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=5&numericFilters=points%3E20&query=' + E(q), 'json');
    return (j.hits || []).filter((h: any) => h.url).map((h: any) => ({ title: plain(h.title), url: h.url, text: hostName(h.url) + ', shared in ' + String(h.created_at).slice(0, 4) + ' and liked by ' + h.points + ' readers.' }));
  } }
];
const hostName = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const sourceById = (id: string): Source | undefined => SOURCES.find((s) => s.id === id);

/** Runs one source: with all the words, and with the two most telling ones when that finds nothing. */
export async function ask(s: Source, query: string, topic: Topic, pull: Pull): Promise<Hit[]> {
  const w = words(query, s.id === 'itch' ? undefined : topic); if (!w.length && s.id !== 'itch') return [];
  const tries = s.id === 'itch' ? [query] : [w.join(' '), ...(w.length > 2 ? [[...w].slice(0, 2).join(' ')] : [])];
  for (const q of tries) {
    const got = (await s.search(q, pull, topic)).filter((h) => h.title && webLink(h.url) && !isPirate(h.url));
    if (got.length) return got.map((h) => ({ ...h, title: h.title.slice(0, 140), url: webLink(h.url), from: s.name, topic }));
  }
  return [];
}
export const sourcesFor = (topic: Topic, query: string): Source[] => SOURCES.filter((s) => s.topics.includes(topic) && (!s.when || s.when.test(query)));

/** What a question is about, from its words: used when no AI is connected, and for the first search before the AI thinks. */
export function guessTopic(q: string): Topic {
  if (/\b(mods?|modding|romhacks?|rom hacks?|hacks?|patch(es)?|texture packs?|shaders?|cheats?|kaizo|translations?)\b/i.test(q) && !/\bhow (do|to|can).*\b(make|write|create|build)\b/i.test(q)) return 'mods';
  if (/\b(walkthrough|beat|boss|stuck|level \d|secret|unlock|strategy guide|tips|how (do|can) i (get|find|defeat|win|pass|reach|catch|kill|open)|where (is|do|can) i? ?(find|get)?)\b/i.test(q) && !/\b(code|coding|programming|engine|library|download)\b/i.test(q)) return 'guides';
  if (/\b(tutorials?|learn|how (do|to|can)|make|making|create|build|code|coding|program(ming)?|engine|library|sprites?|collision|assembly|compile|script|shader code|develop\w*|homebrew dev)\b/i.test(q) && !/\bgames? (like|about|with|to play)\b/i.test(q)) return 'making';
  return 'games';
}
