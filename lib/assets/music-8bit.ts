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
