# PocketStudio

**Live: [pocket-studio-one.vercel.app](https://pocket-studio-one.vercel.app)**. Build, run and AI-upgrade web apps and games from your phone or computer.

PocketStudio is a Next.js app. Projects live in each visitor's browser, the AI uses each visitor's own key (several providers are free), and the optional cloud terminal runs in Vercel Sandbox.

![PocketStudio on a computer: the code of an NES game next to the running game](docs/screenshots/desktop-code.webp)

| Start from an idea | A SNES game | A Genesis game | Pick a free AI |
|---|---|---|---|
| ![Home screen on an iPhone](docs/screenshots/iphone-home.webp) | ![A SNES platform game with touch buttons](docs/screenshots/iphone-snes.webp) | ![A Genesis game with touch buttons](docs/screenshots/iphone-genesis.webp) | ![The list of free AI providers](docs/screenshots/iphone-ai.webp) |

| A PlayStation game | A Nintendo 64 game |
|---|---|
| ![A 3D PlayStation game built in the browser](docs/screenshots/desktop-playstation.webp) | ![A 3D Nintendo 64 game built in the browser](docs/screenshots/desktop-n64.webp) |

| Find a free game | Play it | Ask for mods and guides |
|---|---|---|
| ![A free game in Discover on an iPhone](docs/screenshots/iphone-discover.webp) | ![A Game Boy Advance game with touch buttons](docs/screenshots/iphone-library-gba.webp) | ![Search results for mods with their sources](docs/screenshots/iphone-ask.webp) |

All screenshots come from the live site, taken by the `live` workflow with an iPhone profile in WebKit and with Chrome. The pictures of the code editor and of the AI list are from 2026-12-24, the others from 2026-12-30.

## Install it as an app

- **iPhone and iPad**: open the site in Safari, tap **Share**, then **Add to Home Screen**. Do this before you start projects: the installed app keeps its own storage, separate from Safari.
- **Mac**: in Safari, **File → Add to Dock**. In Chrome or Edge, use the install button in the address bar.
- **Windows, Linux, ChromeOS**: the install button in the address bar of Chrome or Edge.
- **Android**: Chrome's menu, then **Install app**.

It opens without a connection after one visit. The first screen loads first; the tools, the terminal and the rest are fetched in quiet moments after that. With data saving on, or on a connection the browser reports as slow (Chrome and Edge tell), each part is fetched when you first open it, so open what you want to use offline once. Compilers and emulators you have used also keep working offline (Nintendo DS, N64 and disc systems need a connection).

## What it does

- **First screen**: your last project to carry on with, the others with pictures (search, order, kinds and pins from five projects), the idea box, all tools in one section, and templates in groups.
- **Code**: Monaco (the VS Code editor, with IntelliSense workers) on computers, and CodeMirror 6 with a code key bar on phones. You can switch in Settings. It formats code, shows problems while you type, and marks runtime errors on the line that threw.
- **Preview**: a sandboxed live preview that runs without a build step. It handles:
  - HTML/CSS/JS, plus TypeScript, TSX and JSX (compiled in the browser by esbuild-wasm).
  - npm imports (`import confetti from 'canvas-confetti'`), resolved via esm.sh.
  - Python (Pyodide, CPython 3.14) and Markdown.
  - Images, audio, video and 3D models.
  - Godot, Unity, Bevy, Macroquad and Emscripten web builds; Unity's `.br`/`.gz` builds are decompressed in the browser (see **Game engines** below).
  - Standalone `.wasm` programs (WASI: Rust, C, Zig, Go, SwiftWasm) with stdin, arguments and exit codes.
  - React Native code, through react-native-web (the **React Native (web)** template).
  - Console games: cartridge systems start at once in **PocketCore**, the built-in emulator set; EmulatorJS covers 35 systems in all (see **Games and ROM mods** below).

  The preview also includes:
  - A console with a JavaScript prompt, a network list, screen sizes and more (see **Preview tools** below).
  - Click-to-line errors.
  - A guard that ends endless loops.
  - Export to one offline HTML file.
- **Game to HTML file**: turn a ROM, or a game you built here, into one web page with the game and its emulator inside (see **Port games to HTML** below).
- **Console game maker**: C for 14 consoles and assembly for the rest, compiled in the browser, with 60 complete example games (see **Make console games** below).
- **AI agent**: works in steps with tools. It writes code, builds, plays the game, looks at the screenshots, fixes what it finds and only then says it is done (see **The AI agent** below). The switch next to the message box turns it into a plain chat with a reviewable diff.
- **Level Studio** and **Tune Lab**: paint levels and write chiptune music, for web games and consoles (see below).
- **Share**: a link, a QR code, files, or a commit on GitHub (see **Share and save to GitHub** below).
- **Nothing gets lost**: Recently deleted, checkpoints, two-tab protection and one-file backups (see **Safekeeping** below).
- **AI**: describe an app and the AI writes it, or ask it to mod a game. Then ask for changes. Works with free providers, or with your own Claude or OpenAI key (see **AI providers** below).
  - The AI sees the project's files, plus `AGENTS.md` if present.
  - You can attach screenshots or sketches, and pick an element in the preview to point at it.
  - Changes come back as a reviewable diff, either whole files or Aider-style SEARCH/REPLACE edits for big files.
  - Every apply saves a checkpoint in History, which you can compare or restore.
  - "Fix errors" sends the preview's errors to the AI.
- **Terminal**: a real Linux shell in a Vercel Sandbox microVM.
  - The project syncs both ways.
  - Agents started here get the studio's game tools as commands and as an MCP server (see **Game tools for terminal agents** below).
  - One tap installs and starts Claude Code, Codex, Gemini CLI, OpenCode, Qwen Code, Kimi CLI or Aider.
  - "Run dev server" starts the project's server and shows it in the preview.
- **Import**: GitHub (one or several repos, public or private), ZIP files, files and folders. Export a project as a ZIP.
- **Games and ROM mods**: run games for 35 systems, edit them in the ROM Lab, or ask the AI to mod them (details below). A **WebAssembly core** does patching, ROM identification, header checksums and text/palette scans. It is built from Rust, or from a **Zig** port with the same ABI when Rust isn't available, and has a byte-identical TypeScript fallback. Settings shows which core is running.
- **Creative tools**: **Surprise me** (a random app idea, with voice input for prompts), **Sound Lab** (retro sound effects exported as .wav) and **Pixel Studio** (draw and animate sprites, export PNGs and a sprite sheet). The templates are listed under **Templates** below.
- **Command palette**: press **Ctrl/⌘+K**, or tap the search button on a phone. Fuzzy search covers every action, view, file, project, template and theme. Anything that isn't a command becomes an AI prompt. **Ctrl/⌘+I** jumps to the AI composer, and **?** lists every shortcut.
- **Themes and app**: 15 themes, a custom accent, and text size and spacing settings. Every theme is automatically adjusted to meet WCAG AA contrast (4.5:1) for text, muted text, accent text, status colours and syntax colours, on every surface and on translucent tints. A browser audit (`tests/audit/contrast.mjs`) measures every visible text node in every theme, including the Claude artifact build, and a test fails if one is below 4.5:1 (3:1 for large text). Screen-reader and keyboard use are checked with axe-core on every view at phone and desktop width. It installs as an app (PWA) and works offline after the first visit.

## Discover: free games, answers and websites

- **Games**: 1,660 free homebrew entries (1,327 of them games) for Game Boy, Game Boy Color, GBA, NES, SNES, Genesis and Master System, from [Homebrew Hub](https://hh.gbdev.io/) and [RetroBrews](https://github.com/retrobrews). Search, filter, tap **Play**: the game is fetched from its collection, checked, and opened as a project with its saves, its makers and its licence (`ABOUT.md`). Change it in ROM Lab or with the AI. 23 games come with the site and need no other server; their licence texts are in `library/bundled/LICENSES.txt`.
- **Ask**: a research chat for free games, mods, help with a game and lessons. It searches PocketStudio's library and guides, itch.io, GameBanana, Modrinth, SMW Central, GitHub, StrategyWiki, Arqade, Wikipedia, Game Development and Retrocomputing Stack Exchange, MDN and Hacker News, reads pages, and answers with links. Any AI provider works; without one you get the plain results. Links the search did not return are removed from the answer, because models invent addresses. With a Claude, OpenAI or OpenRouter key you can switch on their own search of the whole web (about 1 cent a search).
- **Websites**: 43 places for homebrew, web games, mods, lessons, art and sound. `node tests/links/links.mjs` opens each one.
- **The AI agent** has the same tools: `web.search`, `web.read`, `library.find`, `library.add`. It opens only addresses that came from a search, from a page it read or from you.
- **What is not here**: copies of commercial games, and sites that share them. Mods and patches need your own copy of the game.

`/api/web` does what a browser cannot: read a page as text, ask a search source that refuses the browser, and relay files from a fixed list of hosts. It answers this site only, limits requests, and refuses private addresses, also behind redirects and DNS names (`server/web.ts`).

The list is built by three scripts: `scripts/sweep.mjs` starts every file in PocketCore, `scripts/make-library.mjs` lists what ran and leaves out fan games of known brands, `scripts/bundle-library.mjs` adds the games whose licence allows passing them on.

## Workspace and shortcuts

- **Wide screens**: from 1000 px, Code or AI sits beside Preview with a divider you can drag, move with the arrow keys, and reset with a double-click. Buttons show code only, preview only or both. From 1400 px a files column can stay open; from 1700 px AI can sit beside Code and Preview.
- **Files**: folders, rename in place, move by dragging or with **Move to**, duplicate, delete several. After a rename or move it offers to update the references in other files, with a preview.
- **Search in all files**: match case, whole word, regular expressions, file patterns; replace one, one file or all, with a checkpoint first.
- **Tabs** close, move and remember the cursor and scroll place.

| Keys | What they do |
|---|---|
| Ctrl/⌘+K | Command palette |
| Ctrl/⌘+Enter, Ctrl/⌘+S | Run, save now |
| Alt/⌥+1 to 5 | Projects, Code, Preview, AI, Terminal |
| Ctrl/⌘+P, Ctrl/⌘+Shift+F | Go to a file, search in all files |
| Ctrl/⌘+Shift+O, Ctrl+G | Go to a function, class or label; go to a line |
| Ctrl/⌘+B, Ctrl+` | Files column, console |
| ? | The whole list, when you are not typing |

## Preview tools

| Tool | What it does |
|---|---|
| Console | Filters by level, text search, repeated lines counted, values that open, groups, tables and timers |
| Network | What the page asked for: address, status, size, time, and a plain reason when it failed. Authorization headers and bodies are not shown. |
| Endless loops | A loop in your scripts that keeps the page busy for 4 seconds ends with an error that names its line (Settings turns this off). Minified files, files over 500,000 characters and engine builds are not covered. |
| Styles | With **Run on every edit** on, a changed stylesheet is swapped in without starting the page again |
| Performance | Frames per second, worst frame, long tasks, and memory where the browser tells |
| Pictures and clips | Save a picture; record the page's canvas for up to 60 seconds as MP4 or WebM, where the browser can |
| Screen sizes | Small phone to desktop, or your own size, turned and scaled to fit |

The preview frame has no storage of its own, because it is closed off from the studio. Stand-ins cover `localStorage` and IndexedDB (kept with the project, with size limits), `sessionStorage`, cookies, page history, `window.open` and the clipboard.

## Templates

28 to start from, most of them single small projects without packages:

| Group | Some of them |
|---|---|
| Games | Neon Breakout, Tiny Platformer, Level pack platformer, **Deep Below** (dungeon crawler), **Night Circuit** (road racer), **Hold the Hill** (tower defence) |
| Apps | **Where It Goes** (money tracker), **Pocket Synth** (keyboard, drum machine, WAV files), **Slides from text**, dashboard, to-do list |
| Learn | Blank page, React + TypeScript, Python, multi-file site, WebAssembly |
| Console | Homebrew and starters for GBA, DS, Game Boy, NES, Master System and Atari 2600 |

React projects whose only npm package is React use the copy this site ships, so they start without the internet. Any other package brings React from esm.sh too.

## Level Studio

Paint tile maps up to 256 by 256 with a finger or a mouse: pencil, line, rectangle, fill, select and copy, undo, zoom.

- **Layers**: background, main, foreground, and objects (start, enemy, coin, door, sign, your own).
- **Tiles**: three built-in sets (meadow, cave, night city), built-in sprites, or a picture from your project cut into tiles. Each tile is solid, one-way, a hazard, a ladder, water, a coin or nothing. Ground draws its own edges, looking at the four neighbours of each tile.
- **Play** drops a character into the level, seen from the side or from above.
- **Files**: levels are saved as `levels/<name>.level.json`, plain text the AI can change too (`kb/level-format.md`). Exports: a small loader for web games, a picture, CSV, a C header, and tables for 6502 and Z80 assembly.
- **New game from this level** makes a complete web platformer.

## Tune Lab

Four channels (two pulse, one bass, one drums) with patterns of 16 to 64 steps and 16 instruments.

- **Write** in a piano roll or a grid, with the keys on the screen, the computer keyboard, or a MIDI keyboard where the browser allows it. Lock to a scale, stamp chords.
- **Give me a start** writes an original tune from a mood and a number; the same two always give the same tune. It can also vary a pattern, or add a bass line or drums.
- **Files**: saved as `music/<name>.tune.json`. Exports: WAV, a JavaScript player for web games, MIDI (import too), and source for the open console project.

Console music players exist for NES, Game Boy, Game Boy Color, Master System, Game Gear and Game Boy Advance. The other consoles have none yet. The lab says what a console had to drop.

## Share and save to GitHub

| Way | What happens |
|---|---|
| Link | The whole project travels inside the address, after the `#`, so it is not sent to any server when opened. Up to 32 KB works everywhere, up to 200 KB in most apps; larger projects need a ZIP or GitHub. |
| QR code | For links short enough to scan |
| Files | ZIP, one HTML file, and the ROM for console projects |
| GitHub | One commit to a repository of yours, from the browser straight to `api.github.com` |

- **Opening a link** asks first, lists the files, and makes a new project. Nothing in it runs until you press Run.
- **Left out**: chat, saved games, checkpoints, BIOS files, `.env` files and anything that looks like a key. The sheet says which files and why. It knows common kinds of keys, not every password. The ZIP holds every file.
- **GitHub** needs a fine-grained token with **Contents: Read and write** for that repository. It is forgotten when the page closes unless you ask to remember it. Branches are never forced: if a branch moved, you are offered a new one. A public repository is named and needs a yes.

## Safekeeping

- **Recently deleted** keeps a deleted project for 30 days.
- **Checkpoints** come before deletes, imports and AI changes. If one cannot be saved, the step stops and asks.
- **Two tabs** on one project follow each other. If both changed it, you choose: keep both, yours, or the other. The one that gives way becomes a checkpoint.
- **Backup** (Settings): one ZIP with all projects, chats, saves, settings and, if you want, checkpoints. API keys and tokens are never in it, and neither is Recently deleted. Restoring never replaces a project: a different version comes in as a copy.
- **Safari** can clear a site's data after a week without a visit. The studio asks the browser to keep it, but only a backup, or the installed app, is sure to help.

## Game engines

Open **Game engines** (Projects screen, or the command palette) with a project that holds a web export. PocketStudio names the engine, explains what will and will not work, runs it in Preview, and can save it as one HTML file.

- **Unity WebGL**: `index.html` plus `Build/` and `TemplateData/`. Brotli, gzip and uncompressed builds all run (files are unpacked by content, so gzip bytes under a `.br` name also work). The `.data` pack opens in the Pack Editor.
- **Godot 3 and 4**: `.pck` plus the engine files. Godot 4.3+ with **Thread Support off** runs anywhere. Threaded exports (always the case for 4.0 to 4.2) need cross-origin isolation, which a sandboxed preview does not have: the lab says so before you press Run.
- **Rust (Bevy, Macroquad, wasm-bindgen), Emscripten, Defold, Flutter web**: recognised, with notes. Macroquad is a single small `.wasm` and the easiest to run.
- **Standalone WebAssembly**: a `.wasm` with no HTML runs as a program (hand-written WASI preview1: arguments, environment, clock, random, stdin, stdout/stderr, exit). Modules without `_start` list their exports so you can call them. There are no files or sockets. The **WebAssembly (WASI)** template includes a real 224-byte sample.
- **Pack Editor**: list the files inside a Unity `.data` or Godot `.pck`, edit text (levels, configs), replace any file, download one, and save the pack back into the project. The pack is rebuilt byte-exactly and re-read to check it.
- **What "modify" means**: you can change the page, scripts and styles around the game, replace files in its pack and repack it. C# (Unity) and GDScript (Godot) that were compiled into the build cannot be recompiled in a browser; change them in the engine and re-export.
- **Swift and React Native**: SwiftWasm command-line code runs as WASI. SwiftUI, UIKit and JavaScriptKit apps need Apple frameworks and do not run in a browser. React Native screens run through react-native-web (core components, no native modules).

Limits you should know: the Godot pack writer was written from the published format and checked against an independent writer in the tests and by MD5, but **not against a pack exported by a real Godot**; the Unity pack format is the documented `UnityWebData1.0` and was likewise not tested against a real Unity build. If a repacked build misbehaves, keep the original and tell us which engine version it came from. Repacked compressed packs are stored gzip-compressed under the original name, which Preview handles; if you host the build yourself, serve it with the matching `Content-Encoding`.

## Games and ROM mods

**Systems.** NES, SNES, Game Boy / Color, GBA, Nintendo DS, N64, Virtual Boy, PlayStation, PSP, Genesis / Mega Drive, Master System, Game Gear, Sega CD, 32X, Saturn, Atari 2600 / 5200 / 7800 / Lynx / Jaguar, ColecoVision, PC Engine, PC-FX, Neo Geo Pocket, WonderSwan, 3DO, arcade (FinalBurn Neo, MAME 2003+), MS-DOS, Amiga and the Commodore 8-bits. All run in [EmulatorJS](https://github.com/EmulatorJS/EmulatorJS) (libretro cores compiled to WebAssembly). The Preview bar picks the system and core; shared extensions (`.bin`, `.iso`, `.cue`…) are identified from the file's bytes.

- **Discs**: put the `.cue`/`.m3u` next to its tracks and run the sheet; the tracks are packed together for the emulator.
- **BIOS**: systems that need or benefit from one (Sega CD, 3DO, PC-FX, ColecoVision, Atari 5200, PlayStation, Saturn, Lynx…) read it from a `bios/` folder in the project. You supply BIOS files you own; PocketStudio names the file it is missing.
- **Saves**: the emulator's save-state button stores `saves/<game>.state` in the project; the next run resumes from it (Preview → Resume). In-game saves are kept as `saves/<game>.srm`.
- **Threads**: PSP and DOS need `SharedArrayBuffer`, which the cross-origin-isolated preview provides.

**How reliable it is.** On 2026-12-30 a script started 1,970 ROM files from Homebrew Hub and RetroBrews in PocketCore and played each for 18 seconds. 1,922 (97.6%) drew and kept running, up from 1,795 (91.1%) before that day's fixes; of the 1,510 marked as games, 1,501 (99.4%). Many of the rest are tools and test programs with one still picture. 1,960 of 1,964 save states brought back exactly the same half second. The fixes: ZIP and gzip files named like cartridges, wrong extensions, `.cgb`, unusual headers, and Master System games with a taller picture. A file that is no game is now explained in words.

**ROM Lab** (Preview → ROM Lab, or tap a ROM in Code) shows a ROM's header and checksum, and lets you edit it:
- **Text**: the text found in the ROM, with offsets. Edit a line in place.
- **Colours**: 15-bit palettes (GBA, DS, SNES). Pick a swatch and change it.
- **Tiles**: graphics viewer for 4bpp, NES, Game Boy and SNES tiles.
- **Hex**: raw bytes.
- **Cheats**: Game Genie / Action Replay / GameShark codes, shown in the emulator menu.

Every edit goes into `mods/<game>.mod.json`, a plain text file the AI can also write:

```json
{ "rom": "color-lab.nes", "enabled": true, "fixChecksum": true,
  "ops": [
    { "type": "text",  "find": "POCKETFORGE NES", "to": "MY FIRST MOD!" },
    { "type": "bytes", "at": "0x7e", "from": "0F010914", "to": "0F122A16" },
    { "type": "color", "at": "0xbc0", "index": 0, "from": "#52ffd6", "to": "#ff5fb4" }
  ],
  "cheats": [{ "desc": "Infinite lives", "code": "SXIOPO", "verified": false }] }
```

- Every edit quotes what it replaces (`from`, or a unique `find`). An edit aimed at the wrong place is refused rather than corrupting the ROM.
- Mods are applied to a copy at run time; your original ROM is never changed. The header checksum is repaired afterwards (GBA, GB, DS, N64, Genesis, SNES).
- Turn a mod on or off with the Mod checkbox. Export it as a BPS or IPS patch to share it.
- **Mod with AI**: ask "make the title say …" or "make the player pink". The AI gets the ROM's facts (system, header, text and palettes with exact offsets) and writes the mod file. Before you apply it, the review card shows a dry run against the real ROM, listing which edits apply and which were refused and why.

**Game templates**: *NES homebrew + AI mod* (a 6502 program with its source and an example mod) and *GBA homebrew* (with a recolour mod). Both are original code written for PocketStudio.

**Where the cores come from.** By default the cores load from the EmulatorJS CDN on first use. To self-host them (offline, no CDN dependency), install the cores you want and build:

```bash
npm run emu:install -- mgba fceumm snes9x pcsx_rearmed   # or: all  (about 330 MB)
npm run build        # copies the installed cores to public/vendor/emulatorjs
```

This adds the packages to `package.json` (pinned to 4.2.3, so the loader and cores always match), so Vercel builds self-host them too. Self-hosted cores are used automatically; anything not installed still loads from the CDN. Set `PF_EMU_CORES=mgba,fceumm` to choose cores at build time.

## AI providers

Pick one in the AI tab. **Claude (Anthropic)** and **OpenAI** work with your own API key and are paid: they bill your API account, which a Claude or ChatGPT subscription does not include. Their model lists are read live. Every provider below has a free tier as of October 2026 (they change often; each card links to the provider's own page).

| Provider | What is free | Get a key |
|---|---|---|
| Built-in AI | Whatever the site owner set up (see `PF_FREE_AI_KEY`). No account for visitors. | none |
| OpenRouter | Models marked free (about 50 requests a day, 1,000 with $10 of credit). One-tap sign-in. | [openrouter.ai/keys](https://openrouter.ai/keys) |
| Google Gemini | Flash models, daily caps. Outside the EU/UK free-tier prompts may be used by Google. | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| Groq | About 1,000 requests a day, very fast, ~8,000 tokens a minute (big projects get trimmed context). | [console.groq.com/keys](https://console.groq.com/keys) |
| Cerebras | Free trial tier: 1M tokens a day, 5 requests a minute. | [cloud.cerebras.ai](https://cloud.cerebras.ai) |
| Mistral | Free plan with a monthly allowance; includes Codestral. | [console.mistral.ai](https://console.mistral.ai/api-keys) |
| NVIDIA | 1,000 developer credits (up to 5,000), 40 requests a minute; DeepSeek, Kimi and more. | [build.nvidia.com](https://build.nvidia.com/settings/api-keys) |
| Hugging Face | Small monthly credit, many open models. | [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens) |
| Pollinations | Free tier with a daily allowance. | [enter.pollinations.ai](https://enter.pollinations.ai) |
| OVHcloud | **No account at all**: 2 requests a minute per model. | none |
| Your computer | Ollama or LM Studio: free, private, any model. | none |
| Any OpenAI-compatible API | DeepSeek, Together, Venice, a self-hosted server… | theirs |

- **Keys stay in the browser.** Calls go straight to the provider when it allows that. Groq doesn't accept calls from browsers (no CORS), so Groq and NVIDIA always go through this site's relay (`/api/ai/chat`). If a direct call to any other provider fails, it retries through the relay. The relay can only reach the fixed provider addresses listed in `lib/ai/providers.ts`, uses the key for that one request, and never stores or logs it. Local and custom addresses are never relayed.
- **Uncensored models.** The model picker has a **Fewer refusals** filter for uncensored fine-tunes (Dolphin, Venice, Hermes…). The free one on OpenRouter is *Venice Uncensored* (`cognitivecomputations/dolphin-mistral-24b-venice-edition:free`); with Ollama, try `dolphin3` or `dolphin-mistral`. They refuse less often (cheats, ROM hacking), but they are weaker at exact code and JSON than mainstream models. The mod dry run catches their mistakes before anything is applied. Mainstream models rarely refuse ordinary ROM modding anyway.
- **Small free tiers get less context.** Each provider has a context cap (Groq ~5k tokens), so the project files and ROM facts sent are trimmed to fit.
- **Local models.** Start Ollama with `OLLAMA_ORIGINS=*` (or turn on CORS in LM Studio) so the site may call it. This works on the computer running the model.
- **Long replies**: an answer that is cut off is asked for the rest and joined, in up to four parts.
- **Waits**: when a provider says to wait, a countdown shows with **Try now**. An answer that goes silent is asked for again. When a free tier runs out you can go on with another connected provider; a setting does that by itself, only with providers that have a free tier.
- **Token counts** under each answer and per project, only as far as the provider reports them. A cost is shown when the provider or OpenRouter's price list gives one, and says when it is worked out from the list.
- GitHub Models was retired in July 2026, so it is not offered.

## Port games to HTML

**Projects > Game to HTML file** (or **Preview > HTML** in a project) writes a single `.html` file with the game, its emulator and a player: touch buttons, keyboard and gamepad, battery saves and save states, rewind, speed, cheats, and Sharp, CRT, LCD or Smooth pictures. It needs no server and no network, and also runs from disk. Mods and patches are applied first.

| Game | Emulator inside | Typical size |
|---|---|---|
| GBA, Game Boy / Color, NES, SNES, Genesis, Master System, Game Gear, Atari 2600 and 7800, Lynx, PC Engine, PlayStation programs | PocketCore | 0.3 to 1.5 MB plus the game |
| Nintendo DS, N64, discs and other systems | EmulatorJS | 3 to 6 MB plus the game |

- **Do not sell** HTML files of SNES, Genesis, Master System or Game Gear games: the licences of Snes9x and Genesis Plus GX allow non-commercial use only. The studio says so when it makes one.
- **Controls**: change every key and gamepad button, turbo per button, and two players on NES, SNES, Genesis, Master System, Atari 2600 and 7800, PC Engine and PlayStation. Kept per system.
- **Touch**: size, see-through, left-handed, and moving each part.
- **Saves**: six slots with pictures, undo, and one file to take them along.
- **Cheats**: type a code, name it, switch it on. It says what is wrong with a code it cannot read.
- **Picture and speed**: the console's own shape, square pixels or filled; whole-number sizes; eight palettes for one-colour Game Boy games; half to four times speed, and one frame at a time.
- **Clips**: up to 60 seconds with sound, where the browser can record.
- These belong to the PocketCore player. EmulatorJS games have their own menu.
- Threaded emulators (PSP, DOS) cannot be packed into one file.
- Port games you made or may copy. The studio ships none.

## Make console games

A project with `rom.json` (`{ "system": "snes", "title": "My Game" }`) builds into a real cartridge image, in the browser, without a server. **Preview > Download ROM** saves it.

| Consoles | Language | Compiler |
|---|---|---|
| GBA, Nintendo DS | C with `pocket.h` | TinyCC and our linker |
| SNES | C with PVSnesLib | tcc816, WLA-DX |
| Genesis | C with SGDK | GCC 14 |
| PlayStation, N64 | C with a small 3D library | GCC 14 |
| NES, PC Engine, Lynx, Atari 7800 | C | cc65 |
| Game Boy / Color, Master System, Game Gear | C | SDCC |
| Game Boy / Color, NES, Master System, Game Gear, Atari 2600 | assembly | our own assemblers |

**Projects > New console game** opens 60 complete games (platformer, puzzle, racing, shooter and sports for 12 consoles) to start from. They, the C compilers' WebAssembly builds and the hardware notes the AI reads come from [romdev](https://github.com/monteslu/romdev) by Luis Montes (MIT).

Limits: DS uses the top screen only, without touch or sound; no floating point on GBA, DS and the 8- and 16-bit consoles; 8-bit games are up to 32 KB (no bank switching). Everything was checked in emulators, not on real consoles; Game Boy and GBA hardware also needs the boot logo (`rgbfix -v`, `gbafix`).

**Mod safely**: your original ROM is never written to. **Safety check** plays the original and the changed game with the same buttons, and offers a `.bps` patch and one-tap rollback. **AI test** (the eye button) lets a vision model play and report.

## The AI agent

- **How it works**: `lib/agent/loop.ts` runs a text protocol that any chat model can follow, so it needs no provider-specific tool calling. "Done" is refused until the current version has been built and played or looked at.
- **Tools** (`lib/agent`, `lib/romtools`, `lib/assets`, `lib/kb`): read and search code, build, play with a button script and measure the result, compare two ROMs, look at and use the live preview, find text in any letter encoding, search RAM for lives or position, disassemble 8 CPU families, view tiles, write quoted mod edits, port to HTML, 194 original sprites and 12 songs (CC0) converted for each console, 60 example games, and 30 guides (`kb/*.md`).
- **Undo**: a checkpoint is made before every run.
- **Write to it while it works**: it reads your message at its next step. Until then you can take it back.
- **If the page closes**, the work so far is kept with the project. The AI tab then offers to continue or to forget it; continuing builds and checks again, because files may have changed.
- **Models without vision** get measurements and the picture as letters instead of screenshots.

## Game tools for terminal agents

`public/vendor/pocket/pocket.mjs` is the same tool set as one file for Node 20 or newer, without dependencies. The Terminal tab installs it next to the project and writes `AGENTS.md`, `CLAUDE.md` and the MCP settings for Claude Code, Codex and Gemini CLI. On your own computer:

```bash
npm run pocket -- help
npm run pocket -- start snes platformer "Paper Crane" --root ~/crane
npm run pocket -- play '[{"wait":240},{"press":["start"]},{"hold":["right"],"frames":60},{"shot":"run"}]' --root ~/crane
npm run pocket -- port "Paper Crane" --root ~/crane
claude mcp add pocket -- node "$PWD/public/vendor/pocket/pocket.mjs" mcp --root ~/crane
```

In a cloud terminal the tool downloads compilers from the studio's own address on first use. If that address has Vercel Deployment Protection, turn it off for production or set `POCKET_BASE` to a folder with `public/vendor`.

## Claude artifact version

`npm run build:artifact` (after `npm run build`, and `pip install py7zr`) writes a static copy to `dist-artifact/` that runs as a Claude artifact. An artifact page may only load its own files (plus a few script CDNs), cannot use `eval`, serves no archives, and has no server. So this build:
- **AI**: uses Claude itself through the artifact runtime. You approve it once; it runs on your own Claude account. Other providers are hidden, because the page can't call them.
- **Emulators**: all PocketCore systems, plus EmulatorJS for DS, N64, PlayStation discs, Sega CD and Famicom disks. EmulatorJS cores ship as their `.js`/`.wasm` parts and are packed in the browser, then read without `eval`.
- **Compilers and example games**: included, unpacked (artifacts serve no archives), about 85 MB in total and loaded only when a console is first used. PSP and DOS need threads and are left out.
- **Python**: Pyodide's files and the standard library (as JSON) are handed to the preview as project files. Dialogs are not allowed there, so `input()` gets its answers from a box under the program.
- **npm imports**: go through jsDelivr's ES-module builds.
- **Downloads**: ZIP and HTML exports, and files a previewed page wants to save, use the artifact's downloads permission.
- **Dialogs**: `alert()` in your own page shows a message inside the preview; `confirm()` and `prompt()` cannot wait there, answer at once and say so in the console.
- **Discover**: 23 games open with one tap; the others are a link to their file, because the page may not download from other sites. **Ask** uses Claude's own web search.
- **Missing**: the cloud terminal and GitHub import, which need the server. Import a ZIP instead.
- **Self-check**: Settings → *This copy* checks what the host allows, live.

`npm run test:artifact` runs it under a stand-in host that sends the artifact viewer's own security headers (`tests/artifact/serve.mjs`), with a simulated Claude runtime, on desktop and phone sizes.

## Deploy to Vercel (about 5 minutes)

1. Put this folder in a GitHub repo (or run `npx vercel` in it).
2. In Vercel, use **Add New → Project** and import the repo. Vercel detects the framework as Next.js, and the build command comes from `package.json`. Use Node 22.
3. Optional environment variables (see `.env.example`):
   - `PF_ACCESS_CODE`: turns on cloud terminals for people who know the code. Sandboxes are billed to your Vercel account, so share it carefully.
   - `GITHUB_TOKEN`: raises the GitHub API limit and allows private repos for everyone. Users can also paste their own token.
4. Deploy. The first build takes a few minutes:
   - It copies Monaco, esbuild, Pyodide and the Brotli decoder into `public/vendor`.
   - It installs a minimal Rust toolchain to build `pf-core.wasm`.
   - If Rust fails (or `PF_SKIP_RUST=1`), the build uses the prebuilt, self-tested Zig core in `zig/pf-core.wasm`. If that also fails its self-test, the app uses the TypeScript fallback. Settings → About shows which core is active.
5. Check `https://<your-domain>/api/health`. It reports the version, uptime and which features are switched on (terminal, built-in AI, cross-origin isolation), and never any keys.

**Cloud terminals.** On Vercel the Sandbox SDK authenticates with the project's OIDC token automatically, so no keys are needed. To run sandboxes from your own computer, run `vercel link && vercel env pull` to get `VERCEL_OIDC_TOKEN`. Each sandbox has 2 vCPUs and stops after the time you choose (up to 45 minutes on Hobby, longer on Pro). Users can add time or shut it down from the terminal menu.

**AI.** Nothing is required: visitors pick a provider and paste their own free key. To make AI work **with no setup for visitors**, set `PF_FREE_AI_KEY` to a free-tier key (Groq or Gemini recommended: about 1,000 requests a day) and `PF_FREE_AI_PROVIDER` to match. Visitors then see *Built-in AI* and can start straight away. Safeguards:
- Only listed models are allowed (`PF_FREE_AI_MODELS`). With an OpenRouter key and no list, only `:free` models are allowed, so your credits are never spent.
- Each visitor IP gets `PF_FREE_AI_LIMIT` requests an hour (default 30). The count is per server instance, so treat it as best effort.
- `PF_FREE_AI_CODE=1` restricts it to people who know `PF_ACCESS_CODE`.
- The key never reaches the browser.

**Preview links.** Vercel protects preview deployments of team projects with Vercel sign-in by default. Your production domain is public. Use it, or turn the protection off under Project → Settings → Deployment Protection.

## Run locally

```bash
npm install
npm run dev          # http://localhost:3000
npm run build && npm start
```

## How it works

| Piece | Where | Notes |
|---|---|---|
| Preview engine | `lib/preview/*` | Sandboxed iframe (`allow-scripts`, opaque origin). Files are sent as Blobs and become `blob:` URLs; the page is written into the frame. Imports are resolved with acorn plus an import map. TS/JSX are compiled with esbuild-wasm and source maps put errors on your lines. |
| Cross-origin isolation | `next.config.ts` | COOP `same-origin` and COEP `credentialless`, so `SharedArrayBuffer` works for threaded Godot builds and emulator cores. Turn it off with `PF_ISOLATION=0`. |
| Storage | `lib/core/store.ts` | IndexedDB: projects, binary blobs (up to 512 MB each) and checkpoints. Falls back to memory where IndexedDB is missing, and to plain buffers where the browser refuses to store Blobs (Safari private windows). |
| AI | `lib/ai/*`, `lib/studio/ai.ts`, `app/api/ai/*` | Provider registry (`providers.ts`), one streaming client for all OpenAI-compatible providers with relay fallback (`client.ts`), keys (`keys.ts`), the file-block protocol, context budgeting, review and apply. The relay and built-in AI live in `server/ai.ts`. |
| Rust core | `rust/pf-core` | IPS/UPS/BPS, CRC32, Myers line diff and SEARCH/REPLACE block matching. No dependencies. `scripts/build-wasm.mjs` builds it and self-tests it on deploy. |
| Zig core | `zig/pf-core.zig` | A port of the Rust core with the same `pf_*` ABI, tested byte for byte against the Rust fixtures. It compiles to 26 KB. Rebuild with `npm run build:zig` (uses `zig`, or `pip install ziglang`). |
| Server hardening | `server/access.ts` | Request bodies are size-capped while they stream in (413 instead of buffering a huge upload), same-origin checks guard the AI relay, and `X-Frame-Options` and `nosniff` headers are set. `/api/health` is the uptime probe. |
| Terminal | `server/pfterm.py`, `lib/terminal/client.ts`, `app/api/sandbox` | The browser connects straight to the sandbox (Functions cannot hold WebSockets). It uses Vercel's PTY WebSocket first, then pfterm's WebSocket, then SSE over HTTP. pfterm also syncs files. |
| Server routes | `app/api/*` | `access` (signed HttpOnly cookie, rate-limited), `sandbox`, `ai/chat`, `ai/models` (cached), and `github` (streams GitHub zipballs, capped at 150 MB). |

`pfterm.py` is a single file with only the standard library, and it works on any Linux host. The Terminal tab has **Use your own machine instead**, where users can point PocketStudio at a pfterm they run themselves (a VPS, Codespaces, Docker).

## Tests

```bash
npm test                 # unit + API routes (mocked upstreams), Zig core vs Rust fixtures, agent, storage, sharing, levels, tunes, player, terminal tools and MCP
node tests/audit/size.mjs   # how much JavaScript the first screen loads, after a build; fails above 273 kB gzipped (PF_FIRST_KB=<number> sets another limit, 0 only reports)
npm run test:rom         # one game per console is compiled, booted and played (13), and the starter templates in real cores
npm run test:prepare     # Rust fixtures + ABI stub + browser harness (needs cargo, clang)
npm run test:browser     # preview engine (67), terminal transport (21), Playwright; the React Native web template (10) only where react-native-web is installed, so not on GitHub
npm run build && npm run test:e2e        # end-to-end flows against `next start`, in Chromium: app, first screen, workspace, AI, templates, Discover, preview tools, player, Level Studio, Tune Lab, sharing, safekeeping, consoles
BROWSER=firefox node --test tests/e2e/browsers.test.mjs   # one tour of the studio in Firefox (or webkit, or chromium)
npm run build && node --test tests/e2e/faststart.test.mjs # parts that are fetched later: a failed download, and opening everything without the server
npm run test:webkit      # HTML ports of 11 consoles, and the studio with SNES, Genesis, PlayStation, DS and N64 games, in WebKit, Safari's engine (apt install webkit2gtk-driver xvfb)
npm run test:artifact    # the Claude artifact under the viewer's security headers: games, AI, downloads, safe areas, contrast in all 15 themes, every control at 320 to 430 px
LIVE_URL=https://your-site.vercel.app npm run test:live   # a deployed site in desktop Chrome and an iPhone profile in WebKit (npx playwright install chromium webkit)
npm run test:audit -- http://localhost:3000 local   # every template + axe-core on 8 views x 2 widths (npm i --no-save axe-core)
npm run test:emulator    # real EmulatorJS with self-hosted mGBA + FCEUmm: input, mods, AI mod, ROM Lab, saves (8)
cd rust/pf-core && cargo test --features ffi-check   # 18 Rust tests
```

`npm test` ran 496 tests on GitHub on 2026-12-30: 487 passed and 9 were skipped because they need the Rust fixtures, which the `preview` job makes first. The first screen loaded 256.5 kB of JavaScript, gzipped, out of 1,456 kB for the whole studio.

### Browsers tested

Only what the workflows in `.github/workflows` run:

| Workflow | Browsers |
|---|---|
| `check` | none: types, unit tests, build, size of the first screen |
| `browser`, on `upgrade/**` branches and pull requests | Chromium for every suite. Playwright's Firefox and WebKit for one tour at phone and laptop size (Firefox: a narrow window, not a phone). WebKitGTK for HTML ports and console games. |
| `live`, after every push to `main` | Chromium at desktop size and WebKit with an iPhone profile, on the deployed site |

In the run of 2026-12-29 (commit 7a3db2e) every suite passed, with 26 of 26 checks in the Firefox tour and 26 of 26 in the WebKit tour.

## Limits and honest notes

- **Never tried**: the research chat with a live model, and the providers' own web search (built from their documentation, tested with stand-ins); a real iPhone, iPad or Android phone; a chat or an agent run with a live key of any provider, Claude and OpenAI included; saving to the real GitHub from the share sheet (tested against a stand-in); a real MIDI keyboard or gamepad; sound by ear.
- **Unreal Engine** has had no web export since 4.24, so Unreal games cannot run in a browser. Godot and Unity web builds do.
- **ROMs**: PocketStudio ships no commercial ROMs or BIOS files. The NES and GBA templates are homebrew written for PocketStudio (`homebrew/`). EmulatorJS (GPL-3.0) and ten of its cores are installed from npm at build time and served by your site; they are not in the source tree. Other systems load their core from the EmulatorJS CDN.
- **3DS, GameCube, Wii, PS2**: these systems are recognised, and PocketStudio explains why they can't run. No browser emulator for them is ready to embed: Panda3DS and Dolphin have no usable web builds, and Play! (PS2) has an experimental web version, which PocketStudio links to.
- **Tested emulators**: every PocketCore system runs a real homebrew game in the tests, in Chromium and WebKit. Of EmulatorJS, mGBA, FCEUmm, melonDS and mupen64plus were run with homebrew; the rest come from the same release but were not. No commercial games were tested. PSP, N64, DS and PlayStation are the heaviest; expect them to be slow on older phones.
- **AI agent**: tested with scripted replies, not yet with a live model. Sound was never checked by ear, and no test ran on a real phone or console (iPhone checks use WebKit, Safari's engine, on a computer).
- **Mod limits**: text search finds plain ASCII text. Many commercial games use their own text encodings or compress text and graphics, so their dialogue may not show up in ROM Lab. Use bytes edits from the Hex tab for those. N64 header checksums are repaired when the original ROM's own numbers can be reproduced; the sums were checked on six homebrew ROMs with the common 6102 boot chip, the other chips were not tried. AI-written cheat codes are marked unverified until you test them.
- **npm imports** come from esm.sh, or from jsDelivr while esm.sh does not answer. Packages that depend on Node built-ins (`fs`, `net`…) need the cloud terminal.
- **Server projects** (Next.js, Express, Django…) run in the cloud terminal with "Run dev server", not in the in-browser preview.
- **Live services**: GitHub import, the AI model list, esm.sh packages and offline start are tested on the live site after every push to `main` (`.github/workflows/live.yml`; screenshots land on the `live-check` branch). Chats with a real AI model and the Vercel Sandbox terminal are covered by mocked tests only.

## Third-party software

| Package | License |
|---|---|
| Next.js, React, Monaco Editor, CodeMirror 6, xterm.js, esbuild-wasm, fflate, marked, acorn, js-beautify | MIT |
| brotli-dec-wasm | MIT or Apache-2.0 |
| @vercel/sandbox | Apache-2.0 |
| Pyodide | MPL-2.0 |
| Bricolage Grotesque, JetBrains Mono (via Fontsource) | SIL OFL 1.1 |
| EmulatorJS and its libretro cores (CDN, or copied to `public/vendor` when self-hosted) | GPL-3.0 (cores: GPL-2.0/3.0, see each core's license) |
| PocketCore (`cores/`): mGBA | MPL-2.0 |
| PocketCore: FCEUmm, Stella, Beetle PCE Fast, PCSX ReARMed, ProSystem | GPL-2.0 |
| PocketCore: Handy | zlib |
| PocketCore: **Snes9x, Genesis Plus GX** | free for **non-commercial** use only |
| romdev (example games, support code, hardware notes, WebAssembly builds) | MIT |
| TinyCC (GBA, DS); tcc816 (SNES) | LGPL-2.1, see `toolchain/src/TINYCC-COPYING.LGPL` |
| cc65 | zlib |
| SDCC | GPL-2.0 or later |
| WLA-DX | GPL-2.0 |
| GCC, binutils (Genesis, PlayStation, N64) | GPL-3.0 or later |
| SGDK, PVSnesLib (linked into Genesis and SNES games) | MIT |

`cores/dist/*.license.txt` and `public/vendor/kits/licenses.txt` hold the full texts, and each HTML port contains the licence of its emulator. The compilers' licences do not cover the games you build with them; keep the short notice in `LICENSE-example.txt` with games made from the examples. `cores/cores.json` names the exact source versions, and `scripts/build-cores.mjs` rebuilds PocketCore with plain clang. If you plan to charge for your deployment, remove Snes9x and Genesis Plus GX from `cores/dist` first.

Rebuild the rest with `scripts/build-toolchain.mjs` (TinyCC and the GBA/DS runtime), `scripts/make-kits.mjs` (SDK packs) and `scripts/make-starters.mjs` (example games).
