/* How the rest of the studio opens a tune: a tap on music/<name>.tune.json opens Tune Lab with it. */
import { openFile } from '../studio/actions';
import { set } from '../studio/state';
import { TUNE_FILE } from './model';

/** The file Tune Lab should load when it opens; it clears this once it has. */
export const wanted = { path: '' };
export const isTune = (path: string): boolean => TUNE_FILE.test(path);
export function openTune(path: string): void { wanted.path = path; openFile(path, 'code'); set({ sheet: 'tune' }); }
