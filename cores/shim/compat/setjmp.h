/* WebAssembly here has no non-local jumps. Cores use longjmp only for CPU faults (a 68000 address error), which stop the
   machine with a clear message instead. */
#ifndef PC_SETJMP_H
#define PC_SETJMP_H
typedef int jmp_buf[1];
#ifdef __cplusplus
extern "C" [[noreturn]] void pc_fault(const char *what, int code);
#else
_Noreturn void pc_fault(const char *what, int code);
#endif
#define setjmp(b) ((void)(b), 0)
#define longjmp(b, v) pc_fault("cpu fault", (v))
#endif
