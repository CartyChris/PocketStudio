// Text in, slides out. A slide is { title, lead, notes, columns: [html, html?] }. All text is made safe first.

const safe = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Only addresses that open a page or a mail are links. Anything else, like javascript:, stays text. */
const okLink = (u) => /^(https?:\/\/|mailto:|#)[^\s"]*$/i.test(u);

/** **bold**, *italic*, `code`, ==marked== and [links](address). */
export function inline(text) {
  const kept = [], keep = (html) => '\u0001' + (kept.push(html) - 1) + '\u0002';
  let s = text.replace(/[\u0001\u0002]/g, '').replace(/`([^`]+)`/g, (_, c) => keep('<code>' + safe(c) + '</code>'))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, u) => (okLink(u) ? keep('<a href="' + safe(u) + '" target="_blank" rel="noopener">' + safe(label) + '</a>') : all));
  s = safe(s).replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '<strong>$1</strong>').replace(/(^|[^\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, '$1<em>$2</em>').replace(/==(?=\S)(.+?)(?<=\S)==/g, '<mark>$1</mark>');
  return s.replace(/\u0001(\d+)\u0002/g, (_, n) => kept[n]);
}

/** Splits at lines that are only ---, but not inside a block of code. Also tells on which line each slide starts. */
export function split(text) {
  const out = [{ line: 0, lines: [] }]; let code = false;
  text.replace(/\r\n?/g, '\n').split('\n').forEach((l, i) => { if (/^\s*```/.test(l)) code = !code; if (!code && /^\s*-{3,}\s*$/.test(l)) out.push({ line: i + 1, lines: [] }); else out[out.length - 1].lines.push(l); });
  return out.filter((s, i) => i === 0 ? out.length === 1 || s.lines.some((l) => l.trim()) : true);
}

/** The lines of one column to HTML. picture(name) gives the address of a picture you added. */
function blocks(lines, picture) {
  const html = []; let i = 0;
  while (i < lines.length) {
    const l = lines[i]; let m;
    if (!l.trim()) { i++; continue; }
    if ((m = /^\s*```/.exec(l))) { const code = []; for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]); i++; html.push('<pre><code>' + safe(code.join('\n')) + '</code></pre>'); continue; }
    if ((m = /^(#{1,3})\s+(.+)/.exec(l))) { html.push('<h' + m[1].length + '>' + inline(m[2].trim()) + '</h' + m[1].length + '>'); i++; continue; }
    if ((m = /^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(l))) { const src = picture(m[2]); html.push(src ? '<figure><img src="' + safe(src) + '" alt="' + safe(m[1]) + '"></figure>' : '<p class="missing">Picture not found: ' + safe(m[2]) + '</p>'); i++; continue; }
    if (/^\s*>/.test(l)) { const q = []; for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(inline(lines[i].replace(/^\s*>\s?/, ''))); html.push('<blockquote>' + q.join('<br>') + '</blockquote>'); continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) { const items = []; for (; i < lines.length && (m = /^(\s*)([-*+]|\d+[.)])\s+(.*)/.exec(lines[i])); i++) items.push({ deep: Math.min(2, Math.floor(m[1].replace(/\t/g, '  ').length / 2)), numbered: /\d/.test(m[2]), later: m[2] === '+', text: m[3] }); html.push(list(items)); continue; }
    if (/^\s*\|.*\|\s*$/.test(l)) { const rows = []; for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) if (!/^[\s|:-]+$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => inline(c.trim()))); html.push('<table>' + rows.map((r, n) => '<tr>' + r.map((c) => (n ? '<td>' + c + '</td>' : '<th>' + c + '</th>')).join('') + '</tr>').join('') + '</table>'); continue; }
    const p = []; do p.push(inline(lines[i++].trim())); while (i < lines.length && lines[i].trim() && !/^\s*(#{1,3}\s|[-*+]\s|\d+[.)]\s|>|```|!\[|\|)/.test(lines[i])); html.push('<p>' + p.join('<br>') + '</p>');
  }
  return html.join('');
}
/** Nested lists. Points written with + appear one after the other. */
function list(items) {
  let html = '', depth = -1; const open = [];
  for (const it of items) {
    const deep = Math.min(it.deep, depth + 1);
    while (depth > deep) { html += '</li></' + open.pop() + '>'; depth--; }
    if (deep > depth) { const tag = it.numbered ? 'ol' : 'ul'; open.push(tag); html += '<' + tag + '>'; depth = deep; } else html += '</li>';
    html += '<li' + (it.later ? ' data-later' : '') + '>' + inline(it.text);
  }
  while (open.length) html += '</li></' + open.pop() + '>';
  return html;
}

export function parse(text, picture = (u) => (/^(https:\/\/|data:image\/)/i.test(u) ? u : '')) {
  return split(text).map(({ line, lines }) => {
    const notes = [], body = []; let code = false;
    for (const l of lines) { if (/^\s*```/.test(l)) code = !code; const m = !code && /^\s*Notes?:\s*(.*)/i.exec(l); if (m) notes.push(m[1]); else body.push(l); }
    // A line that is only ||| starts the second column. Headings above the first column belong to the whole slide.
    const cut = body.findIndex((l) => /^\s*\|\|\|\s*$/.test(l)), title = (body.find((l) => /^#{1,3}\s+\S/.test(l)) || '').replace(/^#+\s+/, '').trim();
    let head = '', columns;
    if (cut >= 0) { const first = body.slice(0, cut), n = first.findIndex((l) => l.trim()); if (n >= 0 && /^#{1,2}\s/.test(first[n])) head = blocks(first.splice(0, n + 1), picture); columns = [blocks(first, picture), blocks(body.slice(cut + 1), picture)]; }
    else columns = [blocks(body, picture)];
    const real = body.filter((l) => l.trim()), lead = cut < 0 && real.length > 0 && real.length <= 3 && /^#\s/.test(real[0]) && real.slice(1).every((l) => !/^\s*([-*+>|]|\d+[.)]|```|!\[)/.test(l));
    return { line, title: title || (real[0] || '').trim().slice(0, 60), lead, notes: notes.join('\n'), head, columns };
  });
}
/** One slide as HTML, the same on the screen, on paper and in the file. */
export const slideHtml = (s, n, count, size = 1) => '<div class="frame"><section class="slide' + (s.lead ? ' lead' : '') + (s.columns.length > 1 ? ' two' : '') + '"' + (size === 1 ? '' : ' style="--fit:' + size + '"') + '><div class="body">' + s.head + (s.columns.length > 1 ? '<div class="cols">' + s.columns.map((c) => '<div>' + c + '</div>').join('') + '</div>' : s.columns[0]) + '</div><span class="page">' + (n + 1) + ' / ' + count + '</span></section></div>';
