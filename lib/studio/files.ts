/* Changes to several files at once. Each can be undone from its message; those that lose something make a checkpoint first. */
import { get, set } from './state';
import { confirm, replaceFiles, secure, toast } from './actions';
import { moveInSpace } from './workspace';
import { copyName, expand, movesInto, type Moves } from '../core/filetree';
import { applyRefs, findRefs, type FileRefs } from '../core/refs';
import type { FileEntry, FileMap } from '../core/paths';

const same = (a: FileEntry | undefined, b: FileEntry | undefined) => a === b || (typeof a === 'object' && typeof b === 'object' && a.id === b.id);

/** Writes these entries (null removes one) and offers Undo, which puts back only files nobody touched since. */
export async function changeFiles(label: string | null, done: string, edits: Record<string, FileEntry | null>, focus?: string, onUndo?: () => void): Promise<boolean> {
  const id = get().project?.id;
  if (!id || (label && !(await secure(label))) || get().project?.id !== id) return false;
  const old: FileMap = get().project!.files, next: FileMap = { ...old }, was = get().file;
  for (const [p, e] of Object.entries(edits)) if (e === null) delete next[p]; else next[p] = e;
  replaceFiles(next, focus);
  toast(done, 'ok', { label: 'Undo', run: () => {
    const p = get().project; if (p?.id !== id) { toast('Open that project again to undo this from History.', 'bad'); return; }
    const back: FileMap = { ...p.files }; let kept = 0;
    for (const [f, e] of Object.entries(edits)) {
      if (!same(p.files[f], e ?? undefined)) { kept++; continue; }
      if (old[f] === undefined) delete back[f]; else back[f] = old[f];
    }
    onUndo?.();
    replaceFiles(back, was || undefined);
    toast(kept ? 'Undone, except for ' + kept + ' file' + (kept === 1 ? '' : 's') + ' changed since. History has the version before.' : 'Undone.', kept ? '' : 'ok');
  } });
  return true;
}

/* ----- move, rename, copy, delete ----- */
const count = (n: number) => n + ' file' + (n === 1 ? '' : 's');
/** References that a move broke, waiting for the person's choice in the "refs" sheet. */
export let pending: FileRefs[] = [];

/** Moves or renames files, takes their tab, page and game settings along, and offers to update references to them. */
export async function applyMoves({ moves, taken }: Moves): Promise<void> {
  if (taken.length) toast((taken.length === 1 ? taken[0] + ' exists already.' : count(taken.length) + ' with these names exist already.') + ' Nothing was replaced.', 'bad');
  const p = get().project; if (!p || !moves.length) return;
  const edits: Record<string, FileEntry | null> = {}, back = moves.map(([a, b]): [string, string] => [b, a]);
  for (const [from] of moves) edits[from] = null;
  for (const [from, to] of moves) edits[to] = p.files[from];
  const along = (list: [string, string][]) => {
    const to = new Map(list), now = get().project!, { page, file } = get();
    moveInSpace(list);
    if (now.emu) now.emu = Object.fromEntries(Object.entries(now.emu).map(([f, v]) => [to.get(f) ?? f, v]));
    if (to.has(page)) set({ page: to.get(page)! });
    return file ? to.get(file) : undefined;
  };
  const one = moves.length === 1, file = get().file;
  along(moves);                                                                             // first, so the editor finds the cursor's place under the new name
  if (!(await changeFiles(null, one ? 'Now ' + moves[0][1] + '.' : 'Moved ' + count(moves.length) + '.', edits, moves.find(([f]) => f === file)?.[1], () => along(back)))) return;
  pending = findRefs(get().project!.files, moves);
  if (pending.length) set({ sheet: 'refs' });
}
export async function updateRefs(list: FileRefs[]): Promise<void> {
  const files = get().project?.files || {}, edits: Record<string, string> = {}; let n = 0;
  for (const f of list) { const t = files[f.path]; if (typeof t === 'string') { edits[f.path] = applyRefs(t, f.refs); n += f.refs.length; } }
  set({ sheet: null });
  if (n) await changeFiles('Before updating references', 'Updated ' + n + ' reference' + (n === 1 ? '' : 's') + ' in ' + count(Object.keys(edits).length) + '.', edits);
}
export const moveTo = (picked: string[], dir: string): Promise<void> => applyMoves(movesInto(Object.keys(get().project?.files || {}), picked, dir));
export function duplicateFile(path: string): void {
  const files = get().project?.files; if (!files || files[path] === undefined) return;
  const to = copyName(path, Object.keys(files));
  void changeFiles(null, 'Copied to ' + to + '.', { [to]: files[path] }, to);
}
/** Deletes files and whole folders after asking. */
export async function deleteFiles(picked: string[]): Promise<boolean> {
  const list = expand(Object.keys(get().project?.files || {}), picked); if (!list.length) return false;
  const what = list.length === 1 ? list[0] : picked.length === 1 ? picked[0] + ' and its ' + count(list.length) : count(list.length);
  if (!(await confirm('Delete ' + what + '?', 'You can bring ' + (list.length === 1 ? 'it' : 'them') + ' back from History.', 'Delete', true))) return false;
  return changeFiles('Before deleting ' + (picked.length === 1 ? picked[0] : count(list.length)), 'Deleted ' + (list.length === 1 ? list[0] : count(list.length)) + '.', Object.fromEntries(list.map((p) => [p, null])));
}
