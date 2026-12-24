# Run game builds and ROMs

PocketStudio runs these straight from your project files. Upload them (Code → ⋯ → Upload files, or import a ZIP), then press **Run**.

## Godot 4 (web export)
1. In Godot: *Project → Export → Web*. Turn **Thread Support off** (Godot 4.3+) for the most compatible build.
2. Export, then upload the whole folder: `index.html`, `index.js`, `index.wasm`, `index.pck` (and `index.audio.worklet.js` if present).
3. Run. Threaded exports need cross-origin isolation, which PocketStudio turns on by default.

## Unity (WebGL)
1. *File → Build Settings → WebGL*. Compression can be **Brotli**, **Gzip** or **Disabled**: PocketStudio decompresses `.br` and `.gz` itself.
2. Upload `index.html` plus the `Build/` and `TemplateData/` folders.

## Unreal Engine
Unreal 4.24+ and 5.x have **no web export**, so there is nothing a browser can run. Use Pixel Streaming instead, or rebuild the game in Godot.

## Handheld and console ROMs
Upload a ROM you own or made (`.gba`, `.gb`, `.gbc`, `.nds`, `.nes`, `.sfc`, `.n64`, `.md`, …) and press Run. The emulator (EmulatorJS, GPL-3.0) loads at run time; no ROMs ship with PocketStudio.

**Mods / patches:** put an `.ips`, `.ups` or `.bps` patch next to the ROM and pick it in Preview → ⋯ → ROM patch. Patching runs in the Rust/WebAssembly core. You can also create a patch from an original and a modified ROM in Code → ⋯ → Make patch.

Try the **GBA homebrew** template for a ROM that was written for PocketStudio.
