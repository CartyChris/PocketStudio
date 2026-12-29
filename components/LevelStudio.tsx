'use client';
/* Level Studio: paint a tile map with a finger or a mouse, play it on the spot, save it as levels/<name>.level.json and turn
   it into a game. The rules live in lib/level; this file is the canvas and its buttons, LevelPanels.tsx the side panels. */
import './LevelStudio.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, Sheet } from './ui';
import { Icon } from './icons';
import { LayersPanel, LevelPanel, ObjectsPanel, TilesPanel, type PanelProps } from './LevelPanels';
import { get, set, useS, bus } from '@/lib/studio/state';
import { confirm, toast } from '@/lib/studio/actions';
import { download } from '@/lib/import/archive';
import { KIND_LABEL, LAYER_LABEL, OBJECT_LABEL, inMap, kindOf, tileAt, type ObjectType, type TileLayer } from '@/lib/level/model';
import { GROUND, addObject, clipRect, copyRect, drawLine, fillRect, floodFill, inRect, moveRect, objectAt, pasteClip, rectOf, type Rect } from '@/lib/level/tools';
import { isGround } from '@/lib/level/autotile';
import { serializeLevel } from '@/lib/level/format';
import { S, dropDraft, fileBase, firstLevel, keepDraft, loadSheet, openLevel, readDraft, saveLevel, sheetNow, showText, takeLevel, type Tool } from '@/lib/level/session';
import { Overview, clampView, drawEditor, drawMinimap, drawPlay, fitView, startView, type View } from '@/lib/level/view';
import { newPlay, stepPlay, type Buttons, type Play } from '@/lib/level/physics';

const PATHS: Record<Tool | 'minus' | 'fit' | 'kinds', string> = {
  pen: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', line: 'M5 19 19 5', rect: 'M4 6h16v12H4z', fill: 'M11 4l8 8-7 7-8-8 7-7zM8 3l3 3M20 15s2 2.4 2 3.8a2 2 0 0 1-4 0c0-1.4 2-3.8 2-3.8z', erase: 'M8 20h12M4.5 14.5l9-9 6 6-8 8H8.5z',
  pick: 'M14 6l4 4M12.5 7.5l4 4M15 9l-8 8H4v-3l8-8M16 4.5a2.1 2.1 0 0 1 3 3L17 9.5 13.5 6z', select: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M11 4h2M11 20h2M4 11v2M20 11v2', object: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', hand: 'M8 12V6a1.5 1.5 0 0 1 3 0v5V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7c-3 0-4-1.5-6.5-5.5a1.5 1.5 0 0 1 2.5-1.5l2 2',
  minus: 'M5 12h14', fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', kinds: 'M12 3l8 3v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6zM9 12l2 2 4-4'
};
const Glyph = ({ name, size = 20 }: { name: keyof typeof PATHS; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={PATHS[name]} /></svg>;
const TOOLS: { id: Tool; label: string; key: string }[] = [
  { id: 'pen', label: 'Pencil', key: 'b' }, { id: 'line', label: 'Line', key: 'l' }, { id: 'rect', label: 'Rectangle', key: 'r' }, { id: 'fill', label: 'Fill', key: 'f' }, { id: 'erase', label: 'Eraser', key: 'e' },
  { id: 'pick', label: 'Pick a tile', key: 'i' }, { id: 'select', label: 'Select', key: 's' }, { id: 'object', label: 'Objects', key: 'o' }, { id: 'hand', label: 'Move the view', key: 'h' }
];
const TABS = [['tiles', 'Tiles'], ['layers', 'Layers'], ['objects', 'Objects'], ['level', 'Level']] as const;
type Tab = typeof TABS[number][0];
const typing = (e: KeyboardEvent): boolean => e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);

export default function LevelStudio() {
  return <Sheet id="level" title="Level Studio" wide><Editor /></Sheet>;
}

type Drag = { kind: 'paint' | 'shape' | 'select' | 'move' | 'object' | 'tap'; x0: number; y0: number; x: number; y: number; rect: Rect | null } | { kind: 'pan'; cx: number; cy: number; view: View } | { kind: 'wait' };

function Editor() {
  const project = useS((s) => s.project);
  const [, redraw] = useState(0);
  const [tab, setTab] = useState<Tab | null>(() => (window.innerWidth >= 860 ? 'tiles' : null));
  const [placing, setPlacing] = useState<ObjectType>('start');
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);
  const stage = useRef<HTMLDivElement>(null), board = useRef<HTMLCanvasElement>(null), mini = useRef<HTMLCanvasElement>(null), readout = useRef<HTMLSpanElement>(null);
  const over = useRef<Overview | null>(null), raf = useRef(0), size = useRef({ w: 0, h: 0 }), drag = useRef<Drag | null>(null), fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ far: number; x: number; y: number; view: View } | null>(null), cursor = useRef<{ x: number; y: number } | null>(null), byKeys = useRef(false), space = useRef(false), draftTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (!S.level) { if (!readDraft()) takeLevel(firstLevel(), '', ''); }

  const paint = useCallback(() => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const c = board.current, g = c?.getContext('2d'), l = S.level, pic = sheetNow(l), { w, h } = size.current; if (!c || !g || !pic || !w || !h) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      S.view = S.view ? clampView(S.view, l, w, h) : startView(l, w, h);
      over.current ||= new Overview(); over.current.update(l, pic.canvas, l.sheet.image + l.sheet.count + (pic.missing ? '?' : ''));
      drawEditor(g, l, pic.canvas, over.current, S.view, W, H, { grid: S.grid, kinds: S.kinds, selection: S.selection, cursor: cursor.current, picked: S.picked, dpr, outside: getComputedStyle(c).backgroundColor });
      const v = S.view, all = l.width * l.tileSize * v.zoom <= w && l.height * l.tileSize * v.zoom <= h;
      if (mini.current) { mini.current.hidden = all; if (!all) drawMinimap(mini.current, l, over.current, v, w, h, dpr); }
      c.dataset.view = [v.x, v.y, v.zoom].map((n) => n.toFixed(4)).join(' ');
    });
  }, []);
  /** After any edit: redraw, refresh the panels and keep a copy in case the page closes. */
  const changed = useCallback(() => {
    S.dirty = true; if (S.picked >= S.level.objects.length) S.picked = -1; if (S.brush > S.level.sheet.count) S.brush = S.level.sheet.ground ? GROUND : 1;
    clearTimeout(draftTimer.current); draftTimer.current = setTimeout(keepDraft, 800);
    redraw((n) => n + 1); paint();
  }, [paint]);
  const refresh = useCallback(() => { redraw((n) => n + 1); paint(); }, [paint]);
  const pictures = useCallback(() => { loadSheet(S.level).then(refresh); }, [refresh]);
  const edit = useCallback((f: () => void): boolean => { const did = S.hist.run(S.level, f); if (did) { changed(); pictures(); } return did; }, [changed, pictures]);
  const undo = () => { if (S.hist.undo(S.level)) { S.selection = null; changed(); pictures(); } };
  const redo = () => { if (S.hist.redo(S.level)) { S.selection = null; changed(); pictures(); } };

  // Open what was asked for, load its picture, and follow changes made to the file from outside (the AI, History).
  useEffect(() => {
    const want = get().level;
    const follow = () => { const now = S.path && S.project === get().project?.id ? get().project?.files[S.path] : undefined; if (typeof now === 'string' && now !== S.text && !S.dirty) { const v = S.view; if (openLevel(S.path)) { S.view = v; pictures(); refresh(); } else S.text = now; } };      // a file that cannot be read is reported once
    (async () => {
      if (want) {
        set({ level: '' });
        const same = want === S.path && S.project === get().project?.id;
        if (!(same && (S.dirty || S.text === get().project?.files[want])) && (!S.dirty || (await confirm('Leave unsaved changes?', '"' + S.level.name + '" has changes that are not saved. Opening ' + want + ' drops them.', 'Open and drop them', true)))) { if (openLevel(want)) dropDraft(); }
      }
      follow(); pictures(); refresh();
    })();
    const off = bus.on('files', follow);
    return () => { off(); if (S.hist.open) S.hist.cancel(S.level); clearTimeout(draftTimer.current); if (S.dirty) keepDraft(); if (raf.current) { cancelAnimationFrame(raf.current); raf.current = 0; } };
  }, [pictures, refresh]);
  useEffect(() => {
    const el = stage.current; if (!el) return;
    const ro = new ResizeObserver(() => { size.current = { w: el.clientWidth, h: el.clientHeight }; paint(); }); ro.observe(el);
    size.current = { w: el.clientWidth, h: el.clientHeight }; paint();
    return () => ro.disconnect();
  }, [paint, playing]);

  /* ----- drawing ----- */
  const layerReady = (id: 'tiles' | 'objects'): boolean => {
    const k = id === 'objects' ? 'objects' : S.layer; if (id === 'tiles' && k === 'objects') { S.layer = 'main'; }
    const real = id === 'objects' ? 'objects' : S.layer, v = S.level.view[real];
    if (v.locked) { toast(LAYER_LABEL[real] + ' is locked. Unlock it in Layers.'); return false; }
    if (!v.visible) { toast(LAYER_LABEL[real] + ' is hidden. Show it in Layers.'); return false; }
    return true;
  };
  const layer = (): TileLayer => (S.layer === 'objects' ? 'main' : S.layer);
  const cellAt = (cx: number, cy: number) => { const r = board.current!.getBoundingClientRect(), v = S.view!, T = S.level.tileSize; return { x: Math.floor(((cx - r.left) / v.zoom + v.x) / T), y: Math.floor(((cy - r.top) / v.zoom + v.y) / T) }; };
  function beginAt(x: number, y: number): void {
    const t = S.tool, l = S.level, base = { x0: x, y0: y, x, y, rect: null }; drag.current = { kind: 'wait' };
    if (t === 'fill' || t === 'pick') { if (t === 'pick' || layerReady('tiles')) drag.current = { kind: 'tap', ...base }; return; }
    if (t === 'object') {
      if (!layerReady('objects')) return;
      const i = objectAt(l, x, y); if (i < 0) { drag.current = { kind: 'tap', ...base }; return; }
      S.picked = i; S.hist.begin(l); drag.current = { kind: 'object', ...base }; setTab((o) => (o ? 'objects' : o)); refresh(); return;
    }
    if (!layerReady('tiles')) return;
    if (t === 'select') {
      if (S.selection && inRect(S.selection, x, y)) { S.hist.begin(l); drag.current = { kind: 'move', ...base, rect: S.selection }; }
      else { drag.current = { kind: 'select', ...base }; S.selection = clipRect(l, rectOf(x, y, x, y)); if (!S.selection.w || !S.selection.h) S.selection = null; paint(); }
      return;
    }
    S.hist.begin(l); drag.current = { kind: t === 'line' || t === 'rect' ? 'shape' : 'paint', ...base };
    const brush = t === 'erase' ? 0 : S.brush; if (t === 'rect') fillRect(l, layer(), rectOf(x, y, x, y), brush); else drawLine(l, layer(), x, y, x, y, brush); paint();
  }
  function moveTo(x: number, y: number): void {
    const d = drag.current, l = S.level; if (!d || !('x0' in d) || (d.x === x && d.y === y)) return;
    if (d.kind === 'paint') drawLine(l, layer(), d.x, d.y, x, y, S.tool === 'erase' ? 0 : S.brush);
    else if (d.kind === 'shape') { S.hist.rewind(l); if (S.tool === 'line') drawLine(l, layer(), d.x0, d.y0, x, y, S.brush); else fillRect(l, layer(), rectOf(d.x0, d.y0, x, y), S.brush); }
    else if (d.kind === 'select') { const r = clipRect(l, rectOf(d.x0, d.y0, x, y)); S.selection = r.w && r.h ? r : null; }
    else if (d.kind === 'move' && d.rect) { S.hist.rewind(l); S.selection = moveRect(l, layer(), d.rect, x - d.x0, y - d.y0); if (!S.selection.w || !S.selection.h) S.selection = null; }
    else if (d.kind === 'object' && inMap(l, x, y) && S.picked >= 0) l.objects[S.picked] = { ...l.objects[S.picked], x, y };
    d.x = x; d.y = y; paint();
  }
  function finish(): void {
    const d = drag.current, l = S.level; drag.current = null; if (!d || !('x0' in d)) return;
    if (d.kind === 'select') { refresh(); return; }
    if (d.kind !== 'tap') { if (S.hist.end(l)) changed(); else refresh(); return; }
    if (S.tool === 'fill') edit(() => { floodFill(l, layer(), d.x0, d.y0, S.brush); });
    else if (S.tool === 'pick') {
      const from = ([layer(), 'foreground', 'main', 'background'] as TileLayer[]).find((k) => tileAt(l, k, d.x0, d.y0) && l.view[k].visible);
      if (from) { const n = tileAt(l, from, d.x0, d.y0); S.brush = isGround(l, n) ? GROUND : n; S.layer = from; S.tool = 'pen'; } refresh();
    } else if (S.tool === 'object' && inMap(l, d.x0, d.y0)) { edit(() => { S.picked = addObject(l, placing, d.x0, d.y0); }); setTab((o) => (o ? 'objects' : o)); if (S.picked < 0) toast('This level has as many objects as it can hold.'); refresh(); }
  }
  const cancel = () => { if (S.hist.open) S.hist.cancel(S.level); const d = drag.current; if (d && 'rect' in d && d.kind === 'move') S.selection = d.rect; if (d?.kind === 'select') S.selection = null; drag.current = null; paint(); };

  /* ----- fingers, mouse and wheel ----- */
  const zoomAt = useCallback((k: number, cx?: number, cy?: number) => {
    const { w, h } = size.current, v = S.view; if (!v) return; const x = cx ?? w / 2, y = cy ?? h / 2;
    const zoom = clampView({ ...v, zoom: v.zoom * k }, S.level, w, h).zoom; S.view = { zoom, x: v.x + x / v.zoom - x / zoom, y: v.y + y / v.zoom - y / zoom }; paint();
  }, [paint]);
  useEffect(() => {
    const el = board.current; if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault(); const r = el.getBoundingClientRect(), v = S.view; if (!v) return;
      if (e.shiftKey) { S.view = { ...v, x: v.x + (e.deltaX || e.deltaY) / v.zoom }; paint(); return; }
      zoomAt(Math.exp(-Math.max(-60, Math.min(60, e.deltaMode ? e.deltaY * 20 : e.deltaY)) * (e.ctrlKey ? 0.012 : 0.004)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  }, [paint, zoomAt, playing]);
  const spread = () => { const [a, b] = [...fingers.current.values()], r = board.current!.getBoundingClientRect(); return { far: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button > 1 || !S.view) return;
    e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); cursor.current = null; byKeys.current = false;
    // A second finger means move and zoom: whatever the first one drew is taken back.
    if (fingers.current.size === 2) { cancel(); pinch.current = { ...spread(), view: S.view }; drag.current = { kind: 'wait' }; return; }
    if (fingers.current.size > 2) return;
    if (e.button === 1 || space.current || S.tool === 'hand') { drag.current = { kind: 'pan', cx: e.clientX, cy: e.clientY, view: S.view }; return; }
    const c = cellAt(e.clientX, e.clientY); beginAt(c.x, c.y);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && fingers.current.size >= 2) {
      const now = spread(), p = pinch.current, zoom = clampView({ ...p.view, zoom: p.view.zoom * (now.far / p.far) }, S.level, size.current.w, size.current.h).zoom;
      S.view = { zoom, x: p.view.x + p.x / p.view.zoom - now.x / zoom, y: p.view.y + p.y / p.view.zoom - now.y / zoom }; paint(); return;
    }
    if (!S.view) return;
    const d = drag.current; if (d?.kind === 'pan') { S.view = { ...d.view, x: d.view.x - (e.clientX - d.cx) / d.view.zoom, y: d.view.y - (e.clientY - d.cy) / d.view.zoom }; paint(); return; }
    // Fast strokes: the browser hands over the points it skipped.
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [], last = cellAt(e.clientX, e.clientY);
    if (d) { for (const p of events.length ? events : [e.nativeEvent]) { const c = cellAt(p.clientX, p.clientY); moveTo(c.x, c.y); } moveTo(last.x, last.y); }
    if (e.pointerType === 'mouse' && (cursor.current?.x !== last.x || cursor.current?.y !== last.y)) { cursor.current = inMap(S.level, last.x, last.y) ? last : null; say(last.x, last.y); paint(); }
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    fingers.current.delete(e.pointerId);
    if (pinch.current) { if (!fingers.current.size) { pinch.current = null; drag.current = null; } return; }
    if (fingers.current.size) return;
    if (e.type === 'pointercancel') cancel(); else finish();
  };
  const say = (x: number, y: number) => { const el = readout.current, l = S.level; if (!el) return; const n = tileAt(l, layer(), x, y); el.textContent = inMap(l, x, y) ? `${x}, ${y}${n ? ': tile ' + n + ', ' + KIND_LABEL[kindOf(l, n)].toLowerCase() : ''}` : `${l.width} by ${l.height} tiles`; };
  const miniTo = (e: React.PointerEvent<HTMLCanvasElement>) => { if (!e.buttons && e.type !== 'pointerdown') return; const r = e.currentTarget.getBoundingClientRect(), v = S.view, l = S.level, { w, h } = size.current; if (!v) return; if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId); S.view = { ...v, x: ((e.clientX - r.left) / r.width) * l.width * l.tileSize - w / v.zoom / 2, y: ((e.clientY - r.top) / r.height) * l.height * l.tileSize - h / v.zoom / 2 }; paint(); };

  /* ----- selection and keyboard ----- */
  const copy = () => { if (S.selection) { S.clip = copyRect(S.level, layer(), S.selection); refresh(); } };
  const wipe = () => { const r = S.selection; if (r && layerReady('tiles')) edit(() => fillRect(S.level, layer(), r, 0)); };
  const paste = () => {
    const c = S.clip, v = S.view, l = S.level; if (!c || !v || !layerReady('tiles')) return;
    const T = l.tileSize, x = S.selection?.x ?? Math.round((v.x + size.current.w / v.zoom / 2) / T - c.w / 2), y = S.selection?.y ?? Math.round((v.y + size.current.h / v.zoom / 2) / T - c.h / 2);
    let r: Rect | null = null; edit(() => { r = pasteClip(l, layer(), c, Math.max(0, Math.min(l.width - 1, x)), Math.max(0, Math.min(l.height - 1, y))); }); S.selection = r; S.tool = 'select'; refresh();
  };
  const pickTool = (t: Tool) => { cancel(); S.tool = t; if (t !== 'select') S.selection = null; if (t === 'object') { S.layer = 'objects'; setTab('objects'); } else if (S.layer === 'objects' && t !== 'hand') { S.layer = 'main'; setTab((o) => (o !== 'objects' ? o : window.innerWidth >= 860 ? 'tiles' : null)); } refresh(); };
  async function save() {
    if (saving) return;
    if (!project) { download(new Blob([serializeLevel(S.level)], { type: 'application/json' }), fileBase(S.level) + '.level.json'); toast('No project is open, so the level was downloaded.'); return; }
    setSaving(true); try { if (await saveLevel()) toast('Saved ' + S.path, 'ok'); } catch (e) { toast('Could not save the level: ' + (e as Error).message, 'bad'); } finally { setSaving(false); refresh(); }
  }
  useEffect(() => {
    const board0 = () => document.activeElement === board.current;
    const k = (e: KeyboardEvent) => {
      if (playing || get().dialog || get().sheet !== 'level') return;
      const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, done = () => { e.preventDefault(); e.stopPropagation(); };
      if (mod && key === 's') { done(); save(); return; }
      if (typing(e)) return;
      if (mod && key === 'z') { done(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && key === 'y') { done(); redo(); return; }
      if (mod && S.selection && (key === 'c' || key === 'x')) { done(); copy(); if (key === 'x') wipe(); return; }
      if (mod && key === 'v' && S.clip) { done(); paste(); return; }
      if (mod || e.altKey) return;
      if (e.key === 'Escape' && (S.selection || drag.current || S.picked >= 0)) { done(); if (drag.current) cancel(); else { S.selection = null; S.picked = -1; } refresh(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && (S.selection || S.picked >= 0)) { done(); if (S.selection) wipe(); else if (layerReady('objects')) { const i = S.picked; edit(() => { S.level.objects.splice(i, 1); }); S.picked = -1; refresh(); } return; }
      if (e.key === ' ' && !board0() && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); space.current = true; return; }
      if (board0()) {
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], l = S.level, v = S.view;
        if (step && v) {
          done(); const T = l.tileSize, from = cursor.current ?? { x: Math.floor((v.x + size.current.w / v.zoom / 2) / T), y: Math.floor((v.y + size.current.h / v.zoom / 2) / T) };
          const c = { x: Math.max(0, Math.min(l.width - 1, from.x + step[0])), y: Math.max(0, Math.min(l.height - 1, from.y + step[1])) }; cursor.current = c; if (byKeys.current) moveTo(c.x, c.y); say(c.x, c.y);
          const vw = size.current.w / v.zoom, vh = size.current.h / v.zoom; S.view = { ...v, x: Math.min(c.x * T, Math.max((c.x + 1) * T - vw, v.x)), y: Math.min(c.y * T, Math.max((c.y + 1) * T - vh, v.y)) }; paint(); return;
        }
        // Enter or Space uses the tool at the frame; for lines, boxes and moving, press again to finish.
        if ((e.key === 'Enter' || e.key === ' ') && cursor.current) { done(); if (e.repeat) return; if (byKeys.current) { byKeys.current = false; finish(); } else { beginAt(cursor.current.x, cursor.current.y); const kind = drag.current?.kind; if (kind === 'shape' || kind === 'select' || kind === 'move' || kind === 'object') byKeys.current = true; else finish(); } return; }
      }
      const t = TOOLS.find((x) => x.key === key); if (t && !e.shiftKey) { done(); pickTool(t.id); return; }
      if (key === '+' || key === '=') { done(); zoomAt(1.25); } else if (key === '-') { done(); zoomAt(0.8); } else if (key === '0') { done(); S.view = fitView(S.level, size.current.w, size.current.h); paint(); } else if (key === 'g') { done(); S.grid = !S.grid; refresh(); } else if (key === 'p') { done(); setPlaying(true); }
    };
    const ku = (e: KeyboardEvent) => { if (e.key === ' ') space.current = false; };
    addEventListener('keydown', k, true); addEventListener('keyup', ku); return () => { removeEventListener('keydown', k, true); removeEventListener('keyup', ku); };
  });

  const l = S.level, brush = S.brush === GROUND ? 'Ground' : 'Tile ' + S.brush, panel: PanelProps = { edit, refresh, placing, setPlacing: (t) => { setPlacing(t); pickTool('object'); }, save, close: () => set({ sheet: null }) };
  const now = S.tool === 'object' ? OBJECT_LABEL[placing] : S.tool === 'erase' ? 'Eraser' : brush;
  return (
    <div className="lv" data-tab={tab || ''} data-playing={playing || undefined}>
      <div className="lv-bar">
        <div className="lv-title"><strong>{l.name}</strong><span className="muted small">{S.dirty || (S.path && S.project !== project?.id) ? 'Not saved' : S.path || 'New level'}</span></div>
        <button type="button" className="ibtn" aria-label="Undo" title="Undo (Ctrl+Z)" onClick={undo} disabled={playing || !S.hist.canUndo}><Icon name="undo" /></button>
        <button type="button" className="ibtn" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={playing || !S.hist.canRedo}><Icon name="redo" /></button>
        <button type="button" className="btn lv-save" onClick={save} disabled={saving || playing} title={project ? 'Save into the project (Ctrl+S)' : 'Download the level file'}>Save</button>
        <button type="button" className="btn primary lv-play" onClick={() => { cancel(); setPlaying(!playing); }}><Icon name={playing ? 'stop' : 'play'} size={16} />{playing ? 'Stop' : 'Play'}</button>
        <Menu label="More level actions" items={[
          { label: 'New level', icon: 'plus', run: async () => { if (S.dirty && !(await confirm('Start a new level?', '"' + l.name + '" has changes that are not saved.', 'Drop them', true))) return; takeLevel(firstLevel(), '', ''); dropDraft(); pictures(); refresh(); } },
          { label: 'Open as text', icon: 'code', disabled: !S.path || !project, run: () => showText(S.path) },
          { label: 'Download level file', icon: 'download', run: () => download(new Blob([serializeLevel(S.level)], { type: 'application/json' }), fileBase(S.level) + '.level.json') }
        ]} />
      </div>
      <div className="lv-tools" role="toolbar" aria-label="Tools">
        {TOOLS.map((t) => <button key={t.id} type="button" className={'lv-tool' + (S.tool === t.id ? ' on' : '')} aria-pressed={S.tool === t.id} aria-label={t.label} title={t.label + ' (' + t.key.toUpperCase() + ')'} disabled={playing} onClick={() => pickTool(t.id)}><Glyph name={t.id} /></button>)}
      </div>
      <div className="lv-stage" ref={stage}>
        {playing ? <LevelPlay onStop={() => setPlaying(false)} /> : <>
          <canvas ref={board} className={'lv-board tool-' + S.tool} tabIndex={0} role="application" aria-label={`Level, ${l.width} by ${l.height} tiles. Arrow keys move the frame, Enter uses the tool.`} data-tiles={l.cells.main.reduce((n, v) => n + (v ? 1 : 0), 0)} data-objects={l.objects.length}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { if (!drag.current && cursor.current && document.activeElement !== board.current) { cursor.current = null; paint(); } }} onContextMenu={(e) => e.preventDefault()} onBlur={() => { if (byKeys.current) { byKeys.current = false; cancel(); } cursor.current = null; paint(); }} />
          <div className="lv-zoom">
            <button type="button" className="ibtn" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomAt(1.4)}><Icon name="plus" /></button>
            <button type="button" className="ibtn" aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoomAt(1 / 1.4)}><Glyph name="minus" /></button>
            <button type="button" className="ibtn" aria-label="Show the whole level" title="Show the whole level (0)" onClick={() => { S.view = fitView(l, size.current.w, size.current.h); paint(); }}><Glyph name="fit" /></button>
            <button type="button" className="ibtn" aria-label="Grid" title="Grid (G)" aria-pressed={S.grid} onClick={() => { S.grid = !S.grid; refresh(); }}><Icon name="grid" /></button>
            <button type="button" className="ibtn" aria-label="Show what tiles do" title="Show what tiles do" aria-pressed={S.kinds} onClick={() => { S.kinds = !S.kinds; refresh(); }}><Glyph name="kinds" /></button>
          </div>
          {S.tool === 'select' && (S.selection || S.clip) ? (
            <div className="lv-sel" role="group" aria-label="Selection">
              {S.selection ? <><button type="button" className="btn small" onClick={copy}>Copy</button><button type="button" className="btn small" onClick={() => { copy(); wipe(); }}>Cut</button><button type="button" className="btn small" onClick={wipe}>Empty</button></> : null}
              {S.clip ? <button type="button" className="btn small" onClick={paste}>Paste</button> : null}
              {S.selection ? <button type="button" className="btn small" onClick={() => { S.selection = null; refresh(); }}>Done</button> : null}
            </div>
          ) : null}
          <canvas ref={mini} className="lv-mini" aria-hidden="true" onPointerDown={miniTo} onPointerMove={miniTo} hidden />
          <span className="lv-read" ref={readout}>{l.width} by {l.height} tiles</span>
        </>}
      </div>
      <div className="lv-side">
        <div className="lv-tabs" role="tablist" aria-label="Panels">
          {TABS.map(([id, label]) => <button key={id} type="button" role="tab" id={'lv-tab-' + id} aria-selected={tab === id} aria-controls={tab === id && !playing ? 'lv-panel' : undefined} className={tab === id ? 'on' : ''} disabled={playing} onClick={() => setTab(tab === id && window.innerWidth < 860 ? null : id)}>{label}</button>)}
        </div>
        <p className="lv-now" role="status">{now}<span className="muted"> on {LAYER_LABEL[S.layer].toLowerCase()}</span></p>
        {tab && !playing ? (
          <div className="lv-panel" id="lv-panel" role="tabpanel" aria-labelledby={'lv-tab-' + tab}>
            {tab === 'tiles' ? <TilesPanel {...panel} /> : tab === 'layers' ? <LayersPanel {...panel} /> : tab === 'objects' ? <ObjectsPanel {...panel} /> : <LevelPanel {...panel} />}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ----- play test ----- */
const KEYS: Record<string, keyof Buttons> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'jump', KeyZ: 'jump', KeyK: 'jump' };
const PAD: [keyof Buttons, string, string][] = [['left', 'Move left', '◀'], ['right', 'Move right', '▶'], ['up', 'Up', '▲'], ['down', 'Down', '▼'], ['jump', 'Jump', 'Jump']];

function LevelPlay({ onStop }: { onStop(): void }) {
  const canvas = useRef<HTMLCanvasElement>(null), held = useRef<Buttons>({ left: false, right: false, up: false, down: false, jump: false }), game = useRef<Play | null>(null), stop = useRef(onStop); stop.current = onStop;
  const [hud, setHud] = useState({ got: 0, total: 0, time: '0.0', sign: '', state: 'playing' as Play['state'], falls: 0 });
  const [round, setRound] = useState(0), top = S.level.mode === 'topdown';
  useEffect(() => {
    const c = canvas.current, g = c?.getContext('2d'), pic = sheetNow(S.level); if (!c || !g || !pic) return;
    const p = game.current = newPlay(S.level), none = () => { for (const k of Object.keys(held.current) as (keyof Buttons)[]) held.current[k] = false; };
    none(); c.focus({ preventScroll: true });
    let id = 0, last = 0, rest = 0, shown = '';
    const buttons = (): Buttons => {
      const k = { ...held.current };
      for (const q of navigator.getGamepads?.() ?? []) { if (!q) continue; const b = (i: number) => !!q.buttons[i]?.pressed, x = q.axes[0] || 0, y = q.axes[1] || 0; k.left ||= b(14) || x < -0.4; k.right ||= b(15) || x > 0.4; k.up ||= b(12) || y < -0.5; k.down ||= b(13) || y > 0.5; k.jump ||= b(0) || b(1); }
      return k;
    };
    const frame = (t: number) => {
      rest += Math.min(0.1, (t - last) / 1000 || 0); last = t;
      while (rest >= 1 / 60) { stepPlay(p, buttons(), 1 / 60); rest -= 1 / 60; }
      const d = Math.min(2, window.devicePixelRatio || 1), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      if (w && h) drawPlay(g, p, pic.canvas, w, h);
      c.dataset.at = Math.round(p.player.x) + ' ' + Math.round(p.player.y);
      const now = { got: p.got, total: p.total, time: p.time.toFixed(1), sign: p.sign, state: p.state, falls: p.falls }, key = JSON.stringify(now); if (key !== shown) { shown = key; setHud(now); }
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    const key = (down: boolean) => (e: KeyboardEvent) => {
      if (get().dialog || e.ctrlKey || e.metaKey || (down && typing(e))) return;      // the command palette can be open over the game
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (down) stop.current(); return; }
      const k = KEYS[e.code]; if (!k) return;
      e.preventDefault(); e.stopPropagation(); held.current[k] = down;
    };
    const kd = key(true), ku = key(false); addEventListener('keydown', kd, true); addEventListener('keyup', ku, true); addEventListener('blur', none);
    return () => { cancelAnimationFrame(id); removeEventListener('keydown', kd, true); removeEventListener('keyup', ku, true); removeEventListener('blur', none); };
  }, [round]);
  const press = (k: keyof Buttons, on: boolean) => (e: React.PointerEvent<HTMLButtonElement>) => { e.preventDefault(); if (on) { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the finger is already gone */ } } held.current[k] = on; };
  return (
    <div className="lv-game">
      <canvas ref={canvas} className="lv-playing" tabIndex={-1} role="img" aria-label={'Playing ' + S.level.name} />
      <div className="lv-hud"><span>Coins {hud.got}/{hud.total}</span><span>Time {hud.time}</span>{hud.falls ? <span>Tries {hud.falls + 1}</span> : null}</div>
      {hud.sign ? <p className="lv-sign" role="status">{hud.sign}</p> : null}
      {hud.state === 'won' ? <div className="lv-won" role="status"><strong>You reached the door</strong><span>{hud.time} seconds, {hud.got} of {hud.total} coins</span><button type="button" className="btn primary" onClick={() => setRound(round + 1)}>Play again</button><button type="button" className="btn" onClick={onStop}>Back to editing</button></div> : null}
      <p className="lv-keys">Arrows or WASD to move{top ? '' : ', Space to jump'}, Esc to go back</p>
      <div className="lv-pad" role="group" aria-label="Touch controls">
        {PAD.filter(([k]) => !(top && k === 'jump')).map(([k, label, text]) => <button key={k} type="button" className={'lv-pad-btn' + (k === 'jump' ? ' jump' : '')} aria-label={label} onPointerDown={press(k, true)} onPointerUp={press(k, false)} onPointerCancel={press(k, false)} onLostPointerCapture={press(k, false)} onContextMenu={(e) => e.preventDefault()}>{text}</button>)}
      </div>
    </div>
  );
}
