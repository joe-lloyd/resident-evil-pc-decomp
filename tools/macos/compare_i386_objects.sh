#!/usr/bin/env bash
# compare_i386_objects.sh - prove a change leaves the 32-bit builds' code alone.
#
# Compiles every shared translation unit for i386 at -O2, once from <base>
# (a commit) and once from the working tree, and compares the objects byte for
# byte. The 64-bit port's helpers (src/platform/addr32.h) are identity casts on
# 32-bit, so a port-only change compiles to identical objects. A TU that uses
# __TIME__ differs by its timestamp only; inspect with otool -tV.
#
# Usage (repository root, macOS with Xcode): bash tools/macos/compare_i386_objects.sh <base-commit>
set -euo pipefail

BASE="${1:?base commit}"
ROOT="$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

git -C "$ROOT" archive "$BASE" src | tar -x -C "$WORK"
mkdir -p "$WORK/a" "$WORK/b"

FLAGS=(-target i386-apple-macos10.13 -std=c++17 -Isrc -D_XOPEN_SOURCE=700
       -D_DARWIN_C_SOURCE -O2 -w -c)
same=0; diff=0
cd "$ROOT"
for f in src/game/*.cpp src/game/entities/*.cpp src/game/dc/*.cpp \
         src/system/AssetPath.cpp src/system/AudioFile.cpp src/system/ConfigFile.cpp \
         src/system/PngImage.cpp src/marni/MarniBits.cpp src/marni/PSXTexture.cpp \
         src/marni/Marni3DObject.cpp src/marni/MarniSystem.cpp \
         src/video/VideoPlayback.cpp src/Globals.cpp; do
    [ -f "$WORK/$f" ] || continue
    n="$(echo "$f" | tr / _)"
    if ! (cd "$WORK" && clang++ "${FLAGS[@]}" "$f" -o "$WORK/a/$n.o" 2>/dev/null); then
        echo "BASE-FAILS $f (the base does not compile with clang)"
        continue
    fi
    clang++ "${FLAGS[@]}" "$f" -o "$WORK/b/$n.o"
    if cmp -s "$WORK/a/$n.o" "$WORK/b/$n.o"; then
        same=$((same + 1))
    else
        diff=$((diff + 1))
        if diff -q <(otool -tV "$WORK/a/$n.o" | tail -n +2) \
                   <(otool -tV "$WORK/b/$n.o" | tail -n +2) >/dev/null; then
            echo "DATA-ONLY $f"
        else
            echo "CODE      $f"
        fi
    fi
done
echo "identical=$same differing=$diff"
