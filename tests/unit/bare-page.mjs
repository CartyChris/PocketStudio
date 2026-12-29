// Just enough of a web page for the exported player to run in Node: elements, events, storage and a clock the test turns
// by hand. No layout: getBoundingClientRect returns what the test sets. What it looks like is checked in the browser suites.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

class Target {
  #on = new Map();
  addEventListener(t, f) { this.#on.set(t, [...(this.#on.get(t) || []), f]); }
  removeEventListener(t, f) { this.#on.set(t, (this.#on.get(t) || []).filter((x) => x !== f)); }
  fire(t, props = {}) { const e = { type: t, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...props }; for (let n = this; n && !e.stopped; n = n.parentNode) { for (const f of n.listeners(t)) f.call(n, e); n['on' + t]?.(e); } return e; }
  listeners(t) { return this.#on.get(t) || []; }
}
const simple = (e, s) => { for (const m of s.matchAll(/^[a-z]+|#[\w-]+|\.[\w-]+|\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/gi)) { const t = m[0]; if (t[0] === '#' ? e.id !== t.slice(1) : t[0] === '.' ? !e.classList.contains(t.slice(1)) : t[0] === '[' ? !e.hasAttribute(m[1]) || (m[2] !== undefined && e.getAttribute(m[1]) !== m[2]) : e.tagName !== t.toUpperCase()) return false; } return true; };
export class Element extends Target {
  constructor(tag) { super(); this.tagName = tag.toUpperCase(); this.childNodes = []; this.parentNode = null; this.attrs = new Map(); this.id = ''; this.className = ''; this.hidden = false; this.disabled = false; this.type = ''; this.value = ''; this.tabIndex = 0; this.style = { setProperty(k, v) { this[k] = v; } }; this.rect = { left: 0, top: 0, width: 100, height: 100 };
    const self = this; this.classList = { contains: (c) => self.className.split(' ').includes(c), add: (c) => self.classList.toggle(c, true), remove: (c) => self.classList.toggle(c, false), toggle: (c, on = !self.classList.contains(c)) => { self.className = [...self.className.split(' ').filter((x) => x && x !== c), ...(on ? [c] : [])].join(' '); } };
    this.dataset = new Proxy({}, { get: (_, k) => self.attrs.get('data-' + String(k)), set: (_, k, v) => { self.attrs.set('data-' + String(k), v); return true; } });
    for (const k of { A: ['href', 'download'], INPUT: ['min', 'max', 'step', 'maxLength', 'autocomplete'], TEXTAREA: ['rows', 'autocomplete', 'spellcheck'], IMG: ['src', 'alt'], BUTTON: ['onclick'], TH: ['scope'] }[this.tagName] || []) this[k] = null; if ('INPUT' === this.tagName) { this.oninput = null; this.onchange = null; this.files = null; }
    if (this.tagName === 'DIALOG') { this.showModal = () => this.setAttribute('open', ''); this.close = () => this.removeAttribute('open'); } }
  get children() { return this.childNodes.filter((n) => n instanceof Element); }
  append(...k) { for (const n of k) { if (n instanceof Element) { n.remove(); n.parentNode = this; } this.childNodes.push(n); } }
  prepend(...k) { const old = this.childNodes; this.childNodes = []; this.append(...k); this.childNodes.push(...old); }
  insertBefore(n, ref) { n.remove(); n.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(ref), 0, n); }
  replaceChildren(...k) { for (const c of this.children) c.parentNode = null; this.childNodes = []; this.append(...k); }
  remove() { if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((x) => x !== this); this.parentNode = null; }
  get textContent() { return this.childNodes.map((n) => (n instanceof Element ? n.textContent : n)).join(''); } set textContent(t) { this.childNodes = t === '' ? [] : [String(t)]; }
  setAttribute(k, v) { if (k === 'id') this.id = v; else this.attrs.set(k, String(v)); } getAttribute(k) { return this.attrs.get(k) ?? null; } hasAttribute(k) { return this.attrs.has(k); } removeAttribute(k) { this.attrs.delete(k); }
  *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
  querySelectorAll(q) { return [...this.walk()].filter((e) => e.matches(q)); } querySelector(q) { return this.querySelectorAll(q)[0] || null; }
  matches(q) { return q.split(',').some((part) => { const [last, ...up] = part.trim().split(/\s+/).reverse(); if (!simple(this, last)) return false; let n = this.parentNode; for (const u of up) { while (n && !simple(n, u)) n = n.parentNode; if (!n) return false; n = n.parentNode; } return true; }); }
  closest(q) { let n = this; while (n && !n.matches(q)) n = n.parentNode; return n; } contains(e) { for (; e; e = e.parentNode) if (e === this) return true; return false; }
  getBoundingClientRect() { const r = this.rect, m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(this.style.transform || ''), left = r.left + (m ? +m[1] : 0), top = r.top + (m ? +m[2] : 0); return { ...r, left, top, right: left + r.width, bottom: top + r.height }; } getClientRects() { return [this.rect]; }
  get clientWidth() { return this.rect.width; } get clientHeight() { return this.rect.height; }
  focus() { globalThis.document.activeElement = this; } blur() { globalThis.document.activeElement = null; } click() { if (!this.disabled) this.fire('click'); }
  setPointerCapture() {} getContext(kind) { return kind === '2d' ? { canvas: this, putImageData() {}, drawImage() {} } : null; } toDataURL(t = 'image/png') { return 'data:' + t + ';base64,AAAA'; } toBlob(f) { f(new Blob(['x'])); }
}
/** Installs the page. Returns the parts a test turns: the clock, storage, gamepads. */
export function barePage(parts, { store = new Map(), refuse = false } = {}) {
  const win = Object.assign(new Target(), { setTimeout, clearTimeout }), doc = new Target(), body = new Element('body'), queue = []; let time = 0; const pads = [];
  for (const [id, tag, text] of parts) { const e = new Element(tag); e.id = id; if (text) e.textContent = text; body.append(e); }
  Object.assign(doc, { body, documentElement: body, activeElement: null, hidden: false, fullscreenEnabled: false, createElement: (t) => new Element(t), getElementById: (id) => [...body.walk()].find((e) => e.id === id) || null });
  const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  for (const [k, v] of Object.entries({ performance: { now: () => time }, window: win, document: doc, innerWidth: 390, innerHeight: 844, devicePixelRatio: 2, location: { reload() {} }, parent: { postMessage() {} }, matchMedia: () => ({ matches: false }), ResizeObserver: class { observe() {} }, ImageData: class { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } }, requestAnimationFrame: (f) => queue.push(f), cancelAnimationFrame: () => {}, addEventListener: win.addEventListener.bind(win), navigator: { maxTouchPoints: 1, vibrate: () => true, getGamepads: () => pads }, localStorage: { getItem: (k) => { if (refuse) throw new Error('refused'); return store.get(k) ?? null; }, setItem: (k, v) => { if (refuse) throw new Error('refused'); store.set(k, v); }, removeItem: (k) => store.delete(k) } })) set(k, v);
  return { win, doc, body, store, pads, $: (q) => body.querySelector(q), all: (q) => body.querySelectorAll(q), button: (t, within = body) => within.querySelectorAll('button').find((b) => b.getAttribute('aria-label') === t || b.textContent === t),
    frame(n = 1, ms = 1000 / 60) { for (let i = 0; i < n; i++) { time += ms; for (const f of queue.splice(0)) f(time); } }, key: (code, t = 'keydown', key = code) => win.fire(t, { code, key, target: body }) };
}

/** NES program: stores both controllers at $10 and $11, a ROM constant at $12, and counts frames at $13. */
export function nesRom() {
  const r = new Uint8Array(16 + 16384 + 8192); r.set([0x4e, 0x45, 0x53, 0x1a, 1, 1]);
  r.set([0x78, 0xd8, 0xa2, 0xff, 0x9a, 0xa9, 1, 0x8d, 0x16, 0x40, 0xa9, 0, 0x8d, 0x16, 0x40, 0xa2, 8, 0xad, 0x16, 0x40, 0x4a, 0x26, 0x10, 0xca, 0xd0, 0xf7, 0xa2, 8, 0xad, 0x17, 0x40, 0x4a, 0x26, 0x11, 0xca, 0xd0, 0xf7,
    0xa9, 0x42, 0x85, 0x12, 0xe6, 0x13, 0x2c, 0x02, 0x20, 0x10, 0xfb, 0x4c, 5, 0x80], 16);
  r[16 + 0x33] = 0x40; r.set([0x33, 0x80, 0, 0x80, 0x33, 0x80], 16 + 0x3ffa); return r;
}
/** Starts the real player with that program in the real NES emulator. One for each test file: the player owns its page. */
export async function startPlayer(load, meta = {}, o = {}) {
  const pack = (d) => gzipSync(d).toString('base64'), core = readFileSync(new URL('../../cores/dist/fceumm.wasm', import.meta.url));
  const page = barePage([['pp', 'main'], ['pp-play', 'button'], ['pp-over', 'button'], ['pp-note', 'p'], ['pp-poster', 'img'], ['pp-meta', 'script', JSON.stringify({ title: 'Test', system: 'nes', romName: 'test.nes', licence: 'x', cheats: [], ...meta })], ['pp-core', 'script', pack(new Uint8Array(core))], ['pp-rom', 'script', pack(nesRom())]], o);
  for (const [tag, id] of [['div', 'pp-stage'], ['section', 'pp-start']]) { const e = new Element(tag); e.id = id; page.$('#pp').append(e); } page.$('#pp-poster').hidden = true; page.$('#pp-stage').rect = { left: 0, top: 56, width: 390, height: 460 };
  await load(o.path || 'lib/porter/player'); await window.PocketPlayer.ready; const m = window.PocketPlayer.machine;
  return { page, m, ram: () => [...m.read(0x10, 4)], said: () => page.$('#pp-said').textContent, open: () => page.$('#pp-menu').hasAttribute('open'),
    press: (t, within) => { const b = page.button(t, within); if (!b) throw new Error('there is no button "' + t + '"'); b.click(); return new Promise((r) => setTimeout(r, 40)); } };
}
