#!/usr/bin/env bash
# run_host_checks.sh - every macOS port check that needs no window, in one go.
#
# Usage (repository root): bash tests/macos/run_host_checks.sh <build dir> [base commit]
#
#   1. layouts      tools/macos/compare_layouts.py: no record changes layout
#                   between i386 and arm64 unless it is allowlisted host-only
#   2. i386 code    tools/macos/compare_i386_objects.sh <base>: the 32-bit
#                   builds' objects, before and after (report only)
#   3. app          architecture, minimum macOS, linked libraries, rpath,
#                   embedded SDL2 and a strict code-signature check
#   4. re1_tests    only when the build is for this Mac's architecture;
#                   RE1_TEST_ASSETS / RE1_TEST_SAVE_DIR widen it
#   5. make_kit     packaging never deletes or overwrites existing files;
#                   install_app.sh --update moves the old build aside
#   6. offsets      no pointer arithmetic in the decompiled code adds a 32-bit
#                   unsigned value (it wraps on 32-bit, not on 64-bit)
set -uo pipefail
BUILD="${1:?build dir}"
BASE="${2:-origin/main}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
APP="$BUILD/ResidentEvil.app"
BIN="$APP/Contents/MacOS/ResidentEvil"
failed=0
step() { echo; echo "== $*"; }
bad() { echo "FAIL: $*"; failed=$((failed + 1)); }

step "layouts"
python3 "$ROOT/tools/macos/compare_layouts.py" || bad "record layouts"

step "i386 objects vs $BASE"
bash "$ROOT/tools/macos/compare_i386_objects.sh" "$BASE" || bad "i386 comparison did not run"

step "app"
arch="$(lipo -archs "$BIN")" || bad "no app binary"
echo "architecture: $arch"
otool -l "$BIN" | awk '/LC_BUILD_VERSION/{f=1} f&&/minos/{print "minimum macOS: "$2; exit}'
otool -L "$BIN" | tail -n +2 | awk '{print "links: "$1}'
otool -L "$BIN" | tail -n +2 | awk '{print $1}' | grep -vE '^(/usr/lib/|/System/Library/|@rpath/libSDL2-2\.0\.0\.dylib$)' \
    && bad "links a library outside the system and the embedded SDL2"
rp="$(otool -l "$BIN" | awk '/LC_RPATH/{f=1} f&&/ path /{print $2; f=0}')"
echo "rpath: $rp"
[ "$rp" = "@executable_path/../Frameworks" ] || bad "rpath is not only @executable_path/../Frameworks"
[ "$(lipo -archs "$APP/Contents/Frameworks/libSDL2-2.0.0.dylib")" = "$arch" ] || bad "embedded SDL2 architecture"
codesign --verify --deep --strict "$APP" && echo "signature: valid (ad-hoc)" || bad "code signature"

step "re1_tests"
if [ "$arch" = "$(uname -m)" ]; then
    "$BUILD/re1_tests" || bad "re1_tests"
else
    echo "skipped: built for $arch, this Mac is $(uname -m)"
fi

step "make_kit"
bash "$ROOT/tests/macos/test_make_kit.sh" "$BUILD" || bad "make_kit"
bash "$ROOT/tests/macos/test_install_update.sh" || bad "install --update"

step "pointer offsets"
TUS="$(ls "$ROOT"/src/game/*.cpp "$ROOT"/src/game/entities/*.cpp "$ROOT"/src/game/dc/*.cpp \
       "$ROOT"/src/marni/MarniBits.cpp "$ROOT"/src/marni/PSXTexture.cpp "$ROOT"/src/marni/Marni3DObject.cpp \
       "$ROOT"/src/marni/MarniSystem.cpp "$ROOT"/src/video/VideoPlayback.cpp "$ROOT"/src/Globals.cpp | sed "s|$ROOT/||")"
left="$(cd "$ROOT" && python3 tools/addr32_rewrite.py --dry-run --mode uoffset $TUS | awk '/conversions/{s+=$2} END{print s+0}')"
echo "unsigned 32-bit pointer offsets left: $left"
[ "$left" -eq 0 ] || bad "pointer arithmetic with 32-bit unsigned offsets (run tools/addr32_rewrite.py --mode uoffset)"

echo
[ "$failed" -eq 0 ] && echo "ALL HOST CHECKS PASSED" || echo "$failed CHECK(S) FAILED"
exit "$failed"
