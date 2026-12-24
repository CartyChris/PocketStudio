// Shared shapes and number formatting for the disassemblers.
export type DisCpu = '6502' | '65816' | 'huc6280' | 'sm83' | 'z80' | '68000' | 'arm' | 'thumb' | 'mips';
export interface Insn {
  address: number;
  bytes: Uint8Array;
  text: string;
  /** Where a branch, jump or call goes, or the address an absolute load/store touches. */
  target?: number;
  /** 'jump' never falls through, 'branch' may, 'call' comes back, 'ret' ends a routine, 'data' reads or writes memory. */
  flow?: 'jump' | 'branch' | 'call' | 'ret' | 'data';
  /** False when the bytes are not an official instruction (probably data). */
  valid?: boolean;
}
export interface DisOptions {
  /** 65816: 8-bit accumulator / index registers at the start. Both default to true (the state after reset). */
  m8?: boolean; x8?: boolean;
  /** Names for addresses, shown in place of numbers. */
  labels?: Map<number, string> | Record<number, string>;
  /** Stop after the first instruction that ends a routine. */
  stopAtReturn?: boolean;
}
export const h2 = (v: number) => '$' + (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
export const h4 = (v: number) => '$' + (v & 0xffff).toString(16).toUpperCase().padStart(4, '0');
export const h6 = (v: number) => '$' + (v & 0xffffff).toString(16).toUpperCase().padStart(6, '0');
export const h8 = (v: number) => '$' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0');
export const s8 = (v: number) => (v << 24) >> 24;
export const s16 = (v: number) => (v << 16) >> 16;
/** One decoded instruction before its bytes are cut out. */
export interface Raw { len: number; text: string; target?: number; flow?: Insn['flow']; valid?: boolean }
