import type { Prefs } from '../core/prefs';
import type { Place } from '../core/workspace';

export interface Stats { line: number; col: number; lines: number; problems: number; cursors: number }
export interface EditorEvents {
  onChange(path: string, text: string): void;
  onStats(s: Stats): void;
  onRun(): void; onSave(): void; onFiles(): void;
  /** A small picture of the image that `ref`, written in `path`, points at, as a data address. */
  image?(path: string, ref: string): Promise<string | null>;
}
/** What the studio needs from an editor; implemented by CodeMirror (touch) and Monaco (desktop). */
export interface EditorHost {
  readonly kind: 'codemirror' | 'monaco';
  open(path: string, text: string): void;
  /** Files changed outside the editor: drop cached models whose text differs. */
  sync(files: Record<string, string>): void;
  /** Puts the cursor there, with `len` characters selected, and scrolls to it. */
  reveal(line: number, col: number, len?: number): void;
  /** Where the cursor and the scroll are, and back there again. */
  place(): Place | null;
  goTo(at: Place): void;
  setError(err: { line: number; message: string } | null): void;
  cmd(name: 'undo' | 'redo' | 'find' | 'format' | 'comment' | 'problems'): void | Promise<void>;
  key(act: string): void;
  setPrefs(p: Prefs): void;
  refreshTheme(): void;
  focus(): void;
  dispose(): void;
}
