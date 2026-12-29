'use client';
/* Search in all files: results per file, a tap goes to the exact place, and replacing one, one file or everything. */
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { IconBtn, Sheet } from './ui';
import { get, set, useS } from '@/lib/studio/state';
import { reveal, toast } from '@/lib/studio/actions';
import { changeFiles } from '@/lib/studio/files';
import { compile, findAll, replaceIn, MAX_HITS, type Found, type Hit, type Query } from '@/lib/core/findall';
import type { FileMap } from '@/lib/core/paths';

const START: Query & { to: string } = { text: '', cased: false, word: false, regex: false, include: '', exclude: '', to: '' };
/** The last search, so coming back from a result shows the rest of the list. */
let kept = START, keptSwap = false;
const files = (n: number) => n + ' file' + (n === 1 ? '' : 's'), results = (n: number) => n + ' result' + (n === 1 ? '' : 's');

export function SearchSheet() {
  const open = useS((s) => s.sheet === 'search');
  return <Sheet id="search" title="Search in all files" wide>{open ? <Search /> : null}</Sheet>;
}

function Search() {
  const rev = useS((s) => s.rev), pid = useS((s) => s.project?.id);
  const [q, setQ] = useState(kept), [swap, setSwap] = useState(keptSwap), [more, setMore] = useState(!!(kept.include || kept.exclude));
  const [found, setFound] = useState<Found | null>(null), [busy, setBusy] = useState(false), [shut, setShut] = useState<Set<string>>(new Set());
  const seen = useRef<FileMap>({});                       // the files as they were searched
  useEffect(() => { kept = q; keptSwap = swap; }, [q, swap]);
  useEffect(() => {
    if (!q.text) { setFound(null); setBusy(false); return; }
    let alive = true; setBusy(true);
    const t = setTimeout(async () => {
      const f = { ...(get().project?.files || {}) }, r = await findAll(f, { ...q, to: swap ? q.to : undefined }, { alive: () => alive });
      if (r && alive) { seen.current = f; setFound(r); setBusy(false); }
    }, 160);
    return () => { alive = false; clearTimeout(t); };
  }, [q, swap, rev, pid]);
  if (!pid) return <p className="muted">Open a project first.</p>;

  const put = (p: Partial<typeof q>) => setQ((o) => ({ ...o, ...p }));
  const go = (path: string, h: Hit) => { set({ sheet: null }); reveal(path, h.line, h.col, undefined, h.len); };
  async function replace(list: { path: string; hits: Hit[] }[]) {
    const c = compile(q), now = get().project?.files; if (!c.re || !now || !list.length) return;
    if (list.some((f) => now[f.path] !== seen.current[f.path])) { toast('The files changed just now. Look at the new results first.'); put({}); return; }
    const edits: Record<string, string> = {}; let n = 0;
    for (const f of list) { const r = replaceIn(now[f.path] as string, c.re, q.to, q.regex, new Set(f.hits.map((h) => h.line + ':' + h.col))); if (r.n) { edits[f.path] = r.text; n += r.n; } }
    if (n) await changeFiles('Before replacing "' + q.text.slice(0, 40) + '"', 'Replaced ' + n + (n === 1 ? ' match' : ' matches') + ' in ' + files(Object.keys(edits).length) + '.', edits);
  }
  const chip = (k: 'cased' | 'word' | 'regex', label: string) => <button type="button" className={'chip' + (q[k] ? ' on' : '')} aria-pressed={q[k]} onClick={() => put({ [k]: !q[k] })}>{label}</button>;
  const left = found ? [found.binary ? files(found.binary) + ' that ' + (found.binary === 1 ? 'is' : 'are') + ' not text' : '', found.minified ? files(found.minified) + ' of squeezed code' : '', found.longLines ? found.longLines + ' very long line' + (found.longLines === 1 ? '' : 's') : ''].filter(Boolean) : [];
  return (
    <div className="finder">
      <div className="row"><input className="search grow" type="search" aria-label="Search for" placeholder="Search for" value={q.text} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => put({ text: e.target.value })} />
        <IconBtn icon="pencil" label="Replace" active={swap} onClick={() => setSwap(!swap)} /></div>
      {swap ? <div className="row"><input className="search grow" aria-label="Replace with" placeholder={q.regex ? 'Replace with ($1 is the first group)' : 'Replace with'} value={q.to} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => put({ to: e.target.value })} />
        <button type="button" className="btn primary" disabled={!found?.total || busy} onClick={() => void replace(found!.files)}>Replace all</button></div> : null}
      <div className="chips">{chip('cased', 'Match case')}{chip('word', 'Whole word')}{chip('regex', 'Pattern')}<button type="button" className={'chip' + (q.include || q.exclude ? ' on' : '')} aria-expanded={more} onClick={() => setMore(!more)}>Which files</button></div>
      {more ? <div className="finder-globs">
        <label className="field"><span>Only in</span><input value={q.include} placeholder="*.js, src/" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => put({ include: e.target.value })} /></label>
        <label className="field"><span>Not in</span><input value={q.exclude} placeholder="*.md, lib/" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => put({ exclude: e.target.value })} /></label>
      </div> : null}
      <p className={'finder-sum small ' + (found?.error ? 'warn' : 'muted')} role="status">{!q.text ? 'Looks through every text file of this project.' : busy && !found ? 'Searching…' : found?.error ? found.error : found ? (found.total ? (found.capped ? 'The first ' + MAX_HITS + ' results' : results(found.total)) + ' in ' + files(found.files.length) + '.' : 'Nothing found.') + (found.outOfTime ? ' Stopped early because this takes too long. Narrow the search.' : '') + (left.length ? ' Not searched: ' + left.join(', ') + '.' : '') : ''}</p>
      <ul className="finds">
        {(found?.files || []).map((f) => {
          const closed = shut.has(f.path), list = f.hits.slice(0, 200);
          return (
            <li key={f.path}>
              <div className="find-file">
                <button type="button" className="find-head" aria-expanded={!closed} onClick={() => setShut((s) => { const n = new Set(s); if (closed) n.delete(f.path); else n.add(f.path); return n; })}><Icon name={closed ? 'chevron' : 'down'} size={14} /><span className="find-path">{f.path}</span><span className="pill">{f.hits.length}</span></button>
                {swap ? <button type="button" className="btn small" disabled={busy} onClick={() => void replace([f])} aria-label={'Replace in ' + f.path}>Replace</button> : null}
              </div>
              {closed ? null : <ul>{list.map((h) => (
                <li key={h.line + ':' + h.col} className="find-row">
                  <button type="button" className="find-hit" onClick={() => go(f.path, h)}><span className="find-no">{h.line}</span><span className="find-text">{h.show.slice(0, h.at)}<mark className={h.now !== undefined ? 'gone' : ''}>{h.show.slice(h.at, h.at + Math.min(h.len, 120))}</mark>{h.now ? <ins>{h.now}</ins> : null}{h.show.slice(h.at + Math.min(h.len, 120))}</span></button>
                  {swap ? <IconBtn icon="check" size={16} label={'Replace in line ' + h.line + ' of ' + f.path} disabled={busy} onClick={() => void replace([{ path: f.path, hits: [h] }])} /> : null}
                </li>
              ))}{f.hits.length > list.length ? <li className="muted small find-rest">{f.hits.length - list.length} more in this file. Replacing the file includes them.</li> : null}</ul>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
