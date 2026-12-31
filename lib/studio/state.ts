/* One small external store for the whole studio (useSyncExternalStore).
   Selectors must return primitives or stable references. */
import { useSyncExternalStore } from 'react';
import type { Project, StoreMode } from '../core/store';
import type { Prefs } from '../core/prefs';
import type { Kind } from '../core/home';
import { DEFAULTS } from '../core/prefs';
import type { ConflictWhy } from '../core/safekeeping';
import type { LogEntry, Picked } from '../preview/host';
import type { Change } from '../ai/protocol';
import type { ProviderId } from '../ai/providers';
import type { Usage } from '../ai/usage';

export type View = 'projects' | 'code' | 'preview' | 'ai' | 'terminal' | 'settings';
export interface Meta { id: string; name: string; template: string | null; updatedAt: number; files: number; bytes: number; entry: string; createdAt?: number; deletedAt?: number; kind?: Kind; system?: string }
export interface Toast { id: number; text: string; kind: '' | 'ok' | 'bad'; action?: { label: string; run: () => void } }
export interface DialogReq {
  title: string; message?: string; ok?: string; cancel?: string; danger?: boolean; /** Start on Cancel, so a stray Enter does not go on. */ careful?: boolean;
  input?: { label: string; value?: string; placeholder?: string; multiline?: boolean; type?: string };
  resolve(v: string | boolean | null): void;
}
export interface RtErr { path: string; line: number; col: number; message: string }
/** What the agent is doing, for the chat. */
export type AgentItem =
  | { kind: 'text'; text: string }
  | { kind: 'call'; id: number; tool: string; label: string; ok?: boolean; result?: string; images: string[] }
  | { kind: 'change'; path: string; status: 'create' | 'modify' | 'delete'; add: number; del: number; problems: string[] }
  | { kind: 'wait'; text: string } | { kind: 'thought'; text: string } | { kind: 'said'; text: string };
export interface AgentView { step: number; of: number; plan: { text: string; done: boolean }[]; items: AgentItem[]; running: boolean; checkpoint: boolean; /** Finished files to save, such as an HTML port. */ files?: string[]; usage?: Usage }

export interface AIState {
  busy: boolean; stream: string; reasoning: string; error: string | null;
  proposal: Change[] | null; proposalPrompt: string; images: string[]; cut: boolean; agent: AgentView | null;
  /** Messages for the agent that it has not read yet. */ queue: { id: number; text: string }[];
  /** Why the answer is delayed; `until` is a clock time. */ notice: { text: string; until?: number } | null;
  /** The provider ran out: others that could go on. */ offer: { text: string; from: ProviderId; to: ProviderId[] } | null;
}

export interface State {
  boot: 'loading' | 'ready';
  storeMode: StoreMode; storeNote: string;
  prefs: Prefs;
  view: View;
  projects: Meta[];
  project: Project | null;
  rev: number;
  file: string | null;
  save: 'saved' | 'pending' | 'saving' | 'error';
  saveErr: { text: string; full: boolean } | null;   // stays until a save works again
  conflict: ConflictWhy | null;          // another tab changed or deleted the open project, and this tab has changes too
  trash: Meta[];                         // Recently deleted
  backupAt: number; backupLater: number; // when the last backup was made, and when the reminder was dismissed
  logs: LogEntry[]; errorsSinceRun: number;
  status: string; page: string; patch: string;
  rtErr: RtErr | null;
  picked: (Picked & { file?: string; line?: number }) | null;
  picking: boolean;
  toasts: Toast[];
  dialog: DialogReq | null;
  sheet: string | null;
  aiConnected: boolean;
  aiReady: string[];                     // providers usable from this browser
  houseOn: boolean;                      // the site offers built-in AI
  ai: AIState;
  engine: 'rust-wasm' | 'zig-wasm' | 'typescript';
  isolated: boolean;
  liveUrl: string;                       // a sandbox dev server shown in the preview
  romlab: string;                        // ROM open in the ROM Lab sheet
  discover: 'games' | 'ask' | 'sites';   // the open part of Discover
  level: string;                         // level file to open in Level Studio ('' keeps the one being edited)
  consoleOpen: boolean;
}

export const AI_IDLE: AIState = { busy: false, stream: '', reasoning: '', error: null, proposal: null, proposalPrompt: '', images: [], cut: false, agent: null, notice: null, offer: null, queue: [] };

let state: State = {
  boot: 'loading', storeMode: 'checking', storeNote: '', prefs: { ...DEFAULTS }, view: 'projects',
  projects: [], project: null, rev: 0, file: null, save: 'saved', saveErr: null, conflict: null, trash: [], backupAt: 0, backupLater: 0,
  logs: [], errorsSinceRun: 0, status: 'Idle', page: '', patch: '', rtErr: null, picked: null, picking: false,
  toasts: [], dialog: null, sheet: null, aiConnected: false, aiReady: [], houseOn: false, ai: AI_IDLE, engine: 'typescript', isolated: false, liveUrl: '', consoleOpen: false, romlab: '', discover: 'games', level: ''
};
const subs = new Set<() => void>();

export const get = (): State => state;
export function set(patch: Partial<State> | ((s: State) => Partial<State>)): void {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  subs.forEach((f) => f());
}
export function setAI(patch: Partial<AIState>): void { set((s) => ({ ai: { ...s.ai, ...patch } })); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useS<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state), () => sel(state));
}

/* A tiny event bus for imperative widgets (editor, preview, terminal). */
type Events = {
  files: { paths?: string[] };                 // files changed outside the editor
  run: { reason?: string };
  reveal: { path: string; line: number; col: number; /** Characters to select. */ len?: number };
  pick: { on: boolean };
  eval: { code: string };
  editorCmd: { cmd: string; arg?: string };
};
const handlers: { [K in keyof Events]?: Set<(e: Events[K]) => void> } = {};
export const bus = {
  on<K extends keyof Events>(k: K, f: (e: Events[K]) => void): () => void {
    const s = (handlers[k] ||= new Set() as never) as Set<(e: Events[K]) => void>;
    s.add(f); return () => { s.delete(f); };
  },
  emit<K extends keyof Events>(k: K, e: Events[K]): void { (handlers[k] as Set<(e: Events[K]) => void> | undefined)?.forEach((f) => f(e)); }
};
