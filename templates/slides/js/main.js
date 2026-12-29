// The page around it: writing, the list of slides, presenting, files. Text to slides is parse.js, showing them player.js.
import { parse, slideHtml } from './parse.js';
import { THEMES, DECK_CSS, themeVars } from './themes.js';
import { player, fitSlide } from './player.js';
import { deckFile } from './file.js';
import { EXAMPLE } from './example.js';

const $ = (id) => document.getElementById(id), KEY = 'slides-from-text.v1', text = $('text');
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const state = { text: typeof saved.text === 'string' ? saved.text : EXAMPLE, theme: THEMES[saved.theme] ? saved.theme : 'paper', pictures: saved.pictures && typeof saved.pictures === 'object' ? saved.pictures : {} };
let slides = [], timer = 0, show = null, began = 0, undo = null;
document.head.append(Object.assign(document.createElement('style'), { textContent: DECK_CSS }));

const say = (t) => { $('say').textContent = t; };
const picture = (name) => (Object.prototype.hasOwnProperty.call(state.pictures, name) && /^data:image\//.test(state.pictures[name]) ? state.pictures[name] : /^(https:\/\/|data:image\/)/i.test(name) ? name : '');
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { say(Object.keys(state.pictures).length ? 'Your pictures are too large to keep in this browser. Save as HTML and save the text before you leave.' : 'This browser will not keep your text. Save it before you leave.'); return false; } }

/* ----- the list of slides ----- */
/** Only slides that changed are drawn again, so typing stays quick in a long presentation. */
let drawn = [];
function render() {
  slides = parse(state.text, picture); const list = $('list'); list.style.cssText = themeVars(state.theme);
  while (list.children.length > slides.length) { list.lastElementChild.remove(); drawn.pop(); }
  slides.forEach((s, i) => {
    const html = slideHtml(s, i, slides.length); if (drawn[i] === html) return; let b = list.children[i]?.firstElementChild;
    if (!b) { const li = document.createElement('li'); b = document.createElement('button'); b.type = 'button'; b.onclick = () => jump(i); li.append(b); list.append(li); }
    b.innerHTML = html; b.setAttribute('aria-label', 'Slide ' + (i + 1) + ': ' + (s.title || 'empty')); drawn[i] = html; requestAnimationFrame(() => shrink(b));
  });
  where();
}
/** The same shrinking as on the stage, for the small slides. */
const shrink = (b) => { const f = b.querySelector('.frame'); if (f) fitSlide(f); };
const current = () => { const line = text.value.slice(0, text.selectionStart).split('\n').length - 1; let n = 0; slides.forEach((s, i) => { if (s.line <= line) n = i; }); return n; };
let mark = -1;
function where() { const n = current(); [...$('list').children].forEach((li, i) => li.firstElementChild.classList.toggle('here', i === n)); if (n !== mark) { mark = n; if (text === document.activeElement) $('list').children[n]?.scrollIntoView?.({ block: 'nearest' }); } }
function jump(n) { tab('write'); const at = state.text.split('\n').slice(0, slides[n].line).join('\n').length + (slides[n].line ? 1 : 0); text.focus(); text.setSelectionRange(at, at); const lines = state.text.split('\n').length; text.scrollTop = Math.max(0, (slides[n].line / lines) * text.scrollHeight - 40); where(); }
function tab(name) { $('work').dataset.tab = name; $('tabWrite').setAttribute('aria-pressed', String(name === 'write')); $('tabSlides').setAttribute('aria-pressed', String(name === 'slides')); if (name === 'slides') { requestAnimationFrame(() => { [...$('list').children].forEach((li) => shrink(li.firstElementChild)); $('list').children[current()]?.scrollIntoView?.({ block: 'nearest' }); }); } }
$('tabWrite').onclick = () => tab('write'); $('tabSlides').onclick = () => tab('slides');

/* ----- writing ----- */
function changed() { state.text = text.value; clearTimeout(timer); timer = setTimeout(() => { render(); save(); }, 120); }
text.addEventListener('input', () => { undo = null; $('fresh').textContent = 'Start empty'; changed(); }); for (const t of ['keyup', 'click']) text.addEventListener(t, where);
/** Puts text where the caret is, on lines of its own. Uses the browser's own way when it can, so Undo works. */
function insert(piece, atEndOfSlide) {
  let at = text.selectionStart; const n = current();
  if (atEndOfSlide) at = n + 1 < slides.length ? text.value.split('\n').slice(0, slides[n + 1].line - 1).join('\n').length : text.value.length;
  const before = at && text.value[at - 1] !== '\n' ? '\n' : '', after = text.value[at] && text.value[at] !== '\n' ? '\n' : '';
  text.focus(); text.setSelectionRange(at, at); const all = before + piece + after; if (!document.execCommand?.('insertText', false, all)) { text.setRangeText(all, at, at, 'end'); } clearTimeout(timer); state.text = text.value; render(); save();
}
$('addSlide').onclick = () => { tab('write'); insert('---\n## New slide\n\n- ', true); }; $('addNote').onclick = () => { tab('write'); insert('Note: ', true); };
$('addPicture').onclick = () => $('pictureFile').click();
$('pictureFile').onchange = async () => {
  const f = $('pictureFile').files[0]; $('pictureFile').value = ''; if (!f) return;
  try {
    // At most 1400 pixels wide: sharp on a big screen, small enough to keep.
    const url = URL.createObjectURL(f), img = new Image(); img.src = url; await img.decode(); const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    const png = /png|svg|gif|webp/.test(f.type) ? c.toDataURL('image/png') : '', data = png && png.length < 400000 ? png : c.toDataURL('image/jpeg', .85); let n = 1; while (state.pictures['picture-' + n]) n++;
    state.pictures['picture-' + n] = data; tab('write'); insert('![' + f.name.replace(/\.\w+$/, '').replace(/[[\]()]/g, ' ') + '](picture-' + n + ')'); if (save()) say('Picture added.');
  } catch { say('This file could not be read as a picture.'); }
};
for (const [id, t] of Object.entries(THEMES)) $('theme').append(Object.assign(document.createElement('option'), { value: id, textContent: t.name }));
$('theme').value = state.theme; $('theme').onchange = () => { state.theme = $('theme').value; render(); save(); };

/* ----- presenting ----- */
const deck = () => slides.map((s, i) => slideHtml(s, i, slides.length)).join('');
/** All slides at full size on the sheet for the printer, which sits outside the window. Returns how much each had to shrink. */
function measure() { state.text = text.value; render(); $('paper').style.cssText = themeVars(state.theme); $('paper').innerHTML = deck(); return [...$('paper').querySelectorAll('.frame')].map(fitSlide); }
const file = () => { const sizes = measure(); return deckFile(slides, state.theme, slides[0]?.title, sizes); };
function present() {
  clearTimeout(timer); state.text = text.value; render(); $('deck').style.cssText = themeVars(state.theme); $('deck').innerHTML = deck(); $('stage').hidden = false; $('app').inert = true; began = Date.now(); tick();
  show = player($('deck'), { fit: fitSlide, start: current(), changed: (n, count) => { $('where').textContent = n + 1 + ' / ' + count; $('noteText').textContent = slides[n].notes || 'No notes for this slide.'; $('nextText').textContent = n + 1 < count ? 'Next: ' + (slides[n + 1].title || 'an empty slide') : 'This is the last slide.'; } }); $('next').focus({ preventScroll: true });
}
function close() { if (!show) return; const n = show.page; show.stop(); show = null; $('stage').hidden = true; $('app').inert = false; $('deck').replaceChildren(); if (document.fullscreenElement) document.exitFullscreen?.(); jump(n); $('show').focus(); }
function tick() { if ($('stage').hidden) return; const s = Math.floor((Date.now() - began) / 1000); $('clock').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); setTimeout(tick, 250); }
$('show').onclick = present; $('close').onclick = close; $('next').onclick = () => show.next(); $('back').onclick = () => show.back(); $('clock').onclick = () => { began = Date.now(); };
$('notesButton').onclick = () => { $('notes').hidden = !$('notes').hidden; $('notesButton').setAttribute('aria-pressed', String(!$('notes').hidden)); if (show) fitSlide($('deck').querySelectorAll('.frame')[show.page]); };
$('full').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await $('stage').requestFullscreen(); } catch { $('full').hidden = true; } }; if (!document.documentElement.requestFullscreen) $('full').hidden = true;
addEventListener('keydown', (e) => { if (!show) return; if (e.key === 'Escape') close(); if (e.key === 'n') $('notesButton').click(); });

/* ----- files ----- */
const fileName = (end) => ((slides.find((s) => s.title)?.title || 'slides').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'slides') + end;
function download(data, type, name) { const url = URL.createObjectURL(new Blob([data], { type })), a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); say('Saved ' + name + '.'); }
$('save').onclick = () => { const html = file(); download(html, 'text/html', fileName('.html')); };
$('saveText').onclick = () => download(text.value, 'text/markdown', fileName('.md'));
$('print').onclick = () => { measure(); say('Choose "Save as PDF" in the print window, and switch background graphics on.'); setTimeout(() => print(), 60); };
/** Replaces everything, and keeps the old text for the button that brings it back. */
function replaceAll(t, label) { undo = { text: text.value, pictures: { ...state.pictures } }; text.value = state.text = t; render(); save(); say(label); $('fresh').textContent = 'Bring back'; }
$('fresh').onclick = () => { if (undo) { text.value = state.text = undo.text; state.pictures = undo.pictures; undo = null; $('fresh').textContent = 'Start empty'; render(); save(); say('Your text is back.'); return; } replaceAll('# Title\nSubtitle\n---\n## First point\n\n- ', 'A new presentation. "Bring back" returns the old text.'); text.focus(); };
$('openText').onclick = () => $('textFile').click(); $('textFile').onchange = async () => { const f = $('textFile').files[0]; $('textFile').value = ''; if (f) replaceAll(await f.text(), 'Opened ' + f.name + '. "Bring back" returns the text before.'); };

text.value = state.text; text.setSelectionRange(0, 0); render();
new ResizeObserver(() => [...$('list').children].forEach((li) => shrink(li.firstElementChild))).observe($('list'));

// Read-only hook for automated tests.
window.__game = { get slides() { return slides.length; }, get page() { return show ? show.page : -1; }, file };
