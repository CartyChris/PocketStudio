/* Standalone export: one .html file that runs anywhere, offline, from file://.
   It embeds each assembled file once (base64) plus a loader that rebuilds the
   blob: URLs and writes the page — the same mechanism as the preview frame,
   minus the studio bridge. */
import type { AssembleResult, OutFile } from './assemble';

function exportLoader() {
  'use strict';
  var el = document.getElementById('pf-data')!;
  var data = JSON.parse(el.textContent || '{}');
  el.parentNode!.removeChild(el);
  var urls: Record<string, string> = Object.create(null), PH = /__PFURL__\(([^)]*)\)/g, pending: string[] = [];
  function bytes(b64: string) { var s = atob(b64), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function sub(t: string) { return t.replace(PH, function (_m: string, p: string) { return urls[p.replace(/%29/g, ')')] || ''; }); }
  Object.keys(data.files).forEach(function (p) {
    var f = data.files[p];
    if (f.t != null && f.t.indexOf('__PFURL__(') >= 0) pending.push(p);
    else urls[p] = URL.createObjectURL(new Blob([f.t != null ? f.t : bytes(f.b)], { type: f.y }));
  });
  for (var pass = 0; pass < 6 && pending.length; pass++) {
    var next: string[] = [];
    pending.forEach(function (p) {
      var f = data.files[p], ok = true;
      f.t.replace(PH, function (m: string, q: string) { q = q.replace(/%29/g, ')'); if (!urls[q] && pending.indexOf(q) >= 0) ok = false; return m; });
      if (ok || pass === 5) urls[p] = URL.createObjectURL(new Blob([sub(f.t)], { type: f.y })); else next.push(p);
    });
    pending = next;
  }
  (window as any).__pf = { urls: urls, cfg: data.cfg };
  document.open(); document.write(sub(data.html)); document.close();
}

async function toB64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + 0x8000)));
  return btoa(s);
}

export async function buildExport(r: AssembleResult, title: string): Promise<{ html: string; bytes: number }> {
  const files: Record<string, { t?: string; b?: string; y: string }> = {};
  for (const [k, f] of Object.entries(r.files) as [string, OutFile][]) {
    files[k] = f.blob ? { b: await toB64(f.blob), y: f.type } : { t: f.text ?? '', y: f.type };
  }
  const payload = JSON.stringify({ html: r.html, files, cfg: { page: r.page } }).replace(/</g, '\\u003c');
  const safeTitle = title.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + safeTitle +
    '</title></head><body><script type="application/json" id="pf-data">' + payload + '<\/script><script>(' + exportLoader.toString() + ')();<\/script></body></html>';
  return { html, bytes: html.length };
}
