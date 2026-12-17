// test_rdt.cpp - every shipped room file relocates into guest addresses that
// stay inside its own buffer (LoadRoomRdt, src/game/RoomInit.cpp).
#include "test.h"

#include "Globals.h"
#include "platform/addr32.h"
#include "platform/platform.h"
#include "system/AssetPath.h"

#include <stdlib.h>
#include <sys/stat.h>

void LoadRoomRdt(void);

static unsigned char s_roomBuffer[0x100000];

static long FileSize(const char* path)
{
    char norm[1024];
    struct stat st;
    if (stat(plat_normalize_path(path, norm, sizeof(norm)), &st) != 0) return -1;
    return (long)st.st_size;
}

// Set RE1_TEST_ASSETS to the folder holding USA/ (an [Assets] Path).
TEST(every_room_file_relocates_inside_its_own_buffer)
{
    const char* assets = getenv("RE1_TEST_ASSETS");
    if (assets == NULL) { test_skip("RE1_TEST_ASSETS not set"); return; }
    SetAssetBase(assets);

    void* savedDest = g_loadDataDestPointer;
    int rooms = 0;
    for (int stage = 0; stage < 7; stage++) {
        for (int room = 0; room < 0x40; room++) {
            for (int variant = 0; variant < 2; variant++) {
                char path[512];
                snprintf(path, sizeof(path), "%sstage%d/room%d%02x%d.rdt",
                         GetAssetRoot(), stage + 1, stage + 1, room, variant);
                long size = FileSize(path);
                if (size <= (long)sizeof(RDT) || size > (long)sizeof(s_roomBuffer)) continue;

                g_stageId = (unsigned char)stage;
                g_roomId = (unsigned char)room;
                g_main_state_flags = variant ? MSF_CHAR_VARIANT : 0;
                g_loadDataDestPointer = s_roomBuffer;
                LoadRoomRdt();
                CHECK(g_RdtPointer == (RDT*)s_roomBuffer);

                const Addr32 lo = ToAddr32(s_roomBuffer);
                const Addr32 hi = lo + (Addr32)size;
                const Ptr32<unsigned char>* field = &g_RdtPointer->cam_switch_zones;
                for (int i = 0; i < (0x94 - 0x48) / 4; i++) {
                    Addr32 a = ToAddr32(field[i]);
                    if (a < lo || a > hi) {
                        printf("    %s: header field 0x%X -> +0x%X outside 0x%lX bytes\n",
                               path, 0x48 + i * 4, a - lo, size);
                        CHECK(a >= lo && a <= hi);
                    }
                }
                const RDT_Camera* cam = (const RDT_Camera*)(g_RdtPointer + 1);
                for (int c = 0; c < g_RdtPointer->cameras_count; c++) {
                    CHECK((Addr32)cam[c].mask_pointer >= lo && (Addr32)cam[c].mask_pointer <= hi);
                }
                for (int e = 0; ((Ptr32<unsigned char>*)g_RoomEventScripts)[e] != NULL; e++) {
                    Addr32 a = ToAddr32(((Ptr32<unsigned char>*)g_RoomEventScripts)[e]);
                    CHECK(a >= lo && a <= hi);
                }
                rooms++;
            }
        }
    }
    g_loadDataDestPointer = savedDest;
    printf("    %d room files relocated\n", rooms);
    CHECK(rooms > 100);
}
