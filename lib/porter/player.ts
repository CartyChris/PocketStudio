// The player inside every exported single-file game. Bundled by scripts/build-player.mjs; reads its payload from the page.
// Must work from file://, offline and in a sandboxed frame, where storage, gamepads, downloads and full screen may all be refused.
import { Machine, maskOf, type Picture } from '../pocketcore/runtime';
import { coreSystem, type CoreButton } from '../pocketcore/systems';
import { CLIP_LIMIT, clipExt, clipType, clock } from './clip';
import { codeHint, Codes, readCode } from './codes';
import { actionsFor, bind, conflicts, defaultControls, HOTKEYS, inputName, padInputs, padName, padPlayer, readControls, readPad, turboMask, TWO_PLAYERS, type Action, type Controls, type Hotkey, type Players, type SetId } from './input';
import { clampMove, defaultTouch, dirsAt, fitPicture, hits, ratio, readTouch, type Box, type Shape } from './layout';
import { isMono, PALETTES, tint } from './looks';
import { FILTERS, VERT, type FilterId } from './shaders';
import { fromBase64, gunzip, gzip, toBase64, type PlayerMeta } from './single';
import { packSaves, readIndex, SLOTS, unpackSaves, when } from './slots';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const attempt = <T>(f: () => T, or: T): T => { try { return f(); } catch { return or; } };
const el = (tag: string, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElement => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k in e && k !== 'list') (e as unknown as Record<string, unknown>)[k] = v; else e.setAttribute(k, String(v)); e.append(...kids); return e; };

/* ---------- storage: localStorage when allowed, memory otherwise. Names that start with ~ are shared by all games. ---------- */
const memory = new Map<string, string>(); let prefix = 'pp:';
const full = (k: string) => (k[0] === '~' ? 'pp:' : prefix) + k;
const store = {
  get: (k: string): string | null => memory.get(k) ?? attempt(() => localStorage.getItem(full(k)), null),
  /** False when it is only kept until the page closes. */
  set(k: string, v: string): boolean { memory.set(k, v); return attempt(() => { localStorage.setItem(full(k), v); return true; }, false); },
  drop(k: string) { memory.delete(k); attempt(() => localStorage.removeItem(full(k)), undefined); },
  json: (k: string): unknown => attempt(() => JSON.parse(store.get(k) || 'null') as unknown, null)
};
const lasting = attempt(() => { localStorage.setItem('pp:~try', '1'); localStorage.removeItem('pp:~try'); return true; }, false);
const fingerprint = (d: Uint8Array): string => { let a = 0x811c9dc5, b = d.length; for (let i = 0; i < d.length; i++) { a = Math.imul(a ^ d[i], 0x01000193); b = (Math.imul(b, 31) + d[i]) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };

/* ---------- picture ---------- */
class Screen {
  canvas!: HTMLCanvasElement; private gl: WebGL2RenderingContext | null = null; private g: CanvasRenderingContext2D | null = null;
  private programs = new Map<string, WebGLProgram>(); private tw = 0; private th = 0; private off = document.createElement('canvas'); private last: Picture | null = null;
  constructor(private stage: HTMLElement, private title: string, private system: string, private core: number, public filter: FilterId, public shape: Shape, public whole: boolean) { this.make(true); }
  /** Without a graphics chip WebGL is drawn by the processor, which slows the game to a crawl: a plain canvas is used then, unless the chosen filter needs WebGL. */
  private slow = false; private get plain() { return this.filter === 'sharp' || this.filter === 'smooth'; }
  private make(webgl: boolean) {
    this.canvas?.remove(); this.canvas = el('canvas', { role: 'img', 'aria-label': this.title + ' game picture' }) as HTMLCanvasElement; this.stage.prepend(this.canvas);
    this.gl = webgl ? attempt(() => this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: this.plain }), null) : null;
    if (this.gl) {
      this.gl.bindTexture(this.gl.TEXTURE_2D, this.gl.createTexture());
      for (const [k, v] of [[this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR], [this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR], [this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE], [this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE]]) this.gl.texParameteri(this.gl.TEXTURE_2D, k, v);
      const mine = this.canvas; mine.addEventListener('webglcontextlost', () => { if (mine === this.canvas) this.fallback(); });
    } else { if (webgl && this.plain) this.slow = true; this.g = this.canvas.getContext('2d', { alpha: false }); }
  }
  private fallback() { this.make(false); this.fit(); }
  use(f: FilterId) { this.filter = f; if (this.slow) { this.programs.clear(); this.tw = this.th = 0; this.make(true); this.fit(); } }
  private program(): WebGLProgram | null {
    const gl = this.gl!; let p = this.programs.get(this.filter); if (p) return p;
    p = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FILTERS.find((f) => f.id === this.filter)!.frag]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (this.filter !== 'sharp') { this.filter = 'sharp'; return this.program(); } return null; }
    this.programs.set(this.filter, p); return p;
  }
  /** The picture's shape: height 1, this wide. */
  get wide(): number { const w = this.last?.w || 240, h = this.last?.h || 160; return ratio(this.shape, w, h, this.core, this.system, (this.stage.clientWidth || 1) / (this.stage.clientHeight || 1)); }
  fit() {
    // Rewind and Menu sit beside the picture when there is room for them, else above it: never on top of the game.
    document.getElementById('pp')!.classList.toggle('side', this.shape !== 'fill' && innerWidth > innerHeight && (innerWidth - Math.min(innerWidth, innerHeight * this.wide)) / 2 >= 122);
    const bw = this.stage.clientWidth, bh = this.stage.clientHeight; if (!bw || !bh) return;
    const f = fitPicture({ bw, bh, w: this.last?.w || 240, h: this.last?.h || 160, ratio: this.wide, whole: this.whole, dpr: Math.min(devicePixelRatio || 1, 3) });
    this.canvas.style.width = f.w + 'px'; this.canvas.style.height = f.h + 'px';
    if (this.canvas.width !== f.pw || this.canvas.height !== f.ph) { this.canvas.width = f.pw; this.canvas.height = f.ph; }
    if (this.last) this.draw(this.last);
  }
  draw(p: Picture) {
    if (!p.w || !p.h) return; const changed = !this.last || this.last.w !== p.w || this.last.h !== p.h; this.last = p; if (changed) { this.fit(); return; }
    const gl = this.gl;
    if (gl) {
      if (gl.isContextLost()) return;
      const prog = this.program(); if (!prog) { this.fallback(); return; }
      const bytes = new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.length);
      if (this.tw !== p.w || this.th !== p.h) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, p.w, p.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes); this.tw = p.w; this.th = p.h; } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, p.w, p.h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.useProgram(prog);
      gl.uniform2f(gl.getUniformLocation(prog, 'src'), p.w, p.h); gl.uniform2f(gl.getUniformLocation(prog, 'dst'), this.canvas.width, this.canvas.height); gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else if (this.g) { flat(p, this.off); this.g.imageSmoothingEnabled = this.filter === 'smooth'; this.g.drawImage(this.off, 0, 0, this.canvas.width, this.canvas.height); }
  }
  forget() { this.last = null; }
}
/** Copies a core picture to a plain canvas, forcing it opaque. */
function flat(p: Picture, c = document.createElement('canvas')): HTMLCanvasElement { c.width = p.w; c.height = p.h; const d = new ImageData(new Uint8ClampedArray(p.data), p.w, p.h), px = new Uint32Array(d.data.buffer); for (let i = 0; i < px.length; i++) px[i] |= 0xff000000; c.getContext('2d')!.putImageData(d, 0, 0); return c; }

/* ---------- sound: short buffers queued back to back, held ~75 ms ahead ---------- */
class Sound {
  ctx: AudioContext | null = null; private bus!: GainNode; private out!: GainNode; private lane!: GainNode; private live = new Set<AudioBufferSourceNode>(); private next = 0; private seen = -1; private stuck = 0; volume = 0.8; muted = false;
  /** Call from a tap or key press. Also brings sound back after a phone call ("interrupted" on iPhone) or a frozen audio clock. */
  start() {
    if (this.ctx && (this.stuck > 90 || this.ctx.state === 'closed')) { const old = this.ctx; this.ctx = null; this.live.clear(); this.stuck = 0; attempt(() => void old.close().catch(() => undefined), undefined); }
    if (!this.ctx) {
      this.ctx = attempt(() => new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)({ latencyHint: 'interactive' }), null); if (!this.ctx) return;
      this.bus = this.ctx.createGain(); this.out = this.ctx.createGain(); this.bus.connect(this.out); this.out.connect(this.ctx.destination); this.next = 0; this.open(); this.level();
    }
    attempt(() => { const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (s) s.type = 'playback'; }, undefined); // iPhone: play even with the ring switch off
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }
  get silent(): boolean { return !!this.ctx && this.ctx.state !== 'running' && !this.muted; }
  level() { if (this.ctx) this.out.gain.value = this.muted ? 0 : this.volume * this.volume; }
  private open() { const c = this.ctx!; this.lane = c.createGain(); this.lane.gain.setValueAtTime(0, c.currentTime); this.lane.gain.linearRampToValueAtTime(1, c.currentTime + 0.012); this.lane.connect(this.bus); }
  /** Drops what is queued with a short fade, so a pause, a loaded state or another speed never clicks or trails. */
  cut() {
    const c = this.ctx; if (!c || !this.live.size) return; const old = this.lane, t = c.currentTime;
    old.gain.cancelScheduledValues(t); old.gain.setValueAtTime(old.gain.value, t); old.gain.linearRampToValueAtTime(0, t + 0.012); for (const s of this.live) attempt(() => s.stop(t + 0.015), undefined);
    this.live.clear(); this.next = 0; this.open();
  }
  /** The game's sound as a stream, at full volume, for a clip. */
  tap(): { stream: MediaStream; end(): void } | null { const c = this.ctx; if (!c) return null; return attempt(() => { const d = c.createMediaStreamDestination(), bus = this.bus; bus.connect(d); return { stream: d.stream, end: () => attempt(() => bus.disconnect(d), undefined) }; }, null); }
  push(a: Int16Array, rate: number, speed: number) {
    const c = this.ctx, n = a.length >> 1; if (!c || c.state !== 'running' || !n || this.muted) return;
    if (c.currentTime === this.seen) this.stuck++; else { this.seen = c.currentTime; this.stuck = 0; }
    let ahead = this.next - c.currentTime; if (ahead < 0.01) { this.next = c.currentTime + Math.max(0.015, 0.075 - Math.max(0, n / rate / speed - 0.02)); ahead = 0.075; } else if (ahead > 0.16) return; // a long catch-up chunk must not leave the sound late for good
    const b = c.createBuffer(2, n, rate), l = b.getChannelData(0), r = b.getChannelData(1); for (let i = 0; i < n; i++) { l[i] = a[i * 2] / 32768; r[i] = a[i * 2 + 1] / 32768; }
    const s = c.createBufferSource(), k = speed * (1 + Math.max(-0.01, Math.min(0.01, (ahead - 0.075) * 0.2))); s.buffer = b; s.playbackRate.value = k; s.connect(this.lane); this.live.add(s); s.onended = () => { this.live.delete(s); }; s.start(this.next); this.next += n / rate / k;
  }
}

async function boot() {
  const meta = JSON.parse($('pp-meta').textContent || '{}') as PlayerMeta, sys = coreSystem(meta.system)!, root = $('pp'), stage = $('pp-stage'), play = $<HTMLButtonElement>('pp-play'), over = $<HTMLButtonElement>('pp-over'), note = $('pp-note');
  if (typeof WebAssembly === 'undefined') throw new Error('this browser has WebAssembly turned off. On iPhone, Lockdown Mode does this.');
  const part = async (id: string) => { const e = document.getElementById(id); if (!e) return null; const d = await gunzip(fromBase64(e.textContent || '')); e.remove(); return d; };
  const [core, rom, firstSave, firstState] = await Promise.all([part('pp-core'), part('pp-rom'), part('pp-save'), part('pp-state')]);
  if (!core || !rom) throw new Error('part of this file is missing. Download it again.');
  const game = fingerprint(rom); prefix = 'pp:' + game + ':';
  const m = await Machine.create(core, { options: sys.options, ramBase: sys.ramBase, realtime: true });
  m.load(rom, meta.romName);
  const sram = store.get('sram'); if (sram) attempt(() => m.loadSave(fromBase64(sram)), false); else if (firstSave) m.loadSave(firstSave);

  /* ----- what this device remembers: picture and controls for each system, sound and touch buttons for all games ----- */
  const old = (store.json('prefs') || {}) as { filter?: FilterId; volume?: number; muted?: boolean }, looks = (store.json('~sys:' + sys.id) || old) as { filter?: FilterId; shape?: Shape; whole?: boolean; palette?: string; controls?: unknown }, all = (store.json('~set') || old) as { volume?: number; muted?: boolean; touch?: unknown };
  const two = TWO_PLAYERS.includes(sys.id), mono = isMono(sys.id, rom); let controls: Controls = readControls(looks.controls, two), touching = readTouch(all.touch), palette = mono && PALETTES.some((p) => p.id === looks.palette) ? looks.palette! : '';
  const screen = new Screen(stage, meta.title, sys.id, m.aspect, FILTERS.some((f) => f.id === looks.filter) ? looks.filter! : 'sharp', looks.shape === 'square' || looks.shape === 'fill' ? looks.shape : 'real', looks.whole === true), sound = new Sound(); sound.volume = typeof all.volume === 'number' ? Math.max(0, Math.min(1, all.volume)) : 0.8; sound.muted = !!all.muted;
  const keep = () => { store.set('~sys:' + sys.id, JSON.stringify({ filter: screen.filter, shape: screen.shape, whole: screen.whole, palette, controls })); store.set('~set', JSON.stringify({ volume: sound.volume, muted: sound.muted, touch: touching })); };

  const toast = el('div', { id: 'pp-toast', role: 'status' }), said = el('p', { id: 'pp-said', role: 'status' }); stage.append(toast); let toastT = 0;
  const say = (t: string) => { said.textContent = t; if (menu.hasAttribute('open')) return; toast.textContent = t; toast.classList.add('on'); clearTimeout(toastT); toastT = window.setTimeout(() => toast.classList.remove('on'), Math.max(2200, t.length * 55)); };
  // In the next frame: fit() moves the buttons, which resizes the stage again, and browsers report that as an error ("ResizeObserver loop").
  let fitting = 0; const refit = () => { cancelAnimationFrame(fitting); fitting = requestAnimationFrame(() => { screen.fit(); place(); }); };
  new ResizeObserver(refit).observe(stage); addEventListener('resize', refit);

  /* ----- cheats: the ones that came with the game, and the player's own ----- */
  interface Cheat { name: string; code: string; on: boolean; own?: boolean }
  const kept = (store.json('cheats') || {}) as { on?: unknown; own?: unknown }, cheats: Cheat[] = meta.cheats.map(([name, code], i) => ({ name, code, on: Array.isArray(kept.on) && kept.on.includes(i) }));
  if (Array.isArray(kept.own)) for (const c of kept.own as Partial<Cheat>[]) if (c && typeof c.name === 'string' && typeof c.code === 'string') cheats.push({ name: c.name, code: c.code, on: c.on === true, own: true });
  const codes = new Codes(m, sys, rom.length), cheat = () => { store.set('cheats', JSON.stringify({ on: cheats.flatMap((c, i) => (c.on && !c.own ? [i] : [])), own: cheats.filter((c) => c.own) })); codes.set(cheats.filter((c) => c.on).map((c) => c.code)); };

  /* ----- running ----- */
  let paused = true, started = false, still = false, speed = 1, acc = 0, last = 0, cost = 2, sinceState = 0, saved = '', nextSave = 0, beat = 0, pace = 1, settling = false;
  const keys = [new Set<Action>(), new Set<Action>()], fingers = new Map<number, { dpad: boolean; mask: number }>(), padMask = [0, 0], latched = [0, 0]; let padHot: Hotkey[] = [], backHeld = false;
  const held = (p: 0 | 1) => { let k = maskOf(keys[p]) | padMask[p]; if (!p) for (const f of fingers.values()) k |= f.mask; return k; }, hot = (h: Hotkey) => keys[0].has(h) || keys[1].has(h) || padHot.includes(h);
  // Rewind: a ring of states within a memory budget; big states are taken less often instead of keeping less history.
  const probe = attempt(() => m.saveState().length, 0), budget = ((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4) >= 4 ? 64e6 : 32e6, slots = probe ? Math.max(8, Math.min(240, Math.floor(budget / probe))) : 0, every = slots ? Math.max(6, Math.ceil(1200 / slots)) : 0, ring: Uint8Array[] = [];
  const seen = () => tint(m.picture(), palette), draw = () => { screen.draw(seen()); if (clip) clip.g.drawImage(screen.canvas, 0, 0, clip.g.canvas.width, clip.g.canvas.height); };
  const input = () => { const t = maskOf(controls.turbo); for (const p of two ? [0, 1] as const : [0] as const) { const now = held(p); m.pad((t ? turboMask(now, t, beat) : now) | latched[p], p); latched[p] = 0; } beat++; codes.tick(); };
  const step = (n: number, s: number) => {
    const t = performance.now(); if (s !== pace) { pace = s; sound.cut(); } input(); m.run(n, true, !sound.muted); draw(); sound.push(m.audio(), m.rate, s);
    cost += ((performance.now() - t) / n - cost) * 0.1;
    if (every && (sinceState += n) >= every) { sinceState = 0; ring.push(m.saveState()); if (ring.length > slots) ring.shift(); }
  };
  const tick = (now: number) => {
    requestAnimationFrame(tick); const dt = Math.min(now - last, 100); last = now; gamepads(); if (paused) return;
    if (clip && (clip.ms += dt) >= CLIP_LIMIT) stopClip(); else if (clip) clip.show();
    if (every && (backHeld || hot('rewind'))) { sound.cut(); acc += dt; if (acc > 45) { acc = 0; const s = ring.pop(); if (s) { m.loadState(s); m.pad(0); m.run(1); draw(); } } return; }
    const s = hot('fast') ? 4 : speed, f = dt * m.fps * s / 1000, r = Math.round(f); acc += r && Math.abs(f - r) < 0.02 * s ? r : f; // a 60 Hz screen and a 59.7 Hz console stay in step; sound absorbs the 0.4 %
    let n = Math.floor(acc); if (n < 1) return; acc -= n; n = Math.min(n, Math.max(1, Math.floor(30 / cost))); step(n, s);
    if (now > nextSave) { nextSave = now + 2000; keepBattery(); }
  };
  const keepBattery = () => { const d = m.save(); if (!d) return; const h = fingerprint(d); if (saved && h !== saved) { store.set('sram', toBase64(d)); hand('save', d); } saved = h; };
  /** In the studio, saves become project files. */
  const hand = (kind: 'save' | 'state', d: Uint8Array) => { if (meta.studio) attempt(() => { const c = d.slice(); parent.postMessage({ __pf: 'pf-bridge-v3', type: 'emu-save', kind, game: meta.studio, data: c.buffer }, '*', [c.buffer]); }, undefined); };
  const pause = () => { paused = true; fingers.clear(); keys[0].clear(); keys[1].clear(); backHeld = false; back.classList.remove('on'); sound.cut(); if (clip?.r.state === 'recording') clip.r.pause(); light(); };
  const resume = () => { if (!started) return; still = false; sound.start(); acc = 0; last = performance.now(); paused = false; if (clip?.r.state === 'paused') clip.r.resume(); showBar(); };
  /** Stops the game but keeps the picture, to look around or go frame by frame. */
  const hold = () => { if (!started) return; pause(); still = true; showBar(); say(`Paused. "Next frame" shows one frame at a time.`); };
  const advance = () => { if (!still) return hold(); input(); m.run(1); draw(); };

  /* ----- saved states ----- */
  const index = readIndex(store.get('slots')); let slot = Math.min(SLOTS - 1, Math.max(0, Number(store.get('slot-now')) || 0)), undo: { label: string; run: () => void } | null = null;
  const before = store.get('slot'); if (before && !index[0]) { index[0] = { t: 0, pic: '' }; if (store.set('s0', before) && store.set('slots', JSON.stringify(index))) store.drop('slot'); } // the single slot of earlier versions
  const pack = async (s: Uint8Array) => toBase64(await gzip(s)), unpack = async (t: string | null) => (t ? gunzip(fromBase64(t)) : null);
  const thumb = () => { const p = flat(seen()), c = document.createElement('canvas'); c.width = 144; c.height = Math.round(144 / Math.max(0.5, Math.min(3, ratio('real', p.width, p.height, m.aspect, sys.id, 1)))); c.getContext('2d')!.drawImage(p, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); };
  const putSlots = () => store.set('slots', JSON.stringify(index));
  const ONLY = ' This page may not store it, so it is gone when you close the page. Use "Export all saves" to keep it.';
  const saveSlot = async (n: number) => {
    const s = m.saveState(), data = await pack(s), was = index[n], wasData = store.get('s' + n);
    undo = was && wasData ? { label: 'Undo overwrite of slot ' + (n + 1), run: () => { index[n] = was; store.set('s' + n, wasData); putSlots(); say('Slot ' + (n + 1) + ' is back as it was.'); } } : null;
    index[n] = { t: Date.now(), pic: thumb() }; slot = n; store.set('slot-now', String(n)); const ok = store.set('s' + n, data) && putSlots(); hand('state', s);
    say('State saved in slot ' + (n + 1) + '.' + (ok ? '' : ONLY)); return ok;
  };
  const loadSlot = async (n: number) => {
    const s = await unpack(store.get('s' + n)); if (!s) return false; const now = m.saveState(); if (!m.loadState(s)) throw new Error('That state was made by another version of the emulator and cannot be loaded.');
    undo = { label: 'Undo load', run: () => { m.loadState(now); draw(); say('Back to where you were.'); } }; ring.push(now); slot = n; store.set('slot-now', String(n)); m.pad(0); return true;
  };
  const exportSaves = () => { const d = m.save(); return packSaves({ game, title: meta.title, sram: d ? toBase64(d) : '', slots: index.flatMap((i, n) => { const data = store.get('s' + n); return i && data ? [{ n, ...i, data }] : []; }) }); };
  const importSaves = (text: string) => {
    const b = unpackSaves(text, game), now = m.saveState(), d = m.save(), was = index.map((i, n) => [i, store.get('s' + n)] as const); let ok = true;
    for (const s of b.slots) { index[s.n] = { t: s.t, pic: s.pic }; ok = store.set('s' + s.n, s.data) && ok; } ok = putSlots() && ok;
    if (b.sram && m.loadSave(fromBase64(b.sram))) { ok = store.set('sram', b.sram) && ok; m.reset(); }
    undo = { label: 'Undo import', run: () => { was.forEach(([i, t], n) => { index[n] = i; if (i && t) store.set('s' + n, t); else store.drop('s' + n); }); putSlots(); if (d) { m.loadSave(d); store.set('sram', toBase64(d)); } m.loadState(now); draw(); say('Your saves are back as they were.'); } };
    say('Saves imported: ' + (b.slots.length ? b.slots.length + (b.slots.length > 1 ? ' states' : ' state') : 'the game\u2019s own save') + '.' + (ok ? '' : ONLY));
  };

  /* ----- touch buttons ----- */
  const touch = (on: boolean) => { const v = on ? 'on' : 'off'; if (root.dataset.touch !== v) { root.dataset.touch = v; screen.fit(); place(); } };
  const button = (b: CoreButton, id?: string) => el('button', { type: 'button', tabIndex: -1, 'data-b': b.pad, 'aria-label': b.label + ' button', ...(id ? { id } : {}) }, b.label);
  const face = el('div', { id: 'pp-face' }), n = sys.face.length;
  // Two buttons sit on a slant, three on an arc, four in a diamond, as on the real pads.
  const spots = n === 1 ? [[46, 46]] : n === 2 ? [[8, 72], [84, 22]] : n === 3 ? [[-34, 84], [30, 50], [92, 14]] : [[0, 46], [46, 92], [46, 0], [92, 46]];
  sys.face.forEach((b, i) => { const e = button(b); e.style.left = spots[i][0] / 1.54 + '%'; e.style.top = spots[i][1] / 1.54 + '%'; if (b.label.length > 2) e.style.fontSize = '16px'; face.append(e); });
  const dpad = el('div', { id: 'pp-dpad' }); const arm = (d: string, r: number) => `<g transform="rotate(${r} 50 50)"><path data-d="${d}" d="M35 6a5 5 0 0 1 5-5h20a5 5 0 0 1 5 5v29L50 50 35 35z"/><path class="t" d="M50 11l7 10H43z"/></g>`;
  dpad.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">${arm('up', 0) + arm('right', 90) + arm('down', 180) + arm('left', 270)}</svg>`;
  const small = sys.small.map((b) => button(b)), shoulder = sys.shoulder.map((b) => button(b, 'pp-' + b.pad));
  const pad = el('div', { id: 'pp-pad', role: 'group', 'aria-label': 'Touch controls', className: sys.shoulder.length ? 'lr' : '' }, dpad, face, el('div', { id: 'pp-small' }, ...small), ...shoulder); root.insertBefore(pad, $('pp-start'));
  const light = () => { const k = held(0); pad.querySelectorAll<HTMLElement>('[data-b]').forEach((e) => e.classList.toggle('on', !!(k & maskOf([e.dataset.b!])))); dpad.querySelectorAll<SVGElement>('[data-d]').forEach((e) => e.classList.toggle('on', !!(k & maskOf([e.dataset.d!])))); };
  /** The pieces that can be moved on their own, and where the player put them. */
  const pieces: [string, HTMLElement, string][] = [['dpad', dpad, 'Direction pad'], ['face', face, 'Action buttons'], ...[...sys.small, ...sys.shoulder].map((b, i): [string, HTMLElement, string] => [b.pad, [...small, ...shoulder][i], b.label + ' button'])];
  const moves = () => touching[innerWidth > innerHeight ? 'sideways' : 'upright'];
  const place = () => {
    root.style.setProperty('--s', String(touching.size / 100)); pad.style.opacity = String(moving ? 1 : touching.opacity / 100); pad.classList.toggle('lefty', touching.lefty);
    for (const [, e] of pieces) e.style.transform = ''; const area = pad.getBoundingClientRect(), mine = moves(); if (!area.width) return;
    for (const [id, e] of pieces) if (mine[id]) { const [x, y] = clampMove(e.getBoundingClientRect(), area, mine[id][0] * area.width, mine[id][1] * area.height); e.style.transform = `translate(${x}px,${y}px)`; }
  };
  const shift = (id: string, dx: number, dy: number) => { const a = pad.getBoundingClientRect(), e = pieces.find((p) => p[0] === id)![1], now = e.getBoundingClientRect(); e.style.transform = ''; const home = e.getBoundingClientRect(), [x, y] = clampMove(home, a, now.left - home.left + dx, now.top - home.top + dy); moves()[id] = [x / a.width, y / a.height]; e.style.transform = `translate(${x}px,${y}px)`; };
  let moving = false; const drags = new Map<number, { id: string; x: number; y: number }>();
  const arrange = (on: boolean) => { moving = on; drags.clear(); root.classList.toggle('moving', on); for (const [, e, label] of pieces) { e.tabIndex = on ? 0 : -1; if (e === dpad || e === face) { if (on) { e.setAttribute('role', 'button'); e.setAttribute('aria-label', label); } else { e.removeAttribute('role'); e.removeAttribute('aria-label'); e.removeAttribute('tabindex'); } } } if (on) { touch(true); pause(); showBar(); say('Drag the buttons where you want them.'); } else { keep(); resume(); } place(); };
  pad.addEventListener('keydown', (e) => { const d = ({ ArrowUp: [0, -8], ArrowDown: [0, 8], ArrowLeft: [-8, 0], ArrowRight: [8, 0] } as Record<string, number[]>)[e.key], p = pieces.find((x) => x[1] === e.target); if (moving && d && p) { e.preventDefault(); e.stopPropagation(); shift(p[0], d[0], d[1]); } });
  const boxOf = (e: Element): Box => e.getBoundingClientRect();
  const track = (e: PointerEvent, first: boolean) => {
    if (moving) {
      if (first) { const id = hits(e.clientX, e.clientY, pieces.map(([id, x]) => ({ id, box: boxOf(x) })), 4).pop(); if (id) drags.set(e.pointerId, { id, x: e.clientX, y: e.clientY }); return; }
      const d = drags.get(e.pointerId); if (d) { shift(d.id, e.clientX - d.x, e.clientY - d.y); d.x = e.clientX; d.y = e.clientY; } return;
    }
    let f = fingers.get(e.pointerId); const d = boxOf(dpad), dx = e.clientX - d.left - d.width / 2, dy = e.clientY - d.top - d.height / 2;
    if (!f) { if (!first) return; f = { dpad: Math.max(Math.abs(dx), Math.abs(dy)) < d.width * 0.62, mask: 0 }; fingers.set(e.pointerId, f); }
    const k = maskOf(f.dpad ? dirsAt(dx, dy, d.width) : hits(e.clientX, e.clientY, [...pad.querySelectorAll<HTMLElement>('[data-b]')].map((b) => ({ id: b.dataset.b!, box: boxOf(b) }))));
    const fresh = k & ~f.mask; if (fresh) { latched[0] |= fresh; if (touching.buzz) attempt(() => navigator.vibrate?.(8), false); } if (k !== f.mask) { f.mask = k; light(); }
  };
  const wake = () => { if (started && !paused && (!sound.ctx || sound.silent)) sound.start(); };
  root.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touch(true); if (started && !paused) sound.start(); }, true);
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); attempt(() => pad.setPointerCapture(e.pointerId), undefined); track(e, true); });
  pad.addEventListener('pointermove', (e) => track(e, false));
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(t, (e) => { fingers.delete(e.pointerId); drags.delete(e.pointerId); light(); });
  for (const t of ['contextmenu', 'dblclick', 'gesturestart']) root.addEventListener(t, (e) => { if (!(e.target as HTMLElement).matches('input,textarea,pre')) e.preventDefault(); }); // text can still be pasted into the cheat box

  /* ----- keyboard and gamepads ----- */
  /** Waiting for the key or gamepad button that a control should get. */
  let capture: { set: SetId; action: Action; resting: Map<number, string[]> } | null = null;
  const press = (a: Action) => { if (a === 'menu') openMenu(); else if (a === 'pause') { if (still) resume(); else hold(); } else if (a === 'step') advance(); };
  addEventListener('keydown', (e) => {
    if (capture) { if (e.key === 'Tab') { stopCapture(); return; } e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') stopCapture(); else if (capture.set !== 'pad' && e.code && !e.repeat) take(e.code); return; }
    if (!started || menu.hasAttribute('open') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (moving) { if (e.key === 'Escape') { e.preventDefault(); arrange(false); } return; }
    if (still && (e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).closest?.('button')) return; // Next frame and Continue by keyboard
    const acts = actionsFor(controls, e.code); if (!acts.length) return; e.preventDefault();
    for (const [p, a] of acts) { if (a === 'step') { press(a); continue; } if (e.repeat) continue; if ((HOTKEYS as string[]).includes(a) && a !== 'rewind' && a !== 'fast') { press(a); continue; } keys[p].add(a); latched[p] |= maskOf([a]); touch(false); } wake();
  }, true);
  addEventListener('keyup', (e) => { for (const [p, a] of actionsFor(controls, e.code)) keys[p].delete(a); });
  addEventListener('blur', () => { keys[0].clear(); keys[1].clear(); backHeld = false; });
  const gamepads = () => {
    const now = [0, 0], hotNow: Hotkey[] = []; let nth = 0;
    for (const g of attempt(() => Array.from(navigator.getGamepads?.() || []), [])) if (g?.connected) {
      const list = padInputs(g), p = padPlayer(controls, nth++, two);
      if (capture?.set === 'pad') { const rest = capture.resting.get(g.index) || [], fresh = list.find((c) => !rest.includes(c)); capture.resting.set(g.index, rest.filter((c) => list.includes(c))); if (fresh) { take(fresh); settling = true; } continue; }
      const r = readPad(controls.sets.pad, list); now[p] |= r.mask; hotNow.push(...r.hot);
    }
    if (settling) { if (now[0] | now[1] || hotNow.length) return; settling = false; } // the press that set a control does nothing else
    const fresh = hotNow.filter((h) => !padHot.includes(h)); padHot = hotNow;
    if (menu.hasAttribute('open')) { if (fresh.includes('menu')) closeMenu(); } else if (!moving) for (const h of fresh) if (h !== 'rewind' && h !== 'fast') press(h);
    for (const p of [0, 1]) { if (now[p] & ~padMask[p]) { latched[p] |= now[p] & ~padMask[p]; if (!paused) touch(false); } padMask[p] = now[p]; } if (paused) latched[0] = latched[1] = 0;
  };
  const padCount = () => attempt(() => Array.from(navigator.getGamepads?.() || []).filter((g) => g?.connected).length, 0);
  addEventListener('gamepadconnected', (e) => { const nth = padCount() - 1; say(padName(e.gamepad.id) + ' connected' + (two ? ', player ' + (padPlayer(controls, Math.max(0, nth), two) + 1) : '') + '.'); });
  addEventListener('gamepaddisconnected', (e) => { padMask[0] = padMask[1] = 0; say(padName(e.gamepad.id) + ' disconnected.'); });

  /* ----- clips ----- */
  const canClip = typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype) ? null : clipType((t) => MediaRecorder.isTypeSupported(t));
  let clip: { r: MediaRecorder; g: CanvasRenderingContext2D; ms: number; show(): void } | null = null;
  const stopClip = () => { if (clip && clip.r.state !== 'inactive') clip.r.stop(); };
  const startClip = () => {
    // Drawn to a canvas of its own, so turning the phone or resizing the window never breaks the file. Video needs even sizes.
    const k = Math.min(1, 1280 / Math.max(screen.canvas.width, screen.canvas.height)), c = document.createElement('canvas'), even = (v: number) => Math.max(2, Math.round(v * k / 2) * 2); c.width = even(screen.canvas.width); c.height = even(screen.canvas.height);
    const g = c.getContext('2d', { alpha: false })!; sound.start(); const video = c.captureStream(60), tap = sound.tap(), parts: Blob[] = [];
    const r = new MediaRecorder(new MediaStream([...video.getVideoTracks(), ...(tap ? tap.stream.getAudioTracks() : [])]), { mimeType: canClip!, videoBitsPerSecond: 6e6 });
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    r.onstop = () => { clip = null; video.getTracks().forEach((t) => t.stop()); tap?.end(); showBar(); if (parts.length) download(parts, base + clipExt(canClip!), canClip!.split(';')[0]); else say('The clip came out empty. Try again.'); };
    let shown = ''; clip = { r, g, ms: 0, show: () => { const t = 'Stop ' + clock(clip!.ms); if (t !== shown) { shown = t; rec.textContent = t; } } }; r.start(1000); draw(); clip.show();
  };

  /* ----- menu ----- */
  const download = (data: BlobPart[], name: string, type: string) => { const a = el('a', { href: URL.createObjectURL(new Blob(data, { type })), download: name }) as HTMLAnchorElement; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); say('Saved ' + name + '. If nothing arrived, this page blocks downloads.'); };
  const act = (label: string, f: () => unknown, cls = '', more: Record<string, unknown> = {}) => el('button', { type: 'button', className: cls, ...more, onclick: () => { void (async () => { try { await f(); } catch (e) { say(e instanceof Error ? e.message : 'That did not work.'); } })(); } }, label);
  const pick = <T,>(label: string, list: [T, string][], now: () => T, set: (v: T) => void, cls = 'seg') => { const box = el('div', { className: cls, role: 'group', 'aria-label': label }), paint = () => [...box.children].forEach((c, i) => c.setAttribute('aria-pressed', String(list[i][0] === now()))); for (const [v, t] of list) box.append(act(t, () => { set(v); paint(); })); paint(); return box; };
  const flip = (label: string, now: () => boolean, set: (v: boolean) => void) => { const b = act(label, () => { set(!now()); b.setAttribute('aria-pressed', String(now())); }); b.setAttribute('aria-pressed', String(now())); return b; };
  const slide = (label: string, min: number, max: number, now: number, set: (v: number) => void) => el('label', { className: 'row' }, el('span', {}, label), el('input', { type: 'range', min: String(min), max: String(max), step: '5', value: String(now), 'aria-label': label, oninput: (e: Event) => set(+(e.target as HTMLInputElement).value) }));
  const fold = (title: string, ...kids: (Node | string)[]) => el('details', {}, el('summary', {}, title), ...kids), h3 = (t: string) => el('h3', {}, t);
  const base = meta.romName.replace(/\.[^.]+$/, '') || 'game';
  const volume = el('input', { type: 'range', min: '0', max: '100', value: String(Math.round(sound.volume * 100)), 'aria-label': 'Volume', oninput: (e: Event) => { sound.volume = +(e.target as HTMLInputElement).value / 100; sound.level(); keep(); } });
  const mute = act(sound.muted ? 'Sound on' : 'Mute', () => { sound.muted = !sound.muted; mute.textContent = sound.muted ? 'Sound on' : 'Mute'; sound.level(); keep(); });
  const file = el('input', { type: 'file', hidden: true, onchange: () => { void (async () => {
    const i = file as HTMLInputElement, f = i.files?.[0]; if (!f) return; i.value = '';
    try {
      if (/\.json$/i.test(f.name)) { importSaves(await f.text()); paintSlots(); return; }
      const d = new Uint8Array(await f.arrayBuffer()), now = m.saveState(), mine = m.save(), state = /\.state$/i.test(f.name), ok = state ? m.loadState(d) : m.loadSave(d); if (!ok) throw new Error('This game cannot use that file.');
      if (!state) { store.set('sram', toBase64(d)); m.reset(); } undo = { label: 'Undo import', run: () => { if (mine && !state) { m.loadSave(mine); store.set('sram', toBase64(mine)); } m.loadState(now); draw(); say('Back to where you were.'); } };
      closeMenu(); say('Save file loaded.');
    } catch (e) { say(e instanceof Error ? e.message : 'That file could not be read.'); }
  })(); } });
  const canFull = attempt(() => document.fullscreenEnabled, false), lastingNote = el('p', {}, '');

  const slotList = el('div', { className: 'slots' }), undoRow = el('div', { className: 'grid' });
  const paintSlots = () => {
    slotList.replaceChildren(...index.map((i, n) => {
      const name = 'Slot ' + (n + 1), save = act('Save', async () => { await saveSlot(n); paintSlots(); (slotList.children[n].querySelector('button') as HTMLElement).focus(); }, '', { 'aria-label': 'Save to slot ' + (n + 1) }), get = act('Load', async () => { if (await loadSlot(n)) { closeMenu(true); say('State loaded from slot ' + (n + 1) + '.'); } }, '', { 'aria-label': 'Load slot ' + (n + 1), disabled: !i });
      return el('div', { className: 'slot', role: 'group', 'aria-label': name }, i?.pic ? el('img', { src: i.pic, alt: '' }) : el('span', { className: 'none' }), el('div', {}, el('b', {}, name), el('span', {}, i ? (i.t ? when(i.t) : 'Earlier save') : 'Empty')), save, get);
    }));
    undoRow.replaceChildren(...(undo ? [act(undo.label, () => { const u = undo; undo = null; u?.run(); paintSlots(); })] : [])); undoRow.hidden = !undo;
  };

  const cheatList = el('div', { className: 'grid' }), nameBox = el('input', { type: 'text', maxLength: 60, autocomplete: 'off' }) as HTMLInputElement, codeBox = el('textarea', { rows: 2, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, 'aria-describedby': 'pp-hint' }) as HTMLTextAreaElement;
  const paintCheats = () => cheatList.replaceChildren(...cheats.flatMap((c) => { const t = flip(c.name, () => c.on, (v) => { c.on = v; try { cheat(); } catch (e) { c.on = false; attempt(cheat, undefined); throw e; } finally { t.setAttribute('aria-pressed', String(c.on)); } }); return c.own ? [el('div', { className: 'row' }, t, act('Remove', () => { cheats.splice(cheats.indexOf(c), 1); attempt(cheat, undefined); paintCheats(); say(c.name + ' removed.'); codeBox.focus(); }, '', { 'aria-label': 'Remove ' + c.name }))] : [t]; }));
  const addCheat = () => { const code = codeBox.value.trim(); readCode(sys.id, code); const c: Cheat = { name: nameBox.value.trim() || code.split('\n')[0].slice(0, 30), code, on: true, own: true }; cheats.push(c); try { cheat(); } catch (e) { cheats.pop(); attempt(cheat, undefined); throw e; } nameBox.value = codeBox.value = ''; paintCheats(); say(c.name + ' added and switched on.'); };

  /* controls: one row for each button, with the key or gamepad button it has */
  let set: SetId = 'solo'; const psx = sys.id === 'psx', names: [Action, string][] = [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'], ...[...sys.face, ...sys.shoulder, ...(psx ? [{ pad: 'l2', label: 'L2' }, { pad: 'r2', label: 'R2' }] as CoreButton[] : []), ...sys.small].map((b): [Action, string] => [b.pad, b.label]), ['rewind', 'Rewind (hold)'], ['fast', 'Fast forward (hold)'], ['pause', 'Pause the game'], ['step', 'Next frame'], ['menu', 'Menu']];
  const wordOf = (a: Action) => names.find((n) => n[0] === a)?.[1].replace(' (hold)', '') || a, turboable = [...sys.face, ...sys.shoulder].map((b) => b.pad as Action), rows = el('tbody'), which = el('div');
  const paintKeys = (focus?: Action) => {
    which.replaceChildren(pick<SetId>('Set controls for', controls.players === 'split' ? [['left', 'Player 1 keys'], ['right', 'Player 2 keys'], ['pad', 'Gamepad']] : [['solo', 'Keyboard'], ['pad', 'Gamepad']], () => set, (v) => { stopCapture(); set = v; paintKeys(); }));
    rows.replaceChildren(...names.filter(([a]) => set !== 'right' || !(HOTKEYS as string[]).includes(a)).map(([a, label]) => {
      const list = controls.sets[set][a] || [], waiting = capture?.action === a && capture.set === set, shared = [...new Set(list.flatMap((c) => conflicts(controls, set, a, c)).map((x) => wordOf(x.action)))];
      const b = act(waiting ? (set === 'pad' ? 'Press a gamepad button' : 'Press a key') : list.map(inputName).join(' or ') || 'Not set', () => { capture = { set, action: a, resting: new Map(attempt(() => Array.from(navigator.getGamepads?.() || []), []).flatMap((g) => (g ? [[g.index, padInputs(g)] as [number, string[]]] : []))) }; paintKeys(a); say(set === 'pad' ? 'Press a gamepad button for ' + wordOf(a) + '. Escape cancels.' : 'Press a key for ' + wordOf(a) + '. Escape cancels.'); }, waiting ? 'main' : '', { 'data-a': a }); b.setAttribute('aria-label', label + ': ' + b.textContent);
      return el('tr', {}, el('th', { scope: 'row' }, label, ...(shared.length ? [el('small', {}, 'Also used for ' + shared.join(', '))] : [])), el('td', {}, b), el('td', {}, ...(turboable.includes(a) ? [act('Turbo', () => { const t = a as Controls['turbo'][number]; controls = { ...controls, turbo: controls.turbo.includes(t) ? controls.turbo.filter((x) => x !== t) : [...controls.turbo, t] }; keep(); paintKeys(); (rows.querySelector(`[data-t=${a}]`) as HTMLElement).focus(); }, '', { 'data-t': a, 'aria-label': 'Turbo for ' + label, 'aria-pressed': String((controls.turbo as Action[]).includes(a)) })] : [])));
    }));
    if (focus) (rows.querySelector(`[data-a=${focus}]`) as HTMLElement | null)?.focus();
  };
  const take = (code: string) => { const c = capture!; capture = null; const clash = conflicts(controls, c.set, c.action, code); controls = bind(controls, c.set, c.action, code); keep(); paintKeys(c.action); say(wordOf(c.action) + ' is now ' + inputName(code) + '.' + (clash.length ? ' It is also used for ' + clash.map((x) => wordOf(x.action)).join(', ') + '.' : '')); };
  const stopCapture = () => { if (!capture) return; const a = capture.action; capture = null; paintKeys(a); said.textContent = ''; };
  const usual = () => { set = controls.players === 'split' ? 'left' : 'solo'; };

  const buzzes = 'vibrate' in navigator, fingersToo = navigator.maxTouchPoints > 0, touchBox = el('div'), paintTouch = () => touchBox.replaceChildren(
    slide('Size', 70, 130, touching.size, (v) => { touching.size = v; refit(); keep(); }), slide('Opacity', 20, 100, touching.opacity, (v) => { touching.opacity = v; place(); keep(); }),
    el('div', { className: 'grid' }, flip('Swap left and right', () => touching.lefty, (v) => { touching.lefty = v; place(); keep(); }), ...(buzzes ? [flip('Vibrate on touch', () => touching.buzz, (v) => { touching.buzz = v; keep(); })] : []),
      act('Move the buttons', () => { closeMenu(); arrange(true); }), act('Reset touch buttons', () => { touching = defaultTouch(); refit(); keep(); paintTouch(); say('Touch buttons are back to normal.'); })));
  usual(); paintKeys(); paintTouch(); paintCheats(); paintSlots();

  const menu = el('dialog', { id: 'pp-menu', 'aria-label': 'Game menu' },
    el('div', { id: 'pp-top' }, el('header', {}, el('h2', {}, meta.title), act('Resume', () => closeMenu(true), 'main')), said),
    el('div', { className: 'grid' },
      act('Save state', async () => { await saveSlot(slot); closeMenu(); say(said.textContent!); }), act('Load state', async () => { const ok = await loadSlot(slot); closeMenu(ok); say(ok ? 'State loaded from slot ' + (slot + 1) + '.' : 'No saved state yet.'); }),
      act('Screenshot', () => { flat(seen()).toBlob((b) => b && download([b], base + '.png', 'image/png')); closeMenu(); }), ...(canClip ? [act('Record a clip', () => { closeMenu(true); if (!clip) startClip(); showBar(); })] : []),
      ...(canFull ? [act('Full screen', async () => { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); closeMenu(); })] : []),
      act('Pause and step', () => { closeMenu(); hold(); }), act('Restart game', () => { const now = m.saveState(); undo = { label: 'Undo restart', run: () => { m.loadState(now); draw(); say('Back to where you were.'); } }; m.reset(); attempt(cheat, undefined); ring.length = 0; closeMenu(true); say('Restarted.'); })),
    fold('Saved states', slotList, undoRow, el('div', { className: 'grid' }, act('Export all saves', () => download([exportSaves()], base + '-saves.json', 'application/json')), act('Export save file', () => { const d = m.save(); download([(d || m.saveState()) as BlobPart], base + (d ? '.sav' : '.state'), 'application/octet-stream'); }), act('Import save file', () => file.click())), lastingNote, file),
    h3('Speed'), pick('Speed', [[0.5, '0.5x'], [1, '1x'], [2, '2x'], [4, '4x']], () => speed, (v) => { speed = v; }),
    h3('Picture'), pick('Picture filter', FILTERS.map((f): [FilterId, string] => [f.id, f.name]), () => screen.filter, (v) => { screen.use(v); draw(); keep(); }),
    h3('Shape'), pick<Shape>('Picture shape', [['real', 'Original'], ['square', 'Square pixels'], ['fill', 'Fill']], () => screen.shape, (v) => { screen.shape = v; refit(); keep(); }), el('div', { className: 'grid' }, flip('Whole steps only', () => screen.whole, (v) => { screen.whole = v; refit(); keep(); })),
    ...(mono ? [h3('Colours'), pick('Colours', [['', 'Grey'], ...PALETTES.map((p): [string, string] => [p.id, p.name])], () => palette, (v) => { palette = v; draw(); keep(); }, 'grid')] : []),
    h3('Sound'), el('div', { className: 'row' }, mute, volume),
    fold('Cheats', cheatList, el('label', {}, 'Name', nameBox), el('label', {}, 'Code', codeBox), el('p', { id: 'pp-hint' }, codeHint(sys.id)), act('Add cheat', addCheat)),
    fold('Controls', ...(two ? [h3('Players'), pick<Players>('Players', [['auto', 'Automatic'], ['split', 'Share the keyboard'], ['mixed', 'Keyboard and gamepad']], () => controls.players, (v) => { controls = { ...controls, players: v }; usual(); stopCapture(); paintKeys(); keep(); }, 'grid'), el('p', {}, 'Automatic: the first gamepad plays with the keyboard as player 1, a second gamepad is player 2.')] : []),
      which, el('table', {}, rows), el('div', { className: 'grid' }, act('Reset controls', () => { controls = defaultControls(); usual(); stopCapture(); paintKeys(); keep(); say('Controls are back to normal.'); })), el('p', {}, 'Turbo presses a button again and again while you hold it. These settings are used for every ' + sys.name + ' game on this device.')),
    ...(fingersToo ? [fold('Touch buttons', touchBox)] : []),
    fold('Credits and licences', el('p', {}, 'Made with PocketStudio. The emulator inside this file is open source; its licence follows.'), el('pre', { tabIndex: 0 }, meta.licence))) as HTMLDialogElement;
  root.append(menu);
  const openMenu = () => { if (menu.hasAttribute('open')) return; pause(); said.textContent = ''; paintSlots(); lastingNote.textContent = lasting ? 'Progress is kept on this device.' : 'This page may not store anything, so progress is lost when you close it. Export all saves to keep them.'; if (menu.showModal) menu.showModal(); else menu.setAttribute('open', ''); (menu.querySelector('header button') as HTMLElement).focus(); };
  /** Goes back to the game; one that was paused by hand stays paused unless told to go on. */
  const closeMenu = (go = false) => { if (!menu.hasAttribute('open')) return; stopCapture(); if (menu.close) menu.close(); else menu.removeAttribute('open'); (document.activeElement as HTMLElement | null)?.blur?.(); draw(); if (go || !still) resume(); else showBar(); };
  menu.addEventListener('cancel', (e) => { e.preventDefault(); if (capture) stopCapture(); else closeMenu(); }); menu.addEventListener('click', (e) => { if (e.target === menu) closeMenu(); });
  // Tab stays inside the menu, also where the browser has no real dialogs.
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.showModal) { e.preventDefault(); closeMenu(); } if (e.key !== 'Tab') return;
    const list = [...menu.querySelectorAll<HTMLElement>('button,input,textarea,summary,[tabindex="0"]')].filter((x) => (x.checkVisibility ? x.checkVisibility() : x.getClientRects().length) && !(x as HTMLButtonElement).disabled), end = e.shiftKey ? list[0] : list[list.length - 1];
    if (document.activeElement === end || !menu.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? list[list.length - 1] : list[0]).focus(); }
  });

  /* ----- the bar above the game ----- */
  const back = el('button', { type: 'button', 'aria-label': 'Rewind, hold down' }, '\u25C0\u25C0 Rewind'), nextFrame = act('Next frame', advance), go = act('Continue', () => (moving ? arrange(false) : resume())), home = act('Reset', () => { for (const [id] of pieces) delete moves()[id]; place(); }, '', { 'aria-label': 'Reset button places' }), rec = act('Stop', stopClip, 'rec', { 'aria-label': 'Stop recording' }), menuButton = act('Menu', openMenu);
  const bar = el('div', { id: 'pp-bar' }, back, el('div', { className: 'group' }, home, nextFrame, go, rec), menuButton);
  const showBar = () => { back.hidden = !every || still || moving; home.hidden = !moving; nextFrame.hidden = !still || moving; go.hidden = !still && !moving; go.textContent = moving ? 'Done' : 'Continue'; rec.hidden = !clip; menuButton.hidden = moving; };
  back.addEventListener('pointerdown', () => { backHeld = true; back.classList.add('on'); }); for (const t of ['pointerup', 'pointercancel', 'pointerleave']) back.addEventListener(t, () => { backHeld = false; back.classList.remove('on'); });
  showBar(); root.prepend(bar);

  /* ----- start screen ----- */
  const poster = $<HTMLImageElement>('pp-poster');
  if (poster.hidden && probe && !meta.autoplay) { const s = m.saveState(); m.run(150); poster.src = flat(seen()).toDataURL(); poster.hidden = false; m.loadState(s); } // no cover given: show the game itself
  const readAuto = async () => { const s = await unpack(store.get('auto')); return !!s && m.loadState(s); };
  const begin = async (fresh: boolean) => {
    if (started) return; sound.start(); if (firstState) { if (!m.loadState(firstState)) console.warn('The saved state was made by another emulator, so the game starts from the beginning.'); } else if (!fresh) await readAuto().catch(() => false);
    started = true; $('pp-start').hidden = true; screen.forget(); touch(matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0); place(); attempt(cheat, undefined); resume(); requestAnimationFrame(tick); const on = cheats.filter((c) => c.on).length; if (on) say(on === 1 ? '1 cheat is on.' : on + ' cheats are on.');
  };
  const again = !!store.get('auto'); play.textContent = again ? 'Continue' : 'Play'; over.hidden = !again; play.disabled = false; play.onclick = () => void begin(false); over.onclick = () => void begin(true);
  const askSound = () => setTimeout(() => { if (sound.silent && !paused) say('Tap the game for sound'); }, 500);
  const keepAuto = () => { if (!started) return; keepBattery(); const s = attempt(() => m.saveState(), null); if (s) void pack(s).then((t) => store.set('auto', t)).catch(() => undefined); };
  let away = false; // hidden while it was running, so it should run again
  document.addEventListener('visibilitychange', () => { if (!started) return; if (document.hidden) { away = !paused; if (away) pause(); keepAuto(); } else if (away) { away = false; resume(); askSound(); } });
  addEventListener('pagehide', () => { if (started) keepBattery(); }); addEventListener('focus', wake);
  note.textContent = '';
  if (meta.autoplay) void begin(true).then(() => { console.log('Game started: ' + sys.name); askSound(); });
  return { m, pause, resume, draw, running: () => started && !paused, hold };
}

type Player = Awaited<ReturnType<typeof boot>>;
let live: Player | null = null;
const need = (): Player => { if (!live) throw new Error('The game is still loading: wait for PocketPlayer.ready.'); return live; };
const ready = boot().then((p) => { live = p; }, (e: unknown) => {
  const b = $<HTMLButtonElement>('pp-play'), t = $('pp-note'); t.className = 'bad'; t.textContent = 'This game could not start: ' + (e instanceof Error ? e.message : String(e)); b.textContent = 'Try again'; b.disabled = false; b.onclick = () => location.reload(); throw e;
});
ready.catch(() => undefined);
/** For tests and AI agents: drives the game without a person. */
(window as unknown as { PocketPlayer: unknown }).PocketPlayer = {
  ready, get machine() { return live?.m; }, pause: () => need().pause(), resume: () => need().resume(),
  run: (frames = 1) => { const p = need(); p.m.run(frames); p.draw(); },
  get running() { return !!live?.running(); },
  press: (names: string[], frames = 6) => { const p = need(); p.m.pad(maskOf(names)); p.m.run(frames); p.m.pad(0); p.draw(); },
  shot: () => flat(need().m.picture()).toDataURL('image/png'),
  read: (address: number, length: number) => need().m.read(address, length)
};
