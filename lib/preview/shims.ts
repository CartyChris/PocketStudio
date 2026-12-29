/* Stand-ins for browser features that a sandboxed page (an opaque origin) is refused: localStorage, sessionStorage,
   cookies, history addresses, IndexedDB, window.open and the clipboard. The sandbox itself stays closed; these are
   small, faithful imitations that live in the page.

   Like frame.ts, both functions are serialised with toString(): no imports, nothing from module scope. */

export { IDB_PREFIX } from './marks';

/** @param w the page's window (a fake one in the unit tests) @param post sends a message to the studio */
export function pfStandins(cfg: any, w: any, post: (msg: any) => void): Record<string, string> {
  'use strict';
  var IDB = '@idb/', own = Object.prototype.hasOwnProperty, doc = w.document, root = cfg.root || 'https://pocketforge.invalid/', page = cfg.page || 'index.html';
  var said: Record<string, boolean> = {};
  function once(what: string, text: string) { if (!said[what]) { said[what] = true; post({ type: 'warn', text: text }); } }
  function define(o: any, name: string, desc: any) { desc.configurable = true; try { Object.defineProperty(o, name, desc); return true; } catch (e) { return false; } }
  function fail(name: string, text: string) { return w.DOMException ? new w.DOMException(text, name) : Object.assign(new Error(text), { name: name }); }

  /* The studio keeps 8 MB for localStorage and IndexedDB together, and refuses what goes over. A database is written in pieces, and one
     refused piece would ruin what was saved before, so both count here first. */
  var room = { local: 0, idb: 0 }; define(w, '__pfRoom', { value: room });

  /* ----- localStorage (kept with the project) and sessionStorage (this run only) ----- */
  function storage(first: Record<string, string>, tell: ((msg: any) => void) | null) {
    var data: Record<string, string> = Object.create(null), size = 0;
    function count(n: number) { size = n; if (tell) room.local = n; }
    Object.keys(first).forEach(function (k) { data[k] = first[k]; count(size + k.length + first[k].length); });
    var api: any = {
      getItem: function (k: any) { k = String(k); return own.call(data, k) ? data[k] : null; },
      setItem: function (k: any, v: any) {
        k = String(k); v = String(v);
        var next = size - (own.call(data, k) ? k.length + data[k].length : 0) + k.length + v.length;
        if (next + (tell ? room.idb : 0) > 8 * 1024 * 1024) throw fail('QuotaExceededError', 'The preview can store about 8 MB, and this write would go over it.');
        count(next); define(data, k, { value: v, enumerable: true, writable: true }); if (tell) tell({ type: 'kv', op: 'set', key: k, value: v });
      },
      removeItem: function (k: any) { k = String(k); if (!own.call(data, k)) return; count(size - k.length - data[k].length); delete data[k]; if (tell) tell({ type: 'kv', op: 'remove', key: k }); },
      clear: function () { data = Object.create(null); count(0); if (tell) tell({ type: 'kv', op: 'clear' }); },
      key: function (i: any) { var ks = Object.keys(data); i = Number(i) || 0; return i >= 0 && i < ks.length ? ks[i] : null; }
    };
    define(api, 'length', { get: function () { return Object.keys(data).length; } });
    ['getItem', 'setItem', 'removeItem', 'clear', 'key'].forEach(function (k) { define(api, k, { value: api[k], enumerable: false }); });
    if (typeof Proxy === 'undefined') return api;
    // storage.score = 3 and Object.keys(storage) work like the real thing.
    return new Proxy(api, {
      get: function (t, k) { return typeof k === 'symbol' || k in t ? (t as any)[k] : own.call(data, k) ? data[k as string] : undefined; },
      set: function (t, k, v) { if (typeof k === 'string' && !(k in t)) t.setItem(k, v); return true; },
      has: function (t, k) { return k in t || own.call(data, k); },
      deleteProperty: function (t, k) { t.removeItem(k); return true; },
      ownKeys: function () { return Object.keys(data); },
      getOwnPropertyDescriptor: function (_t, k) { return own.call(data, k) ? { value: data[k as string], enumerable: true, configurable: true, writable: true } : undefined; }
    });
  }
  var kv: Record<string, string> = {}, saved: Record<string, string> = Object.create(null), given = cfg.kv || {};
  Object.keys(given).forEach(function (k) { if (typeof given[k] === 'string') { if (k.indexOf(IDB) === 0) saved[k] = given[k]; else define(kv, k, { value: given[k], enumerable: true, writable: true }); } });
  var local = storage(kv, post), session = storage({}, null);
  define(w, 'localStorage', { get: function () { return local; } });
  define(w, 'sessionStorage', { get: function () { return session; } });

  /* ----- document.cookie, in memory ----- */
  var jar: Record<string, { value: string; until: number }> = Object.create(null);
  define(doc, 'cookie', {
    get: function () {
      var now = Date.now();
      return Object.keys(jar).filter(function (k) { if (jar[k].until > now) return true; delete jar[k]; return false; }).map(function (k) { return (k ? k + '=' : '') + jar[k].value; }).join('; ');
    },
    set: function (line: any) {
      var parts = String(line).split(';'), at = parts[0].indexOf('='), name = at < 0 ? '' : parts[0].slice(0, at).trim(), value = parts[0].slice(at + 1).trim(), until = Infinity, age = false;
      if (!name && !value) return;
      parts.slice(1).forEach(function (p) {
        var i = p.indexOf('='), k = (i < 0 ? p : p.slice(0, i)).trim().toLowerCase(), v = i < 0 ? '' : p.slice(i + 1).trim();
        if (k === 'max-age' && /^-?\d+$/.test(v)) { age = true; until = Date.now() + Number(v) * 1000; }
        else if (k === 'expires' && !age && !isNaN(Date.parse(v))) until = Date.parse(v);
      });
      if (until <= Date.now()) delete jar[name]; else if (name.length + value.length <= 4096) jar[name] = { value: value, until: until };
    }
  });

  /* ----- history: entries, state, back and forward with popstate ----- */
  var hist = w.history, docUrl = String(doc.URL || 'about:srcdoc').replace(/#[\s\S]*$/, ''), hold: Record<string, number> = { popstate: 0, hashchange: 0 };
  var entries: { state: any; url: string }[] = [{ state: null, url: root + page }], at = 0;
  function copy(v: any) { return v === undefined || v === null ? null : w.structuredClone ? w.structuredClone(v) : JSON.parse(JSON.stringify(v)); }
  function hashOf(u: string) { var i = u.indexOf('#'); return i < 0 || i === u.length - 1 ? '' : u.slice(i); }
  /** Only the part after # can really change in this frame. The browser announces that itself; `silent` names the events a page must not see. */
  function setHash(h: string, silent: string[]) {
    if (hashOf(String(w.location.href)) === h) return;
    silent.forEach(function (t) { hold[t]++; });
    w.setTimeout(function () { silent.forEach(function (t) { hold[t] = 0; }); }, 100);
    try { w.location.replace(docUrl + (h || '#')); } catch (e) { /* the address stays */ }
  }
  function move(state: any, url: any, push: boolean) {
    var cur = entries[at].url, next = cur;
    if (url !== undefined && url !== null) {
      var u; try { u = new w.URL(String(url), cur); } catch (e) { throw fail('SecurityError', 'That is not a valid address: ' + url); }
      if (u.href.indexOf(root) !== 0) throw fail('SecurityError', 'The address has to stay on the same site: ' + u.href);
      next = u.href;
      if (next.replace(/#.*$/, '') !== cur.replace(/#.*$/, '')) once('address', 'The page changed its address to /' + next.slice(root.length) + '. Back and forward work here, but location.pathname cannot follow inside the preview. A published copy shows the real address.');
    }
    state = copy(state);
    if (push) { entries = entries.slice(0, at + 1).slice(-99); at = entries.length; }
    entries[at] = { state: state, url: next };
    setHash(hashOf(next), ['popstate', 'hashchange']);
  }
  function go(n: any) {
    n = Number(n) || 0; if (!n) return;
    w.setTimeout(function () {
      if (at + n < 0 || at + n >= entries.length) return;
      at += n;
      var e: any; try { e = new w.PopStateEvent('popstate', { state: entries[at].state }); } catch (x) { e = new w.Event('popstate'); e.state = entries[at].state; }
      w.dispatchEvent(e);
      setHash(hashOf(entries[at].url), ['popstate']);
    }, 0);
  }
  if (hist) {
    define(hist, 'pushState', { writable: true, value: function (s: any, _t: any, u: any) { move(s, u, true); } });
    define(hist, 'replaceState', { writable: true, value: function (s: any, _t: any, u: any) { move(s, u, false); } });
    define(hist, 'go', { writable: true, value: go });
    define(hist, 'back', { writable: true, value: function () { go(-1); } });
    define(hist, 'forward', { writable: true, value: function () { go(1); } });
    define(hist, 'state', { get: function () { return entries[at].state; } });
    define(hist, 'length', { get: function () { return entries.length; } });
    ['popstate', 'hashchange'].forEach(function (t) {
      w.addEventListener(t, function (e: any) {
        if (!e.isTrusted) return;
        if (hold[t] > 0) { hold[t]--; e.stopImmediatePropagation(); return; }
        // The page set location.hash itself, or a link to #part was followed: that is a new entry.
        var h = hashOf(String(w.location.href)), cur = entries[at].url;
        if (hashOf(cur) !== h) { entries = entries.slice(0, at + 1).slice(-99); entries.push({ state: null, url: cur.replace(/#.*$/, '') + h }); at = entries.length - 1; }
      }, true);
    });
  }
  /** Links to #parts of the page: the bridge calls this so routers that listen for hashchange work. */
  w.__pfHash = function (h: string) { setHash(h, []); };

  /* ----- window.open: a page of the project opens here, an outside address is offered by the studio ----- */
  define(w, 'open', { writable: true, value: function (url: any) {
    var href = String(url === undefined || url === null ? '' : url), rel = href.indexOf(root) === 0 ? '/' + href.slice(root.length) : href;
    if (/^(https?:)?\/\//i.test(rel) || /^(mailto|tel|sms):/i.test(rel)) post({ type: 'external', href: (rel.indexOf('//') === 0 ? 'https:' : '') + rel.slice(0, 2000) });
    else if (rel && !/^[a-z][a-z0-9+.-]*:/i.test(rel)) post({ type: 'nav', href: rel.slice(0, 300) });
    else once('open', 'window.open() cannot show a new window inside the preview.');
    // Pages often call focus() or read closed on the result, so an inert window comes back rather than null.
    return { closed: true, close: function () { /* nothing is open */ }, focus: function () { /* nothing is open */ }, blur: function () { /* nothing is open */ }, postMessage: function () { /* nothing is open */ }, opener: null, name: '' };
  } });

  /* ----- clipboard: the older copy command when the browser refuses the new one ----- */
  var nav = w.navigator, clip = nav && nav.clipboard, nativeWrite = clip && clip.writeText && clip.writeText.bind(clip);
  function oldCopy(text: string): boolean {
    var box = doc.createElement('textarea'), had = doc.activeElement, ok = false;
    box.value = text; box.setAttribute('readonly', ''); box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    (doc.body || doc.documentElement).appendChild(box); box.select();
    try { box.setSelectionRange(0, text.length); ok = !!doc.execCommand('copy'); } catch (e) { ok = false; }
    box.parentNode.removeChild(box); if (had && had.focus) try { had.focus({ preventScroll: true }); } catch (e) { /* gone */ }
    return ok;
  }
  function refuse(what: string) { once('clip' + what, 'The browser did not let the page ' + what + ' the clipboard. It only allows this right after a tap or a key press' + (what === 'read' ? ', and never inside the preview.' : '.')); throw fail('NotAllowedError', 'The clipboard is not available here.'); }
  if (nav) {
    if (!clip) { clip = {}; define(nav, 'clipboard', { get: function () { return clip; } }); }
    define(clip, 'writeText', { writable: true, value: function (text: any) {
      text = String(text);
      var late = function () { if (!oldCopy(text)) refuse('write to'); };
      return nativeWrite ? nativeWrite(text).catch(late) : Promise.resolve().then(late);
    } });
    if (clip.readText) { var nativeRead = clip.readText.bind(clip); define(clip, 'readText', { writable: true, value: function () { return nativeRead().catch(function () { refuse('read'); }); } }); }
    else define(clip, 'readText', { writable: true, value: function () { return Promise.resolve().then(function () { refuse('read'); }); } });
  }
  return saved;
}

/** IndexedDB in memory, written back to the project (through the same storage channel) shortly after a transaction completes. */
export function pfIdb(w: any, saved: Record<string, string>, post: (msg: any) => void) {
  'use strict';
  var PRE = '@idb/', CHUNK = 900000, CAP = 4 * 1024 * 1024, dbs: any = Object.create(null), sizes: any = Object.create(null), bytes: any = Object.create(null), room = w.__pfRoom || { local: 0, idb: 0 }, dirty: any = Object.create(null), flushT: any = 0, warned: any = {};
  var isArr = Array.isArray;
  function fail(name: string, text: string) { return w.DOMException ? new w.DOMException(text, name) : Object.assign(new Error(text), { name: name }); }
  function warn(k: string, text: string) { if (!warned[k]) { warned[k] = true; post({ type: 'warn', text: text }); } }
  function clone(v: any) { return w.structuredClone ? w.structuredClone(v) : unpack(pack(v, [])); }

  /* keys: number < date < text < bytes < list */
  function bytesOf(v: any): Uint8Array | null { return v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : null; }
  function rank(k: any): number {
    if (typeof k === 'number') return k === k ? 1 : 0;
    if (k instanceof Date) return isNaN(+k) ? 0 : 2;
    if (typeof k === 'string') return 3;
    if (bytesOf(k)) return 4;
    return isArr(k) && k.every(function (x: any) { return rank(x) > 0; }) ? 5 : 0;
  }
  function valid(k: any) { if (!rank(k)) throw fail('DataError', 'That value cannot be used as a key.'); return k; }
  function cmp(a: any, b: any): number {
    var ra = rank(a), rb = rank(b); if (ra !== rb) return ra < rb ? -1 : 1;
    if (ra === 4) { a = bytesOf(a); b = bytesOf(b); }
    if (ra >= 4) { for (var i = 0; i < a.length && i < b.length; i++) { var c = ra === 5 ? cmp(a[i], b[i]) : a[i] - b[i]; if (c) return c < 0 ? -1 : 1; } return a.length === b.length ? 0 : a.length < b.length ? -1 : 1; }
    a = ra === 2 ? +a : a; b = ra === 2 ? +b : b; return a < b ? -1 : a > b ? 1 : 0;
  }
  function Range(this: any, lo: any, hi: any, lo_: any, hi_: any) { this.lower = lo; this.upper = hi; this.lowerOpen = !!lo_; this.upperOpen = !!hi_; }
  Range.prototype.includes = function (k: any) { return inside(this, valid(k)); };
  var R: any = Range;
  R.only = function (k: any) { return new R(valid(k), k); };
  R.lowerBound = function (k: any, o: any) { return new R(valid(k), undefined, o, true); };
  R.upperBound = function (k: any, o: any) { return new R(undefined, valid(k), true, o); };
  R.bound = function (a: any, b: any, x: any, y: any) { valid(a); valid(b); if (cmp(a, b) > 0 || (!cmp(a, b) && (x || y))) throw fail('DataError', 'The lower key is above the upper key.'); return new R(a, b, x, y); };
  function inside(r: any, k: any) {
    if (!r) return true; var c;
    if (r.lower !== undefined && ((c = cmp(k, r.lower)) < 0 || (!c && r.lowerOpen))) return false;
    return !(r.upper !== undefined && ((c = cmp(k, r.upper)) > 0 || (!c && r.upperOpen)));
  }
  function rangeOf(q: any) { return q === undefined || q === null ? null : q instanceof R ? q : R.only(q); }
  function at(list: any[], k: any) { var lo = 0, hi = list.length; while (lo < hi) { var m = (lo + hi) >> 1; if (cmp(list[m].k, k) < 0) lo = m + 1; else hi = m; } return lo; }
  function dig(v: any, path: any): any {
    if (isArr(path)) { var all = path.map(function (p) { return dig(v, p); }); return all.some(function (x) { return x === undefined; }) ? undefined : all; }
    if (path === '') return v;
    return String(path).split('.').reduce(function (o, p) { return o === undefined || o === null ? undefined : o[p]; }, v);
  }

  /* values as JSON text */
  function pack(v: any, seen: any[]): any {
    if (v === undefined) return { $pf: 'u' };
    if (typeof v === 'number' && !isFinite(v)) return { $pf: 'n', v: String(v) };
    if (typeof v === 'bigint') return { $pf: 'i', v: String(v) };
    if (v === null || typeof v !== 'object') return v;
    if (seen.indexOf(v) >= 0) throw new Error('loop');
    seen = seen.concat([v]); var go = function (x: any) { return pack(x, seen); };
    if (isArr(v)) return v.map(go);
    if (v instanceof Date) return { $pf: 'd', v: isNaN(+v) ? null : +v };
    if (v instanceof RegExp) return { $pf: 'r', v: [v.source, v.flags] };
    if (v instanceof Map) return { $pf: 'm', v: Array.from(v).map(go) };
    if (v instanceof Set) return { $pf: 's', v: Array.from(v).map(go) };
    var b = bytesOf(v);
    if (b) { if (b.length > CAP) throw new Error('big'); var t = ''; for (var i = 0; i < b.length; i++) t += String.fromCharCode(b[i]); return { $pf: 'b', v: w.btoa(t), as: v instanceof ArrayBuffer ? '' : v.constructor.name }; }
    if (Object.prototype.toString.call(v) !== '[object Object]') throw new Error('kind');
    var o: any = {}, plain = !('$pf' in v); Object.keys(v).forEach(function (k) { o[k] = go(v[k]); });
    return plain ? o : { $pf: 'o', v: Object.keys(o).map(function (k) { return [k, o[k]]; }) };
  }
  function unpack(v: any): any {
    if (v === null || typeof v !== 'object') return v;
    if (isArr(v)) return v.map(unpack);
    var o: any = {};
    switch (v.$pf) {
      case undefined: Object.keys(v).forEach(function (k) { Object.defineProperty(o, k, { value: unpack(v[k]), enumerable: true, writable: true, configurable: true }); }); return o;
      case 'n': return Number(v.v); case 'i': return BigInt(v.v); case 'd': return new Date(v.v === null ? NaN : v.v); case 'r': return new RegExp(v.v[0], v.v[1]);
      case 'm': return new Map(v.v.map(unpack)); case 's': return new Set(v.v.map(unpack)); case 'o': v.v.forEach(function (p: any) { o[p[0]] = unpack(p[1]); }); return o;
      case 'b': var t = w.atob(v.v), b = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return !v.as ? b.buffer : v.as === 'DataView' ? new DataView(b.buffer) : /^(Uint8|Int8|Uint8Clamped|Int16|Uint16|Int32|Uint32|Float32|Float64|BigInt64|BigUint64)Array$/.test(v.as) ? new w[v.as](b.buffer) : b;
    }
    return undefined;
  }
  (function load() {
    var parts: any = Object.create(null);
    Object.keys(saved).forEach(function (k) { var m = /^@idb\/(.+)\/(\d+)$/.exec(k); if (m) (parts[m[1]] = parts[m[1]] || [])[Number(m[2])] = saved[k]; });
    Object.keys(parts).forEach(function (k) {
      try {
        var d = JSON.parse(parts[k].join('')), db: any = { name: d.name, version: d.version, stores: Object.create(null), open: [], queue: [] };
        d.stores.forEach(function (s: any) { db.stores[s.name] = { name: s.name, keyPath: s.keyPath, auto: s.auto, next: s.next, indexes: s.indexes, recs: s.recs.map(function (r: any) { return { k: unpack(r[0]), v: unpack(r[1]) }; }) }; });
        dbs[d.name] = db; sizes[d.name] = parts[k].length; bytes[d.name] = parts[k].join('').length + 2000;
      } catch (e) { warn('load', 'A saved IndexedDB database could not be read and starts empty.'); }
    });
    room.idb = total();
  })();
  /** What all databases take up, or would when `name` takes `n`. */
  function total(name?: string, n?: number) { return Object.keys(bytes).reduce(function (sum, k) { return sum + (k === name ? 0 : bytes[k]); }, n || 0); }
  function idOf(name: string) { return encodeURIComponent(name).slice(0, 150); }
  function write(name: string) {
    var db = dbs[name], text = '', n = 0, i;
    if (db) {
      try {
        text = JSON.stringify({ name: name, version: db.version, stores: Object.keys(db.stores).map(function (k) { var s = db.stores[k], total = 0;
          return { name: k, keyPath: s.keyPath, auto: s.auto, next: s.next, indexes: s.indexes, recs: s.recs.map(function (r: any) { var x = [pack(r.k, []), pack(r.v, [])]; total += JSON.stringify(x).length; if (total > CAP) throw new Error('big'); return x; }) }; }) });
        if (text.length > CAP) throw new Error('big');
        if (total(name, text.length + 2000) + room.local > 8 * 1024 * 1024) throw new Error('full');
      } catch (e: any) { warn('keep' + name, 'The IndexedDB database "' + name + '" ' + (e.message === 'big' ? 'is larger than 4 MB' : e.message === 'full' ? 'does not fit in the 8 MB the preview can store' : 'holds files or linked objects') + ', so it lasts only until the next run in the preview. A published copy keeps it.'); return; }
      for (i = 0; i < text.length; i += CHUNK) post({ type: 'kv', op: 'set', key: PRE + idOf(name) + '/' + n++, value: text.slice(i, i + CHUNK) });
    }
    for (i = n; i < (sizes[name] || 0); i++) post({ type: 'kv', op: 'remove', key: PRE + idOf(name) + '/' + i });
    sizes[name] = n; if (db) bytes[name] = text.length + 2000; else delete bytes[name]; room.idb = total();
  }
  function flush() { flushT = 0; var d = dirty; dirty = Object.create(null); Object.keys(d).forEach(write); }
  function touch(name: string) { dirty[name] = true; if (!flushT) flushT = w.setTimeout(flush, 250); }
  if (w.addEventListener) w.addEventListener('pagehide', function () { if (flushT) { w.clearTimeout(flushT); flush(); } });

  /* one event per turn of the event loop, so promises started in a handler can still use the transaction */
  var jobs: (() => void)[] = [], chan = w.MessageChannel ? new w.MessageChannel() : null;
  function next() { var j = jobs.shift(); if (j) j(); }
  if (chan) chan.port1.onmessage = next;
  function later(f: () => void) { jobs.push(f); if (chan) chan.port2.postMessage(0); else w.setTimeout(next, 0); }

  function Target(this: any) { /* events for requests, transactions and databases */ }
  Target.prototype.addEventListener = function (t: string, f: any, o: any) { var l = this._l = this._l || {}; (l[t] = l[t] || []).push({ f: f, once: !!(o && o.once) }); };
  Target.prototype.removeEventListener = function (t: string, f: any) { var l = this._l && this._l[t]; if (l) this._l[t] = l.filter(function (x: any) { return x.f !== f; }); };
  Target.prototype.dispatchEvent = function (e: any) { send(this, e); return !e.defaultPrevented; };
  function event(type: string, target: any, more?: any) { var e: any = { type: type, target: target, bubbles: type === 'error' || type === 'abort', cancelable: type === 'error', defaultPrevented: false, preventDefault: function () { e.defaultPrevented = true; }, stopPropagation: function () { e._stop = true; }, stopImmediatePropagation: function () { e._stop = e._now = true; } }; if (more) Object.keys(more).forEach(function (k) { e[k] = more[k]; }); return e; }
  function send(o: any, e: any) {
    e.currentTarget = o; var threw: any = null, run = function (f: any) { if (e._now) return; try { if (typeof f === 'function') f.call(o, e); else if (f && f.handleEvent) f.handleEvent(e); } catch (x) { threw = threw || { x: x }; } };
    ((o._l && o._l[e.type]) || []).slice().forEach(function (h: any) { if (h.once) o.removeEventListener(e.type, h.f); run(h.f); });
    if (o['on' + e.type]) run(o['on' + e.type]);
    if (threw) { w.setTimeout(function () { throw threw.x; }, 0); if (o._tx && o._tx._state === 'live') o._tx._abort(fail('AbortError', 'A handler threw an error.')); }
  }
  function kind(name: string, base: any) { var F: any = ({ [name]: function (this: any) { throw new TypeError('Illegal constructor'); } } as any)[name]; F.prototype = Object.create(base.prototype); define(F.prototype, 'constructor', F); define(F.prototype, Symbol.toStringTag, name); return F; }
  function define(o: any, k: any, v: any) { Object.defineProperty(o, k, { value: v, configurable: true, writable: true }); }
  var Req = kind('IDBRequest', Target), OpenReq = kind('IDBOpenDBRequest', Req), Tx = kind('IDBTransaction', Target), Db = kind('IDBDatabase', Target), Source = kind('IDBSource', Object), Store = kind('IDBObjectStore', Source), Index = kind('IDBIndex', Source), Cursor = kind('IDBCursor', Object), CursorV = kind('IDBCursorWithValue', Cursor), Factory = kind('IDBFactory', Object);
  function make(K: any, props: any) { var o = Object.create(K.prototype); Object.keys(props).forEach(function (k) { o[k] = props[k]; }); return o; }
  function names(list: string[]) { var l: any = list.slice().sort(); define(l, 'contains', function (n: any) { return l.indexOf(String(n)) >= 0; }); define(l, 'item', function (i: number) { return l[i] === undefined ? null : l[i]; }); return l; }
  function request(K: any, tx: any, source: any) { var r = make(K, { readyState: 'pending', source: source, transaction: tx, onsuccess: null, onerror: null, _tx: tx, _r: undefined, _e: null }); return r; }
  ['result', 'error'].forEach(function (k) { Object.defineProperty(Req.prototype, k, { configurable: true, get: function (this: any) { if (this.readyState === 'pending') throw fail('InvalidStateError', 'The request has not finished.'); return k === 'result' ? this._r : this._e; } }); });

  /* transactions */
  function begin(db: any, conn: any, scope: string[], mode: string) {
    var tx = make(Tx, { db: conn, mode: mode, objectStoreNames: names(scope), error: null, oncomplete: null, onerror: null, onabort: null, _db: db, _scope: scope, _state: 'wait', _q: [], _undo: Object.create(null), _wrote: false, _stores: {}, durability: 'default' });
    db.queue.push(tx); later(function () { pump(db); }); return tx;
  }
  function pump(db: any) {
    db.queue.forEach(function (tx: any, i: number) {
      if (tx._state !== 'wait') return;
      for (var j = 0; j < i; j++) { var o = db.queue[j]; if ((o.mode !== 'readonly' || tx.mode !== 'readonly') && (o.mode === 'versionchange' || tx.mode === 'versionchange' || o._scope.some(function (n: string) { return tx._scope.indexOf(n) >= 0; }))) return; }
      tx._state = 'live'; later(function () { step(tx); });
    });
  }
  function step(tx: any) {
    if (tx._state !== 'live') return;
    var job = tx._q.shift();
    if (!job) { finish(tx, 'complete'); return; }
    var r = job.r; r.readyState = 'done';
    try { r._r = job.f(); r._e = null; } catch (e) { r._r = undefined; r._e = e; }
    if (!r._e) send(r, event('success', r));
    else { var e = event('error', r); [r, tx, tx.db].forEach(function (o) { if (!e._stop) send(o, e); }); if (!e.defaultPrevented && tx._state === 'live') tx._abort(r._e); }
    if (tx._state === 'live') later(function () { step(tx); });
  }
  function finish(tx: any, type: string) {
    tx._state = 'done'; tx._db.queue = tx._db.queue.filter(function (t: any) { return t !== tx; });
    if (type === 'complete' && tx._wrote) touch(tx._db.name);
    send(tx, event(type, tx)); if (type === 'abort') send(tx.db, event(type, tx)); if (tx._after) tx._after(type === 'complete'); pump(tx._db);
  }
  Tx.prototype._abort = function (err: any) {
    var tx = this, q = tx._q; tx._state = 'ending'; tx._q = []; tx.error = err;
    Object.keys(tx._undo).forEach(function (n) { var u = tx._undo[n]; if (u) tx._db.stores[n] = u; else delete tx._db.stores[n]; });
    later(function () { q.forEach(function (j: any) { j.r.readyState = 'done'; j.r._e = fail('AbortError', 'The transaction was stopped.'); send(j.r, event('error', j.r)); }); finish(tx, 'abort'); });
  };
  Tx.prototype.abort = function () { if (this._state !== 'live' && this._state !== 'wait') throw fail('InvalidStateError', 'The transaction has finished.'); this._abort(null); };
  Tx.prototype.commit = function () { /* it completes by itself once nothing is left to do */ };
  Tx.prototype.objectStore = function (n: string) {
    if (this._state === 'done') throw fail('InvalidStateError', 'The transaction has finished.');
    if (this._scope.indexOf(String(n)) < 0 || !this._db.stores[n]) throw fail('NotFoundError', 'There is no object store called "' + n + '" in this transaction.');
    return this._stores[n] || (this._stores[n] = storeOf(this, String(n)));
  };
  function storeOf(tx: any, n: string) { var s = tx._db.stores[n]; return make(Store, { name: n, keyPath: s.keyPath, autoIncrement: s.auto, transaction: tx, _n: n }); }
  Object.defineProperty(Store.prototype, 'indexNames', { configurable: true, get: function (this: any) { return names(Object.keys(raw(this).indexes)); } });
  function raw(s: any) { var x = s.transaction._db.stores[s._n]; if (!x) throw fail('InvalidStateError', 'The object store was deleted.'); return x; }
  function ask(src: any, f: () => any, writing?: boolean) {
    var tx = src.transaction || src.objectStore.transaction;
    if (tx._state !== 'live' && tx._state !== 'wait') throw fail('TransactionInactiveError', 'The transaction has finished. Start a new one for this request.');
    if (writing && tx.mode === 'readonly') throw fail('ReadOnlyError', 'The transaction is read only. Open it with "readwrite".');
    var r = request(Req, tx, src); tx._q.push({ r: r, f: f }); return r;
  }
  /** Copies a store the first time a transaction changes it, so abort can put it back. */
  function change(tx: any, n: string) { var s = tx._db.stores[n]; tx._wrote = true; if (!(n in tx._undo)) tx._undo[n] = Object.assign({}, s, { recs: s.recs.slice(), indexes: Object.assign({}, s.indexes) }); s.cache = null; return s; }
  function rows(s: any, ix: string | null): any[] {
    if (ix === null) return s.recs;
    var c = s.cache = s.cache || {}; if (c[ix]) return c[ix];
    var d = s.indexes[ix], out: any[] = []; if (!d) throw fail('InvalidStateError', 'The index was deleted.');
    s.recs.forEach(function (r: any) { var k = dig(r.v, d.keyPath); (d.multiEntry && isArr(k) ? k.filter(function (x, i) { return rank(x) && !k.slice(0, i).some(function (y: any) { return rank(y) && !cmp(x, y); }); }) : rank(k) ? [k] : []).forEach(function (x: any) { out.push({ k: x, p: r.k, v: r.v }); }); });
    out.sort(function (a, b) { return cmp(a.k, b.k) || cmp(a.p, b.p); }); return (c[ix] = out);
  }
  function put(s: any, v: any, key: any, over: boolean) {
    if (s.keyPath !== null) {
      key = dig(v, s.keyPath);
      if (key === undefined && s.auto) { key = s.next; var ps = String(s.keyPath).split('.'), o = v; ps.slice(0, -1).forEach(function (p) { o = o[p] = o[p] === undefined ? {} : o[p]; }); o[ps[ps.length - 1]] = key; }
    } else if (key === undefined && s.auto) key = s.next;
    valid(key); if (typeof key === 'number' && s.auto && key >= s.next) s.next = Math.floor(key) + 1;
    var i = at(s.recs, key), hit = s.recs[i] && !cmp(s.recs[i].k, key);
    if (hit && !over) throw fail('ConstraintError', 'A record with this key already exists.');
    Object.keys(s.indexes).forEach(function (n) { if (!s.indexes[n].unique) return; var k = dig(v, s.indexes[n].keyPath); if (rank(k) && s.recs.some(function (r: any) { var o = dig(r.v, s.indexes[n].keyPath); return rank(o) && !cmp(o, k) && cmp(r.k, key); })) throw fail('ConstraintError', 'Another record has the same value in the unique index "' + n + '".'); });
    s.recs.splice(i, hit ? 1 : 0, { k: key, v: v }); s.cache = null; return key;
  }
  function writer(over: boolean) {
    return function (this: any, v: any, key: any) {
      var self = this, s = raw(self); v = clone(v);
      if (s.keyPath !== null && key !== undefined) throw fail('DataError', 'This store takes its key from "' + s.keyPath + '", so no key can be given.');
      var k = s.keyPath !== null ? dig(v, s.keyPath) : key; if (k !== undefined || !s.auto) valid(k); if (key !== undefined) key = clone(key);
      return ask(self, function () { return put(change(self.transaction, self._n), v, key, over); }, true);
    };
  }
  Store.prototype.put = writer(true); Store.prototype.add = writer(false);
  Store.prototype.delete = function (q: any) { var self = this; if (q === undefined) throw fail('DataError', 'delete() needs a key.'); var r = rangeOf(q); return ask(self, function () { var s = change(self.transaction, self._n); s.recs = s.recs.filter(function (x: any) { return !inside(r, x.k); }); return undefined; }, true); };
  Store.prototype.clear = function () { var self = this; return ask(self, function () { change(self.transaction, self._n).recs = []; return undefined; }, true); };
  /** The matching rows of a store or an index. */
  function match(src: any, r: any): any[] { var ix = src instanceof Index, list = rows(raw(ix ? src.objectStore : src), ix ? src.name : null); if (r && r.lower !== undefined && r.upper !== undefined && !cmp(r.lower, r.upper)) { var out: any[] = []; for (var i = at(list, r.lower); i < list.length && !cmp(list[i].k, r.lower); i++) out.push(list[i]); return out; } return r ? list.filter(function (x) { return inside(r, x.k); }) : list; }
  function pk(x: any) { return clone('p' in x ? x.p : x.k); }
  Source.prototype.get = function (q: any) { var self = this, r = rangeOf(q instanceof R ? q : valid(q)); return ask(self, function () { var x = match(self, r)[0]; return x ? clone(x.v) : undefined; }); };
  Source.prototype.getKey = function (q: any) { var self = this, r = rangeOf(q); return ask(self, function () { var x = match(self, r)[0]; return x ? pk(x) : undefined; }); };
  Source.prototype.getAll = function (q: any, n: any) { var self = this, r = rangeOf(q); return ask(self, function () { return match(self, r).slice(0, n || undefined).map(function (x) { return clone(x.v); }); }); };
  Source.prototype.getAllKeys = function (q: any, n: any) { var self = this, r = rangeOf(q); return ask(self, function () { return match(self, r).slice(0, n || undefined).map(pk); }); };
  Source.prototype.count = function (q: any) { var self = this, r = rangeOf(q); return ask(self, function () { return match(self, r).length; }); };
  function opener(K: any) { return function (this: any, q: any, dir: any) {
    var self = this, r = rangeOf(q), c = make(K, { source: self, direction: dir || 'next', key: undefined, primaryKey: undefined, request: null, _r: r, _go: false });
    c.request = ask(self, function () { return seek(c, function () { return true; }); }); return c.request;
  }; }
  Source.prototype.openCursor = opener(CursorV); Source.prototype.openKeyCursor = opener(Cursor);
  function seek(c: any, ok: (x: any) => boolean) {
    var back = /^prev/.test(c.direction), uniq = /unique$/.test(c.direction), list = match(c.source, c._r).filter(ok), x;
    if (back && uniq && list.length) { var k = list[list.length - 1].k; x = list.filter(function (y) { return !cmp(y.k, k); })[0]; } else x = back ? list[list.length - 1] : list[0];
    if (!x) return null;
    c.key = clone(x.k); c.primaryKey = pk(x); if (c instanceof CursorV) c.value = clone(x.v); c._go = true; return c;
  }
  function advance(c: any, ok: (x: any) => boolean, times: number) {
    if (!c._go) throw fail('InvalidStateError', 'The cursor is already moving, or has reached the end.');
    var tx = c.request._tx; if (tx._state !== 'live') throw fail('TransactionInactiveError', 'The transaction has finished.');
    c._go = false; c.request.readyState = 'pending';
    tx._q.push({ r: c.request, f: function () { for (var i = 0, got: any = c; i < times && got; i++) got = seek(c, i ? past(c) : ok); return got; } });
  }
  function past(c: any) { var k = c.key, p = c.primaryKey, back = /^prev/.test(c.direction), uniq = /unique$/.test(c.direction); return function (x: any) { var d = cmp(x.k, k); if (!d && !uniq) d = cmp('p' in x ? x.p : x.k, p); return back ? d < 0 : d > 0; }; }
  Cursor.prototype.continue = function (k: any) { var c = this, on = past(c), back = /^prev/.test(c.direction); if (k !== undefined) { valid(k); if (back ? cmp(k, c.key) >= 0 : cmp(k, c.key) <= 0) throw fail('DataError', 'The key is behind the cursor.'); } advance(c, function (x) { return on(x) && (k === undefined || (back ? cmp(x.k, k) <= 0 : cmp(x.k, k) >= 0)); }, 1); };
  Cursor.prototype.advance = function (n: any) { if (!(n > 0)) throw new TypeError('advance() needs a number above 0.'); advance(this, past(this), n); };
  Cursor.prototype.continuePrimaryKey = function (k: any, p: any) { var on = past(this); advance(this, function (x) { return on(x) && (cmp(x.k, k) || cmp(x.p, p)) >= 0; }, 1); };
  Cursor.prototype.update = function (v: any) { var s = storeAt(this), key = this.primaryKey; if (s.keyPath !== null && cmp(dig(v, s.keyPath), key)) throw fail('DataError', 'update() cannot change the key.'); v = clone(v); return ask(s, function () { return put(change(s.transaction, s._n), v, key, true); }, true); };
  Cursor.prototype.delete = function () { return storeAt(this).delete(this.primaryKey); };
  function storeAt(c: any) { return c.source instanceof Index ? c.source.objectStore : c.source; }
  function upgrading(s: any) { var tx = s.transaction; if (tx.mode !== 'versionchange') throw fail('InvalidStateError', 'This is only possible while the database is being upgraded.'); return tx; }
  function indexOf(store: any, n: string) { var d = raw(store).indexes[n]; if (!d) throw fail('NotFoundError', 'There is no index called "' + n + '".'); return make(Index, { name: n, keyPath: d.keyPath, unique: d.unique, multiEntry: d.multiEntry, objectStore: store }); }
  Store.prototype.index = function (n: any) { return indexOf(this, String(n)); };
  Store.prototype.createIndex = function (n: any, path: any, o: any) { var tx = upgrading(this), s = change(tx, this._n); n = String(n); if (s.indexes[n]) throw fail('ConstraintError', 'The index "' + n + '" already exists.'); s.indexes[n] = { keyPath: path, unique: !!(o && o.unique), multiEntry: !!(o && o.multiEntry) }; return indexOf(this, n); };
  Store.prototype.deleteIndex = function (n: any) { var tx = upgrading(this), s = change(tx, this._n); if (!s.indexes[n]) throw fail('NotFoundError', 'There is no index called "' + n + '".'); delete s.indexes[n]; };

  /* databases */
  Object.defineProperty(Db.prototype, 'objectStoreNames', { configurable: true, get: function (this: any) { return names(Object.keys(this._db.stores)); } });
  Object.defineProperty(Db.prototype, 'version', { configurable: true, get: function (this: any) { return this._v; } });
  Db.prototype.close = function () { var self = this; self._closed = true; self._db.open = self._db.open.filter(function (c: any) { return c !== self; }); };
  Db.prototype.transaction = function (scope: any, mode: any) {
    if (this._closed) throw fail('InvalidStateError', 'The database connection is closed.'); if (this._up) throw fail('InvalidStateError', 'The database is still being upgraded.');
    var self = this, list = (typeof scope === 'string' ? [scope] : Array.from(scope)) as string[]; mode = mode || 'readonly';
    if (!list.length) throw fail('InvalidAccessError', 'A transaction needs at least one object store.');
    list.forEach(function (n) { if (!self._db.stores[n]) throw fail('NotFoundError', 'There is no object store called "' + n + '".'); });
    if (mode !== 'readonly' && mode !== 'readwrite') throw new TypeError('The mode is "readonly" or "readwrite".');
    return begin(self._db, self, list, mode);
  };
  Db.prototype.createObjectStore = function (n: any, o: any) {
    var tx = this._up; n = String(n); if (!tx) throw fail('InvalidStateError', 'Stores can only be created while the database is being upgraded.');
    if (this._db.stores[n]) throw fail('ConstraintError', 'The object store "' + n + '" already exists.');
    if (!(n in tx._undo)) tx._undo[n] = null; tx._wrote = true; tx._scope.push(n); tx.objectStoreNames = names(tx._scope); delete tx._stores[n];
    this._db.stores[n] = { name: n, keyPath: o && o.keyPath !== undefined ? o.keyPath : null, auto: !!(o && o.autoIncrement), next: 1, indexes: {}, recs: [] }; return tx.objectStore(n);
  };
  Db.prototype.deleteObjectStore = function (n: any) {
    var tx = this._up; if (!tx) throw fail('InvalidStateError', 'Stores can only be deleted while the database is being upgraded.'); if (!this._db.stores[n]) throw fail('NotFoundError', 'There is no object store called "' + n + '".');
    change(tx, n); delete this._db.stores[n]; tx._scope = tx._scope.filter(function (x: string) { return x !== n; }); tx.objectStoreNames = names(tx._scope);
  };
  /** Other open connections are asked to close; the change waits until they have. */
  function alone(db: any, r: any, v: any, then: () => void) {
    var tries = 0; db.open.slice().forEach(function (c: any) { send(c, event('versionchange', c, { oldVersion: db.version, newVersion: v })); });
    (function wait() { if (!db.open.length) return then(); if (tries++ === 1) send(r, event('blocked', r, { oldVersion: db.version, newVersion: v })); w.setTimeout(wait, tries < 3 ? 0 : 30); })();
  }
  Factory.prototype.open = function (name: any, v: any) {
    name = String(name); if (v !== undefined && !(v >= 1)) throw new TypeError('The version has to be 1 or more.');
    var r = request(OpenReq, null, null); r.onupgradeneeded = r.onblocked = null; v = v === undefined ? undefined : Math.floor(v);
    var done = function (conn: any) { r.readyState = 'done'; r.transaction = r._tx = null; r._r = conn; r._e = null; send(r, event('success', r)); };
    var refuse = function (e: any) { r.readyState = 'done'; r.transaction = r._tx = null; r._r = undefined; r._e = e; send(r, event('error', r)); };
    later(function start() {
      var db = dbs[name] || (dbs[name] = { name: name, version: 0, stores: Object.create(null), open: [], queue: [] }), old = db.version, want = v === undefined ? old || 1 : v;
      if (db.busy) { w.setTimeout(start, 5); return; }
      if (want < old) return refuse(fail('VersionError', 'The saved database has version ' + old + ', which is newer than ' + want + '.'));
      var conn = make(Db, { name: name, onversionchange: null, onclose: null, onabort: null, onerror: null, _db: db, _v: want });
      if (want === old) { db.open.push(conn); return done(conn); }
      db.busy = true;
      alone(db, r, want, function () {
        db.version = want; db.open.push(conn);
        var tx = begin(db, conn, Object.keys(db.stores), 'versionchange'); conn._up = tx; tx._wrote = true;
        tx._q.push({ r: { readyState: '', _l: null }, f: function () { r.readyState = 'done'; r._r = conn; r.transaction = r._tx = tx; send(r, event('upgradeneeded', r, { oldVersion: old, newVersion: want })); } });
        tx._after = function (ok: boolean) { conn._up = null; db.busy = false; if (ok) return later(function () { done(conn); }); db.version = old; conn.close(); if (!old) delete dbs[name]; refuse(fail('AbortError', 'The upgrade was stopped.')); };
      });
    });
    return r;
  };
  Factory.prototype.deleteDatabase = function (name: any) {
    name = String(name); var r = request(OpenReq, null, null); r.onblocked = null;
    later(function () { var db = dbs[name], old = db ? db.version : 0, end = function () { delete dbs[name]; touch(name); r.readyState = 'done'; r._r = undefined; send(r, event('success', r, { oldVersion: old, newVersion: null })); }; if (db) alone(db, r, null, end); else end(); });
    return r;
  };
  Factory.prototype.databases = function () { return Promise.resolve(Object.keys(dbs).map(function (n) { return { name: n, version: dbs[n].version }; })); };
  Factory.prototype.cmp = function (a: any, b: any) { return cmp(valid(a), valid(b)); };
  var all: any = { indexedDB: make(Factory, {}), IDBRequest: Req, IDBOpenDBRequest: OpenReq, IDBTransaction: Tx, IDBDatabase: Db, IDBObjectStore: Store, IDBIndex: Index, IDBCursor: Cursor, IDBCursorWithValue: CursorV, IDBKeyRange: R, IDBFactory: Factory };
  Object.keys(all).forEach(function (k) { try { Object.defineProperty(w, k, { configurable: true, writable: true, value: all[k] }); } catch (e) { /* locked */ } });
}
