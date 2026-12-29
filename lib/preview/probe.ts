/* The "eyes and hands" injected into every preview: takes a picture of what is on screen and performs one input
   action. Used by the AI playtester and the mod safety check. Kept as plain source text so no build step can
   rewrite it. Everything it returns comes from the previewed page, so the host treats it as untrusted data. */
export const PROBE_JS = String.raw`(function () {
  'use strict';
  var MARK = 'pf-bridge-v3';
  var proto = window.HTMLCanvasElement && HTMLCanvasElement.prototype;
  if (proto) {
    var getContext = proto.getContext;
    proto.getContext = function (type, attrs) {
      if (/^(webgl|webgl2|experimental-webgl)$/.test(type)) attrs = Object.assign({}, attrs, { preserveDrawingBuffer: true });
      return getContext.call(this, type, attrs);
    };
  }
  var PAD = { b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, x: 9, l: 10, r: 11 };
  var shotScale = 1;
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function game() { var e = window.EJS_emulator; return e && e.gameManager && window.__pfStarted !== false ? e.gameManager : null; }
  function visible(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null;
    var s = getComputedStyle(el);
    return s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0 ? null : r;
  }
  function elements() {
    var out = [], list = document.querySelectorAll('a[href],button,input,select,textarea,summary,[onclick],[role=button],[role=tab],canvas,h1,h2');
    for (var i = 0; i < list.length && out.length < 40; i++) {
      var el = list[i], r = visible(el);
      if (!r) continue;
      var text = String(el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || (el.type !== 'password' && el.value) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      out.push({ tag: el.tagName.toLowerCase(), text: text, x: Math.round((r.left + r.width / 2) * shotScale), y: Math.round((r.top + r.height / 2) * shotScale) });
    }
    return out;
  }
  function toData(source, w, h) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    getContext.call(c, '2d').drawImage(source, 0, 0, w, h);
    return c.toDataURL('image/png');
  }
  function loadImage(src) { return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { rej(new Error('image')); }; i.src = src; }); }
  function background() {
    var els = [document.body, document.documentElement];
    for (var i = 0; i < els.length; i++) { var c = els[i] && getComputedStyle(els[i]).backgroundColor; if (c && c !== 'transparent' && !/rgba\(.*, 0\)$/.test(c)) return c; }
    return '#ffffff';
  }
  /* Faithful path: the live DOM, its style rules and its canvases, drawn by the browser itself through SVG. */
  async function domPicture(w, h) {
    var clone = document.documentElement.cloneNode(true);
    var live = document.documentElement.querySelectorAll('*'), copy = clone.querySelectorAll('*');
    for (var i = 0; i < live.length && i < copy.length; i++) {
      var a = live[i], b = copy[i], tag = a.tagName.toLowerCase();
      if (tag === 'canvas' || tag === 'video' || tag === 'img') {
        var img = document.createElement('img'), r = a.getBoundingClientRect();
        try { var sw = a.width || a.videoWidth || r.width, sh = a.height || a.videoHeight || r.height; img.setAttribute('src', toData(a, Math.max(1, Math.min(1600, sw)), Math.max(1, Math.min(1600, sh)))); } catch (e) { /* cross-origin picture */ }
        img.setAttribute('class', b.getAttribute('class') || ''); if (b.id) img.id = b.id;
        img.setAttribute('style', (b.getAttribute('style') || '') + ';width:' + r.width + 'px;height:' + r.height + 'px');
        b.replaceWith(img);
      } else if (tag === 'input') { b.setAttribute('value', a.type === 'password' ? '' : a.value); if (a.checked) b.setAttribute('checked', ''); else b.removeAttribute('checked'); }
      else if (tag === 'textarea') b.textContent = a.value;
    }
    Array.prototype.forEach.call(clone.querySelectorAll('script,style,link,noscript,iframe'), function (n) { n.remove(); });
    var css = '';
    Array.prototype.forEach.call(document.styleSheets, function (sheet) { try { Array.prototype.forEach.call(sheet.cssRules, function (rule) { css += rule.cssText + '\n'; }); } catch (e) { /* cross-origin sheet */ } });
    var style = document.createElement('style'); style.textContent = css.replace(/url\((?!["']?data:)[^)]*\)/g, 'none') + '*{animation-play-state:paused!important;caret-color:transparent}';
    (clone.querySelector('head') || clone).appendChild(style);
    clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    var xml = new XMLSerializer().serializeToString(clone);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + innerWidth + '" height="' + innerHeight + '"><foreignObject x="' + -scrollX + '" y="' + -scrollY + '" width="' + Math.max(innerWidth, document.documentElement.scrollWidth) + '" height="' + Math.max(innerHeight, document.documentElement.scrollHeight) + '">' + xml + '</foreignObject></svg>';
    var picture = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = getContext.call(c, '2d'); g.fillStyle = background(); g.fillRect(0, 0, w, h); g.drawImage(picture, 0, 0, w, h);
    return c.toDataURL('image/png');
  }
  /* Fallback for browsers that refuse the SVG route: paint boxes, text, pictures and canvases ourselves. */
  function paintedPicture(w, h) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = getContext.call(c, '2d'); g.fillStyle = background(); g.fillRect(0, 0, w, h); g.scale(shotScale, shotScale);
    var all = document.body ? document.body.querySelectorAll('*') : [];
    for (var i = 0; i < all.length && i < 2500; i++) {
      var el = all[i], r = visible(el);
      if (!r) continue;
      var s = getComputedStyle(el);
      if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') { g.fillStyle = s.backgroundColor; g.fillRect(r.left, r.top, r.width, r.height); }
      if (parseFloat(s.borderTopWidth) > 0) { g.strokeStyle = s.borderTopColor; g.lineWidth = parseFloat(s.borderTopWidth); g.strokeRect(r.left, r.top, r.width, r.height); }
      if (/^(CANVAS|IMG|VIDEO)$/.test(el.tagName)) { try { g.drawImage(el, r.left, r.top, r.width, r.height); } catch (e) { /* not drawable */ } continue; }
      g.fillStyle = s.color; g.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily; g.textBaseline = 'middle';
      for (var n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType !== 3 || !n.textContent.trim()) continue;
        var range = document.createRange(); range.selectNodeContents(n);
        var box = range.getBoundingClientRect();
        g.fillText(n.textContent.replace(/\s+/g, ' ').trim(), box.left, box.top + box.height / 2, Math.max(box.width, 1));
      }
      if (el.tagName === 'INPUT' && el.type !== 'password') g.fillText(el.value || el.placeholder || '', r.left + 6, r.top + r.height / 2, r.width - 8);
    }
    return c.toDataURL('image/png');
  }
  /* Single-file player (PocketCore): exact pixels and exact frames, no waiting. */
  function pocket() { return window.PocketPlayer || null; }
  function pocketShot(max, p) {
    var pic = p.machine.picture(); if (!pic.w) return { url: '', w: 0, h: 0, kind: 'starting', elements: [] };
    var k = Math.max(1, Math.min(4, Math.floor(max / Math.max(pic.w, pic.h)))), a = document.createElement('canvas'), c = document.createElement('canvas');
    a.width = pic.w; a.height = pic.h; var d = new ImageData(new Uint8ClampedArray(pic.data), pic.w, pic.h); for (var i = 3; i < d.data.length; i += 4) d.data[i] = 255; getContext.call(a, '2d').putImageData(d, 0, 0);
    c.width = pic.w * k; c.height = pic.h * k; var x = getContext.call(c, '2d'); x.imageSmoothingEnabled = false; x.drawImage(a, 0, 0, c.width, c.height);
    return { url: c.toDataURL('image/png'), w: c.width, h: c.height, kind: 'emulator', frame: p.machine.frames, elements: [] };
  }
  async function shot(max, still) {
    var pp = pocket();
    if (pp) { try { await pp.ready; } catch (e) { pp = null; } }
    if (pp) { if (!(pp.machine.frames > 20)) { if (still) return { url: '', w: 0, h: 0, kind: 'starting', elements: [] }; pp.run(30); } return pocketShot(max, pp); }
    var g = game();
    if (g && !(g.getFrameNum() > 20)) return { url: '', w: 0, h: 0, kind: 'starting', elements: [] };
    if (g) {
      var png = await g.screenshot();
      var bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }));
      var k = Math.max(1, Math.min(4, Math.floor(max / Math.max(bmp.width, bmp.height))));
      var c = document.createElement('canvas'); c.width = bmp.width * k; c.height = bmp.height * k;
      var ctx = getContext.call(c, '2d'); ctx.imageSmoothingEnabled = false; ctx.drawImage(bmp, 0, 0, c.width, c.height);
      return { url: c.toDataURL('image/png'), w: c.width, h: c.height, kind: 'emulator', frame: g.getFrameNum(), elements: [] };
    }
    if (window.EJS_core) return { url: '', w: 0, h: 0, kind: 'starting', elements: [] };
    shotScale = Math.min(1, max / Math.max(innerWidth, innerHeight, 1));
    var w = Math.max(1, Math.round(innerWidth * shotScale)), h = Math.max(1, Math.round(innerHeight * shotScale));
    var url, kind = 'dom';
    try { url = await domPicture(w, h); } catch (e) { url = paintedPicture(w, h); kind = 'approximate'; }
    return { url: url, w: w, h: h, kind: kind, elements: elements() };
  }
  function pointer(el, type, x, y, down) {
    var Ctor = /^pointer/.test(type) && window.PointerEvent ? PointerEvent : MouseEvent;
    el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: down ? 1 : 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  }
  function touch(el, type, x, y) {
    try {
      var t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y, pageX: x + scrollX, pageY: y + scrollY });
      var live = type === 'touchend' ? [] : [t];
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: live, targetTouches: live, changedTouches: [t] }));
    } catch (e) { /* no touch events here */ }
  }
  var CODES = { ' ': 'Space', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Enter: 'Enter', Escape: 'Escape', Tab: 'Tab', Shift: 'ShiftLeft' };
  var KEYNUM = { ' ': 32, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27, Tab: 9, Shift: 16 };
  function key(el, type, k) {
    var code = CODES[k] || (/^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : /^[0-9]$/.test(k) ? 'Digit' + k : k);
    var num = KEYNUM[k] || (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0);
    var ev = new KeyboardEvent(type, { key: k, code: code, bubbles: true, cancelable: true, composed: true });
    Object.defineProperty(ev, 'keyCode', { get: function () { return num; } });
    Object.defineProperty(ev, 'which', { get: function () { return num; } });
    el.dispatchEvent(ev);
  }
  async function act(a) {
    var ms = Math.max(30, Math.min(3000, Number(a.ms) || 120)), pp = pocket(), g = game();
    if (pp) {
      await pp.ready; var frames = Math.max(1, Math.round(ms * 0.06));
      if (a.type === 'wait') { pp.run(frames); return 'waited'; }
      if (a.type !== 'press') return 'games only take button presses';
      var names = String(a.key || '').toLowerCase().split('+').filter(function (n) { return PAD[n] !== undefined; });
      if (!names.length) return 'unknown button';
      pp.press(names, frames); pp.run(4); return 'pressed';
    }
    if (a.type === 'wait') { await sleep(ms); return 'waited'; }
    if (g) {
      if (a.type !== 'press') return 'games only take button presses';
      var buttons = String(a.key || '').toLowerCase().split('+').map(function (n) { return PAD[n]; }).filter(function (n) { return n !== undefined; });
      if (!buttons.length) return 'unknown button';
      buttons.forEach(function (b) { g.simulateInput(0, b, 1); });
      await sleep(ms);
      buttons.forEach(function (b) { g.simulateInput(0, b, 0); });
      return 'pressed';
    }
    var x = (Number(a.x) || 0) / shotScale, y = (Number(a.y) || 0) / shotScale;
    if (a.type === 'tap' || a.type === 'swipe') {
      var el = document.elementFromPoint(x, y) || document.body;
      var x2 = a.type === 'swipe' ? (Number(a.x2) || 0) / shotScale : x, y2 = a.type === 'swipe' ? (Number(a.y2) || 0) / shotScale : y;
      pointer(el, 'pointerdown', x, y, true); touch(el, 'touchstart', x, y); pointer(el, 'mousedown', x, y, true);
      if (el.focus) el.focus();
      if (a.type === 'swipe') for (var i = 1; i <= 8; i++) { var px = x + (x2 - x) * i / 8, py = y + (y2 - y) * i / 8; await sleep(16); pointer(el, 'pointermove', px, py, true); touch(el, 'touchmove', px, py); pointer(el, 'mousemove', px, py, true); }
      await sleep(Math.min(ms, 400));
      pointer(el, 'pointerup', x2, y2, false); touch(el, 'touchend', x2, y2); pointer(el, 'mouseup', x2, y2, false);
      if (a.type === 'tap') { var target = el.closest && el.closest('button,a,input,label,summary,[onclick],[role=button]'); if (target && target.click) target.click(); else pointer(el, 'click', x, y, false); }
      return (a.type === 'tap' ? 'tapped ' : 'swiped ') + el.tagName.toLowerCase();
    }
    if (a.type === 'press') {
      var k = String(a.key || ''); if (k === 'Space') k = ' ';
      if (!k || k.length > 20) return 'unknown key';
      var at = document.activeElement || document.body;
      key(at, 'keydown', k); if (k.length === 1) key(at, 'keypress', k);
      await sleep(ms);
      key(at, 'keyup', k);
      if (k === 'Enter' && at.form && at.form.requestSubmit) at.form.requestSubmit();
      return 'pressed ' + k;
    }
    if (a.type === 'type') {
      var f = document.activeElement;
      if (!f || !('value' in f)) return 'no text field is focused: tap one first';
      var d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(f), 'value');
      d.set.call(f, f.value + String(a.text || '').slice(0, 200));
      f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true }));
      return 'typed';
    }
    if (a.type === 'scroll') { window.scrollBy(0, Math.max(-2000, Math.min(2000, Number(a.dy) || 300))); await sleep(120); return 'scrolled'; }
    return 'unknown action';
  }
  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (ev.source !== window.parent || !d || d.__pf !== MARK || d.type !== 'probe') return;
    var reply = function (ok, data) { window.parent.postMessage({ __pf: MARK, type: 'probe-result', id: d.id, ok: ok, data: data }, '*'); };
    (d.op === 'shot' ? shot(Math.max(160, Math.min(1280, Number(d.args && d.args.max) || 768)), !!(d.args && d.args.still)) : d.op === 'act' ? act(d.args || {}) : Promise.reject(new Error('unknown request')))
      .then(function (data) { reply(true, data); }, function (e) { reply(false, String(e && e.message || e)); });
  });
})();`;
