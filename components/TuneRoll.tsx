'use client';
/* Tune Lab's piano roll. One finger edits (or pans, with the Pan tool), two fingers always pan; the note names on the left
   slide it up and down and play when tapped, the ruler slides it along and sets the cursor. Arrow keys work everywhere. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DRUMS, DRUM_CH, HIGH, LOW, move, noteAt, put, remove, tidy, type Note, type Pattern } from '@/lib/tune/model';
import { NAMES, inScale, noteName, type ScaleId } from '@/lib/tune/theory';
import { chordRun } from '@/lib/tune/gen';

export type RollTool = 'draw' | 'erase' | 'select' | 'chord' | 'pan';
export interface RollProps {
  pattern: Pattern; ch: number; keyNote: number; scale: ScaleId; lock: boolean; tool: RollTool; chord: number;
  /** Steps across the view. */ zoom: number;
  /** Length and loudness of new notes. */ len: number; vel: number;
  selected: number[]; cursor: number; head: number | null; theme: string;
  onNotes(notes: Note[], gesture: string): void; onSelect(starts: number[]): void; onCursor(step: number): void; onHear(n: number): void;
}
const RULER = 24, GUTTER = 44;
let gestures = 0;
type Drag = { id: string; kind: 'new' | 'move' | 'size' | 'erase' | 'select' | 'keys' | 'ruler' | 'pan'; x: number; y: number; vx: number; vy: number; step: number; row: number; base: Note[]; s: number; starts: number[]; moved: boolean; /** What an erasing drag has left: the page may not have been drawn again between two moves. */ gone?: Note[] };

export function TuneRoll(p: RollProps) {
  const canvas = useRef<HTMLCanvasElement>(null), view = useRef({ x: 0, y: 0 }), drag = useRef<Drag | null>(null), fingers = useRef(new Map<number, { x: number; y: number }>());
  const [size, setSize] = useState({ w: 320, h: 300 }), [row0, setRow0] = useState(0), [say, setSay] = useState('');
  const drums = p.ch === DRUM_CH, notes = p.pattern.tracks[p.ch];
  const rows = useMemo(() => {
    if (drums) return [3, 2, 1, 0];
    const out: number[] = []; for (let n = HIGH; n >= LOW; n--) if (!p.lock || inScale(n, p.keyNote, p.scale) || notes.some((x) => x.n === n)) out.push(n);
    return out;
  }, [drums, p.lock, p.keyNote, p.scale, notes]);
  const rowH = drums ? (size.h - RULER) / 4 : p.lock ? 28 : 22, stepW = (size.w - GUTTER) / Math.min(p.zoom, p.pattern.len);
  const cur = Math.max(0, Math.min(rows.length - 1, row0));
  const clampView = useCallback(() => {
    const v = view.current; v.x = Math.max(0, Math.min(p.pattern.len * stepW - (size.w - GUTTER), v.x)); v.y = Math.max(0, Math.min(rows.length * rowH - (size.h - RULER), v.y));
  }, [p.pattern.len, stepW, size, rows.length, rowH]);

  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const o = new ResizeObserver(() => setSize({ w: Math.max(200, c.clientWidth), h: Math.max(160, c.clientHeight) }));
    o.observe(c); return () => o.disconnect();
  }, []);

  const drawAll = useCallback(() => {
    const c = canvas.current, g = c?.getContext('2d'); if (!c || !g) return;
    clampView();
    const dpr = Math.min(3, window.devicePixelRatio || 1), { w, h } = size, v = view.current, css = getComputedStyle(c), col = (n: string) => css.getPropertyValue(n).trim() || '#888';
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr); if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    const text = col('--text'), muted = col('--muted'), line = col('--border'), panel = col('--panel-2'), deep = col('--bg'), accent = col('--accent'), ink = col('--accent-ink');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = panel; g.fillRect(0, 0, w, h);
    g.save(); g.beginPath(); g.rect(GUTTER, RULER, w - GUTTER, h - RULER); g.clip();
    const X = (s: number) => GUTTER + s * stepW - v.x, Y = (r: number) => RULER + r * rowH - v.y;
    rows.forEach((n, r) => {
      const y = Y(r); if (y > h || y + rowH < RULER) return;
      const dark = drums ? r % 2 === 1 : p.lock ? n % 12 === p.keyNote : NAMES[n % 12].length === 2;
      if (dark) { g.fillStyle = deep; g.fillRect(GUTTER, y, w, rowH); }
      g.fillStyle = line; g.fillRect(GUTTER, y + rowH - 1, w, 1);
    });
    for (let s = 0; s <= p.pattern.len; s++) { const x = X(s); if (x < GUTTER || x > w) continue; g.globalAlpha = s % 16 === 0 ? 1 : s % 4 === 0 ? 0.55 : 0.22; g.fillStyle = s % 4 === 0 ? muted : line; g.fillRect(x, RULER, 1, h); }
    g.globalAlpha = 1; g.fillStyle = accent; g.globalAlpha = 0.12; g.fillRect(X(p.cursor), RULER, stepW, h); g.globalAlpha = 1;
    // The other melodic channels, faintly, to write against.
    if (!drums) p.pattern.tracks.forEach((t, ch) => { if (ch === p.ch || ch === DRUM_CH) return; g.globalAlpha = 0.28; g.fillStyle = muted; for (const x of t) { const r = rows.indexOf(x.n); if (r >= 0) g.fillRect(X(x.s) + 1, Y(r) + rowH * 0.3, x.l * stepW - 2, rowH * 0.4); } g.globalAlpha = 1; });
    for (const x of notes) {
      const r = rows.indexOf(x.n); if (r < 0) continue;
      const px = X(x.s) + 1, nw = Math.max(5, (drums ? 1 : x.l) * stepW - 2), y = Y(r) + 1, on = p.selected.includes(x.s);
      g.fillStyle = deep; g.fillRect(px, y, nw, rowH - 3);                                        // quiet notes look paler, over a solid base
      g.globalAlpha = 0.45 + (0.55 * x.v) / 15; g.fillStyle = accent; g.fillRect(px, y, nw, rowH - 3); g.globalAlpha = 1;
      if (on) { g.strokeStyle = text; g.lineWidth = 2; g.strokeRect(px + 1, y + 1, nw - 2, rowH - 5); }
      if (nw > 34 && rowH > 18 && x.v > 9) { g.fillStyle = ink; g.font = '600 11px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(drums ? DRUMS[x.n] : noteName(x.n), px + 6, y + (rowH - 3) / 2, nw - 10); }
    }
    if (document.activeElement === c) { g.strokeStyle = text; g.lineWidth = 1; g.strokeRect(X(p.cursor) + 0.5, Y(cur) + 0.5, stepW - 1, rowH - 2); }   // where Enter would put a note
    g.restore();
    g.fillStyle = panel; g.fillRect(0, 0, w, RULER); g.fillRect(0, 0, GUTTER, h);
    g.font = '600 11px system-ui, sans-serif'; g.textBaseline = 'middle';
    for (let s = 0; s < p.pattern.len; s += 4) { const x = X(s); if (x < GUTTER - 2 || x > w - 8) continue; g.fillStyle = s % 16 === 0 ? text : muted; g.fillText(s % 16 === 0 ? 'Bar ' + (s / 16 + 1) : String((s % 16) / 4 + 1), x + 3, RULER / 2); }
    g.save(); g.beginPath(); g.rect(0, RULER, GUTTER, h); g.clip();
    rows.forEach((n, r) => { const y = Y(r); if (y > h || y + rowH < RULER) return; if (drums || p.lock || NAMES[n % 12].length === 1) { g.fillStyle = !drums && n % 12 === (p.lock ? p.keyNote : 0) ? text : muted; g.fillText(drums ? DRUMS[n].replace('Open hat', 'Open') : noteName(n), 6, y + rowH / 2, GUTTER - 8); } });
    g.restore(); g.fillStyle = line; g.fillRect(GUTTER - 1, 0, 1, h); g.fillRect(0, RULER - 1, w, 1);
    if (p.head !== null) { const x = X(p.head); if (x >= GUTTER && x < w) { g.fillStyle = text; g.fillRect(x, 0, 2, h); } }
  }, [clampView, size, rows, rowH, stepW, notes, p.pattern, p.ch, p.lock, p.keyNote, p.selected, p.cursor, p.head, drums, cur]);
  // p.theme: the colours are read from the page each time, so a new theme only needs a new drawing.
  useEffect(() => { drawAll(); }, [drawAll, p.theme]);

  // Show where the notes are when the channel or the kind of rows changes.
  useEffect(() => {
    if (drums) { view.current.y = 0; setRow0(3); drawAll(); return; }
    const mid = notes.length ? notes.reduce((n, x) => n + x.n, 0) / notes.length : p.ch === 2 ? 48 : 67, r = rows.findIndex((n) => n <= mid);
    view.current.y = r * rowH - (size.h - RULER) / 2; setRow0(Math.max(0, r)); drawAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.ch, p.lock, p.keyNote, p.scale, size.h]);
  // Turn the page with the playhead and the cursor.
  const follow = p.head ?? p.cursor;
  useEffect(() => {
    if (drag.current) return;
    const x = follow * stepW, wide = size.w - GUTTER;
    if (x < view.current.x - 0.5 || x + stepW > view.current.x + wide + 0.5) { view.current.x = Math.floor(x / wide) * wide; drawAll(); }
  }, [follow, stepW, size.w, drawAll]);

  const spot = (x: number, y: number) => ({ step: Math.max(0, Math.min(p.pattern.len - 1, Math.floor((x - GUTTER + view.current.x) / stepW))), row: Math.max(0, Math.min(rows.length - 1, Math.floor((y - RULER + view.current.y) / rowH))) });
  const local = (e: { clientX: number; clientY: number }) => { const r = canvas.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  /** A note under the finger: rows are thin on a phone, so the row next to it counts too. */
  const hit = (step: number, row: number, list = notes): Note | undefined => { const n = noteAt(list, step); return n && Math.abs(rows.indexOf(n.n) - row) <= (drums ? 0 : 1) ? n : undefined; };
  /** Moves pitches by rows, so locked notes stay in the scale. */
  const byRows = (d: number) => (n: number): number => rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(n) + d))] ?? n;

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button > 0) return;
    const { x, y } = local(e); fingers.current.set(e.pointerId, { x, y });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    const was = drag.current;
    if (fingers.current.size === 2) {                                         // a second finger: take the edit back and pan
      if (was && was.moved === false && was.kind !== 'pan') { p.onNotes(was.base, was.id); p.onSelect([]); }
      drag.current = { ...(was || blankDrag(x, y)), kind: 'pan', x, y, vx: view.current.x, vy: view.current.y, moved: true }; return;
    }
    const { step, row } = spot(x, y), d: Drag = { ...blankDrag(x, y), step, row, base: notes };
    drag.current = d;
    if (y < RULER) { d.kind = 'ruler'; return; }
    if (x < GUTTER) { d.kind = 'keys'; return; }
    if (p.tool === 'pan') { d.kind = 'pan'; return; }
    if (p.tool === 'select') { d.kind = 'select'; p.onSelect(notes.filter((n) => n.s === step).map((n) => n.s)); return; }
    const on = hit(step, row);
    if (p.tool === 'erase') { d.kind = 'erase'; if (on) p.onNotes(d.gone = remove(notes, [on.s]), d.id); return; }
    if (p.tool === 'chord' && !drums) { p.onNotes(put(notes, chordRun(p.chord, { key: p.keyNote, scale: p.scale }, rows[row], step, p.len, p.vel), p.pattern.len, p.ch), d.id); p.onHear(rows[row]); d.kind = 'erase'; return; }
    if (on) {
      const right = GUTTER + (on.s + on.l) * stepW - view.current.x;
      d.kind = !drums && right - x < Math.max(10, Math.min(20, on.l * stepW * 0.3)) && on.l * stepW > 26 ? 'size' : 'move'; d.s = on.s;
      d.starts = p.selected.includes(on.s) ? p.selected : [on.s]; if (!p.selected.includes(on.s)) p.onSelect([on.s]);
      p.onHear(on.n); return;
    }
    if (drums && noteAt(notes, step)?.n === rows[row]) return;
    d.kind = 'new'; d.s = step; p.onSelect([step]); p.onNotes(put(notes, [{ s: step, n: rows[row], l: drums ? 1 : Math.min(p.len, p.pattern.len - step), v: p.vel }], p.pattern.len, p.ch), d.id); p.onHear(rows[row]);
  }
  const blankDrag = (x: number, y: number): Drag => ({ id: '!' + ++gestures, kind: 'pan', x, y, vx: view.current.x, vy: view.current.y, step: 0, row: 0, base: notes, s: 0, starts: [], moved: false });
  function moveTo(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = drag.current; if (!d || !fingers.current.has(e.pointerId)) return;
    const { x, y } = local(e); fingers.current.set(e.pointerId, { x, y });
    if (fingers.current.size > 1 && [...fingers.current.keys()].pop() !== e.pointerId) return;
    if (!d.moved && Math.hypot(x - d.x, y - d.y) < 5) return;
    const { step, row } = spot(x, y), len = p.pattern.len; d.moved = true;
    if (d.kind === 'pan' || d.kind === 'keys' || d.kind === 'ruler') { if (d.kind !== 'keys') view.current.x = d.vx - (x - d.x); if (d.kind !== 'ruler') view.current.y = d.vy - (y - d.y); drawAll(); return; }
    if (d.kind === 'select') { const a = Math.min(d.step, step), b = Math.max(d.step, step); p.onSelect(notes.filter((n) => n.s >= a && n.s <= b).map((n) => n.s)); p.onCursor(a); return; }
    if (d.kind === 'erase') { const left = d.gone || notes, on = hit(step, row, left); if (on && p.tool === 'erase') p.onNotes(d.gone = remove(left, [on.s]), d.id); return; }
    if (d.kind === 'new') { const n = rows[row], l = drums ? 1 : Math.max(1, step > d.s ? step - d.s + 1 : Math.min(p.len, len - d.s)), at = drums ? step : d.s; if (n !== noteAt(notes, at)?.n) p.onHear(n); p.onNotes(put(d.base, [{ s: at, n, l, v: p.vel }], len, p.ch), d.id); if (drums) { p.onSelect([at]); } return; }
    if (d.kind === 'size') { p.onNotes(tidy(d.base.map((n) => (n.s === d.s ? { ...n, l: Math.max(1, step - n.s + 1) } : n)), len, p.ch), d.id); return; }
    const from = d.starts, lo = Math.min(...from), hi = Math.max(...from), ds = Math.max(-lo, Math.min(len - 1 - hi, step - d.step)), next = move(d.base, from, ds, byRows(row - d.row), len, p.ch), now = noteAt(next, d.s + ds);
    if (now && now.n !== noteAt(notes, now.s)?.n) p.onHear(now.n);
    p.onNotes(next, d.id); p.onSelect(from.map((s) => s + ds));
  }
  function up(e: React.PointerEvent<HTMLCanvasElement>) {
    fingers.current.delete(e.pointerId); const d = drag.current; if (fingers.current.size) return; drag.current = null; if (!d || d.moved) return;
    if (d.kind === 'ruler' || d.kind === 'select') p.onCursor(d.step); else if (d.kind === 'keys') p.onHear(rows[d.row]);
  }
  // A wheel listener has to be active to keep the sheet from scrolling along.
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const f = (e: WheelEvent) => { const v = view.current, x = v.x, y = v.y; if (e.shiftKey) v.x += e.deltaY || e.deltaX; else { v.x += e.deltaX; v.y += e.deltaY; } drawAll(); if (v.x !== x || v.y !== y) e.preventDefault(); };
    c.addEventListener('wheel', f, { passive: false }); return () => c.removeEventListener('wheel', f);
  }, [drawAll]);

  function key(e: React.KeyboardEvent) {
    if (e.ctrlKey || e.metaKey) return;
    const at = noteAt(notes, p.cursor), len = p.pattern.len, id = '!' + ++gestures; let step = p.cursor, r = at ? rows.indexOf(at.n) : cur, said = '';
    const change = (n: Note[]) => p.onNotes(n, id);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const d = e.key === 'ArrowRight' ? 1 : -1;
      if (e.shiftKey && at) { const l = Math.max(1, Math.min(len - at.s, at.l + d)); change(tidy(notes.map((n) => (n === at ? { ...n, l } : n)), len, p.ch)); said = 'Length ' + l; }
      else if (e.altKey && at) { change(move(notes, [at.s], d, 0, len, p.ch)); step = Math.max(0, Math.min(len - 1, at.s + d)); }
      else step = Math.max(0, Math.min(len - 1, step + d));
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const d = e.key === 'ArrowDown' ? 1 : -1; r = Math.max(0, Math.min(rows.length - 1, (e.altKey || !at ? r : cur) + d));
      if (e.altKey && at) { change(move(notes, [at.s], 0, byRows(d), len, p.ch)); p.onHear(rows[r]); }
    } else if (e.key === 'Enter') {
      r = cur; if (at && at.n === rows[cur]) { change(remove(notes, [at.s])); said = 'Removed'; } else { change(put(notes, [{ s: step, n: rows[cur], l: Math.min(p.len, len - step), v: p.vel }], len, p.ch)); p.onHear(rows[cur]); p.onSelect([step]); said = 'Added'; }
    } else if (e.key === 'Delete' || e.key === 'Backspace') { if (!at) return; change(remove(notes, [at.s])); said = 'Removed'; } else return;
    e.preventDefault(); e.stopPropagation(); setRow0(r); if (step !== p.cursor) p.onCursor(step);
    const y = r * rowH; if (y < view.current.y || y + rowH > view.current.y + size.h - RULER) { view.current.y = y - (size.h - RULER) / 2; drawAll(); }
    setSay('Step ' + (step + 1) + ', ' + (drums ? DRUMS[rows[r]] : noteName(rows[r])) + '. ' + said);
  }
  return (
    <div className="tl-roll">
      <canvas ref={canvas} className={'tl-canvas tool-' + p.tool} tabIndex={0} role="application" aria-label={'Piano roll, ' + notes.length + ' notes. Arrow keys move, Enter adds or removes a note, Shift and arrows change its length, Alt and arrows move it.'}
        onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={up} onKeyDown={key} onFocus={drawAll} onBlur={drawAll} onContextMenu={(e) => e.preventDefault()} />
      <span className="tl-say" aria-live="polite">{say}</span>
    </div>
  );
}
