// Self-host EmulatorJS cores instead of loading them from the CDN.
//   npm run emu:install -- mgba fceumm snes9x      (core names from lib/emu/systems.ts)
//   npm run emu:install -- all                      (every core; about 300 MB of static files)
import { spawnSync } from 'node:child_process';
const ALL = ['a5200', 'beetle_vb', 'melonds', 'desmume', 'desmume2015', 'fbneo', 'fbalpha2012_cps1', 'fbalpha2012_cps2', 'fceumm', 'nestopia', 'gambatte', 'gearcoleco', 'smsplus', 'genesis_plus_gx', 'picodrive', 'handy', 'mame2003_plus', 'mame2003', 'mednafen_ngp', 'mednafen_pce', 'mednafen_pcfx', 'pcsx_rearmed', 'mednafen_psx_hw', 'mednafen_wswan', 'mgba', 'mupen64plus_next', 'parallel_n64', 'opera', 'ppsspp', 'prosystem', 'snes9x', 'stella2014', 'virtualjaguar', 'yabause', 'puae', 'vice_x64sc', 'vice_x128', 'vice_xpet', 'vice_xplus4', 'vice_xvic', 'dosbox_pure'];
const want = process.argv.slice(2);
const cores = want.includes('all') ? ALL : want.filter((c) => ALL.includes(c));
const unknown = want.filter((c) => c !== 'all' && !ALL.includes(c));
if (unknown.length) console.warn('Unknown cores ignored: ' + unknown.join(', '));
if (!cores.length) { console.log('Usage: npm run emu:install -- <core ...|all>\nCores: ' + ALL.join(' ')); process.exit(1); }
const pkgs = ['@emulatorjs/emulatorjs@4.2.3', ...cores.map((c) => '@emulatorjs/core-' + c + '@4.2.3')];
const r = spawnSync('npm', ['install', '--save-exact', ...pkgs], { stdio: 'inherit' });
process.exit(r.status ?? 1);
