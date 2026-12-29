'use client';
import { InstallCard } from './InstallCard';
import { BackupCard } from './BackupCard';
import { TrashRow } from './Safekeeping';
import { useEffect, useState } from 'react';
import { engineName } from '@/lib/wasm/patch';
import { SettingsJump } from './SettingsJump';
import { Icon } from './icons';
import { Seg, Switch } from './ui';
import { set, useS } from '@/lib/studio/state';
import { deleteEverything, setPrefs, toast } from '@/lib/studio/actions';
import { THEMES, themeById } from '@/lib/core/themes';
import { Store } from '@/lib/core/store';
import { fmtBytes } from '@/lib/core/paths';
import { keyInfo } from '@/lib/ai/openrouter';
import { providerById } from '@/lib/ai/providers';
import { ARTIFACT, asset } from '@/lib/core/env';
import { selfCheck, type Check } from '@/lib/core/selfcheck';

const ACCENTS = ['', '#5eead4', '#7aa2f7', '#c084fc', '#f472b6', '#fb923c', '#facc15', '#4ade80', '#38bdf8'];

/** A licence text. Claude's viewer does not open an artifact's own files in a new tab, so every version shows the text right here. */
function Licence({ path, show, children }: { path: string; show(l: { name: string; text: string }): void; children: React.ReactNode }) {
  const name = path.split('/').pop()!;
  return <a href={asset(path)} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); fetch(asset(path)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); }).then((text) => show({ name, text }), () => toast('The licence text could not be loaded.', 'bad')); }}>{children}</a>;
}

export function SettingsPane() {
  const p = useS((s) => s.prefs);
  const engine = useS((s) => s.engine);
  const isolated = useS((s) => s.isolated);
  const connected = useS((s) => s.aiConnected);
  const ready = useS((s) => s.aiReady);
  const provider = useS((s) => s.prefs.aiProvider);
  const visible = useS((s) => s.view === 'settings');
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [key, setKeyInfo] = useState<Awaited<ReturnType<typeof keyInfo>>>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [licence, setLicence] = useState<{ name: string; text: string } | null>(null);
  useEffect(() => { if (visible && ARTIFACT && !checks) selfCheck().then(setChecks).catch(() => setChecks([])); }, [visible]);
  useEffect(() => {
    if (!visible) return;
    Store.usage().then(setUsage);
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
    if (ready.includes('openrouter')) keyInfo().then(setKeyInfo);
  }, [visible, ready.join()]);
  return (
    <section className="pane pane-settings" aria-label="Settings">
      <div className="scroll"><SettingsJump /><div className="settings">
        <h2 className="h2">Look</h2>
        <div className="themes" role="radiogroup" aria-label="Theme">
          {THEMES.map((raw) => themeById(raw.id)).map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={p.theme === t.id} className={'theme' + (p.theme === t.id ? ' on' : '')} onClick={() => setPrefs({ theme: t.id })}
              style={{ background: t.bg, color: t.text, borderColor: p.theme === t.id ? (p.accent || t.accent) : t.border }}>
              <span className="theme-code" style={{ background: t.panel }}>
                <span style={{ color: t.kw }}>const</span> <span style={{ color: t.fn }}>run</span> <span style={{ color: t.op }}>=</span> <span style={{ color: t.str }}>&apos;go&apos;</span>
              </span>
              <span className="theme-name"><span className="theme-dot" style={{ background: p.accent || t.accent }} />{t.name}</span>
            </button>
          ))}
        </div>
        <div className="field">
          <span>Accent</span>
          <div className="accents">
            {ACCENTS.map((a) => <button key={a || 'theme'} type="button" className={'accent' + (p.accent === a ? ' on' : '')} style={{ background: a || 'conic-gradient(#5eead4,#c084fc,#fb923c,#5eead4)' }} aria-label={a ? 'Accent ' + a : 'Theme accent'} aria-pressed={p.accent === a} onClick={() => setPrefs({ accent: a })} />)}
            <label className="accent custom" aria-label="Custom accent"><input type="color" value={p.accent || '#5eead4'} onChange={(e) => setPrefs({ accent: e.target.value })} /></label>
          </div>
        </div>
        <div className="field"><span>Text size</span><Seg label="Text size" value={p.uiSize} onChange={(v) => setPrefs({ uiSize: v })} options={[[14, 'Small'], [15, 'Default'], [17, 'Large']]} /></div>
        <div className="field"><span>Spacing</span><Seg label="Spacing" value={p.density} onChange={(v) => setPrefs({ density: v })} options={[['compact', 'Compact'], ['comfortable', 'Comfortable'], ['roomy', 'Roomy']]} /></div>

        <h2 className="h2">Editor</h2>
        <div className="field"><span>Engine</span><Seg label="Editor engine" value={p.editor} onChange={(v) => setPrefs({ editor: v })} options={[['auto', 'Automatic'], ['monaco', 'Monaco (desktop IDE)'], ['codemirror', 'CodeMirror (touch)']]} />
          <small className="muted">Automatic uses Monaco on computers and CodeMirror on phones and tablets.</small></div>
        <div className="field"><span>Code size</span><Seg label="Code size" value={p.edSize} onChange={(v) => setPrefs({ edSize: v })} options={[[12, '12'], [13, '13'], [14, '14'], [16, '16'], [18, '18']]} /></div>
        <div className="field"><span>Indent</span><Seg label="Indent" value={p.edTab} onChange={(v) => setPrefs({ edTab: v })} options={[[2, '2 spaces'], [4, '4 spaces']]} /></div>
        <Switch checked={p.edWrap} onChange={(v) => setPrefs({ edWrap: v })} label="Wrap long lines" />
        <Switch checked={p.edLines} onChange={(v) => setPrefs({ edLines: v })} label="Line numbers" />
        <Switch checked={p.edComplete} onChange={(v) => setPrefs({ edComplete: v })} label="Autocomplete" />
        <Switch checked={p.edBrackets} onChange={(v) => setPrefs({ edBrackets: v })} label="Close brackets and quotes" />
        <Switch checked={p.edLint} onChange={(v) => setPrefs({ edLint: v })} label="Show problems while typing" />
        <Switch checked={p.edMinimap} onChange={(v) => setPrefs({ edMinimap: v })} label="Minimap (Monaco)" />

        <button type="button" className="btn small keys-link" onClick={() => set({ sheet: 'shortcuts' })}>Keyboard shortcuts</button>

        <h2 className="h2">Preview and AI</h2>
        <Switch checked={p.autoRun} onChange={(v) => setPrefs({ autoRun: v })} label="Run on every edit" />
        <Switch checked={p.loopGuard} onChange={(v) => setPrefs({ loopGuard: v })} label="Stop endless loops" hint="A loop that keeps the preview busy for 4 seconds is ended with an error that names its line" />
        <Switch checked={p.aiAgent} onChange={(v) => setPrefs({ aiAgent: v })} label="AI agent" hint="Works in steps: builds, plays and looks at the result before it says it is done" />
        <Switch checked={p.aiAutoApply} onChange={(v) => setPrefs({ aiAutoApply: v })} label="Apply AI changes without review" hint="A checkpoint is still saved first" />
        <Switch checked={p.aiAutoSwitch} onChange={(v) => setPrefs({ aiAutoSwitch: v })} label="Change AI provider when one runs out" hint="Goes on by itself with another connected provider that has a free tier, never with a paid one" />
        <Switch checked={p.aiAutoRun} onChange={(v) => setPrefs({ aiAutoRun: v })} label="Run the preview after AI changes" />
        <Switch checked={p.warnLeave} onChange={(v) => setPrefs({ warnLeave: v })} label="Warn before leaving with unsaved work" />
        <div className="field">
          <span>AI providers</span>
          <div className="row wrap">
            <span className="muted small grow">{ready.length ? ready.map((id) => (id === 'house' ? 'Built-in AI' : providerById(id)?.name) + (id === provider && connected ? ' (in use)' : '')).join(', ') : 'None connected yet.'}{key ? ' — OpenRouter: ' + (key.label || 'key') + (typeof key.usage === 'number' ? ', $' + key.usage.toFixed(2) + ' used' : '') + (key.limit ? ' of $' + key.limit : '') : ''}</span>
            <button type="button" className="btn small" onClick={() => set({ view: 'ai', sheet: 'providers' })}>Manage</button>
          </div>
        </div>

        <InstallCard />

        <h2 className="h2">Storage</h2>
        <p className="muted small">Projects live in this browser (IndexedDB). {usage ? 'Using ' + fmtBytes(usage.usage) + (usage.quota ? ' of about ' + fmtBytes(usage.quota) : '') + '.' : ''} {persisted ? 'Protected from automatic clean-up.' : ''}</p>
        <div className="row wrap">
          {!persisted ? <button type="button" className="btn small" onClick={async () => { const ok = await Store.persist(); setPersisted(ok); toast(ok ? 'Storage protected.' : 'The browser declined. Installing the app usually allows it.', ok ? 'ok' : ''); }}>Protect my projects</button> : null}
          <button type="button" className="btn small" onClick={async () => { const n = await Store.gcBlobs(); toast(n < 0 ? 'Nothing was removed: PocketStudio may be open in another tab. Close it and try again.' : n ? 'Freed ' + n + ' unused file' + (n > 1 ? 's' : '') + '.' : 'Nothing to clean up.'); Store.usage().then(setUsage); }}>Clean up unused files</button>
          <button type="button" className="btn small danger" onClick={async () => { await deleteEverything(); Store.usage().then(setUsage); }}>Delete all data</button>
        </div>
        <TrashRow />
        <h3 className="h3">Backup</h3>
        <BackupCard />

        {ARTIFACT ? (
          <>
            <h2 className="h2">This copy (Claude artifact)</h2>
            <p className="muted small">The Claude version runs in your browser without the site&apos;s server: no cloud terminal or GitHub import, AI through Claude, and these features checked live:</p>
            {!checks ? <p className="muted small">Checking…</p> : <ul className="about">{checks.map((c) => <li key={c.label}><Icon name={c.ok ? 'check' : 'x'} size={16} /><span><strong>{c.label}</strong>: {c.note}</span></li>)}</ul>}
          </>
        ) : null}

        <h2 className="h2">About</h2>
        <ul className="about">
          <li><Icon name="check" size={16} />Patching, diffs and ROM analysis: {engine === 'typescript' ? 'TypeScript fallback (no WebAssembly core loaded)' : engineName(engine) + ' core'}</li>
          <li><Icon name={isolated ? 'check' : 'x'} size={16} />Threads, for PSP and MS-DOS games: {isolated ? 'on' : 'off here. They need the PocketStudio site in Chrome, Edge or Firefox on a computer.'}</li>
          <li><Icon name="check" size={16} />Open source inside: Monaco, CodeMirror, xterm.js, esbuild-wasm, Pyodide, fflate, marked, acorn, js-beautify (MIT/Apache/MPL), EmulatorJS (GPL-3.0, loaded at run time).</li>
          <li><Icon name="check" size={16} /><span>Emulators: mGBA (MPL-2.0), FCEUmm, Stella, Beetle PCE, PCSX ReARMed and ProSystem (GPL-2.0), Handy (zlib), Snes9x and Genesis Plus GX (non-commercial use only). Full texts: {['mgba', 'fceumm', 'snes9x', 'genesis', 'stella', 'pce', 'pcsx', 'prosystem', 'handy'].map((c, i) => <span key={c}>{i ? ', ' : ''}<Licence path={'vendor/cores/' + c + '.license.txt'} show={setLicence}>{c}</Licence></span>)}.</span></li>
          <li><Icon name="check" size={16} /><span>Console compilers, example games and hardware notes: <a href="https://github.com/monteslu/romdev" target="_blank" rel="noreferrer">romdev</a> by Luis Montes (MIT), with cc65, SDCC, GCC, tcc816, WLA-DX, SGDK and PVSnesLib. <Licence path="vendor/kits/licenses.txt" show={setLicence}>Their licences</Licence>.</span></li>
        </ul>
        {licence ? <div className="licence" role="region" aria-label={licence.name} ref={(e) => e?.scrollIntoView({ block: 'nearest' })}>
          <div className="licence-head"><strong>{licence.name}</strong><button type="button" className="btn small" onClick={() => setLicence(null)}>Close</button></div>
          <pre tabIndex={0}>{licence.text}</pre>
        </div> : null}
      </div></div>
    </section>
  );
}
