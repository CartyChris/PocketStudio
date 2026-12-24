// The contract every tool for the in-app AI follows. Tools are plain functions over a ToolContext, so the same ones run
// in the studio, in the `pocket` command line (Node) and in tests.
import type { Machine } from '../pocketcore/runtime';
import type { CoreSystem } from '../pocketcore/systems';

/** One argument: "string", "number", "boolean" or "json", then " — " and what it means. A trailing ? marks it optional. */
export type ArgSpec = Record<string, string>;
export interface ToolResult {
  /** What the model reads. Keep it short, factual and in plain lines; say what to do next when something failed. */
  text: string;
  /** PNG data URLs the model should look at. */
  images?: string[];
  /** Project files this call created or changed. */
  changed?: string[];
  ok?: boolean;
}
export interface ToolContext {
  /** Paths of every project file. */
  list(): string[];
  readText(path: string): string | null;
  readBytes(path: string): Promise<Uint8Array | null>;
  write(path: string, data: string | Uint8Array): Promise<void>;
  remove(path: string): Promise<void>;
  /** A fresh emulator for a game file or built ROM. Throws a readable error when the system has no PocketCore. */
  machine(rom: Uint8Array, fileName: string): Promise<{ machine: Machine; system: CoreSystem }>;
  /** Turns RGBA pixels into a PNG data URL. */
  png(pixels: Uint8ClampedArray | Uint8Array, w: number, h: number, scale?: number): Promise<string>;
  signal?: AbortSignal;
}
export interface Tool {
  /** group.verb, lowercase, e.g. "rom.find_text". */
  name: string;
  /** One line: what it does and when to use it. */
  summary: string;
  args: ArgSpec;
  /** True when it can change project files (the studio keeps a checkpoint first). */
  writes?: boolean;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}
