'use client';
/* Discover: free games that open with one tap, a chat that looks things up, and websites worth knowing. */
import './Discover.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from './ui';
import { Icon } from './icons';
import { Scout, useScout } from './Scout';
import { ARTIFACT } from '@/lib/core/env';
import { set, useS } from '@/lib/studio/state';
import { SITE_GROUPS, findSites } from '@/lib/library/sites';
import { SYSTEM_NAMES, bundled, fileUrl, find, library, pageUrl, pictureUrl, size, sourceOf, systemLabel, type Ask, type Game, type Kind, type Library } from '@/lib/library/catalog';
import { addGame, already, playGame } from '@/lib/studio/discover';
import { toast } from '@/lib/studio/actions';

const SAVED = 'pf.discover.saved';
const readSaved = (): string[] => { try { const v = JSON.parse(localStorage.getItem(SAVED) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };

export function Discover() {
  const tab = useS((s) => s.discover), open = useS((s) => s.sheet === 'discover');
  const [lib, setLib] = useState<Library | null>(null), [error, setError] = useState(''), [pick, setPick] = useState<Game | null>(null);
  const chat = useScout(open && tab === 'ask');
  const load = () => { setError(''); library().then(setLib, (e: Error) => setError(e.message)); };
  useEffect(() => { if (open && !lib && !error) load(); }, [open, lib, error]);
  useEffect(() => { if (!open) setPick(null); }, [open]);
  // Back from a game leads to the same place in the list.
  const was = useRef(0), body = () => document.querySelector<HTMLElement>('.sheet[aria-label="Discover"] .sheet-body');
  const choose = (g: Game | null) => { const b = body(); if (g && b && !pick) was.current = b.scrollTop; setPick(g); const to = g ? 0 : was.current; requestAnimationFrame(() => { const el = body(); if (el) el.scrollTop = to; }); };
  const show = async (id: string) => { const l = lib || await library().catch(() => null), g = l?.games.find((x) => x.id === id); if (l && !lib) setLib(l); if (g) choose(g); else toast('That game is no longer in the list.', 'bad'); };
  return (
    <Sheet id="discover" title="Discover" wide>
      <div className="dc">
        <div className="dc-tabs" role="tablist" aria-label="Discover">
          {([['games', 'Games'], ['ask', 'Ask'], ['sites', 'Websites']] as const).map(([id, name]) => <button key={id} type="button" role="tab" id={'dc-t-' + id} aria-selected={tab === id} aria-controls="dc-p" className={tab === id ? 'on' : ''} onClick={() => { setPick(null); set({ discover: id }); }}>{name}</button>)}
        </div>
        <div role="tabpanel" id="dc-p" aria-labelledby={'dc-t-' + tab} className="dc-panel">
          {pick && lib ? <Details key={pick.id} l={lib} g={pick} back={() => choose(null)} /> : null}
          <div hidden={!!pick || tab !== 'games'}><Games l={lib} error={error} retry={load} choose={choose} /></div>
          <div hidden={!!pick || tab !== 'ask'} className="dc-ask"><Scout chat={chat} active={open && tab === 'ask'} showGame={(id) => void show(id)} /></div>
          {!pick && tab === 'sites' ? <Websites /> : null}
        </div>
      </div>
    </Sheet>
  );
}

/* ----- pictures ----- */
/** The game's own screenshot. Without one, or where other sites cannot be reached, its name on a drawn cartridge. */
export function Shot({ l, g }: { l: Library; g: Game }) {
  const [bad, setBad] = useState(false), [url, setUrl] = useState(ARTIFACT ? '' : pictureUrl(l, g)), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!ARTIFACT || !g.have) return; let gone = false;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); bundled(g).then((b) => { if (!gone) setUrl(b.pic); }).catch(() => {}); } }, { rootMargin: '200px' });
    if (box.current) io.observe(box.current); return () => { gone = true; io.disconnect(); };
  }, [g]);
  let h = 0; for (const c of g.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return <span className="dc-shot" ref={box} aria-hidden="true">{url && !bad ? <img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBad(true)} />
    : <svg viewBox="0 0 80 60"><rect width="80" height="60" fill={`hsl(${h % 360} 45% 22%)`} /><path fill={`hsl(${h % 360} 30% 60%)`} d="M23 11h30l4 4v34H46v-3H34v3H23z" /><path fill={`hsl(${h % 360} 25% 45%)`} d="M27 11h2v5h-2zM31 11h2v5h-2zM35 11h2v5h-2zM39 11h2v5h-2zM43 11h2v5h-2zM47 11h2v5h-2z" /><path fill={`hsl(${(h % 360 + 150) % 360} 55% 40%)`} d="M28 20h24v20H28z" /><path fill={`hsl(${(h % 360 + 200) % 360} 75% 74%)`} d="M37 24h6v3h3v6h-3v3h-6v-3h-3v-6h3z" /></svg>}</span>;
}

/* ----- games ----- */
const KINDS: [Kind | '', string][] = [['game', 'Games'], ['demo', 'Demos'], ['tool', 'Tools'], ['music', 'Music'], ['', 'Everything']];
const STEP = 36;
type Only = '' | 'picks' | 'saved' | 'two' | 'code' | 'have';
/** The search and filters stay while the studio is open: after playing a game the same list is there again. */
let last: { ask: Ask; only: Only } = { ask: { q: '', system: '', kind: 'game', sort: 'best' }, only: ARTIFACT ? 'have' : '' };
function Games({ l, error, retry, choose }: { l: Library | null; error: string; retry(): void; choose(g: Game): void }) {
  const [ask, setAsk] = useState<Ask>(last.ask), [only, setOnly] = useState<Only>(last.only), [n, setN] = useState(STEP), [saved, setSaved] = useState<string[]>([]), end = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = () => setSaved(readSaved()); f(); addEventListener('pf-saved-games', f); return () => removeEventListener('pf-saved-games', f); }, []);
  useEffect(() => { last = { ask, only }; }, [ask, only]);
  const [list, loose] = useMemo<[Game[], boolean]>(() => {
    if (!l) return [[], false];
    const a: Ask = { ...ask, two: only === 'two', code: only === 'code', have: only === 'have' }, cut = (g: Game[]) => (only === 'picks' ? g.filter((x) => x.star) : only === 'saved' ? g.filter((x) => saved.includes(x.id)) : g);
    const exact = cut(find(l, a)); if (exact.length || !ask.q) return [exact, false]; return [cut(find(l, a, true)), true];
  }, [l, ask, only, saved]);
  const patch = (p: Partial<Ask>) => { setAsk((a) => ({ ...a, ...p })); setN(STEP); };
  useEffect(() => { const el = end.current; if (!el) return; const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setN((v) => v + STEP); }, { rootMargin: '600px' }); io.observe(el); return () => io.disconnect(); }, [n, list]);
  if (error) return <div className="note bad" role="alert">{error} <button type="button" className="link" onClick={retry}>Try again</button></div>;
  if (!l) return <p className="muted" role="status">Loading the list…</p>;
  const lucky = () => { const pool = list.filter((g) => g.k === 'game'), g = (pool.length ? pool : list)[Math.floor(Math.random() * (pool.length || list.length))]; if (g) choose(g); };
  const flag = (id: typeof only, name: string) => <button key={id} type="button" className={'chip' + (only === id ? ' on' : '')} aria-pressed={only === id} onClick={() => { setOnly(only === id ? '' : id); setN(STEP); }}>{name}</button>;
  return (
    <div className="dc-games">
      <div className="dc-find"><Icon name="search" size={18} /><input type="search" value={ask.q} onChange={(e) => patch({ q: e.target.value })} placeholder="Puzzle, space shooter, a title" aria-label="Search free games" enterKeyHint="search" autoComplete="off" spellCheck={false} />
        <button type="button" className="btn small" onClick={lucky} disabled={!list.length} aria-label="Surprise me"><Icon name="dice" size={16} /><span className="dc-wide">Surprise me</span></button></div>
      <div className="dc-chips" role="group" aria-label="Console">
        <button type="button" className={'chip' + (!ask.system ? ' on' : '')} aria-pressed={!ask.system} onClick={() => patch({ system: '' })}>All consoles</button>
        {SYSTEM_NAMES.map(([id, name]) => <button key={id} type="button" className={'chip' + (ask.system === id ? ' on' : '')} aria-pressed={ask.system === id} onClick={() => patch({ system: ask.system === id ? '' : id })}>{name}</button>)}
      </div>
      <div className="dc-chips" role="group" aria-label="Show only">{flag('picks', 'Our picks')}{flag('have', 'Works offline')}{flag('two', 'Two players')}{flag('code', 'With source code')}{flag('saved', 'Saved' + (saved.length ? ' (' + saved.length + ')' : ''))}</div>
      <div className="dc-line">
        <span className="muted" role="status">{list.length.toLocaleString('en')} {list.length === 1 ? 'result' : 'results'}{loose ? ', for some of your words' : ''}</span>
        <label><span className="sr-only">Kind</span><select value={ask.kind} onChange={(e) => patch({ kind: e.target.value as Kind | '' })}>{KINDS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label><span className="sr-only">Order</span><select value={ask.sort} onChange={(e) => patch({ sort: e.target.value as Ask['sort'] })}><option value="best">Best first</option><option value="new">Newest</option><option value="name">A to Z</option><option value="small">Smallest</option></select></label>
      </div>
      {ARTIFACT && only !== 'have' ? <p className="note">Inside Claude, only games marked &ldquo;Works offline&rdquo; open with one tap. The others are a link to their file, which you then add with Import.</p> : null}
      {list.length ? <ul className="dc-grid" aria-label="Games">
        {list.slice(0, n).map((g) => <li key={g.id}><button type="button" className="dc-card" onClick={() => choose(g)}><Shot l={l} g={g} /><span className="dc-name">{g.t}</span><span className="dc-meta">{systemLabel(g)}{g.star ? <><Icon name="spark" size={13} /><span className="sr-only">, our pick</span></> : null}</span></button></li>)}
      </ul> : <div className="dc-none"><p>{only === 'saved' && !ask.q ? 'Nothing saved yet. Open a game and press Save.' : 'No game fits. Try other words or fewer filters.'}</p>{ask.q ? <button type="button" className="btn" onClick={() => set({ discover: 'ask' })}>Ask on the web instead</button> : null}</div>}
      {n < list.length ? <div ref={end} className="dc-end"><button type="button" className="btn" onClick={() => setN(n + STEP)}>Show more</button></div> : null}
      <p className="muted small">Homebrew: new games by hobby developers, shared by Homebrew Hub and RetroBrews. Every game here has been started in PocketStudio&rsquo;s own emulators.</p>
    </div>
  );
}

function Details({ l, g, back }: { l: Library; g: Game; back(): void }) {
  const project = useS((s) => s.project?.name), [part, setPart] = useState<number | null>(null), [bad, setBad] = useState<{ text: string; url: string } | null>(null), [saved, setSaved] = useState(() => readSaved().includes(g.id)), stop = useRef<AbortController | null>(null), box = useRef<HTMLDivElement>(null), had = !!already(g);
  useEffect(() => { box.current?.querySelector<HTMLElement>('.btn.primary')?.focus({ preventScroll: true }); return () => stop.current?.abort(); }, []);
  const go = async (what: 'play' | 'add') => {
    if (part !== null) return; const c = stop.current = new AbortController(); setPart(0); setBad(null);
    try { if (what === 'play') await playGame(g, setPart, c.signal); else { const rom = await addGame(g, setPart, c.signal); if (rom) { set({ sheet: null, view: 'code', file: rom }); toast('Added ' + rom + '.', 'ok'); } } }
    catch (e) { if ((e as Error).name !== 'AbortError') setBad({ text: (e as Error).message, url: (e as { url?: string }).url || '' }); }
    finally { setPart(null); }
  };
  const keep = () => { const s = readSaved().filter((x) => x !== g.id), next = saved ? s : [...s, g.id]; try { localStorage.setItem(SAVED, JSON.stringify(next)); } catch { toast('This browser does not keep the list.', 'bad'); return; } setSaved(!saved); dispatchEvent(new Event('pf-saved-games')); };
  const one = !ARTIFACT || !!g.have, rows: [string, string][] = [['Made by', (g.d || 'Not named') + (g.y ? ', ' + g.y : '')], ['Console', systemLabel(g)], ['Size', size(g.z)], ...(g.n && g.n > 1 ? [['Players', 'Up to ' + g.n] as [string, string]] : []), ['Licence', g.l || 'Not stated. Free to download and play; ask the maker before you share it or a changed version.']];
  return (
    <div className="dc-one" ref={box}>
      <button type="button" className="btn small dc-back" onClick={back}><Icon name="chevron" size={16} />Back</button>
      <div className="dc-head"><Shot l={l} g={g} /><div><h3>{g.t}</h3>{g.b ? <p>{g.b}</p> : <p className="muted">The makers wrote no description.</p>}
        <div className="dc-acts">
          {one ? <button type="button" className="btn primary big" disabled={part !== null} onClick={() => void go('play')}><Icon name="play" size={18} />{part !== null ? 'Getting it…' : had ? 'Play on' : 'Play'}</button>
            : <a className="btn primary big" href={fileUrl(l, g)} target="_blank" rel="noopener noreferrer"><Icon name="download" size={18} />Get the file</a>}
          {one && project && !had ? <button type="button" className="btn" disabled={part !== null} onClick={() => void go('add')}><Icon name="plus" size={16} />Add to {project.length > 18 ? 'this project' : project}</button> : null}
          <button type="button" className="btn" aria-pressed={saved} onClick={keep}><Icon name="pin" size={16} />{saved ? 'Saved' : 'Save'}</button>
        </div>
        {part !== null ? <div className="dc-bar"><progress value={part || undefined} max={1} aria-label={'Getting ' + g.t} /><button type="button" className="link" onClick={() => stop.current?.abort()}>Cancel</button></div> : null}
        {bad ? <p className="note bad" role="alert">{bad.text}{bad.url ? <> <a className="link" href={bad.url} target="_blank" rel="noopener noreferrer">Download it in the browser</a></> : null}</p> : null}
        {!one ? <p className="muted small">Download the file, then add it with Import on the first screen.</p> : null}
      </div></div>
      <dl className="pdetails">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="dc-links">
        <a className="btn small" href={pageUrl(l, g)} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />{sourceOf(l, g).name}</a>
        {g.w ? <a className="btn small" href={g.w} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />Makers&rsquo; page</a> : null}
        {g.g ? <a className="btn small" href={g.g} target="_blank" rel="noopener noreferrer"><Icon name="code" size={14} />Source code</a> : null}
      </div>
      <p className="muted small">It opens as a project of its own. Your saves stay in it, and you can change the game in ROM Lab or with the AI.</p>
    </div>
  );
}

/* ----- websites ----- */
function Websites() {
  const [q, setQ] = useState(''), all = useMemo(() => new Set(findSites(q).map((s) => s.url)), [q]);
  return (
    <div className="dc-sites">
      <div className="dc-find"><Icon name="search" size={18} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="GBA, mods, sprites" aria-label="Search websites" autoComplete="off" spellCheck={false} /></div>
      <p className="muted small">They open in a new tab. Download a game or patch there, then add it here with Import. ZIP files work as they are.</p>
      {SITE_GROUPS.map(([id, name, about]) => { const list = findSites(q, id).filter((s) => all.has(s.url)); return list.length ? (
        <section key={id} aria-labelledby={'dc-s-' + id}><h3 id={'dc-s-' + id}>{name}</h3><p className="muted small">{about}</p>
          <ul className="dc-links-grid">{list.map((s) => <li key={s.url}><a className="dc-site" href={s.url} target="_blank" rel="noopener noreferrer"><strong>{s.name}<Icon name="external" size={14} /></strong><span>{s.about}</span>{s.note ? <em>{s.note}</em> : null}</a></li>)}</ul>
        </section>) : null; })}
      {!all.size ? <p className="dc-none">No website fits. Try one word.</p> : null}
      <p className="muted small">Only places that share what they may share are listed. For a commercial game, use a copy you made of your own cartridge or disc.</p>
    </div>
  );
}
