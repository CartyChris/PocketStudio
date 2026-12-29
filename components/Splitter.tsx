'use client';
/* The divider between two panes: drag it, use the arrow keys, or double-click to put it back. */
import { useEffect, useRef, useState } from 'react';
import { clampTo, splitKey, splitLimits } from '@/lib/core/workspace';

/** `value` is the width of the pane on the `side` it sizes, in percent of the row. */
export function Splitter({ value, reset, min, other, share = 0, side = 'left', label, className, onChange }: { value: number; reset: number; min: number; /** What the rest of the row needs. */ other: number; /** ...and in percent of the row. */ share?: number; side?: 'left' | 'right'; label: string; className: string; onChange(v: number): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [total, setTotal] = useState(0);
  const [drag, setDrag] = useState(false);
  const off = useRef(0);                                  // from the pointer to the line, so it does not jump
  useEffect(() => {
    const row = ref.current?.parentElement; if (!row) return;
    const ro = new ResizeObserver(() => setTotal(row.clientWidth));
    ro.observe(row); return () => ro.disconnect();
  }, []);
  // While it is dragged, the preview must not take the pointer.
  useEffect(() => {
    if (!drag) return;
    const el = document.documentElement; el.dataset.drag = '';
    return () => { delete el.dataset.drag; };
  }, [drag]);
  const limits = splitLimits(total, min, other + total * share / 100), at = clampTo(value, limits);
  const pointer = (x: number) => { const r = ref.current!.parentElement!.getBoundingClientRect(), p = 100 * (x - r.left) / r.width; return side === 'left' ? p : 100 - p; };
  const end = () => setDrag(false);
  return (
    <div ref={ref} className={'splitter ' + className + (drag ? ' on' : '')} role="separator" aria-orientation="vertical" tabIndex={0} aria-label={label} title="Drag to resize. Double-click to reset."
      aria-valuenow={Math.round(at)} aria-valuemin={Math.round(limits[0])} aria-valuemax={Math.round(limits[1])} aria-valuetext={Math.round(at) + ' percent'}
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); off.current = at - pointer(e.clientX); setDrag(true); }}
      onPointerMove={(e) => { if (drag) onChange(clampTo(pointer(e.clientX) + off.current, limits)); }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onDoubleClick={() => onChange(reset)}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const flip: Record<string, string> = { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft', Home: 'End', End: 'Home' };
        const to = e.key === 'Enter' ? reset : splitKey(side === 'left' ? e.key : flip[e.key] || e.key, e.shiftKey, at, limits);
        if (to !== null) { e.preventDefault(); onChange(to); }
      }} />
  );
}
