'use client';
/* Parts of the studio that are fetched when they are first needed, so the first screen starts with little code.
   While a part is on its way a quiet placeholder of its shape is shown; when it cannot be fetched, "Try again". */
import './later.css';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Sheet } from './ui';
import { useS, type View } from '@/lib/studio/state';
import { flushSave } from '@/lib/studio/actions';
import { thrifty } from '@/lib/core/browser';

export type Later<P = {}> = ComponentType<P> & { load(): Promise<unknown> };

/** Not React.lazy: that keeps a failed download for good, and shows its placeholder for a moment even when the part is already here. */
export function later<P extends object>(name: string, get: () => Promise<ComponentType<P>>, frame: (inner: ReactNode) => ReactNode = (x) => x): Later<P> {
  let ready: ComponentType<P> | null = null, going: Promise<unknown> | null = null;
  const load = () => (going ||= get().then((C) => { ready = C; }, (e) => { going = null; throw e; }));
  function Part(props: P) {
    const C = ready, [at, setAt] = useState({ tries: 0, failed: false });
    useEffect(() => {
      if (C) return;
      let here = true;
      load().then(() => { if (here) setAt((a) => ({ ...a, failed: false })); }, () => { if (here) setAt((a) => ({ ...a, failed: true })); });
      return () => { here = false; };
    }, [C, at.tries]);
    if (C) return <C {...props} />;
    return frame(at.failed ? (
      <div className="later" role="alert">
        <p>{name} could not be loaded. It needs a connection the first time you open it.</p>
        <div className="row">
          <button type="button" className="btn" onClick={() => setAt({ tries: at.tries + 1, failed: false })}>Try again</button>
          {/* Some browsers remember a failed file, and a newer version of the site may have replaced it. */}
          {at.tries ? <button type="button" className="btn" onClick={() => { void flushSave().then((ok) => { if (ok) location.reload(); }); }}>Reload the studio</button> : null}
        </div>
      </div>
    ) : (
      <div className="later wait" role="status"><span className="spin" aria-hidden="true" /><span>Getting {name}…{thrifty() ? ' The first time needs a connection.' : ''}</span></div>
    ));
  }
  return Object.assign(Part, { load });
}

/** The frame of a sheet or pane while its part is on its way. */
function SheetFrame({ ids, name, wide, children }: { ids: string[]; name: string; wide: boolean; children: ReactNode }) {
  const id = useS((s) => (s.sheet && ids.includes(s.sheet) ? s.sheet : ids[0]));
  return <Sheet id={id} title={name} wide={wide}>{children}</Sheet>;
}
/** Draws a part from the first time it is wanted, and from then on, so it keeps what was typed in it. */
function keep<P extends object>(Part: Later<P>, useWanted: () => boolean): Later<P> {
  function Wanted(props: P) {
    const want = useWanted(), [used, setUsed] = useState(false);
    if (want && !used) setUsed(true);
    return want || used ? <Part {...props} /> : null;
  }
  return Object.assign(Wanted, { load: Part.load });
}
export function laterSheet(ids: string[], name: string, get: () => Promise<ComponentType>, wide = false): Later {
  return keep(later(name, get, (inner) => <SheetFrame ids={ids} name={name} wide={wide}>{inner}</SheetFrame>), () => useS((s) => !!s.sheet && ids.includes(s.sheet)));
}
/** `useAlso`: another reason to draw the pane than its own view. */
export function laterPane(view: View, name: string, get: () => Promise<ComponentType>, useAlso: () => boolean = () => false): Later {
  return keep(later(name, get, (inner) => <section className={'pane pane-' + view} aria-label={name}>{inner}</section>), () => { const open = useS((s) => s.view === view), also = useAlso(); return open || also; });
}
