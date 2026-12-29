'use client';
/* Cloud terminal: a Vercel Sandbox microVM (or any host running pfterm.py)
   with a real PTY in xterm.js, project sync both ways, CLI agent presets,
   and dev servers shown in the preview. */
import { useEffect, useRef, useState } from 'react';
import '@xterm/xterm/css/xterm.css';
import { Icon } from './icons';
import { IconBtn, Menu } from './ui';
import { get, set, useS } from '@/lib/studio/state';
import { secure, flushSave, replaceFiles, toast } from '@/lib/studio/actions';
import { connectAny, FileBridge, type AnyEndpoint, type Connection } from '@/lib/terminal/client';
import { addFiles } from '@/lib/import/archive';
import { onto } from '@/lib/core/filetree';
import { isBin } from '@/lib/core/paths';
import { Store } from '@/lib/core/store';
import { readPackageJson } from '@/lib/preview/runtimes';
import { ARTIFACT, asset, vendorBase } from '@/lib/core/env';

interface Box { name?: string; bridge: string | null; bridgeToken: string; ports: Record<string, string>; until: number; self?: boolean }
const BOX_KEY = 'pforge.box.v1';
const PROJECT_DIR = '/vercel/sandbox/project';

const AGENTS: { label: string; cmd: string }[] = [
  { label: 'Claude Code', cmd: 'npm i -g @anthropic-ai/claude-code && claude' },
  { label: 'OpenAI Codex', cmd: 'npm i -g @openai/codex && codex' },
  { label: 'Gemini CLI', cmd: 'npm i -g @google/gemini-cli && gemini' },
  { label: 'OpenCode', cmd: 'npm i -g opencode-ai && opencode' },
  { label: 'Qwen Code', cmd: 'npm i -g @qwen-code/qwen-code && qwen' },
  { label: 'Kimi CLI', cmd: '(command -v uv || curl -LsSf https://astral.sh/uv/install.sh | sh) && ~/.local/bin/uv tool install --python 3.13 kimi-cli && ~/.local/bin/kimi' },
  { label: 'Aider', cmd: '(command -v uv || curl -LsSf https://astral.sh/uv/install.sh | sh) && ~/.local/bin/uv tool install --python 3.12 aider-chat && ~/.local/bin/aider $([ -f AGENTS.md ] && echo --read AGENTS.md)' }
];

function loadBox(): Box | null { try { const b = JSON.parse(sessionStorage.getItem(BOX_KEY) || 'null'); return b && b.until > Date.now() ? b : null; } catch { return null; } }
function saveBox(b: Box | null) { try { if (b) sessionStorage.setItem(BOX_KEY, JSON.stringify(b)); else sessionStorage.removeItem(BOX_KEY); } catch { /* private mode */ } }
async function api(body: object) {
  const r = await fetch('/api/sandbox', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Request failed (' + r.status + ')');
  return j;
}

export function TerminalPane() {
  const visible = useS((s) => s.view === 'terminal');
  const [access, setAccess] = useState<{ enabled: boolean; unlocked: boolean; sandbox: boolean } | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (!visible || access) return;
    setBox(loadBox());
    fetch('/api/access').then((r) => r.json()).then(setAccess).catch(() => setAccess({ enabled: false, unlocked: false, sandbox: false }));
  }, [visible]);
  if (ARTIFACT) return (
    <section className="pane pane-terminal" aria-label="Terminal">
      <div className="scroll"><div className="connect">
        <h2>Terminal</h2>
        <p className="muted">The cloud terminal runs a Linux computer on the deployed site&apos;s Vercel account, so it is not part of the Claude artifact version. Everything else (code, preview, games, ROM Lab and AI) runs here.</p>
      </div></div>
    </section>
  );
  return (
    <section className="pane pane-terminal" aria-label="Terminal">
      {box ? <Term box={box} onEnd={() => { saveBox(null); setBox(null); }} /> : <Start access={access} onBox={(b) => { saveBox(b); setBox(b); }} onAccess={setAccess} />}
    </section>
  );
}

function Start({ access, onBox, onAccess }: { access: { enabled: boolean; unlocked: boolean; sandbox: boolean } | null; onBox(b: Box): void; onAccess(a: { enabled: boolean; unlocked: boolean; sandbox: boolean }): void }) {
  const [code, setCode] = useState('');
  const [mins, setMins] = useState(30);
  const [busy, setBusy] = useState('');
  const [own, setOwn] = useState({ url: '', token: '' });
  async function unlock() {
    setBusy('Checking…');
    const r = await fetch('/api/access', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
    const j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { toast(j.error || 'Not accepted.', 'bad'); return; }
    onAccess({ ...access!, unlocked: true });
  }
  async function create() {
    setBusy('Starting a cloud computer… (about 10 seconds)');
    try {
      const c = await api({ action: 'create', minutes: mins });
      if (!c.bridge) toast('The file bridge did not answer yet; the terminal still works.', '');
      onBox({ name: c.name, bridge: c.bridge, bridgeToken: c.bridgeToken, ports: c.ports, until: Date.now() + c.timeoutMs });
    } catch (e) { toast((e as Error).message, 'bad'); }
    setBusy('');
  }
  return (
    <div className="scroll"><div className="connect">
      <div className="term-art" aria-hidden="true"><Icon name="terminal" size={40} /></div>
      <h2>A real Linux terminal</h2>
      <p className="muted">Run npm, Python, git, dev servers and CLI agents like Claude Code, Codex, Gemini or Kimi in an isolated cloud computer. Your project syncs in and out.</p>
      {!access ? <p className="muted">Checking this deployment…</p> : !access.enabled || !access.sandbox ? (
        <p className="note">Cloud terminals are locked on this site. Is it yours? In Vercel, open the project’s Settings → Environment Variables, add <code>PF_ACCESS_CODE</code> with a secret code of your choice, then redeploy. Type that code here to unlock them.</p>
      ) : !access.unlocked ? (
        <form className="row" onSubmit={(e) => { e.preventDefault(); unlock(); }}>
          <input type="password" className="grow" placeholder="Access code" aria-label="Access code" value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="submit" className="btn primary" disabled={!code || !!busy}>Unlock</button>
        </form>
      ) : (
        <div className="stack">
          <label className="field"><span>Keep it running for</span>
            <select value={mins} onChange={(e) => setMins(Number(e.target.value))}><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={45}>45 minutes</option><option value={120}>2 hours (Pro plans)</option></select>
          </label>
          <button type="button" className="btn primary big" onClick={create} disabled={!!busy}><Icon name="cloud" size={18} />Start cloud computer</button>
        </div>
      )}
      {busy ? <p className="muted" role="status">{busy}</p> : null}
      <details className="own">
        <summary>Use your own machine instead</summary>
        <p className="muted small">Run <code>python3 pfterm.py --port 8080 --root .</code> with <code>PFTERM_TOKEN</code> set (download it below) on any computer reachable over HTTPS, then connect.</p>
        <div className="stack">
          <input placeholder="https://your-host:8080" value={own.url} onChange={(e) => setOwn({ ...own, url: e.target.value })} aria-label="Bridge URL" autoCapitalize="off" />
          <input type="password" placeholder="Token" value={own.token} onChange={(e) => setOwn({ ...own, token: e.target.value })} aria-label="Bridge token" />
          <div className="row">
            <button type="button" className="btn" disabled={!/^https?:\/\//.test(own.url) || own.token.length < 16} onClick={() => onBox({ bridge: own.url.replace(/\/+$/, ''), bridgeToken: own.token, ports: {}, until: Date.now() + 864e5, self: true })}>Connect</button>
            <a className="btn ghost" href="/pfterm.py" download>Download pfterm.py</a>
          </div>
        </div>
      </details>
    </div></div>
  );
}

function Term({ box, onEnd }: { box: Box; onEnd(): void }) {
  const el = useRef<HTMLDivElement>(null);
  const conn = useRef<Connection | null>(null);
  const termRef = useRef<{ write(d: Uint8Array | string): void; cols: number; rows: number; focus(): void; dispose(): void } | null>(null);
  const [status, setStatus] = useState('Connecting…');
  const [left, setLeft] = useState(box.until - Date.now());
  const [syncing, setSyncing] = useState('');
  const [gen, setGen] = useState(0);
  const visible = useS((s) => s.view === 'terminal');
  const theme = useS((s) => s.prefs.theme + s.prefs.accent);

  useEffect(() => {
    let dead = false, fit: { fit(): void } | null = null;
    const ro = new ResizeObserver(() => { try { fit?.fit(); } catch { /* hidden */ } });
    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
      if (dead) return;
      const cs = getComputedStyle(document.documentElement), v = (k: string) => cs.getPropertyValue(k).trim();
      const term = new Terminal({ fontFamily: "'JetBrains Mono Variable', ui-monospace, Menlo, monospace", fontSize: 13, cursorBlink: true, allowProposedApi: false, scrollback: 5000,
        theme: { background: v('--panel'), foreground: v('--text'), cursor: v('--accent'), selectionBackground: v('--sel') } });
      const f = new FitAddon(); term.loadAddon(f); fit = f;
      term.open(el.current!); f.fit(); ro.observe(el.current!);
      termRef.current = term;
      term.writeln('\x1b[2mPocketStudio cloud terminal. Your project syncs to ' + (box.self ? 'the bridge root' : PROJECT_DIR) + '.\x1b[0m');
      const eps: AnyEndpoint[] = [];
      if (box.name) { try { const sh = await api({ action: 'shell', name: box.name }); eps.push({ kind: 'ws', url: sh.url, token: sh.token }); } catch (e) { term.writeln('\x1b[33m' + (e as Error).message + '\x1b[0m'); } }
      if (box.bridge) { eps.push({ kind: 'ws', url: box.bridge.replace(/^http/, 'ws') + '/pty', token: box.bridgeToken }, { kind: 'sse', base: box.bridge, token: box.bridgeToken }); }
      try {
        const c = await connectAny(eps, { cols: term.cols, rows: term.rows, cwd: box.self ? undefined : PROJECT_DIR, env: { __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: '.vercel.run' } }, {
          onData: (d) => term.write(d), onExit: (code) => { term.writeln('\r\n\x1b[2m[session ended' + (code != null ? ', exit ' + code : '') + '] Press Reconnect to start a new shell.\x1b[0m'); setStatus('Ended'); },
          onStatus: (s) => setStatus(s)
        });
        if (dead) { c.close(); return; }
        conn.current = c;
        term.onData((d: string) => c.send(d));
        term.onResize(({ cols, rows }: { cols: number; rows: number }) => c.resize(cols, rows));
        setStatus(c.transport === 'ws' ? 'Connected' : 'Connected (HTTP fallback)');
        if (box.bridge && get().project) syncUp(true);
      } catch (e) { setStatus('Not connected'); term.writeln('\x1b[31m' + (e as Error).message + '\x1b[0m'); }
    })();
    return () => { dead = true; ro.disconnect(); conn.current?.close(); conn.current = null; termRef.current?.dispose(); termRef.current = null; if (el.current) el.current.innerHTML = ''; };
  }, [box, gen]);

  useEffect(() => { const t = setInterval(() => setLeft(box.until - Date.now()), 15000); return () => clearInterval(t); }, [box]);
  useEffect(() => { if (visible) setTimeout(() => termRef.current?.focus(), 50); }, [visible]);
  useEffect(() => {
    const term = termRef.current as unknown as { options?: { theme: object } } | null;
    if (!term?.options) return;
    const cs = getComputedStyle(document.documentElement), v = (k: string) => cs.getPropertyValue(k).trim();
    term.options.theme = { background: v('--panel'), foreground: v('--text'), cursor: v('--accent'), selectionBackground: v('--sel') };
  }, [theme]);

  const typeCmd = (cmd: string) => { conn.current?.send(cmd + '\r'); termRef.current?.focus(); };
  const bridge = box.bridge ? new FileBridge(box.bridge, box.bridgeToken) : null;

  async function syncUp(quiet = false) {
    const p = get().project; if (!p || !bridge) return;
    await flushSave();
    setSyncing('Uploading…');
    try {
      const enc = new TextEncoder(), files: { path: string; bytes: Uint8Array }[] = [];
      for (const [path, e] of Object.entries(p.files)) {
        if (isBin(e)) { const b = await Store.getBlob(e.id); if (b) files.push({ path, bytes: new Uint8Array(await b.arrayBuffer()) }); }
        else files.push({ path, bytes: enc.encode(e) });
      }
      const n = await bridge.write(files);
      if (!quiet) toast('Uploaded ' + n + ' files to the terminal.', 'ok');
    } catch (e) { toast('Upload failed: ' + (e as Error).message, 'bad'); }
    setSyncing('');
  }
  async function syncDown() {
    const p = get().project; if (!p || !bridge) return;
    setSyncing('Downloading…');
    try {
      const { files, truncated } = await bridge.list();
      // The game tools and the settings files they wrote belong to the terminal, not to the project.
      const tools: string[] = files.some((f) => f.path === '.pocket/created.json') ? await bridge.read(['.pocket/created.json']).then((r) => JSON.parse(new TextDecoder().decode(r[0].bytes))).catch(() => []) : [];
      const wanted = files.filter((f) => f.size <= 64 * 1024 * 1024 && !f.path.startsWith('.pocket/') && !(tools.includes(f.path) && p.files[f.path] === undefined)).map((f) => f.path);
      const got: { path: string; bytes: Uint8Array }[] = [];
      for (let i = 0; i < wanted.length; i += 200) got.push(...(await bridge.read(wanted.slice(i, i + 200))));
      // Only changed or new files are taken; files deleted in the sandbox stay in the project.
      const enc = new TextEncoder(), changed = got.filter((f) => { const e = p.files[f.path]; if (e === undefined) return true; if (isBin(e)) return e.size !== f.bytes.length; const t = enc.encode(e); return t.length !== f.bytes.length || t.some((x, k) => x !== f.bytes[k]); });
      if (!changed.length) { toast('Already up to date.'); setSyncing(''); return; }
      if (!(await secure('Before pulling from the terminal'))) { setSyncing(''); return; }
      const now = () => { const x = get().project; if (x?.id !== p.id) throw new Error('another project was opened.'); return x.files; };
      const before = { ...now() }, r = await addFiles(before, changed);
      replaceFiles(onto(now(), before, r.files));
      toast('Pulled ' + changed.length + ' changed file' + (changed.length > 1 ? 's' : '') + (truncated ? ' (list truncated)' : '') + '.', 'ok');
    } catch (e) { toast('Download failed: ' + (e as Error).message, 'bad'); }
    setSyncing('');
  }
  /** Puts the game tools (cli/pocket.ts) next to the project, so an agent in the terminal can build, play, mod and port games too. */
  async function gameTools(): Promise<boolean> {
    if (!bridge) return false;
    setSyncing('Adding the game tools…');
    try {
      const r = await fetch(asset('vendor/pocket/pocket.mjs')); if (!r.ok) throw new Error('the studio answered ' + r.status);
      await bridge.write([{ path: '.pocket/pocket.mjs', bytes: new Uint8Array(await r.arrayBuffer()) }, { path: '.pocket/config.json', bytes: new TextEncoder().encode(JSON.stringify({ base: vendorBase() })) }]);
      return true;
    } catch (e) { toast('The game tools could not be added: ' + (e as Error).message, 'bad'); return false; } finally { setSyncing(''); }
  }
  /** Starts a CLI agent that already knows the project's tools (AGENTS.md and an MCP server, written by "pocket init"). */
  const startAgent = async (cmd: string) => typeCmd((await gameTools() ? 'command -v node >/dev/null && node .pocket/pocket.mjs init; ' : '') + cmd);
  function devServer() {
    const p = get().project;
    const pkg = p ? readPackageJson(p.files) : null;
    if (pkg?.scripts?.dev) typeCmd('npm install && npm run dev -- --host 0.0.0.0 --port 3000');
    else if (pkg?.scripts?.start) typeCmd('npm install && PORT=3000 HOST=0.0.0.0 npm start');
    else if (p && Object.keys(p.files).some((f) => /(^|\/)(requirements\.txt|app\.py|manage\.py)$/.test(f))) typeCmd('pip install -r requirements.txt 2>/dev/null; python3 -m http.server 8000');
    else typeCmd('npx -y serve -l 3000 .');
    toast('When the server is up, choose Show in preview.');
  }
  const minutes = Math.max(0, Math.round(left / 60000));
  return (
    <>
      <div className="bar">
        <span className={'pill ' + (status.startsWith('Connected') ? 'ok' : /Not|Ended/.test(status) ? 'bad' : '')}>{status}</span>
        {!box.self ? <span className={'muted small' + (minutes < 4 ? ' warn' : '')}>{minutes} min left</span> : null}
        <div className="grow" />
        {bridge ? <IconBtn icon="upload" label="Send project to terminal" onClick={() => syncUp()} disabled={!!syncing} /> : null}
        {bridge ? <IconBtn icon="download" label="Pull changes into project" onClick={syncDown} disabled={!!syncing} /> : null}
        <Menu icon="spark" label="Run an AI coding agent" items={AGENTS.map((a) => ({ label: a.label, run: () => void startAgent(a.cmd) }))} />
        <Menu label="Terminal options" items={[
          { label: 'Run dev server', icon: 'play', run: devServer },
          ...(bridge ? [{ label: 'Add game tools', icon: 'rom' as const, run: () => void gameTools().then((ok) => { if (ok) typeCmd('node .pocket/pocket.mjs init && node .pocket/pocket.mjs help'); }) }] : []),
          ...Object.entries(box.ports).filter(([p]) => p !== '8080').map(([port, url]) => ({ label: 'Show port ' + port + ' in preview', icon: 'external' as const, run: () => set({ liveUrl: url, view: 'preview' }) })),
          box.name ? { label: 'Add 15 minutes', icon: 'plus', run: async () => { try { await api({ action: 'extend', name: box.name, minutes: 15 }); box.until += 15 * 60000; saveBox(box); setLeft(box.until - Date.now()); toast('Extended.', 'ok'); } catch (e) { toast((e as Error).message, 'bad'); } } } : null,
          { label: 'Reconnect', icon: 'refresh', run: () => setGen((g) => g + 1) },
          { label: box.self ? 'Disconnect' : 'Shut down', icon: 'x', danger: true, run: async () => { if (box.name) await api({ action: 'stop', name: box.name }).catch(() => {}); conn.current?.close(); onEnd(); set({ liveUrl: '' }); } }
        ]} />
      </div>
      {syncing ? <p className="note">{syncing}</p> : null}
      <div className="xterm-host" ref={el} onClick={() => termRef.current?.focus()} />
      <div className="keybar term-keys" onMouseDown={(e) => e.preventDefault()}>
        {[['Esc', '\x1b'], ['Tab', '\t'], ['Ctrl-C', '\x03'], ['Ctrl-D', '\x04'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['|', '|'], ['~', '~'], ['/', '/'], ['-', '-']].map(([l, s]) => (
          <button key={l} type="button" className="key fn" onClick={() => { conn.current?.send(s); termRef.current?.focus(); }}>{l}</button>
        ))}
      </div>
    </>
  );
}
