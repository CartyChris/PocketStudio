// What is kept of an agent run so it can go on after the page was closed: small, text only, saved with the project.
import type { FileMap } from '../core/paths';
import { isBin } from '../core/paths';
import type { AgentReport } from './loop';
import type { PlanItem } from './protocol';

export interface SavedResult { tool: string; args: string; ok: boolean; text: string }
export interface SavedTurn { reply: string; notes: string[]; results: SavedResult[]; said?: string[] }
/** The loop's own state between two steps. */
export interface LoopState { step: number; toolCalls: number; plan: PlanItem[]; changed: AgentReport['changed']; turns: SavedTurn[] }
export interface AgentSave extends LoopState {
  v: 1; goal: string; at: number;
  /** One short mark per file, to see what changed while the agent was away. */
  marks: Record<string, string>;
  /** The snapshot made before the run. */ checkpoint?: string;
  /** Why it ended; missing when the page simply went away. */ why?: 'stopped' | 'limit' | 'error';
}

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36) + '.' + s.length; };
export const marksOf = (files: FileMap): Record<string, string> => Object.fromEntries(Object.entries(files).map(([p, e]) => [p, isBin(e) ? 'b:' + e.id : hash(e)]));

/** What the model is told when it goes on. */
export function resumeNote(save: AgentSave, files: FileMap): string {
  const now = marksOf(files), was = save.marks || {}, list = (what: string, p: string[]) => (p.length ? `\n- ${what}: ${p.slice(0, 20).join(', ')}${p.length > 20 ? ` and ${p.length - 20} more` : ''}` : '');
  const diff = list('changed', Object.keys(now).filter((p) => was[p] !== undefined && was[p] !== now[p])) + list('new', Object.keys(now).filter((p) => was[p] === undefined)) + list('gone', Object.keys(was).filter((p) => now[p] === undefined));
  return 'The work was interrupted here and goes on now. A running game or preview was closed, and earlier checks no longer count: build and look again before you finish.' +
    (diff ? '\nSince the last step these files are different, so read them again before you edit them:' + diff : '\nThe files are as you left them.');
}

/** "The AI stopped at step 7 when the page closed." */
export function resumeTitle(s: AgentSave): string {
  const at = ` at step ${s.step + (s.why === 'limit' ? 0 : 1)}`;
  return s.why === 'stopped' ? `You stopped the AI${at}.` : s.why === 'limit' ? `The AI reached its limit${at}.` : s.why === 'error' ? `The AI stopped${at} because of a problem.` : `The AI stopped${at} when the page closed.`;
}

/** A stored record is untrusted: anything odd means there is nothing to resume. */
export function readSave(v: unknown): AgentSave | null {
  const s = v as AgentSave | undefined;
  if (!s || typeof s !== 'object' || s.v !== 1 || typeof s.goal !== 'string' || !Number.isFinite(s.step) || !Number.isFinite(s.toolCalls) || !Array.isArray(s.turns) || !Array.isArray(s.plan) || !Array.isArray(s.changed)) return null;
  return s.turns.every((t) => t && typeof t.reply === 'string' && Array.isArray(t.notes) && Array.isArray(t.results)) ? s : null;
}
