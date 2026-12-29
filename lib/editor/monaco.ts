/* Monaco host (desktop IDE). The self-hosted ESM bundle in /vendor/monaco is
   loaded at run time so it never enters the app bundle; its web workers give
   real HTML/CSS/JSON/TypeScript IntelliSense. */
import { vendorBase } from '../core/env';
import { langOf } from '../core/paths';
import type { Place } from '../core/workspace';
import type { Prefs } from '../core/prefs';
import { monacoTheme, themeById } from '../core/themes';
import { refAt } from './outline';
import { formatCode, minimalChange } from './format';
import type { EditorEvents, EditorHost } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
let loading: Promise<any> | null = null;
const importUrl = new Function('u', 'return import(u)') as (u: string) => Promise<any>;

export function loadMonaco(): Promise<any> {
  if (!loading) {
    if (!document.querySelector('link[data-monaco]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = vendorBase() + 'monaco/editor.css'; l.dataset.monaco = '';
      document.head.appendChild(l);
    }
    loading = importUrl(vendorBase() + 'monaco/editor.js').then((m) => {
      const monaco = m.monaco;
      const ts = monaco.typescript || monaco.languages?.typescript;
      if (ts) {
        for (const d of [ts.typescriptDefaults, ts.javascriptDefaults]) {
          d.setCompilerOptions({ target: 99, module: 99, moduleResolution: 2, jsx: 4, jsxImportSource: 'react', allowJs: true, allowNonTsExtensions: true, esModuleInterop: true, skipLibCheck: true });
          // npm types are not available offline, so only syntax errors are shown.
          d.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
          d.setEagerModelSync(true);
        }
      }
      return monaco;
    }).catch((e) => { loading = null; throw e; });
  }
  return loading;
}

const LANG_FIX: Record<string, string> = { plaintext: 'plaintext', ini: 'ini', shell: 'shell' };

export class MonacoHost implements EditorHost {
  readonly kind = 'monaco' as const;
  private ed: any;
  private models = new Map<string, any>();
  private views = new Map<string, any>();
  private path = '';
  private deco: any = null;
  private hover: any = null;
  private quiet = false;

  static async create(parent: HTMLElement, prefs: Prefs, ev: EditorEvents, /** Asked after the download: another editor may have taken the place by then. */ wanted: () => boolean): Promise<MonacoHost | null> {
    const monaco = await loadMonaco();
    return wanted() ? new MonacoHost(monaco, parent, prefs, ev) : null;
  }
  private constructor(private m: any, parent: HTMLElement, private prefs: Prefs, private ev: EditorEvents) {
    this.refreshTheme();
    this.ed = m.editor.create(parent, {
      model: null, automaticLayout: true, theme: 'pf', fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontLigatures: true,
      smoothScrolling: true, scrollBeyondLastLine: false, fixedOverflowWidgets: true, bracketPairColorization: { enabled: true },
      stickyScroll: { enabled: true }, padding: { top: 8 }, renderLineHighlight: 'all', cursorBlinking: 'smooth', ...this.opts(prefs)
    });
    const K = m.KeyMod, C = m.KeyCode;
    this.ed.addCommand(K.CtrlCmd | C.KeyS, () => ev.onSave());
    this.ed.addCommand(K.CtrlCmd | C.Enter, () => ev.onRun());
    this.ed.addCommand(K.CtrlCmd | C.KeyP, () => ev.onFiles());
    this.ed.addCommand(K.Shift | K.Alt | C.KeyF, () => this.cmd('format'));
    this.ed.onDidChangeModelContent(() => { if (!this.quiet && this.path) ev.onChange(this.path, this.ed.getModel().getValue()); this.stats(); });
    this.ed.onDidChangeCursorSelection(() => this.stats());
    m.editor.onDidChangeMarkers(() => this.stats());
    // Pointing at the name of a picture of the project shows it.
    this.hover = m.languages.registerHoverProvider(['html', 'css', 'scss', 'less', 'javascript', 'typescript', 'markdown'], { provideHover: async (model: any, pos: any) => {
      if (model !== this.ed.getModel()) return null;
      const r = refAt(model.getLineContent(pos.lineNumber), pos.column), url = r && await ev.image?.(this.path, r.ref).catch(() => null);
      return url ? { range: new m.Range(pos.lineNumber, r.from, pos.lineNumber, r.to), contents: [{ value: '![' + r.ref.replace(/[^\w ./-]/g, '') + '](' + url + ')' }] } : null;
    } });
  }
  private opts(p: Prefs) {
    return { fontSize: p.edSize, wordWrap: p.edWrap ? 'on' : 'off', lineNumbers: p.edLines ? 'on' : 'off', minimap: { enabled: p.edMinimap }, tabSize: p.edTab,
      quickSuggestions: p.edComplete, suggestOnTriggerCharacters: p.edComplete, autoClosingBrackets: p.edBrackets ? 'languageDefined' : 'never', renderValidationDecorations: p.edLint ? 'on' : 'off' };
  }
  private stats() {
    const model = this.ed.getModel(); if (!model) return;
    const pos = this.ed.getPosition() || { lineNumber: 1, column: 1 };
    const problems = this.prefs.edLint ? this.m.editor.getModelMarkers({ resource: model.uri }).filter((x: any) => x.severity >= 8).length : 0;
    this.ev.onStats({ line: pos.lineNumber, col: pos.column, lines: model.getLineCount(), problems, cursors: this.ed.getSelections()?.length || 1 });
  }
  private model(path: string, text: string) {
    let md = this.models.get(path);
    if (md && md.getValue() !== text) { this.quiet = true; md.pushEditOperations([], [{ range: md.getFullModelRange(), text }], () => null); this.quiet = false; }
    if (!md) {
      const lang = LANG_FIX[langOf(path)] || langOf(path);
      md = this.m.editor.createModel(text, lang, this.m.Uri.parse('file:///' + path.split('/').map(encodeURIComponent).join('/')));
      md.updateOptions({ tabSize: this.prefs.edTab, insertSpaces: true });
      this.models.set(path, md);
    }
    return md;
  }
  open(path: string, text: string) {
    if (this.path) this.views.set(this.path, this.ed.saveViewState());
    this.path = path;
    this.ed.setModel(this.model(path, text));
    const vs = this.views.get(path); if (vs) this.ed.restoreViewState(vs);
    this.deco?.clear(); this.stats();
  }
  sync(files: Record<string, string>) {
    for (const [p, md] of this.models) {
      if (files[p] === undefined) { if (p !== this.path) { md.dispose(); this.models.delete(p); this.views.delete(p); } continue; }
      if (md.getValue() !== files[p]) {
        const cur = md.getValue(), ch = minimalChange(cur, files[p])!;
        const a = md.getPositionAt(ch.from), b = md.getPositionAt(ch.to);
        this.quiet = true;
        md.pushEditOperations([], [{ range: new this.m.Range(a.lineNumber, a.column, b.lineNumber, b.column), text: ch.insert }], () => null);
        this.quiet = false;
      }
    }
  }
  reveal(line: number, col: number, len = 0) {
    const l = Math.max(1, line), c = Math.max(1, col);
    this.ed.setSelection(new this.m.Range(l, c, l, c + len));
    this.ed.revealLineInCenter(Math.max(1, line));
    this.ed.focus();
  }
  place(): Place | null { const p = this.path && this.ed.getPosition(); return p ? [p.lineNumber, p.column, Math.round(this.ed.getScrollTop())] : null; }
  goTo([line, col, top]: Place) { const p = this.ed.getPosition(); if (p?.lineNumber !== line || p?.column !== col) this.ed.setPosition({ lineNumber: line, column: col }); this.ed.setScrollTop(top); }
  setError(err: { line: number; message: string } | null) {
    this.deco?.clear();
    if (!err) return;
    this.deco = this.ed.createDecorationsCollection([{ range: new this.m.Range(err.line, 1, err.line, 1), options: { isWholeLine: true, className: 'pf-rterr-line', glyphMarginClassName: 'pf-rterr-glyph', hoverMessage: { value: err.message } } }]);
  }
  async cmd(name: 'undo' | 'redo' | 'find' | 'format' | 'comment' | 'problems') {
    const ed = this.ed;
    if (name === 'undo') ed.trigger('pf', 'undo', null);
    else if (name === 'redo') ed.trigger('pf', 'redo', null);
    else if (name === 'find') ed.getAction('actions.find')?.run();
    else if (name === 'comment') ed.getAction('editor.action.commentLine')?.run();
    else if (name === 'problems') ed.getAction('editor.action.marker.next')?.run();
    else if (name === 'format') {
      const md = ed.getModel(), src = md.getValue();
      const out = await formatCode(this.path, src, this.prefs.edTab);
      if (out == null) { await ed.getAction('editor.action.formatDocument')?.run(); return; }
      const ch = minimalChange(src, out);
      if (ch) {
        const a = md.getPositionAt(ch.from), b = md.getPositionAt(ch.to);
        ed.executeEdits('format', [{ range: new this.m.Range(a.lineNumber, a.column, b.lineNumber, b.column), text: ch.insert }]);
        ed.pushUndoStop();
      }
    }
    ed.focus();
  }
  key(act: string) {
    const map: Record<string, string> = { undo: 'undo', redo: 'redo', comment: 'editor.action.commentLine', tab: 'tab', dedent: 'outdent', left: 'cursorLeft', right: 'cursorRight', up: 'cursorUp', down: 'cursorDown', enter: 'type' };
    if (act === 'enter') this.ed.trigger('keyboard', 'type', { text: '\n' });
    else if (map[act]) this.ed.trigger('keyboard', map[act], null);
    else this.ed.trigger('keyboard', 'type', { text: act });
    this.ed.focus();
  }
  setPrefs(p: Prefs) {
    this.prefs = p;
    this.ed.updateOptions(this.opts(p));
    for (const md of this.models.values()) md.updateOptions({ tabSize: p.edTab });
    this.refreshTheme();
  }
  refreshTheme() {
    const t = themeById(this.prefs.theme), data = monacoTheme(t) as any;
    if (this.prefs.accent) { data.colors['editorCursor.foreground'] = this.prefs.accent; data.colors['editor.selectionBackground'] = this.prefs.accent + '40'; }
    this.m.editor.defineTheme('pf', data);
    this.m.editor.setTheme('pf');
  }
  focus() { this.ed.focus(); }
  dispose() { this.hover?.dispose(); this.ed.dispose(); for (const md of this.models.values()) md.dispose(); this.models.clear(); }
}
