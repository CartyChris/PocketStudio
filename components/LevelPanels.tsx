'use client';
/* The side panels of Level Studio: tiles, layers, objects, and the level itself with its exports. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { bus, get, useS } from '@/lib/studio/state';
import { confirm, createProject, loadTemplates, templateFiles, toast } from '@/lib/studio/actions';
import { download } from '@/lib/import/archive';
import { baseName, extOf, isBin } from '@/lib/core/paths';
import { searchArt, type Art } from '@/lib/assets/sprites';
import { spriteToPixels } from '@/lib/assets/convert';
import { encodePng } from '@/lib/pixel/sprite';
import { KINDS, KIND_LABEL, LAYERS, LAYER_LABEL, MAX_PROPS, MAX_SIDE, OBJECT_LABEL, OBJECT_TYPES, TILE_LAYERS, TILE_SIZES, kindOf, setKind, sliceSheet, tileRect, type Kind, type Mode, type Mood, type ObjectType, type PropValue } from '@/lib/level/model';
import { GROUND, resizeLevel } from '@/lib/level/tools';
import { MOOD_LABEL, MOOD_SKY, appendTiles, builtinKinds, builtinSheet, fromBytes, tileName } from '@/lib/level/tiles';
import { goodKey, serializeLevel } from '@/lib/level/format';
import { pictureFits, toAsm, toCHeader, toCsv, toPicture } from '@/lib/level/export';
import { newGameFiles } from '@/lib/level/newgame';
import { S, dropDraft, dropMissingTiles, fileBase, pictureOf, putFiles, readPicture, sheetBase64, sheetKey, sheetNow, sheetPng, spriteOf } from '@/lib/level/session';

export interface PanelProps { /** One undo step. */ edit(f: () => void): boolean; refresh(): void; placing: ObjectType; setPlacing(t: ObjectType): void; save(): void; close(): void }
const PAGE = 256;

/** live reports while typing, for numbers that a button uses later. */
function Num({ label, value, min, max, onChange, live }: { label: string; value: number; min: number; max: number; onChange(n: number): void; live?: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => { const n = Math.round(Number(text)); if (text.trim() && Number.isFinite(n)) { const v = Math.max(min, Math.min(max, n)); setText(String(v)); if (v !== value) onChange(v); } else setText(String(value)); };
  return <label className="lv-field"><span>{label}</span><input type="number" inputMode="numeric" min={min} max={max} value={text} onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (live && e.target.value && Number.isInteger(n) && n >= min && n <= max) onChange(n); }} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} /></label>;
}
/** Dragging through a colour picker reports every colour on the way; only the one you stop at counts. */
function Colour({ label, value, onChange }: { label: string; value: string; onChange(c: string): void }) {
  const [c, setC] = useState(value), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => setC(value), [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return <label className="lv-field"><span>{label}</span><input type="color" value={c} onChange={(e) => { const v = e.target.value; setC(v); clearTimeout(timer.current); timer.current = setTimeout(() => onChange(v), 250); }} /></label>;
}
/** Text that becomes one undo step when you leave the box. */
function Words({ label, value, max, onChange }: { label: string; value: string; max: number; onChange(s: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => { const v = text.trim(); if (v !== value) onChange(v); };
  return <label className="lv-field"><span>{label}</span><input value={text} maxLength={max} spellCheck={false} autoCapitalize="off" onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} /></label>;
}

/* ----- tiles ----- */
/** The sheet laid out again so every tile is easy to tap, however wide the panel is. */
function TilePicker({ refresh, page }: { refresh(): void; page: number }) {
  const ref = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), grid = useRef({ cols: 1, cell: 40 });
  const l = S.level, pic = sheetNow(l), from = page * PAGE, count = Math.min(PAGE, l.sheet.count - from), key = sheetKey(l), brush = S.brush;
  const draw = useCallback(() => {
    const c = ref.current, b = box.current, g = c?.getContext('2d'); if (!c || !b || !g || !pic || !b.clientWidth) return;
    const cols = Math.max(1, Math.min(count, l.sheet.columns, Math.floor(b.clientWidth / 40))), cell = Math.min(56, Math.floor(b.clientWidth / cols)), rows = Math.max(1, Math.ceil(count / cols)), d = Math.min(2, window.devicePixelRatio || 1), T = l.tileSize;
    grid.current = { cols, cell }; c.style.width = cols * cell + 'px'; c.style.height = rows * cell + 'px'; c.width = Math.round(cols * cell * d); c.height = Math.round(rows * cell * d);
    g.scale(d, d); g.fillStyle = l.background; g.fillRect(0, 0, cols * cell, rows * cell); g.imageSmoothingEnabled = false;
    for (let i = 0; i < count; i++) { const r = tileRect(l.sheet, T, from + i + 1), x = (i % cols) * cell, y = Math.floor(i / cols) * cell; g.drawImage(pic.canvas, r.x, r.y, T, T, x + 2, y + 2, cell - 4, cell - 4); }
    const at = brush - 1 - from; if (at >= 0 && at < count) { const x = (at % cols) * cell, y = Math.floor(at / cols) * cell; g.lineWidth = 3; g.strokeStyle = '#000'; g.strokeRect(x + 1.5, y + 1.5, cell - 3, cell - 3); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.strokeRect(x + 1.5, y + 1.5, cell - 3, cell - 3); }
  }, [pic, count, from, key, brush, l, l.background, l.tileSize, l.sheet.columns]);
  useEffect(() => { draw(); const ro = new ResizeObserver(draw); if (box.current) ro.observe(box.current); return () => ro.disconnect(); }, [draw]);
  const take = (n: number) => { S.brush = Math.max(1, Math.min(l.sheet.count, n)); if (['erase', 'pick', 'select', 'object', 'hand'].includes(S.tool)) S.tool = 'pen'; if (S.layer === 'objects') S.layer = 'main'; S.selection = null; refresh(); };
  return (
    <div ref={box} className="lv-sheet">
      <canvas ref={ref} tabIndex={0} role="application" aria-label={'Tiles. Arrow keys choose one. ' + (brush > 0 ? 'Tile ' + brush + ' is chosen.' : '')} data-count={l.sheet.count}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(), { cols, cell } = grid.current, x = Math.floor((e.clientX - r.left) / cell), y = Math.floor((e.clientY - r.top) / cell), i = y * cols + x; if (x < cols && i < count) take(from + i + 1); }}
        onKeyDown={(e) => { const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -grid.current.cols, ArrowDown: grid.current.cols }[e.key]; if (step) { e.preventDefault(); take(Math.max(1, brush) + step); } }} />
    </div>
  );
}

export function TilesPanel({ edit, refresh }: PanelProps) {
  const project = useS((s) => s.project), l = S.level, n = S.brush, pages = Math.ceil(l.sheet.count / PAGE), page = n > 0 ? Math.min(pages - 1, Math.floor((n - 1) / PAGE)) : 0;
  const [turned, setTurned] = useState<number | null>(null), [open, setOpen] = useState(false), shown = Math.min(Math.max(0, pages - 1), turned ?? page);
  useEffect(() => setTurned(null), [n]);
  const [file, setFile] = useState(''), [size, setSize] = useState(l.tileSize), [margin, setMargin] = useState(0), [spacing, setSpacing] = useState(0), [q, setQ] = useState('');
  const pictures = Object.keys(project?.files || {}).filter((f) => isBin(project?.files[f]) && ['png', 'webp', 'gif'].includes(extOf(f))).sort();
  function mood(m: Mood) {
    edit(() => { const was = l.sheet.builtin; l.sheet = builtinSheet(m); l.background = MOOD_SKY[m]; if (!was) { l.kinds = builtinKinds(); l.tileSize = 16; dropMissingTiles(l); } });
    if (S.brush > l.sheet.count) S.brush = GROUND; refresh();
  }
  async function slice() {
    try {
      const c = await readPicture(file), s = sliceSheet(c.width, c.height, size, margin, spacing); if (!s.count) { toast('No whole tile of that size fits in the picture.', 'bad'); return; }
      const spec = { image: file, builtin: null, columns: s.columns, count: s.count, margin, spacing, ground: 0 }; S.sheets.set(file + '#' + s.count, { canvas: c, missing: false });
      // On the main layer everything is solid until you say otherwise, so a new level can be played at once.
      edit(() => { l.sheet = spec; l.tileSize = size; l.kinds = Object.fromEntries(Array.from({ length: s.count }, (_, i) => [i + 1, 'solid' as Kind])); dropMissingTiles(l); });
      S.brush = 1; toast(s.count + ' tiles from ' + baseName(file), 'ok'); refresh();
    } catch (e) { toast((e as Error).message, 'bad'); }
  }
  async function addArt(a: Art) {
    const now = sheetNow(l); if (!now || now.missing) { toast('Choose a tile set that has its picture first.', 'bad'); return; }
    const p = spriteToPixels(a), r = appendTiles(spriteOf(now.canvas), l.sheet, l.tileSize, fromBytes(p.w, p.h, p.data)), image = l.sheet.builtin || !/-tiles\.png$/.test(l.sheet.image) ? 'levels/' + fileBase(l) + '-tiles.png' : l.sheet.image;
    if (r.spec.count > 4096) { toast('This tile set is full.', 'bad'); return; }
    const spec = { ...r.spec, image }, first = l.sheet.count + 1; S.sheets.set(image + '#' + spec.count, { canvas: pictureOf(r.sheet), missing: false });
    edit(() => { l.sheet = spec; }); S.brush = first; refresh();
    if (get().project) { try { await putFiles([{ path: image, data: sheetPng(l) }]); } catch (e) { toast('The tile picture could not be stored: ' + (e as Error).message, 'bad'); } }
  }
  const arts = q.trim() ? searchArt(q, 12) : searchArt('tile', 12);
  return <>
    <div className="lv-row">
      <button type="button" className={'btn lv-ground' + (n === GROUND ? ' on' : '')} aria-pressed={n === GROUND} disabled={!l.sheet.ground} onClick={() => { S.brush = GROUND; if (S.tool !== 'line' && S.tool !== 'rect' && S.tool !== 'fill') S.tool = 'pen'; if (S.layer === 'objects') S.layer = 'main'; refresh(); }}>Ground brush</button>
      <span className="muted small grow">{l.sheet.ground ? 'Draws its own edges and corners.' : 'This tile set has no ground tiles set.'}</span>
    </div>
    <TilePicker refresh={refresh} page={shown} />
    {pages > 1 ? <div className="lv-row"><button type="button" className="btn small" disabled={shown < 1} onClick={() => setTurned(shown - 1)}>Earlier tiles</button><span className="small muted grow lv-mid">{shown + 1} of {pages}</span><button type="button" className="btn small" disabled={shown >= pages - 1} onClick={() => setTurned(shown + 1)}>More tiles</button></div> : null}
    {n > 0 ? <label className="lv-field"><span>Tile {n}{l.sheet.builtin && tileName(n) ? ' (' + tileName(n) + ')' : ''} does this on the main layer</span>
      <select value={kindOf(l, n)} onChange={(e) => { const k = e.target.value as Kind; edit(() => setKind(l, n, k)); }}>{KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label> : null}
    <button type="button" className="lv-more" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={open ? 'down' : 'chevron'} size={16} />Change or add tiles</button>
    {open ? <div className="lv-group">
      <h3>Ready-made sets</h3>
      <div className="lv-row wrap">{(Object.keys(MOOD_LABEL) as Mood[]).map((m) => <button key={m} type="button" className={'btn small' + (l.sheet.builtin === m ? ' accent' : '')} aria-pressed={l.sheet.builtin === m} onClick={() => mood(m)}>{MOOD_LABEL[m]}</button>)}</div>
      <h3>A picture from this project</h3>
      {pictures.length ? <>
        <label className="lv-field"><span>Picture</span><select value={file} onChange={(e) => setFile(e.target.value)}><option value="">Choose one</option>{pictures.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
        <div className="lv-pair">
          <label className="lv-field"><span>Tile size</span><select value={size} onChange={(e) => setSize(Number(e.target.value))}>{TILE_SIZES.map((t) => <option key={t} value={t}>{t} pixels</option>)}</select></label>
          <Num label="Margin" value={margin} min={0} max={64} onChange={setMargin} live /><Num label="Gap" value={spacing} min={0} max={64} onChange={setSpacing} live />
        </div>
        <button type="button" className="btn" disabled={!file} onClick={slice}>Cut into tiles</button>
      </> : <p className="muted small">{project ? 'Upload a PNG, WebP or GIF, or draw one in Pixel Studio, and it shows up here.' : 'Open a project that has a tile picture to use it here.'}</p>}
      <Num label={'Ground brush uses 16 tiles from (0 for none)'} value={l.sheet.ground} min={0} max={Math.max(0, l.sheet.count - 15)} onChange={(v) => edit(() => { l.sheet.ground = v; })} />
      <h3>Add a drawing</h3>
      <label className="lv-field"><span>Search the free sprites</span><input type="search" value={q} placeholder="tree, rock, chest" onChange={(e) => setQ(e.target.value)} /></label>
      <div className="lv-arts">{arts.map((a) => <button key={a.name} type="button" className="lv-art" title={'Add ' + a.name} aria-label={'Add ' + a.name} onClick={() => addArt(a)}><ArtPicture a={a} /><span>{a.name}</span></button>)}</div>
      {!arts.length ? <p className="muted small">Nothing found. Try tree, rock or chest.</p> : null}
    </div> : null}
  </>;
}
function ArtPicture({ a }: { a: Art }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current, p = spriteToPixels(a); if (!c) return; c.width = p.w; c.height = p.h; c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.w, p.h), 0, 0); }, [a]);
  return <canvas ref={ref} aria-hidden="true" />;
}

/* ----- layers ----- */
const LAYER_HINT = { background: 'Behind the player', main: 'What the player stands on and touches', foreground: 'In front of the player', objects: 'Start, enemies, doors and more' };
export function LayersPanel({ edit, refresh }: PanelProps) {
  const l = S.level;
  return <div className="lv-layers">
    {[...LAYERS].reverse().map((k) => { const v = l.view[k], name = LAYER_LABEL[k]; return (
      <div key={k} className={'lv-layer' + (S.layer === k ? ' on' : '')}>
        <button type="button" className="lv-pick" aria-pressed={S.layer === k} onClick={() => { S.layer = k; S.selection = null; if (k === 'objects') S.tool = 'object'; else if (S.tool === 'object') S.tool = 'pen'; refresh(); }}><strong>{name}</strong><span className="muted small">{LAYER_HINT[k]}</span></button>
        <button type="button" className="ibtn" aria-pressed={v.visible} aria-label={name + ' visible'} title={v.visible ? 'Hide' : 'Show'} onClick={() => edit(() => { v.visible = !v.visible; })}><Icon name="eye" style={{ opacity: v.visible ? 1 : 0.35 }} /></button>
        <button type="button" className="ibtn" aria-pressed={v.locked} aria-label={name + ' locked'} title={v.locked ? 'Unlock' : 'Lock'} onClick={() => edit(() => { v.locked = !v.locked; })}><Icon name="key" style={{ opacity: v.locked ? 1 : 0.35 }} /></button>
        <Opacity name={name} value={v.opacity} set={(n) => edit(() => { l.view[k].opacity = n; })} />
      </div>); })}
    <p className="muted small">Only the main layer can be stood on, climbed or collected. Hidden layers stay hidden in the game too.</p>
  </div>;
}
function Opacity({ name, value, set: save }: { name: string; value: number; set(n: number): void }) {
  const [v, setV] = useState(value); useEffect(() => setV(value), [value]);
  const commit = () => { if (v !== value) save(v); };
  return <label className="lv-opacity"><span className="small">Opacity {Math.round(v * 100)}%</span><input type="range" min={0} max={1} step={0.05} value={v} aria-label={name + ' opacity'} onChange={(e) => setV(Math.round(Number(e.target.value) * 100) / 100)} onPointerUp={commit} onKeyUp={commit} onBlur={commit} /></label>;
}

/* ----- objects ----- */
const PROP_HINT: Record<ObjectType, string> = {
  start: 'Where the player begins. There is one in each level.', enemy: 'Walks back and forth. speed is in tiles a second; vertical true makes it fly up and down.', coin: 'Something to collect.',
  door: 'Reaching it finishes the level. to names the level to go to; coins says how many are needed first.', sign: 'Shows its text when the player stands there.', custom: 'Anything your own game looks for by name.'
};
const asValue = (s: string): PropValue => (s === 'true' ? true : s === 'false' ? false : /^-?\d+(\.\d+)?$/.test(s) && s.length < 16 ? Number(s) : s);
export function ObjectsPanel({ edit, refresh, placing, setPlacing }: PanelProps) {
  const l = S.level, i = S.picked, o = l.objects[i], [key, setKey] = useState('');
  const change = (f: (x: typeof o) => typeof o) => edit(() => { l.objects[i] = f(l.objects[i]); });
  return <>
    <p className="small muted">Choose what to place, then tap the level. Tap an object to change it, drag to move it.</p>
    <div className="lv-objs" role="radiogroup" aria-label="Object to place">{OBJECT_TYPES.map((t) => <button key={t} type="button" role="radio" aria-checked={placing === t} className={'btn small' + (placing === t ? ' accent' : '')} onClick={() => setPlacing(t)}>{OBJECT_LABEL[t]}</button>)}</div>
    {o ? <div className="lv-group">
      <h3>{OBJECT_LABEL[o.type]} at {o.x}, {o.y}</h3>
      <p className="small muted">{PROP_HINT[o.type]}</p>
      {o.type !== 'start' ? <Words key={'n' + i} label="Name" value={o.name} max={40} onChange={(v) => change((x) => ({ ...x, name: v }))} /> : null}
      {Object.keys(o.props).sort().map((k) => <div key={i + k} className="lv-prop"><Words label={k} value={String(o.props[k])} max={200} onChange={(v) => change((x) => ({ ...x, props: { ...x.props, [k]: asValue(v) } }))} />
        <button type="button" className="ibtn" aria-label={'Remove ' + k} onClick={() => change((x) => { const props = { ...x.props }; delete props[k]; return { ...x, props }; })}><Icon name="x" size={18} /></button></div>)}
      {Object.keys(o.props).length < MAX_PROPS ? <form className="lv-prop" onSubmit={(e) => { e.preventDefault(); const k = key.trim(); if (!goodKey(k)) { toast('Use letters, digits, - and _, starting with a letter.', 'bad'); return; } if (!(k in o.props)) change((x) => ({ ...x, props: { ...x.props, [k]: '' } })); setKey(''); }}>
        <label className="lv-field"><span>Add a setting</span><input value={key} maxLength={32} placeholder="speed" spellCheck={false} autoCapitalize="off" onChange={(e) => setKey(e.target.value)} /></label>
        <button type="submit" className="ibtn" aria-label="Add the setting" disabled={!key.trim()}><Icon name="plus" size={18} /></button></form> : null}
      <button type="button" className="btn danger" onClick={() => { edit(() => { l.objects.splice(i, 1); }); S.picked = -1; refresh(); }}><Icon name="trash" size={16} />Delete this object</button>
    </div> : <p className="small muted">{l.objects.length ? l.objects.length + (l.objects.length === 1 ? ' object' : ' objects') + ' in this level.' : 'No objects yet.'}</p>}
  </>;
}

/* ----- the level and its exports ----- */
interface Out { id: string; label: string; hint: string; name: string; type: string; make(): string | Uint8Array | Promise<string> }
const kitText = async (): Promise<string> => { const f = (await loadTemplates()).TEMPLATES.find((t) => t.id === 'leveled')?.files['levels/level-kit.js']; if (typeof f !== 'string') throw new Error('The level kit is missing from this copy of PocketStudio.'); return f; };
function outputs(): Out[] {
  const l = S.level, b = fileBase(l), csv = TILE_LAYERS.filter((k) => k === 'main' || l.cells[k].some((v) => v));
  return [
    { id: 'kit', label: 'Loader for web games', hint: 'level-kit.js, no other files needed', name: 'level-kit.js', type: 'text/javascript', make: kitText },
    { id: 'png', label: 'Picture', hint: `${l.width * l.tileSize} by ${l.height * l.tileSize} pixels`, name: b + '.png', type: 'image/png', make: () => { if (!pictureFits(l)) throw new Error('This level is too large for one picture.'); return encodePng(toPicture(l, spriteOf(sheetNow(l)!.canvas))); } },
    ...csv.map((k): Out => ({ id: 'csv-' + k, label: 'CSV, ' + LAYER_LABEL[k].toLowerCase(), hint: 'Rows of tile numbers', name: `${b}-${k}.csv`, type: 'text/csv', make: () => toCsv(l, k) })),
    { id: 'c', label: 'C header', hint: 'For the console kits, plain or packed', name: b + '.h', type: 'text/plain', make: () => toCHeader(l) },
    { id: '6502', label: '6502 assembly', hint: 'NES and Atari 2600 tables', name: b + '-6502.asm', type: 'text/plain', make: () => toAsm(l, '6502') },
    { id: 'z80', label: 'Z80 assembly', hint: 'Master System and Game Boy tables', name: b + '-z80.asm', type: 'text/plain', make: () => toAsm(l, 'z80') }
  ];
}
export function LevelPanel({ edit, refresh, close }: PanelProps) {
  const project = useS((s) => s.project), l = S.level, [w, setW] = useState(l.width), [h, setH] = useState(l.height), [anchor, setAnchor] = useState<[number, number]>([0, 1]), [busy, setBusy] = useState(false);
  useEffect(() => { setW(l.width); setH(l.height); }, [l, l.width, l.height]);
  function resize() {
    let lost = 0; edit(() => { lost = resizeLevel(l, w, h, anchor[0], anchor[1]); }); S.selection = null; refresh();
    toast(lost ? 'Resized. ' + lost + (lost === 1 ? ' tile or object' : ' tiles and objects') + ' no longer fit; Undo brings them back.' : 'Resized', lost ? '' : 'ok');
  }
  async function out(o: Out, keep: boolean) {
    try {
      const data = await o.make(); if (!keep) { download(new Blob([data as BlobPart], { type: o.type }), o.name); return; }
      const path = 'levels/' + o.name, old = get().project?.files[path]; if (old !== undefined && old !== data && o.id !== 'kit' && !(await confirm('Replace ' + path + '?', 'It was exported before. The new one takes its place.', 'Replace'))) return;
      await putFiles([{ path, data }]); toast('Added ' + path, 'ok');
    } catch (e) { toast((e as Error).message, 'bad'); }
  }
  async function game() {
    const pic = sheetNow(l); if (busy) return;
    if (!pic || pic.missing) { toast('The tile picture is missing, so a game would have no tiles. Choose a tile set first.', 'bad'); return; }
    if (!l.objects.some((o) => o.type === 'door') && !(await confirm('Make a game without a door?', 'A door finishes the level. Without one the player can walk around but never win.', 'Make it anyway'))) return;
    setBusy(true);
    try {
      const t = (await loadTemplates()).TEMPLATES.find((x) => x.id === 'leveled'); if (!t) return;
      const file = 'levels/' + fileBase(l) + '.level.json', image = l.sheet.builtin ? l.sheet.image : 'levels/' + fileBase(l) + '-tiles.png';
      const files = newGameFiles(t.files, l.name, { file, text: serializeLevel({ ...l, sheet: { ...l.sheet, image } }) }, { path: image, b64: sheetBase64(l) });
      const p = await createProject(l.name, await templateFiles({ ...t, files }), 'Level Studio', 'preview'); if (!p) return;
      // The copy in the new project is now the one being edited.
      S.level.sheet.image = image; S.sheets.set(sheetKey(l), pic); S.project = p.id; S.path = file; S.text = files[file] as string; S.dirty = false; dropDraft();
      bus.emit('run', { reason: 'template' }); toast('Made a game from ' + l.name, 'ok'); close();
    } catch (e) { toast('The game could not be made: ' + (e as Error).message, 'bad'); } finally { setBusy(false); }
  }
  return <>
    <Words label="Name" value={l.name} max={60} onChange={(v) => { if (v) edit(() => { l.name = v; }); else refresh(); }} />
    <div className="lv-pair">
      <label className="lv-field"><span>Seen from</span><select value={l.mode} onChange={(e) => { const m = e.target.value as Mode; edit(() => { l.mode = m; }); }}><option value="platformer">The side, with jumping</option><option value="topdown">Above, walking around</option></select></label>
      <Colour label="Background" value={l.background} onChange={(c) => edit(() => { l.background = c; })} />
    </div>
    <button type="button" className="btn primary" disabled={busy} onClick={game}><Icon name="play" size={16} />New game from this level</button>
    <p className="small muted">Makes a new project: a small finished game with this level, touch buttons and sound.</p>
    <div className="lv-group">
      <h3>Size in tiles</h3>
      <div className="lv-pair"><Num label="Width" value={w} min={1} max={MAX_SIDE} onChange={setW} live /><Num label="Height" value={h} min={1} max={MAX_SIDE} onChange={setH} live />
        <div className="lv-field"><span id="lv-anchor">Keep this part</span><div className="lv-anchor" role="radiogroup" aria-labelledby="lv-anchor">{[0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => { const on = anchor[0] === x && anchor[1] === y; return <button key={x + ',' + y} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} aria-label={['Top', 'Middle', 'Bottom'][y * 2] + ' ' + ['left', 'centre', 'right'][x * 2]} onClick={() => setAnchor([x, y])} />; }))}</div></div></div>
      <button type="button" className="btn" disabled={w === l.width && h === l.height} onClick={resize}>Resize</button>
    </div>
    <div className="lv-group">
      <h3>Use it elsewhere</h3>
      <ul className="lv-outs">{outputs().map((o) => <li key={o.id}><span className="lv-out"><span>{o.label}</span><span className="muted small">{o.hint}</span></span>
        <button type="button" className="ibtn" aria-label={'Add ' + o.label + ' to the project'} title="Add to the project" disabled={!project} onClick={() => out(o, true)}><Icon name="plus" size={18} /></button>
        <button type="button" className="ibtn" aria-label={'Download ' + o.label} title="Download" onClick={() => out(o, false)}><Icon name="download" size={18} /></button></li>)}</ul>
    </div>
  </>;
}
