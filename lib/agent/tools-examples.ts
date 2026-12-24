// Working games to learn from and start from. The index and packs are loaded by the host (network in the studio, disk in Node).
import type { StarterFiles, StarterGame, StarterSystem } from '../studio/starters';
import type { Tool, ToolContext } from './types';

export interface ExampleSource { index(): Promise<StarterSystem[]>; files(system: string, id: string, title?: string): Promise<{ game: StarterGame; files: StarterFiles }>; docs?(system: string): Promise<Record<string, string>> }
const src = (ctx: ToolContext): ExampleSource => { const e = (ctx as ToolContext & { examples?: ExampleSource }).examples; if (!e) throw new Error('No example games are available here.'); return e; };
const GENRES = 'platformer, puzzle, racing, shmup (shooter), sports';

export const exampleTools: Tool[] = [
  {
    name: 'examples.list', summary: 'Complete, working games in C for each console. Look here before writing a console game: starting from the nearest one is far more reliable than an empty file.',
    args: { system: 'string? — nes, gb, gbc, sms, gg, snes, genesis, pce, lynx, a7800, n64 or ps1' },
    async run(a, ctx) {
      const all = await src(ctx).index(), want = String(a.system || '').toLowerCase(), hit = want ? all.filter((s) => s.system === want) : all;
      if (!hit.length) return { ok: false, text: `No examples for "${want}". Systems with examples: ${all.map((s) => s.system).join(', ')}. For gba and nds, start from a main.c with pocket.h (kb.read "gba").` };
      return { text: hit.map((s) => want ? s.games.map((g) => `${s.system}/${g.id}: ${g.title}. ${g.about}\n    shows: ${[...g.mechanics, ...g.techniques].join('; ')}`).join('\n') : `${s.system}: ${s.games.map((g) => `${g.id} (${g.title})`).join(', ')}`).join('\n') + `\nNext: examples.use to start from one, examples.read to study one. Nearest core loop wins: ${GENRES}.` };
    }
  },
  {
    name: 'examples.read', summary: 'Reads a file of an example game, or the hardware notes for a console (file "docs"), without adding it to the project.',
    args: { system: 'string — console', game: 'string — ' + GENRES.replace(' (shooter)', ''), file: 'string? — a file name, "docs" for hardware notes; without it, lists the files', from: 'number? — first line', to: 'number? — last line', find: 'string? — only the parts around this text' },
    async run(a, ctx) {
      const sys = String(a.system).toLowerCase(), file = String(a.file || '');
      let text: string;
      if (/^docs?\b/.test(file)) { const d = await src(ctx).docs?.(sys); if (!d || !Object.keys(d).length) return { ok: false, text: 'There are no notes for ' + sys + '. Try kb.search.' }; text = 'Written for romdev: where these notes name its tools, use project.build and game.play here.\n\n' + Object.entries(d).map(([k, v]) => '# ' + k + '\n' + v).join('\n\n'); }
      else {
        const { files } = await src(ctx).files(sys, String(a.game));
        if (!file) return { text: Object.entries(files).map(([k, v]) => k + (typeof v === 'string' ? ', ' + v.split('\n').length + ' lines' : ', binary')).join('\n') };
        const v = files[file]; if (typeof v !== 'string') return { ok: false, text: v ? file + ' is binary.' : 'No such file. Files: ' + Object.keys(files).join(', ') }; text = v;
      }
      const lines = text.split('\n'), find = String(a.find || '').toLowerCase();
      if (find) { const out: string[] = []; let last = -1; lines.forEach((l, i) => { if (l.toLowerCase().includes(find)) for (let k = Math.max(last + 1, i - 6); k <= Math.min(lines.length - 1, i + 14); k++) { if (k > last + 1 && out.length) out.push('…'); out.push(k + 1 + ': ' + lines[k]); last = k; } }); return out.length ? { text: out.slice(0, 220).join('\n') } : { ok: false, text: '"' + find + '" is not in there.' }; }
      const from = Math.max(1, Number(a.from) || 1), to = Math.min(lines.length, Number(a.to) || from + 219);
      return { text: lines.slice(from - 1, to).map((l, i) => from + i + ': ' + l).join('\n') + (to < lines.length ? `\n(${lines.length} lines in all; ask for more with from and to)` : '') };
    }
  },
  {
    name: 'examples.use', summary: 'Copies a complete example game into the project, ready to build. Only for a new or empty project.', writes: true,
    args: { system: 'string — console', game: 'string — ' + GENRES.replace(' (shooter)', ''), title: 'string? — your game\'s name', replace: 'boolean? — true to overwrite files that exist' },
    async run(a, ctx) {
      const { files, game } = await src(ctx).files(String(a.system).toLowerCase(), String(a.game), a.title ? String(a.title) : undefined), there = Object.keys(files).filter((f) => ctx.list().includes(f) && !/^(README\.md|LICENSE)/.test(f));
      if (there.length && a.replace !== true) return { ok: false, text: 'These files already exist: ' + there.join(', ') + '. Send "replace": true only if they may be lost.' };
      for (const [k, v] of Object.entries(files)) await ctx.write(k, typeof v === 'string' ? v : Uint8Array.from(atob(v.b64), (c) => c.charCodeAt(0)));
      const parts = Object.entries(files).filter(([k]) => /\.(c|h|asm|s)$/.test(k)).map(([k, v]) => k + (typeof v === 'string' ? ` (${v.split('\n').length} lines)` : ''));
      return { changed: Object.keys(files), text: `Copied "${game.title}" (${Object.keys(files).length} files): ${parts.join(', ')}.\nNow: project.build, game.play to see it run, then change one thing at a time. The name on the title screen is set in the code (GAME_TITLE, psx_marquee or n64_logo). Sections marked HARDWARE IDIOM must stay as they are; GAME LOGIC is yours.` };
    }
  }
];
