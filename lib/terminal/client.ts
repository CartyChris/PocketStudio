/* Terminal transport for the browser.
   One protocol, two transports:
     WebSocket  — Vercel Sandbox interactive PTY (openInteractive) or pfterm /pty
                  start JSON -> binary output frames, JSON {type:"exit"}; stdin raw; JSON resize
     SSE + POST — pfterm fallback for networks that block WebSockets
   The UI layer (xterm.js) only sees: onData(bytes), onExit(code), send(text), resize(c, r). */

export interface StartParams { command?: string; args?: string[]; env?: Record<string, string>; cwd?: string; cols: number; rows: number }
export interface Endpoint { kind: 'ws'; url: string; token: string } // full ws(s) URL without the token
export interface SseEndpoint { kind: 'sse'; base: string; token: string } // pfterm base https URL
export type AnyEndpoint = Endpoint | SseEndpoint;
export interface Handlers { onData(d: Uint8Array): void; onExit(code: number | null): void; onStatus?(s: string): void }

const enc = new TextEncoder();
const envList = (e?: Record<string, string>) => Object.entries(e || {}).map(([k, v]) => k + '=' + v);

export interface Connection { send(data: string | Uint8Array): void; resize(cols: number, rows: number): void; close(): void; readonly transport: 'ws' | 'sse' }

export function connectWs(ep: Endpoint, start: StartParams, h: Handlers, timeoutMs = 8000): Promise<Connection> {
  return new Promise((resolve, reject) => {
    const sep = ep.url.includes('?') ? '&' : '?';
    let ws: WebSocket;
    try { ws = new WebSocket(ep.url + sep + 'token=' + encodeURIComponent(ep.token)); } catch (e) { return reject(e); }
    ws.binaryType = 'arraybuffer';
    let opened = false, exited = false;
    const t = setTimeout(() => { if (!opened) { try { ws.close(); } catch { /* closing */ } reject(new Error('WebSocket timed out')); } }, timeoutMs);
    ws.onopen = () => {
      opened = true; clearTimeout(t);
      ws.send(JSON.stringify({ type: 'start', command: start.command || 'bash', args: start.args || ['-l'], env: envList({ TERM: 'xterm-256color', COLORTERM: 'truecolor', ...start.env }), cwd: start.cwd, cols: start.cols, rows: start.rows }));
      h.onStatus?.('connected');
      resolve({
        transport: 'ws',
        send: (d) => { if (ws.readyState === WebSocket.OPEN) ws.send(typeof d === 'string' ? enc.encode(d) : d); },
        resize: (cols, rows) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'resize', cols, rows })); },
        close: () => { try { ws.close(); } catch { /* closing */ } }
      });
    };
    ws.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) { h.onData(new Uint8Array(ev.data)); return; }
      const text = String(ev.data);
      try {
        const m = JSON.parse(text);
        if (m && m.type === 'exit') { exited = true; h.onExit(typeof m.code === 'number' ? m.code : null); return; }
      } catch { /* not JSON: plain output */ }
      h.onData(enc.encode(text));
    };
    ws.onerror = () => { if (!opened) { clearTimeout(t); reject(new Error('WebSocket failed')); } };
    ws.onclose = () => { if (opened && !exited) h.onExit(null); };
  });
}

export async function connectSse(ep: SseEndpoint, start: StartParams, h: Handlers): Promise<Connection> {
  const q = '?token=' + encodeURIComponent(ep.token);
  const res = await fetch(ep.base + '/s' + q, { method: 'POST', body: JSON.stringify({ command: start.command || 'bash', args: start.args || ['-l'], env: envList({ TERM: 'xterm-256color', ...start.env }), cwd: start.cwd, cols: start.cols, rows: start.rows }) });
  if (!res.ok) throw new Error('Terminal session failed: HTTP ' + res.status);
  const { id } = await res.json();
  const es = new EventSource(ep.base + '/s/' + id + '/out' + q);
  let ended = false;
  es.onmessage = (ev) => { const s = atob(ev.data), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); h.onData(a); };
  es.addEventListener('exit', (ev) => { ended = true; es.close(); try { h.onExit(JSON.parse((ev as MessageEvent).data).code); } catch { h.onExit(null); } });
  es.onerror = () => { if (es.readyState === EventSource.CLOSED && !ended) { ended = true; h.onExit(null); } };
  // Input is batched per animation frame so fast typing becomes few requests, in order.
  let pending: Uint8Array[] = [], flushing = false;
  const flush = async () => {
    if (flushing || !pending.length) return;
    flushing = true;
    while (pending.length) {
      const parts = pending; pending = [];
      const total = parts.reduce((n, p) => n + p.length, 0), body = new Uint8Array(total);
      let o = 0; for (const p of parts) { body.set(p, o); o += p.length; }
      try { await fetch(ep.base + '/s/' + id + '/in' + q, { method: 'POST', body }); } catch { /* retry on next keystroke */ }
    }
    flushing = false;
  };
  h.onStatus?.('connected (HTTP fallback)');
  return {
    transport: 'sse',
    send: (d) => { pending.push(typeof d === 'string' ? enc.encode(d) : d); requestAnimationFrame(() => { flush(); }); },
    resize: (cols, rows) => { fetch(ep.base + '/s/' + id + '/resize' + q, { method: 'POST', body: JSON.stringify({ cols, rows }) }).catch(() => {}); },
    close: () => { es.close(); fetch(ep.base + '/s/' + id + q, { method: 'DELETE' }).catch(() => {}); }
  };
}

/** Tries each endpoint in order (e.g. Vercel PTY, pfterm WebSocket, pfterm SSE). */
export async function connectAny(eps: AnyEndpoint[], start: StartParams, h: Handlers): Promise<Connection> {
  const errors: string[] = [];
  for (const ep of eps) {
    try { return ep.kind === 'ws' ? await connectWs(ep, start, h) : await connectSse(ep, start, h); }
    catch (e) { errors.push(ep.kind + ': ' + ((e as Error).message || e)); h.onStatus?.('retrying…'); }
  }
  throw new Error('Could not connect the terminal (' + errors.join('; ') + ')');
}

/* ----- File sync through pfterm (browser <-> sandbox, no function size limits) ----- */
export interface RemoteFile { path: string; size: number; mtime: number }
export class FileBridge {
  constructor(private base: string, private token: string) {}
  private u(p: string) { return this.base + p + '?token=' + encodeURIComponent(this.token); }
  async list(): Promise<{ files: RemoteFile[]; truncated: boolean }> {
    const r = await fetch(this.u('/fs/list')); if (!r.ok) throw new Error('list failed: ' + r.status); return r.json();
  }
  async read(paths: string[]): Promise<{ path: string; bytes: Uint8Array }[]> {
    const r = await fetch(this.u('/fs/read'), { method: 'POST', body: JSON.stringify({ paths }) });
    if (!r.ok) throw new Error('read failed: ' + r.status);
    const j = await r.json();
    return j.files.map((f: { path: string; b64: string }) => { const s = atob(f.b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return { path: f.path, bytes: a }; });
  }
  async write(files: { path: string; bytes: Uint8Array }[], del: string[] = []): Promise<number> {
    // Batches of ~8 MB keep requests small and steady on mobile networks.
    let written = 0, batch: { path: string; b64: string }[] = [], size = 0;
    const send = async (d: string[]) => {
      const r = await fetch(this.u('/fs/write'), { method: 'POST', body: JSON.stringify({ files: batch, delete: d }) });
      if (!r.ok) throw new Error('write failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
      written += (await r.json()).written; batch = []; size = 0;
    };
    for (const f of files) {
      let s = ''; for (let i = 0; i < f.bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(f.bytes.subarray(i, i + 0x8000)));
      batch.push({ path: f.path, b64: btoa(s) }); size += f.bytes.length;
      if (size > 8 * 1024 * 1024) await send([]);
    }
    if (batch.length || del.length) await send(del);
    return written;
  }
}
