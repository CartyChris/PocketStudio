import type { Prefs } from '../core/prefs';

export interface Stats { line: number; col: number; lines: number; problems: number; cursors: number }
export interface EditorEvents {
  onChange(path: string, text: string): void;
  onStats(s: Stats): void;
  onRun(): void; onSave(): void; onFiles(): void;
}
/** What the studio needs from an editor; implemented by CodeMirror (touch) and Monaco (desktop). */
export interface EditorHost {
  readonly kind: 'codemirror' | 'monaco';
  open(path: string, text: string): void;
  /** Files changed outside the editor: drop cached models whose text differs. */
  sync(files: Record<string, string>): void;
  reveal(line: number, col: number): void;
  setError(err: { line: number; message: string } | null): void;
  cmd(name: 'undo' | 'redo' | 'find' | 'format' | 'comment' | 'problems'): void | Promise<void>;
  key(act: string): void;
  setPrefs(p: Prefs): void;
  refreshTheme(): void;
  focus(): void;
  dispose(): void;
}
