/* Runs a standalone .wasm in the preview: WASI "command" modules (Rust wasm32-wasip1, C with wasi-sdk, Zig, Go GOOS=wasip1,
   SwiftWasm) and plain modules that export functions. The runner is one function that is stringified into the preview page,
   so it uses no imports. WASI is implemented from the preview1 spec (stdout/stderr, args, env, clock, random, exit, stdin from a box);
   there is no file system, so file calls answer "not supported". Everything else a module imports is listed up front. */
export function wasmPage(path: string): string {
  const style = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:dark}html,body{margin:0;background:#0b0d12;color:#e7eaf3;font:15px/1.5 system-ui,sans-serif}' +
    'main{padding:14px;display:grid;gap:10px}h1{font:700 1.05rem system-ui;margin:0}label{display:grid;gap:4px;color:#b4bdd0;font-size:13px}input,textarea{font:14px ui-monospace,Menlo,monospace;color:#e7eaf3;background:#12151d;border:1px solid #2f3750;border-radius:10px;padding:10px;min-height:44px}' +
    'button{min-height:44px;border-radius:12px;border:0;background:#5eead4;color:#04201c;font:700 15px system-ui;padding:0 18px}#out{white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,monospace;background:#05070b;border:1px solid #262c3b;border-radius:12px;padding:12px;min-height:120px;margin:0;overflow:auto}' +
    '.err{color:#fda4af}.sys{color:#a9b2c7}.ok{color:#86efac}.row{display:flex;gap:8px;flex-wrap:wrap}.row button{flex:none}#exports{display:grid;gap:8px}</style>';
  return '<!doctype html><html><head>' + style + '</head><body><main><h1 id="t">WebAssembly</h1>' +
    '<label>Arguments (space separated)<input id="args" autocomplete="off" spellcheck="false" placeholder="e.g. --name world"></label>' +
    '<label>Standard input<textarea id="stdin" rows="2" spellcheck="false" placeholder="Text the program can read from stdin"></textarea></label>' +
    '<div class="row"><button id="run" type="button">Run</button></div><div id="exports"></div><pre id="out" aria-live="polite"></pre></main>' +
    '<script>(' + wasmRunner.toString() + ')(' + JSON.stringify({ path }) + ');<\/script></body></html>';
}

function wasmRunner(o: { path: string }) {
  var $ = function (id: string) { return document.getElementById(id) as any; };
  var out = $('out');
  function write(t: string, cls?: string) { var s = document.createElement('span'); if (cls) s.className = cls; s.textContent = t; out.appendChild(s); out.scrollTop = out.scrollHeight; }
  $('t').textContent = o.path.split('/').pop();
  var ENC = new TextEncoder();
  var cache: any = null;
  async function load() {
    if (cache) return cache;
    var url = ((window as any).__pfUrlFor && (window as any).__pfUrlFor(o.path)) || o.path;
    var buf = await (await fetch(url)).arrayBuffer();
    cache = await WebAssembly.compile(buf);
    return cache;
  }
  async function run() {
    out.textContent = '';
    var mod: any;
    try { mod = await load(); } catch (e: any) { write('Could not load the module: ' + e.message + '\n', 'err'); return; }
    var imports = WebAssembly.Module.imports(mod), exps = WebAssembly.Module.exports(mod);
    var args = [o.path.split('/').pop()!.replace(/\.wasm$/, '')].concat(($('args').value || '').trim().split(/\s+/).filter(Boolean));
    var stdin = ENC.encode($('stdin').value || ''), stdinPos = 0;
    var mem: any = null, decOut = { 1: new TextDecoder(), 2: new TextDecoder() } as any;
    var view = function () { return new DataView(mem.buffer); }, bytes = function () { return new Uint8Array(mem.buffer); };
    var EXIT = { code: 0 };
    var wasi: any = {
      args_sizes_get: function (c: number, s: number) { var v = view(); v.setUint32(c, args.length, true); v.setUint32(s, args.reduce(function (n, a) { return n + ENC.encode(a).length + 1; }, 0), true); return 0; },
      args_get: function (argv: number, buf: number) { var v = view(), b = bytes(); args.forEach(function (a) { var e = ENC.encode(a); v.setUint32(argv, buf, true); argv += 4; b.set(e, buf); b[buf + e.length] = 0; buf += e.length + 1; }); return 0; },
      environ_sizes_get: function (c: number, s: number) { var v = view(); v.setUint32(c, 0, true); v.setUint32(s, 0, true); return 0; },
      environ_get: function () { return 0; },
      clock_res_get: function (_id: number, p: number) { view().setBigUint64(p, BigInt(1000), true); return 0; },
      clock_time_get: function (id: number, _prec: any, p: number) { var ns = id === 0 ? BigInt(Date.now()) * BigInt(1000000) : BigInt(Math.round(performance.now() * 1e6)); view().setBigUint64(p, ns, true); return 0; },
      random_get: function (p: number, n: number) { var b = bytes().subarray(p, p + n); for (var i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(n, i + 65536))); return 0; },
      fd_write: function (fd: number, iovs: number, n: number, pw: number) {
        if (fd !== 1 && fd !== 2) return 8;
        var v = view(), b = bytes(), total = 0;
        for (var i = 0; i < n; i++) { var p = v.getUint32(iovs + i * 8, true), l = v.getUint32(iovs + i * 8 + 4, true); write(decOut[fd].decode(b.subarray(p, p + l), { stream: true }), fd === 2 ? 'err' : ''); total += l; }
        v.setUint32(pw, total, true); return 0;
      },
      fd_read: function (fd: number, iovs: number, n: number, pr: number) {
        if (fd !== 0) return 8;
        var v = view(), b = bytes(), total = 0;
        for (var i = 0; i < n; i++) { var p = v.getUint32(iovs + i * 8, true), l = v.getUint32(iovs + i * 8 + 4, true), k = Math.min(l, stdin.length - stdinPos); b.set(stdin.subarray(stdinPos, stdinPos + k), p); stdinPos += k; total += k; if (k < l) break; }
        v.setUint32(pr, total, true); return 0;
      },
      fd_close: function () { return 0; }, fd_sync: function () { return 0; }, fd_datasync: function () { return 0; }, fd_advise: function () { return 0; }, fd_allocate: function () { return 52; },
      fd_seek: function () { return 70; }, fd_tell: function () { return 70; },     // ESPIPE: the standard streams cannot seek
      fd_fdstat_get: function (fd: number, p: number) { if (fd > 2) return 8; var v = view(); v.setUint8(p, 2); v.setUint16(p + 2, 0, true); v.setBigUint64(p + 8, BigInt(0x1fffffff), true); v.setBigUint64(p + 16, BigInt(0), true); return 0; },
      fd_fdstat_set_flags: function () { return 0; },
      fd_prestat_get: function () { return 8; }, fd_prestat_dir_name: function () { return 8; },   // no preopened directories
      fd_filestat_get: function () { return 52; }, fd_readdir: function () { return 52; },
      proc_exit: function (code: number) { EXIT.code = code; throw EXIT; },
      sched_yield: function () { return 0; }, poll_oneoff: function () { return 52; }, proc_raise: function () { return 52; }
    };
    var importObj: any = {}, unsupported: string[] = [];
    imports.forEach(function (i: any) {
      var m = importObj[i.module] || (importObj[i.module] = {});
      if (i.module === 'wasi_snapshot_preview1' || i.module === 'wasi_unstable') { m[i.name] = wasi[i.name] || function () { return 52; }; if (!wasi[i.name]) unsupported.push(i.module + '.' + i.name + ' (answers "not supported")'); }
      else if (i.kind === 'function') { unsupported.push(i.module + '.' + i.name); m[i.name] = function () { throw new Error('The module called ' + i.module + '.' + i.name + ', which this runner does not provide.'); }; }
      else if (i.kind === 'memory') m[i.name] = new WebAssembly.Memory({ initial: 256, maximum: 65536 });
      else if (i.kind === 'table') m[i.name] = new WebAssembly.Table({ initial: 1024, element: 'anyfunc' });
      else if (i.kind === 'global') m[i.name] = new WebAssembly.Global({ value: 'i32', mutable: false }, 0);
    });
    if (unsupported.length) write('Imports this runner does not provide:\n  ' + unsupported.join('\n  ') + '\n\n', 'sys');
    var inst: any;
    try { inst = await WebAssembly.instantiate(mod, importObj); } catch (e: any) { write('Could not start the module: ' + e.message + '\n', 'err'); return; }
    mem = inst.exports.memory || (Object.keys(importObj).map(function (k) { return importObj[k].memory; }).filter(Boolean)[0]);
    var fns = exps.filter(function (e: any) { return e.kind === 'function' && e.name !== '_start' && e.name !== '_initialize'; }).map(function (e: any) { return e.name; });
    var ex = $('exports'); ex.textContent = '';
    if (inst.exports._start) {
      try { if (inst.exports._initialize) inst.exports._initialize(); inst.exports._start(); write('\n[exit 0]\n', 'ok'); }
      catch (e: any) { if (e === EXIT) write('\n[exit ' + EXIT.code + ']\n', EXIT.code ? 'err' : 'ok'); else write('\n' + (e && e.message || e) + '\n', 'err'); }
    } else {
      if (inst.exports._initialize) inst.exports._initialize();
      write('This module has no _start. Call one of its ' + fns.length + ' exported functions below (numbers only, space separated).\n', 'sys');
    }
    fns.slice(0, 40).forEach(function (name: string) {
      var row = document.createElement('div'); row.className = 'row';
      var inp = document.createElement('input'); inp.placeholder = name + ' arguments'; inp.setAttribute('aria-label', 'Arguments for ' + name); inp.style.flex = '1';
      var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Call ' + name;
      b.onclick = function () { try { var r = inst.exports[name].apply(null, inp.value.trim().split(/\s+/).filter(Boolean).map(function (x: string) { return /^-?\d+$/.test(x) && Math.abs(Number(x)) > 2147483647 ? BigInt(x) : Number(x); })); write(name + '(' + inp.value.trim() + ') = ' + String(r) + '\n'); } catch (e: any) { write(name + ': ' + e.message + '\n', 'err'); } };
      row.appendChild(inp); row.appendChild(b); ex.appendChild(row);
    });
  }
  $('run').onclick = function () { run(); };
  run();
}
