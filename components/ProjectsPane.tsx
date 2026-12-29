'use client';
import { InstallCard } from './InstallCard';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { BackupNudge } from './BackupCard';
import { TrashRow } from './Safekeeping';
import { Menu, Sheet, Switch, ago, Empty } from './ui';
import { set, useS } from '@/lib/studio/state';
import { createFromTemplate, deleteProject, duplicateProject, exportZip, safeToLeave, importRepos, importZipFile, newProjectFromIncoming, openProject, renameProject, toast } from '@/lib/studio/actions';
import { TEMPLATES } from '@/lib/templates/bundle.generated';
import { fmtBytes } from '@/lib/core/paths';
import { fromFileList, repoList } from '@/lib/import/archive';
import { askAI } from '@/lib/studio/agent';
import { rollIdea } from '@/lib/core/ideas';
import { ARTIFACT } from '@/lib/core/env';

/* Voice input for the idea box, where the browser has speech recognition (Chrome, Edge, Safari). */
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
const speechCtor = (): (new () => Rec) | null => typeof window === 'undefined' ? null : ((window as unknown as Record<string, unknown>).SpeechRecognition || (window as unknown as Record<string, unknown>).webkitSpeechRecognition || null) as (new () => Rec) | null;

export const GH_KEY = 'pforge.gh.token';
export const ghToken = () => { try { return localStorage.getItem(GH_KEY); } catch { return null; } };

export function ProjectsPane() {
  const projects = useS((s) => s.projects);
  const current = useS((s) => s.project?.id);
  const storeNote = useS((s) => s.storeNote);
  const connected = useS((s) => s.aiConnected), agent = useS((s) => s.prefs.aiAgent);
  const busy = useS((s) => s.ai.busy);
  const [q, setQ] = useState('');
  const [idea, setIdea] = useState('');
  const zipIn = useRef<HTMLInputElement>(null), filesIn = useRef<HTMLInputElement>(null), dirIn = useRef<HTMLInputElement>(null);
  const ideaBox = useRef<HTMLTextAreaElement>(null);
  const [rolling, setRolling] = useState(false);
  const [listening, setListening] = useState(false);
  const [canTalk, setCanTalk] = useState(false);
  const rec = useRef<Rec | null>(null);
  useEffect(() => { setCanTalk(!ARTIFACT && !!speechCtor()); }, []);           // Claude's viewer never allows the microphone
  // The idea box grows with its text (rolled ideas and dictation are often three lines), up to a cap.
  useEffect(() => { const t = ideaBox.current; if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 220) + 'px'; }, [idea]);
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
  const list = q ? projects.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : projects;

  async function forge() {
    const text = idea.trim();
    if (!text) return;
    if (!connected) { set({ view: 'ai' }); toast('Pick an AI first (free options included). Your idea is kept in the box.'); return; }
    if (!(await safeToLeave())) return;
    set({ project: null, file: null, view: 'ai' });
    setIdea('');
    await askAI(text);
  }
  async function fromFiles(fl: FileList | null) {
    if (!fl?.length) return;
    const incoming = await fromFileList(fl);
    await newProjectFromIncoming(fl.length === 1 ? fl[0].name.replace(/\.[^.]+$/, '') : 'Uploaded files', incoming, 'Upload');
  }

  return (
    <section className="pane pane-projects" aria-label="Projects">
      <div className="scroll">
        <div className="projects-wrap">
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

          <h2 className="h2">Start from a template</h2>
          <ul className="tpl-strip" aria-label="Templates">
            {TEMPLATES.map((t) => (
              <li key={t.id}><button type="button" className="tpl" onClick={() => createFromTemplate(t.id)}>
                <span className="tpl-art" style={{ background: t.art }} aria-hidden="true" />
                <span className="tpl-name">{t.name}</span>
                <span className="tpl-blurb">{t.blurb}</span>
              </button></li>
            ))}
          </ul>

          <h2 className="h2">Console games</h2>
          <div className="make-row">
            <button type="button" className="make-card st-open" onClick={() => set({ sheet: 'starters' })}>
              <span className="make-ico make-engine" aria-hidden="true"><Icon name="rom" size={22} /></span>
              <span className="make-text"><span className="make-name">New console game</span><span className="make-blurb">60 complete games to start from: SNES, Genesis, NES, PlayStation, N64, Game Boy and more</span></span>
            </button>
            <button type="button" className="make-card port-open" onClick={() => set({ sheet: 'port' })}>
              <span className="make-ico make-pixel" aria-hidden="true"><Icon name="download" size={22} /></span>
              <span className="make-text"><span className="make-name">Game to HTML file</span><span className="make-blurb">Turn a ROM into one web page that plays anywhere, offline</span></span>
            </button>
          </div>

          <h2 className="h2">Make game assets</h2>
          <div className="make-row">
            <button type="button" className="make-card" onClick={() => set({ sheet: 'soundlab' })}>
              <span className="make-ico make-sound" aria-hidden="true"><Icon name="music" size={22} /></span>
              <span className="make-text"><span className="make-name">Sound Lab</span><span className="make-blurb">Retro sound effects as .wav: coins, lasers, jumps</span></span>
            </button>
            <button type="button" className="make-card" onClick={() => set({ sheet: 'tune' })}>
              <span className="make-ico make-sound" aria-hidden="true"><Icon name="music" size={22} /></span>
              <span className="make-text"><span className="make-name">Tune Lab</span><span className="make-blurb">Chiptune music for web and console games</span></span>
            </button>
            <button type="button" className="make-card" onClick={() => set({ sheet: 'engine' })}>
              <span className="make-ico make-engine" aria-hidden="true"><Icon name="rom" size={22} /></span>
              <span className="make-text"><span className="make-name">Game engines</span><span className="make-blurb">Play Unity and Godot builds, edit data packs, run .wasm</span></span>
            </button>
            <button type="button" className="make-card" onClick={() => set({ sheet: 'pixel' })}>
              <span className="make-ico make-pixel" aria-hidden="true"><Icon name="grid" size={22} /></span>
              <span className="make-text"><span className="make-name">Pixel Studio</span><span className="make-blurb">Draw and animate sprites, save as PNG</span></span>
            </button>
            <button type="button" className="make-card" onClick={() => set({ sheet: 'level', level: '' })}>
              <span className="make-ico make-engine" aria-hidden="true"><Icon name="image" size={22} /></span>
              <span className="make-text"><span className="make-name">Level Studio</span><span className="make-blurb">Paint a game level, play it on the spot, turn it into a game</span></span>
            </button>
          </div>

          <div className="import-row">
            <button type="button" className="btn" onClick={() => set({ sheet: 'github' })}><Icon name="github" size={18} />GitHub repo</button>
            <button type="button" className="btn" onClick={() => zipIn.current?.click()}><Icon name="zip" size={18} />ZIP file</button>
            <button type="button" className="btn" onClick={() => filesIn.current?.click()}><Icon name="upload" size={18} />Files</button>
            <button type="button" className="btn" onClick={() => dirIn.current?.click()}><Icon name="folderOpen" size={18} />Folder</button>
            <input ref={zipIn} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importZipFile(f); e.target.value = ''; }} />
            <input ref={filesIn} type="file" multiple hidden onChange={(e) => { fromFiles(e.target.files); e.target.value = ''; }} />
            <input ref={dirIn} type="file" hidden {...({ webkitdirectory: '', directory: '' } as object)} onChange={(e) => { fromFiles(e.target.files); e.target.value = ''; }} />
          </div>

          <div className="list-head">
            <h2 className="h2">Your projects</h2>
            {projects.length > 5 ? <input className="search" type="search" placeholder="Filter" aria-label="Filter projects" value={q} onChange={(e) => setQ(e.target.value)} /> : null}
          </div>
          {storeNote ? <p className="note warn">{storeNote}</p> : null}
          <BackupNudge />
          {!projects.length ? (
            <Empty icon="projects" title="No projects yet">
              <p className="muted">Describe an app above, pick a template, or import a repo. Everything is saved in this browser.</p>
            </Empty>
          ) : (
            <ul className="plist">
              {list.map((p) => (
                <li key={p.id} className={p.id === current ? 'on' : ''}>
                  <button type="button" className="prow" onClick={() => openProject(p.id, 'code')}>
                    <span className="pname">{p.name}</span>
                    <span className="pmeta">{p.entry} — {p.files} file{p.files === 1 ? '' : 's'}, {fmtBytes(p.bytes)}, {ago(p.updatedAt)}</span>
                  </button>
                  <Menu label={'Actions for ' + p.name} items={[
                    { label: 'Open preview', icon: 'play', run: () => openProject(p.id, 'preview') },
                    { label: 'Rename', icon: 'pencil', run: () => renameProject(p.id) },
                    { label: 'Duplicate', icon: 'copy', run: () => duplicateProject(p.id) },
                    { label: 'Share', icon: 'share', run: async () => { if (await openProject(p.id, 'projects')) set({ sheet: 'share' }); } },
                    { label: 'Download ZIP', icon: 'download', run: async () => { if (await openProject(p.id, 'projects')) exportZip(); } },
                    { label: 'Delete', icon: 'trash', danger: true, run: () => deleteProject(p.id) }
                  ]} />
                </li>
              ))}
            </ul>
          )}
          <TrashRow />
        </div>
      </div>
      <GitHubSheet />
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
