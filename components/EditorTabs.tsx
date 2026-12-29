'use client';
/* The open files. Close with the cross, a middle click or Delete; reorder by dragging or with Shift+arrows. */
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { get, set, useS } from '@/lib/studio/state';
import { openFile, setView } from '@/lib/studio/actions';
import { closeTab, moveTab, nextTab, openTab, NO_SPACE } from '@/lib/core/workspace';
import { setSpaceOf, spaceOf, useSpace } from '@/lib/studio/workspace';
import { baseName, dirOf } from '@/lib/core/paths';

/** Open tabs of the current project whose files still exist. */
function tabs(): string[] { const p = get().project; return p ? spaceOf(p.id).tabs.filter((t) => p.files[t] !== undefined) : []; }
export function shutTab(path: string): void {
  const p = get().project; if (!p) return;
  const r = closeTab(tabs(), path, get().file);
  if (r.file !== get().file) { if (r.file) openFile(r.file); else set({ file: null }); }      // first, or the open file would get its tab back
  setSpaceOf(p.id, { tabs: r.tabs });
}
export function shutOthers(): void { const { project: p, file } = get(); if (p && file) setSpaceOf(p.id, { tabs: [file] }); }
export function stepTab(by: 1 | -1): void { const to = nextTab(tabs(), get().file, by); if (to) { openFile(to); setView('code'); } }

export function EditorTabs() {
  const project = useS((s) => s.project), file = useS((s) => s.file), save = useS((s) => s.save);
  useS((s) => s.rev);
  const open = useSpace((w) => (project && w.projects[project.id]?.tabs) || NO_SPACE.tabs), box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState('');
  const last = useRef<{ id: string; file: string } | null>(null);
  // A file that is shown has a tab, next to the one it was opened from.
  useEffect(() => {
    if (!project || !file) return;
    const now = tabs(), from = last.current?.id === project.id ? last.current.file : null; last.current = { id: project.id, file };
    if (!now.includes(file)) setSpaceOf(project.id, { tabs: openTab(now, file, from) });
  }, [file, project?.id, open]);
  useEffect(() => { box.current?.querySelector('.ftab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [file, open]);
  if (!project) return null;
  const list = open.filter((t) => project.files[t] !== undefined), names = list.map(baseName);
  const focus = (t: string) => setTimeout(() => box.current?.querySelector<HTMLElement>('[data-tab="' + CSS.escape(t) + '"]')?.focus(), 20);
  return (
    <div className="tabs" role="tablist" aria-label="Open files" ref={box}
      onWheel={(e) => { if (!e.deltaX && box.current) box.current.scrollLeft += e.deltaY; }}>
      {list.map((t, i) => (
        <button key={t} type="button" role="tab" data-tab={t} aria-selected={t === file} tabIndex={t === file || (!list.includes(file || '') && !i) ? 0 : -1} aria-keyshortcuts="Delete" className={'ftab' + (t === file ? ' on' : '') + (drag === t ? ' drag' : '')} title={t}
          onClick={() => openFile(t)} onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); shutTab(t); } }}
          draggable onDragStart={(e) => { setDrag(t); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-pf-tab', t); }} onDragEnd={() => setDrag('')}
          onDragOver={(e) => { if (!drag) return; e.preventDefault(); if (drag !== t) setSpaceOf(project.id, { tabs: moveTab(list, drag, i) }); }} onDrop={(e) => { if (drag) { e.preventDefault(); setDrag(''); } }}
          onKeyDown={(e) => {
            const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (by && e.shiftKey) { e.preventDefault(); setSpaceOf(project.id, { tabs: moveTab(list, t, i + by) }); focus(t); }
            else if (by) { e.preventDefault(); const to = nextTab(list, t, by as 1 | -1)!; openFile(to); focus(to); }
            else if (e.key === 'Delete') { e.preventDefault(); const to = closeTab(list, t, t).file; shutTab(t); if (to) focus(to); }
          }}>
          {baseName(t)}{names.filter((n) => n === baseName(t)).length > 1 && dirOf(t) ? <small className="muted">{dirOf(t).slice(0, -1)}</small> : null}{t === file && save === 'pending' ? <span className="dot" aria-label="unsaved" /> : null}
          <span className="ftab-x" aria-hidden="true" title="Close" onClick={(e) => { e.stopPropagation(); shutTab(t); }}><Icon name="x" size={14} /></span>
        </button>
      ))}
    </div>
  );
}
