'use client';
/* The agent at work: its plan, each tool it uses with the result, the pictures it looked at and the files it changed. */
import { useState } from 'react';
import { Icon } from './icons';
import { RichText } from './RichText';
import { Thought, UsageLine } from './AIStatus';
import { get, set, useS, type AgentItem } from '@/lib/studio/state';
import { openFile, toast } from '@/lib/studio/actions';
import { download } from '@/lib/import/archive';
import { isBin } from '@/lib/core/paths';
import { Store } from '@/lib/core/store';

const ICON: Record<string, string> = { files: 'files', project: 'wand', game: 'play', preview: 'eye', examples: 'grid', kb: 'search', assets: 'image', rom: 'rom', ram: 'rom', port: 'download' };

function Call({ item }: { item: Extract<AgentItem, { kind: 'call' }> }) {
  const [open, setOpen] = useState(false), busy = item.ok === undefined;
  return (
    <li className={'ag-call' + (busy ? ' busy' : item.ok ? ' ok' : ' bad')}>
      <button type="button" className="ag-row" aria-expanded={open} onClick={() => setOpen(!open)} disabled={busy}>
        <Icon name={busy ? (ICON[item.tool.split('.')[0]] || 'wand') : item.ok ? 'check' : 'bug'} size={16} />
        <span className="ag-label">{item.label}</span>
        <span className="ag-state">{busy ? 'working…' : item.ok ? '' : 'problem found'}</span>
      </button>
      {item.images.length ? <div className="ag-shots">{item.images.map((u, i) => <img key={i} src={u} alt={'What the AI saw: ' + item.label + (item.images.length > 1 ? ', picture ' + (i + 1) : '')} />)}</div> : null}
      {open && item.result ? <pre className="ag-result" tabIndex={0}>{item.result}</pre> : null}
    </li>
  );
}

async function saveFile(path: string) {
  const e = get().project?.files[path]; if (e === undefined) { toast('That file is no longer in the project.', 'bad'); return; }
  const blob = isBin(e) ? await Store.getBlob(e.id) : new Blob([e]); if (blob) download(blob, path.split('/').pop()!); else toast('The file has no data any more. Port the game again.', 'bad');
}

export function AgentPanel() {
  const a = useS((s) => s.ai.agent), stream = useS((s) => s.ai.stream), reasoning = useS((s) => s.ai.reasoning);
  const [all, setAll] = useState(false), [steps, setSteps] = useState(false);
  if (!a) return null;
  const open = a.running || steps;
  const items = all || a.items.length <= 14 ? a.items : a.items.slice(-12), done = a.plan.filter((p) => p.done).length;
  const talk = stream.replace(/<pf-[\s\S]*$/, '').trim(), writing = /<pf-(file|edit)\b[^>]*path\s*=\s*["']([^"']+)["'][^>]*>(?![\s\S]*<\/pf-\1>)/.exec(stream);
  return (
    <section className={'agent' + (a.running ? ' running' : '')} aria-label="AI agent" aria-live="off">
      <header className="ag-head">
        <Icon name="spark" size={16} />
        <strong>{a.running ? 'Working' : 'Finished working'}</strong>
        <span className="ag-step">{!a.step ? 'getting ready' : a.running ? `step ${a.step} of up to ${a.of}` : a.step === 1 ? '1 step' : a.step + ' steps'}</span>
        {!a.running ? <button type="button" className="link" aria-expanded={steps} onClick={() => setSteps(!steps)}>{steps ? 'Hide steps' : 'Show steps'}</button> : null}
      </header>
      {open && a.plan.length ? <ul className="ag-plan" aria-label={`Plan, ${done} of ${a.plan.length} done`}>{a.plan.map((p, i) => <li key={i} className={p.done ? 'done' : ''}><Icon name={p.done ? 'check' : 'chevron'} size={14} />{p.text}</li>)}</ul> : null}
      {open && items.length < a.items.length ? <button type="button" className="link ag-more" onClick={() => setAll(true)}>Show {a.items.length - items.length} earlier steps</button> : null}
      {open ? <ul className="ag-items">
        {items.map((i, k) => i.kind === 'call' ? <Call key={'c' + i.id} item={i} />
          : i.kind === 'text' ? <li key={k} className="ag-text"><RichText text={i.text} /></li>
          : i.kind === 'thought' ? <li key={k} className="ag-text"><Thought text={i.text} /></li>
          : i.kind === 'said' ? <li key={k} className="ag-text"><p className="ai-said"><strong>You:</strong> {i.text}</p></li>
          : i.kind === 'wait' ? <li key={k} className="ag-wait"><Icon name="history" size={14} />{i.text}</li>
          : <li key={k} className="ag-change"><button type="button" className="ag-row" onClick={() => openFile(i.path, 'code')} disabled={i.status === 'delete' || !get().project?.files[i.path]}><Icon name={i.status === 'delete' ? 'trash' : 'pencil'} size={16} /><span className="ag-label">{i.path}</span><span className="stat"><span className="add">+{i.add}</span> <span className="del">−{i.del}</span></span></button>{i.problems.length ? <p className="ag-problem">{i.problems[0]}</p> : null}</li>)}
      </ul> : null}
      {a.running ? <p className="ag-now muted">{writing ? 'Writing ' + writing[2] + '…' : talk ? talk.slice(-220) : reasoning ? 'Thinking… ' + reasoning.slice(-140) : 'Thinking…'}</p> : null}
      {a.running ? <UsageLine usage={a.usage} /> : null}
      {!a.running && a.files?.length ? <div className="ag-files">{a.files.map((f) => <button key={f} type="button" className="btn small accent" onClick={() => void saveFile(f)}><Icon name="download" size={16} />Save {f.split('/').pop()}</button>)}</div> : null}
      {!a.running && a.checkpoint && a.items.some((i) => i.kind === 'change' || (i.kind === 'call' && i.tool === 'examples.use')) ? <p className="ag-undo"><button type="button" className="btn small" onClick={() => set({ sheet: 'history' })}><Icon name="undo" size={16} />Undo from History</button></p> : null}
    </section>
  );
}
