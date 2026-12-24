'use client';
/* The console game gallery: pick a console, see real screenshots, start from a complete game. */
import { useEffect, useState } from 'react';
import { Sheet } from './ui';
import { Icon } from './icons';
import { createFromStarter, createFromTemplate, toast } from '@/lib/studio/actions';
import { set, useS } from '@/lib/studio/state';
import { compilerMB, starterIndex, systemName, type StarterSystem } from '@/lib/studio/starters';

const ORDER = ['snes', 'genesis', 'nes', 'gbc', 'ps1', 'n64', 'gb', 'sms', 'gg', 'pce', 'lynx', 'a7800'];
const SHORT: Record<string, string> = { snes: 'SNES', genesis: 'Genesis', nes: 'NES', gbc: 'Game Boy Color', ps1: 'PlayStation', n64: 'N64', gb: 'Game Boy', sms: 'Master System', gg: 'Game Gear', pce: 'PC Engine', lynx: 'Lynx', a7800: 'Atari 7800' };
const KIND: Record<string, string> = { platformer: 'Platformer', puzzle: 'Puzzle', racing: 'Racing', shmup: 'Shooter', sports: 'Sports' };

export function StarterSheet() {
  const open = useS((s) => s.sheet === 'starters');
  const [list, setList] = useState<StarterSystem[] | null>(null), [sys, setSys] = useState('snes'), [error, setError] = useState(''), [busy, setBusy] = useState('');
  useEffect(() => { if (open && !list) starterIndex().then((l) => { setList([...l].sort((a, b) => ORDER.indexOf(a.system) - ORDER.indexOf(b.system))); setError(''); }, (e: Error) => setError(e.message)); }, [open, list]);
  const cur = list?.find((s) => s.system === sys);
  const start = async (id: string) => { setBusy(id); try { await createFromStarter(sys, id); set({ sheet: null }); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(''); } };
  return (
    <Sheet id="starters" title="New console game" wide>
      <div className="starters">
        <p className="muted small">Complete games in C that build into real ROM files. Pick one, press Run, then change it yourself or ask the AI.</p>
        <div className="st-tabs" role="group" aria-label="Console">
          <button type="button" className="chip" onClick={() => { set({ sheet: null }); void createFromTemplate('make-gba'); }}>Game Boy Advance</button>
          <button type="button" className="chip" onClick={() => { set({ sheet: null }); void createFromTemplate('make-nds'); }}>Nintendo DS</button>
          {(list || []).map((s) => <button key={s.system} type="button" className={'chip' + (s.system === sys ? ' on' : '')} aria-pressed={s.system === sys} onClick={() => setSys(s.system)}>{SHORT[s.system] || s.system}</button>)}
        </div>
        {error ? <p className="note bad" role="alert">{error}</p> : null}
        {!list && !error ? <p className="muted">Loading games…</p> : null}
        {cur ? <ul className="st-grid" aria-label={systemName(sys) + ' games'}>
          {cur.games.map((g) => (
            <li key={g.id}><button type="button" className="st-card" disabled={!!busy} onClick={() => void start(g.id)}>
              <span className="st-shot">{g.shot ? <img src={g.shot} alt="" /> : <Icon name="rom" size={30} />}</span>
              <span className="st-kind">{KIND[g.id] || g.id}</span>
              <span className="st-name">{busy === g.id ? 'Opening…' : g.title}</span>
              <span className="st-about">{g.blurb || g.about}</span>
            </button></li>
          ))}
        </ul> : null}
        <p className="muted small">The first build of a console downloads its compiler once (about {compilerMB(sys)} MB). Example games by romdev, MIT licence.</p>
      </div>
    </Sheet>
  );
}
