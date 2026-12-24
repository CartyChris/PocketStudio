//! Text tools for the AI editor: a Myers line diff (review screen, checkpoints)
//! and a block finder for SEARCH/REPLACE edits (exact first, then
//! whitespace-insensitive line matching, as Aider/Cline-style editors do).
//!
//! The TypeScript fallback in lib/wasm/text.ts implements the same algorithms
//! with the same tie-breaking; fixtures written by `write_text_fixtures` keep
//! the two byte-identical.

use std::collections::HashMap;

/// Diff operations, encoded as `(op, count)` runs of whole lines.
pub const EQ: u32 = 0;
pub const DEL: u32 = 1;
pub const INS: u32 = 2;

/// Above this edit distance the middle section is reported as one replace.
pub const MAX_D: usize = 1500;

/// Splits after each '\n', keeping terminators; a trailing partial line counts.
pub fn split_lines(s: &[u8]) -> Vec<&[u8]> {
    let mut out = Vec::new();
    let mut start = 0;
    for (i, &b) in s.iter().enumerate() {
        if b == b'\n' { out.push(&s[start..=i]); start = i + 1; }
    }
    if start < s.len() { out.push(&s[start..]); }
    out
}

fn intern<'a>(lines: &[&'a [u8]], map: &mut HashMap<&'a [u8], u32>) -> Vec<u32> {
    lines.iter().map(|l| { let n = map.len() as u32; *map.entry(l).or_insert(n) }).collect()
}

/// Line diff of `a` -> `b` as `(op, count)` runs. Within each changed region,
/// deletions come before insertions, and adjacent runs never share an op.
pub fn diff_lines(a: &[u8], b: &[u8]) -> Vec<(u32, u32)> {
    let la = split_lines(a);
    let lb = split_lines(b);
    let mut map = HashMap::new();
    let x = intern(&la, &mut map);
    let y = intern(&lb, &mut map);
    diff_ids(&x, &y)
}

pub fn diff_ids(x: &[u32], y: &[u32]) -> Vec<(u32, u32)> {
    let (n, m) = (x.len(), y.len());
    let mut pre = 0;
    while pre < n && pre < m && x[pre] == y[pre] { pre += 1; }
    let mut suf = 0;
    while suf < n - pre && suf < m - pre && x[n - 1 - suf] == y[m - 1 - suf] { suf += 1; }
    let (xs, ys) = (&x[pre..n - suf], &y[pre..m - suf]);
    let mut ops: Vec<u32> = Vec::with_capacity(n + m);
    ops.extend(std::iter::repeat_n(EQ, pre));
    myers(xs, ys, &mut ops);
    ops.extend(std::iter::repeat_n(EQ, suf));
    runs(&ops)
}

/// Classic greedy Myers (forward), storing each round's frontier for backtracking.
fn myers(x: &[u32], y: &[u32], ops: &mut Vec<u32>) {
    let (n, m) = (x.len() as isize, y.len() as isize);
    if n == 0 || m == 0 {
        ops.extend(std::iter::repeat_n(DEL, x.len()));
        ops.extend(std::iter::repeat_n(INS, y.len()));
        return;
    }
    let max = (n + m) as usize;
    let limit = max.min(MAX_D);
    let off = limit as isize + 1;
    let mut v = vec![0isize; 2 * limit + 3];
    // trace[d] keeps only the frontier window round d reads: k in [-d-1, d+1].
    let mut trace: Vec<Vec<isize>> = Vec::new();
    let mut found = None;
    'outer: for d in 0..=limit as isize {
        trace.push(v[(off - d - 1) as usize..=(off + d + 1) as usize].to_vec());
        let mut k = -d;
        while k <= d {
            let i = (k + off) as usize;
            let mut px = if k == -d || (k != d && v[i - 1] < v[i + 1]) { v[i + 1] } else { v[i - 1] + 1 };
            let mut py = px - k;
            while px < n && py < m && x[px as usize] == y[py as usize] { px += 1; py += 1; }
            v[i] = px;
            if px >= n && py >= m { found = Some(d); break 'outer; }
            k += 2;
        }
    }
    let Some(dfound) = found else {
        // Too different: one replace of the whole middle.
        ops.extend(std::iter::repeat_n(DEL, x.len()));
        ops.extend(std::iter::repeat_n(INS, y.len()));
        return;
    };
    // Backtrack from (n, m).
    let mut rev: Vec<u32> = Vec::with_capacity((n + m) as usize);
    let (mut px, mut py) = (n, m);
    let mut d = dfound;
    while d > 0 {
        let vd = &trace[d as usize];
        let k = px - py;
        let at = |kk: isize| vd[(kk + d + 1) as usize];
        let down = k == -d || (k != d && at(k - 1) < at(k + 1));
        let pk = if down { k + 1 } else { k - 1 };
        let sx = at(pk);
        let sy = sx - pk;
        let (mx, my) = if down { (sx, sy + 1) } else { (sx + 1, sy) };
        while px > mx && py > my { rev.push(EQ); px -= 1; py -= 1; }
        rev.push(if down { INS } else { DEL });
        px = sx; py = sy;
        d -= 1;
    }
    while px > 0 && py > 0 { rev.push(EQ); px -= 1; py -= 1; }
    rev.reverse();
    ops.extend(rev);
}

/// Merges ops into runs; inside a changed region, all deletions precede insertions.
fn runs(ops: &[u32]) -> Vec<(u32, u32)> {
    let mut out: Vec<(u32, u32)> = Vec::new();
    let mut i = 0;
    while i < ops.len() {
        if ops[i] == EQ {
            let s = i; while i < ops.len() && ops[i] == EQ { i += 1; }
            out.push((EQ, (i - s) as u32));
        } else {
            let (mut del, mut ins) = (0u32, 0u32);
            while i < ops.len() && ops[i] != EQ { if ops[i] == DEL { del += 1 } else { ins += 1 } i += 1; }
            if del > 0 { out.push((DEL, del)); }
            if ins > 0 { out.push((INS, ins)); }
        }
    }
    out
}

/// How a SEARCH block was located.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Strategy { None = 0, Exact = 1, Loose = 2 }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Found { pub strategy: Strategy, pub start: usize, pub end: usize, pub count: u32 }

const NOT_FOUND: Found = Found { strategy: Strategy::None, start: 0, end: 0, count: 0 };

fn is_ws(b: u8) -> bool { matches!(b, b' ' | b'\t' | b'\r' | b'\n' | 0x0B | 0x0C) }

/// Collapses runs of ASCII whitespace to one space and trims both ends.
pub fn squash(line: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(line.len());
    let mut gap = false;
    for &b in line {
        if is_ws(b) { gap = !out.is_empty(); } else { if gap { out.push(b' '); gap = false; } out.push(b); }
    }
    out
}

/// Finds `needle` in `hay`. Exact substring first (first occurrence, count of
/// non-overlapping matches); otherwise a run of lines equal after `squash`,
/// ignoring blank lines at the needle's edges. Byte offsets; for Loose the range
/// covers whole lines without the final line's terminator.
pub fn find_block(hay: &[u8], needle: &[u8]) -> Found {
    if needle.is_empty() { return NOT_FOUND; }
    if let Some(first) = find(hay, needle, 0) {
        let mut count = 1u32;
        let mut at = first + needle.len();
        while let Some(p) = find(hay, needle, at) { count += 1; at = p + needle.len(); }
        return Found { strategy: Strategy::Exact, start: first, end: first + needle.len(), count };
    }
    let nl: Vec<Vec<u8>> = split_lines(needle).iter().map(|l| squash(l)).collect();
    let (mut s, mut e) = (0, nl.len());
    while s < e && nl[s].is_empty() { s += 1; }
    while e > s && nl[e - 1].is_empty() { e -= 1; }
    let want = &nl[s..e];
    if want.is_empty() { return NOT_FOUND; }
    let hl = split_lines(hay);
    let hs: Vec<Vec<u8>> = hl.iter().map(|l| squash(l)).collect();
    let mut starts = Vec::with_capacity(hl.len() + 1);
    let mut pos = 0; for l in &hl { starts.push(pos); pos += l.len(); } starts.push(pos);
    let mut res = NOT_FOUND;
    if hs.len() >= want.len() {
        for i in 0..=hs.len() - want.len() {
            if hs[i..i + want.len()] == *want {
                if res.count == 0 {
                    let last = hl[i + want.len() - 1];
                    let trim = if last.ends_with(b"\r\n") { 2 } else if last.ends_with(b"\n") { 1 } else { 0 };
                    res = Found { strategy: Strategy::Loose, start: starts[i], end: starts[i + want.len()] - trim, count: 0 };
                }
                res.count += 1;
            }
        }
    }
    res
}

fn find(hay: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.len() > hay.len() || from > hay.len() - needle.len() { return None; }
    let first = needle[0];
    let mut i = from;
    let last = hay.len() - needle.len();
    while i <= last {
        i += hay[i..=last].iter().position(|&b| b == first)?;
        if &hay[i..i + needle.len()] == needle { return Some(i); }
        i += 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn apply(a: &[u8], b: &[u8], r: &[(u32, u32)]) -> Vec<u8> {
        let (la, lb) = (split_lines(a), split_lines(b));
        let (mut i, mut j, mut out) = (0usize, 0usize, Vec::new());
        for &(op, n) in r {
            let n = n as usize;
            match op { EQ => { for k in 0..n { assert_eq!(la[i + k], lb[j + k]); out.extend_from_slice(la[i + k]); } i += n; j += n; }
                       DEL => { i += n; } _ => { for k in 0..n { out.extend_from_slice(lb[j + k]); } j += n; } }
        }
        assert_eq!(i, la.len()); assert_eq!(j, lb.len());
        out
    }
    struct Rng(u64);
    impl Rng { fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 } }
    pub(crate) fn text_case(seed: u64, lines: usize) -> (Vec<u8>, Vec<u8>) {
        let mut r = Rng(seed | 1);
        let words = ["let", "x", "=", "1;", "}", "{", "return", "fn", "  ", "if", "else", "// note", ""];
        let mut a = Vec::new();
        for _ in 0..lines { for _ in 0..(r.next() % 4) { a.extend_from_slice(words[(r.next() % 13) as usize].as_bytes()); a.push(b' '); } a.push(b'\n'); }
        let la: Vec<Vec<u8>> = split_lines(&a).iter().map(|l| l.to_vec()).collect();
        let mut b = Vec::new();
        for l in &la {
            match r.next() % 10 { 0 => {}, 1 => { b.extend_from_slice(b"inserted line\n"); b.extend_from_slice(l); }, 2 => b.extend_from_slice(b"changed\n"), _ => b.extend_from_slice(l) }
        }
        if r.next().is_multiple_of(2) { b.extend_from_slice(b"tail without newline"); }
        (a, b)
    }

    #[test] fn diff_roundtrips_and_is_minimal_on_simple_cases() {
        assert_eq!(diff_lines(b"", b""), vec![]);
        assert_eq!(diff_lines(b"a\nb\nc\n", b"a\nb\nc\n"), vec![(EQ, 3)]);
        assert_eq!(diff_lines(b"a\nb\nc\n", b"a\nX\nc\n"), vec![(EQ, 1), (DEL, 1), (INS, 1), (EQ, 1)]);
        assert_eq!(diff_lines(b"a\nb\n", b"a\nb"), vec![(EQ, 1), (DEL, 1), (INS, 1)]);
        assert_eq!(diff_lines(b"", b"x\ny\n"), vec![(INS, 2)]);
        assert_eq!(diff_lines(b"a\nb\nc\nd\n", b"b\nc\nd\ne\n"), vec![(DEL, 1), (EQ, 3), (INS, 1)]);
        for s in 0..200u64 {
            let (a, b) = text_case(s * 7919 + 1, (s as usize % 60) + 1);
            let r = diff_lines(&a, &b);
            assert_eq!(apply(&a, &b, &r), b, "seed {s}");
            for w in r.windows(2) { assert_ne!(w[0].0, w[1].0); }
        }
    }
    #[test] fn diff_gives_up_gracefully_when_too_different() {
        let a: Vec<u8> = (0..4000).flat_map(|i| format!("a{i}\n").into_bytes()).collect();
        let b: Vec<u8> = (0..4000).flat_map(|i| format!("b{i}\n").into_bytes()).collect();
        assert_eq!(diff_lines(&a, &b), vec![(DEL, 4000), (INS, 4000)]);
    }
    #[test] fn find_exact_then_loose() {
        let hay = b"fn a() {\n    let x = 1;\n    return x;\n}\nfn b() {}\n";
        let f = find_block(hay, b"let x = 1;");
        assert_eq!((f.strategy, f.start, f.count), (Strategy::Exact, 13, 1));
        let f = find_block(hay, b"let   x = 1;\n  return x;\n");
        assert_eq!(f.strategy, Strategy::Loose);
        assert_eq!(&hay[f.start..f.end], b"    let x = 1;\n    return x;");
        assert_eq!(find_block(hay, b"nothing here").strategy, Strategy::None);
        assert_eq!(find_block(b"x\nx\nx\n", b"x\n").count, 3);
        assert_eq!(find_block(b"a\r\n  b\r\nc", b"a\nb\n").end, 6);
        assert_eq!(find_block(hay, b"").strategy, Strategy::None);
        assert_eq!(find_block(hay, b"\n\n  \n").strategy, Strategy::None);
    }
    #[test] fn diff_is_minimal_against_lcs() {
        for s in 0..120u64 {
            let (a, b) = text_case(s * 31 + 5, (s as usize % 25) + 1);
            let (la, lb) = (split_lines(&a), split_lines(&b));
            let mut dp = vec![vec![0usize; lb.len() + 1]; la.len() + 1];
            for i in (0..la.len()).rev() { for j in (0..lb.len()).rev() {
                dp[i][j] = if la[i] == lb[j] { dp[i + 1][j + 1] + 1 } else { dp[i + 1][j].max(dp[i][j + 1]) };
            } }
            let edits: u32 = diff_lines(&a, &b).iter().filter(|r| r.0 != EQ).map(|r| r.1).sum();
            assert_eq!(edits as usize, la.len() + lb.len() - 2 * dp[0][0], "seed {s}");
        }
    }
    /// Writes JSON fixtures for the TypeScript cross-check (PF_FIXTURES=dir).
    #[test] fn write_text_fixtures() {
        let dir = std::env::var("PF_FIXTURES").unwrap_or_default();
        if dir.is_empty() { return; }
        std::fs::create_dir_all(&dir).unwrap();
        let esc = |b: &[u8]| { let s = String::from_utf8(b.to_vec()).unwrap(); let mut o = String::from("\""); for c in s.chars() { match c { '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), '\n' => o.push_str("\\n"), '\r' => o.push_str("\\r"), '\t' => o.push_str("\\t"), c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)), c => o.push(c) } } o.push('"'); o };
        let mut cases = Vec::new();
        let mut r = Rng(777);
        for s in 0..80u64 {
            let (mut a, mut b) = text_case(s * 104_729 + 3, (s as usize % 90) + 1);
            if s % 5 == 0 { a.extend_from_slice("caf\u{e9} \u{1F600}\n\t  indent\r\n".as_bytes()); b.extend_from_slice("caf\u{e9}  \u{1F600}\nindent\n".as_bytes()); }
            let runs: Vec<String> = diff_lines(&a, &b).iter().map(|(o, n)| format!("[{o},{n}]")).collect();
            // Needles: an exact slice, a reindented line run, and a miss.
            let la = split_lines(&a);
            let i = (r.next() as usize) % la.len();
            let j = (i + 1 + (r.next() as usize) % 3).min(la.len());
            let exact: Vec<u8> = la[i..j].concat();
            let loose: Vec<u8> = la[i..j].iter().flat_map(|l| { let mut v = b"   ".to_vec(); v.extend_from_slice(l); v }).collect();
            let mut finds = Vec::new();
            for n in [exact, loose, b"zzz-missing\n".to_vec()] {
                let f = find_block(&a, &n);
                finds.push(format!("{{\"needle\":{},\"r\":[{},{},{},{}]}}", esc(&n), f.strategy as u32, f.start, f.end, f.count));
            }
            cases.push(format!("{{\"a\":{},\"b\":{},\"diff\":[{}],\"find\":[{}]}}", esc(&a), esc(&b), runs.join(","), finds.join(",")));
        }
        std::fs::write(format!("{dir}/text.json"), format!("[{}]", cases.join(",\n"))).unwrap();
    }
}
