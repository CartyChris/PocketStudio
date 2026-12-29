// CSV files, both ways: text with commas, quotes and line breaks inside survives the trip.
import { parseAmount, plain } from './money.js';
import { CATEGORIES, GUESS, INCOME } from './config.js';

export function parseCsv(text) {
  text = String(text).replace(/^\uFEFF/, '');
  // Many banks use ";". The line near the top with the most separators tells which one it is.
  const top = text.split(/\r?\n/, 15).map((l) => l.replace(/"[^"]*"/g, '')), most = (c) => Math.max(...top.map((l) => l.split(c).length));
  const sep = [',', ';', '\t'].sort((a, b) => most(b) - most(a))[0];
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
// A cell that starts like a formula gets a ' in front, so a spreadsheet shows it instead of running it.
const guarded = (v) => (/^[=+\-@\t\r']/.test(v) ? "'" + v : v);
const cell = (v) => (/[",;\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
export const toCsv = (entries) => ['Date,Amount,Category,Note', ...entries.map((e) => [e.date, plain(e.kind === 'in' ? e.cents : -e.cents), cell(e.category), cell(guarded(e.note))].join(','))].join('\r\n') + '\r\n';

const real = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return y > 1900 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
/** One date in the common ways of writing it. dayFirst decides what 3/4/2026 means. */
export function parseDate(text, dayFirst) {
  const s = String(text).trim(); let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s)) || (m = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) return real(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/.exec(s))) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return dayFirst ? real(y, +m[2], +m[1]) : real(y, +m[1], +m[2]); }
  return null;
}
/** Whether the dates of a file are written day first. Only clear cases count (a number over 12); null when there is none. */
export function dayFirstIn(list) {
  for (const t of list) { const m = /^\s*(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/.exec(t); if (m && +m[1] > 12) return true; if (m && +m[2] > 12) return false; if (/^\s*\d{1,2}\.\d{1,2}\.\d{2,4}/.test(t)) return true; }
  return null;
}
const HEADS = { date: /^(date|datum|booking date|transaction date|posted|posting date|fecha|data)/i, amount: /^(amount|betrag|value|sum|importe|montant|importo)/i, out: /^(debit|paid out|withdrawal|money out|soll)/i, in: /^(credit|paid in|deposit|money in|haben)/i, category: /^(category|kategorie|type of spending)/i, note: /^(note|description|details|memo|payee|name|merchant|verwendungszweck|text|reference)/i };

/** Turns a file into entries. Says how many lines could not be read, and whether the day and the month could be mixed up. */
export function readEntries(text, dayFirstHere = false) {
  const rows = parseCsv(text); let top = -1, col = {};
  for (let i = 0; i < Math.min(rows.length, 15); i++) {   // banks like to put a few lines of their own on top
    const c = {}; rows[i].forEach((h, n) => { for (const k in HEADS) if (c[k] === undefined && HEADS[k].test(h.trim())) { c[k] = n; break; } });
    if (c.date !== undefined && (c.amount !== undefined || c.out !== undefined || c.in !== undefined)) { top = i; col = c; break; }
  }
  if (top < 0) return { entries: [], skipped: rows.length, unsure: false, problem: 'No line with the headings "Date" and "Amount" was found in this file.' };
  const body = rows.slice(top + 1), found = dayFirstIn(body.map((r) => r[col.date] || '')), dayFirst = found ?? dayFirstHere;
  let skipped = 0; const entries = [], known = [...CATEGORIES.map((c) => c.name), INCOME];
  for (const r of body) {
    const date = parseDate(r[col.date] || '', dayFirst);
    const out = col.out !== undefined ? parseAmount(r[col.out]) : null, got = col.in !== undefined ? parseAmount(r[col.in]) : null;
    const cents = col.amount !== undefined ? parseAmount(r[col.amount]) : out ? -Math.abs(out) : got;
    if (!date || !cents) { skipped++; continue; }
    const raw = (r[col.note] || '').trim(), note = (/^'[=+\-@\t\r']/.test(raw) ? raw.slice(1) : raw).slice(0, 200), kind = cents > 0 ? 'in' : 'out', named = (r[col.category] || '').trim().toLowerCase();
    const category = known.find((k) => k.toLowerCase() === named) || (kind === 'in' ? INCOME : guess(note));
    entries.push({ date, cents: Math.abs(cents), kind, category, note });
  }
  return { entries, skipped, unsure: found === null && body.some((r) => /^\s*\d{1,2}[-/ ]\d{1,2}[-/ ]/.test(r[col.date] || '')), problem: '' };
}
export function guess(note) { const n = note.toLowerCase(); return Object.keys(GUESS).find((k) => GUESS[k].some((w) => n.includes(w))) || 'Other'; }
