// Recording a clip: which file type this browser can write, and how the clock reads. mp4 first, because phones and chat apps play it.
export const CLIP_LIMIT = 60000;
const TYPES = ['video/mp4;codecs=avc1.640032,mp4a.40.2', 'video/mp4;codecs=avc1.42E032,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
export const clipType = (can: (type: string) => boolean): string | null => TYPES.find((t) => { try { return can(t); } catch { return false; } }) || null;
export const clipExt = (type: string): string => (/mp4/.test(type) ? '.mp4' : '.webm');
export const clock = (ms: number): string => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
