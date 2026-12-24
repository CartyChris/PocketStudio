//! ROM lab: system identification from header bytes, header fields, checksum
//! repair for systems whose checksums emulators or hardware check, and scanners
//! that find editable text and colour palettes for modding.
//!
//! The TypeScript twin in lib/wasm/romlab.ts follows the same rules; fixtures
//! written by `write_romlab_fixtures` keep them identical.

/// System ids, shared with the TypeScript side by index.
pub const SYSTEMS: [&str; 22] = [
    "unknown", "nes", "gb", "gba", "nds", "n64", "snes", "segaMD", "sega32x", "segaMS", "segaGG",
    "lynx", "atari7800", "psx", "psp", "segaSaturn", "segaCD", "3do", "3ds", "gc", "wii", "ps2",
];

pub fn sys_index(id: &str) -> usize { SYSTEMS.iter().position(|s| *s == id).unwrap_or(0) }

fn at(b: &[u8], off: usize, pat: &[u8]) -> bool { b.len() >= off + pat.len() && &b[off..off + pat.len()] == pat }
fn be32(b: &[u8], o: usize) -> u32 { u32::from_be_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]]) }
fn le16(b: &[u8], o: usize) -> u16 { u16::from_le_bytes([b[o], b[o + 1]]) }

/// Where a SNES internal header sits (LoROM 0x7FC0 / HiROM 0xFFC0, after an optional 512-byte copier header).
pub fn snes_header(b: &[u8]) -> Option<usize> {
    let copier = if b.len() % 1024 == 512 { 512 } else { 0 };
    for base in [0x7FC0usize, 0xFFC0, 0x40FFC0] {
        let h = copier + base;
        if b.len() < h + 0x20 { continue; }
        let (comp, sum) = (le16(b, h + 0x1C), le16(b, h + 0x1E));
        let mode = b[h + 0x15];
        let title_ok = b[h..h + 21].iter().all(|&c| (0x20..0x7F).contains(&c));
        if comp ^ sum == 0xFFFF && (mode & 0xE0) == 0x20 || (title_ok && (mode & 0xE0) == 0x20 && b[h + 0x17] >= 0x07 && b[h + 0x17] <= 0x0D) { return Some(h); }
    }
    None
}

/// Disc images: 2048-byte ISO or 2352-byte raw sectors. Returns the byte offset of the data
/// in sector `n` for the detected layout.
fn sector(b: &[u8], n: usize) -> Option<usize> {
    if at(b, 0, &[0, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0]) {
        let mode = b.get(15).copied().unwrap_or(1);
        let o = n * 2352 + if mode == 2 { 24 } else { 16 };
        return if b.len() >= o + 2048 { Some(o) } else { None };
    }
    let o = n * 2048;
    if b.len() >= o + 2048 { Some(o) } else { None }
}

/// Identifies the system from the bytes alone (the file extension is only a hint, used by callers).
pub fn identify(b: &[u8]) -> usize {
    if at(b, 0, b"NES\x1A") { return sys_index("nes"); }
    if at(b, 0, b"LYNX") { return sys_index("lynx"); }
    if at(b, 1, b"ATARI7800") { return sys_index("atari7800"); }
    if b.len() >= 4 {
        let m = be32(b, 0);
        if m == 0x8037_1240 || m == 0x3780_4012 || m == 0x4012_3780 { return sys_index("n64"); }
    }
    if b.len() >= 0xC0 && b[0xB2] == 0x96 && b[3] == 0xEA { return sys_index("gba"); }
    if b.len() >= 0x200 && at(b, 0x15C, &[0x56, 0xCF]) { return sys_index("nds"); }
    if at(b, 0x100, b"NCSD") || at(b, 0x100, b"NCCH") { return sys_index("3ds"); }
    if at(b, 0x104, &[0xCE, 0xED, 0x66, 0x66]) { return sys_index("gb"); }
    if at(b, 0x1C, &[0xC2, 0x33, 0x9F, 0x3D]) { return sys_index("gc"); }
    if at(b, 0x18, &[0x5D, 0x1C, 0x9E, 0xA3]) { return sys_index("wii"); }
    if at(b, 0x100, b"SEGA 32X") { return sys_index("sega32x"); }
    if at(b, 0x100, b"SEGA") || at(b, 0x101, b"SEGA") { return sys_index("segaMD"); }
    for o in [0x7FF0usize, 0x3FF0, 0x1FF0] {
        if at(b, o, b"TMR SEGA") {
            let region = b.get(o + 0xF).map(|r| r >> 4).unwrap_or(0);
            return sys_index(if (5..=7).contains(&region) { "segaGG" } else { "segaMS" });
        }
    }
    for o in [0usize, 0x10] {
        if at(b, o, b"SEGA SEGASATURN") { return sys_index("segaSaturn"); }
        if at(b, o, b"SEGADISCSYSTEM") || at(b, o, b"SEGABOOTDISC") { return sys_index("segaCD"); }
    }
    if at(b, 0, &[0x01, 0x5A, 0x5A, 0x5A, 0x5A, 0x5A, 0x01]) { return sys_index("3do"); }
    if let Some(pvd) = sector(b, 16) {
        if at(b, pvd + 1, b"CD001") {
            if at(b, pvd + 8, b"PSP GAME") { return sys_index("psp"); }
            if at(b, pvd + 8, b"PLAYSTATION") {
                // PS2 discs are DVDs (2048-byte sectors, usually far larger than a CD).
                return sys_index(if b.len() > 900 * 1024 * 1024 && sector(b, 0) == Some(0) { "ps2" } else { "psx" });
            }
        }
    }
    if snes_header(b).is_some() { return sys_index("snes"); }
    0
}

/// Checksum state: (valid, could_fix). Systems without a header checksum report (true, false).
pub fn checksum_ok(sys: usize, b: &[u8]) -> bool {
    let mut c = b.to_vec();
    !fix_checksum(sys, &mut c)
}

/// Repairs the header checksum in place. Returns true if any byte changed.
pub fn fix_checksum(sys: usize, b: &mut [u8]) -> bool {
    let before: Vec<u8> = match SYSTEMS[sys] {
        "gba" if b.len() >= 0xC0 => b[0xBD..0xBE].to_vec(),
        "gb" if b.len() >= 0x150 => b[0x14D..0x150].to_vec(),
        "nds" if b.len() >= 0x160 => b[0x15E..0x160].to_vec(),
        "segaMD" if b.len() >= 0x200 => b[0x18E..0x190].to_vec(),
        "snes" => match snes_header(b) { Some(h) => b[h + 0x1C..h + 0x20].to_vec(), None => return false },
        _ => return false,
    };
    match SYSTEMS[sys] {
        "gba" => { let mut s: u8 = 0; for &x in &b[0xA0..=0xBC] { s = s.wrapping_add(x); } b[0xBD] = 0u8.wrapping_sub(s.wrapping_add(0x19)); }
        "gb" => {
            let mut x: u8 = 0; for &v in &b[0x134..=0x14C] { x = x.wrapping_sub(v).wrapping_sub(1); } b[0x14D] = x;
            let mut g: u16 = 0; for (i, &v) in b.iter().enumerate() { if i != 0x14E && i != 0x14F { g = g.wrapping_add(v as u16); } }
            b[0x14E..0x150].copy_from_slice(&g.to_be_bytes());
        }
        "nds" => { let c = crc16(&b[..0x15E]); b[0x15E..0x160].copy_from_slice(&c.to_le_bytes()); }
        "segaMD" => {
            let mut s: u16 = 0; let mut i = 0x200;
            while i + 1 < b.len() { s = s.wrapping_add(u16::from_be_bytes([b[i], b[i + 1]])); i += 2; }
            b[0x18E..0x190].copy_from_slice(&s.to_be_bytes());
        }
        "snes" => {
            let h = snes_header(b).unwrap();
            let copier = if b.len() % 1024 == 512 { 512 } else { 0 };
            // Placeholder values first (as the standard algorithm does), then sum with mirroring of the tail.
            b[h + 0x1C..h + 0x20].copy_from_slice(&[0xFF, 0xFF, 0x00, 0x00]);
            let rom = &b[copier..];
            let sum = snes_sum(rom);
            b[h + 0x1C..h + 0x1E].copy_from_slice(&(!sum).to_le_bytes());
            b[h + 0x1E..h + 0x20].copy_from_slice(&sum.to_le_bytes());
        }
        _ => {}
    }
    let after: &[u8] = match SYSTEMS[sys] {
        "gba" => &b[0xBD..0xBE], "gb" => &b[0x14D..0x150], "nds" => &b[0x15E..0x160], "segaMD" => &b[0x18E..0x190],
        _ => { let h = snes_header(b).unwrap(); &b[h + 0x1C..h + 0x20] }
    };
    before != after
}

fn snes_sum(rom: &[u8]) -> u16 {
    // Largest power of two not above the size, plus the remainder mirrored up to the same size again.
    let n = rom.len();
    if n == 0 { return 0; }
    let mut p = 1usize; while p * 2 <= n { p *= 2; }
    let mut s: u32 = rom[..p].iter().map(|&v| v as u32).sum();
    if n > p {
        let rest = &rom[p..];
        let mut sub: u32 = rest.iter().map(|&v| v as u32).sum();
        let reps = p / rest.len().max(1);
        sub = sub.wrapping_mul(reps as u32);
        s = s.wrapping_add(sub);
    }
    (s & 0xFFFF) as u16
}

pub fn crc16(d: &[u8]) -> u16 {
    let mut c: u16 = 0xFFFF;
    for &b in d { c ^= b as u16; for _ in 0..8 { c = if c & 1 != 0 { (c >> 1) ^ 0xA001 } else { c >> 1 }; } }
    c
}

/// Header fields as (key, value) pairs; values are printable ASCII.
pub fn header(sys: usize, b: &[u8]) -> Vec<(&'static str, String)> {
    let txt = |o: usize, n: usize| -> String {
        if b.len() < o + n { return String::new(); }
        b[o..o + n].iter().map(|&c| if (0x20..0x7F).contains(&c) { c as char } else { ' ' }).collect::<String>().trim().to_string()
    };
    let hex = |o: usize, n: usize| -> String { if b.len() < o + n { String::new() } else { b[o..o + n].iter().map(|x| format!("{x:02X}")).collect() } };
    let mut v: Vec<(&'static str, String)> = Vec::new();
    match SYSTEMS[sys] {
        "gba" => { v.push(("title", txt(0xA0, 12))); v.push(("code", txt(0xAC, 4))); v.push(("maker", txt(0xB0, 2))); v.push(("version", b.get(0xBC).map(|x| x.to_string()).unwrap_or_default())); }
        "nds" => { v.push(("title", txt(0, 12))); v.push(("code", txt(0x0C, 4))); v.push(("maker", txt(0x10, 2))); v.push(("unitcode", hex(0x12, 1))); }
        "gb" => { v.push(("title", txt(0x134, 11))); v.push(("cgb", hex(0x143, 1))); v.push(("cart", hex(0x147, 1))); v.push(("romsize", hex(0x148, 1))); }
        "n64" => {
            let mut z = b[..b.len().min(0x40)].to_vec(); n64_to_z64(&mut z);
            v.push(("title", if z.len() >= 0x34 { z[0x20..0x34].iter().map(|&c| if (0x20..0x7F).contains(&c) { c as char } else { ' ' }).collect::<String>().trim().to_string() } else { String::new() }));
            v.push(("code", if z.len() >= 0x40 { z[0x3B..0x3F].iter().map(|&c| c as char).collect() } else { String::new() }));
            v.push(("order", n64_order(b).to_string()));
        }
        "nes" => { v.push(("prg16k", b.get(4).map(|x| x.to_string()).unwrap_or_default())); v.push(("chr8k", b.get(5).map(|x| x.to_string()).unwrap_or_default())); v.push(("mapper", b.get(6).zip(b.get(7)).map(|(a, c)| ((a >> 4) | (c & 0xF0)).to_string()).unwrap_or_default())); }
        "snes" => if let Some(h) = snes_header(b) { v.push(("title", txt(h, 21))); v.push(("map", hex(h + 0x15, 1))); v.push(("region", hex(h + 0x19, 1))); },
        "segaMD" | "sega32x" => { v.push(("title", txt(0x150, 48))); v.push(("serial", txt(0x180, 14))); v.push(("region", txt(0x1F0, 3))); }
        "psx" | "psp" | "ps2" => if let Some(p) = sector(b, 16) { v.push(("volume", txt(p + 40, 32))); },
        _ => {}
    }
    v.push(("size", b.len().to_string()));
    v
}

/// N64 byte order: "z64" (big-endian, native), "v64" (16-bit swapped), "n64" (32-bit little-endian).
pub fn n64_order(b: &[u8]) -> &'static str {
    if b.len() < 4 { return "z64"; }
    match be32(b, 0) { 0x3780_4012 => "v64", 0x4012_3780 => "n64", _ => "z64" }
}
pub fn n64_to_z64(b: &mut [u8]) -> bool {
    match n64_order(b) {
        "v64" => { for c in b.chunks_exact_mut(2) { c.swap(0, 1); } true }
        "n64" => { for c in b.chunks_exact_mut(4) { c.reverse(); } true }
        _ => false,
    }
}

/// Printable ASCII runs (0x20..=0x7E) of at least `min` bytes: (offset, length). Capped at `cap` results.
pub fn scan_strings(b: &[u8], min: usize, cap: usize) -> Vec<(u32, u32)> {
    let mut out = Vec::new();
    let mut start: Option<usize> = None;
    let min = min.max(3);
    for i in 0..=b.len() {
        let printable = i < b.len() && (0x20..=0x7E).contains(&b[i]);
        match (printable, start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                // Require at least one letter run of 2 to skip filler like "      " or "!!!!".
                let run = &b[s..i];
                if run.len() >= min && run.windows(2).any(|w| w[0].is_ascii_alphabetic() && w[1].is_ascii_alphabetic()) && !run.iter().all(|&c| c == run[0]) {
                    out.push((s as u32, run.len() as u32));
                    if out.len() >= cap { return out; }
                }
                start = None;
            }
            _ => {}
        }
    }
    out
}

/// Candidate 16-colour BGR555 palettes (GBA, NDS, SNES): 32-byte aligned-to-2 windows of
/// little-endian halfwords with bit 15 clear, 6+ distinct colours and some brightness.
/// Returns byte offsets; after a hit the scan skips past it.
pub fn scan_palettes(b: &[u8], cap: usize) -> Vec<u32> {
    let mut out = Vec::new();
    let mut i = 0usize;
    while i + 32 <= b.len() {
        let mut ok = true;
        let mut seen: [u16; 16] = [0; 16];
        let mut distinct = 0usize;
        let mut bright = 0usize;
        for k in 0..16 {
            let c = le16(b, i + k * 2);
            if c & 0x8000 != 0 { ok = false; break; }
            if !seen[..distinct].contains(&c) { seen[distinct] = c; distinct += 1; }
            let (r, g, bl) = (c & 31, (c >> 5) & 31, (c >> 10) & 31);
            if r + g + bl >= 24 { bright += 1; }
        }
        if ok && distinct >= 6 && bright >= 4 {
            out.push(i as u32);
            if out.len() >= cap { break; }
            i += 32;
        } else {
            i += 2;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rom(n: usize, seed: u64) -> Vec<u8> { let mut s = seed | 1; (0..n).map(|_| { s ^= s << 13; s ^= s >> 7; s ^= s << 17; s as u8 }).collect() }

    pub(crate) fn samples() -> Vec<(&'static str, Vec<u8>)> {
        let mut v = Vec::new();
        let mut g = rom(4096, 1); g[3] = 0xEA; g[0xB2] = 0x96; g[0xA0..0xAC].copy_from_slice(b"SPARKCATCHER"); v.push(("gba", g));
        let mut n = rom(0x8010, 2); n[..4].copy_from_slice(b"NES\x1A"); n[4] = 2; n[5] = 1; v.push(("nes", n));
        let mut gb = rom(0x8000, 3); gb[0x104..0x108].copy_from_slice(&[0xCE, 0xED, 0x66, 0x66]); gb[0x134..0x13F].copy_from_slice(b"POCKETFORGE"); v.push(("gb", gb));
        let mut d = rom(0x1000, 4); d[0x15C] = 0x56; d[0x15D] = 0xCF; d[..12].copy_from_slice(b"DSHOMEBREW  "); v.push(("nds", d));
        let mut z = rom(0x2000, 5); z[..4].copy_from_slice(&[0x80, 0x37, 0x12, 0x40]); z[0x20..0x34].copy_from_slice(b"N64 SAMPLE          "); v.push(("n64", z.clone()));
        let mut v64 = z.clone(); for c in v64.chunks_exact_mut(2) { c.swap(0, 1); } v.push(("n64", v64));
        let mut md = rom(0x4000, 6); md[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE "); md[0x150..0x15A].copy_from_slice(b"MD SAMPLE "); v.push(("segaMD", md));
        let mut sms = rom(0x8000, 7); sms[0x7FF0..0x7FF8].copy_from_slice(b"TMR SEGA"); sms[0x7FFF] = 0x4C; v.push(("segaMS", sms));
        let mut gg = rom(0x8000, 8); gg[0x7FF0..0x7FF8].copy_from_slice(b"TMR SEGA"); gg[0x7FFF] = 0x6C; v.push(("segaGG", gg));
        let mut iso = vec![0u8; 18 * 2048]; iso[16 * 2048 + 1..16 * 2048 + 6].copy_from_slice(b"CD001"); iso[16 * 2048 + 8..16 * 2048 + 19].copy_from_slice(b"PLAYSTATION"); v.push(("psx", iso.clone()));
        let mut raw = vec![0u8; 18 * 2352]; raw[..12].copy_from_slice(&[0, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0]); raw[15] = 2;
        let p = 16 * 2352 + 24; raw[p + 1..p + 6].copy_from_slice(b"CD001"); raw[p + 8..p + 19].copy_from_slice(b"PLAYSTATION"); v.push(("psx", raw));
        let mut psp = vec![0u8; 18 * 2048]; psp[16 * 2048 + 1..16 * 2048 + 6].copy_from_slice(b"CD001"); psp[16 * 2048 + 8..16 * 2048 + 16].copy_from_slice(b"PSP GAME"); v.push(("psp", psp));
        let mut sat = vec![0u8; 4096]; sat[..15].copy_from_slice(b"SEGA SEGASATURN"); v.push(("segaSaturn", sat));
        let mut cd = vec![0u8; 4096]; cd[0x10..0x1E].copy_from_slice(b"SEGADISCSYSTEM"); v.push(("segaCD", cd));
        let mut snes = rom(0x10000, 9); let h = 0x7FC0; snes[h..h + 21].copy_from_slice(b"SNES SAMPLE          "); snes[h + 0x15] = 0x20; snes[h + 0x17] = 0x09; v.push(("snes", snes));
        let mut c3 = rom(0x400, 10); c3[0x100..0x104].copy_from_slice(b"NCSD"); v.push(("3ds", c3));
        let mut gc = rom(0x400, 11); gc[0x1C..0x20].copy_from_slice(&[0xC2, 0x33, 0x9F, 0x3D]); v.push(("gc", gc));
        v.push(("unknown", rom(3000, 12)));
        v
    }

    #[test] fn identifies_each_system() {
        for (want, b) in samples() { assert_eq!(SYSTEMS[identify(&b)], want, "sample {want}"); }
    }
    #[test] fn checksums_repair_and_validate() {
        for (sys, mut b) in samples() {
            let s = sys_index(sys);
            if !matches!(sys, "gba" | "gb" | "nds" | "segaMD" | "snes") { assert!(!fix_checksum(s, &mut b.clone())); continue; }
            fix_checksum(s, &mut b);
            assert!(checksum_ok(s, &b), "{sys} valid after fix");
            let k = 0x300 % b.len(); b[k] ^= 0x5A;              // touch content covered by the checksum
            if matches!(sys, "gb" | "segaMD" | "snes") { assert!(!checksum_ok(s, &b), "{sys} detects a changed byte"); }
        }
        // GBA complement: the SparkCatcher-style header gives a known answer.
        let mut g = vec![0u8; 0xC0]; g[0xA0..0xAC].copy_from_slice(b"SPARKCATCHER"); g[0xAC..0xB0].copy_from_slice(b"PFSC"); g[0xB0..0xB2].copy_from_slice(b"PF"); g[0xB2] = 0x96;
        fix_checksum(sys_index("gba"), &mut g);
        let mut s: u8 = 0; for &x in &g[0xA0..=0xBD] { s = s.wrapping_add(x); }
        assert_eq!(s.wrapping_add(0x19), 0, "GBA header bytes 0xA0..=0xBD + 0x19 sum to 0");
        assert_eq!(crc16(b"123456789"), 0x4B37, "CRC-16/MODBUS known answer");
    }
    #[test] fn n64_orders_normalise() {
        let s = samples(); let z = &s[4].1; let v = &s[5].1;
        let mut a = v.clone(); assert!(n64_to_z64(&mut a)); assert_eq!(&a, z);
        let mut n = z.clone(); for c in n.chunks_exact_mut(4) { c.reverse(); } assert_eq!(n64_order(&n), "n64");
        assert!(n64_to_z64(&mut n)); assert_eq!(&n, z);
        assert_eq!(header(sys_index("n64"), v).iter().find(|x| x.0 == "title").unwrap().1, "N64 SAMPLE");
    }
    #[test] fn scanners_find_text_and_palettes() {
        let mut b = rom(0x4000, 99);
        for x in b.iter_mut() { if (0x20..=0x7E).contains(x) { *x = 0x80; } }
        b[0x1000..0x100B].copy_from_slice(b"PRESS START");
        b[0x2000..0x2003].copy_from_slice(b"HI!");
        let pal = [0u16, 0x7FFF, 0x001F, 0x03E0, 0x7C00, 0x4210, 0x2108, 0x56B5, 0x7FE0, 0x1234, 0x0F0F, 0x3C3C, 0x5555, 0x2AAA, 0x6318, 0x739C];
        for (k, c) in pal.iter().enumerate() { b[0x3000 + k * 2..0x3002 + k * 2].copy_from_slice(&c.to_le_bytes()); }
        let s = scan_strings(&b, 4, 100);
        assert!(s.contains(&(0x1000, 11)), "{s:?}");
        assert!(!s.iter().any(|x| x.0 == 0x2000), "short runs skipped");
        assert!(scan_palettes(&b, 100).contains(&0x3000));
    }
    #[test] fn write_romlab_fixtures() {
        let dir = std::env::var("PF_FIXTURES").unwrap_or_default();
        if dir.is_empty() { return; }
        let mut j = String::from("[");
        for (i, (sys, mut b)) in samples().into_iter().enumerate() {
            std::fs::write(format!("{dir}/rom{i}.bin"), &b).unwrap();
            let id = identify(&b);
            let hdr: Vec<String> = header(id, &b).iter().map(|(k, v)| format!("[\"{k}\",\"{}\"]", v.replace('\\', "\\\\").replace('"', "\\\""))).collect();
            let strings: Vec<String> = scan_strings(&b, 4, 50).iter().map(|(o, l)| format!("[{o},{l}]")).collect();
            let pals: Vec<String> = scan_palettes(&b, 50).iter().map(|o| o.to_string()).collect();
            let changed = fix_checksum(id, &mut b);
            std::fs::write(format!("{dir}/rom{i}.fixed"), &b).unwrap();
            j.push_str(&format!("{}{{\"file\":\"rom{i}.bin\",\"want\":\"{sys}\",\"id\":\"{}\",\"header\":[{}],\"strings\":[{}],\"palettes\":[{}],\"fixed\":{changed}}}",
                if i > 0 { "," } else { "" }, SYSTEMS[id], hdr.join(","), strings.join(","), pals.join(",")));
        }
        j.push(']');
        std::fs::write(format!("{dir}/romlab.json"), j).unwrap();
    }
}
