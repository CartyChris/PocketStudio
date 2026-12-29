'use client';
/* ROM Lab: look inside a game file and build a mod without touching the original.
   Every edit made here is written to mods/<game>.mod.json (the same file the AI edits),
   with the original bytes quoted, and applied each time the game runs. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import { Seg, Sheet } from './ui';
import { bus, get, set, useS } from '@/lib/studio/state';
import { secure, openFile, replaceFiles, toast } from '@/lib/studio/actions';
import { Store, uid } from '@/lib/core/store';
import { baseName, fmtBytes, isBin } from '@/lib/core/paths';
import { romFacts, type RomFacts } from '@/lib/emu/analyze';
import { applyMod, findMod, modPathFor, parseMod, withAdditions, withChanges, type Cheat, type ModOp } from '@/lib/emu/mods';
import { byId } from '@/lib/emu/systems';
import { bgr555, n64ToZ64, n64Order, type SysId } from '@/lib/wasm/romlab';
import { createPatch } from '@/lib/wasm/patch';
import { download } from '@/lib/import/archive';

type Tab = 'info' | 'text' | 'colors' | 'tiles' | 'hex' | 'cheats';
const hex6 = (n: number) => '0x' + n.toString(16).padStart(6, '0');

export function RomLab() {
  const open = useS((s) => s.sheet === 'romlab');
  const path = useS((s) => s.romlab);
  const project = useS((s) => s.project);
  useS((s) => s.rev);
  const [tab, setTab] = useState<Tab>('info');
  const [facts, setFacts] = useState<RomFacts | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [err, setErr] = useState('');
  const entry = project && path ? project.files[path] : undefined;
  useEffect(() => {
    if (!open || !project || !path || !isBin(entry)) return;
    let dead = false;
    setFacts(null); setErr('');
    (async () => {
      const blob = await Store.getBlob(entry.id);
      if (!blob) { setErr('This file has no stored data.'); return; }
      const b = new Uint8Array(await blob.arrayBuffer());
      const f = await romFacts(project.files, path, async () => blob);
      if (!dead) { setBytes(b); setFacts(f); }
    })().catch((e) => setErr(String(e.message || e)));
    return () => { dead = true; };
  }, [open, path, isBin(entry) ? entry.id : '']);
  if (!project || !path) return null;
  const modPath = findMod(project.files, path) || modPathFor(path);
  const modText = typeof project.files[modPath] === 'string' ? (project.files[modPath] as string) : null;
  const mod = modText ? parseMod(modText).mod : null;

  /** Adds edits to the mod file (with a checkpoint), then re-runs the game. */
  async function addToMod(ops: ModOp[], cheats: Cheat[] = [], label = 'ROM Lab edit') {
    const p = get().project!;
    const next = withAdditions(typeof p.files[modPath] === 'string' ? (p.files[modPath] as string) : null, path, ops, cheats, bytes || undefined);
    const { mod: m } = parseMod(next);
    if (bytes && m && ops.length) {
      const r = applyMod(bytes, { ...m, ops }, (facts?.system || 'unknown') as SysId);
      if (r.errors.length) { toast(r.errors[0], 'bad'); return; }
    }
    if (!(await secure(label))) return;
    if (get().project?.id !== p.id) return;
    replaceFiles({ ...get().project!.files, [modPath]: next });
    toast('Added to ' + modPath + '. Running the modded game…', 'ok');
    set({ page: path });
    bus.emit('run', { reason: 'mod' });
  }

  return (
    <Sheet id="romlab" title={'ROM Lab: ' + baseName(path)} wide>
      {err ? <p className="note bad">{err}</p> : !facts || !bytes ? <p className="muted">Reading the ROM…</p> : (
        <div className="romlab">
          <div className="seg-scroll"><Seg<Tab> label="ROM Lab section" value={tab} onChange={setTab} options={[['info', 'Overview'], ['text', 'Text'], ['colors', 'Colours'], ['tiles', 'Tiles'], ['hex', 'Hex'], ['cheats', 'Cheats']]} /></div>
          {tab === 'info' ? <Info facts={facts} bytes={bytes} path={path} modPath={modPath} modText={modText} /> : null}
          {tab === 'text' ? <TextTab facts={facts} bytes={bytes} onAdd={addToMod} /> : null}
          {tab === 'colors' ? <ColorsTab facts={facts} onAdd={addToMod} /> : null}
          {tab === 'tiles' ? <TilesTab facts={facts} bytes={bytes} /> : null}
          {tab === 'hex' ? <HexTab bytes={bytes} onAdd={addToMod} /> : null}
          {tab === 'cheats' ? <CheatsTab system={facts.system} cheats={mod?.cheats || []} onAdd={(c) => addToMod([], [c], 'Cheat added')} modPath={modPath} hasMod={!!modText} /> : null}
        </div>
      )}
    </Sheet>
  );
}

function Info({ facts, bytes, path, modPath, modText }: { facts: RomFacts; bytes: Uint8Array; path: string; modPath: string; modText: string | null }) {
  const sys = byId(facts.system);
  const mod = modText ? parseMod(modText) : null;
  const dry = mod?.mod ? applyMod(bytes, mod.mod, facts.system as SysId) : null;
  async function exportPatch(fmt: 'bps' | 'ips') {
    if (!dry || !dry.applied) { toast('The mod has no edits that apply yet.'); return; }
    try {
      if (fmt === 'ips' && bytes.length > 16 * 1024 * 1024) throw new Error('IPS cannot address ROMs over 16 MB; use BPS.');
      const patch = createPatch(fmt, bytes, dry.bytes);
      const name = 'mods/' + baseName(path).replace(/\.[^.]+$/, '') + '.' + fmt, id = uid();
      await Store.putBlob(id, new Blob([patch as BlobPart]));
      const p = get().project!;
      replaceFiles({ ...p.files, [name]: { bin: true, id, size: patch.length, mime: 'application/octet-stream' } });
      download(new Blob([patch as BlobPart]), baseName(name));
      toast('Saved ' + name + ' (' + fmtBytes(patch.length) + '). Share it: it contains only your changes.', 'ok');
    } catch (e) { toast((e as Error).message, 'bad'); }
  }
  async function toZ64() {
    const b = bytes.slice(); n64ToZ64(b);
    const name = path.replace(/\.[^.]+$/, '') + '.z64', id = uid();
    await Store.putBlob(id, new Blob([b as BlobPart]));
    replaceFiles({ ...get().project!.files, [name]: { bin: true, id, size: b.length, mime: 'application/octet-stream' } });
    toast('Saved ' + name + ' (big-endian). Mods and patches expect this order.', 'ok');
  }
  return (
    <div className="stack">
      <table className="kv"><tbody>
        <tr><th>System</th><td>{facts.name}{sys?.cores.length ? ' — ' + sys.cores[0] : ''}</td></tr>
        {facts.header.filter(([k]) => k !== 'size').map(([k, v]) => <tr key={k}><th>{k}</th><td className="mono">{v || '—'}</td></tr>)}
        <tr><th>Size</th><td>{fmtBytes(facts.size)}</td></tr>
        <tr><th>Header checksum</th><td className={facts.checksum === 'invalid' ? 'warn' : ''}>{facts.checksum === 'n/a' ? 'not used by this system' : facts.checksum + ' (repaired automatically when a mod applies)'}</td></tr>
        <tr><th>Text runs</th><td>{facts.strings.length}</td></tr>
        {facts.palettes.length ? <tr><th>Palettes found</th><td>{facts.palettes.length}</td></tr> : null}
      </tbody></table>
      {facts.system === 'n64' && n64Order(bytes) !== 'z64' ? <button type="button" className="btn small" onClick={toZ64}>Save a big-endian (.z64) copy</button> : null}
      <div className="modbox">
        <strong>Mod file</strong>
        {modText ? (
          <>
            <span className="muted small">{modPath} — {mod?.error ? mod.error : (mod?.mod?.ops?.length || 0) + ' edits, ' + (mod?.mod?.cheats?.length || 0) + ' cheats, ' + (mod?.mod?.enabled === false ? 'off' : 'on')}</span>
            {dry ? <span className={'small ' + (dry.errors.length ? 'warn' : 'ok')}>{dry.applied} edit{dry.applied === 1 ? '' : 's'} apply{dry.errors.length ? '; ' + dry.errors.length + ' refused: ' + dry.errors[0] : ''}</span> : null}
            <div className="row wrap">
              <button type="button" className="btn small" onClick={() => { set({ sheet: null }); openFile(modPath, 'code'); }}><Icon name="code" size={16} />Edit</button>
              <button type="button" className="btn small" onClick={() => { try { replaceFiles({ ...get().project!.files, [modPath]: withChanges(modText, (m) => { m.enabled = m.enabled === false; }) }); bus.emit('run', {}); } catch (e) { toast((e as Error).message, 'bad'); } }}>{mod?.mod?.enabled === false ? 'Turn on' : 'Turn off'}</button>
              <button type="button" className="btn small" onClick={() => exportPatch('bps')}><Icon name="download" size={16} />BPS patch</button>
              <button type="button" className="btn small" onClick={() => exportPatch('ips')}>IPS patch</button>
            </div>
          </>
        ) : <span className="muted small">No mod yet. Edit text, colours or bytes here, or ask the AI tab, and {modPath} is created.</span>}
        <button type="button" className="btn small accent" onClick={() => { set({ sheet: null, view: 'ai' }); setTimeout(() => { const t = document.querySelector<HTMLTextAreaElement>('.composer textarea'); if (t) { t.focus(); } }, 50); }}><Icon name="spark" size={16} />Mod with AI</button>
      </div>
    </div>
  );
}

function TextTab({ facts, bytes, onAdd }: { facts: RomFacts; bytes: Uint8Array; onAdd(ops: ModOp[]): void }) {
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<number | null>(null);
  const [val, setVal] = useState('');
  const list = useMemo(() => facts.strings.filter(([, s]) => !q || s.toLowerCase().includes(q.toLowerCase())).slice(0, 400), [facts, q]);
  const count = (s: string) => { let n = 0, i = -1; const hay = new TextDecoder('latin1').decode(bytes); while ((i = hay.indexOf(s, i + 1)) >= 0 && n < 2) n++; return n; };
  return (
    <div className="stack">
      <input className="search" type="search" placeholder={'Search ' + facts.strings.length + ' text runs'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search text in the ROM" />
      <p className="muted small">Text must stay the same length or shorter (it is padded with spaces). Games with custom text encodings may not show their dialogue here.</p>
      <ul className="strings">
        {list.map(([o, s]) => (
          <li key={o}>
            <span className="mono off">{hex6(o)}</span>
            {edit === o ? (
              <form className="row grow" onSubmit={(e) => { e.preventDefault(); onAdd([count(s) === 1 ? { type: 'text', find: s, to: val } : { type: 'text', at: hex6(o), from: s, to: val }]); setEdit(null); }}>
                <input className="grow mono" value={val} maxLength={s.length} onChange={(e) => setVal(e.target.value.replace(/[^\x20-\x7e]/g, ''))} aria-label={'New text for ' + s} autoFocus />
                <span className="muted small">{val.length}/{s.length}</span>
                <button type="submit" className="btn small primary">Add</button>
              </form>
            ) : <button type="button" className="str" onClick={() => { setEdit(o); setVal(s); }}>{s}</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ColorsTab({ facts, onAdd }: { facts: RomFacts; onAdd(ops: ModOp[]): void }) {
  const [pick, setPick] = useState<{ o: number; i: number; c: string } | null>(null);
  const [val, setVal] = useState('#ffffff');
  if (!facts.palettes.length) return <p className="muted">No 15-bit colour palettes were found. Palette scanning works for Game Boy Advance, DS and SNES ROMs; for others, find colour bytes with the Hex tab or ask the AI.</p>;
  return (
    <div className="stack">
      <p className="muted small">Likely palettes (16 colours each; colour 0 is usually transparent). Tap a colour to change it. The mod quotes the original colour, so the edit is checked.</p>
      {pick ? (
        <form className="row wrap pick-row" onSubmit={(e) => { e.preventDefault(); if (val !== pick.c) onAdd([{ type: 'color', at: hex6(pick.o), index: pick.i, from: pick.c, to: val }]); setPick(null); }}>
          <span className="swatch big" style={{ background: pick.c }} /><span className="mono small">{hex6(pick.o)} #{pick.i}</span><span aria-hidden="true">→</span>
          <input type="color" value={val} onChange={(e) => setVal(e.target.value)} aria-label="New colour" />
          <button type="submit" className="btn small primary">Add</button>
          <button type="button" className="btn small ghost" onClick={() => setPick(null)}>Cancel</button>
        </form>
      ) : null}
      {facts.palettes.slice(0, 60).map(([o, cols]) => (
        <div key={o} className="pal-row">
          <span className="mono off">{hex6(o)}</span>
          <div className="swatches">
            {cols.map((c, i) => <button key={i} type="button" className={'swatch' + (pick?.o === o && pick.i === i ? ' on' : '')} style={{ background: c }} title={'#' + i + ' ' + c} aria-label={'Colour ' + i + ' ' + c + ' at ' + hex6(o)} onClick={() => { setPick({ o, i, c }); setVal(c); }} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

type TileFmt = '4bpp' | 'nes' | 'gb' | 'snes';
function decodeTile(b: Uint8Array, at: number, fmt: TileFmt, x: number, y: number): number {
  if (fmt === '4bpp') { const v = b[at + y * 4 + (x >> 1)] ?? 0; return x & 1 ? v >> 4 : v & 15; }
  if (fmt === 'nes') return (((b[at + y] ?? 0) >> (7 - x)) & 1) | ((((b[at + 8 + y] ?? 0) >> (7 - x)) & 1) << 1);
  if (fmt === 'gb') return (((b[at + y * 2] ?? 0) >> (7 - x)) & 1) | ((((b[at + y * 2 + 1] ?? 0) >> (7 - x)) & 1) << 1);
  const p = (o: number) => ((b[at + o] ?? 0) >> (7 - x)) & 1;
  return p(y * 2) | (p(y * 2 + 1) << 1) | (p(16 + y * 2) << 2) | (p(16 + y * 2 + 1) << 3);
}
function TilesTab({ facts, bytes }: { facts: RomFacts; bytes: Uint8Array }) {
  const def: TileFmt = facts.system === 'nes' ? 'nes' : facts.system === 'gb' ? 'gb' : facts.system === 'snes' ? 'snes' : '4bpp';
  const [fmt, setFmt] = useState<TileFmt>(def);
  const size = fmt === '4bpp' || fmt === 'snes' ? 32 : 16;
  const nesChr = facts.system === 'nes' ? 16 + (bytes[4] || 0) * 16384 : 0;
  const [at, setAt] = useState(nesChr);
  const [pal, setPal] = useState(-1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const colors = useMemo(() => {
    if (pal >= 0 && facts.palettes[pal]) return facts.palettes[pal][1].map((c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]);
    const n = fmt === '4bpp' || fmt === 'snes' ? 16 : 4;
    return Array.from({ length: n }, (_, i) => { const v = Math.round((i / (n - 1)) * 255); return [v, v, v]; });
  }, [pal, fmt, facts]);
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const g = c.getContext('2d')!, img = g.createImageData(128, 128);
    for (let t = 0; t < 256; t++) {
      const base = at + t * size, tx = (t % 16) * 8, ty = Math.floor(t / 16) * 8;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const v = decodeTile(bytes, base, fmt, x, y), k = ((ty + y) * 128 + tx + x) * 4, rgb = colors[v] || [0, 0, 0];
        img.data[k] = rgb[0]; img.data[k + 1] = rgb[1]; img.data[k + 2] = rgb[2]; img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, [at, fmt, colors, bytes, size]);
  const page = size * 256;
  return (
    <div className="stack">
      <div className="row wrap">
        <Seg<TileFmt> label="Tile format" value={fmt} onChange={setFmt} options={[['4bpp', 'GBA/DS 4bpp'], ['nes', 'NES'], ['gb', 'Game Boy'], ['snes', 'SNES 4bpp']]} />
        {facts.palettes.length && (fmt === '4bpp' || fmt === 'snes') ? (
          <select aria-label="Palette" value={pal} onChange={(e) => setPal(Number(e.target.value))}>
            <option value={-1}>Greyscale</option>
            {facts.palettes.slice(0, 60).map(([o], i) => <option key={o} value={i}>Palette {hex6(o)}</option>)}
          </select>
        ) : null}
      </div>
      <div className="row wrap">
        <button type="button" className="btn small" onClick={() => setAt(Math.max(0, at - page))}>‹ Page</button>
        <button type="button" className="btn small" onClick={() => setAt(Math.max(0, at - size))}>‹ Tile</button>
        <input className="search mono" style={{ width: 120 }} value={hex6(at)} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0) setAt(v); }} aria-label="Offset" />
        <button type="button" className="btn small" onClick={() => setAt(Math.min(bytes.length - 1, at + size))}>Tile ›</button>
        <button type="button" className="btn small" onClick={() => setAt(Math.min(bytes.length - 1, at + page))}>Page ›</button>
      </div>
      <canvas ref={canvas} width={128} height={128} className="tiles" aria-label={'Tiles from ' + hex6(at)} />
      <p className="muted small">Graphics hide in compressed data in many commercial games; homebrew and older games usually show here directly. Browse with the page buttons until shapes appear.</p>
    </div>
  );
}

function HexTab({ bytes, onAdd }: { bytes: Uint8Array; onAdd(ops: ModOp[]): void }) {
  const [at, setAt] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [val, setVal] = useState('');
  const rows = 16;
  const h2 = (x: number) => x.toString(16).padStart(2, '0').toUpperCase();
  return (
    <div className="stack">
      <div className="row wrap">
        <button type="button" className="btn small" onClick={() => setAt(Math.max(0, at - 256))}>‹</button>
        <input className="search mono" style={{ width: 120 }} defaultValue={hex6(at)} key={at} onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0 && v < bytes.length) setAt(v & ~15); }} aria-label="Go to offset" />
        <button type="button" className="btn small" onClick={() => setAt(Math.min(bytes.length - 16, at + 256))}>›</button>
        <span className="muted small">Tap a byte to change it.</span>
      </div>
      <div className="hexgrid mono" role="grid">
        {Array.from({ length: rows }, (_, r) => {
          const o = at + r * 16; if (o >= bytes.length) return null;
          const row = bytes.subarray(o, Math.min(o + 16, bytes.length));
          return (
            <div key={o} className="hexrow" role="row">
              <span className="off">{hex6(o)}</span>
              {Array.from(row, (x, k) => <button key={k} type="button" className={'hb' + (sel === o + k ? ' on' : '')} onClick={() => { setSel(o + k); setVal(h2(x)); }}>{h2(x)}</button>)}
              <span className="asc">{Array.from(row, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')}</span>
            </div>
          );
        })}
      </div>
      {sel !== null ? (
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (/^[0-9a-f]{2}$/i.test(val) && val.toUpperCase() !== h2(bytes[sel])) onAdd([{ type: 'bytes', at: hex6(sel), from: h2(bytes[sel]), to: val.toUpperCase() }]); setSel(null); }}>
          <span className="mono">{hex6(sel)}: {h2(bytes[sel])} →</span>
          <input className="mono" style={{ width: 60 }} value={val} maxLength={2} onChange={(e) => setVal(e.target.value)} aria-label="New byte value (hex)" autoFocus />
          <button type="submit" className="btn small primary">Add</button>
        </form>
      ) : null}
    </div>
  );
}

const CHEAT_HELP: Record<string, string> = {
  nes: 'Game Genie codes (6 or 8 letters, e.g. SXIOPO).', snes: 'Game Genie (XXXX-XXXX) or Pro Action Replay (7E0DBF01).', gb: 'GameShark (01FF16D0) or Game Genie (XXX-XXX-XXX).',
  gba: 'GameShark / Action Replay or CodeBreaker codes.', n64: 'GameShark codes (8XXXXXXX YYYY).', psx: 'GameShark codes (80XXXXXX YYYY).', segaMD: 'Game Genie (XXXX-XXXX) or Pro Action Replay.', nds: 'Action Replay DS codes.'
};
function CheatsTab({ system, cheats, onAdd, modPath, hasMod }: { system: string; cheats: Cheat[]; onAdd(c: Cheat): void; modPath: string; hasMod: boolean }) {
  const [desc, setDesc] = useState(''), [code, setCode] = useState('');
  return (
    <div className="stack">
      <p className="muted small">{CHEAT_HELP[system] || 'Use the code format your emulator core expects.'} Cheats appear in the emulator&apos;s cheat menu (the smiley button) and are stored in {modPath}.</p>
      {cheats.length ? <ul className="cheats">{cheats.map((c, i) => <li key={i}><strong>{c.desc}</strong> <span className="mono small">{c.code}</span>{c.verified === false ? <span className="tag">unverified</span> : null}</li>)}</ul> : <p className="muted">{hasMod ? 'No cheats yet.' : 'No mod file yet; adding a cheat creates it.'}</p>}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (desc.trim() && code.trim()) { onAdd({ desc: desc.trim(), code: code.trim(), enabled: true }); setDesc(''); setCode(''); } }}>
        <input className="search" placeholder="Description (e.g. Infinite lives)" value={desc} onChange={(e) => setDesc(e.target.value)} aria-label="Cheat description" />
        <textarea className="mono" rows={2} placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Cheat code" />
        <button type="submit" className="btn small primary" disabled={!desc.trim() || !code.trim()}><Icon name="plus" size={16} />Add cheat</button>
      </form>
    </div>
  );
}
