'use client';
/* The sections of Settings, listed beside them on wide screens. Read from the page, so new sections appear by themselves. */
import { useEffect, useState } from 'react';
import { useS } from '@/lib/studio/state';

const heads = () => Array.from(document.querySelectorAll<HTMLElement>('.settings > .h2'));
export function SettingsJump() {
  const open = useS((s) => s.view === 'settings');
  const [list, setList] = useState<string[]>([]);
  useEffect(() => { if (open) setList(heads().map((h) => h.textContent || '')); }, [open]);
  return (
    <nav className="settings-jump" aria-label="Settings sections">
      {list.map((t, i) => <button key={t + i} type="button" onClick={() => { const h = heads()[i]; if (!h) return; h.tabIndex = -1; h.focus({ preventScroll: true }); h.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }}>{t}</button>)}
    </nav>
  );
}
