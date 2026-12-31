/* Turns a game file in a project into everything the emulator page needs:
   the system (by extension, or by reading the bytes when extensions are shared),
   the patched/modded ROM, multi-file discs zipped together, BIOS files, cheats,
   save states and in-game saves, and where the emulator core is served from. */
import { zipper } from '../core/zip';
import { baseName, dirOf, extOf, isBin, type BinRef, type FileMap } from '../core/paths';
import { identify, type SysId } from '../wasm/romlab';
import { applyPatch } from '../wasm/patch';
import { AMBIGUOUS, EMU_CDN, PATCH_EXT, SYSTEMS, baseOf, byId, coreFor, systemForPath, type EmuSystem } from './systems';
import { ARTIFACT } from '../core/env';
import { coreSystem } from '../pocketcore/systems';
import { applyMod, cheatsOf, findMod, parseMod } from './mods';
import { isCartFile, isGzip, isZip, notAGame, openGame, provenSystem, type Opened } from './container';

export interface EmuSettings { system?: string; core?: string; resume?: boolean; mods?: boolean; patch?: string }
export interface PageOpts {
  game: string; gameName: string; saveKey: string; system: string; core: string; dataPath: string; threads: boolean;
  bios?: string; state?: string; srm?: string; cheats: [string, string][];
  /** Emulator support files handed over as project files (file name → path), for hosts the frame cannot fetch from. */
  paths?: Record<string, string>;
  /** Path of EmulatorJS's own loader when everything travels inside one file. */
  loader?: string;
}
/** The built-in fast emulator (lib/pocketcore), used for cartridge games unless another core is chosen. */
export const POCKET = 'pocket';
export const pocketFor = (system: string): boolean => system !== 'psx' && !!coreSystem(system);
export interface Prepared {
  system: EmuSystem | null; message?: { title: string; body: string; link?: { label: string; url: string } };
  files: FileMap; blobs: Map<string, Blob>; page?: PageOpts; log: string[]; errors: string[]; modPath: string | null; modded: boolean;
}
export interface Deps {
  getBlob(id: string): Promise<Blob | undefined>; vendor: string; localCores?: string[];
  /** Pack EmulatorJS and the core with the page, for a single-file export. */
  bundle?: boolean;
}

let manifest: Promise<string[]> | null = null;
const vendorCache = new Map<string, Promise<Blob | null>>();
const coreCache = new Map<string, Promise<Blob | null>>();
function corePack(dir: string): Promise<Blob | null> {
  if (!coreCache.has(dir)) coreCache.set(dir, (async () => {
    const r = await fetch(dir + 'files.json'); if (!r.ok) return null;
    const names = (await r.json()) as string[], z: Record<string, Uint8Array> = {};
    for (const n of names) { const f = await fetch(dir + n); if (!f.ok) return null; z[n] = new Uint8Array(await f.arrayBuffer()); }
    return new Blob([(await zipper()).zipSync(z, { level: 0 }) as BlobPart], { type: 'application/zip' });
  })().catch(() => null));
  return coreCache.get(dir)!;
}
function vendorBlob(url: string): Promise<Blob | null> {
  if (!vendorCache.has(url)) vendorCache.set(url, fetch(url).then((r) => (r.ok ? r.blob() : null)).catch(() => null));
  return vendorCache.get(url)!;
}
/** Cores self-hosted under /vendor/emulatorjs (see scripts/build-assets.mjs); empty means use the CDN. */
export function localCores(vendor: string): Promise<string[]> {
  manifest ||= fetch(vendor + 'manifest.json').then((r) => (r.ok ? r.json() : {})).then((j: { emulatorjs?: { cores?: string[] } }) => (Array.isArray(j?.emulatorjs?.cores) ? j.emulatorjs.cores : [])).catch(() => []);
  return manifest;
}

const text = async (files: FileMap, p: string) => (typeof files[p] === 'string' ? (files[p] as string) : '');
async function bytesOf(files: FileMap, p: string, deps: Deps, head?: number): Promise<Uint8Array | null> {
  const e = files[p];
  if (e === undefined) return null;
  if (typeof e === 'string') return new TextEncoder().encode(e);
  const b = await deps.getBlob(e.id);
  if (!b) return null;
  return new Uint8Array(await (head ? b.slice(0, head) : b).arrayBuffer());
}

/** Files a disc sheet refers to (cue FILE lines, m3u entries), resolved next to the sheet. */
export async function discParts(files: FileMap, sheet: string): Promise<string[]> {
  const dir = dirOf(sheet), body = await text(files, sheet), out: string[] = [];
  const add = (name: string) => { const p = dir + name.trim().replace(/\\/g, '/'); if (files[p] !== undefined && !out.includes(p)) out.push(p); };
  const e = extOf(sheet);
  if (e === 'cue') for (const m of body.matchAll(/^\s*FILE\s+"?([^"\r\n]+?)"?\s+\w+\s*$/gim)) add(m[1]);
  else if (e === 'm3u') for (const line of body.split(/\r?\n/)) { if (line.trim() && !line.startsWith('#')) { add(line); if (/\.cue$/i.test(line.trim())) (await discParts(files, dir + line.trim())).forEach((x) => !out.includes(x) && out.push(x)); } }
  else if (e === 'ccd' || e === 'gdi' || e === 'toc') {
    const stem = baseOf(sheet);
    for (const p of Object.keys(files)) if (dirOf(p) === dir && baseOf(p) === stem && p !== sheet) out.push(p);
    if (e === 'gdi') for (const m of body.matchAll(/\s(\S+\.(?:bin|raw))\s/gi)) add(m[1]);
  }
  return out;
}

const ID_MAP: Partial<Record<SysId, string>> = { unknown: '' };
async function sniff(files: FileMap, game: string, deps: Deps): Promise<string> {
  const e = extOf(game);
  let probe = game;
  if (e === 'cue' || e === 'm3u' || e === 'ccd' || e === 'gdi' || e === 'toc') probe = (await discParts(files, game)).find((p) => isBin(files[p])) || game;
  if (e === 'zip' || e === '7z') return 'arcade';
  if (e === 'chd') return 'psx';
  const head = await bytesOf(files, probe, deps, 96 * 1024);
  const id = head ? identify(head) : 'unknown';
  const sys = ID_MAP[id] ?? id;
  if (sys && byId(sys)) return sys;
  return e === 'iso' ? 'psx' : e === 'rom' ? 'arcade' : 'psx';
}

export async function prepareGame(files: FileMap, game: string, settings: EmuSettings, deps: Deps): Promise<Prepared> {
  const log: string[] = [], errors: string[] = [], blobs = new Map<string, Blob>();
  const out: FileMap = { ...files };
  const e = extOf(game), isSheet = ['cue', 'm3u', 'ccd', 'gdi', 'toc'].includes(e);
  let sysId = settings.system || systemForPath(game) || 'auto', opened: Opened | null = null, romName = baseName(game);
  // The bytes come before the name: downloads are often packed, misnamed, or not a game at all (./container.ts).
  const cart = isCartFile(game), arcade = /^(arcade|mame)$/.test(settings.system || '');
  if (isBin(files[game]) && !isSheet && !arcade && (cart || /^(zip|gz|bin|md|rom)$/.test(e))) {
    const start = await bytesOf(files, game, deps, 96 * 1024), wrong = start ? notAGame(start) : '';
    if (wrong) return { system: byId(sysId) || null, files: out, blobs, log, errors, modPath: null, modded: false, message: { title: 'This file is not a game', body: baseName(game) + ' is ' + wrong } };
    if (start && (isZip(start) || isGzip(start))) {
      opened = openGame((await bytesOf(files, game, deps))!, game, await zipper());
      if (opened) { romName = opened.name; if (opened.note) log.push(opened.note); if (!settings.system) sysId = systemForPath(opened.name) || 'auto'; }
      else if (cart) return { system: byId(sysId) || null, files: out, blobs, log, errors, modPath: null, modded: false, message: { title: 'No game in this file', body: baseName(game) + ' is a ZIP archive without a game that PocketStudio knows. Import it with Projects > Import to see what is inside.' } };
    }
    const proven = !settings.system && sysId !== 'auto' ? provenSystem(opened ? opened.bytes : start || new Uint8Array(), sysId) : null;
    if (proven) { log.push(romName + ' is a ' + (byId(proven.system)?.name || proven.system) + ' game, whatever its name says.'); sysId = proven.system; romName = baseOf(romName) + '.' + proven.ext; }
  }
  if (sysId === 'auto' && opened) { const id = identify(opened.bytes.subarray(0, 96 * 1024)); sysId = byId(id) ? id : 'segaMD'; }
  if (sysId === 'auto') { sysId = await sniff(files, game, deps); log.push('Detected ' + (byId(sysId)?.name || sysId) + ' from the file contents.'); }
  const system = byId(sysId) || null;
  const base: Prepared = { system, files: out, blobs, log, errors, modPath: null, modded: false };
  if (!system) return { ...base, message: { title: 'Unknown game format', body: 'Choose the system for ' + baseName(game) + ' in Preview → System.' } };
  if (system.unsupported) return { ...base, message: { title: system.name + ' is not supported yet', body: system.unsupported, link: system.link } };
  const core = coreFor(system, settings.core);
  const virt = (path: string, id: string, data: Uint8Array | Blob, mime = 'application/octet-stream') => {
    const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: mime });
    blobs.set(id, blob);
    out[path] = { bin: true, id, size: blob.size, mime } as BinRef;
  };

  // 1. The game data: multi-file discs are zipped (EmulatorJS unpacks them); single files may be patched and modded.
  let gamePath = game;
  let modded = false;
  if (isSheet) {
    const parts = await discParts(files, game);
    if (!parts.length) errors.push(baseName(game) + ' lists no files that are in this project.');
    const zipped: Record<string, Uint8Array> = { [baseName(game)]: (await bytesOf(files, game, deps))! };
    for (const p of parts) { const b = await bytesOf(files, p, deps); if (b) zipped[p.slice(dirOf(game).length)] = b; }
    gamePath = 'pf-emu/' + baseOf(game) + '.zip';
    virt(gamePath, '__emu_disc__', (await zipper()).zipSync(zipped, { level: 0 }), 'application/zip');
    log.push('Packed ' + (parts.length + 1) + ' disc files together.');
  } else {
    const modPath = settings.mods === false ? null : findMod(files, game);
    const patchPath = settings.patch && PATCH_EXT.includes(extOf(settings.patch)) && files[settings.patch] !== undefined ? settings.patch : null;
    if (modPath || patchPath) {
      let rom = opened ? opened.bytes : await bytesOf(files, game, deps);
      if (!rom) return { ...base, message: { title: 'Game data missing', body: game + ' has no stored data. Upload it again.' } };
      if (patchPath) {
        try { rom = applyPatch(rom, (await bytesOf(files, patchPath, deps))!); log.push('Applied ' + patchPath + '.'); modded = true; }
        catch (err) { errors.push('Patch ' + patchPath + ' not applied: ' + (err as Error).message); }
      }
      if (modPath) {
        base.modPath = modPath;
        const { mod, error } = parseMod(await text(files, modPath));
        if (error) errors.push(modPath + ': ' + error);
        else if (mod && mod.enabled !== false && mod.ops?.length) {
          const r = applyMod(rom, mod, (AMBIGUOUS.includes(e) && !opened ? 'unknown' : system.id) as SysId);
          r.log.forEach((l) => log.push(l)); r.errors.forEach((x) => errors.push(modPath + ': ' + x));
          if (r.applied) { rom = r.bytes; modded = true; }
        }
      }
      if (modded) { gamePath = 'pf-emu/' + romName; virt(gamePath, '__emu_game__', rom); }
    }
    if (!modded && opened) { gamePath = 'pf-emu/' + romName; virt(gamePath, '__emu_game__', opened.bytes); }
    else if (!modded && romName !== baseName(game)) { const b = await bytesOf(files, game, deps); if (b) { gamePath = 'pf-emu/' + romName; virt(gamePath, '__emu_game__', b); } }
  }
  base.modded = modded;

  // 2. BIOS files from a bios/ folder.
  let bios: string | undefined;
  if (system.bios) {
    const pool = Object.keys(files).filter((p) => /(^|\/)bios\//i.test(p) && isBin(files[p]));
    const want = system.bios.files.map((f) => f.toLowerCase());
    const hit = pool.filter((p) => want.includes(baseName(p).toLowerCase()));
    const use = hit.length ? hit : pool;
    if (use.length === 1) bios = use[0];
    else if (use.length > 1) {
      const z: Record<string, Uint8Array> = {};
      for (const p of use) { const b = await bytesOf(files, p, deps); if (b) z[baseName(p)] = b; }
      bios = 'pf-emu/bios.zip'; virt(bios, '__emu_bios__', (await zipper()).zipSync(z, { level: 0 }), 'application/zip');
    }
    if (bios) log.push('Using BIOS ' + (hit.length ? hit.map(baseName).join(', ') : 'files from bios/') + '.');
    else if (system.bios.required) errors.push(system.name + ' needs a BIOS file you own (' + system.bios.files[0] + '). Put it in a bios/ folder.');
  }

  // 3. Saves (written by the emulator through the preview bridge).
  const saveKey = baseOf(game);
  const state = settings.resume !== false && isBin(files['saves/' + saveKey + '.state']) ? 'saves/' + saveKey + '.state' : undefined;
  const srm = isBin(files['saves/' + saveKey + '.srm']) ? 'saves/' + saveKey + '.srm' : undefined;
  if (state) log.push('Resuming from saves/' + saveKey + '.state.');

  // 4. Cheats from the mod file.
  const modForCheats = findMod(files, game);
  const cheats = modForCheats ? cheatsOf(parseMod(await text(files, modForCheats)).mod) : [];
  if (cheats.length) log.push(cheats.length + ' cheat' + (cheats.length > 1 ? 's' : '') + ' available in the emulator menu.');

  // Cartridges run on PocketCore: starts at once, no download beyond a small core. (.fds needs a BIOS, so it stays with EmulatorJS.)
  if ((pocketFor(system.id) || (settings.core === POCKET && coreSystem(system.id))) && !isSheet && e !== 'fds' && !/^(zip|7z|rar)$/.test(extOf(gamePath)) && (!settings.core || settings.core === POCKET || (ARTIFACT && !(deps.localCores ?? (await localCores(deps.vendor))).includes(core)))) {
    return { ...base, page: { game: gamePath, gameName: saveKey, saveKey, system: system.id, core: POCKET, dataPath: '', threads: false, state, srm, cheats } };
  }
  const local = deps.localCores ?? (await localCores(deps.vendor));
  let useCore = core;
  if (ARTIFACT && !local.includes(core)) {
    // The artifact cannot reach the emulator CDN: use another packaged core for this system, or explain.
    const alt = system.cores.find((c) => local.includes(c));
    if (alt) { useCore = alt; log.push('Using the ' + alt + ' core (the one included in this version).'); }
    else {
      const have = SYSTEMS.filter((x) => !x.unsupported && x.cores.some((c) => local.includes(c))).map((x) => x.name);
      return { ...base, message: { title: system.name + ' is not included in this version', body: 'The Claude artifact version of PocketStudio includes emulators for ' + (have.join(', ') || 'no systems') + '. The deployed site loads every system.' } };
    }
  }
  const dataPath = local.includes(useCore) ? deps.vendor + 'emulatorjs/' : EMU_CDN;
  const page: PageOpts = { game: gamePath, gameName: saveKey, saveKey, system: system.id, core: useCore, dataPath, threads: !!system.threads, bios, state, srm, cheats };
  if (deps.bundle && !ARTIFACT) {
    if (system.threads) return { ...base, message: { title: system.name + ' cannot be exported', body: 'Its emulator needs a server that sends special headers, which a single file cannot have.' } };
    page.paths = {};
    const want: [string, string][] = [[useCore + '-legacy-wasm.data', 'cores/'], [useCore + '.json', 'cores/reports/'], ['extract7z.js', 'compression/'], ['extractzip.js', 'compression/']];
    for (const [name, dir] of want) { const b = await vendorBlob(dataPath + dir + name); if (!b && name.endsWith('.data')) return { ...base, message: { title: 'Emulator not reachable', body: 'The ' + useCore + ' emulator could not be downloaded. Check the connection and try again.' } }; if (b) { virt('pf-emu/ejs/' + name, '__ejs_' + name, b); page.paths[name] = 'pf-emu/ejs/' + name; } }
  }
  if (ARTIFACT) {
    // The preview frame has no origin of its own and the artifact host may not allow cross-origin reads, so the
    // studio fetches the core and its helpers (same-origin) and passes them in like any other project file.
    const want: [string, string][] = [[useCore + '.json', 'cores/reports/']];
    // Cores ship 7z-compressed, so the decompressors are always needed; RAR support only for .rar games.
    for (const n of ['extract7z.js', 'extractzip.js']) want.push([n, 'compression/']);
    if (/\.rar$/i.test(gamePath)) for (const n of ['libunrar.js', 'libunrar.wasm']) want.push([n, 'compression/']);
    page.paths = {};
    // The core arrives as its parts (artifacts serve no archives) and is packed here into an uncompressed zip.
    const core = await corePack(deps.vendor + 'emulatorjs/cores/' + useCore + '-legacy/');
    if (!core) return { ...base, message: { title: 'Emulator core missing', body: 'The ' + useCore + ' core could not be loaded from this page.' } };
    virt('pf-emu/ejs/' + useCore + '-legacy-wasm.data', '__ejs_core', core);
    page.paths[useCore + '-legacy-wasm.data'] = 'pf-emu/ejs/' + useCore + '-legacy-wasm.data';
    for (const [name, dir] of want) {
      const b = await vendorBlob(deps.vendor + 'emulatorjs/' + dir + name);
      if (!b) continue;
      const path = 'pf-emu/ejs/' + name;
      virt(path, '__ejs_' + name, b);
      page.paths[name] = path;
    }
  }
  // A single file has nowhere to load the player from, and inside a Claude artifact the preview may not load scripts from the page's own address.
  if (deps.bundle || ARTIFACT) for (const name of ['loader.js', 'emulator.min.js', 'emulator.min.css']) {
    const b = await vendorBlob(dataPath + name); if (!b) return { ...base, message: { title: 'Emulator not reachable', body: 'Part of the emulator could not be downloaded. Check the connection and try again.' } };
    virt('pf-emu/ejs/' + name, '__ejs_' + name, b, name.endsWith('.css') ? 'text/css' : 'text/javascript'); page.paths![name] = 'pf-emu/ejs/' + name;
  }
  if (deps.bundle || ARTIFACT) page.loader = 'pf-emu/ejs/loader.js';
  return { ...base, page };
}
