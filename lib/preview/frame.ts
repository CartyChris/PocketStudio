/* Code that runs INSIDE the sandboxed preview frame.
   ---------------------------------------------------------------------------
   The frame (sandbox="allow-scripts allow-modals allow-pointer-lock", no
   allow-same-origin) starts as a tiny loader. The studio posts a "boot"
   message holding the page HTML and every project file as a Blob. The loader
   turns each Blob into a blob: URL that belongs to the frame's own opaque
   origin, substitutes __PFURL__(path) placeholders, then document.write()s
   the page. This lets multi-megabyte game builds (Unity, Godot, ROMs) run in a
   fully isolated frame without inlining them as data: URLs.

   These functions are serialised with Function.prototype.toString, so they
   must be self-contained: no imports, no closures over module scope. */

export { BRIDGE_MARK, LOADER_MARK } from './marks';

/** The loader document assigned to iframe.srcdoc. */
/** @param id says which load this is, so its answer is not mistaken for another's */
export function loaderHtml(id = 0): string {
  return '<!doctype html><html><head><meta charset="utf-8"><script>(' + pfLoader.toString() + ')(' + id + ');<\/script></head><body></body></html>';
}

function pfLoader(id: number) {
  'use strict';
  var MARK = 'pf-loader-v3';
  var parentWin = window.parent;
  window.addEventListener('message', function onBoot(ev) {
    if (ev.source !== parentWin) return;
    var d = ev.data;
    if (!d || d.__pf !== MARK || d.type !== 'boot') return;
    window.removeEventListener('message', onBoot);
    var files = d.files || {}, urls: Record<string, string> = Object.create(null), pending: string[] = [];
    var PH = /__PFURL__\(([^)]*)\)/g;
    function sub(text: string) {
      return text.replace(PH, function (_m: string, p: string) { p = p.replace(/%29/g, ')'); return urls[p] || ('https://pocketforge.invalid/missing/' + encodeURIComponent(p)); });
    }
    // Pass 1: files with no placeholders. Pass 2+: files that reference others.
    Object.keys(files).forEach(function (p) {
      var f = files[p];
      if (f && f.text != null && f.text.indexOf('__PFURL__(') >= 0) pending.push(p);
      else urls[p] = URL.createObjectURL(f.blob || new Blob([f.text], { type: f.type }));
    });
    for (var pass = 0; pass < 6 && pending.length; pass++) {
      var next: string[] = [];
      pending.forEach(function (p) {
        var f = files[p], ok = true;
        f.text.replace(PH, function (m: string, q: string) { q = q.replace(/%29/g, ')'); if (!urls[q] && files[q] && pending.indexOf(q) >= 0) ok = false; return m; });
        if (ok || pass === 5) urls[p] = URL.createObjectURL(new Blob([sub(f.text)], { type: f.type }));
        else next.push(p);
      });
      pending = next;
    }
    (window as any).__pf = { urls: urls, cfg: d.cfg || {} };
    document.open();
    document.write(sub(String(d.html || '')));
    document.close();
  });
  parentWin.postMessage({ __pf: MARK, type: 'loader-ready', id: id }, '*');
}

/* Resolves project paths at runtime: fetch(), XMLHttpRequest, Image / Audio /
   media / script / link src, setAttribute and Worker. Runs in preview AND export. */
export function pfAssets(cfg: any, urls: Record<string, string>) {
  'use strict';
  var page = cfg.page || 'index.html', root = cfg.root || '';
  var has = Object.prototype.hasOwnProperty;
  var reverse: Record<string, string> = Object.create(null);
  Object.keys(urls).forEach(function (k) { reverse[urls[k]] = k; });
  (window as any).__pfReverse = reverse;
  function dirOf(p: string) { var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); }
  var baseDir = String(document.baseURI || '').replace(/[?#].*$/, '').replace(/[^\/]*$/, '');
  function toPath(ref: any): string | null {
    if (ref == null) return null;
    var r = String(typeof ref === 'object' && ref.url ? ref.url : ref).trim();
    if (has.call(reverse, r)) return null;                       // already a resolved blob URL
    if (root && r.indexOf(root) === 0) r = '/' + r.slice(root.length);
    else if (baseDir && r.indexOf(baseDir) === 0) r = r.slice(baseDir.length);
    if (!r || /^[a-z][a-z0-9+.-]*:/i.test(r) || r.indexOf('//') === 0 || r.charAt(0) === '#') return null;
    r = r.replace(/[?#].*$/, '');
    try { r = decodeURIComponent(r); } catch (e) { /* keep */ }
    var parts = ((r.charAt(0) === '/' ? '' : dirOf(page)) + r.replace(/^\/+/, '')).split('/'), out: string[] = [];
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] === '' || parts[i] === '.') continue;
      if (parts[i] === '..') { if (!out.length) return null; out.pop(); continue; }
      out.push(parts[i]);
    }
    var key = out.join('/');
    return has.call(urls, key) ? key : null;
  }
  function urlFor(ref: any): string | null { var p = toPath(ref); return p ? urls[p] : null; }
  // A Claude artifact may not fetch data: addresses (glTF models and single-file WebAssembly builds do); a blob: of the same bytes is allowed.
  function readable(ref: any): string | null {
    var u = urlFor(ref); if (u || !cfg.hosted) return u;
    var s = String(ref && typeof ref === 'object' && ref.url ? ref.url : ref); if (!/^data:/i.test(s)) return null;
    try {
      var c = s.indexOf(','), head = s.slice(5, c), text = decodeURIComponent(s.slice(c + 1)), b64 = /;\s*base64\s*$/i.test(head);
      if (!b64) return URL.createObjectURL(new Blob([text], { type: head || 'text/plain' }));
      var raw = atob(text), bytes = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return URL.createObjectURL(new Blob([bytes], { type: head.split(';')[0] }));
    } catch (e) { return null; }
  }
  (window as any).__pfUrlFor = urlFor; (window as any).__pfPath = toPath;
  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (this: any, input: any, init?: any) {
      var u = readable(input);
      if (u) return nativeFetch.call(this, u, init && init.signal ? { signal: init.signal } : undefined);
      return nativeFetch.apply(this, arguments as any);
    } as any;
  }
  try {
    var xo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: any, method: string, url: any) {
      var u = readable(url), args = Array.prototype.slice.call(arguments);
      if (u) { args[0] = 'GET'; args[1] = u; }
      return xo.apply(this, args as any);
    } as any;
  } catch (e) { /* not available */ }
  function patch(proto: any, prop: string) {
    try {
      var d = Object.getOwnPropertyDescriptor(proto, prop);
      if (!d || !d.set) return;
      Object.defineProperty(proto, prop, { configurable: true, enumerable: d.enumerable, get: d.get,
        set: function (this: any, v: any) { d!.set!.call(this, urlFor(v) || v); } });
    } catch (e) { /* locked */ }
  }
  var W = window as any;
  if (W.HTMLImageElement) patch(HTMLImageElement.prototype, 'src');
  if (W.HTMLMediaElement) patch(HTMLMediaElement.prototype, 'src');
  if (W.HTMLSourceElement) patch(HTMLSourceElement.prototype, 'src');
  if (W.HTMLScriptElement) patch(HTMLScriptElement.prototype, 'src');
  if (W.HTMLLinkElement) patch(HTMLLinkElement.prototype, 'href');
  if (W.HTMLIFrameElement) patch(HTMLIFrameElement.prototype, 'src');
  try {
    var sa = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (this: any, name: string, value: any) {
      var n = String(name).toLowerCase();
      if ((n === 'src' || n === 'href' || n === 'poster' || n === 'data') && !(this instanceof HTMLAnchorElement)) {
        var u = urlFor(value);
        if (u) return sa.call(this, name, u);
      }
      return sa.apply(this, arguments as any);
    };
  } catch (e) { /* locked */ }
  if (W.Audio) {
    var NativeAudio = W.Audio;
    var A: any = function Audio(src?: any) { return arguments.length ? new NativeAudio(urlFor(src) || src) : new NativeAudio(); };
    A.prototype = NativeAudio.prototype;
    W.Audio = A;
  }
  if (W.Worker) {
    var NativeWorker = W.Worker;
    var Wk: any = function Worker(src: any, opts?: any) { var u = urlFor(src), k = u && urls['@w/' + reverse[u]]; var made = new NativeWorker(k || u || src, opts); if (W.__pfWorkerError) made.addEventListener('error', W.__pfWorkerError); return made; };
    Wk.prototype = NativeWorker.prototype;
    W.Worker = Wk;
  }
  if (W.Worklet) { var addModule = W.Worklet.prototype.addModule; W.Worklet.prototype.addModule = function (src: any, opts: any) { return addModule.call(this, urlFor(src) || src, opts); }; }
  // Nor may a Claude artifact load a stylesheet from a blob: address. One added by a script is read and put in the page as <style> instead.
  if (cfg.hosted) ['appendChild', 'insertBefore'].forEach(function (k) {
    var add = (Node.prototype as any)[k];
    (Node.prototype as any)[k] = function (this: any, n: any, ref: any) {
      if (!n || n.nodeName !== 'LINK' || !/\bstylesheet\b/i.test(n.rel) || !/^blob:/.test(n.href)) return add.apply(this, arguments);
      var style = document.createElement('style'); if (n.media) style.media = n.media;
      add.call(this, style, ref);
      nativeFetch(n.href).then(function (r) { return r.text(); }).then(function (t) { style.textContent = t; n.dispatchEvent(new Event('load')); }, function () { n.dispatchEvent(new Event('error')); });
      return n;
    };
  });
  // Static <img src> etc. written into the page are rewritten by the assembler;
  // srcset and CSS set from scripts are the documented gaps.
}

/** Chrome names a script by its sourceURL ("pf:js/app.js") in errors and stacks; Safari, and Firefox in error events, by its
    blob: address. This gives such text the names, so one way of reading them works everywhere. Our own runtime keeps its address. */
export function pfNames(): (text: any) => string {
  var reverse: Record<string, string> = (window as any).__pfReverse || {};
  return function (text: any) { return String(text || '').replace(/blob:[^\s()]+?(?=:\d+:\d|$)/g, function (u: string) { var p = reverse[u]; return p && p.indexOf('@rt/') !== 0 ? 'pf:' + p.replace(/^@[cmw]\//, '') : u; }); };
}

/* Preview-only: error capture with file:line, link navigation between pages,
   element picker. Storage and history: shims.ts. Console: devtools.ts. */
export function pfBridge(cfg: any, con: any, tools: any, names: (text: any) => string) {
  'use strict';
  var MARK = 'pf-bridge-v3';
  var parentWin = window.parent, page = cfg.page || 'index.html';
  var reverse: Record<string, string> = (window as any).__pfReverse || {};
  function post(msg: any) { try { msg.__pf = MARK; parentWin.postMessage(msg, '*'); } catch (e) { /* closed */ } }
  function fileOf(filename: string): string | null {
    filename = names(filename); if (!filename) return null;
    if (filename.indexOf('pf:') === 0) return filename.slice(3);
    if (reverse[filename]) return reverse[filename];
    if (/^about:srcdoc/.test(filename)) return page;
    return null;
  }
  function locOf(filename: string, line: number, col: number, stack?: string) {
    stack = names(stack); var f = fileOf(filename), m, re = /pf:([^\s:()]+):(\d+):(\d+)/g;
    if (f && f.indexOf('@rt/') !== 0 && line > 0) return { file: f, line: line | 0, col: col | 0 };
    // Thrown by our own runtime (the endless-loop guard): the first place in the user's code is further down the stack.
    while (stack && (m = re.exec(stack))) if (m[1].indexOf('@rt/') !== 0) return { file: m[1], line: +m[2], col: +m[3] };
    return null;
  }
  window.addEventListener('error', function (ev: any) {
    if (ev.target && ev.target !== window && ev.target.tagName) {
      var t = ev.target, ref = t.getAttribute('src') || t.getAttribute('href') || '';
      var rp = reverse[ref] || (ref.indexOf('blob:') === 0 ? '(project file)' : ref);
      var own = /^@[a-z]+\//.test(rp) ? rp.replace(/^@[a-z]+\//, '') : '', packages: string[] = cfg.packages || [];
      if (own && t.tagName === 'SCRIPT' && t.type === 'module' && packages.length) con.error(own + ' did not start, because a package could not be downloaded: ' + packages.slice(0, 6).join(', ') + '. Check the connection, and that the package name and version exist.', null);
      else con.error('Could not load <' + t.tagName.toLowerCase() + '> ' + (own || rp), null);
      return;
    }
    if (/^ResizeObserver loop/.test(String(ev.message))) return;  // a scheduling notice from the browser, not a fault in the app
    var loc = locOf(ev.filename, ev.lineno, ev.colno, ev.error && ev.error.stack);
    con.error(String(ev.message || 'Error').replace(/^Uncaught /, ''), loc);
  }, true);
  (window as any).__pfWorkerError = function (ev: any) {
    con.error(String(ev.message || 'A worker could not start').replace(/^Uncaught /, '') + ' (in a worker)', locOf(ev.filename, ev.lineno, ev.colno));
  };
  window.addEventListener('unhandledrejection', function (ev: any) {
    var r = ev.reason, loc = r && r.stack ? locOf('', 0, 0, r.stack) : null;
    var what = ''; try { what = r && r.message ? (r.name || 'Error') + ': ' + r.message : r && typeof r === 'object' ? JSON.stringify(r).slice(0, 2000) : String(r); } catch (e) { what = 'a value that cannot be shown'; }
    con.error('Unhandled promise rejection: ' + what, loc);
  });
  // Safari throws when a framed page asks for game controllers without permission, which stops a game loop that polls them. No controllers is the honest answer.
  try { if (navigator.getGamepads) navigator.getGamepads(); } catch (e) { try { Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: function () { return []; } }); } catch (x) { /* locked */ } }
  // Inside a Claude artifact the browser refuses dialogs and downloads for the whole page. Dialogs get a stand-in that says so;
  // files a page wants to save go to the studio, which asks Claude to save them.
  if (cfg.hosted) {
    var said: Record<string, boolean> = {};
    var once = function (what: string, text: string) { if (!said[what]) { said[what] = true; post({ type: 'warn', text: text }); } };
    window.alert = function (m?: any) {
      var old = document.getElementById('pf-alert'); if (old && old.parentNode) old.parentNode.removeChild(old);
      var box = document.createElement('div'), t = document.createElement('p'), b = document.createElement('button');
      box.id = 'pf-alert'; box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-label', 'Message from the page');
      box.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:16px;transform:translateX(-50%);box-sizing:border-box;width:min(360px,calc(100vw - 24px));padding:14px 16px;border-radius:12px;background:#1b2030;color:#f2f4fa;font:15px/1.45 system-ui,sans-serif;text-align:left;box-shadow:0 12px 40px rgba(0,0,0,.5)';
      t.style.cssText = 'margin:0 0 12px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:50vh;overflow:auto;color:inherit'; t.textContent = m === undefined ? '' : String(m).slice(0, 2000);
      b.style.cssText = 'display:block;margin-left:auto;min-height:40px;padding:0 20px;border:0;border-radius:9px;background:#5eead4;color:#04201c;font:600 15px system-ui,sans-serif'; b.textContent = 'OK';
      b.onclick = function () { if (box.parentNode) box.parentNode.removeChild(box); };
      box.appendChild(t); box.appendChild(b); (document.body || document.documentElement).appendChild(box); try { b.focus({ preventScroll: true }); } catch (e) { /* detached */ }
    };
    window.confirm = function (m?: any) { once('confirm', 'confirm() cannot wait for an answer inside Claude, so it answers OK here. On a normal page it asks.'); return true; };
    window.prompt = function (m?: any, d?: any) { once('prompt', 'prompt() cannot wait for an answer inside Claude, so it returns ' + (d === undefined ? 'null' : 'its default value') + ' here. An <input> on the page works everywhere.'); return d === undefined ? null : String(d); };
    var saveFile = function (a: any): boolean {
      var href = String(a.href || ''), name = a.getAttribute('download');
      if (name === null || !/^(blob|data):/.test(href)) return false;
      var send = function (blob: any) { post({ type: 'save-file', name: String(name || 'download').slice(0, 120), blob: blob }); };
      if (href.indexOf('blob:') === 0) fetch(href).then(function (r) { return r.blob(); }).then(send, function () { post({ type: 'warn', text: 'The file "' + name + '" could not be read.' }); });
      else { try { var c = href.indexOf(','), head = href.slice(5, c), body = href.slice(c + 1), raw = /;base64/i.test(head) ? atob(body) : decodeURIComponent(body), n = /;base64/i.test(head) ? new Uint8Array(raw.length) : null; if (n) for (var i = 0; i < raw.length; i++) n[i] = raw.charCodeAt(i); send(new Blob([(n || raw) as any], { type: head.split(';')[0] })); } catch (e) { post({ type: 'warn', text: 'The file "' + name + '" could not be read.' }); } }
      return true;
    };
    var nativeClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: any) { if (!saveFile(this)) nativeClick.call(this); };
    document.addEventListener('click', function (e: any) { var a = !e.defaultPrevented && e.target && e.target.closest ? e.target.closest('a[download]') : null; if (a && saveFile(a)) e.preventDefault(); });
  }
  document.addEventListener('click', function (e: any) {
    if (e.defaultPrevented || e.button !== 0) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (/^javascript:/i.test(href)) return;
    if (reverse[href] || a.hasAttribute('download') && /^(blob|data):/i.test(href)) return;   // a file of the project, or one the page made: saved, not opened
    e.preventDefault();
    if (href.charAt(0) === '#') {
      var id = decodeURIComponent(href.slice(1)), el = id ? (document.getElementById(id) || document.getElementsByName(id)[0]) : null;
      if ((window as any).__pfHash) (window as any).__pfHash(href);   // hash routers listen for hashchange
      if (el && el.scrollIntoView) el.scrollIntoView(); else if (!id) window.scrollTo(0, 0);
      return;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.indexOf('//') === 0) { post({ type: 'external', href: href.slice(0, 500) }); return; }
    post({ type: 'nav', href: href.slice(0, 300) });
  });
  // Forms: app handlers run first (they sit on the form); anything still not
  // prevented here would navigate the sandbox away, so it is stopped and noted.
  document.addEventListener('submit', function (e: any) {
    if (e.defaultPrevented) return;
    e.preventDefault();
    post({ type: 'warn', text: 'A form was submitted without preventDefault(), so the preview kept the page. Handle "submit" in JavaScript to process it.' });
  });
  // Element picker ("edit this with AI"): highlights what is under the pointer,
  // and the next click/tap reports a selector and an HTML excerpt instead of acting.
  var pick: any = null;
  function selectorOf(el: any): string {
    var parts: string[] = [];
    for (var n = el, depth = 0; n && n.nodeType === 1 && n !== document.documentElement && depth < 6; n = n.parentElement, depth++) {
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id)) { parts.unshift('#' + n.id); break; }
      var tag = n.tagName.toLowerCase(), cls = (typeof n.className === 'string' ? n.className : '').trim().split(/\s+/).filter(function (c: string) { return /^[A-Za-z_][\w-]*$/.test(c) && c.indexOf('pf-') !== 0; }).slice(0, 2);
      var s = tag + (cls.length ? '.' + cls.join('.') : '');
      var p = n.parentElement;
      if (p) { var same = Array.prototype.filter.call(p.children, function (c: any) { return c.tagName === n.tagName; }); if (same.length > 1) s += ':nth-of-type(' + (same.indexOf(n) + 1) + ')'; }
      parts.unshift(s);
    }
    return parts.join(' > ');
  }
  function stopPick() {
    if (!pick) return;
    document.removeEventListener('pointermove', pick.move, true); document.removeEventListener('click', pick.click, true);
    document.removeEventListener('keydown', pick.key, true);
    if (pick.box.parentNode) pick.box.parentNode.removeChild(pick.box);
    pick = null;
  }
  function startPick() {
    stopPick();
    var box = document.createElement('div');
    box.setAttribute('data-pf-picker', '');
    box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #5eead4;background:rgba(94,234,212,.12);border-radius:4px;transition:all .06s;display:none;font:600 11px/1.6 system-ui,sans-serif;color:#04201c';
    var tagEl = document.createElement('span');
    tagEl.style.cssText = 'position:absolute;left:-2px;top:-20px;background:#5eead4;padding:0 6px;border-radius:4px 4px 0 0;white-space:nowrap;max-width:80vw;overflow:hidden;text-overflow:ellipsis';
    box.appendChild(tagEl);
    (document.body || document.documentElement).appendChild(box);
    var show = function (el: any) {
      if (!el || !el.getBoundingClientRect || el === box) return;
      var r = el.getBoundingClientRect();
      box.style.display = 'block'; box.style.left = r.left + 'px'; box.style.top = r.top + 'px'; box.style.width = r.width + 'px'; box.style.height = r.height + 'px';
      tagEl.textContent = selectorOf(el).split(' > ').pop() || el.tagName.toLowerCase();
      tagEl.style.top = r.top < 22 ? '100%' : '-20px';
    };
    pick = {
      box: box,
      move: function (e: any) { show(document.elementFromPoint(e.clientX, e.clientY)); },
      click: function (e: any) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        var el = document.elementFromPoint(e.clientX, e.clientY) as any;
        if (!el || el === box) return;
        show(el);
        var html = String(el.outerHTML || ''); if (html.length > 1500) html = html.slice(0, 1500) + '…';
        var text = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        var r = el.getBoundingClientRect();
        post({ type: 'picked', selector: selectorOf(el).slice(0, 400), tag: el.tagName.toLowerCase(), html: html, text: text, id: el.id || '', cls: typeof el.className === 'string' ? el.className.slice(0, 200) : '', w: Math.round(r.width), h: Math.round(r.height) });
        setTimeout(stopPick, 250);
      },
      key: function (e: any) { if (e.key === 'Escape') { stopPick(); post({ type: 'picked', cancel: true }); } }
    };
    document.addEventListener('pointermove', pick.move, true); document.addEventListener('click', pick.click, true);
    document.addEventListener('keydown', pick.key, true);
  }
  // An edited stylesheet takes the place of the old one; the page keeps running. The old one stays until the new one is ready.
  function swapCss(sheets: Record<string, string>) {
    var urls = ((window as any).__pf || {}).urls || {};
    Object.keys(sheets).forEach(function (path) {
      var text = String(sheets[path]).replace(/__PFURL__\(([^)]*)\)/g, function (_m: string, p: string) { return urls[p.replace(/%29/g, ')')] || ''; });
      Array.prototype.forEach.call(document.querySelectorAll('style[data-pf-file]'), function (s: any) { if (s.getAttribute('data-pf-file') === path) s.textContent = text; });
      Array.prototype.forEach.call(document.querySelectorAll('link'), function (old: any) {
        if (old.__pfOld || reverse[old.href] !== '@css/' + path) return;
        var url = URL.createObjectURL(new Blob([text], { type: 'text/css' })), fresh = old.cloneNode(false), end = function () { if (old.parentNode) old.parentNode.removeChild(old); };
        reverse[url] = '@css/' + path; old.__pfOld = true; fresh.href = url; fresh.onload = fresh.onerror = end; old.parentNode.insertBefore(fresh, old.nextSibling);
      });
    });
  }
  // The place in a long page survives a restart, unless the person has moved on already.
  var goal = cfg.scroll, told = 0;
  function there() { return !goal || Math.abs(window.scrollY - goal[1]) < 2; }
  function restore() { if (goal && !there()) window.scrollTo({ left: goal[0], top: goal[1], behavior: 'instant' as ScrollBehavior }); if (there()) goal = null; }
  if (goal) {
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(function (t) { window.addEventListener(t, function () { goal = null; }, { passive: true, capture: true }); });
    document.addEventListener('DOMContentLoaded', restore); window.addEventListener('load', restore);
    [60, 200, 500, 1200, 2500].forEach(function (ms) { setTimeout(function () { restore(); if (ms === 2500) goal = null; }, ms); });
  }
  window.addEventListener('scroll', function () { if (goal || told) return; told = window.setTimeout(function () { told = 0; post({ type: 'scroll', x: window.scrollX, y: window.scrollY }); }, 200); }, { passive: true });
  window.addEventListener('message', function (ev: any) {
    if (ev.source !== parentWin || !ev.data || ev.data.__pf !== MARK) return;
    if (ev.data.type === 'css') { swapCss(ev.data.sheets || {}); return; }
    if (ev.data.type === 'pick') { if (ev.data.on) startPick(); else stopPick(); return; }
    if (ev.data.type === 'eval') {
      // Console input typed by the user in the studio. It runs here, in the sandbox.
      var show = function (v: any) { con.emit('result', [v]); }, bad = function (x: any) { con.emit('error', [x]); };
      try { var r = (0, eval)(String(ev.data.code)); if (r && typeof r.then === 'function') r.then(show, bad); else show(r); }
      catch (err) { bad(err); }
    }
  });
  post({ type: 'ready', sab: typeof SharedArrayBuffer !== 'undefined', idb: !!cfg.idb, rec: !!tools.rec });
}
