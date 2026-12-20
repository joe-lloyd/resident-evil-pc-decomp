#!/usr/bin/env python3
"""Route every pointer<->32-bit-integer conversion through the guest mapping.

The 64-bit port keeps the original 4-byte pointer slots and stores guest
addresses in them (src/platform/addr32.h). Every conversion the code makes
between a pointer and a 32-bit integer has to go through the mapping:

    (int)ptr      ->  (int)ToAddr32(ptr)
    (T*)intValue  ->  (T*)Addr32Ptr(intValue)

Both helpers are the identity cast on a 32-bit build, so rewritten code
compiles to the same Windows/Linux x86 binaries.

Two passes find the conversions in clang's JSON AST:

  --mode i386    (default) a 32-bit parse, where the code is valid and the
                 integer widths are the original program's: every direct cast
                 between a pointer and an integer that is not pointer-sized.
  --mode host64  an arm64 parse, for conversions that go through a
                 pointer-sized integer and are therefore invisible to the
                 first pass: `(int)(uintptr_t)ptr` (a host pointer narrowed to
                 32 bits) and `(T*)(uintptr_t)int32` (a 32-bit value widened
                 into a host pointer).

Usage: python3 tools/addr32_rewrite.py [--dry-run] [--mode i386|host64] <tu.cpp>...
Run from the repository root. Edits go to whichever file spells the
conversion (headers included), each edit once.
"""
import json
import os
import subprocess
import sys

CLANG = os.environ.get('CLANG', 'clang++')
COMMON = ['-std=c++17', '-Isrc', '-Isrc/third_party/khronos',
          '-Ibuild/macos-deps/arm64/include', '-D_XOPEN_SOURCE=700', '-D_DARWIN_C_SOURCE',
          '-fsyntax-only', '-w', '-Xclang', '-ast-dump=json']
TARGETS = {'i386': 'i386-apple-macos10.13', 'host64': 'arm64-apple-macos11',
           'slots': 'arm64-apple-macos11', 'uoffset': 'arm64-apple-macos11'}

POINTER_SIZED = {
    'uintptr_t', 'intptr_t', 'size_t', 'ssize_t', 'ptrdiff_t',
    'INT_PTR', 'UINT_PTR', 'LONG_PTR', 'ULONG_PTR', 'DWORD_PTR', 'SIZE_T',
    'WPARAM', 'LPARAM', 'LRESULT', 'long', 'unsigned long', 'long long',
    'unsigned long long', '__int64', 'int64_t', 'uint64_t', 'std::size_t',
    'std::uintptr_t', 'std::intptr_t', 'std::ptrdiff_t',
}

SIZES64 = {
    'bool': 1, 'char': 1, 'signed char': 1, 'unsigned char': 1,
    'short': 2, 'unsigned short': 2, 'wchar_t': 4,
    'int': 4, 'unsigned int': 4,
    'long': 8, 'unsigned long': 8, 'long long': 8, 'unsigned long long': 8,
}

EXPLICIT_CASTS = {'CStyleCastExpr', 'CXXFunctionalCastExpr',
                  'CXXReinterpretCastExpr', 'CXXStaticCastExpr'}


def type_name(node):
    t = node.get('type', {})
    return t.get('desugaredQualType', t.get('qualType', ''))


def int_size64(node):
    """Size in bytes of an integer-typed expression on arm64, else None."""
    name = type_name(node).replace('const ', '').replace('volatile ', '').strip()
    if name.startswith('enum '):
        return 4
    return SIZES64.get(name)


class Locator:
    """Document-order pass resolving clang's elided 'file' fields.

    Annotates every node that has a range with '_b'/'_e': dicts
    {sp, ex, kind} where sp/ex are (file, offset, tokLen) for the spelling
    and expansion locations and kind is 'plain', 'macro' (from a macro
    body) or 'arg' (a macro argument, spelled at the call site).
    """

    def __init__(self):
        self.cur_file = None

    def bare(self, d):
        if 'file' in d:
            self.cur_file = d['file']
        if 'offset' not in d:
            return None
        return (self.cur_file, d['offset'], d.get('tokLen', 0))

    def loc(self, d):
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

    def walk(self, node):
        if isinstance(node, list):
            for n in node:
                self.walk(n)
            return
        if not isinstance(node, dict):
            return
        for key in list(node.keys()):
            val = node[key]
            if key == 'loc':
                self.loc(val)
            elif key == 'range':
                if isinstance(val, dict):
                    node['_b'] = self.loc(val.get('begin', {}))
                    node['_e'] = self.loc(val.get('end', {}))
            elif key == 'type':
                continue
            elif isinstance(val, (dict, list)):
                self.walk(val)


_texts = {}


def source(f):
    if f not in _texts:
        _texts[f] = open(f, 'rb').read().decode('latin-1')
    return _texts[f]


def macro_use_end(f, off, toklen):
    """End offset of a macro use at `off`: the name, plus its argument list
    when the macro is function-like."""
    t = source(f)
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


class Rewriter:
    def __init__(self):
        self.edits = {}      # (file, offset) -> set of (rank, text)
        self.skipped = []
        self.report = set()

    def wrap(self, context, target, helper):
        """Wrap `target`'s source text in helper(...). `context` is the
        node whose spelling decides whether the edit belongs in a macro
        body or at the use site."""
        cb, ob, oe = context.get('_b'), target.get('_b'), target.get('_e')
        if cb is None or ob is None or oe is None:
            self.skipped.append((context.get('id'), 'no range'))
            return
        if cb['kind'] == 'macro' or cb['kind'] == 'arg':
            if ob['kind'] != cb['kind'] or oe['kind'] != cb['kind']:
                self.skipped.append((context.get('id'), 'macro boundary', cb['sp']))
                return
            start, end, mode = ob['sp'], oe['sp'], 'sp'
        else:
            start = ob['sp'] if ob['kind'] == 'plain' else ob['ex']
            end = oe['sp'] if oe['kind'] == 'plain' else oe['ex']
            mode = 'sp' if oe['kind'] == 'plain' else 'ex'
        if start is None or end is None or start[0] is None or start[0] != end[0]:
            self.skipped.append((context.get('id'), 'file mismatch'))
            return
        f, a = start[0], start[1]
        z = macro_use_end(f, end[1], end[2]) if mode == 'ex' else end[1] + end[2]
        if source(f)[a:a + len(helper)] == helper:
            return
        span = z - a
        self.edits.setdefault((f, a), set()).add((-span, helper))
        self.edits.setdefault((f, z), set()).add((span, ')'))

    # -- i386 pass ---------------------------------------------------------
    def i386(self, node):
        for n in iter_nodes(node):
            if n.get('kind') not in EXPLICIT_CASTS or not n.get('inner'):
                continue
            kind = n.get('castKind')
            operand = n['inner'][0]
            if kind == 'PointerToIntegral':
                dst = n.get('type', {}).get('qualType', '')
                if dst not in POINTER_SIZED and dst != 'bool':
                    self.wrap(n, operand, 'ToAddr32(')
            elif kind == 'IntegralToPointer':
                src = operand.get('type', {}).get('qualType', '')
                if src not in POINTER_SIZED:
                    self.wrap(n, operand, 'Addr32Ptr(')

    # -- host64 pass -------------------------------------------------------
    def host64(self, node):
        for n in iter_nodes(node):
            kind = n.get('castKind')
            inner = n.get('inner') or []
            if not inner:
                continue
            if kind == 'IntegralCast':
                dst = int_size64(n)
                src = int_size64(inner[0])
                if dst is not None and src == 8 and dst <= 4:
                    for cast in pointer_sources(inner[0]):
                        self.wrap(cast, cast['inner'][0], 'ToAddr32(')
            elif kind == 'IntegralToPointer' and n.get('kind') in EXPLICIT_CASTS:
                if narrow_origin(inner[0]):
                    self.wrap(n, inner[0], 'Addr32Ptr(')


    # -- slots listing -------------------------------------------------------
    def slots(self, node):
        """Report casts that reinterpret memory as native pointer slots (or
        native pointer arrays as something else): on a 64-bit host a slot
        that holds a guest address is 4 bytes, a native pointer 8."""
        for n in iter_nodes(node):
            if n.get('kind') == 'CallExpr':
                self.slot_call(n)
                continue
            if n.get('kind') not in EXPLICIT_CASTS or n.get('castKind') != 'BitCast':
                continue
            inner = n.get('inner') or []
            if not inner:
                continue
            dst = type_name(n)
            src = type_name(inner[0])
            if ptr_depth(dst) >= 2 or ptr_depth(src) >= 2:
                if ptr_depth(dst) == ptr_depth(src) and strip_ptr(dst) == strip_ptr(src):
                    continue
                b = n.get('_b')
                if not b:
                    continue
                loc = b['sp'] if b['kind'] != 'plain' else b['sp']
                if loc and loc[0]:
                    self.report.add((loc[0], line_of(loc[0], loc[1]), src, dst))


    def slot_call(self, n):
        """ToAddr32(&pointerStorage): pointer storage addressed as guest
        memory, so it must be a 4-byte slot."""
        inner = n.get('inner') or []
        if len(inner) < 2:
            return
        callee = inner[0]
        names = [c.get('referencedDecl', {}).get('name') for c in iter_nodes(callee)]
        if 're1_to_addr32_ptr' not in names:
            return
        arg = inner[1]
        t = type_name(arg)
        if ptr_depth(t) >= 2 or '*(*)[' in t.replace(' ', '') or '*[' in t.replace(' ', ''):
            # The argument is a macro argument of ToAddr32, so its spelling
            # location is the call site's own text.
            b = arg.get('_b')
            loc = b and b['sp']
            if loc and loc[0]:
                self.report.add((loc[0], line_of(loc[0], loc[1]), t, 'ToAddr32'))


    # -- uoffset pass ------------------------------------------------------
    def uoffset(self, node):
        """Pointer arithmetic with a 32-bit unsigned operand. On a 32-bit host
        `p + u` wraps modulo 2^32, so a "negative" u steps backwards; on a
        64-bit host u is zero-extended and lands gigabytes away. (int)(u) is
        the original's arithmetic on every host and the same code on i386."""
        for n in iter_nodes(node):
            k = n.get('kind')
            kids = n.get('inner') or []
            if k in ('BinaryOperator', 'CompoundAssignOperator') and \
                    n.get('opcode') in ('+', '-', '+=', '-=') and len(kids) == 2:
                lhs, rhs = kids
                if k == 'CompoundAssignOperator':
                    if is_pointer(lhs) and is_u32(rhs):
                        self.wrap(rhs, rhs, '(int)(')
                    continue
                if is_pointer(lhs) and is_u32(rhs):
                    self.wrap(rhs, rhs, '(int)(')
                elif n.get('opcode') == '+' and is_pointer(rhs) and is_u32(lhs):
                    self.wrap(lhs, lhs, '(int)(')
            elif k == 'ArraySubscriptExpr' and len(kids) == 2:
                base, idx = kids
                if is_pointer(base) and is_u32(idx):
                    self.wrap(idx, idx, '(int)(')


def ptr_depth(t):
    t = t.replace(' ', '')
    if '(*' in t or '(**' in t:
        return t.count('*')
    return len(t) - len(t.rstrip('*'))


def strip_ptr(t):
    return t.replace(' ', '').replace('const', '').rstrip('*')


def line_of(f, off):
    return source(f).count('\n', 0, off) + 1


def is_pointer(n):
    t = type_name(n).replace(' ', '')
    return t.endswith('*') or t.endswith('*const')


def is_u32(n):
    """An unsigned 32-bit operand (after stripping value-preserving casts)."""
    m = n
    while m.get('kind') in ('ImplicitCastExpr', 'ParenExpr') and \
            m.get('castKind', 'LValueToRValue') in ('LValueToRValue', 'NoOp') and m.get('inner'):
        m = m['inner'][0]
    t = type_name(m).replace('const ', '').replace('volatile ', '').strip()
    return t == 'unsigned int'


PASS_THROUGH = {'ParenExpr', 'ImplicitCastExpr', 'CStyleCastExpr',
                'CXXFunctionalCastExpr', 'CXXStaticCastExpr'}


def pointer_sources(n):
    """Explicit pointer->integer casts feeding a 64-bit integer value."""
    out = []
    k = n.get('kind')
    if k in EXPLICIT_CASTS and n.get('castKind') == 'PointerToIntegral':
        out.append(n)
        return out
    if k in PASS_THROUGH or (k == 'BinaryOperator'
                             and n.get('opcode') in ('+', '-', '|', '&', '^')):
        for c in n.get('inner') or []:
            out.extend(pointer_sources(c))
    return out


def narrow_origin(n):
    """True when an integer value converted to a pointer was at most 32 bits
    wide somewhere along its cast chain."""
    size = int_size64(n)
    if size is not None and size <= 4:
        return True
    k = n.get('kind')
    if k in EXPLICIT_CASTS and n.get('castKind') == 'PointerToIntegral':
        return False
    if k in PASS_THROUGH:
        return any(narrow_origin(c) for c in n.get('inner') or [])
    if k == 'BinaryOperator' and n.get('opcode') in ('+', '-', '|', '&', '^'):
        kids = n.get('inner') or []
        return any(narrow_origin(c) for c in kids[:1])
    return False


def iter_nodes(node):
    stack = [node]
    while stack:
        n = stack.pop()
        if isinstance(n, list):
            stack.extend(reversed(n))
        elif isinstance(n, dict):
            yield n
            for key, val in n.items():
                if key in ('type', '_b', '_e', 'range', 'loc'):
                    continue
                if isinstance(val, (dict, list)):
                    stack.append(val)


def collect(tu, mode, rw):
    cmd = [CLANG, '-target', TARGETS[mode]] + COMMON + [tu]
    proc = subprocess.run(cmd, capture_output=True)
    if not proc.stdout:
        sys.stderr.write(proc.stderr.decode(errors='replace'))
        raise SystemExit('clang produced no AST for %s' % tu)
    ast = json.loads(proc.stdout)
    Locator().walk(ast)
    getattr(rw, mode)(ast)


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


def apply(rw, dry):
    by_file = {}
    for (f, off), items in rw.edits.items():
        by_file.setdefault(os.path.normpath(f), {}).setdefault(off, set()).update(items)
    root = os.path.join(os.getcwd(), 'src')
    vendored = os.path.join(root, 'third_party')
    for f, offs in sorted(by_file.items()):
        # Vendored libraries (stb_truetype, Khronos headers) are ordinary host
        # code with no guest addresses in them: leave them as shipped.
        if not os.path.abspath(f).startswith(root) or os.path.abspath(f).startswith(vendored):
            continue
        data = source(f)
        for off, items in list(offs.items()):
            for rank, text in list(items):
                if text == ')':
                    continue
                seg = data[off:off - rank]
                if not balanced(seg) or '#define' in seg:
                    print('SKIP-UNBALANCED %s@%d %r' % (f, off, seg[:60]))
                    items.discard((rank, text))
                    offs.get(off - rank, set()).discard((-rank, ')'))
        opens = sum(1 for items in offs.values() for _, t in items if t != ')')
        print('%-50s %d conversions' % (f, opens))
        if dry or opens == 0:
            continue
        out = data
        for off in sorted(offs, reverse=True):
            text = ''.join(t for _, t in sorted(offs[off]))
            out = out[:off] + text + out[off:]
        open(f, 'wb').write(out.encode('latin-1'))


def main():
    args = sys.argv[1:]
    dry = '--dry-run' in args
    mode = 'i386'
    if '--mode' in args:
        mode = args[args.index('--mode') + 1]
        args = [a for i, a in enumerate(args)
                if a != '--mode' and (i == 0 or args[i - 1] != '--mode')]
    tus = [a for a in args if a != '--dry-run']
    rw = Rewriter()
    for tu in tus:
        collect(tu, mode, rw)
    for s in rw.skipped:
        print('SKIP %s' % (s,))
    if mode == 'slots':
        root = os.path.join(os.getcwd(), 'src')
        for f, line, src, dst in sorted(rw.report):
            if os.path.abspath(f).startswith(root):
                print('%s:%d: (%s) <- %s' % (os.path.normpath(f), line, dst, src))
        return
    apply(rw, dry)


if __name__ == '__main__':
    main()
