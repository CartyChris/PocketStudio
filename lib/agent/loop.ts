// The agent loop: ask the model, apply its file changes, run its calls, send the results back, until the job is
// verifiably done or a limit is reached. No UI and no network in here: the model, the project and the clock are passed in.
import type { Msg, Part } from '../ai/client';
import { plan as planChanges, type Op } from '../ai/protocol';
import type { FileMap } from '../core/paths';
import { nextWait, noTries, type Trouble } from '../ai/retry';
import { coreSystem, coreSystemForFile } from '../pocketcore/systems';
import { fitArgs } from './args';
import { agentPrompt, type ProjectKind } from './prompt';
import { parseAgentReply, planText, type Call, type PlanItem } from './protocol';
import type { LoopState } from './resume';
import type { Tool, ToolContext, ToolResult } from './types';

export interface Limits { steps: number; minutes: number; toolCalls: number; /** Longest single result, in characters. */ resultChars: number; /** Newest turns the model sees in full; more fit a model with a large window. */ fresh: number }
export const DEFAULT_LIMITS: Limits = { steps: 24, minutes: 12, toolCalls: 90, resultChars: 9000, fresh: 2 };
export type AgentEvent =
  | { type: 'step'; step: number; of: number }
  | { type: 'text'; text: string }
  | { type: 'plan'; plan: PlanItem[] }
  | { type: 'call'; id: number; tool: string; args: Record<string, unknown> }
  | { type: 'result'; id: number; tool: string; ok: boolean; text: string }
  | { type: 'image'; id: number; url: string }
  | { type: 'change'; path: string; status: 'create' | 'modify' | 'delete'; add: number; del: number; problems: string[] }
  | { type: 'wait'; ms: number; reason: string }
  | { type: 'said'; text: string }
  | { type: 'done'; report: AgentReport }
  | { type: 'error'; message: string };
export interface Check { step: number; tool: string; ok: boolean; text: string; /** Files changed after this check. */ stale: boolean }
export interface AgentReport {
  /** done: finished and checked. unverified: the model finished, but a check is missing. */
  status: 'done' | 'unverified' | 'limit' | 'stuck' | 'stopped' | 'error';
  summary: string;
  changed: { path: string; status: 'create' | 'modify' | 'delete' }[];
  checks: Check[]; open: string[]; plan: PlanItem[]; steps: number; toolCalls: number;
}
export interface AgentOptions {
  goal: string; tools: Tool[]; ctx: ToolContext;
  /** `pause` stops the clock of the time limit, for example while a provider makes us wait. */
  ask(messages: Msg[], signal: AbortSignal, pause: (on: boolean) => void): Promise<string>;
  signal?: AbortSignal; limits?: Partial<Limits>; vision?: boolean;
  onEvent?(e: AgentEvent): void;
  /** Earlier turns of this chat. */
  history?: Msg[];
  /** Replaces the built-in system prompt. */
  system?: string; kbIndex?: string; kind?: ProjectKind;
  /** Which tools count as building and as looking, for tools with other names. */
  checks?: { build?: RegExp; look?: RegExp };
  sleep?(ms: number): Promise<void>; now?(): number;
  /** Messages the person sent since the last call; they reach the model with its next step. */
  inbox?(): string[];
  /** Called after every step with what is needed to go on later. */
  onSave?(s: LoopState): void;
  /** An earlier run to go on with, and what to tell the model about the break. */
  resume?: LoopState & { note: string };
}

interface Result { tool: string; args: string; ok: boolean; text: string; images: string[] }
interface Turn { reply: string; notes: string[]; results: Result[]; /** What the person said after this step. */ said?: string[] }

const stable = (v: unknown): string => (v && typeof v === 'object' ? (Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}') : JSON.stringify(v) ?? 'null');
const short = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
/** Keeps the start and the end: errors are often at either one. */
const fit = (s: string, n: number) => (s.length <= n ? s : s.slice(0, Math.floor(n * 0.7)) + `\n… ${s.length - n} characters left out; ask for a smaller part …\n` + s.slice(-Math.floor(n * 0.3)));
/** Older replies keep their words but not the files they carried: those are in the project now. */
const shrink = (reply: string) => fit(reply.replace(/<pf-(file|edit)\b[^>]*?path\s*=\s*["']([^"']*)["'][^>]*>[\s\S]*?(?:<\/pf-\1>|$)/g, (_m, _k, p) => `(changed ${p} here; read the file for its current contents)`), 1500);
const isNote = (p: string) => /\.(md|txt)$/i.test(p) || /^(license|\.gitignore)$/i.test(p);

export async function runAgent(o: AgentOptions): Promise<AgentReport> {
  const limits: Limits = { ...DEFAULT_LIMITS, ...o.limits }, now = o.now || Date.now, emit = (e: AgentEvent) => { try { o.onEvent?.(e); } catch { /* a UI problem must not stop the work */ } };
  const buildRe = o.checks?.build || /^project\.build$/, lookRe = o.checks?.look || /^(game\.(play|compare)|(preview|web|port)\.(play|look|shot|test|check)\w*)$/;
  const tools = new Map(o.tools.map((t) => [t.name, t])), names = [...tools.keys()], canBuild = names.some((n) => buildRe.test(n)), canLook = names.some((n) => lookRe.test(n));
  const stopper = new AbortController(), stopped = () => o.signal?.aborted === true, onAbort = () => stopper.abort();
  if (stopped()) stopper.abort(); else o.signal?.addEventListener('abort', onAbort, { once: true });
  let deadline = now() + limits.minutes * 60000, held = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => stopper.abort(), Math.max(0, Math.min(deadline - now(), 2 ** 31 - 1))); };
  const pause = (on: boolean) => { if (on && !held) { held = now(); clearTimeout(timer); } else if (!on && held) { deadline += now() - held; held = 0; if (!done) arm(); } };
  let done = false; arm();
  /** Every await goes through here, so Stop works at once even when a model or tool ignores the signal. */
  const guard = <T>(p: Promise<T>): Promise<T> => new Promise<T>((res, rej) => {
    const quit = () => rej(new DOMException('Stopped', 'AbortError'));
    if (stopper.signal.aborted) { p.catch(() => {}); return quit(); }
    stopper.signal.addEventListener('abort', quit, { once: true });
    p.then(res, rej).finally(() => stopper.signal.removeEventListener('abort', quit));
  });
  const sleep = o.sleep || ((ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); stopper.signal.addEventListener('abort', () => clearTimeout(t), { once: true }); }));
  const ctx: ToolContext = o.ctx.signal ? o.ctx : new Proxy(o.ctx, { get: (t, k) => { if (k === 'signal') return stopper.signal; if (k === 'original') return t; const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; } });

  const turns: Turn[] = [], changed = new Map<string, AgentReport['changed'][number]['status']>(), checks: (Check & { rev: number })[] = [], repeats = new Map<string, { n: number; ok: boolean }>();
  let plan: PlanItem[] = [], rev = 0, builtRev = -1, lookedRev = -1, gameTouched = false, calls = 0, step = 0, refused = 0, idle = 0, nudged = false, summary = '', status: AgentReport['status'] = 'limit', why = '';

  const early: string[] = [];
  /** Takes the person's new messages along. */
  const hear = (): boolean => {
    const said = (o.inbox?.() || []).map((s) => s.trim().slice(0, 4000)).filter(Boolean), last = turns[turns.length - 1];
    for (const text of said) emit({ type: 'said', text });
    if (last && said.length) last.said = [...(last.said || []), ...said]; else early.push(...said);
    if (said.length) { refused = 0; idle = 0; }
    return said.length > 0;
  };
  /** The two newest turns whole, older ones as short as the model sees them, pictures never. */
  const save = () => {
    const pack = (keep: number): LoopState => ({ step, toolCalls: calls, plan, changed: [...changed].map(([path, st]) => ({ path, status: st })), turns: turns.map((t, i) => { const whole = i >= turns.length - keep; return { reply: whole ? t.reply : shrink(t.reply), notes: whole ? t.notes : t.notes.map((n) => short(n, 200)), results: t.results.map(({ tool, args, ok, text }) => ({ tool, args: whole ? args : short(args, 160), ok, text: whole ? text : short(text, 140) })), ...(t.said ? { said: t.said } : {}) }; }) });
    let s = pack(2); if (JSON.stringify(s.turns).length > 150000) s = pack(0);
    try { o.onSave?.(s); } catch { /* a full disk must not stop the work */ }
  };

  const touch = (path: string, st: 'create' | 'modify' | 'delete') => {
    const was = changed.get(path);
    if (was === 'create' && st === 'delete') changed.delete(path); else changed.set(path, was === 'create' ? 'create' : was === 'delete' && st === 'create' ? 'modify' : st);
    if (isNote(path) || path.startsWith('exports/')) return;                    // finished files made from the project are not part of it
    rev++; if (coreSystemForFile(path) || /\.mod\.json$/i.test(path)) gameTouched = true;
    for (const [k, v] of repeats) if (v.ok) repeats.delete(k);                 // a passing check may pass again after a change
  };
  /** Is there a PocketCore for this project's system? DS and N64 have none: they are looked at in the live preview, or not at all. */
  const pocket = (): boolean => { try { return !!coreSystem(String(JSON.parse(ctx.readText('rom.json') || '{}').system).toLowerCase()); } catch { return true; } };
  const viewer = (): string => names.find((n) => (ctx.list().includes('rom.json') && !pocket() ? /^preview\.look$/ : lookRe).test(n)) || '', playable = () => !!viewer();
  /** What still has to be checked before "done" is believed; empty when nothing is missing. */
  const unchecked = (): string[] => {
    if (!rev) return [];
    const rom = ctx.list().includes('rom.json'), out: string[] = [];
    if (rom && canBuild && builtRev < rev) out.push(builtRev < 0 ? 'the project was never built successfully: run project.build and fix what it reports' : 'files changed after the last successful build: run project.build again');
    if ((rom ? canBuild && playable() : gameTouched || names.some((n) => lookRe.test(n) && !/^game\./.test(n))) && canLook && lookedRev < rev) out.push('nobody has played the current version: run ' + (viewer() || 'game.play') + (viewer() === 'preview.look' ? '' : ' with a script that reaches what you changed') + ', and look at the result');
    return out;
  };
  const report = (): AgentReport => {
    const open = [...plan.filter((p) => !p.done).map((p) => 'Not finished: ' + p.text), ...unchecked().map((u) => 'Not checked: ' + u)];
    const last = [...checks].reverse().filter((c, i, a) => a.findIndex((x) => x.tool === c.tool) === i);
    for (const c of last) if (!c.ok) open.push(`The last ${c.tool} found a problem: ${short(c.text, 200)}`);
    if (rev && canBuild && ctx.list().includes('rom.json') && !playable()) open.push('Not played: the tools cannot run games for this system. Try it in the preview.');
    if (why) open.push(why);
    return { status, summary: summary || (status === 'done' ? 'Finished.' : ''), changed: [...changed].map(([path, st]) => ({ path, status: st })), checks: checks.map(({ rev: r, ...c }) => ({ ...c, stale: r < rev })), open: [...new Set(open)], plan, steps: step, toolCalls: calls };
  };

  const compose = (keep: number): Msg[] => {
    const system = o.system || agentPrompt({ tools: o.tools, kbIndex: o.kbIndex, vision: o.vision, kind: o.kind });
    const out: Msg[] = [{ role: 'system', content: system }, ...(o.history || []).slice(-8), { role: 'user', content: '# Goal\n' + o.goal + '\n\n# Project files\n' + (ctx.list().slice(0, 200).join('\n') || '(empty project)') + (early.length ? '\n\n# The person added\n' + early.join('\n') : '') }];
    turns.forEach((t, i) => {
      const fresh = i >= turns.length - keep, latest = i === turns.length - 1;
      out.push({ role: 'assistant', content: (fresh ? t.reply : shrink(t.reply)) || '(empty reply)' });
      const text = [
        ...t.notes.map((n) => (fresh ? n : short(n, 200))),
        ...t.results.map((r) => (fresh ? `<result tool="${r.tool}" args='${short(r.args, 160)}' ${r.ok ? 'ok' : 'FAILED'}>\n${r.text}\n</result>` : `(earlier) ${r.tool} ${short(r.args, 80)}: ${r.ok ? '' : 'failed, '}${short(r.text, 140)}`))
      ];
      if (t.said?.length) text.push('# The person says now\n' + t.said.join('\n') + (latest ? '\nFollow this from now on; it comes before the plan.' : ''));
      if (latest) {
        const pics = t.results.flatMap((r) => r.images);
        if (pics.length && !o.vision) text.push(`(${pics.length} screenshot${pics.length > 1 ? 's' : ''} exist${pics.length > 1 ? '' : 's'}, but you cannot see pictures: use the measurements above, or ask game.play for "letters": true.)`);
        if (plan.length) text.push('# Your plan so far\n' + planText(plan));
        text.push(`Step ${step} of at most ${limits.steps}.` + (step >= limits.steps - 1 ? ' This is the LAST step: finish what you can and send <pf-done> with an honest summary.' : ''));
        const body = text.join('\n\n');
        out.push({ role: 'user', content: o.vision && pics.length ? [{ type: 'text', text: body }, ...pics.slice(-4).map((url): Part => ({ type: 'image_url', image_url: { url } }))] : body });
      } else out.push({ role: 'user', content: text.join('\n') || '(no results)', ...(i === turns.length - keep - 1 ? { cache: true } : {}) });   // up to here nothing changes in the next request
    });
    return out;
  };

  /** One model answer, waiting out rate limits and retrying short network trouble. */
  const think = async (): Promise<string> => {
    let keep = Math.max(2, limits.fresh);
    for (const tries = noTries(); ;) {
      try { return await guard(o.ask(compose(keep), stopper.signal, pause)); }
      catch (e) {
        if (stopper.signal.aborted) throw e;
        const code = (e as { status?: number }).status ?? (e instanceof TypeError ? 0 : -1), message = (e as Error).message || String(e);
        if ((code === 413 || /too large|context length|too much context/i.test(message)) && keep > 1) { keep = 1; continue; }
        const { tried, retryAfter, code: kind } = e as { tried?: boolean; retryAfter?: number; code?: Trouble };
        const ms = tried ? null : nextWait({ status: code, code: kind, retryAfter }, tries), reason = code === 429 ? 'The AI provider asked us to slow down.' : 'The AI provider had a problem: ' + short(message, 120);
        if (ms === null || now() + ms >= deadline) throw e;
        emit({ type: 'wait', ms, reason }); await guard(sleep(ms));
      }
    }
  };

  const applyOps = async (ops: Op[], notes: string[]) => {
    if (!ops.length) return;
    const exists = new Set(ctx.list()), files: FileMap = {};
    for (const op of ops) if (exists.has(op.path)) files[op.path] = ctx.readText(op.path) ?? { bin: true, id: '', size: 0, mime: 'application/octet-stream' };
    for (const c of planChanges(files, ops)) {
      const real = !c.noop && !(c.after === null && c.status !== 'delete');
      if (real) { if (c.status === 'delete') await guard(ctx.remove(c.path)); else await guard(ctx.write(c.path, c.after!)); touch(c.path, c.status); }
      emit({ type: 'change', path: c.path, status: c.status, add: c.add, del: c.del, problems: c.problems });
      notes.push(`${c.path}: ${!real ? 'NOT changed' : c.status === 'create' ? `created, ${c.add} lines` : c.status === 'delete' ? 'deleted' : `changed, +${c.add} -${c.del} lines`}.` + (c.problems.length ? ' ' + c.problems.join(' ') : '') + (c.problems.some((p) => /did not match/.test(p)) ? ' Read the file and copy the SEARCH lines exactly, without line numbers.' : ''));
    }
    const same = ops.filter((op) => !notes.some((n) => n.startsWith(op.path + ':'))).map((op) => op.path);
    for (const p of new Set(same)) notes.push(`${p}: already exactly like that, nothing changed.`);
  };

  const runCall = async (asked: Call): Promise<Result> => {
    const like = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, ''), id = ++calls, tool = tools.get(asked.tool) || o.tools.find((t) => like(t.name) === like(asked.tool)), c: Call = tool ? { tool: tool.name, args: fitArgs(tool, asked.args) } : asked, args = stable(c.args), had = new Set(ctx.list()); let r: ToolResult;
    emit({ type: 'call', id, tool: c.tool, args: c.args });
    if (!tool) { const near = names.filter((n) => n.split('.')[1] === c.tool.split(/[._]/).pop() || n.startsWith(c.tool.split('.')[0] + '.')); r = { ok: false, text: `There is no tool "${c.tool}". ${near.length ? 'Did you mean ' + near.join(', ') + '?' : 'Tools: ' + names.join(', ')}` }; }
    else {
      const lacking = Object.entries(tool.args).filter(([k, v]) => !/^\w+\?/.test(v) && (c.args[k] === undefined || c.args[k] === '')).map(([k, v]) => `"${k}" (${v})`);
      if (lacking.length) r = { ok: false, text: `${c.tool} needs ${lacking.join(' and ')}.` };
      else try { r = await guard(tool.run(c.args, ctx)); } catch (e) { if (stopper.signal.aborted) throw e; r = { ok: false, text: 'The tool failed: ' + ((e as Error).message || String(e)) }; }
    }
    const ok = r.ok !== false, before = rev, has = new Set(ctx.list());
    for (const p of r.changed || []) touch(p, !has.has(p) ? 'delete' : had.has(p) ? 'modify' : 'create');
    if (buildRe.test(c.tool)) { if (ok) builtRev = rev; } else if (lookRe.test(c.tool) && ok) lookedRev = rev;
    if (buildRe.test(c.tool) || lookRe.test(c.tool)) checks.push({ step, tool: c.tool, ok, text: short(r.text.split('\n').slice(0, ok ? 1 : 3).join(' '), 300), stale: false, rev: Math.max(before, rev) });
    let text = fit(r.text, limits.resultChars);
    const key = c.tool + args + '\0' + r.text, seen = { n: (repeats.get(key)?.n || 0) + 1, ok }; repeats.set(key, seen);
    if (seen.n >= 3) { text += `\n\nYou have made this exact call ${seen.n} times and got the same result. Repeating it will not help: change something else, try another way, or finish and say what is blocking you.`; if (seen.n > 3) nudged = true; }
    emit({ type: 'result', id, tool: c.tool, ok, text });
    for (const url of r.images || []) emit({ type: 'image', id, url });
    return { tool: c.tool, args, ok, text, images: r.images || [] };
  };
  /** Only plain reading runs side by side; building and playing depend on what came before. */
  const alone = (c: Call) => !!tools.get(c.tool)?.writes || !/^(files|kb|docs|assets?)\./.test(c.tool);

  if (o.resume) {
    const r = o.resume; step = r.step; calls = r.toolCalls; plan = r.plan; limits.steps += step; limits.toolCalls += calls;
    turns.push(...r.turns.map((t) => ({ ...t, notes: t.notes.slice(), results: t.results.map((x) => ({ ...x, images: [] })) })));
    for (const c of r.changed) touch(c.path, c.status);                        // nothing counts as checked any more
    if (turns.length) turns[turns.length - 1].notes.push(r.note); else early.push(r.note);
    if (plan.length) emit({ type: 'plan', plan });
  }
  try {
    while (step < limits.steps) {
      if (now() >= deadline) { why = `The time limit of ${limits.minutes} minutes was reached.`; break; }
      step++; emit({ type: 'step', step, of: limits.steps }); hear();
      const raw = await think(), reply = parseAgentReply(raw), turn: Turn = { reply: raw, notes: reply.errors.slice(), results: [] };
      if (reply.prose) emit({ type: 'text', text: reply.prose });
      if (reply.plan?.length) { plan = reply.plan; emit({ type: 'plan', plan }); }
      await applyOps(reply.ops, turn.notes);
      let skipped = 0;
      for (let i = 0; i < reply.calls.length;) {
        const room = limits.toolCalls - calls; if (room <= 0) { skipped = reply.calls.length - i; break; }
        let j = i + 1; if (!alone(reply.calls[i])) while (j < reply.calls.length && j - i < Math.min(6, room) && !alone(reply.calls[j])) j++;
        turn.results.push(...await Promise.all(reply.calls.slice(i, j).map(runCall))); i = j;
      }
      if (skipped) turn.notes.push(`The limit of ${limits.toolCalls} tool calls is reached; ${skipped} call(s) were not run. Finish with <pf-done> and say what is open.`);
      if (reply.done !== null) {
        const missing = [...reply.errors.length ? ['part of your reply could not be read (see above)'] : [], ...turn.results.filter((r) => !r.ok).slice(-1).map((r) => `${r.tool} just failed`), ...unchecked()];
        if (!missing.length || refused >= 2) { turns.push(turn); if (step < limits.steps && hear()) { save(); continue; } turns.pop(); summary = reply.done || reply.prose; status = missing.length ? 'unverified' : 'done'; break; }
        refused++; turn.notes.push('<pf-done> was not accepted yet:\n' + missing.map((x) => '- ' + x).join('\n') + '\nDo that now, then finish.');
      } else if (!reply.calls.length && !reply.ops.length) {
        // A model that only talks is either finished or lost: ask once, then take its word, checked like any other.
        if (++idle >= 2) { turns.push(turn); if (step < limits.steps && hear()) { save(); continue; } turns.pop(); summary = reply.prose; const m = unchecked(); status = m.length || !reply.prose ? 'stuck' : 'done'; if (status === 'stuck') why = 'The model stopped sending actions.'; break; }
        turn.notes.push('Your reply had no complete block, so nothing happened. Send a <pf-call> or a file change to go on, or <pf-done>summary</pf-done> to finish.');
      } else idle = 0;
      turns.push(turn); save();
      if (nudged) { status = 'stuck'; why = 'The model kept repeating the same call with the same result.'; break; }
      if (skipped) { if (limits.toolCalls - calls <= 0 && step >= 2 && turns[turns.length - 2]?.notes.some((n) => n.startsWith('The limit of'))) { why = `The limit of ${limits.toolCalls} tool calls was reached.`; break; } }
    }
    if (status === 'limit' && !why) why = `The limit of ${limits.steps} steps was reached.`;
  } catch (e) {
    if (stopped()) { status = 'stopped'; why = 'You stopped the work.'; }
    else if (stopper.signal.aborted) { status = 'limit'; why = `The time limit of ${limits.minutes} minutes was reached.`; }
    else { status = 'error'; why = (e as Error).message || String(e); emit({ type: 'error', message: why }); }
  } finally { done = true; clearTimeout(timer); o.signal?.removeEventListener('abort', onAbort); }
  const r = report(); emit({ type: 'done', report: r }); return r;
}

const WORD = { create: 'created', modify: 'changed', delete: 'deleted' } as const;
/** One line for the result. "Checked" is only said when the last version really was looked at, built or played. */
export function headline(r: Pick<AgentReport, 'status' | 'changed' | 'checks'>): string {
  const proven = r.checks.some((c) => !c.stale && c.ok);
  const done = r.changed.length ? (proven ? 'Done and checked.' : 'Done.') : proven ? 'Checked. No files were changed.' : 'Finished. No files were changed.';
  return { done, unverified: 'Finished, but not everything was checked.', limit: 'Stopped at a limit before it was finished.', stuck: 'Stopped: no progress.', stopped: 'Stopped by you.', error: 'Stopped by an error.' }[r.status];
}
/** The report in plain words, for the chat. */
export function reportText(r: AgentReport): string {
  const head = headline(r);
  const seen = r.checks.filter((c) => !c.stale), rank = (p: string) => (p.startsWith('exports/') ? 0 : /\.(c|h|js|ts|tsx|html|s|asm|py)$/i.test(p) ? 1 : 2), files = [...r.changed].sort((a, b) => rank(a.path) - rank(b.path));
  return [head, r.summary, r.changed.length && 'Files:\n' + files.slice(0, 6).map((c) => `- ${c.path} (${WORD[c.status]})`).join('\n') + (files.length > 6 ? `\n- and ${files.length - 6} more` : ''), seen.length && 'Checked:\n' + seen.slice(-6).map((c) => `- ${c.ok ? 'OK' : 'Problem'}: ${c.text}`).join('\n'), r.open.length && 'Still open:\n' + r.open.map((x) => '- ' + x).join('\n')].filter(Boolean).join('\n\n');
}
