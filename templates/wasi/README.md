# WebAssembly (WASI) program

`hello.wasm` is a real WASI program (hand-assembled, 224 bytes). Press **Run** in Preview: it prints a line and exits.

**Use your own:** upload a `.wasm` built for WASI and delete `hello.wasm`. PocketStudio runs a project that has a `.wasm` and no HTML page.

| Language | Build |
| --- | --- |
| Rust | `rustup target add wasm32-wasip1 && cargo build --release --target wasm32-wasip1` |
| C / C++ | `clang --target=wasm32-wasi --sysroot=$WASI_SDK/share/wasi-sysroot -O2 main.c -o app.wasm` |
| Zig | `zig build-exe main.zig -target wasm32-wasi -O ReleaseSmall` |
| Go | `GOOS=wasip1 GOARCH=wasm go build -o app.wasm` |
| Swift | SwiftWasm: `swift build --swift-sdk wasm32-unknown-wasi` |

**What works:** arguments, stdin (the box above Run), stdout and stderr, clock, random numbers, `proc_exit`. Modules without `_start` list their exported functions so you can call them.

**What does not:** files and directories (WASI file calls answer "not supported"), sockets, threads. SwiftUI, UIKit and JavaScriptKit apps need Apple frameworks or a JS bridge that this runner does not provide; only plain Swift command-line code runs.

For a graphics game, build it as a web app instead (wasm-bindgen, Emscripten, Macroquad) and upload the whole output folder with its `index.html`.
