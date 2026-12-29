/* Studio actions: projects, files, saving, history, preview logs, dialogs. */
import { Store, uid, explain, type Project } from '../core/store';
import { revOf, saveIn, type ConflictError, type ConflictWhy } from '../core/safekeeping';
import type { TabMessage } from '../core/tabs';
import { ENTRY, LIMITS, cleanPath, isBin, projectBytes, sortPaths, mimeOf, type FileMap } from '../core/paths';
import { onto } from '../core/filetree';
import { loadPrefs, savePrefs, type Prefs } from '../core/prefs';
import { ARTIFACT } from '../core/env';
import { keepProjects } from '../core/browser';
import { applyTheme, themeById } from '../core/themes';
import { detectTarget } from '../preview/runtimes';
import { addLogs, type LogEntry } from '../preview/logs';
import { forgetThumbs } from '../preview/thumbs';
import { loadCore } from '../wasm/patch';
import { finishOAuth } from '../ai/openrouter';
import { houseInfo } from '../ai/house';
import { readyProviders } from '../ai/keys';
import { kindOf } from '../core/home';
import { providerById, type ProviderId } from '../ai/providers';
import type { TemplateDef } from '../templates/bundle.generated';
import { addFiles, download, fetchRepo, readZip, repoFolder, zipProject, type Incoming } from '../import/archive';
import { bus, get, set, type DialogReq, type Meta, type View } from './state';
import { forgetProjects } from './workspace';
import { loadBackupTimes } from './backup-times';

/* Fetched when first used. Every caller goes through these, so what was fetched once is also there without a connection. */
export const loadAgent = () => import('./agent');
export const loadTemplates = () => import('../templates/bundle.generated');

/* ----- toasts and dialogs ----- */
let toastId = 0;
export function toast(text: string, kind: '' | 'ok' | 'bad' = '', action?: { label: string; run: () => void }): void {
  const id = ++toastId;
  set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind, action }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'bad' ? 6500 : action ? 6000 : 3200);
}
export function dismissToast(id: number): void { set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })); }

function dialog(req: Omit<DialogReq, 'resolve'>): Promise<string | boolean | null> {
  return new Promise((resolve) => set({ dialog: { ...req, resolve: (v) => { set({ dialog: null }); resolve(v); } } }));
}
export async function ask(title: string, label: string, value = '', opts: Partial<DialogReq['input']> & { message?: string; ok?: string } = {}): Promise<string | null> {
  const v = await dialog({ title, message: opts.message, ok: opts.ok || 'OK', input: { label, value, placeholder: opts.placeholder, multiline: opts.multiline, type: opts.type } });
  return typeof v === 'string' ? v : null;
}
export async function confirm(title: string, message: string, ok = 'OK', danger = false, careful = false): Promise<boolean> {
  return (await dialog({ title, message, ok, danger, careful })) === true;
}

/* ----- prefs, theme, view ----- */
/** A sensible first model for a provider: the built-in AI prefers a strong free coding model. */
export async function defaultModel(id: ProviderId): Promise<string> {
  if (id !== 'house' && id !== 'anthropic' && id !== 'openai') return providerById(id)?.defaultModel || DEFAULT_MODEL;
  const { modelsFor, liveDefault } = await import('../ai/client');
  if (id === 'house') {
    const h = await houseInfo();
    if (h.models[0]) return h.models[0];
    const free = (await modelsFor('house').catch(() => [])).map((m) => m.id).filter((m) => m.endsWith(':free'));
    return free.find((m) => /qwen.*coder|gpt-oss-120b|deepseek|kimi|glm|llama-3\.3-70b/i.test(m)) || free[0] || 'cognitivecomputations/dolphin-mistral-24b-venice-edition:free';
  }
  return liveDefault(id);
}
const DEFAULT_MODEL = '~anthropic/claude-sonnet-latest';

/** Which AI providers this browser can use; keeps the chosen one if it still works, else picks one that does. */
export async function refreshAI(prefer: ProviderId | null = null): Promise<void> {
  const h = await houseInfo();
  const ready = readyProviders(h.enabled);
  let cur = prefer && ready.includes(prefer) ? prefer : get().prefs.aiProvider;
  if (!ready.includes(cur)) cur = ready.find((id) => id !== 'house') ?? ready[0] ?? cur;
  if (cur !== get().prefs.aiProvider) setPrefs({ aiProvider: cur, aiModel: await defaultModel(cur) });
  set({ houseOn: h.enabled, aiReady: ready, aiConnected: ready.includes(cur) });
}
/** Switches provider (and model). */
export async function switchProvider(id: ProviderId, model?: string): Promise<void> {
  setPrefs({ aiProvider: id, aiModel: model || (id === get().prefs.aiProvider ? get().prefs.aiModel : await defaultModel(id)) });
  await refreshAI(id);
}

export function setPrefs(p: Partial<Prefs>): void {
  const prefs = { ...get().prefs, ...p };
  set({ prefs });
  if (!savePrefs(prefs)) toast('Settings could not be saved in this browser.', 'bad');
  if ('theme' in p || 'accent' in p) applyTheme(themeById(prefs.theme), prefs.accent);
  applyRootPrefs(prefs);
}
function applyRootPrefs(prefs: Prefs): void {
  const st = document.documentElement.style;
  st.setProperty('--ui-fs', prefs.uiSize + 'px');
  st.setProperty('--ed-fs', prefs.edSize + 'px');
  document.documentElement.dataset.density = prefs.density;
}
export function setView(view: View): void {
  if (get().view === view) return;
  if (view !== 'code' && view !== 'preview') flushSave();
  set({ view, sheet: null });
}

/* ----- boot ----- */
export async function init(): Promise<void> {
  const { prefs } = loadPrefs();
  applyTheme(themeById(prefs.theme), prefs.accent);
  applyRootPrefs(prefs);
  set({ prefs, isolated: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated });
  loadBackupTimes();
  Store.onOther = heard;
  Store.holds = () => { const p = get().project; return p ? [p.files] : []; };
  const mode = await Store.init();
  set({ storeMode: mode, storeNote: Store.lastError });
  Store.purgeExpired().catch(() => 0).then(() => Store.gcBlobs()).catch(() => {});
  loadCore().then((engine) => set({ engine }));
  const oauth = await finishOAuth();
  await refreshAI(oauth?.ok ? 'openrouter' : null);
  if (oauth) toast(oauth.ok ? 'OpenRouter connected. Describe an app to build.' : oauth.error || 'Sign-in failed.', oauth.ok ? 'ok' : 'bad');
  await refreshList();
  const last = prefs.lastProject && get().projects.find((p) => p.id === prefs.lastProject);
  if (last) await openProject(last.id, oauth?.ok ? 'ai' : 'code');
  else if (oauth?.ok) set({ view: 'ai' });
  set({ boot: 'ready' });
  if (get().projects.length) protect();
  addEventListener('pagehide', () => {
    const { project: p, save, conflict } = get(); if (!p || (save === 'saved' && !saving) || conflict) return;
    const was = p.updatedAt, busy = saving; void flushSave(); if (busy) p.updatedAt = Date.now();
    Store.leave(p, base.get(p.id) ?? 0, was);
  });
  addEventListener('pageshow', (e) => { const p = get().project; if (e.persisted && p) void flushSave().then((ok) => (ok ? Store.pickUp(p.id) : undefined)).catch(() => {}); });      // the page lived on after all
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); else void catchUp(); });
  addEventListener('beforeunload', (e) => {
    if (get().prefs.warnLeave && (get().save !== 'saved' || get().ai.busy)) e.preventDefault();
    void flushSave();      // now, not only at pagehide: a save reads the stored revision first, which takes a moment
  });
}

/* ----- projects ----- */
function metaOf(p: Project): Meta {
  const target = detectTarget(p.files);
  return { id: p.id, name: p.name, template: p.template, updatedAt: p.updatedAt, files: Object.keys(p.files).length, bytes: projectBytes(p.files), entry: target.why, createdAt: p.createdAt, deletedAt: p.deletedAt, ...kindOf(p.files, target) };
}
export async function refreshList(): Promise<void> {
  try { const { live, trash } = await Store.shelves(); set({ projects: live.map(metaOf), trash: trash.map(metaOf) }); }
  catch (e) { toast('Could not read projects: ' + explain(e), 'bad'); }
}
const TOLD = 'pforge.weekclear.told';
let asked = false;
/** Once a visit, when there is something to lose: asks the browser to keep it (lib/core/browser.ts). */
function protect(): void {
  if (asked || ARTIFACT || get().storeMode !== 'idb') return;
  asked = true;
  let told = false; try { told = localStorage.getItem(TOLD) === '1'; } catch { /* storage blocked */ }
  void keepProjects({
    ua: navigator.userAgent, told, installed: matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
    persisted: () => Store.persisted(), persist: () => Store.persist(),
    tell: () => { try { localStorage.setItem(TOLD, '1'); } catch { /* it says so again next time */ } toast('This browser can clear your projects when you have not been here for a week. A backup keeps them safe.', '', { label: 'Back up', run: () => setView('settings') }); }
  });
}
/** The stored revision this tab's copy of a project started from. A save is refused when the stored one is newer. */
const base = new Map<string, number>();
const CLOSED = { project: null, file: null, save: 'saved', saveErr: null, conflict: null } as const;

/** Saves the open project before something else takes its place. False: it could not be saved and the person stays. */
export async function safeToLeave(): Promise<boolean> {
  if (await flushSave()) return true;
  if (get().conflict) { set({ sheet: 'conflict' }); return false; }
  if (!(await confirm('Leave without saving?', 'The latest changes in "' + (get().project?.name || '') + '" could not be saved. Cancel and download a ZIP to keep them.', 'Leave without saving', true, true))) return false;
  set(CLOSED);
  return true;
}
/** Where a project opens. A function is asked at the last moment. */
type Where = View | (() => View);
/** Opens on `view`, unless the person went elsewhere while the files were on their way: then they stay there. */
const unlessMoved = (view: View): Where => { const from = get().view; return () => (get().view === from ? view : get().view); };
export async function openProject(id: string, where: Where = 'code'): Promise<boolean> {
  const at = () => (typeof where === 'function' ? where() : where);
  // Open already: never read again from storage. That would drop unsaved work, what an AI at work writes meanwhile, and changes waiting for review.
  if (get().project?.id === id) {
    await flushSave(); const view = at(); set({ view }); if (view === 'preview') bus.emit('run', { reason: 'open' });
    return true;
  }
  if (!(await safeToLeave())) return false;
  await Store.pickUp(id).catch(() => {});
  const p = await Store.get(id).catch(() => undefined);
  if (!p || p.deletedAt) { toast('That project could not be opened.', 'bad'); void refreshList(); return false; }
  if (get().save !== 'saved' && !(await safeToLeave())) return false;           // the AI or a running game wrote something while this one was read
  const target = detectTarget(p.files);
  // ROM projects open on the game's code rather than on rom.json.
  const romCode = target.path === 'rom.json' ? ['main.c', 'main.asm'].find((f) => typeof p.files[f] === 'string') : undefined;
  const file = p.lastFile && p.files[p.lastFile] !== undefined ? p.lastFile : romCode || (typeof p.files[target.path] === 'string' ? target.path : sortPaths(Object.keys(p.files)).find((f) => typeof p.files[f] === 'string') || null);
  base.set(id, revOf(p)); const view = at();
  set((s) => ({ project: p, file, rev: s.rev + 1, logs: [], errorsSinceRun: 0, rtErr: null, picked: null, page: '', patch: '', save: 'saved', saveErr: null, conflict: null, view, ai: { ...s.ai, proposal: null, stream: '', error: null } }));
  setPrefs({ lastProject: id });
  bus.emit('files', {});
  if (view === 'preview' || (get().prefs.autoRun && view === 'code')) bus.emit('run', { reason: 'open' });
  return true;
}

async function uniqueName(name: string): Promise<string> {
  const names = new Set(get().projects.map((p) => p.name.toLowerCase()));
  let n = name.trim().slice(0, 60) || 'Untitled', i = 2;
  const base = n;
  while (names.has(n.toLowerCase())) n = base + ' ' + i++;
  return n;
}
export async function createProject(name: string, files: FileMap, template: string | null, view: Where = 'code', more: Partial<Pick<Project, 'chat' | 'kv' | 'emu' | 'lastFile' | 'shared'>> = {}): Promise<Project | null> {
  if (get().projects.length >= LIMITS.projects) { toast('You have ' + LIMITS.projects + ' projects. Delete some first.', 'bad'); return null; }
  if (!(await safeToLeave())) return null;
  const now = Date.now();
  const p: Project = { id: uid(), name: await uniqueName(name), template, createdAt: now, updatedAt: now, files, kv: {}, chat: [], ...more };
  try { await Store.put(p, null); } catch (e) { toast('Could not create the project: ' + explain(e), 'bad'); return null; }
  await refreshList();
  await openProject(p.id, view);
  protect();
  return p;
}
export async function templateFiles(t: TemplateDef): Promise<FileMap> {
  const files: FileMap = {};
  for (const [path, body] of Object.entries(t.files)) {
    if (typeof body === 'string') { files[path] = body; continue; }
    const bytes = Uint8Array.from(atob(body.b64), (c) => c.charCodeAt(0)), id = uid(), mime = mimeOf(path);
    await Store.putBlob(id, new Blob([bytes], { type: mime }));
    files[path] = { bin: true, id, size: bytes.length, mime };
  }
  return files;
}
let opening = false;
export async function createFromTemplate(id: string, name?: string): Promise<void> {
  if (opening) return;                                       // a second tap while the files are on their way
  const where = unlessMoved(id === 'blank' ? 'code' : 'preview');
  opening = true; const slow = setTimeout(() => toast('Getting the template…'), 500), all = await loadTemplates().catch(() => null);
  opening = false; clearTimeout(slow);
  if (!all) { toast('The templates could not be loaded. Check the connection and try again.', 'bad'); return; }
  const t = all.TEMPLATES.find((x) => x.id === id);
  if (!t) return;
  const files = await templateFiles(t).catch((e) => { toast('Could not create the project: ' + explain(e), 'bad'); return null; });
  const p = files && await createProject(name || t.name, files, t.name, where);
  if (p && id !== 'blank') bus.emit('run', { reason: 'template' });
}
/** A new project from one of the console example games (vendor/starters). */
export async function createFromStarter(system: string, game: string): Promise<void> {
  const where = unlessMoved('preview'), { starterFiles } = await import('./starters'), { game: g, files } = await starterFiles(system, game);
  const def = { files } as unknown as TemplateDef, p = await createProject(g.title, await templateFiles(def), system + '/' + game, where);
  if (p) bus.emit('run', { reason: 'template' });
}
export async function renameProject(id: string, name: string): Promise<void> {
  const cur = get().projects.find((p) => p.id === id); if (!cur || !name.trim() || name.trim() === cur.name) return;
  const to = name.trim().slice(0, 60);
  if (get().project?.id === id) { set((s) => ({ project: { ...s.project!, name: to } })); markDirty(); await flushSave(); }
  else {
    try { const p = await Store.get(id); if (p && !p.deletedAt) await Store.put({ ...p, name: to }, revOf(p)); }
    catch (e) { toast('Could not rename: ' + explain(e), 'bad'); }
  }
  await refreshList();
}
/** A full copy: files, chat, saves and emulator settings. Checkpoints stay with the original. */
export async function duplicateProject(id: string): Promise<void> {
  if (!(await safeToLeave())) return;
  const p = await Store.get(id); if (!p) return;
  if (!(await createProject(p.name.slice(0, 50) + ' copy', { ...p.files }, p.template, 'projects', { chat: p.chat || [], kv: p.kv || {}, emu: p.emu, lastFile: p.lastFile, shared: p.shared }))) return;
  set({ view: 'projects' });
  toast('Duplicated.', 'ok');
}

/* ----- recently deleted ----- */
export async function deleteProject(id: string): Promise<void> {
  const cur = get().projects.find((p) => p.id === id); if (!cur) return;
  const open = get().project?.id === id;
  if (open && !(await safeToLeave())) return;
  try { await Store.del(id); }
  catch (e) {
    if (!(e as { full?: boolean }).full) { toast('Could not delete: ' + explain(e), 'bad'); return; }
    if (!(await confirm('Delete "' + cur.name + '" for good?', 'Storage is full, so it cannot be kept in Recently deleted. This cannot be undone.', 'Delete for good', true, true))) return;
    try { await Store.purge([id], true); } catch (x) { toast('Could not delete: ' + explain(x), 'bad'); return; }
    if (open) set(CLOSED);
    await refreshList(); toast('Deleted for good.'); return;
  }
  if (open) set(CLOSED);
  await refreshList();
  toast('Moved "' + cur.name + '" to Recently deleted.', '', { label: 'Undo', run: () => { void restoreProject(id, open); } });
}
export async function restoreProject(id: string, open = false): Promise<void> {
  let p: Project | null = null;
  try { p = await Store.restore(id); } catch (e) { toast('Could not restore: ' + explain(e), 'bad'); return; }
  await refreshList();
  if (!p) { toast('That project is no longer in Recently deleted.', 'bad'); return; }
  toast('"' + p.name + '" is back.', 'ok');
  if (open && !get().project) await openProject(id, get().view);
}
/** Removes projects in Recently deleted for good, after asking. */
export async function emptyTrash(only?: string): Promise<void> {
  const list = get().trash.filter((p) => !only || p.id === only); if (!list.length) return;
  const one = list.length === 1;
  if (!(await confirm(one ? 'Delete "' + list[0].name + '" for good?' : 'Delete ' + list.length + ' projects for good?', (one ? 'Its' : 'Their') + ' files and checkpoints are removed from this browser. This cannot be undone.', 'Delete for good', true, true))) return;
  try { const freed = await Store.purge(list.map((p) => p.id)); toast(freed < 0 ? 'Deleted. The space is freed the next time PocketStudio opens in a single tab.' : 'Deleted for good.'); }
  catch (e) { toast('Could not delete: ' + explain(e), 'bad'); }
  await refreshList();
  if (get().saveErr) await flushSave();
}
export async function deleteEverything(): Promise<void> {
  if (!(await confirm('Delete everything?', 'All projects, files and history in this browser will be removed, Recently deleted too. This cannot be undone.', 'Delete everything', true, true))) return;
  try { await Store.clearAll(); } catch (e) { toast('Could not delete: ' + explain(e), 'bad'); return; }
  // Pictures of projects, unsaved drawings and tunes, and where projects were saved on GitHub are kept outside the project store.
  forgetProjects(); await forgetThumbs();
  for (const k of ['pf.level.draft', 'pf.tune.draft', 'pforge.gh.saves']) try { localStorage.removeItem(k); } catch { /* storage off */ }
  set(CLOSED); await refreshList(); toast('All local data deleted.');
}

/* ----- saving ----- */
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let waiting = 0;                                          // since when a change has not been saved
let saving: Promise<boolean> | null = null;                // the last write that was started
export function markDirty(): void {
  set((s) => ({ save: 'pending', rev: s.rev + 1 }));
  if (saveTimer) clearTimeout(saveTimer); else waiting = Date.now();
  saveTimer = setTimeout(() => { saveTimer = null; flushSave(); }, saveIn(waiting, Date.now()));
}
export function flushSave(): Promise<boolean> {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  const { project: p, save, conflict } = get();
  if (!p || save === 'saved') return saving || Promise.resolve(true);
  if (save === 'saving' && saving) return saving;
  if (conflict) { set({ save: 'error' }); return Promise.resolve(false); }      // waits for the person's choice
  set({ save: 'saving' });
  // Started right here, not a moment later: the page may be closing. A second save waits for the first, or it would look like another tab's.
  const job: Promise<boolean> = saving ? saving.then(() => write(p)) : write(p);
  saving = job; void job.then(() => { if (saving === job) saving = null; });
  return job;
}
async function write(asked: Project): Promise<boolean> {
  const now = get().project, p = now?.id === asked.id ? now : asked, here = () => get().project?.id === p.id;
  p.updatedAt = Date.now();
  try {
    base.set(p.id, revOf(await Store.put(p, base.get(p.id) ?? 0)));
    if (here()) set((s) => ({ saveErr: null, ...(s.save === 'saving' ? { save: 'saved' as const } : {}) }));
    const m = metaOf(p); set((s) => ({ projects: [m, ...s.projects.filter((x) => x.id !== m.id)] }));
    return true;
  } catch (e) {
    if ((e as Error).name === 'ConflictError' && here()) clash((e as ConflictError).why);
    else {
      if (!here() || !get().saveErr) toast('Could not save: ' + explain(e), 'bad');
      if (here()) set({ save: 'error', saveErr: { text: explain(e), full: (e as { full?: boolean }).full === true } });
    }
    return false;
  }
}

/* ----- the same project in two tabs ----- */
function clash(why: ConflictWhy): void { set({ conflict: why, save: 'error', ...(get().ai.busy ? {} : { sheet: 'conflict' }) }); }
let listTimer: ReturnType<typeof setTimeout> | undefined;
function heard(m: TabMessage): void {
  clearTimeout(listTimer); listTimer = setTimeout(() => { void refreshList(); }, 250);
  if (m.type === 'cleared' || m.id === get().project?.id) void catchUp();
}
/** The open project may have changed in another tab. Without changes here the newer version is shown; with changes the person chooses.
    While the AI works here nothing is swapped under it: its next save finds the difference. */
async function catchUp(): Promise<void> {
  const p = get().project; if (!p || get().conflict || get().ai.busy) return;
  if (saving) await saving;
  const s = await Store.get(p.id).catch(() => null);
  if (s === null || get().project?.id !== p.id || get().conflict || get().ai.busy) return;
  if (s && !s.deletedAt && revOf(s) <= (base.get(p.id) ?? 0)) return;
  if (get().save !== 'saved') { await flushSave(); return; }                    // refused by the store, which asks the person
  if (s && !s.deletedAt) { showNewer(s); return; }
  set({ ...CLOSED, view: 'projects', sheet: null });
  toast('"' + p.name + '" was deleted in another tab.', '', s ? { label: 'Restore', run: () => { void restoreProject(p.id, true); } } : undefined);
}
/** Shows a newer version of the open project; the open file, and the cursor in it, stay when the file still exists. */
function showNewer(p: Project): void {
  base.set(p.id, revOf(p));
  const f = get().file, file = f && p.files[f] !== undefined ? f : sortPaths(Object.keys(p.files)).find((k) => typeof p.files[k] === 'string') || null;
  set((s) => ({ project: p, file, rev: s.rev + 1, save: 'saved', saveErr: null, conflict: null }));
  bus.emit('files', {});
  // A running preview writes its saves on top of what it was started with: give it the newer ones, so it adds to them instead.
  void import('@/components/PreviewPane').then((m) => { const h = m.previewHost(); if (h && get().project?.id === p.id) h.kv = { ...p.kv }; }).catch(() => {});
}
/** The person's choice after a clash. 'both': this tab's version becomes a project of its own. The version that gives way is always
    kept as a checkpoint first; if that cannot be saved, nothing changes. */
export async function settle(how: 'both' | 'mine' | 'theirs'): Promise<void> {
  const p = get().project; if (!p || !get().conflict || get().ai.busy) return;
  const rev = get().rev;
  try {
    let stored = await Store.get(p.id);
    if (how === 'theirs') {
      if (!stored && !(await confirm('Close without keeping your changes?', 'This project was deleted for good in another tab. What you have here is the only copy.', 'Close it', true, true))) return;
      if (stored) await Store.addSnapshot(p.id, 'This tab\'s version', p.files);
      if (stored && !stored.deletedAt) showNewer(stored); else set({ ...CLOSED, view: 'projects' });
      set({ sheet: null }); await refreshList();
      toast(stored?.deletedAt ? 'It stays in Recently deleted, with your version as a checkpoint.' : stored ? 'Showing the other tab\'s version. Yours is in History.' : 'Closed.');
      return;
    }
    // After "Delete everything" in the other tab the files' data is gone too; what this tab still has in memory goes back.
    if (!stored) for (const e of Object.values(p.files)) if (isBin(e)) { const b = await Store.getBlob(e.id); if (b) await Store.putBlob(e.id, b); }
    let mine: Project = p, from: number | null = null;
    if (how === 'both') mine = { ...p, id: uid(), name: await uniqueName(p.name.slice(0, 45) + ' (this tab)'), createdAt: Date.now() };
    else if (stored) {
      await Store.addSnapshot(p.id, 'The other tab\'s version', stored.files);
      if (stored.deletedAt) stored = (await Store.restore(p.id)) || stored;
      from = revOf(stored);
    }
    mine.updatedAt = Date.now();
    base.set(mine.id, revOf(await Store.put(mine, from)));
    set((s) => ({ project: { ...s.project!, id: mine.id, name: mine.name }, save: 'saved', saveErr: null, conflict: null, sheet: null }));
    if (get().rev !== rev) markDirty();                                         // the running game saved something meanwhile
    setPrefs({ lastProject: mine.id });
    await refreshList();
    toast(how === 'both' ? 'Both kept. You are now in "' + mine.name + '".' : 'Your version is saved.' + (stored ? ' The other one is in History.' : ''), 'ok');
  } catch (e) { toast((e as Error).name === 'ConflictError' ? 'The other tab saved again just now. Please choose once more.' : 'That did not work, and nothing was changed: ' + explain(e), 'bad'); }
}

/* ----- files ----- */
/** Called by the editor on every change (no bus event: the editor already has the text). */
export function setFileText(path: string, text: string): void {
  const p = get().project; if (!p || typeof p.files[path] !== 'string') return;
  p.files[path] = text;
  markDirty();
  if (get().rtErr?.path === path) set({ rtErr: null });
}
/** Replaces the whole file map (AI apply, restore, imports) and tells the editor. */
export function replaceFiles(files: FileMap, focus?: string): void {
  const p = get().project; if (!p) return;
  p.files = files;
  let file = get().file;
  if (focus && files[focus] !== undefined) file = focus;
  if (!file || files[file] === undefined) file = sortPaths(Object.keys(files)).find((f) => typeof files[f] === 'string') || null;
  set({ file, project: { ...p } });
  markDirty();
  bus.emit('files', {});
}
export function openFile(path: string, view?: View): void {
  const p = get().project; if (!p || p.files[path] === undefined) return;
  if (view === 'code' && /\.level\.json$/i.test(path)) { set({ sheet: 'level', level: path }); return; }      // Level Studio has a button for the text
  p.lastFile = path;
  set({ file: path, sheet: null, ...(view ? { view } : {}) });
}
export async function newFile(dir = ''): Promise<void> {
  const p = get().project; if (!p) return;
  const raw = await ask('New file', 'File name (folders allowed, e.g. src/game.ts)', dir, { ok: 'Create', placeholder: 'script.js' });
  if (raw == null) return;
  const path = cleanPath(raw);
  if (!path) { toast('That file name is not allowed.', 'bad'); return; }
  if (get().project?.files[path] !== undefined) { openFile(path, 'code'); return; }
  if (get().project?.id !== p.id) return;
  replaceFiles({ ...get().project!.files, [path]: '' }, path);      // read again: an AI at work replaces the list while the question is open
  set({ view: 'code' });
}
export async function renameFile(path: string): Promise<void> {
  const p = get().project; if (!p || p.files[path] === undefined) return;
  const raw = await ask('Rename or move', 'New path', path, { ok: 'Rename' });
  if (raw == null) return;
  const to = cleanPath(raw);
  if (!to) { toast('That file name is not allowed.', 'bad'); return; }
  if (to === path) return;
  if (p.files[to] !== undefined && !(await confirm('Replace ' + to + '?', 'A file with that name exists. You can bring it back from History.', 'Replace', true) && await secure('Before replacing ' + to))) return;
  await (await import('./files')).applyMoves({ moves: [[path, to]], taken: [] });      // also offers to update references to it
}
export async function deleteFile(path: string): Promise<void> {
  const p = get().project; if (!p || p.files[path] === undefined) return;
  if (!(await confirm('Delete ' + path + '?', 'You can bring it back from History.', 'Delete', true))) return;
  if (!(await secure('Before deleting ' + path))) return;
  if (get().project?.id !== p.id) return;
  const next = { ...get().project!.files }; delete next[path];
  replaceFiles(next);
}
export async function importInto(incoming: Incoming[], prefix = '', label = 'Import'): Promise<number> {
  const p = get().project; if (!p) return 0;
  if (Object.keys(p.files).length && !(await secure('Before ' + label.toLowerCase()))) return 0;
  const before = { ...(get().project?.id === p.id ? get().project! : p).files };
  const r = await addFiles(before, incoming, prefix).catch((e) => { toast(label + ' stopped: ' + explain(e), 'bad'); return null; });
  if (!r) return 0;
  // Storing large files takes a while. What the editor or the AI wrote meanwhile stays, and nothing lands in a project opened since.
  if (get().project?.id !== p.id) { toast('Another project was opened, so nothing was added.', 'bad'); return 0; }
  const files = onto(get().project!.files, before, r.files);
  if (projectBytes(files) > LIMITS.projectBytes) { toast('That would make the project larger than 2 GB.', 'bad'); return 0; }
  replaceFiles(files);
  toast(label + ': ' + r.added + ' file' + (r.added === 1 ? '' : 's') + (r.skipped.length ? ', ' + r.skipped.length + ' skipped' : ''), r.skipped.length ? '' : 'ok');
  if (r.skipped.length) console.warn('Skipped files:', r.skipped);
  return r.added;
}
export async function newProjectFromIncoming(name: string, incoming: Incoming[], template: string): Promise<void> {
  const r = await addFiles({}, incoming).catch((e) => { toast('Import stopped: ' + explain(e), 'bad'); return null; });
  if (!r) return;
  if (!r.added) { toast('No usable files found.', 'bad'); return; }
  const p = await createProject(name, r.files, template, 'preview');
  if (p) { bus.emit('run', { reason: 'import' }); toast('Imported ' + r.added + ' files' + (r.skipped.length ? ' (' + r.skipped.length + ' skipped)' : '') + '.', 'ok'); }
}
/** A project from a link, after the person said yes. It opens on its code and is never started by itself (`shared`). */
export async function openShared(name: string, incoming: Incoming[]): Promise<boolean> {
  const r = await addFiles({}, incoming).catch((e) => { toast('Could not open the project: ' + explain(e), 'bad'); return null; });
  if (!r?.added || !(await createProject(name, r.files, 'Shared link', 'projects', { shared: true }))) return false;
  set({ view: 'code', sheet: null });
  toast('Opened as a new project. Press Run when you are ready.', 'ok');
  return true;
}
export async function importZipFile(file: File, intoCurrent = false): Promise<void> {
  try {
    const incoming = await readZip(new Uint8Array(await file.arrayBuffer()));
    if (intoCurrent && get().project) await importInto(incoming, '', 'ZIP import');
    else await newProjectFromIncoming(file.name.replace(/\.zip$/i, ''), incoming, 'ZIP');
  } catch (e) { toast((e as Error).message, 'bad'); }
}
export async function importRepos(specs: string[], token: string | null, onStatus: (s: string) => void, intoCurrent = false): Promise<boolean> {
  const all: Incoming[] = [], target = get().project?.id;
  let name = '';
  for (const spec of specs) {
    onStatus('Downloading ' + spec + '…');
    try {
      const r = await fetchRepo(spec, token, (l, t) => onStatus('Downloading ' + spec + ' · ' + (t ? Math.round((100 * l) / t) + '%' : (l / 1048576).toFixed(1) + ' MB')));
      const folder = specs.length > 1 ? repoFolder(r.repo) + '/' : '';
      r.files.forEach((f) => all.push({ path: folder + f.path, bytes: f.bytes }));
      name ||= repoFolder(r.repo);
    } catch (e) { toast(spec + ': ' + (e as Error).message, 'bad'); return false; }
  }
  onStatus('Unpacking ' + all.length + ' files…');
  if (intoCurrent && get().project?.id !== target) { toast('Another project was opened during the download, so nothing was added. Import it again from the project it is for.', 'bad'); return false; }
  if (intoCurrent && target) await importInto(all, '', 'GitHub import');
  else await newProjectFromIncoming(specs.length > 1 ? name + ' + ' + (specs.length - 1) : name, all, 'GitHub');
  return true;
}
export async function exportZip(): Promise<void> {
  const p = get().project; if (!p) return;
  await flushSave();
  let lost = 0;
  try {
    download(await zipProject(p.files, async (id) => { const b = await Store.getBlob(id); if (!b) lost++; return b; }), safeName(p.name) + '.zip');
    if (lost) toast(lost + ' file' + (lost === 1 ? ' has' : 's have') + ' no stored data and could not be included.', 'bad');
  }
  catch (e) { toast('Export failed: ' + (e as Error).message, 'bad'); }
}
export const safeName = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';

/* ----- history (checkpoints) ----- */
export async function checkpoint(label: string): Promise<boolean> {
  const p = get().project; if (!p) return false;
  try { await Store.addSnapshot(p.id, label, p.files); return true; } catch (e) { toast('Could not save a checkpoint: ' + explain(e), 'bad'); return false; }
}
/** The checkpoint before a step that replaces or removes files. If it cannot be saved, the step goes on only when the person says so. */
export async function secure(label: string): Promise<boolean> {
  const p = get().project; if (!p) return false;
  try { await Store.addSnapshot(p.id, label, p.files); return true; }
  catch (e) { return confirm('No checkpoint could be saved', explain(e) + ' Without a checkpoint you cannot undo this step from History.', 'Go on without one', true, true); }
}
export async function restoreSnapshot(id: string): Promise<void> {
  const p = get().project; if (!p) return;
  const snap = (await Store.snapshots(p.id)).find((s) => s.id === id);
  if (!snap) return;
  if (!(await confirm('Restore this version?', '"' + snap.label + '" from ' + new Date(snap.at).toLocaleString() + '. Your current files are saved as a checkpoint first, so you can undo this.', 'Restore'))) return;
  if (!(await secure('Before restoring "' + snap.label.slice(0, 50) + '"'))) return;
  replaceFiles({ ...snap.files });
  await flushSave();
  bus.emit('run', { reason: 'restore' });
  toast('Restored.', 'ok');
}

/* ----- preview logs ----- */
export function pushLogs(list: LogEntry[]): void {
  if (list.length) set((s) => ({ logs: addLogs(s.logs, list), errorsSinceRun: s.errorsSinceRun + list.reduce((n, e) => n + (e.level === 'error' ? e.n || 1 : 0), 0) }));
}
export const pushLog = (e: LogEntry): void => pushLogs([e]);
export function clearLogs(): void { set({ logs: [], errorsSinceRun: 0 }); }
export function run(): void { flushSave(); bus.emit('run', { reason: 'user' }); }
export function reveal(path: string, line: number, col: number, message?: string, len = 0): void {
  const p = get().project;
  if (!p || typeof p.files[path] !== 'string') return;
  set({ view: 'code', file: path, rtErr: message ? { path, line, col, message } : get().rtErr });
  bus.emit('reveal', { path, line, col, len });
}
export function recentErrors(): string[] {
  return get().logs.filter((l) => l.level === 'error').slice(-10).map((l) => (l.loc ? l.loc.file + ':' + l.loc.line + ' ' : '') + l.text.slice(0, 600));
}
export function isTextFile(files: FileMap, path: string | null): boolean { return !!path && typeof files[path] === 'string' && !isBin(files[path]); }
export { ENTRY };
