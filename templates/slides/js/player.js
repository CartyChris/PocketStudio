// Shows slides one at a time. The same two functions run in the app and inside the saved file, where they are pasted in
// as text: so they may only use what is written inside them, and they do without for and while loops (see README.md).
/** Long slides get smaller letters until everything fits, down to half the size. Returns the size, 1 is normal. */
export function fitSlide(frame) {
  var slide = frame.querySelector('.slide'), body = frame.querySelector('.body'), size = 1;
  if (!slide || !slide.clientHeight) return 1;
  [1, .92, .85, .78, .71, .65, .59, .54, .5].some(function (k) { size = k; slide.style.setProperty('--fit', k); return body.scrollHeight <= slide.clientHeight * .825 && body.scrollWidth <= body.clientWidth + 1; });
  return size;
}
/** options: fit (the function above), start (the first slide to show), changed(slide, count) */
export function player(root, options) {
  var opts = options, fit = opts.fit, frames = Array.prototype.slice.call(root.querySelectorAll('.frame')), now = -1, shown = 0;
  /** Points of the current slide that appear one after the other. */
  function later() { return Array.prototype.slice.call(frames[now].querySelectorAll('[data-later]')); }
  function reveal(n) { shown = n; later().forEach(function (el, i) { el.classList.toggle('hidden', i >= n); }); }
  function go(n, fromEnd) {
    n = Math.max(0, Math.min(frames.length - 1, n)); if (n === now) return; now = n;
    frames.forEach(function (f, i) { f.hidden = i !== n; }); reveal(fromEnd ? later().length : 0); fit(frames[n]);
    if (opts.changed) opts.changed(n, frames.length);
  }
  function next() { if (shown < later().length) reveal(shown + 1); else go(now + 1); }
  function back() { if (shown > 0) reveal(shown - 1); else go(now - 1, true); }
  function key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var k = e.key, onButton = e.target && e.target.tagName === 'BUTTON';
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || ((k === ' ' || k === 'Enter') && !onButton)) next();
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') back();
    else if (k === 'Home') go(0); else if (k === 'End') go(frames.length - 1); else return;
    e.preventDefault();
  }
  var from = null;
  function down(e) { from = { x: e.clientX, y: e.clientY }; }
  function up(e) {
    if (!from) return; var dx = e.clientX - from.x, dy = e.clientY - from.y, box = root.getBoundingClientRect(); from = null;
    if (e.target.closest && e.target.closest('a, button')) return;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { if (dx < 0) next(); else back(); }
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) { if (e.clientX - box.left < box.width * .3) back(); else next(); }
  }
  function resize() { if (now >= 0) fit(frames[now]); }
  document.addEventListener('keydown', key); root.addEventListener('pointerdown', down); root.addEventListener('pointerup', up); window.addEventListener('resize', resize);
  go(opts.start || 0);
  return { next: next, back: back, go: go, get page() { return now; }, stop: function () { document.removeEventListener('keydown', key); root.removeEventListener('pointerdown', down); root.removeEventListener('pointerup', up); window.removeEventListener('resize', resize); } };
}
