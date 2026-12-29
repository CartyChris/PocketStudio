/* The whole studio in one ZIP, and back. No storage or screen code: the caller hands in what to read and where to write.
   Writing names every field that goes in (nothing is copied wholesale), so keys, tokens and access codes, which live
   elsewhere in localStorage, cannot come along. Reading trusts nothing: the file may have been edited or made by someone else. */
import type { ChatMessage, Project, Snapshot } from './store';
import { LIMITS, cleanPath, entrySize, isBin, mimeOf, type FileMap } from './paths';
import { sanitize, type Prefs } from './prefs';
import { blobCrc, crc32, readDirectory, readEntry, ZipWriter, type ZipEntry } from './ziplite';

export const BACKUP_VERSION = 1;
const MANIFEST = 'pocketstudio-backup.json';
const JSON_MAX = 256 * 1024 * 1024, TEXT_MAX = 64 * 1024 * 1024, UNPACKED_MAX = 4 * 1024 * 1024 * 1024;
const NOTE = 'A backup made by PocketStudio.\r\n\r\nTo bring everything back, open PocketStudio, go to Settings, Storage, and choose "Restore a backup".\r\nThe files of each project are in the folder projects, as normal files.\r\nAPI keys, access tokens and access codes are not in this file. Projects in Recently deleted are not either.\r\n';

type Inflate = (b: Uint8Array, size: number) => Uint8Array;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

/* ----- one set of rules for writing, reading and comparing ----- */
export function cleanChat(v: unknown): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of Array.isArray(v) ? v : []) {
    const o = obj(m); if (!o || !(o.role === 'user' || o.role === 'assistant' || o.role === 'system') || typeof o.content !== 'string') continue;
    const c: ChatMessage = { role: o.role as ChatMessage['role'], content: o.content as string, at: Number.isFinite(o.at) ? Number(o.at) : 0 };
    if (typeof o.model === 'string') c.model = o.model.slice(0, 200);
    if (typeof o.applied === 'string') c.applied = o.applied;
    if (typeof o.shot === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(o.shot)) c.shot = o.shot;     // never an address: opening the chat would call it
    out.push(c);
  }
  return out;
}
export function cleanKv(v: unknown): Record<string, string> {
  const out: Record<string, string> = {}; let total = 0;
  for (const [k, x] of Object.entries(obj(v) || {})) {
    if (typeof x !== 'string' || UNSAFE.has(k) || k.length > LIMITS.kvKeyLen || x.length > LIMITS.kvValLen || (total += k.length + x.length) > LIMITS.kvTotal) continue;
    out[k] = x;
  }
  return out;
}
export function cleanEmu(v: unknown): NonNullable<Project['emu']> {
  const out: NonNullable<Project['emu']> = {}, word = (x: unknown) => typeof x === 'string' && /^[\w.+-]{1,60}$/.test(x);
  for (const [path, x] of Object.entries(obj(v) || {}).slice(0, LIMITS.filesPerProject)) {
    const o = obj(x); if (!o || UNSAFE.has(path) || path.length > 240) continue;
    out[path] = { ...(word(o.system) ? { system: o.system as string } : {}), ...(word(o.core) ? { core: o.core as string } : {}), ...(typeof o.resume === 'boolean' ? { resume: o.resume } : {}), ...(typeof o.mods === 'boolean' ? { mods: o.mods } : {}) };
  }
  return out;
}
/** Preferences without the key-like and the browser-bound parts; sanitize() keeps known fields only. */
const cleanPrefs = (p: unknown): Prefs => ({ ...sanitize((obj(p) || {}) as Partial<Record<keyof Prefs, unknown>>), lastProject: '' });

/* ----- writing ----- */
export interface BackupInput {
  projects: Project[]; prefs: Prefs; checkpoints: boolean; now: number;
  snapshots(id: string): Promise<Snapshot[]>;
  blob(id: string): Promise<Blob | undefined>;
  deflate(b: Uint8Array): Uint8Array;
  onStep?(done: number, of: number, name: string): void | Promise<void>;
}
interface FileRef { path: string; at: string; bin?: true; mime?: string }

export async function writeBackup(o: BackupInput): Promise<{ zip: Blob; projects: number; checkpoints: number; missing: string[] }> {
  const zip = new ZipWriter(o.deflate, new Date(o.now)), enc = new TextEncoder(), sums: { path: string; size: number; crc: number }[] = [], missing: string[] = [];
  const add = async (path: string, body: Uint8Array | Blob) => { sums.push({ path, ...(await zip.add(path, body)) }); };
  const json = async (path: string, v: unknown) => {
    const b = enc.encode(JSON.stringify(v)); if (b.length > JSON_MAX) throw new Error('One project has too much chat or history for a backup (' + path + ').');
    await add(path, b);
  };
  let snaps = 0;
  await add('READ ME.txt', enc.encode(NOTE));
  await json('preferences.json', cleanPrefs(o.prefs));
  const list: { folder: string }[] = [];
  for (const [i, p] of o.projects.entries()) {
    await o.onStep?.(i, o.projects.length, p.name);
    const folder = 'projects/' + String(i + 1).padStart(3, '0') + '-' + (p.name.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40) || 'project') + '/';
    // The same text or file in the project and in thirty checkpoints is written once.
    const known = new Map<string, string>(); let older = 0;
    const put = async (files: FileMap, current: boolean): Promise<FileRef[]> => {
      const refs: FileRef[] = [];
      for (const [path, e] of Object.entries(files)) {
        const key = isBin(e) ? 'b' + e.id : 't' + e;
        let at = known.get(key);
        if (at === undefined) {
          const body = isBin(e) ? await o.blob(e.id) : enc.encode(e);
          if (!body) { if (current) missing.push(p.name + ': ' + path); continue; }
          at = current && cleanPath(path) === path ? 'files/' + path : 'older/' + ++older + (isBin(e) ? '.bin' : '.txt');
          await add(folder + at, body); known.set(key, at);
        }
        refs.push(isBin(e) ? { path, at, bin: true, mime: e.mime } : { path, at });
      }
      return refs;
    };
    const files = await put(p.files, true);
    await json(folder + 'project.json', { id: p.id, name: p.name, template: p.template, createdAt: p.createdAt, updatedAt: p.updatedAt, lastFile: p.lastFile, shared: p.shared, kv: cleanKv(p.kv), emu: cleanEmu(p.emu), chat: cleanChat(p.chat), files });
    if (o.checkpoints) {
      const out: { at: number; label: string; files: FileRef[] }[] = [];
      for (const s of await o.snapshots(p.id)) out.push({ at: s.at, label: s.label, files: await put(s.files, false) });
      if (out.length) await json(folder + 'checkpoints.json', out);
      snaps += out.length;
    }
    list.push({ folder });
  }
  await zip.add(MANIFEST, enc.encode(JSON.stringify({ app: 'PocketStudio', version: BACKUP_VERSION, createdAt: o.now, checkpoints: o.checkpoints, projects: list, files: sums })));
  return { zip: zip.finish(), projects: list.length, checkpoints: snaps, missing };
}

/* ----- reading ----- */
interface Body { path: string; entry: ZipEntry; bin: boolean; mime: string }
export interface BackupProject { meta: Pick<Project, 'id' | 'name' | 'template' | 'createdAt' | 'updatedAt' | 'lastFile' | 'shared'>; kv: Record<string, string>; emu: NonNullable<Project['emu']>; chat: ChatMessage[]; files: Body[]; checkpoints: { at: number; label: string; files: Body[] }[] }
export interface Backup { createdAt: number; prefs: Prefs; projects: BackupProject[]; /** Files left out because their name is not allowed. */ dropped: string[]; body(e: ZipEntry): Promise<Blob> }

/** Reads and checks the whole file. Nothing is written anywhere; anything wrong throws. */
export async function readBackup(file: Blob, inflate: Inflate, now: number, onStep?: (done: number, of: number) => void | Promise<void>): Promise<Backup> {
  const dir = await readDirectory(file), top = dir.get(MANIFEST);
  if (!top) throw new Error('This ZIP file is not a PocketStudio backup. To open it as a project, use "ZIP file" on the Projects screen.');
  const text = async (x: ZipEntry, max: number) => { if (x.size > max) throw new Error('A part of this backup is too large (' + x.name.slice(0, 80) + ').'); return new TextDecoder('utf-8', { fatal: true }).decode(await (await readEntry(file, x, inflate)).arrayBuffer()); };
  const parse = async (x: ZipEntry | undefined, what: string): Promise<unknown> => {
    if (!x) throw new Error('This backup is incomplete: ' + what + ' is missing.');
    try { return JSON.parse(await text(x, JSON_MAX)); } catch (e) { throw e instanceof SyntaxError || e instanceof TypeError ? new Error('This backup is damaged: ' + what + ' cannot be read.') : e; }
  };
  const m = obj(await parse(top, 'its list of contents'));
  if (!m || m.app !== 'PocketStudio' || !Array.isArray(m.files) || !Array.isArray(m.projects)) throw new Error('This ZIP file is not a PocketStudio backup.');
  if (!Number.isInteger(m.version) || Number(m.version) < 1) throw new Error('This backup is damaged: it has no version.');
  if (Number(m.version) > BACKUP_VERSION) throw new Error('This backup was made by a newer PocketStudio. Reload this page to update, then try again.');
  if (m.projects.length > LIMITS.projects) throw new Error('This backup lists more than ' + LIMITS.projects + ' projects.');
  // Every listed file: present, not too large, and its bytes as they were written.
  const good = new Map<string, ZipEntry>(); let unpacked = 0;
  for (const [i, f] of m.files.entries()) {
    const o = obj(f), x = o && typeof o.path === 'string' ? dir.get(o.path) : undefined;
    if (!o || !x) throw new Error('This backup is incomplete: ' + (str(o?.path, 80) || 'a file') + ' is missing.');
    if (o.size !== x.size || o.crc !== x.crc) throw new Error('This backup is damaged or was changed (' + x.name.slice(0, 80) + ').');
    if (x.size > LIMITS.binBytes || (x.method === 8 && (unpacked += x.size) > UNPACKED_MAX)) throw new Error('A part of this backup is too large (' + x.name.slice(0, 80) + ').');
    await readEntry(file, x, inflate);
    good.set(x.name, x);
    if (i % 20 === 0) await onStep?.(i, m.files.length);
  }
  const dropped: string[] = [];
  const time = (v: unknown, d: number) => (Number.isFinite(v) && Number(v) > 0 && Number(v) < now + 86400000 ? Number(v) : d);
  const refs = (v: unknown, folder: string, name: string): Body[] => {
    if (!Array.isArray(v)) throw new Error('This backup is damaged: the files of "' + name + '" are not listed.');
    if (v.length > LIMITS.filesPerProject) throw new Error('"' + name + '" in this backup has more than ' + LIMITS.filesPerProject + ' files.');
    const out: Body[] = [], seen = new Set<string>(); let bytes = 0;
    for (const f of v) {
      const o = obj(f), raw = str(o?.path, 1000), path = cleanPath(raw), entry = good.get(folder + str(o?.at, 1000));
      if (!o || !entry) throw new Error('This backup is damaged: a file of "' + name + '" is missing.');
      if (path !== raw || UNSAFE.has(path) || seen.has(path)) { dropped.push(name + ': ' + raw.slice(0, 80)); continue; }
      if (o.bin !== true && entry.size > TEXT_MAX) throw new Error('A part of this backup is too large (' + path + ').');
      if ((bytes += entry.size) > LIMITS.projectBytes) throw new Error('"' + name + '" in this backup is larger than 2 GB.');
      seen.add(path);
      out.push({ path, entry, bin: o.bin === true, mime: /^[\w.+-]{1,40}\/[\w.+-]{1,80}$/.test(str(o.mime, 200)) ? str(o.mime, 200) : mimeOf(path) });
    }
    return out;
  };
  const projects: BackupProject[] = [], ids = new Set<string>();
  for (const x of m.projects) {
    const folder = str(obj(x)?.folder, 300), p = obj(await parse(good.get(folder + 'project.json'), 'a project'));
    if (!p || !/^[\w-]{1,80}$/.test(str(p.id, 100)) || UNSAFE.has(String(p.id)) || ids.has(String(p.id))) throw new Error('This backup is damaged: a project has no valid id.');
    ids.add(String(p.id));
    const name = str(p.name, 60).replace(/[\u0000-\u001f\u007f]/g, ' ').trim() || 'Untitled', files = refs(p.files, folder, name), last = str(p.lastFile, 240);
    const cps = good.has(folder + 'checkpoints.json') ? await parse(good.get(folder + 'checkpoints.json'), 'the history of "' + name + '"') : [];
    projects.push({
      meta: { id: String(p.id), name, template: typeof p.template === 'string' ? p.template.slice(0, 80) : null, createdAt: time(p.createdAt, now), updatedAt: time(p.updatedAt, now), ...(files.some((f) => f.path === last) ? { lastFile: last } : {}), ...(p.shared === true ? { shared: true as const } : {}) },
      kv: cleanKv(p.kv), emu: cleanEmu(p.emu), chat: cleanChat(p.chat), files,
      checkpoints: (Array.isArray(cps) ? cps : []).slice(0, LIMITS.snapshotsPerProject).map((s) => ({ at: time(obj(s)?.at, now), label: str(obj(s)?.label, 120) || 'Checkpoint', files: refs(obj(s)?.files, folder, name) }))
    });
  }
  return { createdAt: time(m.createdAt, now), prefs: cleanPrefs(good.has('preferences.json') ? await parse(good.get('preferences.json'), 'the settings') : {}), projects, dropped: [...new Set(dropped)], body: (e) => readEntry(file, e, inflate) };
}

/* ----- bringing it in ----- */
export interface RestoreInto {
  projects(): Promise<Project[]>;                       // the projects here now (not the deleted ones)
  taken(id: string): Promise<boolean>;                  // also true for a project in Recently deleted
  blob(id: string): Promise<Blob | undefined>;
  putBlob(id: string, b: Blob): Promise<void>;
  dropBlobs(ids: string[]): Promise<void>;
  putProject(p: Project): Promise<unknown>;             // must refuse to replace one
  putCheckpoint(projectId: string, label: string, files: FileMap, at: number): Promise<unknown>;
  uid(): string;
  onStep?(done: number, of: number, name: string): void | Promise<void>;
}
export interface RestoreReport { added: string[]; copies: string[]; same: string[]; failed: { name: string; why: string }[]; checkpoints: number; lostCheckpoints: number }

/** Same files, chat, saves and emulator settings. The name may differ. */
async function sameAs(p: Project, b: BackupProject, blob: (id: string) => Promise<Blob | undefined>): Promise<boolean> {
  if (Object.keys(p.files).length !== b.files.length) return false;
  if (JSON.stringify([cleanKv(p.kv), cleanEmu(p.emu), cleanChat(p.chat)]) !== JSON.stringify([b.kv, b.emu, b.chat])) return false;
  for (const f of b.files) {
    const e = Object.prototype.hasOwnProperty.call(p.files, f.path) ? p.files[f.path] : undefined;
    if (e === undefined || isBin(e) !== f.bin || entrySize(e) !== f.entry.size) return false;
    if (isBin(e)) { const x = await blob(e.id); if (!x || (await blobCrc(x)) !== f.entry.crc) return false; }
    else if (crc32(new TextEncoder().encode(e)) !== f.entry.crc) return false;
  }
  return true;
}

/** Never changes a project that is already here: the same one is skipped, a different one with its id comes in as a copy. */
export async function restoreBackup(b: Backup, into: RestoreInto): Promise<RestoreReport> {
  const r: RestoreReport = { added: [], copies: [], same: [], failed: [], checkpoints: 0, lostCheckpoints: 0 };
  const here = await into.projects(), names = new Set(here.map((p) => p.name.toLowerCase()));
  let count = here.length;
  for (const [i, x] of b.projects.entries()) {
    await into.onStep?.(i, b.projects.length, x.meta.name);
    const twins = here.filter((p) => p.id === x.meta.id || p.origin === x.meta.id);
    let same = false; for (const t of twins) if (await sameAs(t, x, into.blob)) { same = true; break; }
    if (same) { r.same.push(x.meta.name); continue; }
    if (count >= LIMITS.projects) { r.failed.push({ name: x.meta.name, why: 'You have ' + LIMITS.projects + ' projects.' }); continue; }
    const taken = await into.taken(x.meta.id), id = taken ? into.uid() : x.meta.id, made = new Map<string, string>();
    let name = x.meta.name, n = 2; const stem = name.slice(0, 44);
    if (twins.length) name = stem + ' (from backup)';
    while (names.has(name.toLowerCase())) name = stem + (twins.length ? ' (from backup ' + n++ + ')' : ' ' + n++);
    const files = async (list: Body[]): Promise<FileMap> => {
      const out: FileMap = {};
      for (const f of list) {
        if (!f.bin) { out[f.path] = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await (await b.body(f.entry)).arrayBuffer()); continue; }
        const key = f.entry.name + '\n' + f.mime; let bid = made.get(key);
        if (!bid) { bid = into.uid(); const body = await b.body(f.entry); await into.putBlob(bid, body.slice(0, body.size, f.mime)); made.set(key, bid); }
        out[f.path] = { bin: true, id: bid, size: f.entry.size, mime: f.mime };
      }
      return out;
    };
    try {
      await into.putProject({ ...x.meta, id, name, files: await files(x.files), kv: x.kv, chat: x.chat, ...(Object.keys(x.emu).length ? { emu: x.emu } : {}), ...(id !== x.meta.id ? { origin: x.meta.id } : {}) });
    } catch (e) {
      await into.dropBlobs([...made.values()]).catch(() => {});
      r.failed.push({ name: x.meta.name, why: (e as Error).message });
      if ((e as { full?: boolean }).full) { for (const y of b.projects.slice(i + 1)) r.failed.push({ name: y.meta.name, why: 'Storage is full.' }); break; }
      continue;
    }
    names.add(name.toLowerCase()); count++;
    (twins.length ? r.copies : r.added).push(name);
    for (const c of [...x.checkpoints].sort((p, q) => p.at - q.at)) { try { await into.putCheckpoint(id, c.label, await files(c.files), c.at); r.checkpoints++; } catch { r.lostCheckpoints++; } }
  }
  return r;
}
