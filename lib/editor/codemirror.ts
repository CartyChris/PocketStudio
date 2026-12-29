/* CodeMirror 6 host: per-file states, theme from CSS variables, real-parser
   linting, runtime error line marker, mobile key bar commands. */
import { Compartment, EditorState, Prec, StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, crosshairCursor, drawSelection, dropCursor, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers, rectangularSelection, type DecorationSet } from '@codemirror/view';
import { cursorCharLeft, cursorCharRight, cursorLineDown, cursorLineUp, defaultKeymap, history, historyKeymap, indentLess, indentMore, indentWithTab, insertNewlineAndIndent, redo, redoDepth, selectCharLeft, selectCharRight, selectLineDown, selectLineUp, toggleComment, undo, undoDepth } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, insertBracket } from '@codemirror/autocomplete';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { diagnosticCount, lintGutter, lintKeymap, linter, openLintPanel } from '@codemirror/lint';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { tags as t } from '@lezer/highlight';
import { extOf } from '../core/paths';
import type { Place } from '../core/workspace';
import type { Prefs } from '../core/prefs';
import { diagnosticsFor } from './lint';
import { extras } from './cm-extras';
import { formatCode, minimalChange } from './format';
import type { EditorEvents, EditorHost } from './types';

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier, t.self], color: 'var(--sx-kw)' },
  { tag: [t.string, t.special(t.string), t.attributeValue, t.character], color: 'var(--sx-str)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color], color: 'var(--sx-num)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--sx-com)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: 'var(--sx-fn)' },
  { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: 'var(--sx-def)' },
  { tag: [t.propertyName], color: 'var(--sx-prop)' },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.variableName)], color: 'var(--sx-type)' },
  { tag: [t.tagName, t.angleBracket], color: 'var(--sx-tag)' },
  { tag: [t.attributeName], color: 'var(--sx-attr)' },
  { tag: [t.regexp, t.escape], color: 'var(--sx-re)' },
  { tag: [t.operator, t.derefOperator, t.compareOperator, t.arithmeticOperator, t.logicOperator, t.updateOperator], color: 'var(--sx-op)' },
  { tag: [t.meta, t.documentMeta, t.processingInstruction], color: 'var(--sx-meta)' },
  { tag: t.heading, fontWeight: '700', color: 'var(--sx-kw)' },
  { tag: t.link, textDecoration: 'underline' },
  { tag: t.invalid, color: 'var(--danger)' }
]);

const chrome = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--panel)', color: 'var(--text)', fontSize: 'var(--ed-fs)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6', overscrollBehavior: 'contain' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '8px 0' },
  '.cm-line': { padding: '0 12px 0 6px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--sel)' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '.cm-ind': { backgroundImage: 'repeating-linear-gradient(to right, var(--border) 0 1px, transparent 1px calc(var(--tab) * 1ch))', backgroundSize: 'calc(var(--ind) * 1ch) 100%', backgroundPosition: '6px 0', backgroundRepeat: 'no-repeat' },
  '.cm-color': { position: 'relative', display: 'inline-block', width: '1em', height: '1em', margin: '0 .35em 0 0', verticalAlign: '-.12em', borderRadius: '4px', border: '1px solid var(--muted)', cursor: 'pointer' },
  '.cm-color input': { position: 'absolute', inset: '-6px', width: 'calc(100% + 12px)', height: 'calc(100% + 12px)', opacity: '0', cursor: 'pointer' },
  '.cm-color:focus-within': { outline: '2px solid var(--accent)', outlineOffset: '1px' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--faint)', border: 'none', borderRight: '1px solid var(--border)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--active-line)', color: 'var(--muted)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 10px', minWidth: '2.4em' },
  '.cm-matchingBracket': { backgroundColor: 'var(--accent-soft)', outline: '1px solid color-mix(in srgb, var(--accent) 50%, transparent)', color: 'inherit' },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--accent) 16%, transparent)' },
  '.cm-searchMatch': { backgroundColor: 'rgba(251,191,36,.22)', outline: '1px solid rgba(251,191,36,.5)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(251,191,36,.45)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--panel-3)', border: '1px solid var(--border)', color: 'var(--muted)', padding: '0 6px', borderRadius: '6px' },
  '.cm-tooltip': { backgroundColor: 'var(--panel-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '10px', boxShadow: 'var(--shadow)', overflow: 'hidden' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--mono)', maxHeight: '13em' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '4px 10px !important', lineHeight: '1.6' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent-soft)', color: 'var(--text)' },
  '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--accent)', fontWeight: '700' },
  '.cm-diagnostic-error': { borderLeft: '3px solid var(--danger)' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--danger)', textUnderlineOffset: '3px' },
  '.cm-panels': { backgroundColor: 'var(--panel-2)', color: 'var(--text)' },
  '.cm-panel.cm-search': { padding: '8px 10px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', fontFamily: 'var(--sans)', fontSize: '13px' },
  '.cm-panel.cm-search br': { display: 'none' },
  '.cm-panel.cm-search input.cm-textfield': { flex: '1 1 140px', minHeight: '38px', fontSize: '16px', padding: '6px 10px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--panel)', color: 'var(--text)', margin: '0' },
  '.cm-panel.cm-search button.cm-button': { minHeight: '34px', padding: '0 10px', borderRadius: '9px', border: '1px solid var(--border)', backgroundImage: 'none', background: 'var(--panel)', color: 'var(--text)', margin: '0', fontWeight: '600' },
  '.cm-panel.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--muted)', margin: '0 2px' },
  '.cm-panel.cm-search button[name=close]': { position: 'static', fontSize: '20px', padding: '0 8px', color: 'var(--muted)' },
  '.cm-pf-rterr': { backgroundColor: 'var(--danger-soft) !important', boxShadow: 'inset 3px 0 0 var(--danger)' }
});

function language(path: string): Extension {
  const e = extOf(path);
  if (e === 'html' || e === 'htm' || e === 'vue' || e === 'svelte' || e === 'astro') return html({ autoCloseTags: true, matchClosingTags: true });
  if (e === 'svg' || e === 'xml') return html({ autoCloseTags: true, selfClosingTags: true });
  if (e === 'css' || e === 'scss' || e === 'less') return css();
  if (e === 'json' || e === 'webmanifest' || e === 'map') return json();
  if (e === 'md' || e === 'markdown') return markdown();
  if (e === 'py' || e === 'gd') return python();
  if (e === 'ts' || e === 'mts' || e === 'cts') return javascript({ typescript: true });
  if (e === 'tsx') return javascript({ typescript: true, jsx: true });
  if (e === 'jsx') return javascript({ jsx: true });
  if (e === 'js' || e === 'mjs' || e === 'cjs') return javascript();
  return [];
}

const setErr = StateEffect.define<{ line: number; message: string } | null>();
const errField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setErr)) continue;
      if (!e.value) { deco = Decoration.none; continue; }
      const ln = Math.max(1, Math.min(tr.state.doc.lines, e.value.line));
      deco = Decoration.set([Decoration.line({ attributes: { class: 'cm-pf-rterr', title: e.value.message } }).range(tr.state.doc.line(ln).from)]);
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f)
});

export class CodeMirrorHost implements EditorHost {
  readonly kind = 'codemirror' as const;
  private view: EditorView;
  private states = new Map<string, EditorState>();
  private path = '';
  private selMode = false;
  private comp = { lines: new Compartment(), wrap: new Compartment(), tab: new Compartment(), complete: new Compartment(), lint: new Compartment(), brackets: new Compartment() };
  private statsRaf = 0;

  constructor(parent: HTMLElement, private prefs: Prefs, private ev: EditorEvents) {
    this.view = new EditorView({ parent, state: EditorState.create({ doc: '' }) });
    // Virtual keyboards do not always send keyup, which CodeMirror's search panel waits for.
    parent.addEventListener('input', (e) => {
      const tg = e.target as HTMLElement;
      if (tg?.classList?.contains('cm-textfield') && tg.closest('.cm-search')) tg.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  private parts(path: string) {
    const p = this.prefs, c = this.comp, diag = diagnosticsFor(path);
    return {
      lines: p.edLines ? [lineNumbers(), foldGutter()] : [],
      wrap: p.edWrap ? EditorView.lineWrapping : [],
      tab: [EditorState.tabSize.of(p.edTab), indentUnit.of(' '.repeat(p.edTab))],
      complete: p.edComplete ? autocompletion({ activateOnTyping: true, maxRenderedOptions: 60 }) : [],
      brackets: p.edBrackets ? closeBrackets() : [],
      lint: p.edLint && diag ? [linter((v) => diag(v.state.doc.toString()), { delay: 450 }), lintGutter()] : [],
      c
    };
  }
  private extensions(path: string): Extension[] {
    const x = this.parts(path), c = this.comp;
    return [
      c.lines.of(x.lines), highlightActiveLineGutter(), highlightSpecialChars(), history(), drawSelection(), dropCursor(),
      EditorState.allowMultipleSelections.of(true), indentOnInput(), bracketMatching(), c.brackets.of(x.brackets), c.complete.of(x.complete),
      rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
      Prec.high(keymap.of([
        { key: 'Mod-s', run: () => { this.ev.onSave(); return true; } },
        { key: 'Mod-Enter', run: () => { this.ev.onRun(); return true; } },
        { key: 'Shift-Alt-f', run: () => { this.cmd('format'); return true; } },
        { key: 'Mod-p', run: () => { this.ev.onFiles(); return true; } }
      ])),
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, ...lintKeymap, indentWithTab]),
      c.wrap.of(x.wrap), c.tab.of(x.tab), language(path), extras(path), c.lint.of(x.lint), errField, chrome, syntaxHighlighting(highlight),
      EditorView.contentAttributes.of({ tabindex: '0', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Source code for ' + path }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && this.path && !u.transactions.some((tr) => tr.isUserEvent('external'))) this.ev.onChange(this.path, u.state.doc.toString());
        if (u.docChanged || u.selectionSet || u.transactions.length) this.stats();
      })
    ];
  }
  private stats() {
    if (this.statsRaf) return;
    this.statsRaf = requestAnimationFrame(() => {
      this.statsRaf = 0;
      const st = this.view.state, head = st.selection.main.head, line = st.doc.lineAt(head);
      this.ev.onStats({ line: line.number, col: head - line.from + 1, lines: st.doc.lines, problems: this.prefs.edLint ? diagnosticCount(st) : 0, cursors: st.selection.ranges.length });
    });
  }

  open(path: string, text: string) {
    if (this.path) this.states.set(this.path, this.view.state);
    let st = this.states.get(path);
    if (!st || st.doc.toString() !== text) st = EditorState.create({ doc: text, extensions: this.extensions(path) });
    this.path = path;
    this.view.setState(st);
    this.stats();
  }
  sync(files: Record<string, string>) {
    for (const [p, st] of this.states) if (files[p] === undefined || st.doc.toString() !== files[p]) this.states.delete(p);
    if (this.path && files[this.path] !== undefined && this.view.state.doc.toString() !== files[this.path]) {
      const ch = minimalChange(this.view.state.doc.toString(), files[this.path]);
      if (ch) this.view.dispatch({ changes: ch, userEvent: 'external' });
    }
  }
  reveal(line: number, col: number, len = 0) {
    const doc = this.view.state.doc, ln = doc.line(Math.max(1, Math.min(doc.lines, line || 1)));
    const pos = Math.min(ln.to, ln.from + Math.max(0, (col || 1) - 1));
    this.view.dispatch({ selection: { anchor: pos, head: Math.min(ln.to, pos + len) }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
    this.view.focus();
  }
  place(): Place | null {
    if (!this.path || !this.view.scrollDOM.clientHeight) return null;                      // hidden: it has no scroll place now
    const st = this.view.state, head = st.selection.main.head, l = st.doc.lineAt(head);
    return [l.number, head - l.from + 1, Math.round(this.view.scrollDOM.scrollTop)];
  }
  goTo([line, col, top]: Place) {
    const v = this.view, l = v.state.doc.line(Math.max(1, Math.min(v.state.doc.lines, line))), pos = Math.min(l.to, l.from + col - 1);
    if (v.state.selection.main.head !== pos) v.dispatch({ selection: { anchor: pos } });      // a selection that ends there stays
    requestAnimationFrame(() => { v.scrollDOM.scrollTop = top; });
  }
  setError(err: { line: number; message: string } | null) { this.view.dispatch({ effects: setErr.of(err) }); }
  async cmd(name: 'undo' | 'redo' | 'find' | 'format' | 'comment' | 'problems') {
    const v = this.view;
    if (name === 'undo') { if (undoDepth(v.state)) undo(v); }
    else if (name === 'redo') { if (redoDepth(v.state)) redo(v); }
    else if (name === 'find') openSearchPanel(v);
    else if (name === 'comment') toggleComment(v);
    else if (name === 'problems') openLintPanel(v);
    else if (name === 'format') {
      const src = v.state.doc.toString();
      const out = await formatCode(this.path, src, this.prefs.edTab);
      if (out == null) throw new Error('Formatting works for HTML, CSS, JS/TS and JSON files.');
      const ch = minimalChange(src, out);
      if (ch) v.dispatch({ changes: ch, userEvent: 'format', scrollIntoView: true });
    }
    v.focus();
  }
  key(act: string) {
    const v = this.view, sel = this.selMode;
    switch (act) {
      case 'tab': if (v.state.selection.ranges.some((r) => !r.empty)) indentMore(v); else v.dispatch(v.state.replaceSelection(' '.repeat(this.prefs.edTab)), { scrollIntoView: true, userEvent: 'input' }); break;
      case 'dedent': indentLess(v); break;
      case 'left': (sel ? selectCharLeft : cursorCharLeft)(v); break;
      case 'right': (sel ? selectCharRight : cursorCharRight)(v); break;
      case 'up': (sel ? selectLineUp : cursorLineUp)(v); break;
      case 'down': (sel ? selectLineDown : cursorLineDown)(v); break;
      case 'sel': this.selMode = !this.selMode; return;
      case 'undo': undo(v); break;
      case 'redo': redo(v); break;
      case 'comment': toggleComment(v); break;
      case 'enter': insertNewlineAndIndent(v); break;
      default: {
        if (this.prefs.edBrackets && act.length === 1) { const tr = insertBracket(v.state, act); if (tr) { v.dispatch(tr); break; } }
        v.dispatch(v.state.replaceSelection(act), { scrollIntoView: true, userEvent: 'input.type' });
      }
    }
    v.focus();
  }
  get selecting() { return this.selMode; }
  setPrefs(p: Prefs) {
    this.prefs = p;
    if (this.path) this.states.set(this.path, this.view.state);
    for (const [path, st] of this.states) {
      const x = this.parts(path), c = this.comp;
      this.states.set(path, st.update({ effects: [c.lines.reconfigure(x.lines), c.wrap.reconfigure(x.wrap), c.tab.reconfigure(x.tab), c.complete.reconfigure(x.complete), c.brackets.reconfigure(x.brackets), c.lint.reconfigure(x.lint)] }).state);
    }
    if (this.path && this.states.get(this.path)) this.view.setState(this.states.get(this.path)!);
  }
  refreshTheme() { /* colours come from CSS variables */ }
  focus() { this.view.focus(); }
  dispose() { this.view.destroy(); this.states.clear(); }
}
