'use client';
/* The parts of the first screen: a project's card and its details, the tools, the templates and the welcome. */
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import { Cover, TemplateArt, ToolArt } from './HomeArt';
import { Menu, Sheet, ago } from './ui';
import { set, useS, type Meta } from '@/lib/studio/state';
import { createFromTemplate, deleteProject, duplicateProject, exportZip, openProject, renameProject } from '@/lib/studio/actions';
import { TEMPLATE_LIST } from '@/lib/templates/list.generated';
import { TPL_GROUPS, backupLine, groupOf, kindName, type TplGroup } from '@/lib/core/home';
import { READY } from '@/lib/core/ideas';
import { fmtBytes } from '@/lib/core/paths';

/* ----- projects ----- */
export interface CardActs { pin(id: string): void; details(id: string): void }

function Rename({ p, done }: { p: Meta; done(): void }) {
  const [name, setName] = useState(p.name), over = useRef(false), box = useRef<HTMLInputElement>(null);
  useEffect(() => { box.current?.focus(); box.current?.select(); }, []);
  const finish = (save: boolean) => { if (over.current) return; over.current = true; if (save) void renameProject(p.id, name); done(); };
  return (
    <form className="prename" onSubmit={(e) => { e.preventDefault(); finish(true); }}>
      <input ref={box} value={name} maxLength={60} aria-label={'New name for ' + p.name} autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} onBlur={() => finish(true)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); finish(false); } }} />
    </form>
  );
}

/** One project: a picture that opens it, its name and a menu. `last` is the larger "Carry on" card with buttons. */
export const ProjectCard = memo(function ProjectCard({ p, last = false, current, pinned, acts }: { p: Meta; last?: boolean; current: boolean; pinned: boolean; acts: CardActs }) {
  const [renaming, setRenaming] = useState(false), box = useRef<HTMLDivElement>(null);
  const kind = p.kind === 'console' && p.system ? p.system + ' game' : kindName(p.kind), when = ago(p.updatedAt);
  const art = <Cover id={p.id} name={p.name} kind={p.kind} system={p.system} />;
  // After renaming, the keyboard goes back to the menu it came from (unless the person clicked somewhere else).
  const renamed = () => { setRenaming(false); setTimeout(() => { if (document.activeElement === document.body) box.current?.querySelector<HTMLElement>('.menu-wrap .ibtn')?.focus(); }, 30); };
  return (
    <div className={'pcard' + (last ? ' last' : '') + (current ? ' on' : '')} ref={box}>
      {renaming ? <div className="prow-edit">{art}<Rename p={p} done={renamed} /></div> : (
        <button type="button" className="prow" onClick={() => { void openProject(p.id, 'code'); }}>
          {art}
          <span className="ptext">
            {last ? <span className="pover">Carry on</span> : null}
            <span className="pname">{p.name}</span>
            <span className="pmeta">{pinned ? <><Icon name="pin" size={13} /><span className="sr-only">Pinned. </span></> : null}<span>{kind}, {when}</span></span>
          </span>
        </button>
      )}
      <div className="pacts">
        {last ? <>
          <button type="button" className="btn primary" aria-label={'Run ' + p.name} onClick={() => { void openProject(p.id, 'preview'); }}><Icon name="play" size={16} />Run</button>
          <button type="button" className="btn" aria-label={'Open ' + p.name} onClick={() => { void openProject(p.id, 'code'); }}>Open</button>
        </> : null}
        <Menu label={'Actions for ' + p.name} items={[
          { label: 'Open preview', icon: 'play', run: () => { void openProject(p.id, 'preview'); } },
          { label: pinned ? 'Unpin' : 'Pin to top', icon: 'pin', run: () => acts.pin(p.id) },
          { label: 'Rename', icon: 'pencil', run: () => setRenaming(true) },
          { label: 'Duplicate', icon: 'copy', run: () => { void duplicateProject(p.id); } },
          { label: 'Share', icon: 'share', run: async () => { if (await openProject(p.id, 'projects')) set({ sheet: 'share' }); } },
          { label: 'Download ZIP', icon: 'download', run: async () => { if (await openProject(p.id, 'projects')) void exportZip(); } },
          { label: 'Details', icon: 'files', run: () => acts.details(p.id) },
          { label: 'Delete', icon: 'trash', danger: true, run: () => { void deleteProject(p.id); } }
        ]} />
      </div>
    </div>
  );
});

const day = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export function DetailsSheet({ id }: { id: string }) {
  const p = useS((s) => s.projects.find((x) => x.id === id)), last = useS((s) => s.backupAt);
  if (!p) return null;
  const line = backupLine(p, last);
  const rows: [string, string][] = [
    ['Kind', p.kind === 'console' && p.system ? p.system + ' game' : kindName(p.kind)], ['Starts with', p.entry], ['Files', String(p.files)], ['Size', fmtBytes(p.bytes)],
    ...(p.template ? [['Made from', p.template] as [string, string]] : []), ...(p.createdAt ? [['Created', day(p.createdAt)] as [string, string]] : []), ['Last saved', day(p.updatedAt)],
    ['Last backup', line === 'never' ? 'Not in a backup yet' : day(last) + (line === 'before' ? ', before the latest changes' : '')]
  ];
  return (
    <Sheet id="project-details" title={p.name}>
      <dl className="pdetails">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {line !== 'current' ? <div className="row end"><button type="button" className="btn" onClick={() => set({ sheet: null, view: 'settings' })}>Go to backups</button></div> : null}
    </Sheet>
  );
}

/* ----- tools ----- */
/** Picture, name, blurb, what it opens, class. The picture's name is also the part to fetch (components/parts.tsx). */
const TOOLS: [string, string, string, () => void, string?][] = [
  ['discover', 'Free games', 'Find one, play it, change it', () => set({ sheet: 'discover', discover: 'games' })],
  ['scout', 'Ask and find', 'Mods, guides, tutorials, games', () => set({ sheet: 'discover', discover: 'ask' })],
  ['console', 'New console game', '60 complete games to start from', () => set({ sheet: 'starters' }), 'st-open'],
  ['level', 'Level Studio', 'Paint a level and play it', () => set({ sheet: 'level', level: '' })],
  ['pixel', 'Pixel Studio', 'Draw and animate sprites', () => set({ sheet: 'pixel' })],
  ['tune', 'Tune Lab', 'Write chiptune music', () => set({ sheet: 'tune' })],
  ['sound', 'Sound Lab', 'Make coins, lasers and jumps', () => set({ sheet: 'soundlab' })],
  ['port', 'Game to HTML file', 'Turn a ROM into one web page', () => set({ sheet: 'port' }), 'port-open'],
  ['engine', 'Game engines', 'Play Unity and Godot builds', () => set({ sheet: 'engine' })]
];
export const MakeSection = memo(function MakeSection() {
  return (
    <section aria-labelledby="home-make">
      <h2 className="h2" id="home-make">Make something</h2>
      <div className="make-row">
        {TOOLS.map(([art, name, blurb, open, cls]) => (
          <button key={art} type="button" className={'make-card ' + (cls || '')} data-later={art === 'scout' ? 'discover' : art} onClick={open}>
            <ToolArt name={art} />
            <span className="make-text"><span className="make-name">{name}</span><span className="make-blurb">{blurb}</span></span>
          </button>
        ))}
      </div>
    </section>
  );
});

/* ----- templates ----- */
export const TemplateSection = memo(function TemplateSection() {
  const [only, setOnly] = useState<TplGroup | 'all'>('all'), box = useRef<HTMLDivElement>(null);
  // Scenes move only while their group is on the screen.
  useEffect(() => {
    const io = new IntersectionObserver((list) => { for (const e of list) e.target.classList.toggle('live', e.isIntersecting); });
    box.current?.querySelectorAll('.tpl-group').forEach((g) => io.observe(g));
    return () => io.disconnect();
  }, [only]);
  const chip = (id: TplGroup | 'all', name: string) => <button key={id} type="button" className={'chip' + (only === id ? ' on' : '')} aria-pressed={only === id} onClick={() => setOnly(id)}>{name}</button>;
  return (
    <section aria-labelledby="home-tpl" ref={box}>
      <div className="list-head">
        <h2 className="h2" id="home-tpl">Start from a template</h2>
        <div className="home-chips" role="group" aria-label="Kind of template">{chip('all', 'All')}{TPL_GROUPS.map(([id, name]) => chip(id, name))}</div>
      </div>
      {TPL_GROUPS.filter(([id]) => only === 'all' || only === id).map(([id, name]) => (
        <div className="tpl-group" key={id}>
          <h3 className="h3">{name}</h3>
          <ul className="tpl-strip" aria-label={name + ' templates'}>
            {TEMPLATE_LIST.filter((t) => groupOf(t.tags) === id).map((t) => (
              <li key={t.id}><button type="button" className="tpl" data-later="templates" onClick={() => { void createFromTemplate(t.id); }}>
                <TemplateArt id={t.id} name={t.name} art={t.art} />
                <span className="tpl-name">{t.name}</span>
                <span className="tpl-blurb">{t.blurb}</span>
              </button></li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
});

/* ----- first visit ----- */
/** Three ways in that work without an account or a key. */
export function Welcome({ openFiles, close }: { openFiles(): void; close(): void }) {
  const [ideas, setIdeas] = useState(false);
  const way = (icon: 'play' | 'spark' | 'folderOpen', name: string, hint: string, go: () => void, more?: { 'aria-expanded': boolean }): ReactNode => (
    <button type="button" className="way" onClick={go} {...more}><Icon name={icon} size={20} /><span><strong>{name}</strong><span>{hint}</span></span></button>
  );
  return (
    <section className="welcome" aria-labelledby="home-hi">
      <div className="welcome-head"><h2 className="h2" id="home-hi">New here? Pick a way in</h2><button type="button" className="ibtn" aria-label="Close the welcome" onClick={close}><Icon name="x" size={18} /></button></div>
      {way('play', 'Play a game and change it', 'A brick breaker opens and runs. Its settings are at the top of game.js.', () => { void createFromTemplate('breakout'); })}
      {way('spark', 'Start from an idea', 'Five ideas that are ready to run. No account needed.', () => setIdeas(!ideas), { 'aria-expanded': ideas })}
      {ideas ? <ul className="ready" aria-label="Ideas that are ready to run">{READY.map(([idea, id]) => <li key={id}><button type="button" className="chip" onClick={() => { void createFromTemplate(id); }}>{idea}</button></li>)}</ul> : null}
      {way('folderOpen', 'Open my files', 'Web pages, code, a ZIP or a game you own. They stay in this browser.', openFiles)}
    </section>
  );
}
