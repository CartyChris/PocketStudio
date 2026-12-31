'use client';
/* The parts of the studio that are not needed for the first screen, what warms them up, and what fetches them in quiet moments. */
import { later, laterPane, laterSheet } from './later';
import { useThree } from './PaneToggles';
import { useS } from '@/lib/studio/state';
import { loadAgent, loadTemplates } from '@/lib/studio/actions';
import { zipper } from '@/lib/core/zip';
import { thrifty } from '@/lib/core/browser';

type Fetched = { load(): Promise<unknown> };

export const AIPane = laterPane('ai', 'AI', () => import('./AIPane').then((m) => m.AIPane), () => { const three = useThree(), code = useS((s) => s.view === 'code'), sheet = useS((s) => s.sheet === 'models' || s.sheet === 'providers'); return (three && code) || sheet; });
export const TerminalPane = laterPane('terminal', 'Terminal', () => import('./TerminalPane').then((m) => m.TerminalPane));
export const SettingsPane = laterPane('settings', 'Settings', () => import('./SettingsPane').then((m) => m.SettingsPane));
export const PlaytestPanel = later('AI test', () => import('./PlaytestPanel').then((m) => m.PlaytestPanel));
export const SafetyPanel = later('Safety check', () => import('./SafetyPanel').then((m) => m.SafetyPanel));
/** What a link to a shared project holds. Drawn by Studio.tsx when the address is such a link. */
export const Incoming = later('Shared project', () => import('./ShareSheet').then((m) => m.Incoming), () => null);

/** By the name buttons give in data-later. */
const SHEETS: Record<string, ReturnType<typeof laterSheet>> = {
  history: laterSheet(['history'], 'History', () => import('./HistorySheet').then((m) => m.HistorySheet), true),
  search: laterSheet(['search'], 'Search in all files', () => import('./SearchSheet').then((m) => m.SearchSheet), true),
  go: laterSheet(['goto', 'symbols'], 'Go to', () => import('./GoSheet').then((m) => m.GoSheet)),
  share: laterSheet(['share'], 'Share project', () => import('./ShareSheet').then((m) => m.ShareSheet)),
  discover: laterSheet(['discover'], 'Discover', () => import('./Discover').then((m) => m.Discover), true),
  console: laterSheet(['starters'], 'New console game', () => import('./StarterSheet').then((m) => m.StarterSheet), true),
  level: laterSheet(['level'], 'Level Studio', () => import('./LevelStudio').then((m) => m.default), true),
  pixel: laterSheet(['pixel'], 'Pixel Studio', () => import('./PixelStudio').then((m) => m.default), true),
  tune: laterSheet(['tune'], 'Tune Lab', () => import('./TuneLab').then((m) => m.default), true),
  sound: laterSheet(['soundlab'], 'Sound Lab', () => import('./SoundLab').then((m) => m.default), true),
  port: laterSheet(['port'], 'Game to one HTML file', () => import('./PortSheet').then((m) => m.PortSheet)),
  engine: laterSheet(['engine'], 'Game engines', () => import('./EngineLab').then((m) => m.default), true),
  rom: laterSheet(['romlab'], 'ROM Lab', () => import('./RomLab').then((m) => m.RomLab), true)
};
export function LaterSheets() { return <>{Object.entries(SHEETS).map(([id, S]) => <S key={id} />)}</>; }

const PARTS: Record<string, Fetched> = { ...SHEETS, ai: AIPane, terminal: TerminalPane, settings: SettingsPane, templates: { load: loadTemplates } };
/** A finger or the keyboard reached a button that opens a part: start fetching it before it is pressed. */
export function warm(e: Event): void {
  const id = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-later]')?.dataset.later : undefined;
  if (id && PARTS[id]) void PARTS[id].load().catch(() => {});
}
/** Does something with a part on the screen, once it is there. */
export const once = (part: Fetched, then: () => void): void => { void part.load().then(() => setTimeout(then, 60)).catch(() => {}); };
export const focusComposer = (): void => once(AIPane, () => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus());

const quiet = () => new Promise<void>((r) => { if (typeof requestIdleCallback === 'function') requestIdleCallback(() => r(), { timeout: 4000 }); else setTimeout(r, 300); });
/** Fetches everything else one by one while nothing happens, so it opens at once and is there without a connection. Not when the person
    saves data or the connection is slow: then each part is fetched when it is opened. */
export async function fetchRest(): Promise<void> {
  const rest: Fetched[] = [{ load: loadAgent }, AIPane, { load: () => import('./PreviewPane').then((m) => m.loadPreview()) }, { load: loadTemplates }, { load: zipper }, ...Object.values(SHEETS), SettingsPane, TerminalPane, PlaytestPanel, SafetyPanel];
  for (const p of rest) { await quiet(); if (thrifty()) return; await p.load().catch(() => {}); }
}
