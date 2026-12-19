#!/usr/bin/env bash
# test_make_kit.sh - tools/macos/make_kit.sh writes a kit beside whatever its
# output folder already holds and never deletes or overwrites anything.
# Works only inside its own mktemp folder.
#
# Usage (repository root, after a build): bash tests/macos/test_make_kit.sh <build dir>
set -euo pipefail
BUILD="$(cd "${1:?build dir}" && pwd)"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL make_kit: $*"; exit 1; }

PARENT="$T/Downloads/RE1"
mkdir -p "$PARENT/re1-macos-older-release"
echo "an older kit" > "$PARENT/re1-macos-older-release/README.txt"
echo "the owner's notes" > "$PARENT/notes.txt"
before="$(cd "$PARENT" && find . -type f -exec shasum {} + | sort)"

# 1. A kit lands beside the existing contents and leaves them alone.
out="$(bash "$ROOT/tools/macos/make_kit.sh" "$BUILD" "$PARENT" | tail -1)"
[ -f "$out" ] || fail "no tarball at $out"
kit="${out%.tar.gz}"
[ -x "$kit/ResidentEvil.app/Contents/MacOS/ResidentEvil" ] || fail "kit has no app"
[ -x "$kit/re1_tests" ] || fail "kit has no re1_tests"
tar -tzf "$out" | grep -q 'ResidentEvil.app/Contents/MacOS/ResidentEvil$' || fail "tarball has no app"
after="$(cd "$PARENT" && find . -type f ! -path "./$(basename "$kit")/*" ! -name "$(basename "$out")" -exec shasum {} + | sort)"
[ "$before" = "$after" ] || fail "existing files changed"
ls -a "$PARENT" | grep -q '^\.re1-macos' && fail "staging folder left behind"

# 2. The same kit again: refused, the first kit and everything else untouched.
kitsum="$(shasum "$out")"
if bash "$ROOT/tools/macos/make_kit.sh" "$BUILD" "$PARENT" >/dev/null 2>&1; then
    fail "a second run over an existing kit succeeded"
fi
[ "$kitsum" = "$(shasum "$out")" ] || fail "existing kit tarball changed"
[ "$(cat "$PARENT/notes.txt")" = "the owner's notes" ] || fail "notes.txt changed"

# 3. A parent that is a file is refused and left as it is.
echo "not a folder" > "$T/file"
if bash "$ROOT/tools/macos/make_kit.sh" "$BUILD" "$T/file" >/dev/null 2>&1; then
    fail "a file accepted as the parent folder"
fi
[ "$(cat "$T/file")" = "not a folder" ] || fail "file parent changed"

echo "PASS make_kit keeps existing output folder contents"
