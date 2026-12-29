/* Small helpers inside CodeMirror: lines that show the indentation, and swatches in front of colours that open a colour picker.
   Only for what is on the screen. (Monaco has both built in.) */
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { extOf } from '../core/paths';
import { findColors, recolor } from './colors';

class Swatch extends WidgetType {
  constructor(readonly hex: string) { super(); }
  eq(o: Swatch) { return o.hex === this.hex; }
  toDOM(view: EditorView) {
    const box = document.createElement('span'), pick = document.createElement('input');
    box.className = 'cm-color'; box.style.background = this.hex;
    pick.type = 'color'; pick.value = this.hex; pick.tabIndex = -1; pick.setAttribute('aria-label', 'Change colour ' + this.hex);
    pick.addEventListener('change', () => {
      const at = view.posAtDOM(box), line = view.state.doc.lineAt(at), c = findColors(view.state.doc.sliceString(Math.max(0, line.from - 200), line.to)).map((x) => ({ ...x, from: x.from + Math.max(0, line.from - 200), to: x.to + Math.max(0, line.from - 200) })).find((x) => x.from >= at);
      if (c && !view.state.readOnly) view.dispatch({ changes: { from: c.from, to: c.to, insert: recolor(view.state.doc.sliceString(c.from, c.to), pick.value) }, userEvent: 'input' });
    });
    box.appendChild(pick); return box;
  }
  ignoreEvent() { return true; }
}

function build(view: EditorView, colors: boolean): DecorationSet {
  const b = new RangeSetBuilder<Decoration>(), doc = view.state.doc, tab = view.state.tabSize; let done = 0;                          // a line with a fold in it is in two visible ranges
  for (const r of view.visibleRanges) {
    const last = doc.lineAt(r.to), start = Math.max(doc.lineAt(r.from).number, done + 1); if (start > last.number) continue;
    const first = doc.line(start); done = last.number;
    // A little before the first line, so a value that starts above is still known to be one.
    const from = Math.max(0, first.from - 200), found = colors && last.to - first.from < 200000 ? findColors(doc.sliceString(from, last.to)).map((c) => ({ at: c.from + from, hex: c.hex })).filter((c) => c.at >= first.from).slice(0, 400) : [];
    let k = 0;
    for (let n = first.number; n <= last.number; n++) {
      const l = doc.line(n), lead = /^[ \t]*/.exec(l.text.slice(0, 200))![0]; let cols = 0; for (const c of lead) cols += c === '\t' ? tab - (cols % tab) : 1;
      if (cols > tab && lead.length < l.length) b.add(l.from, l.from, Decoration.line({ class: 'cm-ind', attributes: { style: '--ind:' + cols + ';--tab:' + tab } }));
      for (; k < found.length && found[k].at <= l.to; k++) b.add(found[k].at, found[k].at, Decoration.widget({ widget: new Swatch(found[k].hex), side: -1 }));
    }
  }
  return b.finish();
}

export function extras(path: string): Extension {
  const colors = /^(css|scss|less|html?|svg|vue|svelte|astro)$/.test(extOf(path));
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = build(view, colors); }
    update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged || u.startState.tabSize !== u.state.tabSize) this.decorations = build(u.view, colors); }
  }, { decorations: (v) => v.decorations });
}
