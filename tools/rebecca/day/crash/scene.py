"""Bravo team's helicopter where Kevin put it down last night: a clearing on a
shelf above the valley, in the evening.

What it tells: the engine blew out over the forest last night. Kevin got her
down whole, in a clearing barely wider than the rotor: she stands on her
skids, her doors open, every pane still in her, and only the engine deck is
wrecked, the cowl burst open and soot back along the boom, still smoking. She
came in over the trees to the east with the engine throwing burning fuel, and
a strip of them burnt. Kevin never left: he is dead in his seat, still belted
in, his blood down the inside of the windscreen. The rest of Bravo patched
themselves up by the cabin door and walked out: the medkit lies open with
the bloody gauze round it, the cases are pulled out and one is emptied, the
field radio is smashed, a flare has burnt down to a stub, and their boot
prints run east to the valley path. By the cabin door, a crowbar.

Metres: the clearing is x 2-17, y 2-14 at z 0. The rotor mast stands at
(9.7, 7.2); her nose points west and a little south, to (6.2, 9.0), and her
tail runs out over the north-east corner to (17.5, 3.0). Her open side, the
pilot's, faces south. West of x 1 the ground falls away into the valley and
the evening sky stands over it; the wood is thick on the other three sides.
The valley path leaves through the east edge at y 7-9.

The burnt swath: the floor runs on east from the clearing's east edge,
x 17-20.4, 2.0-2.2 m wide (y 7-9 to x 18.7, then y 7.6-9.8), between spruces
burnt to bare black poles, through ash. A panel off the engine's cowl is
folded round a trunk north of the path at x 19.5, y 6.6. A fallen trunk south
of the path still smoulders. Bravo's boot prints go on through the ash. At
the far end, x 19.8-20.4, the valley path goes on east. The room is shifted
1.4 m west at export to fit the floor in the game's 0.6-19 m.

Moving: the rotor rocking a little in the wind, smoke rising from the engine,
its embers, the cabin lamp and the flare flickering, the grass; smoke off the
smouldering trunk and its embers glowing.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import reb  # noqa: E402
import huey  # noqa: E402
import kit  # noqa: E402
from kit import mat  # noqa: E402
from mathutils import Vector, noise  # noqa: E402

X0, X1, Y0, Y1 = 2.0, 17.0, 2.0, 14.0
X_END = 20.4
SHIFT = (-1.4, 0.0)
WALK = [(X1, 7.0, 18.7, 9.0), (18.7, 7.6, X_END, 9.8)]   # x0, y0, x1, y1: the swath
TRUNK = (19.5, 6.6)              # the trunk with the cowl panel round it
# The helicopter: where its mast stands and which way its tail runs.
MAST, TURN = Vector((9.7, 7.2)), -0.49
AFT, OUT = Vector((math.cos(TURN), math.sin(TURN))), Vector((-math.sin(TURN), math.cos(TURN)))


def W(x, y):
    """Where a point of the helicopter's own frame (huey.py: x aft of the
    mast, y out to the pilot's side) stands on the ground."""
    p = MAST + AFT * x + OUT * y
    return (p.x, p.y)


def own(x, y):
    """The other way: a point of the ground in the helicopter's frame."""
    d = Vector((x, y)) - MAST
    return d.dot(AFT), d.dot(OUT)


def height(x, y):
    """Flat in the clearing, rising a little into the wood, and falling away
    into the valley past its west edge."""
    h = 0.05 * noise.noise(Vector((x * 0.4, y * 0.4, 3)))
    past = max(0.0, 0.7 + 0.9 * noise.noise(Vector((y * 0.22, 3.0, 7.0))) - x)
    drop = 0.55 * past * past / (past + 3.0)
    dx = max(0.0, x - X1 - 0.5)
    if x > X1:
        # The swath east stays level where she walks, rising only away from it.
        off = max(0.0, 6.6 - y, y - 10.2)
        dx = min(dx, max(0.0, x - X_END - 1.0) + off)
    dy = max(0.0, Y0 - 0.5 - y, y - Y1 - 0.5)
    d = math.hypot(dx, dy, past)
    return h - min(drop, 62.0) + 0.07 * math.hypot(dx, dy) * max(0.0, 1 - drop / 3) + 0.4 * noise.noise(Vector((x * 0.15, y * 0.15, 1))) * min(1.0, d / 3)


def open_side(x, y):
    """True out over the valley, where nothing tall may stand in the view."""
    return x < 3.0 and abs(math.atan2(y - 8.0, 10.0 - x)) < math.radians(46)


def ashy(x, y):
    """How many metres inside the burnt strip (x, y) lies; less than 0 outside it."""
    mid = 8.1 + 0.6 * min(1.0, max(0.0, (x - 18.4) / 1.2)) + max(0.0, x - 21.0) * 0.12
    return 2.7 + 0.9 * noise.noise(Vector((x * 0.6, 4.0, 0.0))) - max(0.0, 16.8 - x) * 1.5 - abs(y - mid)


def smoke_mat():
    """Smoke as a volume: each puff's density is its object colour's alpha,
    broken up by noise so it doesn't read as a ball."""
    m = bpy.data.materials.new("Smoke")
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.remove(nodes["Principled BSDF"])
    vol = nodes.new("ShaderNodeVolumePrincipled")
    vol.inputs["Color"].default_value = (0.42, 0.42, 0.45, 1)
    info = nodes.new("ShaderNodeObjectInfo")
    n = nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 2.5
    n.inputs["Detail"].default_value = 4
    tc = nodes.new("ShaderNodeTexCoord")
    links.new(tc.outputs["Object"], n.inputs["Vector"])
    # Density: noise, faded toward the ball's edge, times the puff's alpha.
    grad = nodes.new("ShaderNodeTexGradient")
    grad.gradient_type = "SPHERICAL"
    # A puff's own radius is 0.5: doubled, its density is gone at its rim, so
    # the puffs melt into one plume instead of standing as balls.
    whole = nodes.new("ShaderNodeVectorMath")
    whole.operation = "SCALE"
    whole.inputs["Scale"].default_value = 2.0
    links.new(tc.outputs["Object"], whole.inputs[0])
    links.new(whole.outputs["Vector"], grad.inputs["Vector"])
    shape = nodes.new("ShaderNodeMath")
    shape.operation = "MULTIPLY"
    links.new(grad.outputs["Fac"], shape.inputs[0])
    links.new(n.outputs["Fac"], shape.inputs[1])
    amt = nodes.new("ShaderNodeMath")
    amt.operation = "MULTIPLY"
    links.new(shape.outputs[0], amt.inputs[0])
    links.new(info.outputs["Alpha"], amt.inputs[1])
    gain = nodes.new("ShaderNodeMath")
    gain.operation = "MULTIPLY"
    gain.inputs[1].default_value = 11.0
    links.new(amt.outputs[0], gain.inputs[0])
    links.new(gain.outputs[0], vol.inputs["Density"])
    links.new(vol.outputs["Volume"], nodes["Material Output"].inputs["Volume"])
    return m


def smoke(anim, base, count=12, rise=5.0, drift=(1.2, -0.5), seed=3, size=1.0):
    """A thin wisp climbing from `base`: puffs that wander, swell and thin
    out to nothing, round once a loop."""
    rng = random.Random(seed)
    m = smoke_mat()
    puffs = []
    for i in range(count):
        p = reb.prim("sphere", f"Smoke {i}", m, base, (1, 1, 1), segments=12)
        puffs.append((p, i / count, rng.uniform(0, math.tau), rng.uniform(0.75, 1.25)))

    def f(k):
        for p, off, wob, sc in puffs:
            t = (k / anim.frames + off) % 1.0
            sway = 0.6 * t * size
            p.location = (base[0] + drift[0] * t ** 1.9 + sway * math.sin(5 * t + wob * 0.3), base[1] + drift[1] * t ** 1.9 + sway * math.cos(4 * t + wob * 0.3), base[2] + rise * t)
            s = (0.3 + 1.35 * t) * sc * size
            p.scale = (s, s * 0.85, s * 1.15)
            p.rotation_euler = (0, 0, wob)
            p.color = (1, 1, 1, 0.8 * min(1.0, t * 8) * (1 - t) ** 1.8)
    anim.custom(f)


def burnt_trees(rng, spots, char):
    """Spruces burnt where they stand: tall black poles with what is left of
    their branches. spots: [(x, y, height)]."""
    bases = [(Vector((x, y, height(x, y) - 0.15)), h) for x, y, h in spots]
    reb.trunks("Burnt trunks", char, bases)
    v, f = [], []
    for base, h in bases:
        lean = reb._lean(base)
        for _ in range(int(h * 4.5)):
            z = h * rng.uniform(0.16, 0.97)
            a = rng.uniform(0, math.tau)
            out = Vector((math.cos(a), math.sin(a), 0))
            long = (0.25 + 0.15 * (h - z)) * rng.uniform(0.35, 1.1)
            droop = rng.uniform(0.1, 0.6)
            root, r = base + lean * z + Vector((0, 0, z)), 0.012 + 0.0035 * (h - z)
            side = Vector((-out.y, out.x, 0))
            k = len(v)
            for s in range(4):
                t = s / 3
                c = root + out * long * t - Vector((0, 0, droop * long * t * t)) + side * 0.12 * long * math.sin(3 * t + a)
                w = r * (1 - 0.8 * t)
                v += [c + side * w, c + Vector((0, 0, w)), c - side * w, c - Vector((0, 0, w))]
            f += [(k + 4 * s + j, k + 4 * s + (j + 1) % 4, k + 4 * s + 4 + (j + 1) % 4, k + 4 * s + 4 + j) for s in range(3) for j in range(4)]
    reb.mesh_object("Burnt branches", v, f, char)
    return bases


def ash_mat():
    """Black burnt earth with pale ash drifted over it, thinning out into the
    grass in patches where the mesh's `ash` (metres inside the burn) runs out."""
    m = reb.mat_surface("Ash", [(0.0, (0.012, 0.012, 0.012)), (0.42, (0.035, 0.033, 0.031)), (0.58, (0.11, 0.107, 0.103)), (1.0, (0.26, 0.255, 0.25))], scale=1.9, rough=0.95, bump=0.5)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    deep = nodes.new("ShaderNodeAttribute")
    deep.attribute_name = "ash"
    ragged = reb.noise_tex(nodes, links, 2.4, 8, 0.72)
    edge = kit._nmath(nodes, links, "ADD", deep.outputs["Fac"], kit._nmath(nodes, links, "MULTIPLY", kit._nmath(nodes, links, "SUBTRACT", ragged.outputs["Fac"], 0.5), 3.4))
    clear = nodes.new("ShaderNodeBsdfTransparent")
    both = nodes.new("ShaderNodeMixShader")
    links.new(kit._smooth(nodes, links, edge, 0.0, 0.45), both.inputs["Fac"])
    links.new(clear.outputs[0], both.inputs[1])
    links.new(nodes["Principled BSDF"].outputs[0], both.inputs[2])
    links.new(both.outputs[0], nodes["Material Output"].inputs["Surface"])
    return m


def burnt_swath(rng, m):
    """East of the clearing: the strip her burning fuel fell on. Black
    standing spruces, ash, one of them down and still smouldering, a panel off
    the cowl round a trunk, the boot prints through the ash. Returns the
    smoulder's light."""
    char = reb.mat_surface("Charred bark", [(0.0, (0.008, 0.008, 0.008)), (0.65, (0.035, 0.03, 0.026)), (0.85, (0.08, 0.06, 0.045)), (1.0, (0.16, 0.07, 0.03))], scale=7, rough=0.85, bump=0.9)

    ground = reb.terrain("Burnt ground", ash_mat(), (14.5, 28.5), (3.0, 14.5), lambda x, y: height(x, y) + 0.03, step=0.25)
    inside = ground.data.attributes.new("ash", "FLOAT", "POINT")
    for i, p in enumerate(ground.data.vertices):
        inside.data[i].value = ashy(p.co.x, p.co.y)
    trees = [(17.6, 5.2, 9.0), (18.5, 4.3, 11.5), (*TRUNK, 11.0), (21.2, 5.4, 8.5), (21.3, 4.3, 12.5), (23.4, 5.0, 10.0), (25.2, 6.1, 12.0), (19.9, 4.0, 10.5), (16.9, 4.6, 7.0),
             (18.9, 12.7, 10.0), (20.3, 12.2, 12.0), (21.9, 12.9, 11.0), (23.6, 13.2, 12.5), (25.9, 11.6, 9.5)]
    bases = burnt_trees(rng, trees, char)
    kit.tree_roots(rng, bases, height, lambda x, y: ashy(x, y) > 0.4)
    # What came down among them.
    for i, (a, b) in enumerate((((21.9, 4.9), (26.4, 5.6)), ((21.5, 11.9), (25.8, 12.9)))):
        kit.rough_log(f"Burnt log {i}", (*a, height(*a) + 0.2), (*b, height(*b) + 0.12), 0.2, char, seed=31 + i, stubs=12)
    # The panel off her cowl, folded round the trunk by the path.
    panel = huey.scrap("Cowl panel round the trunk", m, (1.45, 0.85), 1.9, seed=4, painted=True)
    panel.location, panel.rotation_euler = (TRUNK[0] - 0.19, TRUNK[1] + 0.35, height(*TRUNK) + 1.55), (math.pi / 2, 0.16, 0.5)
    for k in range(5):
        reb.prim("cube", "Bark chip", char, (TRUNK[0] - 0.6 - rng.uniform(0, 0.8), TRUNK[1] + rng.uniform(-0.3, 0.3), height(*TRUNK) + 0.02), (0.12, 0.06, 0.02), rot=(0, 0, rng.uniform(0, 3)))
    # The smouldering trunk south of the path: embers in its split, smoke off it.
    kit.rough_log("Smouldering trunk", (17.3, 10.6, height(17.3, 10.6) + 0.24), (20.2, 11.1, height(20.2, 11.1) + 0.2), 0.34, char, seed=9, stubs=7)
    ember_m = reb.mat_emit("Smoulder", (1.0, 0.28, 0.05), 3.5)
    for k in range(9):
        t = rng.uniform(0.2, 0.8)
        x, y = 17.3 + 2.9 * t, 10.6 + 0.5 * t - 0.28
        reb.prim("sphere", f"Ember in the trunk {k}", ember_m, (x, y, height(x, y) + 0.32 + rng.uniform(-0.1, 0.1)), (0.1, 0.03, 0.025), rot=(0, 0, rng.uniform(-0.3, 0.3)), segments=6)
    # The evening comes down the strip from the clearing.
    reb.spot("Evening down the swath", (9.5, 11.5, 8.5), (20.6, 8.0, 0.8), 4600, (1.0, 0.66, 0.42), 42, 0.9, 1.2)
    reb.spot("Sky over the swath", (20.5, 13.0, 12.0), (20.0, 8.4, 0.0), 1100, (0.62, 0.7, 0.95), 75, 1.0, 4.0)
    glow = reb.point("Smoulder light", (18.5, 10.5, 0.6), 30, (1.0, 0.35, 0.08), 0.2)
    # Their boot prints on east through the ash.
    trodden = reb.mat_plain("Trodden ash", (0.13, 0.125, 0.12), 0.95)
    for i in range(8):
        t = i / 7
        x = X1 - 0.2 + (X_END + 0.3 - X1) * t
        y = 8.1 + 0.6 * max(0.0, min(1.0, (x - 18.4) / 1.2)) + (0.13 if i % 2 else -0.13)
        kit.splat(f"Boot print in the ash {i}", trodden, (x, y, height(x, y) + 0.012), 0.07, rot=(0, 0, -0.1), seed=80 + i, stretch=(1.5, 0.6), lumps=0.2)
    dv, dc = [], []
    for _ in range(300):
        x, y = rng.uniform(16.5, 26.0), rng.uniform(5.5, 12.0)
        reb.card(dv, dc, Vector((x, y, height(x, y) + 0.015)), Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)).normalized(), Vector((0, 0, 1)), 0.03, rng.uniform(0.3, 0.9), 0.0)
    reb.mesh_object("Charred twigs", dv, dc, char)
    return glow


def crew_and_cargo(heli, seat_m):
    """Kevin, still belted into the pilot's seat, slumped toward the open
    door, and what is left in the cabin. All in the helicopter's own frame."""
    flight = reb.mat_surface("Flight suit", [(0.0, (0.14, 0.15, 0.1)), (0.8, (0.22, 0.23, 0.16)), (1.0, (0.18, 0.04, 0.03))], scale=12, bump=0.2)
    strap = reb.mat_plain("Harness webbing", (0.12, 0.1, 0.06), 0.8)
    seat = huey.PILOT + Vector((0.25, 0.0, -0.06))
    kevin = kit.body("Kevin", tuple(seat), heading=math.pi, pose="slumped", top=flight, legs=flight, seed=4)
    kevin.rotation_euler = (0.2, 0.0, math.pi)
    heli.add(kevin)
    for sy, hy in ((0.2, -0.11), (-0.2, 0.11)):
        heli.add(kit.rod("Harness strap", strap, (seat.x - 0.13, seat.y - sy, seat.z + 0.7), (seat.x - 0.24, seat.y - hy, seat.z + 0.18), 0.022, 4))
    heli.add(kit.rod("Lap belt", strap, (seat.x - 0.26, seat.y - 0.24, seat.z + 0.2), (seat.x - 0.26, seat.y + 0.24, seat.z + 0.2), 0.022, 4))
    heli.add(kit.splat("Blood down his front", mat("blood"), (seat.x - 0.22, seat.y, seat.z + 0.55), 0.09, rot=(0, -math.pi / 2, 0), seed=8, stretch=(0.7, 1.8)))
    heli.add(kit.splat("Blood on the seat", mat("old blood"), (seat.x - 0.35, seat.y + 0.1, seat.z + 0.13), 0.18, seed=9))
    screen = Vector((-3.26, 0.42, 1.72)) + huey.SLOPE * 0.34 - huey.OUTWARD * 0.07
    heli.add(kit.splat("Blood inside the windscreen", mat("blood"), tuple(screen), 0.17, rot=(0, -0.7, 0), seed=11, stretch=(1.4, 1.0), lumps=0.6))
    # Webbing, a rope, a box of flares on the cabin floor.
    z = huey.FLOOR
    heli.add(reb.prim("cube", "Flare box", reb.mat_plain("Flare box", (0.4, 0.1, 0.03), 0.6), (-1.2, -0.7, z + 0.1), (0.4, 0.3, 0.2), rot=(0, 0, 0.3), bevel=0.01))
    for i in range(4):
        heli.add(reb.prim("cyl", f"Rope coil {i}", mat("canvas"), (-1.0, 0.75, z + 0.015 + i * 0.03), (0.45 - i * 0.04, 0.45 - i * 0.04, 0.03), segments=16))
    heli.add(kit.splat("Blood on the sill", mat("old blood"), (-0.5, 1.02, z + 0.004), 0.16, seed=19, stretch=(1.6, 0.8)))
    # The cabin lamp, still on off the battery, failing.
    lamp_m = reb.mat_emit("Cabin lamp", (1.0, 0.82, 0.55), 12)
    heli.add(reb.prim("sphere", "Cabin lamp", lamp_m, (-1.3, 0, 2.36), (0.12, 0.12, 0.05), segments=10))
    lamp = heli.add(reb.point("Cabin lamp light", (-1.3, 0, 2.22), 26, (1.0, 0.78, 0.5), 0.06))
    return lamp, lamp_m


def build():
    rng = random.Random(23)
    reb.clear_scene()
    room = kit.Room(bounds=(X0, Y0, X_END, Y1), shift=SHIFT)
    room.ground("earth")  # grass, mud and ash
    room.camera((16.3, 10.2, 3.1), (8.6, 7.2, 1.3), 200, "from the valley path: her open side, the smoke, the valley past her nose")
    room.camera((1.0, 1.3, 3.9), (10.5, 10.0, 0.6), 195, "from the north-west corner: her far side and nose, the wood behind her")
    room.camera((3.0, 13.4, 3.0), (10.2, 6.8, 1.2), 200, "from the south-west: her nose, both doors open, Kevin in his seat, the medkit")
    room.camera((10.4, 11.7, 2.3), (*W(-2.2, 0.7), 1.65), 215, "close on the cockpit: Kevin belted in behind his open door")
    room.camera((17.0, 15.0, 3.7), (11.6, 6.9, 1.4), 200, "from the south-east: all of her, the cases, the flare, the evening over the valley")
    room.camera((15.5, 1.2, 4.2), (8.5, 8.4, 0.3), 200, "from the north-east over the tail boom: her roof, the burst engine, the clearing north of her")
    room.camera((15.2, 12.8, 3.8), (20.6, 8.0, 0.3), 200, "from the clearing's south-east: into the burnt swath, the panel round a trunk")
    room.camera((23.7, 9.8, 3.3), (16.8, 8.2, 1.3), 200, "from the swath's far end: back through the burnt trunks to her in the clearing")
    # The north-west corner, where the room's supplies lie (supplies.ts puts
    # them far from the doors).
    room.camera((6.2, 6.0, 2.7), (2.5, 2.9, 1.0), 200, "close on the north-west corner: the lip of the shelf and the valley under the evening sky")

    # ---- The helicopter, on her skids, a little down at the pilot's side on the soft ground.
    m = huey.Mats()
    heli = huey.airframe(m)
    heli.root.location = (MAST.x, MAST.y, -0.05)
    heli.root.rotation_euler = (0.03, 0.015, TURN)
    heli.rotor.rotation_euler = (0.0, 0.015, 2.03)
    for ob in heli.solid:
        reb.mask(ob)
    lamp, lamp_m = crew_and_cargo(heli, m.cushion)
    ember_m = reb.mat_emit("Embers", (1.0, 0.32, 0.06), 6)
    for i in range(9):
        heli.add(reb.prim("sphere", f"Ember {i}", ember_m, (1.25 + rng.uniform(-0.35, 0.35), 0.2 + rng.uniform(-0.1, 0.16), 2.56 + rng.uniform(-0.08, 0.1)), (0.05, 0.04, 0.03), segments=6))
    embers = heli.add(reb.point("Engine embers", tuple(huey.ENGINE + Vector((0, 0.05, 0.02))), 24, (1.0, 0.35, 0.08), 0.12))

    # ---- Ground: the clearing on its shelf, the marks her skids made, what dripped out of her.
    # It runs on under every tree, out to where the backdrop's land takes over.
    reb.terrain("Clearing", mat("grassed earth"), (-84, 66), (-60, 74), height, step=0.75)
    for y in (-1.36, 1.36):
        kit.path_strip("Skid mark", mat("mud"), [W(-2.9, y), W(-1.0, y * 1.01), W(1.7, y), W(3.4, y * 1.04)], height, width=0.2, wobble=0.3, lift=0.012)
    fuel = reb.mat_plain("Fuel", (0.015, 0.014, 0.012), 0.08)
    kit.splat("Scorched earth", mat("black"), (*W(1.9, 1.1), height(*W(1.9, 1.1))), 0.9, seed=5, stretch=(1.4, 1.0), lumps=0.5)
    kit.splat("Fuel pool", fuel, (*W(1.2, 1.75), height(*W(1.2, 1.75))), 0.45, seed=6, stretch=(1.6, 0.8))
    kit.path_strip("Valley path", mat("dirt"), [(X1 - 1.5, 8.0), (18.7, 8.0), (19.3, 8.7), (X_END, 8.7), (25.0, 9.4), (X1 + 15.0, 9.0)], height, width=0.65)
    # Pieces of the cowl in the grass.
    for i, (x, y, size, bend, turn) in enumerate(((14.3, 6.9, (0.7, 0.45), 1.1, 0.7), (4.4, 10.7, (0.55, 0.4), 0.8, 2.1), (6.4, 3.4, (0.4, 0.3), 1.4, 1.2))):
        piece = huey.scrap(f"Cowl piece {i}", m, size, bend, seed=11 + i)
        piece.location, piece.rotation_euler = (x, y, height(x, y) + 0.05), (0.12, -0.1, turn)

    # ---- Where Bravo patched themselves up: the medkit, the gauze, the cases, the radio, a flare.
    def gz(x, y):
        return height(x, y)
    white = mat("white paint")
    olive = reb.mat_plain("Olive drab", (0.07, 0.08, 0.04), 0.7)
    case_m = reb.mat_surface("Hard case", [(0.0, (0.03, 0.032, 0.034)), (1.0, (0.075, 0.08, 0.085))], scale=8, rough=0.45, bump=0.1)
    foam = reb.mat_plain("Case foam", (0.03, 0.03, 0.035), 1.0)
    gauze = reb.mat_surface("Bloody gauze", [(0.0, (0.5, 0.48, 0.42)), (0.55, (0.45, 0.4, 0.35)), (0.7, (0.25, 0.02, 0.01)), (1.0, (0.12, 0.005, 0.004))], scale=18, bump=0.2)
    mk = (10.3, 12.1)
    kit.box("Medkit", white, (mk[0], mk[1], gz(*mk)), (0.5, 0.35, 0.14), rot=0.3)
    reb.prim("cube", "Medkit lid", white, (mk[0] + 0.05, mk[1] + 0.38, gz(*mk) + 0.012), (0.5, 0.35, 0.025), rot=(0, 0, 0.3))
    kit.text("Medkit cross", "+", mat("red paint"), (mk[0] + 0.05, mk[1] + 0.38, gz(*mk) + 0.03), size=0.22, rot=(0, 0, 0.3))
    for i in range(7):
        reb.cloth(f"Gauze {i}", gauze, (mk[0] - 0.5 + rng.uniform(-0.5, 0.5), mk[1] + rng.uniform(-0.3, 0.6), gz(*mk) + 0.015), (0.16, 0.1), rot=(0, 0, rng.uniform(0, 3)), cuts=6, lumps=0.015, seed=i)
    for i in range(6):
        reb.prim("cube", f"Wrapper {i}", white, (mk[0] + rng.uniform(-0.9, 0.8), mk[1] + rng.uniform(-0.4, 0.7), gz(*mk) + 0.003), (0.09, 0.06, 0.002), rot=(0, 0, rng.uniform(0, 3)))
    kit.splat("Where someone sat bleeding", mat("old blood"), (mk[0] - 0.6, mk[1] + 0.2, gz(*mk)), 0.35, seed=15, stretch=(1.3, 0.9))
    cases = [((12.4, 10.6), 0.2, False), ((13.3, 11.5), 1.1, True), ((14.0, 10.2), -0.4, False)]
    for i, ((x, y), r, opened) in enumerate(cases):
        kit.box(f"Hard case {i}", case_m, (x, y, gz(x, y)), (0.8, 0.5, 0.25), rot=r, bevel=0.02)
        if opened:
            reb.prim("cube", f"Case foam {i}", foam, (x, y, gz(x, y) + 0.252), (0.72, 0.42, 0.01), rot=(0, 0, r))
            reb.prim("cube", f"Case lid {i}", case_m, (x - 0.1, y + 0.42, gz(x, y) + 0.03), (0.8, 0.5, 0.06), rot=(0, 0, r))
            for j in range(3):
                reb.prim("cube", f"Empty cut-out {i}{j}", mat("black"), (x - 0.2 + j * 0.2, y, gz(x, y) + 0.258), (0.12, 0.3, 0.004), rot=(0, 0, r))
    kit.box("Case on end", case_m, (14.4, 12.3, gz(14.4, 12.3)), (0.5, 0.25, 0.8), rot=2.2, bevel=0.02)
    # The field radio, smashed: someone tried, and gave up.
    rx, ry = 7.3, 12.0
    kit.box("Field radio", olive, (rx, ry, gz(rx, ry)), (0.42, 0.28, 0.3), rot=-0.4, bevel=0.01)
    kit.rod("Radio aerial", mat("steel"), (rx + 0.12, ry - 0.05, gz(rx, ry) + 0.3), (rx + 0.65, ry - 0.5, gz(rx, ry) + 0.04), 0.006, 4)
    reb.prim("cube", "Radio handset", mat("black"), (rx - 0.4, ry + 0.2, gz(rx, ry) + 0.03), (0.2, 0.07, 0.05), rot=(0, 0, 1.0))
    kit.shards("Radio dial glass", (rx + 0.1, ry + 0.3, gz(rx, ry)), spread=0.3, count=8, seed=8)
    # A flare, burnt down to a stub, still sputtering red.
    fx, fy = 12.0, 13.1
    flare_m = reb.mat_emit("Flare", (1.0, 0.12, 0.05), 30)
    reb.prim("cyl", "Flare stub", reb.mat_plain("Flare paper", (0.4, 0.05, 0.03), 0.6), (fx, fy, gz(fx, fy) + 0.03), (0.04, 0.04, 0.18), rot=(math.pi / 2, 0, 0.7), segments=8)
    reb.prim("sphere", "Flare flame", flare_m, (fx + 0.07, fy + 0.07, gz(fx, fy) + 0.04), (0.05, 0.05, 0.05), segments=8)
    flare = reb.point("Flare light", (fx + 0.07, fy + 0.07, gz(fx, fy) + 0.25), 26, (1.0, 0.12, 0.06), 0.05)
    kit.splat("Flare ash", mat("black"), (fx, fy, gz(fx, fy)), 0.2, seed=16)
    # Their boot prints, out east to the valley path.
    for i in range(16):
        t = i / 15
        x = 11.6 + (X1 - 0.3 - 11.6) * t
        y = 9.9 + (8.1 - 9.9) * t + (0.13 if i % 2 else -0.13)
        kit.splat(f"Boot print {i}", mat("mud"), (x, y, gz(x, y)), 0.07, rot=(0, 0, -0.25), seed=30 + i, stretch=(1.5, 0.6), lumps=0.2)
    kit.drag_trail("Blood drips", mat("blood"), [W(-0.5, 1.7), (10.4, 10.6), (10.0, 11.8)], width=0.08, seed=17, height=gz)
    # Kevin's helmet, in the grass under his door.
    hx, hy = W(-1.75, 2.15)
    reb.prim("sphere", "Kevin's helmet", white, (hx, hy, gz(hx, hy) + 0.09), (0.27, 0.24, 0.22), rot=(0.5, 0.3, 0.8), segments=18)
    reb.prim("sphere", "Helmet visor", mat("black"), (hx + 0.045, hy + 0.045, gz(hx, hy) + 0.085), (0.22, 0.22, 0.13), rot=(0.5, 0.3, 0.8), segments=18)
    # The crowbar, in the grass by the cabin door.
    room.item("crowbar", (11.7, 9.35, gz(11.7, 9.35)))

    # ---- The wood, thick on three sides and green to the ground: big spruces with
    # their roots, young ones filling in under them, and whole trees back into the dark.
    eyes = [(16.3, 10.2, 10), (1.0, 1.3, 22), (3.0, 13.4, 10), (17.0, 15.0, 10), (15.5, 1.2, 10), (15.2, 12.8, 10), (23.7, 9.8, 14)]   # x, y, metres clear, squared

    def keep_out(x, y):
        return ((X0 - 1.2 < x < X1 + 0.9 and Y0 - 0.9 < y < Y1 + 0.9) or (Vector((x, y)) - MAST).length < 7.9 or math.hypot(x - 17.6, y - 3.0) < 2.2
                or (15.5 < x < 26.5 and 3.4 < y < 13.2) or (15.5 < x < 22 and y < 15.2 and y > 13) or any((x - ex) ** 2 + (y - ey) ** 2 < r for ex, ey, r in eyes))

    def no_tree(x, y):
        return keep_out(x, y) or open_side(x, y)
    near = (-9, -8, 30, 25)
    kit.forest(rng, height, lambda x, y: no_tree(x, y) or (6.0 < x < 17.5 and 14 < y < 18.8), near, count=120, spacing=1.7, tall=(13, 20), ferns=110, needles=700, dead=0.02)
    kit.spruce_stand(rng, height, no_tree, near, count=330, spacing=1.15, tall=(3, 9), kinds=8)
    kit.spruce_stand(rng, height, lambda x, y: no_tree(x, y) or (near[0] < x < near[2] and near[1] < y < near[3]), (-62, -58, 84, 76), count=1150, spacing=2.1, tall=(14, 23))

    # Down the open side: a few young ones on the lip, then the wood with its
    # crowns below her, so the valley shows over them.
    def lip(a, b):
        return lambda x, y: not open_side(x, y) or keep_out(x, y) or not a < 1.0 - x < b
    kit.spruce_stand(rng, height, lip(6, 15), (-14, -16, 1, 32), count=26, spacing=2.0, tall=(2, 3.6), kinds=4)
    kit.spruce_stand(rng, height, lip(13, 34), (-33, -34, 1, 50), count=300, spacing=1.8, tall=(4.5, 7.5), kinds=6)
    kit.spruce_stand(rng, height, lip(32, 84), (-83, -80, 1, 96), count=950, spacing=2.4, tall=(12, 18))

    def bare(x, y):
        """Where little grows: under her engine, on the path, in the ash."""
        a, b = own(x, y)
        return (a - 1.9) ** 2 + (b - 1.1) ** 2 < 0.5 or ashy(x, y) > 0.1
    kit.grass_ground(rng, (X0 - 1, Y0 - 1, X1 + 1, Y1 + 1), height, keep_out=bare, per_m2=17)
    kit.grass_ground(rng, (-8, -5, 24, 21), height, keep_out=lambda x, y: bare(x, y) or (X0 - 1 < x < X1 + 1 and Y0 - 1 < y < Y1 + 1), per_m2=20)
    kit.grass_ground(rng, (-26, -20, 40, 36), height, keep_out=lambda x, y: -8 < x < 24 and -5 < y < 21, per_m2=4)

    def turf(r):
        while True:
            x, y = r.uniform(X0 - 2, X1 + 2), r.uniform(Y0 - 2, Y1 + 2)
            if not bare(x, y):
                return x, y
    grass = kit.meadow(rng, 1500, turf, height)
    kit.meadow(rng, 260, lambda r: (r.uniform(X0 - 1, X1 + 1), r.uniform(Y0 - 1, Y1 + 1)), height, mat("dead grass"))
    # The lip of the shelf: granite standing through the grass, an old log.
    kit.rocks("Rocks", rng, [(0.9, 5.2, 0.8), (0.2, 6.3, 1.2), (1.2, 9.9, 0.6), (-0.4, 11.4, 1.3), (0.7, 12.6, 0.7), (-0.9, 2.8, 1.1), (0.8, 3.5, 0.45), (5.2, 14.9, 0.5), (16.5, 13.4, 1.0), (15.8, 14.2, 0.55), (17.9, 13.6, 0.6)], height, mat("rock"))
    log = kit.rough_log("Old log", (3.0, 1.35, 0.16), (8.6, 0.7, 0.2), 0.3, kit.spruce_bark("Spruce bark"), seed=8, stubs=9)
    reb.mask(log)
    v, f = [], []
    for x, y in ((3.4, 0.7), (5.1, 0.4), (7.0, 1.6), (9.2, 0.9), (1.5, 4.3), (1.4, 8.6), (1.7, 11.6), (4.2, 14.7), (7.4, 14.8), (12.6, 1.2)):
        reb.fern(rng, (x, y, height(x, y)), rng.uniform(0.45, 0.75), v, f)
    reb.mesh_object("Ferns in the clearing", v, f, mat("ferns"))

    # Matte needles: against the light their shine reads as frost.
    leaf = mat("needles").node_tree.nodes["Principled BSDF"]
    leaf.inputs["Roughness"].default_value, leaf.inputs["Specular IOR Level"].default_value = 0.85, 0.12

    # ---- Light: evening. The sun is low in the west and just under the cloud: it rakes in over
    # the lip, warm on her nose and on the wood behind; the rest is the cool light of the sky.
    sun = kit.time_light("dusk", sun_heading=236, sun_energy=4.8, sky=((0.56, 0.46, 0.46), (0.35, 0.4, 0.54), 1.45))
    sun.rotation_euler[0] = math.radians(90 - 11)
    sun.data.color = (1.0, 0.6, 0.34)
    bpy.context.view_layer.update()
    kit.overcast_sky(glow=(-1.0, 0.12), hour="dusk")

    def far_land(x, y, z):
        w = max(0.0, min(1.0, (150.0 - math.hypot(x - 9.0, y - 8.0)) / 80.0))
        return z + (height(x, y) - z) * w * w * (3 - 2 * w)
    # Degrees from due west and how high each crest stands there: spurs from
    # either side, low in the middle, so the valley opens where the cameras look.
    ranges = [
        {"at": 360, "depth": 240, "roll": 0.8, "rise": [(-120, -3), (-60, -3), (-34, -6), (-10, -15), (12, -20), (120, -20)]},
        {"at": 560, "depth": 340, "roll": 0.8, "rise": [(-120, -18), (6, -17), (26, -10), (48, -4), (90, -3), (120, -3)]},
        {"at": 1100, "depth": 500, "roll": 0.5, "rise": [(-120, -2.0), (-40, -1.8), (-12, -3.6), (8, -6.0), (28, -4.5), (60, -1.6), (120, -2)]},
        {"at": 2300, "depth": 1000, "roll": 0.7, "rise": [(-120, 0.2), (-20, -0.6), (10, -1.8), (45, 0.2), (120, 0)]},
        {"at": 4300, "depth": 1700, "roll": 1.0, "rise": 1.1},
        {"at": 7800, "depth": 2700, "roll": 1.2, "rise": 2.3},
        {"at": 13000, "depth": 3200, "roll": 1.2, "rise": 3.3},
    ]
    kit.backdrop((9.0, 8.0, 3.0), (-1.0, 0.0), spread=210, ranges=ranges, below=-110.0, near=80.0, forest_to=2100.0, trees=80000,
                 keep_out=lambda x, y: math.hypot(x - 9.0, y - 8.0) < 88, shape=far_land, mist=34.0, rng=random.Random(9))
    reb.spot("Sky fill", (17.0, 20.0, 13.0), (9.5, 7.5, 1.0), 2600, (0.6, 0.68, 0.95), 80, 1.0, 5.0)

    anim = kit.Anim(16)
    anim.swing(heli.rotor, axis=2, degrees=3)
    smoke(anim, heli.root.matrix_basis @ (huey.ENGINE + Vector((0.1, 0.05, 0.2))), count=26, rise=7.5, drift=(4.2, -2.4))
    anim.flicker(embers, ember_m, depth=0.35, dropouts=1)
    anim.flicker(flare, flare_m, depth=0.4, dropouts=1)
    anim.flicker(lamp, lamp_m, depth=0.4, dropouts=2)
    anim.sway(grass, amount=0.05)
    smoulder = burnt_swath(rng, m)
    smoke(anim, Vector((19.0, 11.0, 0.5)), count=14, rise=3.0, drift=(0.6, -0.2), seed=9, size=0.45)
    anim.flicker(smoulder, None, depth=0.45, dropouts=2)

    # ---- What the game needs.
    room.door("valley-path", (X_END - 0.6, WALK[1][1], X_END, WALK[1][3]), arrive=(18.9, 8.7), face=(-1, 0))
    for (ax0, ay0, ax1, ay1) in WALK:
        room.void((ax0, Y0, ax1, ay0))      # burnt trunks, deadfall
        room.void((ax0, ay1, ax1, Y1))
    room.check((8.0, 9.4, 9.5, 11.0), "Kevin. He's still belted into his seat.\nHe flew us out here. He stayed with it.")
    room.check((9.6, 8.4, 11.2, 9.9), "The cargo bay. Rope, a box of flares...\nThe crowbar's gone from its clips.")
    room.check((9.4, 11.4, 11.2, 12.9), "Someone patched themselves up here.\nThe medkit's empty. The gauze is soaked.")
    room.check((11.7, 9.9, 14.9, 12.2), "Our cases. Somebody took what they could carry.")
    room.check((6.5, 11.3, 8.1, 12.7), "The field radio. Someone's smashed it.\nOr dropped it, trying.")
    room.check((11.5, 7.0, 13.6, 8.4), "The engine blew out. The whole side of it's gone.\nAnd Kevin still put her down in one piece.")
    room.check((11.4, 12.5, 12.7, 13.8), "A flare, burnt down to nothing.\nThey were signalling. Nobody came.")
    room.check((14.9, 7.3, 16.4, 9.3), "Boot prints in the mud, heading east.\nThe others walked out.")
    room.check((18.9, WALK[1][1], 20.0, WALK[1][1] + 0.6), "A panel off our engine, folded round that trunk.\nIt came off in the air.")
    room.check((X1 + 0.2, WALK[0][3] - 0.6, 18.6, WALK[0][3]), "The trees are burnt black, all the way along.\nShe was throwing fire when we came over.")
    room.export(anim, samples=128)


build()
