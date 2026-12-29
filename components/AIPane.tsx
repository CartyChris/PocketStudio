'use client';
import { asset } from '@/lib/core/env';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import { IconBtn, Menu } from './ui';
import { RichText } from './RichText';
import { get, set, setAI, useS } from '@/lib/studio/state';
import { setPrefs, toast } from '@/lib/studio/actions';
import { apply, canRetry, clearChat, reject, repair, retry, rewind, stop } from '@/lib/studio/ai';
import { askAI, resend, say, stopAgent } from '@/lib/studio/agent';
import { AgentPanel } from './AgentPanel';
import { Delay, Offer, Queue, ResumeCard, Thought, UsageLine } from './AIStatus';
import { usageText, type Usage } from '@/lib/ai/usage';
import { ModelSheet, ProviderList, ProvidersSheet } from './AIProviders';
import { providerById } from '@/lib/ai/providers';
import { parseReply, type Change } from '@/lib/ai/protocol';
import { diffRows } from '@/lib/wasm/text';
import { isGameFile } from '@/lib/emu/systems';

const IDEAS_NEW = ['A SNES platformer about a paper crane', 'A GBA shooter with three bosses', 'A pixel-art snake game with swipe controls', 'A pomodoro timer with a calm ambient soundscape', 'A recipe scaler that converts units', 'A 3D marble maze you tilt with your phone'];
const IDEAS_CONSOLE = ['Add a second enemy that chases the player', 'Add music and sound effects', 'Make the levels longer with a checkpoint', 'Port this game to one HTML file'];
const IDEAS_ROM = ['Port this game to one HTML file', 'Change the title text', 'Recolour the player', 'Translate the menu text to Spanish', 'Show me what I can mod in this game'];
const IDEAS_EDIT = ['Make it look more polished', 'Add sound effects', 'Make it work great on a phone', 'Add a settings screen', 'Find and fix bugs'];

export function AIPane() {
  const connected = useS((s) => s.aiConnected);
  return (
    <section className="pane pane-ai" aria-label="AI">
      {connected ? <Chat /> : <Connect />}
      <ModelSheet />
      <ProvidersSheet />
    </section>
  );
}

function Connect() {
  return (
    <div className="scroll"><div className="connect">
      <img src={asset('icons/icon.svg')} alt="" width={72} height={72} />
      <h2>Build and mod with AI</h2>
      <p className="muted">Pick an AI. Most have a free tier: sign up, copy the key, paste it here. Keys stay in this browser.</p>
      <ProviderList />
    </div></div>
  );
}

function Chat() {
  const project = useS((s) => s.project);
  useS((s) => s.rev);
  const ai = useS((s) => s.ai);
  const model = useS((s) => s.prefs.aiModel);
  const provider = useS((s) => s.prefs.aiProvider);
  const autoApply = useS((s) => s.prefs.aiAutoApply);
  const agentOn = useS((s) => s.prefs.aiAgent);
  const prefsSwitch = useS((s) => s.prefs.aiAutoSwitch);
  const picked = useS((s) => s.picked);
  const errors = useS((s) => s.errorsSinceRun);
  const [text, setText] = useState('');
  // Drafts handed over by the command palette ("Ask the AI: …").
  useEffect(() => {
    const f = (e: Event) => { const t = String((e as CustomEvent).detail || ''); if (t) setText(t); setTimeout(() => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus(), 20); };
    addEventListener('pf-ai-draft', f);
    return () => removeEventListener('pf-ai-draft', f);
  }, []);
  const box = useRef<HTMLDivElement>(null);
  const imgIn = useRef<HTMLInputElement>(null);
  // The message box grows with its text through CSS (field-sizing). Firefox and older Safari do not know that yet and would show one line of a long message.
  const msgBox = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const e = msgBox.current; if (!e || CSS.supports('field-sizing', 'content')) return; e.style.height = 'auto'; e.style.height = e.scrollHeight ? e.scrollHeight + 'px' : ''; }, [text]);
  const chat = project?.chat || [], total = usageText(project?.usage);
  useEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; }, [chat.length, ai.stream.length > 0, ai.proposal, ai.offer]);
  useEffect(() => { const el = box.current; if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight; }, [ai.stream, ai.notice, ai.queue, ai.agent]);

  const go = (t = text) => {
    if (!t.trim() && !ai.images.length) return;
    if (ai.busy) { if (steer && t.trim()) { say(t); setText(''); } return; }   // the agent reads it at its next step; a chat answer has to finish first
    void askAI(t || 'Use the attached image.'); setText('');
  };
  const steer = ai.busy && !!ai.agent?.running;
  const fix = () => void askAI('', { fix: true });
  async function addImages(fl: FileList | null) {
    if (!fl) return;
    const urls: string[] = [];
    for (const f of Array.from(fl).slice(0, 4)) {
      if (!f.type.startsWith('image/')) continue;
      urls.push(await shrink(f));
    }
    setAI({ images: [...get().ai.images, ...urls].slice(0, 4) });
  }
  const live = ai.busy ? parseReply(ai.stream) : null;
  return (
    <>
      <div className="bar">
        <button type="button" className="model-btn" onClick={() => set({ sheet: 'models' })} aria-label="Choose model"><Icon name="spark" size={16} /><span>{provider === 'openrouter' ? '' : (provider === 'house' ? 'Built-in' : providerById(provider)?.name.replace(/ \(.*\)$/, '')) + ' · '}{model.replace(/^~/, '').replace(/-latest$/, '').replace(/:free$/, '')}</span><Icon name="down" size={14} /></button>
        <div className="grow" />
        <IconBtn icon="history" label="History" onClick={() => set({ sheet: 'history' })} disabled={!project} />
        <Menu label="AI options" items={[
          { label: autoApply ? 'Review changes before applying' : 'Apply changes automatically', icon: 'check', run: () => setPrefs({ aiAutoApply: !autoApply }) },
          { label: prefsSwitch ? 'Ask before changing provider' : 'Change provider by itself when one runs out', icon: 'spark', run: () => setPrefs({ aiAutoSwitch: !prefsSwitch }) },
          { label: 'Clear this conversation', icon: 'trash', run: clearChat, disabled: !chat.length || ai.busy },
          { label: 'AI providers and keys', icon: 'key', run: () => set({ sheet: 'providers' }) },
          total ? { label: 'This project: ' + total, run: () => {}, disabled: true } : null
        ]} />
      </div>
      <div className="scroll chat" ref={box}>
        {!chat.length && !ai.busy ? (
          <div className="chat-empty">
            <h2>{project && Object.keys(project.files).length ? 'What should change in ' + project.name + '?' : 'Describe an app to build'}</h2>
            <p className="muted">{agentOn ? 'The agent plans, writes, builds, plays the result and fixes what it finds. A checkpoint is kept in History, so you can undo everything.' : 'The AI sees your files' + (project ? '' : ' once the project exists') + ', proposes changes, and you apply them. Every apply saves a checkpoint in History.'}</p>
            <div className="chips">{(project && project.files['rom.json'] !== undefined ? IDEAS_CONSOLE : project && Object.keys(project.files).some((f) => isGameFile(f, Object.keys(project.files))) ? IDEAS_ROM : project && Object.keys(project.files).length ? IDEAS_EDIT : IDEAS_NEW).map((i) => <button key={i} type="button" className="chip" onClick={() => go(i)}>{i}</button>)}</div>
          </div>
        ) : null}
        {chat.map((m, i) => <Bubble key={i} role={m.role} content={m.content} applied={m.applied} model={m.model} shot={m.shot} thought={m.thought} usage={m.usage} edit={ai.busy ? undefined : () => rewind(i)} />)}
        <AgentPanel />
        {ai.busy && !ai.agent ? (
          <div className="msg assistant live">
            {ai.reasoning ? <Thought text={ai.reasoning} live={!ai.stream} /> : null}
            {live?.prose ? <RichText text={live.prose} /> : ai.reasoning || ai.notice || ai.offer ? null : <p className="muted thinking">Thinking…</p>}
            {live?.ops.length ? <div className="ops">{live.ops.map((o, k) => <span key={k} className={'op ' + (o.done ? 'done' : 'writing')}><Icon name={o.done ? 'check' : 'pencil'} size={14} />{o.path}{o.kind === 'file' && !o.done ? ' · ' + o.content.split('\n').length + ' lines' : ''}</span>)}</div> : null}
          </div>
        ) : null}
        <Delay /><Offer />
        <Queue send={(t) => void askAI(t)} />
        <ResumeCard />
        {ai.error ? <div className="note bad" role="alert">{ai.error}{canRetry() ? <button type="button" className="link" onClick={() => void retry()}>Try again</button> : null}<button type="button" className="link" onClick={() => setAI({ error: null })}>Dismiss</button></div> : null}
        {!ai.busy && !ai.error && !project?.agentRun && chat[chat.length - 1]?.role === 'user' ? <div className="note">This message got no answer.<button type="button" className="link" onClick={() => void resend()}>Send it again</button></div> : null}
        {ai.proposal ? <Review changes={ai.proposal} cut={ai.cut} /> : null}
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); go(); }}>
        {picked || ai.images.length || (errors && !ai.busy) ? (
          <div className="attach-row">
            {picked ? <span className="chip on"><Icon name="pick" size={14} />{picked.selector.split(' > ').pop()}{picked.file ? ' in ' + picked.file : ''}<button type="button" aria-label="Remove selected element" onClick={() => set({ picked: null })}><Icon name="x" size={12} /></button></span> : null}
            {ai.images.map((u, i) => <span key={i} className="thumb"><img src={u} alt="Attached" /><button type="button" aria-label="Remove image" onClick={() => setAI({ images: ai.images.filter((_, k) => k !== i) })}><Icon name="x" size={12} /></button></span>)}
            {errors && !ai.busy ? <button type="button" className="chip warn" onClick={fix}><Icon name="bug" size={14} />Fix {errors} preview error{errors > 1 ? 's' : ''}</button> : null}
          </div>
        ) : null}
        <div className={'composer-box' + (ai.busy ? ' busy' : '')}>
          <button type="button" className={'agent-toggle' + (agentOn ? ' on' : '')} aria-pressed={agentOn} disabled={ai.busy} title={agentOn ? 'Agent: works in steps, builds, plays and checks' : 'Chat: answers once, you review the changes'} onClick={() => setPrefs({ aiAgent: !agentOn })}>{agentOn ? 'Agent' : 'Chat'}</button>
          {steer ? null : <IconBtn icon="image" label="Attach a screenshot or sketch" onClick={() => imgIn.current?.click()} />}
          <input ref={imgIn} type="file" accept="image/*" multiple hidden onChange={(e) => { addImages(e.target.files); e.target.value = ''; }} />
          <textarea ref={msgBox} rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder={steer ? 'Tell the AI something…' : picked ? 'What should change about this element?' : project ? 'Ask for a change…' : 'Describe an app…'} aria-label="Message the AI"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); go(); } }}
            onPaste={(e) => { const f = Array.from(e.clipboardData.files).filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); const dt = new DataTransfer(); f.forEach((x) => dt.items.add(x)); addImages(dt.files); } }} />
          {ai.busy ? <IconBtn icon="stop" label="Stop" onClick={() => { stop(); stopAgent(); }} tone="danger" /> : null}
          {!ai.busy || (steer && text.trim()) ? <button type="submit" className="send" aria-label={steer ? 'Send to the working AI' : 'Send'} disabled={!text.trim() && !ai.images.length}><Icon name="send" size={18} /></button> : null}
        </div>
      </form>
    </>
  );
}

/** Screenshots are scaled to 1280px and JPEG-encoded so they stay well under request limits. */
async function shrink(f: File): Promise<string> {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

function Bubble({ role, content, applied, model, shot, thought, usage, edit }: { role: string; content: string; applied?: string; model?: string; shot?: string; thought?: string; usage?: Usage; edit?: () => void }) {
  const parsed = useMemo(() => (role === 'assistant' ? parseReply(content) : null), [role, content]);
  if (role === 'user') return <div className="msg user"><RichText text={content} />{edit ? <button type="button" className="ai-edit" aria-label={'Edit and send again: ' + content.slice(0, 60)} onClick={edit}><Icon name="pencil" size={14} />Edit</button> : null}</div>;
  return (
    <div className="msg assistant">
      {thought ? <Thought text={thought} /> : null}
      {parsed!.prose ? <RichText text={parsed!.prose} /> : null}
      {shot ? <img className="msg-shot" src={shot} alt="Last thing the AI saw" /> : null}
      {parsed!.ops.length ? <div className="ops">{parsed!.ops.map((o, k) => <span key={k} className="op done"><Icon name={o.kind === 'delete' ? 'trash' : o.kind === 'edit' ? 'pencil' : 'files'} size={14} />{o.path}</span>)}</div> : null}
      <div className="msg-meta">{applied ? <span className="ok">Applied</span> : parsed!.ops.length ? <span>Not applied</span> : null}{model ? <span>{model}</span> : null}</div>
      <UsageLine usage={usage} />
    </div>
  );
}

function Review({ changes, cut }: { changes: Change[]; cut: boolean }) {
  const [on, setOn] = useState<Set<string>>(() => new Set(changes.filter((c) => !c.noop).map((c) => c.path)));
  const [open, setOpen] = useState<string | null>(changes.length === 1 ? changes[0].path : null);
  const n = changes.filter((c) => on.has(c.path) && !c.noop).length;
  return (
    <div className="review" aria-label="Proposed changes">
      <div className="review-head">
        <strong>{changes.filter((c) => !c.noop).length || 'No'} file{changes.filter((c) => !c.noop).length === 1 ? '' : 's'} to change</strong>
        {cut ? <span className="warn small">The reply was cut off; check the files or ask it to continue.</span> : null}
      </div>
      <ul>
        {changes.map((c) => (
          <li key={c.path} className={'change ' + c.status}>
            <div className="change-row">
              <input type="checkbox" checked={on.has(c.path)} disabled={c.noop} aria-label={'Include ' + c.path} onChange={(e) => setOn((s) => { const x = new Set(s); if (e.target.checked) x.add(c.path); else x.delete(c.path); return x; })} />
              <button type="button" className="change-name" onClick={() => setOpen(open === c.path ? null : c.path)} aria-expanded={open === c.path}>
                <span className={'tag ' + c.status}>{c.status === 'create' ? 'new' : c.status === 'delete' ? 'deleted' : 'edited'}</span>{c.path}
              </button>
              <span className="stat"><span className="add">+{c.add}</span> <span className="del">−{c.del}</span></span>
            </div>
            {c.problems.length ? <ul className="problems">{c.problems.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
            {c.notes?.length ? <ul className="problems ok">{c.notes.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
            {open === c.path ? <Diff before={c.before ?? ''} after={c.after ?? ''} /> : null}
          </li>
        ))}
      </ul>
      <div className="row end">
        <button type="button" className="btn ghost" onClick={reject}>Discard</button>
        {changes.some((c) => c.problems.some((p) => /did not match/.test(p))) ? <button type="button" className="btn" onClick={() => void repair([...on])}><Icon name="wand" size={18} />{n ? 'Apply, then fix the rest' : 'Ask again for these edits'}</button> : null}
        <button type="button" className="btn primary" disabled={!n} onClick={() => apply([...on])}><Icon name="check" size={18} />Apply {n} change{n === 1 ? '' : 's'}</button>
      </div>
    </div>
  );
}

export function Diff({ before, after }: { before: string; after: string }) {
  const { rows } = useMemo(() => diffRows(before, after, 3), [before, after]);
  const shown = rows.slice(0, 1500);
  return (
    <div className="diff" role="table" aria-label="Line changes">
      {shown.map((r, i) => r.t === '…'
        ? <div key={i} className="d-skip">{r.skipped} unchanged line{r.skipped === 1 ? '' : 's'}</div>
        : <div key={i} className={'d-row ' + (r.t === '+' ? 'add' : r.t === '-' ? 'del' : '')}><span className="d-no">{r.t === '+' ? r.b : r.a}</span><span className="d-sign">{r.t}</span><span className="d-text">{r.text.replace(/\r?\n$/, '')}</span></div>)}
      {rows.length > shown.length ? <div className="d-skip">{rows.length - shown.length} more lines</div> : null}
    </div>
  );
}
