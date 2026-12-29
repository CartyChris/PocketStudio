'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import { IconBtn, Menu, Sheet, Empty } from './ui';
import { bus, get, set, useS } from '@/lib/studio/state';
import { deleteFile, flushSave, importInto, newFile, openFile, renameFile, run, setFileText, setView, toast, replaceFiles } from '@/lib/studio/actions';
import { useMonaco as prefersMonaco, type Prefs } from '@/lib/core/prefs';
import { baseName, dirOf, extOf, fmtBytes, isBin, mimeOf, resolveRef, sortPaths, type BinRef } from '@/lib/core/paths';
import { Store, uid } from '@/lib/core/store';
import { fromFileList } from '@/lib/import/archive';
import { createPatch, applyPatch, engine as patchEngine, engineName, type PatchFormat } from '@/lib/wasm/patch';
import { PATCH_EXT, byId, systemForPath } from '@/lib/emu/systems';
import type { EditorHost, Stats } from '@/lib/editor/types';
import { EditorTabs, shutOthers, shutTab } from './EditorTabs';
import { FileTree, FilesColumn, MoveSheet, RefsSheet } from './FileTree';
import { useThree } from './PaneToggles';
import { FILES_FROM } from '@/lib/core/workspace';
import { treeRows } from '@/lib/core/filetree';
import { setPlace, setSpace, spaceOf, useSpace, useWide } from '@/lib/studio/workspace';

const KEYS: [string, string, string?][] = [
  ['Tab', 'tab', 'Indent'], ['⇤', 'dedent', 'Outdent'], ['←', 'left', 'Cursor left'], ['↑', 'up', 'Cursor up'], ['↓', 'down', 'Cursor down'], ['→', 'right', 'Cursor right'],
  ['Sel', 'sel', 'Toggle selection mode'], ['↶', 'undo', 'Undo'], ['↷', 'redo', 'Redo'], ['//', 'comment', 'Toggle comment'],
  ['{', '{'], ['}', '}'], ['(', '('], [')', ')'], ['[', '['], [']', ']'], ['<', '<'], ['>', '>'], ['=', '='], ['"', '"'], ["'", "'"], ['`', '`'],
  [';', ';'], [':', ':'], ['/', '/'], ['&', '&'], ['|', '|'], ['!', '!'], ['$', '$'], ['*', '*'], ['+', '+'], ['-', '-'], ['_', '_'], ['.', '.'], [',', ','], ['?', '?'], ['#', '#'], ['%', '%'], ['@', '@'], ['\\', '\\']
];
const REPEAT = new Set(['left', 'right', 'up', 'down']);

function textFiles(): Record<string, string> {
  const out: Record<string, string> = {}, f = get().project?.files || {};
  for (const k in f) if (typeof f[k] === 'string') out[k] = f[k] as string;
  return out;
}

export function CodePane() {
  const project = useS((s) => s.project);
  const file = useS((s) => s.file);
  const prefs = useS((s) => s.prefs);
  const save = useS((s) => s.save);
  const rtErr = useS((s) => s.rtErr);
  const view = useS((s) => s.view);
  const host = useRef<HTMLDivElement>(null);
  const ed = useRef<EditorHost | null>(null);
  const early = useRef<{ path: string; line: number; col: number; len?: number } | null>(null);      // where to go once the editor is there
  const [kind, setKind] = useState<'monaco' | 'codemirror' | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [sel, setSel] = useState(false);
  const three = useThree(), columnFits = useWide(FILES_FROM), column = useSpace((w) => w.files) && columnFits;
  const inView = useRef<{ key: string; host: EditorHost } | null>(null);
  const wantMonaco = useMemo(() => (typeof window === 'undefined' ? false : prefersMonaco(prefs)), [prefs.editor]);
  const visible = view === 'code' || (three && view === 'ai');
  const entry = project && file ? project.files[file] : undefined;
  const isText = typeof entry === 'string';

  // Create the editor the first time the Code view is shown (and when the engine choice changes).
  const open = !!project;
  useEffect(() => {
    // Without a project the editor's place on the page is gone: the next project gets a new editor.
    if (!open) { ed.current?.dispose(); ed.current = null; setKind(null); return; }
    if (!visible && !ed.current) return;
    const want = wantMonaco ? 'monaco' : 'codemirror';
    if (ed.current && ed.current.kind === want) return;
    let dead = false;
    ed.current?.dispose(); ed.current = null; inView.current = null; if (host.current) host.current.innerHTML = '';
    const events = {
      onChange: (p: string, t: string) => setFileText(p, t),
      onStats: (s: Stats) => { setStats(s); notePlace(); }, onRun: () => run(), onSave: () => { flushSave(); }, onFiles: () => set({ sheet: 'files' }), image: pictureOf
    };
    (async () => {
      try {
        const h = want === 'monaco'
          ? await (await import('@/lib/editor/monaco')).MonacoHost.create(host.current!, get().prefs, events, () => !dead)
          : new (await import('@/lib/editor/codemirror')).CodeMirrorHost(host.current!, get().prefs, events);
        if (dead || !h) { h?.dispose(); return; }
        ed.current = h; setKind(want); setLoadErr('');
        const s = get(); if (s.file && typeof s.project?.files[s.file] === 'string') present(s.file, s.project!.files[s.file] as string);
        const to = early.current; early.current = null; if (to && to.path === s.file) setTimeout(() => ed.current?.reveal(to.line, to.col, to.len), 60);
      } catch (e) {
        if (want === 'monaco') { setLoadErr('Monaco could not load (' + ((e as Error).message || e) + '). Using the touch editor.'); setKind(null); const p: Prefs = { ...get().prefs, editor: 'codemirror' }; set({ prefs: p }); }
        else setLoadErr('The editor failed to load: ' + ((e as Error).message || e));
      }
    })();
    return () => { dead = true; };
  }, [visible, wantMonaco, open]);

  /** Shows a file; the first time, or in a new editor, the cursor goes back to where it was. */
  const present = (path: string, text: string) => {
    const h = ed.current; if (!h) return;
    const id = get().project?.id || '', key = id + '/' + path, was = inView.current, fresh = was?.key !== key || was.host !== h;
    if (fresh && was?.host === h && was.key.startsWith(id + '/')) keepPlace();
    inView.current = null;                                      // what the editor reports while it changes files is not a new place
    h.open(path, text);
    if (fresh) { const at = spaceOf(id).pos[path]; if (at) h.goTo(at); }
    inView.current = { key, host: h };
  };
  const placeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function keepPlace() {
    clearTimeout(placeTimer.current); placeTimer.current = undefined;
    const v = inView.current; if (!v) return;
    const cut = v.key.indexOf('/'), at = v.host.place(); if (at) setPlace(v.key.slice(0, cut), v.key.slice(cut + 1), at);
  }
  function notePlace() { placeTimer.current ??= setTimeout(keepPlace, 700); }
  useEffect(() => { addEventListener('pagehide', keepPlace, true); return () => { removeEventListener('pagehide', keepPlace, true); clearTimeout(placeTimer.current); }; }, []);
  useEffect(() => { if (ed.current && file && isText) present(file, project!.files[file] as string); }, [file, project?.id, kind, isText]);
  useEffect(() => { ed.current?.setPrefs(prefs); }, [prefs]);
  useEffect(() => { ed.current?.setError(rtErr && rtErr.path === file ? { line: rtErr.line, message: rtErr.message } : null); }, [rtErr, file, kind]);
  useEffect(() => {
    const a = bus.on('files', () => { const tf = textFiles(); ed.current?.sync(tf); const f = get().file; if (ed.current && f && tf[f] !== undefined) present(f, tf[f]); });
    const b = bus.on('reveal', (e) => { if (!ed.current) { early.current = e; return; } setTimeout(() => { const tf = textFiles(); if (ed.current && tf[e.path] !== undefined) { present(e.path, tf[e.path]); ed.current.reveal(e.line, e.col, e.len); } }, 30); });
    const c = bus.on('editorCmd', (e) => { if (e.cmd === 'focus') { ed.current?.focus(); return; } Promise.resolve(ed.current?.cmd(e.cmd as never)).catch((x: Error) => toast(x.message)); });
    return () => { a(); b(); c(); };
  }, []);

  const cmd = (c: 'undo' | 'redo' | 'find' | 'format' | 'comment' | 'problems') => { Promise.resolve(ed.current?.cmd(c)).catch((e) => toast((e as Error).message)); };

  if (!project) {
    return (
      <section className="pane pane-code" aria-label="Code">
        <Empty icon="code" title="No project open"><button type="button" className="btn primary" onClick={() => setView('projects')}>Open or create a project</button></Empty>
      </section>
    );
  }
  const touch = kind === 'codemirror';
  return (
    <section className="pane pane-code" aria-label="Code">
      {column ? <FilesColumn download={downloadEntry} /> : null}
      <div className="code-main">
      <div className="bar">
        <IconBtn icon="files" label="Files (Ctrl+P)" onClick={() => set({ sheet: 'files' })} />
        <EditorTabs />
        <IconBtn icon="undo" label="Undo" onClick={() => cmd('undo')} disabled={!isText} />
        <IconBtn icon="redo" label="Redo" onClick={() => cmd('redo')} disabled={!isText} className="hide-xs" />
        <IconBtn icon="search" label="Find and replace" onClick={() => cmd('find')} disabled={!isText} />
        <Menu label="More file actions" items={[
          { label: 'New file', icon: 'plus', run: () => newFile(file ? dirOf(file) : '') },
          { label: 'Upload files here', icon: 'upload', run: () => set({ sheet: 'upload' }) },
          isText ? { label: 'Format document', icon: 'wand', run: () => cmd('format') } : null,
          isText ? { label: 'Toggle comment', icon: 'code', run: () => cmd('comment') } : null,
          isText ? { label: 'Go to line', icon: 'code', run: () => set({ sheet: 'goto' }) } : null,
          isText ? { label: 'Go to symbol', icon: 'search', run: () => set({ sheet: 'symbols' }) } : null,
          { label: 'Search in all files', icon: 'search', run: () => set({ sheet: 'search' }) },
          columnFits ? { label: column ? 'Hide the files column' : 'Show the files column', icon: 'sidebar', run: () => setSpace({ files: !column }) } : null,
          file ? { label: 'Close this tab', icon: 'x', run: () => shutTab(file) } : null,
          file ? { label: 'Close other tabs', icon: 'x', run: shutOthers } : null,
          file ? { label: 'Rename or move', icon: 'pencil', run: () => renameFile(file) } : null,
          { label: 'Make ROM patch', icon: 'rom', run: () => set({ sheet: 'patch' }) },
          { label: 'Share project', icon: 'share', run: () => set({ sheet: 'share' }) },
          { label: 'History', icon: 'history', run: () => set({ sheet: 'history' }) },
          file ? { label: 'Delete file', icon: 'trash', danger: true, run: () => deleteFile(file) } : null
        ]} />
      </div>
      {rtErr ? (
        <div className="rtbar" role="alert">
          <Icon name="bug" size={18} />
          <button type="button" className="rt-text" onClick={() => bus.emit('reveal', { path: rtErr.path, line: rtErr.line, col: rtErr.col })}>{rtErr.path}:{rtErr.line} {rtErr.message}</button>
          <button type="button" className="btn small" onClick={() => { set({ view: 'ai' }); import('@/lib/studio/agent').then((m) => m.askAI('Fix this error: ' + rtErr.message + ' (' + rtErr.path + ':' + rtErr.line + ')', { fix: true })); }}><Icon name="spark" size={16} />Fix</button>
          <IconBtn icon="x" label="Dismiss error" onClick={() => set({ rtErr: null })} size={16} />
        </div>
      ) : null}
      {loadErr ? <p className="note warn">{loadErr}</p> : null}
      <div className="editor-host" ref={host} hidden={!isText} />
      {!isText && file && isBin(entry) ? <AssetView path={file} entry={entry} /> : null}
      {!file ? <Empty icon="files" title="No file selected"><button type="button" className="btn" onClick={() => newFile()}>New file</button></Empty> : null}
      <div className="status">
        <span>{stats && isText ? `Ln ${stats.line}, Col ${stats.col}` : file ? mimeOf(file) : ''}</span>
        {stats && stats.problems && isText ? <button type="button" className="link warn" onClick={() => cmd('problems')}>{stats.problems} problem{stats.problems > 1 ? 's' : ''}</button> : null}
        <span className={'save ' + save}>{save === 'saved' ? 'Saved' : save === 'saving' ? 'Saving…' : save === 'pending' ? 'Edited' : 'Not saved'}</span>
        <span className="muted hide-xs">{kind === 'monaco' ? 'Monaco' : 'CodeMirror'}</span>
      </div>
      {touch && isText ? <KeyBar onKey={(a) => { if (a === 'sel') setSel((x) => !x); ed.current?.key(a); }} sel={sel} /> : null}
      </div>
      <FilesSheet />
      <MoveSheet />
      <RefsSheet />
      <UploadSheet />
      <PatchSheet />
    </section>
  );
}

function KeyBar({ onKey, sel }: { onKey(a: string): void; sel: boolean }) {
  const hold = useRef<{ t?: ReturnType<typeof setTimeout>; i?: ReturnType<typeof setInterval>; rep: boolean }>({ rep: false });
  const stop = () => { clearTimeout(hold.current.t); clearInterval(hold.current.i); };
  return (
    <div className="keybar" aria-label="Code keys" onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]'); hold.current.rep = false; stop();
        if (b && REPEAT.has(b.dataset.act!)) { const act = b.dataset.act!; hold.current.t = setTimeout(() => { hold.current.rep = true; onKey(act); hold.current.i = setInterval(() => onKey(act), 55); }, 380); }
      }}
      onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
      onClick={(e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]'); if (!b) return; if (hold.current.rep) { hold.current.rep = false; return; } onKey(b.dataset.act!); }}>
      {KEYS.map(([label, act, aria]) => (
        <button key={act} type="button" className={'key' + (aria ? ' fn' : '')} data-act={act} aria-label={aria || 'Insert ' + label} aria-pressed={act === 'sel' ? sel : undefined}>{label}</button>
      ))}
    </div>
  );
}

function FilesSheet() {
  const project = useS((s) => s.project);
  const [q, setQ] = useState('');
  if (!project) return null;
  const first = () => treeRows(Object.keys(project.files).filter((p) => p.toLowerCase().includes(q.toLowerCase())), []).find((r) => !r.dir)?.path;
  return (
    <Sheet id="files" title={'Files in ' + project.name}>
      <div className="row">
        <input className="search grow" type="search" placeholder="Find a file" aria-label="Find a file" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { const p = first(); if (p) openFile(p, 'code'); } }} />
        <IconBtn icon="search" label="Search in all files" onClick={() => set({ sheet: 'search' })} />
        <button type="button" className="btn" onClick={() => newFile()}><Icon name="plus" size={18} />New</button>
      </div>
      <FileTree find={q} download={downloadEntry} />
    </Sheet>
  );
}

/** A project picture, at most 200 px, for the editor to show. Paths in scripts count from the page. */
async function pictureOf(path: string, ref: string): Promise<string | null> {
  const files = get().project?.files || {}, e = [resolveRef(path, ref), resolveRef('', ref)].map((p) => (p ? files[p] : undefined)).find((x) => isBin(x) && x.mime.startsWith('image/'));
  const blob = isBin(e) && e.size < 20e6 ? await Store.getBlob(e.id) : null; if (!blob) return null;
  const bmp = await createImageBitmap(blob), k = Math.min(1, 200 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const url = c.toDataURL('image/png'); return url.length < 90000 ? url : c.toDataURL('image/jpeg', 0.7);      // the editor cuts longer texts off
}

async function downloadEntry(p: string) {
  const e = get().project?.files[p]; if (e === undefined) return;
  const blob = isBin(e) ? await Store.getBlob(e.id) : new Blob([e], { type: mimeOf(p) });
  if (!blob) { toast('File data is missing.', 'bad'); return; }
  const { download } = await import('@/lib/import/archive');
  download(blob, baseName(p));
}

function UploadSheet() {
  const file = useS((s) => s.file);
  const [dir, setDir] = useState('');
  const inp = useRef<HTMLInputElement>(null), dirInp = useRef<HTMLInputElement>(null);
  useEffect(() => { setDir(file ? dirOf(file) : ''); }, [file]);
  const go = async (fl: FileList | File[] | null) => { if (!fl?.length) return; await importInto(await fromFileList(fl), dir.replace(/^\/+/, ''), 'Upload'); set({ sheet: null }); };
  return (
    <Sheet id="upload" title="Upload files">
      <div className="stack">
        <label className="field"><span>Into folder (blank for the project root)</span><input value={dir} onChange={(e) => setDir(e.target.value)} placeholder="assets/" autoCapitalize="off" /></label>
        <p className="muted small">Images, audio, fonts, game builds (.wasm, .pck, .data), ROMs and patches are stored as files up to 512 MB each. A ZIP is unpacked.</p>
        <div className="row">
          <button type="button" className="btn primary" onClick={() => inp.current?.click()}><Icon name="upload" size={18} />Choose files</button>
          <button type="button" className="btn" onClick={() => dirInp.current?.click()}><Icon name="folderOpen" size={18} />Choose folder</button>
        </div>
        <input ref={inp} type="file" multiple hidden onChange={async (e) => {
          const fl = Array.from(e.target.files || []); e.target.value = '';   // copy first: clearing the input empties its live FileList
          if (fl?.length === 1 && /\.zip$/i.test(fl[0].name)) { const { readZip } = await import('@/lib/import/archive'); await importInto(await readZip(new Uint8Array(await fl[0].arrayBuffer())), dir, 'ZIP import'); set({ sheet: null }); }
          else go(fl);
        }} />
        <input ref={dirInp} type="file" hidden {...({ webkitdirectory: '', directory: '' } as object)} onChange={(e) => { go(e.target.files); e.target.value = ''; }} />
      </div>
    </Sheet>
  );
}

function AssetView({ path, entry }: { path: string; entry: BinRef }) {
  const [url, setUrl] = useState('');
  const [hex, setHex] = useState('');
  useEffect(() => {
    let u = '', dead = false;
    Store.getBlob(entry.id).then(async (b) => {
      if (!b || dead) return;
      u = URL.createObjectURL(b); setUrl(u);
      const head = new Uint8Array(await b.slice(0, 256).arrayBuffer());
      const rows: string[] = [];
      for (let i = 0; i < head.length; i += 16) {
        const r = head.subarray(i, i + 16);
        rows.push(i.toString(16).padStart(6, '0') + '  ' + Array.from(r, (x) => x.toString(16).padStart(2, '0')).join(' ').padEnd(48) + ' ' + Array.from(r, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join(''));
      }
      setHex(rows.join('\n'));
    });
    return () => { dead = true; if (u) URL.revokeObjectURL(u); };
  }, [entry.id]);
  const m = entry.mime, sysId = systemForPath(path), rom = sysId ? (sysId === 'auto' ? { name: 'Game or disc image' } : byId(sysId)) : null;
  return (
    <div className="asset">
      <div className="asset-stage">
        {m.startsWith('image/') && url ? <img src={url} alt={path} className="checker" /> : null}
        {m.startsWith('audio/') && url ? <audio controls src={url} /> : null}
        {m.startsWith('video/') && url ? <video controls src={url} playsInline /> : null}
        {!/^(image|audio|video)\//.test(m) ? <div className="asset-glyph">{(extOf(path) || 'bin').toUpperCase()}</div> : null}
      </div>
      <div className="asset-meta">
        <strong className="mono">{path}</strong>
        <span className="muted">{m}, {fmtBytes(entry.size)}{rom ? ' — ' + rom.name + ' ROM' : ''}</span>
        <div className="row wrap">
          {rom || PATCH_EXT.includes(extOf(path)) ? <button type="button" className="btn primary" onClick={() => { set({ page: rom ? path : get().page, view: 'preview' }); bus.emit('run', {}); }}><Icon name="play" size={18} />Run</button> : null}
          {rom ? <button type="button" className="btn accent" onClick={() => set({ sheet: 'romlab', romlab: path })}><Icon name="wand" size={18} />ROM Lab</button> : null}
          <button type="button" className="btn" onClick={() => downloadEntry(path)}><Icon name="download" size={18} />Download</button>
          <button type="button" className="btn" onClick={() => renameFile(path)}><Icon name="pencil" size={18} />Rename</button>
          <button type="button" className="btn danger" onClick={() => deleteFile(path)}><Icon name="trash" size={18} />Delete</button>
        </div>
        {hex ? <pre className="hex" aria-label="First 256 bytes">{hex}</pre> : null}
      </div>
    </div>
  );
}

/** Create IPS/UPS/BPS from an original and a modified binary (Rust WASM core, TypeScript fallback). */
function PatchSheet() {
  const project = useS((s) => s.project);
  useS((s) => s.rev);
  const [a, setA] = useState(''), [b, setB] = useState(''), [fmt, setFmt] = useState<PatchFormat>('bps');
  const bins = project ? sortPaths(Object.keys(project.files)).filter((p) => isBin(project.files[p]) && !PATCH_EXT.includes(extOf(p))) : [];
  const [busy, setBusy] = useState(false);
  async function make() {
    const p = get().project; if (!p) return;
    const ea = p.files[a], eb = p.files[b];
    if (!isBin(ea) || !isBin(eb)) return;
    setBusy(true);
    try {
      const [ba, bb] = await Promise.all([Store.getBlob(ea.id), Store.getBlob(eb.id)]);
      const pa = new Uint8Array(await ba!.arrayBuffer()), pb = new Uint8Array(await bb!.arrayBuffer());
      const out = createPatch(fmt, pa, pb);
      const check = applyPatch(pa, out);
      if (check.length !== pb.length || check.some((x, i) => x !== pb[i])) throw new Error('verification failed');
      const name = b.replace(/\.[^.]+$/, '') + '.' + fmt, id = uid();
      await Store.putBlob(id, new Blob([out as BlobPart]));
      if (get().project?.id !== p.id) throw new Error('another project was opened');
      replaceFiles({ ...get().project!.files, [name]: { bin: true, id, size: out.length, mime: 'application/octet-stream' } }, name);
      toast('Created ' + name + ' (' + fmtBytes(out.length) + ', verified, ' + engineName(patchEngine) + ').', 'ok');
      set({ sheet: null });
    } catch (e) { toast('Could not make the patch: ' + (e as Error).message, 'bad'); }
    setBusy(false);
  }
  return (
    <Sheet id="patch" title="Make a ROM patch">
      {bins.length < 2 ? <p className="muted">Upload the original ROM and your modified copy first. The patch holds only the differences, so you can share a mod without sharing the game.</p> : (
        <div className="stack">
          <label className="field"><span>Original</span><select value={a} onChange={(e) => setA(e.target.value)}><option value="">Choose…</option>{bins.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field"><span>Modified</span><select value={b} onChange={(e) => setB(e.target.value)}><option value="">Choose…</option>{bins.filter((x) => x !== a).map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field"><span>Format</span><select value={fmt} onChange={(e) => setFmt(e.target.value as PatchFormat)}><option value="bps">BPS (recommended, checksummed)</option><option value="ups">UPS</option><option value="ips">IPS (up to 16 MB)</option></select></label>
          <button type="button" className="btn primary" disabled={!a || !b || busy} onClick={make}><Icon name="rom" size={18} />{busy ? 'Working…' : 'Create patch'}</button>
        </div>
      )}
    </Sheet>
  );
}
