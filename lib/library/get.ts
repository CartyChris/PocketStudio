/* Fetches a free game and makes sure it really is one: straight from the collection that shares it, through this site when
   the browser cannot reach it, again when the connection breaks, unpacked when it is a ZIP. */
import { ARTIFACT } from '../core/env';
import { zipper } from '../core/zip';
import { isCartFile, notAGame, openGame } from '../emu/container';
import { bundled, fileUrl, pageUrl, sourceOf, systemLabel, type Game, type Library } from './catalog';

export class GetError extends Error { /** Where the person can fetch it themselves. */ url: string; constructor(m: string, url: string) { super(m); this.url = url; } }
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => { const t = setTimeout(res, ms); signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Stopped', 'AbortError')); }, { once: true }); });

async function pull(url: string, onProgress?: (part: number) => void, signal?: AbortSignal, total = 0): Promise<Uint8Array> {
  if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
  // A connection that stays silent for 20 seconds is given up, so the next way gets its turn.
  const quiet = new AbortController(), stop = () => quiet.abort(); let timer = setTimeout(stop, 20000); signal?.addEventListener('abort', stop, { once: true });
  try {
    const r = await fetch(url, { signal: quiet.signal }); if (!r.ok) { let m = ''; try { m = String((await r.json()).error || ''); } catch { /* no reason given */ } throw Object.assign(new Error(m || 'the server answered ' + r.status), { status: r.status }); }
    const all = total || Number(r.headers.get('content-length')) || 0, reader = r.body?.getReader(); if (!reader) return new Uint8Array(await r.arrayBuffer());
    const parts: Uint8Array[] = []; let n = 0;
    for (;;) { const { value, done } = await reader.read(); if (done) break; parts.push(value); n += value.length; clearTimeout(timer); timer = setTimeout(stop, 20000); if (all) onProgress?.(Math.min(1, n / all)); }
    const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
  } catch (e) { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); throw quiet.signal.aborted ? new Error('no answer for 20 seconds') : e; }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}
/** The bytes at an address: directly, then through this site's relay (lib/research/hosts.ts says for which places), each twice. */
export async function download(url: string, o: { size?: number; onProgress?(part: number): void; signal?: AbortSignal; relay?: boolean } = {}): Promise<Uint8Array> {
  const relay = '/api/web?do=file&url=' + encodeURIComponent(url), ways = ARTIFACT || o.relay === false ? [url, url] : [url, relay, url, relay]; let why = '';
  for (let i = 0; i < ways.length; i++) {
    if (i) await wait(300 * i * i, o.signal);
    try { const b = await pull(ways[i], o.onProgress, o.signal, o.size); if (o.size && b.length !== o.size) throw new Error(`${b.length} of ${o.size} bytes arrived`); return b; }
    catch (e) { if ((e as Error).name === 'AbortError') throw e; why = (e as Error).message; if ((e as { status?: number }).status === 404 && ways[i] === url) break; }
  }
  throw new Error(why || 'no connection');
}

export interface Got { name: string; bytes: Uint8Array; about: string }
export async function getGame(l: Library, g: Game, onProgress?: (part: number) => void, signal?: AbortSignal): Promise<Got> {
  const url = fileUrl(l, g); let raw: Uint8Array | undefined;
  if (g.have) try { raw = Uint8Array.from(atob((await bundled(g)).rom), (c) => c.charCodeAt(0)); } catch { /* fetched from its collection then */ }
  try { raw ||= await download(url, { size: g.z, onProgress, signal }); }
  catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new GetError(ARTIFACT ? 'Inside Claude this page cannot download from other sites. Get the file yourself, then add it with Import.' : g.t + ' could not be downloaded: ' + (e as Error).message.replace(/\.$/, '') + '.', url); }
  const wrong = notAGame(raw); if (wrong) throw new GetError(g.t + ' cannot be played: the file is ' + wrong, url);
  const o = openGame(raw, g.p.split('/').pop()!, await zipper()); if (!o) throw new GetError('No game was found in the archive of ' + g.t + '.', url);
  const name = isCartFile(o.name) ? o.name : o.name.replace(/\.\w+$/, '') + ({ segaMD: '.gen', segaMS: '.sms', snes: '.sfc', nes: '.nes', gba: '.gba' }[g.s] || '.gb');
  return { name: name.replace(/[\\/:*?"<>|#%]+/g, '-'), bytes: o.bytes, about: aboutText(l, g) };
}
/** Kept with the project, so it is always clear whose game this is. */
export function aboutText(l: Library, g: Game): string {
  return [`# ${g.t}`, '', g.b || '', '', `- Made by: ${g.d || 'not named'}${g.y ? ', ' + g.y : ''}`, `- For: ${systemLabel(g)}`, `- Licence: ${g.l || 'not stated. Free to download and play; ask the maker before you share it or a changed version.'}`,
    `- From: ${sourceOf(l, g).name}, ${pageUrl(l, g)}`, ...(g.w ? [`- The makers' page: ${g.w}`] : []), ...(g.g ? [`- Source code: ${g.g}`] : []), '', 'You can change your copy in ROM Lab or with the AI. The original file stays as it is.', ''].join('\n').replace(/\n{3,}/g, '\n\n');
}
