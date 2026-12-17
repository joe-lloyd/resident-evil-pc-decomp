// process.cpp - macOS process introspection behind platform.h. The macOS
// build otherwise shares the SDL/POSIX backends in src/platform/linux/; these
// four replace the Linux /proc-based versions (src/platform/linux/process.cpp).
#include "../platform.h"

#include <errno.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <mach/mach.h>
#include <mach/mach_vm.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/sysctl.h>
#include <sys/types.h>
#include <unistd.h>

namespace {

BOOL CopyOut(const char* dir, char* out, size_t size)
{
    if (strlen(dir) >= size) return FALSE;
    strcpy(out, dir);
    return TRUE;
}

// "/x/Name.app/Contents/MacOS" -> "/x"; anything else is left alone.
void StripAppBundle(char* dir)
{
    const char* suffix = "/Contents/MacOS";
    size_t n = strlen(dir), s = strlen(suffix);
    if (n <= s || strcmp(dir + n - s, suffix) != 0) return;
    dir[n - s] = '\0';                       // ".../Name.app"
    size_t len = strlen(dir);
    if (len < 4 || strcmp(dir + len - 4, ".app") != 0) {
        strcat(dir, suffix);                 // not a bundle after all
        return;
    }
    char* slash = strrchr(dir, '/');
    if (slash == NULL) return;
    *slash = '\0';                           // the folder holding the .app
}

}  // namespace

// The game folder every relative asset, save and config path is resolved
// against (see platform.h). On macOS that is, in order:
//   1. $RE1_GAME_DIR, so a launcher can point the app at any data folder;
//   2. for a binary inside Name.app/Contents/MacOS, the folder holding the
//      .app - config.ini, USA/, SAVE/ and the mode overlays sit beside it,
//      the same layout as the Windows and Linux packages;
//   3. the executable's own folder.
BOOL plat_exe_dir(char* out, size_t size)
{
    if (out == NULL || size == 0) return FALSE;
    out[0] = '\0';

    const char* env = getenv("RE1_GAME_DIR");
    if (env != NULL && env[0] != '\0') {
        char real[PATH_MAX];
        return CopyOut(realpath(env, real) != NULL ? real : env, out, size);
    }

    char exe[PATH_MAX];
    uint32_t n = sizeof(exe);
    if (_NSGetExecutablePath(exe, &n) != 0) return FALSE;
    char real[PATH_MAX];
    if (realpath(exe, real) == NULL) return FALSE;

    char* slash = strrchr(real, '/');
    if (slash == NULL) return FALSE;
    *slash = '\0';
    StripAppBundle(real);
    return CopyOut(real, out, size);
}

size_t plat_readable_bytes(const void* p)
{
    mach_vm_address_t addr = (mach_vm_address_t)(uintptr_t)p;
    mach_vm_size_t size = 0;
    vm_region_basic_info_data_64_t info;
    mach_msg_type_number_t count = VM_REGION_BASIC_INFO_COUNT_64;
    mach_port_t object = MACH_PORT_NULL;
    kern_return_t kr = mach_vm_region(mach_task_self(), &addr, &size,
                                      VM_REGION_BASIC_INFO_64,
                                      (vm_region_info_t)&info, &count, &object);
    if (kr != KERN_SUCCESS) return 0;
    // mach_vm_region returns the first region at or above the address.
    if (addr > (mach_vm_address_t)(uintptr_t)p) return 0;
    if ((info.protection & VM_PROT_READ) == 0) return 0;
    return (size_t)(addr + size - (mach_vm_address_t)(uintptr_t)p);
}

BOOL plat_is_debugger_present(void)
{
    struct kinfo_proc info;
    memset(&info, 0, sizeof(info));
    int mib[4] = { CTL_KERN, KERN_PROC, KERN_PROC_PID, (int)getpid() };
    size_t len = sizeof(info);
    if (sysctl(mib, 4, &info, &len, NULL, 0) != 0) return FALSE;
    return (info.kp_proc.p_flag & P_TRACED) != 0 ? TRUE : FALSE;
}

// ---------------------------------------------------------------------------
// Task stacks: carved out of guest memory, so a task's locals have guest
// addresses (src/platform/addr32.h). Guards are whole pages, PROT_NONE.
// ---------------------------------------------------------------------------
void* plat_alloc_guarded_stacks(int count, size_t stackSize, size_t guardSize)
{
    const size_t page = (size_t)getpagesize();
    if (stackSize % page != 0 || guardSize % page != 0 || guardSize == 0) {
        fprintf(stderr, "[RE1] task stack %zu / guard %zu are not multiples of the "
                        "%zu-byte page\n", stackSize, guardSize, page);
        return NULL;
    }
    size_t total = (size_t)count * (stackSize + guardSize) + guardSize;
    unsigned char* mem = (unsigned char*)guest_alloc_pages(total, page);
    if (mem == NULL) return NULL;

    // [G0][S0][G1][S1]...[Gcount]
    for (int i = 0; i <= count; i++) {
        unsigned char* guard = mem + (size_t)i * (stackSize + guardSize);
        if (mprotect(guard, guardSize, PROT_NONE) != 0) {
            fprintf(stderr, "[RE1] mprotect(task stack guard) failed: %s\n", strerror(errno));
            return NULL;
        }
    }
    return mem + guardSize;
}
