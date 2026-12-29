'use client';
/* The first screen: your projects first when there are any, the idea box, the tools and the templates.
   What it decides (order, search, kinds) is in lib/core/home.ts, its parts are in HomeCards.tsx. */
import './Home.css';
import { InstallCard } from './InstallCard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import { BackupNudge } from './BackupCard';
import { DetailsSheet, MakeSection, ProjectCard, TemplateSection, Welcome, type CardActs } from './HomeCards';
import { TrashRow } from './Safekeeping';
import { Sheet, Switch } from './ui';
import { set, useS } from '@/lib/studio/state';
import { safeToLeave, importRepos, importZipFile, loadAgent, newProjectFromIncoming, toast } from '@/lib/studio/actions';
import { FIRST, HOME_KEY, SORTS, TOOLS_FROM, arrange, cleanHome, kindName, kindsIn, togglePin, type HomePrefs, type Kind, type Sort } from '@/lib/core/home';
import { fromFileList, repoList } from '@/lib/import/archive';
import { rollIdea } from '@/lib/core/ideas';
import { ARTIFACT } from '@/lib/core/env';

/* Voice input for the idea box, where the browser has speech recognition (Chrome, Edge, Safari). */
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
const speechCtor = (): (new () => Rec) | null => typeof window === 'undefined' ? null : ((window as unknown as Record<string, unknown>).SpeechRecognition || (window as unknown as Record<string, unknown>).webkitSpeechRecognition || null) as (new () => Rec) | null;

export const GH_KEY = 'pforge.gh.token';
export const ghToken = () => { try { return localStorage.getItem(GH_KEY); } catch { return null; } };

const readHome = (): HomePrefs => { try { return cleanHome(JSON.parse(localStorage.getItem(HOME_KEY) || 'null')); } catch { return cleanHome(null); } };

export function ProjectsPane() {
  const projects = useS((s) => s.projects);
  const current = useS((s) => s.project?.id), lastId = useS((s) => s.prefs.lastProject);
  const some = projects.length > 0;
  const storeNote = useS((s) => s.storeNote);
  const connected = useS((s) => s.aiConnected), agent = useS((s) => s.prefs.aiAgent);
  const busy = useS((s) => s.ai.busy);
  const [q, setQ] = useState(''), [all, setAll] = useState(false), [detail, setDetail] = useState('');
  const [home, setHome] = useState(readHome);
  const keep = useCallback((p: Partial<HomePrefs> | ((h: HomePrefs) => Partial<HomePrefs>)) => setHome((h) => ({ ...h, ...(typeof p === 'function' ? p(h) : p) })), []);
  useEffect(() => { try { localStorage.setItem(HOME_KEY, JSON.stringify(home)); } catch { /* storage off */ } }, [home]);
  const acts = useMemo<CardActs>(() => ({ pin: (id) => keep((h) => ({ pins: togglePin(h.pins, id) })), details: (id) => { setDetail(id); set({ sheet: 'project-details' }); } }), [keep]);
  const [idea, setIdea] = useState('');
  const zipIn = useRef<HTMLInputElement>(null), mineIn = useRef<HTMLInputElement>(null), filesIn = useRef<HTMLInputElement>(null), dirIn = useRef<HTMLInputElement>(null);
  const ideaBox = useRef<HTMLTextAreaElement>(null);
  const [rolling, setRolling] = useState(false);
  const [listening, setListening] = useState(false);
  const [canTalk, setCanTalk] = useState(false);
  const rec = useRef<Rec | null>(null), asking = useRef(false);
  useEffect(() => { setCanTalk(!ARTIFACT && !!speechCtor()); }, []);           // Claude's viewer never allows the microphone
  // The idea box grows with its text (rolled ideas and dictation are often three lines), up to a cap.
  useEffect(() => { const t = ideaBox.current; if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 220) + 'px'; }, [idea, some]);
  useEffect(() => {
    const onIdea = (e: Event) => { const t = (e as CustomEvent<string>).detail; if (t) { setIdea(t); setTimeout(() => ideaBox.current?.focus(), 30); } };
    addEventListener('pf-idea', onIdea);
    return () => { removeEventListener('pf-idea', onIdea); rec.current?.stop(); };
  }, []);
  function surprise() {
    setIdea(rollIdea());
    setRolling(true); setTimeout(() => setRolling(false), 450);
  }
  function talk() {
    if (listening) { rec.current?.stop(); return; }
    const C = speechCtor(); if (!C) return;
    const r = new C(); rec.current = r;
    r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = false;
    const before = idea.trim();
    r.onresult = (e) => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; setIdea((before ? before + ' ' : '') + t.trim()); };
    r.onerror = (e) => { toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Voice input is blocked here. Allow the microphone, or type your idea.' : 'Voice input stopped (' + e.error + ').', 'bad'); };
    r.onend = () => setListening(false);
    try { r.start(); setListening(true); } catch { toast('Voice input is not available here.', 'bad'); }
  }
  const tools = projects.length >= TOOLS_FROM, kinds = useMemo(() => kindsIn(projects), [projects]);
  // A remembered filter must never hide projects without the controls that show it.
  const kind = tools && home.kind !== 'all' && kinds.includes(home.kind) ? home.kind : 'all', query = tools ? q.trim() : '', looking = !!query || kind !== 'all';
  const last = projects.find((p) => p.id === lastId) || projects[0];
  const list = useMemo(() => arrange(projects, { q: query, sort: tools ? home.sort : 'changed', kind, pins: home.pins }).filter((p) => looking || p !== last), [projects, query, tools, home.sort, kind, home.pins, looking, last]);
  const shown = all || looking ? list : list.slice(0, FIRST);

  async function forge() {
    const text = idea.trim();
    if (!text || busy || asking.current) return;
    if (!connected) { set({ view: 'ai' }); toast('Pick an AI first (free options included). Your idea is kept in the box.'); return; }
    asking.current = true; const ai = await loadAgent().catch(() => null); asking.current = false;      // a second tap while it loads starts nothing twice
    if (!ai) { toast('The AI part of the studio could not be loaded. Check the connection and try again.', 'bad'); return; }
    if (!(await safeToLeave())) return;
    set({ project: null, file: null, view: 'ai' });
    setIdea('');
    await ai.askAI(text);
  }
  async function fromFiles(list: FileList | null) {
    const fl = Array.from(list || []); if (!fl.length) return;      // copy first: clearing the input empties its live FileList
    const incoming = await fromFileList(fl);
    await newProjectFromIncoming(fl.length === 1 ? fl[0].name.replace(/\.[^.]+$/, '') : 'Uploaded files', incoming, 'Upload');
  }
  /** The welcome takes anything: a ZIP is unpacked, everything else is copied as it is. */
  async function openMine(fl: FileList | null) {
    if (fl?.length === 1 && /\.zip$/i.test(fl[0].name)) await importZipFile(fl[0]); else await fromFiles(fl);
  }

  const forgeBox = <>
    <form className="forge" onSubmit={(e) => { e.preventDefault(); forge(); }}>
      <label htmlFor="idea" className="forge-label">What do you want to make?</label>
      <div className="forge-box">
        <textarea id="idea" ref={ideaBox} rows={2} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="A pixel-art snake game with swipe controls and a high-score table"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) forge(); }} />
        <div className="forge-actions">
          <button type="button" className={'ibtn forge-dice' + (rolling ? ' rolling' : '')} onClick={surprise} aria-label="Surprise me with an idea" title="Surprise me"><Icon name="dice" size={20} /></button>
          {canTalk ? <button type="button" className={'ibtn forge-mic' + (listening ? ' on' : '')} onClick={talk} aria-label={listening ? 'Stop voice input' : 'Speak your idea'} aria-pressed={listening} title="Speak your idea"><Icon name="mic" size={20} /></button> : null}
          <button type="submit" className="btn primary forge-go" disabled={!idea.trim() || busy}><Icon name="spark" size={18} />Build it</button>
        </div>
      </div>
      <p className="muted small">{connected ? (agent ? 'The AI builds it, tries it, fixes what it finds, and shows you the result.' : 'AI writes the files, you review and run them.') : 'Pick a free AI in the AI tab: Gemini, Groq, OpenRouter, a model on your computer, and more.'}</p>
    </form>
    <InstallCard dismissible />
  </>;
  const bring = (
    <section aria-labelledby="home-bring">
      <h2 className="h2" id="home-bring">Bring in a project</h2>
      <div className="import-row">
        <button type="button" className="btn" onClick={() => set({ sheet: 'github' })}><Icon name="github" size={18} />GitHub repo</button>
        <button type="button" className="btn" onClick={() => zipIn.current?.click()}><Icon name="zip" size={18} />ZIP file</button>
        <button type="button" className="btn" onClick={() => filesIn.current?.click()}><Icon name="upload" size={18} />Files</button>
        <button type="button" className="btn" onClick={() => dirIn.current?.click()}><Icon name="folderOpen" size={18} />Folder</button>
        <input ref={zipIn} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importZipFile(f); e.target.value = ''; }} />
        <input ref={filesIn} type="file" multiple hidden onChange={(e) => { fromFiles(e.target.files); e.target.value = ''; }} />
        <input ref={dirIn} type="file" hidden {...({ webkitdirectory: '', directory: '' } as object)} onChange={(e) => { fromFiles(e.target.files); e.target.value = ''; }} />
      </div>
    </section>
  );
  const mine = (
    <section aria-labelledby="home-mine">
      <div className="list-head">
        <h2 className="h2" id="home-mine">Your projects{projects.length > 1 ? <span className="pcount">{projects.length}</span> : null}</h2>
        {tools ? (
          <div className="ptools">
            <input className="search" type="search" placeholder="Search" aria-label="Search projects" value={q} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setQ(e.target.value)} />
            {kinds.length > 1 ? <select className="search" aria-label="Kind of project" value={kind} onChange={(e) => keep({ kind: e.target.value as Kind | 'all' })}><option value="all">All kinds</option>{kinds.map((k) => <option key={k} value={k}>{kindName(k)}</option>)}</select> : null}
            <select className="search" aria-label="Order of projects" value={home.sort} onChange={(e) => keep({ sort: e.target.value as Sort })}>{SORTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          </div>
        ) : null}
      </div>
      <BackupNudge />
      {!some ? <p className="muted small">Nothing here yet. What you make is saved in this browser.</p> : null}
      {last && !looking ? <ProjectCard key={last.id} p={last} last current={last.id === current} pinned={home.pins.includes(last.id)} acts={acts} /> : null}
      <p className="sr-only" role="status">{looking ? list.length + ' of ' + projects.length + ' projects match' : ''}</p>
      {looking && !list.length ? <p className="pnone muted">No projects match. <button type="button" className="btn" onClick={() => { setQ(''); keep({ kind: 'all' }); }}>Show all</button></p> : null}
      {shown.length ? (
        <ul className={'plist' + (shown.length > 24 ? ' many' : '')} aria-label="Projects">
          {shown.map((p) => <li key={p.id}><ProjectCard p={p} current={p.id === current} pinned={home.pins.includes(p.id)} acts={acts} /></li>)}
        </ul>
      ) : null}
      {!looking && list.length > FIRST ? <button type="button" className="btn pmore" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all ' + projects.length + ' projects'}</button> : null}
      <TrashRow />
    </section>
  );

  return (
    <section className="pane pane-projects" aria-label="Projects">
      <div className="scroll">
        <div className={'projects-wrap home ' + (some ? 'has' : 'new')}>
          {storeNote ? <p className="note warn home-wide">{storeNote}</p> : null}
          {some ? <>
            <div className="home-a">{mine}</div>
            <div className="home-b">{forgeBox}<MakeSection />{bring}</div>
            <div className="home-wide"><TemplateSection /></div>
          </> : <>
            <div className="home-a">{forgeBox}</div>
            <div className="home-b">{home.welcomed ? null : <Welcome openFiles={() => mineIn.current?.click()} close={() => keep({ welcomed: true })} />}{bring}</div>
            <div className="home-wide"><TemplateSection /><MakeSection />{mine}</div>
          </>}
          <input ref={mineIn} type="file" multiple hidden aria-label="My files" onChange={(e) => { void openMine(e.target.files); e.target.value = ''; }} />
        </div>
      </div>
      <GitHubSheet />
      <DetailsSheet id={detail} />
    </section>
  );
}

function GitHubSheet() {
  const hasProject = useS((s) => !!s.project);
  const [text, setText] = useState('');
  const [token, setToken] = useState('');
  const [remember, setRemember] = useState(!!ghToken());
  const [into, setInto] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    const specs = repoList(text);
    if (!specs.length) return;
    const tok = token.trim() || ghToken();
    if (remember && token.trim()) { try { localStorage.setItem(GH_KEY, token.trim()); } catch { /* private mode */ } }
    if (!remember) { try { localStorage.removeItem(GH_KEY); } catch { /* ignore */ } }
    setBusy(true);
    const ok = await importRepos(specs, tok, setStatus, into && hasProject);
    setBusy(false); setStatus('');
    if (ok) { set({ sheet: null }); setText(''); }
  }
  return (
    <Sheet id="github" title="Import from GitHub">
      <form onSubmit={(e) => { e.preventDefault(); go(); }} className="stack">
        <label className="field">
          <span>Repositories</span>
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={'owner/repo\nhttps://github.com/owner/other/tree/main\nowner/third@v2'} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <small className="muted">One or more (up to 8). Several repos land in their own folders of one project.</small>
        </label>
        <label className="field">
          <span>Access token for private repos (optional)</span>
          <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={ghToken() ? 'Saved token in use' : 'github_pat_…'} autoComplete="off" />
        </label>
        <Switch checked={remember} onChange={setRemember} label="Remember the token in this browser" />
        {hasProject ? <Switch checked={into} onChange={setInto} label="Add to the open project" hint="Otherwise a new project is created" /> : null}
        {status ? <p className="muted small" role="status">{status}</p> : null}
        <button type="submit" className="btn primary" disabled={busy || !text.trim()}><Icon name="github" size={18} />{busy ? 'Importing…' : 'Import'}</button>
      </form>
    </Sheet>
  );
}
