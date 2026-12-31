'use client';
/* Safe rendering of model text: fenced code, paragraphs, lists, `code` and **bold**.
   Builds React elements only (never innerHTML), because replies are untrusted. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';


/** Draws a [label](address). Only given where the addresses were checked first (lib/research/scout.ts): in other replies links stay text. */
export type DrawLink = (label: string, url: string, key: string) => ReactNode;
function inline(s: string, key: string, link?: DrawLink): ReactNode[] {
  const out: ReactNode[] = [];
  const re = link ? /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\))/g : /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const t = m[0];
    const a = t[0] === '[' ? /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t) : null;
    out.push(a ? link!(a[1].replace(/\*\*/g, ''), a[2], key + i++) : t[0] === '`' ? <code key={key + i++}>{t.slice(1, -1)}</code> : <strong key={key + i++}>{inline(t.slice(2, -2), key + 'b' + i, link)}</strong>);
    last = m.index + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

/** A code block with a copy button. Where the browser refuses the clipboard, the code is selected instead. */
function Code({ text }: { text: string }) {
  const [state, setState] = useState(''), pre = useRef<HTMLPreElement>(null);
  useEffect(() => { if (!state) return; const t = setTimeout(() => setState(''), 2500); return () => clearTimeout(t); }, [state]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setState('Copied'); }
    catch { const s = getSelection(); if (pre.current && s) s.selectAllChildren(pre.current); setState('Selected, copy it now'); }
  };
  return (
    <div className="rt-block">
      <pre ref={pre} className="rt-code">{text}</pre>
      <button type="button" className="rt-copy" onClick={() => void copy()} aria-label="Copy code"><Icon name="copy" size={14} /><span role="status">{state || 'Copy'}</span></button>
    </div>
  );
}

export function RichText({ text, link }: { text: string; link?: DrawLink }) {
  const blocks: ReactNode[] = [];
  const parts = text.split(/```[\w.+-]*\n?/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) { blocks.push(<Code key={'c' + i} text={part.replace(/\n$/, '')} />); return; }
    part.split(/\n{2,}/).forEach((para, j) => {
      const p = para.trim(); if (!p) return;
      const lines = p.split('\n');
      if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
        blocks.push(<ul key={i + '-' + j}>{lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''), i + '-' + j + '-' + k, link)}</li>)}</ul>);
      } else if (/^#{1,4}\s/.test(p)) blocks.push(<p key={i + '-' + j}><strong>{inline(p.replace(/^#+\s*/, '').replace(/\*\*/g, ''), i + '-' + j, link)}</strong></p>);
      else blocks.push(<p key={i + '-' + j}>{lines.flatMap((l, k) => (k ? [<br key={'br' + k} />, ...inline(l, i + '-' + j + '-' + k, link)] : inline(l, i + '-' + j + '-' + k, link)))}</p>);
    });
  });
  return <div className="rich">{blocks}</div>;
}
