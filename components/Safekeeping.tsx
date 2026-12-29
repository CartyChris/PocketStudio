'use client';
/* What the person sees of lib/core/safekeeping.ts: work that is not saved, a project changed in two tabs,
   recently deleted projects. (Backups: BackupCard.tsx.) */
import { useState } from 'react';
import { Icon } from './icons';
import { Sheet } from './ui';
import { set, useS } from '@/lib/studio/state';
import { emptyTrash, exportZip, flushSave, restoreProject, settle } from '@/lib/studio/actions';
import { daysLeft } from '@/lib/core/safekeeping';
import { fmtBytes } from '@/lib/core/paths';

/** Under the title bar for as long as the open project is not saved. */
export function SaveBar() {
  const err = useS((s) => s.saveErr), conflict = useS((s) => s.conflict), trash = useS((s) => s.trash.length);
  const [busy, setBusy] = useState(false);
  if (!err && !conflict) return null;
  if (conflict) return (
    <div className="savebar" role="alert">
      <p><strong>Not saved.</strong> {conflict === 'newer' ? 'This project was also changed in another tab.' : 'This project was deleted in another tab.'}</p>
      <button type="button" className="btn small" onClick={() => set({ sheet: 'conflict' })}>Choose what to keep</button>
    </div>
  );
  return (
    <div className="savebar" role="alert">
      <p><strong>Not saved.</strong> {err!.text} Your changes are only in this tab.</p>
      <div className="row">
        <button type="button" className="btn small" onClick={() => { void exportZip(); }}><Icon name="download" size={16} />Download ZIP</button>
        {err!.full && trash ? <button type="button" className="btn small" onClick={() => { void emptyTrash(); }}><Icon name="trash" size={16} />Empty Recently deleted</button> : null}
        <button type="button" className="btn small" disabled={busy} onClick={async () => { setBusy(true); await flushSave(); setBusy(false); }}>{busy ? 'Trying…' : 'Try again'}</button>
      </div>
    </div>
  );
}

function ConflictSheet() {
  const why = useS((s) => s.conflict), name = useS((s) => s.project?.name) || '', ai = useS((s) => s.ai.busy);
  const [busy, setBusy] = useState(false);
  const choose = async (how: 'both' | 'mine' | 'theirs') => { setBusy(true); await settle(how); setBusy(false); };
  if (!why) return null;
  const off = busy || ai, newer = why === 'newer';
  return (
    <Sheet id="conflict" title={newer ? 'Changed in two tabs' : 'Deleted in another tab'}>
      <div className="safe">
        <p>{newer ? '"' + name + '" was saved in another tab while you had changes here. Which version do you want?' : '"' + name + '" was deleted in another tab while you had changes here. What should happen to them?'}</p>
        {ai ? <p className="muted" role="status">The AI is still working here. You can choose when it has finished.</p> : null}
        <button type="button" className="safe-choice first" disabled={off} onClick={() => choose('both')}><strong>{newer ? 'Keep both' : 'Keep mine as a new project'}</strong><span>Your version here becomes &quot;{name.slice(0, 45)} (this tab)&quot;. {newer ? 'The other one stays as it is.' : ''}</span></button>
        {newer ? <button type="button" className="safe-choice" disabled={off} onClick={() => choose('theirs')}><strong>Use the other tab&apos;s version</strong><span>Your files here are saved in History first.</span></button> : null}
        <button type="button" className="safe-choice" disabled={off} onClick={() => choose('mine')}><strong>{newer ? 'Use mine' : 'Bring the project back with my changes'}</strong><span>{newer ? 'The other tab\'s files are saved in History first.' : 'Nothing from this tab is lost.'}</span></button>
        {!newer ? <button type="button" className="safe-choice" disabled={off} onClick={() => choose('theirs')}><strong>Leave it deleted</strong><span>{why === 'deleted' ? 'It stays in Recently deleted, with your files here saved as a checkpoint.' : 'Your changes here are lost.'}</span></button> : null}
        <button type="button" className="safe-row" onClick={() => { void exportZip(); }}><Icon name="download" size={16} />Download my version as a ZIP</button>
      </div>
    </Sheet>
  );
}

/** The quiet line under the project list. */
export function TrashRow() {
  const n = useS((s) => s.trash.length);
  return n ? <button type="button" className="safe-row" onClick={() => set({ sheet: 'trash' })}><Icon name="trash" size={16} />Recently deleted ({n})</button> : null;
}

function TrashSheet() {
  const list = useS((s) => s.trash);
  return (
    <Sheet id="trash" title="Recently deleted">
      <div className="safe">
        {!list.length ? <p className="muted">Nothing here.</p> : <>
          <p className="muted small">Deleted projects stay here for 30 days with their files and checkpoints. Then they are removed for good.</p>
          <ul className="trash">
            {list.map((p) => { const d = daysLeft(p.deletedAt || 0, Date.now()); return (
              <li key={p.id}>
                <span className="trash-name"><strong>{p.name}</strong><span>{p.files} file{p.files === 1 ? '' : 's'}, {fmtBytes(p.bytes)}, {d} day{d === 1 ? '' : 's'} left</span></span>
                <span className="row">
                  <button type="button" className="btn small" aria-label={'Restore ' + p.name} onClick={() => { void restoreProject(p.id); }}><Icon name="undo" size={16} />Restore</button>
                  <button type="button" className="btn small danger" aria-label={'Delete ' + p.name + ' now'} onClick={() => { void emptyTrash(p.id); }}>Delete now</button>
                </span>
              </li>); })}
          </ul>
          {list.length > 1 ? <div className="row end"><button type="button" className="btn small danger" onClick={() => { void emptyTrash(); }}><Icon name="trash" size={16} />Delete all now</button></div> : null}
        </>}
      </div>
    </Sheet>
  );
}

export function Safekeeping() { return <><ConflictSheet /><TrashSheet /></>; }
