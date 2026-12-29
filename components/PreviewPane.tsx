'use client';
import { ARTIFACT, vendorBase } from '@/lib/core/env';
import { pyodideFiles } from '@/lib/preview/pyfiles';
import { useEffect, useRef, useState } from 'react';
import { marked } from 'marked';
import './PreviewTools.css';
import { Icon } from './icons';
import { PlaytestPanel } from './PlaytestPanel';
import { SafetyPanel } from './SafetyPanel';
import { IconBtn, Menu, Seg } from './ui';
import { bus, get, set, useS } from '@/lib/studio/state';
import { clearLogs, markDirty, pushLog, replaceFiles, reveal, setPrefs, setView, toast, flushSave, safeName } from '@/lib/studio/actions';
import { PreviewHost } from '@/lib/preview/host';
import { detectTarget, messagePage } from '@/lib/preview/runtimes';
import { extOf, isBin, sortPaths, type FileMap } from '@/lib/core/paths';
import { Store, uid, type Project } from '@/lib/core/store';
import { engine as patchEngine, engineName } from '@/lib/wasm/patch';
import { PATCH_EXT, SYSTEMS, byId, isGameFile, systemForPath } from '@/lib/emu/systems';
import { POCKET, localCores, pocketFor, prepareGame, type EmuSettings } from '@/lib/emu/prepare';
import { emulatorHtml } from '@/lib/emu/page';
import { findMod, withChanges } from '@/lib/emu/mods';
import { locatePicked } from '@/lib/ai/protocol';
import { COMPILER_MB, compilerMB, systemName } from '@/lib/studio/starters';

let brotli: Promise<(b: Uint8Array) => Uint8Array> | null = null;
async function decompress(bytes: Uint8Array, kind: 'br' | 'gz'): Promise<Uint8Array> {
  if (kind === 'gz') return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  brotli ||= import('brotli-dec-wasm/web').then(async (m) => { await m.default(vendorBase() + 'brotli/brotli_dec_wasm_bg.wasm'); return m.decompress; });
  return (await brotli)(bytes);
}

/** Runnable entries for the page picker. */
function entries(files: FileMap): string[] {
  const all = Object.keys(files);
  return sortPaths(all).filter((p) => p === 'rom.json' || /^(html?|py|md|markdown|tsx|jsx)$/.test(extOf(p)) || isGameFile(p, all) || (/^(m?js|ts)$/.test(extOf(p)) && /(^|\/)(main|index|app|game)\.[mjt]s$/.test(p))).slice(0, 200);
}

let host: PreviewHost | null = null;
let latestRun = 0;
let shown = '';                                    // the project whose page is in the frame
let ran = { id: '', rev: -1 };                     // what the latest run was made from
let buildFailed = false;                           // the frame shows a build error, not the app
const alreadyRan = () => ran.id === get().project?.id && ran.rev === get().rev;
/** What to say while a build takes a moment. A console's compiler is downloaded once. */
const compiled = new Set<string>();
function waitText(name: string, manifest: unknown): string {
  let system = ''; try { system = String(JSON.parse(String(manifest)).system || ''); } catch { /* no manifest, or a broken one */ }
  if (!COMPILER_MB[system] || compiled.has(system)) return 'Building ' + name + '…';
  return 'Building ' + name + '… The first build gets the ' + systemName(system) + ' compiler (about ' + compilerMB(system) + ' MB).';
}
let safetyRunning = false;
export function previewHost() { return host; }
let runner: (() => Promise<void>) | null = null;
/** Runs the project in the preview and resolves when the page is up. Used by the AI agent. */
export const runPreview = (): Promise<void> => (runner ? runner() : Promise.reject(new Error('The preview is not ready.')));

export function PreviewPane() {
  const frame = useRef<HTMLIFrameElement>(null);
  const project = useS((s) => s.project);
  useS((s) => s.rev);
  const status = useS((s) => s.status);
  const page = useS((s) => s.page);
  const patch = useS((s) => s.patch);
  const device = useS((s) => s.prefs.device);
  const autoRun = useS((s) => s.prefs.autoRun);
  const errors = useS((s) => s.errorsSinceRun);
  const logsN = useS((s) => s.logs.length);
  const picking = useS((s) => s.picking);
  const liveUrl = useS((s) => s.liveUrl);
  const consoleOpen = useS((s) => s.consoleOpen);
  const [full, setFull] = useState(false);
  const [notice, setNotice] = useState('');
  const [outside, setOutside] = useState('');
  const [testing, setTesting] = useState(false);
  const [checking, setChecking] = useState('');
  const [waiting, setWaiting] = useState<{ text: string; cover: boolean } | null>(null);

  useEffect(() => {
    host = new PreviewHost(frame.current!, {
      onLog: pushLog,
      onStatus: (s) => set({ status: buildFailed && s.startsWith('Running') ? 'Build failed' : s }),
      onSaveFile: (name, blob) => { void import('@/lib/import/archive').then((m) => m.download(blob, name)); },
      onKv: (kv) => { const p = get().project; if (!p) return; const same = alreadyRan(); p.kv = { ...kv }; markDirty(); if (same) ran.rev = get().rev; },   // a page saving its own data is not an edit: it must not start itself again
      onExternal: setOutside,
      onNav: (href) => {
        const p = get().project; if (!p) return;
        const cur = host?.result?.page || '';
        const base = cur.includes('/') ? cur.slice(0, cur.lastIndexOf('/') + 1) : '';
        const path = (href.startsWith('/') ? href.slice(1) : base + href).replace(/[?#].*$/, '').replace(/^\.\//, '');
        if (p.files[path] !== undefined) { set({ page: path }); runNow(); }
        else pushLog({ level: 'warn', text: 'Link to ' + href + ' — no such file in the project.', loc: null, at: Date.now() });
      },
      onFirstError: (e) => { if (e.loc) set({ rtErr: { path: e.loc.file, line: e.loc.line, col: e.loc.col, message: e.text.split('\n')[0].slice(0, 300) } }); },
      onReady: () => {},
      onEmuSave: async ({ kind, game, data }) => {
        // A safety check must never touch your saves: the changed game is not trusted yet.
        const p = get().project; if (!p || safetyRunning) return;
        const path = 'saves/' + game + (kind === 'state' ? '.state' : '.srm'), id = uid();
        await Store.putBlob(id, new Blob([data as BlobPart]));
        p.files = { ...p.files, [path]: { bin: true, id, size: data.length, mime: 'application/octet-stream' } };
        set({ project: { ...p } }); markDirty();
        toast((kind === 'state' ? 'Save state' : 'In-game save') + ' stored in ' + path + '.', 'ok');
      },
      onPick: (p) => {
        set({ picking: false });
        if (!p) return;
        const at = locatePicked(get().project?.files || {}, p);
        set({ picked: { ...p, ...at }, view: 'ai' });
        toast('Element selected. Describe the change.', 'ok');
      }
    });
    const offs = [
      // Opening a project announces itself more than once; the same files are started once. The Run button always runs.
      bus.on('run', (e) => { if (!safetyRunning && (e?.reason === 'user' || !alreadyRan())) runNow(); }),
      bus.on('pick', (e) => host?.pick(e.on)),
      bus.on('eval', (e) => host?.eval(e.code))
    ];
    runner = () => runNow();
    return () => { offs.forEach((f) => f()); host?.dispose(); host = null; runner = null; };
  }, []);

  // Another project's game must not stay on screen, or audible, while this one is opened.
  useEffect(() => { if (shown && shown !== project?.id) { shown = ''; latestRun++; host?.stop(); setWaiting(null); } }, [project?.id]);

  // Auto-run after edits (debounced) when enabled.
  const rev = useS((s) => s.rev);
  useEffect(() => {
    if (!autoRun || !get().project) return;
    const t = setTimeout(() => { if (!safetyRunning && !alreadyRan()) runNow(); }, 900);
    return () => clearTimeout(t);
  }, [rev, autoRun]);

  const agentLooks = useS((s) => !!s.ai.agent?.running);
  const files = project?.files || {};
  const list = entries(files);
  const target = project ? detectTarget(files, page || undefined) : null;

  return (
    <section className={'pane pane-preview' + (full ? ' full' : '') + (agentLooks ? ' agent-live' : '')} aria-label="Preview">
      <div className="bar">
        <button type="button" className="btn primary run" onClick={() => runNow()} disabled={!project} title="Run (Ctrl+Enter)"><Icon name="play" size={16} />Run</button>
        {list.length > 1 || page ? (
          <select className="page-select" aria-label="Page to run" value={page} onChange={(e) => { set({ page: e.target.value }); runNow(); }}>
            <option value="">Auto: {project ? detectTarget(files).path || 'nothing' : '—'}</option>
            {list.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        ) : <span className="status-text" aria-live="polite">{target?.why || ''}</span>}
        <span className={'pill hide-xs ' + (/error|fail/i.test(status) ? 'bad' : /run/i.test(status) ? 'ok' : '')}>{status}</span>
        <div className="grow" />
        <IconBtn icon="pick" label={picking ? 'Cancel element picker' : 'Pick an element to edit with AI'} active={picking} onClick={() => { const on = !get().picking; set({ picking: on }); bus.emit('pick', { on }); }} disabled={!project || !!liveUrl} />
        <IconBtn icon="eye" label="AI test" active={testing} onClick={() => setTesting(!testing)} disabled={!project || !!liveUrl} />
        <IconBtn icon="console" label="Console" active={consoleOpen} badge={errors || undefined} onClick={() => set({ consoleOpen: !consoleOpen })} />
        <Menu label="Preview options" items={[
          { label: 'Full screen', icon: 'expand', run: () => { const el = frame.current?.parentElement; if (el?.requestFullscreen) el.requestFullscreen().catch(() => setFull(true)); else setFull(true); } },
          { label: target?.kind === 'emulator' ? 'Port to one HTML file' : 'Download as one HTML file', icon: 'download', run: exportHtml, disabled: !project },
          { label: autoRun ? 'Turn off run on edit' : 'Run on every edit', icon: 'refresh', run: () => setPrefs({ autoRun: !autoRun }) },
          { label: 'Stop', icon: 'stop', run: () => { host?.stop(); set({ liveUrl: '' }); } }
        ]} />
        {full ? <IconBtn icon="x" label="Exit full screen" onClick={() => setFull(false)} /> : null}
      </div>
      {target?.kind === 'emulator' && project ? (target.path === 'rom.json' ? <ForgeBar onPort={exportHtml} /> : <EmuBar path={target.path} onRun={() => runNow()} onPort={exportHtml} onCheck={() => { setTesting(false); setChecking(target.path); }} />) : null}
      {notice ? <p className="note">{notice}<button type="button" className="link" onClick={() => setNotice('')}>Dismiss</button></p> : null}
      {outside ? <p className="note">The page wants to open <span className="pv-href">{outside.length > 90 ? outside.slice(0, 90) + '…' : outside}</span> <a className="link" href={outside} target="_blank" rel="noopener noreferrer" onClick={() => setOutside('')}>Open in a new tab</a><button type="button" className="link" onClick={() => setOutside('')}>Dismiss</button></p> : null}
      <div className={'stage device-' + device}>
        {waiting && project ? <div className={'stage-wait' + (waiting.cover ? ' cover' : '')} role="status"><span className="spin" aria-hidden="true" /><span>{waiting.text}</span></div> : null}
        <div className="device">
          <iframe ref={frame} title="App preview" className="frame" hidden={!!liveUrl} />
          {liveUrl ? <iframe src={liveUrl} title="Sandbox dev server" className="frame" {...({ credentialless: '' } as object)} allow="clipboard-write; fullscreen" /> : null}
        </div>
      </div>
      <div className="devbar">
        <Seg label="Device size" value={device} onChange={(d) => setPrefs({ device: d })} options={[['full', 'Fit'], ['phone', 'Phone'], ['tablet', 'Tablet'], ['desktop', 'Desktop']]} />
        {liveUrl ? <button type="button" className="btn small" onClick={() => set({ liveUrl: '' })}>Back to project preview</button> : null}
      </div>
      {testing ? <PlaytestPanel host={previewHost} run={runNow} frame={() => frame.current} onClose={() => setTesting(false)} /> : null}
      {checking && target?.path === checking ? <SafetyPanel key={checking} path={checking} host={previewHost} run={(over) => runNow(over)} onBusy={(b) => { safetyRunning = b; }} onClose={() => { setChecking(''); safetyRunning = false; runNow(); }}
        onRollback={findMod(files, checking) ? () => { const f = get().project!.files, mod = findMod(f, checking)!; replaceFiles({ ...f, [mod]: withChanges(f[mod] as string, (m) => { m.enabled = false; }) }); setChecking(''); runNow(); toast('Mod turned off. The game is the original again.', 'ok'); } : undefined} /> : null}
      {consoleOpen && !testing && !checking ? <Console count={logsN} /> : null}
    </section>
  );

  async function exportHtml() {
    const p = get().project; if (!p) return;
    await flushSave();
    try {
      const { download } = await import('@/lib/import/archive');
      const target = detectTarget(p.files, get().page || undefined);
      if (target.kind === 'emulator') {
        const { portProject } = await import('@/lib/porter/port-project');
        toast('Packing the game and its emulator into one file…');
        const out = await portProject(p, target.path);
        download(new Blob([out.html], { type: 'text/html' }), safeName(p.name) + '.html');
        toast(out.note, 'ok'); return;
      }
      const { assemble } = await import('@/lib/preview/assemble');
      const { buildExport } = await import('@/lib/preview/exporter');
      const r = await assemble({ files: p.files, page: get().page || undefined, mode: 'export', vendor: vendorBase(), getBlob: (id) => Store.getBlob(id), renderMarkdown: (m) => marked.parse(m) as string, decompress });
      const out = await buildExport(r, p.name);
      download(new Blob([out.html], { type: 'text/html' }), safeName(p.name) + '.html');
      if (r.notes.length) toast(r.notes[0]);
    } catch (e) { toast('Export failed: ' + (e as Error).message, 'bad'); }
  }

  async function runNow(over?: EmuSettings) {
    const p = get().project;
    if (!host || !p) return;
    // Two quick changes start two runs. Only the latest may reach the screen and the console, however long the earlier one takes.
    const mine = ++latestRun;
    ran = { id: p.id, rev: get().rev }; buildFailed = false;
    const cover = shown !== p.id; if (cover && shown) host.stop();
    shown = p.id; set({ status: 'Building…' }); setWaiting({ text: waitText(p.name, p.files['rom.json']), cover });
    try { await prepareAndRun(p, () => mine !== latestRun || get().project?.id !== p.id, over); }
    finally { if (mine === latestRun) setWaiting(null); }
  }

  async function prepareAndRun(p: Project, old: () => boolean, over?: EmuSettings) {
    if (!host) return;
    set({ liveUrl: '', rtErr: null, picking: false });
    clearLogs();
    let files = p.files, extra = new Map<string, Blob>(), emuHtml: string | undefined;
    const s = get(), target = detectTarget(files, s.page || undefined);
    setNotice(''); setOutside('');
    let game = target.path;
    const built = new Map<string, Blob>();
    if (target.kind === 'emulator' && game === 'rom.json') {
      // ROM projects: compile or assemble the cartridge first, then play it like any other game.
      try {
        const { buildProject } = await import('@/lib/forge/project');
        const rom = await buildProject(files, vendorBase(), (id) => Store.getBlob(id)); if (old()) return;
        compiled.add(String(rom.system)); rom.log.forEach((t) => pushLog({ level: 'info', text: t, loc: null, at: Date.now() }));
        rom.issues.slice(0, 20).forEach((i) => pushLog({ level: 'warn', text: i.message, loc: i.file ? { file: i.file, line: i.line, col: 1 } : null, at: Date.now() }));
        game = 'pf-emu/' + rom.name;
        built.set('__forge_rom__', new Blob([rom.rom as BlobPart]));
        files = { ...files, [game]: { bin: true, id: '__forge_rom__', size: rom.rom.length, mime: 'application/octet-stream' } };
      } catch (e) {
        if (old()) return;
        buildFailed = true;
        const issues = (e as { issues?: { file: string; line: number; message: string }[] }).issues || [{ file: '', line: 0, message: (e as Error).message }];
        issues.slice(0, 20).forEach((i) => pushLog({ level: 'error', text: i.message, loc: i.file && p.files[i.file] !== undefined ? { file: i.file, line: i.line || 1, col: 1 } : null, at: Date.now() }));
        const first = issues.find((i) => i.file && p.files[i.file] !== undefined);
        if (first) set({ rtErr: { path: first.file, line: first.line || 1, col: 1, message: first.message.slice(0, 300) } });
        set({ consoleOpen: true });
        emuHtml = messagePage('The ROM did not build', issues.slice(0, 5).map((i) => (i.file ? i.file + (i.line ? ':' + i.line : '') + ' — ' : '') + i.message).join('  •  '));
      }
    }
    if (target.kind === 'emulator' && !emuHtml) {
      // Games: system detection, patch + mod (Rust/WASM core), discs, BIOS, cheats and saves.
      const st: EmuSettings = { ...(p.emu?.[target.path] || {}), patch: target.path === 'rom.json' ? undefined : s.patch || undefined, ...(/^pf-emu\/.*\.exe$/.test(game) ? { system: 'psx', core: POCKET } : {}), ...over };
      const prep = await prepareGame(files, game, st, { getBlob: (id) => (built.has(id) ? Promise.resolve(built.get(id)!) : Store.getBlob(id)), vendor: vendorBase() }); if (old()) return;
      const info = (t: string) => pushLog({ level: 'info', text: t, loc: null, at: Date.now() });
      prep.log.forEach(info);
      prep.errors.forEach((t) => pushLog({ level: 'warn', text: t, loc: null, at: Date.now() }));
      if (prep.modded) info('ROM changes applied by the ' + engineName(patchEngine) + ' core.');
      if (prep.message) { emuHtml = messagePage(prep.message.title, prep.message.body + (prep.message.link ? ' ' + prep.message.link.url : '')); setNotice(prep.message.body); }
      else if (prep.page!.core === POCKET) {
        const { portGame } = await import('@/lib/porter/studio');
        const g = prep.page!, blobs = new Map([...built, ...prep.blobs]), bytes = async (path?: string) => { const e = path ? prep.files[path] : null; const b = e && isBin(e) ? blobs.get(e.id) || (await Store.getBlob(e.id)) : null; return b ? new Uint8Array(await b.arrayBuffer()) : undefined; };
        try {
          const out = await portGame(vendorBase(), { title: p.name, fileName: g.game, rom: (await bytes(g.game))!, system: g.system, save: await bytes(g.srm), state: await bytes(g.state), cheats: g.cheats, autoplay: true, studio: g.saveKey }); if (old()) return;
          emuHtml = out!.html; files = {}; info('Playing on PocketCore (' + out!.system.name + ').');
        } catch (e) { emuHtml = messagePage('The game did not start', (e as Error).message); pushLog({ level: 'error', text: (e as Error).message, loc: null, at: Date.now() }); }
      }
      else { files = prep.files; extra = new Map([...built, ...prep.blobs]); emuHtml = emulatorHtml(prep.page!); }
    }
    if (ARTIFACT && target.kind === 'python') {
      const py = await pyodideFiles(vendorBase());
      files = { ...files, ...py.files };
      py.blobs.forEach((b, id) => extra.set(id, b));
    }
    if (old()) return;
    if (target.kind === 'server') setNotice('This project needs a server. Start it from the Terminal tab ("Run dev server").');
    await host.run({
      files, target, kv: p.kv, vendor: vendorBase(), emuHtml, guard: get().prefs.loopGuard,
      getBlob: (id) => (extra.has(id) ? Promise.resolve(extra.get(id)!) : Store.getBlob(id)),
      renderMarkdown: (m) => marked.parse(m) as string, decompress
    });
  }
}

/** ROM projects: take the built cartridge with you. */
function ForgeBar({ onPort }: { onPort(): void }) {
  const save = async () => {
    const { lastBuild } = await import('@/lib/forge/project');
    if (!lastBuild) { toast('Run the project first, so there is a ROM to download.', 'bad'); return; }
    const { download } = await import('@/lib/import/archive');
    download(new Blob([lastBuild.rom as BlobPart], { type: 'application/octet-stream' }), lastBuild.name);
  };
  return (
    <div className="subbar emubar">
      <Icon name="rom" size={16} />
      <span className="status-text">Built from your code</span>
      <div className="grow" />
      <button type="button" className="btn small" onClick={onPort}><Icon name="code" size={16} />HTML</button>
      <button type="button" className="btn small accent" onClick={save}><Icon name="download" size={16} />Download ROM</button>
    </div>
  );
}

function Console({ count }: { count: number }) {
  const logs = useS((s) => s.logs);
  const errors = useS((s) => s.errorsSinceRun);
  const [cmd, setCmd] = useState('');
  const [hist, setHist] = useState<string[]>([]);
  const [hi, setHi] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = box.current; if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight; }, [count]);
  return (
    <div className="console" role="region" aria-label="Console">
      <div className="console-head">
        <strong>Console</strong>
        {errors ? <button type="button" className="btn small accent" onClick={() => { setView('ai'); import('@/lib/studio/agent').then((m) => m.askAI('', { fix: true })); }}><Icon name="spark" size={16} />Fix {errors} error{errors > 1 ? 's' : ''} with AI</button> : null}
        <div className="grow" />
        <button type="button" className="link" onClick={clearLogs}>Clear</button>
      </div>
      <div className="logs" ref={box}>
        {!logs.length ? <p className="muted small">Output from console.log, errors and warnings appears here.</p> : null}
        {logs.map((l, i) => (
          <div key={i} className={'log ' + l.level}>
            <span className="log-text">{l.level === 'result' ? '← ' : ''}{l.text}</span>
            {l.loc ? <button type="button" className="loc" onClick={() => reveal(l.loc!.file, l.loc!.line, l.loc!.col, l.level === 'error' ? l.text.split('\n')[0] : undefined)}>{l.loc.file}:{l.loc.line}</button> : null}
          </div>
        ))}
      </div>
      <form className="repl" onSubmit={(e) => { e.preventDefault(); if (!cmd.trim()) return; pushLog({ level: 'log', text: '› ' + cmd, loc: null, at: Date.now() }); bus.emit('eval', { code: cmd }); setHist((h) => [cmd, ...h].slice(0, 50)); setHi(-1); setCmd(''); }}>
        <span aria-hidden="true">›</span>
        <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="Run JavaScript in the preview" aria-label="JavaScript to run in the preview" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          onKeyDown={(e) => { if (e.key === 'ArrowUp' && hist.length) { e.preventDefault(); const n = Math.min(hi + 1, hist.length - 1); setHi(n); setCmd(hist[n]); } else if (e.key === 'ArrowDown') { e.preventDefault(); const n = hi - 1; setHi(n); setCmd(n >= 0 ? hist[n] : ''); } }} />
      </form>
    </div>
  );
}

/** Game controls: system and core, patch, mod on/off, resume, ROM Lab. */
function EmuBar({ path, onRun, onCheck, onPort }: { path: string; onRun(): void; onCheck(): void; onPort(): void }) {
  const project = useS((s) => s.project);
  useS((s) => s.rev);
  const patch = useS((s) => s.patch);
  const [cores, setCores] = useState<string[]>([]);        // the artifact offers only the emulators it carries
  useEffect(() => { if (ARTIFACT) void localCores(vendorBase()).then(setCores); }, []);
  if (!project) return null;
  const st = project.emu?.[path] || {};
  const auto = systemForPath(path);
  const sysId = st.system || (auto && auto !== 'auto' ? auto : '');
  const sys = sysId ? byId(sysId) : null;
  const patches = sortPaths(Object.keys(project.files)).filter((p) => PATCH_EXT.includes(extOf(p)));
  const mod = findMod(project.files, path);
  const save = (patchIn: Partial<EmuSettings>) => {
    const p = get().project!; p.emu = { ...(p.emu || {}), [path]: { ...(p.emu?.[path] || {}), ...patchIn } };
    set({ project: { ...p } }); markDirty(); onRun();
  };
  let modOn = false;
  if (mod) { try { modOn = JSON.parse(project.files[mod] as string).enabled !== false; } catch { modOn = false; } }
  const toggleMod = (on: boolean) => {
    try { replaceFiles({ ...get().project!.files, [mod!]: withChanges(get().project!.files[mod!] as string, (m) => { m.enabled = on; }) }); onRun(); }
    catch (e) { toast((e as Error).message, 'bad'); }
  };
  const hasState = isBin(project.files['saves/' + path.split('/').pop()!.replace(/\.[^.]+$/, '') + '.state']);
  return (
    <div className="subbar emubar">
      <Icon name="rom" size={16} />
      <select aria-label="System" value={st.system || ''} onChange={(e) => save({ system: e.target.value || undefined, core: undefined })}>
        <option value="">{auto === 'auto' ? 'System: detect' : 'System: ' + (byId(auto || '')?.name || 'auto')}</option>
        {SYSTEMS.map((x) => <option key={x.id} value={x.id}>{x.name}{x.unsupported ? ' (not in browser)' : ''}</option>)}
      </select>
      {sys && (sys.cores.length > 1 || pocketFor(sys.id)) ? (
        <select aria-label="Emulator core" value={st.core || ''} onChange={(e) => save({ core: e.target.value || undefined })}>
          {pocketFor(sys.id) ? <option value="">PocketCore (instant)</option> : null}
          {sys.cores.filter((c) => !cores.length || cores.includes(c)).map((c, i) => <option key={c} value={i || pocketFor(sys.id) ? c : ''}>{c}{i || pocketFor(sys.id) ? '' : ' (default)'}</option>)}
        </select>
      ) : null}
      {patches.length ? (
        <label className="inline">Patch
          <select value={patch} onChange={(e) => { set({ patch: e.target.value }); onRun(); }} aria-label="ROM patch">
            <option value="">None</option>
            {patches.map((p) => <option key={p}>{p}</option>)}
          </select>
        </label>
      ) : null}
      {mod ? <label className="inline check"><input type="checkbox" checked={modOn} onChange={(e) => toggleMod(e.target.checked)} />Mod</label> : null}
      {mod || patch ? <button type="button" className="btn small" onClick={onCheck}><Icon name="check" size={16} />Safety check</button> : null}
      {hasState ? <label className="inline check"><input type="checkbox" checked={st.resume !== false} onChange={(e) => save({ resume: e.target.checked })} />Resume</label> : null}
      <button type="button" className="btn small" onClick={onPort}><Icon name="code" size={16} />HTML</button>
      <button type="button" className="btn small accent" onClick={() => set({ sheet: 'romlab', romlab: path })}><Icon name="wand" size={16} />ROM Lab</button>
    </div>
  );
}
