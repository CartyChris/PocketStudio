/* "Back up everything" and "Restore a backup": connects lib/core/backup.ts to storage, fflate and the screen. */
import { deflateSync, inflateSync } from 'fflate';
import { Store, uid, explain } from '../core/store';
import { readBackup, restoreBackup, writeBackup, type RestoreReport } from '../core/backup';
import { download } from '../import/archive';
import { confirm, flushSave, refreshAI, refreshList, setPrefs, toast } from './actions';
import { get, set } from './state';

const LAST = 'pforge.backup.last', LATER = 'pforge.backup.later';
const read = (k: string): number => { try { const n = Number(localStorage.getItem(k)); return Number.isFinite(n) && n > 0 ? n : 0; } catch { return 0; } };
const keep = (k: string, t: number): void => { try { localStorage.setItem(k, String(t)); } catch { /* not kept */ } };
export function loadBackupTimes(): void { set({ backupAt: read(LAST), backupLater: read(LATER) }); }
export function remindLater(): void { const t = Date.now(); keep(LATER, t); set({ backupLater: t }); }

const inflate = (b: Uint8Array, size: number): Uint8Array => inflateSync(b, { out: new Uint8Array(size) });     // a fixed buffer: it cannot grow past the stated size
const breathe = () => new Promise<void>((r) => setTimeout(r));                                                  // lets the status text appear

export interface Made { text: string; zip: Blob; name: string }
/** Hands a finished backup to the browser as a download. Some phones ask first or refuse after a long wait, so the card can do it again. */
export async function saveBackup(m: Made): Promise<boolean> {
  if (!(await download(m.zip, m.name))) return false;
  const t = Date.now(); keep(LAST, t); set({ backupAt: t });
  return true;
}
/** Makes the ZIP and downloads it. Null when there is none. */
export async function backUp(checkpoints: boolean, onStatus: (s: string) => void): Promise<Made | null> {
  await flushSave();
  if (get().conflict) { set({ sheet: 'conflict' }); return null; }
  try {
    // If the open project cannot be saved, the backup is the place where its latest changes must be.
    const open = get().project, projects = (await Store.list()).map((p) => (p.id === open?.id ? open : p));
    if (!projects.length) { toast('There are no projects to back up yet.'); return null; }
    const now = Date.now(), w = await writeBackup({
      projects, prefs: get().prefs, checkpoints, now, snapshots: (id) => Store.snapshots(id), blob: (id) => Store.getBlob(id), deflate: (b) => deflateSync(b, { level: 6 }),
      onStep: async (i, n, name) => { onStatus('Packing ' + (i + 1) + ' of ' + n + ': ' + name); await breathe(); }
    });
    onStatus('Saving the file…');
    const made: Made = { zip: w.zip, name: 'pocketstudio-backup-' + new Date(now).toISOString().slice(0, 10) + '.zip', text: w.projects + ' project' + (w.projects === 1 ? '' : 's') + (checkpoints ? ' and ' + w.checkpoints + ' checkpoint' + (w.checkpoints === 1 ? '' : 's') : '') + ' packed. Check that the file is in your downloads.' + (w.missing.length ? ' ' + w.missing.length + ' file' + (w.missing.length === 1 ? ' has' : 's have') + ' no data in this browser and could not be included: ' + w.missing.slice(0, 5).join(', ') + '.' : '') };
    await saveBackup(made);
    return made;
  } catch (e) { toast('The backup was not made: ' + explain(e), 'bad'); return null; }
}

export type Restored = RestoreReport & { dropped: string[]; prefs: boolean };
export async function restoreFrom(file: File, onStatus: (s: string) => void): Promise<Restored | null> {
  let began = false;
  try {
    onStatus('Checking the file…'); await breathe();
    const b = await readBackup(file, inflate, Date.now(), async (i, n) => { onStatus('Checking the file… ' + Math.round((100 * i) / Math.max(1, n)) + '%'); await breathe(); });
    const n = b.projects.length;
    if (!n) { toast('This backup holds no projects.'); return null; }
    onStatus('');
    if (!(await confirm('Restore this backup?', 'It was made on ' + new Date(b.createdAt).toLocaleString() + ' and holds ' + n + ' project' + (n === 1 ? '' : 's') + '. Projects you have now are not changed: the same ones are skipped, different versions come in as copies.', 'Restore'))) return null;
    await flushSave();
    const empty = !(await Store.list()).length && !(await Store.trash()).length;
    began = true;
    const r = await restoreBackup(b, {
      projects: () => Store.list(), taken: async (id) => !!(await Store.get(id)), blob: (id) => Store.getBlob(id), putBlob: (id, x) => Store.putBlob(id, x), dropBlobs: (ids) => Store.dropBlobs(ids),
      putProject: (p) => Store.put(p, null), putCheckpoint: (id, label, files, at) => Store.addSnapshot(id, label, files, at), uid,
      onStep: async (i, of, name) => { onStatus('Bringing in ' + (i + 1) + ' of ' + of + ': ' + name); await breathe(); }
    });
    // Settings come along only to a studio that is still empty, so they never replace choices made here.
    if (empty && r.added.length) { setPrefs({ ...b.prefs, lastProject: get().prefs.lastProject }); await refreshAI(); }
    return { ...r, dropped: b.dropped, prefs: empty && r.added.length > 0 };
  } catch (e) { toast((began ? 'The restore stopped early. ' : 'Nothing was restored. ') + explain(e), 'bad'); return null; }
  finally { onStatus(''); await refreshList(); }
}
