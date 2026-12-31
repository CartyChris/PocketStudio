'use client';
/* Command palette (Ctrl/⌘+K, or the search button): one place to run any action, jump to a view, open a file,
   start from a template, switch theme, or ask the AI. Keyboard: arrows move, Enter runs, Esc closes. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { rollIdea } from '@/lib/core/ideas';
import { Icon, type IconName } from './icons';
import { bus, get, set, useS, type View } from '@/lib/studio/state';
import { checkpoint, createFromTemplate, exportZip, flushSave, newFile, openFile, openProject, run, setPrefs, setView } from '@/lib/studio/actions';
import { rank } from '@/lib/core/fuzzy';
import { keysOf } from '@/lib/core/shortcuts';
import { THEMES } from '@/lib/core/themes';
import { TEMPLATE_LIST } from '@/lib/templates/list.generated';
import { isBin } from '@/lib/core/paths';
import { systemForPath } from '@/lib/emu/systems';
import { isTune, openTune } from '@/lib/tune/studio';
import { AIPane, once } from './parts';

interface Cmd { id: string; group: string; label: string; keywords?: string; hint?: string; icon: string; run(): void }
const RECENT = 'pf.palette.recent';
const recent = (): string[] => { try { const v = JSON.parse(localStorage.getItem(RECENT) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 6) : []; } catch { return []; } };
const remember = (id: string) => { try { localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 6))); } catch { /* storage off */ } };
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = mac ? '⌘' : 'Ctrl+';

/** Opens (or closes) the palette, remembering what had focus so Escape can hand it back. */
let opener: HTMLElement | null = null;
export function togglePalette(): void {
  if (get().sheet === 'palette') { set({ sheet: null }); return; }
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  set({ sheet: 'palette' });
}

function commands(query: string): Cmd[] {
  const s = get(), p = s.project, out: Cmd[] = [];
  const go = (v: View) => () => setView(v);
  if (p) {
    out.push({ id: 'run', group: 'Actions', label: 'Run', keywords: 'play start preview refresh', hint: MOD + 'Enter', icon: 'play', run: () => { run(); if (innerWidth < 1000) setView('preview'); } });
    out.push({ id: 'save', group: 'Actions', label: 'Save now', keywords: 'store write', hint: MOD + 'S', icon: 'check', run: () => { flushSave(); } });
    out.push({ id: 'new-file', group: 'Actions', label: 'New file', keywords: 'create add', icon: 'plus', run: () => { setView('code'); newFile(); } });
    out.push({ id: 'format', group: 'Actions', label: 'Format document', keywords: 'prettier beautify indent tidy', icon: 'wand', run: () => { setView('code'); setTimeout(() => bus.emit('editorCmd', { cmd: 'format' }), 60); } });
    out.push({ id: 'find', group: 'Actions', label: 'Find in file', keywords: 'search replace', icon: 'search', run: () => { setView('code'); setTimeout(() => bus.emit('editorCmd', { cmd: 'find' }), 60); } });
    out.push({ id: 'search-all', group: 'Actions', label: 'Search in all files', keywords: 'find replace project everywhere grep', hint: keysOf('Mod+Shift+F', mac).join(mac ? '' : '+'), icon: 'search', run: () => set({ sheet: 'search' }) });
    if (s.file && typeof p.files[s.file] === 'string') {
      out.push({ id: 'goto-line', group: 'Actions', label: 'Go to line', keywords: 'number jump', hint: keysOf('Ctrl+G', mac).join(mac ? '' : '+'), icon: 'code', run: () => { setView('code'); set({ sheet: 'goto' }); } });
      out.push({ id: 'goto-symbol', group: 'Actions', label: 'Go to symbol', keywords: 'function class label outline jump', hint: keysOf('Mod+Shift+O', mac).join(mac ? '' : '+'), icon: 'code', run: () => { setView('code'); set({ sheet: 'symbols' }); } });
    }
    out.push({ id: 'checkpoint', group: 'Actions', label: 'Save a checkpoint', keywords: 'snapshot history version backup', icon: 'history', run: () => { checkpoint('Checkpoint'); } });
    out.push({ id: 'share', group: 'Actions', label: 'Share project', keywords: 'link qr code phone send github save html zip', icon: 'share', run: () => set({ sheet: 'share' }) });
    out.push({ id: 'export-zip', group: 'Actions', label: 'Download project as ZIP', keywords: 'export archive backup', icon: 'download', run: () => { exportZip(); } });
    out.push({ id: 'console', group: 'Actions', label: s.consoleOpen ? 'Hide console' : 'Show console', keywords: 'logs errors output', icon: 'console', run: () => { setView('preview'); set({ consoleOpen: !get().consoleOpen }); } });
    const rom = Object.keys(p.files).find((f) => isBin(p.files[f]) && !!systemForPath(f) && !/(^|\/)(saves|bios|pf-emu)\//.test(f));
    if (rom) out.push({ id: 'romlab', group: 'Actions', label: 'Open ROM Lab', keywords: 'mod rom hex palette text cheats', hint: rom, icon: 'rom', run: () => set({ view: 'preview', sheet: 'romlab', romlab: rom }) });
  }
  out.push({ id: 'shortcuts', group: 'Actions', label: 'Keyboard shortcuts', keywords: 'keys hotkeys help', hint: '?', icon: 'key', run: () => set({ sheet: 'shortcuts' }) });
  out.push({ id: 'ask-ai', group: 'AI', label: query.trim() ? 'Ask the AI: “' + query.trim().slice(0, 60) + '”' : 'Ask the AI…', keywords: 'ai chat prompt build change mod', hint: MOD + 'I', icon: 'spark', run: () => { setView('ai'); once(AIPane, () => window.dispatchEvent(new CustomEvent('pf-ai-draft', { detail: query.trim() }))); } });
  out.push({ id: 'surprise', group: 'Create', label: 'Surprise me with an idea', keywords: 'random idea inspiration dice roll prompt', icon: 'dice', run: () => { setView('projects'); setTimeout(() => window.dispatchEvent(new CustomEvent('pf-idea', { detail: rollIdea() })), 40); } });
  out.push({ id: 'discover', group: 'Create', label: 'Discover free games', keywords: 'homebrew rom roms download play library browse find gba nes snes genesis game boy', icon: 'rom', run: () => set({ sheet: 'discover', discover: 'games' }) });
  out.push({ id: 'scout', group: 'AI', label: 'Ask: look something up', keywords: 'research web search internet tutorial guide walkthrough mods find help chat', icon: 'search', run: () => set({ sheet: 'discover', discover: 'ask' }) });
  out.push({ id: 'sites', group: 'Create', label: 'Websites for games, mods and lessons', keywords: 'links itch romhacking download sites art sound learn', icon: 'link', run: () => set({ sheet: 'discover', discover: 'sites' }) });
  out.push({ id: 'console-game', group: 'Create', label: 'New console game', keywords: 'snes genesis nes gba playstation n64 game boy rom homebrew example starter', icon: 'rom', run: () => set({ sheet: 'starters' }) });
  out.push({ id: 'port-html', group: 'Create', label: 'Game to HTML file', keywords: 'port rom export single file emulator offline convert', icon: 'download', run: () => set({ sheet: 'port' }) });
  out.push({ id: 'soundlab', group: 'Create', label: 'Sound Lab', keywords: 'sound effects sfx audio wav retro chiptune coin laser jump', icon: 'music', run: () => set({ sheet: 'soundlab' }) });
  out.push({ id: 'tune', group: 'Create', label: 'Tune Lab', keywords: 'music song chiptune tracker piano roll melody midi compose', icon: 'music', run: () => set({ sheet: 'tune' }) });
  out.push({ id: 'pixel', group: 'Create', label: 'Pixel Studio', keywords: 'sprite pixel art draw paint animation png image', icon: 'grid', run: () => set({ sheet: 'pixel' }) });
  out.push({ id: 'level', group: 'Create', label: 'Level Studio', keywords: 'level map tile tilemap editor platformer world design', icon: 'image', run: () => set({ sheet: 'level', level: '' }) });
  out.push({ id: 'engines', group: 'Create', label: 'Game engines: Unity, Godot, WebAssembly', keywords: 'unity godot bevy macroquad wasm wasi pck data pack game build web export swift react native', icon: 'rom', run: () => set({ sheet: 'engine' }) });
  out.push({ id: 'ai-model', group: 'AI', label: 'Choose AI model', keywords: 'llm provider switch', icon: 'spark', run: () => { setView('ai'); set({ sheet: 'models' }); } });
  out.push({ id: 'ai-providers', group: 'AI', label: 'AI providers and keys', keywords: 'openrouter gemini groq key connect free', icon: 'key', run: () => { setView('ai'); set({ sheet: 'providers' }); } });
  for (const [v, label, icon] of [['projects', 'Projects', 'projects'], ['code', 'Code', 'code'], ['preview', 'Preview', 'play'], ['ai', 'AI', 'spark'], ['terminal', 'Terminal', 'terminal'], ['settings', 'Settings', 'settings']] as [View, string, string][]) {
    if (!p && (v === 'code' || v === 'preview')) continue;
    out.push({ id: 'view-' + v, group: 'Go to', label: label, keywords: 'view tab open switch', icon, run: go(v) });
  }
  if (p) for (const f of Object.keys(p.files).sort()) {
    if (/(^|\/)pf-emu\//.test(f)) continue;
    out.push({ id: 'file:' + f, group: 'Files', label: f, keywords: '', hint: f === s.file ? 'open' : isBin(p.files[f]) ? 'binary' : '', icon: isBin(p.files[f]) ? (systemForPath(f) ? 'rom' : 'image') : 'code', run: () => (isTune(f) ? openTune(f) : openFile(f, 'code')) });
  }
  for (const m of s.projects.slice(0, 30)) if (m.id !== p?.id) out.push({ id: 'project:' + m.id, group: 'Projects', label: m.name, keywords: 'open switch project', icon: 'projects', run: () => { openProject(m.id, 'code'); } });
  for (const t of TEMPLATE_LIST) out.push({ id: 'tpl:' + t.id, group: 'New from template', label: t.name, keywords: (t.tags || []).join(' ') + ' new create template', icon: 'plus', run: () => { createFromTemplate(t.id); } });
  for (const t of THEMES) out.push({ id: 'theme:' + t.id, group: 'Theme', label: 'Theme: ' + t.name, keywords: t.scheme + ' colour color look', hint: s.prefs.theme === t.id ? 'current' : '', icon: 'sun', run: () => setPrefs({ theme: t.id }) });
  return out;
}

export function Palette() {
  const open = useS((s) => s.sheet === 'palette');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const project = useS((s) => s.project?.id || '');
  const rev = useS((s) => s.rev);
  const all = useMemo(() => (open ? commands(q) : []), [open, q, project, rev]);
  const shown = useMemo(() => {
    if (!q.trim()) {
      const ids = recent(), byId = new Map(all.map((c) => [c.id, c]));
      const rec = ids.map((id) => byId.get(id)).filter(Boolean).map((c) => ({ ...c!, group: 'Recent' }));
      const seen = new Set(rec.map((c) => c.id));
      return [...rec, ...all.filter((c) => !seen.has(c.id) && c.group !== 'Theme' && c.group !== 'New from template' && c.group !== 'Projects').slice(0, 40)].map((c) => ({ c, at: [] as number[] }));
    }
    // The "Ask the AI" entry quotes the query, so it would always match best; it is offered last instead.
    const r = rank(q, all.filter((c) => c.id !== 'ask-ai'), (c) => [c.label, c.group + ' ' + (c.keywords || '')]).slice(0, 50);
    // "Ask the AI" stays available as the last resort for any typed text.
    const ask = all.find((c) => c.id === 'ask-ai');
    const items = r.map((x) => ({ c: x.item, at: x.field === 0 ? x.match.at : [] }));
    if (ask && !items.some((x) => x.c.id === 'ask-ai')) items.push({ c: ask, at: [] });
    return items;
  }, [all, q]);
  useEffect(() => {
    if (!open) return;
    const prev = opener;
    setQ(''); setSel(0);
    input.current?.focus();
    // Escape closes the palette wherever focus is (it can still be in the editor for a moment after opening).
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); set({ sheet: null }); } };
    addEventListener('keydown', esc, true);
    // Focus returns where it was, unless the command moved it somewhere on purpose.
    return () => { removeEventListener('keydown', esc, true); opener = null; setTimeout(() => { if ((document.activeElement === document.body || document.activeElement === null) && prev?.isConnected) prev.focus(); }, 60); };
  }, [open]);
  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  if (!open) return null;
  const close = () => set({ sheet: null });
  const exec = (c: Cmd) => { remember(c.id); close(); setTimeout(() => c.run(), 0); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((n) => Math.min(shown.length - 1, n + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((n) => Math.max(0, n - 1)); }
    else if (e.key === 'PageDown') { e.preventDefault(); setSel((n) => Math.min(shown.length - 1, n + 8)); }
    else if (e.key === 'PageUp') { e.preventDefault(); setSel((n) => Math.max(0, n - 8)); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = shown[sel]; if (it) exec(it.c); }
  };
  const mark = (label: string, at: number[]) => {
    if (!at.length) return label;
    const set_ = new Set(at), parts: React.ReactNode[] = [];
    for (let i = 0; i < label.length; i++) parts.push(set_.has(i) ? <mark key={i}>{label[i]}</mark> : label[i]);
    return parts;
  };
  let lastGroup = '';
  return (
    <div className="palette-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input ref={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Search actions, files, templates… or ask the AI" aria-label="Search commands"
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" aria-activedescendant={shown[sel] ? 'pal-' + sel : undefined} autoComplete="off" autoCapitalize="off" spellCheck={false} />
          <kbd className="palette-esc">Esc</kbd>
        </div>
        <ul id="palette-list" ref={list} className="palette-list" role="listbox" aria-label="Commands">
          {shown.map(({ c, at }, i) => {
            const head = c.group !== lastGroup ? c.group : '';
            lastGroup = c.group;
            return (
              <li key={c.id + i} id={'pal-' + i} role="option" aria-selected={i === sel} className={'pal-item' + (i === sel ? ' on' : '')} data-group={head || undefined}
                onPointerMove={() => setSel(i)} onClick={() => exec(c)}>
                {head ? <span className="pal-group" aria-hidden="true">{head}</span> : null}
                <span className="pal-row"><Icon name={c.icon as IconName} size={16} /><span className="pal-label">{mark(c.label, at)}</span>{c.hint ? <span className="pal-hint">{c.hint}</span> : null}</span>
              </li>
            );
          })}
          {!shown.length ? <li className="pal-empty" role="option" aria-selected="false">Nothing matches.</li> : null}
        </ul>
        <div className="palette-foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> run</span><span><kbd>{MOD}K</kbd> open anywhere</span></div>
      </div>
    </div>
  );
}
