'use client';
/* Choosing an AI provider (built-in, free-key, keyless, local, custom) and a model. */
import { useEffect, useMemo, useState } from 'react';
import { Icon } from './icons';
import { Sheet, Switch } from './ui';
import { set, useS } from '@/lib/studio/state';
import { ARTIFACT } from '@/lib/core/env';
import { refreshAI, toast, switchProvider } from '@/lib/studio/actions';
import { startOAuth } from '@/lib/ai/openrouter';
import { clearModelCache, modelsFor, houseInfo } from '@/lib/ai/client';
import { enableKeyless, forget, getBase, setBase, setKey } from '@/lib/ai/keys';
import { PROVIDERS, MODEL_RE, cleanBase, providerById, tagsFor, type ModelInfo, type Provider, type ProviderId, type Tag } from '@/lib/ai/providers';

const GROUPS: [Provider['group'], string][] = [
  ['built-in', 'Ready to use'], ['free-key', 'Free with a free account'], ['paid-key', 'Paid, with your own API key'], ['no-key', 'No account at all'], ['local', 'On your own computer'], ['custom', 'Anything else']
];
const TAG_LABEL: Record<Tag, string> = { free: 'Free', uncensored: 'Fewer refusals', code: 'Code', vision: 'Sees images' };

export function ProviderList({ onDone }: { onDone?: () => void }) {
  const ready = useS((s) => s.aiReady);
  const houseOn = useS((s) => s.houseOn);
  const cur = useS((s) => s.prefs.aiProvider);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="providers">
      {GROUPS.map(([g, title]) => {
        const list = PROVIDERS.filter((p) => p.group === g && (p.id !== 'house' || houseOn) && (ARTIFACT ? p.id === 'claude' : p.id !== 'claude'));
        if (!list.length) return null;
        return (
          <section key={g} className="pgroup">
            <h3 className="h3">{title}</h3>
            {list.map((p) => <ProviderRow key={p.id} p={p} ready={ready.includes(p.id)} active={cur === p.id && ready.includes(p.id)} open={open === p.id} toggle={() => setOpen(open === p.id ? null : p.id)} onDone={onDone} />)}
          </section>
        );
      })}
      {ARTIFACT ? <p className="muted small">This Claude artifact can only talk to Claude. The other providers (Gemini, Groq, OpenRouter, models on your computer and more) work on the deployed site.</p> : null}
      <p className="muted small">Keys stay in this browser. Calls go straight to the provider; if the browser cannot reach it, this site relays the request without storing the key.</p>
    </div>
  );
}

function ProviderRow({ p, ready, active, open, toggle, onDone }: { p: Provider; ready: boolean; active: boolean; open: boolean; toggle(): void; onDone?: () => void }) {
  const [key, setK] = useState('');
  const [base, setB] = useState(() => (p.id === 'local' || p.id === 'custom' ? getBase(p.id) : ''));
  const [model, setM] = useState(p.defaultModel);
  const done = async (msg: string, m?: string) => { clearModelCache(p.id); await switchProvider(p.id, m); toast(msg, 'ok'); onDone?.(); };
  async function saveKey(e: React.FormEvent) {
    e.preventDefault();
    const k = key.trim();
    if (p.keyRe && !p.keyRe.test(k)) { toast('That does not look like a ' + p.name + ' key' + (p.keyLabel ? ' (' + p.keyLabel + ')' : '') + '.', 'bad'); return; }
    if (!setKey(p.id, k)) { toast('Could not save the key in this browser.', 'bad'); return; }
    setK('');
    await done(p.name + ' connected. The key is saved in this browser only.');
  }
  async function saveBase(e: React.FormEvent) {
    e.preventDefault();
    const b = cleanBase(base);
    if (!b) { toast('Enter an https:// address (http:// only for localhost).', 'bad'); return; }
    if (p.id === 'custom' && !MODEL_RE.test(model.trim())) { toast('Enter the model id to use.', 'bad'); return; }
    setBase(p.id, b);
    if (key.trim()) setKey(p.id, key.trim());
    const ok = await fetch(b + '/models', { headers: key.trim() ? { authorization: 'Bearer ' + key.trim() } : {} }).then((r) => r.ok).catch(() => false);
    await done(ok ? p.name + ' connected.' : 'Saved, but ' + b + ' did not answer yet. ' + (p.id === 'local' ? 'Start Ollama with OLLAMA_ORIGINS=* and try again.' : 'It may block requests from browsers (CORS).'), model.trim() || undefined);
  }
  return (
    <div className={'aprow' + (open ? ' open' : '') + (active ? ' on' : '')}>
      <button type="button" className="aprow-head" onClick={toggle} aria-expanded={open}>
        <span className="aprow-name">{p.name}{active ? <span className="pill ok">In use</span> : ready ? <span className="pill">Connected</span> : null}</span>
        <span className="muted small">{p.free}</span>
      </button>
      {open ? (
        <div className="aprow-body">
          {p.id === 'claude' ? <button type="button" className="btn primary" onClick={() => done('Using Claude. It asks you once to allow this page.')}><Icon name="spark" size={16} />Use Claude</button> : null}
          {p.id === 'house' ? <button type="button" className="btn primary" onClick={() => done('Using the built-in AI. No account needed.')}><Icon name="spark" size={16} />Use the built-in AI</button> : null}
          {p.id === 'openrouter' && !ready ? <button type="button" className="btn primary" onClick={() => startOAuth().catch((e) => toast((e as Error).message, 'bad'))}><Icon name="key" size={16} />Sign in with OpenRouter</button> : null}
          {p.id === 'ovh' ? <button type="button" className="btn primary" onClick={() => { enableKeyless('ovh', true); done('Using OVHcloud without a key (2 requests a minute).'); }}><Icon name="spark" size={16} />Use without a key</button> : null}
          {p.group === 'free-key' || p.group === 'paid-key' ? (
            <form className="row wrap" onSubmit={saveKey}>
              {p.keyUrl ? <a className="btn small" href={p.keyUrl} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />{p.group === 'paid-key' ? 'Get a key' : 'Get a free key'}</a> : null}
              <input type="password" className="grow" placeholder={'Paste key: ' + (p.keyLabel || '')} value={key} onChange={(e) => setK(e.target.value)} aria-label={p.name + ' API key'} autoComplete="off" />
              <button type="submit" className="btn" disabled={!key.trim()}>Save</button>
            </form>
          ) : null}
          {p.id === 'local' || p.id === 'custom' ? (
            <form className="stack" onSubmit={saveBase}>
              <input value={base} onChange={(e) => setB(e.target.value)} placeholder={p.id === 'local' ? 'http://localhost:11434/v1' : 'https://api.example.com/v1'} aria-label={p.name + ' address'} autoCapitalize="off" />
              {p.id === 'custom' ? <input type="password" value={key} onChange={(e) => setK(e.target.value)} placeholder="API key (if it needs one)" aria-label="API key" autoComplete="off" /> : null}
              <input value={model} onChange={(e) => setM(e.target.value)} placeholder="Model id, e.g. dolphin3" aria-label="Model id" autoCapitalize="off" />
              <button type="submit" className="btn">Connect</button>
            </form>
          ) : null}
          {p.note ? <p className="muted small">{p.note}</p> : null}
          {ready ? (
            <div className="row wrap">
              {!active ? <button type="button" className="btn small accent" onClick={() => done('Using ' + p.name + '.')}>Use {p.name}</button> : null}
              {p.id !== 'house' ? <button type="button" className="btn small danger" onClick={async () => { forget(p.id); clearModelCache(p.id); await refreshAI(); toast(p.name + ' removed from this browser.'); }}>Remove</button> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ProvidersSheet() {
  return <Sheet id="providers" title="AI providers" wide><ProviderList onDone={() => set({ sheet: null })} /></Sheet>;
}

const PICKS = [/^~anthropic\/claude-sonnet/, /^anthropic\/claude-(opus|sonnet)/, /^openai\/gpt-5/, /^google\/gemini-[3-9]/, /^moonshotai\/kimi/, /^qwen\/qwen3-coder/, /^x-ai\/grok/, /^deepseek\//, /^z-ai\/glm/, /^mistralai\/(devstral|codestral)/];

export function ModelSheet() {
  const cur = useS((s) => s.prefs.aiProvider);
  const model = useS((s) => s.prefs.aiModel);
  const ready = useS((s) => s.aiReady) as ProviderId[];
  const open = useS((s) => s.sheet === 'models');
  const [tab, setTab] = useState<ProviderId>(cur);
  const [models, setModels] = useState<Record<string, ModelInfo[]>>({});
  const [q, setQ] = useState('');
  const [free, setFree] = useState(false);
  const [unc, setUnc] = useState(false);
  const [code, setCode] = useState(false);
  const [vision, setVision] = useState(false);
  const [houseLabel, setHouseLabel] = useState('');
  useEffect(() => { if (open) setTab(ready.includes(cur) ? cur : ready[0] || cur); }, [open]);
  useEffect(() => { if (open && !models[tab]) modelsFor(tab).then((l) => setModels((m) => ({ ...m, [tab]: l }))).catch(() => setModels((m) => ({ ...m, [tab]: [] }))); }, [open, tab]);
  useEffect(() => { if (open) houseInfo().then((h) => setHouseLabel(h.label)); }, [open]);
  const p = providerById(tab);
  const all = models[tab];
  const tagged = useMemo(() => (all || []).map((m) => ({ m, tags: tagsFor(tab, m.id, { free: m.free, vision: m.vision }) })), [all, tab]);
  const list = tagged.filter(({ m, tags }) => (!free || tags.includes('free')) && (!unc || tags.includes('uncensored')) && (!code || tags.includes('code')) && (!vision || tags.includes('vision')) && (!q || (m.id + ' ' + m.name).toLowerCase().includes(q.toLowerCase())));
  const filtered = !!(q || free || unc || code || vision);
  const suggested = !filtered && p ? p.models.map((s) => tagged.find((x) => x.m.id === s.id)).filter(Boolean) as typeof tagged : [];
  const picks = !filtered && tab === 'openrouter' ? PICKS.map((re) => tagged.filter((x) => re.test(x.m.id)).sort((a, b) => b.m.created - a.m.created)[0]).filter(Boolean) as typeof tagged : [];
  const shown = new Set([...suggested, ...picks].map((x) => x.m.id));
  const choose = (id: string) => { switchProvider(tab, id); set({ sheet: null }); };
  const row = ({ m, tags }: (typeof tagged)[number]) => (
    <li key={m.id}>
      <button type="button" className={'model-row' + (m.id === model && tab === cur ? ' on' : '')} onClick={() => choose(m.id)}>
        <span className="model-name">{m.name}{tags.map((t) => <span key={t} className={'mtag ' + t}>{TAG_LABEL[t]}</span>)}</span>
        <span className="muted small">{m.id}{m.ctx ? ' — ' + Math.round(m.ctx / 1000) + 'k context' : ''}{!m.free && m.inPrice >= 0 ? ', $' + m.inPrice + ' / $' + m.outPrice + ' per M tokens' : ''}{p?.models.find((s) => s.id === m.id)?.note ? ' — ' + p.models.find((s) => s.id === m.id)!.note : ''}</span>
      </button>
    </li>
  );
  return (
    <Sheet id="models" title="Choose a model" wide>
      <div className="stack">
        <div className="ptabs">
          <div className="ptabs-tabs" role="tablist" aria-label="Provider">{ready.map((id) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={'chip' + (tab === id ? ' on' : '')} onClick={() => setTab(id)}>{id === 'house' ? 'Built-in' + (houseLabel ? ' (' + houseLabel + ')' : '') : providerById(id)?.name}</button>)}</div>
          <button type="button" className="chip" onClick={() => set({ sheet: 'providers' })}><Icon name="plus" size={14} />Add provider</button>
        </div>
        <input type="search" className="search" placeholder="Search models" aria-label="Search models" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="row wrap">
          {tab === 'openrouter' ? <Switch checked={free} onChange={setFree} label="Free only" /> : null}
          <Switch checked={unc} onChange={setUnc} label="Fewer refusals" />
          <Switch checked={code} onChange={setCode} label="Code" />
          {tab === 'openrouter' || tab === 'anthropic' ? <Switch checked={vision} onChange={setVision} label="Sees images" /> : null}
        </div>
        {unc ? <p className="note">Uncensored fine-tunes (Dolphin, Venice, Hermes…) refuse less often, for example with cheats and ROM hacking. They are usually weaker at precise code and JSON, so check the dry run before applying a mod. {tab !== 'openrouter' && tab !== 'local' ? 'Most of them are on OpenRouter (free) or run locally with Ollama.' : ''}</p> : null}
        {!all ? <p className="muted">Loading models…</p> : null}
        {suggested.length ? <><h3 className="h3">Suggested</h3><ul className="models">{suggested.map(row)}</ul></> : null}
        {picks.length ? <><h3 className="h3">Popular for code</h3><ul className="models">{picks.map(row)}</ul></> : null}
        {all && (suggested.length || picks.length) ? <h3 className="h3">All models</h3> : null}
        <ul className="models">{list.filter((x) => filtered || !shown.has(x.m.id)).slice(0, 400).map(row)}</ul>
        {all && !list.length ? <p className="muted">No models match.</p> : null}
        <form className="row" onSubmit={(e) => { e.preventDefault(); const v = (new FormData(e.currentTarget).get('custom') as string || '').trim(); if (MODEL_RE.test(v)) choose(v); else toast('Model ids use letters, numbers and . _ : / - only.', 'bad'); }}>
          <input name="custom" className="grow" placeholder={'Or type a ' + (p?.name || '') + ' model id'} aria-label="Model id" autoCapitalize="off" />
          <button type="submit" className="btn">Use</button>
        </form>
      </div>
    </Sheet>
  );
}
