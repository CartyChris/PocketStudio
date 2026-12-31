/* Websites worth knowing: free games, mods for games you own, lessons, art and sound. Only places that share what they
   may share. tests/links/links.mjs opens every address; run it after a change. */
export type SiteGroup = 'games' | 'web' | 'mods' | 'learn' | 'art';
export interface Site { name: string; url: string; group: SiteGroup; about: string; /** Consoles or topics, for the search. */ tags: string; /** Something to know before going there. */ note?: string }
export const SITE_GROUPS: [SiteGroup, string, string][] = [
  ['games', 'Console games, free to download', 'Homebrew: new games by hobby developers, shared by the people who made them.'],
  ['web', 'Free computer and web games', 'To play, and often with source code to learn from.'],
  ['mods', 'Mods, translations and cheats', 'Patches and hacks for games you own. Add your game and the patch to a project, then pick the patch in Preview.'],
  ['learn', 'Learn to make games', 'Guides that the makers of these consoles\u2019 games use themselves.'],
  ['art', 'Art, sound and palettes', 'Read the licence on each page: some ask you to name the artist.']
];
export const SITES: Site[] = [
  { name: 'Homebrew Hub', url: 'https://hh.gbdev.io/', group: 'games', about: 'The biggest archive of Game Boy, GBA and NES homebrew. Most of it is in the Games tab here.', tags: 'game boy color advance gba nes gb' },
  { name: 'itch.io: Game Boy', url: 'https://itch.io/games/free/tag-gameboy', group: 'games', about: 'Free games by independent makers, many with a ROM to download.', tags: 'game boy gb gbc roms' },
  { name: 'itch.io: Game Boy Advance', url: 'https://itch.io/games/free/tag-gba', group: 'games', about: 'Free GBA games, among them the entries of the GBA Jam.', tags: 'gba advance roms' },
  { name: 'itch.io: NES', url: 'https://itch.io/games/free/tag-nes', group: 'games', about: 'Free NES and Famicom games.', tags: 'nes famicom roms' },
  { name: 'itch.io: SNES', url: 'https://itch.io/games/free/tag-snes', group: 'games', about: 'Free Super Nintendo games.', tags: 'snes super nintendo roms' },
  { name: 'itch.io: Mega Drive and Genesis', url: 'https://itch.io/games/free/tag-sega-genesis', group: 'games', about: 'Free Genesis games.', tags: 'sega genesis mega drive roms' },
  { name: 'itch.io: Nintendo 64', url: 'https://itch.io/games/free/tag-n64', group: 'games', about: 'Nintendo 64 homebrew and games in its style.', tags: 'n64 nintendo 64 roms' },
  { name: 'itch.io: PlayStation homebrew', url: 'https://itch.io/games/free/tag-ps1', group: 'games', about: 'PlayStation homebrew and games in its style. Look for a .exe or .cue file.', tags: 'psx ps1 playstation roms' },
  { name: 'RetroBrews', url: 'https://github.com/retrobrews', group: 'games', about: 'Homebrew collections for NES, SNES, GBA, Genesis and Master System, approved by their authors for that project.', tags: 'nes snes gba genesis master system roms' },
  { name: 'SMS Power! homebrew', url: 'https://www.smspower.org/Homebrew/Index', group: 'games', about: 'Everything for Master System, Game Gear and SG-1000, with yearly contests.', tags: 'sega master system game gear sg-1000 roms' },
  { name: 'GameBrew', url: 'https://www.gamebrew.org/', group: 'games', about: 'A wiki of homebrew for DS, GBA, PSP, Wii, 3DS and more, sorted by kind.', tags: 'ds nds gba psp wii 3ds roms' },
  { name: 'PDRoms', url: 'https://pdroms.de/', group: 'games', about: 'News and files of homebrew for old consoles since the 1990s.', tags: 'news all consoles roms' },
  { name: 'N64brew', url: 'https://n64brew.dev/wiki/Main_Page', group: 'games', about: 'Home of the Nintendo 64 homebrew scene and its game jams.', tags: 'n64 nintendo 64' },
  { name: 'itch.io: free games', url: 'https://itch.io/games/free', group: 'web', about: 'Hundreds of thousands of free games. Many run in the browser.', tags: 'pc windows mac web indie' },
  { name: 'Game Jolt', url: 'https://gamejolt.com/games', group: 'web', about: 'Free indie games with a big community.', tags: 'pc windows web indie' },
  { name: 'js13kGames', url: 'https://js13kgames.com/', group: 'web', about: 'Web games of at most 13 KB, all with source code. Import one from GitHub and take it apart.', tags: 'javascript html5 source code' },
  { name: 'PICO-8 cartridges', url: 'https://www.lexaloffle.com/bbs/?cat=7', group: 'web', about: 'Thousands of tiny games for an imaginary console, each with its code.', tags: 'pico-8 fantasy console lua' },
  { name: 'TIC-80', url: 'https://tic80.com/play', group: 'web', about: 'A free and open imaginary console with games to play and open up.', tags: 'tic-80 fantasy console' },
  { name: 'WASM-4', url: 'https://wasm4.org/play', group: 'web', about: 'Small WebAssembly games written in Rust, C, Zig and more.', tags: 'webassembly rust zig fantasy console' },
  { name: 'DOS HAVEN', url: 'https://www.doshaven.eu/', group: 'web', about: 'New games for MS-DOS.', tags: 'dos pc homebrew' },
  { name: 'ROMhacking.net', url: 'https://www.romhacking.net/', group: 'mods', about: 'Twenty years of hacks, translations and tools.', tags: 'patches ips bps translation hack snes nes gba', note: 'No new entries since August 2024; what is there can still be read.' },
  { name: 'Romhack Plaza', url: 'https://romhackplaza.org/', group: 'mods', about: 'New hacks and translations as patches.', tags: 'patches ips bps translation hack' },
  { name: 'SMW Central', url: 'https://www.smwcentral.net/', group: 'mods', about: 'Level hacks, graphics, music and tools for Super Mario World, shared as patches.', tags: 'snes mario patches bps levels' },
  { name: 'Data Crystal', url: 'https://datacrystal.tcrf.net/wiki/Main_Page', group: 'mods', about: 'Maps of what is where inside a game: RAM, text tables, graphics. What you need to make your own mod.', tags: 'rom map ram map text table hacking' },
  { name: 'The Cutting Room Floor', url: 'https://tcrf.net/The_Cutting_Room_Floor', group: 'mods', about: 'Unused levels, art and debug menus left inside games, with the codes to reach them.', tags: 'unused content debug menu codes' },
  { name: 'GameHacking.org', url: 'https://gamehacking.org/', group: 'mods', about: 'Cheat codes for nearly every console. Type them into ROM Lab or the player.', tags: 'cheats game genie gameshark action replay' },
  { name: 'ModDB', url: 'https://www.moddb.com/mods', group: 'mods', about: 'Mods for computer games since 2002.', tags: 'pc mods total conversion' },
  { name: 'Nexus Mods', url: 'https://www.nexusmods.com/', group: 'mods', about: 'Mods for PC games such as Skyrim and Stardew Valley.', tags: 'pc mods skyrim stardew' },
  { name: 'Pan Docs', url: 'https://gbdev.io/pandocs/', group: 'learn', about: 'The complete description of the Game Boy.', tags: 'game boy gbc hardware reference' },
  { name: 'Game Boy assembly tutorial', url: 'https://gbdev.io/gb-asm-tutorial/', group: 'learn', about: 'From nothing to a working game, step by step.', tags: 'game boy assembly beginner' },
  { name: 'GB Studio', url: 'https://www.gbstudio.dev/docs/', group: 'learn', about: 'Make Game Boy games by drawing and dragging, without code.', tags: 'game boy no code beginner' },
  { name: 'Tonc', url: 'https://gbadev.net/tonc/', group: 'learn', about: 'The classic course for GBA games in C.', tags: 'gba advance c course' },
  { name: 'NESdev Wiki', url: 'https://www.nesdev.org/wiki/Nesdev_Wiki', group: 'learn', about: 'All about programming the NES, with guides for beginners.', tags: 'nes famicom assembly c' },
  { name: 'SNESdev Wiki', url: 'https://snes.nesdev.org/wiki/SNESdev_Wiki', group: 'learn', about: 'The same for the Super Nintendo.', tags: 'snes super nintendo assembly' },
  { name: 'SGDK', url: 'https://github.com/Stephane-D/SGDK/wiki', group: 'learn', about: 'Genesis games in C. PocketStudio builds with this kit.', tags: 'sega genesis mega drive c' },
  { name: '8bitworkshop', url: 'https://8bitworkshop.com/', group: 'learn', about: 'Examples for a dozen old machines that you can change in the browser.', tags: 'nes atari game boy arcade examples' },
  { name: 'Godot documentation', url: 'https://docs.godotengine.org/en/stable/getting_started/first_2d_game/index.html', group: 'learn', about: 'Your first 2D game with a free, modern engine. Export it for the web and run it here.', tags: 'godot engine 2d 3d beginner' },
  { name: 'MDN: game development', url: 'https://developer.mozilla.org/en-US/docs/Games', group: 'learn', about: 'Web games with canvas, sound and controllers.', tags: 'javascript html5 canvas web beginner' },
  { name: 'Red Blob Games', url: 'https://www.redblobgames.com/', group: 'learn', about: 'Path finding, hexagons and noise, explained with things to play with.', tags: 'algorithms pathfinding maps math' },
  { name: 'OpenGameArt', url: 'https://opengameart.org/', group: 'art', about: 'Sprites, tiles, music and sounds under free licences.', tags: 'sprites tiles music sound' },
  { name: 'Kenney', url: 'https://kenney.nl/assets', group: 'art', about: 'Tens of thousands of clean game pictures and sounds, free of any conditions (CC0).', tags: 'sprites tiles 3d sound cc0' },
  { name: 'Lospec', url: 'https://lospec.com/palette-list', group: 'art', about: 'Colour palettes and lessons for pixel art, also for four-colour screens.', tags: 'palette pixel art colours' },
  { name: 'Freesound', url: 'https://freesound.org/', group: 'art', about: 'A huge collection of recorded sounds.', tags: 'sound effects samples' }
];
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
/** Sites that fit all the words, best first. */
export function findSites(q: string, group?: SiteGroup): Site[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return SITES.filter((s) => (!group || s.group === group) && words.every((w) => norm(s.name + ' ' + s.about + ' ' + s.tags + ' ' + SITE_GROUPS.find((g) => g[0] === s.group)![1]).includes(w)));
}
/** For a question in plain words: the sites that fit any of them, best first. */
export function suggestSites(words: string[], groups: SiteGroup[]): Site[] {
  const w = words.map(norm), has = (text: string, x: string) => new RegExp('(^|[^a-z0-9])' + x.replace(/[^a-z0-9]/g, '\\$&')).test(norm(text));
  return SITES.filter((s) => groups.includes(s.group)).map((s): [Site, number] => [s, w.reduce((n, x) => n + (has(s.tags + ' ' + s.name, x) ? 2 : has(s.about, x) ? 1 : 0), 0)]).filter((e) => e[1]).sort((a, b) => b[1] - a[1]).map((e) => e[0]);
}
