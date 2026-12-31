// Copies the free games whose licence allows passing them on into library/bundled, so Discover has games to play without a
// connection and inside Claude's artifact. Only permissive licences, and only when the licence text itself is found in the game's own
// repository: it travels with the games (library/bundled/LICENSES.txt).
//   node scripts/bundle-library.mjs <folder with the clones>       (after scripts/make-library.mjs)
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const [dir] = process.argv.slice(2), file = 'library/games.json', lib = JSON.parse(readFileSync(file, 'utf8')), to = 'library/bundled';
const CLONES = { gb: 'database', gba: 'gba-db', nes: 'nes-db', 'rb-nes': 'nes-games', 'rb-gba': 'gba-games', 'rb-md': 'md-games', 'rb-sms': 'sms-games', 'rb-gbc': 'gbc-games', 'rb-snes': 'snes-games' };
const FREE = /^(MIT|Zlib|0BSD|BSD-[23]-Clause|Unlicense|Apache-2\.0|MPL-2\.0|WTFPL-2\.0|FSFAP)$/i, MOST = 32, ROOM = 600 * 1024;
rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true });
for (const g of lib.games) delete g.have;
const want = lib.games.filter((g) => g.l && FREE.test(g.l) && g.k === 'game' && !/D&D/.test(g.t) && g.i && g.z <= ROOM && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+/.test(g.g || '')).sort((a, b) => (b.star || 0) - (a.star || 0) || (b.b ? 1 : 0) - (a.b ? 1 : 0) || a.z - b.z);
const texts = [], names = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING', 'LICENCE', 'license.txt', 'License.txt']; let bytes = 0;
for (const g of want) {
  if (texts.length >= MOST) break;
  const repo = /github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?(?:[/?#]|$)/.exec(g.g)[1]; let text = '';
  for (const n of names) { const r = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${n}`).catch(() => null); if (r?.ok) { text = (await r.text()).trim(); break; } }
  if (!text || !/permission|redistribut|public domain|licen[sc]e|as-is/i.test(text) || /GNU (AFFERO )?GENERAL PUBLIC/i.test(text)) { console.log('no usable licence text:', g.id, repo); continue; }
  const src = join(dir, CLONES[g.id.slice(0, g.id.indexOf(':'))]), pic = join(src, g.i), rom = readFileSync(join(src, g.p));
  const id = g.id.replace(/[^\w-]+/g, '-'), type = { '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[extname(pic).toLowerCase()];
  if (!type || statSync(pic).size > 200 * 1024) continue;
  // As text in JSON: every static host serves that, artifacts too.
  const out = JSON.stringify({ rom: rom.toString('base64'), pic: `data:${type};base64,${readFileSync(pic).toString('base64')}` }); writeFileSync(join(to, id + '.json'), out); bytes += out.length;
  g.have = 1; texts.push(`${'='.repeat(78)}\n${g.t}${g.d ? ', by ' + g.d : ''}\nSource code: https://github.com/${repo}\nLicence: ${g.l}\n\n${text}\n`);
}
writeFileSync(join(to, 'LICENSES.txt'), 'Free games that come with PocketStudio, unchanged, under the licences of their makers.\n\n' + texts.join('\n'));
writeFileSync(file, JSON.stringify(lib)); console.log(texts.length, 'games,', Math.round(bytes / 1024), 'KB');
console.log(lib.games.filter((g) => g.have).map((g) => g.t).join('; '));
