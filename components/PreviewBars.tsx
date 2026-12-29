'use client';
/* Bars around the preview: screen size, performance numbers, and the recording control. */
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import { IconBtn } from './ui';
import { useS } from '@/lib/studio/state';
import { setPrefs, toast } from '@/lib/studio/actions';
import { DEVICE_LIST, typedSide } from '@/lib/preview/devices';
import { useFeed } from '@/lib/preview/feed';
import type { Device } from '@/lib/core/prefs';

export async function saveBlob(blob: Blob, name: string) {
  const { download } = await import('@/lib/import/archive');
  if (await download(blob, name)) toast(name + ' saved.', 'ok');
}

/** A width or height that takes effect when it is a usable number, on Enter or when the field is left. */
function Side({ label, value, onChange }: { label: string; value: number; onChange(n: number): void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const done = () => { const n = typedSide(text); if (n === null) { setText(String(value)); toast('A screen side is a number from 120 to 4096.'); } else if (n !== value) onChange(n); };
  return <input type="text" inputMode="numeric" className="sz-side" aria-label={label} value={text} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done(); }} />;
}

export function ScreenBar({ asked, scale, actual, onActual, onClose, children }: { /** Opened from the menu; otherwise phones show it only while a size is chosen. */ asked: boolean; onClose(): void; scale: number; actual: boolean; onActual(v: boolean): void; children?: ReactNode }) {
  const p = useS((s) => s.prefs), full = p.device === 'full';
  return (
    <div className={'devbar' + (asked ? ' asked' : full ? '' : ' open')} role="group" aria-label="Screen size">
      <select className="sz-pick" aria-label="Screen" value={p.device} onChange={(e) => setPrefs({ device: e.target.value as Device })}>
        <option value="full">Fill the space</option>
        {DEVICE_LIST.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.w} × {d.h})</option>)}
        <option value="custom">Your own size</option>
      </select>
      {p.device === 'custom' ? <span className="sz-own"><Side label="Width" value={p.deviceW} onChange={(n) => setPrefs({ deviceW: n })} />×<Side label="Height" value={p.deviceH} onChange={(n) => setPrefs({ deviceH: n })} /></span> : null}
      {!full ? <IconBtn icon="refresh" label="Turn the screen" active={p.deviceTurn} onClick={() => setPrefs({ deviceTurn: !p.deviceTurn })} /> : null}
      {!full && (scale < 1 || actual) ? <button type="button" className="btn small" aria-pressed={actual} onClick={() => onActual(!actual)}>{actual ? 'Shrink to fit' : Math.round(scale * 100) + '%, show full size'}</button> : null}
      {children}
      {asked ? <IconBtn icon="x" label="Close the screen size bar" onClick={onClose} /> : null}
    </div>
  );
}

export function PerfStrip() {
  const perf = useFeed((f) => f.perf), trail = useFeed((f) => f.trail);
  const top = Math.max(60, ...trail), line = trail.map((v, i) => (i * 3 + ',' + (22 - (v / top) * 20).toFixed(1))).join(' ');
  if (!perf) return <div className="perf" role="status">Measuring…</div>;
  const items: [string, string, boolean][] = [[Math.round(perf.fps) + '', 'frames a second', perf.fps < 30]];
  if (perf.game >= 0) items.push([Math.round(perf.game) + '', 'game frames a second', false]);
  items.push([Math.round(perf.worst) + ' ms', 'slowest frame', perf.worst > 50]);
  if (perf.long >= 0) items.push([String(perf.long), 'long tasks', perf.long > 0]);
  if (perf.heap >= 0) items.push([Math.round(perf.heap / 1e6) + ' MB', 'memory', false]);
  return (
    <div className="perf" role="group" aria-label="Performance">
      <svg width="117" height="24" viewBox="0 0 117 24" aria-hidden="true"><polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      {items.map(([v, name, bad]) => <span key={name} className={bad ? 'slow' : ''}><b>{v}</b> {name}</span>)}
    </div>
  );
}

export function RecordingPill({ since, onStop }: { since: number; onStop(): void }) {
  const [now, setNow] = useState(since);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return <div className="rec-pill"><span className="rec-dot" aria-hidden="true" /><span>Recording {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')} of 1:00</span><button type="button" className="btn small" onClick={onStop}><Icon name="stop" size={16} />Stop</button></div>;
}
