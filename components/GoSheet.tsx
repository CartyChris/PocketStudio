'use client';
/* Go to a line or to a function, class, selector or label of the open file. One box for both: a number is a line. */
import { useEffect, useMemo, useState } from 'react';
import { Sheet } from './ui';
import { bus, get, set, useS } from '@/lib/studio/state';
import { outline, parseLine } from '@/lib/editor/outline';
import { rank } from '@/lib/core/fuzzy';

export function GoSheet() {
  const id = useS((s) => (s.sheet === 'goto' || s.sheet === 'symbols' ? s.sheet : ''));
  if (!id) return null;
  return <Sheet id={id} title={id === 'goto' ? 'Go to line' : 'Go to symbol'}><Go key={id} line={id === 'goto'} /></Sheet>;
}

function Go({ line }: { line: boolean }) {
  const file = useS((s) => s.file), rev = useS((s) => s.rev);
  const [q, setQ] = useState(''), [sel, setSel] = useState(0);
  const entry = file ? get().project?.files[file] : undefined, text = typeof entry === 'string' ? entry : '';
  const syms = useMemo(() => (file ? outline(file, text) : []), [file, rev]), count = useMemo(() => text.split('\n').length, [text]);
  const at = parseLine(q, count), shown = useMemo(() => (q.trim() ? rank(q, syms, (s) => [s.name]).map((r) => r.item) : syms).slice(0, 300), [q, syms]);
  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { document.querySelector('.syms [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  if (!text && !file) return <p className="muted">Open a text file first.</p>;
  const go = (l: number, col = 1) => { set({ sheet: null }); if (file) bus.emit('reveal', { path: file, line: l, col }); };
  const list = at || (line && !q.trim()) ? [] : shown;
  return (
    <div className="stack">
      <input className="search" inputMode={line ? 'numeric' : 'text'} value={q} onChange={(e) => setQ(e.target.value)} placeholder={line ? 'Line, or line:column' : 'Name, or a line number'} aria-label={line ? 'Line number' : 'Symbol or line'}
        role="combobox" aria-expanded={list.length > 0} aria-controls="syms" aria-activedescendant={list[sel] ? 'sym-' + sel : undefined} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((n) => Math.max(0, Math.min(list.length - 1, n + 1))); } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((n) => Math.max(0, n - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); if (at) go(at[0], at[1]); else if (list[sel]) go(list[sel].line); }
        }} />
      <p className="muted small" role="status">{at ? 'Line ' + at[0] + ' of ' + count + '. Press Enter.' : line && !q.trim() ? 'This file has ' + count + ' line' + (count === 1 ? '' : 's') + '.' : !syms.length ? 'No functions, classes or labels were found in this file.' : !list.length ? 'Nothing matches.' : ''}</p>
      {at ? <button type="button" className="btn primary" onClick={() => go(at[0], at[1])}>Go to line {at[0]}</button> : null}
      <ul id="syms" className="syms" role="listbox" aria-label="Symbols">
        {list.map((s, i) => <li key={s.line + s.name + i} id={'sym-' + i} role="option" aria-selected={i === sel} className={i === sel ? 'on' : ''} style={{ paddingLeft: 10 + (q.trim() ? 0 : s.depth * 14) }} onClick={() => go(s.line)}><span className="sym-name">{s.name}</span><span className="sym-kind">{s.kind}</span><span className="find-no">{s.line}</span></li>)}
      </ul>
    </div>
  );
}
