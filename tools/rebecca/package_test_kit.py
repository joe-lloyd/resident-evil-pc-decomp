"""Combine the Windows CI artifact and a verified campaign patch into the one download players get."""

import argparse
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


def check_kit(kit):
    paths = {name.replace("\\", "/").casefold() for name in kit.namelist()}
    required = {"resident evil 0.5.exe", "game/residentevil.exe", "game/config.ini",
                "platforms/qwindows.dll", "msvcp140.dll", "msvcp140_1.dll",
                "msvcp140_2.dll", "vcruntime140.dll", "vcruntime140_1.dll", "start-here.txt"}
    if not required.issubset(paths):
        raise ValueError("Choose the resident-evil-0.5-windows artifact ZIP.")
    for name in paths:
        if name.startswith("/") or ":" in name or ".." in name.split("/"):
            raise ValueError(f"Unsafe archive entry {name}")
        if name.endswith(".rbp") or name.startswith(("game/usa/", "game/reb/", "game/save/")):
            raise ValueError("Use a fresh kit without player data or patches.")
        if name.rsplit("/", 1)[-1].startswith("vc_redist"):
            raise ValueError("Use a kit without the runtime installer: mod sites hold it back.")


def package(kit_path, patch_path, output):
    with ZipFile(kit_path) as kit, patch_path.open("rb") as patch:
        check_kit(kit)
        if patch.read(4) != b"RBP1":
            raise ValueError("Choose a verified reb.rbp patch.")
        patch.seek(0)
        with ZipFile(output, "x", ZIP_DEFLATED) as result:
            for entry in kit.infolist():
                result.writestr(entry.filename, kit.read(entry))
            result.write(patch_path, "reb.rbp")
    with ZipFile(output) as result:
        if result.testzip() or sha256(result.read("reb.rbp")).digest() != sha256(patch_path.read_bytes()).digest():
            raise ValueError("Test kit verification failed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kit", type=Path)
    parser.add_argument("patch", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    package(args.kit, args.patch, args.output)
