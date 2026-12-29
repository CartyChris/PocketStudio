/* Persistence: IndexedDB with explicit errors and an in-memory fallback.
   Stores: projects (text + BinRefs), blobs (binary file bodies), snapshots
   (version history used by AI edits and "Save version"). */
import type { FileMap } from './paths';
import { isBin, LIMITS } from './paths';
import { expired, nextRecord, revOf } from './safekeeping';
import { Tabs, type TabMessage } from './tabs';
import type { Usage } from '../ai/usage';
import type { AgentSave } from '../agent/resume';

export interface Project {
  id: string; name: string; template: string | null;
  createdAt: number; updatedAt: number;
  files: FileMap; kv: Record<string, string>;
  lastFile?: string;
  chat?: ChatMessage[];              // AI conversation for this project
  agentRun?: AgentSave;              // an AI run that can go on after a reload
  usage?: Usage;                     // tokens this project's AI work has used
  emu?: Record<string, { system?: string; core?: string; resume?: boolean; mods?: boolean }>;   // per-game emulator choices
  rev?: number;                      // counts saves, so a tab never overwrites a newer version (older records have none: 0)
  deletedAt?: number;                // in Recently deleted since then
  shared?: true;                     // came from a link and has not been run here yet: only the Run button starts it
  origin?: string;                   // the id it had in the backup it was restored from
}
export interface ChatMessage { role: 'user' | 'assistant' | 'system'; content: string; at: number; model?: string; applied?: string; /** Last screenshot of an agent run. */ shot?: string; /** What the model thought, shortened. */ thought?: string; usage?: Usage; /** Cut off before the end. */ cut?: boolean }
export interface Snapshot { id: string; projectId: string; at: number; label: string; files: FileMap; }

export type StoreMode = 'checking' | 'idb' | 'memory';

const DB_NAME = 'pocketforge-cloud';
const DB_VERSION = 1;

export function uid(): string {
  const a = new Uint8Array(10); crypto.getRandomValues(a);
  return Date.now().toString(36) + Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

export function explain(e: unknown): string {
  const n = (e as { name?: string })?.name || '';
  if (n === 'QuotaExceededError') return 'Storage is full. Delete projects or large files you no longer need, then empty Recently deleted.';
  if (n === 'InvalidStateError' || n === 'NotFoundError') return 'Storage is unavailable in this window.';
  return (e as Error)?.message || 'Unknown storage error.';
}

/** An error in words, that still says whether storage is full. */
export class StorageError extends Error { full: boolean; constructor(e: unknown) { super(explain(e)); this.name = 'StorageError'; this.full = (e as { name?: string })?.name === 'QuotaExceededError' || (e as { full?: boolean })?.full === true; } }

function shelve(d: IDBDatabase): void {
  if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
  if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
  if (!d.objectStoreNames.contains('snapshots')) d.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('projectId', 'projectId');
}
/** The connection is gone, not the data. Safari ends it while a phone sleeps, sometimes without a close event:
    the next use then says InvalidStateError, or "Connection to Indexed Database server lost". */
const lost = (e: unknown): boolean => { const x = e as { name?: string; message?: string } | null; return x?.name === 'InvalidStateError' || /connection to indexed database server lost/i.test(x?.message || ''); };

/** What a closing page could not save, by project. localStorage takes it in at once; a browser may call off a closing page's write to IndexedDB. */
interface Left { p: Project; base: number; was: number }
const LEFT = 'pforge.left.', LEFT_LABEL = 'Unsaved when the page closed';
const readLeft = (id: string): Left | null => { try { const l = JSON.parse(localStorage.getItem(LEFT + id) || 'null') as Left | null; return l?.p?.id === id ? l : null; } catch { return null; } };
/** The projects that have one. */
const leftIds = (): string[] => { try { return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) || '').filter((k) => k.startsWith(LEFT)).map((k) => k.slice(LEFT.length)); } catch { return []; } };
const dropLeft = (id: string): void => { try { localStorage.removeItem(LEFT + id); } catch { /* storage off */ } };

export class StoreImpl {
  mode: StoreMode = 'checking';
  lastError = '';
  private db: IDBDatabase | null = null;
  private mem = { projects: new Map<string, Project>(), blobs: new Map<string, Blob>(), snapshots: new Map<string, Snapshot>() };
  private blobCache = new Map<string, Blob>();
  // Blobs written this session may not be referenced by a saved project yet
  // (saves are debounced), so the collector leaves them for the next session.
  private sessionBlobs = new Set<string>();
  private noBlobs = false;
  private tabs: Tabs | null = null;
  private closed = '';                                   // why this tab may not write any more
  /** Called when another tab changed something. */
  onOther: (m: TabMessage) => void = () => {};
  /** File maps that live only in this tab (the open project with its unsaved changes): clean-up keeps their files. */
  holds: () => FileMap[] = () => [];

  init(): Promise<StoreMode> {
    return new Promise((resolve) => {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        this.mode = 'memory'; this.lastError = 'IndexedDB is not available, so projects last only until you close this tab.';
        return resolve(this.mode);
      }
      let req: IDBOpenDBRequest;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); }
      catch (e) { this.mode = 'memory'; this.lastError = 'Could not open local storage: ' + explain(e); return resolve(this.mode); }
      req.onupgradeneeded = () => shelve(req.result);
      let settled = false, wait: ReturnType<typeof setTimeout> | undefined;
      req.onsuccess = () => {
        clearTimeout(wait);
        if (settled) { req.result.close(); return; }     // too late: this tab already works in memory
        settled = true;
        this.adopt(req.result);
        this.mode = 'idb';
        if (!this.tabs) this.tabs = new Tabs((m) => this.onOther(m));
        resolve(this.mode);
      };
      req.onerror = () => { this.mode = 'memory'; this.lastError = 'Local storage failed: ' + explain(req.error); resolve(this.mode); };
      // Another tab still has the old version open. It closes its connection when asked (onversionchange), so give it a moment.
      req.onblocked = () => { wait = setTimeout(() => { settled = true; this.mode = 'memory'; this.lastError = 'Storage is blocked by another open copy of this app. Close other tabs and reload.'; resolve(this.mode); }, 4000); };
    });
  }
  private adopt(db: IDBDatabase): void {
    this.db = db;
    // Let the newer tab go ahead. From here every save fails with this message, so nothing looks saved that is not.
    db.onversionchange = () => { this.closed = 'PocketStudio was updated in another tab. Download a ZIP of unsaved work, then reload this page.'; db.close(); };
    db.onclose = () => { if (this.db === db) this.db = null; };        // Safari sometimes drops the connection: the next use opens it again
  }
  private reopen(): Promise<void> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME);
      // Runs only when the browser cleared the site's data meanwhile. An empty database without shelves would refuse every save from now on, even after a reload.
      req.onupgradeneeded = () => shelve(req.result);
      req.onsuccess = () => { this.adopt(req.result); resolve(); };
      req.onerror = () => reject(new StorageError(req.error));
    });
  }
  private tell(m: TabMessage): void { if (this.mode === 'idb') this.tabs?.tell(m); }

  private async tx<T>(stores: string[], write: boolean, fn: (t: IDBTransaction) => IDBRequest | void, again = true): Promise<T> {
    if (this.closed) throw new Error(this.closed);
    if (!this.db) await this.reopen();
    const db = this.db!;
    try { return await this.attempt<T>(db, stores, write, fn); }
    catch (e) {
      if (!again || this.closed || !lost(e)) throw new StorageError(e);
      // A transaction that did not complete changed nothing, so it can be done once more on a new connection.
      if (this.db === db) { this.db = null; try { db.close(); } catch { /* it is gone already */ } }
      return this.tx<T>(stores, write, fn, false);
    }
  }
  /** One transaction. Fails with the browser's own error. */
  private attempt<T>(db: IDBDatabase, stores: string[], write: boolean, fn: (t: IDBTransaction) => IDBRequest | void): Promise<T> {
    return new Promise((resolve, reject) => {
      let req: IDBRequest | void;
      const t = db.transaction(stores, write ? 'readwrite' : 'readonly');      // what this throws rejects the promise
      try { req = fn(t); } catch (e) { try { t.abort(); } catch { /* aborted */ } return reject(e); }
      t.oncomplete = () => resolve(req ? (req.result as T) : (undefined as T));
      t.onerror = () => reject(t.error || (req && req.error));
      t.onabort = () => reject(t.error);
    });
  }
  /** Reads one project and stores what `next` makes of it, in one transaction, so no other tab can write in between. */
  private async change(id: string, next: (stored: Project | undefined) => Project | null): Promise<Project | null> {
    let out: Project | null = null, why: unknown = null;
    if (this.mode !== 'idb') {
      out = next(this.mem.projects.get(id));
      if (out) { out = this.clone(out); this.mem.projects.set(id, out); }
      return out && this.clone(out);
    }
    try {
      await this.tx(['projects'], true, (t) => {
        const s = t.objectStore('projects'), g = s.get(id);
        g.onsuccess = () => { try { out = next(g.result as Project | undefined); if (out) s.put(out); } catch (e) { why = e; t.abort(); } };
      });
    } catch (e) { throw !why ? e : (why as Error).name === 'ConflictError' ? why : new StorageError(why); }
    return out;
  }
  private clone<T>(v: T): T { return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)); }

  private async all(): Promise<Project[]> {
    const rows = this.mode === 'idb' ? await this.tx<Project[]>(['projects'], false, (t) => t.objectStore('projects').getAll())
      : Array.from(this.mem.projects.values()).map((p) => this.clone(p));
    return rows || [];
  }
  /** The projects, and the ones in Recently deleted, newest first. */
  async shelves(): Promise<{ live: Project[]; trash: Project[] }> {
    const rows = await this.all();
    return { live: rows.filter((p) => !p.deletedAt).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)), trash: rows.filter((p) => p.deletedAt).sort((a, b) => b.deletedAt! - a.deletedAt!) };
  }
  async list(): Promise<Project[]> { return (await this.shelves()).live; }
  async trash(): Promise<Project[]> { return (await this.shelves()).trash; }
  /** Reads a project, also one in Recently deleted (look at deletedAt). */
  async get(id: string): Promise<Project | undefined> {
    if (this.mode === 'idb') return this.tx<Project | undefined>(['projects'], false, (t) => t.objectStore('projects').get(id));
    const p = this.mem.projects.get(id); return p ? this.clone(p) : undefined;
  }
  /** Saves a project. `base` is the revision this tab last read or wrote; null for a new project.
      Throws ConflictError, and changes nothing, when another tab saved or deleted it meanwhile. */
  async put(p: Project, base: number | null): Promise<Project> {
    const mine = this.clone(p); delete mine.deletedAt;
    const c = (await this.change(p.id, (stored) => nextRecord(stored, mine, base)))!;
    this.tell({ type: 'saved', id: c.id, rev: revOf(c) });
    return c;
  }
  /** For a page that is going away: it does not live to see an answer, so a normal save (which reads the stored revision first) may
      never finish. This only writes, next to the checkpoints, and nothing is overwritten; `pickUp` sorts it out when the project is opened again.
      `was` is the time of the version these changes were made on. */
  leave(p: Project, base: number, was: number): void {
    if (this.mode !== 'idb' || this.closed) return;
    const left: Left = { p, base, was };
    try { const text = JSON.stringify(left); if (text.length < 2e6) localStorage.setItem(LEFT + p.id, text); } catch { /* full or off: the database may still make it */ }
    if (!this.db) return;
    try { const t = this.db.transaction(['snapshots'], 'readwrite'); t.objectStore('snapshots').put({ id: 'left-' + p.id, projectId: p.id, at: p.updatedAt, label: LEFT_LABEL, files: p.files, left }); t.commit?.(); }
    catch { /* the normal save is still trying */ }
  }
  /** Puts back what `leave` kept: into the project when nobody saved it since, else as a checkpoint in its History. */
  async pickUp(id: string): Promise<void> {
    if (this.mode !== 'idb') return;
    const quick = readLeft(id);
    await this.tx(['projects', 'snapshots'], true, (t) => {
      const projects = t.objectStore('projects'), snaps = t.objectStore('snapshots'), key = 'left-' + id;
      snaps.get(key).onsuccess = (e) => {
        const s = (e.target as IDBRequest<(Snapshot & { left: Left }) | undefined>).result?.left, left = quick && (!s || quick.p.updatedAt >= s.p.updatedAt) ? quick : s; if (!left) return;
        projects.get(id).onsuccess = (e2) => {
          const now = (e2.target as IDBRequest<Project | undefined>).result;
          if (now && now.updatedAt !== left.p.updatedAt) {                        // equal: the normal save made it after all
            if (!now.deletedAt && (revOf(now) === left.base || now.updatedAt === left.was)) projects.put({ ...left.p, rev: revOf(now) + 1 });
            else snaps.put({ id: uid(), projectId: id, at: left.p.updatedAt, label: LEFT_LABEL, files: left.p.files });
          }
          snaps.delete(key);
        };
      };
    });
    dropLeft(id);
  }
  /** Moves a project to Recently deleted. Its files and checkpoints stay. */
  async del(id: string, now = Date.now()): Promise<void> {
    const c = await this.change(id, (p) => (p && !p.deletedAt ? { ...p, rev: revOf(p) + 1, deletedAt: now } : null));
    if (c) this.tell({ type: 'deleted', id, rev: revOf(c) });
  }
  async restore(id: string): Promise<Project | null> {
    const c = await this.change(id, (p) => { if (!p?.deletedAt) return null; const q = { ...p, rev: revOf(p) + 1 }; delete q.deletedAt; return q; });
    if (c) this.tell({ type: 'restored', id, rev: revOf(c) });
    return c;
  }
  /** Removes projects for good with their checkpoints. Only what is in Recently deleted can go, unless `force`.
      Returns what gcBlobs returns: -1 when their space is freed later, because another tab is open. */
  async purge(ids: string[], force = false): Promise<number> {
    for (const id of ids) {
      const snaps = await this.snapshots(id);
      let gone: Project | null = null;
      if (this.mode === 'idb') {
        await this.tx(['projects', 'snapshots'], true, (t) => {
          const s = t.objectStore('projects'), g = s.get(id);
          g.onsuccess = () => { const p = g.result as Project | undefined; if (!p || !(p.deletedAt || force)) return; gone = p; s.delete(id); snaps.forEach((x) => t.objectStore('snapshots').delete(x.id)); };
        });
      } else {
        const p = this.mem.projects.get(id);
        if (p && (p.deletedAt || force)) { gone = p; this.mem.projects.delete(id); snaps.forEach((x) => this.mem.snapshots.delete(x.id)); }
      }
      if (!gone) continue;
      dropLeft(id);
      // These files were saved with the project, so they no longer need the protection of files not saved yet.
      for (const files of [(gone as Project).files, ...snaps.map((x) => x.files)]) for (const e of Object.values(files)) if (isBin(e)) this.sessionBlobs.delete(e.id);
      this.tell({ type: 'purged', id, rev: revOf(gone) });
    }
    return ids.length ? this.gcBlobs() : 0;
  }
  async purgeExpired(now = Date.now()): Promise<number> {
    const old = (await this.trash()).filter((p) => expired(p.deletedAt!, now)).map((p) => p.id);
    await this.purge(old);
    return old.length;
  }
  async clearAll(): Promise<void> {
    if (this.mode === 'idb') await this.tx(['projects', 'blobs', 'snapshots'], true, (t) => { t.objectStore('projects').clear(); t.objectStore('blobs').clear(); t.objectStore('snapshots').clear(); });
    else { this.mem.projects.clear(); this.mem.blobs.clear(); this.mem.snapshots.clear(); }
    this.blobCache.clear();
    leftIds().forEach(dropLeft);
    this.tell({ type: 'cleared' });
  }

  /* ----- Binary bodies ----- */
  async putBlob(id: string, blob: Blob): Promise<void> {
    await this.tabs?.ready;
    if (this.mode === 'idb') {
      const put = (v: unknown) => this.tx(['blobs'], true, (t) => t.objectStore('blobs').put(v, id)), plain = async () => put({ type: blob.type, data: await blob.arrayBuffer() });
      // Safari's engine refuses Blobs in private windows and in some in-app browsers; the same bytes as a buffer are fine everywhere.
      if (this.noBlobs) await plain(); else try { await put(blob); } catch { await plain(); this.noBlobs = true; }
    } else this.mem.blobs.set(id, blob);
    this.blobCache.set(id, blob);
    this.sessionBlobs.add(id);
  }
  async getBlob(id: string): Promise<Blob | undefined> {
    const hit = this.blobCache.get(id);
    if (hit) return hit;
    const v = this.mode === 'idb' ? await this.tx<Blob | { type: string; data: ArrayBuffer } | undefined>(['blobs'], false, (t) => t.objectStore('blobs').get(id)) : this.mem.blobs.get(id);
    const b = v && !(v instanceof Blob) ? new Blob([v.data], { type: v.type }) : v;
    if (b) this.blobCache.set(id, b);
    return b;
  }
  /** Forgets files that never made it into a project (an import that failed half way). */
  async dropBlobs(ids: string[]): Promise<void> {
    if (this.mode === 'idb') await this.tx(['blobs'], true, (t) => { ids.forEach((k) => t.objectStore('blobs').delete(k)); });
    ids.forEach((k) => { this.mem.blobs.delete(k); this.blobCache.delete(k); this.sessionBlobs.delete(k); });
  }
  /** Mark-and-sweep: deletes blobs no project, deleted project or snapshot references. Files another open tab has not saved
      yet look just the same as unused ones, so this runs only while this is the only tab (lib/core/tabs.ts); otherwise it returns -1. */
  async gcBlobs(): Promise<number> {
    let removed = 0;
    const dead = (keys: string[], maps: FileMap[]) => {
      const live = new Set(this.sessionBlobs);
      for (const files of [...maps, ...this.holds()]) for (const k in files) { const e = files[k]; if (isBin(e)) live.add(e.id); }
      const out = keys.filter((k) => !live.has(k));
      out.forEach((k) => this.blobCache.delete(k)); removed = out.length;
      return out;
    };
    if (this.mode !== 'idb') {
      dead([...this.mem.blobs.keys()], [...this.mem.projects.values(), ...this.mem.snapshots.values()].map((x) => x.files)).forEach((k) => this.mem.blobs.delete(k));
      return removed;
    }
    // One transaction, so a save cannot slip in between looking and deleting.
    const sweep = (until: number) => this.tx<void>(['projects', 'snapshots', 'blobs'], true, (t) => {
      const maps: FileMap[] = leftIds().map((id) => readLeft(id)?.p.files || {}), blobs = t.objectStore('blobs');
      t.objectStore('projects').getAll().onsuccess = (e) => {
        ((e.target as IDBRequest<Project[]>).result || []).forEach((p) => maps.push(p.files));
        t.objectStore('snapshots').getAll().onsuccess = (e2) => {
          ((e2.target as IDBRequest<Snapshot[]>).result || []).forEach((x) => maps.push(x.files));
          blobs.getAllKeys().onsuccess = (e3) => { if (Date.now() < until) dead((e3.target as IDBRequest<IDBValidKey[]>).result.map(String), maps).forEach((k) => blobs.delete(k)); };
        };
      };
    });
    return this.tabs && (await this.tabs.alone(sweep)) ? removed : -1;
  }

  /* ----- Snapshots (version history) ----- */
  async snapshots(projectId: string): Promise<Snapshot[]> {
    const rows = this.mode === 'idb'
      ? await this.tx<Snapshot[]>(['snapshots'], false, (t) => t.objectStore('snapshots').index('projectId').getAll(projectId))
      : Array.from(this.mem.snapshots.values()).filter((s) => s.projectId === projectId).map((s) => this.clone(s));
    return (rows || []).sort((a, b) => b.at - a.at);
  }
  async addSnapshot(projectId: string, label: string, files: FileMap, at = Date.now()): Promise<Snapshot> {
    const s: Snapshot = { id: uid(), projectId, at, label: String(label).slice(0, 120), files: this.clone(files) };
    if (this.mode === 'idb') await this.tx(['snapshots'], true, (t) => t.objectStore('snapshots').put(s));
    else this.mem.snapshots.set(s.id, s);
    // The checkpoint is saved. Trimming old ones is housekeeping: if it fails, the next one does it.
    try {
      const extra = (await this.snapshots(projectId)).slice(LIMITS.snapshotsPerProject);
      if (extra.length) {
        if (this.mode === 'idb') await this.tx(['snapshots'], true, (t) => { extra.forEach((x) => t.objectStore('snapshots').delete(x.id)); });
        else extra.forEach((x) => this.mem.snapshots.delete(x.id));
        await this.gcBlobs();
      }
    } catch { /* next time */ }
    return s;
  }

  async usage(): Promise<{ usage: number; quota: number } | null> {
    try { if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0 }; } } catch { /* unsupported */ }
    return null;
  }
  async persisted(): Promise<boolean> { return (await navigator.storage?.persisted?.()) ?? false; }
  async persist(): Promise<boolean> {
    try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch { /* unsupported */ }
    return false;
  }
}

export const Store = new StoreImpl();
