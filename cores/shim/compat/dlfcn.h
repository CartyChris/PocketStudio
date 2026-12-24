/* No dynamic libraries inside a WebAssembly core. */
#pragma once
#define RTLD_NOW 0
#define RTLD_LAZY 0
#define RTLD_LOCAL 0
#define RTLD_GLOBAL 0
static inline void *dlopen(const char *p, int f) { (void)p; (void)f; return 0; }
static inline void *dlsym(void *h, const char *n) { (void)h; (void)n; return 0; }
static inline int dlclose(void *h) { (void)h; return 0; }
static inline const char *dlerror(void) { return 0; }                 /* callers treat any text as a failure */
