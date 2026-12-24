// PocketStudio's game tools for a terminal: the same tools the in-app AI works with, as commands and as an MCP server, so
// Claude Code, Codex, Gemini CLI, OpenCode and others can build, play, look at, mod and port games. One file, Node 20 or
// newer, no packages. Compilers, emulators and example games come from the studio on first use and are kept in a cache.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { gunzipSync, inflateSync } from 'node:zlib';
import { argName, fitArgs } from '../lib/agent/args';
import { lastBuild, projectTools } from '../lib/agent/tools-project';
import { exampleTools } from '../lib/agent/tools-examples';
import { studioTools } from '../lib/agent/tools-studio';
import { pngUrl } from '../lib/agent/memory-fs';
import type { Tool, ToolContext, ToolResult } from '../lib/agent/types';
import { assetTools } from '../lib/assets/tools';
import { applyMod, findMod, parseMod } from '../lib/emu/mods';
import { buildRom } from '../lib/forge/index';
import { buildKit } from '../lib/forge/kits';
import type { KitHost, Pack as SdkPack, Tool as Compiler } from '../lib/forge/tool-runner';
import { KB, kbIndex } from '../lib/kb/index';
import { kbTools } from '../lib/kb/tools';
import { Machine } from '../lib/pocketcore/runtime';
import { coreSystemForFile } from '../lib/pocketcore/systems';
import { buildSingleHtml } from '../lib/porter/single';
import { romTools } from '../lib/romtools/tools';
import { filesFromPack, type Pack } from '../lib/studio/starters';
import type { SysId } from '../lib/wasm/romlab';
import { guide } from './guide';

declare const POCKET_VERSION: string;
const SELF = fileURLToPath(import.meta.url), VERSION = typeof POCKET_VERSION === 'string' ? POCKET_VERSION : 'dev', NON_COMMERCIAL = ['genesis', 'snes9x'];
const say = (t: string) => process.stdout.write(t.endsWith('\n') ? t : t + '\n'), warn = (t: string) => process.stderr.write(t + '\n');

/* ----- where the compilers and emulators come from: a folder, or the studio's address with a disk cache ----- */
let base = process.env.POCKET_BASE || '';
if (!base) for (const f of [join(dirname(SELF), 'config.json'), join(process.cwd(), '.pocket', 'config.json')]) { try { base = String(JSON.parse(readFileSync(f, 'utf8')).base || ''); if (base) break; } catch { /* not there */ } }
if (!base && existsSync(join(dirname(SELF), '..', 'cores'))) base = join(dirname(SELF), '..');               // run from vendor/pocket itself
const CACHE = join(process.env.POCKET_CACHE || join(homedir(), '.cache', 'pocketstudio'), VERSION);
const got = new Map<string, Promise<Uint8Array>>();
function vendor(name: string): Promise<Uint8Array> {
  let p = got.get(name); if (p) return p;
  p = (async () => {
    if (!base) throw new Error('The studio\'s address is not known. Set POCKET_BASE to https://<your studio>/vendor/ or to a folder with those files.');
    if (!/^https?:/.test(base)) return new Uint8Array(readFileSync(join(base, name)));
    const disk = join(CACHE, name); if (existsSync(disk)) return new Uint8Array(readFileSync(disk));
    const url = base.replace(/\/?$/, '/') + name, r = await fetch(url).catch((e: Error) => { throw new Error(`Could not reach ${url}: ${e.message}`); });
    if (r.status === 401 || r.status === 403 || /text\/html/.test(r.headers.get('content-type') || '')) throw new Error(`${url} asks for a sign-in. Turn off Deployment Protection for the studio, or set POCKET_BASE to a folder with its vendor files.`);
    if (!r.ok) throw new Error(`${url} answered ${r.status}.`);
    const d = new Uint8Array(await r.arrayBuffer()); mkdirSync(dirname(disk), { recursive: true }); const tmp = disk + '.' + process.pid; writeFileSync(tmp, d); renameSync(tmp, disk); return d;
  })();
  p.catch(() => got.delete(name)); got.set(name, p); return p;
}
const unzip = async (name: string) => { const d = await vendor(name); return d[0] === 0x1f && d[1] === 0x8b ? new Uint8Array(gunzipSync(d)) : d; };
const text = (d: Uint8Array) => new TextDecoder().decode(d), once = new Map<string, Promise<unknown>>();
const keep = <T>(key: string, make: () => Promise<T>): Promise<T> => { let p = once.get(key) as Promise<T> | undefined; if (!p) { p = make(); p.catch(() => once.delete(key)); once.set(key, p); } return p; };

const kits: KitHost = {
  cache: new Map(),
  tool: (n) => keep('tool:' + n, async (): Promise<Compiler> => {
    const [glue, wasm] = await Promise.all([vendor('kits/' + n + '.js'), unzip('kits/' + n + '.data')]);
    return { factory: (await import('data:text/javascript;base64,' + Buffer.from(text(glue).replaceAll('import.meta.url', '"file:///tool.js"')).toString('base64'))).default, module: await WebAssembly.compile(wasm as BufferSource) };
  }),
  pack: (n) => keep('pack:' + n, async () => JSON.parse(text(await unzip('kits/' + n + '.sdk.data'))) as SdkPack)
};
const forgeFile = async (name: string): Promise<Uint8Array> => {
  if (!name.endsWith('.o')) return vendor('forge/' + name);
  const all = await keep('runtime', async () => JSON.parse(text(await vendor('forge/runtime.json'))) as Record<string, string>);
  if (!all[name]) throw new Error('The toolchain file ' + name + ' is missing.'); return new Uint8Array(Buffer.from(all[name], 'base64'));
};
const coreBytes = (id: string) => unzip('cores/' + id + '.data');
const starters = (s: string) => keep('starters:' + s, async () => JSON.parse(text(await unzip('starters/' + s + '.data'))) as Pack);

/* ----- the project on disk ----- */
const SKIP = new Set(['node_modules', '.git', '.pocket', '.next', '.cache', '__pycache__', '.venv', 'venv', 'target', '.vercel', '.claude', '.codex', '.gemini']), MAX = 64 << 20;
/** Text, or null for binary data: no zero bytes, valid UTF-8. */
function asText(d: Buffer): string | null { if (d.subarray(0, 8192).includes(0)) return null; try { return new TextDecoder('utf-8', { fatal: true }).decode(d); } catch { return null; } }
function diskContext(root: string): ToolContext & Record<string, unknown> {
  const at = (p: string) => { const f = resolve(root, p.replace(/^\/+/, '')); if (f !== root && !f.startsWith(root + sep)) throw new Error('"' + p + '" is outside the project.'); return f; };
  const list = () => { const out: string[] = []; const walk = (d: string, pre: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(join(d, e.name), pre + e.name + '/'); } else if (e.isFile() && out.length < 20000) out.push(pre + e.name); } }; walk(root, ''); return out.sort(); };
  const raw = (p: string) => { const f = at(p); return existsSync(f) && statSync(f).isFile() && statSync(f).size <= MAX ? readFileSync(f) : null; };
  const ctx: ToolContext & Record<string, unknown> = {
    list, png: pngUrl,
    readText: (p) => { const d = raw(p); return d ? asText(d) : null; },
    readBytes: async (p) => { const d = raw(p); return d ? new Uint8Array(d) : null; },
    write: async (p, d) => { const f = at(p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, d); },
    remove: async (p) => { rmSync(at(p), { force: true }); },
    async machine(rom, file) {
      const system = coreSystemForFile(file, rom); if (!system) throw new Error('PocketCore cannot play "' + file + '". Nintendo DS, N64 and disc games run in the studio\'s Preview instead.');
      const machine = await Machine.create(await keep('core:' + system.core, async () => WebAssembly.compile((await coreBytes(system.core)) as BufferSource)), { options: system.options, ramBase: system.ramBase }); machine.load(rom, file); return { machine, system };
    },
    forge: (files: Map<string, string | Uint8Array>) => buildRom(files, forgeFile, (p) => buildKit(p, kits)),
    examples: { index: async () => JSON.parse(text(await vendor('starters/index.json'))), files: async (s: string, g: string, t?: string) => filesFromPack(await starters(s), s, g, t), docs: async (s: string) => (await starters(s)).docs || {} },
    image: async (p: string, max: [number, number] = [256, 256]) => { const d = raw(p); if (!d) throw new Error('No picture at ' + p + '.'); return shrink(decodePng(d), max); },
    studio: { port: (title?: string) => port(ctx, title) }
  };
  return ctx;
}

/** The HTML port for a project on disk: build or find the game, apply its mod, pack it with emulator and player. */
async function port(ctx: ToolContext, title?: string): Promise<{ path: string; bytes: number; note: string; system: string }> {
  let game: { file: string; rom: Uint8Array };
  if (ctx.list().includes('rom.json')) {
    const b = await projectTools.find((t) => t.name === 'project.build')!.run({}, ctx); if (b.ok === false) throw new Error(b.text);
    game = lastBuild(ctx)!; title ||= String(JSON.parse(ctx.readText('rom.json')!).title || '') || undefined;
  } else {
    const games = ctx.list().filter((p) => coreSystemForFile(p) && !p.startsWith('exports/')); if (games.length !== 1) throw new Error(games.length ? 'There are several games here (' + games.slice(0, 8).join(', ') + '). Keep the one to port, or run this in a folder of its own.' : 'There is no game here.');
    game = { file: games[0], rom: (await ctx.readBytes(games[0]))! };
  }
  const sys = coreSystemForFile(game.file, game.rom); if (!sys) throw new Error('This system needs the bigger emulator that only the studio packs: use Preview > HTML there.');
  let note = ''; const all: Record<string, string> = {}; for (const p of ctx.list()) if (/\.mod\.json$/i.test(p)) { const t = ctx.readText(p); if (t !== null) all[p] = t; }
  const m = findMod(all, game.file); if (m) { const { mod, error } = parseMod(all[m]); if (!mod) throw new Error(m + ': ' + error); if (mod.enabled !== false) { const r = applyMod(game.rom, mod, sys.id as SysId); if (r.errors.length) throw new Error(m + ': ' + r.errors[0]); game = { ...game, rom: r.bytes }; note = ' ' + m + ' is applied.'; } }
  const [core, player, licence] = await Promise.all([coreBytes(sys.core), vendor('cores/player.js'), vendor('cores/' + sys.core + '.license.txt')]), name = title || game.file.split('/').pop()!.replace(/\.[^.]+$/, '');
  const out = await buildSingleHtml({ title: name, system: sys.id, rom: game.rom, romName: game.file.split('/').pop()!, core, player: text(player), licence: text(licence) }), path = 'exports/' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game') + '.html';
  await ctx.write(path, out.html);
  return { path, bytes: out.bytes, system: sys.name, note: `One HTML file, ${(out.bytes / 1048576).toFixed(1)} MB: works offline, on phones and on any web host.${note}` + (NON_COMMERCIAL.includes(sys.core) ? ` The ${sys.name} emulator inside is free for personal use only: this HTML file may not be sold.` : '') };
}

/* ----- PNG, read by hand: 8 bits a channel (grey, RGB, palette, alpha) and 1/2/4-bit palettes, not interlaced ----- */
interface Pixels { w: number; h: number; rgba: Uint8ClampedArray }
function decodePng(d: Buffer): Pixels {
  if (d.readUInt32BE(0) !== 0x89504e47) throw new Error('Only PNG pictures can be read here. Convert it first (for example with ImageMagick), or use the studio.');
  const w = d.readUInt32BE(16), h = d.readUInt32BE(20), depth = d[24], type = d[25]; if (d[28] || depth > 8 || w * h > 1 << 26) throw new Error('This PNG is interlaced, has 16-bit colour or is too large. Save it as a plain 8-bit PNG.');
  let pal: Buffer | null = null, clear: Buffer | null = null; const parts: Buffer[] = [];
  for (let i = 8; i < d.length;) { const n = d.readUInt32BE(i), k = d.toString('latin1', i + 4, i + 8), b = d.subarray(i + 8, i + 8 + n); if (k === 'PLTE') pal = b; else if (k === 'tRNS') clear = b; else if (k === 'IDAT') parts.push(b); i += 12 + n; }
  const ch = [1, 0, 3, 1, 2, 0, 4][type], line = Math.ceil((w * ch * depth) / 8), bpp = Math.max(1, (ch * depth) >> 3), z = inflateSync(Buffer.concat(parts)), rows = Buffer.alloc(line * h), rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = z[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const a = x >= bpp ? rows[y * line + x - bpp] : 0, b = y ? rows[(y - 1) * line + x] : 0, c = x >= bpp && y ? rows[(y - 1) * line + x - bpp] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      rows[y * line + x] = z[y * (line + 1) + 1 + x] + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0);
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, s = y * line + ((x * ch * depth) >> 3), v = depth < 8 ? (rows[s] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1) : rows[s];
      if (type === 3) { rgba[o] = pal![v * 3]; rgba[o + 1] = pal![v * 3 + 1]; rgba[o + 2] = pal![v * 3 + 2]; rgba[o + 3] = clear && v < clear.length ? clear[v] : 255; }
      else if (type === 0 || type === 4) { rgba[o] = rgba[o + 1] = rgba[o + 2] = depth < 8 ? (v * 255) / ((1 << depth) - 1) : v; rgba[o + 3] = type === 4 ? rows[s + 1] : 255; }
      else { rgba[o] = v; rgba[o + 1] = rows[s + 1]; rgba[o + 2] = rows[s + 2]; rgba[o + 3] = type === 6 ? rows[s + 3] : 255; }
    }
  }
  return { w, h, rgba };
}
/** Box-filtered downscale to fit; never enlarges. */
function shrink(p: Pixels, [mw, mh]: [number, number]): Pixels {
  const k = Math.min(1, mw / p.w, mh / p.h); if (k === 1) return p;
  const w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k)), rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor((x * p.w) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.w) / w)), y0 = Math.floor((y * p.h) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.h) / h)); let r = 0, g = 0, b = 0, a = 0;
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const s = (j * p.w + i) * 4, t = p.rgba[s + 3]; r += p.rgba[s] * t; g += p.rgba[s + 1] * t; b += p.rgba[s + 2] * t; a += t; }
    const o = (y * w + x) * 4, n = (x1 - x0) * (y1 - y0); if (a) { rgba[o] = r / a; rgba[o + 1] = g / a; rgba[o + 2] = b / a; rgba[o + 3] = a / n; }
  }
  return { w, h, rgba };
}

/* ----- tools ----- */
// A terminal agent has its own file tools, and the live web preview exists only in the studio.
const TOOLS: Tool[] = [...projectTools.filter((t) => !t.name.startsWith('files.')), ...exampleTools, ...studioTools.filter((t) => t.name === 'port.html'), ...romTools, ...assetTools, ...kbTools];
const typeOf = (spec: string) => /^(string|number|boolean|json)/.exec(spec)?.[1] || 'string', optional = (spec: string) => /^\w+\?/.test(spec), meaning = (spec: string) => spec.replace(/^\w+\??\s*(—\s*)?/, '');
const schema = (t: Tool) => ({ type: 'object', properties: Object.fromEntries(Object.entries(t.args).map(([k, v]) => [k, { ...(typeOf(v) === 'json' ? {} : { type: typeOf(v) }), description: meaning(v) }])), required: Object.entries(t.args).filter(([, v]) => !optional(v)).map(([k]) => k) });
/** game.play and friends need a build; a terminal agent should not have to remember that. */
async function fresh(tool: string, args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  if (!/^game\./.test(tool) || args.file || args.a || !ctx.list().includes('rom.json')) return '';
  const newest = Math.max(...ctx.list().filter((p) => !p.startsWith('exports/')).map((p) => statSync(join(root, p)).mtimeMs)), key = String(newest);
  if (lastBuild(ctx) && builtAt === key) return '';
  const b = await projectTools.find((t) => t.name === 'project.build')!.run({}, ctx); if (b.ok === false) throw new Error(b.text); builtAt = key; return b.text.split('\n')[0] + '\n';
}
let root = resolve(process.env.POCKET_ROOT || process.cwd()), builtAt = '', shots = 0;
async function run(name: string, given: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const t = TOOLS.find((x) => x.name === name || x.name.replace('.', '_') === name); if (!t) return { ok: false, text: 'There is no tool "' + name + '". Tools: ' + TOOLS.map((x) => x.name).join(', ') };
  const args = fitArgs(t, given);
  const lacking = Object.entries(t.args).filter(([k, v]) => !optional(v) && (args[k] === undefined || args[k] === '')).map(([k, v]) => `${k} (${v})`); if (lacking.length) return { ok: false, text: t.name + ' needs ' + lacking.join(' and ') };
  try {
    const first = await fresh(t.name, args, ctx), r = await t.run(args, ctx); r.text = first + r.text;
    const b = t.name === 'project.build' && r.ok !== false ? lastBuild(ctx) : null;
    if (b) { const f = join(root, '.pocket', 'build', b.file); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, b.rom); r.text += '\nSaved as .pocket/build/' + b.file; }
    return r;
  } catch (e) { return { ok: false, text: (e as Error).message || String(e) }; }
}
/** Screenshots as files, for agents that open pictures by path. */
function savePictures(name: string, r: ToolResult): string[] {
  return (r.images || []).map((u) => { const f = join('.pocket', 'shots', `${name.replace('.', '-')}-${Date.now().toString(36)}-${++shots}.png`); mkdirSync(join(root, '.pocket', 'shots'), { recursive: true }); writeFileSync(join(root, f), Buffer.from(u.split(',')[1], 'base64')); return f; });
}

/* ----- MCP over stdio (JSON-RPC 2.0, one message a line) ----- */
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
async function mcp(): Promise<void> {
  console.log = console.info = console.debug = (...a: unknown[]) => warn(a.join(' '));                         // stdout carries only the protocol
  const ctx = diskContext(root), send = (m: object) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'); let queue: Promise<unknown> = Promise.resolve();
  const handle = async (m: { id?: number | string; method?: string; params?: Record<string, unknown> }) => {
    if (m.id === undefined || !m.method) return;                                                                  // notifications need no answer
    const ok = (result: object) => send({ id: m.id, result }), p = m.params || {};
    switch (m.method) {
      case 'initialize': return ok({ protocolVersion: PROTOCOLS.includes(String(p.protocolVersion)) ? p.protocolVersion : PROTOCOLS[0], capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'pocket', title: 'PocketStudio game tools', version: VERSION }, instructions: 'Build, play, look at, mod and port console games. After every change: project_build, then game_play with a button script, and look at the screenshots. New C games start from examples_use. Guides: kb_search and kb_read.' });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: TOOLS.map((t) => ({ name: t.name.replace('.', '_'), description: t.summary, inputSchema: schema(t), annotations: { readOnlyHint: !t.writes && !/^(project|port)\./.test(t.name), openWorldHint: false } })) });
      case 'tools/call': { const name = String(p.name || ''), r = await run(name, (p.arguments || {}) as Record<string, unknown>, ctx), files = savePictures(name, r); return ok({ content: [{ type: 'text', text: r.text + (files.length ? '\nScreenshots: ' + files.join(', ') : '') }, ...(r.images || []).map((u) => ({ type: 'image', data: u.split(',')[1], mimeType: 'image/png' }))], isError: r.ok === false }); }
      case 'resources/list': return ok({ resources: KB.map((d) => ({ uri: 'pocket://kb/' + d.id, name: d.id, title: d.title, description: d.when, mimeType: 'text/markdown' })) });
      case 'resources/read': { const d = KB.find((x) => 'pocket://kb/' + x.id === p.uri); return d ? ok({ contents: [{ uri: p.uri, mimeType: 'text/markdown', text: '# ' + d.title + '\n\n' + d.body }] }) : send({ id: m.id, error: { code: -32002, message: 'No such guide: ' + p.uri } }); }
      default: return send({ id: m.id, error: { code: -32601, message: 'Unknown method ' + m.method } });
    }
  };
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue; let m; try { m = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: 'Not JSON' } }); continue; }
    if (m.method === 'tools/call') queue = queue.then(() => handle(m)); else await handle(m);                       // one game at a time; everything else answers at once
  }
  await queue;
}

/* ----- setting a project up for terminal agents ----- */
function init(): void {
  const made: string[] = [], put = (f: string, t: string) => { const p = join(root, f); if (!existsSync(p)) made.push(f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); }, old = (f: string) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
  const self = SELF.startsWith(root + sep) ? SELF.slice(root.length + 1).replaceAll(sep, '/') : SELF, server = { command: 'node', args: [SELF, 'mcp', '--root', root] };
  const section = '<!-- pocket:start -->\n' + guide('node ' + self, kbIndex()) + '\n<!-- pocket:end -->', was = old('AGENTS.md');
  put('AGENTS.md', /<!-- pocket:start -->[\s\S]*<!-- pocket:end -->/.test(was) ? was.replace(/<!-- pocket:start -->[\s\S]*<!-- pocket:end -->/, () => section) : (was ? was.trimEnd() + '\n\n' : '') + section + '\n');
  if (!old('CLAUDE.md').includes('@AGENTS.md')) put('CLAUDE.md', (old('CLAUDE.md') ? old('CLAUDE.md').trimEnd() + '\n\n' : '') + '@AGENTS.md\n');
  const json = (f: string, change: (j: Record<string, any>) => void) => { let j: Record<string, any> = {}; try { j = JSON.parse(old(f) || '{}'); } catch { warn(f + ' is not valid JSON; left alone.'); return; } change(j); put(f, JSON.stringify(j, null, 2) + '\n'); };
  json('.mcp.json', (j) => { (j.mcpServers ||= {}).pocket = server; });
  json('.gemini/settings.json', (j) => { (j.mcpServers ||= {}).pocket = server; const c = (j.context ||= {}); c.fileName = [...new Set([c.fileName || 'GEMINI.md'].flat().concat('AGENTS.md'))]; });
  const codex = old('.codex/config.toml').replace(/\n*\[mcp_servers\.pocket\][^[]*(?:\[[^\]\n]*\](?=\s*\n(?!\[)))?[^[]*/g, '\n'); put('.codex/config.toml', codex.trim() + (codex.trim() ? '\n\n' : '') + `[mcp_servers.pocket]\ncommand = "node"\nargs = ${JSON.stringify(server.args)}\n`);
  const list = join(root, '.pocket', 'created.json'); let before: string[] = []; try { before = JSON.parse(readFileSync(list, 'utf8')); } catch { /* first time */ }
  mkdirSync(dirname(list), { recursive: true }); writeFileSync(list, JSON.stringify([...new Set([...before, ...made])]));
  say('Game tools are ready for Claude Code, Codex and Gemini CLI (MCP server "pocket"), and for any agent as a command:\n  node ' + self + ' help\nOther MCP clients: node ' + SELF + ' mcp');
}

/* ----- command line ----- */
const SHORT: Record<string, string> = { build: 'project.build', play: 'game.play', compare: 'game.compare', port: 'port.html', examples: 'examples.list', start: 'examples.use', info: 'rom.info', assets: 'assets.search', guide: 'kb.read', search: 'kb.search' };
function parse(t: Tool, argv: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}, names = Object.keys(t.args), order = [...names.filter((k) => !optional(t.args[k])), ...names.filter((k) => optional(t.args[k]))];
  const put = (key: string, v: string | true) => { const k = argName(t, key, new Set(Object.keys(out))) || key, ty = typeOf(t.args[k] || 'string'); if (!(k in t.args)) throw new Error(`${t.name} has no argument "${k}". It takes: ${names.join(', ') || 'nothing'}`); out[k] = v === true ? true : ty === 'json' ? (() => { try { return JSON.parse(v); } catch { return v; } })() : ty === 'number' ? Number(v) : ty === 'boolean' ? v !== 'false' : v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], m = /^--([\w-]+)(?:=([\s\S]*))?$/.exec(a);
    if (m) { if (m[2] !== undefined) put(m[1], m[2]); else if (typeOf(t.args[m[1]] || '') === 'boolean' && !/^(true|false)$/.test(argv[i + 1] || '')) put(m[1], true); else put(m[1], argv[++i] ?? true); }
    else if (a.startsWith('{')) Object.assign(out, JSON.parse(a));
    else { const k = order.find((x) => out[x] === undefined); if (!k) throw new Error('Too many arguments at "' + a + '".'); put(k, a); }
  }
  return out;
}
const HELP = `PocketStudio game tools ${VERSION}

  pocket build                          compile the project (rom.json) into a ROM
  pocket play '[{"wait":240},{"press":["start"]},{"hold":["right"],"frames":60},{"shot":"run"}]'
                                        play it with a button script; screenshots are saved and measured
  pocket port "My Game"                 one HTML file with the game and its emulator
  pocket examples snes                  complete example games; pocket start snes platformer "My Game"
  pocket search "sprite flicker"        guides; pocket guide make-a-game
  pocket info game.gba                  what a game file is; more under rom.* and ram.*
  pocket tools [name]                   every tool and its arguments
  pocket <tool> [json | --name value]   run any tool, e.g. pocket rom.find_text --file game.gba --text HERO
  pocket batch '[["ram.search",{"step":"start"}],["ram.search",{"step":"filter","script":"right:20","op":"changed"}]]'
                                        several calls in one go, for tools that keep a running game (or @steps.json)
  pocket init                           AGENTS.md and MCP settings for Claude Code, Codex and Gemini CLI
  pocket mcp [--root folder]            MCP server on standard input and output`;
async function main(argv: string[]): Promise<number> {
  const r = argv.indexOf('--root'); if (r >= 0) { root = resolve(argv[r + 1] || '.'); argv.splice(r, 2); }
  const cmd = argv.shift() || 'help';
  if (/^(-h|--help|help)$/.test(cmd)) { say(HELP); return 0; }
  if (/^(-v|--version|version)$/.test(cmd)) { say(VERSION); return 0; }
  if (cmd === 'mcp') { await mcp(); return 0; }
  if (cmd === 'init') { init(); return 0; }
  if (cmd === '_png') { const q = decodePng(readFileSync(resolve(root, argv[0]))); say(`${q.w}x${q.h} ${Buffer.from(q.rgba.buffer).toString('base64')}`); return 0; }   // for tests
  if (cmd === 'tools') { const t = argv[0] && TOOLS.find((x) => x.name === (SHORT[argv[0]] || argv[0])); say((t ? [t] : TOOLS).map((x) => `${x.name}: ${x.summary}` + (t || !argv[0] ? Object.entries(x.args).map(([k, v]) => `\n    --${k}: ${v}`).join('') : '')).join('\n')); return 0; }
  if (cmd === 'batch') {
    let list: unknown; try { list = JSON.parse(!argv[0] || argv[0] === '-' ? readFileSync(0, 'utf8') : argv[0].startsWith('@') ? readFileSync(resolve(root, argv[0].slice(1)), 'utf8') : argv[0]); } catch (e) { warn('batch takes a JSON list of [tool, arguments] pairs: ' + (e as Error).message); return 2; }
    const ctx = diskContext(root); let bad = 0;
    for (const x of Array.isArray(list) ? list : []) { const [n, a] = Array.isArray(x) ? x : [x?.tool, x?.args], name = SHORT[String(n)] || String(n), r = await run(name, a && typeof a === 'object' ? a : {}, ctx), files = savePictures(name, r); if (r.ok === false) bad++; say(`== ${name}${r.ok === false ? ' (problem)' : ''}\n${r.text}` + (files.length ? '\nScreenshots: ' + files.join(', ') : '') + '\n'); }
    return bad ? 1 : 0;
  }
  const name = SHORT[cmd] || cmd, t = TOOLS.find((x) => x.name === name); if (!t) { warn('Unknown command "' + cmd + '".\n\n' + HELP); return 2; }
  if (/^(search|assets|port)$/.test(cmd)) { const n = argv.findIndex((a) => a.startsWith('--') || a.startsWith('{')), words = argv.splice(0, n < 0 ? argv.length : n); if (words.length) argv.unshift(words.join(' ')); }   // quotes are optional
  let args; try { args = parse(t, argv); } catch (e) { warn((e as Error).message); return 2; }
  const ctx = diskContext(root), out = await run(name, args, ctx), files = savePictures(name, out);
  if (name === 'ram.search' && out.ok === false && /call step start first/.test(out.text)) out.text += '\nEach command is a new process, so the game does not keep running between them: send the steps together with "batch", or use the MCP server.';
  say(out.text + (files.length ? '\nScreenshots: ' + files.join(', ') : '')); return out.ok === false ? 1 : 0;
}
main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e: Error) => { warn(e.message || String(e)); process.exitCode = 1; });
