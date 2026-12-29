// Original chiptune loops (CC0) in a tiny pattern format, and players for the browser, the GBA and the NES.
// One character is one step. Melodies are scale degrees (1-7, then 8 9 a b c d e going up), '-' holds, '.' is silence.
export interface Song {
  name: string; title: string; tags: string[];
  /** Frames (1/60 s) per step. */ speed: number;
  /** Step to jump back to at the end, or -1 to play once. */ loop: number;
  /** One entry per step: 0 silence, 1 hold, otherwise note + 2 where note 0 is C2 (65 Hz). Noise: 2 kick, 3 snare, 4 hat. */
  pulse1: number[]; pulse2: number[]; wave: number[]; noise: number[];
  /** Said after the title in generated source; the built-in songs are CC0. */ credit?: string;
}
const MODES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], harmonic: [0, 2, 3, 5, 7, 8, 11] };
const NOTES = 62;
/** key: semitones above C. chords: one degree a bar. arp: which chord tone (1 3 5 8) on each step. */
function song(name: string, title: string, tags: string, key: number, mode: keyof typeof MODES, speed: number, chords: string, melody: string, arp: string, bass: string, drums: string, loop = 0): Song {
  const scale = MODES[mode], bars = melody.trim().split(/\s+/), hit = (s: string, i: number) => s[i % s.length];
  const deg = (d: number, oct: number) => Math.max(0, Math.min(NOTES - 1, key + scale[((d % 7) + 7) % 7] + 12 * (Math.floor(d / 7) + oct))) + 2;
  const pulse1: number[] = [], pulse2: number[] = [], wave: number[] = [], noise: number[] = [];
  bars.forEach((bar, b) => { const root = Number(chords[b % chords.length]) - 1; [...bar].forEach((c, i) => {
    const at = b * bar.length + i, tone = (ch: string, oct: number) => (ch === '.' ? 0 : ch === '-' ? 1 : deg(root + Number(ch) - 1, oct));
    pulse1.push(c === '.' ? 0 : c === '-' ? 1 : deg(parseInt(c, 16) - 1, 2)); pulse2.push(tone(hit(arp, at), 1)); wave.push(tone(hit(bass, at), 0));
    noise.push({ k: 2, s: 3, h: 4 }[hit(drums, at)] || 0);
  }); });
  return { name, title, tags: tags.split(' '), speed, loop, pulse1, pulse2, wave, noise };
}
export const SONGS: Song[] = [
  song('title', 'Open Sky', 'menu start bright', 0, 'major', 8, '14561451', '5-3-5-8- 6-4-6-9- 7-5-7-9- 8---6-5- 5-6-8-a- 9-8-6-4- 5-7-9-7- 8-----..', '1358', '1--.1-5-', 'k.h.s.h.'),
  song('adventure', 'Long Road East', 'walk overworld explore', 2, 'major', 7, '15641564', '3-5-8--7 5-2-5--4 3-6-8-a- 9-8-6--. b-a-8-5- 7-9-7-5- 6-8-a-c- b-9-8--.', '1535', '1-1-5-1-', 'k.hhs.h.'),
  song('dungeon', 'Under the Stairs', 'cave dark mystery', 9, 'harmonic', 10, '11461175', '1--3--2- 1--..... 4--6--5- 3-2-1--. 8--7--5- 3--..... 7-5-4-2- 5-----..', '1.5.3.5.', '1-----5-', 'k.....h.'),
  song('boss', 'Iron Jaw', 'fight battle danger', 4, 'minor', 5, '11761145', '1.1.4.3. 1.1.5.4. 7.7.9.8. 6.6.8.7. 8.8.b.a. 8.8.c.b. 4-5-6-8- 7-5-7-9-', '1131', '1.1.1.5.', 'k.hks.hh'),
  song('shop', 'Copper and Tin', 'store village cozy', 5, 'major', 9, '14251425', '5.35.6.5 4-6.8-.. 9.87.6.4 5--.7-.. 8.58.a.8 6-9.8-.. 7.67.4.2 5---....', '.3.5.3.5', '1...5...', 'k.h.h.h.'),
  song('puzzle', 'Little Gears', 'think calm logic', 7, 'major', 8, '16251643', '1.3.5.3. 6.8.5.3. 2.4.6.4. 5.7.9.7. 8.5.3.5. 6.3.1.3. 4.6.8.6. 7.5.3.2.', '1385', '1---5---', 'h...h.h.'),
  song('race', 'Redline', 'fast drive speed', 9, 'minor', 4, '11667755', '1-3-5-8- 7-5-3-5- 6-8-a-8- 6-5-3-1- 7-9-b-9- 7-6-4-2- 5-7-9-c- b-9-7-5-', '1585', '1.8.1.8.', 'k.h.s.hh'),
  song('night', 'Lantern Lake', 'sleep quiet soft', 2, 'dorian', 13, '14151471', '5---3--- 4---6--- 8-7-5--- 2---.... 3---5--- 6---8-9- 7-5-4--- 1---....', '1--5--8-', '1-------', '........'),
  song('victory', 'Well Earned', 'win fanfare clear', 0, 'major', 6, '14511451', '3.3.5--- 6.6.8--- 7.8.9.b. a---8--- 5.5.8--- 9.9.b--- c-b-9-7- 8-----..', '1358', '1-5-1-5-', 'k.hsk.ss', 32),
  song('game-over', 'Last Coin', 'lose sad end', 9, 'minor', 12, '1465', '8---7-5- 6---4-2- 3-2-1--- 1-----..', '1-5-3---', '1-------', '........', -1),
  song('space', 'Slow Orbit', 'stars ambient drift', 4, 'dorian', 10, '17417411', '5--8--9- 7-----.. 6--8--b- a-----.. 9--7--5- 4--6--8- 5--3--1- 1-----..', '1583', '1---1---', 'k...h...'),
  song('festival', 'Paper Lights', 'party dance happy', 7, 'major', 6, '11445541', '5-5653-- 5-8-5--. 6-6a86-- 4-6-8--. 9-9b97-- 5-7-9--. 8-6-4-6- 8---8...', '1.351.35', '1.5.1.5.', 'k.hhs.hs')
];
export const findSong = (name: string): Song | undefined => SONGS.find((s) => s.name === name);
export const hz = (v: number) => 440 * 2 ** ((v - 2 + 36 - 69) / 12);
const id = (s: Song) => 'song_' + s.name.replace(/\W+/g, '_');
const by = (s: Song) => s.credit || 'PocketStudio chiptune, CC0';
export const wrap = (a: (number | string)[], n = 24) => { const o: string[] = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n).join(',')); return o; };

/** Mono samples of `loops` passes, -1..1. */
export function toPcm(s: Song, rate = 22050, loops = 1): Float32Array {
  const spf = (rate * s.speed) / 60, n = s.pulse1.length, out = new Float32Array(Math.floor(n * loops * spf));
  const voice = (seq: number[], f: (phase: number, t: number, v: number, k: number) => number) => {
    let v = 0, phase = 0, start = 0, k = 0;
    for (let st = 0; st < n * loops; st++) { const x = seq[st % n], a = Math.floor(st * spf), b = Math.min(out.length, Math.floor((st + 1) * spf)); if (x !== 1) { v = x; start = a; } for (let i = a; i < b; i++) if (v) { phase += hz(v) / rate; out[i] += f(phase % 1, (i - start) / rate, v, k++); } }
  };
  voice(s.pulse1, (p, t) => (p < .5 ? .2 : -.2) * Math.exp(-t * 3)); voice(s.pulse2, (p, t) => (p < .25 ? .12 : -.12) * Math.exp(-t * 5));
  voice(s.wave, (p) => (Math.abs(p * 4 - 2) - 1) * .28);
  let r = 1; voice(s.noise, (_p, t, v) => { r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff; return ((r >> 16) / 16384 - 1) * [.3, .22, .1][v - 2] * Math.exp(-t * [22, 16, 50][v - 2]); });
  return out;
}

/** Self-contained JavaScript: song_title.start() after a tap, song_title.stop(). No files, no network. */
export function toWebAudio(s: Song): string {
  const enc = (a: number[]) => a.map((v) => (v === 0 ? '.' : v === 1 ? '-' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[v - 2])).join('');
  return `// "${s.title}" - ${by(s)}. Call ${id(s)}.start() from a tap or key press.
const ${id(s)}=(()=>{const T=${JSON.stringify([s.pulse1, s.pulse2, s.wave, s.noise].map(enc))},A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',S=${s.speed}/60,L=${s.loop},N=${s.pulse1.length};
let c,g,z,timer,step,next;
const len=(t,i)=>{let n=1;while(i+n<N&&t[i+n]==='-')n++;return n};
function note(ch,v,at,d){const o=c.createOscillator(),e=c.createGain(),q=[.09,.05,.2][ch];o.type=ch===2?'triangle':'square';o.frequency.value=440*2**((v-33)/12);e.gain.setValueAtTime(q,at);e.gain.exponentialRampToValueAtTime(ch===2?q*.6:q*.15,at+d*.95);e.gain.linearRampToValueAtTime(0,at+d);o.connect(e).connect(g);o.start(at);o.stop(at+d)}
function drum(v,at){const b=c.createBufferSource(),f=c.createBiquadFilter(),e=c.createGain(),d=[.12,.14,.04][v];b.buffer=z;f.type=v===0?'lowpass':'highpass';f.frequency.value=[220,1200,6000][v];e.gain.setValueAtTime([.7,.16,.08][v],at);e.gain.exponentialRampToValueAtTime(.001,at+d);b.connect(f).connect(e).connect(g);b.start(at);b.stop(at+d)}
function tick(){while(next<c.currentTime+.2){if(step>=N){if(L<0){stop();return}step=L}T.forEach((t,ch)=>{const v=A.indexOf(t[step]);if(v<0)return;ch===3?drum(v,next):note(ch,v,next,len(t,step)*S)});step++;next+=S}}
function start(volume=.8){stop();c=c||new(window.AudioContext||window.webkitAudioContext)();c.resume();g=c.createGain();g.gain.value=volume;g.connect(c.destination);if(!z){z=c.createBuffer(1,c.sampleRate/4,c.sampleRate);const d=z.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1}step=0;next=c.currentTime+.06;tick();timer=setInterval(tick,60)}
function stop(){clearInterval(timer);timer=0;if(g){const old=g;setTimeout(()=>old.disconnect(),L<0?900:30);g=null}}
return{start,stop,get playing(){return!!timer}}})();
`;
}

/** A C header for the GBA. Call song_start() once, then song_update() once per frame. It drives the four classic channels itself. */
export function toPocketC(s: Song): string {
  const arr = (n: string, a: number[]) => `static const unsigned char song_${n}[${a.length}] = {\n  ${wrap(a).join(',\n  ')} };\n`, sq = [0, 0], wv = [0, 0];
  for (let i = 2; i < NOTES + 2; i++) { sq.push(Math.round(2048 - 131072 / hz(i))); wv.push(Math.round(2048 - 65536 / hz(i))); }
  return `/* "${s.title}" - ${by(s)}. song_start() once, song_update() once per frame, song_stop() to end.
   Uses the GBA sound registers directly, so do not mix it with pk_beep(). */
#define SONG_REG(a) (*(volatile unsigned short *)(0x04000000 + (a)))
${arr('p1', s.pulse1)}${arr('p2', s.pulse2)}${arr('wave', s.wave)}${arr('noise', s.noise)}static const unsigned short song_sq[${sq.length}] = { ${wrap(sq, 16).join(',\n  ')} };
static const unsigned short song_wv[${wv.length}] = { ${wrap(wv, 16).join(',\n  ')} };
static int song_pos, song_wait, song_on;
static void song_stop(void) { song_on = 0; SONG_REG(0x62) = 0; SONG_REG(0x64) = 0x8000; SONG_REG(0x68) = 0; SONG_REG(0x6C) = 0x8000; SONG_REG(0x70) = 0; SONG_REG(0x78) = 0; SONG_REG(0x7C) = 0x8000; }
static void song_start(void) {
  int i;
  SONG_REG(0x84) = 0x80; SONG_REG(0x80) = 0xFF77; SONG_REG(0x82) = 2;   /* sound on, every channel left and right */
  SONG_REG(0x60) = 8; SONG_REG(0x70) = 0x40;                            /* no sweep; write wave bank 0 while bank 1 is chosen */
  for (i = 0; i < 8; i++) { int a = i < 4 ? i * 4 : 31 - i * 4, d = i < 4 ? 1 : -1; SONG_REG(0x90 + i * 2) = (unsigned short)((a << 4) | (a + d) | ((a + 2 * d) << 12) | ((a + 3 * d) << 8)); }
  SONG_REG(0x70) = 0; song_pos = 0; song_wait = 0; song_on = 1;
}
static void song_update(void) {
  int v;
  if (!song_on || song_wait-- > 0) return;
  if (song_pos >= ${s.pulse1.length}) { ${s.loop < 0 ? 'song_stop(); return;' : 'song_pos = ' + s.loop + ';'} }
  song_wait = ${s.speed - 1};
  v = song_p1[song_pos]; if (v == 0) { SONG_REG(0x62) = 0; SONG_REG(0x64) = 0x8000; } else if (v > 1) { SONG_REG(0x62) = 0xC480; SONG_REG(0x64) = 0x8000 | song_sq[v]; }
  v = song_p2[song_pos]; if (v == 0) { SONG_REG(0x68) = 0; SONG_REG(0x6C) = 0x8000; } else if (v > 1) { SONG_REG(0x68) = 0x8340; SONG_REG(0x6C) = 0x8000 | song_sq[v]; }
  v = song_wave[song_pos]; if (v == 0) SONG_REG(0x70) = 0; else if (v > 1) { SONG_REG(0x70) = 0x80; SONG_REG(0x72) = 0x2000; SONG_REG(0x74) = 0x8000 | song_wv[v]; }
  v = song_noise[song_pos]; if (v > 1) { SONG_REG(0x78) = v == 2 ? 0xA100 : v == 3 ? 0x8100 : 0x4100; SONG_REG(0x7C) = v == 2 ? 0x8065 : v == 3 ? 0x8033 : 0x8001; }
  song_pos++;
}
`;
}

/** 6502 source for our assembler: jsr song_init once after the screen is on, jsr song_update in the NMI (save A, X and Y there). */
export function toNesAsm(s: Song): string {
  const lo: string[] = [], hi: string[] = [], x2 = (n: number) => '$' + (n & 255).toString(16).toUpperCase().padStart(2, '0'), arr = (n: string, a: number[]) => `song_${n}:\n${wrap(a).map((l) => '  .byte ' + l).join('\n')}\n`;
  const tl: string[] = [], th: string[] = [];
  for (let i = 2; i < NOTES + 2; i++) { const p = Math.round(1789773 / (16 * hz(i)) - 1), t = Math.round(1789773 / (32 * hz(i)) - 1); lo.push(x2(p)); hi.push(x2((p >> 8) | 8)); tl.push(x2(t)); th.push(x2((t >> 8) | 8)); }
  const pulse = (n: string, reg: number, env: string) => `  lda song_${n},x
  cmp #1
  beq .${n}_done          ; hold
  tay
  bne .${n}_on
  lda #$30
  sta $${reg.toString(16)}
  bne .${n}_done
.${n}_on:
  lda #${env}
  sta $${reg.toString(16)}
  lda song_lo-2,y
  sta $${(reg + 2).toString(16)}
  lda song_hi-2,y
  sta $${(reg + 3).toString(16)}
.${n}_done:
`;
  return `; "${s.title}" - ${by(s)}. Uses zero page $F0 and $F1.
song_pos = $F0
song_wait = $F1
song_init:
  lda #$0F
  sta $4015
  lda #$08
  sta $4001
  sta $4005
  lda #0
  sta song_pos
  lda #1
  sta song_wait
  rts
song_stop:
  lda #0
  sta song_wait
  sta $4015
  rts
song_update:
  lda song_wait
  beq .idle               ; stopped
  dec song_wait
  beq .step
.idle:
  rts
.step:
  lda #${s.speed}
  sta song_wait
  ldx song_pos
${pulse('p1', 0x4000, '$86')}${pulse('p2', 0x4004, '$44')}  lda song_wave,x
  cmp #1
  beq .wave_done
  tay
  bne .wave_on
  lda #$80
  sta $4008
  sta $400B
  bne .wave_done
.wave_on:
  lda #$FF
  sta $4008
  lda song_tlo-2,y
  sta $400A
  lda song_thi-2,y
  sta $400B
.wave_done:
  ldy song_noise,x
  beq .noise_done
  lda song_nenv-2,y
  sta $400C
  lda song_nper-2,y
  sta $400E
  lda #$08
  sta $400F
.noise_done:
  inx
  cpx #${s.pulse1.length & 255}
  bne .keep
${s.loop < 0 ? '  jmp song_stop' : '  ldx #' + s.loop}
.keep:
  stx song_pos
  rts
song_lo:
${wrap(lo, 16).map((l) => '  .byte ' + l).join('\n')}
song_hi:
${wrap(hi, 16).map((l) => '  .byte ' + l).join('\n')}
song_tlo:
${wrap(tl, 16).map((l) => '  .byte ' + l).join('\n')}
song_thi:
${wrap(th, 16).map((l) => '  .byte ' + l).join('\n')}
song_nenv:
  .byte $02,$01,$00
song_nper:
  .byte $0D,$07,$02
${arr('p1', s.pulse1)}${arr('p2', s.pulse2)}${arr('wave', s.wave)}${arr('noise', s.noise)}`;
}
