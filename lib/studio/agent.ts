/* Runs the AI agent on the open project: gives it the studio's tools, shows its work live, keeps a checkpoint so the
   whole run can be undone, and files the report in the chat. */
import { Store, uid, type ChatMessage } from '../core/store';
import { vendorBase } from '../core/env';
import { cleanPath, isBin, type FileMap } from '../core/paths';
import { AIError, contextFor, modelsFor, type Msg, type Part } from '../ai/client';
import { addUsage, type Usage } from '../ai/usage';
import { answer, countUsage } from './answer';
import { providerById } from '../ai/providers';
import { detectTarget } from '../preview/runtimes';
import { isGameFile } from '../emu/systems';
import { coreSystem } from '../pocketcore/systems';
import type { AgentEvent, AgentReport } from '../agent/loop';
import { marksOf, readSave, resumeNote, type AgentSave } from '../agent/resume';
import type { ProjectKind } from '../agent/prompt';
import type { StudioBridge } from '../agent/tools-studio';
import type { Tool, ToolContext } from '../agent/types';
import { AI_IDLE, bus, get, set, setAI, type AgentItem, type AgentView } from './state';
import { plainText, send } from './ai';
import { secure, createProject, flushSave, markDirty, recentErrors, replaceFiles, toast } from './actions';

let ctrl: AbortController | null = null, sayId = 0;
/** A message for the agent while it works: it reads it at its next step. */
export const say = (text: string): void => { if (text.trim()) setAI({ queue: [...get().ai.queue, { id: ++sayId, text: text.trim() }] }); };
export const unsay = (id: number): void => setAI({ queue: get().ai.queue.filter((q) => q.id !== id) });
/** One name per project, held while an agent works on it, so another tab knows. */
export const runLock = (projectId: string): string => 'pf-agent-' + projectId;
export const stopAgent = (): void => ctrl?.abort();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const files = (): FileMap => get().project?.files || {};
const mimeOfExport = (p: string) => (/\.html?$/i.test(p) ? 'text/html' : /\.png$/i.test(p) ? 'image/png' : 'application/octet-stream');

/** The open project as the agent sees it. One object per run: some tools keep a session (a running game) on it. */
function studioContext(signal: AbortSignal, pid: string, given = ''): ToolContext & Record<string, unknown> {
  const mine = () => { if (get().project?.id !== pid) throw new Error('The project was closed.'); };
  const put = (path: string, entry: FileMap[string]) => { mine(); replaceFiles({ ...files(), [path]: entry }, typeof entry === 'string' ? undefined : get().file || undefined); };
  const bytes = async (path: string) => { const e = files()[path]; if (e === undefined) return null; if (typeof e === 'string') return new TextEncoder().encode(e); const b = await Store.getBlob(e.id); return b ? new Uint8Array(await b.arrayBuffer()) : null; };
  const writeBytes = async (path: string, data: Uint8Array) => { const id = uid(), mime = mimeOfExport(path); await Store.putBlob(id, new Blob([data as BlobPart], { type: mime })); put(path, { bin: true, id, size: data.length, mime }); };
  const studio: StudioBridge = {
    async run() { const { runPreview } = await import('@/components/PreviewPane'); await runPreview(); await sleep(1300); return recentErrors(); },
    async shot() { const { previewHost } = await import('@/components/PreviewPane'); const h = previewHost(); if (!h) throw new Error('The preview is not ready.'); for (let i = 0; ; i++) { const s = await h.shot(768); if (s.kind !== 'starting' || i > 24) return s; await sleep(400); } },
    async act(a) { const { previewHost } = await import('@/components/PreviewPane'); const r = await previewHost()!.act(a); await sleep(120); return r; },
    problems: recentErrors,
    async port(title) {
      const p = get().project!, t = detectTarget(p.files, get().page || undefined);
      if (t.kind !== 'emulator') throw new Error('This project has no console game. A web project is exported as one file with Preview > Download as one HTML file.');
      const { portProject } = await import('../porter/port-project'), out = await portProject(p, t.path, { title }), path = 'exports/' + ((title || p.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game') + '.html';
      await writeBytes(path, new TextEncoder().encode(out.html)); return { path, bytes: out.bytes, note: out.note, system: out.system, problems: out.problems };
    }
  };
  return {
    signal, studio, given,
    list: () => Object.keys(files()).sort(),
    readText: (p) => { const e = files()[p]; return typeof e === 'string' ? e : null; },
    readBytes: bytes,
    async write(raw, data) { const p = cleanPath(raw); if (!p) throw new Error('Not a usable file name: ' + raw); if (typeof data === 'string') put(p, data); else await writeBytes(p, data); },
    async remove(p) { mine(); const f = { ...files() }; delete f[p]; replaceFiles(f); },
    async machine(rom, name) { const { newMachine } = await import('../porter/studio'); return newMachine(vendorBase(), rom, name); },
    async png(px, w, h, scale) { const { pngUrl } = await import('../agent/memory-fs'); return pngUrl(px, w, h, scale); },
    async forge(src: Map<string, string | Uint8Array>) { const [{ buildRom }, f] = await Promise.all([import('../forge/index'), import('../forge/project')]); const b = await buildRom(src, f.forgeAssets(vendorBase()), f.kitBuilder(vendorBase())); f.setLastBuild(b); return b; },
    examples: {
      index: async () => (await import('./starters')).starterIndex(), files: async (s: string, g: string, t?: string) => (await import('./starters')).starterFiles(s, g, t),
      docs: async (s: string) => (await (await import('./starters')).starterPack(s)).docs || {}
    },
    async image(path: string, max?: [number, number]) {
      const e = files()[path]; if (!e || !isBin(e)) throw new Error('No picture at ' + path + '.');
      const bmp = await createImageBitmap((await Store.getBlob(e.id))!), k = Math.min(1, (max?.[0] || 256) / bmp.width, (max?.[1] || 256) / bmp.height), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k)); const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(bmp, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height); return { w: d.width, h: d.height, data: d.data };
    }
  };
}

const kindOf = (f: FileMap): ProjectKind => { const all = Object.keys(f); return f['rom.json'] !== undefined ? 'rom' : all.some((p) => isGameFile(p, all)) ? 'mod' : all.some((p) => /\.(html?|tsx?|jsx?|css)$/i.test(p)) ? 'web' : 'unknown'; };
/** Tools worth offering for this kind of project: a short list keeps small models on track. */
async function toolsFor(kind: ProjectKind, files: FileMap): Promise<Tool[]> {
  const [a, b, c, d, e, f, w] = await Promise.all([import('../agent/tools-project'), import('../romtools/tools'), import('../kb/tools'), import('../assets/tools'), import('../agent/tools-examples'), import('../agent/tools-studio'), import('../agent/tools-web')]);
  const project = a.projectTools, studio = f.studioTools, web = w.webToolsHere(), lookUp = web.filter((t) => t.name.startsWith('web.'));
  if (kind === 'web') return [...project.filter((t) => t.name.startsWith('files.')), ...studio.filter((t) => t.name.startsWith('preview.')), ...c.kbTools, ...lookUp, ...d.assetTools];
  if (kind === 'mod') return [...project.filter((t) => t.name !== 'project.build'), ...b.romTools, ...studio.filter((t) => t.name === 'port.html'), ...c.kbTools, ...lookUp, ...d.assetTools.filter((t) => t.name !== 'assets.music')];
  const system = (() => { try { return String(JSON.parse(String(files['rom.json'])).system).toLowerCase(); } catch { return ''; } })(), full = kind === 'rom' && !!system && !coreSystem(system);   // DS, N64: seen in the live preview
  if (kind === 'rom') return [...project.filter((t) => !full || !t.name.startsWith('game.')), ...e.exampleTools, ...c.kbTools, ...lookUp, ...d.assetTools, ...b.romTools.filter((t) => /^(ram\.search|rom\.tiles|rom\.disassemble)$/.test(t.name)), ...studio.filter((t) => t.name === 'port.html' || (full && t.name.startsWith('preview.')))];
  return [...project, ...e.exampleTools, ...studio, ...c.kbTools, ...web, ...d.assetTools];
}

const s = (v: unknown) => (typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v)).slice(0, 60);
/** What a call means, in words, for the person watching. */
export function describe(tool: string, a: Record<string, unknown>): string {
  const L: Record<string, string> = {
    'files.list': 'Looking at the project', 'files.read': 'Reading ' + s(a.path), 'files.search': 'Searching for "' + s(a.query ?? a.text) + '"', 'files.outline': 'Mapping ' + s(a.path), 'project.build': 'Building the game', 'game.play': 'Playing the game', 'game.compare': 'Comparing two versions',
    'preview.look': 'Running the app and looking', 'preview.play': 'Trying the app out', 'port.html': 'Porting to one HTML file', 'examples.list': 'Browsing example games', 'examples.read': 'Studying ' + s(a.system) + '/' + s(a.game), 'examples.use': 'Starting from ' + s(a.system) + '/' + s(a.game),
    'web.search': 'Searching the web for "' + s(a.query) + '"', 'web.read': 'Reading ' + s(a.url).replace(/^https?:\/\/(www\.)?/, ''), 'library.find': 'Looking for free games: ' + s(a.query), 'library.add': 'Adding a free game',
    'kb.search': 'Looking up "' + s(a.query) + '"', 'kb.read': 'Reading the guide "' + s(a.id) + '"', 'assets.search': 'Finding art: ' + s(a.query), 'assets.get': 'Getting art: ' + s(a.name ?? a.names), 'assets.convert_image': 'Converting ' + s(a.image), 'assets.music': 'Choosing music',
    'rom.info': 'Identifying the game', 'rom.find_text': 'Finding text "' + s(a.text) + '"', 'rom.disassemble': 'Reading machine code', 'rom.tiles': 'Looking at the graphics', 'ram.search': 'Searching the game\'s memory', 'rom.make_mod_op': 'Writing the mod', 'rom.cheat': 'Working out a cheat code'
  };
  return L[tool] || tool.replace('.', ': ').replace(/_/g, ' ');
}

/** One door to the AI for every button in the app: the agent when it is on, otherwise one chat answer to review. */
export async function askAI(prompt: string, opts: { fix?: boolean; images?: string[] } = {}): Promise<void> {
  if (!get().prefs.aiAgent) return send(prompt, opts);
  return runTask(prompt.trim() || 'Fix the errors shown in the preview.', { images: opts.images ?? get().ai.images, errors: opts.fix ? recentErrors() : [] });
}

/** Sends the last message again when it never got an answer, for example because the page was closed. */
export async function resend(): Promise<void> {
  const p = get().project, m = p?.chat?.[p.chat.length - 1]; if (!p?.chat || m?.role !== 'user' || get().ai.busy) return;
  p.chat = p.chat.slice(0, -1); markDirty(); await askAI(plainText(m.content));
}

/** Goes on with the run that was interrupted in this project. */
export async function resumeTask(): Promise<void> { const s = readSave(get().project?.agentRun); if (s) await runTask(s.goal, { resume: s }); }
export function dismissRun(): void { const p = get().project; if (!p?.agentRun) return; delete p.agentRun; markDirty(); }

/** Keeps a phone's screen on during a run: a locked phone cuts the connection. Returns the way to stop. */
function stayAwake(): () => void {
  let lock: { release(): Promise<void> } | null = null, over = false;
  const take = () => { if (over || document.visibilityState !== 'visible') return; try { void navigator.wakeLock?.request('screen').then((l) => { if (over) void l.release().catch(() => {}); else lock = l; }).catch(() => {}); } catch { /* not supported */ } };
  take(); document.addEventListener('visibilitychange', take);                 // the browser drops the lock when the page is hidden
  return () => { over = true; document.removeEventListener('visibilitychange', take); void lock?.release().catch(() => {}); };
}

let working = false;
export async function runTask(prompt: string, opts: RunOptions = {}): Promise<void> {
  if (working || get().ai.busy) return;                                       // a second tap while the first one is still getting ready
  working = true; try { await work(prompt, opts); } finally { working = false; }
}
interface RunOptions { images?: string[]; errors?: string[]; resume?: AgentSave }
async function work(prompt: string, opts: RunOptions): Promise<void> {
  if (!get().aiConnected) { toast('Choose an AI provider first (AI tab).', 'bad'); return; }
  let p = get().project;
  if (!p) { p = await createProject(prompt.replace(/^(please\s+)?(make|build|create|write|port)\s+(me\s+)?(an?\s+|the\s+)?/i, '').replace(/[.!?].*$/s, '').trim().slice(0, 40) || 'New project', {}, 'AI', 'ai'); if (!p) return; }
  await flushSave();
  const back = opts.resume, { aiProvider: provider, aiModel: model } = get().prefs, picked = back ? null : get().picked, images = opts.images || [], had = Object.keys(p.files).length > 0;
  const seat = { provider, model }, pid = p.id;
  void modelsFor(provider).catch(() => []);                                    // prices and limits of the model, for the token count
  if (had && !(await secure((back ? 'Before going on: ' : 'Before: ') + prompt.slice(0, 60)))) return;
  const snap = back?.checkpoint || (had ? (await Store.snapshots(pid).catch(() => []))[0]?.id : undefined);
  const history: Msg[] = (back ? [] : p.chat || []).slice(-6).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content.replace(/<pf-(file|edit)[\s\S]*?<\/pf-\1>/g, '(file)').slice(0, 1500) }));
  p = get().project; if (!p || p.id !== pid) return;                           // saving may have replaced the object
  if (!back) p.chat = [...(p.chat || []), { role: 'user', content: prompt + (picked ? '\n[selected element: ' + picked.selector + ']' : ''), at: Date.now() }];
  markDirty();
  const mine = ctrl = new AbortController(); let ended = () => {}; const over = new Promise<void>((r) => { ended = r; });
  try { void navigator.locks?.request(runLock(pid), () => over).catch(() => {}); } catch { /* old browser */ }
  const sleepy = stayAwake();
  let v: AgentView = { step: 0, of: 0, plan: [], items: [], running: true, checkpoint: had };
  const show = (patch: Partial<AgentView>) => { v = { ...v, ...patch }; setAI({ agent: v }); }, add = (i: AgentItem) => show({ items: [...v.items, i].slice(-120) });
  const update = (id: number, f: (c: Extract<AgentItem, { kind: 'call' }>) => AgentItem) => show({ items: v.items.map((i) => (i.kind === 'call' && i.id === id ? f(i) : i)) });
  const errors = opts.errors?.length ? '\n\nErrors shown in the preview:\n' + opts.errors.join('\n') : '', sel = picked ? `\n\nThe person selected this element: ${picked.selector}${picked.file ? ' in ' + picked.file : ''}` : '';
  const goal = prompt + errors + sel;                                         // on a resumed run the goal already holds these
  setAI({ ...AI_IDLE, busy: true, agent: v, queue: get().ai.queue });
  const keep = (s: Omit<AgentSave, 'v' | 'goal' | 'at' | 'marks'>) => { const cur = get().project; if (cur?.id !== pid) return; cur.agentRun = { v: 1, goal, at: Date.now(), marks: marksOf(cur.files), ...(snap ? { checkpoint: snap } : {}), ...s }; markDirty(); void flushSave(); };   // at once: the page may go away before the usual pause is over
  if (!back) keep({ step: 0, toolCalls: 0, plan: [], changed: [], turns: [] });
  const onEvent = (e: AgentEvent) => {
    if (e.type === 'step') { if (get().project?.id !== pid) mine.abort(); show({ step: e.step, of: e.of }); }
    else if (e.type === 'said') add({ kind: 'said', text: e.text });
    else if (e.type === 'text') { setAI({ stream: '' }); add({ kind: 'text', text: e.text }); }
    else if (e.type === 'plan') show({ plan: e.plan });
    else if (e.type === 'call') add({ kind: 'call', id: e.id, tool: e.tool, label: describe(e.tool, e.args), images: [] });
    else if (e.type === 'result') update(e.id, (c) => ({ ...c, ok: e.ok, result: e.text.slice(0, 3000) }));
    else if (e.type === 'image') update(e.id, (c) => ({ ...c, images: [...c.images, e.url].slice(-6) }));
    else if (e.type === 'change') add({ kind: 'change', path: e.path, status: e.status, add: e.add, del: e.del, problems: e.problems });
    else if (e.type === 'wait') add({ kind: 'wait', text: e.reason + ' Waiting ' + Math.round(e.ms / 1000) + ' s.' });
  };
  // Some models refuse pictures: the first refusal turns them off for the rest of the run instead of ending it.
  let sees = true, last = 0;
  const plain = (m: Msg[]): Msg[] => m.map((x) => (typeof x.content === 'string' ? x : { ...x, content: x.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('\n') + '\n(There were pictures here, but this model cannot see them. Use the measurements, or "letters": true in game.play.)' }));
  const spend = (u?: Usage) => { if (u) { countUsage(u, pid); show({ usage: addUsage(v.usage, u) }); } };
  const ask = async (messages: Msg[], signal: AbortSignal, held: (on: boolean) => void): Promise<string> => {
    let thought = '';
    const go = async (m: Msg[]) => {
      try {
        const r = await answer(seat, m, signal, { onText: (full) => { const now = performance.now(); if (now - last > 90) { last = now; setAI({ stream: full }); } }, onReasoning: (t) => { thought = (thought + t).slice(-8000); setAI({ reasoning: thought }); }, note: (text) => { sees = true; add({ kind: 'wait', text }); }, held });
        spend(r.usage); if (r.parts > 1) add({ kind: 'wait', text: 'A long reply arrived in ' + r.parts + ' parts.' });
        if (thought.trim()) add({ kind: 'thought', text: thought.trim().slice(-4000) });
        return r.text;
      } catch (e) { spend((e as { usage?: Usage }).usage); throw e; }
    };
    const pictures = messages.some((m) => Array.isArray(m.content) && m.content.some((c) => c.type === 'image_url'));
    try { return await go(pictures && !sees ? plain(messages) : messages); }
    catch (e) {
      const t = (e as Error).message || '', st = (e as AIError).status ?? 0;
      if (pictures && sees && !signal.aborted && st !== 429 && st !== 401 && (st === 400 || st === 404 || st === 415 || st === 422 || /image|picture|vision|modalit/i.test(t))) { sees = false; add({ kind: 'wait', text: 'This model cannot see pictures, so the work continues with measurements only.' }); return go(plain(messages)); }
      throw e;
    } finally { setAI({ stream: '', reasoning: '' }); }
  };
  let report: AgentReport | null = null, text = '', head = '';
  try {
    const kind = kindOf(p.files), [{ runAgent, reportText, headline }, { kbIndex }, tools] = await Promise.all([import('../agent/loop'), import('../kb/index'), toolsFor(kind, p.files)]);
    if (images.length) history.push({ role: 'user', content: [{ type: 'text', text: 'Pictures from the person:' }, ...images.map((url): Part => ({ type: 'image_url', image_url: { url } }))] }, { role: 'assistant', content: 'I have the pictures.' });
    // A small free window gets short results, a large one remembers more of what was read.
    const room = await contextFor(provider, model).catch(() => 32000), limits = { resultChars: Math.max(2500, Math.min(9000, Math.floor(room * 0.5))), fresh: room >= 60000 ? 5 : 2 };
    report = await runAgent({ goal, limits, tools, ctx: studioContext(mine.signal, pid, goal), ask, signal: mine.signal, vision: true, kind, kbIndex: kbIndex(), history, onEvent,
      inbox: () => { const q = get().ai.queue; if (q.length) setAI({ queue: [] }); return q.map((x) => x.text); },
      onSave: keep, ...(back ? { resume: { ...back, note: resumeNote(back, get().project!.files) } } : {}) });
    text = reportText(report); head = headline(report);
  } catch (e) { text = 'The agent stopped: ' + ((e as Error).message || e); setAI({ error: (e as Error).message || String(e) }); }
  ctrl = null; ended(); sleepy(); show({ running: false, files: report?.changed.filter((c) => c.status !== 'delete' && c.path.startsWith('exports/')).map((c) => c.path) });
  const cur = get().project;
  if (cur?.id !== pid) { setAI({ ...AI_IDLE }); return; }                      // another project is open: this run stays resumable there
  {
    const why = !report || report.status === 'error' ? 'error' : report.status === 'stopped' || report.status === 'limit' ? report.status : undefined;
    if (cur.agentRun && why && (cur.agentRun.turns.length || why === 'error')) cur.agentRun = { ...cur.agentRun, why }; else delete cur.agentRun;
    const shots = v.items.flatMap((i) => (i.kind === 'call' ? i.images : [])).slice(-1);
    const msg: ChatMessage = { role: 'assistant', content: text, at: Date.now(), model: seat.provider === 'openrouter' ? seat.model : (providerById(seat.provider)?.name || seat.provider) + ' · ' + seat.model, ...(v.usage ? { usage: v.usage } : {}), ...(report?.changed.length ? { applied: report.changed.map((c) => c.path).join(', ') } : {}), ...(shots.length ? { shot: shots[0] } : {}) };
    cur.chat = [...(cur.chat || []), msg]; markDirty(); await flushSave();
  }
  set((st) => ({ picked: null, ai: { ...st.ai, busy: false, stream: '', reasoning: '', images: [], agent: v.items.length ? v : null } }));
  if (report?.status === 'error') setAI({ error: report.open[report.open.length - 1] || 'The AI stopped.' });
  if (report?.changed.length) { toast(report.status === 'unverified' ? head + ' See the report.' : report.status === 'done' ? head : report.status === 'stopped' ? 'Stopped. Changes so far are kept.' : 'The agent stopped early. See its report.', report.status === 'done' ? 'ok' : undefined); if (get().prefs.aiAutoRun) bus.emit('run', { reason: 'ai' }); }
}
