/* Saves a project to GitHub with the visitor's own token, straight from the browser to https://api.github.com.
   Uses the Git data API: blobs for binary files, one tree, one commit, then the branch is moved to it.

   What this promises:
   - Requests go to api.github.com only (redirects are errors), and the token travels only in the Authorization header:
     never in an address, an error text or a record.
   - Nothing on GitHub is overwritten that did not come from here. The branch is always moved with force:false; if it
     changed since the last save, or the first save would replace files that differ, the save stops and says so.
   - The site's own server token has no part in this. */
import { cleanPath } from '../core/paths';
import type { Item } from '../share/pick';

export const API = 'https://api.github.com';
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
/** What is remembered about a project's last save. No token. */
export interface Saved { repo: string; branch: string; folder: string; commit: string; paths: string[]; open: boolean }
export interface Job { repo: string; branch: string; folder: string; message: string; files: Item[]; last?: Saved | null; /** Files that stay on the device this time but are still in the project: their older copy on GitHub is left alone. */ keep?: string[]; /** The person has read that the repository is public. */ publicOk?: boolean; /** Start this branch new, from the repository's main one. */ fresh?: boolean }
export type Step = 'repo' | 'files' | 'commit' | 'branch';
export type Why = 'token' | 'access' | 'missing' | 'rate' | 'invalid' | 'network' | 'server' | 'moved' | 'exists' | 'public' | 'same' | 'input';
export class GitError extends Error { why: Why; constructor(why: Why, message: string) { super(message); this.name = 'GitError'; this.why = why; } }
export interface Repo { name: string; open: boolean; main: string }

export const goodToken = (t: string): boolean => /^[\w-]{20,255}$/.test(t);
export const goodRepo = (r: string): boolean => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[\w.-]{1,100}$/.test(r) && !/\/\.{1,2}$|\.git$/i.test(r);
/** Git's own rules for branch names, a little narrower. */
export const goodBranch = (b: string): boolean => b.length <= 100 && /^[\w][\w./+-]*$/.test(b) && !/\.\.|\/\/|\/\.|\.\/|[./]$|\.lock(\/|$)/.test(b) && b !== 'HEAD';
/** "owner/name" from what a person pastes. */
export const repoFrom = (s: string): string => s.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\.git$/i, '');

const seg = (s: string): string => s.split('/').map(encodeURIComponent).join('/');
const b64 = (d: Uint8Array): string => { let s = ''; for (let i = 0; i < d.length; i += 0x4000) s += String.fromCharCode(...d.subarray(i, i + 0x4000)); return btoa(s); };
const SHA = /^[0-9a-f]{40,64}$/;

export class GitHub {
  private token: string; private send: Fetch; private now: () => number;
  constructor(token: string, send: Fetch, now: () => number = Date.now) {
    // Checked before use: a token with a line break or another alphabet would make the browser throw with the token in the text.
    if (!goodToken(token)) throw new GitError('token', 'That does not look like a GitHub token. It starts with github_pat_ or ghp_.');
    this.token = token; this.send = send; this.now = now;
  }

  /** One request. `ok` lists the statuses the caller handles itself. */
  private async call(method: string, path: string, body?: object, ok: number[] = []): Promise<{ status: number; data: Record<string, unknown> }> {
    let r: Response;
    try {
      r = await this.send(API + path, {
        method, headers: { accept: 'application/vnd.github+json', authorization: 'Bearer ' + this.token, 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'
      });
    } catch { throw new GitError('network', 'GitHub could not be reached. Check your connection. If the repository was renamed, use its new name.'); }
    let data: Record<string, unknown> = {};
    try { const v = await r.json(); if (v && typeof v === 'object') data = v as Record<string, unknown>; } catch { /* no body */ }
    if (r.ok || ok.includes(r.status)) return { status: r.status, data };
    // GitHub's own words are shown only as plain text, short, and never with the token in them.
    const said = String(typeof data.message === 'string' ? data.message : '').split(this.token).join('…').replace(/\s+/g, ' ').slice(0, 160);
    if (r.status === 401) throw new GitError('token', 'GitHub did not accept the token. It may be mistyped, expired or removed.');
    if (r.status === 429 || (r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || r.headers.has('retry-after') || /rate limit/i.test(said)))) {
      const reset = Number(r.headers.get('x-ratelimit-reset')) * 1000, after = Number(r.headers.get('retry-after')) * 1000;
      const min = Math.ceil(Math.max(after || 0, r.headers.get('x-ratelimit-remaining') === '0' && reset ? reset - this.now() : 0) / 60000);
      throw new GitError('rate', 'GitHub asks for a pause after many requests. Try again in ' + (min > 1 && min < 600 ? min + ' minutes' : 'a minute') + '.');
    }
    if (r.status === 403) throw new GitError('access', 'This token may not do that. It needs "Contents: Read and write" for this repository.' + (said ? ' GitHub says: ' + said : ''));
    if (r.status === 404) throw new GitError('missing', 'GitHub does not show this repository to this token. Check the name, and that the token includes the repository.');
    if (r.status === 409 || r.status === 422) throw new GitError('invalid', 'GitHub refused this' + (said ? ': ' + said : '.'));
    throw new GitError('server', 'GitHub has a problem right now (' + r.status + '). Try again later.');
  }

  /** Repositories this token can write to, the most recently used first. */
  async repos(): Promise<Repo[]> {
    const { data } = await this.call('GET', '/user/repos?per_page=100&sort=pushed');
    return (Array.isArray(data) ? data as Record<string, unknown>[] : []).filter((r) => typeof r.full_name === 'string' && goodRepo(r.full_name) && !r.archived && (r.permissions as { push?: boolean } | undefined)?.push !== false).map(asRepo);
  }
  /** A new private repository, with no files. */
  async create(name: string): Promise<Repo> {
    if (!/^[\w.-]{1,100}$/.test(name) || /^\.{1,2}$|\.git$/i.test(name)) throw new GitError('input', 'Use letters, digits, dots and dashes for the repository name.');
    try { return asRepo((await this.call('POST', '/user/repos', { name, private: true, auto_init: false })).data); }
    catch (e) {
      if (e instanceof GitError && (e.why === 'access' || e.why === 'missing')) throw new GitError('access', 'This token may not make repositories. Make a private one at github.com/new, give the token access to it, and pick it here.');
      if (e instanceof GitError && e.why === 'invalid') throw new GitError('invalid', 'The repository could not be made. You may already have one called ' + name + '.');
      throw e;
    }
  }

  /** Every file and folder of a tree, by path. Null when GitHub cut the list short. */
  private async list(repo: string, tree: string): Promise<Map<string, { type: string; sha: string }> | null> {
    const { data } = await this.call('GET', '/repos/' + repo + '/git/trees/' + tree + '?recursive=1');
    if (data.truncated || !Array.isArray(data.tree)) return null;
    return new Map((data.tree as { path: string; type: string; sha: string }[]).map((t) => [t.path, { type: t.type, sha: t.sha }]));
  }

  /** Saves the files as one commit. Resolves with what to remember and the commit's page. */
  async push(job: Job, onStep: (s: Step, detail: string) => void = () => {}): Promise<{ saved: Saved; url: string; changed: number }> {
    const { repo, branch } = job, folder = job.folder ? cleanPath(job.folder.replace(/\/+$/, '')) : '';
    if (!goodRepo(repo)) throw new GitError('input', 'Write the repository as owner/name.');
    if (!goodBranch(branch)) throw new GitError('input', 'That branch name is not allowed. Use letters, digits, dots, dashes and slashes.');
    if (job.folder && !folder) throw new GitError('input', 'That folder name is not allowed.');
    if (!job.files.length) throw new GitError('input', 'There are no files to save.');
    const message = job.message.trim().slice(0, 2000) || 'Save from PocketStudio', root = '/repos/' + repo, git = root + '/git';
    const files = job.files.map((f) => ({ ...f, path: (folder ? folder + '/' : '') + f.path }));
    if (files.some((f) => cleanPath(f.path) !== f.path)) throw new GitError('input', 'A file path is too long for that folder.');

    onStep('repo', repo);
    const info = asRepo((await this.call('GET', root)).data);
    if (info.open && !job.publicOk) throw new GitError('public', repo + ' is public. Everyone can see what you save there.');
    const same = job.last && job.last.repo === repo && job.last.branch === branch ? job.last : null;
    const shaOf = async (b: string): Promise<{ sha: string; empty: boolean }> => {
      const r = await this.call('GET', git + '/ref/heads/' + seg(b), undefined, [404, 409]);
      if (r.status === 409) return { sha: '', empty: true };                 // "Git Repository is empty."
      return { sha: r.status === 404 ? '' : idOf((r.data.object as Record<string, unknown> | undefined)?.sha), empty: false };
    };
    const here = await shaOf(branch), exists = !!here.sha;
    let head = here.sha;
    if (exists && job.fresh) throw new GitError('exists', 'There is already a branch called ' + branch + '. Choose another name.');
    if (same && head !== same.commit) throw new GitError('moved', exists ? 'The branch ' + branch + ' changed on GitHub since your last save from here. Nothing was overwritten.' : 'The branch ' + branch + ' is gone from GitHub since your last save.');

    onStep('files', files.length + (files.length === 1 ? ' file' : ' files'));
    let started = '';
    if (here.empty) {
      // The Git data API does not work before the first commit, so one file starts the repository the simple way.
      const f = files.reduce((a, b) => (b.bytes.length < a.bytes.length ? b : a));
      const r = await this.call('PUT', root + '/contents/' + seg(f.path), { message, content: b64(f.bytes) });
      head = started = idOf((r.data.commit as Record<string, unknown> | undefined)?.sha);
    } else if (!exists) {
      head = (await shaOf(info.main)).sha;
      if (!head) throw new GitError('missing', 'The repository has no branch called ' + info.main + ' to start from. Choose a branch that exists.');
    }
    const baseTree = idOf(((await this.call('GET', git + '/commits/' + head)).data.tree as Record<string, unknown> | undefined)?.sha);

    // One request can carry all the text. Binary and very long files go up one by one first.
    const tree: Record<string, unknown>[] = []; let inline = 0, n = 0;
    for (const f of files) {
      onStep('files', ++n + ' of ' + files.length);
      if (f.text !== undefined && inline + f.bytes.length < 8 * 1024 * 1024) { inline += f.bytes.length; tree.push({ path: f.path, mode: '100644', type: 'blob', content: f.text }); }
      else tree.push({ path: f.path, mode: '100644', type: 'blob', sha: idOf((await this.call('POST', git + '/blobs', { content: b64(f.bytes), encoding: 'base64' })).data.sha) });
    }
    // Files saved from here last time that the project no longer has. Safe to remove: the branch is exactly as we left it.
    const now = new Set(files.map((f) => f.path)), keep = new Set((job.keep || []).map((p) => (folder ? folder + '/' : '') + p)), old = same && same.folder === folder ? same.paths : [];
    for (const p of old) if (!now.has(p) && !keep.has(p)) tree.push({ path: p, mode: '100644', type: 'blob', sha: null });
    const made = idOf((await this.call('POST', git + '/trees', { base_tree: baseTree, tree })).data.sha);
    if (made === baseTree && !started && exists) throw new GitError('same', 'GitHub already has exactly these files. There is nothing to save.');

    // The first save into files that are already there: only when it replaces nothing that differs.
    if (!started && exists && !(same && same.folder === folder)) {
      const before = await this.list(repo, baseTree), after = await this.list(repo, made);
      if (!before || !after) throw new GitError('exists', repo + ' is too large to check for files that would be replaced. Save to a new branch.');
      const hit = files.filter(({ path }) => {
        const old = before.get(path); if (old) return old.sha !== after.get(path)?.sha;
        for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1)) { const d = before.get(path.slice(0, i)); if (d && d.type !== 'tree') return true; }
        return false;
      });
      if (hit.length) throw new GitError('exists', (hit.length === 1 ? hit[0].path + ' is' : hit.length + ' files, such as ' + hit[0].path + ', are') + ' already in ' + branch + ' with other contents. Nothing was overwritten.');
    }

    onStep('commit', message.split('\n')[0].slice(0, 60));
    const commit = made === baseTree ? head : idOf((await this.call('POST', git + '/commits', { message, tree: made, parents: [head] })).data.sha);
    onStep('branch', branch);
    if (exists || (started && branch === info.main)) {
      if (commit !== head) {
        const r = await this.call('PATCH', git + '/refs/heads/' + seg(branch), { sha: commit, force: false }, [422]);
        if (r.status === 422) throw new GitError('moved', 'The branch ' + branch + ' changed on GitHub while saving. Nothing was overwritten.');
      }
    } else {
      const r = await this.call('POST', git + '/refs', { ref: 'refs/heads/' + branch, sha: commit }, [422]);
      if (r.status === 422) throw new GitError('exists', 'The branch ' + branch + ' could not be made. There may already be one with that name.');
    }
    return { saved: { repo, branch, folder, commit, paths: [...now, ...old.filter((p) => !now.has(p) && keep.has(p))], open: info.open }, url: 'https://github.com/' + repo + '/commit/' + commit, changed: files.length };
  }
}

function idOf(v: unknown): string { if (typeof v === 'string' && SHA.test(v)) return v; throw new GitError('server', 'GitHub gave an answer PocketStudio does not understand. Try again later.'); }
function asRepo(r: Record<string, unknown>): Repo {
  const main = typeof r.default_branch === 'string' && goodBranch(r.default_branch) ? r.default_branch : 'main';
  // Anything that is not clearly private counts as public.
  return { name: String(r.full_name || ''), open: r.private !== true, main };
}

/** A branch name nobody is likely to have, for "save to a new branch". */
export const newBranch = (at: Date): string => 'pocketstudio-' + at.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

/* ----- remembering where a project was saved ----- */
export function readSaved(v: unknown): Saved | null {
  const o = v as Partial<Saved> | null;
  if (!o || typeof o !== 'object' || typeof o.repo !== 'string' || !goodRepo(o.repo) || typeof o.branch !== 'string' || !goodBranch(o.branch) || typeof o.commit !== 'string' || !SHA.test(o.commit)) return null;
  return { repo: o.repo, branch: o.branch, folder: typeof o.folder === 'string' && o.folder && cleanPath(o.folder) === o.folder ? o.folder : '', commit: o.commit, open: o.open === true, paths: Array.isArray(o.paths) ? o.paths.filter((p) => typeof p === 'string' && cleanPath(p) === p) : [] };
}
