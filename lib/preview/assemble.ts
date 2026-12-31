/* Assembler: turns a project + target into { html, files } for the frame loader.
   ---------------------------------------------------------------------------
   - Every project file is shipped once (text or Blob) under its own path.
   - Generated variants live under reserved prefixes:
       @m/<path>   ES module (compiled TS/JSX + rewritten imports + sourceURL)
       @c/<path>   classic script (+ sourceURL)
       @w/<path>   the same for a worker, whose imports are direct addresses
       @css/<path> stylesheet with @import inlined and url() resolved
       @cssjs/<path>, @json/<path>, @raw/<path>, @url/<path>  import adapters
       @npm/<file> React, when the project needs no other package (npm-local.ts)
       @rt/boot.js runtime (asset resolver, and in preview the bridge)
   - HTML references become __PFURL__(<key>) placeholders, which the loader
     replaces with blob: URLs. Every injection stays on the line of the tag it
     replaces, so the page's own line numbers are unchanged. */
import { Parser } from 'acorn';
import { ARTIFACT } from '../core/env';
import { ENTRY, isBin, mimeOf, extOf, resolveRef, dirOf, fileMark, type FileMap } from '../core/paths';
import { compileModule, needsCompile } from './compile';
import { GUARD_JS, applyEdits, guardable, loopEdits, unshift, type Edit, type Shift } from './loopguard';
import { SourceMap } from './sourcemap';
import { BRIDGE_MARK, pfAssets, pfBridge, pfNames } from './frame';
import { pfIdb, pfStandins } from './shims';
import { LOCAL_REACT, localReact, onlyLocalReact } from './npm-local';
import { PROBE_JS } from './probe';
import { pfConsole, pfTools } from './devtools';
import { appPage, detectTarget, gameBuildNotes, markdownPage, mediaPage, messagePage, pythonPage, readPackageJson, wasmPage, type Target } from './runtimes';

const escAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** Where relative addresses of a previewed page point; the runtime maps them back to project files. A Claude artifact only allows its own origin here. */
export const PREVIEW_ROOT = ARTIFACT && typeof document !== 'undefined' ? new URL('__preview/', document.baseURI).href.replace(/[?#].*$/, '') : 'https://pocketforge.invalid/';
export interface OutFile { text?: string; blob?: Blob; type: string }
export interface VirtualMap { file: string; lineOffset: number; map: SourceMap | null }
export interface AssembleInput {
  files: FileMap; target?: Target; page?: string; mode: 'preview' | 'export';
  kv?: Record<string, string>; vendor: string;
  getBlob: (id: string) => Promise<Blob | undefined>;
  renderMarkdown?: (md: string) => string;
  decompress?: (bytes: Uint8Array, kind: 'br' | 'gz') => Promise<Uint8Array>;
  patchPath?: string;
  /** Endless-loop guard in project scripts (preview only). On unless false. */ guard?: boolean;
  /** Firefox and Safari count the lines of a script inside a page their own way, and Safari hides its errors: there each one becomes a file of its own. */ apart?: boolean;
  /** Where npm packages come from: esm.sh unless it is down (lib/preview/cdn.ts). */ cdn?: 'jsdelivr';
  emuHtml?: string;                      // emulator host page from lib/emu/page.ts
}
export interface AssembleResult {
  html: string; files: Record<string, OutFile>; notes: string[]; target: Target; page: string;
  maps: Record<string, SourceMap>; virtual: Record<string, VirtualMap>; shifts: Record<string, Shift[]>; sheets: Record<string, string>; cfg: Record<string, unknown>; imports: Record<string, string>;
}

const NODE_BUILTINS = new Set(['fs', 'path', 'os', 'child_process', 'http', 'https', 'net', 'tls', 'crypto', 'stream', 'zlib', 'worker_threads', 'cluster', 'dgram', 'dns', 'readline', 'vm', 'module', 'process', 'buffer', 'url', 'util', 'events', 'assert']);
const JS_EXT = /^(js|mjs|cjs|jsx|ts|tsx|mts|cts)$/;

function getAttr(tag: string, name: string): string | null {
  const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? null) : null;
}
function setAttr(tag: string, name: string, value: string): string {
  const re = new RegExp('(\\s' + name + '\\s*=\\s*)(?:"[^"]*"|\'[^\']*\'|[^\\s>]+)', 'i');
  return tag.replace(re, (_m, pre) => pre + '"' + value.replace(/"/g, '&quot;') + '"');
}
const ph = fileMark;

interface Spec { start: number; end: number; value: string; json: boolean }
const parse = (code: string, module: boolean): any => Parser.parse(code, { ecmaVersion: 'latest', sourceType: module ? 'module' : 'script', allowHashBang: true, allowAwaitOutsideFunction: true });
/** Where a script names other files: imports, import.meta.url, and the scripts it starts as workers. */
function collectSpecifiers(ast: any): { specs: Spec[]; metas: Spec[]; workers: string[] } {
  const found: Spec[] = [], metas: Spec[] = [], workers: string[] = [];
  const isJsonAttr = (attrs: any[] | undefined) => !!attrs && attrs.some((a: any) => (a.key.name || a.key.value) === 'type' && a.value.value === 'json');
  (function walk(n: any) {
    if (!n || typeof n.type !== 'string') return;
    if ((n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration' || (n.type === 'ExportNamedDeclaration' && n.source)) && n.source && typeof n.source.value === 'string')
      found.push({ start: n.source.start, end: n.source.end, value: n.source.value, json: isJsonAttr(n.attributes) });
    if (n.type === 'ImportExpression' && n.source && n.source.type === 'Literal' && typeof n.source.value === 'string') {
      const opt = n.options && n.options.properties && n.options.properties.find((p: any) => (p.key.name || p.key.value) === 'with');
      found.push({ start: n.source.start, end: n.source.end, value: n.source.value, json: !!(opt && isJsonAttr(opt.value.properties)) });
    }
    if (n.type === 'MemberExpression' && !n.computed && n.property.name === 'url' && n.object.type === 'MetaProperty') metas.push({ start: n.start, end: n.end, value: '', json: false });
    if (n.type === 'NewExpression' && (n.callee.name === 'Worker' || n.callee.property?.name === 'Worker') && n.arguments[0]) {
      const a = n.arguments[0], lit = a.type === 'NewExpression' && a.callee.name === 'URL' ? a.arguments[0] : a;
      if (lit?.type === 'Literal' && typeof lit.value === 'string') workers.push(lit.value);
    }
    for (const k in n) {
      if (k === 'type' || k === 'start' || k === 'end' || k === 'loc') continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v);
    }
  })(ast);
  return { specs: found, metas, workers };
}

function cleanVersion(v: unknown): string {
  const s = String(v || '').trim();
  if (!s || /^(latest|\*|x)$/i.test(s) || /^(workspace|file|link|git|github|http|npm):/i.test(s)) return '';
  const m = /\d+(\.\d+){0,2}(-[\w.]+)?/.exec(s);
  return m ? (s.startsWith('^') || s.startsWith('~') ? s[0] + m[0] : m[0]) : '';
}
export function splitBare(spec: string): { name: string; sub: string } {
  const parts = spec.split('/');
  const n = spec.startsWith('@') ? 2 : 1;
  return { name: parts.slice(0, n).join('/'), sub: parts.length > n ? '/' + parts.slice(n).join('/') : '' };
}

export class Assembler {
  out: Record<string, OutFile> = {};
  imports: Record<string, string> = {};
  notes: string[] = [];
  maps: Record<string, SourceMap> = {};
  virtual: Record<string, VirtualMap> = {};
  shifts: Record<string, Shift[]> = {};
  /** The text of every project stylesheet the page uses, so that an edit can be swapped in (cssUpdate). */
  sheets: Record<string, string> = {};
  private guard: boolean;
  private apart = false;
  private building = new Set<string>();
  private noted = new Set<string>();
  private deps: Record<string, string> = {};
  private jsxImportSource = 'react';
  private inlineN = 0;
  /** Something else is loaded from a CDN by its full address, or an npm stylesheet is used. */ private outside = false;
  page = ENTRY;
  target!: Target;

  constructor(private input: AssembleInput) {
    this.guard = input.mode === 'preview' && input.guard !== false;
    const pkg = readPackageJson(input.files);
    if (pkg) this.deps = { ...(pkg.devDependencies || {}), ...(pkg.dependencies || {}) };
    for (const t of ['tsconfig.json', 'jsconfig.json']) {
      const raw = input.files[t];
      if (typeof raw === 'string') {
        try { const j = JSON.parse(raw.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/,\s*([}\]])/g, '$1')); if (j.compilerOptions?.jsxImportSource) this.jsxImportSource = String(j.compilerOptions.jsxImportSource); } catch { /* ignore */ }
      }
    }
    if (!this.deps.react && (this.deps.preact || this.deps['preact/compat'])) this.jsxImportSource = 'preact';
  }
  note(m: string) { if (!this.noted.has(m)) { this.noted.add(m); this.notes.push(m); } }
  has(p: string | null): p is string { return p != null && Object.prototype.hasOwnProperty.call(this.input.files, p); }
  text(p: string): string | null { const e = this.input.files[p]; return typeof e === 'string' ? e : null; }

  /* ----- module graph ----- */
  resolveModule(from: string, spec: string): string | null {
    const base = resolveRef(from, spec.replace(/\?.*$/, ''));
    if (!base) return null;
    const cands = [base, base + '.ts', base + '.tsx', base + '.js', base + '.jsx', base + '.mjs', base + '.json', base + '/index.ts', base + '/index.tsx', base + '/index.js', base + '/index.jsx'];
    if (/\.js$/.test(base)) cands.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'));
    if (/\.jsx$/.test(base)) cands.push(base.replace(/\.jsx$/, '.tsx'));
    return cands.find((c) => this.has(c)) || null;
  }
  esmUrl(spec: string): string {
    let { name, sub } = splitBare(spec);
    // React Native code runs in the browser through react-native-web (same API for View, Text, StyleSheet, Pressable, ...).
    const native = name === 'react-native';
    if (native) { name = 'react-native-web'; sub = ''; }
    const ver = cleanVersion(this.deps[name]);
    const pins = Object.keys(this.deps).filter((d) => d !== name && d !== 'react-native' && cleanVersion(this.deps[d]) && !/^@types\//.test(d))
      .map((d) => d + '@' + cleanVersion(this.deps[d])).join(',');
    // Inside a Claude artifact only a few script CDNs are allowed; jsDelivr serves npm packages as ES modules.
    if (ARTIFACT || this.input.cdn === 'jsdelivr') return 'https://cdn.jsdelivr.net/npm/' + name + (ver ? '@' + ver : '') + sub + '/+esm';
    let url = 'https://esm.sh/' + name + (ver ? '@' + ver : '') + sub;
    if (pins && pins.length < 1800) url += '?deps=' + pins;
    return url;
  }
  /** Points imports at project files and, in the preview, adds the endless-loop guard. `key` is the name the frame reports in errors, `where` the user's own line. */
  async rewrite(code: string, from: string, module: boolean, key = '', where: (line: number) => string = (l) => from + ':' + l, worker = false): Promise<string> {
    let ast: any; try { ast = parse(code, module); } catch { return code; }
    const { specs, metas, workers } = collectSpecifiers(ast), edits: Edit[] = [];
    for (const s of specs) {
      const k = worker ? await this.workerSpec(s, from) : await this.specKey(s, from);
      if (k) edits.push({ from: s.start, to: s.end, text: JSON.stringify(k) });
    }
    if (this.input.mode === 'preview') {
      // A module's own address is a blob: here, which "./x.js" cannot be resolved against. The project address can.
      for (const m of metas) edits.push({ from: m.start, to: m.end, text: JSON.stringify(PREVIEW_ROOT + from) });
      for (const w of workers) { const t = this.resolveModule(from, w); if (t && JS_EXT.test(extOf(t))) await this.worker(t); }
      if (this.guard && guardable(from, code)) edits.push(...loopEdits(ast, code, where));
    }
    const r = applyEdits(code, edits);
    if (key && r.shifts.length) this.shifts[key] = r.shifts;
    return r.code;
  }
  /** Scripts started with new Worker() are shipped a second time: compiled, guarded, and with imports that work without an import map. */
  private async worker(path: string): Promise<string> {
    const k = '@w/' + path;
    if (this.out[k] || this.building.has(k)) return k;
    this.building.add(k);
    let code = this.text(path) ?? '', where = (l: number) => path + ':' + l;
    if (needsCompile(path)) ({ code, where } = await this.compiled(path, code));
    let module = true; try { parse(code, false); module = false; } catch { /* imports, or a mistake the browser will report */ }
    code = await this.rewrite(code, path, module, path, where, true);
    this.out[k] = { text: (this.guard ? GUARD_JS : '') + code + '\n//# sourceURL=pf:' + path, type: 'text/javascript' };
    return k;
  }
  private async workerSpec(s: Spec, from: string): Promise<string | null> {
    if (/^(\.{1,2}\/|\/)/.test(s.value)) { const t = this.resolveModule(from, s.value); if (t && JS_EXT.test(extOf(t))) return ph(await this.worker(t)); this.note(from + ' imports "' + s.value + '", which a worker cannot load here.'); return null; }
    return /^[a-z][a-z0-9+.-]*:/i.test(s.value) ? null : this.esmUrl(s.value);
  }
  /** TypeScript and JSX to JavaScript. A mistake becomes a script that throws it. */
  private async compiled(path: string, code: string): Promise<{ code: string; where: (l: number) => string }> {
    try {
      const c = await compileModule(code, needsCompile(path) ? path : path.replace(/\.(m?js)$/, '.jsx'), { vendorBase: this.input.vendor, jsxImportSource: this.jsxImportSource });
      const map = c.map ? new SourceMap(c.map) : null;
      if (map) this.maps[path] = map;
      return { code: c.code, where: (l) => path + ':' + (map?.original(l, 1)?.line ?? l) };
    } catch (e) {
      const err = e as { errors?: { text: string; location?: { line: number; column: number } }[]; message?: string };
      const first = err.errors && err.errors[0];
      this.note(path + (first?.location ? ':' + first.location.line : '') + ' — ' + (first ? first.text : err.message || 'could not compile'));
      return { code: 'throw new SyntaxError(' + JSON.stringify((first ? first.text : 'Compile error') + (first?.location ? ' (' + path + ':' + first.location.line + ')' : '')) + ');', where: (l) => path + ':' + l };
    }
  }
  private async specKey(s: Spec, from: string): Promise<string | null> {
    const v = s.value;
    if (/^https?:/i.test(v)) this.outside = true;
    if (v.startsWith('@pf/') || /^[a-z][a-z0-9+.-]*:/i.test(v)) return null;
    if (/^(\.{1,2}\/|\/)/.test(v)) {
      const t = this.resolveModule(from, v);
      if (!t) { this.note(from + ' imports "' + v + '", which is not in the project.'); return null; }
      const q = (/\?([a-z]+)/.exec(v) || [])[1] || '', e = extOf(t);
      if (q === 'raw') return this.adapter('@raw/', t, () => 'export default ' + JSON.stringify(this.text(t) ?? '') + ';');
      if (q === 'url') return this.adapter('@url/', t, () => 'export default ' + JSON.stringify(ph(t)) + ';');
      if (JS_EXT.test(e)) return this.module(t);
      if (e === 'css' || e === 'scss' || e === 'less') return this.adapter('@cssjs/', t, () => this.cssModule(t));
      if (e === 'json') {
        if (s.json) { this.imports['@pf/' + t + '?json'] = ph(t); return '@pf/' + t + '?json'; }
        return this.adapter('@json/', t, () => { const txt = this.text(t) ?? 'null'; try { JSON.parse(txt); return 'export default ' + txt + ';'; } catch (err) { this.note(t + ' is not valid JSON: ' + (err as Error).message); return 'export default null;'; } });
      }
      return this.adapter('@url/', t, () => 'export default ' + JSON.stringify(ph(t)) + ';');
    }
    const { name } = splitBare(v);
    if (NODE_BUILTINS.has(name.replace(/^node:/, ''))) { this.note(from + ' imports Node module "' + v + '", which does not exist in the browser. Run it in the Terminal instead.'); return null; }
    if (/\.css$/.test(v)) this.outside = true;
    if (/\.css$/.test(v)) return this.adapter('@npmcss/', v, () => 'const l=document.createElement("link");l.rel="stylesheet";l.href=' + JSON.stringify(this.esmUrl(v).replace(/\?.*$/, '')) + ';document.head.appendChild(l);export default l;');
    if (!this.imports[v]) this.imports[v] = this.esmUrl(v);
    return null;   // bare specifier stays; the import map points it at esm.sh
  }
  private adapter(prefix: string, t: string, gen: () => string): string {
    const key = '@pf/' + t + '?' + prefix.slice(1, -1);
    if (!this.imports[key]) {
      this.out[prefix + t] = { text: gen(), type: 'text/javascript' };
      this.imports[key] = ph(prefix + t);
    }
    return key;
  }
  async module(path: string): Promise<string> {
    const key = '@pf/' + path;
    if (this.imports[key] || this.building.has(key)) return key;
    this.building.add(key);
    let code = this.text(path) ?? '';
    let parsedOk = true, where = (l: number) => path + ':' + l;
    if (!needsCompile(path)) { try { parse(code, true); } catch { parsedOk = false; } }
    if (needsCompile(path) || (!parsedOk && /<[A-Za-z]/.test(code))) ({ code, where } = await this.compiled(path, code));
    code = await this.rewrite(code, path, true, path, where);
    this.out['@m/' + path] = { text: code + '\n//# sourceURL=pf:' + path, type: 'text/javascript' };
    this.imports[key] = ph('@m/' + path);
    return key;
  }
  async classic(path: string): Promise<string> {
    const k = '@c/' + path;
    if (!this.out[k]) {
      const code = await this.rewrite(this.text(path) ?? '', path, false, path);
      this.out[k] = { text: code + '\n//# sourceURL=pf:' + path, type: 'text/javascript' };
    }
    return k;
  }

  /* ----- CSS ----- */
  cssUrls(css: string, from: string): string {
    return css.replace(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^"')]+))\s*\)/gi, (all, a, b, c) => {
      const ref: string = a ?? b ?? c;
      const t = resolveRef(from, ref);
      if (t == null) return all;
      if (!this.has(t)) { this.note(from + ' refers to "' + ref + '", which is not in the project.'); return all; }
      return 'url("' + ph(t) + '")';
    });
  }
  cssText(path: string, depth = 0, seen: Set<string> = new Set()): string {
    if (seen.has(path) || depth > 6) { this.note(path + ' has an @import loop or is nested too deeply.'); return ''; }
    seen.add(path);
    const src = (this.text(path) ?? '').replace(/@import\s+(?:url\(\s*)?(["'])([^"']+)\1\s*\)?\s*([^;]*);/gi, (all, _q, ref, media) => {
      const t = resolveRef(path, ref);
      if (!this.has(t) || extOf(t) !== 'css') return all;
      const inner = this.cssText(t, depth + 1, seen).replace(/\n/g, ' ');
      return media && media.trim() ? '@media ' + media.trim() + '{' + inner + '}' : inner;
    });
    return this.cssUrls(src, path);
  }
  /** A stylesheet the page itself asks for (not one that only another stylesheet imports). */
  sheet(path: string): string { return this.sheets[path] ??= this.cssText(path); }
  cssLink(path: string): string {
    const k = '@css/' + path;
    if (!this.out[k]) this.out[k] = { text: this.sheet(path) + '\n/*# sourceURL=pf:' + path + ' */', type: 'text/css' };
    return k;
  }
  cssModule(path: string): string {
    return 'const s=document.createElement("style");s.dataset.pfFile=' + JSON.stringify(path) + ';s.textContent=' + JSON.stringify(this.sheet(path)) + ';document.head.appendChild(s);export default s.textContent;';
  }

  /* ----- HTML ----- */
  async processHtml(html: string, page: string): Promise<string> {
    const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    const jobs: { start: number; end: number; text: Promise<string> }[] = [];
    let userMap: any = null;
    let m: RegExpExecArray | null;
    while ((m = scriptRe.exec(html))) {
      const all = m[0], attrs = m[1], body = m[2], start = m.index, end = m.index + all.length;
      const type = (getAttr(' ' + attrs, 'type') || '').toLowerCase().trim();
      const lineAt = html.slice(0, start).split('\n').length;
      jobs.push({ start, end, text: (async () => {
        if (type === 'importmap') {
          try { userMap = JSON.parse(body); } catch { this.note(page + ' has an import map that is not valid JSON.'); }
          return '<script type="text/plain" data-pf-importmap="merged">' + body.replace(/[^\n]/g, '') + '<\/script>';
        }
        const isModule = type === 'module';
        const isBabel = type === 'text/babel' || type === 'text/jsx' || type === 'text/tsx' || type === 'text/typescript';
        if (type && !isModule && !isBabel && type !== 'text/javascript' && type !== 'application/javascript') return all;
        const src = getAttr(' ' + attrs, 'src');
        if (src != null) {
          const p = resolveRef(page, src);
          if (p === null) return all;
          const t = this.resolveModule(page, src) || p;
          if (!this.has(t)) { this.note(page + ' loads "' + src + '", which is not in the project.'); return all; }
          if (!JS_EXT.test(extOf(t))) { this.note(page + ' loads "' + src + '" as a script, but it is not JavaScript.'); return all; }
          const asModule = isModule || needsCompile(t) || isBabel;
          const url = asModule ? this.imports[await this.module(t)] : ph(await this.classic(t));
          let a = setAttr(' ' + attrs, 'src', url).slice(1);
          if (asModule && !isModule) a = a.replace(/\stype\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, ' type="module"');
          return '<script' + a + '>' + body + '<\/script>';
        }
        if (isBabel) {
          // Compile in-browser JSX/TS ahead of time (replaces babel-standalone).
          const vname = '@inline/' + (++this.inlineN) + '.' + (type.includes('ts') ? 'tsx' : 'jsx');
          const hasImports = /^\s*import\s/m.test(body);
          try {
            const c = await compileModule(body, vname, { vendorBase: this.input.vendor, jsxImportSource: this.jsxImportSource, jsxFactory: hasImports ? undefined : 'React.createElement' });
            let code = c.code;
            const map = c.map ? new SourceMap(c.map) : null;
            if (hasImports || this.guard) code = await this.rewrite(code, page, hasImports, vname, (l) => page + ':' + (lineAt - 1 + (map?.original(l, 1)?.line ?? l)));
            this.virtual[vname] = { file: page, lineOffset: lineAt - 1, map };
            this.out[vname] = { text: code + '\n//# sourceURL=pf:' + vname, type: 'text/javascript' };
            return '<script' + (hasImports ? ' type="module"' : '') + ' src="' + ph(vname) + '">' + body.replace(/[^\n]/g, '') + '<\/script>';
          } catch (e) {
            const err = e as { errors?: { text: string; location?: { line: number } }[] };
            const f = err.errors && err.errors[0];
            this.note(page + ':' + (lineAt + (f?.location ? f.location.line - 1 : 0)) + ' — ' + (f ? f.text : 'inline script could not compile'));
            return all;
          }
        }
        // Inline scripts get their own sourceURL: inside document.write()n pages the
        // browser's own line numbers are not page-relative, so record the offset.
        if (!body.trim()) return all;
        const vname = '@inline/' + (++this.inlineN) + '.js';
        this.virtual[vname] = { file: page, lineOffset: lineAt - 1, map: null };
        const code = isModule || this.guard || /\b(import|Worker)\s*\(/.test(body) ? await this.rewrite(body, page, isModule, vname, (l) => page + ':' + (lineAt - 1 + l)) : body;
        if (this.apart) {
          this.out[vname] = { text: code + '\n//# sourceURL=pf:' + vname, type: 'text/javascript' };
          // On a script inside the page, async and defer mean nothing (except for modules); on a file they would change the order.
          const own = isModule ? attrs : attrs.replace(/\s(async|defer)(\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?(?=\s|$)/gi, '');
          return '<script' + own + ' src="' + ph(vname) + '">' + body.replace(/[^\n]/g, '') + '<\/script>';
        }
        return '<script' + attrs + '>' + code.replace(/<\/script/gi, '<\\/script') + '\n//# sourceURL=pf:' + vname + '\n<\/script>';
      })() });
    }
    const parts: string[] = [];
    let last = 0;
    for (const j of jobs) { parts.push(this.mediaAndStyles(html.slice(last, j.start), page)); parts.push(await j.text); last = j.end; }
    parts.push(this.mediaAndStyles(html.slice(last), page));
    let outHtml = parts.join('');
    if (userMap && userMap.imports && Object.keys(userMap.imports).length) this.outside = true;   // the page says itself where packages come from
    if (userMap && userMap.imports) for (const k of Object.keys(userMap.imports)) if (!this.imports[k] && typeof userMap.imports[k] === 'string') this.imports[k] = userMap.imports[k];
    return outHtml;
  }
  private mediaAndStyles(html: string, page: string): string {
    html = html.replace(/<link\b[^>]*>/gi, (tag) => {
      const href = getAttr(tag, 'href');
      if (href == null) return tag;
      const t = resolveRef(page, href);
      if (t == null) return tag;
      if (!this.has(t)) { this.note(page + ' links "' + href + '", which is not in the project.'); return tag; }
      const rel = (getAttr(tag, 'rel') || '').toLowerCase();
      if (/stylesheet/.test(rel) && /^(css|scss|less)$/.test(extOf(t))) {
        // Inside a Claude artifact, stylesheets may only come from the page itself or inline <style>; blob: links
        // can be refused. Inline the (already @import-resolved) CSS instead.
        if (ARTIFACT) { const media = getAttr(tag, 'media'); return '<style data-pf-file="' + escAttr(t) + '"' + (media ? ' media="' + escAttr(media) + '"' : '') + '>' + this.sheet(t).replace(/<\/style/gi, '<\\/style') + '\n/*# sourceURL=pf:' + t + ' */</style>'; }
        return setAttr(tag, 'href', ph(this.cssLink(t)));
      }
      if (/modulepreload/.test(rel)) return '';
      if (/\.html?$/.test(t)) return tag;
      return setAttr(tag, 'href', ph(t));
    });
    html = html.replace(/<(img|audio|video|source|track|input|image|embed|object|use|iframe)\b[^>]*>/gi, (tag, name) => {
      for (const a of ['src', 'poster', 'href', 'xlink\\:href', 'data']) {
        const v = getAttr(tag, a);
        if (v == null) continue;
        const t = resolveRef(page, v.split('#')[0]);
        if (t == null) continue;
        if (!this.has(t)) { this.note(page + ' refers to "' + v + '", which is not in the project.'); continue; }
        if (name.toLowerCase() === 'iframe' && /\.html?$/.test(t)) continue;
        tag = setAttr(tag, a, ph(t) + (v.indexOf('#') > 0 ? v.slice(v.indexOf('#')) : ''));
      }
      const srcset = getAttr(tag, 'srcset');
      if (srcset) tag = setAttr(tag, 'srcset', srcset.split(',').map((c) => { const [u, ...d] = c.trim().split(/\s+/); const t = resolveRef(page, u); return (t && this.has(t) ? ph(t) : u) + (d.length ? ' ' + d.join(' ') : ''); }).join(', '));
      return tag;
    });
    html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (_a, o, css, c) => o + this.cssUrls(css, page) + c);
    html = html.replace(/(\sstyle\s*=\s*")([^"]*url\([^"]*)(")/gi, (_a, o, css, c) => o + this.cssUrls(css.replace(/&quot;/g, '"'), page).replace(/"/g, '&quot;') + c);
    return html;
  }

  /** Points React at the copy this site ships, so the page starts without the internet (and an exported file stays complete). */
  private async useLocalReact(): Promise<void> {
    const bare = Object.keys(this.imports).filter((k) => /^https?:/.test(this.imports[k]));
    if (this.outside || !onlyLocalReact(bare, { react: cleanVersion(this.deps.react), dom: cleanVersion(this.deps['react-dom']) })) return;
    let files: Record<string, string>; try { files = await localReact(this.input.vendor); } catch { return; }   // not on this server: the CDN addresses stay
    const add = (name: string) => { this.out['@npm/' + name] = { text: files[name].replace('./core.js', ph('@npm/core.js')), type: 'text/javascript' }; };
    add('core.js');
    for (const k of bare) { add(LOCAL_REACT[k]); this.imports[k] = ph('@npm/' + LOCAL_REACT[k]); }
  }

  /* ----- whole build ----- */
  async run(): Promise<AssembleResult> {
    const files = this.input.files;
    const target = this.input.target || detectTarget(files, this.input.page);
    if (target.kind !== 'web' && target.kind !== 'app') this.guard = false;      // emulators and Python bring their own long loops
    else this.apart = !!this.input.apart && this.input.mode === 'preview';
    this.target = target;
    // 1. Every project file, once.
    for (const p of Object.keys(files)) {
      const e = files[p];
      if (isBin(e)) {
        let blob = await this.input.getBlob(e.id);
        if (!blob) { this.note(p + ' is missing its stored data.'); continue; }
        if (/(^|\/)Build\//.test(p) && /\.(br|gz|unityweb)$/.test(p) && this.input.decompress) {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const gz = bytes[0] === 0x1f && bytes[1] === 0x8b;
          if (gz || /\.br$/.test(p)) {
            try { blob = new Blob([(await this.input.decompress(bytes, gz ? 'gz' : 'br')) as BlobPart]); }
            catch (err) { this.note('Could not decompress ' + p + ': ' + (err as Error).message); }
          }
        }
        const type = /\.wasm(\.br|\.gz|\.unityweb)?$/.test(p) ? 'application/wasm' : /\.js(\.br|\.gz)$/.test(p) ? 'text/javascript' : e.mime || mimeOf(p);
        this.out[p] = { blob: blob.type === type ? blob : new Blob([blob], { type }), type };
      } else {
        this.out[p] = { text: /\.(m?js|cjs)$/.test(p) ? e + '\n//# sourceURL=pf:' + p : e, type: mimeOf(p) };
      }
    }
    // 2. The page for this target.
    let page = target.path || ENTRY, html: string;
    switch (target.kind) {
      case 'web': html = files[page] as string; break;
      case 'app': page = '__app__.html'; html = appPage(target.path, files); break;
      case 'python': html = pythonPage(target.path, this.input.vendor); page = target.path; break;
      case 'markdown': html = markdownPage(this.input.renderMarkdown ? this.input.renderMarkdown(files[target.path] as string) : '<pre>' + String(files[target.path]).replace(/</g, '&lt;') + '</pre>'); page = target.path; break;
      case 'emulator':
        html = this.input.emuHtml || messagePage('Preparing the game', 'Press Run in the Preview tab to start the emulator.');
        page = target.path; break;
      case 'media': html = mediaPage(target.path); page = target.path; break;
      case 'wasm': html = wasmPage(target.path); page = target.path; break;
      case 'server': html = messagePage('This project needs a server', target.why + '. Open the Terminal tab and press "Run in sandbox" to start its dev server; the preview then shows the live server.'); break;
      default: html = messagePage('Nothing to run yet', 'Add an index.html, a src/main.tsx, a .py file, a ROM or a game build — or ask the AI tab to create an app.');
    }
    this.page = page;
    gameBuildNotes(files, page).forEach((n) => this.note(n));
    html = await this.processHtml(html, page);
    await this.useLocalReact();
    // 3. Runtime + import map + base, on the first line of <head>.
    const cfg: Record<string, unknown> = { page, vendor: this.input.vendor };
    const packages = Object.keys(this.imports).filter((k) => /^https?:/.test(this.imports[k])); if (packages.length) cfg.packages = packages;
    if (this.input.mode === 'preview') { cfg.kv = this.input.kv || {}; cfg.root = PREVIEW_ROOT; if (ARTIFACT) cfg.hosted = true; cfg.idb = target.kind === 'web' || target.kind === 'app'; }
    const boot = '(function(){var pf=window.__pf||{};var cfg=pf.cfg||{};(' + pfAssets.toString() + ')(cfg,pf.urls||{});' +
      (this.input.mode === 'preview' ? 'var post=function(m){try{m.__pf="' + BRIDGE_MARK + '";window.parent.postMessage(m,"*")}catch(e){}};var saved=(' + pfStandins.toString() + ')(cfg,window,post);' +
        (cfg.idb ? '(' + pfIdb.toString() + ')(window,saved,post);' : '') +
        'var names=(' + pfNames.toString() + ')();var con=(' + pfConsole.toString() + ')(window,post,function(s){var m=/pf:([^\\s:()]+):(\\d+):(\\d+)/.exec(s);return m?{file:m[1],line:+m[2],col:+m[3]}:null},names);' +
        'var tools=(' + pfTools.toString() + ')(window,cfg,post);(' + pfBridge.toString() + ')(cfg,con,tools,names);' + PROBE_JS : '') + '})();';
    this.out['@rt/boot.js'] = { text: (this.guard ? GUARD_JS : '') + boot, type: 'text/javascript' };
    const prefix = (this.input.mode === 'preview' ? '<base href="' + PREVIEW_ROOT + dirOf(page) + '">' : '') +
      '<script src="' + ph('@rt/boot.js') + '"><\/script>' +
      (Object.keys(this.imports).length ? '<script type="importmap">' + JSON.stringify({ imports: this.imports }).replace(/</g, '\\u003c') + '<\/script>' : '');
    html = injectPrefix(html, prefix);
    return { html, files: this.out, notes: this.notes, target, page, maps: this.maps, virtual: this.virtual, shifts: this.shifts, sheets: this.sheets, cfg, imports: this.imports };
  }
}

/** Puts the prefix on the same line as <head> (or <html>, or the doctype). */
export function injectPrefix(html: string, prefix: string): string {
  const m = /<head\b[^>]*>/i.exec(html) || /<html\b[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html);
  if (m) return html.slice(0, m.index + m[0].length) + prefix + html.slice(m.index + m[0].length);
  return prefix + html;
}

export async function assemble(input: AssembleInput): Promise<AssembleResult> {
  return new Assembler(input).run();
}

/** When only stylesheets of the running page changed: their new text by path, ready to swap in. Null when the page has to start again. */
export function cssUpdate(prev: Pick<AssembleResult, 'sheets' | 'notes' | 'target'>, before: FileMap, after: FileMap): Record<string, string> | null {
  const names = Object.keys(after);
  if (names.length !== Object.keys(before).length || (prev.target.kind !== 'web' && prev.target.kind !== 'app')) return null;
  const changed = names.filter((p) => before[p] !== after[p]);
  if (!changed.length || changed.some((p) => before[p] === undefined || !/^(css|scss|less)$/.test(extOf(p)))) return null;
  const a = new Assembler({ files: after, mode: 'preview', vendor: '', getBlob: async () => undefined }), out: Record<string, string> = {};
  for (const p of Object.keys(prev.sheets)) { const t = a.cssText(p); if (t !== prev.sheets[p]) out[p] = t; }
  // A stylesheet the page does not use, or a new mistake worth a note: start again and say so.
  return Object.keys(out).length && a.notes.every((n) => prev.notes.includes(n)) ? out : null;
}

/** Maps a frame-reported location back to the source the user edited. */
export function mapLocation(r: Pick<AssembleResult, 'maps' | 'virtual'> & { shifts?: AssembleResult['shifts'] }, file: string, line: number, col: number): { file: string; line: number; col: number } {
  col = unshift(r.shifts?.[file], line, col);
  const v = r.virtual[file];
  if (v) {
    const o = v.map ? v.map.original(line, col) : null;
    return { file: v.file, line: (o ? o.line : line) + v.lineOffset, col: o ? o.col : col };
  }
  const m = r.maps[file];
  if (m) { const o = m.original(line, col); if (o) return { file, line: o.line, col: o.col }; }
  return { file, line, col };
}
