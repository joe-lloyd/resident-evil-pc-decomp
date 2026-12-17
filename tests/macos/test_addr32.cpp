// test_addr32.cpp - guest addresses and the guest heap (src/platform/addr32.h,
// src/platform/macos/guest_memory.cpp).
#include "test.h"

#include "platform/addr32.h"

#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

#include <string>
#include <vector>

static int s_global[16];
static int TakesNothing(void) { return 42; }

TEST(guest_address_round_trips_for_every_kind_of_storage)
{
    static char staticLocal[8];
    const char* literal = "RESIDENT EVIL";
    int (*fn)(void) = TakesNothing;
    int* heap = (int*)malloc(64);
    int* fromNew = new int[4];

    const void* all[] = { s_global, staticLocal, literal, (const void*)fn, heap, fromNew };
    for (const void* p : all) {
        Addr32 a = ToAddr32(p);
        CHECK(a != 0);
        CHECK(Addr32Ptr(a) == p);
        // Linear: the decomp's integer arithmetic on addresses stays exact.
        CHECK_EQ(ToAddr32((const char*)p + 0x7C), a + 0x7C);
    }
    CHECK_EQ(ToAddr32((void*)nullptr), 0);
    CHECK(Addr32Ptr(0) == nullptr);
    CHECK_EQ(((int (*)(void))Addr32Ptr(ToAddr32(fn)))(), 42);

    free(heap);
    delete[] fromNew;
}

#pragma pack(push, 1)
struct PackedSlots {
    unsigned char tag;
    Ptr32<int> p;          // misaligned on purpose, like the decomp's packed records
    Ptr32<int> table[2];
};
#pragma pack(pop)
static_assert(sizeof(PackedSlots) == 13, "Ptr32 slots keep 32-bit layouts");

TEST(ptr32_slot_reads_writes_and_steps_like_a_pointer)
{
    PackedSlots s;
    memset(&s, 0, sizeof(s));
    CHECK(s.p == NULL);

    s.p = &s_global[3];
    s_global[3] = 11;
    s_global[4] = 12;
    CHECK_EQ(*s.p, 11);
    CHECK_EQ(s.p[1], 12);
    CHECK((char*)s.p == (char*)&s_global[3]);

    s.p++;
    CHECK_EQ(*s.p, 12);
    s.p -= 1;
    CHECK(s.p == &s_global[3]);

    // The slot holds the guest address, and raw 4-byte access sees exactly it.
    unsigned int raw;
    memcpy(&raw, (unsigned char*)&s + 1, 4);
    CHECK_EQ(raw, ToAddr32(&s_global[3]));

    // A table of slots indexed by the original 4-byte stride.
    s.table[1] = s_global;
    Ptr32<int>* t = s.table;
    CHECK(*(Ptr32<int>*)((unsigned char*)t + 4) == s_global);
}

TEST(host_address_outside_the_window_stops_with_the_source_line)
{
    int fds[2];
    CHECK(pipe(fds) == 0);
    pid_t pid = fork();
    CHECK(pid >= 0);
    if (pid == 0) {
        dup2(fds[1], 2);
        const char* below = (const char*)re1_guest_base() - 64;
        Addr32 a = ToAddr32(below);
        _exit((int)(a & 0x7F));   // not reached
    }
    close(fds[1]);
    char buf[512] = {};
    ssize_t n = read(fds[0], buf, sizeof(buf) - 1);
    close(fds[0]);
    int status = 0;
    waitpid(pid, &status, 0);
    CHECK(WIFSIGNALED(status) && WTERMSIG(status) == SIGABRT);
    CHECK(n > 0 && strstr(buf, "test_addr32.cpp") != NULL);
}

// A deterministic stream of allocations, reallocations and frees. Every live
// block carries a fill pattern that is checked when it is touched again, so
// overlapping blocks or a broken coalesce show up as corruption.
TEST(guest_heap_keeps_blocks_intact_and_coalesces_back_to_empty)
{
    struct Block { unsigned char* p; size_t n; unsigned char fill; };
    const size_t before = guest_free_bytes();
    std::vector<Block> live;
    live.reserve(512);
    const size_t afterReserve = guest_free_bytes();
    // No free hole is this large, so it comes off the top of the heap; after
    // the stream is freed the top must be back exactly here.
    // The address goes through a volatile integer: clang folds a comparison
    // between a fresh malloc() and an already-freed pointer to false.
    const size_t kSpan = (size_t)64 << 20;
    void* first = malloc(kSpan);
    volatile uintptr_t firstAddr = (uintptr_t)first;
    free(first);

    unsigned int seed = 12345;
    auto next = [&seed]() { seed = seed * 1103515245u + 12345u; return seed >> 8; };
    auto verify = [](const Block& b) {
        for (size_t i = 0; i < b.n; i++) if (b.p[i] != b.fill) return false;
        return true;
    };

    for (int op = 0; op < 20000; op++) {
        unsigned int r = next();
        if (live.size() < 300 && (r % 3 != 0 || live.empty())) {
            size_t n = (r & 1023) == 0 ? (size_t)(1 << 20) : 1 + next() % 40000;
            Block b = { (unsigned char*)malloc(n), n, (unsigned char)next() };
            CHECK(b.p != NULL);
            CHECK(((uintptr_t)b.p & 15) == 0);
            CHECK(Addr32Ptr(ToAddr32(b.p)) == b.p);
            memset(b.p, b.fill, n);
            live.push_back(b);
        } else if (r % 3 == 0 && !live.empty() && (r & 4)) {
            size_t i = next() % live.size();
            Block& b = live[i];
            CHECK(verify(b));
            size_t n = 1 + next() % 60000;
            b.p = (unsigned char*)realloc(b.p, n);
            CHECK(b.p != NULL);
            if (n > b.n) memset(b.p + b.n, b.fill, n - b.n);
            b.n = n;
            CHECK(verify(b));
        } else {
            size_t i = next() % live.size();
            CHECK(verify(live[i]));
            free(live[i].p);
            live[i] = live.back();
            live.pop_back();
        }
    }
    for (const Block& b : live) {
        CHECK(verify(b));
        free(b.p);
    }
    live.clear();
    CHECK_EQ(guest_free_bytes(), afterReserve);
    // Everything merged back into one region: a block larger than any the
    // stream used lands exactly where the stream started.
    void* big = malloc(kSpan);
    volatile uintptr_t bigAddr = (uintptr_t)big;
    CHECK(bigAddr == firstAddr);
    free(big);
    std::vector<Block>().swap(live);
    CHECK_EQ(guest_free_bytes(), before);
}

TEST(memory_from_system_libraries_is_freed_by_its_own_heap)
{
    // strdup and realpath allocate inside libsystem, outside the arena.
    char* dup = strdup("savedat1.dat");
    CHECK(dup != NULL);
    dup = (char*)realloc(dup, 4096);
    CHECK(dup != NULL && strcmp(dup, "savedat1.dat") == 0);
    free(dup);
    char* real = realpath(".", NULL);
    CHECK(real != NULL);
    free(real);
}

TEST(cpp_containers_live_in_the_guest_heap)
{
    const size_t before = guest_free_bytes();
    {
        std::string s(200000, 'x');
        s += s;   // grows through libc++'s out-of-line code
        std::vector<int> v(1 << 18, 7);
        CHECK(guest_free_bytes() + s.size() + v.size() * sizeof(int) <= before);
        CHECK(Addr32Ptr(ToAddr32(s.data())) == s.data());
        CHECK_EQ(v[1000], 7);
    }
    CHECK_EQ(guest_free_bytes(), before);
}
