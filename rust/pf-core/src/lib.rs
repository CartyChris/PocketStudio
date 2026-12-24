//! pf-core — dependency-free ROM patch codecs and CRC32.
//!
//! Formats (all byte-exact, read and written by hand):
//!
//! IPS  "PATCH" { offset:u24be size:u16be (size>0: bytes[size] | size==0: run:u16be value:u8) }* "EOF" [truncate:u24be]
//! UPS  "UPS1" vlq(src_size) vlq(dst_size) { vlq(skip) xor-bytes... 0x00 }* crc32(src) crc32(dst) crc32(patch[..-4])
//! BPS  "BPS1" vlq(src_size) vlq(dst_size) vlq(meta_size) meta { vlq((len-1)<<2 | cmd) [args] }* crc32(src) crc32(dst) crc32(patch[..-4])
//!      cmd 0 SourceRead  — copy len bytes from source at the output position
//!      cmd 1 TargetRead  — copy len literal bytes from the patch
//!      cmd 2 SourceCopy  — signed vlq delta moves a source cursor, then copy len bytes
//!      cmd 3 TargetCopy  — signed vlq delta moves a target cursor, copy len bytes (may overlap)
//!
//! The VLQ used by UPS/BPS ("beat" encoding) adds the shift after each
//! continuation byte so every value has exactly one encoding.

#![forbid(unsafe_op_in_unsafe_fn)]

pub type Result<T> = core::result::Result<T, &'static str>;

/* ------------------------------------------------------------------ CRC32 */

/// CRC-32 (IEEE 802.3, reflected, poly 0xEDB88320), table built at compile time.
const CRC_TABLE: [u32; 256] = {
    let mut t = [0u32; 256];
    let mut n = 0;
    while n < 256 {
        let mut c = n as u32;
        let mut k = 0;
        while k < 8 { c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 }; k += 1; }
        t[n] = c;
        n += 1;
    }
    t
};

pub fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for &b in data { c = CRC_TABLE[((c ^ b as u32) & 0xFF) as usize] ^ (c >> 8); }
    c ^ 0xFFFF_FFFF
}

/* ------------------------------------------------------- byte reader/writer */

struct Reader<'a> { buf: &'a [u8], pos: usize }
impl<'a> Reader<'a> {
    fn new(buf: &'a [u8]) -> Self { Reader { buf, pos: 0 } }
    fn u8(&mut self) -> Result<u8> {
        let b = *self.buf.get(self.pos).ok_or("patch ends early")?;
        self.pos += 1;
        Ok(b)
    }
    fn bytes(&mut self, n: usize) -> Result<&'a [u8]> {
        let end = self.pos.checked_add(n).ok_or("length overflow")?;
        let s = self.buf.get(self.pos..end).ok_or("patch ends early")?;
        self.pos = end;
        Ok(s)
    }
    fn be(&mut self, n: usize) -> Result<usize> {
        let mut v = 0usize;
        for _ in 0..n { v = (v << 8) | self.u8()? as usize; }
        Ok(v)
    }
    /// beat VLQ: value += (byte & 0x7f) * shift; stop on high bit; shift <<= 7; value += shift.
    fn vlq(&mut self) -> Result<u64> {
        let (mut data, mut shift) = (0u64, 1u64);
        loop {
            let x = self.u8()?;
            data = data.checked_add((x as u64 & 0x7F).checked_mul(shift).ok_or("number too large")?).ok_or("number too large")?;
            if x & 0x80 != 0 { return Ok(data); }
            shift = shift.checked_shl(7).ok_or("number too large")?;
            data = data.checked_add(shift).ok_or("number too large")?;
        }
    }
}

fn write_vlq(out: &mut Vec<u8>, mut v: u64) {
    loop {
        let x = (v & 0x7F) as u8;
        v >>= 7;
        if v == 0 { out.push(0x80 | x); return; }
        out.push(x);
        v -= 1;
    }
}
fn push_crc_footer(out: &mut Vec<u8>, src: &[u8], dst: &[u8]) {
    out.extend_from_slice(&crc32(src).to_le_bytes());
    out.extend_from_slice(&crc32(dst).to_le_bytes());
    let c = crc32(out);
    out.extend_from_slice(&c.to_le_bytes());
}
fn read_u32le(b: &[u8]) -> u32 { u32::from_le_bytes([b[0], b[1], b[2], b[3]]) }

/// Size cap for any patched output (guards against hostile size fields).
pub const MAX_OUTPUT: u64 = 512 * 1024 * 1024;

/* -------------------------------------------------------------------- IPS */

pub fn ips_apply(src: &[u8], patch: &[u8]) -> Result<Vec<u8>> {
    let mut r = Reader::new(patch);
    if r.bytes(5)? != b"PATCH" { return Err("not an IPS patch (missing PATCH header)"); }
    let mut out = src.to_vec();
    loop {
        let rec = r.bytes(3)?;
        if rec == b"EOF" {
            // Optional truncation extension: 3 more bytes give the final size.
            if patch.len() - r.pos >= 3 { let n = r.be(3)?; out.truncate(n); }
            return Ok(out);
        }
        let offset = ((rec[0] as usize) << 16) | ((rec[1] as usize) << 8) | rec[2] as usize;
        let size = r.be(2)?;
        let (len, rle) = if size == 0 { (r.be(2)?, Some(r.u8()?)) } else { (size, None) };
        let end = offset + len;
        if end as u64 > MAX_OUTPUT { return Err("patch writes past the size limit"); }
        if out.len() < end { out.resize(end, 0); }
        match rle {
            Some(v) => out[offset..end].fill(v),
            None => out[offset..end].copy_from_slice(r.bytes(len)?),
        }
    }
}

/// Creates an IPS patch. IPS addresses are 24-bit, so files over 16 MiB are refused.
pub fn ips_create(src: &[u8], dst: &[u8]) -> Result<Vec<u8>> {
    if dst.len() > 0xFF_FFFF + 1 { return Err("IPS supports files up to 16 MiB; use BPS"); }
    let mut out = b"PATCH".to_vec();
    let n = dst.len();
    let mut i = 0usize;
    while i < n {
        let same = i < src.len() && src[i] == dst[i];
        if same { i += 1; continue; }
        // Start of a changed run. The offset 0x454F46 spells "EOF": step back one byte.
        let mut start = i;
        if start == 0x45_4F46 { start -= 1; }
        let mut end = i;
        while end < n && end - start < 0xFFFF {
            let differs = end >= src.len() || src[end] != dst[end];
            if differs { end += 1; continue; }
            // Bridge short equal gaps (each record costs 5 bytes of header).
            let mut k = end;
            while k < n && k - end < 6 && k < src.len() && src[k] == dst[k] { k += 1; }
            if k < n && k - end < 6 && k - start < 0xFFFF { end = k; } else { break; }
        }
        let len = end - start;
        let run = &dst[start..end];
        if len >= 9 && run.iter().all(|&b| b == run[0]) {
            out.extend_from_slice(&[(start >> 16) as u8, (start >> 8) as u8, start as u8, 0, 0, (len >> 8) as u8, len as u8, run[0]]);
        } else {
            out.extend_from_slice(&[(start >> 16) as u8, (start >> 8) as u8, start as u8, (len >> 8) as u8, len as u8]);
            out.extend_from_slice(run);
        }
        i = end;
    }
    out.extend_from_slice(b"EOF");
    if dst.len() < src.len() { out.extend_from_slice(&[(n >> 16) as u8, (n >> 8) as u8, n as u8]); }
    Ok(out)
}

/* -------------------------------------------------------------------- UPS */

pub fn ups_apply(src: &[u8], patch: &[u8]) -> Result<Vec<u8>> {
    if patch.len() < 4 + 12 || &patch[..4] != b"UPS1" { return Err("not a UPS patch"); }
    let body_end = patch.len() - 12;
    if read_u32le(&patch[patch.len() - 4..]) != crc32(&patch[..patch.len() - 4]) { return Err("UPS patch is corrupt (patch checksum)"); }
    let mut r = Reader::new(&patch[..body_end]);
    r.pos = 4;
    let (a, b) = (r.vlq()?, r.vlq()?);
    // UPS is symmetric: the input may match either recorded size.
    let src_crc = crc32(src);
    let (rec_a, rec_b) = (read_u32le(&patch[body_end..]), read_u32le(&patch[body_end + 4..]));
    let (out_len, expect_out) = if src.len() as u64 == a && src_crc == rec_a { (b, rec_b) }
        else if src.len() as u64 == b && src_crc == rec_b { (a, rec_a) }
        else { return Err("this patch is for a different file (source checksum mismatch)"); };
    if out_len > MAX_OUTPUT { return Err("output too large"); }
    let mut out = vec![0u8; out_len as usize];
    let m = out.len().min(src.len());
    out[..m].copy_from_slice(&src[..m]);
    let mut pos = 0usize;
    while r.pos < body_end {
        pos = pos.checked_add(r.vlq()? as usize).ok_or("offset overflow")?;
        loop {
            let x = r.u8()?;
            if pos < out.len() { out[pos] ^= x; }
            pos += 1;
            if x == 0 { break; }
        }
    }
    if crc32(&out) != expect_out { return Err("result checksum mismatch"); }
    Ok(out)
}

pub fn ups_create(src: &[u8], dst: &[u8]) -> Result<Vec<u8>> {
    let mut out = b"UPS1".to_vec();
    write_vlq(&mut out, src.len() as u64);
    write_vlq(&mut out, dst.len() as u64);
    let n = src.len().max(dst.len());
    let at = |b: &[u8], i: usize| if i < b.len() { b[i] } else { 0 };
    let (mut i, mut last) = (0usize, 0usize);
    while i < n {
        if at(src, i) == at(dst, i) { i += 1; continue; }
        write_vlq(&mut out, (i - last) as u64);
        while i < n && at(src, i) != at(dst, i) { out.push(at(src, i) ^ at(dst, i)); i += 1; }
        out.push(0);
        i += 1;
        last = i;
    }
    push_crc_footer(&mut out, src, dst);
    Ok(out)
}

/* -------------------------------------------------------------------- BPS */

pub fn bps_apply(src: &[u8], patch: &[u8]) -> Result<Vec<u8>> {
    if patch.len() < 4 + 12 || &patch[..4] != b"BPS1" { return Err("not a BPS patch"); }
    let body_end = patch.len() - 12;
    if read_u32le(&patch[patch.len() - 4..]) != crc32(&patch[..patch.len() - 4]) { return Err("BPS patch is corrupt (patch checksum)"); }
    if read_u32le(&patch[body_end..]) != crc32(src) { return Err("this patch is for a different file (source checksum mismatch)"); }
    let mut r = Reader::new(&patch[..body_end]);
    r.pos = 4;
    let src_size = r.vlq()?;
    let dst_size = r.vlq()?;
    if src_size != src.len() as u64 { return Err("source size does not match the patch"); }
    if dst_size > MAX_OUTPUT { return Err("output too large"); }
    let meta = r.vlq()? as usize;
    r.bytes(meta)?;
    let mut out: Vec<u8> = Vec::with_capacity(dst_size as usize);
    let (mut src_rel, mut dst_rel) = (0i64, 0i64);
    while r.pos < body_end {
        let d = r.vlq()?;
        let len = ((d >> 2) + 1) as usize;
        if (out.len() + len) as u64 > dst_size { return Err("patch writes past the output size"); }
        match d & 3 {
            0 => { // SourceRead
                let p = out.len();
                out.extend_from_slice(src.get(p..p + len).ok_or("source read out of range")?);
            }
            1 => { out.extend_from_slice(r.bytes(len)?); } // TargetRead
            2 => { // SourceCopy
                let v = r.vlq()?;
                src_rel += if v & 1 != 0 { -((v >> 1) as i64) } else { (v >> 1) as i64 };
                if src_rel < 0 { return Err("source copy out of range"); }
                let s = src_rel as usize;
                out.extend_from_slice(src.get(s..s + len).ok_or("source copy out of range")?);
                src_rel += len as i64;
            }
            _ => { // TargetCopy (byte by byte: ranges may overlap, that is how runs are encoded)
                let v = r.vlq()?;
                dst_rel += if v & 1 != 0 { -((v >> 1) as i64) } else { (v >> 1) as i64 };
                if dst_rel < 0 { return Err("target copy out of range"); }
                for _ in 0..len {
                    let b = *out.get(dst_rel as usize).ok_or("target copy out of range")?;
                    out.push(b);
                    dst_rel += 1;
                }
            }
        }
    }
    if out.len() as u64 != dst_size { return Err("output size mismatch"); }
    if crc32(&out) != read_u32le(&patch[body_end + 4..]) { return Err("result checksum mismatch"); }
    Ok(out)
}

/// Linear BPS encoder: SourceRead where bytes match in place, TargetRead
/// otherwise, and TargetCopy for long runs of one byte. Always valid; compact
/// for typical ROM hacks, which change bytes in place.
pub fn bps_create(src: &[u8], dst: &[u8]) -> Result<Vec<u8>> {
    let mut out = b"BPS1".to_vec();
    write_vlq(&mut out, src.len() as u64);
    write_vlq(&mut out, dst.len() as u64);
    write_vlq(&mut out, 0);
    let n = dst.len();
    let mut i = 0usize;
    let mut dst_rel = 0i64;
    let mut lit_start: Option<usize> = None;
    let flush = |out: &mut Vec<u8>, from: usize, to: usize| {
        if to > from { write_vlq(out, (((to - from - 1) as u64) << 2) | 1); out.extend_from_slice(&dst[from..to]); }
    };
    while i < n {
        // Matching run against the source at the same position.
        let mut m = 0usize;
        while i + m < n && i + m < src.len() && src[i + m] == dst[i + m] { m += 1; }
        if m >= 4 || (m > 0 && i + m == n) {
            if let Some(s) = lit_start.take() { flush(&mut out, s, i); }
            write_vlq(&mut out, ((m - 1) as u64) << 2);
            i += m;
            continue;
        }
        // Run of one repeated byte: write one literal, then TargetCopy from it.
        let mut r = 1usize;
        while i + r < n && dst[i + r] == dst[i] { r += 1; }
        if r >= 8 {
            if let Some(s) = lit_start.take() { flush(&mut out, s, i); }
            write_vlq(&mut out, 1);            // TargetRead of 1 byte
            out.push(dst[i]);
            let delta = i as i64 - dst_rel;
            write_vlq(&mut out, (((r - 2) as u64) << 2) | 3);
            write_vlq(&mut out, ((delta.unsigned_abs()) << 1) | (delta < 0) as u64);
            dst_rel = i as i64 + (r - 1) as i64;
            i += r;
            continue;
        }
        if lit_start.is_none() { lit_start = Some(i); }
        i += 1;
    }
    if let Some(s) = lit_start.take() { flush(&mut out, s, n); }
    push_crc_footer(&mut out, src, dst);
    Ok(out)
}

/* -------------------------------------------------------------- dispatch */

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Format { Ips, Ups, Bps }

pub fn detect(patch: &[u8]) -> Option<Format> {
    if patch.starts_with(b"PATCH") { Some(Format::Ips) }
    else if patch.starts_with(b"UPS1") { Some(Format::Ups) }
    else if patch.starts_with(b"BPS1") { Some(Format::Bps) }
    else { None }
}
pub fn apply(src: &[u8], patch: &[u8]) -> Result<Vec<u8>> {
    match detect(patch) {
        Some(Format::Ips) => ips_apply(src, patch),
        Some(Format::Ups) => ups_apply(src, patch),
        Some(Format::Bps) => bps_apply(src, patch),
        None => Err("unknown patch format (expected IPS, UPS or BPS)"),
    }
}
pub fn create(fmt: Format, src: &[u8], dst: &[u8]) -> Result<Vec<u8>> {
    match fmt { Format::Ips => ips_create(src, dst), Format::Ups => ups_create(src, dst), Format::Bps => bps_create(src, dst) }
}

/* ------------------------------------------------- WebAssembly C ABI ----
   JS: ptr = pf_alloc(n); write bytes; call; read pf_out_ptr()/pf_out_len()
   (or pf_err_ptr()/pf_err_len() when the call returned 0); pf_free(ptr, n). */

pub mod text;
pub mod romlab;

#[cfg(any(target_arch = "wasm32", feature = "ffi-check"))]
pub mod ffi {
    use super::*;
    use core::cell::RefCell;
    thread_local! { static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) }; static ERR: RefCell<&'static str> = const { RefCell::new("") }; }

    fn finish(r: Result<Vec<u8>>) -> u32 {
        match r {
            Ok(v) => { OUT.with(|o| *o.borrow_mut() = v); 1 }
            Err(e) => { ERR.with(|x| *x.borrow_mut() = e); OUT.with(|o| o.borrow_mut().clear()); 0 }
        }
    }
    unsafe fn slice<'a>(p: *const u8, n: usize) -> &'a [u8] { if n == 0 { &[] } else { unsafe { core::slice::from_raw_parts(p, n) } } }

    #[no_mangle] pub extern "C" fn pf_alloc(n: usize) -> *mut u8 { let mut v = Vec::<u8>::with_capacity(n.max(1)); let p = v.as_mut_ptr(); core::mem::forget(v); p }
    /// # Safety
    /// `p` must come from `pf_alloc(n)` with the same `n`.
    #[no_mangle] pub unsafe extern "C" fn pf_free(p: *mut u8, n: usize) { unsafe { drop(Vec::from_raw_parts(p, 0, n.max(1))); } }
    #[no_mangle] pub extern "C" fn pf_out_ptr() -> *const u8 { OUT.with(|o| o.borrow().as_ptr()) }
    #[no_mangle] pub extern "C" fn pf_out_len() -> usize { OUT.with(|o| o.borrow().len()) }
    #[no_mangle] pub extern "C" fn pf_err_ptr() -> *const u8 { ERR.with(|e| e.borrow().as_ptr()) }
    #[no_mangle] pub extern "C" fn pf_err_len() -> usize { ERR.with(|e| e.borrow().len()) }
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_crc32(p: *const u8, n: usize) -> u32 { crc32(unsafe { slice(p, n) }) }
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_apply(sp: *const u8, sn: usize, pp: *const u8, pn: usize) -> u32 {
        finish(apply(unsafe { slice(sp, sn) }, unsafe { slice(pp, pn) }))
    }
    /// `fmt`: 0 IPS, 1 UPS, 2 BPS.
    ///
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_create(fmt: u32, sp: *const u8, sn: usize, dp: *const u8, dn: usize) -> u32 {
        let f = match fmt { 0 => Format::Ips, 1 => Format::Ups, _ => Format::Bps };
        finish(create(f, unsafe { slice(sp, sn) }, unsafe { slice(dp, dn) }))
    }
    /// Line diff; output is little-endian u32 pairs `(op, count)`, op 0 = equal, 1 = delete, 2 = insert.
    ///
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_diff(ap: *const u8, an: usize, bp: *const u8, bn: usize) -> u32 {
        let r = text::diff_lines(unsafe { slice(ap, an) }, unsafe { slice(bp, bn) });
        let mut out = Vec::with_capacity(r.len() * 8);
        for (op, n) in r { out.extend_from_slice(&op.to_le_bytes()); out.extend_from_slice(&n.to_le_bytes()); }
        finish(Ok(out))
    }
    /// ROM system id (index into `romlab::SYSTEMS`).
    ///
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_rom_identify(p: *const u8, n: usize) -> u32 { romlab::identify(unsafe { slice(p, n) }) as u32 }
    /// Header fields as "key=value\n" lines.
    ///
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_rom_header(p: *const u8, n: usize, sys: u32) -> u32 {
        let h = romlab::header((sys as usize).min(romlab::SYSTEMS.len() - 1), unsafe { slice(p, n) });
        let mut s = String::new(); for (k, v) in h { s.push_str(k); s.push('='); s.push_str(&v); s.push('\n'); }
        finish(Ok(s.into_bytes()))
    }
    /// Copy of the ROM with its header checksum repaired; returns 2 if bytes changed, 1 if already valid.
    ///
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_rom_fix(p: *const u8, n: usize, sys: u32) -> u32 {
        let mut b = unsafe { slice(p, n) }.to_vec();
        let changed = romlab::fix_checksum((sys as usize).min(romlab::SYSTEMS.len() - 1), &mut b);
        finish(Ok(b)); if changed { 2 } else { 1 }
    }
    /// Text runs as little-endian u32 pairs (offset, length).
    ///
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_rom_strings(p: *const u8, n: usize, min: u32, cap: u32) -> u32 {
        let r = romlab::scan_strings(unsafe { slice(p, n) }, min as usize, cap as usize);
        let mut out = Vec::with_capacity(r.len() * 8); for (o, l) in r { out.extend_from_slice(&o.to_le_bytes()); out.extend_from_slice(&l.to_le_bytes()); }
        finish(Ok(out))
    }
    /// Palette candidate offsets as little-endian u32.
    ///
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_rom_palettes(p: *const u8, n: usize, cap: u32) -> u32 {
        let r = romlab::scan_palettes(unsafe { slice(p, n) }, cap as usize);
        finish(Ok(r.iter().flat_map(|o| o.to_le_bytes()).collect()))
    }
    /// SEARCH block lookup; output is four little-endian u32: strategy, start, end, count (byte offsets).
    ///
    /// # Safety
    /// Pointers and lengths must describe valid regions in linear memory.
    #[no_mangle] pub unsafe extern "C" fn pf_find(hp: *const u8, hn: usize, np: *const u8, nn: usize) -> u32 {
        let f = text::find_block(unsafe { slice(hp, hn) }, unsafe { slice(np, nn) });
        let mut out = Vec::with_capacity(16);
        for v in [f.strategy as u32, f.start as u32, f.end as u32, f.count] { out.extend_from_slice(&v.to_le_bytes()); }
        finish(Ok(out))
    }
}

/* ------------------------------------------------------------------ tests */

#[cfg(test)]
mod tests {
    use super::*;

    struct Rng(u64);
    impl Rng { fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 } }
    fn mutate(src: &[u8], seed: u64, new_len: usize) -> Vec<u8> {
        let mut r = Rng(seed | 1);
        let mut d: Vec<u8> = src.iter().cloned().take(new_len).collect();
        d.resize(new_len, 0);
        for _ in 0..(new_len / 50 + 3) { let p = (r.next() as usize) % new_len.max(1); let l = (r.next() % 40) as usize; for b in &mut d[p..(p + l).min(new_len)] { *b = r.next() as u8; } }
        if new_len > 300 { let p = (r.next() as usize) % (new_len - 200); d[p..p + 120].fill(0xAA); }
        d
    }

    #[test] fn crc_known_answer() { assert_eq!(crc32(b"123456789"), 0xCBF4_3926); assert_eq!(crc32(b""), 0); }
    #[test] fn vlq_roundtrip() {
        for v in [0u64, 1, 127, 128, 129, 16383, 16384, 16511, 16512, 1 << 32, u32::MAX as u64 * 7] {
            let mut b = Vec::new(); write_vlq(&mut b, v);
            assert_eq!(Reader::new(&b).vlq().unwrap(), v, "value {v}");
        }
    }
    #[test] fn roundtrip_all_formats() {
        let mut r = Rng(0x9E37_79B9_7F4A_7C15);
        for case in 0..60 {
            let n = [0usize, 1, 7, 64, 1000, 5000, 70_000][case % 7];
            let src: Vec<u8> = (0..n).map(|_| r.next() as u8).collect();
            for &dn in &[n, n + 33, n.saturating_sub(17)] {
                let dst = mutate(&src, r.next(), dn);
                for f in [Format::Ips, Format::Ups, Format::Bps] {
                    let p = create(f, &src, &dst).unwrap();
                    assert_eq!(apply(&src, &p).unwrap(), dst, "{f:?} case {case} n={n} dn={dn}");
                }
            }
        }
    }
    #[test] fn ips_eof_offset_and_rle() {
        let src = vec![0u8; 0x45_4F50];
        let mut dst = src.clone(); dst[0x45_4F46] = 1; for b in &mut dst[100..200] { *b = 7; }
        let p = ips_create(&src, &dst).unwrap();
        assert_eq!(ips_apply(&src, &p).unwrap(), dst);
    }
    #[test] fn rejects_corruption() {
        let src: Vec<u8> = (0..4096u32).map(|i| (i * 31) as u8).collect();
        let dst = mutate(&src, 42, 4096);
        for f in [Format::Ups, Format::Bps] {
            let mut p = create(f, &src, &dst).unwrap();
            let mid = p.len() / 2; p[mid] ^= 0x55;
            assert!(apply(&src, &p).is_err(), "{f:?} must reject a damaged patch");
            let good = create(f, &src, &dst).unwrap();
            let other = mutate(&src, 7, 4096);
            assert!(apply(&other, &good).is_err(), "{f:?} must reject the wrong source");
        }
        assert!(apply(&src, b"PATCH\x00\x00").is_err());
        assert!(apply(&src, b"nope").is_err());
        assert!(apply(&src, b"BPS1\xff").is_err());
    }
    #[test] fn ups_is_symmetric() {
        let a: Vec<u8> = (0..2000u32).map(|i| (i ^ 0x5A) as u8).collect();
        let b = mutate(&a, 3, 2100);
        let p = ups_create(&a, &b).unwrap();
        assert_eq!(ups_apply(&a, &p).unwrap(), b);
        assert_eq!(ups_apply(&b, &p).unwrap(), a);
    }
    /// Drives the WebAssembly ABI natively (enabled with --features ffi-check).
    #[cfg(feature = "ffi-check")]
    #[test] fn ffi_abi_roundtrip() {
        use super::ffi::*;
        let src: Vec<u8> = (0..3000u32).map(|i| (i * 7) as u8).collect();
        let dst = mutate(&src, 99, 3100);
        unsafe {
            let sp = pf_alloc(src.len()); core::ptr::copy_nonoverlapping(src.as_ptr(), sp, src.len());
            let dp = pf_alloc(dst.len()); core::ptr::copy_nonoverlapping(dst.as_ptr(), dp, dst.len());
            assert_eq!(pf_crc32(sp, src.len()), crc32(&src));
            assert_eq!(pf_create(2, sp, src.len(), dp, dst.len()), 1);
            let patch = core::slice::from_raw_parts(pf_out_ptr(), pf_out_len()).to_vec();
            let pp = pf_alloc(patch.len()); core::ptr::copy_nonoverlapping(patch.as_ptr(), pp, patch.len());
            assert_eq!(pf_apply(sp, src.len(), pp, patch.len()), 1);
            assert_eq!(core::slice::from_raw_parts(pf_out_ptr(), pf_out_len()), &dst[..]);
            assert_eq!(pf_apply(dp, dst.len(), pp, patch.len()), 0);
            let err = core::str::from_utf8(core::slice::from_raw_parts(pf_err_ptr(), pf_err_len())).unwrap();
            assert!(err.contains("different file"), "{err}");
            pf_free(sp, src.len()); pf_free(dp, dst.len()); pf_free(pp, patch.len());
        }
    }
    /// Writes cross-check fixtures consumed by the TypeScript tests.
    #[test] fn write_fixtures() {
        let dir = std::env::var("PF_FIXTURES").unwrap_or_default();
        if dir.is_empty() { return; }
        std::fs::create_dir_all(&dir).unwrap();
        let mut r = Rng(12345);
        for (i, &(n, dn)) in [(5000usize, 5000usize), (5000, 5600), (5000, 4000), (70_000, 70_000), (0, 300)].iter().enumerate() {
            let src: Vec<u8> = (0..n).map(|_| r.next() as u8).collect();
            let dst = mutate(&src, r.next(), dn);
            std::fs::write(format!("{dir}/c{i}.src"), &src).unwrap();
            std::fs::write(format!("{dir}/c{i}.dst"), &dst).unwrap();
            for (f, ext) in [(Format::Ips, "ips"), (Format::Ups, "ups"), (Format::Bps, "bps")] {
                std::fs::write(format!("{dir}/c{i}.{ext}"), create(f, &src, &dst).unwrap()).unwrap();
            }
        }
    }
}
