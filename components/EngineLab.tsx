'use client';
/* Engine Lab: what is in this game build, can it run here, and what can I change.
   Reads Unity / Godot / Rust / Emscripten web exports, explains the limits plainly, and opens
   the .data / .pck packs so levels, configs and assets can be replaced and put back. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import { Empty, Sheet } from './ui';
import { bus, get, set, useS } from '@/lib/studio/state';
import { secure, createFromTemplate, flushSave, importZipFile, newProjectFromIncoming, replaceFiles, safeName, toast } from '@/lib/studio/actions';
import { Store, uid } from '@/lib/core/store';
import { baseName, fmtBytes, isBin, type FileMap } from '@/lib/core/paths';
import { vendorBase } from '@/lib/core/env';
import { detectEngine } from '@/lib/engines/detect';
import { buildPack, looksText, parsePack, type Pack } from '@/lib/engines/packs';
import { gzip, isGzip, plainBytes } from '@/lib/engines/io';
import { download, fromFileList } from '@/lib/import/archive';

const MAX_PACK = 256 * 1024 * 1024;
const dec = new TextDecoder(), enc = new TextEncoder();

interface Loaded { path: string; pack: Pack; compressed: boolean; edited: Set<number>; size: number }

function PackEditor({ path, onClose }: { path: string; onClose: () => void }) {
  const project = useS((s) => s.project);
  const [state, setState] = useState<Loaded | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const pick = useRef<HTMLInputElement>(null);
  const target = useRef(0);

  useEffect(() => {
    let dead = false;
    setState(null); setErr(''); setBusy(true); setOpen(null);
    (async () => {
      try {
        const e = get().project?.files[path];
        if (!isBin(e)) throw new Error(path + ' is not a binary file.');
        if (e.size > MAX_PACK) throw new Error('This pack is ' + fmtBytes(e.size) + '. The editor opens packs up to ' + fmtBytes(MAX_PACK) + '.');
        const blob = await Store.getBlob(e.id);
        if (!blob) throw new Error('The stored data for ' + path + ' is missing.');
        const raw = new Uint8Array(await blob.arrayBuffer());
        const compressed = isGzip(raw) || /\.br$/i.test(path);
        const plain = await plainBytes(path, raw);
        const pack = parsePack(plain);
        if (!dead) setState({ path, pack, compressed, edited: new Set(), size: plain.length });
      } catch (x) { if (!dead) setErr((x as Error).message); }
      finally { if (!dead) setBusy(false); }
    })();
    return () => { dead = true; };
  }, [path]);

  const rows = useMemo(() => {
    if (!state) return [];
    const n = q.trim().toLowerCase();
    return state.pack.entries.map((e, i) => ({ e, i })).filter(({ e }) => !n || e.path.toLowerCase().includes(n)).slice(0, 300);
  }, [state, q]);

  function mark(i: number, data: Uint8Array) {
    setState((s) => {
      if (!s) return s;
      const entries = s.pack.entries.slice(); entries[i] = { path: entries[i].path, data };
      return { ...s, pack: { ...s.pack, entries }, edited: new Set(s.edited).add(i) };
    });
  }
  function startEdit(i: number) {
    if (!state) return;
    const d = state.pack.entries[i].data;
    if (d.length > 512 * 1024) { toast('That file is ' + fmtBytes(d.length) + ': replace it with a file instead.'); return; }
    setOpen(i); setDraft(dec.decode(d));
  }
  async function replaceWith(f: File | undefined) {
    if (!f) return;
    mark(target.current, new Uint8Array(await f.arrayBuffer()));
    toast('Replaced in the pack. Press “Save pack into project” to keep it.', 'ok');
  }
  async function save() {
    if (!state || !project) return;
    try {
      let out = buildPack(state.pack);
      if (state.compressed) out = await gzip(out);          // the loader asks for the original name; the preview unpacks by content
      if (!(await secure('Before pack edit'))) return;
      const id = uid(), prev = get().project!.files[state.path];
      await Store.putBlob(id, new Blob([out as BlobPart], { type: 'application/octet-stream' }));
      replaceFiles({ ...get().project!.files, [state.path]: { bin: true, id, size: out.length, mime: isBin(prev) ? prev.mime : 'application/octet-stream' } });
      await flushSave();
      setState({ ...state, edited: new Set() });
      toast('Saved ' + baseName(state.path) + ' (' + fmtBytes(out.length) + '). Run the game to try it.', 'ok');
    } catch (x) { toast((x as Error).message, 'bad'); }
  }
  if (busy) return <p className="muted" role="status">Opening {baseName(path)}…</p>;
  if (err || !state) return <div className="stack"><p className="warn" role="alert">{err || 'Could not open the pack.'}</p><button type="button" className="btn" onClick={onClose}>Back</button></div>;
  const open_ = open != null ? state.pack.entries[open] : null;
  return (
    <div className="stack el-pack">
      <div className="el-bar">
        <button type="button" className="btn" onClick={onClose}><Icon name="chevron" size={16} />Back</button>
        <strong className="el-title">{baseName(path)}</strong>
        <span className="muted">{state.pack.version} · {state.pack.entries.length} files · {fmtBytes(state.size)}</span>
      </div>
      <label className="field"><span>Find a file</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="level, config, .json …" spellCheck={false} autoCapitalize="off" /></label>
      <ul className="el-list" aria-label="Files in the pack">
        {rows.map(({ e, i }) => (
          <li key={i} className={'el-row' + (state.edited.has(i) ? ' edited' : '')}>
            <span className="el-name mono">{e.path}</span>
            <span className="muted el-size">{fmtBytes(e.data.length)}{state.edited.has(i) ? ' · changed' : ''}</span>
            <span className="el-acts">
              {looksText(e.data) && e.data.length <= 512 * 1024 ? <button type="button" className="btn" onClick={() => startEdit(i)}>Edit</button> : null}
              <button type="button" className="btn" onClick={() => { target.current = i; pick.current?.click(); }}>Replace</button>
              <button type="button" className="ibtn" aria-label={'Download ' + baseName(e.path)} onClick={() => download(new Blob([e.data as BlobPart]), baseName(e.path))}><Icon name="download" size={18} /></button>
            </span>
          </li>
        ))}
      </ul>
      {state.pack.entries.length > rows.length && !q ? <p className="muted">Showing the first {rows.length} of {state.pack.entries.length}. Use Find to narrow the list.</p> : null}
      <input ref={pick} type="file" hidden onChange={(e) => { replaceWith(e.target.files?.[0]); e.target.value = ''; }} />
      {open_ ? (
        <div className="stack el-edit">
          <label className="field"><span>{open_.path}</span><textarea rows={8} value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} autoCapitalize="off" /></label>
          <div className="el-bar">
            <button type="button" className="btn primary" onClick={() => { mark(open!, enc.encode(draft)); setOpen(null); }}>Apply change</button>
            <button type="button" className="btn" onClick={() => setOpen(null)}>Cancel</button>
          </div>
        </div>
      ) : null}
      <div className="el-bar">
        <button type="button" className="btn primary" disabled={!state.edited.size} onClick={save}><Icon name="check" size={18} />Save pack into project</button>
        <button type="button" className="btn" onClick={() => download(new Blob([buildPack(state.pack) as BlobPart]), baseName(path).replace(/\.(br|gz|unityweb)$/i, ''))}><Icon name="download" size={18} />Download unpacked</button>
      </div>
      <p className="muted el-note">
        {state.compressed ? 'This pack was compressed. It is saved gzip-compressed under the same file name: PocketStudio unpacks it by content, so Preview works. If you host the build yourself, serve the file with the header that matches how you compressed it.' : 'Saved as plain bytes under the same name.'}
        {' '}Packs are rebuilt exactly, checksums included.
      </p>
    </div>
  );
}

export default function EngineLab() {
  const open = useS((s) => s.sheet === 'engine');
  const project = useS((s) => s.project);
  const page = useS((s) => s.page);
  useS((s) => s.rev);
  const [pack, setPack] = useState<string | null>(null);
  const zipIn = useRef<HTMLInputElement>(null), dirIn = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!open) setPack(null); }, [open]);
  const files: FileMap = project ? project.files : {};
  const info = useMemo(() => (project ? detectEngine(files, page || undefined) : null), [project, files, page]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function incoming(picked: FileList | null) {
    const list = Array.from(picked || []); if (!list.length) return;      // copy first: clearing the input empties its live FileList
    const inc = await fromFileList(list, true);
    await newProjectFromIncoming(list.length === 1 ? list[0].name.replace(/\.[^.]+$/, '') : 'Game build', inc, 'Upload');
  }
  function runIt() { set({ sheet: null, view: 'preview' }); setTimeout(() => bus.emit('run', { reason: 'user' }), 60); }
  async function exportOne() {
    const p = get().project; if (!p) return;
    await flushSave();
    try {
      const [{ assemble }, { buildExport }, { marked }] = await Promise.all([import('@/lib/preview/assemble'), import('@/lib/preview/exporter'), import('marked')]);
      const r = await assemble({ files: p.files, page: get().page || undefined, mode: 'export', vendor: vendorBase(), getBlob: (id) => Store.getBlob(id), renderMarkdown: (m) => marked.parse(m) as string, decompress: async (b, k) => plainBytes(k === 'br' ? 'x.br' : 'x.gz', b) });
      const out = await buildExport(r, p.name);
      download(new Blob([out.html], { type: 'text/html' }), safeName(p.name) + '.html');
      toast('Saved one HTML file with the whole build inside.', 'ok');
    } catch (x) { toast('Export failed: ' + (x as Error).message, 'bad'); }
  }

  return (
    <Sheet id="engine" title="Game engines" wide>
      <div className="el stack">
        {pack ? <PackEditor path={pack} onClose={() => setPack(null)} /> : !project ? (
          <>
            <Empty icon="rom" title="Bring a game build">Upload the web export of a Unity, Godot, Bevy, Macroquad or Emscripten game and play it here, or open its data pack and change levels and assets.</Empty>
            <div className="el-bar">
              <button type="button" className="btn primary" onClick={() => zipIn.current?.click()}><Icon name="zip" size={18} />Upload a ZIP</button>
              <button type="button" className="btn" onClick={() => dirIn.current?.click()}><Icon name="projects" size={18} />Upload a folder</button>
              <button type="button" className="btn" onClick={() => createFromTemplate('wasi')}><Icon name="play" size={18} />Try a WebAssembly sample</button>
            </div>
            <input ref={zipIn} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importZipFile(f); e.target.value = ''; }} />
            <input ref={dirIn} type="file" hidden {...({ webkitdirectory: '', directory: '' } as object)} onChange={(e) => { incoming(e.target.files); e.target.value = ''; }} />
          </>
        ) : info ? (
          <>
            <div className="el-card">
              <h3 className="el-h">{info.name}{info.version ? <span className="muted"> · {info.version}</span> : null}</h3>
              <table className="kv"><tbody>
                <tr><th>Starts from</th><td className="mono">{info.entry || '(no page: runs as a program)'}</td></tr>
                {info.facts.map((f) => <tr key={f}><th>Note</th><td>{f}</td></tr>)}
              </tbody></table>
              {info.needsThreads ? <p className="warn el-alert" role="alert"><strong>Will not start in a sandboxed preview.</strong> {info.threadHelp}</p> : null}
              {info.warnings.map((w) => <p key={w} className="warn el-alert">{w}</p>)}
              <div className="el-bar">
                <button type="button" className="btn primary" onClick={runIt}><Icon name="play" size={18} />Run in Preview</button>
                {info.entry ? <button type="button" className="btn" onClick={exportOne}><Icon name="download" size={18} />Save as one HTML file</button> : null}
              </div>
            </div>
            {info.packs.length ? (
              <div className="el-card">
                <h3 className="el-h">Data packs</h3>
                <p className="muted">Open a pack to read, replace or edit the files inside: levels, configs, text, images, audio.</p>
                <ul className="el-list">
                  {info.packs.map((p) => (
                    <li key={p} className="el-row"><span className="el-name mono">{p}</span>
                      <span className="el-acts"><button type="button" className="btn" onClick={() => setPack(p)}>Open pack</button></span></li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="muted el-note">What “modify” means: you can change the page, scripts and styles around the game, replace files in its data pack, and repack it. Scripts compiled into the engine (C# in Unity, GDScript in Godot) cannot be recompiled in a browser: change those in the engine and re-export.</p>
          </>
        ) : (
          <>
            <Empty icon="rom" title="No game engine found in this project">Add a web export (an index.html with its Build or .pck/.wasm files), or a standalone .wasm program, and it appears here.</Empty>
            <ul className="el-help">
              <li><strong>Unity:</strong> File → Build Settings → WebGL. Upload index.html plus Build/ and TemplateData/.</li>
              <li><strong>Godot 4:</strong> Export → Web with Thread Support off (4.3+). Upload every exported file.</li>
              <li><strong>Rust, C, Zig, Go, Swift:</strong> compile to WASI and upload the .wasm: it runs with stdin, arguments and output. For graphics, ship a web build (wasm-bindgen, Emscripten, Macroquad).</li>
              <li><strong>React Native:</strong> use the React Native (web) template.</li>
              <li><strong>SwiftUI / UIKit apps:</strong> need Apple frameworks, so they cannot run in a browser. Design the screens with the React Native template or ask the AI to port them.</li>
            </ul>
            <div className="el-bar"><button type="button" className="btn" onClick={() => createFromTemplate('wasi')}>WebAssembly sample</button><button type="button" className="btn" onClick={() => createFromTemplate('react-native')}>React Native template</button></div>
          </>
        )}
      </div>
    </Sheet>
  );
}
