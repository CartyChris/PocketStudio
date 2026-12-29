'use client';
/* Share: the open project as a link, a QR code, a file, or a commit on GitHub. And the other end: what a person sees
   when they open such a link. A link carries the project itself; no server of ours is involved. */
import './ShareSheet.css';
import { useEffect, useState } from 'react';
import { GH_KEY, ghToken } from './ProjectsPane';
import { exportPage } from './PreviewPane';
import { Icon } from './icons';
import { Sheet, Switch } from './ui';
import { ARTIFACT, vendorBase } from '@/lib/core/env';
import { fmtBytes } from '@/lib/core/paths';
import { Store, explain } from '@/lib/core/store';
import { download } from '@/lib/import/archive';
import { GitError, GitHub, goodRepo, newBranch, readSaved, repoFrom, type Repo, type Saved, type Step, type Why } from '@/lib/github/push';
import { deflate, inflate } from '@/lib/share/deflate';
import { MAX_FILES, MAX_RAW, isShareHash, packLink, reach, unpackLink, type Shared } from '@/lib/share/link';
import { pickFiles, type Left, type Picked } from '@/lib/share/pick';
import { linkQr, qrSvg } from '@/lib/share/qr';
import { exportZip, flushSave, openFile, openShared, toast } from '@/lib/studio/actions';
import { get, set, useS } from '@/lib/studio/state';

const read = async (id: string): Promise<Uint8Array | null> => { const b = await Store.getBlob(id); return b ? new Uint8Array(await b.arrayBuffer()) : null; };
const count = (n: number) => n + (n === 1 ? ' file' : ' files');

export function ShareSheet() {
  const id = useS((s) => s.project?.id), name = useS((s) => s.project?.name) || '';
  return (
    <Sheet id="share" title="Share project">
      {id ? <Share key={id} name={name} /> : <div className="sh"><p>Open a project first, then share it from here.</p></div>}
    </Sheet>
  );
}

function Share({ name }: { name: string }) {
  // The files themselves, not every change: a running game that stores its score all the time would never let the link be made.
  const files = useS((s) => s.project?.files);
  const [allow, setAllow] = useState<ReadonlySet<string>>(new Set());
  const [made, setMade] = useState<{ picked: Picked; url: string } | null>(null);
  const [error, setError] = useState(''), [shown, setShown] = useState(false);
  useEffect(() => {
    if (ARTIFACT) return;
    let old = false;
    const t = setTimeout(async () => {
      const p = get().project; if (!p) return;
      try {
        const picked = await pickFiles(p.files, read, 'link', allow); if (old) return;
        const fits = picked.take.length > 0 && picked.take.length <= MAX_FILES && picked.bytes <= MAX_RAW;
        const hash = fits ? packLink(p.name, picked.take, deflate) : '';
        setMade({ picked, url: hash ? location.origin + '/#' + hash : '' }); setError('');
      } catch (e) { if (!old) setError(explain(e)); }
    }, 150);
    return () => { old = true; clearTimeout(t); };
  }, [files, allow]);

  const url = made?.url || '', far = url ? reach(url.length) : 'too long', ready = !!url && far !== 'too long';
  const qr = ready ? linkQr(url) : null;
  async function copy() {
    if (!ready) return;
    try { await navigator.clipboard.writeText(url); toast('Link copied.', 'ok'); } catch { setShown(true); }
  }
  async function send() {
    if (!ready) return;
    try { await navigator.share({ title: name, url }); } catch (e) { if ((e as Error).name !== 'AbortError') await copy(); }
  }
  return (
    <div className="sh">
      {ARTIFACT ? <p className="muted small">Links, QR codes and saving to GitHub need the PocketStudio website. Here you can save the project as a file and send that.</p> : <>
        <section aria-label="Link">
          <h3>Link</h3>
          <p className="muted small">The project travels inside the link. Anyone who has the link can open a copy. Your chat, saved games and checkpoints stay here.</p>
          {error ? <p className="note bad" role="alert">{error}</p> : null}
          {ready || (!made && !error) ? <>
            <div className="row">
              {typeof navigator.share === 'function' ? <button type="button" className="btn primary" aria-disabled={!ready} onClick={() => void send()}><Icon name="share" size={18} />Send link</button> : null}
              <button type="button" className={'btn' + (typeof navigator.share === 'function' ? '' : ' primary')} aria-disabled={!ready} onClick={() => void copy()}><Icon name="copy" size={18} />Copy link</button>
            </div>
            <p className="muted small sh-size" role="status">{!ready ? 'Making the link…' : <>{count(made!.picked.take.length)}. The link is {fmtBytes(url.length)} long and {far === 'everywhere' ? 'works everywhere.' : 'works in most apps. Some chat apps cut long links, so a ZIP is safer there.'}</>}</p>
            {shown ? <label className="field"><span>Copy this link</span><input readOnly value={url} onFocus={(e) => e.target.select()} /></label> : null}
          </> : made ? <p className="note sh-long">{made.picked.take.length ? 'This project is too big for a link' + (url ? ' (' + fmtBytes(url.length) + ', and 200 KB is the most apps carry)' : '') + '. Send the ZIP file below: it holds everything and opens in PocketStudio.' : 'There is nothing here that a link can carry. Send the ZIP file below instead.'}</p> : null}
          {made ? <LeftOut left={made.picked.left} allow={allow} onAllow={setAllow} /> : null}
        </section>
        {ready ? <section aria-label="QR code">
          <h3>Continue on your phone</h3>
          {qr ? <>
            <p className="muted small">Point the phone&apos;s camera at the code, then open the link.</p>
            <img className="sh-qr" alt="QR code of the link" src={'data:image/svg+xml,' + encodeURIComponent(qrSvg(qr))} />
          </> : <p className="muted small">The link is too long for a QR code. Send it to yourself, send the ZIP file, or save to GitHub and import it on the phone.</p>}
        </section> : null}
      </>}
      <Files />
      {ARTIFACT ? null : <Save name={name} allow={allow} onAllow={setAllow} />}
    </div>
  );
}

/** The files that stay on this device, with the reason. Only files flagged for a key inside can be added after all. */
function LeftOut({ left, allow, onAllow }: { left: Left[]; allow: ReadonlySet<string>; onAllow(v: ReadonlySet<string>): void }) {
  if (!left.length && !allow.size) return null;
  const keys = left.some((f) => f.may);
  const flip = (path: string, on: boolean) => { const v = new Set(allow); if (on) v.add(path); else v.delete(path); onAllow(v); };
  return (
    <details className="sh-left" open={keys || allow.size > 0 || undefined}>
      <summary>{left.length ? count(left.length) + (left.length === 1 ? ' stays here' : ' stay here') : 'Files you added'}</summary>
      {keys ? <p className="note warn">A key in a shared file can be used by anyone who gets it, on your account. Take the key out of the file before you share it.</p> : null}
      <ul className="sh-list">
        {left.map((f) => <li key={f.path}>
          <span className="grow"><span className="mono">{f.path}</span> {f.why}.</span>
          {f.may ? <><button type="button" className="btn small" onClick={() => openFile(f.path, 'code')}>Look</button><button type="button" className="btn small" onClick={() => flip(f.path, true)}>Include anyway</button></> : null}
        </li>)}
        {[...allow].map((p) => <li key={'+' + p}><span className="grow"><span className="mono">{p}</span> is included because you chose it.</span><button type="button" className="btn small" onClick={() => flip(p, false)}>Leave out</button></li>)}
      </ul>
      <p className="muted small">PocketStudio finds common kinds of keys, not every password. Check your files yourself too.</p>
    </details>
  );
}

function Files() {
  const rom = useS((s) => s.project?.files['rom.json'] !== undefined);
  const [busy, setBusy] = useState('');
  const go = async (what: string, f: () => Promise<unknown>) => { setBusy(what); try { await f(); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(''); } };
  async function saveRom() {
    const p = get().project; if (!p) return;
    const { buildProject } = await import('@/lib/forge/project');
    const r = await buildProject(p.files, vendorBase(), (id) => Store.getBlob(id));
    await download(new Blob([r.rom as BlobPart], { type: 'application/octet-stream' }), r.name);
  }
  return (
    <section aria-label="Files">
      <h3>Files</h3>
      <div className="row">
        <button type="button" className="btn" disabled={!!busy} onClick={() => void go('zip', exportZip)}><Icon name="zip" size={18} />{busy === 'zip' ? 'Packing…' : 'ZIP file'}</button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void go('html', exportPage)}><Icon name="code" size={18} />{busy === 'html' ? 'Packing…' : rom ? 'Game as one HTML file' : 'One HTML page'}</button>
        {rom ? <button type="button" className="btn" disabled={!!busy} onClick={() => void go('rom', saveRom)}><Icon name="rom" size={18} />{busy === 'rom' ? 'Building…' : 'ROM file'}</button> : null}
      </div>
      <p className="muted small">The ZIP holds every file of the project, also files with keys in them. The HTML file opens in any browser.</p>
    </section>
  );
}

/* ----- GitHub ----- */
const SAVES = 'pforge.gh.saves';
const records = (): Record<string, unknown> => { try { const v = JSON.parse(localStorage.getItem(SAVES) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const lastSave = (id: string): Saved | null => { const r = records(); return Object.hasOwn(r, id) ? readSaved(r[id]) : null; };
/** Kept outside the project, so a copy or a backup of the project never points at someone's repository. */
function remember(id: string, s: Saved): boolean {
  const all = Object.entries(records()).filter(([k]) => k !== id).slice(-60);
  try { localStorage.setItem(SAVES, JSON.stringify(Object.fromEntries([...all, [id, s]]))); return true; } catch { return false; }
}
let session = '';                                        // a token typed here and not remembered: gone when the page closes
let pushing = false;                                     // one save at a time, also when the sheet is closed and opened again
const STEPS: [Step, string][] = [['repo', 'Check the repository'], ['files', 'Send the files'], ['commit', 'Make the commit'], ['branch', 'Update the branch']];

function Save({ name, allow, onAllow }: { name: string; allow: ReadonlySet<string>; onAllow(v: ReadonlySet<string>): void }) {
  const [last, setLast] = useState<Saved | null>(() => lastSave(get().project?.id || ''));
  const [stored, setStored] = useState(() => ghToken() || session);
  const [open, setOpen] = useState(!!last && !!stored), [edit, setEdit] = useState(!last || !stored);
  const [token, setToken] = useState(''), [keep, setKeep] = useState(() => !!ghToken());
  const [fresh, setFresh] = useState(false), [repo, setRepo] = useState(last?.repo || '');
  const [branch, setBranch] = useState(last?.branch || 'main'), [folder, setFolder] = useState(last?.folder || ''), [message, setMessage] = useState('');
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [busy, setBusy] = useState(false), [step, setStep] = useState<{ at: Step; detail: string } | null>(null);
  const [bad, setBad] = useState<{ why: Why; text: string } | null>(null), [left, setLeft] = useState<Left[]>([]);
  const [okay, setOkay] = useState('');                  // the public repository the person said yes to
  const [done, setDone] = useState<{ url: string; saved: Saved; files: number } | null>(null);

  const target = repoFrom(repo), isPublic = repos?.find((r) => r.name === target)?.open || (last?.repo === target && last.open);      // both show a warning line

  /** The token to use. It is checked, and stored only when the person asked for that. */
  function withToken(): GitHub {
    const t = token.trim() || stored, hub = new GitHub(t, (u, i) => fetch(u, i));
    session = t;
    try { if (keep) localStorage.setItem(GH_KEY, t); else localStorage.removeItem(GH_KEY); } catch { /* private mode: it lasts until the page closes */ }
    setStored(t); setToken('');
    return hub;
  }
  const fail = (e: unknown) => setBad(e instanceof GitError ? { why: e.why, text: e.message } : { why: 'server', text: 'That did not work: ' + explain(e) });
  async function show() {
    setBusy(true); setBad(null);
    try { const l = await withToken().repos(); setRepos(l); if (!l.length) setBad({ why: 'access', text: 'This token cannot write to any repository yet.' }); } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function push(more: { branch?: string; fresh?: boolean; publicOk?: boolean } = {}) {
    const p = get().project; if (!p || pushing) return;
    pushing = true; setBusy(true); setBad(null); setDone(null); setLeft([]); setStep(null);
    try {
      const hub = withToken(); await flushSave();
      const picked = await pickFiles(p.files, read, 'github', allow); setLeft(picked.left);
      let to = repoFrom(repo);
      if (fresh) {
        const r = await hub.create(to.split('/').pop() || ''); to = r.name;
        setRepo(to); setFresh(false);                    // it exists from here on, also when a later step fails
      }
      if (more.publicOk) setOkay(to);
      const b = more.branch || branch.trim(), old = lastSave(p.id);
      const out = await hub.push({
        repo: to, branch: b, folder: folder.trim(), message: message.trim() || (old ? 'Update ' : 'Add ') + p.name, files: picked.take, keep: picked.left.map((f) => f.path).filter((f) => p.files[f] !== undefined),
        last: old, fresh: more.fresh, publicOk: more.publicOk || okay === to || (!fresh && isPublic)
      }, (at, detail) => setStep({ at, detail }));
      if (!remember(p.id, out.saved)) toast('Saved on GitHub, but this browser could not remember where.', 'bad');
      setLast(out.saved); setBranch(b); setMessage(''); setEdit(false); setStep(null);
      setDone({ url: out.url, saved: out.saved, files: out.changed }); toast('Saved to GitHub.', 'ok');
    } catch (e) { fail(e); } finally { pushing = false; setBusy(false); }
  }
  function forget() {
    session = ''; try { localStorage.removeItem(GH_KEY); } catch { /* storage off */ }
    setStored(''); setToken(''); setKeep(false); setRepos(null); setEdit(true);
  }

  if (!open) return (
    <section aria-label="GitHub"><h3>GitHub</h3>
      <p className="muted small">Keep the project in a repository of yours, with every version.</p>
      <div className="row"><button type="button" className="btn" onClick={() => setOpen(true)}><Icon name="github" size={18} />Save to GitHub</button></div>
    </section>
  );
  const hasToken = !!(token.trim() || stored), named = fresh ? !!target : goodRepo(target), at = step ? STEPS.findIndex(([s]) => s === step.at) : -1;
  return (
    <section aria-label="GitHub">
      <h3>GitHub</h3>
      <form className="sh" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void push(); }}>
        {edit ? <>
          <p className="muted small">You need an access token from GitHub: a fine-grained one, for only the repository you save to, with &quot;Contents: Read and write&quot;. <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Make a token</a>. It goes from this browser to GitHub and nowhere else.</p>
          <label className="field"><span>Access token</span>
            <input type="password" name="gh-token" value={token} onChange={(e) => setToken(e.target.value)} placeholder={stored ? 'Saved token in use' : 'github_pat_…'} autoComplete="off" autoCapitalize="off" spellCheck={false} /></label>
          <Switch checked={keep} onChange={setKeep} label="Remember the token on this device" hint="Otherwise it is forgotten when you close the page" />
          {stored ? <div className="row"><button type="button" className="btn small" onClick={forget} disabled={busy}>Forget the token</button></div> : null}
          <Switch checked={fresh} onChange={(v) => { setFresh(v); setRepo(v ? get().project?.name.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').toLowerCase().slice(0, 60) || 'my-project' : last?.repo || ''); }} label="Make a new private repository" />
          <label className="field"><span>{fresh ? 'Name of the new repository' : 'Repository'}</span>
            <input name="gh-repo" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder={fresh ? 'my-game' : 'owner/name'} autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
          {!fresh ? repos?.length ? (
            <label className="field"><span>Your repositories</span>
              <select value={repos.some((r) => r.name === target) ? target : ''} onChange={(e) => { const r = repos.find((x) => x.name === e.target.value); if (r) { setRepo(r.name); setBranch(r.main); } }}>
                <option value="">Pick one</option>{repos.map((r) => <option key={r.name} value={r.name}>{r.name}{r.open ? ' (public)' : ''}</option>)}
              </select></label>
          ) : <div className="row"><button type="button" className="btn small" onClick={() => void show()} disabled={busy || !hasToken}>Show my repositories</button></div> : null}
          <div className="sh-two">
            <label className="field"><span>Branch</span><input name="gh-branch" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
            <label className="field"><span>Folder (optional)</span><input name="gh-folder" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="the top of the repository" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
          </div>
          <label className="field"><span>What changed (optional)</span><input name="gh-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={200} placeholder={(last ? 'Update ' : 'Add ') + name} /></label>
        </> : <p className="muted small">Saves to <strong>{last!.repo}</strong>, branch {last!.branch}{last!.folder ? ', folder ' + last!.folder : ''}.</p>}
        {isPublic && !fresh ? <p className="note warn">{target} is public: everyone can see what you save there.</p> : null}
        <div className="row">
          <button type="submit" className="btn primary" disabled={busy || !hasToken || !named || !branch.trim()}><Icon name="github" size={18} />{busy ? 'Working…' : 'Save to GitHub'}</button>
          {!edit ? <button type="button" className="btn" onClick={() => setEdit(true)} disabled={busy}>Change</button> : null}
        </div>
      </form>
      {step ? <div role="status"><ol className="sh-steps">{STEPS.map(([s, label], i) => (
        <li key={s} className={i === at ? (bad ? 'on bad' : 'on') : i < at ? 'on' : ''}>{i < at ? <Icon name="check" size={16} /> : <i aria-hidden="true" />}<span>{label}{i === at ? (bad ? ': stopped' : ': ' + step.detail) : ''}</span></li>
      ))}</ol></div> : null}
      {bad ? <div className={'note ' + (bad.why === 'public' || bad.why === 'same' ? 'warn' : 'bad')} role="alert">
        <p>{bad.text}</p>
        {bad.why === 'public' ? <div className="row"><button type="button" className="btn small" disabled={busy} onClick={() => void push({ publicOk: true })}>Save to public {target}</button></div> : null}
        {bad.why === 'moved' || bad.why === 'exists' ? <div className="row"><button type="button" className="btn small" disabled={busy} onClick={() => void push({ branch: newBranch(new Date()), fresh: true })}>Save to a new branch</button></div> : null}
      </div> : null}
      {done ? <div className="note ok" role="status"><p>Saved {count(done.files)} to {done.saved.repo}, branch {done.saved.branch}. <a href={done.url} target="_blank" rel="noopener noreferrer">See the commit</a></p></div> : null}
      {done || bad ? <LeftOut left={left} allow={allow} onAllow={onAllow} /> : null}
    </section>
  );
}

/* ----- opening a link ----- */
let waiting = '';                                        // read from the address, not shown yet
/** Takes a shared project out of the address right away, so it is not in the history, a bookmark or a screenshot. */
function takeHash(): boolean {
  if (ARTIFACT || !isShareHash(location.hash)) return false;
  waiting = location.hash;
  history.replaceState(history.state, '', location.pathname + location.search);
  return true;
}

/** Shows what a link holds. Nothing is stored before "Open a copy", and nothing runs before the Run button. */
export function Incoming() {
  const free = useS((s) => s.boot === 'ready' && !s.sheet && !s.dialog);
  const [n, setN] = useState(0), [shared, setShared] = useState<Shared | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    const look = () => { if (takeHash()) setN((x) => x + 1); };
    look(); addEventListener('hashchange', look);
    return () => removeEventListener('hashchange', look);
  }, []);
  // Waits until nothing else is open, so an unfinished drawing or question is not swept away.
  useEffect(() => {
    if (!free || !waiting) return;
    const hash = waiting; waiting = '';
    try { setShared(unpackLink(hash, inflate)); setError(''); } catch (e) { setShared(null); setError((e as Error).message); }
    set({ sheet: 'incoming' });
  }, [free, n]);
  const close = () => { set({ sheet: null }); setShared(null); };
  async function accept() {
    if (!shared || busy) return;
    setBusy(true); set({ sheet: null });
    try { if (await openShared(shared.name, shared.files)) setShared(null); else if (!get().sheet) set({ sheet: 'incoming' }); } finally { setBusy(false); }
  }
  return (
    <Sheet id="incoming" title={shared ? 'Shared project' : 'Link not opened'} onClose={() => setShared(null)}>
      <div className="sh">
        {shared ? <>
          <p>Someone shared <strong>{shared.name}</strong>: {count(shared.files.length)}, {fmtBytes(shared.bytes)}.</p>
          <p className="muted small">It opens as a new project next to yours. Nothing in it runs until you press Run. Open it only if you know who sent it.</p>
          <div className="row">
            <button type="button" className="btn" onClick={close}>Not now</button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => void accept()}>Open a copy</button>
          </div>
          <ul className="sh-list" aria-label="Files in the link" tabIndex={0}>{shared.files.map((f) => <li key={f.path}><span className="grow mono">{f.path}</span><span className="muted">{fmtBytes(f.bytes.length)}</span></li>)}</ul>
        </> : <>
          <p role="alert">{error}</p>
          <div className="row"><button type="button" className="btn" onClick={close}>Close</button></div>
        </>}
      </div>
    </Sheet>
  );
}
