/* Addresses: which hosts the site's file relay may fetch from, which links are safe to follow, and which sites are never
   offered. Shared by the browser, the server route and the agent's tools. */

/** Hosts that share homebrew, patches and open source files but do not let web pages read them (no CORS), or redirect to one that does not. */
const FILE_HOSTS = ['raw.githubusercontent.com', 'github.com', 'codeload.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'media.githubusercontent.com', 'cdn.jsdelivr.net', 'hh3.gbdev.io', 'hh.gbdev.io', 'dl.smwcentral.net', 'gitlab.com', 'codeberg.org'];
export function relayable(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.port && !u.username && !u.password && FILE_HOSTS.includes(u.hostname); } catch { return false; }
}
/** A GitHub page about a file, as the address of the file itself. */
export function rawUrl(url: string): string {
  const m = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/.exec(url.trim()); return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2].replace(/\?.*$/, '')}` : url.trim();
}
/** Only ordinary web links may be shown or opened. */
export function webLink(url: unknown): string {
  try { const u = new URL(String(url)); if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return ''; for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/.test(k)) u.searchParams.delete(k); return u.href; } catch { return ''; }
}
export const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** Sites that hand out copies of commercial games. They are left out of results: PocketStudio finds games that may be shared. */
const PIRATE = /(^|[.-])((all|best|cool|love|free|super|full|get|download|edge|wo|my|the|pdf|old)?-?roms?(mania|sgames|games|pure|hustler|hub|fun|town|nation|world|kingdom|emulator|sfun|4u|s?\d*|sdownload|iso|spedia|slab|smode|mode|s-?download|sforever|spure)?|vimm|emuparadise|emulator-?games|emulatorgames|nopaystation|nsw2u|nxbrew|fitgirl(-repacks)?|igg-?games|steamunlocked|oceanofgames|thepiratebay|1337x|rarbg|gamulator|retrostic|cdromance|myrient|ziperto|hshop|dlpsgame|skidrow\w*|ovagames|gog-games|wowroms|consoleroms|techtoroms|startgame|classicgames-?roms|playretrogames|retromania)\.[a-z]{2,8}(\.[a-z]{2})?$/i;
export const isPirate = (url: string): boolean => PIRATE.test(hostOf(url)) && !/^(pdroms\.de)$/.test(hostOf(url));
