'use client';
/* Drawings for the first screen, made in code: a cover for a project without a picture, a small sign for each tool,
   and a scene for each template. Decoration only: none of it carries text, and everything is hidden from screen readers. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cover, kindName, type Kind } from '@/lib/core/home';
import { getThumb, onThumb } from '@/lib/preview/thumbs';

/** The project's last picture, read once the card comes near the screen; a cover until then. */
export function Cover({ id, name, kind, system }: { id: string; name: string; kind?: Kind; system?: string }) {
  const box = useRef<HTMLSpanElement>(null), [pic, setPic] = useState<string | null>(null);
  useEffect(() => {
    let gone = false, near = false;
    const read = () => { void getThumb(id).then((v) => { if (!gone) setPic(v); }); };
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { near = true; io.disconnect(); read(); } }, { rootMargin: '300px' });
    if (box.current) io.observe(box.current);
    const off = onThumb((x) => { if (x === id && near) read(); });
    return () => { gone = true; io.disconnect(); off(); };
  }, [id]);
  const c = cover(name, kind);
  return (
    <span className="cover" ref={box} aria-hidden="true">
      {pic ? <img src={pic} alt="" decoding="async" onError={() => setPic(null)} /> : (
        <svg viewBox="0 0 16 10" preserveAspectRatio="xMidYMid slice" style={{ background: c.bg }}>
          <path fill={c.fg} d={c.cells.map(([x, y]) => `M${5.5 + x} ${2.5 + y}h1v1h-1z`).join('')} />
        </svg>
      )}
      {kind === 'console' ? <span className="cover-sys">{system || kindName(kind)}</span> : null}
    </span>
  );
}

/* ----- tools: three tones that follow the theme (.i1 accent, .i2 quiet, .i0 cut-out) ----- */
const px = (rows: string[], x: number, y: number, s: number) => rows.map((r, j) => [...r].map((c, i) => (c === '#' ? `M${x + i * s} ${y + j * s}h${s}v${s}h${-s}z` : '')).join('')).join('');
const TOOLS: Record<string, ReactNode> = {
  discover: <><path className="i2" d="M6 12h15v11H6zM27 12h15v11H27zM6 28h15v11H6z" /><path className="i1" d="M34.5 25.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9-4.3-4.1 5.9-.8z" /></>,
  scout: <><path className="i2" d="M10 7h28a4 4 0 0 1 4 4v17a4 4 0 0 1-4 4H22l-9 8v-8h-3a4 4 0 0 1-4-4V11a4 4 0 0 1 4-4z" /><path className="i1" d="M23 12a7 7 0 1 0 4 12.700l4.200 4.200 2.200-2.200-4.200-4.200A7 7 0 0 0 23 12zm0 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" /></>,
  console: <><rect className="i2" x="4" y="13" width="40" height="22" rx="11" /><path className="i0" d="M12 21h3v-3h4v3h3v4h-3v3h-4v-3h-3z" /><circle className="i1" cx="31" cy="26" r="3" /><circle className="i1" cx="37" cy="21" r="3" /></>,
  level: <><path className="i2" d="M4 36h40v6H4zM26 26h18v4H26z" /><path className="i2" d="M7 30h6v6H7zM13 24h6v12h-6z" /><path className="i1" d="M35 9h2v17h-2zM37 9l8 4-8 4z" /></>,
  pixel: <><rect className="i2" x="6" y="6" width="36" height="36" rx="6" /><path className="i1" d={px(['.#.#.', '#####', '#####', '.###.', '..#..'], 11.5, 12, 5)} /></>,
  tune: <><path className="i2" d="M4 12h40v2H4zM4 23h40v2H4zM4 34h40v2H4z" /><path className="i1" d="M7 30h9v5H7zM17 19h7v5h-7zM25 25h6v5h-6zM32 9h9v5h-9z" /></>,
  sound: <><path className="i2" d="M4 21h4v6H4zM40 21h4v6h-4zM34 17h4v14h-4zM10 16h4v16h-4z" /><path className="i1" d="M16 10h4v28h-4zM22 5h4v38h-4zM28 12h4v24h-4z" /></>,
  port: <><path className="i2" d="M10 4h20l8 8v32H10z" /><path className="i0" d="M15 17h18v14H15z" /><path className="i1" d="m21.5 19.5 7 4.5-7 4.5z" /></>,
  engine: <><path className="i1" d="m24 5 16 9-16 9-16-9z" /><path className="i2" d="M8 17l15 8.5V43L8 34.5zM40 17l-15 8.5V43l15-8.5z" /></>
};
export function ToolArt({ name }: { name: string }) { return <svg className="tool-art" viewBox="0 0 48 48" aria-hidden="true" focusable="false">{TOOLS[name]}</svg>; }

/* ----- templates: 160 x 80, drawn over the template's own colours ----- */
const W = '#fff', D = '#0b0d12', Y = '#fde68a';
const HERO = ['.###.', '#####', '#.#.#', '#####', '.#.#.'];
const hero = (x: number, y: number, s = 3) => <path fill={Y} d={px(HERO, x, y, s)} />;
const rows = (n: number, f: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => <g key={i}>{f(i)}</g>);
/** A machine with a small game on its screen. */
function machine(shape: 'tv' | 'wide' | 'tall' | 'two', sky: string): ReactNode {
  const [x, y, w, h] = shape === 'tv' ? [54, 12, 52, 40] : shape === 'wide' ? [58, 20, 44, 36] : shape === 'tall' ? [66, 10, 28, 26] : [62, 8, 36, 26];
  return <>
    {shape === 'tv' ? <><rect x="48" y="7" width="64" height="50" rx="5" fill={D} /><path fill={D} d="M70 57h20v5h12v4H58v-4h12z" /></>
      : shape === 'wide' ? <rect x="30" y="14" width="100" height="50" rx="16" fill={D} />
        : shape === 'tall' ? <rect x="56" y="4" width="48" height="72" rx="6" fill={D} />
          : <><rect x="50" y="4" width="60" height="34" rx="4" fill={D} /><rect x="50" y="41" width="60" height="35" rx="4" fill={D} /><rect x="62" y="45" width="36" height="26" fill={W} opacity=".18" /></>}
    {shape === 'wide' ? <><path fill={W} opacity=".55" d="M38 36h4v-4h4v4h4v4h-4v4h-4v-4h-4z" /><circle cx="117" cy="35" r="3.5" fill={W} opacity=".55" /><circle cx="110" cy="42" r="3.5" fill={W} opacity=".55" /></> : null}
    {shape === 'tall' ? <><path fill={W} opacity=".55" d="M62 52h4v-4h4v4h4v4h-4v4h-4v-4h-4z" /><circle cx="96" cy="50" r="3.5" fill={W} opacity=".55" /><circle cx="88" cy="56" r="3.5" fill={W} opacity=".55" /></> : null}
    <rect x={x} y={y} width={w} height={h} fill={sky} /><rect x={x} y={y + h - 6} width={w} height="6" fill={D} opacity=".4" />
    <g className="a-hop">{hero(x + w / 2 - 5, y + h - 16, 2)}</g>
  </>;
}
const SCENES: Record<string, ReactNode> = {
  blank: <><rect x="54" y="12" width="52" height="68" rx="4" fill={W} opacity=".9" /><path fill="#334155" opacity=".55" d="M62 22h26v4H62zM62 32h34v3H62zM62 40h30v3H62z" /><rect className="a-blink" x="62" y="48" width="2" height="8" fill="#0f766e" /></>,
  arcade: <><g className="a-fall" fill={W} opacity=".8"><circle cx="30" cy="16" r="3" /><circle cx="62" cy="32" r="4" /><circle cx="104" cy="14" r="3" /><circle cx="132" cy="38" r="4" /></g><path className="a-sway" fill={Y} d="m80 48 10 20-10-5-10 5z" /></>,
  breakout: <>{rows(3, (j) => rows(7, (i) => <rect x={13 + i * 19.5} y={10 + j * 9} width="17" height="6.5" rx="1.5" fill={['#f0abfc', '#a78bfa', '#67e8f9'][j]} opacity={(i * 3 + j * 5) % 7 === 0 ? 0.15 : 0.95} />))}<circle className="a-ball" cx="92" cy="50" r="3.5" fill={W} /><rect className="a-sway" x="72" y="67" width="30" height="5" rx="2.5" fill={W} /></>,
  platformer: <><path fill="#14532d" d="M0 66h70v14H0zM92 66h68v14H92zM104 44h30v7h-30z" /><path fill="#fff" opacity=".75" d="M20 20h22v5H20zM26 15h10v5H26zM114 16h26v5h-26z" /><path fill={Y} d="M115 34h6v6h-6zM124 34h6v6h-6z" /><g className="a-hop">{hero(40, 48, 3.5)}</g></>,
  leveled: <><path fill="#1f2937" opacity=".85" d="M0 68h56v12H0zM56 56h40v24H56zM96 40h64v40H96z" /><path stroke={W} strokeWidth="2" opacity=".8" fill="none" d="M84 40v16M92 40v16M84 44h8M84 50h8" /><path fill={W} d="M138 14h2v26h-2zM140 14l12 5-12 5z" /><g className="a-hop">{hero(20, 53)}</g></>,
  roguelike: <><path fill={D} opacity=".55" d="M22 14h48v30H22zM92 30h48v38H92zM70 26h32v8H70zM40 44h8v22h44v-8H48V44z" /><path fill={W} opacity=".3" d="M26 18h6v6h-6zM36 30h6v6h-6zM126 56h6v6h-6zM112 38h6v6h-6z" /><path fill="#ef4444" d="M118 46h8v8h-8z" /><path fill={W} d="M132 34h4v4h-4zM128 38h4v4h-4zM124 42h4v4h-4z" /><g className="a-hop">{hero(48, 22)}</g></>,
  racer: <><circle cx="80" cy="34" r="13" fill={Y} /><path fill={D} d="M0 42h160v38H0z" /><path fill={W} opacity=".28" d="M74 42h12l52 38H22z" /><path fill={W} d="M79 44h2v5h-2zM78.5 53h3v7h-3zM78 65h4v11h-4z" /><g className="a-sway"><path fill="#ef4444" d="M88 60h22v9H88zM92 54h14v6H92z" /><path fill={D} d="M89 69h5v4h-5zM104 69h5v4h-5z" /></g></>,
  towers: <><path fill="none" stroke="#fde68a" strokeWidth="9" opacity=".85" d="M0 22h52v34h50V26h58" /><path fill={D} d="M70 24h16v22H70zM67 18h5v7h-5zM75.5 18h5v7h-5zM84 18h5v7h-5zM118 44h16v22h-16zM115 38h5v7h-5zM123.5 38h5v7h-5zM132 38h5v7h-5z" /><circle className="a-ball" cx="100" cy="40" r="2.5" fill={W} />{hero(20, 15)}</>,
  synth: <><path fill={W} opacity=".9" d={[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `M${17 + i * 16} 44h14v36h-14z`).join('')} /><path fill={D} d={[0, 1, 3, 4, 5].map((i) => `M${i * 16 + 28} 44h8v20h-8z`).join('')} />{rows(8, (i) => <rect x={18 + i * 16} y="26" width="12" height="9" rx="2" fill={i % 3 ? W : Y} opacity={i % 3 ? 0.3 : 1} />)}<g fill="none" stroke={W} strokeWidth="2" strokeLinecap="round">{rows(4, (i) => <><circle cx={26 + i * 14} cy="14" r="4.5" /><path d={`m${26 + i * 14} 14 2-3`} /></>)}</g></>,
  budget: <><circle cx="48" cy="40" r="20" fill="none" stroke={W} strokeWidth="10" opacity=".35" /><path fill="none" stroke={Y} strokeWidth="10" d="M48 20a20 20 0 0 1 17.3 30" /><rect x="84" y="14" width="58" height="52" rx="4" fill={W} opacity=".92" /><path fill="#0f766e" d="M90 22h20v4H90zM90 34h26v4H90zM90 46h16v4H90z" /><path fill="#e11d48" d="M126 22h10v4h-10zM122 34h14v4h-14zM128 46h8v4h-8z" /><path fill="#1e293b" opacity=".6" d="M90 57h46v2H90z" /></>,
  slides: <><rect x="14" y="16" width="52" height="50" rx="3" fill={D} opacity=".6" /><path fill={W} opacity=".75" d="M20 23h26v4H20zM20 33h38v2.500H20zM20 39h32v2.500H20zM20 45h36v2.500H20z" /><rect className="a-blink" x="20" y="52" width="2" height="7" fill={Y} /><path fill="none" stroke={W} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" d="M70 41h9m-4-4 4 4-4 4" /><rect x="84" y="20" width="64" height="40" rx="3" fill={W} opacity=".95" /><path fill="#1e2a4a" d="M91 28h34v6H91z" /><path fill="#e11d48" d="M91 41h3v3h-3zM91 48h3v3h-3z" /><path fill="#64748b" d="M97 41h26v3H97zM97 48h20v3H97z" /><path fill="#fda4af" d="m128 54 8-11 8 11z" /></>,
  dashboard: <><rect x="16" y="12" width="128" height="68" rx="5" fill={D} opacity=".55" /><path fill={W} opacity=".3" d="M24 20h32v14H24zM64 20h32v14H64zM104 20h32v14h-32z" /><path fill="#5eead4" d="M24 62h8v12h-8zM36 54h8v20h-8zM48 58h8v16h-8z" /><path fill="none" stroke={Y} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" d="m66 68 14-12 12 5 16-16 12 6 14-10" /></>,
  react: <>{rows(4, (j) => rows(9, (i) => <rect x={29 + i * 11.5} y={18 + j * 11.5} width="9" height="9" rx="2.5" fill={W} opacity={[0.95, 0.2, 0.6, 0.95, 0.4][(i * 2 + j * 3) % 5]} />))}</>,
  'react-native': <><rect x="58" y="6" width="44" height="80" rx="7" fill={D} /><path fill={W} opacity=".9" d="M64 14h20v4H64z" />{rows(4, (i) => <><rect x="64" y={24 + i * 13} width="32" height="10" rx="2.5" fill={W} opacity=".2" /><circle cx="70" cy={29 + i * 13} r="2.5" fill="#61dafb" /></>)}</>,
  todo: <>{rows(3, (i) => <><rect x="34" y={14 + i * 19} width="92" height="14" rx="4" fill={W} opacity=".92" /><rect x="50" y={19.5 + i * 19} width={[50, 62, 40][i]} height="3" fill="#7c2d12" opacity=".6" /><path fill="none" stroke="#c2410c" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d={i < 2 ? `m39 ${21 + i * 19} 2.5 2.5 4-5` : `M39 ${17.5 + i * 19}h5.5v5.5h-5.5z`} /></>)}</>,
  three: <><g fill={W} opacity=".6"><circle cx="22" cy="18" r="1" /><circle cx="44" cy="60" r="1.2" /><circle cx="134" cy="56" r="1" /><circle cx="118" cy="14" r="1.2" /></g><path fill="#22d3ee" d="m80 18 19 11v22L80 62 61 51V29z" /><path fill={D} opacity=".25" d="M80 40 99 29v22L80 62z" /><path fill={W} opacity=".3" d="m80 18 19 11-19 11-19-11z" /><ellipse cx="80" cy="40" rx="40" ry="11" fill="none" stroke={W} opacity=".35" /><circle className="a-orbit" cx="120" cy="40" r="4" fill={Y} /></>,
  python: <path fill="none" stroke={D} strokeWidth="3.5" strokeLinecap="square" d="M48 14h64v52H48zM60 14v14M60 40v14h14M74 28v12M74 28h14v26M100 28v14H88M100 54v12" />,
  modules: <><path stroke={W} strokeWidth="2" opacity=".7" fill="none" d="M56 40h16M92 28h8v-6h8M92 52h8v6h8" /><g fill={W}><rect x="28" y="28" width="28" height="24" rx="4" opacity=".95" /><rect x="70" y="22" width="24" height="36" rx="4" opacity=".7" /><rect x="108" y="12" width="26" height="22" rx="4" opacity=".5" /><rect x="108" y="46" width="26" height="22" rx="4" opacity=".5" /></g></>,
  wasi: <><rect x="34" y="14" width="92" height="66" rx="6" fill={D} opacity=".85" /><path fill="none" stroke="#a3e635" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" d="m44 26 7 6-7 6" /><path fill={W} opacity=".7" d="M58 34h22v3H58zM44 48h50v3H44zM44 57h36v3H44z" /><rect className="a-blink" x="84" y="30" width="5" height="8" fill="#a3e635" /></>,
  gamebuilds: <><path fill={W} opacity=".9" d="m52 20 18 10v20L52 60 34 50V30z" /><path fill={D} opacity=".25" d="M52 40 70 30v20L52 60z" /><path fill={D} d="M94 18h38v44h-6v4h-26v-4h-6z" /><path fill={W} opacity=".8" d="M101 25h24v20h-24z" /><path fill="#e11d48" d="m109 29 9 6-9 6z" /></>,
  nes: <><rect x="48" y="7" width="64" height="50" rx="5" fill={D} /><path fill={D} d="M70 57h20v5h12v4H58v-4h12z" />{['#f87171', '#fbbf24', '#4ade80', '#38bdf8'].map((c, i) => <rect key={c} x={54 + i * 13} y="12" width="13" height="40" fill={c} />)}<g className="a-hop">{hero(73, 28)}</g></>,
  gba: machine('wide', '#6d28d9'), 'make-gba': machine('wide', '#4338ca'), 'make-gbc': machine('tall', '#65a30d'), 'make-nds': machine('two', '#0284c7'),
  'make-nes': machine('tv', '#b91c1c'), 'make-sms': machine('tv', '#0369a1'), 'make-a26': machine('tv', '#9a3412')
};
export function TemplateArt({ id, name, art }: { id: string; name: string; art: string }) {
  return (
    <span className="tpl-art" style={{ background: art }} aria-hidden="true">
      <svg viewBox="0 0 160 80" preserveAspectRatio="xMidYMid slice" focusable="false">{SCENES[id] || <path fill={W} opacity=".8" d={cover(name).cells.map(([x, y]) => `M${60 + x * 8} ${20 + y * 8}h8v8h-8z`).join('')} />}</svg>
    </span>
  );
}
