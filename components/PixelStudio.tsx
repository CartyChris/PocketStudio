'use client';
/* Pixel Studio: draw and animate sprites with a finger, then save them into the project as PNGs
   (sprites/<name>.png plus a horizontal sprite sheet) with a snippet that animates the sheet. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Sheet } from './ui';
import { Icon } from './icons';
import { useS } from '@/lib/studio/state';
import { importInto, toast } from '@/lib/studio/actions';
import { download } from '@/lib/import/archive';
import { safeName } from '@/lib/audio/sfx';
import { History, PALETTES, blank, clone, encodePng, floodFill, getPx, hexToRgba, linePoints, plot, rgbaToCss, rgbaToHex, sheet, type Sprite } from '@/lib/pixel/sprite';

type Tool = 'pen' | 'erase' | 'fill' | 'pick';
const TOOLS: { id: Tool; label: string; icon: 'pencil' | 'x' | 'image' | 'pick' }[] = [
  { id: 'pen', label: 'Pencil', icon: 'pencil' }, { id: 'erase', label: 'Eraser', icon: 'x' }, { id: 'fill', label: 'Fill', icon: 'image' }, { id: 'pick', label: 'Pick colour', icon: 'pick' }
];
const SIZES = [8, 16, 24, 32];

function paint(g: CanvasRenderingContext2D, s: Sprite, cell: number, alpha = 1) {
  g.globalAlpha = alpha;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const c = s.px[y * s.w + x]; if (c) { g.fillStyle = rgbaToCss(c); g.fillRect(x * cell, y * cell, cell, cell); } }
  g.globalAlpha = 1;
}
function checker(g: CanvasRenderingContext2D, w: number, h: number, cell: number) {
  g.fillStyle = '#2a2f3d'; g.fillRect(0, 0, w, h); g.fillStyle = '#353b4c';
  const k = Math.max(4, cell / 2);
  for (let y = 0; y < h; y += k) for (let x = 0; x < w; x += k) if (((x + y) / k) % 2 === 0) g.fillRect(x, y, k, k);
}
function Thumb({ s, tick }: { s: Sprite; tick: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current, g = c?.getContext('2d'); if (!c || !g) return; c.width = s.w; c.height = s.h; g.clearRect(0, 0, s.w, s.h); paint(g, s, 1); }, [s, tick]);
  return <canvas ref={ref} className="px-thumb-c" aria-hidden="true" />;
}

export default function PixelStudio() {
  const project = useS((s) => s.project);
  const [size, setSize] = useState(16);
  const [frames, setFrames] = useState<Sprite[]>(() => [blank(16, 16)]);
  const [cur, setCur] = useState(0);
  const [tool, setTool] = useState<Tool>('pen');
  const [pal, setPal] = useState('pico8');
  const [color, setColor] = useState(hexToRgba('#ff004d'));
  const [mirror, setMirror] = useState(false);
  const [onion, setOnion] = useState(true);
  const [fps, setFps] = useState(6);
  const [name, setName] = useState('sprite');
  const [tick, setTick] = useState(0);
  const [saved, setSaved] = useState('');
  const hist = useRef(new History<Sprite[]>(60));
  const board = useRef<HTMLCanvasElement>(null), preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const frame = frames[Math.min(cur, frames.length - 1)];
  const bump = () => { setTick((t) => t + 1); setSaved(''); };
  const snapshot = () => hist.current.push(frames.map(clone));

  // Board: checkerboard, onion skin, pixels, grid.
  useEffect(() => {
    const c = board.current, g = c?.getContext('2d'); if (!c || !g) return;
    const px = Math.min(c.clientWidth || 320, 480), dpr = Math.min(2, window.devicePixelRatio || 1);
    const cell = Math.floor((px * dpr) / frame.w), W = cell * frame.w;
    c.width = W; c.height = cell * frame.h;
    checker(g, W, c.height, cell);
    if (onion && cur > 0) paint(g, frames[cur - 1], cell, 0.28);
    paint(g, frame, cell);
    g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
    for (let i = 1; i < frame.w; i++) { g.beginPath(); g.moveTo(i * cell + 0.5, 0); g.lineTo(i * cell + 0.5, c.height); g.stroke(); g.beginPath(); g.moveTo(0, i * cell + 0.5); g.lineTo(W, i * cell + 0.5); g.stroke(); }
    if (mirror) { g.strokeStyle = 'rgba(94,234,212,.55)'; g.setLineDash([6, 6]); g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, c.height); g.stroke(); g.setLineDash([]); }
  }, [frame, frames, cur, onion, mirror, tick]);

  // Animated preview.
  useEffect(() => {
    let k = 0;
    const id = setInterval(() => {
      const c = preview.current, g = c?.getContext('2d'); if (!c || !g) return;
      const f = frames[k++ % frames.length], cell = 4;
      c.width = f.w * cell; c.height = f.h * cell; checker(g, c.width, c.height, cell * 2); paint(g, f, cell);
    }, 1000 / fps);
    return () => clearInterval(id);
  }, [frames, fps, tick]);

  const cellAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.floor(((e.clientX - r.left) / r.width) * frame.w), y: Math.floor(((e.clientY - r.top) / r.height) * frame.h) };
  };
  const apply = useCallback((x: number, y: number, from?: { x: number; y: number }) => {
    if (tool === 'pick') { const c = getPx(frame, x, y); if (c) setColor(c); setTool('pen'); return; }
    if (tool === 'fill') { floodFill(frame, x, y, color); if (mirror) floodFill(frame, frame.w - 1 - x, y, color); bump(); return; }
    const c = tool === 'erase' ? 0 : color;
    for (const [px, py] of from ? linePoints(from.x, from.y, x, y) : [[x, y] as [number, number]]) plot(frame, px, py, c, mirror);
    bump();
  }, [tool, frame, color, mirror]);

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!e.isPrimary || e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = cellAt(e); snapshot(); apply(p.x, p.y); drag.current = tool === 'pen' || tool === 'erase' ? p : null;
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current || !e.isPrimary) return;
    const p = cellAt(e); if (p.x === drag.current.x && p.y === drag.current.y) return;
    apply(p.x, p.y, drag.current); drag.current = p;
  };
  const up = () => { drag.current = null; };

  const undo = () => { const s = hist.current.undo(frames.map(clone)); if (s) { setFrames(s); setCur((c) => Math.min(c, s.length - 1)); bump(); } };
  const redo = () => { const s = hist.current.redo(frames.map(clone)); if (s) { setFrames(s); setCur((c) => Math.min(c, s.length - 1)); bump(); } };
  const resize = (n: number) => { if (n === size) return; snapshot(); setSize(n); setFrames(frames.map((f) => { const b = blank(n, n); for (let y = 0; y < Math.min(n, f.h); y++) for (let x = 0; x < Math.min(n, f.w); x++) b.px[y * n + x] = f.px[y * f.w + x]; return b; })); bump(); };
  const addFrame = (copy: boolean) => { snapshot(); const f = copy ? clone(frame) : blank(size, size); const next = [...frames.slice(0, cur + 1), f, ...frames.slice(cur + 1)]; setFrames(next); setCur(cur + 1); bump(); };
  const delFrame = () => { if (frames.length < 2) return; snapshot(); const next = frames.filter((_, i) => i !== cur); setFrames(next); setCur(Math.max(0, cur - 1)); bump(); };
  const clear = () => { snapshot(); frame.px.fill(0); bump(); };

  const base = safeName(name, 'sprite');
  async function save() {
    const files = [{ path: 'sprites/' + base + '.png', bytes: encodePng(frame) }];
    if (frames.length > 1) files.push({ path: 'sprites/' + base + '-sheet.png', bytes: encodePng(sheet(frames)) });
    const n = await importInto(files, '', 'Pixel Studio');
    if (n > 0) setSaved(files.map((f) => f.path).join(' and '));
  }
  const snippet = frames.length > 1
    ? `const img = new Image(); img.src = 'sprites/${base}-sheet.png';\n// draw frame f of ${frames.length} (${size}×${size}) at x, y, 4× size:\nconst f = Math.floor(performance.now() / ${Math.round(1000 / fps)}) % ${frames.length};\nctx.imageSmoothingEnabled = false;\nctx.drawImage(img, f * ${size}, 0, ${size}, ${size}, x, y, ${size * 4}, ${size * 4});`
    : `const img = new Image(); img.src = 'sprites/${base}.png';\nctx.imageSmoothingEnabled = false;\nctx.drawImage(img, x, y, ${size * 4}, ${size * 4});`;

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !document.querySelector('.px')) return;
      if (e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });

  return (
    <Sheet id="pixel" title="Pixel Studio" wide>
      <div className="px">
        <div className="px-top">
          <div className="px-tools" role="radiogroup" aria-label="Tool">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={tool === t.id} className={'px-tool' + (tool === t.id ? ' on' : '')} onClick={() => setTool(t.id)} aria-label={t.label} title={t.label}><Icon name={t.icon} size={20} /></button>
            ))}
            <button type="button" className={'px-tool' + (mirror ? ' on' : '')} aria-pressed={mirror} onClick={() => setMirror(!mirror)} aria-label="Mirror drawing" title="Mirror"><span className="px-txt">⇋</span></button>
          </div>
          <div className="px-tools">
            <button type="button" className="px-tool" onClick={undo} aria-label="Undo" title="Undo"><Icon name="undo" size={20} /></button>
            <button type="button" className="px-tool" onClick={redo} aria-label="Redo" title="Redo"><Icon name="redo" size={20} /></button>
            <button type="button" className="px-tool" onClick={clear} aria-label="Clear frame" title="Clear"><Icon name="trash" size={20} /></button>
          </div>
        </div>

        <canvas ref={board} className={'px-board tool-' + tool} data-tick={tick} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="img" aria-label={'Drawing board, ' + frame.w + ' by ' + frame.h + ' pixels'} />

        <div className="px-palette" role="radiogroup" aria-label="Colour">
          {PALETTES[pal].colors.map((hex) => { const c = hexToRgba(hex); return (
            <button key={hex} type="button" role="radio" aria-checked={color === c} aria-label={hex} className={'px-swatch' + (color === c ? ' on' : '')} style={{ background: hex }} onClick={() => { setColor(c); if (tool === 'erase' || tool === 'pick') setTool('pen'); }} />
          ); })}
          <label className="px-swatch px-custom" title="Custom colour" style={{ background: rgbaToHex(color) }}>
            <span className="sr-only">Custom colour</span>
            <input type="color" value={rgbaToHex(color)} onChange={(e) => { setColor(hexToRgba(e.target.value)); setTool('pen'); }} />
          </label>
        </div>
        <div className="px-row">
          <label className="px-select"><span>Palette</span>
            <select value={pal} onChange={(e) => setPal(e.target.value)}>{Object.entries(PALETTES).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select>
          </label>
          <label className="px-select"><span>Size</span>
            <select value={size} onChange={(e) => resize(Number(e.target.value))}>{SIZES.map((n) => <option key={n} value={n}>{n}×{n}</option>)}</select>
          </label>
        </div>

        <div className="px-frames">
          <div className="px-strip" role="listbox" aria-label="Frames">
            {frames.map((f, i) => (
              <button key={i} type="button" role="option" aria-selected={i === cur} className={'px-thumb' + (i === cur ? ' on' : '')} onClick={() => setCur(i)} aria-label={'Frame ' + (i + 1)}><Thumb s={f} tick={tick} /><span>{i + 1}</span></button>
            ))}
          </div>
          <div className="px-frame-btns">
            <button type="button" className="btn" onClick={() => addFrame(true)}><Icon name="copy" size={16} />Copy frame</button>
            <button type="button" className="btn" onClick={() => addFrame(false)}><Icon name="plus" size={16} />New</button>
            <button type="button" className="btn" onClick={delFrame} disabled={frames.length < 2} aria-label="Delete frame"><Icon name="trash" size={16} /></button>
          </div>
        </div>

        <div className="px-anim">
          <canvas ref={preview} className="px-preview" role="img" aria-label="Animated preview" />
          <div className="px-anim-ctl">
            <label className="px-check"><input type="checkbox" checked={onion} onChange={(e) => setOnion(e.target.checked)} />Onion skin</label>
            <label className="px-fps"><span>Speed {fps} fps</span><input type="range" min={2} max={12} step={1} value={fps} onChange={(e) => setFps(Number(e.target.value))} /></label>
          </div>
        </div>

        <div className="px-save">
          <label className="field px-name"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} spellCheck={false} autoCapitalize="off" /></label>
          <div className="px-save-btns">
            <button type="button" className="btn primary" disabled={!project} onClick={save}><Icon name="plus" size={18} />Add to project</button>
            <button type="button" className="btn" onClick={() => download(new Blob([encodePng(frames.length > 1 ? sheet(frames) : frame, 8) as BlobPart], { type: 'image/png' }), base + '.png')}><Icon name="download" size={18} />PNG</button>
          </div>
        </div>
        {!project ? <p className="muted px-hint">Open a project to save sprites into it, or download a PNG (8× size).</p> : null}
        {saved ? <p className="px-hint ok-text">Saved {saved}. Draw it with:</p> : null}
        <div className="px-snippet">
          <pre><code>{snippet}</code></pre>
          <button type="button" className="ibtn" aria-label="Copy code" onClick={() => { navigator.clipboard?.writeText(snippet).then(() => toast('Copied', 'ok'), () => toast('Could not copy', 'bad')); }}><Icon name="copy" size={18} /></button>
        </div>
      </div>
    </Sheet>
  );
}
