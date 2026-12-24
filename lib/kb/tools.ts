// Knowledge base tools for the in-app AI: search first, then read the one section that matters.
import type { Tool } from '../agent/types';
import { KB, kbFind, kbRead, kbSearch, kbSections } from './index';

const MAX = 14000;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

export const kbTools: Tool[] = [
  {
    name: 'kb.search',
    summary: 'Search the built-in game development guides (consoles, porting, modding, game feel). Use it before guessing a register, a limit or a workflow.',
    args: { query: 'string — a few words, e.g. "nes sprite limit" or "coyote time"', limit: 'number? — how many results, 1 to 10 (5 when left out)' },
    async run(args) {
      const query = text(args.query);
      if (!query) return { ok: false, text: 'Give a query, for example "gba jump physics".' };
      const n = Number(args.limit), hits = kbSearch(query, Number.isFinite(n) && n > 0 ? Math.min(10, Math.floor(n)) : 5);
      if (!hits.length) return { ok: false, text: 'Nothing about "' + query + '". Documents: ' + KB.map((d) => d.id).join(', ') + '.' };
      return { ok: true, text: hits.map((h, i) => (i + 1) + '. ' + h.id + (h.heading ? ' > ' + h.heading : '') + '\n' + h.snippet).join('\n\n') + '\n\nOpen one with kb.read (id and section).' };
    }
  },
  {
    name: 'kb.read',
    summary: 'Read a guide from the knowledge base, whole or one section. Open the matching playbook before starting a job, and the system guide before writing code for a console.',
    args: { id: 'string — a document id from the index, e.g. "nes"', section: 'string? — part of a heading, to read only that section' },
    async run(args) {
      const id = text(args.id), section = text(args.section);
      if (!kbFind(id)) return { ok: false, text: 'There is no document "' + id + '". Documents: ' + KB.map((d) => d.id).join(', ') + '.' };
      const body = kbRead(id, section);
      if (body === null) return { ok: false, text: 'No section "' + section + '" in ' + id + '. Sections: ' + kbSections(id).join('; ') + '.' };
      return { ok: true, text: body.length > MAX ? body.slice(0, MAX) + '\n(cut here; read one section at a time: ' + kbSections(id).join('; ') + ')' : body };
    }
  }
];
