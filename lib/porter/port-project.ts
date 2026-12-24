// "Port to HTML" for a studio project: builds or reads the game, applies its patch and mod, and packs everything into one
// file. Cartridge systems and PlayStation programs use PocketCore; the rest (DS, N64, discs, arcade) carry EmulatorJS.
import { vendorBase } from '../core/env';
import { isBin, type FileMap } from '../core/paths';
import { Store, type Project } from '../core/store';
import { emulatorHtml } from '../emu/page';
import { POCKET, prepareGame, type EmuSettings } from '../emu/prepare';
import { NON_COMMERCIAL, portGame } from './studio';

export interface Ported { html: string; bytes: number; system: string; note: string; warnings: string[]; /** Edits of the mod or patch that could not be applied. */ problems?: string[] }
const mb = (n: number) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';

export async function portProject(p: Pick<Project, 'files' | 'name' | 'emu'>, path: string, opts: { patch?: string; title?: string; /** Put the battery save from saves/ into the file. Off by default: it is personal. */ save?: boolean } = {}): Promise<Ported> {
  const vendor = vendorBase(), title = opts.title || p.name; let files: FileMap = p.files, game = path; const own = new Map<string, Blob>();
  if (path === 'rom.json') {
    const { buildProject } = await import('../forge/project'), b = await buildProject(files, vendor, (id) => Store.getBlob(id));
    game = 'pf-emu/' + b.name; own.set('__forge_rom__', new Blob([b.rom as BlobPart])); files = { ...files, [game]: { bin: true, id: '__forge_rom__', size: b.rom.length, mime: 'application/octet-stream' } };
    if (/\.exe$/.test(b.name)) { const out = (await portGame(vendor, { title, fileName: b.name, rom: b.rom }))!; return { html: out.html, bytes: out.bytes, system: out.system.name, note: `One HTML file, ${mb(out.bytes)}: works offline, on phones and on any web host.`, warnings: [] }; }
  }
  const st: EmuSettings = { ...(p.emu?.[path] || {}), patch: opts.patch, resume: false };
  const prep = await prepareGame(files, game, st, { getBlob: (id) => (own.has(id) ? Promise.resolve(own.get(id)!) : Store.getBlob(id)), vendor, bundle: true });
  if (prep.message) throw new Error(prep.message.title + '. ' + prep.message.body);
  const problems = prep.errors.slice(), g = prep.page!, get = (id: string) => (prep.blobs.has(id) ? Promise.resolve(prep.blobs.get(id)!) : own.has(id) ? Promise.resolve(own.get(id)!) : Store.getBlob(id)), warnings = [...prep.errors];
  if (g.core === POCKET) {
    const e = prep.files[g.game], b = e && isBin(e) ? await get(e.id) : null; if (!b) throw new Error('The game file has no data. Upload it again.');
    const out = (await portGame(vendor, { title, fileName: g.game, rom: new Uint8Array(await b.arrayBuffer()), system: g.system, cheats: g.cheats, save: opts.save && g.srm && isBin(prep.files[g.srm]) ? new Uint8Array(await (await get((prep.files[g.srm] as { id: string }).id))!.arrayBuffer()) : undefined }))!;
    if (NON_COMMERCIAL.includes(out.system.core)) warnings.push('The ' + out.system.name + ' emulator inside is free for personal use only: this HTML file may not be sold.');
    return { html: out.html, bytes: out.bytes, system: out.system.name, note: `One HTML file, ${mb(out.bytes)}: works offline, on phones and on any web host.` + (warnings.length ? ' ' + warnings[warnings.length - 1] : ''), warnings, problems };
  }
  const [{ assemble }, { buildExport }] = await Promise.all([import('../preview/assemble'), import('../preview/exporter')]);
  const r = await assemble({ files: prep.files, page: path, target: { kind: 'emulator', path: g.game, why: '' }, mode: 'export', vendor, emuHtml: emulatorHtml({ ...g, state: undefined, srm: undefined }), getBlob: (id) => get(id).then((x) => x ?? undefined) });
  const out = await buildExport(r, title); if (g.bios) warnings.push('Your BIOS file is inside this HTML file, so keep it to yourself.');
  return { html: out.html, bytes: out.bytes, system: prep.system!.name, note: `One HTML file, ${mb(out.bytes)}, with the full ${prep.system!.name} emulator inside.` + (warnings.length ? ' ' + warnings[warnings.length - 1] : ''), warnings, problems };
}
