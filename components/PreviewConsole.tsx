'use client';
/* The panel under the preview: console and network list. */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from './icons';
import { ARTIFACT } from '@/lib/core/env';
import { bus, useS } from '@/lib/studio/state';
import { clearLogs, pushLog, reveal, setView, toast } from '@/lib/studio/actions';
import { copyLogs, countLogs, nodeText, shownLogs, sizeText, timeText, type Filter, type LogEntry, type LogNode, type NetEntry } from '@/lib/preview/logs';
import { useFeed } from '@/lib/preview/feed';

const NAMES: [Filter, string][] = [['all', 'All'], ['error', 'Errors'], ['warn', 'Warnings'], ['log', 'Messages'], ['debug', 'Debug']];
const few = (n: number) => (n > 9999 ? '9999+' : String(n));

/** An object or list: one line, and its entries once it is opened. */
function Tree({ name, node }: { name?: string; node: LogNode }) {
  const [open, setOpen] = useState(false);
  const label = name !== undefined ? <span className="cv-key">{name}: </span> : null;
  if (!node.e?.length || node.t === 'e') return <span className={'cv cv-' + node.t}>{label}{nodeText(node, name === undefined)}</span>;
  return (
    <span className={'cv cv-tree' + (open ? ' open' : '')}>
      <button type="button" className="cv-btn" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chevron" size={12} />{label}{open ? node.v : nodeText(node, false, 160)}</button>
      {open ? <span className="cv-kids">{node.e.map(([k, v], i) => <Tree key={i} name={k} node={v} />)}{node.m ? <span className="cv cv-c">{node.m} more not shown</span> : null}</span> : null}
    </span>
  );
}

const Row = memo(function Row({ e, shut, onShut }: { e: LogEntry; shut: boolean; onShut(e: LogEntry): void }) {
  let body: ReactNode = e.text;
  if (e.table) body = <span className="cv-scroll"><table className="cv-table"><thead><tr>{e.table.head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead><tbody>{e.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></span>;
  else if (e.parts) body = e.parts.map((p, i) => <span key={i} style={p.css as CSSProperties | undefined}>{i && !p.j ? ' ' : ''}{p.e?.length ? <Tree node={p} /> : <span className={'cv cv-' + p.t}>{nodeText(p)}</span>}</span>);
  return (
    <div className={'log ' + e.level + (e.kind === 'group' ? ' is-group' : '')} style={e.group ? { paddingLeft: 12 + Math.min(e.group, 8) * 14 } : undefined}>
      {e.kind === 'group' ? <button type="button" className="log-text cv-btn" aria-expanded={!shut} onClick={() => onShut(e)}><Icon name="chevron" size={12} />{body}</button>
        : <span className="log-text">{e.level === 'result' ? '← ' : ''}{body}</span>}
      {e.n && e.n > 1 ? <span className="log-n" title={'Came ' + e.n + ' times in a row'}>{few(e.n)}<span className="sr-only"> times</span></span> : null}
      {e.loc ? <button type="button" className="loc" onClick={() => reveal(e.loc!.file, e.loc!.line, e.loc!.col, e.level === 'error' ? e.text.split('\n')[0] : undefined)}>{e.loc.file}:{e.loc.line}</button> : null}
    </div>
  );
});

async function copyText(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); toast(what + ' copied.', 'ok'); } catch { toast('The browser did not allow copying.', 'bad'); }
}

export function PreviewConsole() {
  const [tab, setTab] = useState<'console' | 'net'>('console');
  const errors = useS((s) => s.errorsSinceRun);
  const netN = useFeed((f) => f.net.length), netBad = useFeed((f) => f.net.reduce((n, e) => n + (e.ok === false ? 1 : 0), 0));
  return (
    <div className="console" role="region" aria-label="Console">
      <div className="console-head">
        <div className="cv-tabs" role="group" aria-label="Panel">
          <button type="button" aria-pressed={tab === 'console'} onClick={() => setTab('console')}>Console</button>
          <button type="button" aria-pressed={tab === 'net'} onClick={() => setTab('net')}>Network{netN ? <span className={'cv-count' + (netBad ? ' bad' : '')}>{netBad ? netBad + ' failed' : netN}</span> : null}</button>
        </div>
        <div className="grow" />
        {errors ? <button type="button" className="btn small accent" onClick={() => { setView('ai'); import('@/lib/studio/agent').then((m) => m.askAI('', { fix: true })); }}><Icon name="spark" size={16} />Fix {errors} error{errors > 1 ? 's' : ''} with AI</button> : null}
      </div>
      {tab === 'console' ? <Logs /> : <Net />}
    </div>
  );
}

function Logs() {
  const logs = useS((s) => s.logs);
  const [level, setLevel] = useState<Filter>('all');
  const [find, setFind] = useState('');
  const [flipped, setFlipped] = useState<ReadonlySet<number>>(new Set());   // groups the person opened or closed
  const box = useRef<HTMLDivElement>(null), end = useRef(true);
  const [behind, setBehind] = useState(false);
  const isShut = (e: LogEntry) => !!e.shut !== flipped.has(e.id || 0);
  const counts = useMemo(() => countLogs(logs), [logs]);
  const list = useMemo(() => shownLogs(logs, level, find, isShut), [logs, level, find, flipped]);
  const onShut = useRef((e: LogEntry) => setFlipped((s) => { const n = new Set(s), id = e.id || 0; if (!n.delete(id)) n.add(id); return n; })).current;
  // Follows new lines only while the person is at the end; reading further up is left in peace.
  useLayoutEffect(() => { const el = box.current; if (!el) return; if (end.current) el.scrollTop = el.scrollHeight; else setBehind(true); }, [list]);
  const onScroll = () => { const el = box.current!; end.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; if (end.current) setBehind(false); };
  return (
    <>
      <div className="cv-bar">
        <div className="cv-filters" role="group" aria-label="Show">
          {NAMES.filter(([id]) => id === 'all' || counts[id] || level === id).map(([id, name]) => <button key={id} type="button" aria-pressed={level === id} className="cv-filter" onClick={() => setLevel(id)}>{name}{id !== 'all' ? <span className="cv-count">{few(counts[id])}</span> : null}</button>)}
        </div>
        <input type="search" className="cv-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search" aria-label="Search the console" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <button type="button" className="cv-act" disabled={!list.length} onClick={() => copyText(copyLogs(list), list.length === logs.length ? 'Console' : 'Shown lines')}>Copy all</button>
        <button type="button" className="cv-act" onClick={clearLogs}>Clear</button>
      </div>
      <div className="cv-wrap">
        <div className="logs" ref={box} onScroll={onScroll} tabIndex={0} role="log" aria-live="off" aria-label="Messages">
          {!logs.length ? <p className="muted small">Output from console.log, errors and warnings appears here.</p> : !list.length ? <p className="muted small">Nothing matches. <button type="button" className="link" onClick={() => { setLevel('all'); setFind(''); }}>Show everything</button></p> : null}
          {list.map((e) => <Row key={e.id} e={e} shut={isShut(e)} onShut={onShut} />)}
        </div>
        {behind ? <button type="button" className="btn small cv-new" onClick={() => { const el = box.current!; el.scrollTop = el.scrollHeight; }}><Icon name="down" size={14} />New messages</button> : null}
      </div>
      <Repl />
    </>
  );
}

function Repl() {
  const [cmd, setCmd] = useState('');
  const [hist, setHist] = useState<string[]>([]);
  const [hi, setHi] = useState(-1);
  return (
    <form className="repl" onSubmit={(e) => { e.preventDefault(); if (!cmd.trim()) return; pushLog({ level: 'log', text: '› ' + cmd, loc: null, at: Date.now() }); bus.emit('eval', { code: cmd }); setHist((h) => [cmd, ...h].slice(0, 50)); setHi(-1); setCmd(''); }}>
      <span aria-hidden="true">›</span>
      <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="Run JavaScript in the preview" aria-label="JavaScript to run in the preview" autoCapitalize="off" autoCorrect="off" spellCheck={false}
        onKeyDown={(e) => { if (e.key === 'ArrowUp' && hist.length) { e.preventDefault(); const n = Math.min(hi + 1, hist.length - 1); setHi(n); setCmd(hist[n]); } else if (e.key === 'ArrowDown') { e.preventDefault(); const n = Math.max(hi - 1, -1); setHi(n); setCmd(n >= 0 ? hist[n] : ''); } }} />
    </form>
  );
}

function Net() {
  const net = useFeed((f) => f.net);
  const [bad, setBad] = useState(false);
  const [find, setFind] = useState('');
  const box = useRef<HTMLDivElement>(null), end = useRef(true);
  const list = net.filter((e) => (!bad || e.ok === false) && e.url.toLowerCase().includes(find.trim().toLowerCase()));
  useEffect(() => { const el = box.current; if (el && end.current) el.scrollTop = el.scrollHeight; }, [list.length]);
  return (
    <>
      <div className="cv-bar">
        <div className="cv-filters" role="group" aria-label="Show">
          <button type="button" aria-pressed={!bad} className="cv-filter" onClick={() => setBad(false)}>All</button>
          <button type="button" aria-pressed={bad} className="cv-filter" onClick={() => setBad(true)}>Failed</button>
        </div>
        <input type="search" className="cv-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search" aria-label="Search the requests" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      </div>
      <div className="cv-wrap">
        <div className="logs" ref={box} tabIndex={0} role="group" aria-label="Requests" onScroll={() => { const el = box.current!; end.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
          {!list.length ? <p className="muted small">{net.length ? 'Nothing matches.' : 'Files and addresses the page asks for appear here.' + (ARTIFACT ? ' Inside Claude, a page can only reach its own files and a few script libraries.' : '') + ' Bodies and sign-in headers are never shown or kept.'}</p>
            : <ul className="cv-net">{list.map((e) => <NetRow key={e.id} e={e} />)}</ul>}
        </div>
      </div>
    </>
  );
}

const NetRow = memo(function NetRow({ e }: { e: NetEntry }) {
  return (
    <li className={e.ok === false ? 'bad' : ''}>
      <span className="cv-method">{e.method}</span>
      <span className="cv-url">{e.url}{e.note ? <small>{e.note}</small> : null}</span>
      <span className="cv-facts">{[e.own === 'file' ? 'Project file' : e.own === 'outside' ? 'Outside' : '', e.status ? String(e.status) : e.ok === false ? 'Failed' : e.ok ? 'Loaded' : 'Sent', sizeText(e.bytes), timeText(e.ms)].filter(Boolean).join(' · ')}</span>
    </li>
  );
});
