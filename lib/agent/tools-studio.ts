// Tools that need the studio around them: the live preview (for web projects) and the single-file HTML port.
import type { Shot } from '../preview/host';
import type { Tool, ToolContext, ToolResult } from './types';

export interface StudioBridge {
  /** Runs the project in the preview and waits until it has settled; returns new console problems. */
  run(): Promise<string[]>;
  shot(): Promise<Shot>;
  act(action: Record<string, unknown>): Promise<string>;
  problems(): string[];
  port(title?: string): Promise<{ path: string; bytes: number; note: string; system: string; problems?: string[] }>;
}
const bridge = (ctx: ToolContext): StudioBridge => { const b = (ctx as ToolContext & { studio?: StudioBridge }).studio; if (!b) throw new Error('This needs the studio preview.'); return b; };
const view = (s: Shot): string => s.kind === 'emulator' ? `The game is running, frame ${s.frame}.` : (s.elements.length ? 'On screen (x, y in screenshot pixels):\n' + s.elements.map((e) => `- ${e.tag} "${e.text}" at ${e.x}, ${e.y}`).join('\n') : 'No buttons or links found on screen.') + `\nScreenshot ${s.w}x${s.h}.`;
const result = (s: Shot, log: string[], done: string[] = []): ToolResult => ({ ok: !!s.url && !log.length, images: s.url ? [s.url] : [], text: [...done, s.url ? view(s) : 'Nothing is drawn yet.', log.length ? 'Console problems:\n' + log.slice(0, 12).join('\n') : 'No errors in the console.'].join('\n') });

export const studioTools: Tool[] = [
  { name: 'preview.look', summary: 'Runs the web project in the live preview and looks: screenshot, visible controls, console errors. Use it after every change to a web app or HTML game, and for Nintendo DS and N64 games, which game.play cannot run.', args: {}, async run(_a, ctx) { const b = bridge(ctx), log = await b.run(); return result(await b.shot(), log); } },
  { name: 'preview.play', summary: 'Uses the running web project like a person and looks after each step, without restarting it.', args: { steps: 'json — list of {"tap":[x,y]} {"swipe":[x,y,x2,y2]} {"press":"ArrowRight","ms":300} (console games take button names: {"press":"right+a","ms":500}) {"type":"text"} {"wait":500}' },
    async run(a, ctx) {
      const b = bridge(ctx), list = (Array.isArray(a.steps) ? a.steps : typeof a.steps === 'string' ? JSON.parse(a.steps) : []) as Record<string, unknown>[], done: string[] = [];
      if (!list.length) return { ok: false, text: 'steps must be a list such as [{"tap":[200,300]},{"wait":500}].' };
      const before = (await b.shot()).url;
      for (const s of list.slice(0, 25)) {
        const xy = (v: unknown) => (Array.isArray(v) ? v.map(Number) : []), ms = Number(s.ms) || undefined;
        const act = s.tap ? { type: 'tap', x: xy(s.tap)[0], y: xy(s.tap)[1], ms } : s.swipe ? { type: 'swipe', x: xy(s.swipe)[0], y: xy(s.swipe)[1], x2: xy(s.swipe)[2], y2: xy(s.swipe)[3], ms } : s.press ? { type: 'press', key: s.press, ms } : s.type ? { type: 'type', text: s.type } : { type: 'wait', ms: Number(s.wait) || 300 };
        done.push('- ' + JSON.stringify(s) + ': ' + (await b.act(act)));
      }
      const after = await b.shot(), r = result(after, b.problems(), done); r.text = (after.url === before ? 'The picture did NOT change.\n' : 'The picture changed.\n') + r.text; return r;
    } },
  { name: 'port.html', summary: 'Ports the project\'s game to ONE self-contained HTML file: exact game, emulator, touch controls, saves, rewind and filters inside. Works for built ROM projects and for game files. The file is saved under exports/.', writes: true, args: { title: 'string? — name shown on the start screen' },
    async run(a, ctx) { const r = await bridge(ctx).port(a.title ? String(a.title) : undefined); if (r.problems?.length) return { ok: false, changed: [r.path], text: `${r.path} was written, but part of the mod is NOT in it:\n${r.problems.map((p) => '- ' + p).join('\n')}\nFix the mod file, check it with game.compare, and port again.` }; return { changed: [r.path], text: `${r.path}: ${r.note}\nThe person can download it from Files or with Preview > HTML. This is the exact original game. For a native remake in HTML5 code instead, read kb "port-rom-to-html", part B.` }; } }
];
