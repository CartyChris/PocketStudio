/* Persistence: IndexedDB with explicit errors and an in-memory fallback.
   Stores: projects (text + BinRefs), blobs (binary file bodies), snapshots
   (version history used by AI edits and "Save version"). */
import type { FileMap } from './paths';
import { isBin, LIMITS } from './paths';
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
  if (n === 'QuotaExceededError') return 'Storage is full. Export a backup and delete unused projects or large files.';
  if (n === 'InvalidStateError' || n === 'NotFoundError') return 'Storage is unavailable in this window.';
  return (e as Error)?.message || 'Unknown storage error.';
}

class StoreImpl {
  mode: StoreMode = 'checking';
  lastError = '';
  private db: IDBDatabase | null = null;
  private mem = { projects: new Map<string, Project>(), blobs: new Map<string, Blob>(), snapshots: new Map<string, Snapshot>() };
  private blobCache = new Map<string, Blob>();
  // Blobs written this session may not be referenced by a saved project yet
  // (saves are debounced), so the collector leaves them for the next session.
  private sessionBlobs = new Set<string>();
  private noBlobs = false;

  init(): Promise<StoreMode> {
    return new Promise((resolve) => {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        this.mode = 'memory'; this.lastError = 'IndexedDB is not available, so projects last only until you close this tab.';
        return resolve(this.mode);
      }
      let req: IDBOpenDBRequest;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); }
      catch (e) { this.mode = 'memory'; this.lastError = 'Could not open local storage: ' + explain(e); return resolve(this.mode); }
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
        if (!d.objectStoreNames.contains('snapshots')) d.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('projectId', 'projectId');
      };
      req.onsuccess = () => {
        this.db = req.result;
        this.db.onversionchange = () => { try { this.db?.close(); } catch { /* closing */ } this.mode = 'memory'; this.lastError = 'Storage was upgraded in another tab. Reload to continue saving.'; };
        this.mode = 'idb';
        resolve(this.mode);
      };
      req.onerror = () => { this.mode = 'memory'; this.lastError = 'Local storage failed: ' + explain(req.error); resolve(this.mode); };
      req.onblocked = () => { this.mode = 'memory'; this.lastError = 'Storage is blocked by another open copy of this app. Close other tabs and reload.'; resolve(this.mode); };
    });
  }

  private tx<T>(stores: string[], write: boolean, fn: (t: IDBTransaction) => IDBRequest | void): Promise<T> {
    return new Promise((resolve, reject) => {
      let t: IDBTransaction; let req: IDBRequest | void;
      try { t = this.db!.transaction(stores, write ? 'readwrite' : 'readonly'); }
      catch (e) { return reject(new Error(explain(e))); }
      try { req = fn(t); } catch (e) { try { t.abort(); } catch { /* aborted */ } return reject(new Error(explain(e))); }
      t.oncomplete = () => resolve(req ? (req.result as T) : (undefined as T));
      t.onerror = () => reject(new Error(explain(t.error || (req && req.error))));
      t.onabort = () => reject(new Error(explain(t.error)));
    });
  }
  private clone<T>(v: T): T { return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)); }

  async list(): Promise<Project[]> {
    const rows = this.mode === 'idb' ? await this.tx<Project[]>(['projects'], false, (t) => t.objectStore('projects').getAll())
      : Array.from(this.mem.projects.values()).map((p) => this.clone(p));
    return (rows || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  async get(id: string): Promise<Project | undefined> {
    if (this.mode === 'idb') return this.tx<Project | undefined>(['projects'], false, (t) => t.objectStore('projects').get(id));
    const p = this.mem.projects.get(id); return p ? this.clone(p) : undefined;
  }
  async put(p: Project): Promise<Project> {
    const c = this.clone(p);
    if (this.mode === 'idb') { await this.tx(['projects'], true, (t) => t.objectStore('projects').put(c)); return c; }
    this.mem.projects.set(c.id, c); return c;
  }
  async del(id: string): Promise<void> {
    if (this.mode === 'idb') {
      const snaps = await this.snapshots(id);
      await this.tx(['projects', 'snapshots'], true, (t) => { t.objectStore('projects').delete(id); snaps.forEach((s) => t.objectStore('snapshots').delete(s.id)); });
    } else {
      this.mem.projects.delete(id);
      for (const [k, s] of this.mem.snapshots) if (s.projectId === id) this.mem.snapshots.delete(k);
    }
    await this.gcBlobs();
  }
  async clearAll(): Promise<void> {
    if (this.mode === 'idb') await this.tx(['projects', 'blobs', 'snapshots'], true, (t) => { t.objectStore('projects').clear(); t.objectStore('blobs').clear(); t.objectStore('snapshots').clear(); });
    else { this.mem.projects.clear(); this.mem.blobs.clear(); this.mem.snapshots.clear(); }
    this.blobCache.clear();
  }

  /* ----- Binary bodies ----- */
  async putBlob(id: string, blob: Blob): Promise<void> {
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
  /** Mark-and-sweep: deletes blobs no project or snapshot references. */
  async gcBlobs(): Promise<number> {
    const live = new Set<string>();
    const mark = (files: FileMap) => { for (const k in files) { const e = files[k]; if (isBin(e)) live.add(e.id); } };
    (await this.list()).forEach((p) => mark(p.files));
    (await this.allSnapshots()).forEach((s) => mark(s.files));
    let removed = 0;
    if (this.mode === 'idb') {
      const keys = await this.tx<IDBValidKey[]>(['blobs'], false, (t) => t.objectStore('blobs').getAllKeys());
      const dead = keys.filter((k) => !live.has(String(k)) && !this.sessionBlobs.has(String(k)));
      if (dead.length) await this.tx(['blobs'], true, (t) => { dead.forEach((k) => t.objectStore('blobs').delete(k)); });
      removed = dead.length;
      dead.forEach((k) => this.blobCache.delete(String(k)));
    } else {
      for (const k of Array.from(this.mem.blobs.keys())) if (!live.has(k) && !this.sessionBlobs.has(k)) { this.mem.blobs.delete(k); this.blobCache.delete(k); removed++; }
    }
    return removed;
  }

  /* ----- Snapshots (version history) ----- */
  async snapshots(projectId: string): Promise<Snapshot[]> {
    const rows = this.mode === 'idb'
      ? await this.tx<Snapshot[]>(['snapshots'], false, (t) => t.objectStore('snapshots').index('projectId').getAll(projectId))
      : Array.from(this.mem.snapshots.values()).filter((s) => s.projectId === projectId).map((s) => this.clone(s));
    return (rows || []).sort((a, b) => b.at - a.at);
  }
  private async allSnapshots(): Promise<Snapshot[]> {
    if (this.mode === 'idb') return (await this.tx<Snapshot[]>(['snapshots'], false, (t) => t.objectStore('snapshots').getAll())) || [];
    return Array.from(this.mem.snapshots.values());
  }
  async addSnapshot(projectId: string, label: string, files: FileMap): Promise<Snapshot> {
    const s: Snapshot = { id: uid(), projectId, at: Date.now(), label: String(label).slice(0, 120), files: this.clone(files) };
    if (this.mode === 'idb') await this.tx(['snapshots'], true, (t) => t.objectStore('snapshots').put(s));
    else this.mem.snapshots.set(s.id, s);
    const all = await this.snapshots(projectId);
    const extra = all.slice(LIMITS.snapshotsPerProject);
    if (extra.length) {
      if (this.mode === 'idb') await this.tx(['snapshots'], true, (t) => { extra.forEach((x) => t.objectStore('snapshots').delete(x.id)); });
      else extra.forEach((x) => this.mem.snapshots.delete(x.id));
      await this.gcBlobs();
    }
    return s;
  }

  async usage(): Promise<{ usage: number; quota: number } | null> {
    try { if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0 }; } } catch { /* unsupported */ }
    return null;
  }
  async persist(): Promise<boolean> {
    try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch { /* unsupported */ }
    return false;
  }
}

export const Store = new StoreImpl();
