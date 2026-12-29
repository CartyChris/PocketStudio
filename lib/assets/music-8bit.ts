// Players for the Game Boy, Game Boy Color, Master System and Game Gear, in our assembler's syntax. Same songs as music.ts.
import { hz, wrap, type Song } from './music';

const NOTES = 62;
const x2 = (n: number) => '$' + (n & 255).toString(16).toUpperCase().padStart(2, '0');
const table = (n: string, a: number[]) => `song_${n}:\n${wrap(a.map(x2), 16).map((l) => '    .byte ' + l).join('\n')}\n`;
/** One byte a step, four rows. A row holds up to 256 steps. */
const rows = (s: Song) => table('p1', s.pulse1) + table('p2', s.pulse2) + table('wave', s.wave) + table('noise', s.noise);
const by = (s: Song) => s.credit || 'PocketStudio chiptune, CC0';

/** SM83 source: call song_init once, song_update once per frame. */
export function toGbAsm(s: Song): string {
  const freq = (top: number) => Array.from({ length: NOTES }, (_, i) => Math.round(2048 - top / hz(i + 2))).flatMap((f) => [f & 255, (f >> 8) | 128]);
  const pulse = (n: string, reg: number, duty: string, env: string) => `    ld hl,song_${n}
    call song_at
    jr z,.${n}_done          ; hold
    jr nc,.${n}_on
    ldh [$FF${(reg + 1).toString(16)}],a          ; A is 0 here: the channel's output off, then restarted, which ends it
    ld a,$80
    ldh [$FF${(reg + 3).toString(16)}],a
    jr .${n}_done
.${n}_on:
    ld hl,song_sq-4
    call song_freq
    ld a,${duty}
    ldh [$FF${reg.toString(16)}],a
    ld a,${env}
    ldh [$FF${(reg + 1).toString(16)}],a
    ld a,e
    ldh [$FF${(reg + 2).toString(16)}],a
    ld a,d
    ldh [$FF${(reg + 3).toString(16)}],a
.${n}_done:
`;
  return `; "${s.title}" - ${by(s)}. Uses $CFF0 and $CFF1.
song_pos = $CFF0
song_count = $CFF1
song_init:
    ld a,$80
    ldh [$FF26],a           ; sound on, every channel left and right
    ld a,$77
    ldh [$FF24],a
    ld a,$FF
    ldh [$FF25],a
    xor a
    ldh [$FF10],a
    ldh [$FF1A],a
    ld [song_pos],a
    ld hl,song_tri          ; one triangle wave
    ld c,$30
.wave:
    ld a,[hl+]
    ldh [c],a
    inc c
    ld a,c
    cp $40
    jr nz,.wave
    ld a,1
    ld [song_count],a
    ret
song_stop:
    xor a
    ld [song_count],a
    ldh [$FF12],a
    ldh [$FF17],a
    ldh [$FF1A],a
    ldh [$FF21],a
    ret
song_at:                    ; the value of a row at this step: zero flag = hold, carry = silence
    ld a,[song_pos]
    ld e,a
    ld d,0
    add hl,de
    ld a,[hl]
    cp 1
    ret
song_freq:                  ; DE = the pitch of note A
    add a,a
    ld e,a
    ld d,0
    add hl,de
    ld a,[hl+]
    ld d,[hl]
    ld e,a
    ret
song_update:
    ld a,[song_count]
    or a
    ret z                   ; stopped
    dec a
    ld [song_count],a
    ret nz
    ld a,${s.speed}
    ld [song_count],a
${pulse('p1', 0x11, '$80', '$C4')}${pulse('p2', 0x16, '$40', '$83')}    ld hl,song_wave
    call song_at
    jr z,.wave_done
    jr nc,.wave_on
    ldh [$FF1A],a
    jr .wave_done
.wave_on:
    ld hl,song_wv-4
    call song_freq
    xor a
    ldh [$FF1A],a
    ld a,$80
    ldh [$FF1A],a
    ld a,$20
    ldh [$FF1C],a
    ld a,e
    ldh [$FF1D],a
    ld a,d
    ldh [$FF1E],a
.wave_done:
    ld hl,song_noise
    call song_at
    jr c,.noise_done
    jr z,.noise_done
    ld hl,song_drum-4
    call song_freq
    ld a,e
    ldh [$FF21],a
    ld a,d
    ldh [$FF22],a
    ld a,$80
    ldh [$FF23],a
.noise_done:
    ld hl,song_pos
    inc [hl]
    ld a,[hl]
    cp ${s.pulse1.length & 255}
    ret nz
${s.loop < 0 ? '    jp song_stop' : `    ld [hl],${s.loop}\n    ret`}
song_tri:
    .byte $01,$23,$45,$67,$89,$AB,$CD,$EF,$FE,$DC,$BA,$98,$76,$54,$32,$10
song_drum:                  ; loudness and fade, then pitch: kick, snare, hat
    .byte $A1,$65,$81,$33,$41,$01
${table('sq', freq(131072))}${table('wv', freq(65536))}${rows(s)}`;
}

/** Z80 source: call song_init once, song_update once per frame. The chip has three square waves and a noise, no triangle:
    the bass is a square wave, and anything under A2 plays an octave up because the chip cannot go lower. */
export function toSmsAsm(s: Song): string {
  const freq = Array.from({ length: NOTES }, (_, i) => { let f = hz(i + 2); while (f < 109.5) f *= 2; const n = Math.round(3579545 / (32 * f)); return [n & 15, n >> 4]; }).flat();
  const tone = (n: string, at: number, vol: number) => `    ld hl,song_${n}\n    ld de,song_vol+${at}\n    ld b,${vol}\n    ld c,${x2(0x80 + at * 32)}\n    call song_tone\n`;
  return `; "${s.title}" - ${by(s)}. Uses $CFF0 to $CFF5.
song_pos = $CFF0
song_count = $CFF1
song_vol = $CFF2            ; four bytes, 0 = loud, 15 = silent
song_init:
    xor a
    ld (song_pos),a
    inc a
    ld (song_count),a
    jr song_quiet
song_stop:
    xor a
    ld (song_count),a
song_quiet:
    ld hl,song_vol
    ld b,4
.next:
    ld (hl),15
    inc hl
    djnz .next
song_out:                   ; send the four volumes
    ld hl,song_vol
    ld b,4
    ld c,$90
.next:
    ld a,(hl)
    or c
    out ($7F),a
    ld a,c
    add a,$20
    ld c,a
    inc hl
    djnz .next
    ret
song_at:                    ; A = the value of a row at this step
    ld a,(song_pos)
    add a,l
    ld l,a
    adc a,h
    sub l
    ld h,a
    ld a,(hl)
    ret
song_tone:                  ; HL row, DE volume, B loudness, C channel
    call song_at
    cp 1
    ret z                   ; hold
    jr c,.off
    ld l,a
    ld h,0
    add hl,hl
    push de
    ld de,song_pitch-4
    add hl,de
    pop de
    ld a,(hl)
    or c
    out ($7F),a
    inc hl
    ld a,(hl)
    out ($7F),a
    ld a,b
    ld (de),a
    ret
.off:
    ld a,15
    ld (de),a
    ret
song_update:
    ld a,(song_count)
    or a
    ret z                   ; stopped
    dec a
    ld (song_count),a
    jr nz,.fade
    ld a,${s.speed}
    ld (song_count),a
${tone('p1', 0, 2)}${tone('p2', 1, 6)}${tone('wave', 2, 3)}    ld hl,song_noise
    call song_at
    or a
    jr z,.step
    add a,a
    ld hl,song_drum-4
    add a,l
    ld l,a
    adc a,h
    sub l
    ld h,a
    ld a,(hl)
    out ($7F),a
    inc hl
    ld a,(hl)
    ld (song_vol+3),a
.step:
    ld hl,song_pos
    inc (hl)
    ld a,(hl)
    cp ${s.pulse1.length & 255}
    jp nz,song_out
${s.loop < 0 ? '    jp song_stop' : `    ld (hl),${s.loop}\n    jp song_out`}
.fade:                      ; notes fade slowly to a held level, drums quickly to nothing
    ld hl,song_vol
    and 3
    jr nz,.drum
    ld b,3
.tone:
    ld a,(hl)
    cp 9
    jr nc,.held
    inc (hl)
.held:
    inc hl
    djnz .tone
.drum:
    ld a,(song_vol+3)
    add a,2
    cp 16
    jr c,.set
    ld a,15
.set:
    ld (song_vol+3),a
    jp song_out
song_drum:                  ; noise pitch, loudness: kick, snare, hat
    .byte $E6,1,$E5,3,$E4,8
${table('pitch', freq)}${rows(s)}`;
}

/** The same three players as a C header, for the console compilers (cc65 and SDCC): song_start() once, song_update() once
    per frame, song_stop() to end. C89, bytes only, no function gets an argument: these machines are small. */
export function toConsoleC(s: Song, sys: 'nes' | 'gb' | 'sms'): string {
  const arr = (n: string, a: number[], type = 'char') => `static const unsigned ${type} song_${n}[${a.length}] = {\n  ${wrap(a, 20).join(',\n  ')} };\n`;
  const all = Array.from({ length: NOTES }, (_, i) => hz(i + 2)), len = s.pulse1.length;
  const play = (row: string, off: string, on: string) => `  song_v = song_${row}[song_pos];\n  if (song_v == 0) { ${off} } else if (song_v != 1) { song_v -= 2; ${on} }\n`;
  const chip = {
    nes: () => { const p = all.map((f) => Math.round(1789773 / (16 * f) - 1)), t = all.map((f) => Math.round(1789773 / (32 * f) - 1)); return {
      top: '#define SONG_REG(a) (*(volatile unsigned char *)(a))\n' + arr('lo', p.map((x) => x & 255)) + arr('hi', p.map((x) => (x >> 8) | 8)) + arr('tlo', t.map((x) => x & 255)) + arr('thi', t.map((x) => (x >> 8) | 8)),
      start: 'SONG_REG(0x4015) = 0x0F; SONG_REG(0x4001) = 8; SONG_REG(0x4005) = 8;', stop: 'SONG_REG(0x4015) = 0;', each: '',
      step: play('p1', 'SONG_REG(0x4000) = 0x30;', 'SONG_REG(0x4000) = 0x86; SONG_REG(0x4002) = song_lo[song_v]; SONG_REG(0x4003) = song_hi[song_v];') + play('p2', 'SONG_REG(0x4004) = 0x30;', 'SONG_REG(0x4004) = 0x44; SONG_REG(0x4006) = song_lo[song_v]; SONG_REG(0x4007) = song_hi[song_v];')
        + play('wave', 'SONG_REG(0x4008) = 0x80; SONG_REG(0x400B) = 0x80;', 'SONG_REG(0x4008) = 0xFF; SONG_REG(0x400A) = song_tlo[song_v]; SONG_REG(0x400B) = song_thi[song_v];')
        + play('noise', '', 'SONG_REG(0x400C) = song_env[song_v]; SONG_REG(0x400E) = song_per[song_v]; SONG_REG(0x400F) = 8;'), drums: arr('env', [2, 1, 0]) + arr('per', [13, 7, 2]) }; },
    gb: () => { const f = (top: number) => all.map((x) => Math.round(2048 - top / x) | 0x8000); return {
      top: '#define SONG_REG(a) (*(volatile unsigned char *)(a))\n' + arr('sq', f(131072), 'short') + arr('wv', f(65536), 'short') + arr('tri', [0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0xfe, 0xdc, 0xba, 0x98, 0x76, 0x54, 0x32, 0x10]),
      start: 'SONG_REG(0xFF26) = 0x80; SONG_REG(0xFF24) = 0x77; SONG_REG(0xFF25) = 0xFF; SONG_REG(0xFF10) = 0; SONG_REG(0xFF1A) = 0;\n  for (song_v = 0; song_v < 16; song_v++) (&SONG_REG(0xFF30))[song_v] = song_tri[song_v];', stop: 'SONG_REG(0xFF12) = 0; SONG_REG(0xFF17) = 0; SONG_REG(0xFF1A) = 0; SONG_REG(0xFF21) = 0;', each: '',
      step: play('p1', 'SONG_REG(0xFF12) = 0; SONG_REG(0xFF14) = 0x80;', 'SONG_REG(0xFF11) = 0x80; SONG_REG(0xFF12) = 0xC4; SONG_REG(0xFF13) = (unsigned char)song_sq[song_v]; SONG_REG(0xFF14) = (unsigned char)(song_sq[song_v] >> 8);')
        + play('p2', 'SONG_REG(0xFF17) = 0; SONG_REG(0xFF19) = 0x80;', 'SONG_REG(0xFF16) = 0x40; SONG_REG(0xFF17) = 0x83; SONG_REG(0xFF18) = (unsigned char)song_sq[song_v]; SONG_REG(0xFF19) = (unsigned char)(song_sq[song_v] >> 8);')
        + play('wave', 'SONG_REG(0xFF1A) = 0;', 'SONG_REG(0xFF1A) = 0; SONG_REG(0xFF1A) = 0x80; SONG_REG(0xFF1C) = 0x20; SONG_REG(0xFF1D) = (unsigned char)song_wv[song_v]; SONG_REG(0xFF1E) = (unsigned char)(song_wv[song_v] >> 8);')
        + play('noise', '', 'SONG_REG(0xFF21) = song_env[song_v]; SONG_REG(0xFF22) = song_per[song_v]; SONG_REG(0xFF23) = 0x80;'), drums: arr('env', [0xa1, 0x81, 0x41]) + arr('per', [0x65, 0x33, 0x01]) }; },
    sms: () => { const n = all.map((f) => { while (f < 109.5) f *= 2; return Math.round(3579545 / (32 * f)); }), tone = (row: string, ch: number, vol: number) => play(row, `song_vol[${ch}] = 15;`, `SONG_OUT(${0x80 + ch * 32} | song_lo[song_v]); SONG_OUT(song_hi[song_v]); song_vol[${ch}] = ${vol};`); return {
      top: '__sfr __at (0x7F) SONG_PSG;\n#define SONG_OUT(v) SONG_PSG = (v)\n' + arr('lo', n.map((x) => x & 15)) + arr('hi', n.map((x) => x >> 4)) + 'static unsigned char song_vol[4];\nstatic void song_out(void) { SONG_OUT(0x90 | song_vol[0]); SONG_OUT(0xB0 | song_vol[1]); SONG_OUT(0xD0 | song_vol[2]); SONG_OUT(0xF0 | song_vol[3]); }\n',
      start: 'song_vol[0] = 15; song_vol[1] = 15; song_vol[2] = 15; song_vol[3] = 15; song_out();', stop: 'song_vol[0] = 15; song_vol[1] = 15; song_vol[2] = 15; song_vol[3] = 15; song_out();',
      each: '    song_vol[3] = song_vol[3] > 12 ? 15 : song_vol[3] + 2;\n    if (!(song_count & 3)) for (song_v = 0; song_v < 3; song_v++) if (song_vol[song_v] < 9) song_vol[song_v]++;\n    song_out();\n',
      step: tone('p1', 0, 2) + tone('p2', 1, 6) + tone('wave', 2, 3) + play('noise', '', 'SONG_OUT(song_per[song_v]); song_vol[3] = song_env[song_v];') + '  song_out();\n', drums: arr('env', [1, 3, 8]) + arr('per', [0xe6, 0xe5, 0xe4]) }; }
  }[sys]();
  return `/* "${s.title}" - ${by(s)}. song_start() once, song_update() once per frame, song_stop() to end.
   It drives the sound chip directly: do not run other music at the same time. Include it in one .c file only. */
#ifndef SONG_H
#define SONG_H
${chip.top}${chip.drums}${arr('p1', s.pulse1)}${arr('p2', s.pulse2)}${arr('wave', s.wave)}${arr('noise', s.noise)}static unsigned char song_pos, song_count, song_v;
static void song_stop(void) { song_count = 0; ${chip.stop} }
static void song_start(void) {
  ${chip.start}
  song_pos = 0; song_count = 1;
}
static void song_update(void) {
  if (song_count == 0) return;
  song_count--;
  if (song_count != 0) {
${chip.each}    return;
  }
  song_count = ${s.speed};
${chip.step}  song_pos++;
  if (song_pos == ${len & 255}) { ${s.loop < 0 ? 'song_stop();' : `song_pos = ${s.loop};`} }
}
#endif
`;
}
