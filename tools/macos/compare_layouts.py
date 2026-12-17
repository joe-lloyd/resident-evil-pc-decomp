#!/usr/bin/env python3
"""Find every record whose memory layout differs between i386 and arm64.

The 64-bit port keeps the original 32-bit layouts (src/platform/addr32.h). A
record whose size or field offsets change on a 64-bit host is either
host-only - never reached by raw offset or stride, never stored in a 4-byte
slot, never read from a file - or a porting bug. This script compiles every
shared translation unit for both targets with clang's record-layout dump and
compares each record defined under src/.

Every record that differs must be listed in tools/macos/layout_allowlist.txt
with the reason it is host-only; anything else fails the run. An allowlist
entry whose record no longer differs is reported as stale.

Usage (repository root): python3 tools/macos/compare_layouts.py [-v]
"""
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ALLOW = os.path.join(ROOT, 'tools', 'macos', 'layout_allowlist.txt')
TARGETS = {'i386': 'i386-apple-macos10.13', 'arm64': 'arm64-apple-macos11'}
FLAGS = ['-std=c++17', '-Isrc', '-D_XOPEN_SOURCE=700', '-D_DARWIN_C_SOURCE',
         '-fsyntax-only', '-w', '-Xclang', '-fdump-record-layouts']

SHARED = ['src/game', 'src/game/entities', 'src/game/dc']
EXTRA = ['src/system/AssetPath.cpp', 'src/system/AudioFile.cpp', 'src/system/ConfigFile.cpp',
         'src/system/PngImage.cpp', 'src/marni/MarniBits.cpp', 'src/marni/PSXTexture.cpp',
         'src/marni/Marni3DObject.cpp', 'src/marni/MarniSystem.cpp',
         'src/video/VideoPlayback.cpp', 'src/Globals.cpp']

HEAD = re.compile(r'^\s*0 \| (?:struct|class|union) (.+?)(?: \(empty\))?$')
FIELD = re.compile(r'^\s*(\d+)(?::\d+-\d+)? \|   (\S.*)$')
SIZE = re.compile(r'\[sizeof=(\d+)')
DEFN = re.compile(r'^\s*(?:typedef\s+)?(?:struct|class|union)\s+([A-Za-z_]\w*)\s*(?::[^{;]*)?\{', re.M)


def tus():
    out = []
    for d in SHARED:
        out += sorted(os.path.join(d, f) for f in os.listdir(os.path.join(ROOT, d)) if f.endswith('.cpp'))
    return out + EXTRA


def our_record_names():
    names = set()
    for base in ('src/game', 'src/marni', 'src/system', 'src/video', 'src/platform'):
        for dp, _, files in os.walk(os.path.join(ROOT, base)):
            for f in files:
                if f.endswith(('.h', '.cpp')):
                    text = open(os.path.join(dp, f), encoding='latin-1').read()
                    names.update(DEFN.findall(text))
    for f in ('src/Globals.h', 'src/Globals.cpp'):
        names.update(DEFN.findall(open(os.path.join(ROOT, f), encoding='latin-1').read()))
    return names


def dump(target, tu):
    cmd = ['clang++', '-target', TARGETS[target]] + FLAGS + [tu]
    proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, errors='replace')
    return parse(proc.stdout)


def parse(text):
    """{record name: [(size, ((offset, field), ...)), ...]} - one entry per
    distinct layout, since file-local records in different TUs share names."""
    records = {}
    for block in text.split('*** Dumping AST Record Layout')[1:]:
        lines = block.strip('\n').split('\n')
        m = HEAD.match(lines[0]) if lines else None
        if not m:
            continue
        name = m.group(1)
        fields = []
        size = None
        for ln in lines[1:]:
            s = SIZE.search(ln)
            if s:
                size = int(s.group(1))
                break
            f = FIELD.match(ln)
            if f:
                decl = f.group(2)
                fname = decl.split()[-1] if decl.split() else decl
                fields.append((int(f.group(1)), fname))
        if size is None:
            continue
        entry = (size, tuple(fields))
        bucket = records.setdefault(name, [])
        if entry not in bucket:
            bucket.append(entry)
    return records


def merge(into, more):
    for k, v in more.items():
        bucket = into.setdefault(k, [])
        for e in v:
            if e not in bucket:
                bucket.append(e)


def signature(entry):
    return tuple(f for _, f in entry[1])


def load_allow():
    allow = {}
    if not os.path.exists(ALLOW):
        return allow
    for ln in open(ALLOW):
        ln = ln.strip()
        if not ln or ln.startswith('#'):
            continue
        if ln.startswith('(anonymous namespace)::'):
            head, _, rest = ln[len('(anonymous namespace)::'):].partition(' ')
            name, reason = '(anonymous namespace)::' + head, rest
        else:
            name, _, reason = ln.partition(' ')
        allow[name] = reason.strip()
    return allow


def main():
    verbose = '-v' in sys.argv
    files = tus()
    layouts = {'i386': {}, 'arm64': {}}
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as pool:
        for target in layouts:
            for res in pool.map(lambda tu, t=target: dump(t, tu), files):
                merge(layouts[target], res)

    ours = our_record_names()
    allow = load_allow()
    differing = {}
    compared = 0
    for name, entries32 in sorted(layouts['i386'].items()):
        base = re.sub(r'<.*', '', name).split('::')[-1]
        if base not in ours and name.split('::')[0] not in ours:
            continue
        entries64 = layouts['arm64'].get(name, [])
        for e32 in entries32:
            match = [e for e in entries64 if signature(e) == signature(e32)]
            if not match:
                continue
            compared += 1
            e64 = match[0]
            if e64 == e32:
                continue
            why = 'size %d -> %d' % (e32[0], e64[0]) if e32[0] != e64[0] else 'same size'
            for (o32, f), (o64, _) in zip(e32[1], e64[1]):
                if o32 != o64:
                    why += '; %s at 0x%X -> 0x%X' % (f, o32, o64)
                    break
            differing[name] = why

    failures = [n for n in differing if n not in allow]
    stale = [n for n in allow if n not in differing]
    print('records compared: %d, differing: %d, allowlisted: %d'
          % (compared, len(differing), len(differing) - len(failures)))
    for n in sorted(differing):
        if n in allow and not verbose:
            continue
        tag = 'host-only' if n in allow else 'LAYOUT CHANGED'
        print('  %-15s %-40s %s' % (tag, n, differing[n]))
    for n in stale:
        print('  stale allowlist entry (layout now matches): %s' % n)
    if failures:
        print('%d record(s) change layout on a 64-bit host and are not known to be '
              'host-only. Pin them with Ptr32 fields and static_asserts, or add them '
              'to %s with the reason.' % (len(failures), os.path.relpath(ALLOW, ROOT)))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
