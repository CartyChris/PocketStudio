// A stand-in for the Claude artifact host: serves dist-artifact/ with the page wrapped in a document
// skeleton, the artifact viewer's security headers, and NO cross-origin headers.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
const dir = process.argv[2], port = Number(process.argv[3] || 3240);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.zip': 'application/zip', '.data': 'application/octet-stream', '.txt': 'text/plain', '.tar': 'application/x-tar', '.whl': 'application/zip', '.md': 'text/markdown' };
// The rules below are the real ones, read from the viewer's own response on 2026-12-22 (contract 0.2.x). Three of them once hid
// faults that a looser copy let through: no <base> outside the page's own origin, no fetch of data: addresses, no dialogs or downloads.
const CDN = 'https://cdnjs.cloudflare.com https://cdn.jsdelivr.net/npm/ https://unpkg.com';
export const CSP = ["default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net/pyodide/ https://cdn.jsdelivr.net/gh/python-visualization/ https://cdn.jsdelivr.net/npm/ https://cdn.tailwindcss.com https://code.jquery.com https://unpkg.com https://cdn.plot.ly",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com " + CDN, "img-src 'self' data: blob:",
  "font-src 'self' data: blob: https://fonts.gstatic.com " + CDN + ' https://fonts.frame.claudeusercontent.com', "media-src 'self' data: blob:",
  "connect-src 'self' blob: https://fonts.googleapis.com https://fonts.gstatic.com", "worker-src 'self' blob:", "form-action 'self'", "frame-src 'self' blob: data:", "object-src 'none'", "webrtc 'block'", "base-uri 'self'",
  'sandbox allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups'].join('; ');
const HEADERS = { 'content-security-policy': CSP, 'cross-origin-resource-policy': 'same-origin', 'origin-agent-cluster': '?1', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), hid=(), serial=(), bluetooth=(), midi=(), payment=(), idle-detection=(), autoplay=()' };
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const f = normalize(join(dir, p));
  if (!f.startsWith(normalize(dir))) { res.writeHead(403); return res.end(); }
  try {
    await stat(f);
    let body = await readFile(f);
    const type = TYPES[extname(f)] || 'application/octet-stream';
    if (p === '/index.html') body = Buffer.from('<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light}body{margin:0}</style></head><body>' + body + '</body></html>');
    res.writeHead(200, { ...HEADERS, 'content-type': type });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(port, () => console.log('artifact stand-in on ' + port));
