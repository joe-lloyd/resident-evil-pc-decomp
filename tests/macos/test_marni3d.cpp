// test_marni3d.cpp - the 3D object pools the game walks by raw stride keep
// every write inside its own entry on a 64-bit host (src/marni/Marni3DObject.*).
//
// Regression for two failures of the first 64-bit build: CMarniViewport2's
// CreateWork wrote the primitive type over the next 0x38-byte pool entry's
// vtable slot, and a CMarniDirect3DTMD constructor wrote m_initialized into
// the next 0x1594-byte slot.
#include "test.h"

#include "Globals.h"
#include "marni/Marni3DObject.h"
#include "platform/addr32.h"

#include <new>
#include <string.h>

// Two entries of the game's 0x38-byte object list (g_objectListPtrArray),
// with a third as a guard.
static DWORD s_pool[3 * 14];

TEST(viewport_pool_create_work_stays_inside_its_0x38_byte_entry)
{
    MarniViewport2_InitEntry(&s_pool[0]);
    MarniViewport2_InitEntry(&s_pool[14]);
    for (int i = 28; i < 42; i++) s_pool[i] = 0xA5A5A5A5u;
    const DWORD vtable = s_pool[0];
    CHECK(vtable != 0 && s_pool[14] == vtable);

    // Dispatched exactly as TmdAnimation.cpp's triangle setup does: through
    // the entry's own 4-byte vtable slot, `this` = the raw entry.
    void** funcs = (void**)Addr32Ptr(s_pool[0]);
    typedef int (__stdcall *CreateWorkFn)(void*, int, int, int);
    typedef int (__stdcall *ReleaseFn)(void*);
    CHECK(((CreateWorkFn)funcs[1])(&s_pool[0], 3, 2, 3) == 1);

    CHECK_EQ(s_pool[14], vtable);          // the next entry's vtable survives
    for (int i = 28; i < 42; i++) CHECK_EQ(s_pool[i], 0xA5A5A5A5u);
    CHECK_EQ(s_pool[0x24 / 4], 3);         // m_vertexCount at its original offset
    CHECK_EQ(s_pool[0x28 / 4], 2);         // m_listCount
    CHECK_EQ(s_pool[0x2C / 4], 3);         // m_primitiveType
    CHECK(Addr32Ptr(s_pool[1]) != NULL);   // vertex buffer, a guest address
    CHECK(Addr32Ptr(s_pool[2]) != NULL);   // index buffer

    // The second entry still dispatches through its own slot.
    void** funcs2 = (void**)Addr32Ptr(s_pool[14]);
    CHECK(((CreateWorkFn)funcs2[1])(&s_pool[14], 4, 1, 4) == 1);
    CHECK_EQ(s_pool[14 + 0x2C / 4], 4);
    CHECK_EQ(s_pool[0x2C / 4], 3);

    ((ReleaseFn)funcs[0])(&s_pool[0]);
    ((ReleaseFn)funcs2[0])(&s_pool[14]);
}

// Two TMD slots back to back, as in g_tmdObjectBuffer.
alignas(16) static unsigned char s_tmdSlots[2 * 0x1594];

TEST(tmd_slot_construction_stays_inside_its_0x1594_byte_slot)
{
    memset(s_tmdSlots, 0x5C, sizeof(s_tmdSlots));
    CMarniDirect3DTMD* first = new (s_tmdSlots) CMarniDirect3DTMD();
    const DWORD* raw = (const DWORD*)s_tmdSlots;

    CHECK_EQ(raw[0x1590 / 4], 0);          // m_initialized cleared where the game reads it
    CHECK_EQ(raw[0x4C0 / 4], 0);           // m_objectCount
    for (int i = 0x1594; i < (int)sizeof(s_tmdSlots); i++) CHECK_EQ(s_tmdSlots[i], 0x5C);
    // The 16 embedded elements at stride 0x4C carry the viewport vtable.
    const DWORD vtable = raw[0];
    CHECK(vtable != 0);
    CHECK_EQ(raw[15 * 0x4C / 4], vtable);
    first->~CMarniDirect3DTMD();
}
