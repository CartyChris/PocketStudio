/* The rules that keep work from getting lost, without storage or screen code so they can be tested alone:
   who may write a project, how long deleted projects stay, and when to suggest a backup. */
import type { Project } from './store';

export const DAY = 86400000;
export const TRASH_DAYS = 30;
export const BACKUP_DAYS = 14;

/* ----- revisions ----- */
export type ConflictWhy = 'newer' | 'deleted' | 'gone';
/** A save refused because the stored project is no longer the one this tab started from. */
export class ConflictError extends Error {
  why: ConflictWhy;
  constructor(why: ConflictWhy) {
    super(why === 'newer' ? 'This project was changed in another tab.' : 'This project was deleted in another tab.');
    this.name = 'ConflictError'; this.why = why;
  }
}
/** Records from before revisions existed count as revision 0. */
export const revOf = (p: { rev?: number } | undefined): number => (p && Number.isSafeInteger(p.rev) ? p.rev! : 0);

/** The record to store, or a ConflictError. `base` is the revision the caller last read or wrote; null creates a new project. */
export function nextRecord(stored: Project | undefined, mine: Project, base: number | null): Project {
  if (base === null) { if (stored) throw new ConflictError('newer'); return { ...mine, rev: 1 }; }
  if (!stored) throw new ConflictError('gone');
  if (stored.deletedAt) throw new ConflictError('deleted');
  if (revOf(stored) !== base) throw new ConflictError('newer');
  return { ...mine, rev: base + 1 };
}

/* ----- when to save ----- */
/** Milliseconds until the save. A pause in the changes starts it; a game that stores something every frame never pauses,
    so five seconds after the first unsaved change (`since`) it goes ahead anyway. */
export const saveIn = (since: number, now: number): number => Math.max(0, Math.min(600, since + 5000 - now));

/* ----- recently deleted ----- */
export const daysLeft = (deletedAt: number, now: number): number => Math.max(0, Math.ceil((deletedAt + TRASH_DAYS * DAY - now) / DAY));
/** A deletion time in the future (the clock was wrong then) never removes a project early. */
export const expired = (deletedAt: number, now: number): boolean => deletedAt <= now && now - deletedAt >= TRASH_DAYS * DAY;

/* ----- backup reminder ----- */
/** One quiet line: three projects or more, some at least two weeks old, no backup for two weeks, and not dismissed in that time. */
export function backupDue(o: { projects: number; oldest: number; last: number; dismissed: number; now: number }): boolean {
  const old = (t: number) => o.now - t >= BACKUP_DAYS * DAY;
  return o.projects >= 3 && old(o.oldest) && old(o.last) && old(o.dismissed);
}
export function lastBackupText(last: number, now: number): string {
  if (!last) return 'No backup yet.';
  const d = Math.floor(Math.max(0, now - last) / DAY);
  return 'Last backup: ' + (d < 1 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago') + '.';
}
