#!/usr/bin/env bash
# install_app.sh - put a built ResidentEvil.app into a game folder, and say
# whether that folder holds a complete game.
#
# Usage:
#   bash tools/macos/install_app.sh <ResidentEvil.app> <game folder> [--name NAME.app]
#   bash tools/macos/install_app.sh --check <game folder>
#
# The game folder is the one that holds USA/ (and optionally REB/, DC/, JPN/,
# SAVE/ and config.ini); the app finds its data beside itself. Nothing that
# already exists is overwritten: if NAME.app is taken the script stops, so
# install a second build under another --name. config.ini is created by the
# game on first start.
set -euo pipefail

check_tree() {
    local root="$1" missing=0
    echo "Game folder: $root"
    if [ ! -d "$root/USA" ]; then
        echo "  MISSING USA/ - the base asset tree (migrate it with the asset migrator)"
        return 1
    fi
    # The PC release's top-level folders. Sound/Voice/Movie hold the audio and
    # the FMVs: without them the game starts but is silent and skips movies.
    for d in Data Enemy Item_m1 Item_m2 Players Stage1 Stage2 Stage3 Stage4 Stage5 Stage6 Stage7 Sound Voice Movie; do
        local hit
        hit="$(find "$root/USA/" -maxdepth 1 -iname "$d" -type d | head -1)"
        if [ -z "$hit" ]; then
            echo "  MISSING USA/$d"
            missing=$((missing + 1))
        fi
    done
    local rdt wav mov
    rdt="$(find "$root/USA/" -iname 'room*.rdt' | wc -l | tr -d ' ')"
    wav="$(find "$root/USA/" -iname '*.wav' | wc -l | tr -d ' ')"
    mov="$(find "$root/USA/" \( -iname '*.avi' -o -iname '*.mp4' \) | wc -l | tr -d ' ')"
    echo "  room files: $rdt   sound files: $wav   movies: $mov"
    [ "$rdt" -ge 300 ] || { echo "  INCOMPLETE: expected about 320 room files"; missing=$((missing + 1)); }
    if [ -d "$root/REB" ]; then
        echo "  REB/ present: Rebecca's Day is offered at New Game"
    else
        echo "  no REB/: the vanilla game only"
    fi
    [ -f "$root/config.ini" ] && echo "  config.ini present (kept as is)"
    if [ "$missing" -eq 0 ]; then
        echo "  complete"
        return 0
    fi
    echo "  $missing problem(s): not a complete game tree"
    return 2
}

if [ "${1:-}" = "--check" ]; then
    check_tree "${2:?game folder}"
    exit $?
fi

APP="${1:?usage: install_app.sh <ResidentEvil.app> <game folder> [--name NAME.app]}"
DEST="${2:?game folder}"
NAME="ResidentEvil.app"
if [ "${3:-}" = "--name" ]; then NAME="${4:?name}"; fi

[ -d "$APP/Contents/MacOS" ] || { echo "$APP is not an app bundle" >&2; exit 64; }
[ -d "$DEST" ] || { echo "$DEST does not exist" >&2; exit 64; }
if [ -e "$DEST/$NAME" ]; then
    echo "$DEST/$NAME already exists; not overwriting. Use --name another.app." >&2
    exit 1
fi

ditto "$APP" "$DEST/$NAME"
codesign --verify --deep --strict "$DEST/$NAME"
echo "Installed $DEST/$NAME ($(lipo -archs "$DEST/$NAME/Contents/MacOS/ResidentEvil"))"
check_tree "$DEST" || true
