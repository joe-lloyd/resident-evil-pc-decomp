# Debug dashboard

A live view of a running game for a second monitor. It shows the room map
with the player, enemies, cameras and camera switch zones, and a live scene inspector, plus the player's
health, the enemies, the inventory, the item box, the music, the flag banks
and a log of what changed. It is a dev tool and never ships with the game.

The game runs as its own process in test mode (`--test-port`, see
`docs/TEST_MODE.md`). The server holds the one test-mode connection through
`tools/harness/link.ts` and streams the parsed state to the page as
server-sent events. On connect it sends `keyboard 1`, so you can play with the
real keyboard while the page watches.

```
game (--test-port N)  --TCP JSON lines-->  server.ts  --SSE-->  page (browser or Electrobun window)
                      <--commands-------              <--POST /cmd--
```

## Run it in a browser

Node 24 or Bun, no install step:

```
# The game is already running and its port is reachable on 127.0.0.1:
PORT=7811 node tools/debugger/run.ts

# Start the game on the lab machine over SSH (tools/harness/lab.ts) and tunnel its port:
RE1_LAB_GAME_DIR='D:\Games\RE1-files' PORT=7811 RE1_ARGS='--boot chris:0:6' \
  node tools/debugger/run.ts --launch

# On the Windows machine itself, start a local exe:
node tools/debugger/run.ts --exe D:\Games\RE1-files\residentevil.exe
```

Then open <http://127.0.0.1:7900/>.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `7811` | the game's test port |
| `HTTP_PORT` | `7900` | the dashboard's port |
| `RE1_DATA` | `/tmp/re1-pc` | folders with `Stage1..Stage7` room files for the map, overlay first, split by the path separator |
| `RE1_ARGS` | | extra game arguments for `--launch` and `--exe` |
| `RE1_CAPTURE` | `lab` with `--launch`; `local` on Windows | `lab` reads screenshots over a persistent SSH connection; `local` reads the game's local screenshot files |
| `RE1_LAB_HOST` | `jellybingus` | SSH host for lab launch and screenshot transfer |
| `RE1_LAB_SHOT_DIR` | `C:\Users\joell\Tools\wintool` | existing, writable screenshot directory on the game machine |
| `RE1_DEBUG_OUTPUT` | OS temp directory + `re1-debugger` | feedback bundles and exported mask overlays |
| `RELAY_PORT` | | pass the game through on this port, so a test script can drive it while the page watches |

## Watch a test script

The game takes one test-mode client. With `RELAY_PORT` set, the server
forwards the game's lines to whoever connects there and their commands to the
game, and the page shows the run. Point `lab.ts` at it with `RE1_LAB_RELAY`:

```
# on the game machine, in the app's environment: PORT=7811 RELAY_PORT=7812
RE1_LAB_GAME_DIR='D:\Games\RE1-files' PORT=7811 RE1_LAB_RELAY=7812 \
  OVERLAY=<REB build folder> node tools/harness/tests/playthrough.ts
```

`open()` still starts the game on `PORT`; only the link goes through the
relay. The dashboard does not send `keyboard 1` in this mode.

## What the page shows

The map frames the floor area the player stands in: the free floor is split
into areas the collision closes off (`rdt.ts` `floor()`), which matters in
the Rebecca rooms, whose boundary boxes reach far past the room. Switch zones
of the live camera take the colour of the camera they cut to.

The log has rooms, cameras, screens, hits in play, enemy damage, each message
id as it comes up, items gained and lost, and every script flag that flips,
by bank name and index. The message and main-state banks flip every few
frames and are left out. `changes()` in `server.ts` builds it;
`node --test tools/debugger/server.test.ts` covers it.

The command box sends any test-mode protocol line, for example `room 0 6`,
`give 68 1` or `pos 15000 10000`. A rejected command shows in the log in red.

## From a terminal

`cli.ts` reads the same stream, for a terminal or an agent watching a run:

```
node tools/debugger/cli.ts watch            # the log, as it comes
node tools/debugger/cli.ts watch --states   # plus where she is, once a second
node tools/debugger/cli.ts state            # the latest state, one line (--json for all of it)
node tools/debugger/cli.ts send room 0 6    # what the command box sends
```

It talks to `http://127.0.0.1:7900`; set `DASHBOARD` for another address,
for example a port tunnelled from the game machine.

## Run it as a desktop app

`app/` is an Electrobun 2 shell. It runs the same server in its Bun main
process and opens the page in a native window. It needs
[Hutch](https://hutch.blackboard.sh), which `npx electrobun` installs:

```
cd tools/debugger/app
PORT=7811 hutch run start
```

The environment variables above apply. Only one client can hold the game's
test port, so do not run the browser server and the app against the same game.

It runs on Windows 11: on 29 Oct 2026 the app on jellybingus started the
game itself (`RE1_EXE`), connected and drew the dashboard. The window opens
without taking focus. On macOS 13 every Electrobun 2.0.5 window crashes in
`+[WKWebsiteDataStore dataStoreForIdentifier:]`, a macOS 14 API. Its own
hello-world template crashes the same way, with or without `bundleCEF`.

To record the windows while they sit behind others, use FFmpeg's
`gfxcapture` source (Windows Graphics Capture). `gdigrab` records whatever
is on top of the window instead.

## Scene inspector and polish workflow

Rebuild the game for inspector geometry and live mask editing. Older builds
still show their map and screen capture, with a message that geometry is
unavailable. No game changes apply unless `--test-port` is used and the
inspector connects (`inspect 1`).

For an already-running game behind an SSH tunnel, explicitly select lab
capture and point `RE1_DATA` at the **same assets** as that game, overlay first:

```sh
PORT=7811 RE1_CAPTURE=lab RE1_DATA='/path/to/REB:/path/to/USA' \
  RE1_DEBUG_OUTPUT=/path/to/polish-notes node tools/debugger/run.ts
```

On Windows the data-root separator is `;`. `--launch` selects lab capture
automatically. `--exe` / `RE1_EXE` on Windows selects local capture. Lab
capture needs the existing SSH setup and a writable `RE1_LAB_SHOT_DIR`.
It reads the game's back buffer, including pre-rendered backgrounds; it does
not capture the desktop. The SSH connection stays open between frames.
The default workspace is **In-game controls**, with **Draw overlays: In game**
and capture set to **Manual**. Switches draw directly through the game renderer
at its normal frame rate; the tool sends settings rather than a video feed.
The selection list reads live runtime records and highlights the selected mask
or interaction in-game. IDs on the game view match the list. Camera changes
clear selections while keeping the chosen layers. **All off** clears them.
The overlays are hidden in menus, movies and door transitions; closing the
inspector connection clears them and restores temporary mask edits.

**Capture now** takes one picture and opens **Capture view** for visual
selection. **Save feedback** takes one fresh picture with the native overlays.
The screenshot and state still share a present stamp. Native tint copies the
loaded mask page’s alpha once per camera/texture change and draws cached texture
quads each frame; it never reads the screen every frame. Collision uses the
runtime boundaries and the player’s collision flags, merging rectangle edges
only when their geometry changes. World areas lie on the floor plane (default
Y=0, configurable with `[Debug] CollisionY`); they do not infer floor height
from the background image.

For legacy picture annotation choose **Draw overlays: On captured picture**;
this clears the game overlays. Capture view offers 1 fps, 2 fps, 5 fps and
Manual choices. Capture now works while frozen or in Manual. Automatic captures
stop when the document is hidden, in In-game controls, or when only the map is visible. Game state panels
are coalesced to at most 10 updates per second; the change log and relay still
process the full stream. The status reports capture, drawing and backend timing.
Foreground tints are cached until their geometry, selection or display settings
change; unchanged panel contents and part lists are reused.

Choose **How to read this** for the seven-step display tour. It explains the
picture, foreground masks, collision, interactions, map, feedback and mask edits.
The tour only changes display settings and restores them on close. The initial
view is the in-game control panel; **Inspect** offers mask, interaction and collision presets.
Cyan mask pixels are foreground image sprites, not physical collision. Section
and depth colors are optional. Collision uses coral outlines, merged across
adjoining/overlapping rectangle records; holes and separate barriers remain.
Circles are drawn separately. **Individual records** exposes the original boxes.
These outlines do not alter the game collision data or trace background artwork.

1. Choose **In-game controls**, **Capture view**, **Map**, or **Scene + map**
   in the header. In-game controls is the default; state panels remain live.
2. Turn on **Masks**. Colored pixels are the active foreground sprites,
   respecting their texture transparency, including opaque black. Switch
   between section colors and a near-to-far depth gradient, adjust opacity,
   show sprite bounds, or tint the background blue. **Background only** shows
   the camera's `.pak` without characters. Missing mask textures show dashed
   bounds and a warning instead of inventing opaque regions.
3. Choose a live section in **Select scene part** to highlight it in-game,
   or capture a picture and click a section. Selecting freezes only the
   captured picture while the game keeps running. Repeated clicks cycle
   overlapping sprites and zones. Mask depth is the raw `posData` value,
   view-space Z / 16; the room renderer can additionally apply its own sorting
   biases. **Send to background** disables that sprite in the running game.
   **Show foreground** restores visibility; **Apply depth** changes its depth.
   Edits operate on existing sprite sections, not arbitrary painted pixels.
4. **Reset camera edits** restores the values from the first edit. A camera
   load clears edits automatically. Commands include the camera-load token
   and game connection identity, so an old selection cannot edit another
   camera or a restarted game. A new test client also clears pending edits.
5. **Export mask RDT** writes a separate `mask-exports/<id>/StageX/ROOM....RDT`
   and a JSON change manifest under the output directory. It removes disabled
   sprite records and changes edited depths, preserves sprite group IDs and
   other camera blocks, and inserts the replacement block before `snd.vb`,
   which the engine reuses as model memory. It never overwrites the source
   asset. Copy the exported room into a separate asset overlay and reload it
   to try a persistent change. Export currently covers the captured camera;
   consolidate exports deliberately when editing multiple cameras of a room.
   For generated REB rooms, carry the intended correction into the room's
   generation sources before the next asset rebuild replaces it.
6. **Interaction areas** shows all active runtime AOT zones: items, maps,
   documents, doors, messages, item boxes, desks, typewriters, stairs, effects
   and scripted events. It also shows active room prop footprints, with their
   pushable/climbable and collision flags. Yellow marks doors, green pickups,
   purple other AOT zones, and coral props. Dashed AOT areas require the action
   button. The white dot is the 600-unit forward reach probe; zones with flag
   `0x40` use the player's actual position instead. A probe inside a zone does
   not mean its script, key, or other conditions have passed. The scene view
   projects footprints onto the player's current height; the top-down map is
   the reference for their X/Z bounds. **Barriers** adds static collision
   footprints to the scene. Select an area in either view to inspect its
   bounds, handler, flags and parameters. In split view the map follows the
   live game even while the scene is frozen.
7. Add a note and **Save feedback**. In game mode this takes one fresh screenshot. Each bundle contains `screen.png`,
   `annotated.png`, and `note.json` with the captured frame, camera, position,
   selection, overlay settings and state. Images and geometry are stamped at
   the same present; later live state cannot silently replace that stamp.
   **Download view PNG** saves the annotated scene directly in the browser.
   Share the bundle's path and the note to request a reproducible correction.

The game reports its effective file stage and character variant, so arrange
and Jill room assets can be selected without silently falling back to Chris's
room geometry. Use matching data roots for every mode.

```sh
node --test tools/debugger/*.test.ts tools/harness/*.test.ts
python3 tests/check_platform_boundary.py
```

## Still outside this tool

Video recording, editing interaction geometry, freehand mask painting, a game
log sink over the socket, heat maps, and reading arbitrary globals with
`ReadProcessMemory`.
