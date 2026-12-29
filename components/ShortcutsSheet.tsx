'use client';
/* Every keyboard shortcut (lib/core/shortcuts.ts), with the symbols of this system. */
import { Sheet } from './ui';
import { SHORTCUTS, keysOf } from '@/lib/core/shortcuts';
import { useS } from '@/lib/studio/state';

export const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function ShortcutsSheet() {
  const open = useS((s) => s.sheet === 'shortcuts');
  if (!open) return null;
  return (
    <Sheet id="shortcuts" title="Keyboard shortcuts" wide>
      <div className="keys-groups">
        {[...new Set(SHORTCUTS.map((s) => s.group))].map((g) => (
          <section key={g}>
            <h3 className="h3">{g}</h3>
            <dl>{SHORTCUTS.filter((s) => s.group === g).map((s) => <div key={s.label}><dt>{s.label}</dt><dd>{keysOf(s.keys, MAC).map((k, i) => <kbd key={i}>{k}</kbd>)}</dd></div>)}</dl>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
