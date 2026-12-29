'use client';
import { ARTIFACT, asset } from '@/lib/core/env';
import { keyboardRoom } from '@/lib/core/browser';
import { useEffect, useState, type CSSProperties } from 'react';
import { Icon, type IconName } from './icons';
import { DialogHost, Toasts } from './ui';
import { ProjectsPane } from './ProjectsPane';
import { CodePane } from './CodePane';
import { PreviewPane } from './PreviewPane';
import { AIPane, Incoming, LaterSheets, SettingsPane, TerminalPane, fetchRest, focusComposer, once, warm } from './parts';
import { MOD, Palette, togglePalette } from './Palette';
import { PaneDividers, PaneToggles, useThree } from './PaneToggles';
import { isWide, setSpace, showOnly, space, useSpace, useWide } from '@/lib/studio/workspace';
import { find as findShortcut, writes } from '@/lib/core/shortcuts';
import { MAC, ShortcutsSheet } from './ShortcutsSheet';
import { stepTab } from './EditorTabs';
import { FILES_FROM, WIDE } from '@/lib/core/workspace';
import { SaveBar, Safekeeping } from './Safekeeping';
import { isShareHash } from '@/lib/share/hash';
import { bus, get, set, useS, type View } from '@/lib/studio/state';
import { flushSave, init, openFile, replaceFiles, run, setView, toast } from '@/lib/studio/actions';

const NAV: [View, string, IconName][] = [['projects', 'Projects', 'projects'], ['code', 'Code', 'code'], ['preview', 'Preview', 'play'], ['ai', 'AI', 'spark'], ['terminal', 'Terminal', 'terminal']];

let fetching: Promise<void> | null = null;                // the quiet download of the other parts, once per visit

/** Shows a view and puts the keyboard into it. */
function goPane(view: View) {
  setView(view); set({ sheet: null });
  if ((view === 'code' || view === 'ai') && space().only[view] === 'preview') showOnly('both');
  once(view === 'ai' ? AIPane : view === 'terminal' ? TerminalPane : view === 'settings' ? SettingsPane : { load: async () => {} }, () => {
    if (view === 'code') { bus.emit('editorCmd', { cmd: 'focus' }); return; }
    const pane = document.querySelector('.pane-' + view), el = pane?.querySelector<HTMLElement>(view === 'preview' ? '.run' : view === 'terminal' ? '.xterm textarea, button, input' : 'textarea') || pane?.querySelector<HTMLElement>('button');
    el?.focus({ preventScroll: true });
  });
}

export default function Studio() {
  const boot = useS((s) => s.boot);
  const view = useS((s) => s.view);
  const name = useS((s) => s.project?.name);
  const save = useS((s) => s.save);
  const unsafe = useS((s) => !!s.saveErr || !!s.conflict);
  const aiBusy = useS((s) => s.ai.busy);
  const errors = useS((s) => s.errorsSinceRun);
  const proposal = useS((s) => !!s.ai.proposal);
  const split = useSpace((w) => w.split), third = useSpace((w) => w.third), files = useSpace((w) => w.files), only = useSpace((w) => w.only);
  const wide = useWide(WIDE), room = useWide(FILES_FROM), paired = view === 'code' || view === 'ai', three = useThree() && paired;
  const alone = wide && paired && !three && only[view] !== 'both' ? only[view] : undefined;

  const [linked, setLinked] = useState(false);

  useEffect(() => {
    // The other parts of the studio are fetched once the first screen is up and nothing else goes on.
    const started = init().catch((e) => { console.error(e); set({ boot: 'ready' }); }).then(() => { fetching ||= fetchRest(); return fetching; });
    addEventListener('pointerdown', warm, true); addEventListener('focusin', warm);
    const look = () => { if (!ARTIFACT && isShareHash(location.hash)) Incoming.load().then(() => setLinked(true), () => toast('The shared project could not be opened. Check the connection and open the link again.', 'bad')); };
    look(); addEventListener('hashchange', look);
    // Ctrl/⌘+K opens the command palette from anywhere, including inside the editor (capture phase, before Monaco).
    const pal = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k' && !get().dialog) {
        e.preventDefault(); e.stopPropagation();
        togglePalette();
      }
    };
    addEventListener('keydown', pal, true);
    // The other shortcuts (lib/core/shortcuts.ts) also come before the editor. A lab that covers the screen has keys of its own, and so has a terminal.
    const keys = (e: KeyboardEvent) => {
      const s = get(), at = e.target instanceof Element ? e.target : null; if (s.dialog || e.defaultPrevented || !['', 'files', 'search', 'goto', 'symbols', 'shortcuts'].includes(s.sheet || '')) return;
      const id = findShortcut(e, MAC)?.id; if (!id || ['palette', 'run', 'save', 'ask'].includes(id)) return;                          // those are handled above and below
      if (id === 'shortcuts' ? !!at?.closest('input, textarea, select, [contenteditable], .monaco-editor, .cm-editor, .xterm') : !!at?.closest('.xterm') && !id.startsWith('view-')) return;
      if (writes(e) && at?.closest('input, textarea, [contenteditable], .monaco-editor, .cm-editor, .xterm')) return;
      const text = !!s.file && typeof s.project?.files[s.file] === 'string', code = s.view === 'code' || s.view === 'ai';
      if (id.startsWith('view-')) goPane(id.slice(5) as View);
      else if (id === 'shortcuts') set({ sheet: s.sheet === 'shortcuts' ? null : 'shortcuts' });
      else if (!s.project) return;
      else if (id === 'files') set({ view: s.view === 'preview' ? 'code' : s.view, sheet: 'files' });
      else if (id === 'search') set({ sheet: 'search' });
      else if (id === 'console') { if (!code) set({ view: 'preview' }); else if (space().only[s.view as 'code' | 'ai'] === 'main' || !isWide(WIDE)) { if (isWide(WIDE)) showOnly('both'); else set({ view: 'preview' }); } set({ consoleOpen: !s.consoleOpen }); }
      else if (id === 'columns') { if (!isWide(FILES_FROM)) set({ sheet: 'files' }); else setSpace({ files: !space().files }); }
      else if (id === 'tab-next' || id === 'tab-prev') stepTab(id === 'tab-next' ? 1 : -1);
      else if ((id === 'line' || id === 'symbol') && text && s.view === 'code') set({ sheet: id === 'line' ? 'goto' : 'symbols' });
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    addEventListener('keydown', keys, true);
    const k = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || get().dialog) return;
      const key = e.key.toLowerCase();
      if (key === 'enter') { e.preventDefault(); run(); }
      else if (key === 's') { e.preventDefault(); flushSave(); }
      else if (key === 'i' && !e.shiftKey) { e.preventDefault(); setView('ai'); if (space().only.ai === 'preview') showOnly('both'); focusComposer(); }
      else if (key === 'p' && get().project) { e.preventDefault(); set({ view: get().view === 'preview' ? 'code' : get().view, sheet: 'files' }); }
    };
    addEventListener('keydown', k);
    // Hide the bottom navigation while the on-screen keyboard is up, so the editor keeps its room.
    const vv = window.visualViewport;
    let tall = 0, wide = innerWidth;
    const onVV = () => {
      if (!vv) return;
      if (innerWidth !== wide) { wide = innerWidth; tall = 0; }
      tall = Math.max(tall, vv.height * vv.scale);
      const { up, pin } = keyboardRoom(vv, tall, matchMedia('(pointer: coarse)').matches), page = document.documentElement;
      document.querySelector('.app')?.toggleAttribute('data-kb', up); page.toggleAttribute('data-kb-pin', !!pin);
      if (pin) { page.style.setProperty('--vv-top', pin.top + 'px'); page.style.setProperty('--vv-h', pin.height + 'px'); }
    };
    vv?.addEventListener('resize', onVV); vv?.addEventListener('scroll', onVV); onVV();
    // A small documented console API (power users, automation, tests).
    (window as unknown as { PocketStudio: object }).PocketStudio = Object.freeze({
      version: '3.0',
      files: () => Object.keys(get().project?.files || {}),
      file: (path: string) => { const e = get().project?.files[path]; return typeof e === 'string' ? e : null; },
      setFile: (path: string, text: string) => { const p = get().project; if (!p || typeof p.files[path] !== 'string') return false; replaceFiles({ ...p.files, [path]: String(text) }); return true; },
      run: () => run(),
      logs: () => get().logs.map((l) => l.level + ': ' + l.text),
      open: (path: string) => openFile(path, 'code')
    });
    addEventListener('pf-toast', (e) => toast(String((e as CustomEvent).detail || ''), 'bad'));
    if (!ARTIFACT && 'serviceWorker' in navigator && location.protocol === 'https:') {
      // On a first visit (or a new deployment) the page loads before the service worker takes over: hand it what was
      // loaded meanwhile, so the app opens offline after one visit.
      const handOver = async () => {
        const seen = new Set(performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin + '/') && /^\/(_next\/static|vendor|icons)\//.test(new URL(u).pathname)));
        for (const u of seen) await fetch(u).then((r) => r.arrayBuffer()).catch(() => {});
      };
      performance.setResourceTimingBufferSize?.(2000);                                  // the list below must not stop at the usual 250
      let changed = false; navigator.serviceWorker.addEventListener('controllerchange', () => { changed = true; void handOver(); });
      void started.then(() => (changed ? handOver() : undefined));                          // parts that were on their way during the change
      navigator.serviceWorker.register('/sw.js?v=' + (process.env.NEXT_PUBLIC_BUILD || 'dev')).catch(() => {});
    }
    return () => { removeEventListener('pointerdown', warm, true); removeEventListener('focusin', warm); removeEventListener('hashchange', look); removeEventListener('keydown', k); removeEventListener('keydown', pal, true); removeEventListener('keydown', keys, true); vv?.removeEventListener('resize', onVV); vv?.removeEventListener('scroll', onVV); };
  }, []);

  return (
    <div className="app" data-view={view} data-only={alone} data-three={three ? '' : undefined} data-files={room && files ? '' : undefined}>
      <h1 className="sr-only">PocketStudio</h1>
      <header className={'top' + (unsafe ? ' has-savebar' : '')}>
        <button type="button" className="brand" onClick={() => setView('projects')} aria-label="PocketStudio projects">
          <img src={asset('icons/icon.svg')} alt="" width={30} height={30} />
          <span className="brand-text">
            <span className="brand-name">{name || 'PocketStudio'}</span>
            {name ? <span className={'save-dot ' + (unsafe ? 'error' : save)} aria-label={unsafe || save === 'error' ? 'Not saved' : save === 'saved' ? 'Saved' : 'Saving'} /> : null}
          </span>
        </button>
        <div className="grow" />
        <PaneToggles />
        <button type="button" className="ibtn" aria-label={'Search and commands (' + MOD + 'K)'} title={'Search and commands (' + MOD + 'K)'} onClick={() => togglePalette()}><Icon name="search" /></button>
        {name && (view === 'code' || view === 'preview') ? <button type="button" data-later="share" className="ibtn share-top" aria-label="Share project" title="Share project" onClick={() => set({ sheet: 'share' })}><Icon name="share" /></button> : null}
        {name ? <button type="button" className="btn primary run top-run" onClick={() => { run(); if (innerWidth < 1000 && get().view !== 'preview') setView('preview'); }}><Icon name="play" size={16} />Run</button> : null}
        <button type="button" data-later="settings" className={'ibtn' + (view === 'settings' ? ' on' : '')} aria-label="Settings" title="Settings" onClick={() => setView(view === 'settings' ? (get().project ? 'code' : 'projects') : 'settings')}><Icon name="settings" /></button>
        <SaveBar />
      </header>
      <nav className="nav" aria-label="Main">
        {NAV.map(([v, label, icon]) => (
          <button key={v} type="button" data-later={v} className={'nav-btn' + (view === v ? ' on' : '')} aria-current={view === v ? 'page' : undefined} onClick={() => setView(v)}>
            <span className="nav-ico"><Icon name={icon} size={22} />
              {v === 'ai' && (aiBusy || proposal) ? <span className={'nav-dot' + (aiBusy ? ' pulse' : '')} /> : null}
              {v === 'preview' && errors ? <span className="nav-dot bad" /> : null}
            </span>
            <span className="nav-label">{label}</span>
          </button>
        ))}
        <button type="button" data-later="settings" className={'nav-btn rail-only' + (view === 'settings' ? ' on' : '')} onClick={() => setView('settings')}><span className="nav-ico"><Icon name="settings" size={22} /></span><span className="nav-label">Settings</span></button>
      </nav>
      <main className="panes" style={{ '--split': split[three || view !== 'ai' ? 'code' : 'ai'] + '%', '--third': third + '%' } as CSSProperties}>
        <ProjectsPane />
        <CodePane />
        <PaneDividers />
        <PreviewPane />
        <AIPane />
        <TerminalPane />
        <SettingsPane />
      </main>
      <LaterSheets />
      <ShortcutsSheet />
      {linked ? <Incoming /> : null}
      <Safekeeping />
      <Palette />
      <DialogHost />
      <Toasts />
      {boot === 'loading' ? <div className="splash" aria-live="polite"><img src={asset('icons/icon.svg')} alt="" width={84} height={84} /><span>Opening your workshop…</span></div> : null}
    </div>
  );
}
