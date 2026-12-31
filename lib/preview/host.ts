/* PreviewHost: owns one sandboxed iframe. Assembles, boots, validates every
   message, maps error locations back to source, keeps preview localStorage. */
import { ARTIFACT } from '../core/env';
import { esmShWorks } from './cdn';
import { LIMITS, type FileMap } from '../core/paths';
import type { AssembleInput, AssembleResult } from './assemble';
import { BRIDGE_MARK, IDB_PREFIX, LOADER_MARK } from './marks';
import { cleanLog, cleanNet, type Level, type Loc, type LogEntry, type NetEntry } from './logs';

/** What puts a page together (with its JavaScript parser) is fetched for the first run, not for the first screen. */
export const loadAssemble = async () => { const [a, f] = await Promise.all([import('./assemble'), import('./frame')]).catch(() => { throw new Error('a part of the studio could not be loaded. Check the connection and run it again.'); }); return { ...a, loaderHtml: f.loaderHtml }; };
type Kit = Awaited<ReturnType<typeof loadAssemble>>;

export const FRAME_SANDBOX = 'allow-scripts allow-modals allow-forms allow-pointer-lock allow-downloads';
// "*" because the sandboxed frame has no origin of its own: Safari does not match a plain "gamepad" to it and refuses.
export const FRAME_ALLOW = ['autoplay', 'fullscreen', 'gamepad', 'clipboard-write', 'accelerometer', 'gyroscope', 'xr-spatial-tracking', 'cross-origin-isolated', 'screen-wake-lock'].map((f) => f + ' *').join('; ');

export type { Level, Loc, LogEntry } from './logs';
/** What the performance strip shows. -1: this browser or page does not tell. */
export interface Perf { fps: number; worst: number; long: number; heap: number; game: number }
export type RecState = { state: 'on'; sound: boolean } | { state: 'done'; blob: Blob } | { state: 'failed'; why: string };
export interface HostEvents {
  onLog(e: LogEntry): void;
  /** Several at once; without it they go to onLog one by one. */
  onLogs?(list: LogEntry[]): void;
  onClearLogs?(): void;
  onNet?(list: NetEntry[]): void;
  onPerf?(p: Perf): void;
  onRecord?(r: RecState): void;
  onStatus(s: string): void;
  onKv(kv: Record<string, string>): void;
  onNav(path: string): void;
  /** The page wants to go to an address outside the project. Only the person may decide to open it. */
  onExternal?(href: string): void;
  onFirstError?(e: LogEntry): void;
  onReady?(info: { sab: boolean; idb: boolean; rec: boolean }): void;
  onPick?(p: Picked | null): void;
  onEmuSave?(s: { kind: 'state' | 'save'; game: string; data: Uint8Array }): void;
  /** The page wants to save a file and cannot do it itself (Claude artifact). */
  onSaveFile?(name: string, blob: Blob): void;
}
export interface Picked { selector: string; tag: string; html: string; text: string; id: string; cls: string; w: number; h: number }

export interface ScreenElement { tag: string; text: string; x: number; y: number }
export interface Shot { url: string; w: number; h: number; kind: 'emulator' | 'dom' | 'approximate' | 'starting'; frame: number; elements: ScreenElement[] }

export class PreviewHost {
  private probes = new Map<number, (r: { ok: boolean; data: unknown }) => void>();
  private probeId = 0;
  private netId = 0;
  private live = false;          // the page has said it is up, so it can take a new stylesheet
  private keep = '';             // whose scroll position `place` is
  private place: [number, number] = [0, 0];
  private perfOn = false;
  result: AssembleResult | null = null;
  private kit: Kit | null = null;       // there whenever `result` is
  kv: Record<string, string> = {};
  private files: FileMap = {};
  private runId = 0;
  private leaving = false;       // the page in the frame is being closed: what it still says belongs to no one
  private stopped = false;       // another project may be open by now, so late storage writes are dropped
  private firstError = false;
  private lastSave = 0;
  private waitLoader: { id: number; tries: number; done(ok: boolean): void } | null = null;
  private loads = 0;
  private listener = (ev: MessageEvent) => this.onMessage(ev);

  constructor(private frame: HTMLIFrameElement, private ev: HostEvents) {
    frame.setAttribute('sandbox', FRAME_SANDBOX);
    frame.setAttribute('allow', FRAME_ALLOW);
    frame.setAttribute('referrerpolicy', 'no-referrer');
    window.addEventListener('message', this.listener);
  }
  dispose() { window.removeEventListener('message', this.listener); this.runId++; }

  /** @param keep names the project: when it and the page stay the same, so does the scroll position */
  async run(input: Omit<AssembleInput, 'mode'>, keep = ''): Promise<AssembleResult | null> {
    const id = ++this.runId;
    this.files = { ...input.files }; this.live = false;
    this.kv = { ...(input.kv || {}) };
    this.firstError = false;
    this.ev.onStatus('Building…');
    let r: AssembleResult, kit: Kit;
    try {
      kit = this.kit ||= await loadAssemble(); if (id !== this.runId) return null;
      const make = (cdn?: 'jsdelivr') => kit.assemble({ ...input, cdn, mode: 'preview', kv: this.kv, apart: /Firefox|AppleWebKit/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent) });
      r = await make();
      if (!ARTIFACT && Object.values(r.imports || {}).some((u) => u.startsWith('https://esm.sh/')) && !(await esmShWorks())) { r = await make('jsdelivr'); r.notes.push('esm.sh does not answer, so the npm packages come from jsDelivr for now.'); }
    }
    catch (e) { this.log('error', 'The preview could not be built: ' + ((e as Error).message || e), null); this.ev.onStatus('Build failed'); return null; }
    if (id !== this.runId) return null;                     // a newer run started
    this.result = r;
    const spot = keep + '\n' + r.page; if (spot !== this.keep) { this.keep = spot; this.place = [0, 0]; }
    if (keep && (this.place[0] || this.place[1])) r.cfg.scroll = this.place;
    r.notes.forEach((n) => this.log('warn', n, null));
    const ready = new Promise<boolean>((res) => { this.waitLoader = { id: 0, tries: 5, done: res }; setTimeout(() => res(false), 8000); });
    this.leaving = true; this.load();
    const ok = await ready;
    if (id !== this.runId) return null;                     // the newer run waits for its own page now
    this.waitLoader = null;
    if (!ok) { this.log('error', 'The preview frame did not start.', null); this.ev.onStatus('Failed'); return r; }
    const files: Record<string, { text?: string; blob?: Blob; type: string }> = {};
    for (const [k, f] of Object.entries(r.files)) files[k] = f.blob ? { blob: f.blob, type: f.type } : { text: f.text ?? '', type: f.type };
    this.frame.contentWindow!.postMessage({ __pf: LOADER_MARK, type: 'boot', html: r.html, files, cfg: r.cfg }, '*');
    this.ev.onStatus('Running…');
    return r;
  }
  /** Puts an empty page into the frame that waits for the project. */
  private load() { const w = this.waitLoader; if (!w || !this.kit || w.tries-- <= 0) return; w.id = ++this.loads; this.frame.srcdoc = this.kit.loaderHtml(w.id); }
  /** Swaps edited stylesheets into the running page. False when it has to start again instead. */
  swapCss(files: FileMap): boolean {
    if (!this.live || !this.result || !this.kit || !this.frame.contentWindow) return false;
    const sheets = this.kit.cssUpdate(this.result, this.files, files); if (!sheets) return false;
    this.files = { ...files }; Object.assign(this.result.sheets, sheets);
    this.frame.contentWindow.postMessage({ __pf: BRIDGE_MARK, type: 'css', sheets }, '*');
    return true;
  }
  stop() { this.runId++; this.waitLoader = null; this.leaving = this.stopped = true; this.live = false; this.frame.removeAttribute('srcdoc'); this.frame.src = 'about:blank'; this.ev.onStatus('Stopped'); }
  /** Starts or stops the element picker inside the running preview. */
  pick(on: boolean) {
    this.frame.contentWindow?.postMessage({ __pf: BRIDGE_MARK, type: 'pick', on }, '*');
  }
  /** Turns the frame-rate report on or off; it stays on across runs. */
  perf(on: boolean) { this.perfOn = on; this.frame.contentWindow?.postMessage({ __pf: BRIDGE_MARK, type: 'perf', on }, '*'); }
  /** Starts or ends a recording of the page's canvas. The answer comes through onRecord. */
  record(on: boolean) { this.frame.contentWindow?.postMessage({ __pf: BRIDGE_MARK, type: 'record', on }, '*'); }
  eval(code: string) {
    if (!this.frame.contentWindow) return;
    this.frame.contentWindow.postMessage({ __pf: BRIDGE_MARK, type: 'eval', code: String(code).slice(0, 20000) }, '*');
  }

  private probe(op: 'shot' | 'act', args: object, timeout = 12000): Promise<unknown> {
    const win = this.frame.contentWindow;
    if (!win) return Promise.reject(new Error('Nothing is running in the preview.'));
    const id = ++this.probeId;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.probes.delete(id); reject(new Error('The preview did not answer. Run it again.')); }, timeout);
      this.probes.set(id, (r) => { clearTimeout(t); this.probes.delete(id); r.ok ? resolve(r.data) : reject(new Error(String(r.data).slice(0, 300))); });
      win.postMessage({ __pf: BRIDGE_MARK, type: 'probe', id, op, args }, '*');
    });
  }
  /** A picture of what the preview shows right now. Validated: it comes from untrusted page code. */
  async shot(max = 768, /** Never moves a game along to get a better picture. */ still = false): Promise<Shot> {
    const d = (await this.probe('shot', { max, still })) as Partial<Shot>;
    const url = typeof d?.url === 'string' && d.url.length < 8_000_000 && /^data:image\/png;base64,[A-Za-z0-9+/=]*$/.test(d.url) ? d.url : '';
    const kind = d?.kind === 'emulator' || d?.kind === 'dom' || d?.kind === 'approximate' ? d.kind : 'starting';
    if (!url && kind !== 'starting') throw new Error('The preview returned no picture.');
    const elements = (Array.isArray(d.elements) ? d.elements : []).slice(0, 40).map((e) => ({ tag: String(e?.tag).slice(0, 12), text: String(e?.text ?? '').slice(0, 40), x: Number(e?.x) || 0, y: Number(e?.y) || 0 }));
    return { url, kind, w: Number(d.w) || 0, h: Number(d.h) || 0, frame: Number(d.frame) || 0, elements };
  }
  /** Performs one input action inside the preview and says what happened. */
  async act(action: object): Promise<string> { return String(await this.probe('act', action)).slice(0, 120); }

  private log(level: Level, text: string, loc: Loc | null) {
    const e: LogEntry = { level, text, loc, at: Date.now() };
    this.ev.onLog(e);
    if (level === 'error' && loc && !this.firstError) { this.firstError = true; this.ev.onFirstError?.(e); }
  }
  /** Validates a location from the frame and maps compiled code back to source. */
  private locOf(d: any): Loc | null {
    if (typeof d.file !== 'string' || d.file.length > 300 || !this.result || !this.kit) return null;
    const line = Number(d.line), col = Number(d.col);
    if (!isFinite(line) || line < 1 || line > 1e7) return null;
    const known = Object.prototype.hasOwnProperty.call(this.files, d.file) || Object.prototype.hasOwnProperty.call(this.result.virtual, d.file);
    if (!known) return null;
    const m = this.kit.mapLocation(this.result, d.file, Math.floor(line), isFinite(col) && col > 0 ? Math.floor(col) : 1);
    return Object.prototype.hasOwnProperty.call(this.files, m.file) ? m : null;
  }
  private onMessage(ev: MessageEvent) {
    if (!this.frame.contentWindow || ev.source !== this.frame.contentWindow) return;
    const d = ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.__pf === LOADER_MARK && d.type === 'loader-ready') { if (this.waitLoader && d.id === this.waitLoader.id) { this.leaving = this.stopped = false; this.waitLoader.done(true); } return; }
    if (d.__pf !== BRIDGE_MARK) return;
    // The page of the run before was just being written, and writing a page ends the loading of the next one. So load it again.
    if (this.leaving && d.type === 'ready') { this.load(); return; }
    if (this.leaving && ['ready', 'logs', 'console-clear', 'net', 'perf', 'scroll', 'error', 'warn', 'nav', 'external'].includes(d.type)) return;   // emulators throw as they shut down
    switch (d.type) {
      case 'probe-result': this.probes.get(Number(d.id))?.({ ok: d.ok === true, data: d.data }); break;
      case 'ready': this.live = true; this.ev.onStatus('Running'); this.ev.onReady?.({ sab: !!d.sab, idb: !!d.idb, rec: d.rec === true }); if (this.perfOn) this.perf(true); break;
      case 'logs': {
        if (!Array.isArray(d.items)) return;
        const list = (d.items as unknown[]).slice(0, 300).map((x) => cleanLog(x, Date.now(), (file, line, col) => this.locOf({ file, line, col }))).filter((x): x is LogEntry => !!x);
        if (this.ev.onLogs) this.ev.onLogs(list); else list.forEach((x) => this.ev.onLog(x));
        const err = list.find((x) => x.level === 'error' && x.loc);
        if (err && !this.firstError) { this.firstError = true; this.ev.onFirstError?.(err); }
        if (list.some((x) => x.uncaught)) this.ev.onStatus('Running with errors');
        break;
      }
      case 'scroll': if (Number.isFinite(d.x) && Number.isFinite(d.y)) this.place = [Math.max(0, Number(d.x)), Math.max(0, Number(d.y))]; break;
      case 'console-clear': this.ev.onClearLogs?.(); break;
      case 'net': if (Array.isArray(d.items)) { const names = Object.keys(this.files); this.ev.onNet?.((d.items as unknown[]).slice(0, 100).map((x) => cleanNet(x, ++this.netId, names)).filter((x): x is NetEntry => !!x)); } break;
      case 'perf': { const n = (v: unknown) => (Number.isFinite(v) ? Number(v) : -1); this.ev.onPerf?.({ fps: n(d.fps), worst: n(d.worst), long: n(d.long), heap: n(d.heap), game: n(d.game) }); break; }
      case 'rec':
        if (d.state === 'on') this.ev.onRecord?.({ state: 'on', sound: d.sound === true });
        else if (d.state === 'done' && d.blob instanceof Blob && d.blob.size <= 512 * 1024 * 1024 && /^video\/(mp4|webm)$/.test(d.blob.type)) this.ev.onRecord?.({ state: 'done', blob: d.blob });
        else this.ev.onRecord?.({ state: 'failed', why: typeof d.why === 'string' ? d.why.slice(0, 200) : 'The recording could not be saved.' });
        break;
      case 'error': if (typeof d.text === 'string') { this.log('error', d.text.slice(0, 8000), this.locOf(d)); this.ev.onStatus('Running with errors'); } break;
      case 'warn': if (typeof d.text === 'string') this.log('warn', d.text.slice(0, 1000), null); break;
      case 'external': if (typeof d.href === 'string') { this.log('warn', 'Blocked a link to ' + d.href.slice(0, 300) + ' — the preview stays inside its sandbox.', null); if (/^(https?:\/\/|mailto:|tel:)/i.test(d.href)) this.ev.onExternal?.(d.href.slice(0, 2000)); } break;
      case 'nav': if (typeof d.href === 'string') this.ev.onNav(d.href.slice(0, 300)); break;
      case 'kv': if (!this.stopped) this.handleKv(d); break;
      case 'save-file': {
        if (typeof d.name !== 'string' || !(d.blob instanceof Blob) || d.blob.size > 256 * 1024 * 1024) return;
        if (Date.now() - this.lastSave < 1500) { this.log('warn', 'The page tried to save several files at once; only the first was passed on.', null); return; }
        this.lastSave = Date.now(); this.ev.onSaveFile?.(d.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').replace(/^\.+/, '').slice(0, 100) || 'download', d.blob); break;
      }
      case 'emu-save': {
        // Save states and in-game saves from the emulator page; stored in the project by the studio.
        if ((d.kind !== 'state' && d.kind !== 'save') || typeof d.game !== 'string' || !/^[\w .()\[\]+,'!&-]{1,100}$/.test(d.game) || !(d.data instanceof ArrayBuffer)) return;
        if (d.data.byteLength > 64 * 1024 * 1024 || d.data.byteLength === 0) { this.log('warn', 'Save ignored: empty or larger than 64 MB.', null); return; }
        this.ev.onEmuSave?.({ kind: d.kind, game: d.game, data: new Uint8Array(d.data) });
        break;
      }
      case 'picked': {
        if (d.cancel) { this.ev.onPick?.(null); break; }
        const s = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
        this.ev.onPick?.({ selector: s(d.selector, 400), tag: s(d.tag, 40), html: s(d.html, 1600), text: s(d.text, 300), id: s(d.id, 100), cls: s(d.cls, 200), w: Number(d.w) || 0, h: Number(d.h) || 0 });
        break;
      }
      default: return;
    }
  }
  private handleKv(d: any) {
    const kv = this.kv;
    if (d.op === 'clear') this.kv = Object.fromEntries(Object.entries(kv).filter(([k]) => k.startsWith(IDB_PREFIX)));   // localStorage.clear() leaves IndexedDB alone
    else if (d.op === 'remove') { if (typeof d.key === 'string' && d.key.length <= LIMITS.kvKeyLen) delete kv[d.key]; else return; }
    else if (d.op === 'set') {
      if (typeof d.key !== 'string' || typeof d.value !== 'string') return;
      if (d.key.length > LIMITS.kvKeyLen || d.value.length > LIMITS.kvValLen) { this.log('warn', 'Storage write rejected: key or value too large.', null); return; }
      let total = 0; for (const k of Object.keys(kv)) if (k !== d.key) total += k.length + kv[k].length;
      if (total + d.key.length + d.value.length > LIMITS.kvTotal) { this.log('warn', 'Storage write rejected: preview storage is full.', null); return; }
      Object.defineProperty(kv, d.key, { value: d.value, enumerable: true, writable: true, configurable: true });
    } else return;
    this.ev.onKv(this.kv);
  }
}
