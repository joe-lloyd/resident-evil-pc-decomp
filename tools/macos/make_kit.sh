#!/usr/bin/env bash
# make_kit.sh - bundle a built macOS tree into one folder to copy to the Mac
# that will play it: the app, the tests, the playtest driver and the installer.
# Holds no game data.
#
# Usage: bash tools/macos/make_kit.sh build/macos-arm64 [out-dir]
set -euo pipefail
BUILD="${1:?build dir, e.g. build/macos-arm64}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SHA="$(git -C "$ROOT" rev-parse --short HEAD)"
ARCH="$(lipo -archs "$BUILD/ResidentEvil.app/Contents/MacOS/ResidentEvil")"
OUT="${2:-$ROOT/build/re1-macos-$ARCH-$SHA}"

rm -rf "$OUT"
mkdir -p "$OUT"
ditto "$BUILD/ResidentEvil.app" "$OUT/ResidentEvil.app"
cp "$BUILD/re1_tests" "$OUT/"
cp "$ROOT/tools/macos/playtest.py" "$ROOT/tools/macos/install_app.sh" "$ROOT/tests/rgba_to_png.py" "$OUT/"
codesign --verify --deep --strict "$OUT/ResidentEvil.app"
cat > "$OUT/README.txt" <<TXT
Resident Evil (decomp) for macOS, $ARCH, commit $SHA. No game data inside.

  ./re1_tests                                  # self-test, no window
  RE1_TEST_ASSETS=<folder with USA/> RE1_TEST_SAVE_DIR=<SAVE folder> ./re1_tests
  bash install_app.sh --check <game folder>    # is the asset tree complete?
  bash install_app.sh ResidentEvil.app <game folder>
  open <game folder>/ResidentEvil.app          # play

Automated playtest (game started with a test port):
  open -n <game folder>/ResidentEvil.app --args --test-port 7811
  python3 playtest.py --port 7811 --log playtest.jsonl
TXT
tar -C "$(dirname "$OUT")" -czf "$OUT.tar.gz" "$(basename "$OUT")"
echo "$OUT.tar.gz"
