/* Runtime registry: decides what a preview target is and, for non-HTML
   targets, generates the host page. Each runtime is a small pluggable node:
   detect -> page. HTML pages go through the assembler unchanged. */
import { ARTIFACT } from '../core/env';
import { ENTRY, extOf, isBin, type FileMap } from '../core/paths';
import { byId, isGameFile, systemForPath } from '../emu/systems';
import { wasmPage } from '../engines/wasi';
import { detectEngine } from '../engines/detect';
export { wasmPage };

export type RuntimeKind = 'web' | 'app' | 'python' | 'markdown' | 'emulator' | 'media' | 'server' | 'wasm' | 'empty';

export { PATCH_EXT, EMU_CDN } from '../emu/systems';

const MEDIA = /^(png|jpe?g|gif|webp|avif|bmp|ico|svg|mp3|wav|ogg|oga|m4a|flac|mp4|webm|mov|pdf|glb|gltf)$/;
const SERVER_DEPS = ['next', 'nuxt', '@sveltejs/kit', 'astro', '@remix-run/react', 'express', 'fastify', 'koa', '@nestjs/core', 'hono', 'vite-plugin-ssr', '@angular/core', 'vue'];

export interface Target { kind: RuntimeKind; path: string; why: string; system?: string; core?: string }

export function readPackageJson(files: FileMap, dir = ''): any | null {
  const p = files[dir + 'package.json'];
  if (typeof p !== 'string') return null;
  try { return JSON.parse(p); } catch { return null; }
}

/** What should run for this project (when no page is chosen) or for a chosen file. */
function emuTarget(path: string, sys: string): Target {
  const s = byId(sys);
  return { kind: 'emulator', path, why: (s ? s.name : 'Game') + ' game', system: sys, core: s?.cores[0] };
}

export function detectTarget(all: FileMap, chosen?: string): Target {
  // Finished exports are results, not the project's own page.
  const files = Object.keys(all).some((p) => p.startsWith('exports/') && p !== chosen) ? Object.fromEntries(Object.entries(all).filter(([p]) => !p.startsWith('exports/') || p === chosen)) as FileMap : all;
  const has = (p: string) => Object.prototype.hasOwnProperty.call(files, p);
  if (chosen && has(chosen)) {
    const e = extOf(chosen);
    if (chosen === 'rom.json') return { kind: 'emulator', path: chosen, why: 'ROM project' };
    if (e === 'html' || e === 'htm') return { kind: 'web', path: chosen, why: 'HTML page' };
    if (e === 'py') return { kind: 'python', path: chosen, why: 'Python script (Pyodide)' };
    if (e === 'md' || e === 'markdown') return { kind: 'markdown', path: chosen, why: 'Markdown document' };
    if (e === 'wasm') return { kind: 'wasm', path: chosen, why: 'WebAssembly module (WASI)' };
    const sys = systemForPath(chosen);
    if (sys && (e !== 'html' && e !== 'htm')) return emuTarget(chosen, sys);
    if (MEDIA.test(e)) return { kind: 'media', path: chosen, why: 'Media file' };
    if (/^(tsx|jsx|ts|js|mjs)$/.test(e)) return { kind: 'app', path: chosen, why: 'Script entry' };
  }
  // A ROM project (rom.json + C or assembly) is built into a cartridge image and played.
  if (has('rom.json') && typeof files['rom.json'] === 'string') return { kind: 'emulator', path: 'rom.json', why: 'ROM project' };
  if (has(ENTRY)) return { kind: 'web', path: ENTRY, why: 'index.html' };
  const pkg = readPackageJson(files);
  const deps = pkg ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } : {};
  const server = SERVER_DEPS.find((d) => d in deps && d !== 'vue');
  if (server && !has('index.html')) return { kind: 'server', path: 'package.json', why: server + ' project — needs a dev server' };
  for (const c of ['src/main.tsx', 'src/main.ts', 'src/main.jsx', 'src/main.js', 'src/index.tsx', 'src/index.ts', 'src/index.jsx', 'src/index.js', 'main.tsx', 'main.ts', 'main.js', 'index.tsx', 'index.ts', 'index.js', 'app.js', 'game.js']) {
    if (has(c)) return { kind: 'app', path: c, why: 'Script entry ' + c };
  }
  const paths = Object.keys(files);
  const html = paths.filter((p) => /\.html?$/i.test(p)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  if (html.length) return { kind: 'web', path: html[0], why: html[0] };
  for (const c of ['main.py', 'app.py', 'game.py', '__main__.py']) if (has(c)) return { kind: 'python', path: c, why: 'Python script' };
  const py = paths.filter((p) => p.endsWith('.py'));
  if (py.length === 1) return { kind: 'python', path: py[0], why: 'Python script' };
  if (has('requirements.txt') || has('pyproject.toml')) return { kind: 'server', path: py[0] || 'requirements.txt', why: 'Python project — run it in the Terminal' };
  const wasm = paths.filter((p) => /\.wasm$/i.test(p)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))[0];
  if (wasm && !paths.some((p) => isGameFile(p, paths))) return { kind: 'wasm', path: wasm, why: 'WebAssembly module (WASI)' };
  const rom = paths.filter((p) => isGameFile(p, paths)).sort((a, b) => (systemForPath(a) === 'auto' ? 1 : 0) - (systemForPath(b) === 'auto' ? 1 : 0) || a.localeCompare(b))[0];
  if (rom) return emuTarget(rom, systemForPath(rom)!);
  const md = paths.find((p) => /^readme\.md$/i.test(p)) || paths.find((p) => p.endsWith('.md'));
  if (md) return { kind: 'markdown', path: md, why: 'Markdown document' };
  const media = paths.find((p) => MEDIA.test(extOf(p)));
  if (media) return { kind: 'media', path: media, why: 'Media file' };
  if (/\b(Cargo\.toml|go\.mod|pom\.xml|build\.gradle|CMakeLists\.txt|Makefile)\b/.test(paths.join(' '))) return { kind: 'server', path: paths[0], why: 'Native project — build and run it in the Terminal' };
  return { kind: 'empty', path: '', why: 'Nothing runnable yet' };
}

/** Game-build detection used for notes in the console. */
export function gameBuildNotes(files: FileMap, page: string): string[] {
  const e = detectEngine(files, page);
  if (!e || e.id === 'wasm') return [];
  const lead = e.id === 'unity' ? 'Unity WebGL build detected' : e.id === 'godot' ? 'Godot web export detected' : e.name + ' web build detected';
  const notes = [lead + (e.version ? ' (' + e.version + ').' : '.')];
  if (e.facts.some((f) => /unpacked automatically/i.test(f))) notes[0] += ' Compressed build files are decompressed automatically for the preview.';
  if (e.threadHelp) notes.push(e.threadHelp + ' Sandboxed previews are not cross-origin isolated, so a threaded build will not start here.');
  e.warnings.forEach((w) => notes.push(w));
  return notes;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const PAGE_STYLE = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:dark}html,body{margin:0;background:#0b0d12;color:#e7eaf3;font:15px/1.5 system-ui,sans-serif}</style>';

export function pythonPage(path: string, vendor: string): string {
  return '<!doctype html><html><head>' + PAGE_STYLE +
    '<style>#out{white-space:pre-wrap;font:13px/1.5 ui-monospace,Menlo,monospace;padding:14px;margin:0}.err{color:#fda4af}.sys{color:#8c95aa}#canvas{display:block;max-width:100%}</style></head><body>' +
    '<pre id="out"><span class="sys">Starting Python…</span>\n</pre><div id="pyapp"></div>' +
    '<script src="' + (ARTIFACT ? '__PFURL__(pf-py/pyodide.js)' : vendor + 'pyodide/pyodide.js') + '"><\/script>' +
    // A plain inline helper (kept out of the bundler) for importing Pyodide's core from a blob: URL.
    '<script>window.__pfImport=function(u){return import(u)};<\/script>' +
    '<script>(' + pyRunner.toString() + ')(' + JSON.stringify({ path, vendor }) + ');<\/script></body></html>';
}
function pyRunner(o: { path: string; vendor: string }) {
  var out = document.getElementById('out')!;
  function write(t: string, cls?: string) { var s = document.createElement('span'); if (cls) s.className = cls; s.textContent = t + '\n'; out.appendChild(s); window.scrollTo(0, document.body.scrollHeight); }
  (async function () {
    var w: any = window;
    try {
      var urls = w.__pf && w.__pf.urls || {};
      var opts: any = { indexURL: o.vendor + 'pyodide/', stdout: function (t: string) { write(t); }, stderr: function (t: string) { write(t, 'err'); } };
      // Claude artifact: Pyodide's files arrive as project files (pf-py/), because this frame may not read the
      // page's files across origins. Its core module is imported from a blob: URL; its own fetches are redirected.
      if (urls['pf-py/pyodide.asm.mjs']) {
        var base = opts.indexURL, f0 = w.fetch.bind(w);
        w.fetch = function (u: any, i: any) { var s = String(u && u.url || u); var k = s.indexOf(base) === 0 ? 'pf-py/' + s.slice(base.length) : ''; return f0(k && urls[k] ? urls[k] : u, i); };
        opts.createPyodideModule = (await w.__pfImport(urls['pf-py/pyodide.asm.mjs'])).default;
        if (urls['pf-py/pyodide-lock.json']) opts.lockFileURL = urls['pf-py/pyodide-lock.json'];
        if (urls['pf-py/python_stdlib.zip']) opts.stdLibURL = urls['pf-py/python_stdlib.zip'];
      }
      var py = await w.loadPyodide(opts);
      // input() needs an answer at once. A dialog gives one; inside a Claude artifact dialogs are refused, so answers are typed below and the program runs again.
      var hosted = !!(w.__pf && w.__pf.cfg && w.__pf.cfg.hosted), answers: string[] = [], at = 0, runs = 0, asked = false;
      if (hosted) try { answers = JSON.parse(w.localStorage.getItem('pf-python-input') || '[]'); } catch (e) { /* none yet */ }
      py.setStdin({ stdin: function () {
        if (!hosted) { var v = prompt('Python input()'); return v == null ? '' : v; }
        if (at < answers.length) { write(answers[at], 'sys'); return answers[at++]; }
        asked = true; return null;
      } });
      var askAgain = function () {
        var form = document.createElement('form'), label = document.createElement('label'), box = document.createElement('textarea'), go = document.createElement('button');
        form.style.cssText = 'display:grid;gap:8px;padding:4px 14px 18px;max-width:520px'; label.textContent = 'This program asks for input. Type its answers, one per line:'; label.htmlFor = 'py-in';
        box.id = 'py-in'; box.rows = Math.max(3, answers.length + 1); box.value = answers.join('\n'); box.style.cssText = 'font:16px/1.5 ui-monospace,Menlo,monospace;padding:10px;border-radius:10px;border:1px solid #5b6478;background:#151a26;color:#e7eaf3';
        go.textContent = 'Run with these answers'; go.style.cssText = 'justify-self:start;min-height:44px;padding:0 18px;border:0;border-radius:10px;background:#5eead4;color:#04201c;font:600 15px system-ui,sans-serif';
        form.appendChild(label); form.appendChild(box); form.appendChild(go);
        form.onsubmit = function (e) { e.preventDefault(); answers = box.value.replace(/\n+$/, '').split('\n'); try { w.localStorage.setItem('pf-python-input', JSON.stringify(answers)); } catch (x) { /* not kept */ } form.remove(); out.innerHTML = ''; void start(); };
        document.body.appendChild(form); window.scrollTo(0, document.body.scrollHeight);
      };
      for (var p of Object.keys(urls)) {
        if (p.charAt(0) === '@' || /^pf-(py|emu)\//.test(p)) continue;
        var dir = p.lastIndexOf('/') > 0 ? p.slice(0, p.lastIndexOf('/')) : '';
        if (dir) py.FS.mkdirTree(dir);
        var buf = new Uint8Array(await (await fetch(urls[p])).arrayBuffer());
        py.FS.writeFile(p, buf);
      }
      var code = py.FS.readFile(o.path, { encoding: 'utf8' });
      out.innerHTML = '';
      try { await py.loadPackagesFromImports(code); } catch (e: any) { write('Could not load some packages: ' + e.message, 'err'); }
      var start = async function () {
        at = 0; asked = false;
        try { await py.runPythonAsync(code, runs++ ? { filename: o.path, globals: py.toPy({ __name__: '__main__' }) } : { filename: o.path }); write('\n[program finished]', 'sys'); if (answers.length) askAgain(); }
        catch (e: any) { if (asked && /EOFError/.test(String(e && e.message))) { askAgain(); return; } fail(e); }
      };
      await start();
    } catch (e: any) { fail(e); }
    function fail(e: any) {
      var msg = String(e && e.message || e);
      // Hide Pyodide's own frames; keep the user's traceback.
      var keep: string[] = [], skip = false;
      msg.split('\n').forEach(function (ln) {
        if (/^\s*File "\/lib\/python/.test(ln)) { skip = true; return; }
        if (/^\s*File "/.test(ln)) skip = false;
        if (!skip || !/^\s{2,}/.test(ln)) keep.push(ln);
      });
      var clean = keep.join('\n').trim();
      write(clean, 'err');
      var lines = clean.match(/File "([^"]+)", line (\d+)/g);
      var last = lines ? /File "([^"]+)", line (\d+)/.exec(lines[lines.length - 1]) : null;
      var summary = clean.split('\n').pop() || 'Python error';
      var err = new Error(summary);
      (err as any).stack = summary + (last ? '\n    at pf:' + last[1].replace(/^\/home\/pyodide\//, '') + ':' + last[2] + ':1' : '');
      console.error(err);
    }
  })();
}

export function markdownPage(bodyHtml: string): string {
  return '<!doctype html><html><head>' + PAGE_STYLE + '<style>body{max-width:760px;margin:0 auto;padding:20px 18px}a{color:#5eead4}pre{background:#151a26;padding:12px;border-radius:10px;overflow:auto}code{font-family:ui-monospace,Menlo,monospace;font-size:.9em}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #2a3142;padding:6px 10px}blockquote{border-left:3px solid #5eead4;margin:0;padding-left:12px;color:#aab3c5}</style></head><body>' + bodyHtml + '</body></html>';
}


export function mediaPage(path: string): string {
  const e = extOf(path), u = '__PFURL__(' + path + ')', name = esc(path);
  let el = '';
  if (/^(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/.test(e)) el = '<img src="' + u + '" alt="' + name + '" style="max-width:100%;image-rendering:auto">';
  else if (/^(mp3|wav|ogg|oga|m4a|flac)$/.test(e)) el = '<audio controls autoplay src="' + u + '" style="width:min(520px,100%)"></audio>';
  else if (/^(mp4|webm|mov)$/.test(e)) el = '<video controls playsinline src="' + u + '" style="max-width:100%;max-height:80vh"></video>';
  else if (e === 'pdf') el = '<iframe src="' + u + '" style="width:100%;height:92vh;border:0"></iframe>';
  else if (e === 'glb' || e === 'gltf') el = '<script type="module" src="' + (ARTIFACT ? 'https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/+esm' : 'https://esm.sh/@google/model-viewer@4') + '"><\/script><model-viewer src="' + u + '" camera-controls auto-rotate style="width:100%;height:80vh"></model-viewer>';
  return '<!doctype html><html><head>' + PAGE_STYLE + '</head><body><div style="padding:16px;display:grid;place-items:center;gap:10px"><div style="opacity:.7;font-size:13px">' + name + '</div>' + el + '</div></body></html>';
}

export function messagePage(title: string, body: string): string {
  return '<!doctype html><html><head>' + PAGE_STYLE + '</head><body><div style="padding:28px 20px;max-width:560px;margin:auto"><h2 style="margin:0 0 8px">' + esc(title) + '</h2><p style="color:#aab3c5">' + esc(body) + '</p></div></body></html>';
}

/** Synthesised host page for script-entry apps (Vite-style projects without index.html). */
export function appPage(entry: string, files: FileMap): string {
  const css = Object.keys(files).filter((p) => /^(src\/)?(index|main|app|styles?)\.css$/i.test(p) && !isBin(files[p]));
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    css.map((c) => '<link rel="stylesheet" href="/' + c + '">').join('') +
    '</head><body><div id="root"></div><div id="app"></div><script type="module" src="/' + entry + '"><\/script></body></html>';
}
