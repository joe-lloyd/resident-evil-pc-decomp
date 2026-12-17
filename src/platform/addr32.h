// addr32.h - the game's 32-bit address space on a 64-bit host.
//
// The original is a 32-bit program, and the decomp keeps its layouts byte for
// byte: a pointer stored in a struct, an asset file or a save block is a
// 4-byte slot, and much of the game reaches those slots by raw offset
// (`joint + 0x45c`, `*(int*)(entry + 8)`) or relocates them in place
// (`slot += (int)fileBase`). Widening the slots to 8 bytes would move every
// offset behind them. Instead, a 64-bit build keeps the slots 4 bytes wide and
// stores a GUEST ADDRESS in them: the byte offset of the object from the start
// of the running executable image.
//
// Everything a slot can point at lives inside that image: code, static data,
// string literals, and - through guest_alloc() and the guest stacks - every
// buffer and stack frame the game hands out an address to. The mapping is
// linear, H(p + k) == H(p) + k, so the decomp's integer arithmetic on
// "pointers" (offsets, strides, differences, alignment masks) stays correct.
// Guest address 0 is NULL in both directions.
//
// A conversion of an address outside the image is a porting bug, never data:
// it stops the game with the source location instead of truncating.
//
// On a 32-bit build every helper here is the identity cast it replaces, so the
// Windows and Linux x86 binaries are unchanged:
//   (int)ptr          ->  (int)ToAddr32(ptr)
//   (T*)intValue      ->  (T*)Addr32Ptr(intValue)
//   *(T**)(base + n)  ->  *(Ptr32<T>*)(base + n)
//   T* field;         ->  Ptr32<T> field;     (inside a pinned layout)
#pragma once

#include <stddef.h>
#include <stdint.h>

typedef uint32_t Addr32;

#if UINTPTR_MAX == 0xFFFFFFFFu

#define RE1_GUEST64 0

template <class T> using Ptr32 = T*;

#define ToAddr32(p)  ((Addr32)(uintptr_t)(p))
#define Addr32Ptr(a) ((void*)(uintptr_t)(Addr32)(a))

#else  // 64-bit host

#define RE1_GUEST64 1

#if defined(__APPLE__)
// The Mach-O header of the main executable: the lowest address of the image.
// Bound by its linker name so no OS header is needed here.
extern "C" const char re1_guest_image_base[] __asm("__mh_execute_header");
#else
#error "64-bit builds need a guest image base for this platform (see addr32.h)"
#endif

[[noreturn]] void re1_addr32_fault(uintptr_t host, const char* file, int line);

inline uintptr_t re1_guest_base(void)
{
    return (uintptr_t)re1_guest_image_base;
}

inline Addr32 re1_to_addr32(uintptr_t host, const char* file, int line)
{
    if (host == 0) return 0;
    uintptr_t offset = host - re1_guest_base();
    if (offset > 0xFFFFFFFFu) re1_addr32_fault(host, file, line);
    return (Addr32)offset;
}

template <class T>
inline Addr32 re1_to_addr32_ptr(T* p, const char* file, int line)
{
    return re1_to_addr32((uintptr_t)p, file, line);
}

inline void* re1_addr32_ptr(Addr32 a)
{
    return a == 0 ? (void*)0 : (void*)(re1_guest_base() + a);
}

#define ToAddr32(p)  re1_to_addr32_ptr((p), __FILE__, __LINE__)
#define Addr32Ptr(a) re1_addr32_ptr((Addr32)(a))

// A 4-byte pointer slot. Behaves like T* for reads, writes, ->, [], *,
// comparisons and arithmetic; converting it to an unrelated pointer type
// needs an explicit (T*) first, exactly like a real T*.
template <class T>
struct Ptr32 {
    Addr32 addr;

    Ptr32() = default;
    Ptr32(T* p) : addr(ToAddr32(p)) {}

    Ptr32& operator=(T* p) { addr = ToAddr32(p); return *this; }

    operator T*() const { return (T*)re1_addr32_ptr(addr); }
    T* get() const { return (T*)re1_addr32_ptr(addr); }
    // (U*)slot, like (U*)rawPointer: only in an explicit cast.
    template <class U> explicit operator U*() const { return (U*)get(); }
    T* operator->() const { return get(); }

    Ptr32& operator+=(ptrdiff_t n) { addr += (Addr32)(n * (ptrdiff_t)sizeof(T)); return *this; }
    Ptr32& operator-=(ptrdiff_t n) { addr -= (Addr32)(n * (ptrdiff_t)sizeof(T)); return *this; }
    Ptr32& operator++() { return *this += 1; }
    Ptr32& operator--() { return *this -= 1; }
    T* operator++(int) { T* old = get(); *this += 1; return old; }
    T* operator--(int) { T* old = get(); *this -= 1; return old; }
};

template <class T>
inline Addr32 re1_to_addr32_ptr(const Ptr32<T>& p, const char*, int)
{
    return p.addr;
}

#endif  // 64-bit host

static_assert(sizeof(Ptr32<char>) == 4, "a guest pointer slot is 4 bytes");

// ---------------------------------------------------------------------------
// Guest memory: heap blocks the game may store an address of. On a 32-bit
// build every address is already a guest address, so these are the C heap.
// ---------------------------------------------------------------------------
#if RE1_GUEST64
void* guest_alloc(size_t size);
void* guest_calloc(size_t count, size_t size);
void* guest_realloc(void* p, size_t size);
void  guest_free(void* p);
// Zeroed block aligned to `align` (a power of two, at most 16 KB, the arm64
// page size), for stacks and their guard pages. Never freed.
void* guest_alloc_pages(size_t size, size_t align);
// Bytes still unallocated in the guest arena (diagnostics and tests).
size_t guest_free_bytes(void);
#else
#include <stdlib.h>
inline void* guest_alloc(size_t size) { return malloc(size); }
inline void* guest_calloc(size_t count, size_t size) { return calloc(count, size); }
inline void* guest_realloc(void* p, size_t size) { return realloc(p, size); }
inline void  guest_free(void* p) { free(p); }
#endif
