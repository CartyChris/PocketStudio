/* "New game from this level": the files of the "Level pack platformer" template with its levels swapped for yours. */
export type GameFiles = Record<string, string | { b64: string }>;
const html = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function newGameFiles(template: GameFiles, title: string, level: { file: string; text: string }, sheet: { path: string; b64: string }): GameFiles {
  const out: GameFiles = {};
  for (const [k, v] of Object.entries(template)) if (!/\.level\.json$|^levels\/tiles-.*\.png$/.test(k)) out[k] = v;
  const page = out['index.html']; if (typeof page === 'string') out['index.html'] = page.replace(/Level pack platformer/g, () => html(title));
  out['levels/index.json'] = JSON.stringify({ title, levels: [level.file] }, null, 2) + '\n';
  out[level.file] = level.text;
  out[sheet.path] = { b64: sheet.b64 };
  return out;
}
