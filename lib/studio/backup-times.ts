/* When the last backup was made, and when the reminder was put off: all the first screen needs to know about backups. */
import { set } from './state';

const LAST = 'pforge.backup.last', LATER = 'pforge.backup.later';
const read = (k: string): number => { try { const n = Number(localStorage.getItem(k)); return Number.isFinite(n) && n > 0 ? n : 0; } catch { return 0; } };
const keep = (k: string, t: number): void => { try { localStorage.setItem(k, String(t)); } catch { /* not kept */ } };
export function loadBackupTimes(): void { set({ backupAt: read(LAST), backupLater: read(LATER) }); }
export function remindLater(): void { const t = Date.now(); keep(LATER, t); set({ backupLater: t }); }
export function backedUp(): void { const t = Date.now(); keep(LAST, t); set({ backupAt: t }); }
