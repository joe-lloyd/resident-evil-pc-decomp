#pragma once
// Rebecca's day: build the REB overlay from her patch (RBP1, made by
// tools/rebecca/patch/make.ts) and the player's own USA tree. The patch holds
// none of Capcom's data: each overlay file is copies out of the player's
// files and bytes of the scenario's own. Every game file it reads and every
// file it writes is checked by SHA-256, so a patch meant for another release
// of the game stops before writing anything.

#include "core/Types.h"

#include <string>

namespace re1 {

struct RebPatchOptions {
    std::string patchFile;  // reb.rbp
    std::string usaDir;     // <target>/USA, only ever read
    std::string rebDir;     // <target>/REB, replaced once every file is built
};

bool applyRebPatch(const RebPatchOptions& opts, const Progress& progress, std::string* error);

}  // namespace re1
