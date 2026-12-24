/* Safe rendering of model text: fenced code, paragraphs, lists, `code` and **bold**.
   Builds React elements only (never innerHTML), because replies are untrusted. */
import type { ReactNode } from 'react';

function inline(s: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const t = m[0];
    out.push(t[0] === '`' ? <code key={key + i++}>{t.slice(1, -1)}</code> : <strong key={key + i++}>{t.slice(2, -2)}</strong>);
    last = m.index + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const parts = text.split(/```[\w.+-]*\n?/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) { blocks.push(<pre key={'c' + i} className="rt-code">{part.replace(/\n$/, '')}</pre>); return; }
    part.split(/\n{2,}/).forEach((para, j) => {
      const p = para.trim(); if (!p) return;
      const lines = p.split('\n');
      if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
        blocks.push(<ul key={i + '-' + j}>{lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''), i + '-' + j + '-' + k)}</li>)}</ul>);
      } else if (/^#{1,4}\s/.test(p)) blocks.push(<p key={i + '-' + j}><strong>{p.replace(/^#+\s*/, '')}</strong></p>);
      else blocks.push(<p key={i + '-' + j}>{lines.flatMap((l, k) => (k ? [<br key={'br' + k} />, ...inline(l, i + '-' + j + '-' + k)] : inline(l, i + '-' + j + '-' + k)))}</p>);
    });
  });
  return <div className="rich">{blocks}</div>;
}
