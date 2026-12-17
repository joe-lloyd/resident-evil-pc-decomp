// guest_memory.cpp - the heap behind 32-bit guest addresses (macOS, 64-bit).
//
// A guest address is an offset from the start of the executable image
// (src/platform/addr32.h), so every buffer the game may store the address of
// has to live inside the image. This file provides that memory:
//
//   * s_arena, a zero-fill section of the image. Nothing is committed until a
//     page is touched, so its size costs address space, not RAM.
//   * a general-purpose allocator over it (guest_alloc/free/realloc), and
//     guest_alloc_pages for page-aligned blocks such as task stacks.
//   * malloc/calloc/realloc/free and the global operator new/delete for the
//     code linked into this executable. The game's own heap use - loaders,
//     Marni objects, decoded textures, std:: containers in port code - lands
//     in the arena without auditing each call site.
//
// System libraries (SDL, ffmpeg, libc internals such as strdup) keep their
// own malloc: two-level namespace binds their calls to libsystem. A pointer
// they allocate and this program frees is recognised by address and handed
// back to the malloc zone that owns it, and the same holds for realloc.
#include "../addr32.h"

#if !RE1_GUEST64
#error "guest_memory.cpp is only part of 64-bit builds"
#endif

#include <malloc/malloc.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include <atomic>
#include <new>

namespace {

// 1 GB of address space. The original ran in a few megabytes; the port's
// decoded textures, movie frames and containers are what need the headroom.
const size_t kArenaSize = (size_t)1 << 30;
const size_t kPage = 16384;     // arm64 macOS page size; a multiple of 4 KB
const size_t kAlign = 16;

alignas(16384) unsigned char s_arena[kArenaSize];

// ---------------------------------------------------------------------------
// Allocator: boundary-tagged blocks, segregated free lists, a bump top.
//
// Every block starts with a 16-byte header: its total size (header included,
// a multiple of 16) with bit 0 = in use, and the total size of the block just
// before it in memory. A free block's payload holds its free-list links.
// ---------------------------------------------------------------------------
struct Header {
    size_t sizeUsed;
    size_t prevSize;
};

struct FreeBlock {
    Header hdr;
    FreeBlock* next;
    FreeBlock* prev;
};

const size_t kHeader = sizeof(Header);
const size_t kMinBlock = sizeof(FreeBlock) + (kAlign - sizeof(FreeBlock) % kAlign) % kAlign;
const int kBins = 64;

FreeBlock* s_bins[kBins];
unsigned char* s_top = NULL;          // first byte never handed out
unsigned char* s_lastBlock = NULL;    // header of the block ending at s_top
size_t s_freeBytes = kArenaSize;
std::atomic_flag s_lock = ATOMIC_FLAG_INIT;
bool s_exhaustedReported = false;

struct Lock {
    Lock() { while (s_lock.test_and_set(std::memory_order_acquire)) { } }
    ~Lock() { s_lock.clear(std::memory_order_release); }
};

inline unsigned char* ArenaBegin() { return s_arena; }
inline unsigned char* ArenaEnd() { return s_arena + kArenaSize; }

inline bool InArena(const void* p)
{
    return (const unsigned char*)p >= ArenaBegin() && (const unsigned char*)p < ArenaEnd();
}

inline size_t BlockSize(const Header* h) { return h->sizeUsed & ~(size_t)1; }
inline bool BlockUsed(const Header* h) { return (h->sizeUsed & 1) != 0; }

inline Header* NextHeader(Header* h)
{
    unsigned char* n = (unsigned char*)h + BlockSize(h);
    return n < s_top ? (Header*)n : NULL;
}

inline Header* PrevHeader(Header* h)
{
    if ((unsigned char*)h == ArenaBegin() || h->prevSize == 0) return NULL;
    return (Header*)((unsigned char*)h - h->prevSize);
}

int BinFor(size_t size)
{
    int b = 0;
    while (b < kBins - 1 && ((size_t)2 << b) <= size) b++;
    return b;
}

void BinInsert(FreeBlock* f)
{
    int b = BinFor(BlockSize(&f->hdr));
    f->prev = NULL;
    f->next = s_bins[b];
    if (f->next) f->next->prev = f;
    s_bins[b] = f;
}

void BinRemove(FreeBlock* f)
{
    if (f->prev) f->prev->next = f->next;
    else s_bins[BinFor(BlockSize(&f->hdr))] = f->next;
    if (f->next) f->next->prev = f->prev;
}

void SetSize(Header* h, size_t size, bool used)
{
    h->sizeUsed = size | (used ? 1 : 0);
    Header* n = NextHeader(h);
    if (n) n->prevSize = size;
}

size_t RoundRequest(size_t n)
{
    size_t total = n + kHeader;
    total = (total + kAlign - 1) & ~(kAlign - 1);
    return total < kMinBlock ? kMinBlock : total;
}

// Carve `total` bytes off the bump top, or NULL when the arena is full.
Header* TakeFromTop(size_t total)
{
    if (s_top == NULL) s_top = ArenaBegin();
    if ((size_t)(ArenaEnd() - s_top) < total) return NULL;
    Header* h = (Header*)s_top;
    h->prevSize = s_lastBlock ? BlockSize((Header*)s_lastBlock) : 0;
    s_top += total;
    h->sizeUsed = total | 1;
    s_lastBlock = (unsigned char*)h;
    return h;
}

// Split the tail off a block that is larger than needed.
void SplitTail(Header* h, size_t total)
{
    size_t have = BlockSize(h);
    if (have - total < kMinBlock) return;
    Header* rest = (Header*)((unsigned char*)h + total);
    rest->prevSize = total;
    h->sizeUsed = total | (h->sizeUsed & 1);
    SetSize(rest, have - total, false);
    if (s_lastBlock == (unsigned char*)h) s_lastBlock = (unsigned char*)rest;
    BinInsert((FreeBlock*)rest);
}

Header* TakeFromBins(size_t total)
{
    for (int b = BinFor(total); b < kBins; b++) {
        for (FreeBlock* f = s_bins[b]; f != NULL; f = f->next) {
            if (BlockSize(&f->hdr) >= total) {
                BinRemove(f);
                f->hdr.sizeUsed |= 1;
                SplitTail(&f->hdr, total);
                return &f->hdr;
            }
        }
    }
    return NULL;
}

void* Allocate(size_t n)
{
    if (n > kArenaSize) return NULL;
    size_t total = RoundRequest(n);
    Lock lock;
    Header* h = TakeFromBins(total);
    if (h == NULL) h = TakeFromTop(total);
    if (h == NULL) return NULL;
    s_freeBytes -= BlockSize(h);
    return (unsigned char*)h + kHeader;
}

void Release(void* p)
{
    Header* h = (Header*)((unsigned char*)p - kHeader);
    Lock lock;
    if (!BlockUsed(h)) {
        fprintf(stderr, "[RE1] guest heap: double free of %p\n", p);
        abort();
    }
    s_freeBytes += BlockSize(h);
    h->sizeUsed &= ~(size_t)1;

    Header* n = NextHeader(h);
    if (n && !BlockUsed(n)) {
        BinRemove((FreeBlock*)n);
        if (s_lastBlock == (unsigned char*)n) s_lastBlock = (unsigned char*)h;
        SetSize(h, BlockSize(h) + BlockSize(n), false);
    }
    Header* pv = PrevHeader(h);
    if (pv && !BlockUsed(pv)) {
        BinRemove((FreeBlock*)pv);
        if (s_lastBlock == (unsigned char*)h) s_lastBlock = (unsigned char*)pv;
        SetSize(pv, BlockSize(pv) + BlockSize(h), false);
        h = pv;
    }
    if ((unsigned char*)h + BlockSize(h) == s_top) {
        // Give the last block back to the bump top.
        s_top = (unsigned char*)h;
        s_lastBlock = (unsigned char*)PrevHeader(h);
        return;
    }
    BinInsert((FreeBlock*)h);
}

size_t UsableSize(const void* p)
{
    const Header* h = (const Header*)((const unsigned char*)p - kHeader);
    return BlockSize(h) - kHeader;
}

// ---------------------------------------------------------------------------
// The system heap, for memory that did not come from the arena.
// ---------------------------------------------------------------------------
void* SystemMalloc(size_t n) { return malloc_zone_malloc(malloc_default_zone(), n); }

void SystemFree(void* p)
{
    malloc_zone_t* zone = malloc_zone_from_ptr(p);
    if (zone != NULL) {
        malloc_zone_free(zone, p);
    } else {
        fprintf(stderr, "[RE1] free of %p, which no heap owns - ignored\n", p);
    }
}

void* SystemRealloc(void* p, size_t n)
{
    malloc_zone_t* zone = malloc_zone_from_ptr(p);
    if (zone == NULL) zone = malloc_default_zone();
    return malloc_zone_realloc(zone, p, n);
}

void ReportExhausted(size_t n)
{
    if (s_exhaustedReported) return;
    s_exhaustedReported = true;
    fprintf(stderr, "[RE1] guest heap full (%zu bytes requested); falling back to the "
                    "system heap. Storing such a block's address will stop the game.\n", n);
}

}  // namespace

// ---------------------------------------------------------------------------
// Public guest-memory API (addr32.h)
// ---------------------------------------------------------------------------
void* guest_alloc(size_t size)
{
    return Allocate(size == 0 ? 1 : size);
}

void* guest_calloc(size_t count, size_t size)
{
    if (size != 0 && count > (size_t)-1 / size) return NULL;
    size_t n = count * size;
    void* p = guest_alloc(n);
    if (p) memset(p, 0, n);
    return p;
}

void guest_free(void* p)
{
    if (p == NULL) return;
    if (InArena(p)) Release(p);
    else SystemFree(p);
}

void* guest_realloc(void* p, size_t size)
{
    if (p == NULL) return guest_alloc(size);
    if (!InArena(p)) return SystemRealloc(p, size);
    if (size == 0) size = 1;
    size_t have = UsableSize(p);
    if (size <= have) return p;
    void* q = guest_alloc(size);
    if (q == NULL) return NULL;
    memcpy(q, p, have);
    Release(p);
    return q;
}

void* guest_alloc_pages(size_t size, size_t align)
{
    if (align < kAlign || align > kPage || (align & (align - 1)) != 0) return NULL;
    size = (size + kPage - 1) & ~(kPage - 1);
    Lock lock;
    if (s_top == NULL) s_top = ArenaBegin();
    // The payload must land on `align`: pad the top with a free block first.
    uintptr_t payload = (uintptr_t)s_top + kHeader;
    uintptr_t aligned = (payload + align - 1) & ~(uintptr_t)(align - 1);
    size_t gap = aligned - payload;
    if (gap != 0 && gap < kMinBlock) gap += align;
    if (gap != 0) {
        Header* pad = TakeFromTop(gap);
        if (pad == NULL) return NULL;
        pad->sizeUsed &= ~(size_t)1;
        BinInsert((FreeBlock*)pad);
    }
    Header* h = TakeFromTop(size + kHeader);
    if (h == NULL) return NULL;
    s_freeBytes -= BlockSize(h);
    unsigned char* p = (unsigned char*)h + kHeader;
    memset(p, 0, size);
    return p;
}

size_t guest_free_bytes(void)
{
    Lock lock;
    return s_freeBytes;
}

// A guest address conversion of a pointer outside the image is a porting bug.
[[noreturn]] void re1_addr32_fault(uintptr_t host, const char* file, int line)
{
    fprintf(stderr,
            "[RE1] FATAL: %s:%d stored host address %p in a 32-bit guest slot; it is "
            "outside the game image [%p, +4 GB). Report this line.\n",
            file, line, (void*)host, (void*)re1_guest_base());
    abort();
}

// ---------------------------------------------------------------------------
// The C heap for code in this executable.
// ---------------------------------------------------------------------------
extern "C" {

void* malloc(size_t n)
{
    void* p = guest_alloc(n);
    if (p != NULL) return p;
    ReportExhausted(n);
    return SystemMalloc(n);
}

void* calloc(size_t count, size_t size)
{
    void* p = guest_calloc(count, size);
    if (p != NULL) return p;
    ReportExhausted(count * size);
    return malloc_zone_calloc(malloc_default_zone(), count, size);
}

void* realloc(void* p, size_t n)
{
    void* q = guest_realloc(p, n);
    if (q != NULL || n == 0) return q;
    if (p != NULL && InArena(p)) {
        // The arena could not grow it: move it to the system heap.
        void* s = SystemMalloc(n);
        if (s == NULL) return NULL;
        memcpy(s, p, UsableSize(p));
        Release(p);
        ReportExhausted(n);
        return s;
    }
    return q;
}

void free(void* p)
{
    guest_free(p);
}

}  // extern "C"

// ---------------------------------------------------------------------------
// Global operator new/delete for this executable.
// ---------------------------------------------------------------------------
namespace {

void* NewOrThrow(size_t n)
{
    void* p = malloc(n == 0 ? 1 : n);
    if (p == NULL) throw std::bad_alloc();
    return p;
}

void* AlignedNew(size_t n, size_t align)
{
    if (align <= kAlign) return malloc(n == 0 ? 1 : n);
    unsigned char* raw = (unsigned char*)malloc(n + align + sizeof(void*));
    if (raw == NULL) return NULL;
    uintptr_t a = ((uintptr_t)raw + sizeof(void*) + align - 1) & ~(uintptr_t)(align - 1);
    ((void**)a)[-1] = raw;
    return (void*)a;
}

void AlignedDelete(void* p, size_t align)
{
    if (p == NULL) return;
    if (align <= kAlign) free(p);
    else free(((void**)p)[-1]);
}

}  // namespace

void* operator new(size_t n) { return NewOrThrow(n); }
void* operator new[](size_t n) { return NewOrThrow(n); }
void* operator new(size_t n, const std::nothrow_t&) noexcept { return malloc(n == 0 ? 1 : n); }
void* operator new[](size_t n, const std::nothrow_t&) noexcept { return malloc(n == 0 ? 1 : n); }
void operator delete(void* p) noexcept { free(p); }
void operator delete[](void* p) noexcept { free(p); }
void operator delete(void* p, size_t) noexcept { free(p); }
void operator delete[](void* p, size_t) noexcept { free(p); }
void operator delete(void* p, const std::nothrow_t&) noexcept { free(p); }
void operator delete[](void* p, const std::nothrow_t&) noexcept { free(p); }

void* operator new(size_t n, std::align_val_t a)
{
    void* p = AlignedNew(n, (size_t)a);
    if (p == NULL) throw std::bad_alloc();
    return p;
}
void* operator new[](size_t n, std::align_val_t a)
{
    void* p = AlignedNew(n, (size_t)a);
    if (p == NULL) throw std::bad_alloc();
    return p;
}
void operator delete(void* p, std::align_val_t a) noexcept { AlignedDelete(p, (size_t)a); }
void operator delete[](void* p, std::align_val_t a) noexcept { AlignedDelete(p, (size_t)a); }
void operator delete(void* p, size_t, std::align_val_t a) noexcept { AlignedDelete(p, (size_t)a); }
void operator delete[](void* p, size_t, std::align_val_t a) noexcept { AlignedDelete(p, (size_t)a); }
