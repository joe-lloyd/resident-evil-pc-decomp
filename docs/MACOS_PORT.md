# Native macOS Port (Apple Silicon and Intel)

A native 64-bit `ResidentEvil.app` built from the same game translation units as
the Windows and Linux builds. It runs on Apple Silicon as arm64 code, with no
Rosetta, Wine or emulation. It shares the Linux SDL2, OpenGL 3.3 and FFmpeg
backends, so it plays the same USA, JPN, DC and Rebecca's Day (`REB/`) content.

## How a 32-bit game runs on a 64-bit host

The original is a 32-bit program, and the decomp keeps its layouts byte for
byte. Pointers in structs, asset files and save blocks are 4-byte slots. The
game reaches many of them by raw offset (`joint + 0x45c`,
`*(int*)(entry + 8)`), and it relocates the offsets inside room, model and
animation files in place. Widening those slots to 8 bytes would move every
field behind them.

The 64-bit build keeps the slots 4 bytes wide and stores a **guest address**
in them: the object's offset from the start of the running executable image
(`src/platform/addr32.h`).

| Piece | Where | What it does |
|---|---|---|
| `ToAddr32(p)` / `Addr32Ptr(a)` | `src/platform/addr32.h` | Convert between a host pointer and a guest address. The mapping is linear, `H(p + k) == H(p) + k`, so the decomp's integer arithmetic on addresses stays exact. Converting an address outside the window stops the game with the source line instead of truncating it. |
| `Ptr32<T>` | `src/platform/addr32.h` | A 4-byte pointer slot that behaves like `T*`. Pinned records (`Entity`, `JointStruct`, `RDT`, the Marni classes, and others) use it for their pointer fields. |
| Guest heap | `src/platform/macos/guest_memory.cpp` | A 1 GB zero-fill arena inside the executable image. It backs `malloc`, `free`, `realloc` and `operator new`/`delete` for the code in this executable, so every block the game can store the address of has a guest address. Blocks that system libraries allocate go back to the heap that owns them. |
| Guest stacks | `src/platform/guest_context.*`, `src/platform/macos/main.cpp` | The task scheduler's stacks and a 16 MB stack for the main loop sit in guest memory, so the address of a local fits a slot as it did in the original. The switch saves the registers the C ABI preserves on arm64 and x86_64. |

On a 32-bit build every helper is the identity cast it replaced, and `Ptr32<T>`
is `T*`. Compiling all shared translation units for i386 before and after the
change gives byte-identical objects. The exceptions are the intended
`BuildSaveBlock` extraction in `SaveLoadScreen.cpp` and a `__TIME__` stamp.
`bash tools/macos/compare_i386_objects.sh <base-commit>` reruns the check.

`tools/addr32_rewrite.py` made the conversions from clang's AST:

- `--mode i386` finds direct pointer/int casts in a 32-bit parse.
- `--mode host64` finds casts through `uintptr_t` and `size_t` that a 64-bit
  host truncates.
- `--mode slots` lists casts that read memory as native pointer slots.

Rerun it after porting new code. A clean tree reports nothing new.

A pointer field is only safe as a native pointer when nothing reaches its
record by raw offset or stride. `tools/macos/compare_layouts.py` checks this
for every record. It compiles each shared translation unit for i386 and arm64
with clang's record-layout dump, and it fails on any record under `src/` whose
size or field offsets differ, unless `tools/macos/layout_allowlist.txt` names
it with the reason it is host-only. The first 64-bit build missed
`CDirect3DObject`, `CMarniViewport2` and `CMarniDirect3DTMD`, which had no
size pins: model creation failed and the object pools overwrote each other's
vtables. Those classes now use `Ptr32` fields and `static_assert`s, and
`tests/macos/test_marni3d.cpp` drives the pools the way the game does.

## Build

On the Mac that will run the game (native), or cross-compiled from an Intel Mac:

```sh
bash tools/macos/build_deps.sh arm64          # SDL2 + FFmpeg into build/macos-deps/arm64
cmake -S . -B build/macos-arm64 -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_ARCHITECTURES=arm64
cmake --build build/macos-arm64 -j
```

This needs the Xcode command line tools and CMake 3.16 or newer. Nothing is
installed system-wide. The dependencies are SHA-256-checked upstream
tarballs: SDL2 2.32.10, built as a shared library and embedded in the app, and
FFmpeg 9.0.3, built static with LGPL decoders for the movies only. The result is
`build/macos-arm64/ResidentEvil.app`: arm64, macOS 11 or newer, with ad-hoc
signing.

## Test

`re1_tests` runs the game's own code without opening a window:

```sh
RE1_TEST_ASSETS=<folder holding USA/> RE1_TEST_SAVE_DIR=<folder of savedat*.dat> \
    build/macos-arm64/re1_tests
```

It covers guest addresses and the guest heap, the task scheduler on the new
context switch, and a save round trip. It also covers the 3D object pools and
the test-mode link and key injection. With the environment variables set, it
also relocates every room file in the asset tree and round-trips each save file
byte for byte. Build an `x86_64` tree the same way to run the tests on an Intel
Mac.

`bash tests/macos/run_host_checks.sh build/macos-arm64` runs every check that
needs no window:

- the layout comparison;
- the i386 object comparison;
- the app's architecture, libraries, rpath and signature;
- `re1_tests`, when the build matches the host;
- the packaging test.

## Install and play

The app looks for its data beside itself: the folder that holds
`ResidentEvil.app` is the game folder. Set `RE1_GAME_DIR` to point it anywhere
else.

```
RE1/
  ResidentEvil.app
  config.ini        (created on first start)
  USA/              (migrated with the asset migrator: Data, Stage1-7, sound, voice, MOVIE, ...)
  REB/              (optional: Rebecca's Day overlay)
  SAVE/
```

```sh
bash tools/macos/install_app.sh --check ~/Games/RE1     # is the tree complete?
bash tools/macos/install_app.sh build/macos-arm64/ResidentEvil.app ~/Games/RE1
open ~/Games/RE1/ResidentEvil.app
```

The installer never overwrites an existing file. With `REB/` present, New Game
offers Rebecca's card.

Once a game folder is set up, it is not set up again: a newer build replaces
only what changed. An engine change is a new `ResidentEvil.app`, and a change
to Rebecca's Day is a new `REB/` (`tools/rebecca/build.ts` writes it):

```sh
bash tools/macos/install_app.sh --update build/macos-arm64/ResidentEvil.app ~/Games/RE1
bash tools/macos/install_app.sh --update <build.ts output>/REB ~/Games/RE1
```

`--update` stops while the game is running. It copies the new app or `REB/`
into the game folder under a hidden name and checks an app's signature there;
a new app that fails the check replaces nothing. Only then does it move the
old app or `REB/` out of the game folder into `~/Games/RE1 replaced/<date-time>/`, renamed
`ResidentEvil.app.old` or `REB.old` so it cannot be opened by mistake, and
deletes nothing. `USA/`, `SAVE/` and `config.ini` stay as they are. `--mode REB` forces the mode for a test run. The Linux
test hooks also work here:

- `--capture <file> [frames]` dumps the game's back buffer. Convert it with
  `python3 tests/rgba_to_png.py`.
- `--press <scancode> <frame> [hold]` injects a key press.

The Windows test-mode flags work as well. `--test-port <n>` opens the
harness link, and the main loop services it after every movie and game frame.
`--boot chris|jill|rebecca[:stage:room]` skips to gameplay, and `--god` turns
on god mode. Test mode skips movies. `tools/macos/playtest.py`, which needs
only the Python standard library, plays from the title screen to the first room
and walks. It logs every state line as evidence.

To copy a build to another Mac, use
`bash tools/macos/make_kit.sh build/macos-arm64 [parent folder]`. It writes a
new `re1-macos-<arch>-<commit>` folder and tarball with the app, the tests,
the playtest driver and the installer. It never deletes or overwrites anything.
It stops if that name exists, or if the kit would hold game data or a path
from the build machine.

## What is different from Linux

- The GL 3.3 core context is requested forward-compatible. macOS gives a legacy
  2.1 context otherwise.
- The working directory moves to the game folder, so `crash.log` and `re1.lock`
  land beside `config.ini` even when Finder starts the app with `/` as its
  working directory.
- Executable path, readable-memory probing and debugger detection use Mach APIs
  (`src/platform/macos/process.cpp`). The Linux versions moved unchanged to
  `src/platform/linux/process.cpp`.
- `-fno-strict-aliasing -fwrapv`: the decompiled code type-puns memory and
  relies on 32-bit wrap-around the way the original x86 code did.
