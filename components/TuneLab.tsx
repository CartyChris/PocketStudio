'use client';
/* Tune Lab: a four-channel chiptune maker. The tune itself, the theory, the sound and every file format live in lib/tune;
   this is the desk around them. The tune being made outlives the sheet (and a reload), so closing it loses nothing. */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import './TuneLab.css';
import { Seg, Sheet, Switch } from './ui';
import { Icon } from './icons';
import { TuneRoll, type RollTool } from './TuneRoll';
import { get, useS } from '@/lib/studio/state';
import { checkpoint, flushSave, importInto, replaceFiles, toast } from '@/lib/studio/actions';
import { download } from '@/lib/import/archive';
import { makeAudio } from '@/lib/audio/context';
import { encodeWav, safeName } from '@/lib/audio/sfx';
import { ARTIFACT } from '@/lib/core/env';
import { CHANNELS, DRUMS, DRUM_CH, History, LENGTHS, MAX, PRESETS, copyRange, emptyPattern, isEmpty, move, newTune, noteAt, parseTune, paste, patternName, prune, put, remove, saveTune, setLength, setPattern, setTrack, transpose, type Clip, type Instrument, type Note, type Tune } from '@/lib/tune/model';
import { NAMES, SCALES, chordName, noteName, snap, type ScaleId } from '@/lib/tune/theory';
import { MOODS, MOOD_LABEL, bassFor, drums, harmonyFor, makeTune, vary, type Mood } from '@/lib/tune/gen';
import { render, seconds, type Place } from '@/lib/tune/render';
import { Live } from '@/lib/tune/live';
import { fromMidi, toMidi } from '@/lib/tune/midi';
import { BUILT_IN, CONSOLE_NAME, consoleSource, fromSong, jsName, toPlayerJs, type ConsoleOut } from '@/lib/tune/export';
import { isTune, wanted } from '@/lib/tune/studio';

/** A tune with the project file it belongs to, so undoing past "Open" also goes back to the right file. */
interface Doc { t: Tune; path: string; project: string }
const DRAFT = 'pf.tune.draft';
let hist: History<Doc> | null = null, saved: Tune | null = null;
const backedUp = new Set<string>();
function session(): History<Doc> {
  if (hist) return hist;
  let d: Doc = { t: newTune(), path: '', project: '' };
  try { const j = JSON.parse(localStorage.getItem(DRAFT) || 'null'); if (j && typeof j.t === 'string') d = { t: parseTune(j.t), path: String(j.path || ''), project: String(j.project || '') }; } catch { /* no draft, or not one we can read */ }
  return hist = new History(d);
}
const keepDraft = (d: Doc) => { try { localStorage.setItem(DRAFT, JSON.stringify({ t: saveTune(d.t), path: d.path, project: d.project })); } catch { /* storage full or off: the tune is still here */ } };

/** Computer keys as a piano: Z to M is one octave, Q to P the next. */
const KEYS: Record<string, number> = { KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12, KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28 };
const DRUM_KEYS: Record<string, number> = { KeyZ: 0, KeyX: 1, KeyC: 2, KeyV: 3 };
const ARPS: [string, string, number[]][] = [['none', 'None', []], ['oct', 'Octave', [0, 12]], ['maj', 'Major chord', [0, 4, 7]], ['min', 'Minor chord', [0, 3, 7]], ['fifth', 'Fifth', [0, 7, 12]]];
type Panel = 'make' | 'sound' | 'order' | 'files';
const pct = (v: number) => Math.round(v * 100) + '%';

export default function TuneLab() { return <Sheet id="tune" title="Tune Lab" wide><Lab /></Sheet>; }

function Lab() {
  const project = useS((s) => s.project), theme = useS((s) => s.prefs.theme), rev = useS((s) => s.rev);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [at, setAt] = useState(0), [ch, setCh] = useState(0), [grid, setGrid] = useState(false), [panel, setPanel] = useState<Panel>('make');
  const [tool, setTool] = useState<RollTool>('draw'), [zoom, setZoom] = useState(() => (innerWidth < 700 ? 8 : 32)), [len, setLen] = useState(2), [vel, setVel] = useState(12), [chord, setChord] = useState(0);
  const [lock, setLock] = useState(true), [selected, setSelected] = useState<number[]>([]), [cursor, setCursor] = useState(0), [clip, setClip] = useState<Clip | null>(null);
  const [song, setSong] = useState(false), [playing, setPlaying] = useState(false), [rec, setRec] = useState(false), [head, setHead] = useState<Place | null>(null), [octave, setOctave] = useState(5);
  const [mood, setMood] = useState<Mood>('adventure'), [seed, setSeed] = useState(1), [keep, setKeep] = useState(false), [take, setTake] = useState(0);
  const [made, setMade] = useState<ConsoleOut | null>(null), [web, setWeb] = useState(''), [note, setNote] = useState<string[]>([]), [mute, setMute] = useState([false, false, false, false]), [solo, setSolo] = useState([false, false, false, false]), [busy, setBusy] = useState('');
  const [midi, setMidi] = useState('');
  const live = useRef<Live | null>(null), meters = useRef<(HTMLSpanElement | null)[]>([]), last = useRef({ tag: '', at: 0 }), draft = useRef<ReturnType<typeof setTimeout>>(undefined), pressed = useRef(new Map<string, { n: number; place: Place | null }>()), midiIn = useRef<HTMLInputElement>(null), midiPorts = useRef<MIDIAccess | null>(null);
  const h = session(), doc = h.now, t = doc.t, place = Math.min(at, t.order.length - 1), pat = t.order[place], pattern = t.patterns[pat], notes = pattern.tracks[ch], step = Math.min(cursor, pattern.len - 1);
  if (!live.current) live.current = new Live(t, makeAudio);
  const player = live.current;

  /* ----- changing the tune ----- */
  const show = useCallback(() => {
    const d = session().now; live.current?.set(d.t); refresh();
    clearTimeout(draft.current); draft.current = setTimeout(() => keepDraft(d), 400);
  }, []);
  /** One change. Changes with the same tag close together (a slider, a drag) undo as one; tags starting with ! always join. */
  const edit = useCallback((f: (t: Tune) => Tune, tag = '') => {
    const s = session(), next = f(s.now.t); if (next === s.now.t) return;
    const now = performance.now(), join = !!tag && tag === last.current.tag && (tag[0] === '!' || now - last.current.at < 1200);
    last.current = { tag, at: now }; s.set({ ...s.now, t: next }, join); show();
  }, [show]);
  const open = useCallback((next: Tune, path = '', pid = '') => {
    session().set({ t: next, path, project: pid }); last.current.tag = ''; setAt(0); setCursor(0); setSelected([]); setMade(null); setWeb(''); setNote([]); show();
    if (live.current?.playing) live.current.play({ at: 0, step: 0 }, !songRef.current);
  }, [show]);
  const undo = (redo = false) => { const s = session(); if (redo) s.redo(); else s.undo(); last.current.tag = ''; setSelected([]); show(); };
  const setNotes = (n: Note[], tag = '') => edit((x) => (x.patterns[pat].tracks[ch] === n ? x : setTrack(x, pat, ch, n)), tag);

  /* ----- opening files ----- */
  useEffect(() => {
    const path = wanted.path, p = get().project; wanted.path = ''; if (!path || !p) return;
    const text = p.files[path]; if (typeof text !== 'string') return;
    const d = session().now;
    // The same file with changes not saved yet: keep them, unless the file itself has changed meanwhile.
    if (d.path === path && d.project === p.id && saved && text === saveTune(saved)) return;
    const lost = d.path === path && d.project === p.id && saveTune(d.t) !== text;
    try { const next = parseTune(text); saved = next; open(next, path, p.id); if (lost) toast('Opened the saved file. Undo brings your unsaved changes back.'); } catch (e) { toast(path + ': ' + (e as Error).message, 'bad'); }
  }, [open]);

  /* ----- playing ----- */
  const songRef = useRef(song); songRef.current = song;
  const stop = useCallback(() => { live.current?.stop(); setPlaying(false); setHead(null); }, []);
  const play = (whole = song) => {
    try { player.set(t); player.play({ at: place, step: 0 }, !whole); setPlaying(true); } catch { toast('Sound is not available in this browser.', 'bad'); }
  };
  const hear = (n: number) => { if (!player.playing) try { player.tap(ch, n, vel); } catch { /* no sound here: editing still works */ } };
  useEffect(() => {
    const l = live.current || (live.current = new Live(session().now.t, makeAudio)); l.onEnd = () => { setPlaying(false); setHead(null); };
    const hide = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); l.close(); live.current = null; clearTimeout(draft.current); keepDraft(session().now); };
  }, [stop]);
  useEffect(() => {
    if (!playing) { meters.current.forEach((m) => { if (m) m.style.transform = 'scaleX(0)'; }); return; }
    let raf = 0, seen = '';
    const tick = () => {
      const l = live.current; if (!l) return;
      const w = l.where(), id = w ? w.at + ':' + w.step : ''; if (id !== seen) { seen = id; setHead(w); if (w && songRef.current) setAt(w.at); }
      l.levels().forEach((v, i) => { const m = meters.current[i]; if (m) m.style.transform = 'scaleX(' + v.toFixed(2) + ')'; });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [playing]);
  const mix = (kind: 'mute' | 'solo', i: number) => { const next = (kind === 'mute' ? mute : solo).map((v, c) => (c === i ? !v : v)); player[kind] = next; (kind === 'mute' ? setMute : setSolo)(next); player.mix(); };

  /* ----- keys: on screen, on the computer, on a MIDI keyboard ----- */
  const noteOn = (id: string, raw: number, v = vel) => {
    const n = ch === DRUM_CH ? Math.max(0, Math.min(3, raw)) : Math.max(36, Math.min(96, lock ? snap(raw, t.key, t.scale) : raw));
    try { player.press(id, ch, n, v); } catch { /* no sound here: the note still goes in */ }
    let where: Place | null = null;
    if (rec && player.playing) {
      where = player.nearest();
      if (where) { const w = where; edit((x) => { const o = x.order[w.at], p = x.patterns[o]; return setTrack(x, o, ch, put(p.tracks[ch], [{ s: w.step, n, l: 1, v }], p.len, ch)); }, '!rec' + id + w.at + ':' + w.step + n); }
    } else if ((rec || grid) && !player.playing) {
      // Stopped: one note after another, each as long as the chosen length.
      setNotes(put(notes, [{ s: step, n, l: Math.min(len, pattern.len - step), v }], pattern.len, ch)); setCursor((step + (ch === DRUM_CH && grid ? 1 : len)) % pattern.len);
    }
    pressed.current.set(id, { n, place: where });
  };
  const noteOff = (id: string) => {
    const was = pressed.current.get(id); pressed.current.delete(id); player.release(id);
    if (!was?.place || ch === DRUM_CH || !player.playing) return;
    const from = was.place, end = player.nearest(); if (!end) return;
    edit((x) => {
      const o = x.order[from.at]; if (o === undefined) return x;
      const p = x.patterns[o], l = end.at === from.at && end.step >= from.step ? Math.max(1, end.step - from.step) : p.len - from.step, on = noteAt(p.tracks[ch], from.step);
      return on && on.s === from.step && on.l !== l ? setTrack(x, o, ch, put(p.tracks[ch], [{ ...on, l }], p.len, ch)) : x;
    }, last.current.tag);
  };
  const doSelect = (f: (n: Note[]) => Note[]) => setNotes(f(notes));
  const copy = () => { if (!selected.length) return null; const a = Math.min(...selected), b = Math.max(...selected.map((s) => s + (notes.find((n) => n.s === s)?.l || 1))), c = copyRange(notes.filter((n) => selected.includes(n.s)), a, b, ch); setClip(c); return c; };
  const pasteHere = () => { if (!clip) return; if ((clip.ch === DRUM_CH) !== (ch === DRUM_CH)) { toast('Drums and melodies cannot be pasted into each other.'); return; } setNotes(paste(notes, clip, step, pattern.len, ch)); setSelected(clip.notes.map((n) => n.s + step).filter((s) => s < pattern.len)); };
  const nudge = (by: number) => { doSelect((n) => (ch === DRUM_CH ? move(n, selected, 0, Math.sign(by), pattern.len, ch) : transpose(n, selected, by, lock ? { key: t.key, scale: t.scale } : null))); };

  // The handlers read the newest state through a ref, so the listeners are only added once.
  const act = useRef({ noteOn, noteOff, undo, copy, pasteHere, play, stop, save, cut: () => { if (copy()) { doSelect((n) => remove(n, selected)); setSelected([]); } }, all: () => setSelected(notes.map((n) => n.s)), playing, ch, octave });
  act.current = { ...act.current, noteOn, noteOff, undo, copy, pasteHere, play, stop, save, cut: () => { if (copy()) { doSelect((n) => remove(n, selected)); setSelected([]); } }, all: () => setSelected(notes.map((n) => n.s)), playing, ch, octave };
  useEffect(() => {
    const off = () => { [...pressed.current.keys()].forEach((k) => act.current.noteOff(k)); };
    const kd = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null, a = act.current;
      if (get().dialog || (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && (el as HTMLInputElement).type !== 'range' && (el as HTMLInputElement).type !== 'checkbox')) return;
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase(), f = k === 'z' ? () => a.undo(e.shiftKey) : k === 'y' ? () => a.undo(true) : k === 'c' ? a.copy : k === 'x' ? a.cut : k === 'v' ? a.pasteHere : k === 'a' ? a.all : k === 's' ? a.save : null;
        if (f && !(k === 'c' && String(getSelection() || ''))) { e.preventDefault(); void f(); } return;
      }
      if (e.altKey) return;
      if (e.code === 'Space' && !(el && /^(BUTTON|SUMMARY)$/.test(el.tagName))) { e.preventDefault(); if (a.playing) a.stop(); else a.play(); return; }
      const n = (a.ch === DRUM_CH ? DRUM_KEYS : KEYS)[e.code]; if (n === undefined) return;
      e.preventDefault(); if (!e.repeat) a.noteOn('k' + e.code, a.ch === DRUM_CH ? n : a.octave * 12 + n);
    };
    const ku = (e: KeyboardEvent) => { if (pressed.current.has('k' + e.code)) act.current.noteOff('k' + e.code); };
    addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', off);
    return () => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', off); };
  }, []);
  const [canMidi, setCanMidi] = useState(false);
  useEffect(() => { setCanMidi(!ARTIFACT && typeof navigator.requestMIDIAccess === 'function'); return () => { const m = midiPorts.current; if (m) { m.onstatechange = null; m.inputs.forEach((i) => { i.onmidimessage = null; }); } }; }, []);
  async function connectMidi() {
    try {
      const m = await navigator.requestMIDIAccess(); midiPorts.current = m;
      const hook = () => { m.inputs.forEach((i) => { i.onmidimessage = (e: MIDIMessageEvent) => { const d = e.data; if (!d || d.length < 2) return; const s = d[0], n = d[1], v = d.length > 2 ? d[2] : 0, a = act.current, kind = s >> 4; if (kind === 9 && v) a.noteOn('m' + n, a.ch === DRUM_CH ? n % 4 : n, Math.max(1, Math.round(v / 8.5))); else if (kind === 8 || kind === 9) a.noteOff('m' + n); }; }); setMidi(m.inputs.size ? [...m.inputs.values()].map((i) => i.name || 'MIDI keyboard').join(', ') + ' is ready.' : 'No MIDI keyboard found. Plug one in and it will start working.'); };
      m.onstatechange = hook; hook();
    } catch { setMidi('This browser did not allow MIDI devices.'); }
  }

  /* ----- making ----- */
  function start(s: number, m: Mood = mood) {
    setSeed(s); setMood(m); const next = makeTune(m, s, keep ? { key: t.key, scale: t.scale } : {}); open(next);
    if (!live.current?.playing) { try { player.set(next); player.play({ at: 0, step: 0 }, false); setSong(true); setPlaying(true); } catch { /* the tune is there, only without sound */ } }
  }
  const k = { key: t.key, scale: t.scale };
  const write = (what: 'bass' | 'harmony' | 'drums' | 'vary') => {
    const n = take + 1; setTake(n);
    if (what === 'drums') { edit((x) => setTrack(x, pat, DRUM_CH, drums(mood, pattern.len, n))); setCh(DRUM_CH); return; }
    if (!pattern.tracks[0].length && !pattern.tracks[1].length) { toast('Write a melody first, then this can follow it.'); return; }
    if (what === 'vary') { edit((x) => setPattern(x, pat, vary(x.patterns[pat], k, n))); return; }
    const c = what === 'bass' ? 2 : 1; edit((x) => setTrack(x, pat, c, (c === 2 ? bassFor : harmonyFor)(x.patterns[pat], k, n))); setCh(c);
  };

  /* ----- arrangement ----- */
  const arrange = (f: (o: number[], x: Tune) => { order: number[]; patterns?: Tune['patterns']; loop?: number; at?: number }) => {
    let to = place;
    edit((x) => { const r = f([...x.order], x); if (r.order.length > MAX.order || (r.patterns?.length ?? 0) > MAX.patterns) { toast('That is as long as a tune can get.'); return x; } to = r.at ?? place; return prune({ ...x, order: r.order, patterns: r.patterns || x.patterns, loop: Math.min(r.loop ?? x.loop, r.order.length - 1) }); });
    setAt(to); setSelected([]);
  };
  const insert = (o: number[], v: number) => { o.splice(place + 1, 0, v); return o; };
  const loopAfterInsert = (x: Tune) => (x.loop > place ? x.loop + 1 : x.loop);

  /* ----- files ----- */
  const here = !!project && doc.project === project.id ? doc.path : '';
  const file = 'music/' + safeName(t.title, 'tune');
  async function save() {
    const p = get().project, d = session().now;
    if (!p) { toast('Open or make a project first, or download the tune file below.', 'bad'); setPanel('files'); return; }
    let path = d.project === p.id ? d.path : '';
    if (!path) { const base = 'music/' + safeName(d.t.title, 'tune'); let i = 1; path = base + '.tune.json'; while (p.files[path] !== undefined) path = base + '-' + ++i + '.tune.json'; }
    else if (!backedUp.has(p.id + path) || (p.files[path] !== undefined && (!saved || p.files[path] !== saveTune(saved)))) {      // the AI, History or another tab wrote it since
      backedUp.add(p.id + path); await checkpoint('Before saving ' + path);
    }
    replaceFiles({ ...get().project!.files, [path]: saveTune(d.t) }); saved = d.t;
    if (d.path !== path || d.project !== p.id) { session().set({ ...d, path, project: p.id }, true); }
    show(); await flushSave(); toast('Saved ' + path, 'ok');
  }
  const text = (s: string) => new TextEncoder().encode(s);
  /** Rendering a long tune takes a moment: let the button say so first. */
  async function wav(loop: boolean, into: boolean) {
    setBusy(loop ? 'loop' : 'once'); await new Promise((r) => setTimeout(r, 30));
    try { const bytes = encodeWav(render(t, { seamless: loop }), 44100), name = safeName(t.title, 'tune') + (loop ? '-loop' : '') + '.wav'; if (into) await importInto([{ path: 'music/' + name, bytes }], '', 'Tune Lab'); else download(new Blob([bytes as BlobPart], { type: 'audio/wav' }), name); }
    catch (e) { toast((e as Error).message, 'bad'); }
    setBusy('');
  }
  async function addPlayer() { const n = await importInto([{ path: file + '.js', bytes: text(toPlayerJs(t)) }], '', 'Tune Lab'); if (n) setWeb(file + '.js'); }
  async function addConsole() {
    const p = get().project; if (!p || !system) return;
    try { const o = consoleSource(t, system, Object.keys(p.files).some((f) => /\.c$/i.test(f))), n = await importInto([{ path: o.path, bytes: text(o.text) }], '', 'Tune Lab'); if (n) setMade(o); }
    catch (e) { toast((e as Error).message, 'bad'); }
  }
  async function importMidi(f: File) {
    try { if (f.size > 2_000_000) throw new Error('That MIDI file is larger than 2 MB.'); const r = fromMidi(new Uint8Array(await f.arrayBuffer())); open(r.tune); setLock(false); setNote(r.notes.length ? r.notes : ['Everything in the file fits.']); toast('Opened ' + f.name + '. Undo brings the last tune back.', 'ok'); }
    catch (e) { toast((e as Error).message, 'bad'); }
  }
  const system = consoleOf(project?.files['rom.json']), tunes = project ? Object.keys(project.files).filter(isTune).sort() : [];
  void rev;                                                                      // saved files change without the project object changing
  const ins = t.inst[ch], setIns = (patch: Partial<Instrument>, tag: string) => edit((x) => ({ ...x, inst: x.inst.map((i, c) => (c === ch ? { ...i, ...patch } : i)) as Tune['inst'] }), tag && tag + ch);
  const chosen = notes.filter((n) => selected.includes(n.s)), total = seconds(t);

  return (
    <div className="tl">
      <div className="tl-bar">
        <button type="button" className={'btn tl-play' + (playing ? '' : ' primary')} onClick={() => (playing ? stop() : play())}><Icon name={playing ? 'stop' : 'play'} size={18} />{playing ? 'Stop' : 'Play'}</button>
        <button type="button" className={'btn tl-rec' + (rec ? ' on' : '')} aria-pressed={rec} onClick={() => setRec(!rec)} title="Record: keys write notes"><span className="tl-dot" aria-hidden="true" />Record</button>
        <button type="button" className="ibtn" aria-label="Undo" title="Undo" disabled={!h.canUndo} onClick={() => undo()}><Icon name="undo" /></button>
        <button type="button" className="ibtn" aria-label="Redo" title="Redo" disabled={!h.canRedo} onClick={() => undo(true)}><Icon name="redo" /></button>
        <Seg label="What plays" value={song ? 'song' : 'pattern'} options={[['pattern', 'Pattern'], ['song', 'Song']]} onChange={(v) => { setSong(v === 'song'); songRef.current = v === 'song'; if (playing) play(v === 'song'); }} />
        <button type="button" className="btn tl-save" onClick={() => { void save(); }}><Icon name="check" size={18} />{t === saved && here ? 'Saved' : 'Save'}</button>
      </div>
      <div className="tl-order" role="group" aria-label="Arrangement: choose a part">
        {t.order.map((o, i) => (
          <button key={i} type="button" className={'tl-part' + (i === place ? ' on' : '') + (head?.at === i ? ' now' : '')} aria-pressed={i === place} aria-label={'Part ' + (i + 1) + ', pattern ' + patternName(o) + (t.loop === i ? ', loop starts here' : '')} onClick={() => { setAt(i); setSelected([]); if (playing) { songRef.current = song; player.play({ at: i, step: 0 }, !song); } }}>{t.loop === i ? <Icon name="refresh" size={12} /> : null}{patternName(o)}</button>
        ))}
        <button type="button" className="tl-part tl-add" aria-label="Add an empty pattern" title="Add an empty pattern" onClick={() => arrange((o, x) => ({ order: insert(o, x.patterns.length), patterns: [...x.patterns, emptyPattern(pattern.len)], loop: loopAfterInsert(x), at: place + 1 }))}><Icon name="plus" size={16} /></button>
      </div>
      <div className="tl-main">
        <div className="tl-left">
          <div className="tl-chans">
            {CHANNELS.map((c, i) => (
              <div key={c} className={'tl-chan' + (i === ch ? ' on' : '')}>
                <button type="button" className="tl-chan-name" aria-pressed={i === ch} onClick={() => { setCh(i); setSelected([]); }}>{c}<span className="tl-meter" aria-hidden="true"><span ref={(el) => { meters.current[i] = el; }} /></span></button>
                <div className="tl-ms">
                  <button type="button" aria-pressed={mute[i]} aria-label={'Mute ' + c} title={'Mute ' + c} className={mute[i] ? 'on' : ''} onClick={() => mix('mute', i)}>M</button>
                  <button type="button" aria-pressed={solo[i]} aria-label={'Solo ' + c} title={'Solo ' + c} className={solo[i] ? 'on' : ''} onClick={() => mix('solo', i)}>S</button>
                </div>
              </div>
            ))}
          </div>
          <div className="tl-tools">
            <Seg label="Editor" value={grid ? 'grid' : 'roll'} options={[['roll', 'Roll'], ['grid', 'Grid']]} onChange={(v) => { setGrid(v === 'grid'); setSelected([]); }} />
            {!grid ? <Seg label="Tool" value={tool} options={[['draw', 'Draw'], ['erase', 'Erase'], ['select', 'Select'], ['chord', 'Chord'], ['pan', 'Pan']]} onChange={(v) => setTool(v)} /> : null}
            <label className="tl-pick"><span>Length</span><select value={len} onChange={(e) => setLen(Number(e.target.value))}>{[1, 2, 3, 4, 6, 8, 12, 16].map((n) => <option key={n} value={n}>{n === 1 ? '1 step' : n + ' steps'}</option>)}</select></label>
            {!grid ? <label className="tl-pick"><span>Zoom</span><select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>{[8, 16, 32, 64].map((n) => <option key={n} value={n}>{n} steps</option>)}</select></label> : null}
            {!grid && tool === 'chord' ? <label className="tl-pick"><span>Chord</span><select value={chord} onChange={(e) => setChord(Number(e.target.value))}>{[0, 1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={d}>{chordName(d, t.key, t.scale)}</option>)}</select></label> : null}
          </div>
          {grid ? <Grid tune={t} pat={pat} ch={ch} step={step} head={head && t.order[head.at] === pat ? head.step : null} onPick={(s, c) => { setCursor(s); setCh(c); setSelected([]); }} onClear={() => { const n = noteAt(notes, step); if (n) setNotes(remove(notes, [n.s])); }} />
            : <TuneRoll pattern={pattern} ch={ch} keyNote={t.key} scale={t.scale} lock={lock} tool={tool} chord={chord} zoom={zoom} len={len} vel={vel} selected={selected} cursor={step} head={head && t.order[head.at] === pat ? head.step : null} theme={theme} onNotes={(n, id) => setNotes(n, id)} onSelect={setSelected} onCursor={setCursor} onHear={hear} />}
          {!grid ? (
            <div className="tl-sel" role="group" aria-label="Chosen notes">
              <span className="tl-count">{chosen.length ? chosen.length === 1 ? (ch === DRUM_CH ? DRUMS[chosen[0].n] : noteName(chosen[0].n)) : chosen.length + ' notes' : 'No notes chosen'}</span>
              <button type="button" className="btn small" disabled={!chosen.length} onClick={() => nudge(1)}>Up</button>
              <button type="button" className="btn small" disabled={!chosen.length} onClick={() => nudge(-1)}>Down</button>
              {ch !== DRUM_CH ? <><button type="button" className="btn small" disabled={!chosen.length} aria-label="Up an octave" onClick={() => nudge(12)}>+8ve</button><button type="button" className="btn small" disabled={!chosen.length} aria-label="Down an octave" onClick={() => nudge(-12)}>−8ve</button></> : null}
              <button type="button" className="btn small" disabled={!chosen.length} onClick={() => { copy(); toast('Copied. Tap the ruler to choose where, then paste.'); }}>Copy</button>
              <button type="button" className="btn small" disabled={!clip} onClick={pasteHere}>Paste</button>
              <button type="button" className="btn small" disabled={!notes.length} onClick={() => act.current.all()}>All</button>
              <button type="button" className="btn small danger" disabled={!chosen.length} onClick={() => { doSelect((n) => remove(n, selected)); setSelected([]); }}>Delete</button>
              <Slide label={chosen.length ? 'Loudness' : 'Loudness of new notes'} min={1} max={15} step={1} value={chosen[0]?.v ?? vel} show={String(chosen[0]?.v ?? vel)} onChange={(v) => { setVel(v); if (chosen.length) setNotes(notes.map((n) => (selected.includes(n.s) ? { ...n, v } : n)), 'vel'); }} />
            </div>
          ) : null}
          <Piano drums={ch === DRUM_CH} octave={octave} onOctave={setOctave} live={(n) => ch === DRUM_CH || !lock || snap(n, t.key, t.scale) === n} onDown={noteOn} onUp={noteOff} />
          <p className="tl-hint muted">{rec ? (playing ? 'Recording: what you play lands on the nearest step.' : 'Record is on. Keys write one note after another at the cursor; press Play to record in time.') : grid ? 'Pick a cell, then play a key to write there. Delete clears it.' : 'Turn on Record to write notes with the keys. On a computer, Z to M and Q to P play too.'}</p>
        </div>

        <div className="tl-side">
          <div className="tl-tabs"><Seg label="Panel" value={panel} options={[['make', 'Make'], ['sound', 'Sound'], ['order', 'Parts'], ['files', 'Files']]} onChange={(v) => setPanel(v)} /></div>
          {panel === 'make' ? (
            <div className="tl-panel">
              <h3 className="h3">Give me a start</h3>
              <div className="tl-moods" role="group" aria-label="Mood">{MOODS.map((m) => <button key={m} type="button" className={'sl-chip' + (mood === m ? ' on' : '')} aria-pressed={mood === m} onClick={() => setMood(m)}>{MOOD_LABEL[m]}</button>)}</div>
              <div className="tl-row">
                <button type="button" className="btn primary" onClick={() => start(seed)}><Icon name="wand" size={18} />Give me a start</button>
                <button type="button" className="btn" onClick={() => start(seed + 1)}><Icon name="dice" size={18} />Another one</button>
                <label className="tl-pick"><span>Number</span><input type="number" inputMode="numeric" min={1} max={99999} value={seed} onChange={(e) => setSeed(Math.max(1, Math.min(99999, Math.round(Number(e.target.value)) || 1)))} /></label>
              </div>
              <p className="tl-hint muted">The same mood and number always give the same tune. Your current tune is one undo away.</p>
              <Switch checked={keep} onChange={setKeep} label="Use my key and scale" />
              <h3 className="h3">Pattern {patternName(pat)}</h3>
              <div className="tl-row">
                <button type="button" className="btn" onClick={() => write('vary')}>Vary this pattern</button>
                <button type="button" className="btn" onClick={() => write('bass')}>Write a bass line</button>
                <button type="button" className="btn" onClick={() => write('harmony')}>Write a harmony</button>
                <button type="button" className="btn" onClick={() => write('drums')}>Add drums</button>
              </div>
              <h3 className="h3">Key and time</h3>
              <div className="tl-row">
                <label className="tl-pick"><span>Key</span><select value={t.key} onChange={(e) => { const v = Number(e.target.value); edit((x) => ({ ...x, key: v })); }}>{NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select></label>
                <label className="tl-pick tl-wide"><span>Scale</span><select value={t.scale} onChange={(e) => { const v = e.target.value as ScaleId; edit((x) => ({ ...x, scale: v })); }}>{(Object.keys(SCALES) as ScaleId[]).map((s) => <option key={s} value={s}>{SCALES[s].label}</option>)}</select></label>
              </div>
              <Switch checked={lock} onChange={setLock} label="Lock to the scale" hint="Only shows and plays notes that fit the key" />
              <Slide label="Tempo" min={40} max={300} step={1} value={Math.round(t.bpm)} show={Math.round(t.bpm) + ' beats a minute'} onChange={(v) => edit((x) => ({ ...x, bpm: v }), 'bpm')} />
              <Slide label="Swing" min={0} max={0.6} step={0.05} value={t.swing} show={pct(t.swing)} onChange={(v) => edit((x) => ({ ...x, swing: v }), 'swing')} />
            </div>
          ) : panel === 'sound' ? (
            <div className="tl-panel">
              <h3 className="h3">{CHANNELS[ch]}: {ins.name}</h3>
              <div className="tl-moods" role="group" aria-label="Instruments">
                {PRESETS.filter((x) => (ch === DRUM_CH ? x.for === 'drums' : ch === 2 ? x.for !== 'drums' : x.for === 'pulse')).map((x) => <button key={x.inst.name} type="button" className={'sl-chip' + (ins.name === x.inst.name ? ' on' : '')} aria-pressed={ins.name === x.inst.name} onClick={() => { setIns({ ...x.inst, arp: [...x.inst.arp] }, ''); if (!playing) setTimeout(() => hear(ch === DRUM_CH ? 1 : ch === 2 ? 45 : 69), 0); }}>{x.inst.name}</button>)}
              </div>
              <Slide label="Channel volume" min={0} max={1} step={0.05} value={t.vol[ch]} show={pct(t.vol[ch])} onChange={(v) => edit((x) => ({ ...x, vol: x.vol.map((y, c) => (c === ch ? v : y)) as Tune['vol'] }), 'vol' + ch)} />
              {ch < 2 ? <Slide label="Pulse width" min={0.125} max={0.5} step={0.125} value={ins.duty} show={ins.duty * 100 + '%'} onChange={(v) => setIns({ duty: v }, 'duty')} /> : null}
              {ch !== DRUM_CH ? <Slide label="Attack" min={0.002} max={0.4} step={0.002} value={ins.attack} show={Math.round(ins.attack * 1000) + ' ms'} onChange={(v) => setIns({ attack: v }, 'attack')} /> : null}
              <Slide label={ch === DRUM_CH ? 'Ring' : 'Decay'} min={0.05} max={1.2} step={0.05} value={ins.decay} show={Math.round(ins.decay * 1000) + ' ms'} onChange={(v) => setIns({ decay: v }, 'decay')} />
              {ch !== DRUM_CH ? <>
                <Slide label="Held level" min={0} max={1} step={0.05} value={ins.sustain} show={pct(ins.sustain)} onChange={(v) => setIns({ sustain: v }, 'sustain')} />
                <Slide label="Vibrato" min={0} max={1} step={0.05} value={ins.vib} show={pct(ins.vib)} onChange={(v) => setIns({ vib: v }, 'vib')} />
                <Slide label="Slide in from" min={-12} max={12} step={1} value={ins.slide} show={ins.slide ? (ins.slide > 0 ? '+' : '−') + Math.abs(ins.slide) + ' semitones' : 'Off'} onChange={(v) => setIns({ slide: v }, 'slide')} />
                <label className="tl-pick tl-wide"><span>Arpeggio</span><select value={ARPS.find((a) => a[2].join() === ins.arp.join())?.[0] ?? 'own'} onChange={(e) => { const a = ARPS.find((x) => x[0] === e.target.value); if (a) setIns({ arp: a[2] }, ''); }}>{ARPS.map((a) => <option key={a[0]} value={a[0]}>{a[1]}</option>)}{ARPS.some((a) => a[2].join() === ins.arp.join()) ? null : <option value="own">From the file</option>}</select></label>
              </> : null}
              <Slide label="Echo" min={0} max={0.6} step={0.05} value={ins.echo} show={pct(ins.echo)} onChange={(v) => setIns({ echo: v }, 'echo')} />
            </div>
          ) : panel === 'order' ? (
            <div className="tl-panel">
              <h3 className="h3">Part {place + 1} of {t.order.length}: pattern {patternName(pat)}</h3>
              <div className="tl-row">
                <button type="button" className="btn" onClick={() => arrange((o, x) => ({ order: insert(o, o[place]), loop: loopAfterInsert(x), at: place + 1 }))}>Repeat</button>
                <button type="button" className="btn" onClick={() => arrange((o, x) => ({ order: insert(o, x.patterns.length), patterns: [...x.patterns, x.patterns[pat]], loop: loopAfterInsert(x), at: place + 1 }))}>Copy as a new pattern</button>
                <button type="button" className="btn" disabled={place === 0} onClick={() => arrange((o) => { [o[place - 1], o[place]] = [o[place], o[place - 1]]; return { order: o, at: place - 1 }; })}>Move earlier</button>
                <button type="button" className="btn" disabled={place === t.order.length - 1} onClick={() => arrange((o) => { [o[place + 1], o[place]] = [o[place], o[place + 1]]; return { order: o, at: place + 1 }; })}>Move later</button>
                <button type="button" className="btn danger" disabled={t.order.length < 2} onClick={() => arrange((o, x) => { o.splice(place, 1); return { order: o, loop: x.loop > place ? x.loop - 1 : x.loop, at: Math.max(0, Math.min(place, o.length - 1)) }; })}>Remove</button>
              </div>
              <label className="tl-pick tl-wide"><span>Pattern length</span><select value={pattern.len} onChange={(e) => { const v = Number(e.target.value); edit((x) => setLength(x, pat, v)); }}>{(LENGTHS.includes(pattern.len) ? LENGTHS : [...LENGTHS, pattern.len].sort((a, b) => a - b)).map((n) => <option key={n} value={n}>{n} steps</option>)}</select></label>
              <Switch checked={t.loop < 0} onChange={(v) => edit((x) => ({ ...x, loop: v ? -1 : 0 }))} label="Play once, then stop" />
              <button type="button" className="btn" disabled={t.loop === place} onClick={() => edit((x) => ({ ...x, loop: place }))}><Icon name="refresh" size={18} />{t.loop === place ? 'The loop starts here' : 'Start the loop here'}</button>
              <p className="tl-hint muted">{t.order.length} part{t.order.length === 1 ? '' : 's'}, {Math.floor(total / 60)}:{String(Math.round(total % 60)).padStart(2, '0')} long. A change to a pattern is heard everywhere it is used.</p>
            </div>
          ) : (
            <div className="tl-panel">
              <label className="field tl-title"><span>Name</span><input value={t.title} maxLength={60} spellCheck={false} onChange={(e) => { const v = e.target.value; edit((x) => ({ ...x, title: v }), 'title'); }} /></label>
              <div className="tl-row">
                <button type="button" className="btn primary" disabled={!project} onClick={() => { void save(); }}><Icon name="check" size={18} />Save to project</button>
                <button type="button" className="btn" onClick={() => download(new Blob([saveTune(t)], { type: 'application/json' }), safeName(t.title, 'tune') + '.tune.json')}><Icon name="download" size={18} />Tune file</button>
                <button type="button" className="btn" onClick={() => open(newTune())}><Icon name="plus" size={18} />New tune</button>
              </div>
              <p className="tl-hint muted">{!project ? 'Open a project to save tunes and players in it.' : here ? 'This tune is ' + here + '.' : 'It will be saved as ' + file + '.tune.json.'}</p>
              <label className="tl-pick tl-wide"><span>Open</span><select value="" onChange={(e) => {
                const v = e.target.value; if (!v) return;
                if (v[0] === '=') { open(fromSong(BUILT_IN[Number(v.slice(1))])); setLock(false); return; }
                try { const next = parseTune(String(project?.files[v] ?? '')); saved = next; open(next, v, project!.id); } catch (err) { toast(v + ': ' + (err as Error).message, 'bad'); }
              }}><option value="">Choose a tune…</option>{tunes.length ? <optgroup label="In this project">{tunes.map((x) => <option key={x} value={x}>{x}</option>)}</optgroup> : null}<optgroup label="Built in">{BUILT_IN.map((s, i) => <option key={s.name} value={'=' + i}>{s.title}</option>)}</optgroup></select></label>
              <h3 className="h3">Sound file</h3>
              <div className="tl-row">
                <button type="button" className="btn" disabled={!!busy || isEmpty(t)} onClick={() => { void wav(false, false); }}><Icon name="download" size={18} />{busy === 'once' ? 'Working…' : 'WAV'}</button>
                <button type="button" className="btn" disabled={!!busy || isEmpty(t) || t.loop < 0} onClick={() => { void wav(true, false); }}><Icon name="download" size={18} />{busy === 'loop' ? 'Working…' : 'WAV that loops'}</button>
                <button type="button" className="btn" disabled={!!busy || isEmpty(t) || !project} onClick={() => { void wav(t.loop >= 0, true); }}><Icon name="plus" size={18} />WAV to project</button>
              </div>
              <h3 className="h3">For a web game</h3>
              <div className="tl-row">
                <button type="button" className="btn" disabled={isEmpty(t) || !project} onClick={() => { void addPlayer(); }}><Icon name="plus" size={18} />Player to project</button>
                <button type="button" className="btn" disabled={isEmpty(t)} onClick={() => download(new Blob([toPlayerJs(t)], { type: 'text/javascript' }), safeName(t.title, 'tune') + '.js')}><Icon name="download" size={18} />Player</button>
              </div>
              {web ? <div className="tl-how"><p>Added {web}. Load it, then call it from a tap or key press:</p><pre>{'<script src="' + web + '"></script>\n' + jsName(t) + '.start();   // .stop(), .volume(0.5), .fade(2)'}</pre></div> : null}
              <h3 className="h3">For a console game</h3>
              {system ? <button type="button" className="btn" disabled={isEmpty(t)} onClick={() => { void addConsole(); }}><Icon name="rom" size={18} />Add to this {CONSOLE_NAME[system] || system} game</button> : <p className="tl-hint muted">Open a console game project and its music player can be added here. It works for Game Boy, Game Boy Advance, NES, Master System and Game Gear.</p>}
              {made ? <div className="tl-how"><p>Added {made.path}.</p><ol>{made.how.map((x) => <li key={x}>{x}</li>)}</ol><p>What the console changes:</p><ul>{made.lost.map((x) => <li key={x}>{x}</li>)}</ul></div> : null}
              <h3 className="h3">MIDI</h3>
              <div className="tl-row">
                <button type="button" className="btn" onClick={() => midiIn.current?.click()}><Icon name="upload" size={18} />Open MIDI file</button>
                <button type="button" className="btn" disabled={isEmpty(t)} onClick={() => download(new Blob([toMidi(t)], { type: 'audio/midi' }), safeName(t.title, 'tune') + '.mid')}><Icon name="download" size={18} />MIDI file</button>
                {canMidi ? <button type="button" className="btn" onClick={() => { void connectMidi(); }}><Icon name="music" size={18} />Connect a keyboard</button> : null}
                <input ref={midiIn} type="file" accept=".mid,.midi,audio/midi" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importMidi(f); }} />
              </div>
              <p className="tl-hint muted" role="status">{midi}</p>
              {note.length ? <ul className="tl-how">{note.map((x) => <li key={x}>{x}</li>)}</ul> : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Which console the project builds for, from its rom.json. */
function consoleOf(manifest: unknown): string { if (typeof manifest !== 'string') return ''; try { return String(JSON.parse(manifest).system || '').toLowerCase(); } catch { return ''; } }

function Slide({ label, value, show, min, max, step, onChange }: { label: string; value: number; show: string; min: number; max: number; step: number; onChange(v: number): void }) {
  return <label className="tl-slide"><span>{label}</span><span className="tl-val">{show}</span><input type="range" min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} /></label>;
}

/** The tracker: a row for every step, a column for every channel. Arrow keys move; the piano keys write. */
function Grid({ tune, pat, ch, step, head, onPick, onClear }: { tune: Tune; pat: number; ch: number; step: number; head: number | null; onPick(step: number, ch: number): void; onClear(): void }) {
  const box = useRef<HTMLDivElement>(null), p = tune.patterns[pat], follow = head ?? step;
  useEffect(() => {
    const b = box.current, el = b?.querySelector<HTMLElement>('[data-row="' + follow + '"]'); if (!b || !el) return;
    // Only this list scrolls, never the sheet around it.
    const top = el.offsetTop - b.offsetTop, y = b.scrollTop; if (top < y + 30 || top + el.offsetHeight > y + b.clientHeight) b.scrollTop = top - b.clientHeight / 3;
  }, [follow]);
  useEffect(() => { const b = box.current; if (b?.contains(document.activeElement)) b.querySelector<HTMLElement>('[data-at="' + step + ':' + ch + '"]')?.focus({ preventScroll: true }); }, [step, ch]);
  function key(e: React.KeyboardEvent) {
    if (e.ctrlKey || e.metaKey) return;
    const d = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-16, 0], PageDown: [16, 0], Home: [-64, 0], End: [64, 0] } as Record<string, number[]>)[e.key];
    if (d) { e.preventDefault(); onPick(Math.max(0, Math.min(p.len - 1, step + d[0])), Math.max(0, Math.min(3, ch + d[1]))); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onClear(); }
  }
  return (
    <div className="tl-grid" ref={box} role="group" aria-label="Tracker grid" onKeyDown={key}>
      <div className="tl-grid-head" aria-hidden="true"><span>Step</span>{CHANNELS.map((c) => <span key={c}>{c}</span>)}</div>
      {Array.from({ length: p.len }, (_, s) => (
        <div key={s} data-row={s} className={'tl-line' + (s % 4 === 0 ? ' beat' : '') + (s === head ? ' now' : '')}>
          <span className="tl-num" aria-hidden="true">{s + 1}</span>
          {p.tracks.map((notes, c) => {
            const n = noteAt(notes, s), on = n?.s === s, what = !n ? '' : on ? (c === DRUM_CH ? DRUMS[n.n] : noteName(n.n)) : '|';
            return <button key={c} type="button" data-at={s + ':' + c} tabIndex={s === step && c === ch ? 0 : -1} className={'tl-cell' + (s === step && c === ch ? ' cur' : '') + (on ? ' note' : '')} aria-label={CHANNELS[c] + ', step ' + (s + 1) + ', ' + (on ? what : n ? 'held' : 'empty')} aria-pressed={s === step && c === ch} onClick={() => onPick(s, c)}>{what || '·'}{on && c !== DRUM_CH ? <small>{n!.v}</small> : null}</button>;
          })}
        </div>
      ))}
    </div>
  );
}

const WHITE = [0, 2, 4, 5, 7, 9, 11], BLACK: [number, number][] = [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]];
/** On-screen keys: one octave on a phone, two where there is room; four pads for the drums. */
function Piano({ drums: pads, octave, onOctave, live, onDown, onUp }: { drums: boolean; octave: number; onOctave(n: number): void; live(n: number): boolean; onDown(id: string, n: number): void; onUp(id: string): void }) {
  const bind = (id: string, n: number) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.button > 0) return; try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* gone already */ } onDown(id, n); },
    onPointerUp: () => onUp(id), onPointerCancel: () => onUp(id), onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    // Enter and Space play it for as long as they are held.
    onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); onDown(id, n); } }, onKeyUp: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onUp(id); } }, onBlur: () => onUp(id)
  });
  if (pads) return <div className="tl-pads" role="group" aria-label="Drum pads">{DRUMS.map((d, i) => <button key={d} type="button" className="tl-pad" {...bind('p' + i, i)}>{d}</button>)}</div>;
  return (
    <div className="tl-piano">
      <button type="button" className="ibtn" aria-label="Lower octave" disabled={octave <= 3} onClick={() => onOctave(octave - 1)}>−</button>
      <div className="tl-keys" role="group" aria-label={'Piano keys from ' + noteName(octave * 12)}>
        {[0, 1].map((o) => (
          <div key={o} className={'tl-octave' + (o ? ' more' : '')}>
            {WHITE.map((w) => { const n = (octave + o) * 12 + w; return <button key={w} type="button" className={'tl-white' + (live(n) ? '' : ' off')} aria-label={noteName(n)} {...bind('w' + n, n)}>{w === 0 ? noteName(n) : NAMES[w]}</button>; })}
            {BLACK.map(([w, after]) => { const n = (octave + o) * 12 + w; return <button key={w} type="button" className={'tl-black' + (live(n) ? '' : ' off')} style={{ left: 'calc(' + (after * 100) / 7 + '% - 4.6%)' }} aria-label={noteName(n)} {...bind('w' + n, n)} />; })}
          </div>
        ))}
      </div>
      <button type="button" className="ibtn" aria-label="Higher octave" disabled={octave >= 7} onClick={() => onOctave(octave + 1)}>+</button>
    </div>
  );
}
