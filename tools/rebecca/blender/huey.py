"""Bravo team's helicopter: a Bell UH-1H "Huey" in the S.T.A.R.S. livery. The
shape is measured off a UH-1 three-view drawing: 2.65 m across the cabin,
12.8 m from the nose to the fin, the rotor head 4 m up, the rotor 14.6 m across.

Its engine blew out in the air and the pilot set it down whole: the cowl is
burst open over a burnt-out engine with soot back along the boom, and the rest
of the machine is as it flew, standing on its skids with its doors open.

Its own frame, in metres: x 0 at the rotor mast with the nose toward -x, y+
the pilot's side, z 0 at the foot of the skids. airframe() builds everything
in that frame and hangs it on one empty, so a scene places and tips the whole
machine by moving that:

    heli = huey.airframe(m)
    heli.root.location, heli.root.rotation_euler = (10, 7, 0), (0.03, 0.02, -0.5)
    heli.add(kit.body(...))        # anything else that must tip with it
"""
import math
import random

import bpy
import bmesh
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

import kit
import reb

SKIN = 0.045
FLOOR = 0.88
BOOM = 2.69          # where the tail boom joins the cabin
PILOT = Vector((-2.4, 0.52, 1.12))     # the middle of the pilot's seat pan
ENGINE = Vector((1.25, 0.3, 2.62))     # inside the burst cowl
HUB = 4.0


# ---- The skin: how wide, how low and how high it is at each x.

def curve(points):
    """A smooth line through (x, value) points that never overshoots them."""
    xs, ys = zip(*points)
    n = len(xs)
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [d[0]] + [0.0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(1, n - 1)] + [d[-1]]

    def f(x):
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        i = next(i for i in range(n - 1) if x <= xs[i + 1])
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        return ((1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h * m[i] + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h * m[i + 1])
    return f


top = curve([(-3.92, 1.16), (-3.88, 1.32), (-3.74, 1.48), (-3.5, 1.61), (-3.3, 1.68), (-3.24, 1.75), (-2.76, 2.31), (-2.68, 2.38), (-2.5, 2.45), (-1.6, 2.48), (0.84, 2.48), (1.6, 2.38), (BOOM, 2.04), (3.4, 2.09), (7.28, 2.41), (8.1, 2.45)])
low = curve([(-3.92, 1.04), (-3.88, 0.92), (-3.74, 0.78), (-3.5, 0.67), (-3.2, 0.6), (-2.8, 0.56), (-2.2, 0.55), (0.84, 0.55), (1.3, 0.62), (BOOM, 1.03), (3.4, 1.09), (8.1, 2.02)])
wide = curve([(-3.92, 0.1), (-3.88, 0.35), (-3.74, 0.6), (-3.5, 0.8), (-3.24, 0.94), (-2.69, 1.11), (-2.13, 1.23), (-1.74, 1.29), (0.6, 1.32), (1.23, 1.1), (1.79, 0.82), (BOOM, 0.43), (3.4, 0.37), (5.5, 0.21), (8.1, 0.08)])
# How far the section is a plain oval (the nose and the boom) instead of the cabin's barrel.
oval = curve([(-3.92, 1.0), (-3.5, 0.95), (-3.2, 0.7), (-2.7, 0.25), (-1.9, 0.0), (0.84, 0.0), (BOOM, 0.75), (8.1, 0.9)])

# Half a section, from the keel up to the roof: (share of the half width, share of the height).
BARREL = [(0.0, 0.0), (0.53, 0.0), (0.86, 0.13), (0.96, 0.3), (1.0, 0.56), (0.95, 0.8), (0.84, 0.935), (0.64, 0.99), (0.0, 1.015)]
OVAL = [(0.0, 0.0), (0.5, 0.035), (0.84, 0.18), (0.96, 0.32), (1.0, 0.5), (0.95, 0.72), (0.8, 0.9), (0.56, 0.98), (0.0, 1.0)]
SPLIT = 6


def section(x):
    """The skin's ring of (y, z) points at x, from the keel round."""
    hw, z0, z1, e = wide(x), low(x), top(x), oval(x)
    half = [((a[0] * (1 - e) + b[0] * e) * hw, z0 + (a[1] * (1 - e) + b[1] * e) * (z1 - z0)) for a, b in zip(BARREL, OVAL)]
    ring = half + [(-y, z) for y, z in half[-2:0:-1]]
    n, out = len(ring), []
    for i in range(n):
        p0, p1, p2, p3 = (ring[(i + k) % n] for k in (-1, 0, 1, 2))
        for s in range(SPLIT):
            t = s / SPLIT
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for a, b, c, d in zip(p0, p1, p2, p3)))
    return out


def dented(p):
    """The skin's shallow waves, so it lights as beaten sheet and not as plastic."""
    x, y, z = p
    k = 0.007 * noise.noise(Vector((x * 1.7, y * 1.7, z * 1.7 + 5))) + 0.003 * noise.noise(Vector((x * 5, y * 5, z * 5)))
    return (x, y + math.copysign(k, y), z + k)


def _grid(xs, close=(True, True)):
    """The skin between stations xs as (verts, faces)."""
    v, f = [], []
    n = 0
    for x in xs:
        ring = [dented((x, y, z)) for y, z in section(x)]
        n = len(ring)
        v += ring
    for j in range(len(xs) - 1):
        a, b = j * n, (j + 1) * n
        f += [(a + k, a + (k + 1) % n, b + (k + 1) % n, b + k) for k in range(n)]
    if close[0]:
        f.append(tuple(range(n))[::-1])
    if close[1]:
        f.append(tuple(range((len(xs) - 1) * n, len(xs) * n)))
    return v, f


def _stations():
    nose = [-3.92 + 0.64 * (1 - math.cos(math.pi / 2 * i / 14)) for i in range(14)]
    n = 85
    return nose + [-3.28 + (BOOM + 3.28) * i / n for i in range(n + 1)]


def _shell(name, m, outer, inner, lining=None):
    """The cabin's skin as a solid, from `outer` to `inner` metres inside it,
    its inside face in `lining`."""
    v, f = _grid(_stations())
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in v]
    for q in f:
        bm.faces.new([vs[i] for i in q])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    normals = [p.normal.copy() for p in vs]
    a = [Vector(p) - n * outer for p, n in zip(v, normals)]
    b = [Vector(p) - n * inner for p, n in zip(v, normals)]
    sign = 1 if normals[len(v) // 2].dot(Vector(v[len(v) // 2]) - Vector((-0.5, 0, 1.5))) > 0 else -1
    bm.free()
    if sign < 0:
        a, b = [Vector(p) + n * outer for p, n in zip(v, normals)], [Vector(p) + n * inner for p, n in zip(v, normals)]
    k = len(v)
    ob = reb.mesh_object(name, a + b, f + [tuple(k + i for i in reversed(q)) for q in f], m)
    if lining:
        ob.data.materials.append(lining)
        for i, poly in enumerate(ob.data.polygons):
            poly.material_index = int(i >= len(f))
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=[q for q in bm.faces if len(q.verts) > 4])
    bm.to_mesh(ob.data)
    bm.free()
    return ob


# ---- Cutting it: windows and doors are outlines, pushed through the skin.

def rounded(points, r, steps=5):
    """A closed outline with its corners rounded to radius r."""
    out = []
    n = len(points)
    for i, p in enumerate(points):
        p = Vector(p)
        a, b = (Vector(points[i - 1]) - p), (Vector(points[(i + 1) % n]) - p)
        reach = min(r, a.length * 0.45, b.length * 0.45)
        a, b = p + a.normalized() * reach, p + b.normalized() * reach
        out += [a * (1 - t) ** 2 + p * 2 * t * (1 - t) + b * t * t for t in (s / steps for s in range(steps + 1))]
    return out


def side(points, sign, r=0.1):
    """An outline of (x, z) points on one side: (3D points clear of the skin, the way in)."""
    return [Vector((p.x, sign * 1.7, p.y)) for p in rounded([(x, z) for x, z in points], r)], Vector((0, -sign, 0))


SLOPE = Vector((-2.76 + 3.24, 0, 2.31 - 1.75)).normalized()
OUTWARD = Vector((-SLOPE.z, 0, SLOPE.x))


def windscreen(sign):
    """One pane of the windscreen, square to its slope."""
    flat = rounded([(0.045, 0.0), (0.74, -0.02), (0.83, 0.12), (0.86, 0.7), (0.78, 0.77), (0.045, 0.77)], 0.08)
    return [Vector((-3.26, 0, 1.72)) + SLOPE * p.y + Vector((0, sign * p.x, 0)) + OUTWARD * 0.24 for p in flat], -OUTWARD


def chin(sign):
    """A chin window, round the bottom of the nose, seen from ahead and below."""
    d = Vector((0.62, -sign * 0.42, 0.66)).normalized()
    u = Vector((0, 0, 1)).cross(d).normalized() * -sign
    w = d.cross(u) * -sign
    at = Vector((-3.62, sign * 0.56, 0.93))
    flat = rounded([(-0.36, -0.3), (0.4, -0.36), (0.46, 0.2), (0.12, 0.32), (-0.34, 0.28)], 0.12)
    return [at + u * p.x + w * p.y - d * 0.8 for p in flat], d


def skylight(sign):
    return [Vector((p.x, sign * p.y, 2.9)) for p in rounded([(-2.46, 0.14), (-2.0, 0.14), (-2.0, 0.74), (-2.42, 0.74)], 0.07)], Vector((0, 0, -1))


CREW_GLASS = [(-2.93, 1.38), (-2.1, 1.38), (-2.1, 2.14), (-2.55, 2.14)]
PANEL_GLASS = [(-1.63, 1.42), (-1.24, 1.42), (-1.24, 2.08), (-1.63, 2.08)]
CABIN_GLASS = ([(-0.98, 1.42), (-0.26, 1.42), (-0.26, 2.08), (-0.98, 2.08)], [(-0.09, 1.42), (0.65, 1.42), (0.65, 2.08), (-0.09, 2.08)])
CREW_DOOR = [(-3.04, 0.9), (-1.95, 0.9), (-1.95, 2.26), (-2.62, 2.26), (-3.04, 1.42)]
CABIN_OPEN = [(-1.75, 0.9), (0.84, 0.9), (0.84, 2.28), (-1.75, 2.28)]
CABIN_DOOR = [(-1.14, 0.9), (0.84, 0.9), (0.84, 2.28), (-1.14, 2.28)]


COWL = [(0.72, 0.44, 2.36, 2.75, 3.4), (0.76, 0.52, 2.3, 2.81, 3.4), (1.3, 0.52, 2.2, 2.81, 3.2), (1.75, 0.45, 2.1, 2.76, 3.0), (1.92, 0.36, 2.1, 2.7, 2.6), (1.94, 0.28, 2.14, 2.66, 2.4)]


def _prism(name, outlines, m, deep=1.0):
    """One object of the outlines, each pushed `deep` metres along its way in."""
    v, f = [], []
    for points, way in outlines:
        k, n = len(v), len(points)
        v += points + [p + way * deep for p in points]
        f += [tuple(range(k, k + n)), tuple(range(k + 2 * n - 1, k + n - 1, -1))]
        f += [(k + i, k + n + i, k + n + (i + 1) % n, k + (i + 1) % n) for i in range(n)]
    ob = reb.mesh_object(name, v, f, m, smooth=False)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def _cut(ob, tool, how="DIFFERENCE", keep=False):
    """ob with the tool taken off it (or only what lies inside the tool), made real."""
    mod = ob.modifiers.new("Cut", "BOOLEAN")
    mod.operation, mod.object, mod.solver, mod.material_mode = how, tool, "EXACT", "TRANSFER"
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear()
    ob.data = me
    if not keep:
        bpy.data.objects.remove(tool)
    _by_angle(ob)
    return ob


def _by_angle(ob, degrees=38):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(degrees))


def _skin_tree():
    v, f = _grid(_stations())
    return BVHTree.FromPolygons([Vector(p) for p in v], f)


def _on_skin(tree, points, way, lift=0.0):
    """Each point carried along `way` onto the skin: [(place, normal)]."""
    out = []
    for p in points:
        at, normal, _, _ = tree.ray_cast(p, way)
        if at is None:
            continue
        if normal.dot(way) > 0:
            normal = -normal
        out.append((at + normal * lift, normal))
    return out


def _lay_on(tree, ob, lift=0.004):
    """Flatten side lettering onto the skin it is painted on."""
    bpy.context.view_layer.update()
    out = ob.matrix_world.copy()
    back = out.inverted()
    for p in ob.data.vertices:
        q = out @ p.co
        sign = 1 if q.y > 0 else -1
        hit = _on_skin(tree, [Vector((q.x, sign * 1.9, q.z))], Vector((0, -sign, 0)), lift)
        if hit:
            p.co = back @ hit[0][0]
    ob.data.update()
    return ob


def bead(name, m, path, width, height, closed=True):
    """A flat strip `width` wide and `height` proud along path [(place,
    normal)] on the skin: a window's frame, a seam, a rail."""
    v, f = [], []
    n = len(path)
    for i, (p, normal) in enumerate(path):
        a = path[i - 1][0] if closed or i else p
        b = path[(i + 1) % n][0] if closed or i < n - 1 else p
        t = (b - a)
        t = t.normalized() if t.length > 1e-6 else Vector((1, 0, 0))
        s = t.cross(normal).normalized() * (width / 2)
        up = normal * height
        v += [p - s - normal * 0.01, p - s * 0.8 + up, p + s * 0.8 + up, p + s - normal * 0.01]
    for i in range(n if closed else n - 1):
        a, b = 4 * i, 4 * ((i + 1) % n)
        f += [(a + k, b + k, b + (k + 1) % 4, a + (k + 1) % 4) for k in range(4)]
    return reb.mesh_object(name, v, f, m, smooth=False)


# ---- Paint.

NAVY, WHITE, GOLD = (0.022, 0.045, 0.11), (0.62, 0.63, 0.6), (0.6, 0.36, 0.05)


def paint(name="Bravo paint"):
    """The livery, laid on by where a point is on the machine: navy over
    all, a white band from the nose to the tail with a gold line on it, black
    ahead of the windscreen; seams, chips and scrapes, mud thrown up the
    belly and soot back from the burst engine."""
    m, nodes, links, bsdf = reb.nodes_material(name)
    m["worn"] = True
    N = lambda op, a, b=None, clamp=False: kit._nmath(nodes, links, op, a, b, clamp)
    at = nodes.new("ShaderNodeTexCoord").outputs["Object"]
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(at, sep.inputs[0])
    x, z = sep.outputs["X"], sep.outputs["Z"]

    def fuzz(scale, detail=5, stretch=(1, 1, 1), rough=0.6):
        mp = nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = stretch
        links.new(at, mp.inputs["Vector"])
        n = nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value, n.inputs["Roughness"].default_value = scale, detail, rough
        links.new(mp.outputs[0], n.inputs["Vector"])
        return n.outputs["Fac"]

    def between(v, lo, hi):
        return N("MULTIPLY", N("GREATER_THAN", v, lo), N("LESS_THAN", v, hi))

    # The band runs level along the cabin and climbs with the boom.
    climb = nodes.new("ShaderNodeMapRange")
    for k, val in zip(("From Min", "From Max", "To Min", "To Max"), (0.9, 7.0, 0.0, 0.92)):
        climb.inputs[k].default_value = val
    links.new(x, climb.inputs["Value"])
    h = N("SUBTRACT", z, climb.outputs["Result"])
    colour = kit._mix(nodes, links, kit._smooth(nodes, links, fuzz(1.2), 0.3, 0.7), NAVY, tuple(c * 1.35 for c in NAVY))
    colour = kit._mix(nodes, links, between(h, 1.0, 1.29), colour, WHITE)
    colour = kit._mix(nodes, links, between(h, 1.315, 1.345), colour, GOLD)
    glare = N("MULTIPLY", N("LESS_THAN", x, -3.2), N("GREATER_THAN", z, 1.42))
    colour = kit._mix(nodes, links, glare, colour, (0.012, 0.012, 0.014))
    # Seams between the panels: thin dark lines round it at the frames.
    seams = reb.ramp(nodes, links, N("DIVIDE", N("ADD", x, 4.0), 13.0), [(0.0, (1, 1, 1)), (1.0, (1, 1, 1))])
    seams.color_ramp.interpolation = "CONSTANT"
    for sx in (-1.85, -1.2, 0.9, 1.45, 2.05, 2.66, 3.6, 4.6, 5.4, 6.4, 7.2):
        for d, c in ((-0.007, 0.35), (0.007, 1.0)):
            seams.color_ramp.elements.new((sx + d + 4.0) / 13.0).color = (c, c, c, 1)
    dark = nodes.new("ShaderNodeMix")
    dark.data_type, dark.blend_type = "RGBA", "MULTIPLY"
    dark.inputs["Factor"].default_value = 1.0
    links.new(colour, dark.inputs["A"])
    links.new(seams.outputs["Color"], dark.inputs["B"])
    colour = dark.outputs["Result"]
    # Chips and long scrapes down to the metal.
    chips = N("MULTIPLY", N("GREATER_THAN", fuzz(30, 3), 0.69), N("GREATER_THAN", fuzz(1.6), 0.56))
    scrape = N("MULTIPLY", N("GREATER_THAN", fuzz(5, 4, (0.2, 1, 6.5)), 0.67), N("GREATER_THAN", fuzz(0.9, 3), 0.55))
    bare = N("MAXIMUM", chips, N("MULTIPLY", scrape, 0.8))
    colour = kit._mix(nodes, links, N("MULTIPLY", bare, 0.7), colour, (0.2, 0.2, 0.2))
    # Mud up from the belly, soot back from the engine, both ragged.
    mud = kit._smooth(nodes, links, N("ADD", N("SUBTRACT", 0.86, z), N("MULTIPLY", N("SUBTRACT", fuzz(3.5, 8, rough=0.7), 0.5), 1.1)), -0.05, 0.16)
    colour = kit._mix(nodes, links, N("MULTIPLY", mud, 0.85), colour, (0.07, 0.05, 0.034))
    # Back along the boom, where the wind of the way down laid it.
    aft = N("SUBTRACT", x, 1.25)
    aft = N("ADD", N("MULTIPLY", N("MAXIMUM", aft, 0.0), 0.3), N("MULTIPLY", N("MINIMUM", aft, 0.0), 1.1))
    up = N("SUBTRACT", N("SUBTRACT", z, 2.62), N("MULTIPLY", N("MAXIMUM", N("SUBTRACT", x, 1.8), 0.0), -0.12))
    across = N("SUBTRACT", sep.outputs["Y"], 0.35)
    far = N("SQRT", N("ADD", N("ADD", N("MULTIPLY", aft, aft), N("MULTIPLY", up, up)), N("MULTIPLY", N("MULTIPLY", across, across), 0.55)))
    black = kit._smooth(nodes, links, N("ADD", N("SUBTRACT", 0.62, far), N("MULTIPLY", N("SUBTRACT", fuzz(2.6, 8, (0.5, 1, 1), 0.7), 0.5), 1.2)), -0.12, 0.34)
    colour = kit._mix(nodes, links, N("MULTIPLY", black, 0.95), colour, (0.006, 0.006, 0.006))
    links.new(colour, bsdf.inputs["Base Color"])
    dull = N("MAXIMUM", mud, black)
    links.new(N("ADD", N("ADD", 0.26, N("MULTIPLY", fuzz(7, 5), 0.22)), N("MULTIPLY", dull, 0.45), clamp=True), bsdf.inputs["Roughness"])
    reb.bumped(nodes, links, bsdf, fuzz(9, 6), 0.1, 0.01)
    return m


def clear(name="Canopy perspex", tint=(0.42, 0.5, 0.5)):
    """Perspex: tinted, dirty, and bright with the sky where it is seen edge on."""
    m, nodes, links, bsdf = reb.nodes_material(name)
    m["worn"] = True
    nodes.remove(bsdf)
    through = nodes.new("ShaderNodeBsdfTransparent")
    through.inputs["Color"].default_value = (*tint, 1)
    shine = nodes.new("ShaderNodeBsdfGlossy")
    shine.inputs["Roughness"].default_value = 0.06
    shine.inputs["Color"].default_value = (0.9, 0.95, 1.0, 1)
    dirt = nodes.new("ShaderNodeBsdfDiffuse")
    dirt.inputs["Color"].default_value = (0.1, 0.095, 0.085, 1)
    fres = nodes.new("ShaderNodeFresnel")
    fres.inputs["IOR"].default_value = 1.75
    grime = kit._smooth(nodes, links, reb.noise_tex(nodes, links, 1.6, 3, 0.5).outputs["Fac"], 0.2, 0.9)
    a = nodes.new("ShaderNodeMixShader")
    links.new(kit._nmath(nodes, links, "MULTIPLY", grime, 0.28), a.inputs["Fac"])
    links.new(through.outputs[0], a.inputs[1])
    links.new(dirt.outputs[0], a.inputs[2])
    b = nodes.new("ShaderNodeMixShader")
    links.new(fres.outputs[0], b.inputs["Fac"])
    links.new(a.outputs[0], b.inputs[1])
    links.new(shine.outputs[0], b.inputs[2])
    links.new(b.outputs[0], nodes["Material Output"].inputs["Surface"])
    return m


def blade_paint():
    """A rotor blade: dark grey, worn bright along the edge it cuts with, its last half metre yellow."""
    m, nodes, links, bsdf = reb.nodes_material("Rotor blade")
    m["worn"] = True
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(nodes.new("ShaderNodeTexCoord").outputs["Object"], sep.inputs[0])
    N = lambda op, a, b=None: kit._nmath(nodes, links, op, a, b)
    worn = kit._smooth(nodes, links, reb.noise_tex(nodes, links, 3, 8, 0.7).outputs["Fac"], 0.35, 0.7)
    colour = kit._mix(nodes, links, worn, (0.05, 0.052, 0.055), (0.1, 0.1, 0.1))
    colour = kit._mix(nodes, links, N("GREATER_THAN", sep.outputs["X"], 6.82), colour, (0.62, 0.4, 0.05))
    colour = kit._mix(nodes, links, N("MULTIPLY", N("GREATER_THAN", sep.outputs["Y"], 0.115), 0.7), colour, (0.42, 0.42, 0.42))
    links.new(colour, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.42
    return m


def _panel_paint():
    """A cowl panel's outside: navy with the white band across it, burnt at its ragged edges."""
    m, nodes, links, bsdf = reb.nodes_material("Cowl panel")
    m["worn"] = True
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(nodes.new("ShaderNodeTexCoord").outputs["Object"], sep.inputs[0])
    N = lambda op, a, b=None: kit._nmath(nodes, links, op, a, b)
    band = N("MULTIPLY", N("GREATER_THAN", sep.outputs["Y"], -0.06), N("LESS_THAN", sep.outputs["Y"], 0.2))
    colour = kit._mix(nodes, links, band, tuple(c * 1.3 for c in NAVY), WHITE)
    burnt = kit._smooth(nodes, links, N("ADD", reb.noise_tex(nodes, links, 3.5, 7, 0.7).outputs["Fac"], N("MULTIPLY", N("ABSOLUTE", sep.outputs["X"]), 0.45)), 0.56, 0.78)
    links.new(kit._mix(nodes, links, burnt, colour, (0.012, 0.011, 0.01)), bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.5
    return m


class Mats:
    """The machine's materials, made once for every part of it in a scene."""

    def __init__(self):
        self.paint = paint()
        self.glass = clear()
        self.frame = reb.mat_plain("Window frame", (0.02, 0.021, 0.024), 0.45)
        self.dark = reb.mat_plain("Cabin dark", (0.02, 0.021, 0.022), 0.75)
        self.lining = reb.mat_surface("Cabin lining", [(0.0, (0.09, 0.1, 0.085)), (0.6, (0.16, 0.17, 0.14)), (1.0, (0.21, 0.21, 0.17))], scale=9, rough=0.9, bump=0.7)
        self.floor = reb.mat_surface("Cabin floor", [(0.0, (0.05, 0.052, 0.055)), (0.7, (0.11, 0.115, 0.12)), (1.0, (0.2, 0.2, 0.2))], scale=6, rough=0.6, bump=0.2)
        self.seat = reb.mat_surface("Seat webbing", [(0.0, (0.2, 0.035, 0.02)), (0.7, (0.33, 0.06, 0.03)), (1.0, (0.24, 0.08, 0.05))], scale=14, rough=0.85, bump=0.4)
        self.cushion = reb.mat_surface("Crew seat", [(0.0, (0.05, 0.055, 0.045)), (1.0, (0.13, 0.135, 0.11))], scale=10, rough=0.8, bump=0.3)
        self.metal = reb.mat_metal("Bare alloy", (0.42, 0.42, 0.42), 0.42)
        self.steel = reb.mat_surface("Rotor steel", [(0.0, (0.05, 0.05, 0.052)), (0.7, (0.12, 0.12, 0.125)), (1.0, (0.24, 0.23, 0.22))], scale=14, rough=0.4, bump=0.2)
        self.burnt = reb.mat_surface("Scorched metal", [(0.0, (0.008, 0.008, 0.008)), (0.6, (0.035, 0.03, 0.028)), (1.0, (0.12, 0.065, 0.035))], scale=6, rough=0.75, bump=0.5)
        self.panel = _panel_paint()
        self.blade = blade_paint()
        self.navy = reb.mat_plain("Navy lettering", NAVY, 0.5)
        self.white = reb.mat_plain("White lettering", WHITE, 0.5)
        self.red = reb.mat_plain("Rotor red", (0.5, 0.03, 0.02), 0.5)
        self.scrap = reb.mat_surface("Burnt cowling", [(0.0, (0.008, 0.008, 0.008)), (0.5, (0.03, 0.026, 0.024)), (0.62, (0.02, 0.035, 0.08)), (1.0, NAVY)], scale=3.5, rough=0.6, bump=0.3)
        self.dial = reb.mat_plain("Dial", (0.5, 0.5, 0.46), 0.4)


# ---- Rotor blades.

def blade(name, m, r0=0.95, r1=7.3, droop=0.45, chord=0.53):
    """A main rotor blade along its own +x, r0 to r1 metres out from the
    mast, its tip hanging `droop` metres low as they do at rest."""
    outline = [(-0.5, 0.0), (-0.3, 0.035), (0.0, 0.058), (0.25, 0.062), (0.4, 0.045), (0.47, 0.02), (0.48, 0.0),
               (0.47, -0.018), (0.4, -0.036), (0.25, -0.046), (0.0, -0.042), (-0.3, -0.022)]
    steps = 40
    n = len(outline)
    v, f = [], []
    for i in range(steps + 1):
        r = r0 + (r1 - r0) * i / steps
        v += [(r, a * chord, b * chord - droop * ((r - r0) / (r1 - r0)) ** 2) for a, b in outline]
    for i in range(steps):
        a, b = i * n, (i + 1) * n
        f += [(a + k, a + (k + 1) % n, b + (k + 1) % n, b + k) for k in range(n)]
    f += [tuple(range(n))[::-1], tuple(range(steps * n, steps * n + n))]
    ob = reb.mesh_object(name, v, f, m.blade)
    _by_angle(ob, 30)
    return ob


def _fin(name, m, corners, thick):
    """A tapered slab through four corners (leading root, leading tip,
    trailing tip, trailing root), `thick` at its root and half that at its tip."""
    lr, lt, tt, tr = (Vector(c) for c in corners)
    normal = (lt - lr).cross(tr - lr).normalized()
    v, f = [], []
    for s in range(9):
        t = s / 8
        a, b = lr.lerp(lt, t), tr.lerp(tt, t)
        w = thick * (1 - 0.5 * t)
        ring = [(0.0, 0.0), (0.08, 0.6), (0.3, 1.0), (0.65, 0.7), (1.0, 0.08), (1.0, -0.08), (0.65, -0.7), (0.3, -1.0), (0.08, -0.6)]
        v += [a.lerp(b, u) + normal * h * w / 2 for u, h in ring]
    n = 9
    for s in range(8):
        f += [(s * n + k, s * n + (k + 1) % n, (s + 1) * n + (k + 1) % n, (s + 1) * n + k) for k in range(n)]
    f += [tuple(range(n))[::-1], tuple(range(8 * n, 9 * n))]
    ob = reb.mesh_object(name, v, f, m)
    _by_angle(ob, 30)
    return ob


def _tail(m, tree):
    """The tail boom and all that is on it: the drive shaft's cover, the
    tailplane, the fin, the tail rotor. Returns the parts, the boom and the fin first."""
    n = 60
    v, f = _grid([BOOM - 0.05 + (8.1 - BOOM + 0.05) * i / n for i in range(n + 1)])
    parts = [reb.mesh_object("Tail boom", v, f, m.paint)]
    parts.append(_fin("Tail fin", m.paint, [(7.2, 0, 2.36), (8.42, 0, 3.64), (8.86, 0, 3.6), (8.1, 0, 2.02)], 0.16))
    parts.append(kit.loft("Drive shaft cover", [(1.95, 0.09, 2.1, 2.36, 3.0), (2.8, 0.08, 1.98, 2.19, 3.0), (5.5, 0.07, 2.18, 2.35, 3.0), (7.25, 0.06, 2.34, 2.47, 3.0)], [m.paint], ring=14))
    for sign in (1, -1):
        root = Vector((5.49, sign * 0.17, 1.93))
        tip = Vector((0, sign * 1.25, 0))
        parts.append(_fin("Tailplane", m.navy, [root, root + tip + Vector((0.06, 0, 0)), root + tip + Vector((0.72, 0, 0)), root + Vector((0.78, 0, 0))], 0.11))
    # The tail rotor, on the fin's far side, red and white to its tips.
    hub = Vector((8.5, -0.24, 3.46))
    parts.append(kit.rod("Tail rotor shaft", m.steel, hub + Vector((0, 0.24, 0)), hub - Vector((0, 0.1, 0)), 0.05, 10))
    parts.append(reb.prim("cyl", "Tail gearbox", m.steel, hub + Vector((-0.02, 0.18, 0)), (0.26, 0.26, 0.2), rot=(math.pi / 2, 0, 0), segments=14))
    parts.append(reb.prim("cube", "Tail rotor hub", m.steel, hub, (0.34, 0.07, 0.12), rot=(0, 0.75, 0), bevel=0.01))
    along, across = Vector((math.cos(0.75), 0, -math.sin(0.75))), Vector((math.sin(0.75), 0, math.cos(0.75))) * 0.105
    for sign in (1, -1):
        for a, b, colour in ((0.16, 0.75, m.white), (0.75, 0.92, m.red), (0.92, 1.09, m.white), (1.09, 1.3, m.red)):
            d = along * sign
            parts.append(_fin("Tail rotor blade", colour, [hub + d * a + across, hub + d * b + across, hub + d * b - across, hub + d * a - across], 0.035))
    parts.append(kit.tube("Tail skid", m.steel, [(7.9, 0, 2.08), (8.6, 0, 1.96), (9.15, 0, 1.98)], 0.022))
    boom = BVHTree.FromPolygons([Vector(p) for p in v], f)
    for sign in (1, -1):
        x = 4.55
        words = kit.text("Boom lettering", "S.T.A.R.S.", m.navy, (x, sign * 0.6, 1.145 + (x - 0.9) * 0.1508), size=0.27)
        words.rotation_euler = (math.pi / 2, sign * 0.1508, 0 if sign < 0 else math.pi)
        parts.append(_lay_on(boom, words))
        number = kit.text("Fin number", "02", m.white, (8.18, sign * 0.13, 2.86), size=0.3)
        number.rotation_euler = (math.pi / 2, 0, 0 if sign < 0 else math.pi)
        parts.append(number)
    return parts


def scrap(name, m, size=(0.8, 0.5), bend=0.9, seed=1, painted=False):
    """A torn-off piece of the engine's cowl, bent and ragged, round its own
    middle. painted: its livery still shows."""
    nx, ny = 14, 9
    v, f = [], []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, w = i / nx - 0.5, j / ny - 0.5
            edge = max(0.0, max(abs(u), abs(w)) - 0.36) / 0.14
            k = 1 - 0.55 * edge * abs(noise.noise(Vector((u * 9, w * 9, seed)))) * 2
            a = u * bend * k
            r = size[0] / max(bend, 0.05)
            crease = 0.06 * noise.noise(Vector((u * 4, w * 4, seed + 7)))
            v.append((math.sin(a) * r, w * size[1] * k, r * (1 - math.cos(a)) + crease))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            f.append((a, a + 1, a + nx + 2, a + nx + 1))
    ob = reb.mesh_object(name, v, f, m.panel if painted else m.scrap)
    ob.modifiers.new("Sheet", "SOLIDIFY").thickness = 0.008
    return ob


# ---- The machine.

class Airframe:
    def __init__(self, root):
        self.root = root
        self.parts = []
        self.solid = []      # what can stand in front of her
        self.rotor = None    # turn it about its own z

    def add(self, *obs):
        """Hang things on the machine, where they are now in its own frame."""
        for ob in obs:
            if ob is None:
                continue
            ob.parent = self.root
            ob.matrix_parent_inverse = Matrix.Identity(4)
            self.parts.append(ob)
        return obs[0]


def airframe(m=None, slid=1.9, swung=1.3, seed=5):
    """The whole machine. On the pilot's side the cabin door stands slid back
    `slid` metres and the pilot's own door swung `swung` radians open.
    Returns an Airframe."""
    m = m or Mats()
    rng = random.Random(seed)
    root = bpy.data.objects.new("Helicopter", None)
    bpy.context.scene.collection.objects.link(root)
    a = Airframe(root)
    tree = _skin_tree()

    # ---- The skin, its windows and doors cut out of it.
    panes = {"screen +": windscreen(1), "screen -": windscreen(-1), "chin +": chin(1), "chin -": chin(-1), "sky +": skylight(1), "sky -": skylight(-1),
             "crew -": side(CREW_GLASS, -1), "panel -": side(PANEL_GLASS, -1), "cabin -": side(CABIN_GLASS[0], -1), "cabin2 -": side(CABIN_GLASS[1], -1)}
    openings = [side(CREW_DOOR, 1, 0.07), side(CABIN_OPEN, 1, 0.07)]
    # A side cutter starts 1.7 m out and stops short of the windscreen's.
    reach = {"screen": 0.46, "chin": 1.05, "sky": 0.62}
    skin = _shell("Fuselage", m.paint, 0.0, SKIN, m.lining)
    for key, pane in panes.items():
        _cut(skin, _prism("Cutter", [pane], m.frame, reach.get(key.split()[0], 0.8)))
    for o in openings:
        _cut(skin, _prism("Cutter", [o], m.frame, 0.83))
    a.add(skin)
    a.solid.append(skin)
    glazing = _shell("Glass", m.glass, 0.012, 0.02)
    for key in panes:
        pane = glazing.copy()
        pane.data = glazing.data.copy()
        pane.name = f"Glass, {key}"
        bpy.context.scene.collection.objects.link(pane)
        a.add(_cut(pane, _prism("Cutter", [panes[key]], m.glass, reach.get(key.split()[0], 0.8)), "INTERSECT"))
    for key, (points, way) in panes.items():
        a.add(bead(f"Frame, {key}", m.frame, _on_skin(tree, points, way), 0.05, 0.014))
    for points, way in openings:
        a.add(bead("Door sill", m.frame, _on_skin(tree, points, way), 0.04, 0.01))
    for shape in (CREW_DOOR, CABIN_DOOR, [(-1.75, 0.9), (-1.16, 0.9), (-1.16, 2.28), (-1.75, 2.28)]):
        points, way = side(shape, -1, 0.07)
        a.add(bead("Door seam", m.dark, _on_skin(tree, points, way), 0.016, 0.003))
    # The bar down each crew window, the windscreen's wipers.
    points = [Vector((-2.5, -1.7, 1.38 + 0.076 * i)) for i in range(11)]
    a.add(bead("Window bar", m.frame, _on_skin(tree, points, Vector((0, 1, 0))), 0.035, 0.012, closed=False))
    for sign in (1, -1):
        b = _on_skin(tree, [Vector((-3.25, sign * 0.3, 1.74)) + SLOPE * 0.06 * i + Vector((0, sign * 0.045 * i, 0)) + OUTWARD * 0.3 for i in range(9)], -OUTWARD, 0.02)
        a.add(bead("Wiper", m.dark, b, 0.018, 0.012, closed=False))

    # ---- The cabin door on the pilot's side, slid back on its rail; its small panel folded forward.
    whole = _shell("Cabin door", m.paint, 0.0, 0.035, m.lining)
    door_ = _cut(whole, _prism("Cutter", [side(CABIN_DOOR, 1, 0.07)], m.frame, 0.83), "INTERSECT")
    for g in CABIN_GLASS:
        _cut(door_, _prism("Cutter", [side(g, 1)], m.frame, 0.83))
    moved = [door_]
    for g in CABIN_GLASS:
        pane = glazing.copy()
        pane.data = glazing.data.copy()
        bpy.context.scene.collection.objects.link(pane)
        points, way = side(g, 1)
        moved.append(_cut(pane, _prism("Cutter", [(points, way)], m.glass, 0.83), "INTERSECT"))
        moved.append(bead("Door window frame", m.frame, _on_skin(tree, points, way), 0.05, 0.014))
    moved.append(_lay_on(tree, kit.text("Door lettering", "S.T.A.R.S.", m.navy, (-0.15, 1.35, 1.145), size=0.29, rot=(math.pi / 2, 0, math.pi))))
    moved.append(kit.rod("Door handle", m.metal, (-1.02, 1.33, 1.32), (-0.84, 1.33, 1.32), 0.014, 6))
    for ob in moved:
        ob.location += Vector((slid, 0.085, 0.0))
        a.add(ob)
    a.solid.append(door_)
    for z in (0.885, 2.3):
        a.add(reb.prim("cube", "Door rail", m.steel, (1.1, 1.335 if z < 1 else 1.18, z), (3.7, 0.03, 0.035)))

    # ---- The pilot's door, swung forward on its hinge.
    leaf = _cut(_shell("Pilot's door", m.paint, 0.0, 0.035, m.lining), _prism("Cutter", [side(CREW_DOOR, 1, 0.07)], m.frame, 0.83), "INTERSECT")
    points, way = side(CREW_GLASS, 1)
    _cut(leaf, _prism("Cutter", [(points, way)], m.frame, 0.83))
    pane = glazing.copy()
    pane.data = glazing.data.copy()
    bpy.context.scene.collection.objects.link(pane)
    _cut(pane, _prism("Cutter", [(points, way)], m.glass, 0.83), "INTERSECT")
    bpy.data.objects.remove(glazing)
    hinge = bpy.data.objects.new("Pilot's door hinge", None)
    bpy.context.scene.collection.objects.link(hinge)
    hinge.location = _on_skin(tree, [Vector((-3.04, 1.7, 1.1))], Vector((0, -1, 0)))[0][0]
    for ob in (leaf, pane, bead("Pilot's window frame", m.frame, _on_skin(tree, points, way), 0.05, 0.014)):
        ob.parent = hinge
        ob.matrix_parent_inverse = Matrix.Translation(-hinge.location)
    hinge.rotation_euler = (0, 0, swung)
    a.add(hinge)

    # ---- Inside: the floor, the lining, the transmission's housing, the seats, the crew's panel.
    v, f = [], []
    xs = [-3.35 + 4.2 * i / 24 for i in range(25)]
    for x in xs:
        # As wide as the skin is at floor height.
        w = max((y for y, z in section(x) if abs(z - FLOOR) < 0.12), default=0.5) - 0.06
        v += [(x, -w, FLOOR), (x, w, FLOOR), (x, w * 0.92, FLOOR - 0.08), (x, -w * 0.92, FLOOR - 0.08)]
    for i in range(24):
        f += [(4 * i + k, 4 * i + 4 + k, 4 * i + 4 + (k + 1) % 4, 4 * i + (k + 1) % 4) for k in range(4)]
    a.add(reb.mesh_object("Cabin floor", v, f, m.floor, smooth=False))
    ring = [Vector((0.86, y * 0.965, 0.03 + z * 0.985)) for y, z in section(0.84)]
    a.add(reb.mesh_object("Cabin bulkhead", ring, [tuple(range(len(ring)))], m.lining, smooth=False))
    a.add(reb.prim("cube", "Transmission housing", m.lining, (0.28, 0, 1.66), (1.16, 0.98, 1.56), bevel=0.05))
    for y in (-0.33, 0, 0.33):
        a.add(reb.prim("cube", "Housing seam", m.dark, (-0.305, y, 1.66), (0.008, 0.012, 1.4)))
    for z in (1.25, 1.65, 2.05):
        a.add(reb.prim("cube", "Housing seam", m.dark, (-0.305, 0, z), (0.008, 0.9, 0.012)))
    # The troop seats: red webbing on alloy tube, along the housing and beside it.
    for y0, y1, x in ((-0.46, 0.46, -0.34), (0.55, 1.2, 0.74), (-1.2, -0.55, 0.74)):
        a.add(reb.prim("cube", "Troop seat", m.seat, (x - 0.24, (y0 + y1) / 2, FLOOR + 0.42), (0.44, y1 - y0, 0.03), rot=(0, 0.08, 0), bevel=0.01))
        for i in range(max(2, int((y1 - y0) / 0.16))):
            y = y0 + 0.06 + i * 0.16
            a.add(reb.prim("cube", "Seat back strap", m.seat, (x - 0.03, y, FLOOR + 0.8), (0.012, 0.07, 0.76), rot=(0, -0.08, 0)))
        for z in (0.42, 1.18):
            a.add(kit.rod("Seat tube", m.metal, (x - (0.46 if z < 1 else 0.0), y0, FLOOR + z), (x - (0.46 if z < 1 else 0.0), y1, FLOOR + z), 0.016, 6))
        for y in (y0, y1):
            a.add(kit.rod("Seat leg", m.metal, (x - 0.46, y, FLOOR), (x - 0.46, y, FLOOR + 0.42), 0.014, 6))
    for sign in (1, -1):
        x, y, z = PILOT.x, sign * PILOT.y, PILOT.z
        a.add(reb.prim("cube", "Crew seat pan", m.cushion, (x, y, z), (0.5, 0.5, 0.12), bevel=0.04))
        a.add(reb.prim("cube", "Crew seat back", m.cushion, (x + 0.27, y, z + 0.42), (0.11, 0.5, 0.8), rot=(0, 0.14, 0), bevel=0.04))
        a.add(reb.prim("cube", "Headrest", m.cushion, (x + 0.34, y, z + 0.9), (0.09, 0.27, 0.19), rot=(0, 0.14, 0), bevel=0.03))
        a.add(reb.prim("cube", "Seat armour", m.steel, (x + 0.24, y + sign * 0.27, z + 0.22), (0.26, 0.02, 0.4), bevel=0.01))
        a.add(reb.prim("cube", "Seat stand", m.steel, (x + 0.05, y, (z + FLOOR) / 2 - 0.03), (0.34, 0.36, z - FLOOR - 0.06)))
        a.add(kit.tube("Cyclic stick", m.dark, [(x - 0.5, y, FLOOR), (x - 0.5, y, FLOOR + 0.3), (x - 0.38, y, FLOOR + 0.42), (x - 0.4, y, FLOOR + 0.6)], 0.018, 8))
        a.add(reb.prim("cube", "Stick grip", m.dark, (x - 0.4, y, FLOOR + 0.64), (0.05, 0.05, 0.14), rot=(0, -0.2, 0), bevel=0.01))
    a.add(reb.prim("cube", "Instrument panel", m.dark, (-3.05, 0, 1.5), (0.16, 1.5, 0.4), rot=(0, -0.2, 0), bevel=0.02))
    a.add(reb.prim("cube", "Panel hood", m.dark, (-3.0, 0, 1.7), (0.34, 1.6, 0.03), rot=(0, 0.12, 0), bevel=0.01))
    for i in range(16):
        y, z = (-0.62 + 0.177 * (i % 8)), 1.6 - 0.17 * (i // 8)
        a.add(reb.prim("cyl", "Dial", m.dial, (-2.965 - 0.2 * (1.5 - z), y, z), (0.1, 0.1, 0.012), rot=(0, math.pi / 2 - 0.2, 0), segments=12))
        a.add(reb.prim("cyl", "Dial face", m.dark, (-2.958 - 0.2 * (1.5 - z), y, z), (0.078, 0.078, 0.012), rot=(0, math.pi / 2 - 0.2, 0), segments=12))
    a.add(reb.prim("cube", "Centre console", m.dark, (-2.6, 0, FLOOR + 0.22), (0.8, 0.26, 0.44), bevel=0.02))
    a.add(reb.prim("cube", "Overhead console", m.dark, (-2.2, 0, 2.37), (0.7, 0.3, 0.09), bevel=0.02))

    # ---- The engine deck: the fairing up to the mast, the intake, the cowl with its side burst, the exhaust.
    a.add(kit.loft("Mast fairing", [(-1.05, 0.1, 2.4, 2.47, 2.4), (-0.92, 0.3, 2.38, 2.58, 2.6), (-0.6, 0.46, 2.36, 2.74, 3.0), (-0.2, 0.5, 2.36, 2.8, 3.2), (0.38, 0.51, 2.36, 2.81, 3.4), (0.42, 0.44, 2.36, 2.75, 3.4)], [m.paint], ring=36))
    a.add(kit.loft("Air intake", [(0.38, 0.44, 2.36, 2.74, 3.2), (0.75, 0.44, 2.36, 2.74, 3.2)], [m.dark], ring=28))
    for i in range(5):
        a.add(kit.loft("Intake louvre", [(0.45 + 0.06 * i, 0.495, 2.36, 2.79, 3.4), (0.465 + 0.06 * i, 0.495, 2.36, 2.79, 3.4)], [m.frame], ring=28, subdiv=0))
    cowl = kit.loft("Engine cowl", COWL, [m.paint], ring=36)
    cowl.modifiers.new("Wall", "SOLIDIFY").thickness = 0.02
    # Blown out high on the pilot's side: a ragged hole, its edges peeled back.
    way = Vector((0, -0.78, -0.62)).normalized()
    u, w = Vector((1, 0, 0)), Vector((0, -0.62, 0.78)).normalized()
    middle = Vector((1.3, 0.34, 2.62))
    rim = []
    for i in range(26):
        t = math.tau * i / 26
        r = (1.0 if i % 2 else 0.74) * rng.uniform(0.88, 1.1)
        rim.append(middle + u * math.cos(t) * 0.47 * r + w * math.sin(t) * 0.33 * r - way * 0.8)
    _cut(cowl, _prism("Cutter", [(rim, way)], m.burnt, 1.0))
    outside = BVHTree.FromObject(kit.loft("Cowl skin", COWL, [m.paint], ring=36), bpy.context.evaluated_depsgraph_get())
    bpy.data.objects.remove(bpy.data.objects["Cowl skin"])
    seats = [h[0] for h in _on_skin(outside, rim, way)]
    v, f = [], []
    i = 0
    while i < len(seats) - 1:
        # Broad, uneven plates of sheet, some bent flat back and some barely lifted.
        j = min(len(seats) - 1, i + rng.choice((2, 3, 4, 5)))
        p, q = seats[i], seats[j]
        i = j + rng.choice((0, 0, 1))
        c = (p + q) / 2
        out = c - middle
        out = (out - way * out.dot(way)).normalized()
        long, curl = rng.uniform(0.07, 0.2), rng.uniform(0.3, 1.7)
        skew, tip = rng.uniform(-0.35, 0.35), rng.uniform(0.35, 0.85)
        k = len(v)
        for s in range(5):
            t = s / 4
            lift = out * long * math.sin(t * curl) + -way * long * (1 - math.cos(t * curl) + 0.5 * t) + (q - p) * skew * t * t
            wide_ = 1 - (1 - tip) * t
            v += [c + (p - c) * wide_ + lift * rng.uniform(0.9, 1.1), c + lift * rng.uniform(0.95, 1.2), c + (q - c) * wide_ + lift * rng.uniform(0.9, 1.1)]
        f += [(k + 3 * s + n, k + 3 * s + n + 1, k + 3 * s + n + 4, k + 3 * s + n + 3) for s in range(4) for n in (0, 1)]
    petals = reb.mesh_object("Cowl torn back", v, f, m.scrap)
    petals.modifiers.new("Sheet", "SOLIDIFY").thickness = 0.008
    a.add(petals)
    a.add(cowl)
    a.solid.append(cowl)
    a.add(kit.rod("Engine", m.burnt, (0.85, 0.12, 2.5), (1.85, 0.05, 2.48), 0.2, 16))
    a.add(reb.prim("cyl", "Combustor", m.steel, (1.42, 0.1, 2.5), (0.5, 0.5, 0.34), rot=(0, math.pi / 2, 0), segments=20, bevel=0.03))
    a.add(reb.prim("cyl", "Compressor flange", m.burnt, (1.02, 0.12, 2.5), (0.47, 0.47, 0.05), rot=(0, math.pi / 2, 0), segments=20))
    a.add(reb.prim("cube", "Gearbox", m.burnt, (1.02, 0.34, 2.46), (0.26, 0.16, 0.22), rot=(0.2, 0.1, 0.1), bevel=0.02))
    for k in range(7):
        x, h = rng.uniform(0.92, 1.6), rng.uniform(2.42, 2.66)
        q = Vector((x + rng.uniform(0.12, 0.34), 0.42 + rng.uniform(-0.06, 0.12), h + rng.uniform(-0.14, 0.16)))
        a.add(kit.tube("Burst pipe", m.steel if k % 3 else m.dark, [(x, 0.3, h), (x + 0.05, 0.42, h + 0.05), tuple(q), tuple(q + Vector((0.1, rng.uniform(0.0, 0.14), -0.08)))], rng.uniform(0.01, 0.022), 6))
    pipe = kit.loft("Exhaust", [(1.84, 0.2, 2.2, 2.6, 2.0), (2.1, 0.2, 2.23, 2.63, 2.0), (2.42, 0.22, 2.29, 2.73, 2.0)], [m.burnt], ring=24)
    pipe.data.materials.clear()
    pipe.data.materials.append(m.burnt)
    a.add(pipe)
    a.add(reb.prim("cyl", "Exhaust mouth", m.dark, (2.4, 0, 2.505), (0.36, 0.36, 0.02), rot=(0, math.pi / 2, 0), segments=24))
    a.add(_lay_on(tree, kit.text("Far side lettering", "S.T.A.R.S.", m.navy, (-0.15, -1.35, 1.145), size=0.29)))
    a.add(reb.prim("cyl", "Beacon", m.seat, (1.55, 0, 2.86), (0.13, 0.13, 0.13), segments=14))
    # Aerials, steps, pitot tubes, the landing light.
    a.add(_fin("Blade aerial", m.dark, [(-1.95, 0, 2.46), (-1.8, 0, 2.82), (-1.68, 0, 2.82), (-1.66, 0, 2.46)], 0.03))
    for sign in (1, -1):
        a.add(kit.rod("Pitot tube", m.metal, (-3.72, sign * 0.55, 1.42), (-4.12, sign * 0.55, 1.47), 0.014, 6))
    a.add(kit.rod("Whip aerial", m.dark, (-3.0, -0.95, 1.95), (-2.2, -1.02, 3.05), 0.006, 4))

    # ---- Under it: the skids on their bowed cross tubes.
    for sign in (1, -1):
        y = sign * 1.36
        a.add(kit.tube("Skid", m.steel, [(1.42, y, 0.05), (-1.9, y, 0.05), (-2.35, y, 0.08), (-2.75, y, 0.3)], 0.05))
        for x in (-1.72, 0.78):
            a.add(kit.tube("Cross tube", m.steel, [(x, y, 0.05), (x, sign * 1.3, 0.26), (x, sign * 1.05, 0.46), (x, sign * 0.6, 0.53), (x, 0, 0.53)], 0.042))
        a.add(reb.prim("cube", "Step", m.steel, (-2.35, sign * 1.3, 0.5), (0.3, 0.16, 0.03)))
        a.add(kit.rod("Step strut", m.steel, (-2.35, sign * 1.3, 0.5), (-2.35, sign * 0.7, 0.62), 0.018, 6))

    # ---- The tail.
    tail = _tail(m, tree)
    a.add(*tail)
    a.solid += tail[:2]

    # ---- The mast, its controls, the head.
    a.add(reb.prim("cyl", "Swash plate", m.steel, (0, 0, 2.86), (0.46, 0.46, 0.12), segments=20))
    a.add(reb.prim("cone", "Mast boot", m.dark, (0, 0, 3.0), (0.3, 0.3, 0.2), top=0.65, segments=16))
    a.add(kit.rod("Mast", m.steel, (0, 0, 2.8), (0, 0, HUB + 0.02), 0.075, 14))
    a.add(reb.prim("cyl", "Mast collar", m.metal, (0, 0, 3.42), (0.24, 0.24, 0.09), segments=16))
    hub = bpy.data.objects.new("Rotor", None)
    bpy.context.scene.collection.objects.link(hub)
    hub.location = (0, 0, HUB)
    head = [reb.prim("cube", "Rotor yoke", m.steel, (0, 0, 0), (1.3, 0.24, 0.12), bevel=0.03), reb.prim("cube", "Rotor trunnion", m.steel, (0, 0, 0.05), (0.26, 0.42, 0.2), bevel=0.03)]
    for sign in (1, -1):
        head.append(reb.prim("cube", "Blade grip", m.steel, (sign * 0.84, 0, 0), (0.5, 0.19, 0.17), bevel=0.03))
        head.append(reb.prim("cyl", "Blade bolt", m.metal, (sign * 1.02, 0, 0), (0.17, 0.17, 0.24), segments=14))
        head.append(kit.rod("Drag brace", m.metal, (sign * 0.5, -0.16, 0.0), (sign * 1.3, -0.22, 0.0), 0.02, 6))
        head.append(kit.rod("Pitch link", m.steel, (sign * 0.2, 0.2, -1.08), (sign * 0.26, 0.24, -0.02), 0.018, 6))
        head.append(kit.rod("Stabiliser bar", m.steel, (0, 0, 0.17), (sign * 0.12, sign * 1.32, 0.17 + sign * 0.1), 0.02, 6))
        head.append(reb.prim("sphere", "Stabiliser weight", m.steel, (sign * 0.12, sign * 1.34, 0.17 + sign * 0.1), (0.12, 0.17, 0.1), segments=12))
    head += [blade("Rotor blade", m), blade("Rotor blade", m)]
    head[-1].rotation_euler = (0, 0, math.pi)
    for p in head:
        p.parent = hub
        p.matrix_parent_inverse = Matrix.Identity(4)
    a.add(hub)
    a.rotor = hub

    return a
