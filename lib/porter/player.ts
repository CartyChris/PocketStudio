// The player inside every exported single-file game. Bundled by scripts/build-player.mjs; reads its payload from the page.
// Must work from file://, offline and in a sandboxed frame, where storage, gamepads, downloads and full screen may all be refused.
import { Machine, maskOf, type Button, type Picture } from '../pocketcore/runtime';
import { coreSystem, type CoreButton } from '../pocketcore/systems';
import { FILTERS, VERT, type FilterId } from './shaders';
import { fromBase64, gunzip, gzip, toBase64, type PlayerMeta } from './single';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const attempt = <T>(f: () => T, or: T): T => { try { return f(); } catch { return or; } };
const el = (tag: string, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElement => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k in e && k !== 'list') (e as unknown as Record<string, unknown>)[k] = v; else e.setAttribute(k, String(v)); e.append(...kids); return e; };

/* ---------- storage: localStorage when allowed, memory otherwise ---------- */
const memory = new Map<string, string>(); let lasting = true, prefix = 'pp:';
const store = {
  get: (k: string): string | null => memory.get(k) ?? attempt(() => localStorage.getItem(prefix + k), null),
  set(k: string, v: string) { memory.set(k, v); try { localStorage.setItem(prefix + k, v); } catch { lasting = false; } },
  drop(k: string) { memory.delete(k); attempt(() => localStorage.removeItem(prefix + k), undefined); }
};
const fingerprint = (d: Uint8Array): string => { let a = 0x811c9dc5, b = d.length; for (let i = 0; i < d.length; i++) { a = Math.imul(a ^ d[i], 0x01000193); b = (Math.imul(b, 31) + d[i]) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };

/* ---------- picture ---------- */
class Screen {
  canvas!: HTMLCanvasElement; private gl: WebGL2RenderingContext | null = null; private g: CanvasRenderingContext2D | null = null;
  private programs = new Map<string, WebGLProgram>(); private tw = 0; private th = 0; private off = document.createElement('canvas'); private last: Picture | null = null;
  constructor(private stage: HTMLElement, private title: string, public aspect: number, public filter: FilterId) { this.make(true); }
  private make(webgl: boolean) {
    this.canvas?.remove(); this.canvas = el('canvas', { role: 'img', 'aria-label': this.title + ' game picture' }) as HTMLCanvasElement; this.stage.prepend(this.canvas);
    this.gl = webgl ? attempt(() => this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }), null) : null;
    if (this.gl) {
      this.gl.bindTexture(this.gl.TEXTURE_2D, this.gl.createTexture());
      for (const [k, v] of [[this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR], [this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR], [this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE], [this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE]]) this.gl.texParameteri(this.gl.TEXTURE_2D, k, v);
      this.canvas.addEventListener('webglcontextlost', () => { this.fallback(); });
    } else this.g = this.canvas.getContext('2d', { alpha: false });
  }
  private fallback() { this.make(false); this.fit(); }
  private program(): WebGLProgram | null {
    const gl = this.gl!; let p = this.programs.get(this.filter); if (p) return p;
    p = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FILTERS.find((f) => f.id === this.filter)!.frag]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (this.filter !== 'sharp') { this.filter = 'sharp'; return this.program(); } return null; }
    this.programs.set(this.filter, p); return p;
  }
  fit() {
    const w = this.last?.w || 240, h = this.last?.h || 160, a = this.aspect || w / h;
    // Rewind and Menu sit beside the picture when there is room for them, else above it: never on top of the game.
    document.getElementById('pp')!.classList.toggle('side', innerWidth > innerHeight && (innerWidth - Math.min(innerWidth, innerHeight * a)) / 2 >= 122);
    const bw = this.stage.clientWidth, bh = this.stage.clientHeight;
    if (!bw || !bh) return;
    const cw = Math.floor(Math.min(bw, bh * a)), ch = Math.floor(cw / a), dpr = Math.min(devicePixelRatio || 1, 3);
    this.canvas.style.width = cw + 'px'; this.canvas.style.height = ch + 'px';
    const pw = Math.round(cw * dpr), ph = Math.round(ch * dpr); if (this.canvas.width !== pw || this.canvas.height !== ph) { this.canvas.width = pw; this.canvas.height = ph; }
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
  ctx: AudioContext | null = null; private gain!: GainNode; private next = 0; volume = 0.8; muted = false;
  start() {
    if (!this.ctx) { this.ctx = attempt(() => new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)({ latencyHint: 'interactive' }), null); if (!this.ctx) return; this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination); this.level(); }
    attempt(() => { const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (s) s.type = 'playback'; }, undefined); // iPhone: play even with the ring switch off
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }
  level() { if (this.ctx) this.gain.gain.value = this.muted ? 0 : this.volume * this.volume; }
  push(a: Int16Array, rate: number, speed: number) {
    const c = this.ctx, n = a.length >> 1; if (!c || c.state !== 'running' || !n || this.muted) return;
    let ahead = this.next - c.currentTime; if (ahead < 0.01) { this.next = c.currentTime + Math.max(0.015, 0.075 - Math.max(0, n / rate / speed - 0.02)); ahead = 0.075; } else if (ahead > 0.16) return; // a long catch-up chunk must not leave the sound late for good
    const b = c.createBuffer(2, n, rate), l = b.getChannelData(0), r = b.getChannelData(1); for (let i = 0; i < n; i++) { l[i] = a[i * 2] / 32768; r[i] = a[i * 2 + 1] / 32768; }
    const s = c.createBufferSource(), k = speed * (1 + Math.max(-0.01, Math.min(0.01, (ahead - 0.075) * 0.2))); s.buffer = b; s.playbackRate.value = k; s.connect(this.gain); s.start(this.next); this.next += n / rate / k;
  }
}

const KEYS: Record<string, Button> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyZ: 'b', KeyX: 'a', KeyA: 'y', KeyS: 'x', KeyQ: 'l', KeyW: 'r', Enter: 'start', ShiftLeft: 'select', ShiftRight: 'select' };
const KEYNAME: Partial<Record<Button, string>> = { b: 'Z', a: 'X', y: 'A', x: 'S', l: 'Q', r: 'W', start: 'Enter', select: 'Shift' };
const PADS: Button[] = ['b', 'a', 'y', 'x', 'l', 'r', 'l2', 'r2', 'select', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'];

async function boot() {
  const meta = JSON.parse($('pp-meta').textContent || '{}') as PlayerMeta, sys = coreSystem(meta.system)!, root = $('pp'), stage = $('pp-stage'), play = $<HTMLButtonElement>('pp-play'), over = $<HTMLButtonElement>('pp-over'), note = $('pp-note');
  if (typeof WebAssembly === 'undefined') throw new Error('this browser has WebAssembly turned off. On iPhone, Lockdown Mode does this.');
  const part = async (id: string) => { const e = document.getElementById(id); if (!e) return null; const d = await gunzip(fromBase64(e.textContent || '')); e.remove(); return d; };
  const [core, rom, firstSave, firstState] = await Promise.all([part('pp-core'), part('pp-rom'), part('pp-save'), part('pp-state')]);
  if (!core || !rom) throw new Error('part of this file is missing. Download it again.');
  prefix = 'pp:' + fingerprint(rom) + ':';
  const m = await Machine.create(core, { options: sys.options, ramBase: sys.ramBase, realtime: true });
  m.load(rom, meta.romName);
  const cheating = new Set<number>(), cheats = () => { m.clearCheats(); meta.cheats.forEach(([, code], i) => { if (cheating.has(i)) m.cheat(i, code); }); };
  const sram = store.get('sram'); if (sram) attempt(() => m.loadSave(fromBase64(sram)), false); else if (firstSave) m.loadSave(firstSave);

  const toast = el('div', { id: 'pp-toast', role: 'status' }); stage.append(toast); let toastT = 0;
  const say = (t: string) => { toast.textContent = t; toast.classList.add('on'); clearTimeout(toastT); toastT = window.setTimeout(() => toast.classList.remove('on'), 2200); };
  const prefs = attempt(() => JSON.parse(store.get('prefs') || '{}'), {}) as { filter?: FilterId; volume?: number; muted?: boolean };
  const screen = new Screen(stage, meta.title, m.aspect, FILTERS.some((f) => f.id === prefs.filter) ? prefs.filter! : 'sharp'), sound = new Sound(); sound.volume = prefs.volume ?? 0.8; sound.muted = !!prefs.muted;
  const keep = () => store.set('prefs', JSON.stringify({ filter: screen.filter, volume: sound.volume, muted: sound.muted }));
  // In the next frame: fit() moves the buttons, which resizes the stage again, and browsers report that as an error ("ResizeObserver loop").
  let fitting = 0; const refit = () => { cancelAnimationFrame(fitting); fitting = requestAnimationFrame(() => screen.fit()); };
  new ResizeObserver(refit).observe(stage); addEventListener('resize', refit);

  /* ----- running ----- */
  let paused = true, started = false, speed = 1, fast = false, rewinding = false, acc = 0, last = 0, cost = 2, latched = 0, sinceState = 0, saved = '', nextSave = 0;
  const keys = new Set<Button>(), fingers = new Map<number, { dpad: boolean; mask: number }>(); let padMask = 0;
  const held = () => { let k = maskOf(keys) | padMask; for (const f of fingers.values()) k |= f.mask; return k; };
  // Rewind: a ring of states within a memory budget; big states are taken less often instead of keeping less history.
  const probe = attempt(() => m.saveState().length, 0), budget = ((navigator as unknown as { deviceMemory?: number }).deviceMemory || 4) >= 4 ? 64e6 : 32e6, slots = probe ? Math.max(8, Math.min(240, Math.floor(budget / probe))) : 0, every = slots ? Math.max(6, Math.ceil(1200 / slots)) : 0, ring: Uint8Array[] = [];
  const draw = () => screen.draw(m.picture());
  const step = (n: number, s: number) => {
    const t = performance.now(), mask = held(); m.pad(mask | latched); latched = 0; m.run(n, true, !sound.muted); draw(); sound.push(m.audio(), m.rate, s);
    cost += ((performance.now() - t) / n - cost) * 0.1;
    if (every && (sinceState += n) >= every) { sinceState = 0; ring.push(m.saveState()); if (ring.length > slots) ring.shift(); }
  };
  const tick = (now: number) => {
    requestAnimationFrame(tick); const dt = Math.min(now - last, 100); last = now; gamepads(); if (paused) return;
    if (rewinding) { acc += dt; if (acc > 45) { acc = 0; const s = ring.pop(); if (s) { m.loadState(s); m.pad(0); m.run(1); draw(); } } return; }
    const s = fast ? 4 : speed, f = dt * m.fps * s / 1000, r = Math.round(f); acc += r && Math.abs(f - r) < 0.02 * s ? r : f; // a 60 Hz screen and a 59.7 Hz console stay in step; sound absorbs the 0.4 %
    let n = Math.floor(acc); if (n < 1) return; acc -= n; n = Math.min(n, Math.max(1, Math.floor(30 / cost))); step(n, s);
    if (now > nextSave) { nextSave = now + 2000; keepBattery(); }
  };
  const keepBattery = () => { const d = m.save(); if (!d) return; const h = fingerprint(d); if (saved && h !== saved) { store.set('sram', toBase64(d)); hand('save', d); } saved = h; };
  /** In the studio, saves become project files. */
  const hand = (kind: 'save' | 'state', d: Uint8Array) => { if (meta.studio) attempt(() => { const c = d.slice(); parent.postMessage({ __pf: 'pf-bridge-v3', type: 'emu-save', kind, game: meta.studio, data: c.buffer }, '*', [c.buffer]); }, undefined); };
  const keepState = async (k: string) => { const s = m.saveState(); if (k === 'slot') hand('state', s); store.set(k, toBase64(await gzip(s))); };
  const readState = async (k: string) => { const t = store.get(k); return !!t && m.loadState(await gunzip(fromBase64(t))); };
  const pause = () => { paused = true; fingers.clear(); keys.clear(); light(); }, resume = () => { if (!started) return; sound.start(); acc = 0; last = performance.now(); paused = false; };

  /* ----- controls ----- */
  const touch = (on: boolean) => { const v = on ? 'on' : 'off'; if (root.dataset.touch !== v) { root.dataset.touch = v; screen.fit(); } };
  const button = (b: CoreButton, id?: string) => el('button', { type: 'button', tabIndex: -1, 'data-b': b.pad, 'aria-label': b.label + ' button', ...(id ? { id } : {}) }, b.label);
  const face = el('div', { id: 'pp-face' }), n = sys.face.length;
  // Two buttons sit on a slant, three on an arc, four in a diamond, as on the real pads.
  const spots = n === 1 ? [[46, 46]] : n === 2 ? [[8, 72], [84, 22]] : n === 3 ? [[-34, 84], [30, 50], [92, 14]] : [[0, 46], [46, 92], [46, 0], [92, 46]];
  sys.face.forEach((b, i) => { const e = button(b); e.style.left = spots[i][0] / 1.54 + '%'; e.style.top = spots[i][1] / 1.54 + '%'; if (b.label.length > 2) e.style.fontSize = '16px'; face.append(e); });
  const dpad = el('div', { id: 'pp-dpad' }); const arm = (d: string, r: number) => `<g transform="rotate(${r} 50 50)"><path data-d="${d}" d="M35 6a5 5 0 0 1 5-5h20a5 5 0 0 1 5 5v29L50 50 35 35z"/><path class="t" d="M50 11l7 10H43z"/></g>`;
  dpad.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">${arm('up', 0) + arm('right', 90) + arm('down', 180) + arm('left', 270)}</svg>`;
  const pad = el('div', { id: 'pp-pad', role: 'group', 'aria-label': 'Touch controls', className: sys.shoulder.length ? 'lr' : '' }, dpad, face, el('div', { id: 'pp-small' }, ...sys.small.map((b) => button(b))), ...sys.shoulder.map((b) => button(b, 'pp-' + b.pad))); root.insertBefore(pad, $('pp-start'));
  const light = () => { const k = held(); pad.querySelectorAll<HTMLElement>('[data-b]').forEach((e) => e.classList.toggle('on', !!(k & maskOf([e.dataset.b!])))); dpad.querySelectorAll<SVGElement>('[data-d]').forEach((e) => e.classList.toggle('on', !!(k & maskOf([e.dataset.d!])))); };
  const DIRS: Button[][] = [['right'], ['right', 'down'], ['down'], ['down', 'left'], ['left'], ['left', 'up'], ['up'], ['up', 'right']];
  const track = (e: PointerEvent, first: boolean) => {
    let f = fingers.get(e.pointerId); const d = dpad.getBoundingClientRect(), dx = e.clientX - d.left - d.width / 2, dy = e.clientY - d.top - d.height / 2;
    if (!f) { if (!first) return; f = { dpad: Math.max(Math.abs(dx), Math.abs(dy)) < d.width * 0.62, mask: 0 }; fingers.set(e.pointerId, f); }
    let k = 0;
    if (f.dpad) k = Math.hypot(dx, dy) < d.width * 0.11 ? 0 : maskOf(DIRS[Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) & 7]);
    else pad.querySelectorAll<HTMLElement>('[data-b]').forEach((b) => { const r = b.getBoundingClientRect(); if (e.clientX > r.left - 9 && e.clientX < r.right + 9 && e.clientY > r.top - 9 && e.clientY < r.bottom + 9) k |= maskOf([b.dataset.b!]); });
    const fresh = k & ~f.mask; if (fresh) { latched |= fresh; attempt(() => navigator.vibrate?.(8), false); } if (k !== f.mask) { f.mask = k; light(); }
  };
  root.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touch(true); if (started && !paused) sound.start(); }, true);
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); attempt(() => pad.setPointerCapture(e.pointerId), undefined); track(e, true); });
  pad.addEventListener('pointermove', (e) => track(e, false));
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(t, (e) => { fingers.delete(e.pointerId); light(); });
  for (const t of ['contextmenu', 'dblclick', 'gesturestart']) root.addEventListener(t, (e) => e.preventDefault());
  addEventListener('keydown', (e) => {
    if (!started || menu.hasAttribute('open') || e.ctrlKey || e.metaKey || e.altKey) return; const b = KEYS[e.code];
    if (b) { e.preventDefault(); if (!e.repeat) { keys.add(b); latched |= maskOf([b]); touch(false); } } else if (e.code === 'Escape') { e.preventDefault(); openMenu(); } else if (e.code === 'Backspace') { e.preventDefault(); rewinding = true; } else if (e.code === 'Space') { e.preventDefault(); fast = true; }
  });
  addEventListener('keyup', (e) => { const b = KEYS[e.code]; if (b) keys.delete(b); if (e.code === 'Backspace') rewinding = false; if (e.code === 'Space') fast = false; });
  addEventListener('blur', () => { keys.clear(); fast = rewinding = false; });
  const gamepads = () => { let k = 0; for (const g of attempt(() => Array.from(navigator.getGamepads?.() || []), [])) if (g) { g.buttons.forEach((b, i) => { if (b.pressed && PADS[i]) k |= maskOf([PADS[i]]); }); const [x = 0, y = 0] = g.axes; k |= maskOf([...(x < -0.5 ? ['left'] : x > 0.5 ? ['right'] : []), ...(y < -0.5 ? ['up'] : y > 0.5 ? ['down'] : [])]); } if (k & ~padMask) { latched |= k & ~padMask; touch(false); } padMask = k; };

  /* ----- menu ----- */
  const download = (data: BlobPart, name: string, type: string) => { const a = el('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name }) as HTMLAnchorElement; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); say('Saved ' + name + '. If nothing arrived, this page blocks downloads.'); };
  const act = (label: string, f: () => unknown, cls = '') => el('button', { type: 'button', className: cls, onclick: () => { void (async () => { try { await f(); } catch (e) { closeMenu(); say(e instanceof Error ? e.message : 'That did not work.'); } })(); } }, label);
  const pick = <T,>(label: string, list: [T, string][], now: () => T, set: (v: T) => void) => { const box = el('div', { className: 'seg', role: 'group', 'aria-label': label }), paint = () => [...box.children].forEach((c, i) => c.setAttribute('aria-pressed', String(list[i][0] === now()))); for (const [v, t] of list) box.append(act(t, () => { set(v); paint(); })); paint(); return box; };
  const base = meta.romName.replace(/\.[^.]+$/, '') || 'game';
  const volume = el('input', { type: 'range', min: '0', max: '100', value: String(Math.round(sound.volume * 100)), 'aria-label': 'Volume', oninput: (e: Event) => { sound.volume = +(e.target as HTMLInputElement).value / 100; sound.level(); keep(); } });
  const mute = act(sound.muted ? 'Sound on' : 'Mute', () => { sound.muted = !sound.muted; mute.textContent = sound.muted ? 'Sound on' : 'Mute'; sound.level(); keep(); });
  const file = el('input', { type: 'file', hidden: true, onchange: () => { void (async () => { const f = (file as HTMLInputElement).files?.[0]; if (!f) return; const d = new Uint8Array(await f.arrayBuffer()), ok = /\.state$/i.test(f.name) ? m.loadState(d) : m.loadSave(d); if (ok && !/\.state$/i.test(f.name)) { store.set('sram', toBase64(d)); m.reset(); } closeMenu(); say(ok ? 'Save file loaded.' : 'This game cannot use that file.'); (file as HTMLInputElement).value = ''; })(); } });
  const full = attempt(() => document.fullscreenEnabled, false);
  const lastingNote = el('p', {}, '');
  const rows: [string, string][] = [['Arrow keys', 'Direction pad'], ...[...sys.face, ...sys.shoulder, ...sys.small].map((b): [string, string] => [KEYNAME[b.pad] || b.pad, b.label]), ['Backspace (hold)', 'Rewind'], ['Space (hold)', 'Fast forward'], ['Escape', 'Menu']];
  const table = el('table', {}, el('tbody', {}, ...rows.map(([k, v]) => el('tr', {}, el('td', {}, k), el('td', {}, v)))));
  const menu = el('dialog', { id: 'pp-menu', 'aria-label': 'Game menu' },
    el('header', {}, el('h2', {}, meta.title), act('Resume', () => closeMenu(), 'main')),
    el('div', { className: 'grid' },
      act('Save state', async () => { await keepState('slot'); closeMenu(); say('State saved.'); }), act('Load state', async () => { const ok = await readState('slot'); closeMenu(); say(ok ? 'State loaded.' : 'No saved state yet.'); }),
      act('Screenshot', () => { flat(m.picture()).toBlob((b) => b && download(b, base + '.png', 'image/png')); closeMenu(); }), ...(full ? [act('Full screen', async () => { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); closeMenu(); })] : []),
      act('Export save file', () => { const d = m.save(); download((d || m.saveState()) as BlobPart, base + (d ? '.sav' : '.state'), 'application/octet-stream'); closeMenu(); }), act('Import save file', () => file.click()), act('Restart game', () => { m.reset(); cheats(); ring.length = 0; closeMenu(); say('Restarted.'); })),
    ...(meta.cheats.length ? [el('h3', {}, 'Cheats'), el('div', { className: 'grid' }, ...meta.cheats.map(([name], i) => { const b = act(name, () => { if (cheating.has(i)) cheating.delete(i); else cheating.add(i); b.setAttribute('aria-pressed', String(cheating.has(i))); cheats(); }); b.setAttribute('aria-pressed', 'false'); return b; }))] : []),
    el('h3', {}, 'Speed'), pick('Speed', [[1, '1x'], [2, '2x'], [4, '4x']], () => speed, (v) => { speed = v; }),
    el('h3', {}, 'Picture'), pick('Picture filter', FILTERS.map((f): [FilterId, string] => [f.id, f.name]), () => screen.filter, (v) => { screen.filter = v; draw(); keep(); }),
    el('h3', {}, 'Sound'), el('div', { className: 'row' }, mute, volume), lastingNote, file,
    el('details', {}, el('summary', {}, 'Controls'), table, el('p', {}, 'Game controllers work too: press any button on one to use it.')),
    el('details', {}, el('summary', {}, 'Credits and licences'), el('p', {}, 'Made with PocketStudio. The emulator inside this file is open source; its licence follows.'), el('pre', { tabIndex: 0 }, meta.licence))) as HTMLDialogElement;
  root.append(menu);
  const openMenu = () => { pause(); lastingNote.textContent = lasting ? 'Progress is kept on this device.' : 'This page may not store anything, so progress is lost when you close it. Export the save file to keep it.'; if (menu.showModal) menu.showModal(); else menu.setAttribute('open', ''); };
  const closeMenu = () => { if (menu.close) menu.close(); else menu.removeAttribute('open'); resume(); };
  menu.addEventListener('cancel', (e) => { e.preventDefault(); closeMenu(); }); menu.addEventListener('click', (e) => { if (e.target === menu) closeMenu(); });
  const back = el('button', { type: 'button', 'aria-label': 'Rewind, hold down' }, '\u25C0\u25C0 Rewind'), bar = el('div', { id: 'pp-bar' }, back, el('button', { type: 'button', onclick: openMenu }, 'Menu'));
  back.addEventListener('pointerdown', () => { rewinding = true; back.classList.add('on'); }); for (const t of ['pointerup', 'pointercancel', 'pointerleave']) back.addEventListener(t, () => { rewinding = false; back.classList.remove('on'); });
  if (!every) back.hidden = true; root.prepend(bar);

  /* ----- start screen ----- */
  const poster = $<HTMLImageElement>('pp-poster');
  if (poster.hidden && probe && !meta.autoplay) { const s = m.saveState(); m.run(150); poster.src = flat(m.picture()).toDataURL(); poster.hidden = false; m.loadState(s); } // no cover given: show the game itself
  const begin = async (fresh: boolean) => { if (started) return; sound.start(); if (firstState) { if (!m.loadState(firstState)) console.warn('The saved state was made by another emulator, so the game starts from the beginning.'); } else if (!fresh) await readState('auto').catch(() => false); started = true; $('pp-start').hidden = true; screen.forget(); touch(matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0); resume(); requestAnimationFrame(tick); };
  const again = !!store.get('auto'); play.textContent = again ? 'Continue' : 'Play'; over.hidden = !again; play.disabled = false; play.onclick = () => void begin(false); over.onclick = () => void begin(true);
  document.addEventListener('visibilitychange', () => { if (!started) return; if (document.hidden) { pause(); keepBattery(); void keepState('auto').catch(() => undefined); } else if (!menu.hasAttribute('open')) resume(); });
  note.textContent = '';
  if (meta.autoplay) void begin(true).then(() => { console.log('Game started: ' + sys.name); setTimeout(() => { if (sound.ctx && sound.ctx.state !== 'running' && !sound.muted) say('Tap the game for sound'); }, 500); });
  return { m, pause, resume, draw, running: () => started && !paused };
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
