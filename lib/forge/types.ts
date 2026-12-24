/* Shared types for building ROMs from project files. */
export interface BuildIssue { file: string; line: number; message: string; severity: 'error' | 'warning' }
export interface BuiltRom { rom: Uint8Array; name: string; system: string; log: string[]; issues: BuildIssue[] }
/** Loads a toolchain file (compiler, start-up objects): fetched in the browser, read from disk in tests. */
export type AssetLoader = (name: string) => Promise<Uint8Array>;

export class BuildError extends Error {
  constructor(public issues: BuildIssue[]) { super(issues.map((i) => (i.file ? i.file + (i.line ? ':' + i.line : '') + ': ' : '') + i.message).join('\n')); this.name = 'BuildError'; }
}
export const fail = (message: string, file = '', line = 0): never => { throw new BuildError([{ file, line, message, severity: 'error' }]); };
