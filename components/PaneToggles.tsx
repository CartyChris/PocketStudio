'use client';
/* Computers: show the code (or the chat), the preview, or both; from 1700 px all three. */
import './Workspace.css';
import { useEffect } from 'react';
import { IconBtn } from './ui';
import { Splitter } from './Splitter';
import { bus, useS } from '@/lib/studio/state';
import { EMPTY, FILES_FROM, MIN, THREE_FROM, WIDE } from '@/lib/core/workspace';
import { setSpace, showOnly, space, useSpace, useWide } from '@/lib/studio/workspace';

/** Three panes: possible at this width and switched on. */
export function useThree(): boolean { const on = useSpace((w) => w.three); return useWide(THREE_FROM) && on; }

export function PaneToggles() {
  const view = useS((s) => s.view), only = useSpace((w) => w.only), wide = useWide(WIDE), room = useWide(THREE_FROM), three = useThree();
  if (!wide || (view !== 'code' && view !== 'ai')) return null;
  const main = view === 'code' ? 'Code' : 'AI', now = only[view];
  return (
    <div className="pane-toggles" role="group" aria-label="Panes">
      {three ? null : (
        <>
          <IconBtn icon="paneMain" label={main + ' only'} active={now === 'main'} onClick={() => showOnly('main')} />
          <IconBtn icon="paneBoth" label={main + ' and preview'} active={now === 'both'} onClick={() => showOnly('both')} />
          <IconBtn icon="panePreview" label="Preview only" active={now === 'preview'} onClick={() => showOnly('preview')} />
        </>
      )}
      {room ? <IconBtn icon="paneThree" label="Code, preview and AI" active={three} onClick={() => setSpace({ three: !three })} /> : null}
    </div>
  );
}

/** The dividers, as children of the row they divide. */
export function PaneDividers() {
  const view = useS((s) => s.view), w = useSpace((x) => x), wide = useWide(WIDE), three = useThree(), files = useWide(FILES_FROM) && w.files;
  // Something to look at in the pane that is hidden: bring it back.
  useEffect(() => { if ((view === 'code' || view === 'ai') && space().only[view] === 'preview') showOnly('both'); }, [view]);
  useEffect(() => {
    const offs = [
      bus.on('run', (e) => { if (e.reason === 'user') { const v = space().only; if (v.code === 'main' || v.ai === 'main') setSpace({ only: { code: v.code === 'main' ? 'both' : v.code, ai: v.ai === 'main' ? 'both' : v.ai } }); } }),
      bus.on('reveal', () => { if (space().only.code === 'preview') setSpace({ only: { ...space().only, code: 'both' } }); })
    ];
    return () => offs.forEach((f) => f());
  }, []);
  if (!wide || (view !== 'code' && view !== 'ai') || (!three && w.only[view] !== 'both')) return null;
  const v = three ? 'code' : view, min = v === 'ai' ? MIN.ai : files ? MIN.files + MIN.code : MIN.code;
  return (
    <>
      <Splitter key={three ? 'three' : v} className="split-main" label={(v === 'ai' ? 'AI' : 'Code') + ' width'} value={w.split[v]} reset={EMPTY.split[v]} min={min} other={MIN.preview + (three ? 2 : 1)} share={three ? 32 : 0} onChange={(n) => setSpace({ split: { ...space().split, [v]: n } })} />
      {three ? <Splitter className="split-third" label="AI width" side="right" value={w.third} reset={EMPTY.third} min={MIN.third} other={0} share={68} onChange={(n) => setSpace({ third: n })} /> : null}
    </>
  );
}
