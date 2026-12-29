/* Pure helpers for replies that arrive in pieces: event lines, thinking mixed into the answer, and a reply that is
   fetched in several parts. */

/** Feeds raw text, calls back with the data of every complete `data:` line. */
export function sseLines(onData: (data: string) => void): { push(chunk: string): void; end(): void } {
  let buf = '';
  const line = (l: string) => { l = l.replace(/\r$/, ''); if (l.startsWith('data:')) onData(l.slice(5).trim()); };   // comments and event: lines carry nothing we need
  return {
    push(chunk) { buf += chunk; let nl: number; while ((nl = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, nl); buf = buf.slice(nl + 1); line(l); } },
    end() { if (buf) { const l = buf; buf = ''; line(l); } }
  };
}

const TAGS = ['<think>', '<thinking>', '</think>', '</thinking>', '</pf-file>', '</pf-edit>'];
const TAG = /<(\/?)think(?:ing)?>|<pf-(file|edit)\b[^>]*>|<\/pf-(?:file|edit)>/i;
/** Could this tail still become a tag we care about? Then it waits for the next piece. */
const pending = (t: string) => { const l = t.toLowerCase(); return TAGS.some((x) => x.startsWith(l)) || '<pf-file'.startsWith(l) || '<pf-edit'.startsWith(l) || (/^<pf-(file|edit)\b[^>]*$/.test(l) && l.length < 600); };

/** Separates <think>…</think> from the answer, however the text is cut into pieces. Inside a file block the tags are the
    file's own text. Thinking that is never closed stays thinking. */
export function thinkSplitter(onText: (t: string) => void, onReasoning: (t: string) => void, inFile = false): { push(t: string): void; end(): void; /** The answer without thinking. */ text(): string } {
  let buf = '', thinking = false, file = inFile, out = '', files = inFile, blank = false;
  const give = (t: string) => {
    if (!t) return;
    if (thinking) { onReasoning(t); return; }
    if (blank) { t = t.replace(/^\s+/, ''); if (!t) return; blank = false; }  // the empty lines models leave after </think>
    out += t; onText(t);
  };
  const run = (last: boolean) => {
    for (;;) {
      const m = TAG.exec(buf);
      if (!m) {
        const at = last ? -1 : buf.lastIndexOf('<'), keep = at >= 0 && pending(buf.slice(at)) ? at : buf.length;
        give(buf.slice(0, keep)); buf = buf.slice(keep); return;
      }
      const before = buf.slice(0, m.index), think = /think/i.test(m[0].slice(0, 7)); buf = buf.slice(m.index + m[0].length);
      give(before);
      if (think && !file) {
        if (!m[1]) thinking = true;
        else { if (!thinking && !files) out = ''; thinking = false; blank = !out; }       // a lone </think>: everything before it was thinking
      } else {
        if (!thinking) { if (m[2]) { file = true; files = true; } else if (!think) file = false; }
        give(m[0]);
      }
    }
  };
  return { push(t) { buf += t; run(false); }, end() { run(true); }, text: () => out };
}

/** The file block a cut-off reply stopped in, or null when it stopped between blocks. */
export function openBlock(text: string): { tag: string; kind: string; path: string; at: number } | null {
  const re = /<pf-(file|edit)\b[^>]*>/g; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const close = text.indexOf('</pf-' + m[1] + '>', re.lastIndex);
    if (close < 0) return { tag: m[0], kind: m[1], path: /path\s*=\s*["']([^"']*)/.exec(m[0])?.[1] || '', at: m.index };
    re.lastIndex = close;
  }
  return null;
}

/** What to say so a model goes on with a reply that stopped too early. */
export function continuePrompt(sofar: string): string {
  const b = openBlock(sofar);
  return 'Your reply was cut off. Go on from exactly where it stopped: no introduction, no repeats, no code fence.' +
    (b ? ` You are inside <${'pf-' + b.kind} path="${b.path}">: send only the rest of it, close it with </pf-${b.kind}>, then finish what is left.` : '') +
    '\nThe last characters were:\n' + sofar.slice(-160);
}

/** Joins two parts of one reply. Models often repeat the last line, or open the same block again: both are undone. */
export function stitch(a: string, b: string): string {
  if (!a || !b) return a + b;
  const open = openBlock(a);
  if (open) {
    const again = /^([\s\S]{0,300}?)(<pf-(file|edit)\b[^>]*>)/.exec(b);
    if (again && again[3] === open.kind && again[2].includes(open.path) && !again[1].includes('</pf-')) {
      const rest = b.slice(again[0].length), had = a.slice(open.at + open.tag.length), head = (s: string) => s.trimStart().slice(0, 60);
      if (head(had).length > 12 && head(rest).startsWith(head(had).slice(0, 40))) return a.slice(0, open.at) + b.slice(again[1].length);   // it started the file over
      b = had ? rest.replace(/^\r?\n/, '') : rest;
    }
  }
  // Brackets and rows of numbers repeat in honest code, so an overlap must hold some letters.
  const lap = (t: string, least: number) => { for (let k = Math.min(a.length, t.length, 4000); k >= least; k--) if (a.endsWith(t.slice(0, k)) && (t.slice(0, k).match(/[a-z_]/gi) || []).length >= 3) return k; return 0; };
  const line = a.slice(a.lastIndexOf('\n') + 1), k = lap(b, Math.max(3, Math.min(8, line.trim().length || 8)));
  if (k) return a + b.slice(k);
  const bare = b.replace(/^\s*(?:```[\w.+-]*[ \t]*)?\r?\n/, ''), j = bare === b ? 0 : lap(bare, 16);
  return j ? a + bare.slice(j) : a + b;
}
