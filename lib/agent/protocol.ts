// The agent's side of the conversation, as text: many models (and Claude inside an artifact) have no native tool calls.
// A reply is prose plus blocks: <pf-call>, <pf-plan>, <pf-done> and the file blocks of lib/ai/protocol.ts, which stay
// raw text so code never has to be JSON-escaped. The parser forgives what models really get wrong and explains the rest.
import { parseReply as parseFileBlocks, type Op } from '../ai/protocol';

export interface Call { tool: string; args: Record<string, unknown> }
export interface PlanItem { text: string; done: boolean }
export interface AgentReply {
  prose: string; calls: Call[]; ops: Op[]; plan: PlanItem[] | null;
  /** The summary inside <pf-done>, or null when the model wants to go on. */
  done: string | null;
  /** What could not be understood, worded for the model. */
  errors: string[];
  /** The reply stopped in the middle of a block. */
  cut: boolean;
}

const unfence = (s: string) => { const m = /^\s*```[\w.+-]*[ \t]*\r?\n?([\s\S]*?)(?:\r?\n?```\s*)?$/.exec(s); return m && s.trimStart().startsWith('```') ? m[1] : s; };

/** JSON as models write it: single or curly quotes, bare keys, comments, trailing commas, hex numbers, True/None, a missing end. */
export function looseJson(src: string): unknown {
  let i = 0;
  const bad = (what: string): never => { throw new Error(what + ' near "' + src.slice(Math.max(0, i - 12), i + 18).replace(/\s+/g, ' ') + '"'); };
  const ws = () => { for (;;) { const m = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(src.slice(i, i + 4000)); if (!m) return; i += m[0].length; } };
  const CLOSE: Record<string, string> = { '"': '"', "'": "'", '`': '`', '“': '”', '‘': '’' };
  const ESC: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };
  const str = (): string => {
    const q = CLOSE[src[i++]]; let s = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] !== '\\') { s += src[i++]; continue; }
      const c = src[i + 1];
      if (c === 'u' && /^[0-9a-f]{4}$/i.test(src.slice(i + 2, i + 6))) { s += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16)); i += 6; }
      else { s += ESC[c] ?? c ?? ''; i += 2; }
    }
    i++; return s;
  };
  const value = (depth: number): unknown => {
    ws();
    if (depth > 60) bad('too deeply nested');
    const c = src[i];
    if (c === undefined) return bad('the JSON ends too early');
    if (c === '{') {
      const o: Record<string, unknown> = {}; i++;
      for (;;) {
        ws();
        if (i >= src.length) return o;
        if (src[i] === '}') { i++; return o; }
        if (src[i] === ',') { i++; continue; }
        let k: string;
        if (CLOSE[src[i]]) k = str(); else { const m = /^[\w$.-]+/.exec(src.slice(i, i + 200)); if (!m) return bad('expected a name'); k = m[0]; i += k.length; }
        ws(); if (src[i] !== ':' && src[i] !== '=') bad('expected ":" after "' + k + '"');
        i++; const v = value(depth + 1);
        if (k !== '__proto__') o[k] = v;
      }
    }
    if (c === '[') {
      const a: unknown[] = []; i++;
      for (;;) {
        ws();
        if (i >= src.length) return a;
        if (src[i] === ']') { i++; return a; }
        if (src[i] === ',') { i++; continue; }
        a.push(value(depth + 1));
      }
    }
    if (CLOSE[c]) return str();
    const m = /^[^\s,}\]:]+/.exec(src.slice(i, i + 400)); if (!m) return bad('unexpected "' + c + '"');
    i += m[0].length;
    if (/^(true|True)$/.test(m[0])) return true;
    if (/^(false|False)$/.test(m[0])) return false;
    if (/^(null|None|undefined)$/.test(m[0])) return null;
    if (/^[-+]?(0x[0-9a-f]+|\d*\.?\d+(e[-+]?\d+)?)$/i.test(m[0])) return m[0][0] === '-' ? -Number(m[0].slice(1)) : Number(m[0].replace(/^\+/, ''));
    return m[0];
  };
  return value(0);
}

function parseArgs(raw: string): Record<string, unknown> {
  const s = unfence(raw).trim();
  if (!s) return {};
  let v: unknown;
  try { v = JSON.parse(s); } catch { const at = s.search(/[{[]/); v = looseJson(at > 0 ? s.slice(at) : s); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('the arguments must be one JSON object like {"path":"main.c"}');
  return v as Record<string, unknown>;
}

const attrs = (s: string) => { const o: Record<string, string> = {}; for (const m of s.matchAll(/([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) o[m[1]] = m[2] ?? m[3] ?? m[4]; return o; };

export function parsePlan(raw: string): PlanItem[] {
  return unfence(raw).split('\n').map((l) => /^\s*(?:[-*•]|\d+[.)])?\s*(?:\[\s*([xX✓✔ ]?)\s*\]\s*)?(.+?)\s*$/.exec(l)).filter((m): m is RegExpExecArray => !!m && !!m[2])
    .map((m) => ({ text: m[2].slice(0, 200), done: /[xX✓✔]/.test(m[1] || '') })).slice(0, 30);
}
export const planText = (p: PlanItem[]): string => p.map((i) => `[${i.done ? 'x' : ' '}] ${i.text}`).join('\n');

/** Calls as some models were trained to write them (Qwen, Hermes, Llama, Claude), turned into <pf-call>. */
function dialects(text: string): string {
  const call = (name: string, args: string) => `<pf-call tool="${name.replace(/["<>\s]/g, '')}">${args}</pf-call>`;
  const values = (body: string, re: RegExp) => JSON.stringify(Object.fromEntries([...body.matchAll(re)].map((m) => [m[1], plainValue(m[2])])));
  const fix = (s: string) => s
    .replace(/<tool_call>\s*(\{[\s\S]*?\})\s*(?:<\/tool_call>|$)/g, (m, j) => (/"name"/.test(j) ? `<pf-call>${j}</pf-call>` : m))
    .replace(/<function=([\w.-]+)>([\s\S]*?)(?:<\/function>|$)/g, (_m, n, b) => call(n, values(b, /<parameter=([\w.-]+)>\n?([\s\S]*?)\n?(?:<\/parameter>|$)/g)))
    .replace(/<invoke\s+name=["']([\w.-]+)["']\s*>([\s\S]*?)(?:<\/invoke>|$)/g, (_m, n, b) => call(n, values(b, /<parameter\s+name=["']([\w.-]+)["'][^>]*>\n?([\s\S]*?)\n?(?:<\/parameter>|$)/g)))
    .replace(/<\/?(?:tool_call|function_calls|tool_calls)>/g, '');
  // What stands in a file or in a normal call is left alone.
  return text.split(/(<pf-(?:file|edit)\b[^>]*>[\s\S]*?(?:<\/pf-(?:file|edit)>|$)|<pf-call\b[^>]*>[\s\S]*?(?:<\/pf-call>|$))/).map((s, i) => (i % 2 ? s : fix(s))).join('');
}
const plainValue = (v: string): unknown => { const s = v.trim(); if (/^(?:-?\d+(?:\.\d+)?|true|false|null|[[{][\s\S]*[\]}])$/.test(s)) { try { return JSON.parse(s); } catch { /* text after all */ } } return v; };

/** Reads one whole reply. Blocks are found in order, so a <pf-call> quoted inside a file stays part of that file. */
export function parseAgentReply(text: string): AgentReply {
  const out: AgentReply = { prose: '', calls: [], ops: [], plan: null, done: null, errors: [], cut: false };
  // Thinking that leaks into the answer is not part of it.
  text = dialects(text.replace(/^\s*<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/, ''));
  const re = /<pf-(call|file|edit|delete|plan|done)\b((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.prose += text.slice(last, m.index);
    const kind = m[1], start = m.index + m[0].length, closeTag = '</pf-' + kind + '>';
    let end = start, next = start;
    if (!m[3]) {
      const close = text.indexOf(closeTag, start);
      if (close >= 0) { end = close; next = close + closeTag.length; }
      else if (kind === 'delete') { /* <pf-delete path="x"> without a slash */ }
      else if (kind === 'file' || kind === 'edit') { end = next = text.length; out.cut = true; }
      else { const n = text.slice(start).search(/<\/?pf-/); end = next = n < 0 ? text.length : start + n; if (n < 0 && kind === 'call') out.cut = true; }
    }
    const inner = text.slice(start, end);
    if (kind === 'file' || kind === 'edit' || kind === 'delete') {
      const block = parseFileBlocks(text.slice(m.index, next)).ops[0];
      if (!block) out.errors.push(`A <pf-${kind}> block has no usable path. Write <pf-${kind} path="main.c">.`);
      else if (!block.done) out.errors.push(`Your reply was cut off inside <pf-${kind} path="${block.path}">, so nothing of that block was saved. Send it again; for a long file, send a shorter first version and add the rest with <pf-edit>.`);
      else if (block.kind === 'edit' && !block.blocks.length) out.errors.push(`<pf-edit path="${block.path}"> has no SEARCH/REPLACE part. Use <<<<<<< SEARCH, =======, >>>>>>> REPLACE on their own lines.`);
      else out.ops.push(block);
    } else if (kind === 'plan') out.plan = parsePlan(inner);
    else if (kind === 'done') out.done = inner.trim();
    else {
      const { tool: named, name, ...rest } = attrs(m[2]);
      try {
        const body = parseArgs(inner);
        let tool = named || name, args: Record<string, unknown> = { ...rest, ...body };
        if (!tool && typeof (body.tool ?? body.name) === 'string') {              // {"tool":"files.read","args":{…}}
          tool = String(body.tool ?? body.name);
          const nested = body.args ?? body.arguments ?? body.input;
          if (nested && typeof nested === 'object') args = nested as Record<string, unknown>; else { args = { ...args }; delete args.tool; delete args.name; }
        }
        if (!tool) out.errors.push('A <pf-call> names no tool. Write <pf-call tool="files.read">{"path":"main.c"}</pf-call>.');
        else { out.calls.push({ tool: tool.trim(), args }); if (body && inner.trim()) out.cut = false; }
      } catch (e) { out.errors.push(`The arguments of <pf-call tool="${named || name || '?'}"> are not valid JSON: ${(e as Error).message}. Send that call again.`); }
    }
    last = next; re.lastIndex = next;
  }
  out.prose = (out.prose + text.slice(last)).replace(/<\/?pf-[a-z]*[^>]*>?/g, '').replace(/```\w*\s*```/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return out;
}
