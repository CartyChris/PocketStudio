/* Fuzzy matching for the command palette: the query's characters must appear in order (case-insensitive).
   Matches that start words, run consecutively or sit at the start of the text score higher; shorter texts
   win ties. Returns the matched character positions for highlighting. */

export interface Match { score: number; at: number[] }

const isBoundary = (text: string, i: number) => i === 0 || /[\s/._\-:(]/.test(text[i - 1]) || (/[a-z]/.test(text[i - 1]) && /[A-Z]/.test(text[i]));

export function fuzzy(query: string, text: string): Match | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, at: [] };
  const t = text.toLowerCase();
  // Plain substring is the strongest signal (and keeps typing a full word predictable).
  const sub = t.indexOf(q);
  if (sub >= 0) {
    const at = Array.from({ length: q.length }, (_, k) => sub + k);
    return { score: 1000 - sub * 2 - (t.length - q.length) * 0.5 + (isBoundary(text, sub) ? 200 : 0), at };
  }
  // Greedy subsequence, preferring word starts: for each query char, take the next boundary match if one comes
  // before the next plain match would force a gap... kept simple: scan forward, score as we go.
  const at: number[] = [];
  let score = 0, ti = 0, prev = -2;
  for (const ch of q) {
    if (ch === ' ') continue;
    let found = -1;
    // Look ahead for a boundary occurrence first, then any occurrence.
    for (let k = ti; k < t.length; k++) if (t[k] === ch && isBoundary(text, k)) { found = k; break; }
    const plain = t.indexOf(ch, ti);
    if (plain < 0) return null;
    if (found < 0 || (prev >= 0 && plain === prev + 1)) found = plain;
    score += 10 + (found === prev + 1 ? 15 : 0) + (isBoundary(text, found) ? 20 : 0) - Math.min(found - ti, 10);
    at.push(found);
    prev = found; ti = found + 1;
  }
  return { score: score - t.length * 0.2, at };
}

/** Ranks items by best match over their searchable fields; items that do not match are dropped. */
export function rank<T>(query: string, items: T[], fields: (x: T) => string[]): { item: T; match: Match; field: number }[] {
  const out: { item: T; match: Match; field: number }[] = [];
  for (const item of items) {
    let best: Match | null = null, bf = 0;
    fields(item).forEach((f, i) => { const m = fuzzy(query, f); if (m && (!best || m.score - i * 30 > best.score)) { best = { ...m, score: m.score - i * 30 }; bf = i; } });
    if (best) out.push({ item, match: best, field: bf });
  }
  return out.sort((a, b) => b.match.score - a.match.score);
}
