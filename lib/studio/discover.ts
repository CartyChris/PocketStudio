/* What Discover does with a find: opens a free game as a project of its own, or adds it to the open one. */
import { Store, uid } from '../core/store';
import { mimeOf, type FileMap } from '../core/paths';
import { library, type Game } from '../library/catalog';
import { getGame } from '../library/get';
import { bus, get, set } from './state';
import { createProject, openProject, replaceFiles, secure, toast } from './actions';

export const FROM = 'Discover';
export async function gameById(id: string): Promise<Game | undefined> { return (await library()).games.find((g) => g.id === id); }
/** A game that was opened before is opened again as it was, with its saves. */
export const already = (g: Game): string | undefined => get().projects.find((p) => p.template === FROM && (p.name === g.t.trim().slice(0, 60) || p.name === g.t))?.id;

async function filesOf(g: Game, onProgress?: (part: number) => void, signal?: AbortSignal): Promise<{ files: FileMap; rom: string }> {
  const got = await getGame(await library(), g, onProgress, signal), id = uid(), mime = mimeOf(got.name);
  await Store.putBlob(id, new Blob([got.bytes as BlobPart], { type: mime }));
  return { files: { [got.name]: { bin: true, id, size: got.bytes.length, mime }, 'ABOUT.md': got.about }, rom: got.name };
}
/** Fetches the game, keeps it as a project and starts it. Throws a readable error (GetError has the address of the file). */
export async function playGame(g: Game, onProgress?: (part: number) => void, signal?: AbortSignal): Promise<void> {
  const old = already(g);
  if (old) { if (await openProject(old, 'preview')) { set({ sheet: null }); bus.emit('run', { reason: 'template' }); } return; }
  const { files } = await filesOf(g, onProgress, signal); if (signal?.aborted) return;
  if (await createProject(g.t, files, FROM, 'preview')) { set({ sheet: null }); bus.emit('run', { reason: 'template' }); }
}
/** Adds the game to the open project, for modding or porting it there. */
export async function addGame(g: Game, onProgress?: (part: number) => void, signal?: AbortSignal): Promise<string | null> {
  const p = get().project; if (!p) return null;
  const { files, rom } = await filesOf(g, onProgress, signal); if (get().project?.id !== p.id) { toast('Another project was opened, so nothing was added.', 'bad'); return null; }
  if (Object.keys(p.files).length && !(await secure('Before adding ' + g.t))) return null;
  const about = 'ABOUT ' + rom.replace(/\.\w+$/, '') + '.md', now = get().project!.files;
  replaceFiles({ ...now, [rom]: files[rom], [about]: files['ABOUT.md'] }); return rom;
}
