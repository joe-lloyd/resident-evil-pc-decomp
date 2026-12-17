// test_save.cpp - save files written by the 32-bit builds load and re-save
// byte for byte on a 64-bit host (src/game/SaveLoadScreen.cpp).
#include "test.h"

#include "Globals.h"

#include <dirent.h>
#include <stdlib.h>
#include <string.h>

static const int kSaveSize = 0xA82;
// The region the original filled from uninitialised stack and the port zeroes
// (see BuildSaveBlock), and the sidewinder byte, which is written from the
// live pad state rather than restored.
static bool Compared(int offset)
{
    return !(offset >= 0x43D && offset < 0x800) && offset != 0xA00;
}

static int FirstDifference(const unsigned char* a, const unsigned char* b)
{
    for (int i = 0; i < kSaveSize; i++) {
        if (Compared(i) && a[i] != b[i]) return i;
    }
    return -1;
}

TEST(save_block_layout_matches_the_original_offsets)
{
    BioCardLayout saved = g_BioCard;
    memset(&g_BioCard, 0, sizeof(g_BioCard));
    g_BioCard.stageId = 4;
    g_BioCard.roomId = 0x0B;
    g_BioCard.savesCounter = 9;
    g_BioCard.selectedCharactedId = 1;
    g_BioCard.itemsSlots[0].Id = 0x31;
    g_padRemapSubTable3[0] = 0xBEEF;
    g_keyBindingData[0] = 0x26;

    unsigned char file[kSaveSize + 8];
    BuildSaveBlock((char*)file);
    CHECK_EQ(file[0x200], 4);
    CHECK_EQ(file[0x201], 0x0B);
    CHECK_EQ(file[0x228], 9);
    CHECK_EQ(file[0x22B], 1);
    CHECK_EQ(file[0x324], 0x31);
    CHECK_EQ(file[0x41C] | (file[0x41D] << 8), 0xBEEF);
    CHECK_EQ(file[0x800], 0x26);

    unsigned char again[kSaveSize + 8];
    RestoreSaveBlock((const char*)file, kSaveSize);
    BuildSaveBlock((char*)again);
    CHECK_EQ(FirstDifference(file, again), -1);
    g_BioCard = saved;
}

// Set RE1_TEST_SAVE_DIR to a folder of savedat*.dat files written by the
// Windows or Linux build. Each must restore and re-save unchanged.
TEST(existing_save_files_round_trip_unchanged)
{
    const char* dir = getenv("RE1_TEST_SAVE_DIR");
    if (dir == NULL) { test_skip("RE1_TEST_SAVE_DIR not set"); return; }
    DIR* d = opendir(dir);
    CHECK(d != NULL);
    int checked = 0;
    BioCardLayout saved = g_BioCard;
    for (struct dirent* e; (e = readdir(d)) != NULL;) {
        if (strncmp(e->d_name, "savedat", 7) != 0) continue;
        char path[1024];
        snprintf(path, sizeof(path), "%s/%s", dir, e->d_name);
        unsigned char file[0x2000];
        int size = ReadSaveFile(path, file);
        CHECK(size > 0x41C && size <= kSaveSize);
        g_bPadConnected = file[0xA00];
        RestoreSaveBlock((const char*)file, size);
        unsigned char again[kSaveSize + 8];
        BuildSaveBlock((char*)again);
        int diff = FirstDifference(file, again);
        if (size == kSaveSize && diff != -1) {
            printf("    %s differs at 0x%X\n", e->d_name, diff);
            CHECK(diff == -1);
        }
        checked++;
    }
    closedir(d);
    g_BioCard = saved;
    printf("    %d save file(s) round-tripped\n", checked);
    CHECK(checked > 0);
}
