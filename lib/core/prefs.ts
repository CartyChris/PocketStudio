/* Preferences in localStorage, validated field by field (stored data is untrusted). */
import { THEMES } from './themes';
import { MODEL_RE, PROVIDER_IDS, type ProviderId } from '../ai/providers';

export interface Prefs {
  theme: string; accent: string; density: 'compact' | 'comfortable' | 'roomy'; uiSize: number;
  editor: 'auto' | 'monaco' | 'codemirror'; edSize: number; edWrap: boolean; edLines: boolean; edTab: 2 | 4;
  edComplete: boolean; edLint: boolean; edBrackets: boolean; edMinimap: boolean;
  autoRun: boolean; warnLeave: boolean; lastProject: string;
  aiProvider: ProviderId; aiModel: string; aiAutoApply: boolean; aiAutoRun: boolean; /** The AI works in steps with tools (build, play, look) instead of answering once. */ aiAgent: boolean; /** Go on with another connected free provider when one runs out, without asking. */ aiAutoSwitch: boolean;
  device: 'full' | 'phone' | 'tablet' | 'desktop';
}

export const PREF_KEY = 'pforge.cloud.prefs.v1';
export const DEFAULTS: Prefs = {
  theme: 'midnight', accent: '', density: 'comfortable', uiSize: 15,
  editor: 'auto', edSize: 14, edWrap: false, edLines: true, edTab: 2, edComplete: true, edLint: true, edBrackets: true, edMinimap: false,
  autoRun: false, warnLeave: true, lastProject: '',
  aiProvider: 'openrouter', aiModel: '~anthropic/claude-sonnet-latest', aiAutoApply: false, aiAutoRun: true, aiAgent: true, aiAutoSwitch: false,
  device: 'full'
};

const pickOne = <T,>(v: unknown, list: readonly T[], d: T): T => (list as readonly unknown[]).includes(v) ? v as T : d;
const bool = (v: unknown, d: boolean) => typeof v === 'boolean' ? v : d;

export function sanitize(o: Partial<Record<keyof Prefs, unknown>>): Prefs {
  const p = { ...DEFAULTS };
  p.theme = pickOne(o.theme, THEMES.map((t) => t.id), DEFAULTS.theme);
  p.accent = typeof o.accent === 'string' && /^#[0-9a-f]{6}$/i.test(o.accent) ? o.accent : '';
  p.density = pickOne(o.density, ['compact', 'comfortable', 'roomy'] as const, DEFAULTS.density);
  p.uiSize = pickOne(Number(o.uiSize), [14, 15, 17], DEFAULTS.uiSize);
  p.editor = pickOne(o.editor, ['auto', 'monaco', 'codemirror'] as const, DEFAULTS.editor);
  p.edSize = pickOne(Number(o.edSize), [12, 13, 14, 16, 18], DEFAULTS.edSize);
  p.edTab = pickOne(Number(o.edTab), [2, 4] as const, DEFAULTS.edTab);
  p.edWrap = bool(o.edWrap, DEFAULTS.edWrap); p.edLines = bool(o.edLines, DEFAULTS.edLines);
  p.edComplete = bool(o.edComplete, DEFAULTS.edComplete); p.edLint = bool(o.edLint, DEFAULTS.edLint);
  p.edBrackets = bool(o.edBrackets, DEFAULTS.edBrackets); p.edMinimap = bool(o.edMinimap, DEFAULTS.edMinimap);
  p.autoRun = bool(o.autoRun, DEFAULTS.autoRun); p.warnLeave = bool(o.warnLeave, DEFAULTS.warnLeave);
  p.lastProject = typeof o.lastProject === 'string' ? o.lastProject.slice(0, 80) : '';
  p.aiProvider = pickOne(o.aiProvider, PROVIDER_IDS, DEFAULTS.aiProvider);
  p.aiModel = typeof o.aiModel === 'string' && MODEL_RE.test(o.aiModel) ? o.aiModel : DEFAULTS.aiModel;
  p.aiAutoApply = bool(o.aiAutoApply, DEFAULTS.aiAutoApply); p.aiAutoRun = bool(o.aiAutoRun, DEFAULTS.aiAutoRun); p.aiAgent = bool(o.aiAgent, DEFAULTS.aiAgent); p.aiAutoSwitch = bool(o.aiAutoSwitch, DEFAULTS.aiAutoSwitch);
  p.device = pickOne(o.device, ['full', 'phone', 'tablet', 'desktop'] as const, DEFAULTS.device);
  return p;
}

export function loadPrefs(): { prefs: Prefs; ok: boolean } {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    return { prefs: sanitize(raw ? JSON.parse(raw) : {}), ok: true };
  } catch { return { prefs: { ...DEFAULTS }, ok: false }; }
}
export function savePrefs(p: Prefs): boolean {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); return true; } catch { return false; }
}

/** Monaco is the desktop IDE; touch devices get CodeMirror unless the user overrides. */
export function useMonaco(p: Prefs): boolean {
  if (p.editor === 'monaco') return true;
  if (p.editor === 'codemirror') return false;
  if (typeof window === 'undefined') return false;
  return !matchMedia('(pointer: coarse)').matches && window.innerWidth >= 900;
}
