// Models mix up argument names: "file" for "rom", "q" for "query". A name a tool does not know goes to the one free
// argument with the same meaning, so a small slip does not cost a turn. Unclear cases stay as they are and get reported.
import type { Tool } from './types';

const SAME = [
  ['file', 'rom', 'game', 'path', 'filename', 'game_file', 'rom_path', 'a'], ['image', 'picture', 'file', 'path', 'src'], ['other', 'b', 'second', 'modified', 'compare_to'], ['path', 'output', 'out', 'save_to', 'dest', 'filename', 'file'],
  ['query', 'text', 'search', 'q', 'words', 'term', 'pattern', 'keyword', 'keywords'], ['find', 'search', 'contains', 'match', 'query'], ['script', 'steps', 'inputs', 'input', 'actions', 'buttons'],
  ['name', 'names', 'id', 'song', 'sprite', 'sprites'], ['id', 'doc', 'document', 'guide', 'topic', 'name'], ['game', 'genre', 'example', 'kind', 'type', 'id', 'name'], ['title', 'name', 'game_title'],
  ['system', 'console', 'platform', 'sys', 'format'], ['format', 'system', 'console', 'type'], ['at', 'offset', 'address', 'addr', 'location'], ['to', 'bytes', 'new', 'value', 'replacement'], ['count', 'limit', 'max', 'n', 'length'],
  ['from', 'start', 'line', 'start_line'], ['to', 'end', 'end_line'], ['section', 'heading', 'part'], ['step', 'action', 'command', 'mode']
];
/** The declared argument that `key` means, or null. `taken` holds the names that already have a value. */
export function argName(tool: Pick<Tool, 'args'>, key: string, taken: ReadonlySet<string>): string | null {
  if (key in tool.args) return key;
  const k = key.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toLowerCase(); if (k in tool.args) return taken.has(k) ? null : k;
  const hits = new Set(SAME.filter((g) => g.includes(k)).flat().filter((n) => n in tool.args && !taken.has(n)));
  return hits.size === 1 ? [...hits][0] : null;
}
export function fitArgs(tool: Pick<Tool, 'args'>, args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}, taken = new Set(Object.keys(args).filter((k) => k in tool.args));
  for (const [k, v] of Object.entries(args)) { const n = argName(tool, k, taken) ?? k; out[n] = v; taken.add(n); }
  return out;
}
