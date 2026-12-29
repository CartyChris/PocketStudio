/* Tunes out of (and into) other forms: the console song format, the source for the open project's console, a small
   JavaScript player, WAV. */
import { SONGS, toNesAsm, toPocketC, type Song } from '../assets/music';
import { toConsoleC, toGbAsm, toSmsAsm } from '../assets/music-8bit';
import { safeName } from '../audio/sfx';
import { DRUM_CH, newTune, prune, tidy, type Note, type Pattern, type Tracks, type Tune } from './model';
import { DRUM, LEVEL, RELEASE } from './voice';

/** Song values: 0 silence, 1 hold, otherwise a note; note 2 is C2 (MIDI 36). */
const VALUE = 34;
const plain = (s: string) => s.replace(/[^\w .,'!?&()-]+/g, ' ').trim() || 'Tune';

export interface Flat { song: Song; /** What the consoles cannot do, in plain words. */ lost: string[] }
/** The whole arrangement as one console song: one value a step. `max`: the most steps the player can hold. */
export function toSong(t: Tune, max = Infinity): Flat {
  const rows: number[][] = [[], [], [], []], lost: string[] = [], starts: number[] = [];
  for (const o of t.order) {
    const p = t.patterns[o]; starts.push(rows[0].length);
    p.tracks.forEach((notes, ch) => {
      const line = new Array<number>(p.len).fill(0);
      for (const x of notes) if (ch === DRUM_CH) line[x.s] = Math.min(x.n, 2) + 2; else for (let i = 0; i < x.l; i++) line[x.s + i] = i ? 1 : x.n - VALUE;
      rows[ch].push(...line);
    });
  }
  let loop = t.loop < 0 ? -1 : starts[t.loop], speed = Math.max(1, Math.round(900 / t.bpm));
  // When nothing starts or ends on an odd step, two steps fit in one and nothing is lost.
  const halves = () => rows.every((r, ch) => r.every((v, i) => i % 2 === 0 || (ch === DRUM_CH ? v === 0 : v === (r[i - 1] ? 1 : 0)))) && loop % 2 <= 0;
  while (rows[0].length > max && halves() && speed * 2 < 256) { rows.forEach((r, ch) => { rows[ch] = r.filter((_, i) => i % 2 === 0); }); speed *= 2; if (loop > 0) loop /= 2; }
  if (rows[0].length > max) {
    const all = rows[0].length, unit = all / starts.reduce((n, _s, i) => n + t.patterns[t.order[i]].len, 0);
    const cut = Math.max(16, ...starts.map((s, i) => (s + t.patterns[t.order[i]].len) * unit).filter((e) => e <= max));
    rows.forEach((r, ch) => { rows[ch] = r.slice(0, cut); });
    if (loop >= cut) loop = 0;
    lost.push('Only the first ' + Math.round((100 * cut) / all) + '% fits: this player holds ' + max + ' steps.');
  }
  const real = 900 / Math.max(1, Math.round(900 / t.bpm));
  if (Math.abs(real - t.bpm) > 1) lost.push('The tempo becomes ' + Math.round(real) + ', the nearest one that is a whole number of screen frames a step.');
  if (t.swing > 0.01) lost.push('Swing is played straight.');
  if (t.inst.some((i) => i.echo > 0.01 || i.arp.some((a) => a) || i.vib > 0.01 || i.slide)) lost.push('Echo, vibrato, slides and fast arpeggios are left out.');
  lost.push('Every note has the same loudness, and the console uses its own instruments.');
  if (t.patterns.some((p) => p.tracks[DRUM_CH].some((x) => x.n === 3))) lost.push('Open hats become short hats.');
  const name = safeName(t.title, 'tune');
  return { song: { name, title: plain(t.title), tags: [], speed: Math.min(255, speed), loop, pulse1: rows[0], pulse2: rows[1], wave: rows[2], noise: rows[3], credit: 'made in PocketStudio Tune Lab' }, lost };
}

/** One of the built-in songs as a tune to change. */
export function fromSong(s: Song): Tune {
  const n = s.pulse1.length, size = n % 64 === 0 && (s.loop <= 0 || s.loop % 64 === 0) ? 64 : 32, t = newTune(), patterns: Pattern[] = [], order: number[] = [], seen = new Map<string, number>();
  for (let a = 0; a < n; a += size) {
    const len = Math.min(size, n - a), tracks = [s.pulse1, s.pulse2, s.wave, s.noise].map((row, ch) => {
      const out: Note[] = []; let open: Note | null = null;
      for (let i = 0; i < len; i++) { const v = row[a + i]; if (v > 1) out.push(open = { s: i, n: ch === DRUM_CH ? v - 2 : v + VALUE, l: 1, v: ch === DRUM_CH && v === 4 ? 9 : 12 }); else if (v === 1 && open) open.l++; else if (v === 0) open = null; }
      return tidy(out, Math.max(16, len), ch);
    }) as Tracks, p: Pattern = { len: Math.max(16, len), tracks }, id = JSON.stringify(p);
    if (!seen.has(id)) { seen.set(id, patterns.length); patterns.push(p); }
    order.push(seen.get(id)!);
  }
  return prune({ ...t, title: s.title, bpm: 900 / s.speed, scale: 'chromatic', loop: s.loop < 0 ? -1 : Math.floor(s.loop / size), order, patterns });
}
export const BUILT_IN = SONGS;

/* ----- consoles ----- */
export interface ConsoleOut { path: string; text: string; /** Two lines on how to call it. */ how: string[]; lost: string[] }
export const CONSOLE_NAME: Record<string, string> = { gba: 'Game Boy Advance', nes: 'NES', gb: 'Game Boy', gbc: 'Game Boy Color', sms: 'Master System', gg: 'Game Gear', nds: 'Nintendo DS', snes: 'Super Nintendo', genesis: 'Genesis', n64: 'Nintendo 64', ps1: 'PlayStation', pce: 'PC Engine', lynx: 'Atari Lynx', a7800: 'Atari 7800', a26: 'Atari 2600' };
/** Source that plays the tune on a console. Throws, in plain words, when there is no player for it. `c`: the project is written in C. */
export function consoleSource(t: Tune, system: string, c: boolean): ConsoleOut {
  const label = CONSOLE_NAME[system] || system, name = safeName(t.title, 'tune');
  if (system === 'gba') {
    const { song, lost } = toSong(t);
    return { path: 'music/' + name + '.h', text: toPocketC(song), how: ['Add #include "music/' + name + '.h" to main.c and call song_start() once after pk_init().', 'Call song_update() once per frame. Do not use pk_beep() while it plays: both use the same sound channels.'], lost };
  }
  if (!['nes', 'gb', 'gbc', 'sms', 'gg'].includes(system)) throw new Error('There is no music player for ' + label + ' yet. Save a WAV instead, or use the tune in a web, NES, Game Boy, Game Boy Advance, Master System or Game Gear game.');
  const { song, lost } = toSong(t, 256), inc = '.include "music/' + name + '.asm"', path = 'music/' + name + '.asm', chip = system === 'nes' ? 'nes' : system === 'sms' || system === 'gg' ? 'sms' : 'gb';
  if (chip === 'sms') lost.push('This console has no triangle channel, so the bass is a square wave, and notes below A2 play an octave higher.');
  if (c) return { path: 'music/' + name + '.h', text: toConsoleC(song, chip), how: ['Add #include "music/' + name + '.h" to main.c and call song_start() once, after the screen is set up.', 'Call song_update() once per frame. If the game already plays music, take its music calls out first: both use the same sound channels.'], lost };
  if (system === 'nes') return { path, text: toNesAsm(song), how: ['Add ' + inc + ' after your code (before the vectors) and jsr song_init once the screen is on.', 'In the NMI, save A, X and Y, then jsr song_update. It uses zero page $F0 and $F1.'], lost };
  if (system === 'gb' || system === 'gbc') return { path, text: toGbAsm(song), how: ['Add ' + inc + ' after your code and call song_init once.', 'Call song_update once per frame, after vblank. It changes every register and uses $CFF0 and $CFF1.'], lost };
  return { path, text: toSmsAsm(song), how: ['Add ' + inc + ' after your code and call song_init once.', 'Call song_update once per frame, after vblank. It changes AF, BC, DE and HL and uses $CFF0 to $CFF5.'], lost };
}

/* ----- JavaScript ----- */
/** Every value of the tune the player needs, small. */
function pack(t: Tune) {
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return { b: t.bpm, w: r(t.swing), l: t.loop, o: t.order, v: t.vol.map((v, i) => r(v * LEVEL[i])), i: t.inst.map((i) => [i.duty, i.attack, i.decay, i.sustain, i.vib, i.vibHz, i.slide, i.echo].map(r).concat(i.arp)), p: t.patterns.map((p) => [p.len, ...p.tracks.map((n) => n.flatMap((x) => [x.s, x.n, x.l, x.v]))]) };
}
export const jsName = (t: Tune): string => 'tune_' + (safeName(t.title, 'tune').replace(/\W+/g, '_') || 'tune');
/** One JavaScript file with the tune and its player. The note drawing is voice.ts in short form; a test compares the two. */
export function toPlayerJs(t0: Tune): string {
  const t = prune(t0), id = jsName(t);
  return `// "${plain(t.title)}" - made in PocketStudio Tune Lab. No other files needed.
// ${id}.start() from a tap or key press; start({volume:.5,loop:false}) to change that.
// ${id}.stop(), .volume(0 to 1), .fade(seconds), .playing
const ${id}=(()=>{
const T=${JSON.stringify(pack(t))},D=${JSON.stringify(DRUM)},R=${RELEASE},S=15/T.b,E=Math.exp,A=Math.abs,PI2=2*Math.PI;
const late=s=>s%2?T.w*S*.66:0,corner=(p,d)=>p<d?(p/=d,p+p-p*p-1):p>1-d?(p=(p-1)/d,p*p+p+p+1):0;
function draw(o,at,I,ch,n,d,g,rate){const[duty,atk,dec,sus,vib,vhz,sl]=I,arp=I.slice(8),len=Math.min(o.length-at,Math.ceil((ch>2?6*Math.max(D[n][3],D[n][5])*dec/.3:d+R)*rate));let p=ch===2?.25:0;
if(ch>2){const[f0,f1,ta,tt,na,nt,ck,thin]=D[n],k=dec/.3;let c=0,r=1,last=0;for(let i=0;i<len;i++){const t=i/rate,e=Math.min(1,i/(.001*rate),(len-i)/(.005*rate));p+=(f1+(f0-f1)*E(-t/.03))/rate;c+=ck/rate;while(c>=1){c--;r=(r>>1)|(((r^(r>>1))&1)<<14)}const x=r&1?1:-1,z=thin?(x-last)/2:x;last=x;o[at+i]+=(Math.sin(PI2*p)*ta*E(-t/(tt*k))+z*na*E(-t/(nt*k)))*g*e}return}
const dc=2*duty-1,amp=g/(1+A(dc)/2),base=440*2**((n-69)/12);let dt=0;
for(let i=0;i<len;i++){const t=i/rate;if(i%32===0){const m=(t<.07?sl*(1-t/.07):0)+(t>.15?vib*Math.sin(PI2*vhz*(t-.15)):0)+(arp.length?arp[Math.floor(t*30)%arp.length]:0);dt=Math.min(.45,base*2**(m/12)/rate)}
const e=(t<atk?t/atk:sus+(1-sus)*E(-3*(t-atk)/dec))*(t>d?Math.max(0,1-(t-d)/R):1);let x;if(ch===2)x=1-4*A(p-.5);else{const q=p-duty;x=(p<duty?1:-1)-dc+corner(p,dt)-corner(q<0?q+1:q,dt)}o[at+i]+=x*e*(ch===2?g:amp);p+=dt;if(p>=1)p-=1}}
/* Samples of the parts in \`order\`, one after the other, with \`tail\` seconds to ring out. */
function render(rate,order=T.o,tail=2){const n=order.reduce((a,o)=>a+T.p[o][0],0),out=new Float32Array(Math.round((n*S+tail)*rate));
for(let ch=0;ch<4;ch++){const c=new Float32Array(out.length),I=T.i[ch],echo=I[7];let base=0;for(const o of order){const P=T.p[o],N=P[ch+1];for(let i=0;i<N.length;i+=4){const s=N[i],l=N[i+2],t=(base+s)*S+late(s),d=(l*S+late(s+l)-late(s))*.96,g=N[i+3]/15;for(const[a,b]of echo>.01?[[0,1],[3,echo],[6,echo*echo]]:[[0,1]])draw(c,Math.round((t+a*S)*rate),I,ch,N[i+1],d,g*b,rate)}base+=P[0]}for(let i=0;i<c.length;i++)out[i]+=c[i]*T.v[ch]}
for(let i=0;i<out.length;i++)out[i]=Math.max(-1,Math.min(1,out[i]));return out}
let c,buf,src,gain,looped,from,to;
function stop(){if(!src)return;const s=src,g=gain,t=c.currentTime;src=null;g.gain.cancelScheduledValues(t);g.gain.setTargetAtTime(0,t,.01);s.stop(t+.08);s.onended=()=>g.disconnect()}
function start({volume=.8,loop=T.l>=0}={}){stop();c=c||new(window.AudioContext||window.webkitAudioContext)();c.resume();
if(!buf||looped!==loop){const rate=32000,back=T.o.slice(Math.max(0,T.l)),steps=a=>a.reduce((n,o)=>n+T.p[o][0],0)*S,data=render(rate,loop?T.o.concat(back):T.o,loop?.1:2);buf=c.createBuffer(1,data.length,rate);buf.getChannelData(0).set(data);looped=loop;from=steps(T.o);to=from+steps(back)}
gain=c.createGain();gain.gain.value=volume;gain.connect(c.destination);const s=src=c.createBufferSource();s.buffer=buf;if(loop){s.loop=true;s.loopStart=from;s.loopEnd=to}s.connect(gain);s.onended=()=>{if(src===s)src=null};s.start()}
function volume(v){if(src)gain.gain.setTargetAtTime(v,c.currentTime,.02)}
function fade(sec=1){if(!src)return;const t=c.currentTime,g=gain.gain,s=src;g.cancelScheduledValues(t);g.setValueAtTime(g.value,t);g.linearRampToValueAtTime(0,t+sec);s.stop(t+sec+.02)}
return{start,stop,volume,fade,render,get playing(){return!!src}}})();
if(typeof window!=='undefined')window.${id}=${id};
`;
}
