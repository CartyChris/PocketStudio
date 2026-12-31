/* Fetching from the web for the browser: a page as plain text, or a file from a short list of hosts. The address comes
   from outside, so nothing private may be reachable through it: only https on the usual port, only public addresses
   (checked on the address the connection really uses, also after every redirect), small answers, and few per visitor. */
import { lookup as dnsLookup } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { isIP, type LookupFunction } from 'node:net';
import type { IncomingMessage } from 'node:http';
import type { Readable } from 'node:stream';

export class WebError extends Error { status: number; constructor(m: string, status = 400) { super(m); this.status = status; } }

/** Loopback, private, link-local (cloud metadata), carrier, multicast, documentation and the like. */
export function isPrivate(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(ip);
  if (v4) {
    const [a, b, c] = v4.slice(1).map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113);
  }
  if (isIP(ip) !== 6) return true;
  return !/^2[0-9a-f]{3}:/i.test(ip) && !/^3[0-9a-f]{3}:/i.test(ip) || /^2001:0?db8:/i.test(ip) || /^2002:/i.test(ip) || /^2001:0{0,4}:/i.test(ip);   // only global unicast; not 6to4 or Teredo, which can wrap a private address
}
/** An address that may be fetched, or an error in plain words. */
export function safeUrl(raw: string): URL {
  let u: URL; try { u = new URL(raw); } catch { throw new WebError('That is not a web address.'); }
  if (u.protocol === 'http:') u.protocol = 'https:';
  if (u.protocol !== 'https:' || (u.port && u.port !== '443') || u.username || u.password) throw new WebError('Only ordinary https addresses can be opened.');
  const h = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(h) ? isPrivate(h) : !/\./.test(h) || /\.(local|localhost|internal|intranet|lan|home|corp|test|invalid|example|onion|arpa)\.?$/i.test(h)) throw new WebError('That address is not on the public internet.');
  u.hash = ''; return u;
}
/** Resolves a name and refuses it when any of its addresses is private. The connection then uses exactly this answer. */
export const publicLookup: LookupFunction = (host, opts, cb) => {
  dnsLookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err, '', 4);
    const all = list as { address: string; family: number }[];
    if (!all.length || all.some((a) => isPrivate(a.address))) return cb(Object.assign(new Error('That address is not on the public internet.'), { code: 'EPRIVATE' }), '', 4);
    if ((opts as { all?: boolean }).all) (cb as unknown as (e: null, l: typeof all) => void)(null, all); else cb(null, all[0].address, all[0].family);
  });
};
export interface Reply { status: number; url: string; type: string; length: number; body: Readable }
export type Ask = (u: URL, headers: Record<string, string>, signal: AbortSignal) => Promise<IncomingMessage>;
const askWeb: Ask = (u, headers, signal) => new Promise((res, rej) => { const r = httpsRequest(u, { headers, signal, lookup: publicLookup, timeout: 15000 }, res); r.on('timeout', () => r.destroy(new Error('no answer in time'))); r.on('error', rej); r.end(); });

/** GET with redirects followed by hand, so every hop is checked again. `may` is asked about every hop too. */
export async function get(raw: string, signal: AbortSignal, o: { accept?: string; may?(u: URL): boolean; ask?: Ask } = {}): Promise<Reply> {
  let u = safeUrl(raw);
  for (let hop = 0; hop < 6; hop++) {
    if (o.may && !o.may(u)) throw new WebError('Files from ' + u.hostname + ' are not fetched through this site. Open the link and download it there.', 403);
    let r: IncomingMessage;
    try { r = await (o.ask || askWeb)(u, { 'user-agent': 'PocketStudio/3 (+https://github.com/CartyChris/PocketStudio)', accept: o.accept || '*/*', 'accept-language': 'en,*;q=0.5', 'accept-encoding': 'gzip, br, deflate' }, signal); }
    catch (e) { const c = (e as { code?: string }).code; throw new WebError(c === 'EPRIVATE' ? (e as Error).message : c === 'ENOTFOUND' ? 'There is no site at ' + u.hostname + '.' : u.hostname + ' could not be reached.', c === 'EPRIVATE' ? 400 : 502); }
    const status = r.statusCode || 0, to = r.headers.location;
    if (status >= 300 && status < 400 && to) { r.resume(); u = safeUrl(new URL(to, u).href); continue; }
    const enc = String(r.headers['content-encoding'] || ''), un = enc === 'gzip' ? createGunzip() : enc === 'br' ? createBrotliDecompress() : enc === 'deflate' ? createInflate() : null;
    if (un) r.on('error', (e) => un.destroy(e));
    return { status, url: u.href, type: String(r.headers['content-type'] || '').toLowerCase(), length: un ? 0 : Number(r.headers['content-length']) || 0, body: un ? r.pipe(un) : r };
  }
  throw new WebError('That address keeps sending us elsewhere.', 502);
}
/** At most `max` bytes of a body; the rest is not waited for. */
export async function head(body: Readable, max: number): Promise<Buffer> {
  const parts: Buffer[] = []; let n = 0;
  try { for await (const c of body) { parts.push(c as Buffer); n += (c as Buffer).length; if (n >= max) break; } } catch (e) { if (!n) throw new WebError('The page broke off while loading.', 502); }
  body.destroy(); return Buffer.concat(parts).subarray(0, max);
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c', copy: '\u00a9', middot: '\u00b7', times: '\u00d7' };
const char = (n: number) => { try { return n > 31 ? String.fromCodePoint(n) : ' '; } catch { return ''; } };
export const decode = (s: string): string => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{2,8}));/gi, (m, d, x, n) => (d ? char(+d) : x ? char(parseInt(x, 16)) : NAMED[n.toLowerCase()] ?? m));
export interface PageText { title: string; text: string; links: { text: string; url: string }[] }
const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'form', 'nav', 'footer', 'aside', 'header', 'select', 'button']);
const LINE = new Set(['p', 'div', 'section', 'tr', 'table', 'ul', 'ol', 'pre', 'blockquote', 'dt', 'dd', 'figure', 'br', 'article', 'main']);
/** The readable part of a page: headings, paragraphs, lists and code, and its links. One pass over the text, no regular
    expression that could be made to run for minutes by a page built for that. */
export function pageText(html: string, base: string, max = 16000): PageText {
  const out: string[] = [], links: PageText['links'] = [], seen = new Set<string>(), low = html.toLowerCase();
  let title = '', skip = '', depth = 0, main = -1, mainEnd = -1, href = '', label = '', at = 0;
  const put = (s: string) => { if (!s) return; out.push(s); if (href && label.length < 200) label += s; };
  while (at < html.length) {
    const lt = html.indexOf('<', at); if (!skip) put(html.slice(at, lt < 0 ? html.length : lt)); if (lt < 0) break;
    if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); if (e < 0) break; at = e + 3; continue; }
    const m = /^<(\/?)([a-z][a-z0-9]{0,15})(?=[\s/>])/i.exec(html.slice(lt, lt + 20)); if (!m) { if (!skip) put('<'); at = lt + 1; continue; }
    const gt = html.indexOf('>', lt); if (gt < 0) break;
    const close = !!m[1], name = m[2].toLowerCase(), attrs = gt - lt < 4000 ? html.slice(lt + m[0].length, gt) : ''; at = gt + 1;
    if (skip) { if (name === skip) { depth += close ? -1 : 1; if (!depth) skip = ''; } continue; }
    if (name === 'title') { if (!close) { const e = low.indexOf('</title', at); if (e < 0) break; title ||= html.slice(at, e); at = e; } continue; }
    if (SKIP.has(name)) {
      if (close) continue;
      if (name === 'script' || name === 'style') { const e = low.indexOf('</' + name, at); if (e < 0) break; at = e; continue; }
      if (!attrs.endsWith('/')) { skip = name; depth = 1; } continue;
    }
    if (name === 'main' || name === 'article') { if (!close && main < 0) main = out.length; if (close) mainEnd = out.length; }
    if (name === 'a') {
      if (close && href && links.length < 60) { const t = decode(label).replace(/\s+/g, ' ').trim().slice(0, 100); try { const u = new URL(decode(href), base); u.hash = ''; if (/^https?:$/.test(u.protocol) && t && !seen.has(u.href)) { seen.add(u.href); links.push({ text: t, url: u.href }); } } catch { /* not a link we can use */ } }
      href = close ? '' : /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs)?.slice(1).find((x) => x !== undefined)?.trim() || ''; label = ''; continue;
    }
    if (/^h[1-6]$/.test(name)) out.push(close ? '\n' : '\n\n## '); else if (name === 'li') { if (!close) out.push('\n- '); } else if (LINE.has(name)) out.push('\n'); else if (close && (name === 'td' || name === 'th')) out.push(' | ');
  }
  let body = main >= 0 ? out.slice(main, mainEnd > main ? mainEnd : undefined).join('') : ''; if (body.trim().length < 400) body = out.join('');
  const text = decode(body.slice(0, max * 8)).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title: decode(title.slice(0, 1000)).replace(/\s+/g, ' ').trim().slice(0, 200), text: text.length > max ? text.slice(0, max) + '\n\u2026 (the page goes on)' : text, links };
}

/** Best effort per server instance: `limit` requests in ten minutes for each address and purpose. */
const turns = new Map<string, { n: number; at: number }>();
export function takeTurn(req: Request, what: string, limit: number, now = Date.now()): boolean {
  const key = what + ':' + (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim(), t = turns.get(key);
  if (turns.size > 5000) turns.clear();
  if (!t || now - t.at > 600_000) { turns.set(key, { n: 1, at: now }); return true; }
  return ++t.n <= limit;
}
