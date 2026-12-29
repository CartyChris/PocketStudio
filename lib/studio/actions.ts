/* Studio actions: projects, files, saving, history, preview logs, dialogs. */
import { Store, uid, explain, type Project } from '../core/store';
import { ENTRY, LIMITS, cleanPath, isBin, projectBytes, sortPaths, mimeOf, type FileMap } from '../core/paths';
import { loadPrefs, savePrefs, type Prefs } from '../core/prefs';
import { applyTheme, themeById } from '../core/themes';
import { detectTarget } from '../preview/runtimes';
import type { LogEntry } from '../preview/host';
import { loadCore } from '../wasm/patch';
import { finishOAuth } from '../ai/openrouter';
import { houseInfo, modelsFor } from '../ai/client';
import { readyProviders } from '../ai/keys';
import { providerById, type ProviderId } from '../ai/providers';
import { TEMPLATES, type TemplateDef } from '../templates/bundle.generated';
import { addFiles, download, fetchRepo, readZip, repoFolder, zipProject, type Incoming } from '../import/archive';
import { bus, get, set, type DialogReq, type Meta, type View } from './state';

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
export async function confirm(title: string, message: string, ok = 'OK', danger = false): Promise<boolean> {
  return (await dialog({ title, message, ok, danger })) === true;
}

/* ----- prefs, theme, view ----- */
/** A sensible first model for a provider: the built-in AI prefers a strong free coding model. */
export async function defaultModel(id: ProviderId): Promise<string> {
  if (id === 'house') {
    const h = await houseInfo();
    if (h.models[0]) return h.models[0];
    const free = (await modelsFor('house').catch(() => [])).map((m) => m.id).filter((m) => m.endsWith(':free'));
    return free.find((m) => /qwen.*coder|gpt-oss-120b|deepseek|kimi|glm|llama-3\.3-70b/i.test(m)) || free[0] || 'cognitivecomputations/dolphin-mistral-24b-venice-edition:free';
  }
  return providerById(id)?.defaultModel || DEFAULT_MODEL;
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
  const mode = await Store.init();
  set({ storeMode: mode, storeNote: Store.lastError });
  Store.gcBlobs().catch(() => {});
  loadCore().then((engine) => set({ engine }));
  const oauth = await finishOAuth();
  await refreshAI(oauth?.ok ? 'openrouter' : null);
  if (oauth) toast(oauth.ok ? 'OpenRouter connected. Describe an app to build.' : oauth.error || 'Sign-in failed.', oauth.ok ? 'ok' : 'bad');
  await refreshList();
  const last = prefs.lastProject && get().projects.find((p) => p.id === prefs.lastProject);
  if (last) await openProject(last.id, oauth?.ok ? 'ai' : 'code');
  else if (oauth?.ok) set({ view: 'ai' });
  set({ boot: 'ready' });
  addEventListener('pagehide', () => { flushSave(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
  addEventListener('beforeunload', (e) => { if (get().prefs.warnLeave && (get().save === 'pending' || get().save === 'saving' || get().ai.busy)) e.preventDefault(); });
}

/* ----- projects ----- */
function metaOf(p: Project): Meta {
  return { id: p.id, name: p.name, template: p.template, updatedAt: p.updatedAt, files: Object.keys(p.files).length, bytes: projectBytes(p.files), entry: detectTarget(p.files).why };
}
export async function refreshList(): Promise<void> {
  try { set({ projects: (await Store.list()).map(metaOf) }); }
  catch (e) { toast('Could not read projects: ' + explain(e), 'bad'); }
}
export async function openProject(id: string, view: View = 'code'): Promise<boolean> {
  await flushSave();
  const p = await Store.get(id).catch(() => undefined);
  if (!p) { toast('That project could not be opened.', 'bad'); return false; }
  const target = detectTarget(p.files);
  // ROM projects open on the game's code rather than on rom.json.
  const romCode = target.path === 'rom.json' ? ['main.c', 'main.asm'].find((f) => typeof p.files[f] === 'string') : undefined;
  const file = p.lastFile && p.files[p.lastFile] !== undefined ? p.lastFile : romCode || (typeof p.files[target.path] === 'string' ? target.path : sortPaths(Object.keys(p.files)).find((f) => typeof p.files[f] === 'string') || null);
  set((s) => ({ project: p, file, rev: s.rev + 1, logs: [], errorsSinceRun: 0, rtErr: null, picked: null, page: '', patch: '', save: 'saved', view, ai: { ...s.ai, proposal: null, stream: '', error: null } }));
  setPrefs({ lastProject: id });
  bus.emit('files', {});
  if (view === 'preview' || (get().prefs.autoRun && view === 'code')) bus.emit('run', { reason: 'open' });
  return true;
}
export function closeProject(): void { flushSave(); set({ project: null, file: null, view: 'projects' }); }

async function uniqueName(name: string): Promise<string> {
  const names = new Set(get().projects.map((p) => p.name.toLowerCase()));
  let n = name.trim().slice(0, 60) || 'Untitled', i = 2;
  const base = n;
  while (names.has(n.toLowerCase())) n = base + ' ' + i++;
  return n;
}
export async function createProject(name: string, files: FileMap, template: string | null, view: View = 'code'): Promise<Project | null> {
  if (get().projects.length >= LIMITS.projects) { toast('You have ' + LIMITS.projects + ' projects. Delete some first.', 'bad'); return null; }
  const now = Date.now();
  const p: Project = { id: uid(), name: await uniqueName(name), template, createdAt: now, updatedAt: now, files, kv: {}, chat: [] };
  try { await Store.put(p); } catch (e) { toast('Could not create the project: ' + explain(e), 'bad'); return null; }
  await refreshList();
  await openProject(p.id, view);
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
export async function createFromTemplate(id: string, name?: string): Promise<void> {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return;
  const p = await createProject(name || t.name, await templateFiles(t), t.name, id === 'blank' ? 'code' : 'preview');
  if (p && id !== 'blank') bus.emit('run', { reason: 'template' });
}
/** A new project from one of the console example games (vendor/starters). */
export async function createFromStarter(system: string, game: string): Promise<void> {
  const { starterFiles } = await import('./starters'), { game: g, files } = await starterFiles(system, game);
  const def = { files } as unknown as TemplateDef, p = await createProject(g.title, await templateFiles(def), system + '/' + game, 'preview');
  if (p) bus.emit('run', { reason: 'template' });
}
export async function renameProject(id: string): Promise<void> {
  const cur = get().projects.find((p) => p.id === id); if (!cur) return;
  const name = await ask('Rename project', 'Name', cur.name, { ok: 'Rename' });
  if (!name || !name.trim() || name.trim() === cur.name) return;
  const p = get().project?.id === id ? get().project! : await Store.get(id);
  if (!p) return;
  p.name = name.trim().slice(0, 60);
  await Store.put(p); if (get().project?.id === id) set({ project: { ...p } });
  await refreshList();
}
export async function duplicateProject(id: string): Promise<void> {
  await flushSave();
  const p = await Store.get(id); if (!p) return;
  await createProject(p.name + ' copy', { ...p.files }, p.template, 'projects');
  set({ view: 'projects' });
  toast('Duplicated.', 'ok');
}
export async function deleteProject(id: string): Promise<void> {
  const cur = get().projects.find((p) => p.id === id); if (!cur) return;
  if (!(await confirm('Delete "' + cur.name + '"?', 'This removes the project, its files and its history from this browser. Export a ZIP first if you want a copy.', 'Delete', true))) return;
  try { await Store.del(id); } catch (e) { toast('Could not delete: ' + explain(e), 'bad'); return; }
  if (get().project?.id === id) set({ project: null, file: null });
  await refreshList();
  toast('Deleted.', 'ok');
}

/* ----- saving ----- */
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<boolean> | null = null;
export function markDirty(): void {
  set((s) => ({ save: 'pending', rev: s.rev + 1 }));
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; flushSave(); }, 600);
}
export async function flushSave(): Promise<boolean> {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (saving) await saving;
  const p = get().project;
  if (!p || get().save === 'saved') return true;
  set({ save: 'saving' });
  p.updatedAt = Date.now();
  saving = Store.put(p).then(() => { if (get().save === 'saving') set({ save: 'saved' }); return true; })
    .catch((e) => { set({ save: 'error' }); toast('Could not save: ' + explain(e), 'bad', { label: 'Retry', run: () => { set({ save: 'pending' }); flushSave(); } }); return false; });
  const ok = await saving; saving = null;
  if (ok) { const m = metaOf(p); set((s) => ({ projects: [m, ...s.projects.filter((x) => x.id !== m.id)] })); }
  return ok;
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
  if (p.files[path] !== undefined) { openFile(path, 'code'); return; }
  replaceFiles({ ...p.files, [path]: '' }, path);
  set({ view: 'code' });
}
export async function renameFile(path: string): Promise<void> {
  const p = get().project; if (!p || p.files[path] === undefined) return;
  const raw = await ask('Rename or move', 'New path', path, { ok: 'Rename' });
  if (raw == null) return;
  const to = cleanPath(raw);
  if (!to) { toast('That file name is not allowed.', 'bad'); return; }
  if (to === path) return;
  if (p.files[to] !== undefined && !(await confirm('Replace ' + to + '?', 'A file with that name exists.', 'Replace', true))) return;
  const next: FileMap = {};
  for (const k of Object.keys(p.files)) if (k !== path) next[k] = p.files[k];
  next[to] = p.files[path];
  replaceFiles(next, to);
}
export async function deleteFile(path: string): Promise<void> {
  const p = get().project; if (!p || p.files[path] === undefined) return;
  if (!(await confirm('Delete ' + path + '?', 'You can bring it back from History.', 'Delete', true))) return;
  await checkpoint('Before deleting ' + path);
  const next = { ...p.files }; delete next[path];
  replaceFiles(next);
}
export async function importInto(incoming: Incoming[], prefix = '', label = 'Import'): Promise<number> {
  const p = get().project; if (!p) return 0;
  if (Object.keys(p.files).length) await checkpoint('Before ' + label.toLowerCase());
  const r = await addFiles(p.files, incoming, prefix);
  if (projectBytes(r.files) > LIMITS.projectBytes) { toast('That would make the project larger than 2 GB.', 'bad'); return 0; }
  replaceFiles(r.files);
  toast(label + ': ' + r.added + ' file' + (r.added === 1 ? '' : 's') + (r.skipped.length ? ', ' + r.skipped.length + ' skipped' : ''), r.skipped.length ? '' : 'ok');
  if (r.skipped.length) console.warn('Skipped files:', r.skipped);
  return r.added;
}
export async function newProjectFromIncoming(name: string, incoming: Incoming[], template: string): Promise<void> {
  const r = await addFiles({}, incoming);
  if (!r.added) { toast('No usable files found.', 'bad'); return; }
  const p = await createProject(name, r.files, template, 'preview');
  if (p) { bus.emit('run', { reason: 'import' }); toast('Imported ' + r.added + ' files' + (r.skipped.length ? ' (' + r.skipped.length + ' skipped)' : '') + '.', 'ok'); }
}
export async function importZipFile(file: File, intoCurrent = false): Promise<void> {
  try {
    const incoming = await readZip(new Uint8Array(await file.arrayBuffer()));
    if (intoCurrent && get().project) await importInto(incoming, '', 'ZIP import');
    else await newProjectFromIncoming(file.name.replace(/\.zip$/i, ''), incoming, 'ZIP');
  } catch (e) { toast((e as Error).message, 'bad'); }
}
export async function importRepos(specs: string[], token: string | null, onStatus: (s: string) => void, intoCurrent = false): Promise<boolean> {
  const all: Incoming[] = [];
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
  if (intoCurrent && get().project) await importInto(all, '', 'GitHub import');
  else await newProjectFromIncoming(specs.length > 1 ? name + ' + ' + (specs.length - 1) : name, all, 'GitHub');
  return true;
}
export async function exportZip(): Promise<void> {
  const p = get().project; if (!p) return;
  await flushSave();
  try { download(await zipProject(p.files, (id) => Store.getBlob(id)), safeName(p.name) + '.zip'); }
  catch (e) { toast('Export failed: ' + (e as Error).message, 'bad'); }
}
export const safeName = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project';

/* ----- history (checkpoints) ----- */
export async function checkpoint(label: string): Promise<void> {
  const p = get().project; if (!p) return;
  try { await Store.addSnapshot(p.id, label, p.files); } catch (e) { toast('Could not save a checkpoint: ' + explain(e), 'bad'); }
}
export async function restoreSnapshot(id: string): Promise<void> {
  const p = get().project; if (!p) return;
  const snap = (await Store.snapshots(p.id)).find((s) => s.id === id);
  if (!snap) return;
  if (!(await confirm('Restore this version?', '"' + snap.label + '" from ' + new Date(snap.at).toLocaleString() + '. Your current files are saved as a checkpoint first, so you can undo this.', 'Restore'))) return;
  await checkpoint('Before restoring "' + snap.label.slice(0, 50) + '"');
  replaceFiles({ ...snap.files });
  await flushSave();
  bus.emit('run', { reason: 'restore' });
  toast('Restored.', 'ok');
}

/* ----- preview logs ----- */
export function pushLog(e: LogEntry): void {
  set((s) => ({ logs: s.logs.length >= 500 ? [...s.logs.slice(-400), e] : [...s.logs, e], errorsSinceRun: s.errorsSinceRun + (e.level === 'error' ? 1 : 0) }));
}
export function clearLogs(): void { set({ logs: [], errorsSinceRun: 0 }); }
export function run(): void { flushSave(); bus.emit('run', { reason: 'user' }); }
export function reveal(path: string, line: number, col: number, message?: string): void {
  const p = get().project;
  if (!p || typeof p.files[path] !== 'string') return;
  set({ view: 'code', file: path, rtErr: message ? { path, line, col, message } : get().rtErr });
  bus.emit('reveal', { path, line, col });
}
export function recentErrors(): string[] {
  return get().logs.filter((l) => l.level === 'error').slice(-10).map((l) => (l.loc ? l.loc.file + ':' + l.loc.line + ' ' : '') + l.text.slice(0, 600));
}
export function isTextFile(files: FileMap, path: string | null): boolean { return !!path && typeof files[path] === 'string' && !isBin(files[path]); }
export { ENTRY };
