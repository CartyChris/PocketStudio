# PocketForge Cloud (v3) — work log

## Decisions from the user (2026-10-27)
- Costs: users bring their own OpenRouter (OAuth PKCE or pasted key, stored in their browser). Terminals (Vercel Sandbox, billed to the deployer) unlock only with an ACCESS_CODE env.
- Emulators: EmulatorJS (GPL-3.0) loaded at runtime from its CDN; no ROMs shipped. Test with self-made homebrew.
- Rust: crate tested natively here, compiled to WASM during the Vercel build; tested TypeScript fallback.
- Editor: Monaco on desktop, CodeMirror 6 on touch devices, switch in Settings.
- Later: create a reusable "portable terminal" skill (propose_skills) after the terminal works.

## Facts established (sources read)
- Vercel Sandbox GA (Jan 2026): @vercel/sandbox, AL2023, node24/node22/python3.13, sudo, dnf, ports up to 4 via sandbox.domain(port), timeout 5 min default / 45 min Hobby / 5 h Pro. Functions cannot hold WebSockets, so the terminal connects browser -> sandbox public port directly.
- OpenRouter: /api/v1/chat/completions, SSE with ': ' comment lines, data: [DONE], mid-stream errors as data events; OAuth PKCE at https://openrouter.ai/auth -> POST /api/v1/auth/keys -> { key }.
- UE5 has no web export (removed in 4.24). Monaco has touch/selection problems on iOS.
- Shell here cannot reach openrouter.ai, api.github.com, cdn.emulatorjs.org, static.rust-lang.org. npm + crates.io reachable. clang/wasm-ld present. No wasm32 Rust std.

## Stage map
S1 Scaffold Next.js app, deps installed, `next build` passes.
S2 Port core (paths, validation, IndexedDB store, preview assembler + bridge) to TypeScript; unit tests pass.
S3 React UI shell (Projects, Editor, Preview, AI, Terminal, Templates, Settings), phone + desktop; Monaco/CodeMirror switch.
S4 Preview runtime v3: large binaries via transferred blob URLs; TS/TSX/JSX via esbuild-wasm; npm imports via esm.sh; Python via Pyodide; Markdown; Godot/Unity/web-build detection; EmulatorJS ROMs; IPS/UPS/BPS patching.
S5 Rust crate (patches, CRC32) natively tested; deploy-time WASM build script; TS fallback with identical test vectors.
S6 AI tab: connect OpenRouter, model picker, streaming chat, file-change protocol, review/apply, snapshots, auto-run, "fix errors" loop, new-app mode.
S7 GitHub import (one or many repos) via server route + fflate; project type detection; build-in-sandbox.
S8 Terminal: stdlib-Python PTY<->WebSocket bridge + xterm.js + /api/sandbox routes + access code + project sync + CLI presets (Claude Code, Kimi, Codex, Gemini, OpenCode, Aider).
S9 Templates (existing 4 + React/TS, Python, game-build guide, homebrew GBA demo).
S10 E2E + unit tests against `next start`; screenshots reviewed.
S11 Zip (source, README, .env.example, licenses); portable-terminal skill proposal.
S12 Skeptical review; deliver.

## Done criteria
- `next build` succeeds from a clean install of the zip contents.
- Automated suites pass with zero failures; every untestable live integration (OpenRouter, GitHub, Vercel Sandbox, EmulatorJS CDN) is covered by a mock test and listed as not live-tested.

## Progress
- S1 done: Next 16.4.3 / React 19.3.1 / TS 5.9.3. Vendor build (scripts/build-assets.mjs): Monaco ESM self-hosted (AMD deprecated in 0.5x), esbuild.wasm, Pyodide (Python 3.14), brotli-dec-wasm.
- Preview engine v3 (lib/preview/*): loader frame + transferred Blobs -> blob: URLs + document.write. Verified 32/32 in tests/browser/preview.test.mjs.
  Findings: (1) inline scripts inside document.write()n pages report non page-relative lines -> every inline script now gets its own sourceURL + recorded offset (fixed, verified index.html:12).
  (2) Chromium has no DecompressionStream('brotli') -> brotli via Rust-built wasm (brotli-dec-wasm) now; own Rust core on deploy.
  (3) allow-forms added + bridge submit guard (AI-written apps rely on onsubmit handlers).
  (4) React test mock must share one React instance (mirrors esm.sh ?deps pinning); import map pins deps with ?deps=.
- Themes: 15 (lib/core/themes.ts). Default AI model alias ~anthropic/claude-sonnet-latest (verified on openrouter.ai).

## Continuation 2026-10-28 (after context compaction)
Re-read log. Remaining: S6, S7, S8 routes, S3 UI, S9-S12. New asks: 1-2+ OSS-inspired features, UI/UX polish, cooler icon, more Rust WASM.
Feature choices (OSS precedent):
- Element picker -> "edit this with AI" (bolt.diy / Onlook / v0 design mode).
- SEARCH/REPLACE edit blocks for large files (Aider, Cline, Codex) + AGENTS.md project instructions (agents.md convention).
- Checkpoint timeline with diffs (Cline checkpoints).
Rust expansion: Myers line diff + fuzzy SEARCH/REPLACE apply in pf-core (wasm), TS fallback cross-checked on fixtures.
- S8 server done: next.config (COOP same-origin + COEP credentialless, PF_ISOLATION=0 off; /vendor CORS), routes access/sandbox/ai chat/models/github. tests/unit/routes.test.mjs 8/8 (mocks for SDK, OpenRouter, GitHub).
  Facts: Vercel streamed responses are exempt from the 4.5 MB body limit (KB "how to bypass..."); codeload has no CORS (GitHub discussion 45446) -> proxy route. @vercel/sandbox 3.9: openInteractive is public (no __interactive flag), `runtime` deprecated -> default image universal; python3 checked/installed via dnf.
  Found: GITHUB_TOKEN env in this container leaked into a test -> test now deletes it; token path tested separately.
- Rust expansion done: pf-core text.rs (Myers diff w/ window-only trace, MAX_D 1500 fallback; SEARCH block finder exact->loose). 13/13 Rust tests incl. LCS minimality check; clippy 0. TS twin lib/wasm/text.ts identical on 80 fixture cases; applyEdit re-indent; diffRows. ABI stub extended. tests/prepare.mjs regenerates fixtures + stub.
  Unverified: real wasm32 build of the new exports (no wasm32 std here); deploy self-test checks them and falls back if wrong.
- UI built (components/*), icon redesigned (cube + code chevrons + spark + orbit ring), fonts self-hosted (fontsource).
- E2E (tests/e2e/app.test.mjs) 10/10 against next start: boot/headers/COI, template+edit+persist, error->line, AI full loop (mock SSE) incl. SEARCH/REPLACE + history restore, element picker, GitHub 2-repo import, GBA template + IPS via patch core, Pyodide, terminal via real pfterm (access code real), Monaco desktop + theme.
  Test bugs fixed along the way (hidden pill on phone, auto-opened diff toggled closed, preview hidden when clicking). App bug fixed: file tree put subfolders before a folder's own files.
- Real emulator check: tests/e2e/emulator.test.mjs boots the homebrew ROM in EmulatorJS 4.2.3 + mGBA (npm packages routed in place of the CDN): draws, D-pad moves player, IPS mod recolours. PASS.
- Clean-copy check: tar of sources (1.6 MB, 137 files) -> npm ci -> npm run build (Rust step fails offline here, falls back cleanly) -> E2E 10/10, unit 26/26 (fixture tests skip without cargo outputs).
- Review fixes: no-op/failed-only edits not offered as changes; binary delete still a change; AI pane left of preview on desktop; toasts at top on phones.
- Delivered /mnt/user-data/outputs/pocketforge-cloud.zip (source only, 625 KB). Proposed skill "portable-terminal" (pfterm.py verbatim + route + client + checks).
- Not live-verified (no network here): OpenRouter, GitHub API/codeload, real Vercel Sandbox + OIDC, esm.sh (React/three templates), EmulatorJS CDN "stable" (tested same-version npm copy), Rust wasm32 build on Vercel (self-test guards it), iOS Safari.

## Continuation 2026-10-30: emulators + AI ROM modding
Research (sources read):
- EmulatorJS 4.2.3 getCores(): atari5200, vb, nds(melonds/desmume), arcade(fbneo..), nes, gb, coleco, segaMS/MD/GG/CD/32X, lynx, mame, ngp, pce, pcfx, psx(pcsx_rearmed/mednafen_psx_hw), ws, gba, n64(mupen64plus_next/parallel_n64), 3do, psp(ppsspp: needs threads + WebGL2), atari7800, snes, atari2600, jaguar, segaSaturn(yabause), amiga, c64/c128/pet/plus4/vic20, dos(dosbox_pure: threads). Hooks: EJS_onSaveState/onSaveSave/onLoadState, EJS_loadStateURL, EJS_cheats [[desc,code]], EJS_biosUrl, EJS_threads, EJS_paths (filename->url). gameManager.writeFile/loadSaveFiles/getSaveFilePath/simulateInput. All cores on npm @emulatorjs/core-* 4.2.3.
- Preview frame (sandboxed srcdoc) is crossOriginIsolated with SAB + WebGL2 (checked in Chromium) -> PSP/DOS threads feasible.
- 3DS: no browser emulator (Panda3DS desktop/Android only, GPL-3). GameCube/Wii: DolphinWeb fork is early (software renderer, no audio, COEP require-corp, build from source, no hosted package). PS2: Play!.js hosted web port, experimental, poor framerates, no embed API.
Decision: integrate all EmulatorJS systems (self-host optional); 3DS/GC/Wii/PS2 = detected + honest message (PS2 link-out to Play!.js).
AI modding design: mods/<rom>.mod.json (text, so normal AI edit pipeline works) with ops that carry `from` (expected original) so hallucinated offsets are rejected; compiled at run time by the Rust core (apply + checksum fix) -> patched ROM to emulator, exportable BPS.
Stage map:
 S2 Rust romlab.rs (identify, header, checksum fix gba/gb/snes/md/nds, strings, palettes, n64 byte order) + TS twin + fixtures + FFI/selftest
 S3 emulator registry + identify + assembler (multi-file zip, BIOS, threads, cheats, saves, self-host/CDN paths)
 S4 mod engine (mod.json apply/verify) + tests
 S5 NES homebrew (micro 6502 assembler) + template; GBA template mod.json
 S6 UI: ROM Lab sheet, emulator subbar, save states, AI ROM context + chips
 S7 tests: unit, E2E, real emulator GBA+NES; screenshots
 S8 package/deliver/review
Unverified by choice: N64 CRC fixing not implemented (no reference ROM to verify against).
- S2 done: romlab.rs (18 Rust tests total, clippy 0), TS twin identical on 18 sample-system fixtures; FFI pf_rom_*; deploy self-test checks GBA identify+fix.
- S3/S4 done: lib/emu/{systems,prepare,page,mods,analyze}.ts; unit tests 5/5. Self-hosting: build-assets copies chosen cores (PF_EMU_CORES or core-* deps) + builds emulator.min.js/css with esbuild (npm pkg ships sources only).
  Found: @emulatorjs/emulatorjs depends on @emulatorjs/cores which pulls ALL cores (~330 MB) -> copy only chosen cores.
- S5 done: NES "Color Lab" via own 6502 assembler (homebrew/nes), ASCII font tiles => text visible to scanners/AI. Booted first try in FCEUmm.
- S6 done: ROM Lab sheet (overview/text/colours/tiles/hex/cheats, BPS/IPS export, n64 z64 copy), EmuBar (system/core/patch/mod/resume), saves via emu-save bridge, AI ROM facts + mod rules + dry run in review.
- Real-emulator E2E 5/5 (self-hosted mgba+fceumm): NES input, GBA mod toggle, AI mod w/ dry-run refusal, ROM Lab edit + save state stored & actually restored (pixel check), 3DS explained.
  App bugs found by tests: (1) upload of a single file did nothing (input value cleared before reading live FileList); (2) ROM Lab edits into a disabled mod file did nothing -> adding an edit turns the mod on; (3) EmulatorJS wake-lock rejected by frame permissions -> screen-wake-lock allowed.
- S7: outdated tests updated (detectTarget now returns core + system; app E2E ROM test now forces CDN mode via an empty manifest, so the CDN path is covered too). All suites green: unit 35, preview 32, terminal 21 (one timing flake on first run, passed on rerun; unrelated), app E2E 10, emulator E2E 5, cargo 18.
- Screenshot review found 3 more bugs, fixed + re-verified: (4) theme-swatch CSS `.accent` (36px circle) clashed with `.btn.accent`, squashing "ROM Lab"/"Mod with AI" to slivers; scoped to `.accent:not(.btn)`. (5) wake-lock rejection still unhandled in headless/background -> emulator page wraps navigator.wakeLock.request to swallow refusals (status no longer "Running with errors"). (6) ~20 EmulatorJS "Translation not found" lines flooded the studio console -> filtered in the emulator page.
- README: games section (35 systems, discs, BIOS, saves, threads), ROM Lab, mod.json format, AI mod + dry run, self-hosting cores, honest limits (3DS/GC/Wii/PS2, only mgba+fceumm game-tested, ASCII-only text scan, N64 CRC, unverified AI cheats).
- Clean-copy check: tar (215 files, 1.4 MB) -> npm ci -> build (Rust offline -> TS fallback) -> app E2E 10/10, unit 35 (3 fixture skips). Then the documented self-host flow `npm run test:emulator` from scratch: installs cores, self-hosts 11 MB, real emulator E2E 5/5. Fix: emu-install now pins exact versions (npm wrote ^4.2.3; loader/cores must match).

## Continuation 2026-10-30 (2): free AI providers, uncensored models, Vercel readiness
Research (read): OpenRouter free-LLM comparison (updated 2026-09-24); klymentiev free LLM list (verified 2026-09-25); Groq CORS article (2026-08-02, third party: no ACAO); Gemini OpenAI-compat docs (base .../v1beta/openai, /models exists); HF Inference Providers docs (router.huggingface.co/v1); NVIDIA build guide (integrate.api.nvidia.com/v1, nvapi-); OVHcloud capabilities doc (anonymous 2 RPM per IP per model); OpenRouter Venice Uncensored page (dolphin-mistral-24b-venice-edition:free); GitHub Models docs: RETIRED 2026-07-30 -> excluded. Pollinations now needs keys (pk_/sk_).
Vercel: user's team has 12 projects, none PocketForge. Live deploy not possible from here: MCP create_deployment needs every file inline (1.4 MB), GH_TOKEN invalid so no repo can be created, api.vercel.com unreachable from the container.
Design: lib/ai/providers.ts registry (fixed bases, relay allowlist, per-provider context caps, tags free/uncensored/code/vision), lib/ai/keys.ts, lib/ai/client.ts (direct -> relay fallback, remembered per session), server/ai.ts + /api/ai/chat (provider header, never a URL), /api/ai/models POST, /api/ai/house (built-in AI via PF_FREE_AI_* with model allowlist, OpenRouter :free-only default, per-IP hourly limit, optional access code).
Checks: unit 41 (6 new: relay refuses custom/local/URLs, key never echoed, house paid-model refusal + 429 + access code); E2E providers 4/4; app E2E 10/10 (connect test updated for the provider list); emulator 5/5; preview 32; terminal 21.
Bugs found by screenshots/tests: (7) my .prow class collided with project rows -> renamed .aprow; (8) pre-existing: mobile grid had no column width, a long project name widened the whole page to 428px -> grid-template-columns minmax(0,1fr); (9) live model lists showed raw ids instead of friendly names; (10) racy terminal test (python echo order) fixed, waits 6s -> 12s.
Context budget floor lowered 24k -> 6k chars and ROM facts scaled to the budget so Groq's ~8k TPM free tier is not exceeded.

## Continuation 2026-11-01: Claude artifact build
Artifact rules (from the Artifact tool contract): CSP script hosts allowlist, fetch only to own files, no eval assumed, no archives served (.zip refused at publish), no server, no SW, downloads via capability, AI via `sample` capability.
Built scripts/build-artifact.mjs (esbuild bundle of the same studio, relative asset base via lib/core/env.ts ARTIFACT flag) + tests/artifact/serve.mjs stand-in host (strict CSP, NO ACAO, skeleton wrap) + tests/artifact/artifact.test.mjs (5/5).
Found under the stand-in: (a) preview frame (opaque origin) can't read vendor files without CORS -> studio fetches emulator/Pyodide files and hands them over as blobs (EJS_paths; Pyodide createPyodideModule + fetch redirect). Proposed allow-same-origin on the frame was refused by the safety classifier (would let project code reach app storage) -> dropped. (b) EmulatorJS's extract7z/extractzip use eval -> cores unpacked at build, packed client-side as stored zips, read by an eval-free reader patched onto EJS_COMPRESSION. (c) Publish refused .zip -> cores as js/wasm/json/txt parts, Python stdlib as JSON of sources.
Published https://claude.ai/artifact/47CWgL6dNHxp1FH711yDp9 (2 publishes, 135 files, ~103 MB). Deployed-site regression: unit 41, app 10, emulator 5, providers 4.
Unverified: the real artifact host's CSP (blob: scripts in the preview frame, wasm-unsafe-eval). Settings → This copy shows WASM/workers/files/Claude/downloads live.

## Continuation 2026-11-04: UI/UX + backend upgrade (fable-mode)
Plan: S1 baseline audit (both builds) -> S2 Zig core -> S3 accessibility/contrast fixes -> S4 command palette -> S5 backend hardening -> S6 regression, republish, deliver.
S1 baseline (new tests/audit/audit.mjs: 11 templates, axe-core on 8 views x 390/1280 px, load time, JS bytes): template errors only from unreachable CDNs, but per-view axe violations: line-number contrast 3.04:1, `.tpl` role=listitem outside a list, no h1, artifact <html> without lang, `.ptabs` tablist holding a non-tab button, CodeMirror scroller not focusable, muted text on selected rows, theme previews below 4.5:1. Artifact only: project CSS loaded as blob: stylesheets was blocked by the host CSP; pf-core.wasm 404 (Rust can't target wasm32 here).
S2 Zig: zig/pf-core.zig ports the whole Rust core with the same pf_* ABI (IPS/UPS/BPS apply+create, CRC32, Myers diff, SEARCH finder, ROM lab). 25.7 KB. tests/unit/zig.test.mjs: byte-identical to every Rust fixture, same error strings, deploy self-test, edge cases vs the TS twin. Mutation check: 5/5 mutants killed (first version killed 3; added the BPS-run/palette edge test). build-wasm.mjs falls back to the self-tested Zig core when Rust is skipped/missing/fails.
S3 a11y: themes pass through accessible() (blend toward white/black until >=4.5:1 for text/muted/faint/syntax vs every panel); inkFor() picks accent button text; semantic fixes above; artifact inlines project CSS as <style>. tests/unit/ui.test.mjs checks every theme.
S4 palette: lib/core/fuzzy.ts + components/Palette.tsx (Ctrl/Cmd+K, phone search button; actions, views, files, projects, templates, themes, recents; free text -> AI). Ctrl/Cmd+I -> AI composer. Bugs found by its E2E: "Ask the AI" outranked real matches (now always last); Escape raced autoFocus; focus returned to the palette input instead of the editor (opener recorded at open). tests/e2e/palette.test.mjs 3/3 incl. axe on phone.
S5 backend: streamed body caps (readText/readJson -> 413) on access, sandbox, ai/chat (4 MB); /api/health (no secrets); X-Frame-Options SAMEORIGIN. No page CSP on purpose: the srcdoc preview would inherit it. tests/unit/backend.test.mjs 4/4.
S6 regression: unit 54/54, cargo 18/18, tsc clean, app E2E 10/10, providers 4/4, palette 3/3, emulator 5/5, preview 1/1 + terminal 1/1 (browser harness suites), artifact 5/5. Re-audit deployed build: 0 axe violations on every view at both widths; template errors only React/three.js (esm.sh/CDN unreachable from this machine). Headers verified with curl (nosniff, X-Frame-Options, COOP/COEP).

## Continuation 2026-12-19: unreadable text on light themes, game engines, WebAssembly, React Native
Root cause of the faint labels: the artifact boot style hard-coded `#pf-root{color:#e7eaf3}` and everything without its own colour (headings, labels, buttons, template names) inherited near-white text, which was 1.1 to 1.2:1 on light themes. Fixed with var(--text)/var(--bg) fallbacks; accent/status text colours (`--accent-text`, `--ok`, `--warn`, `--danger`) are now derived per theme to 4.5:1 on every surface and on their own tints; placeholders and disabled controls use colour, not opacity. New tests: tests/unit/contrast.test.mjs (5), tests/audit/contrast*.mjs (walks every visible text node in 15 themes, 0 low), tests/artifact/contrast.test.mjs (17, with a negative control that reproduces the old bug). Before the fix the artifact flagged 211 items on GitHub Light.
Engines: lib/engines/{detect,packs,wasi,samples,io}.ts, components/EngineLab.tsx. Packs: Unity UnityWebData1.0 and Godot .pck v0 to v3 read and written by hand, MD5 verified, rebuilt output re-parsed. Runtime kind 'wasm' (WASI preview1 shim). Templates: Tiny Platformer, WebAssembly (WASI), React Native (web). Next bumped to 16.4.6.
Found by tests: react-native-web 0.21 ignores accessibilityState (template uses aria-checked); the app e2e hard-coded 11 templates; a sandboxed iframe rejects focus() without user activation.
Not verified: real Unity and Godot exports were not available, real iPhone, the live artifact host's CSP.

## 2026-12-22 ROM Forge, safety check, AI test
- lib/forge (TinyCC wasm + own linker and 6502/Z80/SM83 assemblers, golden-tested against ca65, z80asm, RGBDS), six starter templates booted in real cores.
- lib/preview/probe.ts (screenshot + input), lib/playtest/agent.ts, lib/emu/safety.ts.
- Claude `sample` now sends images (declare {sample:{images:true}}).
- Not verified with a live vision model or on real console hardware.

## 2026-12-22 (evening) Console games in C, HTML ports, the agent, terminal tools
- PocketCore (cores/, lib/pocketcore): nine libretro cores built with plain clang for wasm32-wasi behind one flat C API; deterministic; runs in pages, workers and Node. Default for cartridge games, the AI's test bench and single-file HTML ports (lib/porter). GPGX patched: tile cache after loading a state.
- Kits (lib/forge/kits.ts + tool-runner, vendor/kits): cc65, SDCC, tcc816/WLA-DX/PVSnesLib, GCC+SGDK, GCC MIPS as WebAssembly, from romdev's npm packages. Compile in a worker (released after 3 quiet minutes), main thread as fallback. SDCC shipped 17.7 MB of debug data: stripped, download 5.5 MB -> 0.6 MB.
- 60 example games (toolchain/starters), all compile; 55 boot, draw and react in PocketCore; the five N64 games were played in EmulatorJS.
- GBA runtime rewrite: wait states, fast code in IWRAM with veneers, taps never lost: 11.9 -> 59.7 fps for the starter.
- Agent (lib/agent): text-protocol loop with a "done" gate; tools for projects, ROMs, assets, guides, examples, live preview, ports. DS and N64 are looked at in the live preview.
- cli/pocket.ts -> vendor/pocket/pocket.mjs: the same tools for terminal agents, plus an MCP server and `init` (AGENTS.md, .mcp.json, .gemini, .codex).
- Found by using the tools as an agent would: every kb.read failed (argument marked optional on its name); SNES builds claimed to be unplayable; a title screen that waits was called frozen; a screenshot between two scenes was called blank; early button presses looked dead; exports counted as unbuilt changes; a second edit of the same bytes was refused later (ROM Lab had this too); header text ranked above screen text.
- WebKit (Safari's engine, webkit2gtk-driver): 11 HTML ports and the studio run at full speed. It refused Blobs in IndexedDB in private sessions, which broke every binary file there: now stored as buffers.
- Not verified: a live model driving the agent, real phones, real consoles, sound by ear, Firefox.
- The example-game sheet showed guessed download sizes; now measured per console (site: about 1 MB, Genesis 8, N64 and PlayStation 9) and checked by tests/rom/kits.test.mjs.
- Checked the artifact in the real viewer (artifact-emulator) for the first time. Its headers are stricter than the stand-in host had assumed, so features that passed here were broken there: Cross-Origin-Resource-Policy same-origin stopped every script the preview frame loaded from the page (Python, and every EmulatorJS system: DS, N64, discs), style sheets from blob: addresses, fetch of data: addresses, <base>, dialogs and downloads are refused. tests/artifact/serve.mjs now sends the viewer's exact headers; pyodide.js and the EmulatorJS player are handed over as files; the preview bridge has stand-ins (cfg.hosted).
- Emulators time themselves by the sound clock, which stands still until the first tap in the frame: DS games froze at frame 5 (iPhones would do this on the site too). While sound is off the clock now runs on by itself (lib/emu/page.ts); the first tap turns sound on.
- "Running with errors" on wide windows was the browser's ResizeObserver notice from the PocketCore player: fixed in the player, and the bridge ignores that notice for every app.
- Opening another project left the old game on screen until the new build finished, and started each project up to three times. Now it stops at once, the wait is explained (first build: compiler size), and equal runs are skipped.
- Phones: the preview bar was 417 to 502 px wide, which cut off its menu and the Close button of sheets; touch buttons overlapped in small frames; a phone held sideways left the game 73 px. All measured now by tests/artifact/phone.test.mjs.
- "Done and checked" is only said when something was changed and really checked.
- Safari's engine again (WebKit): every EmulatorJS system (DS, N64, discs) failed to start in the preview, because WebKit throws on navigator.getGamepads() in a frame without permission. Fixed with allow="gamepad *" and a safe answer for pages that poll controllers; DS and N64 are now in tests/webkit/studio.test.mjs. All 21 templates were opened in WebKit: only the three that need packages from the web fail here, because this machine cannot reach the CDNs.
- A package that cannot be downloaded is now named in the error (it used to say "Could not load <script> @m/...").
- In the artifact, licence texts open inside Settings (the viewer does not open an artifact's own files in a tab) and the microphone button is hidden (never allowed there).
- Final run on the shipped build: unit 161, E2E 33, emulator 8, kits 13, ROM boot 6, preview 40, terminal 21, React Native 10, HTML port 2, artifact 36, WebKit 17; all pass.
- Still not verified: a live model driving the agent, a real iPhone or Android phone, real consoles, sound by ear, Firefox, a real Vercel deployment.

## 2026-12-24 GitHub and Vercel
- Repo CartyChris/PocketStudio, Vercel project pocket-studio, live at https://pocket-studio-one.vercel.app. Every push to main deploys and is tested twice: `check` (build, types, unit tests) and `live` (the deployed site in desktop Chrome and an iPhone profile in WebKit).
- The live test found what mocks could not: every EmulatorJS game stopped in browsers without MediaRecorder; its touch buttons stay hidden when maxTouchPoints is 0; the offline cache missed whatever loaded before the service worker took over, and could pair a new deployment with old vendor files (now one cache per deployment). Also: a zero-core bug in scripts/build-assets.mjs, and a closing emulator's error landing in the next game's log.
- From here the Vercel connection cannot see the project, so environment variables (PF_ACCESS_CODE, PF_FREE_AI_KEY) are set by hand in Vercel.
- Still not verified: a live model driving the agent, a real iPhone, the cloud terminal on Vercel (needs PF_ACCESS_CODE), sound by ear, Firefox.

## 2026-12-29 overnight upgrade
Branch upgrade/overnight-dec29, built in parts by several workers and merged. Nothing was installed on the build machine: unit tests ran on plain Node there, everything else on GitHub.

Built:
- Safekeeping: Recently deleted (30 days), a revision check in the same IndexedDB transaction as each save, tabs that tell each other, destructive steps that stop when their checkpoint cannot be saved, one-file backup and restore.
- AI: Claude (native Messages API) and OpenAI with the visitor's own key; cut-off replies continued in up to four parts; one retry policy with countdowns and stall limits (75 s for the first token, 45 s between); going on with another provider; token counts; agent runs that survive a closed page; messages to the agent while it works.
- Preview: stand-ins for sessionStorage, cookies, history and IndexedDB; endless-loop guard; structured console, network list, live CSS, performance strip, pictures, clips, screen sizes.
- Player: remapping, turbo, two players, touch layout, six slots, typed cheats, picture shapes, eight palettes, clips, a menu for keyboard and screen reader.
- New tools: Level Studio (with the template Level pack platformer) and Tune Lab. Six more templates: Deep Below, Night Circuit, Hold the Hill, Pocket Synth, Where It Goes, Slides from text. React without the internet.
- Sharing: link, own QR encoder, files, save to GitHub.
- First screen and workspace: projects first with pictures, grouped templates, a welcome; dividers, three columns, search in all files, tabs, shortcuts.
- Faster start: the labs, sheets, AI, Terminal and Settings, the templates' files, the page builder with its parser, and the ZIP and Markdown libraries are fetched when first needed, and one by one in quiet moments after the start. By a count of the imports the first screen's own source went from about 1.6 MB plus 480 KB of template files to about 540 KB (source text with styles, before minifying). The real download, measured on GitHub at commit 7a3db2e: 252.9 kB of JavaScript, gzipped, in 13 files (the whole studio: 1,365 kB). The version before was not measured.

Decisions:
- The preview sandbox stays closed. Missing browser features get stand-ins, never allow-same-origin.
- A shared link asks first and never runs by itself, also with run on edit on. The GitHub token stays in the browser and goes to api.github.com only; branches are never forced.
- A backup names every field it writes, so keys cannot come along. A restore never replaces a project.
- When a provider runs out, changing by itself is off by default and never picks a paid provider.
- Later parts do not use React.lazy: it keeps a failed download for good and shows its placeholder for a moment even when the part is already there. components/later.tsx does the same job with "Try again"; after a second failure it offers to reload, because some browsers remember a failed file.
- No fetching ahead with data saving on or on a slow connection. Only Chromium tells, so Safari and Firefox always fetch ahead.
- The size check fails above 273 kB: the first measured size plus 8%. The repository variable PF_FIRST_KB replaces that.

Faults found by tests:
- The first message to the AI in a new project stayed out of the chat. Reloading while the AI worked was recorded as a problem. Closing the page within a moment of a step lost the run.
- Deleting the open project and opening another left the code view blank until a reload.
- A shell's exit code was sometimes reported as 0. Errors of the loop guard and logged errors showed no file of the person's own.
- Player: Shift+Tab got stuck in the menu, and without a graphics chip the game crawled. Level Studio, Sound Lab, Pixel Studio and the bars ran off the side at some widths.
- IndexedDB connections that Safari drops were not opened again.
- Going to another view while a template was on its way was undone when the project opened (since the faster start). tests/artifact failed on it in one of two runs.
- A reload within seconds of the last edits could still lose them all: the browser can call off a closing page's writes to IndexedDB. The unsaved version now also goes to localStorage, which takes it in at once (up to 2 MB of text).
- Two runs close together could leave the first page in the preview and say after 8 seconds that the frame did not start: a page being written ends the loading of the next one. Loads are numbered now, and one that was ended is done again. The AI test said "Found problems" and "No problems seen" at once when there were only console errors; it lists them now.

State of the tests on GitHub at commit 7a3db2e: every job passes. Unit 472, and three more since (9 skipped in `check` for want of the Rust fixtures, none in `preview`), Firefox 26 of 26, WebKit 26 of 26, and the faster start's two browser tests. The React Native web test skips itself there, because react-native-web is not installed.

Not verified:
- The faster start in Firefox and Safari with a failed download or without a connection: tests/e2e/faststart.test.mjs runs in Chromium only.
- A live key of any provider, saving to the real GitHub from the share sheet, a real phone, a real MIDI keyboard or gamepad, real consoles, sound by ear.

## 2026-12-30 Discover and engine reliability (branch upgrade/discover-dec30)
- Measured first: 1,970 real homebrew ROMs through PocketCore (scripts/sweep.mjs). 91.1% -> 97.6%, no file that worked before stopped working. Causes and fixes in lib/emu/container.ts, lib/pocketcore/runtime.ts (headers), cores/cores.json (genesis: 224-line Master System picture was cut off).
- Library = metadata only, at pinned commits; ROMs fetched from raw.githubusercontent.com (CORS *), relay /api/web?do=file as second way. Bundled games: permissive licence AND licence text found in the game's own repository.
- Search sources were probed from GitHub Actions (links.yml PROBE). DuckDuckGo, Mojeek, Reddit, ModDB, Romhack Plaza refuse servers; Bing's RSS terms forbid this use. So no general web search without a key: free sources by topic, or the provider's own search.
- A regular expression in the first page reader hung on a page made for it (unit test with 300,000 "<"). Replaced by a one-pass scanner.
- Caches no longer remember failures (lib/core/sturdy.ts): one dropped connection used to leave an emulator core missing until a reload.
- N64 checksums (lib/wasm/n64sum.ts): equal to the header of six public ROMs with the 6102 chip; repaired only when the original's own numbers can be reproduced.

