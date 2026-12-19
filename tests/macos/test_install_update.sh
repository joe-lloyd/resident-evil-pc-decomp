#!/usr/bin/env bash
# test_install_update.sh - install_app.sh --update puts a new app or REB/ in
# place, moves the old one out of the game folder renamed so it cannot be
# opened, refuses while the game runs, and deletes nothing. Needs no build:
# it signs a tiny stand-in app. Works only inside its own mktemp folder.
#
# Usage (repository root): bash tests/macos/test_install_update.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
INSTALL="$ROOT/tools/macos/install_app.sh"
T="$(mktemp -d)"
trap 'kill "${RUNNING:-}" 2>/dev/null || true; rm -rf "$T"' EXIT
fail() { echo "FAIL install --update: $*"; exit 1; }

make_app() {
    mkdir -p "$1/Contents/MacOS"
    cp /bin/sleep "$1/Contents/MacOS/ResidentEvil"
    cat > "$1/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>ResidentEvil</string>
<key>CFBundleIdentifier</key><string>test.re1.$2</string>
</dict></plist>
PLIST
    codesign --force -s - "$1" 2> /dev/null
}

GAME="$T/Games/RE1"
mkdir -p "$GAME/USA/Stage1" "$GAME/SAVE" "$GAME/REB/Stage1"
echo "room" > "$GAME/USA/Stage1/ROOM1000.RDT"
echo "save" > "$GAME/SAVE/savedat0.dat"
echo "old overlay" > "$GAME/REB/Stage1/ROOM1000.RDT"
make_app "$GAME/ResidentEvil.app" old
mkdir -p "$T/new/REB/Stage1"
echo "new overlay" > "$T/new/REB/Stage1/ROOM1000.RDT"
make_app "$T/new/ResidentEvil.app" new
kept="$(cd "$GAME" && find USA SAVE -type f -exec shasum {} + | sort)"

# 1. A new REB/ replaces the old, which leaves the game folder as REB.old.
bash "$INSTALL" --update "$T/new/REB" "$GAME" > /dev/null
[ "$(cat "$GAME/REB/Stage1/ROOM1000.RDT")" = "new overlay" ] || fail "REB/ not replaced"
old_reb="$(find "$T/Games/RE1 replaced" -path '*/REB.old/Stage1/ROOM1000.RDT')"
[ "$(cat "$old_reb")" = "old overlay" ] || fail "the old REB/ was not kept as REB.old"

# 2. A new app replaces the old, which leaves as ResidentEvil.app.old.
bash "$INSTALL" --update "$T/new/ResidentEvil.app/" "$GAME" > /dev/null
grep -q test.re1.new "$GAME/ResidentEvil.app/Contents/Info.plist" || fail "app not replaced"
codesign --verify --deep --strict "$GAME/ResidentEvil.app" || fail "new app does not verify"
old_app="$(find "$T/Games/RE1 replaced" -maxdepth 2 -name 'ResidentEvil.app.old')"
grep -q test.re1.old "$old_app/Contents/Info.plist" || fail "the old app was not kept as ResidentEvil.app.old"

# 3. Neither an app nor a REB/: refused, nothing moved.
mkdir -p "$T/junk"
bash "$INSTALL" --update "$T/junk" "$GAME" > /dev/null 2>&1 && fail "accepted a folder that is neither"
grep -q test.re1.new "$GAME/ResidentEvil.app/Contents/Info.plist" || fail "the app moved on a refused update"

# 4. A new app that fails its signature check: refused, the old app stays.
make_app "$T/bad/ResidentEvil.app" bad
printf 'tampered' >> "$T/bad/ResidentEvil.app/Contents/MacOS/ResidentEvil"
# The earlier cases' backups out of the way, so nothing but this case can stop it.
mv "$T/Games/RE1 replaced" "$T/replaced-earlier"
bash "$INSTALL" --update "$T/bad/ResidentEvil.app" "$GAME" > /dev/null 2>&1 && fail "installed an app that fails its signature check"
grep -q test.re1.new "$GAME/ResidentEvil.app/Contents/Info.plist" || fail "the working app moved for a bad one"
codesign --verify --deep --strict "$GAME/ResidentEvil.app" || fail "the working app no longer verifies"
[ ! -e "$T/Games/RE1 replaced" ] || fail "the working app was moved aside for a bad one"
[ -d "$GAME/.ResidentEvil.app.new" ] || fail "the bad copy is not where the message says"
mv "$GAME/.ResidentEvil.app.new" "$T/bad-staged"

# 5. While the game runs: refused, nothing moved.
"$GAME/ResidentEvil.app/Contents/MacOS/ResidentEvil" 30 &
RUNNING=$!
bash "$INSTALL" --update "$T/new/REB" "$GAME" > /dev/null 2>&1 && fail "updated while the game ran"
[ "$(cat "$GAME/REB/Stage1/ROOM1000.RDT")" = "new overlay" ] || fail "REB/ moved while the game ran"
kill "$RUNNING"
wait "$RUNNING" 2> /dev/null || true

# Nothing the game keeps was touched.
[ "$kept" = "$(cd "$GAME" && find USA SAVE -type f -exec shasum {} + | sort)" ] || fail "USA/ or SAVE/ changed"
echo "PASS install --update"
