// process.cpp - Linux process introspection behind platform.h: where the
// executable lives, which memory is readable, whether a debugger is attached,
// and the task stacks. Split from platform.cpp so the rest of that file (SDL
// and plain POSIX) is shared with the macOS build, which supplies its own
// versions of these four in src/platform/macos/process.cpp.
#include "../platform.h"

#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

BOOL plat_exe_dir(char* out, size_t size)
{
    if (out == NULL || size == 0) return FALSE;
    out[0] = '\0';

    char exe[PATH_MAX];
    ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
    if (n <= 0) return FALSE;
    exe[n] = '\0';

    char* slash = strrchr(exe, '/');
    if (slash == NULL) return FALSE;
    *slash = '\0';   // drop the file name

    if (strlen(exe) >= size) return FALSE;
    strcpy(out, exe);
    return TRUE;
}

size_t plat_readable_bytes(const void* p)
{
    // Walk /proc/self/maps for the mapping that contains p and report how much
    // of it is readable.
    FILE* f = fopen("/proc/self/maps", "r");
    if (f == NULL) return 0;

    unsigned long addr = (unsigned long)p;
    size_t avail = 0;
    char line[512];
    while (fgets(line, sizeof(line), f) != NULL) {
        unsigned long lo = 0, hi = 0;
        char perms[8] = {0};
        if (sscanf(line, "%lx-%lx %7s", &lo, &hi, perms) != 3) continue;
        if (addr >= lo && addr < hi) {
            if (perms[0] == 'r') avail = (size_t)(hi - addr);
            break;
        }
    }
    fclose(f);
    return avail;
}

BOOL plat_is_debugger_present(void)
{
    // A debugger attached under ptrace shows up as a non-zero TracerPid.
    FILE* f = fopen("/proc/self/status", "r");
    if (f == NULL) return FALSE;

    char line[256];
    BOOL traced = FALSE;
    while (fgets(line, sizeof(line), f) != NULL) {
        if (strncmp(line, "TracerPid:", 10) == 0) {
            traced = (atoi(line + 10) != 0) ? TRUE : FALSE;
            break;
        }
    }
    fclose(f);
    return traced;
}

// ---------------------------------------------------------------------------
// Task stacks
// ---------------------------------------------------------------------------

void* plat_alloc_guarded_stacks(int count, size_t stackSize, size_t guardSize)
{
    size_t total = (size_t)count * (stackSize + guardSize) + guardSize;
    void* mem = mmap(NULL, total, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (mem == MAP_FAILED) return NULL;

    // [G0][S0][G1][S1]...[Gcount]: make every stack usable, leave guards
    // PROT_NONE so an overflow faults immediately.
    for (int i = 0; i < count; i++) {
        unsigned char* slot = (unsigned char*)mem + (size_t)i * (stackSize + guardSize)
                                                     + guardSize;
        if (mprotect(slot, stackSize, PROT_READ | PROT_WRITE) != 0) {
            munmap(mem, total);
            return NULL;
        }
    }
    return (unsigned char*)mem + guardSize;   // skip G0 -> start of S0
}

