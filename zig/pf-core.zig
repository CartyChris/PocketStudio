//! pf-core in Zig: the same WebAssembly ABI and byte-identical results as rust/pf-core
//! (ROM patch codecs IPS/UPS/BPS, CRC32, line diff, SEARCH block finder, ROM lab).
//! Built with: python3 -m ziglang build-exe zig/pf-core.zig -target wasm32-freestanding
//!             -fno-entry -rdynamic -O ReleaseSmall -femit-bin=pf-core.wasm   (scripts/build-zig.mjs)
//! Used whenever the Rust WebAssembly build is unavailable (no wasm32 Rust target),
//! and checked against the Rust fixtures by tests/unit/zig.test.mjs.
//! Only `std.heap.wasm_allocator` and `std.mem.eql` are used from std, to stay stable across Zig versions.

const std = @import("std");
const A = std.heap.wasm_allocator;

// ----------------------------------------------------------------- errors

var err_msg: []const u8 = "";
const Fail = error{Fail};
fn fail(msg: []const u8) Fail {
    err_msg = msg;
    return error.Fail;
}

// ------------------------------------------------------- growable buffers

fn List(comptime T: type) type {
    return struct {
        const Self = @This();
        items: []T = &[_]T{},
        cap: usize = 0,
        fn ensure(self: *Self, extra: usize) Fail!void {
            const need = self.items.len + extra;
            if (need <= self.cap) return;
            var c: usize = if (self.cap == 0) 64 else self.cap;
            while (c < need) c *= 2;
            const mem = A.alloc(T, c) catch return fail("out of memory");
            if (self.items.len > 0) @memcpy(mem[0..self.items.len], self.items);
            if (self.cap > 0) A.free(self.items.ptr[0..self.cap]);
            self.items = mem[0..self.items.len];
            self.cap = c;
        }
        fn push(self: *Self, v: T) Fail!void {
            try self.ensure(1);
            self.items.len += 1;
            self.items[self.items.len - 1] = v;
        }
        fn append(self: *Self, s: []const T) Fail!void {
            try self.ensure(s.len);
            const at = self.items.len;
            self.items.len += s.len;
            @memcpy(self.items[at..], s);
        }
        fn pushN(self: *Self, v: T, n: usize) Fail!void {
            try self.ensure(n);
            const at = self.items.len;
            self.items.len += n;
            @memset(self.items[at..], v);
        }
        fn deinit(self: *Self) void {
            if (self.cap > 0) A.free(self.items.ptr[0..self.cap]);
            self.* = .{};
        }
    };
}
const Bytes = List(u8);

// ------------------------------------------------------------------ CRC32

const CRC_TABLE: [256]u32 = blk: {
    @setEvalBranchQuota(10000);
    var t: [256]u32 = undefined;
    for (0..256) |n| {
        var c: u32 = @intCast(n);
        for (0..8) |_| c = if (c & 1 != 0) 0xEDB88320 ^ (c >> 1) else c >> 1;
        t[n] = c;
    }
    break :blk t;
};

fn crc32(d: []const u8) u32 {
    var c: u32 = 0xFFFFFFFF;
    for (d) |b| c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >> 8);
    return c ^ 0xFFFFFFFF;
}

// ------------------------------------------------------- byte reader/writer

const Reader = struct {
    buf: []const u8,
    pos: usize = 0,
    fn byte(r: *Reader) Fail!u8 {
        if (r.pos >= r.buf.len) return fail("patch ends early");
        const b = r.buf[r.pos];
        r.pos += 1;
        return b;
    }
    fn bytes(r: *Reader, n: usize) Fail![]const u8 {
        const end = r.pos +% n;
        if (end < r.pos) return fail("length overflow");
        if (end > r.buf.len) return fail("patch ends early");
        const s = r.buf[r.pos..end];
        r.pos = end;
        return s;
    }
    fn be(r: *Reader, n: usize) Fail!usize {
        var v: usize = 0;
        for (0..n) |_| v = (v << 8) | (try r.byte());
        return v;
    }
    /// beat VLQ: value += (byte & 0x7f) * shift; stop on high bit; shift <<= 7; value += shift.
    fn vlq(r: *Reader) Fail!u64 {
        var data: u64 = 0;
        var shift: u64 = 1;
        while (true) {
            const x = try r.byte();
            const m = @mulWithOverflow(@as(u64, x & 0x7F), shift);
            if (m[1] != 0) return fail("number too large");
            const s1 = @addWithOverflow(data, m[0]);
            if (s1[1] != 0) return fail("number too large");
            data = s1[0];
            if (x & 0x80 != 0) return data;
            shift = shift << 7;
            const s2 = @addWithOverflow(data, shift);
            if (s2[1] != 0) return fail("number too large");
            data = s2[0];
        }
    }
};

fn writeVlq(out: *Bytes, value: u64) Fail!void {
    var v = value;
    while (true) {
        const x: u8 = @intCast(v & 0x7F);
        v >>= 7;
        if (v == 0) return out.push(0x80 | x);
        try out.push(x);
        v -= 1;
    }
}
fn pushU32le(out: *Bytes, v: u32) Fail!void {
    try out.append(&[4]u8{ @truncate(v), @truncate(v >> 8), @truncate(v >> 16), @truncate(v >> 24) });
}
fn pushCrcFooter(out: *Bytes, src: []const u8, dst: []const u8) Fail!void {
    try pushU32le(out, crc32(src));
    try pushU32le(out, crc32(dst));
    try pushU32le(out, crc32(out.items));
}
fn readU32le(b: []const u8) u32 {
    return @as(u32, b[0]) | (@as(u32, b[1]) << 8) | (@as(u32, b[2]) << 16) | (@as(u32, b[3]) << 24);
}
fn startsWith(b: []const u8, p: []const u8) bool {
    return b.len >= p.len and std.mem.eql(u8, b[0..p.len], p);
}

const MAX_OUTPUT: u64 = 512 * 1024 * 1024;

// -------------------------------------------------------------------- IPS

fn ipsApply(src: []const u8, patch: []const u8, out: *Bytes) Fail!void {
    var r = Reader{ .buf = patch };
    if (!std.mem.eql(u8, try r.bytes(5), "PATCH")) return fail("not an IPS patch (missing PATCH header)");
    try out.append(src);
    while (true) {
        const rec = try r.bytes(3);
        if (std.mem.eql(u8, rec, "EOF")) {
            if (patch.len - r.pos >= 3) {
                const n = try r.be(3);
                if (n < out.items.len) out.items.len = n;
            }
            return;
        }
        const offset = (@as(usize, rec[0]) << 16) | (@as(usize, rec[1]) << 8) | rec[2];
        const size = try r.be(2);
        var len = size;
        var rle: ?u8 = null;
        if (size == 0) {
            len = try r.be(2);
            rle = try r.byte();
        }
        const end = offset + len;
        if (end > MAX_OUTPUT) return fail("patch writes past the size limit");
        if (out.items.len < end) try out.pushN(0, end - out.items.len);
        if (rle) |v| @memset(out.items[offset..end], v) else @memcpy(out.items[offset..end], try r.bytes(len));
    }
}

fn ipsCreate(src: []const u8, dst: []const u8, out: *Bytes) Fail!void {
    if (dst.len > 0xFFFFFF + 1) return fail("IPS supports files up to 16 MiB; use BPS");
    try out.append("PATCH");
    const n = dst.len;
    var i: usize = 0;
    while (i < n) {
        if (i < src.len and src[i] == dst[i]) {
            i += 1;
            continue;
        }
        var start = i;
        if (start == 0x454F46) start -= 1;
        var end = i;
        while (end < n and end - start < 0xFFFF) {
            const differs = end >= src.len or src[end] != dst[end];
            if (differs) {
                end += 1;
                continue;
            }
            var k = end;
            while (k < n and k - end < 6 and k < src.len and src[k] == dst[k]) k += 1;
            if (k < n and k - end < 6 and k - start < 0xFFFF) end = k else break;
        }
        const len = end - start;
        const run = dst[start..end];
        var same = len >= 9;
        if (same) {
            for (run) |b| if (b != run[0]) {
                same = false;
                break;
            };
        }
        if (same) {
            try out.append(&[8]u8{ @truncate(start >> 16), @truncate(start >> 8), @truncate(start), 0, 0, @truncate(len >> 8), @truncate(len), run[0] });
        } else {
            try out.append(&[5]u8{ @truncate(start >> 16), @truncate(start >> 8), @truncate(start), @truncate(len >> 8), @truncate(len) });
            try out.append(run);
        }
        i = end;
    }
    try out.append("EOF");
    if (dst.len < src.len) try out.append(&[3]u8{ @truncate(n >> 16), @truncate(n >> 8), @truncate(n) });
}

// -------------------------------------------------------------------- UPS

fn upsApply(src: []const u8, patch: []const u8, out: *Bytes) Fail!void {
    if (patch.len < 4 + 12 or !startsWith(patch, "UPS1")) return fail("not a UPS patch");
    const body_end = patch.len - 12;
    if (readU32le(patch[patch.len - 4 ..]) != crc32(patch[0 .. patch.len - 4])) return fail("UPS patch is corrupt (patch checksum)");
    var r = Reader{ .buf = patch[0..body_end], .pos = 4 };
    const a = try r.vlq();
    const b = try r.vlq();
    const src_crc = crc32(src);
    const rec_a = readU32le(patch[body_end..]);
    const rec_b = readU32le(patch[body_end + 4 ..]);
    var out_len: u64 = 0;
    var expect: u32 = 0;
    if (src.len == a and src_crc == rec_a) {
        out_len = b;
        expect = rec_b;
    } else if (src.len == b and src_crc == rec_b) {
        out_len = a;
        expect = rec_a;
    } else return fail("this patch is for a different file (source checksum mismatch)");
    if (out_len > MAX_OUTPUT) return fail("output too large");
    const ol: usize = @intCast(out_len);
    try out.pushN(0, ol);
    const m = @min(ol, src.len);
    @memcpy(out.items[0..m], src[0..m]);
    var pos: usize = 0;
    while (r.pos < body_end) {
        const step: usize = @truncate(try r.vlq());
        const s = @addWithOverflow(pos, step);
        if (s[1] != 0) return fail("offset overflow");
        pos = s[0];
        while (true) {
            const x = try r.byte();
            if (pos < out.items.len) out.items[pos] ^= x;
            pos += 1;
            if (x == 0) break;
        }
    }
    if (crc32(out.items) != expect) return fail("result checksum mismatch");
}

fn upsCreate(src: []const u8, dst: []const u8, out: *Bytes) Fail!void {
    try out.append("UPS1");
    try writeVlq(out, src.len);
    try writeVlq(out, dst.len);
    const n = @max(src.len, dst.len);
    var i: usize = 0;
    var last: usize = 0;
    while (i < n) {
        if (byteAt(src, i) == byteAt(dst, i)) {
            i += 1;
            continue;
        }
        try writeVlq(out, i - last);
        while (i < n and byteAt(src, i) != byteAt(dst, i)) : (i += 1) try out.push(byteAt(src, i) ^ byteAt(dst, i));
        try out.push(0);
        i += 1;
        last = i;
    }
    try pushCrcFooter(out, src, dst);
}
fn byteAt(b: []const u8, i: usize) u8 {
    return if (i < b.len) b[i] else 0;
}

// -------------------------------------------------------------------- BPS

fn bpsApply(src: []const u8, patch: []const u8, out: *Bytes) Fail!void {
    if (patch.len < 4 + 12 or !startsWith(patch, "BPS1")) return fail("not a BPS patch");
    const body_end = patch.len - 12;
    if (readU32le(patch[patch.len - 4 ..]) != crc32(patch[0 .. patch.len - 4])) return fail("BPS patch is corrupt (patch checksum)");
    if (readU32le(patch[body_end..]) != crc32(src)) return fail("this patch is for a different file (source checksum mismatch)");
    var r = Reader{ .buf = patch[0..body_end], .pos = 4 };
    const src_size = try r.vlq();
    const dst_size = try r.vlq();
    if (src_size != src.len) return fail("source size does not match the patch");
    if (dst_size > MAX_OUTPUT) return fail("output too large");
    const meta: usize = @truncate(try r.vlq());
    _ = try r.bytes(meta);
    try out.ensure(@intCast(dst_size));
    var src_rel: i64 = 0;
    var dst_rel: i64 = 0;
    while (r.pos < body_end) {
        const d = try r.vlq();
        const len64: u64 = (d >> 2) + 1;
        if (@as(u64, out.items.len) + len64 > dst_size) return fail("patch writes past the output size");
        const len: usize = @intCast(len64);
        switch (d & 3) {
            0 => {
                const p = out.items.len;
                if (p + len > src.len) return fail("source read out of range");
                try out.append(src[p .. p + len]);
            },
            1 => try out.append(try r.bytes(len)),
            2 => {
                const v = try r.vlq();
                const mag: i64 = @intCast(v >> 1);
                src_rel += if (v & 1 != 0) -mag else mag;
                if (src_rel < 0) return fail("source copy out of range");
                const s: u64 = @intCast(src_rel);
                if (s + len > src.len) return fail("source copy out of range");
                const su: usize = @intCast(s);
                try out.append(src[su .. su + len]);
                src_rel += @intCast(len);
            },
            else => {
                const v = try r.vlq();
                const mag: i64 = @intCast(v >> 1);
                dst_rel += if (v & 1 != 0) -mag else mag;
                if (dst_rel < 0) return fail("target copy out of range");
                for (0..len) |_| {
                    const at_: u64 = @intCast(dst_rel);
                    if (at_ >= out.items.len) return fail("target copy out of range");
                    try out.push(out.items[@intCast(at_)]);
                    dst_rel += 1;
                }
            },
        }
    }
    if (out.items.len != dst_size) return fail("output size mismatch");
    if (crc32(out.items) != readU32le(patch[body_end + 4 ..])) return fail("result checksum mismatch");
}

fn bpsCreate(src: []const u8, dst: []const u8, out: *Bytes) Fail!void {
    try out.append("BPS1");
    try writeVlq(out, src.len);
    try writeVlq(out, dst.len);
    try writeVlq(out, 0);
    const n = dst.len;
    var i: usize = 0;
    var dst_rel: i64 = 0;
    var lit_start: ?usize = null;
    while (i < n) {
        var m: usize = 0;
        while (i + m < n and i + m < src.len and src[i + m] == dst[i + m]) m += 1;
        if (m >= 4 or (m > 0 and i + m == n)) {
            if (lit_start) |s| {
                try flushLit(out, dst, s, i);
                lit_start = null;
            }
            try writeVlq(out, @as(u64, m - 1) << 2);
            i += m;
            continue;
        }
        var r: usize = 1;
        while (i + r < n and dst[i + r] == dst[i]) r += 1;
        if (r >= 8) {
            if (lit_start) |s| {
                try flushLit(out, dst, s, i);
                lit_start = null;
            }
            try writeVlq(out, 1);
            try out.push(dst[i]);
            const delta: i64 = @as(i64, @intCast(i)) - dst_rel;
            try writeVlq(out, (@as(u64, r - 2) << 2) | 3);
            const mag: u64 = @abs(delta);
            try writeVlq(out, (mag << 1) | @as(u64, if (delta < 0) 1 else 0));
            dst_rel = @as(i64, @intCast(i)) + @as(i64, @intCast(r - 1));
            i += r;
            continue;
        }
        if (lit_start == null) lit_start = i;
        i += 1;
    }
    if (lit_start) |s| try flushLit(out, dst, s, n);
    try pushCrcFooter(out, src, dst);
}
fn flushLit(out: *Bytes, dst: []const u8, from: usize, to: usize) Fail!void {
    if (to > from) {
        try writeVlq(out, (@as(u64, to - from - 1) << 2) | 1);
        try out.append(dst[from..to]);
    }
}

fn applyPatch(src: []const u8, patch: []const u8, out: *Bytes) Fail!void {
    if (startsWith(patch, "PATCH")) return ipsApply(src, patch, out);
    if (startsWith(patch, "UPS1")) return upsApply(src, patch, out);
    if (startsWith(patch, "BPS1")) return bpsApply(src, patch, out);
    return fail("unknown patch format (expected IPS, UPS or BPS)");
}

// ------------------------------------------------------------------ text

const EQ: u32 = 0;
const DEL: u32 = 1;
const INS: u32 = 2;
const MAX_D: usize = 1500;

const Slice = []const u8;
fn splitLines(s: []const u8, out: *List(Slice)) Fail!void {
    var start: usize = 0;
    for (s, 0..) |b, i| if (b == '\n') {
        try out.push(s[start .. i + 1]);
        start = i + 1;
    };
    if (start < s.len) try out.push(s[start..]);
}

/// Open-addressing table mapping line contents to ids, in first-seen order (as Rust's HashMap entry + len).
const Interner = struct {
    keys: []Slice,
    vals: []u32,
    used: []bool,
    n: u32 = 0,
    fn init(cap_hint: usize) Fail!Interner {
        var c: usize = 16;
        while (c < cap_hint * 2) c *= 2;
        const it = Interner{
            .keys = A.alloc(Slice, c) catch return fail("out of memory"),
            .vals = A.alloc(u32, c) catch return fail("out of memory"),
            .used = A.alloc(bool, c) catch return fail("out of memory"),
        };
        @memset(it.used, false);
        return it;
    }
    fn deinit(self: *Interner) void {
        A.free(self.keys);
        A.free(self.vals);
        A.free(self.used);
    }
    fn id(self: *Interner, key: Slice) u32 {
        var h: u32 = 2166136261;
        for (key) |b| h = (h ^ b) *% 16777619;
        const mask = self.keys.len - 1;
        var i: usize = h & mask;
        while (self.used[i]) : (i = (i + 1) & mask) if (std.mem.eql(u8, self.keys[i], key)) return self.vals[i];
        self.used[i] = true;
        self.keys[i] = key;
        self.vals[i] = self.n;
        self.n += 1;
        return self.vals[i];
    }
};

fn diffLines(a: []const u8, b: []const u8, out: *List(u32)) Fail!void {
    var la = List(Slice){};
    defer la.deinit();
    var lb = List(Slice){};
    defer lb.deinit();
    try splitLines(a, &la);
    try splitLines(b, &lb);
    var map = try Interner.init(la.items.len + lb.items.len);
    defer map.deinit();
    var x = List(u32){};
    defer x.deinit();
    var y = List(u32){};
    defer y.deinit();
    for (la.items) |l| try x.push(map.id(l));
    for (lb.items) |l| try y.push(map.id(l));
    try diffIds(x.items, y.items, out);
}

fn diffIds(x: []const u32, y: []const u32, out: *List(u32)) Fail!void {
    const n = x.len;
    const m = y.len;
    var pre: usize = 0;
    while (pre < n and pre < m and x[pre] == y[pre]) pre += 1;
    var suf: usize = 0;
    while (suf < n - pre and suf < m - pre and x[n - 1 - suf] == y[m - 1 - suf]) suf += 1;
    var ops = List(u32){};
    defer ops.deinit();
    try ops.pushN(EQ, pre);
    try myers(x[pre .. n - suf], y[pre .. m - suf], &ops);
    try ops.pushN(EQ, suf);
    // Runs: inside a changed region all deletions precede insertions.
    var i: usize = 0;
    const o = ops.items;
    while (i < o.len) {
        if (o[i] == EQ) {
            const s = i;
            while (i < o.len and o[i] == EQ) i += 1;
            try out.append(&[2]u32{ EQ, @intCast(i - s) });
        } else {
            var del: u32 = 0;
            var ins: u32 = 0;
            while (i < o.len and o[i] != EQ) : (i += 1) {
                if (o[i] == DEL) del += 1 else ins += 1;
            }
            if (del > 0) try out.append(&[2]u32{ DEL, del });
            if (ins > 0) try out.append(&[2]u32{ INS, ins });
        }
    }
}

fn myers(x: []const u32, y: []const u32, ops: *List(u32)) Fail!void {
    const n: isize = @intCast(x.len);
    const m: isize = @intCast(y.len);
    if (n == 0 or m == 0) {
        try ops.pushN(DEL, x.len);
        try ops.pushN(INS, y.len);
        return;
    }
    const max: usize = @intCast(n + m);
    const limit: usize = @min(max, MAX_D);
    const off: isize = @as(isize, @intCast(limit)) + 1;
    const v = A.alloc(isize, 2 * limit + 3) catch return fail("out of memory");
    defer A.free(v);
    @memset(v, 0);
    // trace[d] keeps the frontier window round d reads: k in [-d-1, d+1] (2d+3 values), stored back to back.
    var trace = List(isize){};
    defer trace.deinit();
    var found: ?isize = null;
    var d: isize = 0;
    outer: while (d <= @as(isize, @intCast(limit))) : (d += 1) {
        try trace.append(v[@intCast(off - d - 1) .. @as(usize, @intCast(off + d + 1)) + 1]);
        var k: isize = -d;
        while (k <= d) : (k += 2) {
            const i: usize = @intCast(k + off);
            var px: isize = if (k == -d or (k != d and v[i - 1] < v[i + 1])) v[i + 1] else v[i - 1] + 1;
            var py: isize = px - k;
            while (px < n and py < m and x[@intCast(px)] == y[@intCast(py)]) {
                px += 1;
                py += 1;
            }
            v[i] = px;
            if (px >= n and py >= m) {
                found = d;
                break :outer;
            }
        }
    }
    const dfound = found orelse {
        try ops.pushN(DEL, x.len);
        try ops.pushN(INS, y.len);
        return;
    };
    var rev = List(u32){};
    defer rev.deinit();
    var px: isize = n;
    var py: isize = m;
    d = dfound;
    while (d > 0) : (d -= 1) {
        // Window for round d starts after rounds 0..d-1, which hold sum(2j+3) = d*d + 2d values.
        const base: usize = @intCast(d * d + 2 * d);
        const vd = trace.items[base .. base + @as(usize, @intCast(2 * d + 3))];
        const k = px - py;
        const down = k == -d or (k != d and vd[@intCast(k - 1 + d + 1)] < vd[@intCast(k + 1 + d + 1)]);
        const pk = if (down) k + 1 else k - 1;
        const sx = vd[@intCast(pk + d + 1)];
        const sy = sx - pk;
        const mx = if (down) sx else sx + 1;
        const my = if (down) sy + 1 else sy;
        while (px > mx and py > my) {
            try rev.push(EQ);
            px -= 1;
            py -= 1;
        }
        try rev.push(if (down) INS else DEL);
        px = sx;
        py = sy;
    }
    while (px > 0 and py > 0) {
        try rev.push(EQ);
        px -= 1;
        py -= 1;
    }
    var j = rev.items.len;
    while (j > 0) {
        j -= 1;
        try ops.push(rev.items[j]);
    }
}

fn isWs(b: u8) bool {
    return b == ' ' or b == '\t' or b == '\r' or b == '\n' or b == 0x0B or b == 0x0C;
}
fn squash(line: []const u8, out: *Bytes) Fail!void {
    var gap = false;
    for (line) |b| {
        if (isWs(b)) {
            gap = out.items.len > 0;
        } else {
            if (gap) {
                try out.push(' ');
                gap = false;
            }
            try out.push(b);
        }
    }
}
fn find(hay: []const u8, needle: []const u8, from: usize) ?usize {
    if (needle.len > hay.len or from > hay.len - needle.len) return null;
    const last = hay.len - needle.len;
    var i = from;
    while (i <= last) : (i += 1) {
        if (hay[i] != needle[0]) continue;
        if (std.mem.eql(u8, hay[i .. i + needle.len], needle)) return i;
    }
    return null;
}

const Found = struct { strategy: u32 = 0, start: usize = 0, end: usize = 0, count: u32 = 0 };

fn findBlock(hay: []const u8, needle: []const u8) Fail!Found {
    if (needle.len == 0) return .{};
    if (find(hay, needle, 0)) |first| {
        var count: u32 = 1;
        var at_ = first + needle.len;
        while (find(hay, needle, at_)) |p| {
            count += 1;
            at_ = p + needle.len;
        }
        return .{ .strategy = 1, .start = first, .end = first + needle.len, .count = count };
    }
    var nlines = List(Slice){};
    defer nlines.deinit();
    try splitLines(needle, &nlines);
    var nsq = List(Bytes){};
    defer {
        for (nsq.items) |*b| b.deinit();
        nsq.deinit();
    }
    for (nlines.items) |l| {
        var b = Bytes{};
        try squash(l, &b);
        try nsq.push(b);
    }
    var s: usize = 0;
    var e: usize = nsq.items.len;
    while (s < e and nsq.items[s].items.len == 0) s += 1;
    while (e > s and nsq.items[e - 1].items.len == 0) e -= 1;
    const want = nsq.items[s..e];
    if (want.len == 0) return .{};
    var hl = List(Slice){};
    defer hl.deinit();
    try splitLines(hay, &hl);
    var hs = List(Bytes){};
    defer {
        for (hs.items) |*b| b.deinit();
        hs.deinit();
    }
    for (hl.items) |l| {
        var b = Bytes{};
        try squash(l, &b);
        try hs.push(b);
    }
    var starts = List(usize){};
    defer starts.deinit();
    var pos: usize = 0;
    for (hl.items) |l| {
        try starts.push(pos);
        pos += l.len;
    }
    try starts.push(pos);
    var res = Found{};
    if (hs.items.len >= want.len) {
        var i: usize = 0;
        while (i <= hs.items.len - want.len) : (i += 1) {
            var same = true;
            for (want, 0..) |w, k| if (!std.mem.eql(u8, hs.items[i + k].items, w.items)) {
                same = false;
                break;
            };
            if (!same) continue;
            if (res.count == 0) {
                const last = hl.items[i + want.len - 1];
                const trim: usize = if (last.len >= 2 and last[last.len - 2] == '\r' and last[last.len - 1] == '\n') 2 else if (last.len >= 1 and last[last.len - 1] == '\n') 1 else 0;
                res = .{ .strategy = 2, .start = starts.items[i], .end = starts.items[i + want.len] - trim, .count = 0 };
            }
            res.count += 1;
        }
    }
    return res;
}

// ---------------------------------------------------------------- ROM lab

const SYSTEMS = [_][]const u8{ "unknown", "nes", "gb", "gba", "nds", "n64", "snes", "segaMD", "sega32x", "segaMS", "segaGG", "lynx", "atari7800", "psx", "psp", "segaSaturn", "segaCD", "3do", "3ds", "gc", "wii", "ps2" };
fn sysIndex(id: []const u8) u32 {
    for (SYSTEMS, 0..) |s, i| if (std.mem.eql(u8, s, id)) return @intCast(i);
    return 0;
}
fn has(b: []const u8, off: usize, pat: []const u8) bool {
    return b.len >= off + pat.len and std.mem.eql(u8, b[off .. off + pat.len], pat);
}
fn be32(b: []const u8, o: usize) u32 {
    return (@as(u32, b[o]) << 24) | (@as(u32, b[o + 1]) << 16) | (@as(u32, b[o + 2]) << 8) | b[o + 3];
}
fn le16(b: []const u8, o: usize) u16 {
    return @as(u16, b[o]) | (@as(u16, b[o + 1]) << 8);
}

fn snesHeader(b: []const u8) ?usize {
    const copier: usize = if (b.len % 1024 == 512) 512 else 0;
    for ([_]usize{ 0x7FC0, 0xFFC0, 0x40FFC0 }) |base| {
        const h = copier + base;
        if (b.len < h + 0x20) continue;
        const comp = le16(b, h + 0x1C);
        const sum = le16(b, h + 0x1E);
        const mode = b[h + 0x15];
        var title_ok = true;
        for (b[h .. h + 21]) |c| if (c < 0x20 or c >= 0x7F) {
            title_ok = false;
            break;
        };
        if (((comp ^ sum) == 0xFFFF and (mode & 0xE0) == 0x20) or (title_ok and (mode & 0xE0) == 0x20 and b[h + 0x17] >= 0x07 and b[h + 0x17] <= 0x0D)) return h;
    }
    return null;
}

fn sector(b: []const u8, n: usize) ?usize {
    if (has(b, 0, &[_]u8{ 0, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0 })) {
        const mode: u8 = if (b.len > 15) b[15] else 1;
        const o = n * 2352 + @as(usize, if (mode == 2) 24 else 16);
        return if (b.len >= o + 2048) o else null;
    }
    const o = n * 2048;
    return if (b.len >= o + 2048) o else null;
}

fn identify(b: []const u8) u32 {
    if (has(b, 0, "NES\x1A")) return sysIndex("nes");
    if (has(b, 0, "LYNX")) return sysIndex("lynx");
    if (has(b, 1, "ATARI7800")) return sysIndex("atari7800");
    if (b.len >= 4) {
        const m = be32(b, 0);
        if (m == 0x80371240 or m == 0x37804012 or m == 0x40123780) return sysIndex("n64");
    }
    if (b.len >= 0xC0 and b[0xB2] == 0x96 and b[3] == 0xEA) return sysIndex("gba");
    if (b.len >= 0x200 and has(b, 0x15C, &[_]u8{ 0x56, 0xCF })) return sysIndex("nds");
    if (has(b, 0x100, "NCSD") or has(b, 0x100, "NCCH")) return sysIndex("3ds");
    if (has(b, 0x104, &[_]u8{ 0xCE, 0xED, 0x66, 0x66 })) return sysIndex("gb");
    if (has(b, 0x1C, &[_]u8{ 0xC2, 0x33, 0x9F, 0x3D })) return sysIndex("gc");
    if (has(b, 0x18, &[_]u8{ 0x5D, 0x1C, 0x9E, 0xA3 })) return sysIndex("wii");
    if (has(b, 0x100, "SEGA 32X")) return sysIndex("sega32x");
    if (has(b, 0x100, "SEGA") or has(b, 0x101, "SEGA")) return sysIndex("segaMD");
    for ([_]usize{ 0x7FF0, 0x3FF0, 0x1FF0 }) |o| {
        if (has(b, o, "TMR SEGA")) {
            const region: u8 = if (b.len > o + 0xF) b[o + 0xF] >> 4 else 0;
            return sysIndex(if (region >= 5 and region <= 7) "segaGG" else "segaMS");
        }
    }
    for ([_]usize{ 0, 0x10 }) |o| {
        if (has(b, o, "SEGA SEGASATURN")) return sysIndex("segaSaturn");
        if (has(b, o, "SEGADISCSYSTEM") or has(b, o, "SEGABOOTDISC")) return sysIndex("segaCD");
    }
    if (has(b, 0, &[_]u8{ 0x01, 0x5A, 0x5A, 0x5A, 0x5A, 0x5A, 0x01 })) return sysIndex("3do");
    if (sector(b, 16)) |pvd| {
        if (has(b, pvd + 1, "CD001")) {
            if (has(b, pvd + 8, "PSP GAME")) return sysIndex("psp");
            if (has(b, pvd + 8, "PLAYSTATION")) {
                const s0 = sector(b, 0);
                return sysIndex(if (b.len > 900 * 1024 * 1024 and s0 != null and s0.? == 0) "ps2" else "psx");
            }
        }
    }
    if (snesHeader(b) != null) return sysIndex("snes");
    return 0;
}

fn crc16(d: []const u8) u16 {
    var c: u16 = 0xFFFF;
    for (d) |b| {
        c ^= b;
        for (0..8) |_| c = if (c & 1 != 0) (c >> 1) ^ 0xA001 else c >> 1;
    }
    return c;
}

fn snesSum(rom: []const u8) u16 {
    const n = rom.len;
    if (n == 0) return 0;
    var p: usize = 1;
    while (p * 2 <= n) p *= 2;
    var s: u32 = 0;
    for (rom[0..p]) |v| s +%= v;
    if (n > p) {
        const rest = rom[p..];
        var sub: u32 = 0;
        for (rest) |v| sub +%= v;
        const reps: u32 = @intCast(p / @max(rest.len, 1));
        s +%= sub *% reps;
    }
    return @truncate(s);
}

/// Repairs the header checksum in place; true if any byte changed.
fn fixChecksum(sys: u32, b: []u8) bool {
    const name = SYSTEMS[sys];
    var before: [4]u8 = undefined;
    var lo: usize = 0;
    var hi: usize = 0;
    var snes_h: usize = 0;
    if (std.mem.eql(u8, name, "gba") and b.len >= 0xC0) {
        lo = 0xBD;
        hi = 0xBE;
    } else if (std.mem.eql(u8, name, "gb") and b.len >= 0x150) {
        lo = 0x14D;
        hi = 0x150;
    } else if (std.mem.eql(u8, name, "nds") and b.len >= 0x160) {
        lo = 0x15E;
        hi = 0x160;
    } else if (std.mem.eql(u8, name, "segaMD") and b.len >= 0x200) {
        lo = 0x18E;
        hi = 0x190;
    } else if (std.mem.eql(u8, name, "snes")) {
        snes_h = snesHeader(b) orelse return false;
        lo = snes_h + 0x1C;
        hi = snes_h + 0x20;
    } else return false;
    const width = hi - lo;
    @memcpy(before[0..width], b[lo..hi]);
    if (std.mem.eql(u8, name, "gba")) {
        var s: u8 = 0;
        for (b[0xA0..0xBD]) |x| s +%= x;
        b[0xBD] = 0 -% (s +% 0x19);
    } else if (std.mem.eql(u8, name, "gb")) {
        var x: u8 = 0;
        for (b[0x134..0x14D]) |v| x = x -% v -% 1;
        b[0x14D] = x;
        var g: u16 = 0;
        for (b, 0..) |v, i| if (i != 0x14E and i != 0x14F) {
            g +%= v;
        };
        b[0x14E] = @truncate(g >> 8);
        b[0x14F] = @truncate(g);
    } else if (std.mem.eql(u8, name, "nds")) {
        const c = crc16(b[0..0x15E]);
        b[0x15E] = @truncate(c);
        b[0x15F] = @truncate(c >> 8);
    } else if (std.mem.eql(u8, name, "segaMD")) {
        var s: u16 = 0;
        var i: usize = 0x200;
        while (i + 1 < b.len) : (i += 2) s +%= (@as(u16, b[i]) << 8) | b[i + 1];
        b[0x18E] = @truncate(s >> 8);
        b[0x18F] = @truncate(s);
    } else {
        const h = snes_h;
        const copier: usize = if (b.len % 1024 == 512) 512 else 0;
        b[h + 0x1C] = 0xFF;
        b[h + 0x1D] = 0xFF;
        b[h + 0x1E] = 0;
        b[h + 0x1F] = 0;
        const sum = snesSum(b[copier..]);
        const comp = ~sum;
        b[h + 0x1C] = @truncate(comp);
        b[h + 0x1D] = @truncate(comp >> 8);
        b[h + 0x1E] = @truncate(sum);
        b[h + 0x1F] = @truncate(sum >> 8);
        // Rust re-reads the header position after writing; the values keep comp ^ sum == 0xFFFF, so it is unchanged.
        const h2 = snesHeader(b) orelse h;
        return !std.mem.eql(u8, before[0..4], b[h2 + 0x1C .. h2 + 0x20]);
    }
    return !std.mem.eql(u8, before[0..width], b[lo..hi]);
}

fn n64Order(b: []const u8) []const u8 {
    if (b.len < 4) return "z64";
    return switch (be32(b, 0)) {
        0x37804012 => "v64",
        0x40123780 => "n64",
        else => "z64",
    };
}
fn n64ToZ64(b: []u8) void {
    const o = n64Order(b);
    if (std.mem.eql(u8, o, "v64")) {
        var i: usize = 0;
        while (i + 2 <= b.len) : (i += 2) std.mem.swap(u8, &b[i], &b[i + 1]);
    } else if (std.mem.eql(u8, o, "n64")) {
        var i: usize = 0;
        while (i + 4 <= b.len) : (i += 4) {
            std.mem.swap(u8, &b[i], &b[i + 3]);
            std.mem.swap(u8, &b[i + 1], &b[i + 2]);
        }
    }
}

/// Appends a byte as Rust's `c as char` would encode it in a String (Latin-1 to UTF-8).
fn pushChar(out: *Bytes, c: u8) Fail!void {
    if (c < 0x80) return out.push(c);
    try out.push(0xC0 | (c >> 6));
    try out.push(0x80 | (c & 0x3F));
}
fn pushDec(out: *Bytes, value: usize) Fail!void {
    var buf: [20]u8 = undefined;
    var i: usize = buf.len;
    var v = value;
    while (true) {
        i -= 1;
        buf[i] = @intCast('0' + v % 10);
        v /= 10;
        if (v == 0) break;
    }
    try out.append(buf[i..]);
}
/// key=value line where the value is printable ASCII of b[o..o+n] (others as spaces), trimmed.
fn kvTxt(out: *Bytes, key: []const u8, b: []const u8, o: usize, n: usize) Fail!void {
    try out.append(key);
    try out.push('=');
    if (b.len >= o + n) {
        var s = o;
        var e = o + n;
        const pr = struct {
            fn ch(c: u8) u8 {
                return if (c >= 0x20 and c < 0x7F) c else ' ';
            }
        };
        while (s < e and pr.ch(b[s]) == ' ') s += 1;
        while (e > s and pr.ch(b[e - 1]) == ' ') e -= 1;
        for (b[s..e]) |c| try out.push(pr.ch(c));
    }
    try out.push('\n');
}
fn kvHex(out: *Bytes, key: []const u8, b: []const u8, o: usize, n: usize) Fail!void {
    try out.append(key);
    try out.push('=');
    if (b.len >= o + n) {
        const digits = "0123456789ABCDEF";
        for (b[o .. o + n]) |x| try out.append(&[2]u8{ digits[x >> 4], digits[x & 15] });
    }
    try out.push('\n');
}
fn kvDecAt(out: *Bytes, key: []const u8, b: []const u8, o: usize) Fail!void {
    try out.append(key);
    try out.push('=');
    if (o < b.len) try pushDec(out, b[o]);
    try out.push('\n');
}

fn header(sys: u32, b: []const u8, out: *Bytes) Fail!void {
    const name = SYSTEMS[sys];
    if (std.mem.eql(u8, name, "gba")) {
        try kvTxt(out, "title", b, 0xA0, 12);
        try kvTxt(out, "code", b, 0xAC, 4);
        try kvTxt(out, "maker", b, 0xB0, 2);
        try kvDecAt(out, "version", b, 0xBC);
    } else if (std.mem.eql(u8, name, "nds")) {
        try kvTxt(out, "title", b, 0, 12);
        try kvTxt(out, "code", b, 0x0C, 4);
        try kvTxt(out, "maker", b, 0x10, 2);
        try kvHex(out, "unitcode", b, 0x12, 1);
    } else if (std.mem.eql(u8, name, "gb")) {
        try kvTxt(out, "title", b, 0x134, 11);
        try kvHex(out, "cgb", b, 0x143, 1);
        try kvHex(out, "cart", b, 0x147, 1);
        try kvHex(out, "romsize", b, 0x148, 1);
    } else if (std.mem.eql(u8, name, "n64")) {
        var z: [0x40]u8 = undefined;
        const zl = @min(b.len, 0x40);
        @memcpy(z[0..zl], b[0..zl]);
        n64ToZ64(z[0..zl]);
        if (zl >= 0x34) try kvTxt(out, "title", z[0..zl], 0x20, 0x14) else try out.append("title=\n");
        try out.append("code=");
        if (zl >= 0x40) for (z[0x3B..0x3F]) |c| try pushChar(out, c);
        try out.push('\n');
        try out.append("order=");
        try out.append(n64Order(b));
        try out.push('\n');
    } else if (std.mem.eql(u8, name, "nes")) {
        try kvDecAt(out, "prg16k", b, 4);
        try kvDecAt(out, "chr8k", b, 5);
        try out.append("mapper=");
        if (b.len > 7) try pushDec(out, (b[6] >> 4) | (b[7] & 0xF0));
        try out.push('\n');
    } else if (std.mem.eql(u8, name, "snes")) {
        if (snesHeader(b)) |h| {
            try kvTxt(out, "title", b, h, 21);
            try kvHex(out, "map", b, h + 0x15, 1);
            try kvHex(out, "region", b, h + 0x19, 1);
        }
    } else if (std.mem.eql(u8, name, "segaMD") or std.mem.eql(u8, name, "sega32x")) {
        try kvTxt(out, "title", b, 0x150, 48);
        try kvTxt(out, "serial", b, 0x180, 14);
        try kvTxt(out, "region", b, 0x1F0, 3);
    } else if (std.mem.eql(u8, name, "psx") or std.mem.eql(u8, name, "psp") or std.mem.eql(u8, name, "ps2")) {
        if (sector(b, 16)) |p| try kvTxt(out, "volume", b, p + 40, 32);
    }
    try out.append("size=");
    try pushDec(out, b.len);
    try out.push('\n');
}

fn isAlpha(c: u8) bool {
    return (c >= 'a' and c <= 'z') or (c >= 'A' and c <= 'Z');
}
fn scanStrings(b: []const u8, min_in: usize, cap: usize, out: *Bytes) Fail!void {
    const min = @max(min_in, 3);
    var count: usize = 0;
    var start: ?usize = null;
    var i: usize = 0;
    while (i <= b.len) : (i += 1) {
        const printable = i < b.len and b[i] >= 0x20 and b[i] <= 0x7E;
        if (printable and start == null) {
            start = i;
        } else if (!printable and start != null) {
            const s = start.?;
            const run = b[s..i];
            if (run.len >= min) {
                var letters = false;
                var k: usize = 0;
                while (k + 1 < run.len) : (k += 1) if (isAlpha(run[k]) and isAlpha(run[k + 1])) {
                    letters = true;
                    break;
                };
                var all_same = true;
                for (run) |c| if (c != run[0]) {
                    all_same = false;
                    break;
                };
                if (letters and !all_same) {
                    try pushU32le(out, @intCast(s));
                    try pushU32le(out, @intCast(run.len));
                    count += 1;
                    if (count >= cap) return;
                }
            }
            start = null;
        }
    }
}

fn scanPalettes(b: []const u8, cap: usize, out: *Bytes) Fail!void {
    var count: usize = 0;
    var i: usize = 0;
    while (i + 32 <= b.len) {
        var ok = true;
        var seen: [16]u16 = undefined;
        var distinct: usize = 0;
        var bright: usize = 0;
        for (0..16) |k| {
            const c = le16(b, i + k * 2);
            if (c & 0x8000 != 0) {
                ok = false;
                break;
            }
            var dup = false;
            for (seen[0..distinct]) |s| if (s == c) {
                dup = true;
                break;
            };
            if (!dup) {
                seen[distinct] = c;
                distinct += 1;
            }
            const r = c & 31;
            const g = (c >> 5) & 31;
            const bl = (c >> 10) & 31;
            if (r + g + bl >= 24) bright += 1;
        }
        if (ok and distinct >= 6 and bright >= 4) {
            try pushU32le(out, @intCast(i));
            count += 1;
            if (count >= cap) break;
            i += 32;
        } else i += 2;
    }
}

// ------------------------------------------------- WebAssembly C ABI ----
// JS: ptr = pf_alloc(n); write bytes; call; read pf_out_ptr()/pf_out_len()
// (or pf_err_ptr()/pf_err_len() when the call returned 0); pf_free(ptr, n).

var out_buf = Bytes{};

fn slice(p: [*]const u8, n: usize) []const u8 {
    return if (n == 0) &[_]u8{} else p[0..n];
}
fn begin() *Bytes {
    out_buf.items.len = 0;
    return &out_buf;
}
fn finish(r: Fail!void) u32 {
    r catch {
        out_buf.items.len = 0;
        return 0;
    };
    return 1;
}

/// Which implementation this is (the Rust build has no such export): 2 = Zig.
export fn pf_engine() u32 {
    return 2;
}
export fn pf_alloc(n: usize) ?[*]u8 {
    const mem = A.alloc(u8, @max(n, 1)) catch return null;
    return mem.ptr;
}
export fn pf_free(p: [*]u8, n: usize) void {
    A.free(p[0..@max(n, 1)]);
}
export fn pf_out_ptr() [*]const u8 {
    return out_buf.items.ptr;
}
export fn pf_out_len() usize {
    return out_buf.items.len;
}
export fn pf_err_ptr() [*]const u8 {
    return err_msg.ptr;
}
export fn pf_err_len() usize {
    return err_msg.len;
}
export fn pf_crc32(p: [*]const u8, n: usize) u32 {
    return crc32(slice(p, n));
}
export fn pf_apply(sp: [*]const u8, sn: usize, pp: [*]const u8, pn: usize) u32 {
    return finish(applyPatch(slice(sp, sn), slice(pp, pn), begin()));
}
/// fmt: 0 IPS, 1 UPS, 2 BPS.
export fn pf_create(fmt: u32, sp: [*]const u8, sn: usize, dp: [*]const u8, dn: usize) u32 {
    const s = slice(sp, sn);
    const d = slice(dp, dn);
    const out = begin();
    return finish(switch (fmt) {
        0 => ipsCreate(s, d, out),
        1 => upsCreate(s, d, out),
        else => bpsCreate(s, d, out),
    });
}
/// Line diff; little-endian u32 pairs (op, count): 0 equal, 1 delete, 2 insert.
export fn pf_diff(ap: [*]const u8, an: usize, bp: [*]const u8, bn: usize) u32 {
    const out = begin();
    var runs = List(u32){};
    defer runs.deinit();
    return finish(blk: {
        diffLines(slice(ap, an), slice(bp, bn), &runs) catch |e| break :blk e;
        for (runs.items) |v| pushU32le(out, v) catch |e| break :blk e;
        break :blk {};
    });
}
export fn pf_rom_identify(p: [*]const u8, n: usize) u32 {
    return identify(slice(p, n));
}
export fn pf_rom_header(p: [*]const u8, n: usize, sys: u32) u32 {
    return finish(header(@min(sys, SYSTEMS.len - 1), slice(p, n), begin()));
}
/// Copy of the ROM with its header checksum repaired; 2 if bytes changed, 1 if already valid.
export fn pf_rom_fix(p: [*]const u8, n: usize, sys: u32) u32 {
    const out = begin();
    if (finish(out.append(slice(p, n))) == 0) return 0;
    return if (fixChecksum(@min(sys, SYSTEMS.len - 1), out.items)) 2 else 1;
}
export fn pf_rom_strings(p: [*]const u8, n: usize, min: u32, cap: u32) u32 {
    return finish(scanStrings(slice(p, n), min, cap, begin()));
}
export fn pf_rom_palettes(p: [*]const u8, n: usize, cap: u32) u32 {
    return finish(scanPalettes(slice(p, n), cap, begin()));
}
/// SEARCH block lookup: four little-endian u32: strategy, start, end, count.
export fn pf_find(hp: [*]const u8, hn: usize, np: [*]const u8, nn: usize) u32 {
    const out = begin();
    return finish(blk: {
        const f = findBlock(slice(hp, hn), slice(np, nn)) catch |e| break :blk e;
        for ([_]u32{ f.strategy, @intCast(f.start), @intCast(f.end), f.count }) |v| pushU32le(out, v) catch |e| break :blk e;
        break :blk {};
    });
}
