'use client';
/* Sound Lab: retro sound effects made in code (lib/audio/sfx.ts). Pick a preset, mutate, tweak, play,
   then add it to the open project as sounds/<name>.wav (or download it). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from './ui';
import { Icon } from './icons';
import { useS } from '@/lib/studio/state';
import { importInto, toast } from '@/lib/studio/actions';
import { download } from '@/lib/import/archive';
import { BOUNDS, PRESETS, PRESET_LABEL, duration, encodeWav, mutate, preset, safeName, synth, type Preset, type SfxParams, type Wave } from '@/lib/audio/sfx';

const SR = 44100;
const WAVES: { id: Wave; label: string }[] = [{ id: 'square', label: 'Square' }, { id: 'saw', label: 'Saw' }, { id: 'sine', label: 'Sine' }, { id: 'noise', label: 'Noise' }];
const SLIDERS: { k: keyof typeof BOUNDS; label: string; fmt: (v: number) => string; step?: number }[] = [
  { k: 'freq', label: 'Pitch', fmt: (v) => Math.round(v) + ' Hz', step: 1 },
  { k: 'slide', label: 'Slide', fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(1) + ' oct/s' },
  { k: 'sustain', label: 'Hold', fmt: (v) => Math.round(v * 1000) + ' ms' },
  { k: 'decay', label: 'Fade', fmt: (v) => Math.round(v * 1000) + ' ms' },
  { k: 'punch', label: 'Punch', fmt: (v) => Math.round(v * 100) + '%' },
  { k: 'vibDepth', label: 'Wobble', fmt: (v) => Math.round(v * 100) + '%' },
  { k: 'arpMul', label: 'Pitch jump', fmt: (v) => '×' + v.toFixed(2) },
  { k: 'duty', label: 'Tone (duty)', fmt: (v) => Math.round(v * 100) + '%' },
  { k: 'lowpass', label: 'Brightness', fmt: (v) => Math.round(v * 100) + '%' },
  { k: 'volume', label: 'Volume', fmt: (v) => Math.round(v * 100) + '%' }
];

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}

export default function SoundLab() {
  const project = useS((s) => s.project);
  const [p, setP] = useState<SfxParams>(() => preset('coin', 1));
  const [kind, setKind] = useState<Preset>('coin');
  const [name, setName] = useState('coin-1');
  const [added, setAdded] = useState('');
  const [playing, setPlaying] = useState(0);
  const counter = useRef(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const samples = useMemo(() => synth(p, SR), [p]);
  const len = duration(p);

  const roll = (k: Preset) => {
    counter.current += 1;
    const next = preset(k, counter.current);
    setKind(k); setP(next); setName(safeName(k + '-' + counter.current)); setAdded('');
    play(next);
  };
  const tweak = (patch: Partial<SfxParams>) => { setP((q) => ({ ...q, ...patch })); setAdded(''); };

  function play(q: SfxParams = p) {
    const a = audio(); if (!a) { toast('Sound is not available in this browser.', 'bad'); return; }
    const data = q === p ? samples : synth(q, SR);
    const buf = a.createBuffer(1, data.length, SR); buf.copyToChannel(data, 0);
    const src = a.createBufferSource(); src.buffer = buf; src.connect(a.destination); src.start();
    setPlaying(performance.now());
  }

  // Waveform (min/max per column) with a playhead while it plays.
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    let raf = 0;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      const g = c.getContext('2d'); if (!g) return;
      const css = getComputedStyle(c);
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      g.strokeStyle = css.getPropertyValue('--border').trim() || '#333'; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
      g.fillStyle = css.getPropertyValue('--accent').trim() || '#5eead4';
      const per = Math.max(1, Math.floor(samples.length / w));
      for (let x = 0; x < w; x++) {
        let lo = 0, hi = 0;
        for (let i = x * per, e = Math.min(samples.length, i + per); i < e; i++) { const v = samples[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
        const y1 = h / 2 - hi * (h / 2 - 2), y2 = h / 2 - lo * (h / 2 - 2);
        g.fillRect(x, y1, 1, Math.max(1, y2 - y1));
      }
      const t = playing ? (performance.now() - playing) / 1000 : -1;
      if (t >= 0 && t <= len) {
        g.fillStyle = css.getPropertyValue('--text').trim() || '#fff';
        g.fillRect((t / len) * w, 0, 2, h);
        raf = requestAnimationFrame(draw);
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [samples, playing, len]);

  async function addToProject() {
    const file = 'sounds/' + safeName(name) + '.wav';
    const n = await importInto([{ path: file, bytes: encodeWav(samples, SR) }], '', 'Sound Lab');
    if (n > 0) setAdded(file);
  }
  const snippet = "new Audio('" + (added || 'sounds/' + safeName(name) + '.wav') + "').play();";

  return (
    <Sheet id="soundlab" title="Sound Lab" wide>
      <div className="sl">
        <div className="sl-presets" role="group" aria-label="Presets">
          {PRESETS.map((k) => (
            <button key={k} type="button" className={'sl-chip' + (kind === k ? ' on' : '')} aria-pressed={kind === k} onClick={() => roll(k)}>{PRESET_LABEL[k]}</button>
          ))}
        </div>
        <div className="sl-wave-wrap">
          <canvas ref={canvas} className="sl-canvas" role="img" aria-label={'Waveform, ' + Math.round(len * 1000) + ' milliseconds'} />
          <div className="sl-actions">
            <button type="button" className="btn primary sl-play" onClick={() => play()}><Icon name="play" size={18} />Play</button>
            <button type="button" className="btn" onClick={() => { counter.current += 1; const m = mutate(p, counter.current); setP(m); setAdded(''); play(m); }}><Icon name="wand" size={18} />Mutate</button>
          </div>
        </div>
        <div className="sl-seg" role="radiogroup" aria-label="Wave shape">
          {WAVES.map((w) => (
            <button key={w.id} type="button" role="radio" aria-checked={p.wave === w.id} className={'sl-seg-btn' + (p.wave === w.id ? ' on' : '')} onClick={() => tweak({ wave: w.id })}>{w.label}</button>
          ))}
        </div>
        <div className="sl-sliders">
          {SLIDERS.map(({ k, label, fmt, step }) => {
            const [lo, hi] = BOUNDS[k];
            return (
              <label key={k} className="sl-slider">
                <span className="sl-slider-top"><span>{label}</span><span className="sl-val">{fmt(p[k])}</span></span>
                <input type="range" min={lo} max={hi} step={step ?? (hi - lo) / 200} value={p[k]} onChange={(e) => tweak({ [k]: Number(e.target.value) } as Partial<SfxParams>)} onPointerUp={() => play()} onKeyUp={(e) => { if (e.key.startsWith('Arrow')) play(); }} />
              </label>
            );
          })}
        </div>
        <div className="sl-save">
          <label className="field sl-name"><span>Name</span><input value={name} onChange={(e) => { setName(e.target.value); setAdded(''); }} maxLength={40} spellCheck={false} autoCapitalize="off" /></label>
          <div className="sl-save-btns">
            <button type="button" className="btn primary" disabled={!project} onClick={addToProject}><Icon name="plus" size={18} />Add to project</button>
            <button type="button" className="btn" onClick={() => download(new Blob([encodeWav(samples, SR) as BlobPart], { type: 'audio/wav' }), safeName(name) + '.wav')}><Icon name="download" size={18} />.wav</button>
          </div>
        </div>
        {!project ? <p className="muted sl-hint">Open a project to add sounds to it, or download the .wav.</p> : null}
        <div className="sl-snippet">
          <code>{snippet}</code>
          <button type="button" className="ibtn" aria-label="Copy code" onClick={() => { navigator.clipboard?.writeText(snippet).then(() => toast('Copied', 'ok'), () => toast('Could not copy', 'bad')); }}><Icon name="copy" size={18} /></button>
        </div>
        {added ? <p className="sl-hint ok-text">Added {added}. Play it from your code with the line above.</p> : null}
      </div>
    </Sheet>
  );
}
