#!/usr/bin/env python3
"""Wrap every pointer<->32-bit-integer cast in the guest-address helpers.

The 64-bit port keeps the original 4-byte pointer slots and stores guest
addresses in them (src/platform/addr32.h). Every cast the 32-bit code makes
between a pointer and a 32-bit integer has to go through the mapping:

    (int)ptr      ->  (int)ToAddr32(ptr)
    (T*)intValue  ->  (T*)Addr32Ptr(intValue)

Both helpers are the identity cast on a 32-bit build, so rewritten code
compiles to the same Windows/Linux x86 binaries.

The casts are found in clang's JSON AST of a 32-bit parse (i386), where the
code is valid and the integer widths are the original program's. Casts to or
from pointer-sized integer types (uintptr_t, size_t, ...) are left alone:
those already hold a full host pointer on any target.

Usage: python3 tools/addr32_rewrite.py [--dry-run] <tu.cpp>...
Run from the repository root. Edits are applied to whichever file spells the
cast (headers included), each edit once.
"""
import json
import os
import subprocess
import sys

CLANG = os.environ.get('CLANG', 'clang++')
FLAGS = ['-target', 'i386-apple-macos10.13', '-std=c++17', '-Isrc', '-D_XOPEN_SOURCE=700', '-D_DARWIN_C_SOURCE',
         '-fsyntax-only', '-w', '-Xclang', '-ast-dump=json']

POINTER_SIZED = {
    'uintptr_t', 'intptr_t', 'size_t', 'ssize_t', 'ptrdiff_t',
    'INT_PTR', 'UINT_PTR', 'LONG_PTR', 'ULONG_PTR', 'DWORD_PTR', 'SIZE_T',
    'WPARAM', 'LPARAM', 'LRESULT', 'long', 'unsigned long', 'long long',
    'unsigned long long', '__int64', 'int64_t', 'uint64_t', 'std::size_t',
    'std::uintptr_t', 'std::intptr_t', 'std::ptrdiff_t',
}

CAST_KINDS = {'CStyleCastExpr', 'CXXFunctionalCastExpr', 'CXXReinterpretCastExpr'}


class Walker:
    """Document-order walk that resolves clang's elided 'file' fields."""

    def __init__(self):
        self.cur_file = None
        self.edits = {}      # (file, offset) -> list of (rank, text)
        self.skipped = []

    def bare(self, d):
        if 'file' in d:
            self.cur_file = d['file']
        if 'offset' not in d:
            return None
        return (self.cur_file, d['offset'], d.get('tokLen', 0))

    def loc(self, d):
        """Resolve one location dict.

        Returns a dict {sp, ex, kind}: sp/ex are (file, offset, tokLen) for
        the spelling and expansion locations; kind is 'plain', 'macro' (the
        token comes from a macro body) or 'arg' (a macro argument, spelled at
        the call site).
        """
        if not isinstance(d, dict):
            return None
        if 'spellingLoc' in d:
            sp = self.bare(d['spellingLoc'])
            exd = d.get('expansionLoc', {})
            ex = self.bare(exd)
            kind = 'arg' if exd.get('isMacroArgExpansion') else 'macro'
            return {'sp': sp, 'ex': ex, 'kind': kind}
        b = self.bare(d)
        return {'sp': b, 'ex': b, 'kind': 'plain'}

    def rng(self, r):
        if not isinstance(r, dict):
            return None, None
        b = self.loc(r.get('begin', {}))
        e = self.loc(r.get('end', {}))
        return b, e

    def walk(self, node):
        if isinstance(node, list):
            for n in node:
                self.walk(n)
            return
        if not isinstance(node, dict):
            return
        own = None
        for key, val in node.items():
            if key == 'loc':
                self.loc(val)
            elif key == 'range':
                own = self.rng(val)
            elif key == 'inner':
                if node.get('kind') in CAST_KINDS and val:
                    # Resolve the operand range in document order before
                    # descending, then descend.
                    self.cast(node, own, val[0])
                self.walk(val)
            elif isinstance(val, (dict, list)) and key not in ('type',):
                self.walk(val)

    def cast(self, node, own, operand):
        kind = node.get('castKind')
        if kind == 'PointerToIntegral':
            dst = node.get('type', {}).get('qualType', '')
            if dst in POINTER_SIZED or dst == 'bool':
                return
            helper = 'ToAddr32('
        elif kind == 'IntegralToPointer':
            src = operand.get('type', {}).get('qualType', '')
            if src in POINTER_SIZED:
                return
            helper = 'Addr32Ptr('
        else:
            return
        saved = self.cur_file
        ob, oe = self.rng(operand.get('range', {}))
        self.cur_file = saved
        if own is None or own[0] is None or ob is None or oe is None:
            self.skipped.append((node.get('id'), 'unresolved range'))
            return
        cb = own[0]
        if cb['kind'] == 'macro':
            # The cast is written inside a macro body: edit the body, but
            # only if the operand is spelled there too.
            if ob['kind'] != 'macro' or oe['kind'] != 'macro':
                self.skipped.append((node.get('id'), 'cast in macro, operand not', cb['sp']))
                return
            start, end = ob['sp'], oe['sp']
            mode = 'sp'
        elif cb['kind'] == 'arg':
            if ob['kind'] != 'arg' or oe['kind'] != 'arg':
                self.skipped.append((node.get('id'), 'cast in macro arg, operand not', cb['sp']))
                return
            start, end = ob['sp'], oe['sp']
            mode = 'sp'
        else:
            # Cast at the call site; an operand that is (or ends in) a macro
            # expansion is wrapped around the macro use.
            start = ob['sp'] if ob['kind'] in ('plain',) else ob['ex']
            end = oe['sp'] if oe['kind'] in ('plain',) else oe['ex']
            mode = 'ex' if oe['kind'] != 'plain' else 'sp'
        if start is None or end is None or start[0] != end[0] or start[0] is None:
            self.skipped.append((node.get('id'), 'file mismatch'))
            return
        f = start[0]
        a = start[1]
        if mode == 'ex':
            z = macro_use_end(f, end[1], end[2])
        else:
            z = end[1] + end[2]
        span = z - a
        self.edits.setdefault((f, a), []).append((-span, helper))
        self.edits.setdefault((f, z), []).append((span, ')'))


_texts = {}


def macro_use_end(f, off, toklen):
    """End offset of a macro use starting at `off`: the name, plus the
    argument list when the macro is function-like."""
    if f not in _texts:
        _texts[f] = open(f, 'rb').read().decode('latin-1')
    t = _texts[f]
    i = off + toklen
    j = i
    while j < len(t) and t[j] in ' \t':
        j += 1
    if j < len(t) and t[j] == '(':
        depth = 0
        while j < len(t):
            if t[j] == '(':
                depth += 1
            elif t[j] == ')':
                depth -= 1
                if depth == 0:
                    return j + 1
            j += 1
    return i


def collect(tu):
    proc = subprocess.run([CLANG] + FLAGS + [tu], capture_output=True)
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr.decode(errors='replace'))
        raise SystemExit('clang failed on %s' % tu)
    ast = json.loads(proc.stdout)
    w = Walker()
    w.walk(ast)
    return w


def balanced(text):
    depth = 0
    for ch in text:
        if ch in '([':
            depth += 1
        elif ch in ')]':
            depth -= 1
            if depth < 0:
                return False
    return depth == 0


def balanced_edit(f, data, edit, lst):
    """Keep an opening edit only if its operand text is bracket-balanced."""
    off, items = edit
    for rank, text in items:
        if text == ')':
            continue
        end = off - rank
        seg = data[off:end].decode('latin-1')
        if not balanced(seg) or '#define' in seg:
            print('SKIP-UNBALANCED %s@%d %r' % (f, off, seg[:60]))
            # Drop the matching close too.
            for o, its in lst:
                if o == end:
                    its[:] = [x for x in its if x[0] != -rank]
            return False
    return True


def main():
    args = sys.argv[1:]
    dry = '--dry-run' in args
    tus = [a for a in args if a != '--dry-run']
    all_edits = {}
    for tu in tus:
        w = collect(tu)
        for (f, off), items in w.edits.items():
            key = (os.path.normpath(f), off)
            cur = all_edits.setdefault(key, set())
            for it in items:
                cur.add(it)
        for s in w.skipped:
            print('SKIP %s %s' % (tu, s))
    by_file = {}
    for (f, off), items in all_edits.items():
        by_file.setdefault(f, []).append((off, sorted(items)))
    root = os.getcwd()
    for f, lst in sorted(by_file.items()):
        if not os.path.abspath(f).startswith(os.path.join(root, 'src')):
            continue
        data = open(f, 'rb').read()
        lst = [x for x in lst if balanced_edit(f, data, x, lst)]
        lst.sort(key=lambda x: x[0], reverse=True)
        opens = sum(1 for _, it in lst for _, t in it if t != ')')
        print('%-50s %d casts' % (f, opens))
        if dry:
            continue
        for off, items in lst:
            text = ''.join(t for _, t in items)
            data = data[:off] + text.encode() + data[off:]
        open(f, 'wb').write(data)


if __name__ == '__main__':
    main()
