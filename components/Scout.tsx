'use client';
/* "Ask" in Discover: a chat that looks things up (lib/research/scout.ts) and shows where every answer comes from. */
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { RichText } from './RichText';
import { ARTIFACT } from '@/lib/core/env';
import { complete } from '@/lib/ai/complete';
import { SEARCHES, chat, contextFor, sampleSearches, type Msg } from '@/lib/ai/client';
import { providerById } from '@/lib/ai/providers';
import { askScout, type Step, type Turn } from '@/lib/research/scout';
import { hostOf } from '@/lib/research/hosts';
import { TOPICS, type Hit } from '@/lib/research/sources';
import { countUsage } from '@/lib/studio/answer';
import { get, set, useS } from '@/lib/studio/state';
import { importRepos, toast } from '@/lib/studio/actions';

const KEY = 'pf.scout.chat', WEB = 'pf.scout.web';
const IDEAS = ['A free Game Boy Advance game for two players', 'Mods for Stardew Valley', 'How do I make a platformer jump feel good?', 'Stuck in Minecraft: how do I find diamonds?', 'A short tutorial to make my first NES game'];
const load = (): Turn[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string').slice(-30) : []; } catch { return []; } };
const keep = (t: Turn[]) => { try { if (t.length) localStorage.setItem(KEY, JSON.stringify(t.slice(-30))); else localStorage.removeItem(KEY); } catch { /* full or off: the chat lives until the page closes */ } };
const topicName = (t?: string) => TOPICS.find((x) => x[0] === t)?.[1].toLowerCase() || 'the web';

/** The chat itself. It lives in Discover, outside the sheet, so an answer goes on while the sheet is closed. */
export function useScout(active: boolean) {
  const provider = useS((s) => s.prefs.aiProvider), connected = useS((s) => s.aiConnected);
  const [turns, setTurns] = useState<Turn[]>([]), [draft, setDraft] = useState(''), [live, setLive] = useState<{ steps: Step[]; text: string; notice: string } | null>(null), [web, setWeb] = useState(false), [canWeb, setCanWeb] = useState(false);
  const stop = useRef<AbortController | null>(null), era = useRef(0);
  useEffect(() => { setTurns(load()); try { setWeb(localStorage.getItem(WEB) === '1'); } catch { /* off */ } return () => stop.current?.abort(); }, []);
  useEffect(() => { let here = true; if (provider !== 'claude') setCanWeb(!!SEARCHES[provider]); else if (active) void sampleSearches().then((v) => { if (here) setCanWeb(v); }); return () => { here = false; }; }, [provider, active]);
  // Inside Claude there is no other way to look anything up, so there it is always on.
  const useWeb = canWeb && (web || provider === 'claude');

  const send = async (q: string) => {
    const question = q.trim(); if (!question || live) return;
    const mine = era.current, { aiProvider, aiModel } = get().prefs, before = turns, c = stop.current = new AbortController(), next: Turn[] = [...before, { role: 'user', text: question }];
    setDraft(''); setTurns(next); let now = { steps: [] as Step[], text: '', notice: '' }; const show = (p: Partial<typeof now>) => { now = { ...now, ...p }; setLive(now); }; show({});
    let hits: Hit[] = [], done: Turn;
    const think = !connected ? null : async (messages: Msg[], h: { onText(t: string): void; onSource(s: { url: string; title: string }): void; onSearch(q: string): void }) => {
      const r = await complete({ provider: aiProvider, model: aiModel, messages, signal: c.signal, parts: 1, onText: h.onText, notice: (n) => show({ notice: n?.text || '' }),
        chat: (id, model, m, on, sig, opts) => chat(id, model, m, { ...on, onSource: h.onSource, onSearch: h.onSearch }, sig, { ...opts, web: useWeb }) });
      const p = get().project; if (p) countUsage(r.usage, p.id); return r.text;
    };
    try {
      const room = Math.max(2200, Math.min(9000, (await contextFor(aiProvider, aiModel).catch(() => 8000)) * 0.45));
      done = await askScout({ question, history: before, signal: c.signal, think, web: useWeb, room, onSteps: (steps) => show({ steps }), onHits: (x) => { hits = x; }, onText: (text) => show({ text }) });
      if (!think) done.note = 'No AI is connected, so these are plain search results.';
    } catch (e) {
      const halted = c.signal.aborted;
      done = { role: 'assistant', text: now.text, steps: now.steps, hits: hits.slice(0, 10), note: halted ? 'Stopped.' : (e as Error).message + (hits.length ? ' Here is what the search found.' : '') };
    }
    stop.current = null; setLive(null); if (era.current !== mine) return;     // a new chat was started meanwhile
    const all = [...next, done]; setTurns(all); keep(all);
  };
  const clear = () => { era.current++; stop.current?.abort(); setTurns([]); keep([]); }, choose = (on: boolean) => { setWeb(on); try { localStorage.setItem(WEB, on ? '1' : '0'); } catch { /* off */ } };
  return { provider, connected, turns, draft, setDraft, live, web, choose, canWeb, send, clear, halt: () => stop.current?.abort() };
}

export function Scout({ chat: s, active, showGame }: { chat: ReturnType<typeof useScout>; active: boolean; showGame(id: string): void }) {
  const { provider, connected, turns, draft, setDraft, live, web, canWeb, send } = s, end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null);
  // While it works, the end is in view; a finished answer is shown from its question on.
  useEffect(() => { if (!active) return; const mine = [...document.querySelectorAll('.sc-me')].pop(); if (live || !mine) end.current?.scrollIntoView({ block: 'nearest' }); else mine.scrollIntoView({ block: 'start' }); }, [turns.length, live?.steps.length, !live, active]);
  const link = (label: string, url: string, key: string) => url.startsWith('play:') ? <button key={key} type="button" className="link dc-play" onClick={() => showGame(url.slice(5))}>{label}</button> : url.startsWith('guide:') ? <strong key={key}>{label}</strong> : <a key={key} className="link" href={url} target="_blank" rel="noopener noreferrer">{label}</a>;
  const name = provider === 'openrouter' ? 'OpenRouter' : providerById(provider)?.name;
  return (
    <div className="sc">
      <div className="sc-log" aria-live="off">
        {!turns.length && !live ? <div className="sc-hello">
          <h3>What are you looking for?</h3>
          <p className="muted">{ARTIFACT ? 'Free games, mods, help with a game you are stuck in, lessons for making your own.' : 'It searches itch.io, GameBanana, GitHub, StrategyWiki and more, and links every source.'}</p>
          <ul>{IDEAS.map((i) => <li key={i}><button type="button" className="sc-idea" onClick={() => void send(i)}>{i}</button></li>)}</ul>
        </div> : null}
        {turns.map((t, i) => t.role === 'user' ? <p key={i} className="sc-me">{t.text}</p> : (
          <div key={i} className="sc-it">
            <Steps steps={t.steps || []} />
            {t.text ? <RichText text={t.text} link={link} /> : null}
            {t.note ? <p className="sc-note">{t.note}{!connected && t.note.startsWith('No AI') ? <> <button type="button" className="link" onClick={() => set({ sheet: 'providers', view: 'ai' })}>Connect one for free</button></> : null}</p> : null}
            {t.hits?.length ? <Hits hits={t.hits} showGame={showGame} /> : null}
          </div>
        ))}
        {live ? <div className="sc-it" aria-busy="true"><Steps steps={live.steps} live />{live.text ? <RichText text={live.text.replace(/\[([^\]\n]+)\]\([^)\n]*\)?/g, '$1')} /> : <p className="muted" role="status">{live.notice || (live.steps.some((s) => s.found === undefined && s.kind === 'look') ? 'Searching…' : connected ? 'Reading what it found…' : 'Searching…')}</p>}</div> : null}
        <div ref={end} />
      </div>
      <form className="sc-form" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        <div className="sc-box">
          <textarea ref={box} rows={1} value={draft} maxLength={1000} placeholder="Games, mods, how to…" aria-label="Your question" enterKeyHint="send" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); } }} />
          {live ? <button type="button" className="btn" onClick={s.halt}><Icon name="stop" size={16} />Stop</button> : <button type="submit" className="btn primary" disabled={!draft.trim()}><Icon name="send" size={16} />Ask</button>}
        </div>
        <div className="sc-foot">
          <span className="muted">{connected ? 'Answers by ' + name + '. Check important facts.' : 'Search only. '}{!connected ? <button type="button" className="link" onClick={() => set({ sheet: 'providers', view: 'ai' })}>Connect an AI</button> : null}</span>
          {connected && canWeb && provider !== 'claude' ? <label className="sc-web"><input type="checkbox" checked={web} onChange={(e) => s.choose(e.target.checked)} />Search the whole web ({SEARCHES[provider]})</label> : null}
          {turns.length ? <button type="button" className="link" onClick={() => { s.clear(); box.current?.focus(); }}>New chat</button> : null}
        </div>
      </form>
    </div>
  );
}

function Steps({ steps, live = false }: { steps: Step[]; live?: boolean }) {
  if (!steps.length) return null;
  const one = (s: Step) => s.kind === 'open' ? (s.failed ? `Could not read ${s.text}: ${s.failed}` : 'Read ' + s.text) : s.kind === 'web' ? `Searched the web for \u201c${s.text}\u201d` : `Searched ${topicName(s.topic)} for \u201c${s.text}\u201d${s.found === undefined ? '' : s.found ? `, ${s.found} found` : ', nothing found'}${s.silent?.length ? ` (no answer from ${s.silent.join(', ')})` : ''}`;
  const list = <ul>{steps.map((s, i) => <li key={i}>{one(s)}</li>)}</ul>;
  return live ? <div className="sc-steps" role="status">{list}</div> : <details className="sc-steps"><summary>{steps.length === 1 ? one(steps[0]) : `Looked in ${steps.length} places`}</summary>{steps.length > 1 ? list : null}</details>;
}

function Hits({ hits, showGame }: { hits: Hit[]; showGame(id: string): void }) {
  const [all, setAll] = useState(false), [busy, setBusy] = useState(''), list = all ? hits : hits.slice(0, 5);
  const open = async (repo: string) => { setBusy(repo); try { if (await importRepos([repo], null, () => {})) set({ sheet: null }); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(''); } };
  return (
    <div className="sc-hits">
      <h4>Sources</h4>
      <ul>{list.map((h) => (
        <li key={h.url}>
          {h.image && !ARTIFACT ? <img src={h.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}
          <div>
            {h.game ? <button type="button" className="link" onClick={() => showGame(h.game!)}>{h.title}</button> : h.url.startsWith('guide:') ? <strong>{h.title}</strong> : <a className="link" href={h.url} target="_blank" rel="noopener noreferrer">{h.title}</a>}
            <span className="sc-from">{h.from === hostOf(h.url) ? h.from : h.from + (h.game || h.url.startsWith('guide:') ? '' : ', ' + hostOf(h.url))}</span>
            {h.text ? <p>{h.text}</p> : null}
          </div>
          {h.game ? <button type="button" className="btn small primary" onClick={() => showGame(h.game!)}>Open</button> : h.repo && !ARTIFACT ? <button type="button" className="btn small" disabled={!!busy} onClick={() => void open(h.repo!)}>{busy === h.repo ? 'Importing…' : 'Import'}</button> : null}
        </li>))}</ul>
      {hits.length > 5 ? <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${hits.length}`}</button> : null}
    </div>
  );
}
