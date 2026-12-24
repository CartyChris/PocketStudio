'use client';
/* Turns a game file into one HTML file, without making a project: pick it, name it, save it. */
import { useRef, useState } from 'react';
import { Sheet } from './ui';
import { Icon } from './icons';
import { uid, Store } from '@/lib/core/store';
import { fmtBytes } from '@/lib/core/paths';
import { baseName, extOf, isBin, type FileMap } from '@/lib/core/paths';
import { byId, isGameFile, systemForPath } from '@/lib/emu/systems';
import { newProjectFromIncoming, safeName } from '@/lib/studio/actions';
import { set, useS } from '@/lib/studio/state';
import type { Project } from '@/lib/core/store';

const SHEETS = ['cue', 'm3u', 'ccd', 'gdi', 'toc'], SAVES = ['srm', 'sav', 'sra', 'eep', 'fla'];
interface Game { files: FileMap; path: string; system: string; size: number; emu: NonNullable<Project['emu']> }

export function PortSheet() {
  const open = useS((s) => s.sheet === 'port'), pick = useRef<HTMLInputElement>(null);
  const [game, setGame] = useState<Game | null>(null), [title, setTitle] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState<{ blob: Blob; name: string; note: string } | null>(null);

  async function choose(list: FileList | null) {
    const chosen = Array.from(list || []); if (!chosen.length) return; setError(''); setDone(null);      // the input clears its list right away
    try {
      const files: FileMap = {}, saves: File[] = [];
      for (const f of chosen) {
        const e = extOf(f.name); if (SAVES.includes(e) && chosen.length > 1) { saves.push(f); continue; }
        if (SHEETS.includes(e)) { files[f.name] = await f.text(); continue; }
        const id = uid(); await Store.putBlob(id, f); files[f.name] = { bin: true, id, size: f.size, mime: 'application/octet-stream' };
      }
      const names = Object.keys(files), path = names.find((p) => isGameFile(p, names)) || names.find((p) => /\.exe$/i.test(p));
      if (!path) { setGame(null); setError(`${names.join(', ')} is not a game file PocketStudio knows. Take the game itself (for example .gba, .nes, .sfc, .gen, .nds, .z64 or a .cue with its .bin files); unpack it first if it is inside a ZIP.`); return; }
      const stem = baseName(path).replace(/\.[^.]+$/, '');
      if (saves[0]) { const id = uid(); await Store.putBlob(id, saves[0]); files['saves/' + stem + '.srm'] = { bin: true, id, size: saves[0].size, mime: 'application/octet-stream' }; }
      // A PlayStation program (homebrew) and a DOS program share the ending .exe.
      const main = chosen.find((f) => f.name === path), ps = /\.exe$/i.test(path) && !!main && (await main.slice(0, 8).text()) === 'PS-X EXE', auto = ps ? 'psx' : systemForPath(path);
      if (/\.exe$/i.test(path) && !ps) { setGame(null); setError('This .exe is not a PlayStation program. Windows and DOS programs cannot be packed into one HTML file here.'); return; }
      setGame({ files, path, emu: ps ? { [path]: { system: 'psx', core: 'pocket' } } : {}, system: auto && auto !== 'auto' ? byId(auto)?.name || auto : 'found from its contents', size: names.reduce((n, p) => { const e = files[p]; return n + (isBin(e) ? e.size : 0); }, 0) }); setTitle(stem.replace(/[_.-]+/g, ' ').replace(/\s*[([].*$/, '').trim().slice(0, 60) || 'My game');
    } catch (e) { setError((e as Error).message); }
  }
  async function make() {
    if (!game) return; setBusy(true); setError(''); setDone(null);
    try {
      const [{ portProject }, { download }] = await Promise.all([import('@/lib/porter/port-project'), import('@/lib/import/archive')]);
      const name = title.trim() || 'My game', out = await portProject({ files: game.files, name, emu: game.emu }, game.path, { title: name, save: true }), blob = new Blob([out.html], { type: 'text/html' }), file = safeName(name) + '.html';
      if (out.problems?.length) throw new Error(out.problems[0]);
      download(blob, file); setDone({ blob, name: file, note: out.note });
    } catch (e) { setError((e as Error).message || String(e)); } finally { setBusy(false); }
  }
  async function project() {
    if (!game) return;
    const files = await Promise.all(Object.entries(game.files).map(async ([path, e]) => ({ path, bytes: new Uint8Array(isBin(e) ? await (await Store.getBlob(e.id))!.arrayBuffer() : new TextEncoder().encode(e)) })));
    set({ sheet: null }); await newProjectFromIncoming(title.trim() || 'My game', files, 'Upload');
  }
  const save = game && Object.keys(game.files).some((p) => p.startsWith('saves/'));
  return (
    <Sheet id="port" title="Game to one HTML file">
      {open ? <div className="port">
        <p className="muted">Pick a console game. You get a single web page with the game and its emulator inside: it opens on phones and computers, works offline, and has touch buttons, saves, rewind and picture filters.</p>
        <input ref={pick} type="file" multiple hidden onChange={(e) => { void choose(e.target.files); e.target.value = ''; }} />
        <button type="button" className={'btn big' + (game ? '' : ' primary')} onClick={() => pick.current?.click()} disabled={busy}><Icon name="upload" size={18} />{game ? 'Choose another game' : 'Choose game file'}</button>
        {game ? <>
          <p className="port-file"><Icon name="rom" size={20} /><span><strong>{baseName(game.path)}</strong><span className="muted small">{game.system}, {fmtBytes(game.size)}{save ? ', with your save file' : ''}</span></span></p>
          <label className="field"><span>Name on the start screen</span><input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} disabled={busy} /></label>
          <div className="row"><button type="button" className="btn primary big" onClick={() => void make()} disabled={busy}><Icon name="download" size={18} />{busy ? 'Packing…' : 'Make HTML file'}</button><button type="button" className="btn" onClick={() => void project()} disabled={busy}>Open as project</button></div>
        </> : <p className="muted small">Add the .sav or .srm file as well to carry your progress along. For discs, pick the .cue and all .bin files together.</p>}
        {error ? <p className="note bad" role="alert">{error}</p> : null}
        {done ? <div className="note ok" role="status"><p><strong>{done.name}</strong> is ready. {done.note}</p><button type="button" className="btn small" onClick={() => void import('@/lib/import/archive').then((m) => m.download(done.blob, done.name))}><Icon name="download" size={16} />Save again</button></div> : null}
        <p className="muted small">Use games you made, homebrew, or games you have the right to copy. Your files stay on this device.</p>
      </div> : null}
    </Sheet>
  );
}
