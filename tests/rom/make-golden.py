#!/usr/bin/env python3
"""Regenerates tests/rom/golden/*.json: every instruction form, assembled by an independent reference assembler
(ca65 for 6502, z80asm for Z80, RGBDS for SM83). The unit tests compare PocketStudio's assemblers against these."""
import json, os, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__))
RGB = os.environ.get('RGBDS', '')  # folder holding rgbasm and rgblink

def run(cmd, cwd):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr.strip() or r.stdout.strip())

def ca65(line, d):
    open(d + '/t.s', 'w').write('Top: ' + line + '\n')
    run(['ca65', 't.s', '-o', 't.o'], d); run(['ld65', '-t', 'none', 't.o', '-o', 't.bin'], d)
def z80asm(line, d):
    open(d + '/t.s', 'w').write('Top: ' + line + '\n'); run(['z80asm', 't.s', '-o', 't.bin'], d)
def rgbds(line, d):
    open(d + '/t.s', 'w').write('SECTION "t", ROM0[0]\nTop:\n ' + line + '\n db $A5,$5A,$C3,$3C\n')
    run([os.path.join(RGB, 'rgbasm'), '-h', '-L', '-o', 't.o', 't.s'], d); run([os.path.join(RGB, 'rgblink'), '-o', 't.bin', 't.o'], d)
    # rgblink pads to a whole bank: cut at the marker written after the instruction.
    b = open(d + '/t.bin', 'rb').read(); open(d + '/t.bin', 'wb').write(b[:b.rindex(b'\xa5\x5a\xc3\x3c')])

def lines_6502():
    alu = ['ORA', 'AND', 'EOR', 'ADC', 'STA', 'LDA', 'CMP', 'SBC']
    for op in alu:
        for a in ['#$12', '$34', '$34,X', '$1234', '$1234,X', '$1234,Y', '($34,X)', '($34),Y']:
            if not (op == 'STA' and a[0] == '#'): yield f'{op} {a}'
    for op in ['ASL', 'ROL', 'LSR', 'ROR']:
        for a in ['A', '$34', '$34,X', '$1234', '$1234,X']: yield f'{op} {a}'
    for op in ['INC', 'DEC']:
        for a in ['$34', '$34,X', '$1234', '$1234,X']: yield f'{op} {a}'
    for s in 'STX $34|STX $34,Y|STX $1234|STY $34|STY $34,X|STY $1234|LDX #$12|LDX $34|LDX $34,Y|LDX $1234|LDX $1234,Y|LDY #$12|LDY $34|LDY $34,X|LDY $1234|LDY $1234,X|CPX #$12|CPX $34|CPX $1234|CPY #$12|CPY $34|CPY $1234|BIT $34|BIT $1234|JMP $1234|JMP ($1234)|JSR $1234'.split('|'): yield s
    for op in 'BPL BMI BVC BVS BCC BCS BNE BEQ'.split(): yield f'{op} Top'
    for op in 'BRK RTI RTS PHP PLP PHA PLA DEY TAY INY INX CLC SEC CLI SEI TYA CLV CLD SED TXA TXS TAX TSX DEX NOP'.split(): yield op

R = ['b', 'c', 'd', 'e', 'h', 'l', '(hl)', 'a']
def lines_common():
    for d in R:
        for s in R:
            if not (d == '(hl)' and s == '(hl)'): yield f'ld {d},{s}'
        yield f'ld {d},$12'; yield f'inc {d}'; yield f'dec {d}'
    for op in ['add a,', 'adc a,', 'sub ', 'sbc a,', 'and ', 'xor ', 'or ', 'cp ']:
        for s in R + ['$12']: yield op + s
    for rp in ['bc', 'de', 'hl', 'sp']:
        yield f'ld {rp},$1234'; yield f'inc {rp}'; yield f'dec {rp}'; yield f'add hl,{rp}'
    for rp in ['bc', 'de', 'hl', 'af']: yield f'push {rp}'; yield f'pop {rp}'
    for op in ['rlc', 'rrc', 'rl', 'rr', 'sla', 'sra', 'srl']:
        for s in R: yield f'{op} {s}'
    for op in ['bit', 'res', 'set']:
        for n in range(8):
            for s in R: yield f'{op} {n},{s}'
    for s in ['ld a,(bc)', 'ld a,(de)', 'ld (bc),a', 'ld (de),a', 'ld sp,hl', 'jp $1234', 'jp (hl)', 'jr Top', 'call $1234', 'ret',
              'nop', 'halt', 'di', 'ei', 'scf', 'ccf', 'cpl', 'daa', 'rlca', 'rrca', 'rla', 'rra']: yield s
    for c in ['nz', 'z', 'nc', 'c']: yield f'jp {c},$1234'; yield f'jr {c},Top'; yield f'call {c},$1234'; yield f'ret {c}'
    for n in range(0, 0x40, 8): yield f'rst ${n:02x}'

def lines_z80():
    yield from lines_common()
    for c in ['po', 'pe', 'p', 'm']: yield f'jp {c},$1234'; yield f'call {c},$1234'; yield f'ret {c}'
    for s in ["ld a,($1234)", "ld ($1234),a", "ld hl,($1234)", "ld ($1234),hl", "ld bc,($1234)", "ld de,($1234)", "ld sp,($1234)", "ld ($1234),bc", "ld ($1234),de", "ld ($1234),sp",
              "ld i,a", "ld r,a", "ld a,i", "ld a,r", "ex de,hl", "ex af,af'", "ex (sp),hl", "ex (sp),ix", "exx", "neg", "reti", "retn", "rrd", "rld", "im 0", "im 1", "im 2",
              "djnz Top", "in a,($7f)", "out ($7f),a", "in b,(c)", "out (c),e", "ldi", "cpi", "ini", "outi", "ldd", "cpd", "ind", "outd", "ldir", "cpir", "inir", "otir", "lddr", "cpdr", "indr", "otdr",
              "adc hl,bc", "sbc hl,de"]: yield s
    for x in ['ix', 'iy']:
        for s in [f'ld {x},$1234', f'ld {x},($1234)', f'ld ($1234),{x}', f'ld sp,{x}', f'push {x}', f'pop {x}', f'inc {x}', f'dec {x}', f'add {x},bc', f'add {x},de', f'add {x},{x}', f'add {x},sp', f'jp ({x})',
                  f'ld a,({x}+5)', f'ld b,({x}-3)', f'ld ({x}+7),c', f'ld ({x}+2),$99', f'add a,({x}+1)', f'cp ({x}+4)', f'inc ({x}+2)', f'dec ({x}-1)', f'rlc ({x}+3)', f'bit 3,({x}+6)', f'set 0,({x}-2)']: yield s

def lines_sm83():
    for s in lines_common():
        yield s.replace('(hl)', '[hl]').replace('(bc)', '[bc]').replace('(de)', '[de]').replace('jp [hl]', 'jp hl')
    for r in R: yield f'swap {r.replace("(hl)", "[hl]")}'
    for s in ['ld [hl+],a', 'ld [hl-],a', 'ld a,[hl+]', 'ld a,[hl-]', 'ldh [$ff40],a', 'ldh a,[$ff44]', 'ld [c],a', 'ld a,[c]', 'ld [$c123],a', 'ld a,[$c123]', 'ld [$c123],sp',
              'add sp,5', 'add sp,-3', 'ld hl,sp+5', 'ld hl,sp-3', 'reti', 'stop']: yield s

for name, asm, gen in [('m6502', ca65, lines_6502), ('z80', z80asm, lines_z80), ('sm83', rgbds, lines_sm83)]:
    out, skipped = [], []
    with tempfile.TemporaryDirectory() as d:
        for line in gen():
            try:
                asm(line, d); out.append([line, open(d + '/t.bin', 'rb').read().hex()])
            except Exception as e: skipped.append(line + ' :: ' + str(e).splitlines()[0][:90])
    json.dump(out, open(f'{here}/golden/{name}.json', 'w'), separators=(',', ':'))
    print(name, len(out), 'cases;', len(skipped), 'skipped', skipped[:6])
