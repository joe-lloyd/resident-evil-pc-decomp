#!/usr/bin/env bash
# install_app.sh - put a built ResidentEvil.app into a game folder, and say
# whether that folder holds a complete game.
#
# Usage:
#   bash tools/macos/install_app.sh <ResidentEvil.app> <game folder> [--name NAME.app]
#   bash tools/macos/install_app.sh --update <ResidentEvil.app | REB folder> <game folder>
#   bash tools/macos/install_app.sh --check <game folder>
#
# The game folder is the one that holds USA/ (and optionally REB/, DC/, JPN/,
# SAVE/ and config.ini); the app finds its data beside itself. Nothing that
# already exists is overwritten: if NAME.app is taken the script stops, so
# install a second build under another --name. config.ini is created by the
# game on first start.
#
# --update puts a newer build in place of the game folder's: a new
# ResidentEvil.app for an engine change, or a new REB/ for a change to
# Rebecca's Day. It stops while the game is running. The new one is copied in
# under a hidden name and an app's signature checked first; then the old one
# is moved out of the game folder, into "<game folder> replaced/<date-time>/", and
# renamed ResidentEvil.app.old or REB.old so it cannot be opened by mistake.
# Nothing is deleted: empty that folder by hand once the new build plays.
# USA/, SAVE/ and config.ini are not touched.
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

update() {
    local new="${1%/}" dest="${2%/}" name keep
    [ -d "$dest" ] || { echo "$dest does not exist" >&2; exit 64; }
    if [ -d "$new/Contents/MacOS" ]; then
        name="ResidentEvil.app"
    elif [ -n "$(find "$new/" -maxdepth 1 -iname 'stage1' -type d 2>/dev/null | head -1)" ]; then
        name="REB"
    else
        echo "$new is neither an app bundle nor a REB folder (no Stage1/)" >&2
        exit 64
    fi
    if pgrep -f "$dest/ResidentEvil.app/Contents/MacOS/" > /dev/null; then
        echo "The game in $dest is running: quit it first." >&2
        exit 1
    fi
    # The new copy goes in beside the old one first, and is checked there:
    # the old one moves aside only once there is a good one to take its place.
    local staged="$dest/.$name.new"
    [ -e "$staged" ] && { echo "$staged is in the way (a failed update?): move it out first" >&2; exit 1; }
    ditto "$new" "$staged"
    if [ "$name" = "ResidentEvil.app" ] && ! codesign --verify --deep --strict "$staged" 2> /dev/null; then
        echo "The new app does not pass its signature check: nothing replaced. The copy is at $staged." >&2
        exit 1
    fi
    if [ -e "$dest/$name" ]; then
        keep="$dest replaced/$(date +%Y%m%d-%H%M%S)"
        [ -e "$keep/$name.old" ] && { echo "$keep/$name.old already exists" >&2; exit 1; }
        mkdir -p "$keep"
        mv "$dest/$name" "$keep/$name.old"
        echo "Moved the old $name to $keep/$name.old"
    fi
    mv "$staged" "$dest/$name"
    echo "Installed $dest/$name"
}

if [ "${1:-}" = "--check" ]; then
    check_tree "${2:?game folder}"
    exit $?
fi

if [ "${1:-}" = "--update" ]; then
    update "${2:?usage: install_app.sh --update <ResidentEvil.app | REB folder> <game folder>}" "${3:?game folder}"
    check_tree "${3%/}" || true
    exit 0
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
