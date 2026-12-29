'use client';
/* The files of the project as folders: in a sheet on phones, in a column beside the editor on wide screens.
   Keys: arrows move, Enter opens, F2 renames, Delete deletes. Files can be dragged into folders or moved with "Move to". */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import { IconBtn, Menu, Sheet } from './ui';
import { get, set, useS } from '@/lib/studio/state';
import { ask, deleteFile, newFile, openFile, toast } from '@/lib/studio/actions';
import { applyMoves, deleteFiles, duplicateFile, moveTo, pending, updateRefs } from '@/lib/studio/files';
import { NO_SPACE } from '@/lib/core/workspace';
import { setSpace, setSpaceOf, useSpace } from '@/lib/studio/workspace';
import { expand, foldersOf, renameMoves, treeRows, type Row } from '@/lib/core/filetree';
import { baseName, cleanPath, dirOf, extOf, fmtBytes, isBin } from '@/lib/core/paths';
import { isTune, openTune } from '@/lib/tune/studio';

const nameOf = (r: string) => (r.endsWith('/') ? baseName(r.slice(0, -1)) : baseName(r));
const openIt = (p: string) => (isTune(p) ? openTune(p) : openFile(p, 'code'));
const MOUSE = typeof window !== 'undefined' && matchMedia('(pointer: fine)').matches;      // on touch a long press would start a drag: "Move to" is for that
let moving: string[] = [];                               // what the "Move to" sheet is about

export function FileTree({ find = '', download }: { find?: string; download(p: string): void }) {
  const project = useS((s) => s.project), file = useS((s) => s.file), rev = useS((s) => s.rev);
  const closed = useSpace((w) => (project && w.projects[project.id]?.closed) || NO_SPACE.closed);
  const [picked, setPicked] = useState<Set<string>>(new Set()), [picking, setPicking] = useState(false);
  const [renaming, setRenaming] = useState(''), [over, setOver] = useState<string | null>(null);
  const anchor = useRef(''), list = useRef<HTMLUListElement>(null), paths = useMemo(() => Object.keys(project?.files || {}), [project, rev]);
  const shown = useMemo(() => (find ? paths.filter((p) => p.toLowerCase().includes(find.toLowerCase())) : paths), [paths, find]);
  const rows = useMemo(() => treeRows(shown, find ? [] : closed), [shown, closed, find]);
  useEffect(() => { setPicked(new Set()); setPicking(false); setRenaming(''); }, [project?.id]);
  if (!project) return null;

  const toggle = (dir: string, open: boolean) => setSpaceOf(project.id, { closed: open ? closed.filter((d) => d !== dir) : [...closed, dir] });
  const targets = (p: string) => (picked.has(p) ? [...picked] : [p]);
  const drop = () => { setPicked(new Set()); setPicking(false); };
  const press = (e: React.MouseEvent, r: Row) => {
    if (picking || e.ctrlKey || e.metaKey) { anchor.current = r.path; setPicked((s) => { const n = new Set(s); if (n.has(r.path)) n.delete(r.path); else n.add(r.path); return n; }); return; }
    if (e.shiftKey) { const a = rows.findIndex((x) => x.path === (anchor.current || file)), b = rows.indexOf(r); if (a >= 0) { setPicked(new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.path))); return; } }
    anchor.current = r.path; if (picked.size) setPicked(new Set());
    if (r.dir) toggle(r.path, !r.open); else openIt(r.path);
  };
  const remove = async (p: string) => { const t = targets(p); if (t.length === 1 && !t[0].endsWith('/')) await deleteFile(t[0]); else if (await deleteFiles(t)) drop(); };
  const move = (p: string) => { moving = targets(p); set({ sheet: 'moveto' }); };
  const rename = (r: Row, value: string) => {
    setRenaming(''); refocus(r.path);
    const raw = value.trim(); if (!raw || raw === nameOf(r.path)) return;
    const up = dirOf(r.dir ? r.path.slice(0, -1) : r.path), to = cleanPath(up + raw.replace(/\/+$/, ''));
    if (!to) { toast('That name is not allowed.', 'bad'); return; }
    void applyMoves(renameMoves(paths, r.path, r.dir ? to + '/' : to));
  };
  const refocus = (p: string) => setTimeout(() => list.current?.querySelector<HTMLElement>('[data-path="' + CSS.escape(p) + '"]')?.focus(), 30);
  const onKey = (e: React.KeyboardEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-path]'); if (!el || e.ctrlKey || e.metaKey || e.altKey) return;
    const all = Array.from(list.current!.querySelectorAll<HTMLElement>('[data-path]')), i = all.indexOf(el), r = rows.find((x) => x.path === el.dataset.path); if (!r) return;
    const go = (n: number) => { all[Math.max(0, Math.min(all.length - 1, n))]?.focus(); };
    if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i - 1); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(all.length - 1);
    else if (e.key === 'ArrowRight' && r.dir) { if (r.open) go(i + 1); else toggle(r.path, true); }
    else if (e.key === 'ArrowLeft') { if (r.dir && r.open) toggle(r.path, false); else { const up = rows.slice(0, rows.indexOf(r)).reverse().find((x) => x.dir && x.depth < r.depth); if (up) refocus(up.path); } }
    else if (e.key === 'F2') setRenaming(r.path); else if (e.key === 'Delete' || (e.key === 'Backspace' && e.shiftKey)) void remove(r.path);
    else if (e.key === 'Escape' && (picked.size || picking)) { e.nativeEvent.stopImmediatePropagation(); drop(); } else return;
    e.preventDefault(); e.stopPropagation();
  };
  const dropOn = (dir: string) => ({
    onDragOver: (e: React.DragEvent) => { if (!e.dataTransfer.types.includes('text/x-pf-files')) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move' as const; if (over !== dir) setOver(dir); },
    onDrop: (e: React.DragEvent) => { if (!e.dataTransfer.types.includes('text/x-pf-files')) return; e.preventDefault(); e.stopPropagation(); setOver(null); try { void moveTo(JSON.parse(e.dataTransfer.getData('text/x-pf-files')) as string[], dir).then(drop); } catch { /* not ours */ } }
  });
  const n = expand(paths, picked).length;
  return (
    <div className="filetree">
      {picked.size || picking ? (
        <div className="tree-picked" role="group" aria-label="Selected files">
          <span className="grow small" role="status">{n ? n + ' file' + (n === 1 ? '' : 's') : 'Choose files'}</span>
          <button type="button" className="btn small" disabled={!n} onClick={() => { moving = [...picked]; set({ sheet: 'moveto' }); drop(); }}>Move to…</button>
          <button type="button" className="btn small danger" disabled={!n} onClick={async () => { if (await deleteFiles([...picked])) drop(); }}>Delete</button>
          <IconBtn icon="x" size={16} label="Stop choosing" onClick={drop} />
        </div>
      ) : null}
      <ul className={'tree' + (over === '' ? ' drop' : '')} ref={list} onKeyDown={onKey} aria-label="Files" onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); }} onDragEnd={() => setOver(null)} {...dropOn('')}>
        {rows.map((r) => {
          const e = project.files[r.path], on = picked.has(r.path), into = r.dir ? r.path : dirOf(r.path);
          return (
            <li key={r.path}>
              <div className={'tree-row' + (r.path === file ? ' on' : '') + (on ? ' picked' : '') + (over !== null && over !== '' && over === r.path ? ' drop' : '')} style={{ paddingLeft: 6 + Math.min(r.depth, 6) * 14 }} {...dropOn(into)}
                draggable={MOUSE && renaming !== r.path} onDragStart={(ev) => { ev.dataTransfer.setData('text/x-pf-files', JSON.stringify(targets(r.path))); ev.dataTransfer.effectAllowed = 'move'; }}>
                {picking ? <span className={'tree-check' + (on ? ' on' : '')} aria-hidden="true">{on ? <Icon name="check" size={14} /> : null}</span> : null}
                {renaming === r.path ? <RenameBox value={nameOf(r.path)} onDone={(v) => rename(r, v)} onCancel={() => { setRenaming(''); refocus(r.path); }} />
                  : r.dir ? <button type="button" className="tree-dir" data-path={r.path} aria-expanded={r.open} aria-pressed={picking ? on : undefined} onClick={(ev) => press(ev, r)}><Icon name={r.open ? 'down' : 'chevron'} size={14} />{r.path}</button>
                  : (
                    <button type="button" className="tree-name" data-path={r.path} aria-current={r.path === file ? 'true' : undefined} aria-pressed={picking ? on : undefined} title={r.path} onClick={(ev) => press(ev, r)}>
                      <span className={'ext ext-' + extOf(r.path)}>{extOf(r.path).slice(0, 4) || '·'}</span><span className="tree-label">{baseName(r.path)}</span>
                      <span className="muted small">{isBin(e) ? fmtBytes(e.size) : ''}</span>
                    </button>
                  )}
                <Menu label={'Actions for ' + r.path} items={[
                  { label: 'New file here', icon: 'plus', run: () => newFile(into) },
                  { label: 'Rename', icon: 'pencil', run: () => setRenaming(r.path) },
                  { label: 'Move to…', icon: 'folderOpen', run: () => move(r.path) },
                  r.dir ? null : { label: 'Duplicate', icon: 'copy', run: () => duplicateFile(r.path) },
                  r.dir ? null : { label: 'Download', icon: 'download', run: () => download(r.path) },
                  { label: 'Choose several', icon: 'check', run: () => { setPicking(true); setPicked(new Set([r.path])); } },
                  { label: 'Delete', icon: 'trash', danger: true, run: () => void remove(r.path) }
                ]} />
              </div>
            </li>
          );
        })}
      </ul>
      {!rows.length ? <p className="muted">No files match.</p> : null}
    </div>
  );
}

function RenameBox({ value, onDone, onCancel }: { value: string; onDone(v: string): void; onCancel(): void }) {
  const [v, setV] = useState(value), ref = useRef<HTMLInputElement>(null), over = useRef(false);
  useEffect(() => { const t = setTimeout(() => { const el = ref.current; if (!el) return; el.focus(); const dot = value.lastIndexOf('.'); el.setSelectionRange(0, dot > 0 ? dot : value.length); }, 20); return () => clearTimeout(t); }, []);
  const end = (ok: boolean) => { if (over.current) return; over.current = true; if (ok) onDone(v); else onCancel(); };
  return <input ref={ref} className="tree-rename" aria-label="New name" value={v} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setV(e.target.value)} onBlur={() => end(true)}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); end(false); } }} />;
}

/** Beside the editor on wide screens. */
export function FilesColumn({ download }: { download(p: string): void }) {
  const [q, setQ] = useState('');
  return (
    <aside className="files-col" aria-label="Files">
      <div className="bar"><input className="search grow" type="search" placeholder="Find a file" aria-label="Filter files" value={q} onChange={(e) => setQ(e.target.value)} />
        <IconBtn icon="plus" size={18} label="New file" onClick={() => newFile()} /><IconBtn icon="sidebar" size={18} label="Hide the files column" onClick={() => setSpace({ files: false })} /></div>
      <div className="files-scroll"><FileTree find={q} download={download} /></div>
    </aside>
  );
}

export function MoveSheet() {
  const open = useS((s) => s.sheet === 'moveto'), project = useS((s) => s.project);
  if (!open || !project) return null;
  const paths = Object.keys(project.files), what = moving.length === 1 ? moving[0] : moving.length + ' items', away = new Set(moving.map((m) => dirOf(m.endsWith('/') ? m.slice(0, -1) : m)));
  const go = (dir: string) => { set({ sheet: null }); void moveTo(moving, dir); };
  return (
    <Sheet id="moveto" title={'Move ' + what}>
      <ul className="tree">
        {foldersOf(paths).map((d) => <li key={d}><button type="button" className="move-dir" disabled={(away.size === 1 && away.has(d)) || moving.some((m) => m.endsWith('/') && d.startsWith(m))} onClick={() => go(d)}><Icon name="folderOpen" size={18} />{d || 'Project folder'}</button></li>)}
        <li><button type="button" className="move-dir" onClick={async () => { const raw = await ask('New folder', 'Folder name', '', { ok: 'Move', placeholder: 'images' }); if (raw === null) return; const dir = cleanPath(raw.replace(/\/+$/, '')); if (!dir) { toast('That folder name is not allowed.', 'bad'); return; } go(dir + '/'); }}><Icon name="plus" size={18} />New folder…</button></li>
      </ul>
    </Sheet>
  );
}

/** After a move: which references to change. */
export function RefsSheet() {
  const open = useS((s) => s.sheet === 'refs');
  const [off, setOff] = useState<Set<string>>(new Set());
  useEffect(() => { if (open) setOff(new Set()); }, [open]);
  const list = open ? pending.filter((f) => typeof get().project?.files[f.path] === 'string') : [], on = list.filter((f) => !off.has(f.path)), n = on.reduce((s, f) => s + f.refs.length, 0);
  return (
    <Sheet id="refs" title="Update references?" wide>
      <p className="muted small">These places still point at the old name. A checkpoint is saved first.</p>
      <ul className="refs">
        {list.map((f) => (
          <li key={f.path}>
            <label className="refs-file"><input type="checkbox" checked={!off.has(f.path)} onChange={(e) => setOff((s) => { const x = new Set(s); if (e.target.checked) x.delete(f.path); else x.add(f.path); return x; })} />{f.path}</label>
            {f.refs.slice(0, 50).map((r) => <div key={r.from} className="refs-row"><span className="find-no">{r.line}</span><span><del>{r.was}</del> <ins>{r.now}</ins></span></div>)}
          </li>
        ))}
      </ul>
      <div className="row end"><button type="button" className="btn ghost" onClick={() => set({ sheet: null })}>Leave them</button><button type="button" className="btn primary" disabled={!n} onClick={() => void updateRefs(on)}>Update {n} reference{n === 1 ? '' : 's'}</button></div>
    </Sheet>
  );
}
