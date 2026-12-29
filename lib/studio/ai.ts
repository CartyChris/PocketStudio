/* AI controller: builds prompts with project context, streams the reply,
   turns file blocks into a reviewable proposal, applies it with a checkpoint. */
import { Store, type ChatMessage } from '../core/store';
import { revOf } from '../core/safekeeping';
import { factsText, romCandidates, romFacts } from '../emu/analyze';
import { applyMod, parseMod } from '../emu/mods';
import { identify, type SysId } from '../wasm/romlab';
import { isBin, baseName } from '../core/paths';
import { contextFor, type Msg, type Part } from '../ai/client';
import { answer, countUsage } from './answer';
import type { Usage } from '../ai/usage';
import { providerById } from '../ai/providers';
import { NEW_APP_HINT, SYSTEM_PROMPT, applyChanges, budgetFor, buildContext, checkpointLabel, parseReply, plan, type Change } from '../ai/protocol';
import { AI_IDLE, bus, get, set, setAI } from './state';
import { secure, createProject, flushSave, markDirty, recentErrors, replaceFiles, toast } from './actions';

let ctrl: AbortController | null = null;
/** The last message sent, so it can be sent again after an error. */
let sent: { projectId: string; text: string; opts: SendOpts } | null = null;

/** Older turns are kept short: file blocks become one-line summaries. */
function compact(m: ChatMessage): string {
  if (m.role !== 'assistant') return m.content.slice(0, 4000);
  const { prose, ops } = parseReply(m.content);
  const files = ops.map((o) => (o.kind === 'delete' ? 'deleted ' : o.kind === 'edit' ? 'edited ' : 'wrote ') + o.path);
  return (prose.slice(0, 1500) + (files.length ? '\n[' + files.join(', ') + ']' : '')).trim();
}

function title(prompt: string): string {
  const t = prompt.replace(/^(please\s+)?(make|build|create|write|generate)\s+(me\s+)?(an?\s+|the\s+)?/i, '').replace(/[.!?].*$/s, '').trim();
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 40) || 'New app';
}

export interface SendOpts { fix?: boolean; images?: string[] }

let starting = false;                                                             // a second tap while the first message is still getting ready
export async function send(prompt: string, opts: SendOpts = {}): Promise<void> {
  if (starting || get().ai.busy) return;
  starting = true; try { await ask(prompt, opts); } finally { starting = false; }
}
async function ask(prompt: string, opts: SendOpts): Promise<void> {
  const s = get();
  if (!s.aiConnected) { toast('Choose an AI provider first (AI tab).', 'bad'); return; }
  const text = prompt.trim() || (opts.fix ? 'Fix the errors shown in the preview.' : '');
  if (!text) return;
  let project = s.project;
  const fresh = !project || Object.keys(project.files).length === 0;
  if (!project) {
    project = await createProject(title(text), {}, 'AI', 'ai');
    if (!project) return;
  }
  await flushSave();
  project = get().project;                                                      // a new project was read back from storage: write to that copy, not to the one it was made from
  if (!project) return;
  const model = get().prefs.aiModel, provider = get().prefs.aiProvider;
  const images = opts.images ?? get().ai.images;
  const errors = opts.fix ? recentErrors() : [];
  sent = { projectId: project.id, text, opts: { ...opts, images } };
  // ROM projects: a factual analysis (system, header, text, palettes with offsets) so the AI can write verified mods.
  let extra = '';
  const budget = budgetFor(await contextFor(provider, model));
  const roms = romCandidates(project.files, get().file, get().page);
  const factBudget = Math.min(roms.length > 1 ? 5000 : 9000, Math.floor(budget.chars * 0.5 / Math.max(1, roms.length)));
  for (const r of roms) { const f = await romFacts(project.files, r, (id) => Store.getBlob(id)).catch(() => null); if (f) extra += '\n' + factsText(f, factBudget); }
  const ctx = buildContext({ files: project.files, current: get().file, budget, errors, picked: get().picked, extra, prompt: text });
  const userTurn: ChatMessage = { role: 'user', content: text + (get().picked ? '\n[selected element: ' + get().picked!.selector + ']' : '') + (images.length ? '\n[' + images.length + ' image' + (images.length > 1 ? 's' : '') + ' attached]' : ''), at: Date.now() };
  const history = (project.chat || []).slice(-8);
  const finalText = ctx.text + '\n\n# Request\n' + text + (fresh ? '\n\n' + NEW_APP_HINT : '');
  const content: string | Part[] = images.length ? [{ type: 'text', text: finalText }, ...images.map((url) => ({ type: 'image_url' as const, image_url: { url } }))] : finalText;
  const messages: Msg[] = [{ role: 'system', content: SYSTEM_PROMPT }, ...history.map((m) => ({ role: m.role, content: compact(m) }) as Msg), { role: 'user', content }];
  const now = get().project; if (now?.id !== project.id) return;                 // gathering the context took a moment
  now.chat = [...(now.chat || []), userTurn];
  markDirty();
  ctrl = new AbortController();
  setAI({ ...AI_IDLE, busy: true }); starting = false;
  const seat = { provider, model }, pid = project.id, label = (m: string) => (seat.provider === 'openrouter' ? m : (providerById(seat.provider)?.name || seat.provider) + ' · ' + m);
  let last = 0, thought = '';
  try {
    const r = await answer(seat, messages, ctrl.signal, {
      onText: (full) => { const now = performance.now(); if (now - last > 60) { last = now; setAI({ stream: full }); } },
      onReasoning: (t) => { thought = (thought + t).slice(-8000); setAI({ reasoning: thought }); }
    });
    ctrl = null;
    if (!r.text.trim()) { setAI({ busy: false, stream: '', error: 'The AI sent no answer' + (thought ? ', only its thinking' : '') + '. Send your message again, or pick another model.' }); countUsage(r.usage, pid); return; }
    countUsage(r.usage, pid);
    await finishReply(pid, r.text, text, label(r.usedModel), r.finish, { thought, usage: r.usage });
  } catch (e) {
    const aborted = ctrl?.signal.aborted, err = e as Error & { partial?: string; usage?: Usage; code?: string }, part = err.code === 'refused' ? '' : err.partial || '';
    ctrl = null; countUsage(err.usage, pid);
    setAI({ busy: false, stream: '', error: aborted ? null : err.message || String(e) });
    if (part) await finishReply(pid, part, text, label(seat.model), 'stopped', { thought });       // what arrived is kept, marked as cut off
  }
}

/** Mod files proposed by the AI are tried against their ROM before you apply them. */
async function dryRunMods(changes: Change[]): Promise<void> {
  const files = get().project?.files || {};
  for (const c of changes) {
    if (!c.path.endsWith('.mod.json') || c.after === null || c.noop) continue;
    const { mod, error } = parseMod(c.after);
    if (!mod) { c.problems.push(error || 'Not a valid mod file.'); continue; }
    const rom = Object.keys(files).find((p) => isBin(files[p]) && (p === mod.rom || baseName(p) === mod.rom))
      || Object.keys(files).find((p) => isBin(files[p]) && 'mods/' + baseName(p).replace(/\.[^.]+$/, '') + '.mod.json' === c.path);
    if (!rom) { c.problems.push('No ROM named "' + (mod.rom || '?') + '" in the project.'); continue; }
    const blob = await Store.getBlob((files[rom] as { id: string }).id);
    if (!blob) continue;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const r = applyMod(bytes, mod, identify(bytes) as SysId);
    r.errors.forEach((x) => c.problems.push('Dry run: ' + x));
    (c.notes ||= []).push('Dry run on ' + baseName(rom) + ': ' + r.applied + ' of ' + (mod.ops?.length || 0) + ' edits apply' + (r.checksumFixed ? ', checksum repaired' : '') + '.');
    const unverified = (mod.cheats || []).filter((x) => x && x.verified === false).length;
    if (unverified) c.problems.push(unverified + ' cheat code' + (unverified > 1 ? 's are' : ' is') + ' unverified (written from memory).');
  }
}

async function finishReply(pid: string, full: string, prompt: string, model: string, finish: string, more: { thought?: string; usage?: Usage } = {}): Promise<void> {
  const { ops } = parseReply(full), here = () => { const p = get().project; return p?.id === pid ? p : null; };
  const changes = here() ? plan(here()!.files, ops) : [];
  if (changes.length) await dryRunMods(changes).catch(() => {});
  const cut = finish === 'length' || finish === 'context' || finish === 'stopped' || ops.some((o) => !o.done);
  const msg: ChatMessage = { role: 'assistant', content: full, at: Date.now(), model, ...(more.thought ? { thought: more.thought.slice(-4000) } : {}), ...(more.usage ? { usage: more.usage } : {}), ...(cut ? { cut } : {}) }, p = here();
  if (!p) {                                                                       // another project was opened meanwhile: the answer belongs in the chat of the one that asked
    setAI({ ...AI_IDLE });
    const q = await Store.get(pid).catch(() => undefined); if (!q || q.deletedAt || here()) return;
    const kept = await Store.put({ ...q, chat: [...(q.chat || []), msg] }, revOf(q)).then(() => true, () => false);
    if (kept) toast('The AI answered in "' + q.name + '". Open it to read the answer.'); return;
  }
  p.chat = [...(p.chat || []), msg];
  markDirty();
  set((s) => ({ picked: null, ai: { ...s.ai, busy: false, stream: '', reasoning: '', images: [], proposal: changes.length ? changes : null, proposalPrompt: prompt, cut } }));
  if (changes.length && get().prefs.aiAutoApply && !cut && changes.every((c) => !c.problems.length)) apply(changes.map((c) => c.path));
}

export function stop(): void { ctrl?.abort(); }

/** Applies the accepted subset of the current proposal, after a checkpoint. */
export async function apply(paths: string[]): Promise<void> {
  const s = get(), p = s.project, prop = s.ai.proposal;
  if (!p || !prop) return;
  const accepted: Change[] = prop.filter((c) => paths.includes(c.path) && !c.noop);
  if (!accepted.length) { setAI({ proposal: null }); return; }
  if (!(await secure(checkpointLabel(s.ai.proposalPrompt)))) return;      // the proposal stays open
  const focus = accepted.find((c) => c.status !== 'delete')?.path;
  const now = get().project; if (now?.id !== p.id) return;
  replaceFiles(applyChanges(now.files, accepted), focus);
  const chat = now.chat || [];
  const last = chat[chat.length - 1];
  if (last?.role === 'assistant') last.applied = accepted.map((c) => c.path).join(', ');
  setAI({ proposal: null });
  await flushSave();
  toast('Applied ' + accepted.length + ' change' + (accepted.length > 1 ? 's' : '') + '. Undo from History.', 'ok');
  if (get().prefs.aiAutoRun) bus.emit('run', { reason: 'ai' });
}
export function reject(): void { setAI({ proposal: null }); }
/** Applies what fits, then asks for the edits that did not match the files. */
export async function repair(paths: string[]): Promise<void> {
  const bad = (get().ai.proposal || []).flatMap((c) => { const n = c.problems.filter((x) => /did not match/.test(x)); return n.length ? ['- ' + c.path + ': ' + n.join(' ')] : []; });
  if (!bad.length || get().ai.busy) return;
  await apply(paths);
  await send('Some of your edits did not match the current files and were skipped:\n' + bad.join('\n') + '\nSend only those changes again. Copy the SEARCH lines exactly from the files as they are now.');
}

/** A message as it was typed, without the notes about what was attached. */
export const plainText = (s: string): string => s.replace(/\n\[(selected element: |\d+ images? attached)[^\n]*\]/g, '');
/** Takes the conversation back to just before one of the person's messages and hands its text to the composer. Files stay
    as they are (History undoes those). */
export function rewind(index: number): void {
  const p = get().project, before = p?.chat || [], m = before[index]; if (!p || get().ai.busy || m?.role !== 'user') return;
  p.chat = before.slice(0, index); markDirty(); setAI({ agent: null, error: null });
  dispatchEvent(new CustomEvent('pf-ai-draft', { detail: plainText(m.content) }));
  toast('Edit your message and send it again. Your files are unchanged.', '', { label: 'Undo', run: () => { const q = get().project; if (q?.id === p.id && (q.chat || []).length === index) { q.chat = before; markDirty(); } } });
}
/** Can the last message be sent again as it was? */
export const canRetry = (): boolean => { const p = get().project, last = p?.chat?.[p.chat.length - 1]; return !!sent && !!p && sent.projectId === p.id && last?.role === 'user' && !get().ai.busy; };
export async function retry(): Promise<void> {
  const p = get().project; if (!p?.chat || !sent || !canRetry()) return;
  p.chat = p.chat.slice(0, -1); markDirty(); await send(sent.text, sent.opts);
}

export function clearChat(): void {
  const p = get().project; if (!p || get().ai.busy) return;                       // the work would go on unseen, without a way to stop it
  const old = p.chat || [], id = p.id;
  p.chat = []; markDirty(); setAI({ ...AI_IDLE });
  if (old.length) toast('Chat cleared.', '', { label: 'Undo', run: () => { const q = get().project; if (q?.id === id) { q.chat = [...old, ...(q.chat || [])]; set({ project: { ...q } }); markDirty(); } } });
}
