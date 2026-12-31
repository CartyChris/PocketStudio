/* Emulated systems. Ids, cores and thread needs follow EmulatorJS 4.2.3
   (data/src/emulator.js getCores / requiresThreads / requiresWebGL2).
   Systems with no browser emulator are listed so files are recognised and the
   app can say so plainly instead of failing. */
import { extOf } from '../core/paths';

export interface EmuSystem {
  id: string; name: string; maker: string; exts: string[]; cores: string[];
  threads?: boolean; webgl2?: boolean; disc?: boolean;
  bios?: { files: string[]; required: boolean };
  unsupported?: string;                       // reason, when no browser emulator exists
  link?: { label: string; url: string };      // an external option for unsupported systems
}

export const SYSTEMS: EmuSystem[] = [
  { id: 'nes', name: 'NES / Famicom', maker: 'Nintendo', exts: ['nes', 'fds', 'unf', 'unif'], cores: ['fceumm', 'nestopia'] },
  { id: 'snes', name: 'Super Nintendo', maker: 'Nintendo', exts: ['sfc', 'smc', 'fig', 'swc', 'bs'], cores: ['snes9x'] },
  { id: 'gb', name: 'Game Boy / Color', maker: 'Nintendo', exts: ['gb', 'gbc', 'cgb', 'sgb', 'dmg'], cores: ['gambatte'] },
  { id: 'gba', name: 'Game Boy Advance', maker: 'Nintendo', exts: ['gba', 'agb'], cores: ['mgba'] },
  { id: 'nds', name: 'Nintendo DS', maker: 'Nintendo', exts: ['nds', 'dsi', 'ids'], cores: ['melonds', 'desmume', 'desmume2015'] },
  { id: 'n64', name: 'Nintendo 64', maker: 'Nintendo', exts: ['n64', 'z64', 'v64', 'ndd'], cores: ['mupen64plus_next', 'parallel_n64'] },
  { id: 'vb', name: 'Virtual Boy', maker: 'Nintendo', exts: ['vb', 'vboy'], cores: ['beetle_vb'] },
  { id: 'psx', name: 'PlayStation', maker: 'Sony', exts: ['pbp', 'ecm', 'mds', 'ccd'], cores: ['pcsx_rearmed', 'mednafen_psx_hw'], disc: true,
    bios: { files: ['scph5501.bin', 'scph5500.bin', 'scph5502.bin', 'scph1001.bin', 'scph7001.bin', 'scph101.bin'], required: false } },
  { id: 'psp', name: 'PlayStation Portable', maker: 'Sony', exts: ['cso', 'prx'], cores: ['ppsspp'], threads: true, webgl2: true, disc: true },
  { id: 'segaMD', name: 'Genesis / Mega Drive', maker: 'Sega', exts: ['gen', 'smd', 'mdx'], cores: ['genesis_plus_gx', 'picodrive'] },
  { id: 'segaMS', name: 'Master System', maker: 'Sega', exts: ['sms'], cores: ['smsplus', 'genesis_plus_gx', 'picodrive'] },
  { id: 'segaGG', name: 'Game Gear', maker: 'Sega', exts: ['gg'], cores: ['genesis_plus_gx'] },
  { id: 'segaCD', name: 'Sega CD / Mega-CD', maker: 'Sega', exts: [], cores: ['genesis_plus_gx', 'picodrive'], disc: true,
    bios: { files: ['bios_CD_U.bin', 'bios_CD_E.bin', 'bios_CD_J.bin'], required: true } },
  { id: 'sega32x', name: 'Sega 32X', maker: 'Sega', exts: ['32x'], cores: ['picodrive'] },
  { id: 'segaSaturn', name: 'Sega Saturn', maker: 'Sega', exts: [], cores: ['yabause'], disc: true, bios: { files: ['saturn_bios.bin'], required: false } },
  { id: 'atari2600', name: 'Atari 2600', maker: 'Atari', exts: ['a26'], cores: ['stella2014'] },
  { id: 'atari5200', name: 'Atari 5200', maker: 'Atari', exts: ['a52'], cores: ['a5200'], bios: { files: ['5200.rom'], required: true } },
  { id: 'atari7800', name: 'Atari 7800', maker: 'Atari', exts: ['a78'], cores: ['prosystem'] },
  { id: 'lynx', name: 'Atari Lynx', maker: 'Atari', exts: ['lnx', 'lyx'], cores: ['handy'], bios: { files: ['lynxboot.img'], required: false } },
  { id: 'jaguar', name: 'Atari Jaguar', maker: 'Atari', exts: ['j64', 'jag', 'abs', 'cof'], cores: ['virtualjaguar'] },
  { id: 'coleco', name: 'ColecoVision', maker: 'Coleco', exts: ['col', 'cv'], cores: ['gearcoleco'], bios: { files: ['colecovision.rom'], required: true } },
  { id: 'pce', name: 'PC Engine / TurboGrafx-16', maker: 'NEC', exts: ['pce', 'sgx'], cores: ['mednafen_pce'], bios: { files: ['syscard3.pce'], required: false } },
  { id: 'pcfx', name: 'PC-FX', maker: 'NEC', exts: [], cores: ['mednafen_pcfx'], disc: true, bios: { files: ['pcfx.rom'], required: true } },
  { id: 'ngp', name: 'Neo Geo Pocket / Color', maker: 'SNK', exts: ['ngp', 'ngc', 'ngpc', 'npc'], cores: ['mednafen_ngp'] },
  { id: 'ws', name: 'WonderSwan / Color', maker: 'Bandai', exts: ['ws', 'wsc', 'pc2'], cores: ['mednafen_wswan'] },
  { id: '3do', name: '3DO', maker: 'Panasonic', exts: [], cores: ['opera'], disc: true, bios: { files: ['panafz10.bin', 'panafz1.bin', 'goldstar.bin'], required: true } },
  { id: 'arcade', name: 'Arcade (FinalBurn Neo)', maker: 'Arcade', exts: [], cores: ['fbneo', 'fbalpha2012_cps1', 'fbalpha2012_cps2'] },
  { id: 'mame', name: 'Arcade (MAME 2003+)', maker: 'Arcade', exts: [], cores: ['mame2003_plus', 'mame2003'] },
  { id: 'dos', name: 'MS-DOS', maker: 'PC', exts: ['exe', 'com', 'bat', 'dosz'], cores: ['dosbox_pure'], threads: true },
  { id: 'amiga', name: 'Amiga', maker: 'Commodore', exts: ['adf', 'adz', 'dms', 'ipf', 'hdf', 'lha'], cores: ['puae'], bios: { files: ['kick34005.A500', 'kick40068.A1200'], required: false } },
  { id: 'c64', name: 'Commodore 64', maker: 'Commodore', exts: ['d64', 'd71', 'd81', 't64', 'prg', 'crt', 'tap', 'g64'], cores: ['vice_x64sc'] },
  { id: 'c128', name: 'Commodore 128', maker: 'Commodore', exts: ['d128'], cores: ['vice_x128'] },
  { id: 'vic20', name: 'VIC-20', maker: 'Commodore', exts: ['20', '40', '60', 'a0', 'b0'], cores: ['vice_xvic'] },
  { id: 'plus4', name: 'Commodore Plus/4', maker: 'Commodore', exts: [], cores: ['vice_xplus4'] },
  { id: 'pet', name: 'Commodore PET', maker: 'Commodore', exts: [], cores: ['vice_xpet'] },
  { id: '3ds', name: 'Nintendo 3DS', maker: 'Nintendo', exts: ['3ds', 'cia', 'cxi', '3dsx'], cores: [],
    unsupported: 'No 3DS emulator runs in a web browser yet (Citra, Lime3DS and Panda3DS are desktop/Android only).' },
  { id: 'gc', name: 'GameCube', maker: 'Nintendo', exts: ['gcm', 'gcz', 'rvz', 'dol'], cores: [],
    unsupported: 'Dolphin has only an early experimental WebAssembly port (software rendering, no audio), so GameCube games do not run here yet.' },
  { id: 'wii', name: 'Wii', maker: 'Nintendo', exts: ['wbfs', 'wad'], cores: [],
    unsupported: 'Dolphin has only an early experimental WebAssembly port, so Wii games do not run here yet.' },
  { id: 'ps2', name: 'PlayStation 2', maker: 'Sony', exts: [], cores: [],
    unsupported: 'PlayStation 2 emulation in the browser is experimental and slow. You can try your own disc image in Play!.js (opens in a new tab).',
    link: { label: 'Open Play!.js', url: 'https://playjs.purei.org/' } }
];

export const byId = (id: string) => SYSTEMS.find((s) => s.id === id);
export const PATCH_EXT = ['ips', 'ups', 'bps'];
/** Extensions that several systems share; the bytes decide (lib/wasm/romlab identify). */
export const AMBIGUOUS = ['bin', 'iso', 'img', 'cue', 'chd', 'm3u', 'zip', '7z', 'ccd', 'toc', 'gdi', 'rom'];
export const EMU_CDN = 'https://cdn.emulatorjs.org/stable/data/';

const EXT_MAP: Record<string, string> = {};
for (const s of SYSTEMS) for (const e of s.exts) if (!(e in EXT_MAP)) EXT_MAP[e] = s.id;

/** System for a path by extension alone, or 'auto' for shared extensions, or null. */
export function systemForPath(p: string): string | null {
  const e = extOf(p);
  if (EXT_MAP[e]) return EXT_MAP[e];
  if (AMBIGUOUS.includes(e)) return 'auto';
  return null;
}
/** Files that start a game (not e.g. the .bin tracks a .cue points at, or BIOS files). */
export function isGameFile(p: string, all: string[]): boolean {
  if (/(^|\/)(bios|saves|mods)\//i.test(p)) return false;
  const e = extOf(p);
  if (e === 'exe' || e === 'bat' || e === 'com') return false;                 // too generic: only via explicit choice
  const sys = systemForPath(p);
  if (!sys) return false;
  if (e === 'bin' || e === 'img' || e === 'iso') {
    // Tracks referenced by a cue/m3u/ccd in the same folder are not separate games.
    const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
    if (all.some((o) => o !== p && o.startsWith(dir) && /\.(cue|m3u|ccd|toc|gdi)$/i.test(o) && !o.slice(dir.length).includes('/'))) return false;
  }
  return true;
}
/** Default core for a system, honouring an explicit choice. */
export function coreFor(sys: EmuSystem, chosen?: string): string { return chosen && sys.cores.includes(chosen) ? chosen : sys.cores[0]; }
export const baseOf = (p: string) => (p.split('/').pop() || p).replace(/\.[^.]+$/, '');
