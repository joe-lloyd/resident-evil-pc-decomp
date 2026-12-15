#pragma once
// SHA-256 (FIPS 180-4), for checking the game files a patch reads and the
// files it writes. Kept Qt-free.

#include <array>
#include <cstddef>
#include <cstdint>

namespace re1 {

using Sha256Digest = std::array<uint8_t, 32>;

Sha256Digest sha256(const uint8_t* data, size_t size);

}  // namespace re1
