'use client';
// "AI test": a vision model looks at the running preview, plays it one action at a time and reports what it saw.
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { IconBtn } from './ui';
import { get, set, useS } from '@/lib/studio/state';
import { loadAgent, setView, toast } from '@/lib/studio/actions';
import { chat } from '@/lib/ai/client';
import { providerById } from '@/lib/ai/providers';
import { fixRequest, playtest, type Report, type Step } from '@/lib/playtest/agent';
import type { PreviewHost } from '@/lib/preview/host';

interface Props { host(): PreviewHost | null; run(): Promise<void>; frame(): HTMLIFrameElement | null; onClose(): void }

export function PlaytestPanel({ host, run, frame, onClose }: Props) {
  const provider = useS((s) => s.prefs.aiProvider);
  const model = useS((s) => s.prefs.aiModel);
  const project = useS((s) => s.project?.id);
  const [goal, setGoal] = useState('');
  const [max, setMax] = useState(8);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [big, setBig] = useState('');
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => { setSteps([]); setReport(null); setError(''); return () => ctrl.current?.abort(); }, [project]);

  async function start() {
    const c = new AbortController(); ctrl.current = c;
    setBusy(true); setSteps([]); setReport(null); setError('');
    try {
      await run();
      await new Promise((r) => setTimeout(r, 1200));
      const result = await playtest({
        shot: async () => {
          const h = host();
          if (!h) throw new Error('The preview is not running.');
          if (!frame()?.offsetParent) throw new Error('Keep the Preview tab open while the test runs.');
          return h.shot(768);
        },
        act: async (a) => host()!.act(a),
        ask: (messages, signal) => chat(provider, model, messages, { onText: () => {} }, signal, { maxTokens: 1500 }),
        errors: () => get().logs.filter((l) => l.level === 'error').map((l) => (l.loc ? l.loc.file + ':' + l.loc.line + ' ' : '') + l.text),
        onStep: (s) => setSteps((all) => [...all, s])
      }, { goal: goal.trim() || 'Check that it starts, responds to input, and looks and behaves right.', maxSteps: max, signal: c.signal });
      setReport(result);
    } catch (e) { if (!c.signal.aborted) setError((e as Error).message || String(e)); }
    finally { setBusy(false); }
  }

  async function fix() {
    if (!report) return;
    const last = report.steps[report.steps.length - 1]?.shot;
    setView('ai');
    const m = await loadAgent(), images = last ? [last] : [];
    set((s) => ({ ai: { ...s.ai, images } }));
    m.askAI(fixRequest(report), { images }).catch((e) => toast((e as Error).message, 'bad'));
  }

  const who = (providerById(provider)?.name || provider) + (model ? ' · ' + model : '');
  return (
    <div className="console playtest" role="region" aria-label="AI playtest">
      <div className="console-head">
        <strong className="pt-title">AI test</strong>
        <span className="muted small pt-who">{who}</span>
        <div className="grow" />
        <IconBtn icon="x" label="Close AI test" onClick={() => { ctrl.current?.abort(); onClose(); }} />
      </div>
      <div className="pt-body">
        <textarea className="pt-goal" rows={2} value={goal} onChange={(e) => setGoal(e.target.value)} disabled={busy} aria-label="What should the AI check?" placeholder="What should it check? e.g. “Start the game and try to collect three stars.” (optional)" />
        <div className="pt-row">
          <label className="inline">Steps
            <select value={max} onChange={(e) => setMax(Number(e.target.value))} disabled={busy}>
              {[4, 8, 16].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <div className="grow" />
          {busy
            ? <button type="button" className="btn small" onClick={() => ctrl.current?.abort()}><Icon name="stop" size={16} />Stop</button>
            : <button type="button" className="btn small primary" onClick={start}><Icon name="play" size={16} />Start test</button>}
        </div>
        {!busy && !steps.length && !error ? <p className="muted small">Screenshots of your preview are sent to the model above, so it must be one that can see images. Each step is one request.</p> : null}
        {error ? <p className="pt-error" role="alert">{error}</p> : null}
        {report ? (
          <div className={'pt-report ' + report.verdict} role="status">
            <strong>{report.verdict === 'pass' ? 'Passed' : report.verdict === 'problems' ? 'Found problems' : report.verdict === 'blocked' ? 'Blocked' : 'Did not finish'}</strong>
            {report.issues.length || report.errors.length ? <ul>{report.issues.map((i, k) => <li key={k}><em>{i.severity}</em> {i.text}</li>)}{report.errors.slice(-5).map((e, k) => <li key={'e' + k}><em>console error</em> {e.slice(0, 300)}</li>)}</ul> : <p className="small">No problems seen in {report.steps.length} step{report.steps.length === 1 ? '' : 's'}.</p>}
            {report.issues.length || report.errors.length ? <button type="button" className="btn small accent" onClick={fix}><Icon name="spark" size={16} />Fix with AI</button> : null}
          </div>
        ) : null}
        <ol className="pt-steps" aria-live="polite">
          {steps.map((s) => (
            <li key={s.n}>
              <button type="button" className="pt-thumb" onClick={() => setBig(big === s.shot ? '' : s.shot)} aria-label={'Screenshot of step ' + s.n}><img src={s.shot} alt="" /></button>
              <div><p>{s.see}</p><p className="muted small">{s.n}. {s.did}</p></div>
              {big === s.shot ? <img className="pt-big" src={s.shot} alt={'What the AI saw at step ' + s.n} /> : null}
            </li>
          ))}
        </ol>
        {busy ? <p className="muted small">Looking and playing…</p> : null}
      </div>
    </div>
  );
}
