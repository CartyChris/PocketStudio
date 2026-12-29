// The page: shows the list, opens the form, saves after every change. The sums are in ledger.js, files in csv.js.
import { CATEGORIES, INCOME, CURRENCIES, CHART_MONTHS } from './config.js';
import { parseAmount, format, plain } from './money.js';
import { isEntry, newId, isoDay, shiftMonth, newestFirst, inMonth, sum, byCategory, months, search, merge } from './ledger.js';
import { readEntries, toCsv, guess } from './csv.js';
import { barChart } from './chart.js';

const $ = (id) => document.getElementById(id), KEY = 'where-it-goes.v1', PAGE = 60;
const state = { entries: [], limits: {}, currency: 'USD', theme: 'auto' };
let month = isoDay().slice(0, 7), only = '', find = '', shown = PAGE, editing = null, kind = 'out', category = CATEGORIES[0].name, picked = false, before = null, noteTimer = 0, blocked = false;

try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s) { state.entries = (s.entries || []).filter(isEntry); state.limits = s.limits || {}; if (CURRENCIES.includes(s.currency)) state.currency = s.currency; if (['light', 'dark'].includes(s.theme)) state.theme = s.theme; }
  else { const region = new Intl.Locale(navigator.language).maximize().region; state.currency = { GB: 'GBP', CH: 'CHF', CA: 'CAD', AU: 'AUD', JP: 'JPY', IN: 'INR', SE: 'SEK', PL: 'PLN', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', AT: 'EUR', IE: 'EUR', PT: 'EUR', BE: 'EUR', FI: 'EUR', GR: 'EUR' }[region] || 'USD'; }
} catch { blocked = true; }
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { if (!blocked) note('This browser will not keep your entries. Save them as CSV before you leave.'); blocked = true; } }

const money = (c) => format(c, state.currency), short = (c) => format(c, state.currency, 0);
const monthName = (m, long) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString(undefined, long ? { month: 'long', year: 'numeric' } : { month: 'short' });
const dayName = (d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.slice(0, 4) === isoDay().slice(0, 4) ? {} : { year: 'numeric' }) });
const color = (name) => CATEGORIES.find((c) => c.name === name)?.color || (name === INCOME ? '#16a34a' : '#8a94a6');
/** Makes an element: el('b', { className: 'x' }, 'text', child). Text is always text, never HTML. */
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

function render() {
  const dark = state.theme === 'dark' || (state.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const here = inMonth(state.entries, month), i = sum(here, 'in'), o = sum(here, 'out');
  $('month').textContent = monthName(month, true); $('sumIn').textContent = money(i); $('sumOut').textContent = money(o); $('sumLeft').textContent = money(i - o); $('sumLeft').className = i < o ? 'minus' : '';
  // Categories: the bar fills up to the limit when there is one, else to the largest category.
  const cats = byCategory(here), top = cats[0]?.cents || 1;
  for (const name of Object.keys(state.limits)) if (!cats.some((c) => c.name === name)) cats.push({ name, cents: 0 });
  $('cats').replaceChildren(...cats.map((c) => {
    const limit = state.limits[c.name], over = limit && c.cents > limit, fill = el('i'); fill.style.cssText = 'width:' + Math.min(100, (100 * c.cents) / (limit || top)) + '%;background:' + color(c.name);
    const b = el('button', { type: 'button' }, el('span', {}, c.name), el('span', { className: 'amount' + (over ? ' over' : '') }, money(c.cents) + (limit ? ' of ' + short(limit) + (over ? ', over' : '') : '')), el('span', { className: 'track' }, fill));
    b.setAttribute('aria-pressed', String(only === c.name)); b.onclick = () => { only = only === c.name ? '' : c.name; shown = PAGE; render(); }; return el('li', {}, b);
  }));
  $('noCats').hidden = cats.length > 0;
  $('chart').innerHTML = barChart(months(state.entries, month, CHART_MONTHS), short, monthName, month).replace(/\u00a0/g, ' ');
  // The list: this month, or everything that matches the search.
  let list = find ? search(state.entries, find) : here; if (only) list = list.filter((e) => e.category === only); list = newestFirst(list);
  $('hList').textContent = find ? list.length + ' found' : 'Entries'; $('only').hidden = !only; $('only').textContent = only + ' only, show all';
  $('limitRow').hidden = !only || only === INCOME; if (document.activeElement !== $('limit')) $('limit').value = state.limits[only] ? plain(state.limits[only]) : '';
  $('list').replaceChildren(...list.slice(0, shown).map((e) => {
    const dot = el('i'); dot.style.background = color(e.category);
    return el('li', {}, el('button', { type: 'button', onclick: () => openForm(e) }, dot, el('span', { className: 'what' }, el('b', {}, e.note || e.category), el('span', {}, dayName(e.date) + (e.note ? ', ' + e.category : ''))), el('span', { className: 'amount ' + e.kind }, (e.kind === 'in' ? '+' : '') + money(e.cents))));
  }));
  $('more').hidden = list.length <= shown;
  $('empty').hidden = list.length > 0; $('empty').textContent = find ? 'Nothing matches.' : state.entries.length ? 'No entries here.' : 'No entries yet. Add the first one, or open a CSV file from your bank.';
}
/** Every change goes through here, so every change can be undone. */
function change(entries, text) { before = { entries: state.entries, limits: { ...state.limits } }; state.entries = entries; save(); render(); if (text) note(text, true); }
function note(text, undo) { $('noteText').textContent = text; $('undo').hidden = !undo; $('note').hidden = false; clearTimeout(noteTimer); noteTimer = setTimeout(() => { $('note').hidden = true; }, 8000); }

/* ----- the form ----- */
let cameFrom = null;
function openForm(e) {
  cameFrom = document.activeElement; editing = e; kind = e?.kind || 'out'; category = e?.category || (only && only !== INCOME ? only : CATEGORIES[0].name); picked = !!e || !!only;
  $('sheetTitle').textContent = e ? 'Change this entry' : 'Add an entry'; $('del').hidden = !e; $('bad').hidden = true;
  $('amount').value = e ? plain(e.cents) : ''; $('text').value = e?.note || ''; $('date').value = e?.date || (month === isoDay().slice(0, 7) ? isoDay() : month + '-01');
  drawKind(); $('sheet').hidden = false; document.querySelector('.app').inert = true; $('amount').focus();
}
function closeForm() { $('sheet').hidden = true; document.querySelector('.app').inert = false; (cameFrom?.isConnected ? cameFrom : $('add')).focus(); }
function drawKind() {
  $('kindOut').setAttribute('aria-pressed', String(kind === 'out')); $('kindIn').setAttribute('aria-pressed', String(kind === 'in'));
  $('picks').hidden = kind === 'in';
  const names = CATEGORIES.map((c) => c.name); if (kind === 'out' && category !== INCOME && !names.includes(category)) names.push(category);
  $('picks').replaceChildren(...names.map((n) => { const dot = el('i'); dot.style.background = color(n); const b = el('button', { type: 'button', onclick: () => { category = n; picked = true; drawKind(); } }, dot, n); b.setAttribute('aria-pressed', String(n === category)); return b; }));
}
function submit() {
  const cents = Math.abs(parseAmount($('amount').value) || 0), date = $('date').value, wrong = !cents ? 'Type an amount, like 12.50.' : !/^\d{4}-\d\d-\d\d$/.test(date) ? 'Pick a date.' : '';
  $('bad').hidden = !wrong; $('bad').textContent = wrong; if (wrong) { (cents ? $('date') : $('amount')).focus(); return; }
  const e = { id: editing?.id || newId(), date, cents, kind, category: kind === 'in' ? INCOME : category === INCOME ? 'Other' : category, note: $('text').value.trim() };
  month = date.slice(0, 7); if (only && only !== e.category) only = ''; closeForm();
  change(editing ? state.entries.map((x) => (x.id === e.id ? e : x)) : [...state.entries, e], editing ? 'Changed.' : 'Added ' + money(cents) + '.');
}
$('add').onclick = () => openForm(null); $('cancel').onclick = closeForm; $('ok').onclick = submit;
$('kindOut').onclick = () => { kind = 'out'; if (category === INCOME) category = 'Other'; drawKind(); }; $('kindIn').onclick = () => { kind = 'in'; drawKind(); };
$('del').onclick = () => { const id = editing.id; closeForm(); change(state.entries.filter((x) => x.id !== id), 'Deleted.'); };
$('text').oninput = () => { const g = guess($('text').value); if (!picked && g !== 'Other') { category = g; drawKind(); } };   // "pharmacy" picks Health, until you choose yourself
$('sheet').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeForm(); if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); submit(); } });
$('sheet').addEventListener('pointerdown', (e) => { if (e.target === $('sheet') && !$('amount').value) closeForm(); });

/* ----- everything else ----- */
$('prev').onclick = () => { month = shiftMonth(month, -1); shown = PAGE; render(); }; $('next').onclick = () => { month = shiftMonth(month, 1); shown = PAGE; render(); };
$('search').oninput = (e) => { find = e.target.value.trim(); shown = PAGE; render(); }; $('only').onclick = () => { only = ''; render(); }; $('more').onclick = () => { shown += PAGE * 3; render(); };
$('limit').onchange = (e) => { const c = Math.abs(parseAmount(e.target.value) || 0); before = { entries: state.entries, limits: { ...state.limits } }; if (c) state.limits[only] = c; else delete state.limits[only]; save(); render(); note(c ? only + ': limit ' + money(c) + ' a month.' : only + ': no limit.', true); };
$('undo').onclick = () => { if (!before) return; state.entries = before.entries; state.limits = before.limits; before = null; save(); $('note').hidden = true; render(); };
for (const c of CURRENCIES) $('currency').append(el('option', { value: c }, c));
$('currency').value = state.currency; $('theme').value = state.theme;
$('currency').onchange = (e) => { state.currency = e.target.value; save(); render(); }; $('theme').onchange = (e) => { state.theme = e.target.value; save(); render(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', render);
$('save').onclick = () => {
  if (!state.entries.length) { note('There is nothing to save yet.'); return; }
  const url = URL.createObjectURL(new Blob(['\uFEFF' + toCsv(newestFirst(state.entries))], { type: 'text/csv' })), a = el('a', { href: url, download: 'where-it-goes-' + isoDay() + '.csv' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); note(state.entries.length + ' entries in the file.');
};
$('open').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return;
  // Where the browser's own dates start with the day, so do unclear ones in the file.
  const local = new Intl.DateTimeFormat().formatToParts().find((p) => p.type === 'day' || p.type === 'month')?.type === 'day';
  const r = readEntries(await f.text(), local); if (r.problem || !r.entries.length) { note(r.problem || 'No entries could be read from this file.'); return; }
  const m = merge(state.entries, r.entries); if (m.added) month = newestFirst(r.entries)[0].date.slice(0, 7);
  change(m.list, m.added + ' added' + (r.entries.length > m.added ? ', ' + (r.entries.length - m.added) + ' were already here' : '') + (r.skipped ? ', ' + r.skipped + ' lines not read' : '') + '.' + (r.unsure ? ' Check the dates: day and month could be swapped.' : ''));
};
render(); if (blocked) note('This browser will not keep your entries. Save them as CSV before you leave.');
