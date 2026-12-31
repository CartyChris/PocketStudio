/* Getting files in and out: ZIP import/export, GitHub repos (one or many),
   loose uploads and folders. Text stays text; everything else becomes a Blob
   in IndexedDB referenced by a BinRef. */
import type { Unzipped } from 'fflate';
import { zipper } from '../core/zip';
import { BIN_MIME, LIMITS, cleanPath, extOf, isBin, looksLikeText, mimeOf, type FileMap } from '../core/paths';
import { Store, uid } from '../core/store';
import { ARTIFACT } from '../core/env';
import { identify } from '../wasm/romlab';

export const SKIP = /(^|\/)(node_modules|\.git|\.hg|\.svn|\.next|\.nuxt|\.turbo|\.cache|\.parcel-cache|__pycache__|\.venv|venv|\.idea|\.vscode|\.DS_Store|Thumbs\.db|__MACOSX)(\/|$)/;

export interface Incoming { path: string; bytes: Uint8Array }
export interface ImportResult { files: FileMap; added: number; skipped: string[]; bytes: number }

/** Unzips in a worker (fflate), skipping junk folders before they are decompressed. */
export async function readZip(buf: Uint8Array): Promise<Incoming[]> {
  const { unzip } = await zipper();
  return new Promise((resolve, reject) => {
    unzip(buf, { filter: (f) => !f.name.endsWith('/') && !SKIP.test(f.name) && f.originalSize <= LIMITS.binBytes }, (err, data: Unzipped) => {
      if (err) return reject(new Error('Not a readable ZIP file: ' + err.message));
      resolve(stripTop(Object.entries(data).map(([path, bytes]) => ({ path, bytes }))));
    });
  });
}

/** GitHub archives and most zipped folders wrap everything in one top folder: drop it. */
export function stripTop(list: Incoming[]): Incoming[] {
  if (!list.length) return list;
  const first = list[0].path.split('/')[0];
  if (list.every((f) => f.path.startsWith(first + '/'))) return list.map((f) => ({ path: f.path.slice(first.length + 1), bytes: f.bytes }));
  return list;
}

const dec = new TextDecoder();

/** Adds incoming files to a file map under an optional folder prefix. */
export async function addFiles(base: FileMap, incoming: Incoming[], prefix = ''): Promise<ImportResult> {
  const files: FileMap = { ...base }, skipped: string[] = [];
  let added = 0, bytes = 0, count = Object.keys(files).length;
  const pre = prefix ? prefix.replace(/\/+$/, '') + '/' : '';
  for (const f of incoming) {
    let path = cleanPath(pre + f.path);
    // .md is Markdown, and also what Mega Drive games are often called: the bytes tell them apart.
    if (path && extOf(path) === 'md' && !looksLikeText(f.bytes) && identify(f.bytes.subarray(0, 1024)) === 'segaMD') path = path.replace(/md$/i, 'gen');
    if (!path || SKIP.test(path)) { skipped.push(f.path + ' (name not allowed)'); continue; }
    if (files[path] === undefined && count >= LIMITS.filesPerProject) { skipped.push(path + ' (project has ' + LIMITS.filesPerProject + ' files)'); continue; }
    const ext = extOf(path);
    // Known binary types stay binary; anything else that decodes as UTF-8 (and is not huge) is editable text.
    const textual = !(ext in BIN_MIME) && f.bytes.length <= LIMITS.textBytes && looksLikeText(f.bytes);
    if (textual) files[path] = dec.decode(f.bytes);
    else {
      if (f.bytes.length > LIMITS.binBytes) { skipped.push(path + ' (over 512 MB)'); continue; }
      const id = uid(), mime = mimeOf(path);
      await Store.putBlob(id, new Blob([f.bytes as BlobPart], { type: mime }));
      files[path] = { bin: true, id, size: f.bytes.length, mime };
    }
    if (base[path] === undefined) count++;
    added++; bytes += f.bytes.length;
  }
  return { files, added, skipped, bytes };
}

export async function fromFileList(list: FileList | File[], useRelative = true): Promise<Incoming[]> {
  const out: Incoming[] = [];
  for (const f of Array.from(list)) {
    const rel = useRelative && (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    if (SKIP.test(rel)) continue;
    out.push({ path: rel, bytes: new Uint8Array(await f.arrayBuffer()) });
  }
  // A picked folder arrives as "folder/..."; keep contents at the root.
  return out.length && (out[0].path.includes('/')) ? stripTop(out) : out;
}

/** Downloads one repository through /api/github and returns its files. */
export async function fetchRepo(spec: string, token?: string | null, onProgress?: (loaded: number, total: number) => void): Promise<{ repo: string; ref: string; files: Incoming[] }> {
  if (ARTIFACT) throw new Error('GitHub import needs the deployed site. Here, download the repo as a ZIP on GitHub and import the ZIP file.');
  const r = await fetch('/api/github?repo=' + encodeURIComponent(spec), { headers: token ? { 'x-github-token': token } : {} });
  if (!r.ok) { let m = 'GitHub import failed (' + r.status + ')'; try { m = (await r.json()).error || m; } catch { /* binary */ } throw new Error(m); }
  const total = Number(r.headers.get('x-pf-size') || 0), reader = r.body!.getReader(), chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) { const { value, done } = await reader.read(); if (done) break; chunks.push(value); loaded += value.length; onProgress?.(loaded, total); }
  const buf = new Uint8Array(loaded); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
  return { repo: r.headers.get('x-pf-repo') || spec, ref: r.headers.get('x-pf-ref') || '', files: await readZip(buf) };
}

/** Builds a ZIP of a project (binary bodies from IndexedDB). */
export async function zipProject(files: FileMap, getBlob: (id: string) => Promise<Blob | undefined>): Promise<Blob> {
  const data: Record<string, Uint8Array> = {}, enc = new TextEncoder();
  for (const [p, e] of Object.entries(files)) {
    if (isBin(e)) { const b = await getBlob(e.id); if (b) data[p] = new Uint8Array(await b.arrayBuffer()); }
    else data[p] = enc.encode(e);
  }
  const { zip } = await zipper();
  return new Promise((resolve, reject) => {
    zip(data, { level: 6 }, (err, out) => (err ? reject(err) : resolve(new Blob([out as BlobPart], { type: 'application/zip' }))));
  });
}

/** Hands a file to the person. False when it surely was not saved (only Claude's viewer can tell). */
export async function download(blob: Blob, name: string): Promise<boolean> {
  if (ARTIFACT) return saveViaClaude(blob, name);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return true;
}

/** "owner/a, owner/b" or one per line -> list of repo specs. */
export function repoList(input: string): string[] {
  return Array.from(new Set(input.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))).slice(0, 8);
}
export const repoFolder = (repo: string) => (repo.split('/').pop() || 'repo').replace(/\.git$/, '');

/** Inside a Claude artifact, plain download links do nothing; the runtime's downloads capability asks the viewer to save. */
async function saveViaClaude(blob: Blob, name: string): Promise<boolean> {
  const c = (globalThis as { claude?: { use(n: string): Promise<unknown> } }).claude;
  const d = (await c?.use('downloads').catch(() => null)) as { save(r: { filename: string; data: Blob }): Promise<unknown> } | null;
  const say = (m: string) => dispatchEvent(new CustomEvent('pf-toast', { detail: m }));
  if (!d) { say('Downloads are not available in this view.'); return false; }
  try { await d.save({ filename: name, data: blob }); return true; }
  catch (e) { const code = (e as { code?: string })?.code; if (code && code !== 'cancelled' && code !== 'declined') say('Download failed (' + code + ').'); return false; }
}
