#!/usr/bin/env bash
# make_kit.sh - bundle a built macOS tree into one folder to copy to the Mac
# that will play it: the app, the tests, the playtest driver and the installer.
# Holds no game data.
#
# Usage: bash tools/macos/make_kit.sh <build dir> [parent folder]
#
# Writes <parent>/re1-macos-<arch>-<commit>/ and the same name .tar.gz;
# <parent> defaults to build/ and is created if missing. Nothing that already
# exists is removed or overwritten: other files in <parent> are left alone,
# and if the kit folder or tarball is already there the script stops.
set -euo pipefail

BUILD="${1:?usage: make_kit.sh <build dir> [parent folder]}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PARENT="${2:-$ROOT/build}"
APP="$BUILD/ResidentEvil.app"

[ -d "$APP/Contents/MacOS" ] || { echo "no ResidentEvil.app in $BUILD" >&2; exit 64; }
[ -f "$BUILD/re1_tests" ] || { echo "no re1_tests in $BUILD" >&2; exit 64; }
if [ -e "$PARENT" ] && [ ! -d "$PARENT" ]; then
    echo "$PARENT exists and is not a folder" >&2
    exit 64
fi

SHA="$(git -C "$ROOT" rev-parse --short HEAD)"
if [ -n "$(git -C "$ROOT" status --porcelain -- src tools tests CMakeLists.txt)" ]; then
    SHA="$SHA-dirty"
fi
ARCH="$(lipo -archs "$APP/Contents/MacOS/ResidentEvil")"
NAME="re1-macos-$ARCH-$SHA"
OUT="$PARENT/$NAME"

if [ -e "$OUT" ] || [ -e "$OUT.tar.gz" ]; then
    echo "$OUT or $OUT.tar.gz already exists; not touching it. Remove it yourself or pick another parent folder." >&2
    exit 1
fi

codesign --verify --deep --strict "$APP"
mkdir -p "$PARENT"
# Stage beside the destination and move into place, so a failure part-way
# leaves no half-made kit under the final name.
STAGE="$(mktemp -d "$PARENT/.$NAME.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/$NAME/ResidentEvil.app"
cp "$BUILD/re1_tests" "$STAGE/$NAME/"
cp "$ROOT/tools/macos/playtest.py" "$ROOT/tools/macos/install_app.sh" \
   "$ROOT/tests/rgba_to_png.py" "$STAGE/$NAME/"
codesign --verify --deep --strict "$STAGE/$NAME/ResidentEvil.app"
cat > "$STAGE/$NAME/README.txt" <<TXT
Resident Evil (decomp) for macOS, $ARCH, commit $SHA. No game data inside.

  ./re1_tests                                  # self-test, no window
  RE1_TEST_ASSETS=<folder with USA/> RE1_TEST_SAVE_DIR=<SAVE folder> ./re1_tests
  bash install_app.sh --check <game folder>    # is the asset tree complete?
  bash install_app.sh ResidentEvil.app <game folder>
  open <game folder>/ResidentEvil.app          # play
  bash install_app.sh --update ResidentEvil.app <game folder>   # a newer build over the old one

Automated playtest (test mode skips movies):
  open -n <game folder>/ResidentEvil.app --args --test-port 7811
  python3 playtest.py --port 7811 --log playtest.jsonl
TXT
# The kit is code only: no game data, saves or settings, and nothing that
# names this machine's user (absolute build paths would).
DATA="$(find "$STAGE/$NAME" -type f \( -iname '*.rdt' -o -iname '*.tim' -o -iname '*.pak' \
        -o -iname '*.pix' -o -iname '*.emd' -o -iname '*.wav' -o -iname '*.avi' -o -iname '*.mp4' \
        -o -iname '*.str' -o -iname '*.dat' -o -iname '*.ini' -o -iname '*.rbp' \) )"
if [ -n "$DATA" ]; then
    echo "refusing: game data or settings in the kit: $DATA" >&2
    exit 1
fi
LEAK="$(grep -rlaF "$HOME" "$STAGE/$NAME" || true)"
if [ -n "$LEAK" ]; then
    echo "refusing: these files contain this machine's home path ($HOME): $LEAK" >&2
    exit 1
fi
tar -C "$STAGE" -czf "$STAGE/$NAME.tar.gz" "$NAME"
mv -n "$STAGE/$NAME" "$OUT"
mv -n "$STAGE/$NAME.tar.gz" "$OUT.tar.gz"
# mv -n skips silently when the name appeared meanwhile; then the staged copy
# is still here and the existing one was not touched.
if [ -e "$STAGE/$NAME" ] || [ -e "$STAGE/$NAME.tar.gz" ]; then
    echo "$OUT appeared while the kit was being made; left it alone" >&2
    exit 1
fi
echo "$OUT.tar.gz"
