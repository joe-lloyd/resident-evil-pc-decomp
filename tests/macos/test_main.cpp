// test_main.cpp - runs every TEST() linked into re1_tests.
//   re1_tests            run all
//   re1_tests <substr>   run the tests whose name contains <substr>
#include "test.h"

#include <string.h>

#include "platform/platform.h"

// The title options menu's platform hooks live in the app's main.cpp, which
// re1_tests does not link. Nothing here opens a window or restarts.
void plat_display_request_apply(void) {}
void plat_request_quit(void) {}
void plat_request_restart(void) {}
BOOL plat_display_desktop_size(int* width, int* height)
{
    if (width)  *width = 0;
    if (height) *height = 0;
    return FALSE;
}

namespace {

struct Entry { const char* name; TestFn fn; };
Entry s_tests[64];
int s_count = 0;
bool s_failed = false;
const char* s_skip = nullptr;

}  // namespace

TestRegistrar::TestRegistrar(const char* name, TestFn fn)
{
    if (s_count < 64) s_tests[s_count++] = { name, fn };
}

void test_fail(const char* file, int line, const char* expr)
{
    s_failed = true;
    printf("    %s:%d: CHECK failed: %s\n", file, line, expr);
}

void test_skip(const char* reason) { s_skip = reason; }
bool test_failed(void) { return s_failed; }

int main(int argc, char** argv)
{
    const char* filter = argc > 1 ? argv[1] : nullptr;
    int failed = 0, run = 0, skipped = 0;
    for (int i = 0; i < s_count; i++) {
        if (filter && !strstr(s_tests[i].name, filter)) continue;
        s_failed = false;
        s_skip = nullptr;
        s_tests[i].fn();
        run++;
        if (s_failed) {
            failed++;
            printf("FAIL %s\n", s_tests[i].name);
        } else if (s_skip) {
            skipped++;
            printf("SKIP %s (%s)\n", s_tests[i].name, s_skip);
        } else {
            printf("PASS %s\n", s_tests[i].name);
        }
        fflush(stdout);
    }
    printf("%d run, %d failed, %d skipped\n", run, failed, skipped);
    return failed == 0 ? 0 : 1;
}
