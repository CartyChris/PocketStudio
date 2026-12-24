'use client';
// Runs the original and the changed game with the same button presses, side by side, before you trust a mod.
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { IconBtn } from './ui';
import { get } from '@/lib/studio/state';
import { toast } from '@/lib/studio/actions';
import { judge, type Seen, type Verdict } from '@/lib/emu/safety';
import { prepareGame, type EmuSettings } from '@/lib/emu/prepare';
import { vendorBase } from '@/lib/core/env';
import { isBin } from '@/lib/core/paths';
import { Store } from '@/lib/core/store';
import { createPatch } from '@/lib/wasm/patch';
import type { PreviewHost } from '@/lib/preview/host';

interface Props { path: string; host(): PreviewHost | null; run(over?: EmuSettings): Promise<void>; onClose(): void; onBusy(busy: boolean): void; onRollback?: () => void }
type Pair = { original?: string; modded?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The same moments and the same buttons for both games. */
const SCRIPT: ({ key: string } | null)[] = [null, { key: 'start' }, { key: 'a' }, { key: 'start' }];

async function measure(url: string, frame: number): Promise<Seen> {
  // Decoded by hand: some hosts (artifacts) refuse fetch() of data: addresses.
  const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const c = document.createElement('canvas'); c.width = 48; c.height = 32;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingEnabled = false; g.drawImage(bmp, 0, 0, 48, 32);
  const d = g.getImageData(0, 0, 48, 32).data, thumb: number[] = [], colors = new Set<number>();
  for (let i = 0; i < d.length; i += 4) { thumb.push(d[i], d[i + 1], d[i + 2]); colors.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); }
  return { frame, colors: colors.size, thumb };
}

export function SafetyPanel({ path, host, run, onClose, onBusy, onRollback }: Props) {
  const [busy, setBusy] = useState('');
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [result, setResult] = useState<Verdict | null>(null);
  const [error, setError] = useState('');
  const alive = useRef(0);
  useEffect(() => () => { alive.current++; onBusy(false); }, []);
  useEffect(() => { onBusy(!!busy); }, [busy]);

  async function collect(side: keyof Pair, over: EmuSettings, me: number): Promise<Seen[]> {
    await run(over);
    const seen: Seen[] = [];
    const check = () => { if (me !== alive.current) throw new Error('stopped'); };
    try {
      let shot = null;
      for (let i = 0; i < 60; i++) { check(); await sleep(500); shot = await host()!.shot(480).catch(() => null); if (shot && shot.kind === 'emulator' && shot.frame > 120) break; shot = null; }
      if (!shot) return seen;
      for (let i = 0; i < SCRIPT.length; i++) {
        check();
        const step = SCRIPT[i];
        if (step) { await host()!.act({ type: 'press', key: step.key, ms: 200 }); await sleep(1200); }
        const s = await host()!.shot(480);
        seen.push(await measure(s.url, s.frame));
        setPairs((p) => { const n = [...p]; n[i] = { ...n[i], [side]: s.url }; return n; });
      }
    } catch (e) { if ((e as Error).message === 'stopped') throw e; /* a game that stops answering is judged by what it showed */ }
    return seen;
  }

  async function start() {
    const me = ++alive.current;
    setPairs([]); setResult(null); setError('');
    try {
      setBusy('Running the original…');
      const original = await collect('original', { mods: false, patch: '', resume: false }, me);
      setBusy('Running your changed version…');
      const modded = await collect('modded', { resume: false }, me);
      const skipped = get().logs.filter((l) => l.level === 'warn' && /\.mod\.json|not applied/.test(l.text)).map((l) => l.text);
      setResult(judge(original, modded, skipped));
    } catch (e) { if ((e as Error).message !== 'stopped') setError((e as Error).message); }
    finally { if (me === alive.current) setBusy(''); }
  }

  async function exportPatch() {
    try {
      const p = get().project!, entry = p.files[path];
      if (!isBin(entry)) return;
      const original = new Uint8Array(await (await Store.getBlob(entry.id))!.arrayBuffer());
      const st: EmuSettings = { ...(p.emu?.[path] || {}), patch: get().patch || undefined };
      const prep = await prepareGame(p.files, path, st, { getBlob: (id) => Store.getBlob(id), vendor: vendorBase() });
      const blob = prep.blobs.get('__emu_game__');
      if (!blob) { toast('Nothing is changed in this game yet.', 'bad'); return; }
      const patch = createPatch('bps', original, new Uint8Array(await blob.arrayBuffer()));
      const { download } = await import('@/lib/import/archive');
      download(new Blob([patch as BlobPart]), path.split('/').pop()!.replace(/\.[^.]+$/, '') + '.bps');
    } catch (e) { toast('Could not make the patch: ' + (e as Error).message, 'bad'); }
  }

  return (
    <div className="console playtest" role="region" aria-label="Mod safety check">
      <div className="console-head">
        <strong className="pt-title">Safety check</strong>
        <span className="muted small pt-who">Your original file is never changed</span>
        <div className="grow" />
        <IconBtn icon="x" label="Close safety check" onClick={onClose} />
      </div>
      <div className="pt-body">
        <div className="pt-row">
          <button type="button" className="btn small" onClick={exportPatch} disabled={!!busy}><Icon name="download" size={16} />Export patch</button>
          {onRollback ? <button type="button" className="btn small" onClick={onRollback} disabled={!!busy}><Icon name="undo" size={16} />Turn mod off</button> : null}
          <div className="grow" />
          <button type="button" className="btn small primary" onClick={start} disabled={!!busy}><Icon name="play" size={16} />{result ? 'Check again' : 'Start check'}</button>
        </div>
        {busy ? <p className="muted small" role="status">{busy}</p> : null}
        {!busy && !pairs.length && !error ? <p className="muted small">Plays the original and your version with the same button presses and compares them. It covers start-up and the first screens, so still play-test the parts you changed.</p> : null}
        {error ? <p className="pt-error" role="alert">{error}</p> : null}
        {result ? (
          <div className={'pt-report ' + (result.verdict === 'safe' ? 'pass' : result.verdict === 'broken' ? 'blocked' : 'problems')} role="status">
            <strong>{result.verdict === 'safe' ? 'Looks safe' : result.verdict === 'broken' ? 'Broken: do not share this version' : 'Please look'}</strong>
            <ul>{result.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          </div>
        ) : null}
        {pairs.length ? (
          <div className="sc-grid">
            <strong>Original</strong><strong>Changed</strong>
            {pairs.map((p, i) => (
              <div key={i} className="sc-pair">
                {p.original ? <img src={p.original} alt={'Original, screen ' + (i + 1)} /> : <span />}
                {p.modded ? <img src={p.modded} alt={'Changed, screen ' + (i + 1)} /> : <span />}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
