'use client';
/* Checkpoint timeline: every AI apply, restore, import and delete saves one.
   Compare any checkpoint with the current files (line diff from the Rust/WASM core) and restore it. */
import { useEffect, useState } from 'react';
import { Icon } from './icons';
import { Sheet, ago } from './ui';
import { Diff } from './AIPane';
import { get, set, useS } from '@/lib/studio/state';
import { checkpoint, restoreSnapshot, toast } from '@/lib/studio/actions';
import { Store, type Snapshot } from '@/lib/core/store';
import { isBin, sortPaths, type FileMap } from '@/lib/core/paths';
import { diffLines } from '@/lib/wasm/text';

interface Delta { path: string; kind: 'added' | 'removed' | 'changed'; add: number; del: number; before: string; after: string; binary: boolean }

function compare(old: FileMap, cur: FileMap): Delta[] {
  const out: Delta[] = [];
  for (const p of sortPaths([...new Set([...Object.keys(old), ...Object.keys(cur)])])) {
    const a = old[p], b = cur[p];
    if (a === undefined || b === undefined || (isBin(a) || isBin(b) ? !(isBin(a) && isBin(b) && a.id === b.id) : a !== b)) {
      const ta = typeof a === 'string' ? a : '', tb = typeof b === 'string' ? b : '';
      let add = 0, del = 0;
      for (const [op, n] of diffLines(ta, tb)) { if (op === 1) del += n; else if (op === 2) add += n; }
      out.push({ path: p, kind: a === undefined ? 'added' : b === undefined ? 'removed' : 'changed', add, del, before: ta, after: tb, binary: isBin(a) || isBin(b) });
    }
  }
  return out;
}

export function HistorySheet() {
  const open = useS((s) => s.sheet === 'history');
  const pid = useS((s) => s.project?.id);
  const [snaps, setSnaps] = useState<Snapshot[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const load = () => { if (pid) Store.snapshots(pid).then(setSnaps).catch((e) => toast(String(e.message), 'bad')); };
  useEffect(() => { if (open) { setSnaps(null); setSel(null); load(); } }, [open, pid]);
  const cur = get().project?.files || {};
  const s = snaps?.find((x) => x.id === sel);
  const deltas = s ? compare(s.files, cur) : [];
  return (
    <Sheet id="history" title="History" wide>
      <div className="row">
        <p className="muted small grow">Checkpoints are saved before every AI change, restore, import and delete (last 30 kept).</p>
        <button type="button" className="btn small" onClick={async () => { if (await checkpoint('Saved by hand')) toast('Checkpoint saved.', 'ok'); load(); }}><Icon name="plus" size={16} />Save now</button>
      </div>
      {!snaps ? <p className="muted">Loading…</p> : !snaps.length ? <p className="muted">No checkpoints yet.</p> : (
        <ol className="timeline">
          {snaps.map((x) => (
            <li key={x.id} className={x.id === sel ? 'on' : ''}>
              <button type="button" className="tl-row" onClick={() => { setSel(x.id === sel ? null : x.id); setFile(null); }} aria-expanded={x.id === sel}>
                <span className="tl-dot" aria-hidden="true" />
                <span className="tl-label">{x.label}</span>
                <span className="muted small">{ago(x.at)}</span>
              </button>
              {x.id === sel ? (
                <div className="tl-body">
                  {!deltas.length ? <p className="muted small">Same as your current files.</p> : (
                    <ul className="deltas">
                      {deltas.map((d) => (
                        <li key={d.path}>
                          <button type="button" className="change-name" onClick={() => setFile(file === d.path ? null : d.path)} disabled={d.binary}>
                            <span className={'tag ' + (d.kind === 'added' ? 'create' : d.kind === 'removed' ? 'delete' : 'modify')}>{d.kind === 'added' ? 'added since' : d.kind === 'removed' ? 'removed since' : 'changed'}</span>{d.path}
                          </button>
                          {!d.binary ? <span className="stat"><span className="add">+{d.add}</span> <span className="del">−{d.del}</span></span> : <span className="muted small">binary</span>}
                          {file === d.path ? <Diff before={d.before} after={d.after} /> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="row end"><button type="button" className="btn primary" onClick={async () => { await restoreSnapshot(x.id); set({ sheet: null }); }}><Icon name="history" size={18} />Restore this version</button></div>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}
