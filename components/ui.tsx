'use client';
/* Small UI primitives: sheets, dialogs, toasts, switches, menus. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { get, set, useS } from '@/lib/studio/state';
import { dismissToast } from '@/lib/studio/actions';

export function IconBtn({ icon, label, onClick, active, disabled, tone, badge, size = 20, className = '' }: { icon: IconName; label: string; onClick?: () => void; active?: boolean; disabled?: boolean; tone?: 'accent' | 'danger'; badge?: number | string; size?: number; className?: string }) {
  return (
    <button type="button" className={'ibtn ' + (tone || '') + ' ' + className} aria-label={label} title={label} onClick={onClick} disabled={disabled} aria-pressed={active === undefined ? undefined : active}>
      <Icon name={icon} size={size} />
      {badge ? <span className="badge">{badge}</span> : null}
    </button>
  );
}

/** Bottom sheet on phones, centred panel on wide screens. Closes on Escape and backdrop tap. */
export function Sheet({ id, title, children, wide, onClose }: { id: string; title: string; children: ReactNode; wide?: boolean; onClose?: () => void }) {
  const open = useS((s) => s.sheet === id);
  const ref = useRef<HTMLDivElement>(null);
  const close = () => { set({ sheet: null }); onClose?.(); };
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', k);
    // Not when a field in it was already tapped: the focus stays there.
    setTimeout(() => { if (!ref.current?.contains(document.activeElement)) ref.current?.querySelector<HTMLElement>('input,textarea,button:not(.sheet-x)')?.focus(); }, 30);
    return () => { removeEventListener('keydown', k); prev?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="sheet-head"><h2>{title}</h2><IconBtn icon="x" label="Close" onClick={close} className="sheet-x" /></div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function DialogHost() {
  const d = useS((s) => s.dialog);
  const [val, setVal] = useState('');
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!d) return;
    setVal(d.input?.value ?? '');
    setTimeout(() => { const el = input.current; if (el) { el.focus(); el.select?.(); } else document.querySelector<HTMLButtonElement>(d.careful ? '.dialog .ghost' : '.dialog .primary, .dialog .danger')?.focus(); }, 20);
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') get().dialog?.resolve(null); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [d]);
  if (!d) return null;
  const ok = () => d.resolve(d.input ? val : true);
  return (
    <div className="scrim center" onMouseDown={(e) => { if (e.target === e.currentTarget) d.resolve(null); }}>
      <form className="dialog" role="alertdialog" aria-modal="true" aria-label={d.title} onSubmit={(e) => { e.preventDefault(); ok(); }}>
        <h2>{d.title}</h2>
        {d.message ? <p className="muted">{d.message}</p> : null}
        {d.input ? (
          <label className="field">
            <span>{d.input.label}</span>
            {d.input.multiline
              ? <textarea ref={input} rows={4} value={val} placeholder={d.input.placeholder} onChange={(e) => setVal(e.target.value)} />
              : <input ref={input} type={d.input.type || 'text'} value={val} placeholder={d.input.placeholder} onChange={(e) => setVal(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />}
          </label>
        ) : null}
        <div className="row end">
          <button type="button" className="btn ghost" onClick={() => d.resolve(null)}>{d.cancel || 'Cancel'}</button>
          <button type="submit" className={'btn ' + (d.danger ? 'danger' : 'primary')}>{d.ok || 'OK'}</button>
        </div>
      </form>
    </div>
  );
}

export function Toasts() {
  const toasts = useS((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={'toast ' + t.kind}>
          <span>{t.text}</span>
          {t.action ? <button type="button" className="btn small" onClick={() => { t.action!.run(); dismissToast(t.id); }}>{t.action.label}</button> : null}
          <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><Icon name="x" size={16} /></button>
        </div>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange(v: boolean): void; label: string; hint?: string }) {
  return (
    <label className="switch-row">
      <span className="switch-text"><span>{label}</span>{hint ? <small className="muted">{hint}</small> : null}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  );
}

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange(v: T): void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/** A simple popover menu anchored to its button. */
export function Menu({ icon = 'more', label, items, align = 'right' }: { icon?: IconName; label: string; items: ({ label: string; icon?: IconName; run(): void; danger?: boolean; disabled?: boolean } | null)[]; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', off); addEventListener('keydown', k);
    setTimeout(() => { ref.current?.querySelector('.menu')?.scrollIntoView({ block: 'nearest' }); ref.current?.querySelector<HTMLButtonElement>('.menu button')?.focus(); }, 10);
    return () => { document.removeEventListener('pointerdown', off); removeEventListener('keydown', k); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref}>
      <IconBtn icon={icon} label={label} onClick={() => setOpen((o) => !o)} active={open} />
      {open ? (
        <div className={'menu ' + align} role="menu">
          {items.filter(Boolean).map((it) => (
            <button key={it!.label} type="button" role="menuitem" disabled={it!.disabled} className={it!.danger ? 'danger' : ''} onClick={() => { setOpen(false); it!.run(); }}>
              {it!.icon ? <Icon name={it!.icon} size={18} /> : <span style={{ width: 18 }} />}{it!.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-mark"><Icon name={icon} size={28} /></div>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  if (s < 86400 * 7) return Math.round(s / 86400) + ' d ago';
  return new Date(t).toLocaleDateString();
};
