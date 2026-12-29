'use client';
/* Small lines around an AI answer: why it is delayed, what the model thought, who could go on, and what it used. */
import { useEffect, useState } from 'react';
import './AIStatus.css';
import { Icon } from './icons';
import { useS } from '@/lib/studio/state';
import { dismissRun, resumeTask, runLock, unsay } from '@/lib/studio/agent';
import { goOn, tryNow } from '@/lib/studio/answer';
import { readSave, resumeTitle } from '@/lib/agent/resume';
import { isPaid, providerById, type ProviderId } from '@/lib/ai/providers';
import { usageText, type Usage } from '@/lib/ai/usage';

export function Thought({ text, live = false }: { text: string; live?: boolean }) {
  return (
    <details className="ai-thought">
      <summary><Icon name="chevron" size={14} /><span className={live ? 'thinking' : undefined}>{live ? 'Thinking…' : 'Thinking'}</span></summary>
      <p tabIndex={0}>{text.trim()}</p>
    </details>
  );
}

/** Why nothing happens right now, with a countdown when the provider named a time. */
export function Delay() {
  const n = useS((s) => s.ai.notice), [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!n?.until) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [n]);
  if (!n) return null;
  const left = n.until ? Math.max(0, Math.ceil((n.until - now) / 1000)) : 0;
  return (
    <div className="ai-delay">
      <Icon name="history" size={16} /><span role="status">{n.text}</span>
      {n.until ? <><span className="ai-left" aria-hidden="true">Next try in {left >= 60 ? Math.floor(left / 60) + ' min ' + (left % 60) + ' s' : left + ' s'}</span><button type="button" className="btn small" onClick={tryNow}>Try now</button></> : null}
    </div>
  );
}

const nameOf = (id: ProviderId) => (providerById(id)?.name || id).replace(/ \(.*\)$/, '');
/** The provider has run out: one tap goes on with another one from the same point. */
export function Offer() {
  const o = useS((s) => s.ai.offer);
  if (!o) return null;
  return (
    <div className="note warn ai-offer" role="alert">
      <p>{o.text} Your work so far is kept.</p>
      <div className="row wrap">
        {o.to.map((id, i) => <button key={id} type="button" className={'btn small' + (i ? '' : ' accent')} onClick={() => goOn(id)}>Go on with {nameOf(id)}{isPaid(id) ? ' (paid)' : ''}</button>)}
        <button type="button" className="btn small" onClick={() => goOn(o.from)}>Try {nameOf(o.from)} again</button>
        <button type="button" className="btn small ghost" onClick={() => goOn(null)}>Stop here</button>
      </div>
    </div>
  );
}

export function UsageLine({ usage }: { usage?: Usage }) {
  const t = usageText(usage);
  return t ? <p className="ai-usage">{t}</p> : null;
}

/** What was said to the working agent and is not read yet. */
export function Queue({ send }: { send(text: string): void }) {
  const queue = useS((s) => s.ai.queue), busy = useS((s) => s.ai.busy);
  if (!queue.length) return null;
  return (
    <ul className="ai-queue" aria-label="Messages the AI has not read yet">
      {queue.map((q) => (
        <li key={q.id}>
          <span>{q.text}<small>{busy ? 'Will tell the AI at its next step' : 'The AI finished before it read this'}</small></span>
          {!busy ? <button type="button" className="btn small accent" onClick={() => { unsay(q.id); send(q.text); }}>Send now</button> : null}
          <button type="button" className="btn small" aria-label={'Take back: ' + q.text.slice(0, 60)} onClick={() => unsay(q.id)}>Take back</button>
        </li>
      ))}
    </ul>
  );
}

/** An agent run that ended early in this project: go on or forget it. */
export function ResumeCard() {
  const save = useS((s) => s.project?.agentRun), pid = useS((s) => s.project?.id), busy = useS((s) => s.ai.busy);
  useS((s) => s.rev);
  const [elsewhere, setElsewhere] = useState(false), s = busy ? null : readSave(save), there = !!s;
  // The same project may be open in another tab, with its agent still at work.
  useEffect(() => {
    if (!there || !pid) return;
    let on = true;
    const look = () => { try { navigator.locks?.query().then((l) => { if (on) setElsewhere(!!l.held?.some((x) => x.name === runLock(pid))); }).catch(() => {}); } catch { /* old browser */ } };
    look(); const t = setInterval(look, 3000); return () => { on = false; clearInterval(t); };
  }, [there, pid]);
  if (!s) return null;
  if (elsewhere) return <div className="note ai-resume" role="status">The AI is working on this project in another tab.</div>;
  return (
    <div className="note ai-resume" role="status">
      <p><strong>{resumeTitle(s)}</strong> {s.changed.length ? 'Its changes so far are in the project. ' : ''}It can go on from there, and checks the project again first.</p>
      <div className="row wrap">
        <button type="button" className="btn small accent" onClick={() => void resumeTask()}>Continue</button>
        <button type="button" className="btn small" onClick={dismissRun}>Dismiss</button>
      </div>
    </div>
  );
}
