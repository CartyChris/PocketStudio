/* fflate behind the two functions lib/share/link.ts asks for. */
import { Inflate as Stream, deflateSync } from 'fflate';
import { capped, type Deflate } from './link';

export const deflate: Deflate = (raw) => deflateSync(raw, { level: 9, mem: 9 });
export const inflate = capped(Stream);
