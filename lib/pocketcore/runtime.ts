// PocketCore runtime: drives one emulator core (cores/dist/*.wasm) frame by frame. No DOM, no timers, no network, so the
// same class runs in the page, in a worker, inside an exported HTML file and in Node (tests, the `pocket` command line).
// Deterministic by default: time only advances with emulated frames and "random" is seeded.

/** RetroPad bits, in libretro order. */
export const PAD = { b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, x: 9, l: 10, r: 11, l2: 12, r2: 13, l3: 14, r3: 15 } as const;
export type Button = keyof typeof PAD;
export const maskOf = (buttons: Iterable<string>): number => { let m = 0; for (const b of buttons) { const i = PAD[b as Button]; if (i !== undefined) m |= 1 << i; } return m; };

export interface Picture { w: number; h: number; data: Uint8ClampedArray }
/** A piece of the console's address space, as the game's own code sees it. */
export interface Region { name: string; start: number; size: number; ptr: number; writable: boolean }
export interface MachineOptions {
  /** Core options, e.g. {"mgba_skip_bios": "ON"}. */
  options?: Record<string, string>;
  onLog?: (line: string) => void;
  /** Wall-clock time for games with a real-time clock. Off by default, so runs repeat exactly. */
  realtime?: boolean;
  /** Where system RAM sits when the core does not describe its memory (see SYSTEM_RAM_BASE). */
  ramBase?: number;
  /** Extra files a core may open, by absolute path (a BIOS in /system/, for example). */
  files?: Record<string, Uint8Array>;
}

type Fn = (...a: number[]) => number;
const dec = new TextDecoder(), enc = new TextEncoder();

export class Machine {
  private ex!: Record<string, Fn> & { memory: WebAssembly.Memory };
  private files = new Map<string, Uint8Array>();
  private open = new Map<number, { data: Uint8Array; at: number }>();
  private clock = 0;
  private line = '';
  private stateSize = 0;
  private stateBuf = 0;
  loaded = false;
  fps = 60; rate = 44100; aspect = 0;

  private constructor(private opts: MachineOptions) {}

  static async create(wasm: BufferSource | WebAssembly.Module, opts: MachineOptions = {}): Promise<Machine> {
    const m = new Machine(opts);
    for (const [k, v] of Object.entries(opts.files || {})) m.files.set(k, v);
    const module = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm);
    const instance = await WebAssembly.instantiate(module, m.imports(module));
    m.ex = instance.exports as never;
    (m.ex as unknown as { _initialize?: () => void })._initialize?.();
    for (const [k, v] of Object.entries(opts.options || {})) m.ex.pc_option(m.str(k), m.str(v));
    m.ex.pc_init();
    return m;
  }

  /** The few system calls a core may make: log output, a virtual clock, seeded randomness, and reading the files given to it. */
  private imports(module: WebAssembly.Module): WebAssembly.Imports {
    let seed = 0x2545f491;
    const view = () => new DataView(this.ex.memory.buffer);
    const stat = (p: number, size: number) => { new Uint8Array(this.ex.memory.buffer, p, 64).fill(0); view().setUint8(p + 16, 4); view().setBigUint64(p + 24, 1n, true); view().setBigUint64(p + 32, BigInt(size), true); return 0; };
    const known: Record<string, Fn> = {
      fd_write: (_fd, iovs, n, out) => {
        const v = view(); let total = 0, s = '';
        for (let i = 0; i < n; i++) { const p = v.getUint32(iovs + i * 8, true), len = v.getUint32(iovs + i * 8 + 4, true); s += dec.decode(new Uint8Array(this.ex.memory.buffer, p, len).slice()); total += len; }
        v.setUint32(out, total, true);
        this.line += s; let nl;
        while ((nl = this.line.indexOf('\n')) >= 0) { this.opts.onLog?.(this.line.slice(0, nl)); this.line = this.line.slice(nl + 1); }
        return 0;
      },
      clock_time_get: ((_id: number, _precision: bigint, out: number) => {
        const ms = this.opts.realtime ? Date.now() : 1767268800000 + this.clock * 1000 / (this.fps || 60);
        view().setBigUint64(out, BigInt(Math.floor(ms * 1000)) * 1000n, true); return 0;
      }) as unknown as Fn,
      random_get: (p, n) => { const b = new Uint8Array(this.ex.memory.buffer, p, n); for (let i = 0; i < n; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; b[i] = seed; } return 0; },
      environ_sizes_get: (a, b) => { view().setUint32(a, 0, true); view().setUint32(b, 0, true); return 0; },
      environ_get: () => 0, args_get: () => 0,
      args_sizes_get: (a, b) => { view().setUint32(a, 0, true); view().setUint32(b, 0, true); return 0; },
      sched_yield: () => 0,
      fd_fdstat_get: (fd, p) => { if (fd > 3 && !this.open.has(fd)) return 8; const b = new Uint8Array(this.ex.memory.buffer, p, 24); b.fill(0); b[0] = fd < 3 ? 2 : fd === 3 ? 3 : 4; b.fill(0xff, 8, 24); return 0; },
      // One read-only folder tree, "/", as the only preopened directory.
      fd_prestat_get: (fd, p) => { if (fd !== 3) return 8; view().setUint32(p, 0, true); view().setUint32(p + 4, 1, true); return 0; },
      fd_prestat_dir_name: (fd, p) => { if (fd !== 3) return 8; new Uint8Array(this.ex.memory.buffer, p, 1)[0] = 47; return 0; },
      path_open: ((_dir: number, _look: number, p: number, n: number, oflags: number, _rights: bigint, _inherit: bigint, _flags: number, out: number) => {
        const f = this.files.get('/' + dec.decode(new Uint8Array(this.ex.memory.buffer, p, n).slice()).replace(/^\/+/, '')); if (!f || oflags & 2) return 44;
        let fd = 4; while (this.open.has(fd)) fd++; this.open.set(fd, { data: f, at: 0 }); view().setUint32(out, fd, true); return 0;
      }) as unknown as Fn,
      path_filestat_get: (_dir, _look, p, n, out) => { const f = this.files.get('/' + dec.decode(new Uint8Array(this.ex.memory.buffer, p, n).slice()).replace(/^\/+/, '')); return f ? stat(out, f.length) : 44; },
      fd_filestat_get: (fd, out) => { const f = this.open.get(fd); return f ? stat(out, f.data.length) : 8; },
      fd_read: (fd, iovs, n, out) => {
        const f = this.open.get(fd); if (!f) return 8; const v = view(); let total = 0;
        for (let i = 0; i < n; i++) { const p = v.getUint32(iovs + i * 8, true), want = v.getUint32(iovs + i * 8 + 4, true), len = Math.min(want, f.data.length - f.at); if (!want) continue; if (len <= 0) break; new Uint8Array(this.ex.memory.buffer, p, len).set(f.data.subarray(f.at, f.at + len)); f.at += len; total += len; }
        v.setUint32(out, total, true); return 0;
      },
      fd_seek: ((fd: number, off: bigint, whence: number, out: number) => { const f = this.open.get(fd); if (!f) return 8; const at = Number(off) + (whence === 1 ? f.at : whence === 2 ? f.data.length : 0); if (at < 0) return 28; f.at = at; view().setBigUint64(out, BigInt(at), true); return 0; }) as unknown as Fn,
      fd_tell: (fd, out) => { const f = this.open.get(fd); if (!f) return 8; view().setBigUint64(out, BigInt(f.at), true); return 0; },
      fd_close: (fd) => { this.open.delete(fd); return 0; },
      proc_exit: (code) => { throw new Error('the emulator stopped (exit ' + code + ')'); }
    };
    const out: Record<string, Record<string, Fn>> = {};
    for (const i of WebAssembly.Module.imports(module)) if (i.kind === 'function') (out[i.module] ||= {})[i.name] = known[i.name] || (() => (i.name.startsWith('path_') ? 44 : 8));
    return out;
  }

  private str(s: string): number { const b = enc.encode(s + '\0'), p = this.ex.pc_alloc(b.length); this.bytes(p, b.length).set(b); return p; }
  private bytes(ptr: number, len: number): Uint8Array { return new Uint8Array(this.ex.memory.buffer, ptr, len); }

  load(rom: Uint8Array, name: string): void {
    rom = prepareRom(rom, (name.split('.').pop() || '').toLowerCase());
    const p = this.ex.pc_alloc(rom.length + 16);
    if (!p) throw new Error('Not enough memory for this game.');
    this.bytes(p, rom.length + 16).fill(0); this.bytes(p, rom.length).set(rom);
    const path = '/game/' + name.replace(/^.*\//, '').replace(/\.(psexe|psx)$/i, '.exe'); this.files.set(path, rom);
    if (!this.ex.pc_load(p, rom.length, this.str(path))) throw new Error('The emulator refused this file. It may be damaged or for another system.');
    this.loaded = true; this.fps = this.ex.pc_fps() || 60; this.rate = this.ex.pc_rate() || 44100; this.aspect = this.ex.pc_aspect() || 0;
  }

  get frames(): number { return this.ex.pc_frames(); }
  /** Runs n frames. With draw, only the last is drawn; sound keeps the audio of all of them (see audio()). */
  run(n = 1, draw = true, sound = false): void { this.ex.pc_run(n, draw ? 1 : 0, sound ? 1 : 0); this.clock += n; }
  pad(mask: number, port = 0): void { this.ex.pc_pad(port, mask); }
  analog(x: number, y: number, stick = 0, port = 0): void { this.ex.pc_analog(port, stick, x, y); }
  /** Touch screen, -32767…32767 across the whole picture. */
  touch(x: number, y: number, down: boolean): void { this.ex.pc_pointer(x, y, down ? 1 : 0); }
  reset(): void { this.ex.pc_reset(); }

  /** The last drawn picture. A view into the core's memory: copy it to keep it. */
  picture(): Picture { const w = this.ex.pc_w(), h = this.ex.pc_h(); return { w, h, data: new Uint8ClampedArray(this.ex.memory.buffer, this.ex.pc_fb(), w * h * 4) }; }
  /** Stereo samples of the last run(), interleaved. A view: copy it to keep it. */
  audio(): Int16Array { return new Int16Array(this.ex.memory.buffer, this.ex.pc_audio(), this.ex.pc_audio_len() * 2); }

  saveState(): Uint8Array {
    const n = this.ex.pc_state_size();
    if (!n) throw new Error('This emulator cannot save its state.');
    if (n > this.stateSize) { if (this.stateBuf) this.ex.pc_free(this.stateBuf); this.stateBuf = this.ex.pc_alloc(n); this.stateSize = n; }
    if (!this.ex.pc_state_save(this.stateBuf, n)) throw new Error('The state could not be saved.');
    return this.bytes(this.stateBuf, n).slice();
  }
  loadState(s: Uint8Array): boolean {
    const p = this.ex.pc_alloc(s.length), v = new DataView(s.buffer, s.byteOffset, s.length); this.bytes(p, s.length).set(s);
    let ok = this.ex.pc_state_load(p, s.length) !== 0;
    // mGBA refuses its own GBA states when they were saved while a long copy was catching up (a negative cycle count at 0x68). Zero is right.
    if (!ok && s.length > 0x70 && v.getUint32(0, true) >>> 16 === 0x0100 && v.getInt32(0x68, true) < 0) { this.bytes(p + 0x68, 4).fill(0); ok = this.ex.pc_state_load(p, s.length) !== 0; }
    this.ex.pc_free(p); return ok;
  }

  /** The battery-backed save, if the game has one. */
  save(): Uint8Array | null { const n = this.ex.pc_mem_size(0), p = n ? this.ex.pc_mem(0) : 0; return p ? this.bytes(p, n).slice() : null; }
  loadSave(d: Uint8Array): boolean { const n = this.ex.pc_mem_size(0), p = n ? this.ex.pc_mem(0) : 0; if (!p) return false; this.bytes(p, Math.min(n, d.length)).set(d.subarray(0, n)); return true; }

  cheat(index: number, code: string, on = true): void { this.ex.pc_cheat(index, on ? 1 : 0, this.str(code)); }
  clearCheats(): void { this.ex.pc_cheat_clear(); }

  /** RAM the game can see. Uses the core's own memory map when it has one, else plain system RAM. */
  regions(): Region[] {
    const out: Region[] = [], n = this.ex.pc_region_count(), p = this.ex.pc_regions(), v = new DataView(this.ex.memory.buffer);
    for (let i = 0; i < n; i++) {
      const start = v.getUint32(p + i * 16, true), size = v.getUint32(p + i * 16 + 4, true), ptr = v.getUint32(p + i * 16 + 8, true), flags = v.getUint32(p + i * 16 + 12, true);
      if (size && ptr) out.push({ name: '', start, size, ptr, writable: !(flags & 1) });
    }
    const size = this.ex.pc_mem_size(2), ptr = size ? this.ex.pc_mem(2) : 0;
    if (ptr && !out.some((r) => r.ptr === ptr)) out.push({ name: 'RAM', start: this.opts.ramBase || 0, size, ptr, writable: true });
    return out;
  }
  read(address: number, len: number): Uint8Array | null {
    const r = this.regions().find((x) => address >= x.start && address + len <= x.start + x.size);
    return r ? this.bytes(r.ptr + address - r.start, len).slice() : null;
  }
  write(address: number, data: Uint8Array): boolean {
    const r = this.regions().find((x) => x.writable && address >= x.start && address + data.length <= x.start + x.size);
    if (r) this.bytes(r.ptr + address - r.start, data.length).set(data);
    return !!r;
  }
  /** Raw access by region, for fast searches. */
  view(r: Region): Uint8Array { return this.bytes(r.ptr, r.size); }
}

/** Small in-memory fixes that emulators need but the file itself should not carry. The ROM you download is never touched. */
export function prepareRom(rom: Uint8Array, ext: string): Uint8Array {
  // GBA homebrew without the fixed header byte: the console would refuse it, players expect it to start.
  if (/^(gba|agb)$/.test(ext)) { if (rom.length < 0xc0 || rom[3] !== 0xea || rom[0xb2] === 0x96) return rom; const r = rom.slice(); r[0xb2] = 0x96; return r; }
  if (!/^(gb|gbc|sgb|cgb|dmg)$/.test(ext) || rom.length < 0x108) return rom;
  // Homebrew and unlicensed Game Boy files leave the boot-logo area empty or put something else there. Emulators use its
  // first bytes to recognise a cartridge, so those are filled in. A real cartridge is also never smaller than 32 KB.
  const logo = rom[0x104] === 0xce && rom[0x105] === 0xed && rom[0x106] === 0x66 && rom[0x107] === 0x66;
  if (logo && rom.length >= 0x8000) return rom;
  const r = new Uint8Array(Math.max(0x8000, rom.length)); r.fill(0xff); r.set(rom); r.set([0xce, 0xed, 0x66, 0x66], 0x104); return r;
}

/** A tiny, stable fingerprint of a picture (FNV-1a), for "did anything change?" checks. */
export function hashPicture(p: Picture): number {
  let h = 0x811c9dc5; const d = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h);
  for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
