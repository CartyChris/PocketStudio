'use client';
/* Backups of the whole studio: the card in Settings and the quiet line on the Projects screen. */
import { useRef, useState } from 'react';
import { Icon } from './icons';
import { Switch } from './ui';
import { set, useS } from '@/lib/studio/state';
import { toast } from '@/lib/studio/actions';
import { remindLater } from '@/lib/studio/backup-times';
import type { Made, Restored } from '@/lib/studio/backup';
import { backupDue, lastBackupText } from '@/lib/core/safekeeping';

/** The nudge is on the first screen, so the work itself is fetched when it is asked for. */
const tool = () => import('@/lib/studio/backup');
const some = (l: string[]) => l.slice(0, 8).join(', ') + (l.length > 8 ? ' and ' + (l.length - 8) + ' more' : '');

export function BackupCard() {
  const last = useS((s) => s.backupAt);
  const [cps, setCps] = useState(true), [status, setStatus] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState<Made | null>(null), [back, setBack] = useState<Restored | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  async function go(job: () => Promise<void>) { setBusy(true); setDone(null); setBack(null); await job().catch((e: Error) => toast('That did not work: ' + e.message, 'bad')); setStatus(''); setBusy(false); }
  return (
    <div className="safe" role="group" aria-label="Backup">
      <p className="muted small">A backup is one ZIP file with all your projects, their files, chats, saves and settings. API keys, access tokens and projects in Recently deleted are left out. {lastBackupText(last, Date.now())}</p>
      <Switch checked={cps} onChange={setCps} label="Include checkpoints" hint="The history of each project. Makes the file larger." />
      <div className="row">
        <button type="button" className="btn small" disabled={busy} onClick={() => go(async () => setDone(await (await tool()).backUp(cps, setStatus)))}><Icon name="download" size={16} />Back up everything</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => pick.current?.click()}><Icon name="upload" size={16} />Restore a backup</button>
        <input ref={pick} type="file" accept=".zip,application/zip" aria-label="Backup file" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void go(async () => setBack(await (await tool()).restoreFrom(f, setStatus))); }} />
      </div>
      {done ? <div className="row"><button type="button" className="btn small" onClick={() => { void tool().then((m) => m.saveBackup(done)).catch((e: Error) => toast('That did not work: ' + e.message, 'bad')); }}><Icon name="download" size={16} />Download again</button></div> : null}
      <div role="status">
        {status ? <p className="muted small">{status}</p> : null}
        {done ? <p className="small">{done.text}</p> : null}
        {back ? (
          <ul className="report">
            {back.added.length ? <li>Brought in: {some(back.added)}.</li> : null}
            {back.copies.length ? <li>Different from what you have, so added as copies: {some(back.copies)}.</li> : null}
            {back.same.length ? <li>Already here, skipped: {some(back.same)}.</li> : null}
            {back.checkpoints ? <li>{back.checkpoints} checkpoint{back.checkpoints === 1 ? '' : 's'} restored.</li> : null}
            {back.prefs ? <li>Your settings were restored too. AI keys need to be entered again.</li> : null}
            {back.failed.map((f) => <li key={f.name}>Not restored: {f.name}. {f.why}</li>)}
            {back.lostCheckpoints ? <li>{back.lostCheckpoints} checkpoint{back.lostCheckpoints === 1 ? '' : 's'} could not be saved.</li> : null}
            {back.dropped.length ? <li>Left out because their names are not allowed: {some(back.dropped)}.</li> : null}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/** One line for people with several older projects and no recent backup. */
export function BackupNudge() {
  const last = useS((s) => s.backupAt), later = useS((s) => s.backupLater), projects = useS((s) => s.projects);
  if (!backupDue({ projects: projects.length, oldest: Math.min(...projects.map((p) => p.createdAt || p.updatedAt)), last, dismissed: later, now: Date.now() })) return null;
  return (
    <p className="safe-nudge"><span>Your projects live only in this browser. {lastBackupText(last, Date.now())}</span>
      <button type="button" className="btn small" onClick={() => set({ view: 'settings' })}>Back up</button>
      <button type="button" className="btn small ghost" onClick={remindLater}>Not now</button></p>
  );
}
