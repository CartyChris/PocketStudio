// ABI stub for testing the JavaScript glue of pf-core.wasm without Rust.
// Same exports as rust/pf-core: pf_alloc/pf_free/pf_out_ptr/pf_out_len/pf_err_ptr/pf_err_len/pf_crc32/pf_apply/pf_create.
// "create" returns the target bytes; "apply" returns the patch bytes, or fails when the patch ends with 'X'.
typedef unsigned int u32; typedef unsigned char u8; typedef unsigned long usize;
extern unsigned char __heap_base;
static usize heap = 0;
static u8 *out_p = 0; static usize out_n = 0;
static const char *err = "";
static usize slen(const char *s) { usize n = 0; while (s[n]) n++; return n; }
__attribute__((export_name("pf_alloc"))) u8 *pf_alloc(usize n) {
  if (!heap) heap = (usize)&__heap_base;
  usize need = heap + n + 16;
  usize have = __builtin_wasm_memory_size(0) * 65536;
  if (need > have) __builtin_wasm_memory_grow(0, (need - have) / 65536 + 1);
  u8 *p = (u8 *)heap; heap += (n + 15) & ~(usize)15; return p;
}
__attribute__((export_name("pf_free"))) void pf_free(u8 *p, usize n) { (void)p; (void)n; }
__attribute__((export_name("pf_out_ptr"))) u8 *pf_out_ptr(void) { return out_p; }
__attribute__((export_name("pf_out_len"))) usize pf_out_len(void) { return out_n; }
__attribute__((export_name("pf_err_ptr"))) const char *pf_err_ptr(void) { return err; }
__attribute__((export_name("pf_err_len"))) usize pf_err_len(void) { return slen(err); }
__attribute__((export_name("pf_crc32"))) u32 pf_crc32(const u8 *p, usize n) {
  u32 c = 0xFFFFFFFFu;
  for (usize i = 0; i < n; i++) { c ^= p[i]; for (int k = 0; k < 8; k++) c = (c & 1) ? 0xEDB88320u ^ (c >> 1) : c >> 1; }
  return c ^ 0xFFFFFFFFu;
}
static u32 copy_out(const u8 *p, usize n) { out_p = pf_alloc(n); for (usize i = 0; i < n; i++) out_p[i] = p[i]; out_n = n; return 1; }
__attribute__((export_name("pf_create"))) u32 pf_create(u32 f, const u8 *sp, usize sn, const u8 *dp, usize dn) { (void)f; (void)sp; (void)sn; return copy_out(dp, dn); }
__attribute__((export_name("pf_apply"))) u32 pf_apply(const u8 *sp, usize sn, const u8 *pp, usize pn) {
  (void)sp; (void)sn;
  if (pn && pp[pn - 1] == 'X') { err = "stub: rejected patch"; out_n = 0; return 0; }
  return copy_out(pp, pn);
}
// Text tools: pf_diff always reports [(EQ,1),(INS,3)]; pf_find reports a Loose match
// from the first 'Z' byte in the haystack to its end (exercises byte -> UTF-16 offset mapping).
__attribute__((export_name("pf_diff"))) u32 pf_diff(const u8 *ap, usize an, const u8 *bp, usize bn) {
  (void)ap; (void)an; (void)bp; (void)bn;
  static const u8 r[16] = {0,0,0,0, 1,0,0,0, 2,0,0,0, 3,0,0,0};
  return copy_out(r, 16);
}
__attribute__((export_name("pf_find"))) u32 pf_find(const u8 *hp, usize hn, const u8 *np, usize nn) {
  (void)np; (void)nn;
  usize z = 0; while (z < hn && hp[z] != 'Z') z++;
  u8 r[16] = {2,0,0,0, (u8)z,(u8)(z>>8),0,0, (u8)hn,(u8)(hn>>8),0,0, 1,0,0,0};
  return copy_out(r, 16);
}
