// Static server for browser tests: serves the harness and public/vendor with the
// same CORS policy Vercel will apply to /vendor (Access-Control-Allow-Origin: *).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip', '.css': 'text/css', '.ttf': 'font/ttf', '.data': 'application/octet-stream' };
export function serve(roots, port = 0) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      for (const [prefix, dir] of roots) {
        if (!url.startsWith(prefix)) continue;
        const p = normalize(join(dir, url.slice(prefix.length)));
        if (!p.startsWith(dir)) break;
        try {
          if ((await stat(p)).isDirectory()) continue;
          const body = await readFile(p);
          res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' });
          return res.end(body);
        } catch { /* try next root */ }
      }
      res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); res.end('not found');
    });
    srv.listen(port, '127.0.0.1', () => resolve(srv));
  });
}
