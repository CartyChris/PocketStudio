/* Every keyboard shortcut in one table: what the studio listens for (entries with an id, handled in components/Studio.tsx)
   and what the editors and lists do themselves, so the sheet can show them all. "Mod" is Command on Apple devices, else Ctrl. */

export type ShortcutId = 'palette' | 'shortcuts' | 'run' | 'save' | 'ask' | 'console' | 'columns' | 'files' | 'search' | 'tab-next' | 'tab-prev' | 'line' | 'symbol' | 'view-projects' | 'view-code' | 'view-preview' | 'view-ai' | 'view-terminal';
export interface Shortcut { id?: ShortcutId; keys: string; label: string; group: string }

export const SHORTCUTS: Shortcut[] = [
  { id: 'palette', keys: 'Mod+K', label: 'Search actions, files and templates', group: 'Everywhere' },
  { id: 'shortcuts', keys: '?', label: 'This list, when you are not typing', group: 'Everywhere' },
  { id: 'run', keys: 'Mod+Enter', label: 'Run the project', group: 'Everywhere' },
  { id: 'save', keys: 'Mod+S', label: 'Save now', group: 'Everywhere' },
  { id: 'ask', keys: 'Mod+I', label: 'Write to the AI', group: 'Everywhere' },
  { id: 'view-projects', keys: 'Alt+1', label: 'Projects', group: 'Everywhere' },
  { id: 'view-code', keys: 'Alt+2', label: 'Code', group: 'Everywhere' },
  { id: 'view-preview', keys: 'Alt+3', label: 'Preview', group: 'Everywhere' },
  { id: 'view-ai', keys: 'Alt+4', label: 'AI', group: 'Everywhere' },
  { id: 'view-terminal', keys: 'Alt+5', label: 'Terminal', group: 'Everywhere' },
  { id: 'console', keys: 'Ctrl+`', label: 'Show or hide the console', group: 'Everywhere' },
  { id: 'files', keys: 'Mod+P', label: 'Go to a file', group: 'Files' },
  { id: 'search', keys: 'Mod+Shift+F', label: 'Search in all files', group: 'Files' },
  { id: 'tab-next', keys: 'Mod+Shift+.', label: 'Next tab', group: 'Files' },
  { id: 'tab-prev', keys: 'Mod+Shift+,', label: 'Previous tab', group: 'Files' },
  { id: 'columns', keys: 'Mod+B', label: 'Show or hide the files column', group: 'Files' },
  { keys: 'F2', label: 'Rename, in the file list', group: 'Files' },
  { keys: 'Delete', label: 'Delete in the file list, or close a tab', group: 'Files' },
  { keys: 'Shift+→', label: 'Move a tab', group: 'Files' },
  { id: 'line', keys: 'Ctrl+G', label: 'Go to a line', group: 'Editor' },
  { id: 'symbol', keys: 'Mod+Shift+O', label: 'Go to a function, class or label', group: 'Editor' },
  { keys: 'Mod+F', label: 'Find in this file', group: 'Editor' },
  { keys: 'Mod+/', label: 'Turn lines into comments and back', group: 'Editor' },
  { keys: 'Shift+Alt+F', label: 'Format the file', group: 'Editor' },
  { keys: 'Mod+Z', label: 'Undo', group: 'Editor' },
  { keys: 'Mod+Shift+Z', label: 'Redo', group: 'Editor' },
  { keys: '← →', label: 'Move the divider when it has the focus', group: 'Panes' },
  { keys: 'Enter', label: 'Put the divider back where it was at first', group: 'Panes' }
];

const MAC: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Enter: '↩', Delete: '⌦' }, ORDER = ['Ctrl', 'Alt', 'Shift', 'Mod'];
/** The keys to print, in the order people know them. */
export function keysOf(keys: string, mac: boolean): string[] {
  const parts = keys.split('+');
  if (!mac) return parts.map((k) => (k === 'Mod' ? 'Ctrl' : k));
  return [...ORDER.filter((k) => parts.includes(k)), ...parts.filter((k) => !ORDER.includes(k))].map((k) => MAC[k] || k);
}

type Keys = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;
const CODE: Record<string, string> = { '.': 'Period', ',': 'Comma', '`': 'Backquote', 1: 'Digit1', 2: 'Digit2', 3: 'Digit3', 4: 'Digit4', 5: 'Digit5' };
export function hits(e: Keys, keys: string, mac: boolean): boolean {
  const parts = keys.split('+'), key = parts[parts.length - 1], has = (k: string) => parts.includes(k);
  if (key === '?') return e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey;                 // Shift or not depends on the keyboard
  if (e.ctrlKey !== (has('Ctrl') || (has('Mod') && !mac)) || e.metaKey !== (has('Mod') && mac) || e.shiftKey !== has('Shift') || e.altKey !== has('Alt')) return false;
  return CODE[key] ? e.code === CODE[key] || (!e.code && e.key === key) : e.key.toLowerCase() === key.toLowerCase();
}
/** Option with a digit writes a sign that code needs on some Apple keyboards: # on a British one, [ on a German one. In a text field that sign wins. */
export const writes = (e: Keys): boolean => e.altKey && /^[#@[\]{}|\\~]$/.test(e.key);
export const find = (e: Keys, mac: boolean): Shortcut | undefined => SHORTCUTS.find((s) => s.id && hits(e, s.keys, mac));
