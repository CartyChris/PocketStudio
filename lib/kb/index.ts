// The knowledge base the in-app AI opens on demand: a one-line-per-document index goes in its prompt, the rest is read
// or searched only when needed. Documents live in kb/*.md; scripts/gen-kb.mjs bundles them.
import { KB, type KbDoc } from './bundle.generated';
export { KB };
export type { KbDoc };

export interface KbHit { id: string; title: string; heading: string; snippet: string; score: number }
interface Section { heading: string; text: string }

const KIND: Record<string, string> = { playbook: 'Playbooks (follow step by step)', system: 'Systems (hardware facts and snippets)', craft: 'Craft (making it good)' };

/** One line per document, grouped, for the system prompt. */
export function kbIndex(): string {
  const out: string[] = [];
  let kind = '';
  for (const d of KB) {
    if (d.kind !== kind) { kind = d.kind; out.push((KIND[kind] || kind) + ':'); }
    out.push('- ' + d.id + ': ' + d.when);
  }
  return out.join('\n');
}

/** Splits a document at its "## " headings; text before the first one has the heading "". */
function sections(d: KbDoc): Section[] {
  const out: Section[] = [{ heading: '', text: '' }];
  let fence = false;
  for (const line of d.body.split('\n')) {
    if (line.startsWith('```')) fence = !fence;
    if (!fence && line.startsWith('## ')) out.push({ heading: line.slice(3).trim(), text: '' });
    else out[out.length - 1].text += line + '\n';
  }
  return out.filter((s) => s.heading || s.text.trim());
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function kbFind(id: string): KbDoc | undefined {
  const want = norm(id);
  return KB.find((d) => norm(d.id) === want) || KB.find((d) => norm(d.title) === want) || KB.find((d) => d.systems.length === 1 && d.kind === 'system' && d.tags.some((t) => norm(t) === want));
}
export const kbSections = (id: string): string[] => { const d = kbFind(id); return d ? sections(d).map((s) => s.heading).filter(Boolean) : []; };

/** A whole document, or the sections whose heading contains `section`. Null when there is no such document or section. */
export function kbRead(id: string, section?: string): string | null {
  const d = kbFind(id);
  if (!d) return null;
  if (!section || !section.trim()) return '# ' + d.title + '\n' + d.body;
  const want = norm(section), all = sections(d).filter((s) => s.heading);
  const exact = all.filter((s) => norm(s.heading) === want), hits = exact.length ? exact : all.filter((s) => norm(s.heading).includes(want));
  return hits.length ? '# ' + d.title + '\n' + hits.map((s) => '## ' + s.heading + '\n' + s.text.trim() + '\n').join('\n') : null;
}

const STOP = new Set('a an and are as at be by do for from how i in is it make my of on or the to use what when where which with you'.split(' '));
const words = (s: string) => norm(s).split(' ').filter(Boolean);
/** 1 for the same word, less for a shared stem (jump / jumping), 0 otherwise. */
const same = (term: string, word: string) => (term === word ? 1 : term.length > 3 && word.length > 3 && (word.startsWith(term) || term.startsWith(word)) ? 0.6 : 0);
const best = (term: string, list: string[]) => list.reduce((m, w) => Math.max(m, same(term, w)), 0);

interface Entry { doc: KbDoc; section: Section; head: string[]; body: Map<string, number>; top: string[]; tags: string[] }
let entries: Entry[] | null = null;
function table(): Entry[] {
  return entries ||= KB.flatMap((doc) => sections(doc).map((section) => {
    const body = new Map<string, number>();
    for (const w of words(section.text)) body.set(w, (body.get(w) || 0) + 1);
    return { doc, section, head: words(section.heading), body, top: [...words(doc.title), ...words(doc.id)], tags: [...doc.tags, ...doc.systems].flatMap(words) };
  }));
}

/** The sections that best match the words of a query, each with the lines around its strongest match. */
export function kbSearch(query: string, limit = 5): KbHit[] {
  const terms = [...new Set(words(query))].filter((t) => !STOP.has(t));
  if (!terms.length) return [];
  const all = table(), bodyHit = (e: Entry, t: string) => { let n = 0; for (const [w, c] of e.body) n += same(t, w) * c; return n; };
  const weight = terms.map((t) => { const n = all.filter((e) => bodyHit(e, t) || best(t, e.head) || best(t, e.tags)).length; return n ? Math.log(1 + all.length / n) : 0; });
  const hits: KbHit[] = [];
  for (const e of all) {
    let score = 0, matched = 0;
    terms.forEach((t, i) => {
      const tf = bodyHit(e, t), s = best(t, e.top) * 5 + best(t, e.tags) * 3 + best(t, e.head) * 6 + (tf ? 1 + Math.min(3, Math.log2(1 + tf)) : 0);
      if (s) matched++;
      score += s * weight[i];
    });
    if (score) hits.push({ id: e.doc.id, title: e.doc.title, heading: e.section.heading, snippet: snippet(e.section.text, terms), score: Math.round(score * (matched / terms.length) * 100) / 100 });
  }
  hits.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  const perDoc = new Map<string, number>();                      // at most two sections of the same document
  return hits.filter((h) => { const n = (perDoc.get(h.id) || 0) + 1; perDoc.set(h.id, n); return n <= 2; }).slice(0, Math.max(1, Math.min(20, limit)));
}
function snippet(text: string, terms: string[]): string {
  const lines = text.split('\n').filter((l) => l.trim() && !l.startsWith('```'));
  let at = 0, top = -1;
  lines.forEach((l, i) => { const w = words(l), s = terms.reduce((n, t) => n + best(t, w), 0); if (s > top) { top = s; at = i; } });
  const s = lines.slice(at, at + 3).join('\n');
  return s.length > 360 ? s.slice(0, 357) + '...' : s;
}
