"""Set dressing for Rebecca's rooms: a Room that collects what the game needs
(floor, cameras, doors, things to check), the dead and what they left, and
the small movements every scene has. Builds on reb.py; run inside Blender.

A room's scene script, in metres with Blender's axes (x east, y south in the
game's Z, z up):

    import reb, kit
    room = kit.Room(bounds=(1.0, 1.0, 15.0, 12.0))     # x0, y0, x1, y1 of the walkable floor
    room.camera((2, 2, 3), (8, 7, 0.5), note="from the gate, at the bunkhouse")
    room.door("camp-yard", (14.2, 5.0, 15.0, 7.0), arrive=(13.6, 6.0), face=(-1, 0))
    room.check((6, 3, 7, 4), "A boot. The foot is still in it.")
    room.entry = "Someone has dragged a body through here."
    ... geometry, lights ...
    anim = kit.Anim(16)
    anim.flicker(lamp_light, lamp_mat)
    anim.flies((6.5, 3.5, 0.4))
    room.export(anim)

A door is where she leaves (`zone`) and, for the way back in, where she
stands and which way she faces when she arrives from that neighbour. The
generator (day/scripts.ts) pairs each door with the neighbour's door back.
Outdoor-to-outdoor doors walk (the dark path); doors into or out of a
building open, and are used with the action button.
"""
import json
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

import reb

OUT = os.environ.get("RE1_OUT", "renders")


def G(x, y, z=0.0):
    """A point in metres (x, y on the floor, z up) as game units."""
    return (reb.g(x), -reb.g(z), reb.g(y))


def angle(face):
    """A facing (dx, dy) on the floor as the game's angle: 0 east (+x), 1024 north (-y)."""
    a = math.degrees(math.atan2(-face[1], face[0])) % 360
    return round(a / 360 * 4096) % 4096


# ---------------------------------------------------------------------------
# The room
# ---------------------------------------------------------------------------


class Room:
    def __init__(self, bounds, inside=False, shift=(0.0, 0.0)):
        """`shift` (metres, x and y) moves the whole scene at export, to make
        room on one side: the game's floor must stay within 0.6-19 m. The
        scene is still written in its own coordinates."""
        self.bounds = bounds
        self.inside = inside
        self.shift = shift
        self.cameras = []
        self.eyes = []
        self.notes = []
        self.doors = []
        self.checks = []
        self.voids = []
        self.saves = {}
        self.items = []
        self.spots = []
        self.states = []
        self.entry = None
        self.underfoot = None
        self.floors = []

    def camera(self, eye, look, fov=190, note=""):
        self.cameras.append({"from": G(*eye), "to": G(*look), "fov": fov})
        self.notes.append(note)
        self.eyes.append(Vector(eye))

    def door(self, to, zone, arrive, face, walk=None, touch=None):
        """`to` is the neighbour's slug. walk: the dark-path walk (default for an
        outdoor room); touch: leaves on walking in (default when walking)."""
        walk = (not self.inside) if walk is None else walk
        x0, y0, x1, y1 = zone
        self.doors.append({
            "to": to,
            "zone": {"x0": reb.g(x0), "z0": reb.g(y0), "x1": reb.g(x1), "z1": reb.g(y1)},
            "arrive": {"x": reb.g(arrive[0]), "z": reb.g(arrive[1]), "angle": angle(face)},
            "walk": walk,
            "touch": walk if touch is None else touch,
        })

    def check(self, zone, text):
        """A place she can examine; `text` is up to a few short lines, '\\n' between pages."""
        x0, y0, x1, y1 = zone
        self.checks.append({"zone": {"x0": reb.g(x0), "z0": reb.g(y0), "x1": reb.g(x1), "z1": reb.g(y1)}, "text": text})

    def save_room(self, typewriter, box, lid):
        """The room's typewriter and item box: the zones she faces to use them,
        each the furniture's footprint and the strip of floor in front where
        she stands, as RE1's are; and the box's lid, as item_box() placed it."""
        rect = lambda r: {"x0": reb.g(r[0]), "z0": reb.g(r[1]), "x1": reb.g(r[2]), "z1": reb.g(r[3])}
        self.saves = {"typewriter": rect(typewriter), "box": rect(box), "lid": dict(lid)}
    def item(self, step, at):
        """Where the key item the plan's `step` gives lies (items/items.ts): `at`
        is (x, y, height) in metres, on the floor or on what it rests on."""
        x, y, z = at
        self.items.append({"step": step, "x": reb.g(x), "y": -reb.g(z), "z": reb.g(y)})

    def spot(self, step, zone):
        """Where she works the plan's `step` here (day/events.ts): the zone she
        stands in to use an item or press the action button, in metres."""
        x0, y0, x1, y1 = zone
        self.spots.append({"step": step, "zone": {"x0": reb.g(x0), "z0": reb.g(y0), "x1": reb.g(x1), "z1": reb.g(y1)}})

    def state(self, step, pose, motion=None, cameras=None, loop=False):
        """How the room looks once the plan's `step` has happened
        (day/events.ts, or a key item on a lock: scripts.ts): pose(True)
        makes the change, pose(False) undoes it. Rendered as a second background per
        camera and shown while the step's flag is set (room.ts looks the
        flag up). It may not move a mask() object, and the floor's walls
        stay as they were.

        motion=(frames, ticks) plays the change as it happens, through
        `cameras` (default all): pose(t) then poses it part way, t from 0
        to 1 (True is 1), so it must set things outright rather than move
        them by a step.
        loop=True renders the changed room through the scene's Anim too, for
        a change in moving light; loop=f also calls f(k) on loop frame k, for
        something that only moves once the change has happened (a wheel the
        water now turns), f(0) being its rest."""
        st = {"name": step, "bank": 1, "bit": -1, "set": pose}
        if motion:
            st["motion"] = {"frames": motion[0], "ticks": motion[1]}
        if cameras is not None:
            st["cameras"] = list(cameras)
        if loop:
            st["loop"] = loop
        self.states.append(st)

    def ground(self, kind):
        """What the floor is underfoot, for her footsteps (sound/ground.ts):
        earth, gravel, boards, rock, water, concrete, metal, lino or carpet.
        Every room says."""
        self.underfoot = kind

    def floor(self, rect, kind):
        """A part of the floor that is another kind underfoot than the room's
        ground: a boardwalk over mud, a puddle on rock. Where parts overlap,
        the first one given wins. A room has four kinds at most."""
        x0, y0, x1, y1 = rect
        self.floors.append({"kind": kind, "x0": reb.g(x0), "z0": reb.g(y0), "x1": reb.g(x1), "z1": reb.g(y1)})

    def void(self, rect):
        """Floor inside the bounds that is not there: a drop, a pit, deep water."""
        x0, y0, x1, y1 = rect
        self.voids.append({"x0": reb.g(x0), "z0": reb.g(y0), "x1": reb.g(x1), "z1": reb.g(y1)})

    def _apply_shift(self):
        """Move everything by self.shift: the scene's objects under one parent
        (so animated objects keep their keyframes), and every record."""
        dx, dy = self.shift
        if not dx and not dy:
            return
        root = bpy.data.objects.new("Scene shift", None)
        bpy.context.scene.collection.objects.link(root)
        root.location = (dx, dy, 0.0)
        for ob in list(bpy.data.objects):
            if ob is not root and ob.parent is None:
                ob.parent = root
        bpy.context.view_layer.update()
        gx, gz = reb.g(dx), reb.g(dy)
        x0, y0, x1, y1 = self.bounds
        self.bounds = (x0 + dx, y0 + dy, x1 + dx, y1 + dy)
        for c in self.cameras:
            c["from"] = (c["from"][0] + gx, c["from"][1], c["from"][2] + gz)
            c["to"] = (c["to"][0] + gx, c["to"][1], c["to"][2] + gz)
        rects = [d["zone"] for d in self.doors] + [c["zone"] for c in self.checks] + [sp["zone"] for sp in self.spots] + self.voids + self.floors
        if self.saves:
            rects += [self.saves["typewriter"], self.saves["box"]]
            self.saves["lid"]["x"] += gx
            self.saves["lid"]["z"] += gz
        for r in rects:
            r["x0"] += gx
            r["x1"] += gx
            r["z0"] += gz
            r["z1"] += gz
        for d in self.doors:
            d["arrive"]["x"] += gx
            d["arrive"]["z"] += gz
        for it in self.items:
            it["x"] += gx
            it["z"] += gz

    def _clear_lenses(self, reach=2.2):
        """Take needles and fern fronds off within `reach` metres of a camera's
        eye: the ragged spruces' low whorls hang at camera height, and a
        branch against the lens fills the shot."""
        foliage = ("Needles", "Fern")
        for ob in bpy.data.objects:
            if ob.type != "MESH" or not any(m and m.name.startswith(foliage) for m in ob.data.materials):
                continue
            corners = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
            middle = sum(corners, Vector()) / 8
            if all((middle - e).length > reach + (corners[0] - middle).length for e in self.eyes):
                continue
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            world = ob.matrix_world
            near = [f for f in bm.faces if any((world @ f.calc_center_median() - e).length < reach for e in self.eyes)]
            if near:
                bmesh.ops.delete(bm, geom=near, context="FACES")
                bm.to_mesh(ob.data)
            bm.free()

    def _fill(self, strength):
        """RE1's rooms are dim but their walls always read; ours went to black
        away from the lamps. An indoor room gets a soft warm light in the
        middle of its floor, unseen by the camera and in reflections, with
        soft shadows so corners stay dark, its power by the floor's area:
        enough to read the walls, not enough to flatten the lamps' pools."""
        if not self.inside or strength <= 0:
            return
        x0, y0, x1, y1 = self.bounds
        area = (x1 - x0) * (y1 - y0)
        light = bpy.data.lights.new("Room fill", "POINT")
        light.energy = strength * area
        light.color = (1.0, 0.88, 0.72)
        light.shadow_soft_size = 1.5
        ob = bpy.data.objects.new("Room fill", light)
        ob.location = ((x0 + x1) / 2, (y0 + y1) / 2, 1.7)
        ob.visible_camera = False
        ob.visible_glossy = False
        bpy.context.scene.collection.objects.link(ob)
        # The ceiling: the cameras sit just under it and the fill reaches it
        # at a grazing angle, so it went black in a band across the top of
        # the frame. What lights a real ceiling is the floor's bounce: a weak
        # light just under it, facing up, over most of the room.
        top = self._ceiling((x0 + x1) / 2, (y0 + y1) / 2)
        if top is None:
            return
        up = bpy.data.lights.new("Ceiling bounce", "AREA")
        up.shape = "RECTANGLE"
        up.size, up.size_y = (x1 - x0) * 0.8, (y1 - y0) * 0.8
        up.energy = 0.2 * strength * area
        up.color = (1.0, 0.9, 0.78)
        ob = bpy.data.objects.new("Ceiling bounce", up)
        ob.location = ((x0 + x1) / 2, (y0 + y1) / 2, top - 0.25)
        ob.rotation_euler = (math.pi, 0, 0)
        ob.visible_camera = False
        ob.visible_glossy = False
        bpy.context.scene.collection.objects.link(ob)

    def _ceiling(self, x, y):
        """The height of the ceiling straight up from the floor at (x, y), or
        None: the first rendered surface whose object spans most of the room
        (not a table, a lamp or a beam)."""
        dg = bpy.context.evaluated_depsgraph_get()
        x0, y0, x1, y1 = self.bounds
        z = 0.05
        while z < 12:
            hit, at, _n, _i, ob, _m = bpy.context.scene.ray_cast(dg, Vector((x, y, z)), Vector((0, 0, 1)), distance=12)
            if not hit:
                return None
            if not ob.hide_render and ob.dimensions.x >= 0.5 * (x1 - x0) and ob.dimensions.y >= 0.5 * (y1 - y0):
                return at.z
            z = at.z + 0.01
        return None

    def export(self, anim=None, samples=256, states=()):
        self._fill(float(os.environ.get("RE1_FILL") or "6"))
        self._clear_lenses()
        self._apply_shift()
        x0, y0, x1, y1 = self.bounds
        if min(x0, y0) < 0.6 or max(x1, y1) > 19.0:
            raise ValueError(f"the floor {self.bounds} is outside 0.6-19 m: shift the room or shrink it")
        print(f"[kit] {len(bpy.data.objects)} objects", flush=True)
        wear(float(os.environ.get("RE1_WEAR", "1.3")))
        x0, y0, x1, y1 = self.bounds
        if self.underfoot is None:
            raise ValueError("the room says nothing of its floor: call room.ground(kind)")
        extra = {
            "bounds": {"x0": reb.g(x0), "z0": reb.g(y0), "x1": reb.g(x1), "z1": reb.g(y1)},
            "ground": self.underfoot,
            "floors": self.floors,
            "voids": self.voids,
            "doors": self.doors,
            "checks": self.checks,
            "saves": self.saves or None,
            "items": self.items,
            "spots": self.spots,
            "entry": self.entry,
            "notes": self.notes,
        }
        reb.export(self.cameras, OUT, samples=samples, extra=extra,
                   anim=anim.spec() if anim and anim.moves else None, states=[*states, *self.states])


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------

_mats = {}


def mat(name):
    """The shared palette, made on first use."""
    if name in _mats:
        return _mats[name]
    s = reb.mat_surface
    m = {
        # Blood soaked into what it fell on: dark, matte and patchy, never
        # glossy paint (STYLE: the owner's review). "old blood" is browner.
        "blood": lambda: s("Blood", [(0.2, (0.04, 0.012, 0.008)), (0.45, (0.075, 0.018, 0.011)), (0.62, (0.11, 0.035, 0.02)), (0.8, (0.06, 0.03, 0.02))], scale=40, detail=6, rough=0.95, bump=0.1),
        "old blood": lambda: s("Old blood", [(0.0, (0.05, 0.008, 0.005)), (1.0, (0.14, 0.03, 0.015))], scale=14, rough=0.55, bump=0.2),
        "grime": lambda: s("Grime", [(0.0, (0.03, 0.025, 0.02)), (1.0, (0.08, 0.065, 0.05))], scale=9, rough=0.9, bump=0.2),
        "mud": lambda: s("Mud", [(0.0, (0.05, 0.035, 0.02)), (1.0, (0.13, 0.09, 0.055))], scale=5, rough=0.6, bump=0.5),
        "dirt": lambda: s("Dirt", [(0.0, (0.1, 0.075, 0.05)), (1.0, (0.2, 0.15, 0.1))], scale=6, bump=0.6),
        # Bare, trodden path: packed brown earth with grit, no grass on it.
        "trodden dirt": lambda: s("Trodden dirt", [(0.0, (0.03, 0.023, 0.016)), (0.35, (0.07, 0.052, 0.034)), (0.55, (0.1, 0.075, 0.05)), (0.75, (0.065, 0.05, 0.035)), (1.0, (0.15, 0.125, 0.095))], scale=11, detail=14, bump=0.8),
        # Ground under grass tufts: green-brown, so gaps between tufts read as more grass, not bald earth.
        "grassed earth": lambda: s("Grassed earth", [(0.0, (0.03, 0.035, 0.015)), (0.35, (0.05, 0.065, 0.025)), (0.65, (0.07, 0.085, 0.03)), (1.0, (0.09, 0.08, 0.04))], scale=4, detail=10, bump=0.4),
        # Wet tyre ruts: darker, slicker mud.
        "ruts": lambda: s("Rut mud", [(0.0, (0.018, 0.013, 0.009)), (0.5, (0.04, 0.03, 0.02)), (1.0, (0.065, 0.05, 0.034))], scale=7, rough=0.75, bump=0.7),
        "grass": lambda: s("Meadow", [(0.0, (0.06, 0.08, 0.025)), (0.5, (0.13, 0.15, 0.05)), (1.0, (0.2, 0.18, 0.09))], scale=1.5, bump=0.4),
        # Stones a few centimetres across: finer than this averages away at 320 x 240.
        "gravel": lambda: s("Gravel", [(0.0, (0.08, 0.075, 0.065)), (0.4, (0.2, 0.19, 0.17)), (0.6, (0.26, 0.25, 0.22)), (1.0, (0.36, 0.34, 0.3))], scale=9, bump=1.0),
        "rock": lambda: s("Granite", [(0.0, (0.12, 0.12, 0.11)), (1.0, (0.3, 0.29, 0.27))], scale=3, bump=0.9),
        # Cliff granite: grey-brown, banded light and dark; moss for its ledges.
        "granite": lambda: s("Cliff granite", [(0.0, (0.05, 0.045, 0.04)), (0.3, (0.12, 0.108, 0.09)), (0.55, (0.2, 0.18, 0.15)), (0.8, (0.3, 0.27, 0.23)), (1.0, (0.38, 0.35, 0.3))], scale=2.2, detail=15, bump=1.0),
        "moss": lambda: s("Ledge moss", [(0.0, (0.03, 0.045, 0.015)), (0.5, (0.07, 0.09, 0.03)), (1.0, (0.12, 0.13, 0.05))], scale=5, detail=10, bump=0.5),
        "wet rock": lambda: s("Wet rock", [(0.0, (0.04, 0.04, 0.038)), (1.0, (0.14, 0.13, 0.12))], scale=3, rough=0.35, bump=1.0),
        "bark": lambda: s("Bark", [(0.0, (0.05, 0.035, 0.025)), (1.0, (0.13, 0.09, 0.06))], scale=10, bump=0.9),
        "planks": lambda: reb.mat_wood("Weathered planks", (0.24, 0.2, 0.15)),
        "dark wood": lambda: reb.mat_wood("Dark wood", (0.09, 0.055, 0.035)),
        "pine": lambda: reb.mat_wood("Pine boards", (0.36, 0.25, 0.14)),
        "logs": lambda: reb.mat_wood("Logs", (0.21, 0.13, 0.075)),
        "rust": lambda: s("Rust", [(0.0, (0.15, 0.06, 0.02)), (1.0, (0.3, 0.14, 0.05))], scale=20, rough=0.8),
        "iron": lambda: reb.mat_metal("Iron", (0.06, 0.055, 0.05), 0.55),
        "steel": lambda: reb.mat_metal("Steel", (0.45, 0.45, 0.45), 0.3),
        "tin": lambda: s("Corrugated tin", [(0.0, (0.2, 0.2, 0.19)), (0.6, (0.3, 0.29, 0.27)), (1.0, (0.32, 0.17, 0.08))], scale=3, rough=0.5, bump=0.3),
        "concrete": lambda: s("Concrete", [(0.0, (0.2, 0.2, 0.19)), (1.0, (0.36, 0.35, 0.33))], scale=5, bump=0.4),
        "plaster": lambda: s("Stained plaster", [(0.0, (0.3, 0.27, 0.22)), (0.7, (0.45, 0.42, 0.36)), (1.0, (0.5, 0.47, 0.4))], scale=2, bump=0.15),
        "brick": lambda: s("Old brick", [(0.0, (0.15, 0.06, 0.04)), (1.0, (0.3, 0.13, 0.08))], scale=12, bump=0.7),
        "canvas": lambda: s("Canvas", [(0.0, (0.25, 0.22, 0.15)), (1.0, (0.33, 0.3, 0.21))], scale=40, bump=0.3),
        "sheet": lambda: s("Stained sheet", [(0.0, (0.35, 0.33, 0.28)), (0.75, (0.55, 0.53, 0.47)), (1.0, (0.3, 0.12, 0.08))], scale=3, bump=0.1),
        "mattress": lambda: s("Stained mattress", [(0.0, (0.25, 0.2, 0.12)), (0.6, (0.45, 0.42, 0.33)), (1.0, (0.18, 0.06, 0.03))], scale=2.5, bump=0.2),
        "flannel": lambda: reb.mat_stripes("Flannel", [(0.3, 0.04, 0.03), (0.05, 0.04, 0.04)], across=24, axis="X"),
        "denim": lambda: s("Denim", [(0.0, (0.06, 0.08, 0.13)), (1.0, (0.1, 0.13, 0.2))], scale=60, bump=0.2),
        "khaki": lambda: s("Ranger khaki", [(0.0, (0.2, 0.17, 0.09)), (1.0, (0.28, 0.24, 0.13))], scale=40, bump=0.2),
        "skin": lambda: s("Dead skin", [(0.0, (0.25, 0.2, 0.16)), (0.8, (0.33, 0.27, 0.22)), (1.0, (0.18, 0.12, 0.1))], scale=6, rough=0.6, bump=0.15),
        "bone": lambda: reb.mat_plain("Bone", (0.55, 0.5, 0.4), 0.6),
        "paper": lambda: reb.mat_plain("Paper", (0.62, 0.6, 0.52), 0.85),
        "old paper": lambda: s("Old paper", [(0.0, (0.4, 0.35, 0.24)), (1.0, (0.58, 0.53, 0.4))], scale=8, bump=0.05),
        "glass": lambda: reb.mat_glass("Glass", (0.6, 0.7, 0.7)),
        "bottle": lambda: _beer_glass(),
        "black": lambda: reb.mat_plain("Black", (0.012, 0.012, 0.012), 0.6),
        "feathers": lambda: _glossy("Crow feathers", (0.01, 0.01, 0.014), 0.35),
        "web": lambda: reb.mat_plain("Web", (0.6, 0.6, 0.6), 0.9),
        "rubber": lambda: reb.mat_plain("Rubber", (0.02, 0.02, 0.02), 0.85),
        "red paint": lambda: reb.mat_plain("Red paint", (0.35, 0.04, 0.03), 0.5),
        "yellow paint": lambda: reb.mat_plain("Yellow paint", (0.55, 0.38, 0.03), 0.5),
        "white paint": lambda: reb.mat_plain("White paint", (0.6, 0.6, 0.56), 0.5),
        "green paint": lambda: s("Green paint", [(0.0, (0.06, 0.12, 0.07)), (1.0, (0.09, 0.16, 0.09))], scale=8, rough=0.45, bump=0.1),
        "water": lambda: _water(),
        "needles": lambda: reb.mat_cards("Needles", (0.02, 0.05, 0.025), (0.07, 0.12, 0.05)),
        "dead needles": lambda: reb.mat_cards("Dry needles", (0.12, 0.09, 0.04), (0.2, 0.17, 0.08)),
        "blades": lambda: reb.mat_cards("Grass", (0.07, 0.1, 0.03), (0.22, 0.24, 0.08)),
        "dead grass": lambda: reb.mat_cards("Dead grass", (0.15, 0.12, 0.06), (0.32, 0.27, 0.14)),
        "ferns": lambda: reb.mat_cards("Fern", (0.04, 0.09, 0.03), (0.1, 0.18, 0.05)),
        "leaves": lambda: reb.mat_cards("Leaves", (0.05, 0.08, 0.02), (0.16, 0.2, 0.05)),
        "ivy": lambda: reb.mat_cards("Ivy", (0.015, 0.04, 0.015), (0.05, 0.1, 0.03)),
    }[name]()
    _mats[name] = m
    return m


# Materials that keep their look: see-through, glowing, wet, or too small to carry a texture.
_UNWORN = ("Water", "Blood", "Glass", "Bottle glass", "Web", "Crow feathers")


def wear(strength=1.0, texel=0.012):
    """Give every surface in the scene the same worn, low-resolution texture,
    as RE1's backgrounds have: water stains with hard edges, streaks run
    down, fine speckle in blocky texels `texel` metres across, coarser grit
    that stays bitty at the game's size, grime dark in the corners and where
    things touch, and the colour muddied a little.
    Runs once, before the render, over every material with a Principled BSDF."""
    if strength <= 0:
        return
    worn = 0
    for m in bpy.data.materials:
        if not m.use_nodes or m.name.split(".")[0] in _UNWORN or m.get("worn"):
            continue
        nodes, links = m.node_tree.nodes, m.node_tree.links
        bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None or bsdf.inputs["Transmission Weight"].default_value > 0.5:
            continue
        base = bsdf.inputs["Base Color"]
        if base.is_linked and base.links[0].from_node.type == "NEW_GEOMETRY" or any(n.type == "NEW_GEOMETRY" for n in nodes):
            continue  # leaf and grass cards
        if base.is_linked:
            src = base.links[0].from_socket
        else:
            rgb = nodes.new("ShaderNodeRGB")
            rgb.outputs[0].default_value = base.default_value
            src = rgb.outputs[0]
        # Object space, shifted per object so neighbours don't share a stain, then snapped to texels.
        tc = nodes.new("ShaderNodeTexCoord")
        info = nodes.new("ShaderNodeObjectInfo")
        shift = nodes.new("ShaderNodeVectorMath"); shift.operation = "MULTIPLY_ADD"  # a * b + c
        shift.inputs[0].default_value = (97, 61, 43)
        links.new(info.outputs["Random"], shift.inputs[1])
        links.new(tc.outputs["Object"], shift.inputs[2])
        snap = nodes.new("ShaderNodeVectorMath"); snap.operation = "SNAP"
        snap.inputs[1].default_value = (texel, texel, texel)
        links.new(shift.outputs[0], snap.inputs[0])

        def layer(scale, detail, stops, stretch=(1, 1, 1), distortion=0.0):
            vec = snap.outputs[0]
            if stretch != (1, 1, 1):
                mp = nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch
                links.new(vec, mp.inputs["Vector"]); vec = mp.outputs[0]
            n = nodes.new("ShaderNodeTexNoise")
            n.inputs["Scale"].default_value = scale
            n.inputs["Detail"].default_value = detail
            n.inputs["Roughness"].default_value = 0.65
            n.inputs["Distortion"].default_value = distortion
            links.new(vec, n.inputs["Vector"])
            return reb.ramp(nodes, links, n.outputs["Fac"], stops).outputs["Color"]

        k = strength
        # A stain dries with a dark tide line round a paler middle.
        rim, inside = (1 - 0.42 * k, 1 - 0.44 * k, 1 - 0.5 * k), (1 - 0.16 * k, 1 - 0.17 * k, 1 - 0.2 * k)
        stains = layer(0.9, 5, [(0.56, (1, 1, 1)), (0.57, rim), (0.6, inside), (0.75, inside), (0.85, rim)], distortion=0.8)
        streaks = layer(9, 4, [(0.35, (1 - 0.2 * k,) * 3), (0.65, (1 + 0.05 * k,) * 3)], stretch=(6, 6, 0.35))
        speckle = layer(70, 2, [(0.3, (1 - 0.25 * k,) * 3), (0.7, (1 + 0.12 * k,) * 3)])
        ao = nodes.new("ShaderNodeAmbientOcclusion")
        ao.inputs["Distance"].default_value = 0.3
        ao.samples = 8
        corners = reb.ramp(nodes, links, ao.outputs["AO"], [(0.0, (1 - 0.6 * k,) * 3), (1.0, (1, 1, 1))]).outputs["Color"]
        out = src
        for f in (stains, streaks, speckle, corners):
            mix = nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            links.new(out, mix.inputs["A"]); links.new(f, mix.inputs["B"])
            out = mix.outputs["Result"]
        # Grit: what makes RE1's surfaces bitty at 320 x 240. Blocky texels
        # about two and a half centimetres across, features a few times that,
        # bright and dark, and the same pattern roughening the surface so
        # specks catch the light. The speckle above is finer than a pixel at
        # the game's size and averages away; this does not.
        gsnap = nodes.new("ShaderNodeVectorMath"); gsnap.operation = "SNAP"
        gsnap.inputs[1].default_value = (texel * 2.2,) * 3
        links.new(shift.outputs[0], gsnap.inputs[0])
        gn = nodes.new("ShaderNodeTexNoise")
        gn.inputs["Scale"].default_value = 18
        gn.inputs["Detail"].default_value = 6
        gn.inputs["Roughness"].default_value = 0.8
        links.new(gsnap.outputs[0], gn.inputs["Vector"])
        gr = nodes.new("ShaderNodeMapRange")
        gr.inputs["From Min"].default_value, gr.inputs["From Max"].default_value = 0.25, 0.75
        gr.inputs["To Min"].default_value, gr.inputs["To Max"].default_value = 1 - 0.42 * k, 1 + 0.25 * k
        links.new(gn.outputs["Fac"], gr.inputs["Value"])
        gs = nodes.new("ShaderNodeVectorMath"); gs.operation = "SCALE"
        links.new(out, gs.inputs[0]); links.new(gr.outputs["Result"], gs.inputs["Scale"])
        out = gs.outputs[0]
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = min(1.0, 0.3 * k)
        bump.inputs["Distance"].default_value = 0.01
        links.new(gn.outputs["Fac"], bump.inputs["Height"])
        normal = bsdf.inputs["Normal"]
        if normal.is_linked:
            links.new(normal.links[0].from_socket, bump.inputs["Normal"])
        links.new(bump.outputs["Normal"], normal)
        mud = nodes.new("ShaderNodeHueSaturation")
        mud.inputs["Saturation"].default_value = 1 - 0.18 * k
        links.new(out, mud.inputs["Color"])
        links.new(mud.outputs["Color"], base)
        m["worn"] = True
        worn += 1
    print(f"[kit] wear {strength}: {worn} materials", flush=True)


def _beer_glass():
    """Brown beer-bottle glass, dusty: dark amber with a dull sheen, not a
    glowing tube."""
    m, nodes, links, bsdf = reb.nodes_material("Beer bottle glass")
    bsdf.inputs["Base Color"].default_value = (0.1, 0.045, 0.012, 1)
    bsdf.inputs["Roughness"].default_value = 0.3
    bsdf.inputs["Transmission Weight"].default_value = 0.25
    return m


def _glossy(name, rgb, rough):
    m, nodes, links, bsdf = reb.nodes_material(name)
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    return m


def _water():
    """Dark water whose ripples move: a wave texture whose phase the Anim turns."""
    m, nodes, links, bsdf = reb.nodes_material("Water")
    bsdf.inputs["Base Color"].default_value = (0.01, 0.015, 0.014, 1)
    bsdf.inputs["Roughness"].default_value = 0.05
    tc = nodes.new("ShaderNodeTexCoord")
    wave = nodes.new("ShaderNodeTexWave")
    wave.name = "Ripples"
    wave.inputs["Scale"].default_value = 1.6
    wave.inputs["Distortion"].default_value = 6
    wave.inputs["Detail"].default_value = 4
    links.new(tc.outputs["Object"], wave.inputs["Vector"])
    reb.bumped(nodes, links, bsdf, wave.outputs["Fac"], 0.15, 0.02)
    return m


def dirtied(base, amount=0.5, name=None, scale=3.0):
    """`base`'s colour mottled toward grime: walls a hand has worn, a floor no one cleaned."""
    m = base.copy()
    m.name = name or f"{base.name}, dirty"
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes["Principled BSDF"]
    src = bsdf.inputs["Base Color"].links[0].from_socket if bsdf.inputs["Base Color"].links else None
    n = reb.noise_tex(nodes, links, scale, 6, 0.6)
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    r = reb.ramp(nodes, links, n.outputs["Fac"], [(0.35, (0.25, 0.22, 0.2)), (0.65, (1, 1, 1))])
    links.new(r.outputs["Color"], mix.inputs["B"])
    mix.inputs["Factor"].default_value = amount
    if src:
        links.new(src, mix.inputs["A"])
    else:
        mix.inputs["A"].default_value = bsdf.inputs["Base Color"].default_value
    links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    return m


def boards(name, rgb, width=0.15, seam=0.08, grime=0.5):
    """Wood in boards `width` metres wide with dark seams between them, on
    walls along x or y alike (the seams follow x + y): panelling, a plank
    wall, a boarded ceiling."""
    m = reb.mat_wood(name, rgb)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes["Principled BSDF"]
    src = bsdf.inputs["Base Color"].links[0].from_socket
    tc = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(tc.outputs["Object"], sep.inputs["Vector"])
    add = nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    links.new(sep.outputs["X"], add.inputs[0])
    links.new(sep.outputs["Y"], add.inputs[1])
    mul = nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = 1.0 / width
    links.new(add.outputs[0], mul.inputs[0])
    frac = nodes.new("ShaderNodeMath")
    frac.operation = "FRACT"
    links.new(mul.outputs[0], frac.inputs[0])
    r = nodes.new("ShaderNodeValToRGB")
    r.color_ramp.interpolation = "CONSTANT"
    els = r.color_ramp.elements
    els[0].position, els[0].color = 0.0, (0.08, 0.07, 0.06, 1)
    els[1].position, els[1].color = seam, (1, 1, 1, 1)
    links.new(frac.outputs[0], r.inputs["Fac"])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    links.new(src, mix.inputs["A"])
    links.new(r.outputs["Color"], mix.inputs["B"])
    # Grime: darker toward the floor and in blotches.
    n = reb.noise_tex(nodes, links, 2.5, 6, 0.6)
    g = reb.ramp(nodes, links, n.outputs["Fac"], [(0.3, (0.35, 0.3, 0.26)), (0.7, (1, 1, 1))])
    mix2 = nodes.new("ShaderNodeMix")
    mix2.data_type = "RGBA"
    mix2.blend_type = "MULTIPLY"
    mix2.inputs["Factor"].default_value = grime
    links.new(mix.outputs["Result"], mix2.inputs["A"])
    links.new(g.outputs["Color"], mix2.inputs["B"])
    links.new(mix2.outputs["Result"], bsdf.inputs["Base Color"])
    return m


# ---------------------------------------------------------------------------
# Building blocks
# ---------------------------------------------------------------------------


def join(name, parts, material=None, origin=None):
    """Join objects into one (keeping their materials, and each part's
    modifiers made real first: Blender's join keeps only the first part's,
    and would smooth or bevel every part by them). The result has no turn or
    scale of its own and its origin at `origin`, or at the first part's
    location if None. Build a prop's parts around (0, 0, 0), join with
    origin=(0, 0, 0), then set its location and turn to place it."""
    parts = [p for p in parts if p is not None]
    if not parts:
        return None
    if len(parts) > 1 and any(p.modifiers for p in parts):
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        for p in parts:
            if p.type == "MESH" and p.modifiers:
                me = bpy.data.meshes.new_from_object(p.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
                p.modifiers.clear()
                p.data = me
    pivot = Vector(origin if origin is not None else parts[0].location)
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    ob = bpy.context.active_object
    # The join keeps the first part's own transform; put the mesh in world
    # space instead, so setting the result's location or turn later moves
    # the whole thing as built.
    bpy.context.view_layer.update()
    ob.data.transform(Matrix.Translation(-pivot) @ ob.matrix_world)
    ob.matrix_world = Matrix.Translation(pivot)
    ob.name = name
    if material is not None:
        ob.data.materials.clear()
        ob.data.materials.append(material)
    return ob


def loft(name, sections, mats, ring=32, material_of=None, holes=None, shell=0.0, subdiv=2):
    """A smooth body through cross-sections along x: a fuselage, a cab, a
    bonnet. Each section is (x, half width, bottom z, top z, n): a rounded
    rectangle across y-z, squarer as n grows (2 is an ellipse). Both ends
    are closed. `mats` are its materials; `material_of(centre)` picks each
    face's (an index into mats, by the face's centre), and `holes(centre)`
    cuts the faces it is true for: doors, open hatches. `shell` gives it
    walls that thick, the inside in mats[-1]."""
    bm = bmesh.new()
    rings = []
    for x, hw, zb, zt, n in sections:
        mid, hh = (zb + zt) / 2, (zt - zb) / 2
        pts = []
        for k in range(ring):
            t = 2 * math.pi * k / ring
            c, s_ = math.cos(t), math.sin(t)
            y = hw * math.copysign(abs(c) ** (2 / n), c)
            z = mid + hh * math.copysign(abs(s_) ** (2 / n), s_)
            pts.append(bm.verts.new((x, y, z)))
        rings.append(pts)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(ring):
            bm.faces.new((r0[k], r0[(k + 1) % ring], r1[(k + 1) % ring], r1[k]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if holes:
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if holes(f.calc_center_median())], context="FACES")
    if material_of:
        for f in bm.faces:
            f.material_index = material_of(f.calc_center_median())
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    for poly in me.polygons:
        poly.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if subdiv:
        sub = ob.modifiers.new("Smooth", "SUBSURF")
        sub.levels = sub.render_levels = subdiv
    if shell:
        sol = ob.modifiers.new("Shell", "SOLIDIFY")
        sol.thickness = shell
        sol.material_offset = len(mats) - 1
        sol.use_even_offset = True
    return ob


def crag(rng, verts, faces, centre, size, floor=-0.35):
    """A mass of granite: lumpy, its facets a hand across, `size` (x, y, z
    half-sizes), flat underneath where it was split off. Into verts and
    faces, for one mesh of many (shade it flat)."""
    # Facets a hand across, not half a metre: at 4 the big blocks read as flat triangles.
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=6, radius=1)
    tmp = bpy.context.active_object
    seed = rng.uniform(0, 100)
    k = len(verts)
    for v in tmp.data.vertices:
        n = v.co.normalized()
        d = 1 + 0.4 * noise.noise(n * 1.4 + Vector((seed, 0, 0))) + 0.15 * noise.noise(n * 4.5 + Vector((0, seed, 0))) + 0.06 * noise.noise(n * 12 + Vector((seed, seed, 0))) + 0.025 * abs(noise.noise(n * 34 + Vector((seed, 0, seed))))
        p = n * d
        p.z = max(p.z, floor + 0.05 * noise.noise(n * 3 + Vector((0, 0, seed))))
        verts.append((centre[0] + p.x * size[0], centre[1] + p.y * size[1], centre[2] + p.z * size[2]))
    faces.extend([tuple(k + i for i in poly.vertices) for poly in tmp.data.polygons])
    bpy.data.objects.remove(tmp)


def wheel(name, at, r=0.38, width=0.27, rim=None, flat=0.0):
    """A tyre on a steel rim, its axle along y, centred on `at`: the tyre's
    shoulders rounded and its tread in blocks round the crown, the rim
    dished with a hub and its wheel nuts on both faces. `flat` squashes it
    onto the ground (a slashed tyre). Returns the parts."""
    rim = rim or mat("steel")
    tyre = reb.prim("cyl", f"{name} tyre", mat("rubber"), at, (2 * r, 2 * r, width), rot=(math.pi / 2, 0, 0), segments=32)
    bev = tyre.modifiers.new("Shoulders", "BEVEL")
    bev.width = width * 0.3
    bev.segments = 3
    parts = [tyre]
    # Tread: blocks standing proud of the crown, staggered either side of
    # the centre line, so the tyre reads as a tyre and not a black disc.
    cx, cy, cz = at
    v, f = [], []
    blocks = max(18, int(2 * math.pi * r / 0.075))
    for i in range(blocks):
        a = 2 * math.pi * (i + 0.5 * (i % 2)) / blocks
        for half in (-1, 1):
            k = len(v)
            y0 = cy + half * (0.04 if i % 2 else 0.02)
            y1 = cy + half * width * 0.42
            for rr in (r - 0.01, r + 0.018):
                for da in (-0.32, 0.32):
                    aa = a + da * 2 * math.pi / blocks
                    for yy in (y0, y1):
                        v.append((cx + math.cos(aa) * rr, yy, cz + math.sin(aa) * rr))
            # 8 corners: (rr, da, yy) bits 4, 2, 1
            for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
                f.append(tuple(k + j for j in q))
    parts.append(reb.mesh_object(f"{name} tread", v, f, mat("rubber"), smooth=False))
    for side in (-1, 1):
        y = cy + side * (width / 2 - 0.01)
        parts.append(reb.prim("cyl", f"{name} rim", rim, (cx, y, cz), (1.15 * r, 1.15 * r, 0.03), rot=(math.pi / 2, 0, 0), segments=24))
        parts.append(reb.prim("cyl", f"{name} rim lip", mat("iron"), (cx, y + side * 0.012, cz), (1.2 * r, 1.2 * r, 0.012), rot=(math.pi / 2, 0, 0), segments=24))
        parts.append(reb.prim("sphere", f"{name} hub", rim, (cx, y + side * 0.02, cz), (0.4 * r, 0.12, 0.4 * r), segments=12))
        for i in range(6):
            a = 2 * math.pi * i / 6
            parts.append(reb.prim("cyl", f"{name} nut", mat("iron"), (cx + math.cos(a) * r * 0.3, y + side * 0.035, cz + math.sin(a) * r * 0.3), (0.035, 0.035, 0.03), rot=(math.pi / 2, 0, 0), segments=6))
    if flat:
        for p in parts:
            p.scale.z = 1 - flat
            p.location.z -= r * flat * 0.9
    return parts


def pickup(name, paint, door_open=None, door_side=1, glass_gone=False, flat=0.0):
    """A 1970s pickup, nose toward +x, wheels on z = 0, centred on the
    origin, 5.6 m long: a square-bodied truck in pressed panels, the bonnet
    and front wings, the cab with a flat, raked windscreen between its
    pillars, the bed with its tailgate and wheel tubs. Round arches are cut
    out of the panels over each wheel, lined dark inside, with the axles,
    springs and chassis under the body. Chrome grille, lamps, bumpers and
    mirrors. `door_open` swings the driver's door (on the +y side, or -y with
    door_side -1) that far out, radians, leaving its doorway open.
    `glass_gone` leaves the windows empty. Returns (body, the door's hinge or
    None): put what hangs on the door on the hinge."""
    chrome = reb.mat_metal("Chrome", (0.6, 0.6, 0.58), 0.25)
    # Flat glass: dark and glossy, so it mirrors the sky without the
    # warping a refracting glass shows on a 320 x 240 picture.
    glass = reb.mat_plain("Pickup glass", (0.035, 0.045, 0.05), 0.12)
    dark = mat("black")
    inside = reb.mat_plain("Cab inside", (0.04, 0.035, 0.03), 0.8)
    vinyl = reb.mat_plain("Seat vinyl", (0.08, 0.06, 0.05), 0.5)
    wheels_x = (1.72, -1.68)
    WR, ARCH, HW, SILL = 0.38, 0.5, 0.93, 0.5
    parts, cutters = [], []

    def arch_cut(ob):
        """Cut the round arch over each wheel out of a body panel."""
        for wx in wheels_x:
            c = reb.prim("cyl", f"{name} arch cutter", None, (wx, 0, WR), (2 * ARCH, 2 * ARCH, 3.0), rot=(math.pi / 2, 0, 0), segments=40)
            cutters.append(c)
            b = ob.modifiers.new("Arch", "BOOLEAN")
            b.operation = "DIFFERENCE"
            b.object = c
        return ob

    def panel(label, m, at, size, bevel=0.03, cut=True):
        ob = reb.prim("cube", f"{name} {label}", m, at, size, bevel=bevel)
        parts.append(arch_cut(ob) if cut else ob)
        return ob

    # The bonnet and front wings, one pressing; the cab's lower half; the bed.
    panel("bonnet", paint, (2.02, 0, (SILL + 1.15) / 2), (1.42, 2 * HW, 1.15 - SILL), bevel=0.06)
    door_y = door_side * HW
    if door_open is None:
        panel("cab", paint, (0.57, 0, (SILL + 1.22) / 2), (1.5, 2 * HW, 1.22 - SILL), bevel=0.04)
    else:
        # The doorway's side is open: the cab's floor, its far side and its
        # front and back pillars below the windows.
        panel("cab floor", inside, (0.57, 0, SILL + 0.05), (1.5, 2 * HW - 0.04, 0.1), bevel=0.0)
        panel("cab far side", paint, (0.57, -door_y + door_side * 0.03, (SILL + 1.22) / 2), (1.5, 0.06, 1.22 - SILL), bevel=0.02)
        panel("cab front", paint, (1.3, 0, (SILL + 1.22) / 2), (0.06, 2 * HW, 1.22 - SILL), bevel=0.02)
        panel("cab back", paint, (-0.16, 0, (SILL + 1.22) / 2), (0.06, 2 * HW, 1.22 - SILL), bevel=0.02)
        panel("door sill", paint, (0.57, door_y - door_side * 0.04, SILL + 0.05), (1.5, 0.08, 0.1), bevel=0.01)
    # The bed: floor, sides, the front wall and the tailgate, a rail along
    # each side's top, and the wheel tubs inside.
    panel("bed floor", mat("planks"), (-1.47, 0, 0.84), (2.34, 2 * HW - 0.1, 0.05), bevel=0.0, cut=False)
    for s in (-1, 1):
        panel("bed side", paint, (-1.47, s * (HW - 0.03), (SILL + 1.2) / 2), (2.38, 0.06, 1.2 - SILL), bevel=0.015)
        panel("bed rail", paint, (-1.47, s * (HW - 0.04), 1.215), (2.4, 0.12, 0.04), bevel=0.01, cut=False)
        panel("wheel tub", paint, (wheels_x[1], s * (HW - 0.22), 0.92), (0.98, 0.32, 0.18), bevel=0.06, cut=False)
    panel("bed front", paint, (-0.3, 0, (0.84 + 1.2) / 2), (0.05, 2 * HW - 0.06, 1.2 - 0.84), bevel=0.01, cut=False)
    panel("tailgate", paint, (-2.64, 0, (0.72 + 1.2) / 2), (0.06, 2 * HW - 0.04, 1.2 - 0.72), bevel=0.015, cut=False)
    panel("tailgate inset", paint, (-2.68, 0, 0.98), (0.02, 1.4, 0.26), bevel=0.01, cut=False)
    panel("tailgate latch", chrome, (-2.69, 0, 1.12), (0.02, 0.22, 0.04), bevel=0.0, cut=False)
    panel("rear sill", paint, (-2.62, 0, 0.62), (0.08, 2 * HW - 0.1, 0.2), bevel=0.02, cut=False)

    # The cab's top half: pillars round a flat, raked windscreen, the roof,
    # the back window, side windows. The windscreen leans back from the
    # cowl (x 1.3, z 1.22) to the roof (x 0.98, z 1.86).
    gw0, gw1 = HW - 0.04, HW - 0.09        # the glasshouse's half width at its foot and top
    cowl, top = (1.3, 1.22), (0.98, 1.86)
    back = -0.16
    for s in (-1, 1):
        parts.append(rod(f"{name} windscreen pillar", paint, (cowl[0], s * gw0, cowl[1]), (top[0], s * gw1, top[1]), 0.045, 8))
        parts.append(rod(f"{name} back pillar", paint, (back, s * gw0, cowl[1]), (back + 0.04, s * gw1, top[1]), 0.07, 8))
    parts.append(reb.prim("cube", f"{name} roof", paint, ((top[0] + back) / 2 + 0.01, 0, top[1] + 0.035), (top[0] - back + 0.12, 2 * gw1 + 0.1, 0.09), bevel=0.04))
    parts.append(reb.prim("cube", f"{name} cowl", paint, (cowl[0] + 0.03, 0, cowl[1] + 0.01), (0.12, 2 * gw0, 0.04), bevel=0.01))
    parts.append(reb.prim("cube", f"{name} back wall", paint, (back + 0.01, 0, 1.31), (0.06, 2 * gw0, 0.18)))
    parts.append(reb.prim("cube", f"{name} back header", paint, (back + 0.03, 0, 1.79), (0.06, 2 * gw1, 0.12)))
    for s in (-1, 1):
        parts.append(reb.prim("cube", f"{name} back window post", paint, (back + 0.02, s * (gw0 - 0.18), 1.58), (0.06, 0.3, 0.46)))

    def pane(label, quad, m=glass):
        if not glass_gone or m is not glass:
            parts.append(reb.mesh_object(f"{name} {label}", quad, [(0, 1, 2, 3)], m, smooth=False))

    seal = 0.035
    pane("windscreen", [(cowl[0] - seal, -gw0 + seal, cowl[1] + seal), (cowl[0] - seal, gw0 - seal, cowl[1] + seal), (top[0] + seal * 0.5, gw1 - seal, top[1] - seal), (top[0] + seal * 0.5, -gw1 + seal, top[1] - seal)])
    for s in (-1, 1):
        a = [(cowl[0], s * gw0, cowl[1]), (top[0], s * gw1, top[1])]
        parts.append(rod(f"{name} windscreen seal", dark, (cowl[0] - 0.02, -gw0 + 0.04, cowl[1] + 0.03), (cowl[0] - 0.02, gw0 - 0.04, cowl[1] + 0.03), 0.018, 6))
        parts.append(rod(f"{name} wiper", dark, (cowl[0] - 0.04, s * 0.3, cowl[1] + 0.05), (cowl[0] - 0.14, s * 0.3 - 0.35, cowl[1] + 0.28), 0.008, 4))
        # The side windows (the doorway's opens with its door).
        if s != door_side or door_open is None:
            y = s * (gw0 - 0.01)
            pane("side window", [(back + 0.06, y, 1.24), (cowl[0] - 0.08, y, 1.24), (top[0] - 0.02, s * (gw1 - 0.01), top[1] - 0.06), (back + 0.08, s * (gw1 - 0.01), top[1] - 0.06)])
            parts.append(rod(f"{name} vent post", paint, (0.95, y, 1.22), (0.82, s * gw1, 1.82), 0.018, 6))
    pane("back window", [(back - 0.025, -gw0 + 0.33, 1.4), (back - 0.025, gw0 - 0.33, 1.4), (back - 0.025, gw0 - 0.33, 1.73), (back - 0.025, -gw0 + 0.33, 1.73)])

    # Arch liners: dark wells over the tyres, and a lip round each arch.
    for wx in wheels_x:
        for s in (-1, 1):
            v, f = [], []
            for k in range(17):
                a = math.pi * k / 16
                for yy in (s * 0.55, s * (HW - 0.02)):
                    v.append((wx + math.cos(a) * (ARCH - 0.02), yy, WR + math.sin(a) * (ARCH - 0.02)))
            for k in range(16):
                f.append((2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2))
            parts.append(reb.mesh_object(f"{name} arch liner", v, f, dark, smooth=True))
            lip = [(wx + math.cos(math.pi * k / 16) * (ARCH + 0.015), s * (HW + 0.005), WR + math.sin(math.pi * k / 16) * (ARCH + 0.015)) for k in range(17)]
            parts.append(tube(f"{name} arch lip", paint, lip, 0.025, 8))

    # Underneath: the chassis rails, the axles, the leaf springs, the diff.
    for s in (-1, 1):
        parts.append(reb.prim("cube", f"{name} chassis rail", dark, (0.0, s * 0.48, 0.44), (5.1, 0.1, 0.16)))
        for wx in wheels_x:
            for j in range(3):
                parts.append(reb.prim("cube", f"{name} spring leaf", dark, (wx, s * 0.48, 0.56 - j * 0.035), (1.1 - j * 0.25, 0.08, 0.025)))
    for wx in wheels_x:
        parts.append(rod(f"{name} axle", dark, (wx, -0.78, WR), (wx, 0.78, WR), 0.045, 8))
        parts.append(reb.prim("sphere", f"{name} diff", dark, (wx, 0.0, WR), (0.3, 0.26, 0.28), segments=12))
    parts.append(reb.prim("cube", f"{name} running gear shadow", dark, (0.0, 0, 0.47), (4.6, 1.2, 0.06)))

    # Inside the cab: the bench seat, the dash and the wheel.
    parts.append(reb.prim("cube", f"{name} seat", vinyl, (0.25, 0, 0.98), (0.55, 1.6, 0.16), bevel=0.04))
    parts.append(reb.prim("cube", f"{name} seat back", vinyl, (0.0, 0, 1.3), (0.14, 1.6, 0.6), rot=(0, -0.15, 0), bevel=0.04))
    parts.append(reb.prim("cube", f"{name} dash", inside, (1.18, 0, 1.12), (0.3, 1.7, 0.2)))
    parts.append(reb.prim("cyl", f"{name} steering wheel", dark, (0.95, 0.42 * door_side, 1.32), (0.4, 0.4, 0.03), rot=(0, 1.1, 0), segments=16))
    parts.append(reb.prim("cube", f"{name} cab dark", inside, (0.57, 0, 1.5), (1.3, 2 * gw1 - 0.1, 0.6)))

    # The nose: a grille of bars in a chrome frame, round lamps in bezels,
    # the bumpers wrapping the corners; the tail lamps on the bed's corners.
    nose = 2.74
    parts.append(reb.prim("cube", f"{name} grille", dark, (nose - 0.02, 0, 0.84), (0.04, 1.62, 0.42)))
    for z in (0.7, 0.79, 0.88, 0.97):
        parts.append(reb.prim("cube", f"{name} grille bar", chrome, (nose + 0.01, 0, z), (0.025, 1.2, 0.025)))
    for y in (-0.3, 0.0, 0.3):
        parts.append(reb.prim("cube", f"{name} grille bar", chrome, (nose + 0.012, y, 0.835), (0.02, 0.02, 0.32)))
    parts.append(reb.prim("cube", f"{name} grille frame", chrome, (nose, 0, 0.84), (0.03, 1.7, 0.46), bevel=0.01))
    for y in (-0.7, 0.7):
        parts.append(reb.prim("cyl", f"{name} lamp bezel", chrome, (nose + 0.01, y, 0.86), (0.28, 0.28, 0.05), rot=(0, math.pi / 2, 0), segments=20))
        parts.append(reb.prim("cyl", f"{name} headlamp", reb.mat_plain("Headlamp glass", (0.7, 0.7, 0.62), 0.1), (nose + 0.035, y, 0.86), (0.22, 0.22, 0.02), rot=(0, math.pi / 2, 0), segments=20))
        parts.append(reb.prim("cube", f"{name} tail lamp", reb.mat_plain("Tail lamp", (0.4, 0.03, 0.02), 0.3), (-2.68, y * 1.22, 1.0), (0.03, 0.12, 0.26), bevel=0.01))
    for x, d in ((2.86, 1), (-2.76, -1)):
        parts.append(reb.prim("cube", f"{name} bumper", chrome, (x, 0, 0.52), (0.12, 1.9, 0.2), bevel=0.03))
        for y in (-0.92, 0.92):
            parts.append(reb.prim("cube", f"{name} bumper end", chrome, (x - d * 0.1, y, 0.52), (0.22, 0.1, 0.2), rot=(0, 0, d * math.copysign(0.4, y)), bevel=0.03))
    parts.append(reb.prim("cube", f"{name} plate", reb.mat_plain("Plate", (0.5, 0.48, 0.4), 0.6), (-2.83, 0, 0.53), (0.01, 0.32, 0.16)))
    for s in (-1, 1):
        parts.append(rod(f"{name} mirror arm", chrome, (1.15, s * HW, 1.3), (1.18, s * (HW + 0.2), 1.48), 0.012, 6))
        parts.append(reb.prim("cube", f"{name} mirror", dark, (1.18, s * (HW + 0.22), 1.52), (0.05, 0.14, 0.22), bevel=0.01))
        if s != door_side or door_open is None:
            parts.append(reb.prim("cube", f"{name} handle", chrome, (0.05, s * (HW + 0.005), 1.12), (0.16, 0.02, 0.03)))
            parts.append(reb.prim("cube", f"{name} door seam", dark, (1.28, s * (HW + 0.002), 0.86), (0.012, 0.01, 0.68)))
            parts.append(reb.prim("cube", f"{name} door seam", dark, (-0.12, s * (HW + 0.002), 0.86), (0.012, 0.01, 0.68)))
    for wx in wheels_x:
        for y in (-0.78, 0.78):
            parts += wheel(f"{name} wheel", (wx, y, WR), r=WR, flat=flat if (wx > 0 and y < 0) or (wx < 0 and y > 0) else 0.0)
    body = join(name, parts, origin=(0, 0, 0))
    for c in cutters:
        bpy.data.objects.remove(c)
    hinge = None
    if door_open is not None:
        hinge = reb.prim("sphere", f"{name} door hinge", dark, (1.28, door_side * HW, 1.15), (0.03, 0.03, 0.03))
        door = reb.prim("cube", f"{name} door", paint, (-0.7, 0.0, -0.29), (1.4, 0.06, 0.72), bevel=0.02)
        frame = [reb.prim("cube", f"{name} door frame", paint, (-0.72, 0.0, 0.67), (1.36, 0.05, 0.05)),
                 reb.prim("cube", f"{name} door frame", paint, (-1.37, 0.0, 0.36), (0.05, 0.05, 0.58)),
                 rod(f"{name} door frame", paint, (-0.02, 0.0, 0.07), (-0.3, 0.0, 0.67), 0.025, 6)]
        pane = [] if glass_gone else [reb.mesh_object(f"{name} door glass", [(-1.34, 0, 0.1), (-0.06, 0, 0.1), (-0.32, 0, 0.64), (-1.34, 0, 0.64)], [(0, 1, 2, 3)], glass, smooth=False)]
        trim = reb.prim("cube", f"{name} door inside", inside, (-0.7, -door_side * 0.035, -0.29), (1.34, 0.01, 0.66))
        handle = reb.prim("cube", f"{name} door handle", chrome, (-1.2, door_side * 0.035, -0.0), (0.16, 0.02, 0.03))
        for p in [door, trim, handle] + frame + pane:
            p.parent = hinge
        # Out from the cab: the door runs back (-x) from its hinge.
        hinge.rotation_euler = (0, 0, -door_side * door_open)
        hinge.parent = body
    return body, hinge


def tube(name, m, points, r, segments=12):
    """A round tube of radius r bending smoothly through `points` (a skid, a
    rail, a pipe), its ends capped: a mesh, like rod's."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    sp = cu.splines.new("NURBS")
    sp.points.add(len(points) - 1)
    for p, q in zip(sp.points, points):
        p.co = (*q, 1)
    sp.order_u = min(3, len(points))
    sp.use_endpoint_u = True
    sp.resolution_u = 8
    cu.bevel_depth = r
    cu.bevel_resolution = max(1, segments // 4 - 1)
    cu.use_fill_caps = True
    tmp = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    bpy.data.curves.remove(cu)
    for poly in me.polygons:
        poly.use_smooth = True
    me.materials.clear()
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def rod(name, m, a, b, r, segments=8):
    """A cylinder of radius r from point a to point b (metres)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    ob = reb.prim("cyl", name, m, (a + b) / 2, (2 * r, 2 * r, max(d.length, 1e-3)), segments=segments)
    ob.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return ob


def box(name, m, at, size, rot=0.0, bevel=0.0):
    """A box `size` (x, y, z) metres standing on `at` (its bottom centre), turned `rot` about z."""
    x, y, z = at
    return reb.prim("cube", name, m, (x, y, z + size[2] / 2), size, rot=(0, 0, rot), bevel=bevel)


def text(name, words, m, at, size=0.2, rot=(math.pi / 2, 0, 0), depth=0.004, align="CENTER"):
    """Lettering as a mesh: a sign, a stencil, a word written on a wall.
    Default rot stands it up facing -y (toward a camera south of it)."""
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = words
    cu.size = size
    cu.extrude = depth
    cu.align_x = align
    cu.align_y = "CENTER"
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = at
    ob.rotation_euler = rot
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.ops.object.convert(target="MESH")
    ob = bpy.context.active_object
    ob.data.materials.append(m)
    return ob


def fit_text(ob, width, height=None):
    """Shrink lettering made by text() until it fits `width` (and `height`)
    metres of its board, so no word runs past a sign's edge. Returns it."""
    bpy.context.view_layer.update()
    w, h = ob.dimensions.x, ob.dimensions.y
    k = min(1.0, width / max(w, 1e-6), (height or h) / max(h, 1e-6))
    ob.scale = tuple(c * k for c in ob.scale)
    return ob


def _stain(verts, faces, rng, centre, r, yaw, lumps, stretch, seed, points=20, drops=True):
    """One irregular stain added to verts/faces, flat in its own XY plane."""
    c, s_ = math.cos(yaw), math.sin(yaw)
    def put(x, y):
        return (centre[0] + x * c - y * s_, centre[1] + x * s_ + y * c, centre[2])
    k = len(verts)
    verts.append(put(0, 0))
    for i in range(points):
        a = 2 * math.pi * i / points
        q = 1 + lumps * noise.noise(Vector((math.cos(a) * 1.5 + seed, math.sin(a) * 1.5, 0.3))) + rng.uniform(-0.1, 0.1) * lumps
        verts.append(put(math.cos(a) * r * q * stretch[0], math.sin(a) * r * q * stretch[1]))
    faces.extend((k, k + 1 + i, k + 1 + (i + 1) % points) for i in range(points))
    if drops:
        for _ in range(rng.randint(2, 6)):
            a = rng.uniform(0, 2 * math.pi)
            d = r * rng.uniform(1.1, 1.9)
            dr = r * rng.uniform(0.06, 0.15)
            j = len(verts)
            cx, cy = math.cos(a) * d * stretch[0], math.sin(a) * d * stretch[1]
            verts.append(put(cx, cy))
            for i in range(6):
                b = 2 * math.pi * i / 6
                verts.append(put(cx + math.cos(b) * dr, cy + math.sin(b) * dr))
            faces.extend((j, j + 1 + i, j + 1 + (i + 1) % 6) for i in range(6))


def splat(name, m, at, r, rot=(0, 0, 0), lumps=0.35, seed=0, points=24, stretch=(1, 1)):
    """A flat irregular stain of radius r: blood, oil, a burn. Lies on the
    floor by default; rot stands it on a wall."""
    rng = random.Random(seed)
    verts, faces = [], []
    _stain(verts, faces, rng, (0, 0, 0), r, 0.0, lumps, stretch, seed, points)
    ob = reb.mesh_object(name, verts, faces, m, smooth=False)
    ob.location = (at[0], at[1], at[2] + 0.003)
    ob.rotation_euler = rot
    return ob


def blood_pool(name, at, radius, seed, stretch=(1.4, 0.85), rot=(0, 0, 0)):
    rng = random.Random(seed)
    m = reb.mat_surface(name, [(0.25, (0.018, 0.004, 0.004)), (0.44, (0.046, 0.006, 0.005)),
                               (0.58, (0.115, 0.014, 0.009)), (0.72, (0.055, 0.012, 0.007))],
                        scale=5 / radius, detail=8, rough=0.77, bump=0.08)
    verts, faces = [], []
    _stain(verts, faces, rng, (0, 0, 0), radius * 0.81, 0, 0.62, stretch, seed, points=72, drops=False)
    for i in range(110):
        a = rng.uniform(0, math.tau)
        d = radius * rng.uniform(0.58, 1.38)
        size = radius * rng.uniform(0.015, 0.095) * (2 if d < radius * 0.8 else 0.65)
        centre = (math.cos(a) * d * stretch[0], math.sin(a) * d * stretch[1], 0.00001 * (i + 1))
        _stain(verts, faces, rng, centre, size, a, 0.6, (1.55, 0.75), seed + i, points=10, drops=False)
    ob = reb.mesh_object(name, verts, faces, m, smooth=False)
    ob.location = at
    ob.rotation_euler = rot
    return ob


def stained_cloth(name, colour, centre, radius):
    m, nodes, links, bsdf = reb.nodes_material(name)
    dist = nodes.new("ShaderNodeVectorMath")
    dist.operation = "DISTANCE"
    links.new(nodes.new("ShaderNodeTexCoord").outputs["Object"], dist.inputs[0])
    dist.inputs[1].default_value = centre
    grain = reb.noise_tex(nodes, links, 14, 6, 0.75).outputs["Fac"]
    edge = _nmath(nodes, links, "ADD", dist.outputs["Value"], _nmath(nodes, links, "MULTIPLY", grain, radius * 1.6))
    soak = _smooth(nodes, links, edge, radius * 1.45, radius * 1.95)
    dye = _mix(nodes, links, grain, (0.024, 0.003, 0.002), (0.16, 0.019, 0.012))
    links.new(_mix(nodes, links, soak, dye, colour), bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.94
    reb.bumped(nodes, links, bsdf, grain, 0.16, 0.01)
    return m


def drag_trail(name, m, path, width=0.3, seed=0, z=0.0, height=None):
    """Smears along `path` [(x, y), ...]: something heavy pulled across the
    floor. Overlapping stains stretched along the way, thinning and breaking
    up as the blood ran out. One mesh."""
    rng = random.Random(seed)
    pts = [Vector((x, y)) for x, y in path]
    total = sum((b - a).length for a, b in zip(pts, pts[1:])) or 1.0
    verts, faces = [], []
    walked = 0.0
    for a, b in zip(pts, pts[1:]):
        d = b - a
        n = max(1, int(d.length / max(width * 0.45, 0.05)))
        yaw = math.atan2(d.y, d.x)
        for i in range(n):
            t = walked + d.length * i / n
            if rng.random() < 0.12 + 0.35 * t / total:
                continue
            p = a.lerp(b, i / n) + Vector((-d.y, d.x)).normalized() * rng.uniform(-0.04, 0.04)
            zz = (height(p.x, p.y) if height else z) + 0.004
            r = width * 0.5 * rng.uniform(0.6, 1.0) * (1.0 - 0.45 * t / total)
            _stain(verts, faces, rng, (p.x, p.y, zz), r, yaw, 0.3, (1.8, 0.7), seed + i, points=12, drops=rng.random() < 0.3)
        walked += d.length
    return reb.mesh_object(name, verts, faces, m, smooth=False)


def lay_on_ground(ob, height, lift=0.008):
    """Lay a flat stain from splat() or drag_trail() onto uneven ground:
    every vertex goes to height(x, y) + lift, so the ground's bumps never
    cut through it and it never floats over a dip. Returns it."""
    bpy.context.view_layer.update()
    mw = ob.matrix_world.copy()
    inv = mw.inverted()
    for v in ob.data.vertices:
        w = mw @ v.co
        w.z = height(w.x, w.y) + lift
        v.co = inv @ w
    ob.data.update()
    return ob


def cracks(name, m, area, count=12, seed=0, z=0.001, length=1.5):
    """Thin dark cracks wandering across a slab or a wall's foot: one mesh."""
    rng = random.Random(seed)
    verts, faces = [], []
    for _ in range(count):
        p = Vector((rng.uniform(area[0], area[2]), rng.uniform(area[1], area[3])))
        a = rng.uniform(0, 2 * math.pi)
        for _ in range(int(length / 0.15)):
            a += rng.uniform(-0.6, 0.6)
            q = p + Vector((math.cos(a), math.sin(a))) * 0.15
            side = Vector((-(q - p).y, (q - p).x)).normalized() * rng.uniform(0.004, 0.012)
            k = len(verts)
            for c in (p - side, p + side, q + side, q - side):
                verts.append((c.x, c.y, z))
            faces.append((k, k + 1, k + 2, k + 3))
            p = q
    return reb.mesh_object(name, verts, faces, m, smooth=False)


def scratches(name, m, at, facing, count=5, length=0.6, seed=0):
    """Gouges down a wall or a door: fingernails, or claws. `facing` is the
    wall's outward normal (dx, dy); `at` the top middle."""
    rng = random.Random(seed)
    n = Vector((facing[0], facing[1], 0)).normalized()
    side = Vector((-n.y, n.x, 0))
    parts = []
    for i in range(count):
        top = Vector(at) + side * (i - count / 2) * 0.035 + n * 0.006
        bottom = top + Vector((0, 0, -length * rng.uniform(0.6, 1.0))) + side * rng.uniform(-0.05, 0.05)
        parts.append(rod(f"{name} {i}", m, top, bottom, 0.004, 4))
    return join(name, parts)


# ---------------------------------------------------------------------------
# Furniture and clutter
# ---------------------------------------------------------------------------


def table(name, m, at, size=(1.2, 0.7, 0.76), rot=0.0, legs_mat=None):
    x, y, z = at
    sx, sy, h = size
    c, s = math.cos(rot), math.sin(rot)
    parts = [reb.prim("cube", f"{name} top", m, (x, y, z + h - 0.02), (sx, sy, 0.04), rot=(0, 0, rot), bevel=0.004)]
    for dx in (-1, 1):
        for dy in (-1, 1):
            lx, ly = dx * (sx / 2 - 0.05), dy * (sy / 2 - 0.05)
            parts.append(reb.prim("cube", f"{name} leg", legs_mat or m, (x + lx * c - ly * s, y + lx * s + ly * c, z + (h - 0.04) / 2), (0.05, 0.05, h - 0.04), rot=(0, 0, rot)))
    return join(name, parts)


def chair(name, m, at, rot=0.0, tipped=False):
    """A wooden chair facing `rot` (radians about z); tipped lies it on its back."""
    parts = [
        reb.prim("cube", "seat", m, (0, 0, 0.45), (0.42, 0.42, 0.04)),
        reb.prim("cube", "back", m, (-0.19, 0, 0.75), (0.04, 0.4, 0.55)),
    ]
    for dx in (-0.18, 0.18):
        for dy in (-0.18, 0.18):
            parts.append(reb.prim("cube", "leg", m, (dx, dy, 0.22), (0.04, 0.04, 0.45)))
    ob = join(name, parts, origin=(0, 0, 0))
    if tipped:
        ob.rotation_euler = (0, -math.pi / 2, rot)
        ob.location = (at[0], at[1], at[2] + 0.21)
    else:
        ob.rotation_euler = (0, 0, rot)
        ob.location = at
    return ob


def bunk(name, frame_m, at, rot=0.0, levels=2, mattress=True, slept_in=True, seed=0):
    """An iron bunk, mattresses stained, blankets thrown back."""
    rng = random.Random(seed)
    x, y, z = at
    L, W = 1.95, 0.85
    parts = []
    tall = 0.75 + (levels - 1) * 1.25
    for dx in (-L / 2, L / 2):
        for dy in (-W / 2, W / 2):
            parts.append(reb.prim("cyl", "post", frame_m, (dx, dy, tall / 2), (0.04, 0.04, tall), segments=8))
    for lv in range(levels):
        h = 0.35 + lv * 1.25
        for dy in (-W / 2, W / 2):
            parts.append(reb.prim("cube", "rail", frame_m, (0, dy, h), (L, 0.03, 0.04)))
        for dx in (-L / 2, L / 2):
            parts.append(reb.prim("cube", "rail", frame_m, (dx, 0, h), (0.03, W, 0.04)))
    ob = join(name, parts, origin=(0, 0, 0))
    ob.location = at
    ob.rotation_euler = (0, 0, rot)
    out = [ob]
    if mattress:
        for lv in range(levels):
            h = 0.35 + lv * 1.25 + 0.08
            mm = reb.prim("cube", f"{name} mattress", mat("mattress"), (0, 0, h), (L - 0.06, W - 0.06, 0.13), bevel=0.04)
            mm.parent = ob
            if slept_in and rng.random() < 0.8:
                bl = reb.cloth(f"{name} blanket", mat("flannel") if rng.random() < 0.5 else mat("canvas"), (rng.uniform(-0.3, 0.3), 0, h + 0.09), (1.1, 0.95), lumps=0.07, seed=seed * 7 + lv, rot=(0, 0, rng.uniform(-0.3, 0.3)))
                bl.parent = ob
    return out


def shelves(name, m, at, size=(1.0, 0.3, 1.8), rows=4, rot=0.0, clutter=0.7, seed=0):
    """Open shelves along a wall, with jars, tins and bottles on them."""
    rng = random.Random(seed)
    sx, sy, sz = size
    parts = []
    for side in (-sx / 2, sx / 2):
        parts.append(reb.prim("cube", "side", m, (side, 0, sz / 2), (0.03, sy, sz)))
    for r in range(rows):
        parts.append(reb.prim("cube", "shelf", m, (0, 0, 0.1 + r * (sz - 0.15) / (rows - 1)), (sx, sy, 0.025)))
    ob = join(name, parts, origin=(0, 0, 0))
    ob.location = at
    ob.rotation_euler = (0, 0, rot)
    for r in range(rows):
        h = 0.1 + r * (sz - 0.15) / (rows - 1) + 0.0125
        xx = -sx / 2 + 0.06
        while xx < sx / 2 - 0.06:
            if rng.random() < clutter:
                kind = rng.choice(("tin", "jar", "bottle", "box"))
                if kind == "tin":
                    it = reb.prim("cyl", "tin", mat("rust") if rng.random() < 0.5 else mat("steel"), (xx, rng.uniform(-0.05, 0.05), h + 0.06), (0.08, 0.08, 0.12), segments=10)
                elif kind == "jar":
                    it = reb.prim("cyl", "jar", mat("glass"), (xx, rng.uniform(-0.05, 0.05), h + 0.08), (0.09, 0.09, 0.16), segments=10)
                elif kind == "bottle":
                    it = beer_bottle("bottle", (xx, rng.uniform(-0.05, 0.05), h))
                else:
                    it = reb.prim("cube", "box", mat("old paper"), (xx, 0, h + 0.07), (0.14, 0.16, 0.14), rot=(0, 0, rng.uniform(-0.2, 0.2)))
                it.parent = ob
            xx += rng.uniform(0.09, 0.16)
    return ob


def crate(name, m, at, size=(0.6, 0.5, 0.5), rot=0.0, open_=False):
    x, y, z = at
    parts = [reb.prim("cube", "body", m, (0, 0, size[2] / 2), size, bevel=0.01)]
    for dz in (0.08, size[2] - 0.08):
        parts.append(reb.prim("cube", "slat", m, (0, 0, dz), (size[0] + 0.02, size[1] + 0.02, 0.06)))
    ob = join(name, parts, origin=(0, 0, 0))
    ob.location = at
    ob.rotation_euler = (0, 0, rot)
    if open_:
        lid = reb.prim("cube", f"{name} lid", m, (size[0] * 0.7, 0.1, 0.02), (size[0], size[1], 0.03), rot=(0, 0.25, 0.4))
        lid.parent = ob
    return ob


def typewriter(name, at, rot=0.0, body_m=None, page=True):
    """A heavy black office typewriter standing on `at` (its bottom centre),
    its keys toward +y turned by `rot` about z, a page wound into it. One
    mesh, about 0.36 x 0.32 m: big shapes that still read at 320 x 240."""
    body = body_m or reb.mat_metal("Typewriter enamel", (0.018, 0.018, 0.02), 0.25)
    keys = reb.mat_plain("Typewriter keys", (0.5, 0.48, 0.42), 0.5)
    platen = mat("rubber")
    parts = [
        reb.prim("cube", "frame", body, (0, -0.02, 0.05), (0.34, 0.24, 0.1), bevel=0.012),
        # The keyboard's slope down toward her.
        reb.prim("cube", "deck", body, (0, 0.1, 0.04), (0.32, 0.12, 0.05), rot=(-0.35, 0, 0), bevel=0.008),
        # The type basket's hood and the carriage across the back.
        reb.prim("cyl", "hood", body, (0, -0.02, 0.1), (0.26, 0.12, 0.08), rot=(0, math.pi / 2, 0), segments=16),
        reb.prim("cube", "carriage", body, (0, -0.1, 0.15), (0.4, 0.07, 0.05), bevel=0.006),
        reb.prim("cyl", "platen", platen, (0, -0.1, 0.18), (0.05, 0.05, 0.42), rot=(0, math.pi / 2, 0), segments=14),
    ]
    for side in (-1, 1):
        parts.append(reb.prim("cyl", "knob", platen, (side * 0.225, -0.1, 0.18), (0.045, 0.045, 0.03), rot=(0, math.pi / 2, 0), segments=12))
        parts.append(reb.prim("cyl", "spool", body, (side * 0.1, -0.02, 0.145), (0.06, 0.06, 0.015), segments=12))
    parts.append(rod("return lever", mat("steel"), (-0.2, -0.08, 0.2), (-0.27, 0.0, 0.24), 0.006))
    for row in range(4):
        for k in range(10 - (row == 3) * 2):
            x = (k - 4.5 + (row == 3)) * 0.028 + row * 0.006
            parts.append(reb.prim("cyl", "key", keys, (x, 0.145 - row * 0.03, 0.07 + row * 0.011), (0.02, 0.02, 0.012), segments=8))
    parts.append(reb.prim("cube", "space bar", keys, (0, 0.17, 0.06), (0.16, 0.018, 0.01)))
    if page:
        paper = reb.prim("cube", "page", mat("paper"), (0, -0.13, 0.3), (0.21, 0.004, 0.24), rot=(-0.25, 0, 0))
        parts.append(paper)
    ob = join(name, parts, origin=(0, 0, 0))
    ob.location = at
    ob.rotation_euler = (0, 0, rot)
    return ob


# RE1's item box: its lid is a 3D object of the game's own, the same in every
# save room (object model 0 of ROOM1000, 1440 x 2160 units, hinged along one
# long edge), placed by the room script on a body painted into the background.
ITEM_BOX_DEPTH = 1440 / reb.UNITS
ITEM_BOX_WIDTH = 2160 / reb.UNITS
# The lid sits at game Y -1440 and reaches 51 units below that: the body's top.
ITEM_BOX_HEIGHT = (1440 - 51) / reb.UNITS
ITEM_BOX_LID_Y = -1440


def item_box(name, at, face, scale=1.0):
    """The body of RE1's item box on the floor at `at` (x, y: its middle), its
    front toward `face` (one of the four axis directions), in the look of the
    game's lid: dark rusted metal in dull embossed trim. `scale` shrinks it
    and the lid together, for a small room. Not masked: it stands against a
    wall, and a mask would draw over the lid. Returns the lid's placement for
    the room script: game x, y, z of its hinge, its angle and its scale."""
    fx, fy = face
    w, d, h = ITEM_BOX_WIDTH * scale, ITEM_BOX_DEPTH * scale, ITEM_BOX_HEIGHT * scale
    rust = reb.mat_surface("Item box rust", [(0.0, (0.06, 0.035, 0.025)), (0.6, (0.12, 0.07, 0.045)), (1.0, (0.24, 0.11, 0.05))], scale=14, rough=0.6, bump=0.35)
    trim = reb.mat_surface("Item box trim", [(0.0, (0.1, 0.095, 0.09)), (0.5, (0.18, 0.17, 0.16)), (1.0, (0.26, 0.25, 0.23))], scale=40, rough=0.45, bump=0.8)
    # Built facing +y (south), then turned.
    parts = [reb.prim("cube", "body", rust, (0, 0, h / 2), (w - 0.02, d - 0.02, h), bevel=0.006)]
    t = 0.07 * scale
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(reb.prim("cube", "corner", trim, (sx * (w / 2 - t / 2), sy * (d / 2 - t / 2), h / 2), (t, t, h), bevel=0.008))
    parts.append(reb.prim("cube", "rim", trim, (0, 0, h - t / 2), (w, d, t), bevel=0.008))
    parts.append(reb.prim("cube", "plinth", trim, (0, 0, 0.04 * scale), (w + 0.01, d + 0.01, 0.08 * scale), bevel=0.008))
    parts.append(reb.prim("cube", "front panel frame", trim, (0, d / 2 - 0.004, h * 0.48), (w * 0.62, 0.012, h * 0.55), bevel=0.004))
    parts.append(reb.prim("cube", "front panel", rust, (0, d / 2 + 0.002, h * 0.48), (w * 0.56, 0.012, h * 0.47)))
    parts.append(reb.prim("cube", "lock plate", trim, (0, d / 2 + 0.01, h - 0.11 * scale), (0.12 * scale, 0.012, 0.1 * scale), bevel=0.003))
    ob = join(name, parts, origin=(0, 0, 0))
    ob.location = (at[0], at[1], 0.0)
    # Front +y turned to `face`: +y is angle 3072, the game's south.
    yaw = math.atan2(fy, fx) - math.pi / 2
    ob.rotation_euler = (0, 0, yaw)
    reb.wall(ob)
    hinge = (at[0] - fx * d / 2, at[1] - fy * d / 2)
    return {"x": reb.g(hinge[0]), "z": reb.g(hinge[1]), "y": round(ITEM_BOX_LID_Y * scale), "angle": angle(face), "scale": scale}


def drum(name, m, at, tipped=False, rot=0.0):
    """A 200-litre oil drum, standing or on its side (rolled toward `rot`)."""
    ob = reb.prim("cyl", name, m, (0, 0, 0), (0.58, 0.58, 0.88), segments=20)
    for dz in (-0.29, 0.0, 0.29):
        ring = reb.prim("cyl", "hoop", m, (0, 0, dz), (0.6, 0.6, 0.025), segments=20)
        ring.parent = ob
    if tipped:
        ob.rotation_euler = (math.pi / 2, 0, rot)
        ob.location = (at[0], at[1], at[2] + 0.3)
    else:
        ob.rotation_euler = (0, 0, rot)
        ob.location = (at[0], at[1], at[2] + 0.44)
    return ob


def papers(name, at, spread=0.5, count=8, seed=0, m=None, z=0.0):
    """Sheets of paper scattered over a floor or a desk."""
    rng = random.Random(seed)
    parts = []
    for i in range(count):
        parts.append(reb.prim("cube", "sheet", m or (mat("paper") if rng.random() < 0.6 else mat("old paper")),
                              (at[0] + rng.gauss(0, spread / 2), at[1] + rng.gauss(0, spread / 2), at[2] + z + 0.002 + i * 0.0006),
                              (0.21, 0.28, 0.001), rot=(rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), rng.uniform(0, math.pi))))
    return join(name, parts)


def beer_bottle(name, at, tipped=False, yaw=0.0):
    """An empty brown beer bottle standing on `at` (or on its side, rolled
    toward `yaw`): a body, a shoulder, a neck and a faded paper label. One
    mesh, about 0.24 m tall."""
    label = reb.mat_plain("Beer label", (0.42, 0.36, 0.25), 0.9)
    parts = [
        reb.prim("cyl", "body", mat("bottle"), (0, 0, 0.075), (0.064, 0.064, 0.15), segments=12),
        reb.prim("sphere", "shoulder", mat("bottle"), (0, 0, 0.15), (0.064, 0.064, 0.06), segments=12),
        reb.prim("cyl", "neck", mat("bottle"), (0, 0, 0.2), (0.026, 0.026, 0.08), segments=10),
        reb.prim("cyl", "lip", mat("bottle"), (0, 0, 0.238), (0.03, 0.03, 0.008), segments=10),
        reb.prim("cyl", "label", label, (0, 0, 0.07), (0.066, 0.066, 0.07), segments=12),
    ]
    ob = join(name, parts, origin=(0, 0, 0))
    if tipped:
        ob.rotation_euler = (math.pi / 2, 0, yaw)
        ob.location = (at[0], at[1], at[2] + 0.032)
    else:
        ob.rotation_euler = (0, 0, yaw)
        ob.location = at
    return ob


def bottles(name, at, count=4, spread=0.4, seed=0, tipped=0.5):
    """Empty beer bottles stood and knocked over round `at`."""
    rng = random.Random(seed)
    parts = []
    for i in range(count):
        p = (at[0] + rng.gauss(0, spread / 2), at[1] + rng.gauss(0, spread / 2), at[2])
        parts.append(beer_bottle("bottle", p, tipped=rng.random() < tipped, yaw=rng.uniform(0, 2 * math.pi)))
    return join(name, parts)


def shards(name, at, spread=0.6, count=20, seed=0, m=None):
    """Broken glass under a window."""
    rng = random.Random(seed)
    verts, faces = [], []
    for _ in range(count):
        c = Vector((at[0] + rng.gauss(0, spread / 2), at[1] + rng.gauss(0, spread / 2), at[2] + 0.003))
        s = rng.uniform(0.02, 0.07)
        k = len(verts)
        for j in range(3):
            a = rng.uniform(0, 2 * math.pi)
            verts.append(tuple(c + Vector((math.cos(a) * s, math.sin(a) * s, 0))))
        faces.append((k, k + 1, k + 2))
    return reb.mesh_object(name, verts, faces, m or mat("glass"), smooth=False)


def barricade(name, m, a, b, z0=0.3, z1=1.9, count=5, seed=0, nails=True):
    """Boards nailed across an opening from a to b (floor points), in a hurry."""
    rng = random.Random(seed)
    a, b = Vector((*a, 0)), Vector((*b, 0))
    mid = (a + b) / 2
    span = (b - a).length + 0.3
    yaw = math.atan2(b.y - a.y, b.x - a.x)
    parts = []
    for i in range(count):
        z = z0 + (z1 - z0) * (i + rng.uniform(-0.2, 0.2)) / max(1, count - 1)
        tilt = rng.uniform(-0.35, 0.35)
        parts.append(reb.prim("cube", "board", m, (mid.x, mid.y, z), (span, 0.025, rng.uniform(0.12, 0.2)), rot=(tilt, 0, yaw)))
        parts[-1].rotation_euler = (0, tilt, yaw)
    return join(name, parts)


def lantern(name, at, energy=12, rgb=(1.0, 0.62, 0.28), hanging=False):
    """A hurricane lamp: returns (lamp object, its light, its flame material) for Anim.flicker."""
    flame = reb.mat_emit(f"{name} flame", (1.0, 0.6, 0.25), 25)
    x, y, z = at
    parts = [
        reb.prim("cyl", "base", mat("rust"), (x, y, z + 0.03), (0.14, 0.14, 0.06), segments=12),
        reb.prim("cyl", "globe", mat("glass"), (x, y, z + 0.16), (0.11, 0.11, 0.2), segments=12),
        reb.prim("cone", "cap", mat("rust"), (x, y, z + 0.29), (0.13, 0.13, 0.06), segments=12, top=0.3),
    ]
    if hanging:
        parts.append(reb.prim("cube", "handle", mat("iron"), (x, y, z + 0.38), (0.12, 0.006, 0.006)))
    lamp = join(name, parts)
    f = reb.prim("cone", f"{name} wick", flame, (x, y, z + 0.14), (0.025, 0.025, 0.06), segments=8)
    light = reb.point(f"{name} light", (x, y, z + 0.16), energy, rgb, 0.03)
    return lamp, light, flame


def candle(name, at, energy=3, height=0.12):
    flame = reb.mat_emit(f"{name} flame", (1.0, 0.65, 0.3), 30)
    x, y, z = at
    stick = reb.prim("cyl", name, reb.mat_plain("Wax", (0.62, 0.58, 0.48), 0.5), (x, y, z + height / 2), (0.03, 0.03, height), segments=10)
    reb.prim("cone", f"{name} flame", flame, (x, y, z + height + 0.018), (0.012, 0.012, 0.035), segments=8)
    splat(f"{name} wax", reb.mat_plain("Wax drips", (0.6, 0.56, 0.46), 0.5), (x, y, z), 0.04, seed=len(name))
    light = reb.point(f"{name} light", (x, y, z + height + 0.03), energy, (1.0, 0.6, 0.3), 0.01)
    return stick, light, flame


def bulb(name, at, energy=20, rgb=(1.0, 0.8, 0.55), flex=0.5):
    """A bare bulb on a flex hanging from `at` (the ceiling point)."""
    glow = reb.mat_emit(f"{name} glow", rgb, 30)
    x, y, z = at
    cord = reb.prim("cyl", f"{name} flex", reb.mat_plain("Flex", (0.02, 0.02, 0.02), 0.5), (x, y, z - flex / 2), (0.012, 0.012, flex))
    glass = reb.prim("sphere", f"{name} bulb", glow, (x, y, z - flex - 0.04), (0.07, 0.07, 0.1), segments=12)
    light = reb.point(f"{name} light", (x, y, z - flex - 0.06), energy, rgb, 0.03)
    return cord, glass, light, glow


# ---------------------------------------------------------------------------
# The dead
# ---------------------------------------------------------------------------

# Joint positions in metres for a body 1.78 m tall, its head toward +x, lying
# on its back, then face down, then sitting slumped against a wall at x = 0
# (legs out toward +x). Left side is +y. corpses.py poses each MakeHuman body
# to these; body() lays a pool or a sheet by them.
_POSES = {
    "back": {
        "head": (1.62, 0.0, 0.11), "neck": (1.46, 0, 0.12), "chest": (1.22, 0, 0.13), "pelvis": (0.88, 0, 0.12),
        "l_shoulder": (1.4, 0.2, 0.12), "r_shoulder": (1.4, -0.2, 0.12),
        "l_elbow": (1.14, 0.36, 0.05), "r_elbow": (1.33, -0.49, 0.045), "l_hand": (0.89, 0.31, 0.035), "r_hand": (1.54, -0.64, 0.035),
        "l_hip": (0.86, 0.11, 0.12), "r_hip": (0.86, -0.11, 0.12), "l_knee": (0.54, 0.32, 0.215), "r_knee": (0.47, -0.17, 0.085),
        "l_foot": (0.18, 0.21, 0.08), "r_foot": (0.06, -0.25, 0.07),
    },
    "front": {
        "head": (1.6, 0.06, 0.12), "neck": (1.46, 0, 0.13), "chest": (1.22, 0, 0.14), "pelvis": (0.88, 0, 0.13),
        "l_shoulder": (1.4, 0.2, 0.13), "r_shoulder": (1.4, -0.2, 0.13),
        "l_elbow": (1.49, 0.48, 0.055), "r_elbow": (1.13, -0.33, 0.06), "l_hand": (1.73, 0.32, 0.035), "r_hand": (0.89, -0.46, 0.035),
        "l_hip": (0.86, 0.11, 0.12), "r_hip": (0.86, -0.11, 0.12), "l_knee": (0.45, 0.16, 0.08), "r_knee": (0.55, -0.39, 0.085),
        "l_foot": (0.05, 0.18, 0.1), "r_foot": (0.14, -0.33, 0.1),
    },
    "slumped": {
        "head": (0.26, 0.12, 0.77), "neck": (0.16, 0.04, 0.72), "chest": (0.09, 0, 0.5), "pelvis": (0.2, 0, 0.14),
        "l_shoulder": (0.1, 0.2, 0.68), "r_shoulder": (0.1, -0.2, 0.68),
        "l_elbow": (0.15, 0.3, 0.4), "r_elbow": (0.32, -0.3, 0.45), "l_hand": (0.42, 0.3, 0.1), "r_hand": (0.5, -0.12, 0.22),
        "l_hip": (0.22, 0.11, 0.14), "r_hip": (0.22, -0.11, 0.14), "l_knee": (0.57, 0.27, 0.37), "r_knee": (0.66, -0.15, 0.14),
        "l_foot": (0.83, 0.34, 0.08), "r_foot": (1.08, -0.16, 0.08),
    },
}

# What corpses.py baked into each vertex's "part": 1 + an index here.
_PARTS = ["upperarm_l", "lowerarm_l", "hand_l", "upperarm_r", "lowerarm_r", "hand_r",
          "thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r"]
# A missing joint takes the bone ending there and every bone below it.
_BELOW = {"elbow": ("upperarm", "lowerarm", "hand"), "hand": ("lowerarm", "hand"),
          "knee": ("thigh", "calf", "foot"), "foot": ("calf", "foot")}
_LIBRARY = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "corpses.blend")
_corpses = {}


def _corpse(figure, pose):
    """The baked corpse from corpses.blend (blender/build-corpses.ts), appended once."""
    key = f"Corpse {figure} {pose}"
    if key not in _corpses:
        if not os.path.exists(_LIBRARY):
            raise RuntimeError(f"{_LIBRARY} is missing: run tools/rebecca/blender/build-corpses.ts")
        with bpy.data.libraries.load(_LIBRARY) as (_, dst):
            dst.objects = [key]
        _corpses[key] = dst.objects[0]
    return _corpses[key]


def _cut(me, missing, mirror, flesh):
    """Take the missing limbs off the mesh and close each stump with `flesh`."""
    gone = set()
    for joint in missing:
        side, what = joint.split("_", 1)
        if mirror:
            side = "r" if side == "l" else "l"
        gone |= {_PARTS.index(f"{b}_{side}") + 1 for b in _BELOW[what]}
    bm = bmesh.new()
    bm.from_mesh(me)
    part = bm.verts.layers.int.get("part")
    for e in bm.edges:
        e.tag = e.is_boundary
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v[part] in gone], context="VERTS")
    me.materials.append(flesh)
    stumps = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary and not e.tag], sides=0)
    for f in stumps["faces"]:
        f.material_index = len(me.materials) - 1
    bm.to_mesh(me)
    bm.free()


def body(name, at, heading=0.0, pose="back", top=None, legs=None, bloody=0.0, seed=0, sheet=False, missing=(), figure="man"):
    """A dead man (or, `figure` "woman", a woman): `pose` back, front or
    slumped; head toward `heading` (radians from +x). `top` and `legs` are
    clothing materials; `bloody` lays a pool under him; `sheet` covers him;
    `missing` lists parts gone ("l_hand", "r_knee"...: the limb below that
    joint). An odd `seed` lays him out mirrored."""
    rng = random.Random(seed)
    j = {k: Vector(v) for k, v in _POSES[pose].items()}
    me = _corpse(figure, pose).data.copy()
    mirror = seed % 2 == 1
    if mirror:
        me.transform(Matrix.Scale(-1, 4, (0, 1, 0)))
        me.flip_normals()
    for i, m in enumerate(me.materials):
        slot = m.name.split(".")[0]
        if slot in ("top", "legs"):
            me.materials[i] = (top or mat("flannel")) if slot == "top" else (legs or mat("denim"))
    if missing:
        _cut(me, missing, mirror, mat("old blood"))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = at
    ob.rotation_euler = (0, 0, heading)
    bpy.context.view_layer.update()
    if bloody:
        c = ob.matrix_world @ ((j["chest"] + j["pelvis"]) / 2)
        splat(f"{name} pool", mat("blood"), (c.x, c.y, at[2]), 0.45 * bloody + 0.25, rot=(0, 0, rng.uniform(0, 6)), seed=seed, stretch=(1.4, 1.0))
    if sheet:
        c = ob.matrix_world @ ((j["chest"] + j["pelvis"]) / 2)
        sh = reb.cloth(f"{name} sheet", mat("sheet"), (c.x, c.y, at[2] + 0.17), (2.0, 0.95), rot=(0, 0, heading), lumps=0.08, seed=seed)
        ob.hide_render = True
        return sh
    return ob


def drape(name, m, over, centre, size, yaw=0.0, base=0.0, support=None, gap=0.025, cuts=40, lumps=0.015, slope=0.7, seed=0):
    """A blanket or a sheet laid over `over` (objects such as a body), so it
    rests on them instead of cutting through: `size` (x, y) metres round
    `centre` (x, y), turned by `yaw`, on a surface at height `base`. Each
    point sits `gap` above whatever is under it, and the cloth spans the
    hollows between high points at `slope`, as fabric does. Beyond
    `support` (x0, y0, x1, y1 in the cloth's own frame, default all of it)
    it hangs down over the edge."""
    from mathutils.bvhtree import BVHTree
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    trees = []
    for ob in over:
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        me.transform(ob.matrix_world)
        trees.append(BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons]))
        ev.to_mesh_clear()
    sx, sy = size
    sup = support or (-sx / 2, -sy / 2, sx / 2, sy / 2)
    c, s_ = math.cos(yaw), math.sin(yaw)
    n = cuts
    local = [(-sx / 2 + sx * i / n, -sy / 2 + sy * j / n) for j in range(n + 1) for i in range(n + 1)]
    lift, touch = [], []
    for lx, ly in local:
        wx, wy = centre[0] + lx * c - ly * s_, centre[1] + lx * s_ + ly * c
        top, hit_z = base, None
        for t in trees:
            hit = t.ray_cast(Vector((wx, wy, base + 3.0)), Vector((0, 0, -1)))
            if hit[0] is not None:
                hit_z = hit[0].z if hit_z is None else max(hit_z, hit[0].z)
        lift.append(max(top, hit_z if hit_z is not None else top) + gap)
        touch.append(hit_z)
    # Span the hollows: a point is no lower than any neighbour less the slope.
    step = max(sx, sy) / n
    reach = 4
    tented = list(lift)
    for j in range(n + 1):
        for i in range(n + 1):
            best = lift[j * (n + 1) + i]
            for dj in range(-reach, reach + 1):
                for di in range(-reach, reach + 1):
                    a, b = i + di, j + dj
                    if 0 <= a <= n and 0 <= b <= n:
                        best = max(best, lift[b * (n + 1) + a] - slope * step * math.hypot(di, dj))
            tented[j * (n + 1) + i] = best
    off = Vector((seed * 7.1, seed * 3.3, seed * 1.7))
    verts = []
    for (lx, ly), z, hit_z in zip(local, tented, touch):
        out = max(sup[0] - lx, lx - sup[2], sup[1] - ly, ly - sup[3], 0.0)
        if out > 0:
            # Over the edge it hangs, but still lies on a limb that is there.
            z = max(z - min(out * 2.5, z - 0.02), hit_z + gap if hit_z is not None else 0.0)
        z += lumps * noise.noise(Vector((lx, ly, 0)) * 6 + off)
        verts.append((centre[0] + lx * c - ly * s_, centre[1] + lx * s_ + ly * c, z))
    faces = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]
    return reb.mesh_object(name, verts, faces, m, smooth=True)


# Dana's Forest Service uniform (npc/skins.ts) in linear colour. Every
# ranger of the day wears it, living or dead (STYLE: the owner's review).
UNIFORM = {
    "jacket": (0.042, 0.069, 0.032),     # forest green
    "shirt": (0.3, 0.25, 0.13),          # khaki, in the open front
    "trousers": (0.025, 0.037, 0.019),   # darker green, cargo pockets
    "felt": (0.3, 0.19, 0.08),           # the campaign hat
    "gold": (0.61, 0.38, 0.06),          # the shield, the patch's edge
    "patch": (0.16, 0.07, 0.02),         # the shoulder patch's brown
    "tree": (0.05, 0.15, 0.04),          # the patch's green tree
    "leather": (0.06, 0.03, 0.012),      # belt and boots
}
# Which way a body's chest faces, and which way is up it, in its own frame.
_FACING = {"back": ((0, 0, 1), (1, 0, 0)), "slumped": ((1, 0, 0.2), (0, 0, 1)), "front": (None, (1, 0, 0))}


def _decal(name, m, ob, centre, out, up, size, inside=None, res=8, lift=0.005):
    """A patch on a body's surface: a grid `size` (up, across) metres round
    `centre`, in the body's own frame, each point dropped onto the body by a
    ray from `out`side. inside(a, b), a and b from -1 to 1, cuts a shape."""
    out = Vector(out).normalized()
    up = (Vector(up) - out * Vector(up).dot(out)).normalized()
    side = up.cross(out)
    pts = []
    for i in range(res + 1):
        for j in range(res + 1):
            a, b = 2 * i / res - 1, 2 * j / res - 1
            p = Vector(centre) + up * a * size[0] / 2 + side * b * size[1] / 2
            hit, loc, normal, _ = ob.ray_cast(p + out * 0.3, -out, distance=0.6)
            pts.append((loc + normal * lift) if hit else None)
    v, f, index = [], [], {}
    for i in range(res):
        for j in range(res):
            corners = [i * (res + 1) + j, i * (res + 1) + j + 1, (i + 1) * (res + 1) + j + 1, (i + 1) * (res + 1) + j]
            a, b = 2 * (i + 0.5) / res - 1, 2 * (j + 0.5) / res - 1
            if any(pts[c] is None for c in corners) or (inside and not inside(a, b)):
                continue
            for c in corners:
                if c not in index:
                    index[c] = len(v)
                    v.append(tuple(pts[c]))
            f.append(tuple(index[c] for c in corners))
    d = reb.mesh_object(name, v, f, m, smooth=False)
    d.matrix_world = ob.matrix_world.copy()
    return d


def _shield(a, b):
    """A badge's outline: square shoulders, the sides closing to a point below."""
    return abs(b) < (1.0 if a > -0.2 else 1.0 - ((-0.2 - a) / 0.8) ** 1.4 * 0.95)


def ranger(name, at, heading=0.0, pose="back", seed=0, missing=(), bloody=0.0):
    """A dead Forest Service ranger in Dana's uniform (npc/skins.ts): the
    forest-green jacket open over a khaki shirt, the gold shield on his left
    chest and a black name plate on his right, the brown shield patch with
    its green tree on each shoulder, dark green trousers and a brown belt
    with a brass buckle. Arguments as body(). Returns the body."""
    s = reb.mat_surface
    u = UNIFORM
    jacket = s("Ranger jacket", [(0.0, tuple(c * 0.55 for c in u["jacket"])), (0.6, u["jacket"]), (1.0, tuple(c * 1.3 for c in u["jacket"]))], scale=30, bump=0.25)
    trousers = s("Ranger trousers", [(0.0, tuple(c * 0.6 for c in u["trousers"])), (1.0, tuple(c * 1.3 for c in u["trousers"]))], scale=40, bump=0.25)
    ob = body(name, at, heading, pose, top=jacket, legs=trousers, bloody=bloody, seed=seed, missing=missing)
    bpy.context.view_layer.update()
    flip = -1 if seed % 2 == 1 else 1
    j = {k: Vector((x, y * flip, z)) for k, (x, y, z) in _POSES[pose].items()}
    front, up = _FACING[pose]
    shirt = s("Ranger shirt", [(0.0, tuple(c * 0.7 for c in u["shirt"])), (1.0, u["shirt"])], scale=40, bump=0.2)
    gold = reb.mat_metal("Ranger gold", u["gold"], 0.35)
    leather = s("Ranger leather", [(0.0, u["leather"]), (1.0, tuple(c * 2.2 for c in u["leather"]))], scale=20, rough=0.5, bump=0.2)
    parts = []
    if front is not None:
        front, up = Vector(front).normalized(), Vector(up)
        side = up.cross(front).normalized()
        chest, neck, pelvis = j["chest"], j["neck"], j["pelvis"]
        # The open front: khaki from the collar down to the chest, narrowing.
        parts.append(_decal(f"{name} shirt", shirt, ob, (neck + chest) / 2 + up * 0.03, front, up, (0.34, 0.2), lambda a, b: abs(b) < 0.25 + 0.75 * (a + 1) / 2))
        # The shield and the name plate.
        badge_at = chest + up * 0.07 + side * (-0.1 * flip)
        parts.append(_decal(f"{name} shield", gold, ob, badge_at, front, up, (0.075, 0.065), _shield, res=8, lift=0.007))
        parts.append(_decal(f"{name} name plate", mat("black"), ob, chest + up * 0.09 + side * (0.1 * flip), front, up, (0.022, 0.085), lift=0.007))
        # The belt across his middle and its buckle.
        belt_at = pelvis + (chest - pelvis) * 0.22
        parts.append(_decal(f"{name} belt", leather, ob, belt_at, front, up, (0.05, 0.44), res=10, lift=0.006))
        parts.append(_decal(f"{name} buckle", gold, ob, belt_at, front, up, (0.055, 0.07), res=4, lift=0.009))
    # The Forest Service patch on the outside of each shoulder.
    tree_m = reb.mat_plain("Patch tree", u["tree"], 0.8)
    patch_m = reb.mat_plain("Patch brown", u["patch"], 0.8)
    for sh, el in (("l_shoulder", "l_elbow"), ("r_shoulder", "r_elbow")):
        if any(k.endswith(("elbow", "shoulder")) and k[0] == sh[0] for k in missing):
            continue
        p = j[sh].lerp(j[el], 0.3)
        arm = (j[sh] - j[el]).normalized()
        out = Vector((0, 1 if j[sh].y > 0 else -1, 0))
        out = (out - arm * out.dot(arm)).normalized()
        parts.append(_decal(f"{name} patch edge", gold, ob, p, out, arm, (0.11, 0.09), _shield, lift=0.006))
        parts.append(_decal(f"{name} patch", patch_m, ob, p, out, arm, (0.09, 0.07), _shield, lift=0.008))
        parts.append(_decal(f"{name} patch tree", tree_m, ob, p + arm * 0.005, out, arm, (0.06, 0.04), lambda a, b: abs(b) < (1 - a) / 2 and a > -0.8, res=6, lift=0.01))
    for p in parts:
        p.parent = ob
        p.matrix_parent_inverse = ob.matrix_world.inverted()
    return ob


def campaign_hat(name, at, heading=0.0, tilt=(0.0, 0.0)):
    """The ranger's felt campaign hat, as Dana wears: a flat round brim, a
    dark band, and the crown pinched into four dents to a peak. Returns it."""
    felt = reb.mat_surface("Hat felt", [(0.0, tuple(c * 0.6 for c in UNIFORM["felt"])), (1.0, UNIFORM["felt"])], scale=25, bump=0.15)
    parts = [
        reb.prim("cyl", "brim", felt, (0, 0, 0.006), (0.42, 0.4, 0.012), segments=24),
        reb.prim("cyl", "band", mat("black"), (0, 0, 0.025), (0.2, 0.19, 0.03), segments=16),
        reb.prim("cone", "crown", felt, (0, 0, 0.085), (0.24, 0.24, 0.12), rot=(0, 0, math.pi / 4), segments=4, top=0.25),
    ]
    for p in parts[2:]:
        bev = p.modifiers.new("Soft", "BEVEL")
        bev.width = 0.02
        bev.segments = 3
    ob = join(name, parts, origin=(0, 0, 0))
    ob.location = at
    ob.rotation_euler = (tilt[0], tilt[1], heading)
    return ob


def bones(name, at, spread=0.5, seed=0, skull=True):
    """What the dogs left: long bones, a ribcage half sunk in the dirt, a skull."""
    rng = random.Random(seed)
    parts = []
    for _ in range(rng.randint(4, 7)):
        a = Vector((at[0] + rng.gauss(0, spread / 2), at[1] + rng.gauss(0, spread / 2), at[2] + 0.02))
        d = Vector((math.cos(rng.uniform(0, 6.3)), math.sin(rng.uniform(0, 6.3)), 0)) * rng.uniform(0.2, 0.42)
        parts.append(rod("bone", mat("bone"), a, a + d, rng.uniform(0.015, 0.025), 6))
    c = Vector((at[0], at[1], at[2]))
    for i in range(6):
        parts.append(rod("rib", mat("bone"), c + Vector((i * 0.04, -0.12, 0.02)), c + Vector((i * 0.04 + 0.02, 0.0, 0.12)), 0.008, 5))
        parts.append(rod("rib", mat("bone"), c + Vector((i * 0.04, 0.12, 0.02)), c + Vector((i * 0.04 + 0.02, 0.0, 0.12)), 0.008, 5))
    if skull:
        parts.append(reb.prim("sphere", "skull", mat("bone"), (at[0] + spread * 0.6, at[1] - spread * 0.3, at[2] + 0.08), (0.16, 0.13, 0.17), segments=14))
    return join(name, parts)


def crow(name, at, heading=0.0, perched=True):
    """A crow, standing (perched) or with its wings out. Returns (body, wings) for Anim.flap."""
    parts = [
        reb.prim("sphere", "body", mat("feathers"), (0, 0, 0.12), (0.26, 0.13, 0.13), segments=12),
        reb.prim("sphere", "head", mat("feathers"), (0.13, 0, 0.2), (0.09, 0.08, 0.08), segments=10),
        reb.prim("cone", "beak", mat("black"), (0.2, 0, 0.2), (0.03, 0.03, 0.07), rot=(0, math.pi / 2, 0), segments=6),
        reb.prim("cube", "tail", mat("feathers"), (-0.17, 0, 0.11), (0.14, 0.07, 0.01), rot=(0, -0.3, 0)),
    ]
    if perched:
        for dy in (-0.03, 0.03):
            parts.append(reb.prim("cyl", "leg", mat("black"), (0.0, dy, 0.03), (0.01, 0.01, 0.07)))
    b = join(name, parts, origin=(0, 0, 0))
    b.location = at
    b.rotation_euler = (0, 0, heading)
    wings = []
    for side in (-1, 1):
        w = reb.mesh_object(f"{name} wing", [(0, 0, 0), (-0.12, side * 0.3, 0), (0.08, side * 0.24, 0)], [(0, 1, 2)], mat("feathers"), smooth=False)
        w.parent = b
        w.location = (0, side * 0.04, 0.15)
        w.rotation_euler = (side * (0.0 if not perched else 1.25), 0, 0)
        wings.append(w)
    return b, wings


def web(name, corner, size=0.35, facing=(-1, 1)):
    """A cobweb across a corner (the corner point, the two walls' directions)."""
    verts, faces = [], []
    c = Vector(corner)
    for i in range(9):
        a = i * math.pi / 16
        d = Vector((facing[0] * math.cos(a) * size, facing[1] * math.sin(a) * size, -size * 0.85))
        k = len(verts)
        verts += [tuple(c), tuple(c + d), tuple(c + d + Vector((0, 0, 0.004)))]
        faces.append((k, k + 1, k + 2))
    return reb.mesh_object(name, verts, faces, mat("web"), smooth=False)


# A web spinners' nest is not strands but silk laid on in layers until it
# is cloth: grey-white sheets matted over the rock, thickest under the roof
# and in the corners, torn into holes lower down, and heavy festoons hung
# between the walls and the roof (the Black Tiger's lair in the REmake).

_silk = []


def silk_material():
    """Matted spider silk: dirty grey-white and soft, see-through where it
    is thin. How thick it lies comes from the mesh's `silk` attribute (0
    none, 1 solid), broken into clumps and holes and streaked along the
    threads, which run down (object space z)."""
    if _silk:
        return _silk[0]
    m, nodes, links, bsdf = reb.nodes_material("Silk")
    m["worn"] = True  # no water stains: it is newer than the rock
    bsdf.inputs["Roughness"].default_value = 0.95
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.6
    tc = nodes.new("ShaderNodeTexCoord")
    attr = nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "silk"

    info = nodes.new("ShaderNodeObjectInfo")
    shift = nodes.new("ShaderNodeVectorMath")
    shift.operation = "MULTIPLY_ADD"
    shift.inputs[1].default_value = (53.0, 31.0, 17.0)
    links.new(info.outputs["Random"], shift.inputs[0])
    links.new(tc.outputs["Object"], shift.inputs[2])

    def tex(scale, detail, stretch=(1.0, 1.0, 1.0), rough=0.6):
        n = nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        m_ = nodes.new("ShaderNodeMapping")
        m_.inputs["Scale"].default_value = stretch
        links.new(shift.outputs[0], m_.inputs["Vector"])
        links.new(m_.outputs["Vector"], n.inputs["Vector"])
        return n.outputs["Fac"]

    def op(kind, a, b):
        n = nodes.new("ShaderNodeMath")
        n.operation = kind
        for i, x in enumerate((a, b)):
            if isinstance(x, float):
                n.inputs[i].default_value = x
            else:
                links.new(x, n.inputs[i])
        return n.outputs[0]

    def ramp(fac, stops):
        return reb.ramp(nodes, links, fac, stops).outputs["Color"]

    # A membrane: thin where it faces the eye, thick where it turns away
    # (its folds and edges catch the light), with torn holes running down
    # it and a few threads standing out, each on how thick the mesh says
    # it lies.
    facing = nodes.new("ShaderNodeLayerWeight")
    facing.inputs["Blend"].default_value = 0.35
    holes = ramp(tex(1.7, 2.0, (1.0, 1.0, 0.45)), [(0.4, (0.0, 0.0, 0.0)), (0.45, (1.0, 1.0, 1.0))])
    bands = nodes.new("ShaderNodeTexWave")
    bands.inputs["Scale"].default_value = 9.0
    bands.inputs["Distortion"].default_value = 6.0
    bands.inputs["Detail"].default_value = 3.0
    links.new(shift.outputs[0], bands.inputs["Vector"])
    threads = ramp(bands.outputs["Fac"], [(0.9, (0.0, 0.0, 0.0)), (0.97, (1.0, 1.0, 1.0))])
    sheet = op("MULTIPLY", op("MULTIPLY", attr.outputs["Fac"], holes), op("ADD", op("MULTIPLY", facing.outputs["Facing"], 0.65), 0.3))
    thick = op("ADD", sheet, op("MULTIPLY", op("MULTIPLY", threads, attr.outputs["Fac"]), 0.5))
    cover = reb.ramp(nodes, links, thick, [(0.05, (0.0, 0.0, 0.0)), (0.95, (0.9, 0.9, 0.9))])
    tint = reb.ramp(nodes, links, tex(3.0, 3.0), [(0.3, (0.4, 0.39, 0.36)), (0.7, (0.6, 0.59, 0.55))])
    links.new(tint.outputs["Color"], bsdf.inputs["Base Color"])
    clear = nodes.new("ShaderNodeBsdfTransparent")
    mix = nodes.new("ShaderNodeMixShader")
    links.new(cover.outputs["Color"], mix.inputs["Fac"])
    links.new(clear.outputs[0], mix.inputs[1])
    links.new(bsdf.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], nodes["Material Output"].inputs["Surface"])
    _silk.append(m)
    return m


def _silk_object(name, verts, faces, silk):
    """A silk mesh with its thickness per point, leaving out faces with none."""
    keep = [f for f in faces if max(silk[i] for i in f) > 0.02]
    ob = reb.mesh_object(name, verts, keep, silk_material())
    attr = ob.data.attributes.new("silk", "FLOAT", "POINT")
    attr.data.foreach_set("value", silk)
    ob.visible_shadow = False
    return ob


def _smoothstep(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def web_blanket(name, origin, u, v, out, cling, cover=0.6, corners=(False, False), roof=False, step=0.12, seed=0, loose=0.0):
    """Silk matted over the rectangle origin + s*u + t*v of a wall (v up it),
    `out` pointing from the room into the rock. Each point is cast along
    `out` onto `cling` (the rock's objects) and lies on whatever it meets
    first, held off it on the high points: silk bridges the hollows, it
    does not follow them. Thick over the top `cover` of the wall and in the
    corners (`corners`, at s=0 and s=1), thin and holed below, and fading at
    the other ends. With `roof`, a patch under the roof: thick in the middle,
    fading all round. `loose` lifts it that far off the rock and eases it
    more, for a second layer slung over the first."""
    from mathutils.bvhtree import BVHTree
    o, u, v, out = Vector(origin), Vector(u), Vector(v), Vector(out).normalized()
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    trees = []
    for ob in cling:
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        me.transform(ob.matrix_world)
        trees.append(BVHTree.FromPolygons([x.co.copy() for x in me.vertices], [tuple(p.vertices) for p in me.polygons]))
        ev.to_mesh_clear()
    nu, nv = max(4, round(u.length / step)), max(4, round(v.length / step))
    back = 1.0
    depth = []
    for j in range(nv + 1):
        for i in range(nu + 1):
            p = o + u * (i / nu) + v * (j / nv) - out * back
            hits = [h for h in (t.ray_cast(p, out, back * 3) for t in trees) if h[0] is not None]
            depth.append(min(h[3] for h in hits) if hits else None)
    # Rest on the high points: the nearest rock round each point, then eased.
    w = nu + 1
    known = [d for d in depth if d is not None]
    far = max(known) if known else back
    near = [min((depth[jj * w + ii] if depth[jj * w + ii] is not None else far) for jj in range(max(0, j - 2), min(nv, j + 2) + 1) for ii in range(max(0, i - 2), min(nu, i + 2) + 1)) for j in range(nv + 1) for i in range(nu + 1)]
    for _ in range(3 + round(loose * 40)):
        near = [sum(near[jj * w + ii] for jj in range(max(0, j - 1), min(nv, j + 1) + 1) for ii in range(max(0, i - 1), min(nu, i + 1) + 1)) / ((min(nv, j + 1) - max(0, j - 1) + 1) * (min(nu, i + 1) - max(0, i - 1) + 1)) for j in range(nv + 1) for i in range(nu + 1)]
    verts, silk = [], []
    ulen, vlen = u.length, v.length
    for j in range(nv + 1):
        t = j / nv
        for i in range(nu + 1):
            s = i / nu
            k = j * w + i
            d = depth[k]
            lie = min(near[k], d if d is not None else far) - 0.04 - loose
            if loose:
                # Slung from the top, it hangs in folds between where it holds.
                lie -= loose * 0.9 * abs(math.sin(math.pi * s * ulen / 0.7 + seed)) * (1.0 - t)
            p = o + u * s + v * t - out * back + out * lie
            verts.append(tuple(p))
            if roof:
                mid = min(s * ulen, (1 - s) * ulen, t * vlen, (1 - t) * vlen)
                body = 0.6 * _smoothstep(0.0, 1.2, mid)
            else:
                along = (o + u * s) * 1.3
                edge = 1.0 - cover + 0.16 * noise.noise(along + Vector((seed, 0.0, 0.0))) - 0.22 * max(0.0, noise.noise(along * 3.0 + Vector((0.0, seed, 0.0))))
                top = _smoothstep(edge - 0.08, edge + 0.22, t)
                near_corner = max([max(0.0, 1.0 - s * ulen / 1.6) for c in corners[:1] if c] + [max(0.0, 1.0 - (1 - s) * ulen / 1.6) for c in corners[1:] if c] + [0.0])
                ends = min(1.0 if corners[0] else _smoothstep(0.0, 0.8, s * ulen), 1.0 if corners[1] else _smoothstep(0.0, 0.8, (1 - s) * ulen))
                body = max(top, near_corner * _smoothstep(0.05, 0.4, t)) * ends
            rag = 0.45 * noise.noise(p * 1.1 + Vector((seed * 7.1, 0.0, 0.0)))
            silk.append(0.0 if d is None else min(1.0, max(0.0, (body + rag * (1.0 - 0.5 * body)) * (1.0 - loose * 2.0))))
    faces = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(nv) for i in range(nu)]
    return _silk_object(name, verts, faces, silk)


def web_fillet(name, a, b, into, down, reach, rng, sag=0.25, rows=12):
    """A sheet of silk stretched from a wall to the roof along the line a-b
    (where they meet): held on the wall `down` metres below the line and on
    the roof `reach` metres out from the wall toward `into`, sagging `sag`
    between them, and torn away toward its ends."""
    a, b, into = Vector(a), Vector(b), Vector(into).normalized()
    span = (b - a).length
    cols = max(6, round(span / 0.12))
    phase = rng.uniform(0, 6.0)
    verts, silk = [], []
    for k in range(rows + 1):
        r = k / rows
        for i in range(cols + 1):
            s = i / cols
            line = a + (b - a) * s
            wall = line + Vector((0, 0, -down * (0.6 + 0.3 * math.sin(math.pi * s) + 0.35 * noise.noise(line * 0.9 + Vector((0.0, phase, 0.0))))))
            roof = line + into * reach * (0.7 + 0.3 * math.sin(math.pi * s + phase))
            pleat = 0.09 * math.sin(s * span * 4.5 + phase) * math.sin(math.pi * r)
            p = wall.lerp(roof, r) + (into * 0.7 + Vector((0, 0, -1))) * (sag * math.sin(math.pi * r) * (0.6 + 0.4 * math.sin(math.pi * s)) + pleat)
            verts.append(tuple(p))
            ends = _smoothstep(0.0, 0.25, s) * _smoothstep(0.0, 0.25, 1.0 - s)
            silk.append(min(1.0, max(0.0, ends * 1.1 + 0.35 * noise.noise(p * 1.4 + Vector((phase, 0.0, 0.0))))))
    w = cols + 1
    faces = [(k * w + i, k * w + i + 1, (k + 1) * w + i + 1, (k + 1) * w + i) for k in range(rows) for i in range(cols)]
    return _silk_object(name, verts, faces, silk)


def web_corner(name, corner, a, b, reach, top, rng, belly=0.35, rows=16):
    """A sheet of silk filling a corner from `top` down to the floor: held
    along the two walls (from the corner toward `a` and `b`, `reach` metres
    out at the top, closer to the corner lower down) and bellying toward the
    room between them."""
    c, a, b = Vector(corner), Vector(a).normalized(), Vector(b).normalized()
    into = (a + b).normalized()
    phase = rng.uniform(0, 6.0)
    cols = max(8, round(reach * 1.4 / 0.1))
    verts, silk = [], []
    for k in range(rows + 1):
        r = k / rows
        z = top * (1.0 - r)
        out_ = reach * (0.35 + 0.65 * (1.0 - r) ** 0.7)
        for i in range(cols + 1):
            s = i / cols
            ea = c + a * out_ * (1.0 + 0.15 * noise.noise(Vector((z, phase, 0.0))))
            eb = c + b * out_ * (1.0 + 0.15 * noise.noise(Vector((phase, z, 0.0))))
            fold = 0.05 * math.sin(s * 9.0 + phase + z * 2.0)
            p = ea.lerp(eb, s) + into * (belly * out_ / reach * math.sin(math.pi * s) + fold) + Vector((0, 0, z))
            verts.append(tuple(p))
            low = _smoothstep(0.0, 0.35, 1.0 - r) * 0.5 + 0.5
            silk.append(min(1.0, max(0.0, low + 0.3 * noise.noise(p * 1.6 + Vector((phase, 0.0, 0.0))))))
    w = cols + 1
    faces = [(k * w + i, k * w + i + 1, (k + 1) * w + i + 1, (k + 1) * w + i) for k in range(rows) for i in range(cols)]
    return _silk_object(name, verts, faces, silk)


def web_drape(name, a, b, into, drop, rng, belly=0.3, rows=10):
    """A festoon of silk hung from the line a-b (where a wall meets the roof,
    or across a corner from wall to wall), sagging `drop` metres at the
    middle and bellying `belly` metres toward `into` (the room), its lower
    edge torn and folded."""
    a, b, into = Vector(a), Vector(b), Vector(into).normalized()
    span = (b - a).length
    cols = max(6, round(span / 0.1))
    phase = rng.uniform(0, 6.0)
    verts, silk = [], []
    for k in range(rows + 1):
        r = k / rows
        for i in range(cols + 1):
            s = i / cols
            sag = math.sin(math.pi * s)
            fold = 0.06 * math.sin(s * span * 5.0 + phase) * r
            p = a + (b - a) * s + Vector((0, 0, -drop * sag * r)) + into * (belly * sag * math.sin(math.pi * r * 0.8) + fold)
            verts.append(tuple(p))
            edge = 1.0 - _smoothstep(0.55, 1.0, r) * (0.6 + 0.4 * noise.noise(p * 2.3))
            silk.append(min(1.0, max(0.0, edge * (0.85 + 0.3 * noise.noise(p * 1.7)))))
    w = cols + 1
    faces = [(k * w + i, k * w + i + 1, (k + 1) * w + i + 1, (k + 1) * w + i) for k in range(rows) for i in range(cols)]
    return _silk_object(name, verts, faces, silk)


# ---------------------------------------------------------------------------
# Shells: interiors and the forest round a clearing
# ---------------------------------------------------------------------------


def walls(x0, y0, x1, y1, h, m, openings=(), thick=0.12, floor=None, ceiling=None, name="Wall"):
    """A room's four walls round the floor x0..x1, y0..y1, `h` high, with
    openings [(side, a0, a1, z0, z1)]: side is 'n' (y0), 's' (y1), 'w' (x0)
    or 'e' (x1); a runs along the wall (x for n and s, y for w and e). Also a
    floor and a ceiling when given materials. Walls are cut where openings
    are, so doors and windows show what is beyond."""
    out = []
    for side in "nswe":
        holes = sorted((a0, a1, z0, z1) for s, a0, a1, z0, z1 in openings if s == side)
        a_lo, a_hi = (x0, x1) if side in "ns" else (y0, y1)
        a_lo -= thick
        a_hi += thick
        segs = []
        a = a_lo
        for h0, h1, z0, z1 in holes:
            segs.append((a, h0, 0, h))
            if z0 > 0:
                segs.append((h0, h1, 0, z0))
            if z1 < h:
                segs.append((h0, h1, z1, h))
            a = h1
        segs.append((a, a_hi, 0, h))
        for s0, s1, z0, z1 in segs:
            if s1 - s0 < 1e-3 or z1 - z0 < 1e-3:
                continue
            mid, length = (s0 + s1) / 2, s1 - s0
            if side == "n":
                at, size = (mid, y0 - thick / 2, (z0 + z1) / 2), (length, thick, z1 - z0)
            elif side == "s":
                at, size = (mid, y1 + thick / 2, (z0 + z1) / 2), (length, thick, z1 - z0)
            elif side == "w":
                at, size = (x0 - thick / 2, mid, (z0 + z1) / 2), (thick, length, z1 - z0)
            else:
                at, size = (x1 + thick / 2, mid, (z0 + z1) / 2), (thick, length, z1 - z0)
            out.append(reb.prim("cube", f"{name} {side}", m, at, size))
    if floor is not None:
        out.append(reb.prim("cube", "Floor", floor, ((x0 + x1) / 2, (y0 + y1) / 2, -0.02), (x1 - x0 + 2 * thick, y1 - y0 + 2 * thick, 0.04)))
    if ceiling is not None:
        out.append(reb.prim("cube", "Ceiling", ceiling, ((x0 + x1) / 2, (y0 + y1) / 2, h + 0.03), (x1 - x0 + 2 * thick, y1 - y0 + 2 * thick, 0.06)))
    return out


def plank_floor(x0, y0, x1, y1, m, along="x", seed=0, gap=0.006):
    """Floorboards with gaps between them, laid along x or y."""
    rng = random.Random(seed)
    parts = []
    if along == "x":
        y = y0
        while y < y1:
            w = rng.choice((0.12, 0.14, 0.16))
            parts.append(reb.prim("cube", "Floorboard", m, ((x0 + x1) / 2, y + w / 2, -0.012), (x1 - x0, w - gap, 0.024)))
            y += w
    else:
        x = x0
        while x < x1:
            w = rng.choice((0.12, 0.14, 0.16))
            parts.append(reb.prim("cube", "Floorboard", m, (x + w / 2, (y0 + y1) / 2, -0.012), (w - gap, y1 - y0, 0.024)))
            x += w
    reb.prim("cube", "Under the boards", reb.mat_plain("Void", (0.008, 0.006, 0.005)), ((x0 + x1) / 2, (y0 + y1) / 2, -0.05), (x1 - x0 + 0.5, y1 - y0 + 0.5, 0.02))
    return join("Floorboards", parts)


def forest(rng, height, keep_out, area, count=70, spacing=1.6, tall=(11, 19), ferns=24, needles=900, dead=0.0):
    """Spruces round a clearing: `keep_out(x, y)` is True where no tree may
    stand (the floor, paths, buildings); `area` = (x0, y0, x1, y1) where they
    may. Returns the trunk bases. dead: share of the trees that are bare snags."""
    tv, tf, sv, sf = [], [], [], []
    bases = []
    tries = 0
    while len(bases) < count and tries < count * 80:
        tries += 1
        x, y = rng.uniform(area[0], area[2]), rng.uniform(area[1], area[3])
        if keep_out(x, y) or any((Vector((x, y)) - b.xy).length < spacing for b, _ in bases):
            continue
        bases.append((Vector((x, y, height(x, y) - 0.2)), rng.uniform(*tall)))
    live = []
    for base, h in bases:
        if rng.random() < dead:
            sv_k = len(sv)
            reb.conifer(random.Random(rng.random()), base, h * 0.25, sv, sf)
            del sv[sv_k:]
        else:
            reb.conifer(rng, base, h, tv, tf)
            live.append((base, h))
    reb.mesh_object("Spruces", tv, tf, mat("needles"))
    reb.trunks("Spruce trunks", mat("bark"), bases)
    tree_roots(rng, bases, height, keep_out)
    fv, ff = [], []
    for _ in range(ferns):
        x, y = rng.uniform(area[0], area[2]), rng.uniform(area[1], area[3])
        if not keep_out(x, y):
            reb.fern(rng, (x, y, height(x, y)), rng.uniform(0.4, 0.8), fv, ff)
    if fv:
        reb.mesh_object("Ferns", fv, ff, mat("ferns"))
    dv, df = [], []
    for _ in range(needles):
        x, y = rng.uniform(area[0], area[2]), rng.uniform(area[1], area[3])
        if not keep_out(x, y):
            reb.card(dv, df, Vector((x, y, height(x, y) + 0.01)), Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)).normalized(), Vector((0, 0, 1)), 0.08, 0.3, 0.0)
    if dv:
        reb.mesh_object("Fallen needles", dv, df, mat("dead needles"))
    return bases


def matte_needles():
    """Take the shine off the spruces: under a low sun it reads as frost."""
    leaf = mat("needles").node_tree.nodes["Principled BSDF"]
    leaf.inputs["Roughness"].default_value, leaf.inputs["Specular IOR Level"].default_value = 0.85, 0.12


def spruce_stand(rng, height, keep_out, area, count, spacing=2.2, tall=(13, 21), kinds=9):
    """A whole wood of full spruces that costs little: `kinds` trees are
    built, and every tree in the wood is one of them again, turned and scaled,
    sharing its mesh. For the trees past a room's own (forest(), whose trees
    are each their own and have roots), where far_spruces' cones would show.
    Returns the trunk bases."""
    protos = []
    for i in range(kinds):
        h = tall[0] + (tall[1] - tall[0]) * i / max(1, kinds - 1)
        v, f = [], []
        reb.conifer(random.Random(500 + i), Vector((0, 0, 0)), h, v, f)
        trunk = reb.trunks("Spruce trunk", mat("bark"), [(Vector((0, 0, 0)), h)]) or bpy.data.objects["Spruce trunk"]
        cut, k = len(f), len(v)
        v += [tuple(p.co) for p in trunk.data.vertices]
        f += [tuple(k + j for j in p.vertices) for p in trunk.data.polygons]
        bpy.data.objects.remove(trunk)
        ob = reb.mesh_object(f"Spruce kind {i}", v, f, mat("needles"))
        ob.data.materials.append(mat("bark"))
        ob.data.polygons.foreach_set("material_index", [0 if j < cut else 1 for j in range(len(f))])
        protos.append((h, ob.data))
        bpy.data.objects.remove(ob)
    cells, bases, tries = {}, [], 0
    while len(bases) < count and tries < count * 60:
        tries += 1
        x, y = rng.uniform(area[0], area[2]), rng.uniform(area[1], area[3])
        cx, cy = int(x // spacing), int(y // spacing)
        if keep_out(x, y) or any((x - a) ** 2 + (y - b) ** 2 < spacing ** 2 for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in cells.get((cx + i, cy + j), ())):
            continue
        cells.setdefault((cx, cy), []).append((x, y))
        h, mesh = rng.choice(protos)
        ob = bpy.data.objects.new("Spruce", mesh)
        ob.location = (x, y, height(x, y) - 0.2)
        k = rng.uniform(0.85, 1.15)
        ob.scale = (k * rng.uniform(0.9, 1.1), k * rng.uniform(0.9, 1.1), k)
        ob.rotation_euler = (rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03), rng.uniform(0, math.tau))
        bpy.context.scene.collection.objects.link(ob)
        bases.append((ob.location.copy(), h * k))
    return bases


def deep_woods(rng, height, keep_out, ring, far, big=120, young=170, back=1100, tall=(13, 20), dead=0.03, ferns=80, needles=700, low=None):
    """A wood that goes back into the dark on every side of a room, with no sky
    between its trunks: big spruces with their roots in `ring` (x0, y0, x1, y1),
    young ones filling in under them, and whole trees behind out to `far`.
    keep_out(x, y, margin): no trunk there, nor within `margin` metres of it;
    young trees are green to the ground, so they keep further off the floor.
    low(x, y): only trees of 3 to 7 metres, where the sky or the last light
    comes in over them."""
    low = low or (lambda x, y: False)

    def outside(x, y):
        return not (ring[0] < x < ring[2] and ring[1] < y < ring[3])
    forest(rng, height, lambda x, y: low(x, y) or keep_out(x, y, 0.0), ring, count=big, spacing=1.8, tall=tall, ferns=ferns, needles=needles, dead=dead)
    spruce_stand(rng, height, lambda x, y: keep_out(x, y, 1.2), ring, count=young, spacing=1.4, tall=(3, 8), kinds=8)
    spruce_stand(rng, height, lambda x, y: low(x, y) or not outside(x, y) or keep_out(x, y, 0.4), far, count=back, spacing=2.1, tall=(tall[0], tall[1] + 1))
    if any(low(rng.uniform(far[0], far[2]), rng.uniform(far[1], far[3])) for _ in range(4000)):
        spruce_stand(rng, height, lambda x, y: not low(x, y) or not outside(x, y) or keep_out(x, y, 0.4), far, count=back // 5, spacing=1.8, tall=(3, 7), kinds=7)
    matte_needles()


def far_spruces(rng, height, keep_out, count=320, area=(-55, -55, 75, 75)):
    """Spruces beyond the near forest, cheap: a dark trunk and a ragged cone
    of needle-coloured skirts each, all one mesh, standing on height(x, y)
    where keep_out(x, y) is False inside `area`. Seen through the mist they only
    have to make a wall of trees, so no sky shows between the near trunks."""
    m = reb.mat_surface("Far spruce", [(0.0, (0.015, 0.03, 0.018)), (1.0, (0.04, 0.07, 0.035))], scale=0.6, bump=0.3)
    verts, faces = [], []
    placed, tries = 0, 0
    while placed < count and tries < count * 50:
        tries += 1
        x, y = rng.uniform(area[0], area[2]), rng.uniform(area[1], area[3])
        if keep_out(x, y):
            continue
        placed += 1
        z = height(x, y) - 0.3
        h = rng.uniform(14, 24)
        for tier in range(4):
            z0 = z + h * (0.25 + 0.19 * tier)
            r = h * 0.2 * (1 - 0.22 * tier) * rng.uniform(0.8, 1.1)
            k = len(verts)
            sides = 9
            for j in range(sides):
                a = 2 * math.pi * j / sides + rng.uniform(-0.2, 0.2)
                rr = r * rng.uniform(0.75, 1.05)
                verts.append((x + math.cos(a) * rr, y + math.sin(a) * rr, z0 - rng.uniform(0, 0.8)))
            verts.append((x, y, z0 + h * 0.3))
            faces.extend((k + j, k + (j + 1) % sides, k + sides) for j in range(sides))
        reb.box(verts, faces, (x, y, z + h * 0.15), (0.4, 0.4, h * 0.3))
    reb.mesh_object("Far spruces", verts, faces, m, smooth=False)


def meadow(rng, count, where, height, m=None):
    """Grass tufts; returns the object, for Anim.sway."""
    gv, gf = [], []
    reb.grass_tufts(rng, count, where, height, gv, gf)
    return reb.mesh_object("Grass", gv, gf, m or mat("blades"), smooth=False)


def path_strip(name, m, path, height, width=0.6, wobble=0.25, lift=0.008):
    """A worn path or a track: a strip along `path` [(x, y), ...] on the ground."""
    v, f = [], []
    for (ax, ay), (bx, by) in zip(path, path[1:]):
        a, b = Vector((ax, ay)), Vector((bx, by))
        d = b - a
        n = int(d.length / 0.3) + 1
        side = Vector((-d.y, d.x)).normalized()
        for i in range(n):
            p, q = a.lerp(b, i / n), a.lerp(b, (i + 1) / n)
            w0 = width * (1 + wobble * noise.noise(Vector((p.x, p.y, 7))))
            w1 = width * (1 + wobble * noise.noise(Vector((q.x, q.y, 7))))
            k = len(v)
            for c in (p - side * w0, p + side * w0, q + side * w1, q - side * w1):
                v.append((c.x, c.y, height(c.x, c.y) + lift))
            f.append((k, k + 1, k + 2, k + 3))
    return reb.mesh_object(name, v, f, m)


def tunnel(name, m, path, width=2.6, height=2.5, rough=0.25, seed=0, step=0.35, floor_m=None):
    """A rough rock tunnel along `path` [(x, y), ...] at floor z = 0: an arch
    of rock, lumpy, its floor flat where she walks."""
    rng = random.Random(seed)
    ring = 14
    verts, faces = [], []
    pts = [Vector((x, y, 0)) for x, y in path]
    samples = []
    for a, b in zip(pts, pts[1:]):
        n = max(1, int((b - a).length / step))
        for i in range(n):
            samples.append((a.lerp(b, i / n), (b - a).normalized()))
    samples.append((pts[-1], (pts[-1] - pts[-2]).normalized()))
    for si, (p, d) in enumerate(samples):
        side = Vector((-d.y, d.x, 0))
        for k in range(ring + 1):
            t = math.pi * k / ring
            r = 1 + rough * noise.noise(Vector((p.x * 0.9, p.y * 0.9, k * 0.7 + seed)))
            off = side * math.cos(t) * width / 2 * r + Vector((0, 0, math.sin(t) * height * r))
            if k in (0, ring):
                off.z = -0.05
            verts.append(tuple(p + off))
    for si in range(len(samples) - 1):
        for k in range(ring):
            a = si * (ring + 1) + k
            faces.append((a, a + 1, a + ring + 2, a + ring + 1))
    ob = reb.mesh_object(name, verts, faces, m)
    if floor_m is not None:
        fv, ff = [], []
        for si in range(len(samples) - 1):
            (p, d), (q, e) = samples[si], samples[si + 1]
            s0, s1 = Vector((-d.y, d.x, 0)), Vector((-e.y, e.x, 0))
            k = len(fv)
            for c in (p - s0 * width / 2, p + s0 * width / 2, q + s1 * width / 2, q - s1 * width / 2):
                fv.append((c.x, c.y, 0.0))
            ff.append((k, k + 1, k + 2, k + 3))
        reb.mesh_object(f"{name} floor", fv, ff, floor_m)
    return ob


# ---------------------------------------------------------------------------
# What moves
# ---------------------------------------------------------------------------


class Anim:
    """The scene's loop: register what moves, then pass to Room.export. Every
    movement comes back round to frame 0 at frame `frames`."""

    def __init__(self, frames=16, ticks=3, seed=5):
        self.frames = frames
        self.ticks = ticks
        self.moves = []
        self.rng = random.Random(seed)

    def spec(self):
        return {"frames": self.frames, "ticks": self.ticks, "set": self.pose}

    def pose(self, k):
        for f in self.moves:
            f(k)

    def phase(self, k, speed=1):
        return 2 * math.pi * speed * k / self.frames

    def flicker(self, light, glow=None, depth=0.25, dropouts=1):
        """A flame or a failing bulb: brightness wanders, now and then dips."""
        base = light.data.energy
        gbase = None
        if glow is not None:
            for n in glow.node_tree.nodes:
                if n.type == "EMISSION":
                    gbase = n.inputs["Strength"].default_value
        seq = [1.0] + [1.0 + self.rng.uniform(-depth, depth * 0.4) for _ in range(self.frames - 1)]
        for _ in range(dropouts):
            seq[self.rng.randrange(1, self.frames)] = 0.35

        def f(k):
            light.data.energy = base * seq[k]
            if gbase is not None:
                reb.emit_strength(glow, gbase * seq[k])
        self.moves.append(f)

    def dips(self, light, glow=None, levels=None):
        """A tired lamp: steady, then a short sag now and then. `levels` maps
        a frame to its brightness (default: one sag two thirds round the
        loop). Mundane, never a disco."""
        levels = levels or {self.frames * 5 // 8: 0.45, self.frames * 5 // 8 + 1: 0.8}
        base = light.data.energy
        gbase = None
        if glow is not None:
            for n in glow.node_tree.nodes:
                if n.type == "EMISSION":
                    gbase = n.inputs["Strength"].default_value

        def f(k):
            level = levels.get(k, 1.0)
            light.data.energy = base * level
            if gbase is not None:
                reb.emit_strength(glow, gbase * level)
        self.moves.append(f)

    def blink(self, light, glow=None, on=(0, 8)):
        """Lights on for frames on[0] .. on[1] - 1 of the loop: a hazard lamp, a warning light."""
        base = light.data.energy
        gbase = None
        if glow is not None:
            for n in glow.node_tree.nodes:
                if n.type == "EMISSION":
                    gbase = n.inputs["Strength"].default_value

        def f(k):
            lit = on[0] <= k < on[1]
            light.data.energy = base if lit else 0
            if gbase is not None:
                reb.emit_strength(glow, gbase if lit else 0.1)
        self.moves.append(f)

    def sway(self, ob, amount=0.07, along=(1.0, 0.4), every=3, tip=2):
        """Grass, reeds, cloth edges: every `every`th vertex from `tip` sways in a gust that rolls across."""
        rest = [v.co.copy() for v in ob.data.vertices]

        def f(k):
            ph = self.phase(k)
            for i in range(tip, len(rest), every):
                p = rest[i]
                w = math.sin(ph + p.x * 0.6 + p.y * 0.25)
                ob.data.vertices[i].co = (p.x + amount * w * along[0], p.y + amount * w * along[1], p.z)
            ob.data.update()
        self.moves.append(f)

    def swing(self, ob, axis=0, degrees=4, pivot_rest=None):
        """A hanging thing swinging: a lamp, a sign on one hook, a body on a rope."""
        rest = ob.rotation_euler.copy()

        def f(k):
            r = rest.copy()
            r[axis] += math.radians(degrees) * math.sin(self.phase(k))
            ob.rotation_euler = r
        self.moves.append(f)

    def spin(self, ob, axis=2, turns=1, symmetry=1):
        """A fan, a wheel, an anemometer: turns 1/symmetry of a revolution per loop
        times `turns`, so a blade lands where the next one was."""
        rest = ob.rotation_euler.copy()

        def f(k):
            r = rest.copy()
            r[axis] += 2 * math.pi * turns / symmetry * k / self.frames
            ob.rotation_euler = r
        self.moves.append(f)

    def bob(self, ob, height=0.03, speed=1):
        rest = ob.location.copy()

        def f(k):
            ob.location = rest + Vector((0, 0, height * math.sin(self.phase(k, speed))))
        self.moves.append(f)

    def flies(self, centre, count=9, radius=0.35, size=0.012):
        """Flies circling a body or a plate: each on its own looping orbit."""
        black = mat("black")
        bugs = []
        for i in range(count):
            b = reb.prim("sphere", "Fly", black, centre, (size * 1.6, size, size), segments=6)
            r = radius * self.rng.uniform(0.4, 1.0)
            h = self.rng.uniform(0.05, 0.4)
            speed = self.rng.choice((1, 2, -1, -2, 3))
            ph0 = self.rng.uniform(0, 2 * math.pi)
            wob = self.rng.uniform(0.3, 1.0)
            bugs.append((b, r, h, speed, ph0, wob))

        def f(k):
            for b, r, h, speed, ph0, wob in bugs:
                a = ph0 + self.phase(k, speed)
                b.location = (centre[0] + r * math.cos(a), centre[1] + r * math.sin(a) * wob, centre[2] + h + 0.06 * math.sin(2 * a))
        self.moves.append(f)

    def flap(self, wings, degrees=50):
        rests = [w.rotation_euler.copy() for w in wings]

        def f(k):
            for w, rest, side in zip(wings, rests, (-1, 1)):
                r = rest.copy()
                r[0] = side * math.radians(degrees) * math.sin(self.phase(k, 2))
                w.rotation_euler = r
        self.moves.append(f)

    def ripple(self, water_mat=None, speed=1):
        """Water: turns the ripple texture's phase round once a loop."""
        m = water_mat or mat("water")
        wave = m.node_tree.nodes["Ripples"]

        def f(k):
            wave.inputs["Phase Offset"].default_value = self.phase(k, speed)
        self.moves.append(f)

    def drip(self, at, fall=1.0, size=0.012, m=None):
        """A drop falling from `at` once a loop: a leak, blood from a table edge."""
        d = reb.prim("sphere", "Drop", m or mat("water"), at, (size, size, size * 1.6), segments=6)

        def f(k):
            t = k / self.frames
            d.location = (at[0], at[1], at[2] - fall * t * t)
            d.hide_render = t > 0.95
        self.moves.append(f)

    def custom(self, f):
        """Anything else: f(k) poses frame k."""
        self.moves.append(f)


def vista(rng, centre, toward, below=-60.0, ridges=3, far=(160, 420), spread=200, forest=(0.03, 0.06, 0.035), rock=(0.05, 0.08, 0.06), haze=(0.45, 0.5, 0.58)):
    """What lies beyond the edge: a valley floor `below` metres down, dark
    with forest, and ridge after ridge of mountains fading into the haze,
    toward the floor direction `toward` (dx, dy). Big, rough and far off: it
    only has to read at 320 x 240."""
    c = Vector((centre[0], centre[1], 0))
    fwd = Vector((toward[0], toward[1], 0)).normalized()
    side = Vector((-fwd.y, fwd.x, 0))
    # The valley's forest, speckled with single trees like the ridges', or it reads as a flat lake from above.
    floor_m = _ridge_material("Valley forest", forest, rock, haze, 0.2, below)
    verts, faces = [], []
    n = 30
    for j in range(n + 1):
        for i in range(n + 1):
            u, v = (i / n - 0.5) * spread * 3, 30 + j / n * far[1]
            p = c + side * u + fwd * v
            verts.append((p.x, p.y, below + 8 * noise.noise(Vector((p.x * 0.01, p.y * 0.01, 2)))))
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i
            faces.append((a, a + 1, a + n + 2, a + n + 1))
    reb.mesh_object("Valley floor", verts, faces, floor_m)
    for r in range(ridges):
        dist = far[0] + (far[1] - far[0]) * r / max(1, ridges - 1)
        fade = 0.25 + 0.55 * r / max(1, ridges - 1)
        rm = _ridge_material(f"Ridge {r}", forest, rock, haze, fade, below)
        verts, faces = [], []
        m, rows, depth = 220, 16, 60.0 + 25 * r
        seed = rng.uniform(0, 100)
        for j in range(rows + 1):
            for i in range(m + 1):
                u = (i / m - 0.5) * spread * (3 + r)
                peak = 70 + 90 * (0.5 + noise.noise(Vector((u * 0.005, seed, r)))) + 30 * noise.noise(Vector((u * 0.025, seed, 1)))
                # Crags along the crest, sharp where the noise turns.
                peak += 14 * (0.5 - abs(noise.noise(Vector((u * 0.06, seed, 3)))))
                t = j / rows
                base = c + fwd * (dist + depth * t) + side * u
                hgt = peak * (t ** 0.6) + 8 * noise.noise(Vector((u * 0.05, t * 3, seed)))
                # Gullies down the face: cut deepest mid-slope, so the sun
                # catches one side of each spur and leaves the other dark.
                hgt -= 9 * abs(noise.noise(Vector((u * 0.035, t * 0.8, seed + 7)))) * math.sin(math.pi * min(1.0, t * 1.2))
                verts.append((base.x, base.y, below - 10 + hgt))
        for j in range(rows):
            for i in range(m):
                a0 = j * (m + 1) + i
                faces.append((a0, a0 + 1, a0 + m + 2, a0 + m + 1))
        reb.mesh_object(f"Ridge {r}", verts, faces, rm)


def _ridge_material(name, forest, rock, haze, fade, below):
    """Forest on a ridge's lower slopes, bare rock above, all of it washed
    toward the haze by `fade` (0 near, 1 lost in it)."""
    m, nodes, links, bsdf = reb.nodes_material(name)
    bsdf.inputs["Roughness"].default_value = 1.0
    geo = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(geo.outputs["Position"], sep.inputs["Vector"])
    rng_ = nodes.new("ShaderNodeMapRange")
    rng_.inputs["From Min"].default_value = below
    rng_.inputs["From Max"].default_value = below + 150
    links.new(sep.outputs["Z"], rng_.inputs["Value"])
    n = reb.noise_tex(nodes, links, 0.05, 4, 0.6)
    add = nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    links.new(rng_.outputs["Result"], add.inputs[0])
    sub = nodes.new("ShaderNodeMath")
    sub.operation = "MULTIPLY_ADD"
    sub.inputs[1].default_value = 0.3
    sub.inputs[2].default_value = -0.15
    links.new(n.outputs["Fac"], sub.inputs[0])
    links.new(sub.outputs[0], add.inputs[1])
    mix = lambda c: tuple(x * (1 - fade) + h * fade for x, h in zip(c, haze))
    reb.ramp(nodes, links, add.outputs[0], [(0.0, mix(forest)), (0.45, mix(tuple(v * 1.3 for v in forest))), (0.6, mix(rock)), (1.0, mix(tuple(min(1, v * 1.8) for v in rock)))])
    r = [nd for nd in nodes if nd.type == "VALTORGB"][-1]
    # Bits: single trees and boulders a pixel or two across at this range,
    # dark and light, lost in the haze with the colour.
    speck = reb.noise_tex(nodes, links, 0.7, 2, 0.5)
    sr = nodes.new("ShaderNodeMapRange")
    sr.inputs["From Min"].default_value = 0.35
    sr.inputs["From Max"].default_value = 0.65
    sr.inputs["To Min"].default_value = 1 - 0.55 * (1 - fade)
    sr.inputs["To Max"].default_value = 1 + 0.35 * (1 - fade)
    links.new(speck.outputs["Fac"], sr.inputs["Value"])
    mul = nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    links.new(r.outputs["Color"], mul.inputs["A"])
    links.new(sr.outputs["Result"], mul.inputs["B"])
    links.new(mul.outputs["Result"], bsdf.inputs["Base Color"])
    return m


def time_light(time, sun_heading=None, sun_energy=None, mist=None, sky=None):
    """reb.light_for plus a sky gradient that suits the hour. mist: (centre, scale, density)."""
    if mist:
        reb.light_for(time, mist_box=(mist[0], mist[1]), mist_density=mist[2])
    else:
        reb.light_for(time)
    sun = bpy.data.objects["Sun" if time != "night" else "Moon"]
    if sun_heading is not None:
        sun.rotation_euler[2] = math.radians(sun_heading)
    if sun_energy is not None:
        sun.data.energy = sun_energy
    skies = {
        "dawn": ((0.9, 0.62, 0.48), (0.32, 0.38, 0.6), 0.8),
        "morning": ((0.82, 0.78, 0.68), (0.3, 0.45, 0.72), 0.95),
        "noon": ((0.66, 0.68, 0.7), (0.38, 0.45, 0.55), 0.85),
        "afternoon": ((0.78, 0.68, 0.55), (0.32, 0.4, 0.56), 0.85),
        "dusk": ((0.8, 0.36, 0.17), (0.1, 0.09, 0.18), 0.75),
        "night": ((0.03, 0.035, 0.05), (0.004, 0.006, 0.012), 1.0),
    }
    h, z, s = sky or skies[time]
    _sky(h, z, s, sun)
    return sun


def _sky(horizon, zenith, strength, sun):
    """The sky by elevation: `horizon` at the horizon and below, `zenith`
    overhead, and a glow round the sun. (A world shader's direction runs -1
    to 1; reb.gradient_sky reads it as 0 to 1, which puts its below-horizon
    colour across the low sky.)"""
    world = bpy.context.scene.world
    nodes, links = world.node_tree.nodes, world.node_tree.links
    bg = nodes["Background"]
    tc = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    r = nodes.new("ShaderNodeValToRGB")
    els = r.color_ramp.elements
    els[0].position, els[0].color = 0.0, (*horizon, 1)
    els[1].position, els[1].color = 0.55, (*zenith, 1)
    mid = els.new(0.12)
    mid.color = tuple((a * 2 + b) / 3 for a, b in zip(horizon, zenith)) + (1,)
    links.new(sep.outputs["Z"], r.inputs["Fac"])
    sun_dir = sun.matrix_world.to_quaternion() @ Vector((0, 0, 1))
    dot = nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    links.new(tc.outputs["Generated"], dot.inputs[0])
    dot.inputs[1].default_value = tuple(sun_dir)
    clamp = nodes.new("ShaderNodeClamp")
    links.new(dot.outputs["Value"], clamp.inputs[0])
    glow = nodes.new("ShaderNodeMath")
    glow.operation = "POWER"
    glow.inputs[1].default_value = 16.0
    links.new(clamp.outputs[0], glow.inputs[0])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "ADD"
    links.new(glow.outputs[0], mix.inputs["Factor"])
    links.new(r.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (*[min(1.0, c * 1.2) for c in sun.data.color], 1)
    links.new(mix.outputs["Result"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = strength


# ---------------------------------------------------------------------------
# The RE0 look outdoors (day/SCENES.md, "The look")
#
# Every exterior that sees the horizon gets the same sky and land, after the
# Resident Evil Zero ending: a big overcast sky of grey-blue and lilac cloud
# with a warm glow at one edge, long low rolling ranges fading into haze, and
# dense pine forest running down every slope into mist. In a scene script:
#
#     kit.time_light("morning")                       # the light on the room
#     kit.overcast_sky()                              # what the cameras see of the sky
#     land = kit.backdrop(eye=(6, -2, 3), toward=(0, 1))
#
#     path = [(2, 0), (5, 8), (6, 18)]
#     on_path = kit.dirt_path("Path", path, height, width=1.6)
#     kit.grass_ground(rng, (-10, -10, 20, 30), height, keep_out=on_path)
#     kit.forest(rng, height, lambda x, y: on_path(x, y, 1.5), (-20, -20, 30, 40))  # trees come with roots
#     kit.rocks("Rocks", rng, [(8, 4, 0.6), (1, 9, 0.4)], height)
#     kit.ruts("Ruts", [(0, 2), (6, 5), (14, 6)], height)
#     kit.rough_log("Fallen pine", (1, 2, -0.1), (6, 3, 0.1), 0.35)
#     kit.splat("Blood", kit.mat("blood"), (4, 4, 0.002), 0.4)  # blood soaks in
#     kit.spencer_mansion((x, y, z), heading=0.2, far=True)
#
# backdrop() also raises every camera's far plane to see it.
# ---------------------------------------------------------------------------

# The air between a camera and the land. backdrop() sets it; air() reads it.
AIR = {
    "scale": 3600.0,              # metres to fade 63% of the way into the haze
    "most": 0.86,                 # the haze never quite hides the land
    "near": (0.2, 0.23, 0.28),    # grey-blue air over the near slopes
    "far": (0.37, 0.36, 0.44),    # lilac-grey over the far ranges, darker than the sky
    "warm": (0.92, 0.78, 0.6),    # toward the sun's glow
    "mist": (0.6, 0.61, 0.64),    # the mist lying in the valleys
    "mist_top": -60.0,            # z (metres) the mist reaches up to
    "mist_from": 120.0,           # no valley mist nearer the camera than this
    "glow": (1.0, 0.0, 0.08),     # direction of the sun's glow (unit, z up)
}


def _nmath(nodes, links, op, a, b=None, clamp=False):
    n = nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, bpy.types.NodeSocket):
            links.new(v, n.inputs[i])
        else:
            n.inputs[i].default_value = v
    return n.outputs[0]


def _smooth(nodes, links, value, lo, hi):
    """0 at `lo`, 1 at `hi`, smoothly, clamped."""
    n = nodes.new("ShaderNodeMapRange")
    n.interpolation_type = "SMOOTHSTEP"
    n.inputs["From Min"].default_value, n.inputs["From Max"].default_value = lo, hi
    links.new(value, n.inputs["Value"])
    return n.outputs["Result"]


def _mix(nodes, links, fac, a, b):
    """Colour a to b by fac; each may be a socket or a value."""
    m = nodes.new("ShaderNodeMix")
    m.data_type = "RGBA"
    sock = {s.identifier: s for s in m.inputs}
    for name, value in (("Factor_Float", fac), ("A_Color", a), ("B_Color", b)):
        if isinstance(value, bpy.types.NodeSocket):
            links.new(value, sock[name])
        else:
            sock[name].default_value = value if name == "Factor_Float" else (*value, 1)
    return next(s for s in m.outputs if s.identifier == "Result_Color")


def _glow_dir(glow=None):
    """The glow's direction: `glow` (dx, dy) on the floor, or the sun's
    heading, kept a few degrees above the horizon so it sits at the edge."""
    if glow is None:
        sun = bpy.data.objects.get("Sun") or bpy.data.objects.get("Moon")
        d = sun.matrix_world.to_quaternion() @ Vector((0, 0, 1)) if sun else Vector((1, 0, 0))
        glow = (d.x, d.y)
    v = Vector((glow[0], glow[1], 0))
    v = v.normalized() if v.length > 1e-6 else Vector((1, 0, 0))
    v.z = 0.1
    return v.normalized()


def air(m, most=None):
    """Put the air between the cameras and a far material: the further, the
    more it fades to grey-blue and then lilac haze, warmer toward the sun's
    glow, and low ground lies in banks of mist. Only camera rays see it, so
    it lights nothing. Returns m. backdrop() does this to its own land."""
    if m.get("air"):
        return m
    m["air"] = True
    m["worn"] = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output)
    surface = out.inputs["Surface"].links[0].from_socket
    dist = nodes.new("ShaderNodeCameraData").outputs["View Distance"]
    geo = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(geo.outputs["Position"], sep.inputs[0])
    haze = _nmath(nodes, links, "MULTIPLY", _nmath(nodes, links, "SUBTRACT", 1.0, _nmath(nodes, links, "EXPONENT", _nmath(nodes, links, "DIVIDE", dist, -AIR["scale"]))), AIR["most"] if most is None else most)
    colour = _mix(nodes, links, _smooth(nodes, links, dist, 800, 9000), AIR["near"], AIR["far"])
    # Warmer looking toward the glow: Incoming points back at the camera.
    toward = nodes.new("ShaderNodeVectorMath")
    toward.operation = "DOT_PRODUCT"
    links.new(geo.outputs["Incoming"], toward.inputs[0])
    toward.inputs[1].default_value = tuple(-c for c in AIR["glow"])
    warm = _nmath(nodes, links, "POWER", _nmath(nodes, links, "MAXIMUM", toward.outputs["Value"], 0.0), 4.0)
    colour = _mix(nodes, links, _nmath(nodes, links, "MULTIPLY", warm, 0.6), colour, AIR["warm"])
    # Mist in banks: its top rises and falls, so it is never a flat lake.
    banks = nodes.new("ShaderNodeTexNoise")
    banks.inputs["Scale"].default_value = 0.004
    banks.inputs["Detail"].default_value = 3
    links.new(geo.outputs["Position"], banks.inputs["Vector"])
    top = _nmath(nodes, links, "ADD", sep.outputs["Z"], _nmath(nodes, links, "MULTIPLY", _nmath(nodes, links, "SUBTRACT", banks.outputs["Fac"], 0.5), -120.0))
    low = _nmath(nodes, links, "SUBTRACT", 1.0, _smooth(nodes, links, top, AIR["mist_top"] - 110, AIR["mist_top"]))
    mist = _nmath(nodes, links, "MULTIPLY", low, _nmath(nodes, links, "MULTIPLY", _smooth(nodes, links, dist, AIR["mist_from"], AIR["mist_from"] * 6), 0.82))
    colour = _mix(nodes, links, mist, colour, _mix(nodes, links, _nmath(nodes, links, "MULTIPLY", warm, 0.4), AIR["mist"], AIR["warm"]))
    total = _nmath(nodes, links, "SUBTRACT", 1.0, _nmath(nodes, links, "MULTIPLY", _nmath(nodes, links, "SUBTRACT", 1.0, haze), _nmath(nodes, links, "SUBTRACT", 1.0, mist)))
    gate = _nmath(nodes, links, "MULTIPLY", total, nodes.new("ShaderNodeLightPath").outputs["Is Camera Ray"])
    glow = nodes.new("ShaderNodeEmission")
    links.new(colour, glow.inputs["Color"])
    both = nodes.new("ShaderNodeMixShader")
    links.new(gate, both.inputs["Fac"])
    links.new(surface, both.inputs[1])
    links.new(glow.outputs[0], both.inputs[2])
    links.new(both.outputs[0], out.inputs["Surface"])
    return m


# overcast_sky's colours by hour, and what the air over the land takes on then.
OVERCAST = {
    "day": {
        "clear": ((0.5, 0.48, 0.55), (0.42, 0.42, 0.52), (0.3, 0.33, 0.44), (0.2, 0.23, 0.33)),
        "edge": (0.68, 0.62, 0.72), "core": (0.12, 0.14, 0.21),
        "glow": (1.0, 0.84, 0.64), "heart": (1.0, 0.95, 0.85), "horizon": (0.5, 0.48, 0.56), "air": {},
    },
    # The last of the evening: slate-blue cloud, its edges and undersides rose, a band of gold low in the west.
    "dusk": {
        "clear": ((0.5, 0.36, 0.38), (0.36, 0.3, 0.4), (0.18, 0.21, 0.34), (0.11, 0.14, 0.25)),
        "edge": (0.5, 0.36, 0.44), "core": (0.075, 0.09, 0.16),
        "glow": (1.0, 0.53, 0.28), "heart": (1.0, 0.74, 0.44), "horizon": (0.36, 0.29, 0.36),
        "air": {"near": (0.075, 0.095, 0.135), "far": (0.22, 0.22, 0.33), "warm": (0.68, 0.42, 0.33), "mist": (0.29, 0.3, 0.4)},
    },
    # Night: broken cloud, its edges silver where the moon stands behind it.
    "night": {
        "clear": ((0.045, 0.055, 0.085), (0.032, 0.042, 0.07), (0.014, 0.021, 0.042), (0.007, 0.011, 0.026)),
        "edge": (0.095, 0.115, 0.165), "core": (0.011, 0.015, 0.027),
        "glow": (0.2, 0.25, 0.36), "heart": (0.62, 0.7, 0.85), "horizon": (0.034, 0.043, 0.066),
        "air": {"near": (0.01, 0.014, 0.024), "far": (0.026, 0.033, 0.053), "warm": (0.05, 0.062, 0.092), "mist": (0.055, 0.067, 0.098)},
    },
}


def overcast_sky(glow=None, brightness=1.0, hour="day", through_glass=False):
    """What the cameras see of the sky: heavy, layered overcast, dark
    grey-blue cores with lilac edges, thinning to haze at the horizon, and a
    warm sun glow breaking through at one edge (toward `glow` (dx, dy) on the
    floor; the sun's heading if None). hour: "day", "dusk" or "night" (OVERCAST). Call
    after time_light: the light on the room stays the hour's, only camera
    rays see this; through_glass: so do those that have passed a window
    (reb.mat_glass), for a room that looks out through one. Call before
    backdrop, whose air takes the hour's colours."""
    d = _glow_dir(glow)
    hue = OVERCAST[hour]
    AIR.update(hue["air"])
    AIR["glow"] = tuple(d)
    world = bpy.context.scene.world
    nodes, links = world.node_tree.nodes, world.node_tree.links
    out = next(n for n in nodes if n.type == "OUTPUT_WORLD")
    light = out.inputs["Surface"].links[0].from_socket
    tc = nodes.new("ShaderNodeTexCoord").outputs["Generated"]
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(tc, sep.inputs[0])
    up = sep.outputs["Z"]
    sky = reb.ramp(nodes, links, _nmath(nodes, links, "DIVIDE", up, 0.45, clamp=True),
                   list(zip((0.0, 0.12, 0.5, 1.0), hue["clear"]))).outputs["Color"]
    # The clouds lie on a flat layer overhead, so they close up into long
    # streaks low down, as overcast does.
    flat = nodes.new("ShaderNodeVectorMath")
    flat.operation = "DIVIDE"
    links.new(tc, flat.inputs[0])
    lift = nodes.new("ShaderNodeCombineXYZ")
    for k in "XYZ":
        links.new(_nmath(nodes, links, "ADD", _nmath(nodes, links, "MAXIMUM", up, 0.0), 0.12), lift.inputs[k])
    links.new(lift.outputs[0], flat.inputs[1])

    def layer(scale, stretch, offset, detail):
        mp = nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = stretch
        mp.inputs["Location"].default_value = offset
        links.new(flat.outputs[0], mp.inputs["Vector"])
        n = nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = 0.6
        links.new(mp.outputs[0], n.inputs["Vector"])
        return n.outputs["Fac"]

    big = layer(0.9, (0.45, 1.0, 0.0), (0.0, 0.0, 0.0), 6)
    small = layer(2.6, (0.6, 1.0, 0.0), (3.1, 7.7, 0.0), 8)
    body = _nmath(nodes, links, "ADD", _nmath(nodes, links, "MULTIPLY", big, 0.7), _nmath(nodes, links, "MULTIPLY", small, 0.3))
    cover = _smooth(nodes, links, body, 0.26, 0.46)
    # Thick cores dark grey-blue, thin edges lit lilac.
    core = _smooth(nodes, links, body, 0.4, 0.64)
    cloud = _mix(nodes, links, core, hue["edge"], hue["core"])
    sky = _mix(nodes, links, cover, sky, cloud)
    # The glow: broad and warm, a brighter heart where the sun breaks through.
    toward = nodes.new("ShaderNodeVectorMath")
    toward.operation = "DOT_PRODUCT"
    links.new(tc, toward.inputs[0])
    toward.inputs[1].default_value = tuple(d)
    facing = _nmath(nodes, links, "MAXIMUM", toward.outputs["Value"], 0.0)
    broad = _nmath(nodes, links, "POWER", facing, 8.0)
    heart = _nmath(nodes, links, "POWER", facing, 60.0)
    thin = _nmath(nodes, links, "SUBTRACT", 1.0, _nmath(nodes, links, "MULTIPLY", core, 0.7))
    sky = _mix(nodes, links, _nmath(nodes, links, "MULTIPLY", broad, _nmath(nodes, links, "MULTIPLY", thin, 0.7)), sky, hue["glow"])
    sky = _mix(nodes, links, _nmath(nodes, links, "MULTIPLY", heart, 0.85, clamp=True), sky, hue["heart"])
    # Low down everything goes into the haze; below the horizon is mist.
    horizon = _mix(nodes, links, _nmath(nodes, links, "MULTIPLY", broad, 0.6), hue["horizon"], AIR["warm"])
    sky = _mix(nodes, links, _nmath(nodes, links, "SUBTRACT", 1.0, _smooth(nodes, links, up, -0.01, 0.05)), sky, horizon)
    bg = nodes.new("ShaderNodeBackground")
    links.new(sky, bg.inputs["Color"])
    bg.inputs["Strength"].default_value = brightness
    pick = nodes.new("ShaderNodeMixShader")
    ray = nodes.new("ShaderNodeLightPath").outputs
    seen = ray["Is Camera Ray"]
    if through_glass:
        # Straight through the pane: no bounce off anything on the way.
        bounced = _nmath(nodes, links, "ADD", ray["Diffuse Depth"], ray["Glossy Depth"])
        seen = _nmath(nodes, links, "MAXIMUM", seen, _nmath(nodes, links, "MULTIPLY", ray["Is Transmission Ray"], _nmath(nodes, links, "LESS_THAN", bounced, 0.5)))
    links.new(seen, pick.inputs["Fac"])
    links.new(light, pick.inputs[1])
    links.new(bg.outputs[0], pick.inputs[2])
    links.new(pick.outputs[0], out.inputs["Surface"])


def afternoon(sun_heading, elevation=21.0, energy=5.5, glow=None, brightness=0.8, through_glass=False):
    """The light and the sky of her afternoon, the same in every room of it: a
    low, warm sun and long shadows under the day's cloud. glow and
    through_glass as for overcast_sky. Call before backdrop."""
    sun = time_light("afternoon", sun_heading=sun_heading, sun_energy=energy)
    sun.rotation_euler[0] = math.radians(90 - elevation)
    sun.data.color = (1.0, 0.7, 0.42)
    bpy.context.view_layer.update()
    _sky((0.86, 0.64, 0.44), (0.3, 0.38, 0.56), 0.8, sun)
    overcast_sky(glow=glow, brightness=brightness, through_glass=through_glass)
    return sun


def evening(sun_heading, elevation=11.0, energy=4.8, glow=None, level=1.0, through_glass=False):
    """The light and the sky of the evening Bravo is found in, the same in every
    room of it: the sun low and warm just under the cloud, the rest the cool
    light of the sky. level scales the sky's light, down as the hour gets
    late; glow and through_glass as for overcast_sky. Call before backdrop."""
    sun = time_light("dusk", sun_heading=sun_heading, sun_energy=energy, sky=((0.56, 0.46, 0.46), (0.35, 0.4, 0.54), 1.45 * level))
    sun.rotation_euler[0] = math.radians(90 - elevation)
    sun.data.color = (1.0, 0.6, 0.34)
    bpy.context.view_layer.update()
    overcast_sky(glow=glow, brightness=min(1.0, 0.25 + 0.75 * level), hour="dusk", through_glass=through_glass)
    return sun


def night(moon_heading, energy=0.4, glow=None, through_glass=False):
    """The light and the sky of her last hours: the moon behind broken cloud,
    and enough blue light from the sky to walk by. glow and through_glass as
    for overcast_sky. Call before backdrop."""
    moon = time_light("night", sun_heading=moon_heading, sun_energy=energy, sky=((0.05, 0.062, 0.095), (0.018, 0.026, 0.052), 1.7))
    moon.data.color = (0.6, 0.72, 1.0)
    overcast_sky(glow=glow, hour="night", through_glass=through_glass)
    return moon


# The ranges a camera near the ground sees, nearest first: how far off each
# one's crest runs (metres), how deep it is, how high its crest stands above
# eye level (degrees), and how much that rolls (degrees). Long, low and
# rounded; each a little higher than the one before, so every layer shows
# over the one in front of it.
RANGES = [
    {"at": 1100, "depth": 600, "rise": 1.2, "roll": 1.4},
    {"at": 2600, "depth": 1200, "rise": 2.0, "roll": 1.3},
    {"at": 5000, "depth": 1900, "rise": 2.8, "roll": 1.2},
    {"at": 8800, "depth": 2800, "rise": 3.4, "roll": 1.0},
    {"at": 13500, "depth": 3200, "rise": 3.8, "roll": 0.8},
]


# The valley west of the crash site, for backdrop looking due west: degrees
# from west and how high each crest stands there. Spurs come in from either
# side, low in the middle, so it opens where the cameras look.
WEST_VALLEY = [
    {"at": 360, "depth": 240, "roll": 0.8, "rise": [(-120, -3), (-60, -3), (-34, -6), (-10, -15), (12, -20), (120, -20)]},
    {"at": 560, "depth": 340, "roll": 0.8, "rise": [(-120, -18), (6, -17), (26, -10), (48, -4), (90, -3), (120, -3)]},
    {"at": 1100, "depth": 500, "roll": 0.5, "rise": [(-120, -2.0), (-40, -1.8), (-12, -3.6), (8, -6.0), (28, -4.5), (60, -1.6), (120, -2)]},
    {"at": 2300, "depth": 1000, "roll": 0.7, "rise": [(-120, 0.2), (-20, -0.6), (10, -1.8), (45, 0.2), (120, 0)]},
    {"at": 4300, "depth": 1700, "roll": 1.0, "rise": 1.1},
    {"at": 7800, "depth": 2700, "roll": 1.2, "rise": 2.3},
    {"at": 13000, "depth": 3200, "roll": 1.2, "rise": 3.3},
]


def _crest(rise, deg):
    """A range's crest rise at `deg` from the view's centre: a number, or a
    list of (degrees, rise) points eased between."""
    if not isinstance(rise, (list, tuple)):
        return rise
    if deg <= rise[0][0]:
        return rise[0][1]
    for (a0, r0), (a1, r1) in zip(rise, rise[1:]):
        if deg <= a1:
            t = (deg - a0) / (a1 - a0)
            return r0 + (r1 - r0) * t * t * (3 - 2 * t)
    return rise[-1][1]


def backdrop(eye, toward=(0.0, 1.0), spread=160, ranges=None, below=-70.0, near=60.0, forest_to=2200.0,
             trees=None, keep_out=None, shape=None, terraces=(), mist=40.0, seed=7, rng=None):
    """The land beyond a scene, out to the far ranges, for every camera near
    `eye` (x, y, z in metres) looking within `spread` degrees of `toward`
    (dx, dy; 360 for all round). Rolling ranges (RANGES unless `ranges`
    is given, each {"at", "depth", "rise", "roll"} and optionally "seed" and
    "span": (from, to) degrees either side of `toward`, for a spur; "rise"
    may be [(degrees from `toward`, rise), ...] to shape a crest; "wander"
    scales how far it strays toward and away, 1 by default) stand on
    a valley floor `below` metres under the eye and deepening with distance.
    Pines cover every slope from `near` out to `forest_to` metres; beyond
    that the canopy is in the land's colour. Mist lies `mist` metres deep
    over the floor. keep_out(x, y): no tree there. shape(x, y, z) -> z: the
    scene's own change to the land. terraces: [(x, y, radius)], each
    flattened to the land's own height at its centre, for a house to stand
    on. Returns the land's height(x, y) so a scene can stand things on it."""
    rng = rng or random.Random(seed)
    ex, ey, ez = eye
    heading = math.atan2(toward[0], toward[1])
    half = math.radians(spread) / 2
    ranges = RANGES if ranges is None else ranges
    far = max(r["at"] + r["depth"] for r in ranges) + 500
    reb.CLIP_END = max(reb.CLIP_END, far * 1.2)

    def floor(d):
        return ez + below - 90.0 * (1.0 - math.exp(-max(0.0, d - near) / 2500.0))

    AIR["mist_top"] = ez + below + mist
    AIR["mist_from"] = max(80.0, near * 2)

    def natural(x, y):
        dx, dy = x - ex, y - ey
        d = max(1.0, math.hypot(dx, dy))
        rel = math.atan2(math.sin(math.atan2(dx, dy) - heading), math.cos(math.atan2(dx, dy) - heading))
        base = floor(d)
        z = base
        for k, r in enumerate(ranges):
            s = r.get("seed", k * 3.7 + seed)
            depth = r["depth"]
            along = rel * r["at"]
            # The range wanders toward and away, so it is not an arc round her.
            centre = r["at"] + r.get("wander", 1.0) * (0.22 * depth * math.sin(along / (1.3 * depth) + s) + 0.12 * depth * noise.noise(Vector((along / depth, s, 0.5))))
            t = (d - centre) / depth
            if abs(t) >= 1.0:
                continue
            # Rolling: long, round swells along the crest, no peaks.
            roll = r["roll"] * (noise.noise(Vector((along / (1.6 * depth), s, 3.1))) + 0.4 * math.sin(along / (0.7 * depth) + 2 * s))
            crest = ez + d * math.tan(math.radians(_crest(r["rise"], math.degrees(rel)) + roll))
            if "span" in r:
                a0, a1 = (math.radians(v) for v in r["span"])
                fade = min(1.0, max(0.0, (rel - a0) / 0.12), max(0.0, (a1 - rel) / 0.12))
                crest = base + (crest - base) * fade * fade * (3 - 2 * fade)
            relief = crest - base
            if relief <= 0:
                continue
            profile = (0.5 + 0.5 * math.cos(math.pi * t)) ** 0.8
            lumps = 0.07 * relief * profile * noise.noise(Vector((x / (0.25 * depth), y / (0.25 * depth), s)))
            z = max(z, base + relief * profile + lumps)
        z += 3.0 * noise.noise(Vector((x * 0.02, y * 0.02, 11)))
        return shape(x, y, z) if shape else z

    flats = [(tx, ty, r, natural(tx, ty)) for tx, ty, r in terraces]

    def height(x, y):
        z = natural(x, y)
        for tx, ty, r, tz in flats:
            k = max(0.0, min(1.0, (r - math.hypot(x - tx, y - ty)) / (0.45 * r)))
            z += (tz - z) * k * k * (3 - 2 * k)
        return z

    # The land: rows spread out with distance, each row as wide as the view.
    rows = 320
    cols = max(60, int(spread * 2.4))
    v, f = [], []
    for j in range(rows + 1):
        d = near * 0.7 * (far / (near * 0.7)) ** (j / rows)
        for i in range(cols + 1):
            a = heading - half + 2 * half * i / cols
            x, y = ex + math.sin(a) * d, ey + math.cos(a) * d
            v.append((x, y, height(x, y)))
    for j in range(rows):
        for i in range(cols):
            k = j * (cols + 1) + i
            f.append((k, k + 1, k + cols + 2, k + cols + 1))
    land = reb.mesh_object("Backdrop land", v, f, air(_canopy_material()))
    land.visible_shadow = True

    # Pines over every slope, layered so each band takes its own shade.
    if trees is None:
        trees = int(min(160000, half * (forest_to ** 2 - near ** 2) / 42.0))
    layers = [([], []) for _ in range(3)]
    for _ in range(trees):
        d = math.sqrt(rng.uniform(near ** 2, forest_to ** 2))
        a = heading + rng.uniform(-half, half)
        x, y = ex + math.sin(a) * d, ey + math.cos(a) * d
        if keep_out and keep_out(x, y):
            continue
        z = height(x, y) - 0.5
        h = rng.uniform(13, 24)
        tv, tf = layers[0 if d < 500 else 1 if d < 1200 else 2]
        lean = (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3))
        # Three ragged tiers, each branch tip at its own reach and droop, so
        # no crown is a clean cone.
        for tier in range(3):
            k = len(tv)
            tv.append((x + lean[0], y + lean[1], z + h * (0.62 + tier * 0.19)))
            for s in range(7):
                b = math.tau * s / 7 + tier + rng.uniform(-0.25, 0.25)
                radius = h * (0.2 - tier * 0.045) * rng.uniform(0.7, 1.15)
                tv.append((x + math.cos(b) * radius, y + math.sin(b) * radius, z + h * (0.08 + tier * 0.24 + rng.uniform(-0.04, 0.03))))
            tf.extend((k, k + 1 + s, k + 1 + (s + 1) % 7) for s in range(7))
    shades = (((0.008, 0.02, 0.012), (0.04, 0.068, 0.036)),
              ((0.01, 0.022, 0.015), (0.044, 0.072, 0.04)),
              ((0.012, 0.025, 0.018), (0.05, 0.078, 0.046)))
    for i, (tv, tf) in enumerate(layers):
        if tf:
            reb.mesh_object(f"Backdrop pines {i}", tv, tf, air(_pine_shades(f"Backdrop pine {i}", *shades[i])), smooth=False)
    return height


def _pine_shades(name, dark, light):
    """Each tier of each far pine a shade of its own: at this range a crown
    is a pixel or two, and cut-out needles would only be noise."""
    m, nodes, links, bsdf = reb.nodes_material(name)
    bsdf.inputs["Roughness"].default_value = 0.95
    geo = nodes.new("ShaderNodeNewGeometry")
    col = reb.ramp(nodes, links, geo.outputs["Random Per Island"], [(0.0, dark), (1.0, light)])
    links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def _canopy_material():
    """The far land: unbroken pine canopy, crowns speckled dark and light."""
    m, nodes, links, bsdf = reb.nodes_material("Backdrop canopy")
    bsdf.inputs["Roughness"].default_value = 1.0
    pos = nodes.new("ShaderNodeNewGeometry").outputs["Position"]
    broad = nodes.new("ShaderNodeTexNoise")
    broad.inputs["Scale"].default_value = 0.004
    broad.inputs["Detail"].default_value = 6
    links.new(pos, broad.inputs["Vector"])
    crowns = nodes.new("ShaderNodeTexVoronoi")
    crowns.inputs["Scale"].default_value = 0.12
    links.new(pos, crowns.inputs["Vector"])
    base = reb.ramp(nodes, links, broad.outputs["Fac"], [(0.3, (0.01, 0.022, 0.014)), (0.7, (0.04, 0.062, 0.032))])
    speck = _smooth(nodes, links, crowns.outputs["Distance"], 0.1, 0.6)
    links.new(_mix(nodes, links, _nmath(nodes, links, "MULTIPLY", speck, 0.7), base.outputs["Color"], (0.004, 0.008, 0.006)), bsdf.inputs["Base Color"])
    return m


def path_distance(x, y, paths):
    """Distance in metres from (x, y) to the nearest segment of any path."""
    p = Vector((x, y))
    nearest = float("inf")
    for path in paths:
        for a, b in zip(path, path[1:]):
            a, b = Vector(a), Vector(b)
            d = b - a
            t = max(0.0, min(1.0, (p - a).dot(d) / max(d.length_squared, 1e-9)))
            nearest = min(nearest, (p - a - d * t).length)
    return nearest


def _smooth_line(points, step=0.25):
    """A Catmull-Rom curve through `points`, sampled every `step` metres:
    paths and ruts bend instead of kinking at each point."""
    pts = [Vector((p[0], p[1])) for p in points]
    if len(pts) < 2:
        return pts
    pts = [pts[0] * 2 - pts[1], *pts, pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        n = max(1, int((p2 - p1).length / step))
        for k in range(n):
            t = k / n
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-2])
    return out


def _ribbon(line, height, half_width, lift, across=4, edge=0.25, seed=0.0):
    """Verts and faces of a strip on the ground along `line`, `across`
    quads wide so it follows the ground's camber; half_width(i, p) at each
    point, its edges ragged by `edge`."""
    v, f = [], []
    for i, p in enumerate(line):
        a, b = line[max(0, i - 1)], line[min(len(line) - 1, i + 1)]
        d = (b - a).normalized() if (b - a).length > 1e-6 else Vector((0, 1))
        side = Vector((-d.y, d.x))
        w = half_width(i, p)
        left = w * (1 + edge * (noise.noise(Vector((p.x * 1.3, p.y * 1.3, seed))) + 0.5 * noise.noise(Vector((p.x * 4.1, p.y * 4.1, seed + 2)))))
        right = w * (1 + edge * (noise.noise(Vector((p.x * 1.3, p.y * 1.3, seed + 5))) + 0.5 * noise.noise(Vector((p.x * 4.1, p.y * 4.1, seed + 7)))))
        for j in range(across + 1):
            s = j / across
            c = p + side * (-left + (left + right) * s)
            v.append((c.x, c.y, height(c.x, c.y) + lift))
    for i in range(len(line) - 1):
        for j in range(across):
            k = i * (across + 1) + j
            f.append((k, k + 1, k + across + 2, k + across + 1))
    return v, f


def beyond(eye, toward, height, near=80.0, spread=210, ranges=None, below=-110.0, trees=80000, mist=34.0, seed=9, whole=0.0):
    """The land past a room's own ground, joined to it: backdrop, eased into
    the scene's height(x, y) between 1.1 and 2 times `near` metres from `eye`.
    The room's own trees must reach out to 1.1 times `near`, and its ground
    no further, or it buries the trees out there. whole: plant whole spruces
    out to this many metres, where a gap in the room's wood would show
    backdrop's simple pines as cones."""
    def eased(x, y, z):
        w = max(0.0, min(1.0, (2.0 * near - math.hypot(x - eye[0], y - eye[1])) / (0.9 * near)))
        return z + (height(x, y) - 0.3 - z) * w * w * (3 - 2 * w)
    start = near * 1.1
    land = backdrop(eye, toward, spread=spread, ranges=ranges or WEST_VALLEY, below=below, near=near, forest_to=2100.0, trees=trees,
                    keep_out=lambda x, y: math.hypot(x - eye[0], y - eye[1]) < max(start, whole), shape=eased, mist=mist, rng=random.Random(seed))
    if whole > start:
        fwd = Vector((toward[0], toward[1])).normalized()
        edge = math.cos(math.radians(min(180.0, spread / 2 - 4.0)))

        def off(x, y):
            v = Vector((x - eye[0], y - eye[1]))
            return not start < v.length < whole or v.normalized().dot(fwd) < edge
        count = int(math.pi * (whole ** 2 - start ** 2) * spread / 360.0 / 9.0)
        spruce_stand(random.Random(seed + 1), land, off, (eye[0] - whole, eye[1] - whole, eye[0] + whole, eye[1] + whole), count=count, spacing=2.6, tall=(13, 21))
        matte_needles()
    return land


def dirt_path(name, path, height, width=1.4, m=None, taper=0.0):
    """A bare, trodden dirt path along `path` [(x, y), ...], curving through
    the points, `width` metres across with ragged edges; `taper` metres at
    its start narrow it to nothing, where it begins in a clearing. Returns
    on_path(x, y, margin=0): True on the path, or within `margin` metres of
    it. Grass takes on_path as it is, so tufts lean in at the ragged edge;
    give trees and rocks a margin. Run a path on past the edge of every
    camera: a path must never just stop."""
    line = _smooth_line(path)
    run = [0.0]
    for a, b in zip(line, line[1:]):
        run.append(run[-1] + (b - a).length)

    def half(i, p):
        k = min(1.0, run[i] / taper) if taper else 1.0
        return width / 2 * (k * k * (3 - 2 * k))
    v, f = _ribbon(line, height, half, 0.012, edge=0.4, seed=3.3)
    reb.mesh_object(name, v, f, m or mat("trodden dirt"))
    pts = [tuple(p) for p in line]
    return lambda x, y, margin=0.0: path_distance(x, y, [pts]) < width / 2 * 0.85 + margin


def grass_ground(rng, area, height, keep_out=None, per_m2=26, m=None):
    """Grass over all of `area` (x0, y0, x1, y1) but where keep_out(x, y),
    dense enough to leave no bald patch: lay the ground under it with
    mat("grassed earth"). Returns the object, for Anim.sway."""
    x0, y0, x1, y1 = area
    count = int((x1 - x0) * (y1 - y0) * per_m2)

    def where(r):
        for _ in range(50):
            x, y = r.uniform(x0, x1), r.uniform(y0, y1)
            if not (keep_out and keep_out(x, y)):
                return x, y
        return x, y

    return meadow(rng, count, where, height, m)


def tree_roots(rng, bases, height, keep_out=lambda x, y: False):
    """Root flares that run down into the ground round each trunk in
    `bases` [(Vector base, height)], with grass and needles at the foot, so
    no tree stands on a disc or hovers on a slope."""
    keep_out = keep_out or (lambda x, y: False)
    v, f, gv, gf, dv, df = [], [], [], [], [], []
    for base, h in bases:
        for j in range(5):
            a = j * math.tau / 5 + rng.uniform(-0.4, 0.4)
            direction = Vector((math.cos(a), math.sin(a)))
            side = Vector((-direction.y, direction.x))
            length = rng.uniform(0.65, 1.3) * h / 14
            k = len(v)
            for t, w, rise in ((0, h * 0.025, 0.45), (0.5, 0.12, 0.13), (1, 0.025, -0.05)):
                p = base.xy + direction * length * t
                for s, z in ((-1, -0.04), (0, rise), (1, -0.04)):
                    q = p + side * w * s
                    v.append((q.x, q.y, height(q.x, q.y) + z))
            for n in range(2):
                for s in range(2):
                    i = k + n * 3 + s
                    f.append((i, i + 1, i + 4, i + 3))

        def foot(rr):
            for _ in range(100):
                a, r = rr.uniform(0, math.tau), rr.uniform(0.35, 1.35)
                x, y = base.x + math.cos(a) * r, base.y + math.sin(a) * r
                if not keep_out(x, y):
                    return x, y
            return base.x, base.y

        reb.grass_tufts(rng, 30, foot, height, gv, gf)
        for _ in range(24):
            x, y = foot(rng)
            reb.card(dv, df, Vector((x, y, height(x, y) + 0.012)), Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)).normalized(), Vector((0, 0, 1)), 0.04, 0.18, 0)
    if f:
        reb.mesh_object("Tree roots", v, f, mat("bark"))
        reb.mesh_object("Grass round roots", gv, gf, mat("blades"), smooth=False)
        reb.mesh_object("Needles round roots", dv, df, mat("dead needles"))


def rocks(name, rng, spots, height, m=None, grass=True):
    """Boulders sat into the ground, never on it: each of `spots`
    [(x, y, r)] is sunk below the lowest ground under it, with grass round
    its foot. Returns the rocks' object."""
    v, f, gv, gf = [], [], [], []
    for x, y, r in spots:
        low = min(height(x + math.cos(a) * r * 1.2, y + math.sin(a) * r) for a in (i * math.tau / 8 for i in range(8)))
        low = min(low, height(x, y))
        reb.boulder(rng, (x, y, low + r * 0.15), r, v, f, squash=0.75)
        if grass:
            def ring(rr, x=x, y=y, r=r):
                a = rr.uniform(0, math.tau)
                d = r * rr.uniform(1.0, 1.5)
                return x + math.cos(a) * d * 1.2, y + math.sin(a) * d
            reb.grass_tufts(rng, int(10 + 30 * r), ring, height, gv, gf)
    ob = reb.mesh_object(name, v, f, m or mat("rock"))
    if gf:
        reb.mesh_object(f"{name} grass", gv, gf, mat("blades"), smooth=False)
    return ob


def cliff_relief(x, u, seed, ledges):
    """How far a rock face stands out at depth u along it: leaning, stepping
    at each ledge, standing out in buttresses, broken by the grain. 0 at the
    edge it hangs from, so it meets the ground there."""
    steps = 0.0
    for i, depth in enumerate(ledges):
        at = depth + 0.9 * noise.noise(Vector((x * 0.07, i * 1.7, seed)))
        steps += 0.38 * min(1.0, max(0.0, (u - at) / 0.25))
    buttress = 1.2 * max(0.0, noise.noise(Vector((x * 0.16, u * 0.03, seed + 1.0))))
    grain = (0.45 * (noise.noise(Vector((x * 0.35, u * 0.2, seed + 2.0))) + 1) / 2
             + 0.22 * noise.noise(Vector((x * 1.25, u * 0.9, seed + 3.0)))
             + 0.1 * noise.noise(Vector((x * 2.6, u * 1.4, seed + 6.0)))
             + 0.06 * noise.noise(Vector((x * 6.0, u * 6.0, seed + 4.0)))
             - 0.12 * abs(noise.noise(Vector((x * 0.9, u * 2.2, seed + 5.0)))))   # cracks, cut in
    fade = min(1.0, u / 0.8)
    return 0.05 * u + steps + (buttress + grain) * fade * fade


def cliff(name, xs, edge, height, air, rise=False, m=None, ledge_m=None, seed=0.0, ledges=None, step=0.2):
    """A rock face running along x, for a gorge's wall, a drop or a cliff
    over a path. It hangs `height` metres (or height(x)) down from
    edge(x) -> (y, z), or
    rises that high from it with rise=True; the open air is toward `air`
    (+1 or -1 in y). Going away from the edge it steps out into the air
    (hanging) or back into the rock (rising) in ledges, stands out in
    buttresses and is broken all over by the rock's grain, so it reads as
    rock at 320 x 240, not a smooth sheet nor courses of blocks. At the edge
    it lies exactly on edge(x), to meet the ground there. The ledges'
    upward faces take ledge_m (moss). Returns (object, [(x, y, z)] of the
    ledges), for grass and ferns on them."""
    m = m or mat("rock")
    tall = height if callable(height) else (lambda x: height)
    most = max(tall(x) for x in xs)
    ledges = ledges or [most * f for f in (0.16, 0.35, 0.56, 0.75, 0.9)]
    n = int(most / step) + 1
    out = 1 if not rise else -1
    v, f = [], []
    for x in xs:
        y0, z0 = edge(x)
        h = tall(x)
        for j in range(n):
            u = h * j / (n - 1)
            v.append((x, y0 + air * out * cliff_relief(x, u, seed, ledges), z0 + (u if rise else -u)))
    for i in range(len(xs) - 1):
        for j in range(n - 1):
            k = i * n + j
            f.append((k, k + n, k + n + 1, k + 1))
    # Face the air: flip the winding if the first face looks into the rock.
    a, b, c = (Vector(v[q]) for q in f[0][:3])
    if (b - a).cross(c - a).y * air < 0:
        f = [q[::-1] for q in f]
    ob = reb.mesh_object(name, v, f, m, smooth=False)
    found = []
    if ledge_m is not None:
        ob.data.materials.append(ledge_m)
        for poly in ob.data.polygons:
            if poly.normal.z > 0.42:
                poly.material_index = 1
                found.append(tuple(poly.center))
    return ob, found


def ledge_plants(rng, ledges, tufts=3000, ferns=200, name="Ledge"):
    """Grass and ferns on a cliff's ledges (cliff's second return)."""
    if not ledges:
        return
    lv, lf, fv, ff = [], [], [], []
    last = [0.0]

    def on(rr):
        x, y, z = rr.choice(ledges)
        last[0] = z - 0.03
        return x, y
    reb.grass_tufts(rng, tufts, on, lambda x, y: last[0], lv, lf)
    for _ in range(ferns):
        x, y = on(rng)
        reb.fern(rng, (x, y, last[0]), rng.uniform(0.3, 0.6), fv, ff)
    reb.mesh_object(f"{name} grass", lv, lf, mat("blades"), smooth=False)
    reb.mesh_object(f"{name} ferns", fv, ff, mat("ferns"))


def spruce_bark(name, dark=(0.03, 0.022, 0.016), mid=(0.1, 0.075, 0.055), light=(0.19, 0.16, 0.13)):
    """Spruce bark for felled_log(): grey-brown, in long rough streaks and
    broken scales running with the grain, along the object's own z axis."""
    m, nodes, links, bsdf = reb.nodes_material(name)
    bsdf.inputs["Roughness"].default_value = 0.92
    tc = nodes.new("ShaderNodeTexCoord")
    grain = nodes.new("ShaderNodeMapping")
    grain.inputs["Scale"].default_value = (1.0, 1.0, 0.12)   # stretched along the trunk
    links.new(tc.outputs["Object"], grain.inputs["Vector"])
    # Wander the grain a little, so no two streaks run alike.
    wander = nodes.new("ShaderNodeTexNoise")
    wander.inputs["Scale"].default_value = 3.0
    links.new(grain.outputs["Vector"], wander.inputs["Vector"])
    nudge = nodes.new("ShaderNodeVectorMath")
    nudge.operation = "MULTIPLY_ADD"
    nudge.inputs[1].default_value = (0.08, 0.08, 0.08)
    links.new(wander.outputs["Color"], nudge.inputs[0])
    links.new(grain.outputs["Vector"], nudge.inputs[2])
    streaks = nodes.new("ShaderNodeTexNoise")
    streaks.inputs["Scale"].default_value = 14.0
    streaks.inputs["Detail"].default_value = 10.0
    streaks.inputs["Roughness"].default_value = 0.7
    links.new(nudge.outputs["Vector"], streaks.inputs["Vector"])
    scales = nodes.new("ShaderNodeTexVoronoi")
    scales.feature = "DISTANCE_TO_EDGE"
    scales.inputs["Scale"].default_value = 26.0
    links.new(nudge.outputs["Vector"], scales.inputs["Vector"])
    edge = nodes.new("ShaderNodeMapRange")
    edge.inputs["From Min"].default_value, edge.inputs["From Max"].default_value = 0.0, 0.08
    edge.inputs["To Min"].default_value = 0.55
    links.new(scales.outputs["Distance"], edge.inputs["Value"])
    both = nodes.new("ShaderNodeMath")
    both.operation = "MULTIPLY"
    links.new(streaks.outputs["Fac"], both.inputs[0])
    links.new(edge.outputs["Result"], both.inputs[1])
    col = reb.ramp(nodes, links, both.outputs["Value"], [(0.12, dark), (0.3, mid), (0.5, light), (0.62, mid)])
    links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
    reb.bumped(nodes, links, bsdf, both.outputs["Value"], 0.8, 0.03)
    return m


def felled_log(name, a, b, r, bark, ends, seed=0, taper=0.12, sides=20):
    """A felled spruce from `a` to `b` (x, y, z), sawn square at both ends:
    a straight trunk, round but a little out of it, tapering by `taper`
    from the butt at `a`, with bark in shallow ridges along its length
    (`bark` from spruce_bark()) and pale end grain (`ends`) inside a rim
    of bark. Built along its own z, so the bark's grain runs with it.
    Returns the object."""
    rng = random.Random(seed)
    a, b = Vector(a), Vector(b)
    length = (b - a).length
    oval = rng.uniform(0.93, 1.0)
    turn = rng.uniform(0, math.tau)
    ridges = [1 + 0.035 * rng.uniform(-1, 1) for _ in range(sides)]

    def ring(z, rr):
        out = []
        for k in range(sides):
            ang = math.tau * k / sides
            q = rr * ridges[k] * (1 + (oval - 1) * math.cos(2 * (ang - turn)))
            out.append((math.cos(ang) * q, math.sin(ang) * q, z))
        return out
    v, f = [], []
    rings = 6
    for i in range(rings + 1):
        t = i / rings
        v += ring(length * t, r * (1 - taper * t))
    for i in range(rings):
        for k in range(sides):
            p0, p1 = i * sides + k, i * sides + (k + 1) % sides
            f.append((p0, p1, p1 + sides, p0 + sides))
    # Each sawn end: a thin rim of bark, then the cut wood inside it.
    cut_faces = []
    for i, z in ((0, -0.004), (rings, length + 0.004)):
        rr = r * (1 - taper * i / rings)
        k0 = len(v)
        v += ring(z, rr * 0.9)
        v.append((0.0, 0.0, z))
        for k in range(sides):
            o0, o1 = i * sides + k, i * sides + (k + 1) % sides
            n0, n1 = k0 + k, k0 + (k + 1) % sides
            f.append((o0, o1, n1, n0))
            cut_faces.append(len(f))
            f.append((n0, n1, k0 + sides))
    ob = reb.mesh_object(name, v, f, bark)
    ob.data.materials.append(ends)
    for q in cut_faces:
        ob.data.polygons[q].material_index = 1
        ob.data.polygons[q].use_smooth = False
    ob.matrix_world = Matrix.Translation(a) @ (b - a).to_track_quat("Z", "Y").to_matrix().to_4x4()
    return ob


def rough_log(name, a, b, r, m=None, seed=0, stubs=6, sawn=None):
    """A fallen trunk from `a` to `b` (x, y, z): lumpy, tapering and a
    little bent, its bark ridged, both ends snapped off ragged, with a few
    broken branch stubs. Not a machined cylinder. Sink `a` and `b` a little
    into the ground so it lies in it. `sawn`, a material for the cut wood,
    saws both ends off square instead (a felled log on a load). Returns the
    object."""
    rng = random.Random(seed)
    a, b = Vector(a), Vector(b)
    axis = b - a
    length = axis.length
    d = axis.normalized()
    side = d.cross(Vector((0, 0, 1)))
    side = side.normalized() if side.length > 1e-6 else Vector((1, 0, 0))
    up = side.cross(d).normalized()
    ring, n = 14, max(4, int(length / 0.12))
    v, f = [], []
    for i in range(n + 1):
        t = i / n
        bend = side * 0.12 * r * math.sin(t * math.pi * 1.3 + seed) + up * 0.08 * r * noise.noise(Vector((t * 4, seed, 1)))
        c = a + axis * t + bend
        taper = 1.0 - 0.3 * t
        end = i in (0, n) and sawn is None
        for k in range(ring):
            ang = math.tau * k / ring
            bark = 1 + 0.2 * noise.noise(Vector((t * length * 0.9, k * 0.8, seed))) + 0.07 * math.sin(k * 5 + t * 60)
            rr = r * taper * bark * (rng.uniform(0.25, 0.95) if end else 1.0)
            p = c + (side * math.cos(ang) + up * math.sin(ang)) * rr
            if end:
                p += d * rng.uniform(-0.35, 0.35) * r * (1 if i else -1)
            v.append(tuple(p))
    for i in range(n):
        for k in range(ring):
            p0, p1 = i * ring + k, i * ring + (k + 1) % ring
            f.append((p0, p1, p1 + ring, p0 + ring))
    # The broken ends: splintered wood a little inside each ragged rim.
    ends = []
    for i, inward in ((0, d), (n, -d)):
        k = len(v)
        v.append(tuple(Vector(v[i * ring:(i + 1) * ring][0]).lerp(Vector(v[i * ring + ring // 2]), 0.5)) if sawn else tuple(a + axis * (i / n) + inward * 0.2 * r))
        ends.append(len(f))
        f.extend((k, i * ring + j, i * ring + (j + 1) % ring) for j in range(ring))
    for _ in range(stubs):
        t = rng.uniform(0.15, 0.9)
        ang = rng.uniform(0, math.tau)
        out = side * math.cos(ang) + up * math.sin(ang)
        if out.z < -0.2:
            continue
        root = a + axis * t
        tip = root + (out + d * rng.uniform(-0.3, 0.3)).normalized() * r * rng.uniform(1.4, 2.4)
        k = len(v)
        w = r * 0.1
        for q in (root - side * w - up * w, root + side * w - up * w, tip + side * w * 0.3, tip - side * w * 0.3, root + up * w * 1.4):
            v.append(tuple(q))
        f.extend(((k, k + 1, k + 2, k + 3), (k + 1, k + 4, k + 2), (k + 4, k, k + 3, k + 2)))
    ob = reb.mesh_object(name, v, f, m or mat("bark"))
    if sawn:
        ob.data.materials.append(sawn)
        for start in ends:
            for q in range(start, start + ring):
                ob.data.polygons[q].material_index = 1
                ob.data.polygons[q].use_smooth = False
    return ob


def ruts(name, path, height, gauge=1.65, width=0.3, m=None, seed=0.0):
    """Two tyre ruts along `path` [(x, y), ...]: they follow its curves and
    each wanders on its own, widening into puddled churn here and there and
    narrowing where a tyre barely bit. Returns the object."""
    line = _smooth_line(path, 0.2)
    v, f = [], []
    for side in (-1, 1):
        track = []
        for i, p in enumerate(line):
            a, b = line[max(0, i - 1)], line[min(len(line) - 1, i + 1)]
            d = (b - a).normalized() if (b - a).length > 1e-6 else Vector((0, 1))
            n = Vector((-d.y, d.x))
            drift = 0.1 * noise.noise(Vector((p.x * 0.35, p.y * 0.35, seed + side))) + 0.04 * noise.noise(Vector((p.x * 1.7, p.y * 1.7, seed + side * 3)))
            track.append(p + n * (side * gauge / 2 + drift))

        def w(i, p, side=side):
            churn = max(0.0, noise.noise(Vector((p.x * 0.5, p.y * 0.5, seed + side * 7))))
            return width / 2 * (0.75 + 0.6 * churn + 0.2 * noise.noise(Vector((p.x * 2.1, p.y * 2.1, side))))
        tv, tf = _ribbon(track, height, w, 0.008, across=2, edge=0.35, seed=seed + side)
        k = len(v)
        v.extend(tv)
        f.extend(tuple(k + i for i in face) for face in tf)
    return reb.mesh_object(name, v, f, m or mat("ruts"))


def smoke_column(base, puffs=30, rise=230.0, lean=Vector((70.0, 18.0, 0.0))):
    """Smoke climbing out of the trees: puffs that rise and swell and loop.
    Returns the pose function for Anim.custom."""
    m, nodes, links, bsdf = reb.nodes_material("Smoke")
    bsdf.inputs["Base Color"].default_value = (0.075, 0.078, 0.085, 1)
    bsdf.inputs["Roughness"].default_value = 1.0
    clear = nodes.new("ShaderNodeBsdfTransparent")
    mix = nodes.new("ShaderNodeMixShader")
    n = reb.noise_tex(nodes, links, 0.08, 4, 0.6)
    r = reb.ramp(nodes, links, n.outputs["Fac"], [(0.3, (0.35, 0.35, 0.35)), (0.7, (0.75, 0.75, 0.75))])
    # Thin out to nothing at each puff's rim, so the column reads as one soft
    # plume, not a stack of round discs (Astra's review of the day's film).
    rim = nodes.new("ShaderNodeLayerWeight")
    rim.inputs["Blend"].default_value = 0.5
    core = nodes.new("ShaderNodeMath")
    core.operation = "SUBTRACT"
    core.inputs[0].default_value = 1.0
    links.new(rim.outputs["Facing"], core.inputs[1])
    soft = nodes.new("ShaderNodeMath")
    soft.operation = "POWER"
    soft.inputs[1].default_value = 2.5
    links.new(core.outputs["Value"], soft.inputs[0])
    dense = nodes.new("ShaderNodeMath")
    dense.operation = "MULTIPLY"
    links.new(r.outputs["Color"], dense.inputs[0])
    links.new(soft.outputs["Value"], dense.inputs[1])
    links.new(dense.outputs["Value"], mix.inputs["Fac"])
    links.new(clear.outputs["BSDF"], mix.inputs[1])
    links.new(bsdf.outputs["BSDF"], mix.inputs[2])
    links.new(mix.outputs["Shader"], nodes["Material Output"].inputs["Surface"])
    jr = random.Random(12)
    jit = [Vector((jr.uniform(-1, 1), jr.uniform(-1, 1), jr.uniform(-0.3, 0.3))) for _ in range(puffs)]
    # Each puff its own size and squash, so no two stack as the same disc.
    size = [(jr.uniform(0.7, 1.3), jr.uniform(0.7, 1.1), jr.uniform(0.55, 0.9)) for _ in range(puffs)]
    obs = []
    for i in range(puffs):
        ob = reb.prim("sphere", f"Smoke puff {i}", m, base, (1, 1, 1), segments=12)
        ob.visible_shadow = False
        obs.append(ob)
    glow = reb.prim("sphere", "Fire glow", reb.mat_emit("Embers", (1.0, 0.35, 0.08), 2), base, (7, 7, 2), segments=10)
    glow.visible_shadow = False

    def pose(k, frames=16):
        for i, ob in enumerate(obs):
            u = ((i + k / frames) / puffs) % 1.0
            ob.location = Vector(base) + lean * (u ** 1.6) + Vector((0, 0, rise * u)) + jit[i] * (3 + 14 * u)
            s = 9 + 34 * u
            a, b, c = size[i]
            ob.scale = (s * a, s * b, s * c)
    pose(0)
    return pose

# What the fire lookout tower looks out on (lookout_land), as directions from
# it: past its north catwalk, to the smoke where Bravo came down, and to the
# Spencer mansion.
LOOKOUT_OUT = Vector((0.97, -0.25, 0.0)).normalized()
LOOKOUT_SMOKE = Vector((0.72, -0.69, 0.0)).normalized()
LOOKOUT_MANSION = Vector((1.0, 0.03, 0.0)).normalized()
# Degrees from LOOKOUT_OUT, and how high each crest stands there: a spur from
# either side crossing low in the middle, so the valley opens where she looks.
LOOKOUT_RANGES = [
    {"at": 340, "depth": 230, "roll": 0.8, "rise": [(-120, -6), (-60, -4.5), (-36, -7), (-14, -17), (10, -24), (150, -24)]},
    {"at": 540, "depth": 340, "roll": 0.8, "rise": [(-120, -22), (12, -21), (30, -13), (52, -6), (90, -4.5), (150, -6)]},
    {"at": 1080, "depth": 500, "roll": 0.5, "rise": [(-150, -3.5), (-45, -3.2), (-17, -4.4), (6, -7.5), (26, -6.5), (60, -3), (150, -3.5)]},
    {"at": 2250, "depth": 1000, "roll": 0.7, "rise": [(-150, -0.8), (-20, -1.6), (12, -3.2), (50, -0.8), (150, -1)]},
    {"at": 4300, "depth": 1700, "roll": 1.0, "rise": 0.3},
    {"at": 7800, "depth": 2700, "roll": 1.2, "rise": 1.7},
    {"at": 13000, "depth": 3200, "roll": 1.2, "rise": 2.9},
]


def lookout_sun(energy):
    """The low afternoon sun at the lookout tower."""
    return afternoon(232, energy=energy)


def lookout_hill(c, ground):
    """The lookout tower's hill as height(x, y): the tower stands at c
    (x, y), its foot at z = ground; flat on top, falling away all round."""
    def height(x, y):
        r = max(abs(x - c[0] - 3.0), abs(y - c[1] + 0.5))
        h = ground + 0.4 * noise.noise(Vector((x * 0.12, y * 0.12, 6)))
        if r > 10:
            h -= (r - 10) * 0.35
        return h
    return height


def lookout_valley(c, ground, height):
    """What lies beyond the lookout tower's own hill, height(x, y): the valley
    and its ranges, the smoke where Bravo came down, the mansion. The hill
    wants its own trees out to 84 metres. Returns the smoke's pose function,
    for Anim.custom."""
    smoke_at = Vector((*c, 0.0)) + LOOKOUT_SMOKE * 230
    mansion_at = Vector((*c, 0.0)) + LOOKOUT_MANSION * 860

    def off(x, y):
        return math.hypot(x - c[0], y - c[1])

    def no_pine(x, y):
        # Nor in the scar where the helicopter came down, nor in the mansion's grounds.
        return off(x, y) < 84 or math.hypot(x - smoke_at.x, y - smoke_at.y) < 9 or math.hypot(x - mansion_at.x, y - mansion_at.y) < 75

    def hill_into_valley(x, y, z):
        w = max(0.0, min(1.0, (250.0 - off(x, y)) / 190.0))
        return z + (height(x, y) - 0.3 - z) * w * w * (3 - 2 * w)
    land = backdrop((c[0], c[1], ground + 20.0), (LOOKOUT_OUT.x, LOOKOUT_OUT.y), spread=360, ranges=LOOKOUT_RANGES, below=-150.0, near=82.0, forest_to=2200.0, trees=110000,
                    keep_out=no_pine, shape=hill_into_valley, terraces=[(mansion_at.x, mansion_at.y, 130.0)], mist=30.0, rng=random.Random(47))
    smoke = smoke_column(Vector((smoke_at.x, smoke_at.y, land(smoke_at.x, smoke_at.y))))
    # The Spencer mansion, its front turned toward the tower.
    spencer_mansion((mansion_at.x, mansion_at.y, land(mansion_at.x, mansion_at.y) - 0.5), heading=math.atan2(-LOOKOUT_MANSION.x, LOOKOUT_MANSION.y), scale=1.15, lit=2, far=True)
    return smoke


def lookout_land(rng, c, ground):
    """The hill under the lookout tower and all it looks out on: the wood down
    every side, the valley, the smoke where Bravo came down, the mansion and
    the far ranges. For the rooms up the tower (tower-stairs, tower-top), which
    see one view: the tower stands at c (x, y), its foot at z = ground.
    Returns the smoke's pose function, for Anim.custom."""
    height = lookout_hill(c, ground)
    reb.terrain("Ground", mat("grassed earth"), (c[0] - 70, c[0] + 70), (c[1] - 70, c[1] + 70), height, step=1.0)
    grass_ground(rng, (c[0] - 22, c[1] - 22, c[0] + 26, c[1] + 22), height, per_m2=9)

    def in_view(x, y):
        """The lines down the slope to the smoke and to the house."""
        v = Vector((x - c[0], y - c[1], 0.0))
        return 0 < v.length < 45 and any(v.normalized().dot(d) > 0.96 for d in (LOOKOUT_SMOKE, LOOKOUT_MANSION))

    def clearing(x, y):
        return max(abs(x - c[0] - 3.0), abs(y - c[1] + 0.5)) < 11.5

    def off(x, y):
        return math.hypot(x - c[0], y - c[1])
    # Thick over the whole hill; younger where she looks out, so the crowns
    # stay under the rail.
    spruce_stand(rng, height, lambda x, y: clearing(x, y) or in_view(x, y) or off(x, y) > 40, (c[0] - 40, c[1] - 40, c[0] + 40, c[1] + 40), count=420, spacing=1.9, tall=(12, 18))
    spruce_stand(rng, height, lambda x, y: clearing(x, y) or not in_view(x, y) or off(x, y) > 40, (c[0] - 10, c[1] - 40, c[0] + 40, c[1] + 30), count=120, spacing=1.7, tall=(6, 10))
    spruce_stand(rng, height, lambda x, y: not 40 < off(x, y) < 86, (c[0] - 86, c[1] - 86, c[0] + 86, c[1] + 86), count=1300, spacing=2.4, tall=(12, 19))

    matte_needles()
    return lookout_valley(c, ground, height)


# What pylon 7 of the gondola line stands over (skyway_land): degrees from due
# west, and how high each crest stands there. The mountain is north (-90), the
# line runs down to the south (90) and the valley opens to the west.
SKYWAY_RANGES = [
    {"at": 340, "depth": 230, "roll": 0.8, "rise": [(-180, -7), (-120, 0), (-90, 5), (-52, -2), (-20, -9), (20, -13), (90, -15), (145, -9), (180, -7)]},
    {"at": 620, "depth": 380, "roll": 0.8, "rise": [(-180, -4), (-90, 8), (-45, -1), (-10, -8), (30, -10), (90, -10), (140, -5), (180, -4)]},
    {"at": 1200, "depth": 560, "roll": 0.6, "rise": [(-180, 0), (-90, 9.5), (-42, 0.5), (-6, -4), (40, -5), (90, -5.5), (140, -1.5), (180, 0)]},
    {"at": 2400, "depth": 1000, "roll": 0.7, "rise": [(-180, 1.5), (-90, 8), (-30, 0.8), (10, -1.6), (60, -2), (120, 0.2), (180, 1.5)]},
    {"at": 4300, "depth": 1700, "roll": 1.0, "rise": 0.9},
    {"at": 7800, "depth": 2700, "roll": 1.2, "rise": 2.0},
    {"at": 13000, "depth": 3200, "roll": 1.2, "rise": 3.0},
]


def skyway_ground(c, foot):
    """The hillside under pylon 7 as height(x, y): the pylon stands at c
    (x, y), its foot at z = foot; the hill falls to the south."""
    def height(x, y):
        return foot - 0.24 * (y - c[1]) + 2.5 * (noise.noise(Vector((x * 0.04, y * 0.04, 2.0))) - noise.noise(Vector((c[0] * 0.04, c[1] * 0.04, 2.0))))
    return height


def skyway_land(rng, c, foot, eye):
    """The forest under the gondola line at pylon 7, and the valley past it,
    for the rooms that hang over it (car, pylon). The line runs north to south
    through c (x, y); its trees are kept low under the cables."""
    height = skyway_ground(c, foot)
    reb.terrain("Hillside", mat("grassed earth"), (c[0] - 104, c[0] + 104), (c[1] - 104, c[1] + 104), height, step=2.0)

    def off(x, y):
        return math.hypot(x - c[0], y - c[1])

    def cut(x, y):
        """The swath felled under the cables, its edges ragged."""
        return abs(x - c[0]) < 8.5 + 2.0 * noise.noise(Vector((x * 0.1, y * 0.13, 5.0)))
    around = (c[0] - 150, c[1] - 150, c[0] + 150, c[1] + 150)
    spruce_stand(rng, height, lambda x, y: cut(x, y) or off(x, y) > 150, around, count=5400, spacing=2.7, tall=(12, 22), kinds=11)
    spruce_stand(rng, height, lambda x, y: not cut(x, y) or off(x, y) > 150 or off(x, y) < 5.0, (c[0] - 11, c[1] - 150, c[0] + 11, c[1] + 150), count=420, spacing=2.2, tall=(1.5, 4.5), kinds=5)
    matte_needles()
    beyond(eye, (-1.0, 0.0), height, near=136.0, spread=360, ranges=SKYWAY_RANGES, below=foot - eye[2] - 40.0, trees=160000, mist=46.0)


def spencer_mansion(at, heading=0.0, scale=1.0, lit=0, far=False, seed=3, name="Spencer mansion"):
    """The Spencer mansion as the Resident Evil Zero ending shows it: a long
    two-storey house under a steep brown mansard roof with pointed dormers,
    a tall chimney at each end, a taller hipped centre, and before it a
    gabled entrance block with three arched windows between pale columns.
    Beige walls framed in dark wood. Real size (about 96 m long, front
    toward -y before `heading`, radians about z), its ground floor at `at`.
    lit: how many windows glow. far: put the air between it and the
    camera (air()), for a mansion miles off. Returns its objects."""
    rng = random.Random(seed)
    parts = {k: ([], []) for k in ("walls", "wood", "roof", "pale", "glass", "lit", "chimney")}

    def box(part, centre, size):
        reb.box(*parts[part], centre, size)

    def quad(part, *pts):
        vv, ff = parts[part]
        k = len(vv)
        vv.extend(pts)
        ff.append(tuple(range(k, k + len(pts))))

    def hip(part, x0, x1, y0, y1, z0, z1, inset, inset_ends=None):
        """A sloped roof band from the rectangle at z0 up to one inset by
        `inset` at z1: a mansard's steep lower slope, or a hipped top."""
        e = inset if inset_ends is None else inset_ends
        a = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)]
        xi0, xi1 = min(x0 + e, (x0 + x1) / 2), max(x1 - e, (x0 + x1) / 2)
        yi0, yi1 = min(y0 + inset, (y0 + y1) / 2), max(y1 - inset, (y0 + y1) / 2)
        b = [(xi0, yi0, z1), (xi1, yi0, z1), (xi1, yi1, z1), (xi0, yi1, z1)]
        for i in range(4):
            quad(part, a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i])
        quad(part, *b)

    def mansard(x0, x1, y0, y1, eave, brk, top):
        hip("roof", x0 - 0.4, x1 + 0.4, y0 - 0.4, y1 + 0.4, eave, brk, 1.6)
        hip("roof", x0 + 1.2, x1 - 1.2, y0 + 1.2, y1 - 1.2, brk, top, (y1 - y0) / 2 - 1.2)
        box("wood", ((x0 + x1) / 2, y0 - 0.25, eave - 0.2), (x1 - x0 + 0.9, 0.5, 0.4))
        box("wood", ((x0 + x1) / 2, y1 + 0.25, eave - 0.2), (x1 - x0 + 0.9, 0.5, 0.4))

    def windows(x0, x1, y, floors, every=3.2, w=1.3, h=2.1, face=-1):
        n = max(1, int((x1 - x0) / every))
        for i in range(n):
            x = x0 + (i + 0.5) * (x1 - x0) / n
            for z in floors:
                box("glass", (x, y + face * 0.06, z), (w, 0.12, h))
                box("wood", (x, y + face * 0.1, z - h / 2 - 0.12), (w + 0.4, 0.2, 0.18))
            # Dark timber between the bays, from sill to eave.
            box("wood", (x0 + i * (x1 - x0) / n, y + face * 0.08, 4.2), (0.3, 0.16, 8.4))

    # The long house: two storeys, a wing either side of the centre.
    for side in (-1, 1):
        x0, x1 = sorted((side * 9.0, side * 48.0))
        box("walls", ((x0 + x1) / 2, 0, 4.25 - 1), (x1 - x0, 14, 8.5 + 2))
        mansard(x0, x1, -7, 7, 8.5, 13.0, 15.0)
        box("wood", ((x0 + x1) / 2, -7.1, 4.3), (x1 - x0, 0.2, 0.35))  # the band between the storeys
        windows(x0, x1, -7.0, (2.2, 6.3))
        windows(x0, x1, 7.0, (2.2, 6.3), every=4.0, face=1)
        # Pointed dormers on the steep front slope.
        for i in range(5):
            x = x0 + (i + 0.5) * (x1 - x0) / 5
            y, z = -6.2, 10.3
            box("walls", (x, y, z), (1.9, 1.6, 2.2))
            box("glass", (x, y - 0.82, z - 0.1), (1.0, 0.08, 1.4))
            quad("pale", (x - 1.1, y - 0.85, z + 1.1), (x + 1.1, y - 0.85, z + 1.1), (x, y - 0.85, z + 2.6))
            quad("roof", (x - 1.25, y - 0.95, z + 1.0), (x, y - 0.95, z + 2.75), (x, y + 1.4, z + 2.75), (x - 1.25, y + 1.4, z + 1.0))
            quad("roof", (x, y - 0.95, z + 2.75), (x + 1.25, y - 0.95, z + 1.0), (x + 1.25, y + 1.4, z + 1.0), (x, y + 1.4, z + 2.75))
        # A tall chimney at each end, its cap stepped.
        cx = side * 44.5
        box("chimney", (cx, 1.0, 13.0), (2.4, 3.0, 16.0))
        box("chimney", (cx, 1.0, 21.2), (2.9, 3.5, 0.5))
        for dx in (-0.8, 0.8):
            box("chimney", (cx + dx, 1.0, 21.9), (0.5, 0.6, 0.9))
        # The ends: plain walls with a window each storey.
        for z in (2.2, 6.3):
            box("glass", (side * 48.06, 0, z), (0.12, 1.3, 2.1))
    # The centre, taller, under its own steep hipped roof.
    box("walls", (0, 0, 4.75 - 1), (18, 18, 9.5 + 2))
    hip("roof", -9.5, 9.5, -9.5, 9.5, 9.5, 15.5, 3.5)
    hip("roof", -6.0, 6.0, -6.0, 6.0, 15.5, 19.5, 5.2, 3.0)
    windows(-9, 9, -9.0, (2.2, 6.5), every=3.6)
    # The entrance block, gabled to the front: three tall arched windows
    # between pale columns, under a pale pediment.
    box("walls", (0, -12.5, 4.5 - 1), (14, 7, 9 + 2))
    y = -16.0
    pts = [(-7.6, y, 9.0), (7.6, y, 9.0), (0, y, 14.6)]
    quad("pale", *pts)
    quad("roof", (-7.9, y - 0.3, 8.9), (0, y - 0.3, 14.9), (0, -8.5, 14.9), (-7.9, -8.5, 8.9))
    quad("roof", (0, y - 0.3, 14.9), (7.9, y - 0.3, 8.9), (7.9, -8.5, 8.9), (0, -8.5, 14.9))
    box("pale", (0, y - 0.6, 8.6), (15.4, 1.4, 0.8))  # the entablature, on the columns
    for x in (-5.4, -1.75, 1.75, 5.4):
        box("pale", (x, y - 0.9, 4.1), (0.75, 0.75, 8.2))
    for x in (-3.5, 0.0, 3.5):
        tall = 6.2 if x == 0 else 5.4
        box("glass", (x, y - 0.06, 0.6 + tall / 2), (2.2, 0.12, tall))
        vv, ff = parts["glass"]
        k = len(vv)
        top = 0.6 + tall
        vv.append((x, y - 0.12, top))
        for s in range(9):
            a = math.pi * s / 8
            vv.append((x + math.cos(a) * 1.1, y - 0.12, top + math.sin(a) * 1.1))
        ff.extend((k, k + s + 1, k + s + 2) for s in range(8))
    box("pale", (0, y - 1.2, 0.15), (14.5, 2.4, 0.3))  # the steps under the portico
    if lit:
        spots = [((i + 0.5) * 3.9 * side + side * 9, -7.1, z) for side in (-1, 1) for i in range(10) for z in (2.2, 6.3)]
        for x, y, z in rng.sample(spots, min(lit, len(spots))):
            box("lit", (x, y - 0.04, z), (1.2, 0.1, 1.9))

    colours = {
        "walls": lambda: reb.mat_surface(f"{name} walls", [(0.2, (0.26, 0.22, 0.16)), (0.6, (0.36, 0.31, 0.24)), (1.0, (0.3, 0.26, 0.19))], scale=0.8, bump=0.1),
        "wood": lambda: reb.mat_plain(f"{name} timber", (0.07, 0.04, 0.022), 0.8),
        "roof": lambda: reb.mat_surface(f"{name} roof", [(0.2, (0.05, 0.022, 0.012)), (0.55, (0.1, 0.045, 0.024)), (1.0, (0.08, 0.04, 0.025))], scale=0.6, bump=0.1),
        "pale": lambda: reb.mat_plain(f"{name} stone trim", (0.5, 0.45, 0.36), 0.7),
        "glass": lambda: reb.mat_plain(f"{name} windows", (0.012, 0.012, 0.014), 0.4),
        "lit": lambda: reb.mat_emit(f"{name} lit windows", (1.0, 0.6, 0.28), 2.0),
        "chimney": lambda: reb.mat_surface(f"{name} chimneys", [(0.3, (0.26, 0.2, 0.14)), (1.0, (0.36, 0.3, 0.22))], scale=1.5, bump=0.1),
    }
    turn = Matrix.Rotation(heading, 4, "Z")
    origin = Vector(at)
    obs = []
    for key, (vv, ff) in parts.items():
        if not ff:
            continue
        m = colours[key]()
        if far:
            air(m, most=0.6)
        world = [tuple(origin + turn @ (Vector(p) * scale)) for p in vv]
        obs.append(reb.mesh_object(f"{name} {key}", world, ff, m, smooth=False))
    return obs


# ---------------------------------------------------------------------------
# Camp buildings: board huts with their roofs the right way up, shut doors,
# windows, and the drums that stand round them
# ---------------------------------------------------------------------------


def _slab(v, f, top, thick):
    """A slab under the four corners `top` (in order round it), `thick` deep straight down."""
    k = len(v)
    v.extend(tuple(p) for p in top)
    v.extend((p[0], p[1], p[2] - thick) for p in top)
    f.extend(((k, k + 1, k + 2, k + 3), (k + 7, k + 6, k + 5, k + 4)))
    f.extend((k + i, k + 4 + i, k + 4 + (i + 1) % 4, k + (i + 1) % 4) for i in range(4))


def gable_roof(name, rect, h, roof_m, gable_m, ridge="x", pitch=0.3, thick=0.12, eaves=0.35, ends=0.25):
    """A pitched roof on the walls round `rect` (x0, x1, y0, y1; walls
    `thick` outside it, `h` high): two slopes rising from the eaves to a
    ridge along x or y, so the ridge is the highest line and the roof sits on
    its walls with no gap; gable ends filling the walls up to it, and a cap
    over the ridge. Returns the ridge's height."""
    x0, x1, y0, y1 = rect
    t = math.tan(pitch)
    v, f, gv, gf = [], [], [], []
    if ridge == "x":
        half, mid = (y1 - y0) / 2 + thick, (y0 + y1) / 2
        lo, hi = x0 - thick - ends, x1 + thick + ends
    else:
        half, mid = (x1 - x0) / 2 + thick, (x0 + x1) / 2
        lo, hi = y0 - thick - ends, y1 + thick + ends
    top = h + half * t
    low = h - eaves * t

    def at(a, b, z):
        """A point by its distance `a` along the ridge and `b` across it."""
        return (a, b, z) if ridge == "x" else (b, a, z)
    for s in (-1, 1):
        edge = mid + s * (half + eaves)
        _slab(v, f, [at(lo, edge, low + 0.06), at(hi, edge, low + 0.06), at(hi, mid, top + 0.06), at(lo, mid, top + 0.06)], 0.06)
    # The cap: a bent strip over the ridge.
    for s in (-1, 1):
        _slab(v, f, [at(lo, mid, top + 0.09), at(hi, mid, top + 0.09), at(hi, mid + s * 0.18, top + 0.09 - 0.18 * t), at(lo, mid + s * 0.18, top + 0.09 - 0.18 * t)], 0.03)
    # Gables: a triangle filling each end wall from its top up to the ridge, both faces.
    ends_at = (x0 - thick, x0, x1, x1 + thick) if ridge == "x" else (y0 - thick, y0, y1, y1 + thick)
    for a in ends_at:
        k = len(gv)
        gv.extend((at(a, mid - half, h), at(a, mid + half, h), at(a, mid, top)))
        gf.append((k, k + 1, k + 2))
    roof = reb.mesh_object(f"{name} roof", v, f, roof_m, smooth=False)
    reb.mesh_object(f"{name} gables", gv, gf, gable_m, smooth=False)
    # Fascia boards along the eaves' edges.
    fv, ff = [], []
    for s in (-1, 1):
        edge = mid + s * (half + eaves)
        _slab(fv, ff, [at(lo, edge, low + 0.07), at(hi, edge, low + 0.07), at(hi, edge - s * 0.04, low + 0.07), at(lo, edge - s * 0.04, low + 0.07)], 0.2)
    reb.mesh_object(f"{name} fascia", fv, ff, mat("dark wood"), smooth=False)
    return roof, top


def shut_door(name, rect, side, a0, a1, top, m, thick=0.12, frame_m=None, handle_m=None):
    """A door shut in a doorway that kit.walls cut in `rect`'s `side` wall
    (a0..a1 along it, `top` high): a slab set a little into the wall, its
    frame proud of the wall outside and a handle. Returns the slab, to hang
    things on."""
    x0, x1, y0, y1 = rect
    frame_m = frame_m or mat("dark wood")
    handle_m = handle_m or mat("iron")
    w, mid = a1 - a0, (a0 + a1) / 2
    out = {"n": -1, "s": 1, "w": -1, "e": 1}[side]
    if side in "ns":
        face = (y0 - thick) if side == "n" else (y1 + thick)

        def p(a, d, z):
            return (a, face - out * d, z)
        size = lambda along, across, z: (along, across, z)
    else:
        face = (x0 - thick) if side == "w" else (x1 + thick)

        def p(a, d, z):
            return (face - out * d, a, z)
        size = lambda along, across, z: (across, along, z)
    door = reb.prim("cube", name, m, p(mid, 0.05, top / 2), size(w - 0.02, 0.05, top - 0.01))
    for a in (a0 - 0.04, a1 + 0.04):
        reb.prim("cube", f"{name} frame", frame_m, p(a, -0.01, (top + 0.04) / 2), size(0.08, 0.06, top + 0.04))
    reb.prim("cube", f"{name} head", frame_m, p(mid, -0.01, top + 0.04), size(w + 0.16, 0.06, 0.08))
    hx = a1 - 0.12 if side in "sw" else a0 + 0.12
    reb.prim("cube", f"{name} handle", handle_m, p(hx, -0.02, top * 0.48), size(0.04, 0.05, 0.14), bevel=0.01)
    return door


def hut_window(rect, side, a0, a1, z0, z1, frame_m, glass_m, thick=0.12, boarded=False, broken=False, board_m=None):
    """A window in a hut's wall (as kit.walls cut it): glass, a frame, a sill,
    and boards nailed over it if `boarded`."""
    x0, x1, y0, y1 = rect
    mid, wdt, hgt, zc = (a0 + a1) / 2, a1 - a0, z1 - z0, (z0 + z1) / 2
    if side in "ns":
        y = y0 - thick / 2 if side == "n" else y1 + thick / 2
        out = -1 if side == "n" else 1
        put = lambda a, d, z: (a, y + out * d, z)
        size = lambda along, across, z: (along, across, z)
        tilt = lambda r: (0, r, 0)
    else:
        x = x0 - thick / 2 if side == "w" else x1 + thick / 2
        out = -1 if side == "w" else 1
        put = lambda a, d, z: (x + out * d, a, z)
        size = lambda along, across, z: (across, along, z)
        tilt = lambda r: (r, 0, 0)
    if broken:
        reb.prim("cube", "Window glass", glass_m, put(mid - wdt * 0.25, 0, z0 + hgt * 0.3), size(wdt * 0.5, 0.01, hgt * 0.6), rot=tilt(0.3))
    else:
        reb.prim("cube", "Window glass", glass_m, put(mid, 0, zc), size(wdt, 0.01, hgt))
    for zz in (z0, z1):
        reb.prim("cube", "Window frame", frame_m, put(mid, 0.05, zz), size(wdt + 0.12, 0.05, 0.06))
    for aa in (a0, a1, mid):
        reb.prim("cube", "Window frame", frame_m, put(aa, 0.05, zc), size(0.05 if aa == mid else 0.06, 0.05, hgt))
    reb.prim("cube", "Window sill", frame_m, put(mid, 0.09, z0 - 0.04), size(wdt + 0.2, 0.12, 0.04))
    if boarded:
        a, b = put(a0 - 0.1, 0.09, 0), put(a1 + 0.1, 0.09, 0)
        barricade("Boards over the window", board_m or mat("planks"), a[:2], b[:2], z0 + 0.1, z1 - 0.1, count=3, seed=int(mid * 10))


def hut(name, rect, h, wall_m, roof_m, openings=(), ridge="x", pitch=0.3, thick=0.12, eaves=0.35, inside=None, trim_m=None, blocks=True):
    """A camp building on `rect` (x0, x1, y0, y1): board walls with their
    openings (kit.walls' [(side, a0, a1, z0, z1)]), a sill board round the
    foot and corner posts, a pitched roof the right way up (gable_roof), a dim
    floor and ceiling inside where a window shows it, and a hidden footprint
    that blocks her (`blocks`). Shut the doors with shut_door and glaze the
    windows with hut_window. Returns the roof's ridge height."""
    x0, x1, y0, y1 = rect
    trim_m = trim_m or mat("dark wood")
    walls(x0, y0, x1, y1, h, wall_m, openings, thick=thick, name=f"{name} wall",
          floor=inside or reb.mat_plain(f"{name} floor", (0.05, 0.04, 0.03), 0.9),
          ceiling=reb.mat_plain(f"{name} ceiling", (0.04, 0.03, 0.025), 0.9))
    for side in "nswe":
        if side in "ns":
            y = y0 - thick - 0.02 if side == "n" else y1 + thick + 0.02
            reb.prim("cube", f"{name} sill", trim_m, ((x0 + x1) / 2, y, 0.1), (x1 - x0 + 2 * thick + 0.08, 0.06, 0.24))
        else:
            x = x0 - thick - 0.02 if side == "w" else x1 + thick + 0.02
            reb.prim("cube", f"{name} sill", trim_m, (x, (y0 + y1) / 2, 0.1), (0.06, y1 - y0 + 2 * thick + 0.08, 0.24))
    for cx in (x0 - thick, x1 + thick):
        for cy in (y0 - thick, y1 + thick):
            reb.prim("cube", f"{name} corner", trim_m, (cx, cy, h / 2), (0.12, 0.12, h))
    _, top = gable_roof(name, rect, h, roof_m, wall_m, ridge=ridge, pitch=pitch, thick=thick, eaves=eaves)
    if blocks:
        foot = reb.prim("cube", f"{name} footprint", None, ((x0 + x1) / 2, (y0 + y1) / 2, 0.5), (x1 - x0 + 2 * thick, y1 - y0 + 2 * thick, 1.0))
        foot.hide_render = True
        reb.wall(foot)
    return top


def drum_paint(name, rgb):
    """A drum's paint as it is after years in a fuel yard: chipped to rust at
    the rims, streaked with run oil and grime from the top down."""
    m, nodes, links, bsdf = reb.nodes_material(name)
    bsdf.inputs["Roughness"].default_value = 0.6
    bsdf.inputs["Metallic"].default_value = 0.25
    tc = nodes.new("ShaderNodeTexCoord")
    n = reb.noise_tex(nodes, links, 6, 10, 0.65)
    paint = reb.ramp(nodes, links, n.outputs["Fac"], [(0.3, (0.16, 0.07, 0.03)), (0.42, tuple(c * 0.7 for c in rgb)), (0.6, rgb), (1.0, tuple(c * 0.8 for c in rgb))]).outputs["Color"]
    # Streaks: noise stretched along z, darker toward the top where oil ran down.
    mp = nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (14, 14, 1.2)
    links.new(tc.outputs["Object"], mp.inputs["Vector"])
    streak = nodes.new("ShaderNodeTexNoise")
    streak.inputs["Detail"].default_value = 4
    links.new(mp.outputs["Vector"], streak.inputs["Vector"])
    run = reb.ramp(nodes, links, streak.outputs["Fac"], [(0.45, (1, 1, 1)), (0.62, (0.25, 0.2, 0.15))]).outputs["Color"]
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.85
    links.new(paint, mix.inputs["A"])
    links.new(run, mix.inputs["B"])
    links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    reb.bumped(nodes, links, bsdf, n.outputs["Fac"], 0.3, 0.01)
    return m


def stencil(ob, lines, m, radius=0.29, z=0.08, size=0.075, turn=0.0):
    """Stencilled words round a drum's side (`ob` as drum() made it, standing):
    `lines` top to bottom, wrapped onto the curve so no letter stands off it,
    facing `turn` radians round from the drum's -y."""
    parts = []
    for i, words in enumerate(lines):
        s = size if i == 0 else size * 0.7
        t = text(f"{ob.name} stencil {i}", words, m, (0, 0, 0), size=s, depth=0.001)
        t.data.transform(t.matrix_basis)
        t.matrix_basis.identity()
        zz = z - i * size * 1.15
        for v in t.data.vertices:
            a = v.co.x / radius + turn
            r = radius + 0.004 - v.co.y
            v.co = (r * math.sin(a), -r * math.cos(a), v.co.z + zz)
        t.parent = ob
        parts.append(t)
    return parts


def skidder(name, at, heading=0.0, paint=None, chokers=None):
    """A wheeled log skidder, blade toward +x before `heading` turns it,
    centred on `at` (x, y, ground z), 4.1 m long: the frame and engine
    hood with louvres, an open cab under a roll cage, an arch and winch at
    the back, the dozer blade down in front, and four big treaded tyres on
    yellow rims, each sitting on the ground. Returns the joined object;
    `chokers` (a list) gets the winch's world position to hang chains from."""
    paint = paint or reb.mat_surface("Skidder yellow", [(0.0, (0.3, 0.2, 0.02)), (0.6, (0.5, 0.34, 0.03)), (0.8, (0.25, 0.12, 0.04)), (1.0, (0.08, 0.05, 0.03))], scale=3, rough=0.55, bump=0.2)
    x0, x1, R = -2.05, 2.05, 0.72
    sk = [reb.prim("cube", "Skidder frame", paint, (0, 0, 0.9), (x1 - x0 - 0.6, 1.2, 0.6), bevel=0.04)]
    engine = loft("Skidder engine", [(x1 - 1.75, 0.58, 1.15, 1.85, 4), (x1 - 0.5, 0.56, 1.15, 1.82, 4), (x1 - 0.25, 0.5, 1.15, 1.7, 3)], [paint], ring=24)
    sk.append(engine)
    for s in (-1, 1):
        for k in range(5):
            sk.append(reb.prim("cube", "Engine louvre", mat("black"), (x1 - 1.5 + k * 0.2, s * 0.575, 1.5), (0.08, 0.02, 0.3)))
        # Fenders over the tyres, so they sit in arches and not out in the air.
        for wx in (x0 + 0.8, x1 - 1.0):
            sk.append(reb.prim("cube", "Fender", paint, (wx, s * 0.95, 1.52), (1.7, 0.62, 0.05), rot=(0, 0, 0), bevel=0.02))
    sk.append(reb.prim("cube", "Skidder cab floor", paint, (x0 + 1.6, 0, 1.3), (1.4, 1.5, 0.15)))
    for dx in (0.95, 2.25):
        for dy in (-0.7, 0.7):
            sk.append(rod("Cab post", mat("black"), (x0 + dx, dy, 1.35), (x0 + dx, dy, 2.75), 0.04))
    sk.append(reb.prim("cube", "Cab roof", paint, (x0 + 1.6, 0, 2.8), (1.6, 1.6, 0.08)))
    sk.append(reb.prim("cube", "Seat", mat("black"), (x0 + 1.5, 0, 1.55), (0.45, 0.5, 0.3)))
    sk.append(rod("Exhaust", mat("rust"), (x1 - 0.7, -0.35, 1.8), (x1 - 0.7, -0.35, 2.6), 0.05))
    for wx in (x0 + 0.8, x1 - 1.0):
        for s in (-1, 1):
            sk += wheel("Skidder", (wx, s * 0.95, R), r=R, width=0.55, rim=paint)
            # Deep chevron lugs on the crown, the look of a forestry tyre.
            v, f = [], []
            for k in range(22):
                a = 2 * math.pi * k / 22
                for half in (-1, 1):
                    out, along = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
                    c = Vector((wx, s * 0.95 + half * 0.13, R)) + out * (R + 0.01) + along * half * 0.04
                    k0 = len(v)
                    for dr in (-0.03, 0.03):
                        for dt, dy in ((-0.035, -0.12), (0.035, -0.12), (0.035, 0.12), (-0.035, 0.12)):
                            v.append(tuple(c + out * dr + along * (dt + dy * half * 0.35) + Vector((0, dy, 0))))
                    f.extend(tuple(k0 + i for i in q) for q in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)))
            lugs = reb.mesh_object("Tyre lugs", v, f, mat("rubber"), smooth=False)
            sk.append(lugs)
    sk.append(reb.prim("cube", "Blade", paint, (x1 + 0.35, 0, 0.38), (0.12, 2.6, 0.75), rot=(0, 0.2, 0), bevel=0.02))
    for s in (-1, 1):
        sk.append(reb.prim("cube", "Blade arm", mat("iron"), (x1 + 0.05, s * 0.6, 0.7), (0.7, 0.12, 0.12), rot=(0, 0.4, 0)))
        sk.append(reb.prim("cube", "Arch leg", paint, (x0 + 0.3, s * 0.7, 1.3), (0.2, 0.2, 1.3), rot=(0, -0.2, 0)))
    sk.append(reb.prim("cube", "Arch", paint, (x0 + 0.15, 0, 1.9), (0.25, 1.6, 0.25)))
    sk.append(reb.prim("cyl", "Winch drum", mat("iron"), (x0 + 0.5, 0, 1.1), (0.5, 0.5, 0.9), rot=(math.pi / 2, 0, 0)))
    ob = join(name, sk, origin=(0, 0, 0))
    ob.location = at
    ob.rotation_euler = (0, 0, heading)
    if chokers is not None:
        c, s_ = math.cos(heading), math.sin(heading)
        chokers.append(Vector((at[0] + (x0 + 0.1) * c, at[1] + (x0 + 0.1) * s_, at[2] + 1.75)))
    return ob


def mill_wheel(wall, y=4.6, z=2.8):
    """The same undershot wheel on either side of the pond gate. The eight
    identical bays give the room loop a continuous 45 degree repeat."""
    x = wall + 0.95
    oak = reb.mat_wood("Water oak", (0.19, 0.108, 0.052))
    wet = reb.mat_wood("Soaked paddles", (0.09, 0.062, 0.037))
    iron = mat("iron")
    parts = [rod("Oak hub", oak, (-0.52, 0, 0), (0.52, 0, 0), 0.42, 16)]
    for side in (-1, 1):
        parts.append(rod("Hub band", iron, (side * 0.35, 0, 0), (side * 0.46, 0, 0), 0.44, 16))
    for k in range(24):
        a = math.tau * k / 24
        c, s = math.cos(a), math.sin(a)
        if k % 3 == 0:
            parts.append(reb.prim("cube", "Spoke", oak, (0, 1.65*c, 1.65*s), (0.26, 3.08, 0.21), rot=(a, 0, 0)))
            parts.append(rod("Through pin", iron, (-0.5, 3*c, 3*s), (0.5, 3*c, 3*s), 0.065))
        parts.append(reb.prim("cube", "Float board", wet, (0, 3.19*c, 3.19*s), (0.86, 0.49, 0.085), rot=(a, 0, 0)))
        for side in (-1, 1):
            for r, depth, width, m in ((3.07, 0.38, 0.12, oak), (3.28, 0.055, 0.14, iron)):
                parts.append(reb.prim("cube", "Felloe", m, (side*0.41, r*c, r*s),
                                      (width, depth, 2*r*math.tan(math.pi/24)), rot=(a, 0, 0)))
    wheel = join("Water wheel", parts, origin=(0, 0, 0))
    wheel.location = (x, y, z)
    rod("Mill axle", iron, (wall, y, z), (x + 1.18, y, z), 0.11, 16)
    for bx in (wall + 0.13, x + 0.85):
        reb.prim("cube", "Bearing cap", iron, (bx, y, z), (0.26, 0.42, 0.38), bevel=0.03)
        reb.prim("cube", "Bearing timber", oak, (bx, y, z - 0.29), (0.32, 1.25, 0.23))
        for side in (-1, 1):
            rod("Trestle brace", oak, (bx, y + side*1.14, -0.5), (bx, y + side*0.32, z - 0.36), 0.13, 6)
    return wheel


def threshold(out, *, mill):
    """The camp gate swings inward. The heavier mill boards slide on a rail.
    Only the door and its hardware are lit. A steady push ends in black."""
    reb.clear_scene()
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("Beyond the threshold")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)
    oak = reb.mat_wood("Split oak", (0.24, 0.13, 0.066))
    pine = reb.mat_wood("Old pine", (0.13, 0.084, 0.045))
    iron = mat("iron")
    rust = mat("rust")
    width = 1.16 if mill else 0.9
    height = 2.64 if mill else 1.55
    doors = []
    for side in (-1, 1):
        post = side * (width + 0.13)
        reb.prim("cube", "Post", pine, (post, 0.12, height/2), (0.24, 0.27, height + 0.38), bevel=0.012)
        hinge = bpy.data.objects.new("Door", None)
        scene.collection.objects.link(hinge)
        doors.append((side, hinge))

        def board(name, m, x, y, z, dims, angle=0):
            ob = reb.prim("cube", name, m, (-side*x, y, z), dims, rot=(0, side*angle, 0), bevel=0.004)
            ob.parent = hinge

        if mill:
            for k in range(7):
                board("Plank", oak if k%3 else pine, width*(k + 0.5)/7, 0, height/2, (width/7 - 0.004, 0.068, height - 0.06))
            for x in (0.2, width - 0.2):
                board("Hanger", iron, x, -0.08, height - 0.08, (0.08, 0.06, 0.41))
                rod("Roller", rust, (-side*x, -0.13, height + 0.1), (-side*x, -0.02, height + 0.1), 0.07).parent = hinge
            plate = text("Works number", "NO." if side == -1 else "04", mat("white paint"),
                         (-side*(width - 0.224), -0.041, 1.605), size=0.164)
            plate.parent = hinge
        else:
            for x in (0.075, width - 0.075):
                board("Stile", pine, x, 0.055, height/2, (0.13, 0.1, height))
            for z in (0.59, 0.94):
                board("Split rail", oak, width/2, -0.026, z, (width - 0.01, 0.07, 0.125))
        rise = height - 0.46
        board("Brace", pine, width/2, -0.095, height/2, (math.hypot(width - 0.22, rise), 0.07, 0.125),
              math.atan2(rise, width - 0.22))
        for z in (0.23, height - 0.23):
            board("Cross rail", oak, width/2, -0.058, z, (width - 0.01, 0.12, 0.18))
            board("Strap", iron, 0.21, -0.13, z, (0.42, 0.035, 0.092))
            if not mill:
                rod("Pintle", rust, (0, -0.12, z - 0.095), (0, -0.12, z + 0.095), 0.04).parent = hinge
            for x in (0.07, 0.22, 0.36):
                rod("Bolt", rust, (-side*x, -0.165, z), (-side*x, -0.14, z), 0.021).parent = hinge
        board("Latch plate", iron, width - 0.09, -0.132, 1.11, (0.16, 0.045, 0.36))
        for z in (1.01, 1.21):
            board("Pull foot", rust, width - 0.09, -0.18, z, (0.037, 0.09, 0.04))
        board("Pull", rust, width - 0.09, -0.224, 1.11, (0.04, 0.04, 0.24))
    if mill:
        reb.prim("cube", "Track", iron, (0, 0, height + 0.06), (3*width, 0.1, 0.08))
    wear(1.05)
    reb.point("Latch light", (-0.8, -1.65, 1.94), 118, (1, 0.78, 0.52) if mill else (0.76, 0.82, 1), 0.56)
    reb.point("Edge light", (1.3, -0.75, 0.95), 35, (0.65, 0.72, 0.9), 0.7)

    def smooth(t):
        u = min(1, max(0, t))
        return u*u*(3 - 2*u)

    def pose(k):
        opened = smooth((k - 5)/28)
        for side, hinge in doors:
            hinge.location.x = side*width*(1 + opened if mill else 1)
            if not mill:
                hinge.rotation_euler.z = -side*opened*1.50
        distance = 2.85 if mill else 1.97
        eye = (0, -distance + (distance + 0.18)*smooth((k - 18)/31), height/2)
        return eye, (0, eye[1] + 3, eye[2])

    # PathWalk schedules the first footfall at half the stride period and
    # closes the gate on exit if its closing cue hasn't played yet.
    frames, ticks = 52, 2
    reb.export_walk(pose, frames, out, samples=64, ticks=ticks, step_ticks=2*frames*ticks)


def summit_view():
    """Both ends of the crest look down into the same forest and cloud bank."""
    time_light("afternoon", sun_heading=235, sun_energy=2.65,
               sky=((0.48, 0.46, 0.52), (0.18, 0.22, 0.34), 0.65))
    overcast_sky(glow=(0.8, -0.65), brightness=0.85)
    backdrop((9, 8, 3), spread=360, below=-125, near=65, forest_to=690, trees=19000, mist=68, seed=27)


def cairn(name, at, height, radius, seed):
    """Split shale. Each slab has two flat bearing faces, and the next
    course sits on the last one. The cap is centred for the birds' feet."""
    rng = random.Random(seed)
    x, y, base = at
    z = base - 0.085
    height *= 0.81
    count = max(3, round(height / 0.19))
    weights = [(1 - 0.48*i/count)*rng.uniform(0.82, 1.17) for i in range(count)]
    verts, faces = [], []
    for i, weight in enumerate(weights):
        h = (height + 0.085)*weight/sum(weights)
        r = radius*(1.17 - 0.69*i/count)
        yaw = rng.uniform(-0.75, 0.75)
        dx = rng.uniform(-0.035, 0.035) if i < count - 1 else 0
        dy = rng.uniform(-0.03, 0.03) if i < count - 1 else 0
        start = len(verts)
        outline = []
        for j in range(9):
            a = math.tau*(j + rng.uniform(-0.21, 0.21))/9
            u, v = r*math.cos(a)*rng.uniform(0.86, 1.1), r*math.sin(a)*rng.uniform(0.72, 0.96)
            outline.append((u*math.cos(yaw) - v*math.sin(yaw), u*math.sin(yaw) + v*math.cos(yaw)))
        for layer, (width, level) in enumerate(((0.79, 0), (1, 0.38), (0.95, 0.76), (0.76, 1))):
            for j, (u, v) in enumerate(outline):
                w = width*rng.uniform(0.91, 1.06)
                dz = rng.uniform(-0.13, 0.13) if layer in (1, 2) else 0
                verts.append((x + dx + w*u, y + dy + w*v, z + (level + dz)*h))
                if layer:
                    a = start + 9*layer + j
                    b = start + 9*layer + (j + 1)%9
                    faces.append((a - 9, b - 9, b, a))
        faces.append(tuple(reversed(range(start, start + 9))))
        faces.append(tuple(range(start + 27, start + 36)))
        z += h - 0.002
    stone = reb.mat_surface(name + " slate", [(0, (0.038, 0.035, 0.034)), (0.53, (0.14, 0.135, 0.12)),
                                             (1, (0.28, 0.265, 0.245))], scale=6, bump=0.78)
    return reb.mesh_object(name, verts, faces, stone, smooth=False), z + 0.002


def summit_crow(name, at, heading, perched=True):
    """CHAR enemy 05 from npc/crow.ts. The flight pose keeps both wing
    chains separate and rotates each about its own shoulder."""
    with open(os.path.join(os.path.dirname(__file__), "crow.json")) as f:
        data = json.load(f)
    parts = data["perched" if perched else "flying"]
    width, height = data["width"], data["height"]
    m = bpy.data.materials.get("EM1005")
    if not m:
        m = bpy.data.materials.new("EM1005")
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        img = bpy.data.images.new("Crow TIM", width, height, alpha=True)
        palette = [[v/255 for v in colour] for colour in data["palette"]]
        img.pixels = [v for y in reversed(range(height)) for x in range(width)
                      for v in palette[data["pixels"][y*width + x]]]
        img.pack()
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.interpolation = "Closest"
        shader = nodes["Principled BSDF"]
        shader.inputs["Roughness"].default_value = 0.88
        links.new(tex.outputs["Color"], shader.inputs["Base Color"])
        links.new(tex.outputs["Alpha"], shader.inputs["Alpha"])

    floor = max(v[1] for part in parts for v in part["vertices"]) if perched else 0

    def xyz(v):
        return Vector((v[0], v[2], floor - v[1])) / 1840

    def group(label, indices, pivot):
        verts, faces, coords = [], [], []
        for j in indices:
            offset = len(verts)
            verts.extend(xyz(v) - pivot for v in parts[j]["vertices"])
            for tri in data["triangles"][j]:
                faces.append(tuple(offset + i for i in tri["vertices"]))
                coords.extend(((u + 0.5)/width, 1 - (v + 0.5)/height) for u, v in tri["uv"])
        ob = reb.mesh_object(label, verts, faces, m, smooth=False)
        uv = ob.data.uv_layers.new(name="Crow UV")
        for loop, co in zip(uv.data, coords):
            loop.uv = co
        ob.location = pivot
        return ob

    body = group(name, range(13) if perched else (0, 1, 2, 9, 10, 11, 12), Vector())
    wings = []
    if not perched:
        for j in (3, 6):
            wing = group(name + " wing", range(j, j + 3), xyz(parts[j]["pivot"]))
            wing.parent = body
            wings.append(wing)
    body.location = at
    body.rotation_euler.z = heading
    return body, wings
