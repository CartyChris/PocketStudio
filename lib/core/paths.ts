/* Project file model and path rules.
   A project is a flat map of normalised paths ("src/game.ts") to entries:
   a string for text files, or a BinRef pointing at a Blob in IndexedDB. */

export interface BinRef { bin: true; id: string; size: number; mime: string }
export type FileEntry = string | BinRef;
export type FileMap = Record<string, FileEntry>;

export const ENTRY = 'index.html';

/** Extensions edited as text, mapped to an editor language id. */
export const TEXT_LANG: Record<string, string> = {
  html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  json: 'json', webmanifest: 'json', map: 'json',
  md: 'markdown', markdown: 'markdown', txt: 'plaintext', csv: 'plaintext', tsv: 'plaintext', log: 'plaintext',
  svg: 'xml', xml: 'xml', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', env: 'ini', cfg: 'ini', gd: 'python',
  py: 'python', lua: 'lua', rs: 'rust', go: 'go', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', java: 'java',
  kt: 'kotlin', swift: 'swift', rb: 'ruby', php: 'php', sh: 'shell', bash: 'shell', zsh: 'shell', ps1: 'powershell',
  sql: 'sql', graphql: 'graphql', gql: 'graphql', vue: 'html', svelte: 'html', astro: 'html',
  glsl: 'c', frag: 'c', vert: 'c', wgsl: 'rust', tscn: 'ini', tres: 'ini', godot: 'ini', gitignore: 'plaintext',
  dockerfile: 'dockerfile', lock: 'plaintext', license: 'plaintext'
};

/** Known binary types and their MIME. Unknown extensions are sniffed on import. */
export const BIN_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', mid: 'audio/midi',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  wasm: 'application/wasm', pck: 'application/octet-stream', data: 'application/octet-stream', unityweb: 'application/octet-stream',
  br: 'application/octet-stream', gz: 'application/gzip', zip: 'application/zip', '7z': 'application/x-7z-compressed',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', obj: 'text/plain', fbx: 'application/octet-stream',
  pdf: 'application/pdf', bin: 'application/octet-stream',
  gba: 'application/octet-stream', gb: 'application/octet-stream', gbc: 'application/octet-stream', nds: 'application/octet-stream',
  nes: 'application/octet-stream', sfc: 'application/octet-stream', smc: 'application/octet-stream', n64: 'application/octet-stream',
  z64: 'application/octet-stream', v64: 'application/octet-stream', gen: 'application/octet-stream', smd: 'application/octet-stream',
  sms: 'application/octet-stream', gg: 'application/octet-stream', pce: 'application/octet-stream', ws: 'application/octet-stream',
  wsc: 'application/octet-stream', ngp: 'application/octet-stream', ngc: 'application/octet-stream', a26: 'application/octet-stream',
  lnx: 'application/octet-stream', vb: 'application/octet-stream', cue: 'text/plain', iso: 'application/octet-stream', chd: 'application/octet-stream',
  ips: 'application/octet-stream', ups: 'application/octet-stream', bps: 'application/octet-stream',
  ...Object.fromEntries(['cgb', 'sgb', 'dmg', 'agb', 'fds', 'unf', 'unif', 'fig', 'swc', 'lyx', 'a78', 'a52', 'sgx', 'j64', 'jag', 'col', '32x', 'psexe', 'psx', 'mdx', 'dsi', 'ngpc'].map((e) => [e, 'application/octet-stream']))
};

export const TEXT_MIME: Record<string, string> = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', cjs: 'text/javascript',
  jsx: 'text/javascript', ts: 'text/javascript', tsx: 'text/javascript', json: 'application/json', webmanifest: 'application/manifest+json',
  md: 'text/markdown', txt: 'text/plain', csv: 'text/csv', svg: 'image/svg+xml', xml: 'application/xml', py: 'text/x-python', wasm: 'application/wasm'
};

export function extOf(p: string): string {
  const base = String(p).split('/').pop() || '';
  const lower = base.toLowerCase();
  if (lower === 'dockerfile') return 'dockerfile';
  if (lower === '.gitignore') return 'gitignore';
  if (lower === 'license' || lower === 'licence') return 'license';
  const m = /\.([a-z0-9]+)$/i.exec(base);
  return m ? m[1].toLowerCase() : '';
}
export function isBin(e: FileEntry | undefined): e is BinRef { return !!e && typeof e === 'object' && (e as BinRef).bin === true; }
export function isTextPath(p: string): boolean { return Object.prototype.hasOwnProperty.call(TEXT_LANG, extOf(p)); }
export function langOf(p: string): string { return TEXT_LANG[extOf(p)] || 'plaintext'; }
export function mimeOf(p: string): string {
  const e = extOf(p);
  return BIN_MIME[e] || TEXT_MIME[e] || (isTextPath(p) ? 'text/plain' : 'application/octet-stream');
}
export function dirOf(p: string): string { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); }
export function baseName(p: string): string { return p.split('/').pop() || p; }

/** Normalises a user-supplied path; returns '' when it is not allowed.
    Any extension is accepted (the type decides text vs binary storage). */
export function cleanPath(raw: unknown): string {
  let s = String(raw ?? '').trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  if (!s || s.length > 240) return '';
  const segs = s.split('/');
  if (segs.length > 12) return '';
  for (const seg of segs) {
    if (!/^[A-Za-z0-9_@+.][A-Za-z0-9 _@+().,'~=#-]{0,95}$/.test(seg) || /^\.+$/.test(seg)) return '';
    if (/^\.(git|svn|hg|DS_Store)$/.test(seg)) return '';
  }
  return segs.join('/');
}

/** Resolves a reference written inside fromPath to a project path, or null for
    external URLs and references that climb above the project root. */
export function resolveRef(fromPath: string, ref: string): string | null {
  let r = String(ref || '').trim();
  if (!r || /^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith('//') || r.startsWith('#') || r.startsWith('__PFURL__(')) return null;   // the last: already pointed at a file
  r = r.replace(/[?#].*$/, '');
  try { r = decodeURIComponent(r); } catch { /* keep raw */ }
  const base = r.startsWith('/') ? '' : dirOf(fromPath || '');
  const out: string[] = [];
  for (const seg of (base + r.replace(/^\/+/, '')).split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { if (!out.length) return null; out.pop(); continue; }
    out.push(seg);
  }
  return out.length ? out.join('/') : null;
}

/** Stands for the address a file gets in the preview frame or in an exported page. A name like "hero (1).png" must not end it early;
    the loaders (preview/frame.ts, preview/exporter.ts) turn %29 back, and no path has a % of its own (cleanPath). */
export const fileMark = (key: string): string => '__PFURL__(' + key.replace(/\)/g, '%29') + ')';

/** Relative path from one file's folder to another file, for exports. */
export function relativeFrom(fromPath: string, toPath: string): string {
  const a = dirOf(fromPath).split('/').filter(Boolean), b = toPath.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return '../'.repeat(a.length - i) + b.slice(i).join('/') || './';
}

export function sortPaths(list: string[]): string[] {
  const rank = (p: string) => p === ENTRY ? 0 : /\.html?$/.test(p) && !p.includes('/') ? 1 : !p.includes('/') ? 2 : 3;
  return list.slice().sort((a, b) => (rank(a) - rank(b)) || a.localeCompare(b));
}

export function entrySize(e: FileEntry): number { return isBin(e) ? e.size : new TextEncoder().encode(e).length; }
export function projectBytes(files: FileMap): number { let t = 0; for (const k in files) t += entrySize(files[k]); return t; }

export function fmtBytes(n: number): string {
  if (!isFinite(n) || n < 0) return '0 B';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}

export const LIMITS = {
  textBytes: 2 * 1024 * 1024,          // per text file
  binBytes: 512 * 1024 * 1024,         // per binary file (game builds, ROMs)
  filesPerProject: 5000,
  projectBytes: 2 * 1024 * 1024 * 1024,
  projects: 500,
  kvKeyLen: 200, kvValLen: 1024 * 1024, kvTotal: 8 * 1024 * 1024,
  snapshotsPerProject: 30
};

/** True when bytes look like UTF-8 text (no NUL, decodes cleanly). */
export function looksLikeText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 65536);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return false;
  // stream:true so a multi-byte character cut at the sample boundary is not an error.
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, n), { stream: n < bytes.length }); return true; } catch { return false; }
}
