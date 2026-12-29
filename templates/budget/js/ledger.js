// Sums and searches over the list of entries. An entry: { id, date: '2026-01-31', cents, kind: 'out' | 'in', category, note }.
export const isEntry = (e) => !!e && typeof e.id === 'string' && /^\d{4}-\d\d-\d\d$/.test(e.date) && Number.isSafeInteger(e.cents) && e.cents > 0 && (e.kind === 'in' || e.kind === 'out') && typeof e.category === 'string' && typeof e.note === 'string';
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
export const isoDay = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
/** '2026-01' and -1 make '2025-12'. */
export function shiftMonth(month, by) { const [y, m] = month.split('-').map(Number), n = y * 12 + m - 1 + by; return Math.floor(n / 12) + '-' + String((n % 12) + 1).padStart(2, '0'); }
export const newestFirst = (list) => [...list].sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1));
export const inMonth = (list, month) => list.filter((e) => e.date.startsWith(month));
export const sum = (list, kind) => list.reduce((n, e) => (e.kind === kind ? n + e.cents : n), 0);
/** What was spent per category, the largest first. */
export function byCategory(list) {
  const t = {}; for (const e of list) if (e.kind === 'out') t[e.category] = (t[e.category] || 0) + e.cents;
  return Object.entries(t).map(([name, cents]) => ({ name, cents })).sort((a, b) => b.cents - a.cents);
}
export const months = (list, last, count) => Array.from({ length: count }, (_, i) => shiftMonth(last, i - count + 1)).map((month) => { const l = inMonth(list, month); return { month, in: sum(l, 'in'), out: sum(l, 'out') }; });
/** Every word has to be somewhere in the note, the category, the date or the amount. */
export function search(list, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((e) => { const all = (e.note + ' ' + e.category + ' ' + e.date + ' ' + (e.cents / 100).toFixed(2)).toLowerCase(); return words.every((w) => all.includes(w)); });
}
/** Adds a file's entries, leaving out what is already there: the same file twice changes nothing, but two equal coffees in one file both count. */
export function merge(list, more) {
  const key = (e) => [e.date, e.cents, e.kind, e.note.trim().toLowerCase()].join('|'), have = {}; for (const e of list) have[key(e)] = (have[key(e)] || 0) + 1;
  const added = more.filter((e) => { const k = key(e); if (have[k]) { have[k]--; return false; } return true; }).map((e) => ({ ...e, id: newId() }));
  return { list: [...list, ...added], added: added.length };
}
