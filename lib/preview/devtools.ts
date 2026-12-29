/* The page's half of the studio's debugging tools: console, network list, performance numbers and recording.
   Serialised into the preview frame like frame.ts: no imports, nothing from module scope. Everything sent from here is
   checked again in logs.ts, because the page's own code can send anything it likes. */

/** Console. Values are sent as small trees (see LogNode in logs.ts), in batches, with a limit on how many a second. */
export function pfConsole(w: any, post: (msg: any) => void, locOf: (stack: string) => any, names?: (text: any) => string) {
  'use strict';
  var named = names || String;
  var PER_SECOND = 400, queue: any[] = [], timer: any = 0, lastFlush = 0, second = 0, calls = 0, dropped = 0, depth = 0, last = '';
  var timers: Record<string, number> = Object.create(null), counts: Record<string, number> = Object.create(null), con = w.console;
  function now() { return w.performance.now(); }
  /** Says how much was left out, in its place in the list. */
  function owe() {
    if (dropped) { queue.push({ l: 'warn', p: [{ t: 's', v: dropped + ' more message' + (dropped > 1 ? 's were' : ' was') + ' left out, because they came too fast.' }], g: depth }); dropped = 0; }
  }
  function flush() {
    if (timer) { w.clearTimeout(timer); timer = 0; }
    owe();
    if (queue.length) { var q = queue; queue = []; last = ''; lastFlush = now(); post({ type: 'logs', items: q }); }
  }
  function add(e: any) {
    var key = ''; try { key = JSON.stringify(e); } catch (x) { return; }
    if (key === last && queue.length) queue[queue.length - 1].n = (queue[queue.length - 1].n || 1) + 1; else { last = key; queue.push(e); }
    // Right away when things are calm, so the last words before a hang are seen; otherwise a few times a second.
    if (queue.length >= 100 || now() - lastFlush > 60) flush(); else if (!timer) timer = w.setTimeout(flush, 60);
  }
  /** False when this second already had its share; nothing is formatted then. */
  function room(max: number) { var s = Math.floor(now() / 1000); if (s !== second) { second = s; calls = 0; owe(); } if (++calls > max) { dropped++; if (!timer) timer = w.setTimeout(flush, 200); return false; } return true; }
  function cls(v: any) { try { var c = Object.getPrototypeOf(v); return c === null ? 'Object' : String((c.constructor && c.constructor.name) || 'Object').slice(0, 60); } catch (e) { return 'Object'; } }
  function short(v: any): string { return typeof v === 'string' ? JSON.stringify(v.slice(0, 80)) : typeof v === 'object' && v ? cls(v) : typeof v === 'symbol' ? String(v) : String(v).slice(0, 80); }
  /** One value as a tree: at most 4 levels, 60 entries a level and 300 parts altogether. */
  function node(v: any, deep: number, left: { n: number }, path: any[]): any {
    left.n--;
    if (typeof v === 'string') return { t: 's', v: v.length > 6000 ? v.slice(0, 6000) + '…' : v };
    if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint' || typeof v === 'symbol') return { t: 'p', v: Object.is(v, -0) ? '-0' : String(v) + (typeof v === 'bigint' ? 'n' : '') };
    if (typeof v === 'function') return { t: 'f', v: String(v.name || '(no name)').slice(0, 80) };
    try {
      if (path.indexOf(v) >= 0) return { t: 'c', v: '(the same ' + cls(v) + ' again)' };
      if (v instanceof Error || Object.prototype.toString.call(v) === '[object Error]') {
        var head = v.name + ': ' + v.message, st = named(v.stack || ''), err: any = { t: 'e', v: (st.indexOf(v.message) >= 0 ? st : head + (st ? '\n' + st : '')).slice(0, 4000) };
        if (v.cause !== undefined && deep > 0) err.e = [['cause', node(v.cause, deep - 1, left, path.concat([v]))]];
        return err;
      }
      if (v instanceof Date) return { t: 'p', v: isNaN(+v) ? 'Invalid Date' : v.toISOString() };
      if (v instanceof RegExp) return { t: 'p', v: String(v).slice(0, 400) };
      if (w.Element && v instanceof w.Element) { var h = String(v.cloneNode(false).outerHTML || ''), at = h.lastIndexOf('</'); return { t: 'x', v: (at > 0 ? h.slice(0, at) : h).slice(0, 300) }; }
      if (typeof Promise !== 'undefined' && v instanceof Promise) return { t: 'c', v: 'Promise' };
      var list = Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView)), map = v instanceof Map, set = v instanceof Set, name = cls(v), size = list ? (v as any).length : map || set ? v.size : 0;
      if (list || map || set) name += '(' + size + ')';
      if (deep <= 0 || left.n <= 0) return { t: 'c', v: name };
      var out: any = { t: list || set ? 'a' : 'o', v: name, e: [] }, inner = path.concat([v]), max = 60, i = 0;
      var each = function (k: string, x: any) { if (out.e.length >= max || left.n <= 0) return false; out.e.push([k, node(x, deep - 1, left, inner)]); return true; };
      if (list) { while (i < size && each(String(i), (v as any)[i])) i++; }
      else if (map || set) { var it = (map ? v.entries() : v.values()) as Iterator<any>, s = it.next(); while (!s.done && (map ? each(short(s.value[0]), s.value[1]) : each(String(i), s.value))) { i++; s = it.next(); } }
      else {
        var keys = Object.keys(v); size = keys.length;
        for (; i < size; i++) { var d = Object.getOwnPropertyDescriptor(v, keys[i]); if (!(d && d.get ? out.e.length < max && out.e.push([keys[i].slice(0, 80), { t: 'c', v: 'computed when read' }]) : each(keys[i].slice(0, 80), d ? d.value : undefined))) break; }
      }
      if (size > i) out.m = size - i;
      return out;
    } catch (e) { return { t: 'c', v: 'a value that cannot be shown' }; }
  }
  function parts(args: ArrayLike<any>): any[] {
    var out: any[] = [], left = { n: 300 }, i = 0, css = '';
    var put = function (n: any, glue: boolean) { if (glue) n.j = 1; if (css) n.css = css; out.push(n); };
    if (typeof args[0] === 'string' && args.length > 1 && /%[sdifoOc%]/.test(args[0])) {
      i = 1; var text = args[0], re = /%([sdifoOc%])/g, m, from = 0, lit = '';
      while ((m = re.exec(text))) {
        lit += text.slice(from, m.index); from = re.lastIndex;
        if (m[1] === '%') { lit += '%'; continue; }
        if (i >= args.length) { lit += m[0]; continue; }
        var a = args[i++];
        if (m[1] === 'c') { if (lit) put({ t: 's', v: lit }, true); lit = ''; css = String(a).slice(0, 300); continue; }
        if (m[1] === 'o' || m[1] === 'O') { if (lit) put({ t: 's', v: lit }, true); lit = ''; put(node(a, 4, left, []), true); continue; }
        lit += m[1] === 's' ? (typeof a === 'object' && a ? short(a) : String(a)) : m[1] === 'f' ? String(typeof a === 'symbol' ? NaN : parseFloat(a)) : String(typeof a === 'symbol' ? NaN : typeof a === 'bigint' ? a : Math.trunc(Number(a)));
      }
      lit += text.slice(from); if (lit) put({ t: 's', v: lit }, true); css = '';
    }
    for (; i < args.length && out.length < 40; i++) put(node(args[i], 4, left, []), false);
    return out;
  }
  /** @param own calls between this function and the page's own code are found by their "pf:" names, so none need counting */
  function emit(level: string, args: ArrayLike<any>, more?: any) {
    var e: any = { l: level, p: parts(args), g: depth }, loc: any = null, i;
    for (i = 0; i < args.length && !loc; i++) if (args[i] instanceof Error) loc = locOf(named(args[i].stack || ''));
    if (!loc && level !== 'result') loc = locOf(named(new Error().stack || ''));
    if (loc) e.at = [loc.file, loc.line, loc.col];
    if (more) Object.keys(more).forEach(function (k) { e[k] = more[k]; });
    add(e);
  }
  function table(data: any, only: any) {
    var rows: any[] = [], cols: string[] = [], plain = false, list: [string, any][] = [];
    if (data instanceof Map) data.forEach(function (v: any, k: any) { if (list.length < 100) list.push([short(k), v]); }); else if (data instanceof Set) data.forEach(function (v: any) { if (list.length < 100) list.push([String(list.length), v]); }); else list = Object.keys(data).slice(0, 100).map(function (k) { return [k, data[k]] as [string, any]; });
    list.forEach(function (r) { var v = r[1]; if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { if (cols.indexOf(k) < 0 && cols.length < 12 && (!Array.isArray(only) || only.indexOf(k) >= 0)) cols.push(k); }); else plain = true; });
    list.forEach(function (r) { var v = r[1], o = v && typeof v === 'object'; rows.push([r[0]].concat(cols.map(function (c) { return o && c in v ? short(v[c]) : ''; }), plain ? [o ? '' : short(v)] : [])); });
    return { h: ['(index)'].concat(cols, plain ? ['Value'] : []), r: rows };
  }
  function wrap(name: string, f: (args: any) => void, quiet?: boolean) {
    var orig = con[name];
    con[name] = function () {
      if (!quiet && !room(name === 'error' || name === 'warn' ? PER_SECOND * 2 : PER_SECOND)) return;
      try { f(arguments); } catch (e) { /* a log must never break the page */ }
      try { if (orig) orig.apply(con, arguments); } catch (e) { /* ignore */ }
    };
  }
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (lv) { wrap(lv, function (a) { emit(lv, a); }); });
  function label(a: any) { return a[0] === undefined ? 'default' : String(a[0]).slice(0, 100); }
  function rest(a: any, from: number) { return Array.prototype.slice.call(a, from); }
  wrap('dir', function (a) { emit('log', [a[0]]); }); wrap('dirxml', function (a) { emit('log', a); });
  wrap('trace', function (a) { var st = named(new Error().stack || '').split('\n').map(function (l) { var m = /(?:at (\S+) \(|^(\S*?)@)?pf:([^\s()]+:\d+):\d+/.exec(l); return m ? '  ' + (m[1] || m[2] || '(page)') + ' ' + m[3] : ''; }).filter(Boolean).slice(0, 12); emit('log', (a.length ? rest(a, 0) : ['Trace']).concat(st.length ? ['\n' + st.join('\n')] : [])); });
  wrap('assert', function (a) { if (!a[0]) emit('error', ['Assertion failed' + (a.length > 1 ? ':' : '')].concat(rest(a, 1))); });
  wrap('table', function (a) { if (a[0] && typeof a[0] === 'object') emit('log', [], { k: 'table', tb: table(a[0], a[1]) }); else emit('log', a); });
  wrap('group', function (a) { emit('log', a.length ? a : ['Group'], { k: 'group' }); if (depth < 20) depth++; }, true);
  wrap('groupCollapsed', function (a) { emit('log', a.length ? a : ['Group'], { k: 'group', shut: 1 }); if (depth < 20) depth++; }, true);
  wrap('groupEnd', function () { if (depth) depth--; }, true);
  wrap('count', function (a) { var k = label(a); counts[k] = (counts[k] || 0) + 1; emit('log', [k + ': ' + counts[k]]); });
  wrap('countReset', function (a) { delete counts[label(a)]; }, true);
  wrap('time', function (a) { var k = label(a); if (k in timers) emit('warn', ['The timer "' + k + '" is already running.']); else timers[k] = now(); }, true);
  function took(a: any) { var k = label(a); if (!(k in timers)) emit('warn', ['There is no timer called "' + k + '".']); else { var ms = now() - timers[k]; emit('log', [k + ': ' + (ms < 1000 ? ms.toFixed(ms < 10 ? 2 : 0) + ' ms' : (ms / 1000).toFixed(2) + ' s')].concat(rest(a, 1))); } }
  wrap('timeLog', took); wrap('timeEnd', function (a) { took([a[0]]); delete timers[label(a)]; });
  wrap('clear', function () { queue = []; dropped = depth = 0; post({ type: 'console-clear' }); }, true);
  return {
    emit: emit, flush: flush,
    /** An error nobody caught, with its place already known. */
    error: function (text: string, loc: any) { if (!room(PER_SECOND * 2)) return; var e: any = { l: 'error', p: [{ t: 's', v: String(text).slice(0, 8000) }], g: 0, x: 1 }; if (loc) e.at = [loc.file, loc.line, loc.col]; add(e); }
  };
}

/** Requests, the performance strip and recording. */
export function pfTools(w: any, cfg: any, post: (msg: any) => void) {
  'use strict';
  var doc = w.document, reverse: Record<string, string> = w.__pfReverse || {}, pathOf = w.__pfPath || function () { return null; }, root = cfg.root || '', parentWin = w.parent, MARK = 'pf-bridge-v3';
  /* ----- network ----- */
  var items: any[] = [], timer: any = 0, total = 0;
  function clock() { return w.performance.now(); }
  function send() { timer = 0; var q = items; items = []; if (q.length) post({ type: 'net', items: q }); }
  function note(e: any) { if (++total > 5000) return; items.push(e); if (items.length >= 50) send(); else if (!timer) timer = w.setTimeout(send, 150); }
  /** The address as the page wrote it, or the project path. Bodies and headers are never read. */
  function describe(ref: any, method: any) {
    var u = String(ref && typeof ref === 'object' && ref.url ? ref.url : ref), own = pathOf(ref) || reverse[u] || null, full = u;
    if (!own) { try { full = new w.URL(u, doc.baseURI).href; } catch (e) { /* as written */ } if (root && full.indexOf(root) === 0) return { m: String(method || 'GET').toUpperCase().slice(0, 10), u: full.slice(root.length).slice(0, 2000), own: 2 }; }
    return { m: String(method || 'GET').toUpperCase().slice(0, 10), u: (own ? own.replace(/^@[a-z]+\//, '') : /^(data|blob):/.test(full) ? full.slice(0, 40) : full).slice(0, 2000), own: own ? 1 : 0 };
  }
  var fetch0 = w.fetch;
  if (fetch0) w.fetch = function (this: any, input: any, init: any) {
    var at = clock(), e: any = describe(input, (init && init.method) || (input && input.method)), p = fetch0.apply(this, arguments);
    e.via = 'fetch';
    p.then(function (r: any) { e.s = r.type === 'opaque' ? -1 : r.status; e.ms = clock() - at; var n = Number(r.headers.get('content-length')); if (n > 0) e.b = n; note(e); },
      function (x: any) { e.s = 0; e.ms = clock() - at; e.why = x && x.name === 'AbortError' ? 'abort' : w.navigator.onLine === false ? 'offline' : 'failed'; note(e); });
    return p;
  };
  var X = w.XMLHttpRequest && w.XMLHttpRequest.prototype;
  if (X) {
    var open0 = X.open, send0 = X.send;
    X.open = function (this: any, m: any, u: any) { try { this.__pfNet = describe(u, m); } catch (e) { /* the browser reports it */ } return open0.apply(this, arguments); };
    X.send = function (this: any) {
      var x = this, at = clock(), e = x.__pfNet, why = '';
      if (e) { x.__pfNet = null; e.via = 'xhr'; ['abort', 'timeout'].forEach(function (t) { x.addEventListener(t, function () { why = t; }); }); x.addEventListener('loadend', function (ev: any) { e.s = x.status; e.ms = clock() - at; if (ev.loaded) e.b = ev.loaded; if (!x.status) e.why = why || (w.navigator.onLine === false ? 'offline' : 'failed'); note(e); }); }
      return send0.apply(this, arguments);
    };
  }
  // Pictures, scripts, styles, fonts and media, as the browser reports them.
  try {
    new w.PerformanceObserver(function (l: any) { l.getEntries().forEach(function (r: any) {
      if (r.initiatorType === 'fetch' || r.initiatorType === 'xmlhttprequest' || /^data:/.test(r.name) || /^@(rt|inline)\//.test(reverse[r.name] || '')) return;
      var e: any = describe(r.name, 'GET'); if (/^blob:/.test(e.u)) return; e.via = String(r.initiatorType || 'other').slice(0, 12); e.s = r.responseStatus || -2; e.ms = r.duration; if (r.encodedBodySize || r.decodedBodySize) e.b = r.decodedBodySize || r.encodedBodySize; note(e);
    }); }).observe({ type: 'resource', buffered: true });
  } catch (e) { /* not in this browser */ }
  w.addEventListener('error', function (ev: any) { var t = ev.target; if (!t || t === w || !t.getAttribute) return; var ref = t.getAttribute('src') || t.getAttribute('href'); if (!ref) return; var e: any = describe(ref, 'GET'); e.via = t.tagName.toLowerCase(); e.s = 0; e.ms = 0; e.why = w.navigator.onLine === false ? 'offline' : 'failed'; note(e); }, true);

  /* ----- performance strip ----- */
  var raf = w.requestAnimationFrame && w.requestAnimationFrame.bind(w), on = 0, long = 0, longs = false;
  try { if ((w.PerformanceObserver.supportedEntryTypes || []).indexOf('longtask') >= 0) { new w.PerformanceObserver(function (l: any) { long += l.getEntries().length; }).observe({ type: 'longtask' }); longs = true; } } catch (e) { /* not in this browser */ }
  /** How far a console game has come: its own frames, which can run slower than the screen. */
  function gameFrames() { try { if (w.PocketPlayer && w.PocketPlayer.machine) return Number(w.PocketPlayer.machine.frames); var g = w.EJS_emulator && w.EJS_emulator.gameManager; return g ? Number(g.getFrameNum()) : -1; } catch (e) { return -1; } }
  function measure(id: number) {
    var from = clock(), prev = from, n = 0, worst = 0, game = gameFrames();
    long = 0;
    (function tick() {
      if (on !== id) return;
      raf(function () {
        var t = clock(); n++; worst = Math.max(worst, t - prev); prev = t;
        if (t - from >= 500) {
          var g = gameFrames(), mem = w.performance.memory;
          post({ type: 'perf', fps: n * 1000 / (t - from), worst: worst, long: longs ? long : -1, heap: mem ? mem.usedJSHeapSize : -1, game: g >= 0 && game >= 0 && g >= game ? (g - game) * 1000 / (t - from) : -1 });
          from = t; n = worst = long = 0; game = g;
        }
        tick();
      });
    })();
  }

  /* ----- recording: the largest canvas, with the sound the page plays through Web Audio ----- */
  var outs: { ref: any; port: number }[] = [], taps: any[] = [], rec: any = null;
  function canRecord() { return !!(w.MediaRecorder && w.HTMLCanvasElement && w.HTMLCanvasElement.prototype.captureStream); }
  if (canRecord() && w.AudioNode && w.WeakRef) {
    var connect0 = w.AudioNode.prototype.connect;
    w.AudioNode.prototype.connect = function (this: any, to: any, port: any) {
      var r = connect0.apply(this, arguments);
      try {
        if (to && to === this.context.destination) {
          if (outs.length > 300) outs = outs.filter(function (o) { return o.ref.deref(); }).slice(-200);
          outs.push({ ref: new w.WeakRef(this), port: port || 0 }); var tap = taps.filter(function (t) { return t.ctx === to.context; })[0]; if (tap) connect0.call(this, tap.to, port || 0);
          else if (rec && rec.sound) listen(this, port || 0);
        }
      } catch (e) { /* the sound still plays */ }
      return r;
    };
  }
  function listen(n: any, port: number) {
    var ctx = n.context, tap = taps.filter(function (t) { return t.ctx === ctx; })[0];
    if (!tap) { if (taps.length || !ctx.createMediaStreamDestination) return; tap = { ctx: ctx, to: ctx.createMediaStreamDestination() }; taps.push(tap); }   // one audio context is what pages use
    connect0.call(n, tap.to, port);
  }
  function record() {
    if (rec) return;
    var best: any = null, area = 0; Array.prototype.forEach.call(doc.querySelectorAll('canvas'), function (c: any) { var r = c.getBoundingClientRect(), a = r.width * r.height; if (c.width && c.height && a > area) { area = a; best = c; } });
    if (!best) { post({ type: 'rec', state: 'failed', why: 'There is no canvas on this page to record. Save a picture instead.' }); return; }
    var stream: any, type = '', chunks: any[] = [];
    try {
      stream = best.captureStream(60);
      taps = []; outs.forEach(function (o) { var n = o.ref.deref(); if (n && n.context.state !== 'closed') listen(n, o.port); });
      if (taps[0]) taps[0].to.stream.getAudioTracks().forEach(function (t: any) { stream.addTrack(t); });
      type = (taps[0] ? ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] : ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']).filter(function (t) { return w.MediaRecorder.isTypeSupported(t); })[0] || '';
      var m = new w.MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 6e6 } : {});
      rec = { m: m, sound: !!taps[0], end: w.setTimeout(stop, 60000) };
      m.ondataavailable = function (e: any) { if (e.data && e.data.size) chunks.push(e.data); };
      m.onstop = function () { var t = (m.mimeType || type || 'video/webm').split(';')[0], b = new w.Blob(chunks, { type: t }); over(); post(b.size ? { type: 'rec', state: 'done', blob: b } : { type: 'rec', state: 'failed', why: 'The recording is empty. Nothing was drawn while it ran.' }); };
      m.onerror = function () { over(); post({ type: 'rec', state: 'failed', why: 'The browser stopped the recording.' }); };
      m.start(1000); post({ type: 'rec', state: 'on', sound: !!taps[0] });
    } catch (e: any) { over(); post({ type: 'rec', state: 'failed', why: e && e.name === 'SecurityError' ? 'The canvas shows a picture from another site, so the browser does not let it be recorded.' : 'This browser could not record the canvas.' }); }
  }
  function over() { if (rec) w.clearTimeout(rec.end); taps.forEach(function (t) { outs.forEach(function (o) { var n = o.ref.deref(); try { if (n && n.context === t.ctx) n.disconnect(t.to); } catch (e) { /* was not connected */ } }); }); taps = []; rec = null; }
  function stop() { if (rec && rec.m.state !== 'inactive') rec.m.stop(); }

  w.addEventListener('message', function (ev: any) {
    var d = ev.data; if (ev.source !== parentWin || !d || d.__pf !== MARK) return;
    if (d.type === 'perf') { if (d.on && !on && raf) measure(on = Date.now()); else if (!d.on) on = 0; }
    else if (d.type === 'record') { if (d.on) record(); else stop(); }
  });
  return { rec: canRecord() };
}
