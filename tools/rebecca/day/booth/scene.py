"""The operator's booth at the gondola's upper station, morning.

What it tells: Hal ran the gondola. Something went wrong before dawn and he
chalked it up as it happened, the way he was trained: the power went at
4:50, the drive cog sheared, a fuse blew. Then something came at the
window. He was bitten: he dressed his own hand from the first aid box and
the bloody gauze is on the floor, and his blood drips from the desk to the
door, where his hand is on the frame. His coffee went over, his chair went
over, the phone was dropped and left hanging. He took the key with him.
The poster by the door still sells the view, but someone has scratched the
eyes out of the smiling family on it.

Metres: the floor is x 1.0-4.2, y 1.0-3.6, 2.4 high. The door is in the
south wall at x 2.6-3.5, out onto the platform. The control desk runs under
the big west window, which looks out over the platform to the car. Where
she saves: his typewriter on a stand against the north wall, at the
desk's end under camera 1, so only camera 0 shows it; and a footlocker
item box along the east wall under the phone, in the corner under camera
0, so only camera 1 shows it.

Moving: the phone's handset turning on its cord; the strip light dipping
now and then, as tired tubes do; the heater's glow.

State "gondola-runs" (Hal's key, day/events.ts): the key in the switch, the
drive's lamps along the desk lit, the warning beacon in the corner, and
the car lit out on the platform, played as it happens through camera 0;
then the beacon flashes in the room's loop.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reb  # noqa: E402
import kit  # noqa: E402
import bpy  # noqa: E402
from kit import mat  # noqa: E402
from mathutils import Vector  # noqa: E402

X0, X1, Y0, Y1, H = 1.0, 4.2, 1.0, 3.6, 2.4
DOOR = (2.6, 3.5)
WINDOW = (1.35, 3.25, 1.0, 1.95)   # y0, y1, z0, z1 in the west wall


def build():
    rng = random.Random(41)
    reb.clear_scene()
    room = kit.Room(bounds=(X0, Y0, X1, Y1), inside=True)
    room.ground("lino")
    room.camera((4.05, 3.45, 2.25), (1.6, 1.6, 0.6), 200, "high over the door: the desk under the holed window, the tipped chair, the duty board")
    room.camera((1.15, 1.15, 2.25), (3.6, 3.3, 0.6), 200, "high in the north-west corner: the fuse box, the phone, the poster, the blood to the door")

    panel = kit.boards("Panelling", (0.2, 0.22, 0.17), width=0.16, grime=0.7)
    wainscot = kit.boards("Wainscot", (0.13, 0.09, 0.06), width=0.1, grime=0.6)
    lino = reb.mat_surface("Lino", [(0.0, (0.05, 0.04, 0.03)), (0.5, (0.13, 0.1, 0.06)), (1.0, (0.08, 0.06, 0.04))], scale=4, rough=0.45, bump=0.25)
    console = reb.mat_surface("Console grey", [(0.0, (0.12, 0.13, 0.12)), (0.7, (0.22, 0.23, 0.21)), (1.0, (0.16, 0.1, 0.06))], scale=7, rough=0.45, bump=0.15)
    chalkboard = reb.mat_surface("Chalkboard", [(0.0, (0.04, 0.06, 0.05)), (1.0, (0.1, 0.12, 0.1))], scale=6, rough=0.9, bump=0.05)
    chalk = reb.mat_plain("Chalk", (0.62, 0.62, 0.58), 0.95)
    coffee = reb.mat_plain("Coffee", (0.05, 0.025, 0.01), 0.1)
    frame_m = reb.mat_wood("Frame", (0.18, 0.12, 0.07))
    red = mat("red paint")
    yellow = mat("yellow paint")
    gauze = reb.mat_surface("Bloody gauze", [(0.0, (0.5, 0.48, 0.42)), (0.55, (0.45, 0.4, 0.35)), (0.7, (0.25, 0.02, 0.01)), (1.0, (0.12, 0.005, 0.004))], scale=18, bump=0.2)

    # ---- The shell: panelled walls over a dark wainscot, the door and the window cut, lino, a boarded ceiling on beams.
    kit.walls(X0, Y0, X1, Y1, H, panel, openings=[
        ("s", DOOR[0], DOOR[1], 0.0, 2.05),
        ("w", WINDOW[0], WINDOW[1], WINDOW[2], WINDOW[3]),
    ], floor=lino, ceiling=kit.boards("Ceiling boards", (0.16, 0.13, 0.09), width=0.12))
    for side, at, size in (("n", (2.6, Y0 + 0.01, 0.45), (3.4, 0.02, 0.9)), ("e", (X1 - 0.01, 2.3, 0.45), (0.02, 2.8, 0.9))):
        reb.prim("cube", "Wainscot", wainscot, at, size)
    reb.prim("cube", "Wainscot", wainscot, ((X0 + DOOR[0]) / 2, Y1 - 0.01, 0.45), (DOOR[0] - X0, 0.02, 0.9))
    reb.prim("cube", "Wainscot", wainscot, ((X1 + DOOR[1]) / 2, Y1 - 0.01, 0.45), (X1 - DOOR[1], 0.02, 0.9))
    for x in (1.7, 2.6, 3.5):
        reb.prim("cube", "Ceiling beam", frame_m, (x, (Y0 + Y1) / 2, H - 0.06), (0.1, Y1 - Y0 + 0.2, 0.12))
    # Conduit along the top of the east wall to the fuse box, and down.
    kit.rod("Conduit", mat("rust"), (X1 - 0.03, Y0 + 0.05, 2.15), (X1 - 0.03, Y1 - 0.05, 2.15), 0.018)
    kit.rod("Conduit drop", mat("rust"), (X1 - 0.03, 1.65, 2.15), (X1 - 0.03, 1.65, 1.78), 0.018)
    # Damp: a water stain spreading down from the ceiling's corner.
    kit.splat("Damp", reb.mat_plain("Damp", (0.06, 0.06, 0.04), 0.9), (X1 - 0.008, 1.3, 2.05), 0.35, rot=(0, math.pi / 2, 0), seed=31, stretch=(1.6, 1.0), lumps=0.5)
    # The door swung out against the outside wall, and its frame.
    reb.prim("cube", "Door", mat("green paint"), (DOOR[1] + 0.45, Y1 + 0.16, 1.02), (0.9, 0.05, 2.04))
    for x in (DOOR[0] - 0.04, DOOR[1] + 0.04):
        reb.prim("cube", "Door frame", frame_m, (x, Y1 - 0.02, 1.03), (0.07, 0.09, 2.06))
    reb.prim("cube", "Door head", frame_m, ((DOOR[0] + DOOR[1]) / 2, Y1 - 0.02, 2.08), (DOOR[1] - DOOR[0] + 0.14, 0.09, 0.07))
    # His hand on the frame, and where it slid down.
    kit.splat("Handprint", mat("old blood"), (DOOR[0] - 0.08, Y1 - 0.07, 1.22), 0.06, rot=(math.pi / 2, 0, 0), seed=3, lumps=0.5)
    reb.prim("cube", "Smear", mat("old blood"), (DOOR[0] - 0.08, Y1 - 0.068, 0.97), (0.045, 0.004, 0.45), rot=(0, 0.06, 0))
    # Window glass, holed from outside: a real hole knocked through the
    # pane, the daylight and the platform seen through it, a star of cracks
    # round it and rings of them where the glass bent before it broke.
    hub = Vector((X0 - 0.06, 1.85, 1.55))
    crng = random.Random(9)   # its own, so the rest of the room lies as it did
    for _ in range(11):       # the draws the old cracks took from rng
        rng.uniform(-0.2, 0.2), rng.uniform(0.15, 0.42)
    hole = []
    for i in range(16):
        a = 2 * math.pi * i / 16 + crng.uniform(-0.12, 0.12)
        r = 0.075 * (crng.uniform(0.55, 1.0) if i % 2 else crng.uniform(1.0, 1.45))
        hole.append((math.cos(a) * r, math.sin(a) * r))
    hv = [(hub.x - 0.08, hub.y + dy, hub.z + dz) for dy, dz in hole] + [(hub.x + 0.08, hub.y + dy, hub.z + dz) for dy, dz in hole]
    hf = [tuple(range(15, -1, -1)), tuple(range(16, 32))] + [(i, (i + 1) % 16, 16 + (i + 1) % 16, 16 + i) for i in range(16)]
    cutter = reb.mesh_object("Hole cutter", hv, hf, None, smooth=False)
    cutter.hide_render = True
    # Window glass, not a refracting block: the view goes straight through
    # it, a little dimmed, with a faint sheen of the room on top.
    glass, nodes, links, shine = reb.nodes_material("Window glass")
    shine.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1)
    shine.inputs["Roughness"].default_value = 0.12
    clear = nodes.new("ShaderNodeBsdfTransparent")
    clear.inputs["Color"].default_value = (0.72, 0.76, 0.72, 1)
    both = nodes.new("ShaderNodeAddShader")
    links.new(clear.outputs[0], both.inputs[0])
    links.new(shine.outputs[0], both.inputs[1])
    links.new(both.outputs[0], nodes["Material Output"].inputs["Surface"])
    for i, (y0, y1) in enumerate(((WINDOW[0], 2.28), (2.32, WINDOW[1]))):
        pane = reb.prim("cube", f"Window pane {i}", glass, (X0 - 0.06, (y0 + y1) / 2, (WINDOW[2] + WINDOW[3]) / 2), (0.01, y1 - y0, WINDOW[3] - WINDOW[2]))
        if i == 0:
            cut = pane.modifiers.new("Hole", "BOOLEAN")
            cut.operation, cut.object, cut.solver = "DIFFERENCE", cutter, "EXACT"
            bpy.context.view_layer.objects.active = pane
            bpy.ops.object.modifier_apply(modifier="Hole")
    bpy.data.objects.remove(cutter)
    reb.prim("cube", "Window mullion", frame_m, (X0 - 0.06, 2.3, (WINDOW[2] + WINDOW[3]) / 2), (0.05, 0.05, WINDOW[3] - WINDOW[2]))
    reb.prim("cube", "Window sill", frame_m, (X0 - 0.02, 2.3, WINDOW[2] - 0.02), (0.14, WINDOW[1] - WINDOW[0] + 0.1, 0.04))
    crack_m = reb.mat_plain("Crack", (0.16, 0.18, 0.17), 0.3)   # the split edges, dark against the light outside
    face = hub + Vector((0.008, 0, 0))   # just on the room's side of the glass
    # The crushed glass round the hole, gone white, its outer edge ragged.
    cv, cf = [], []
    for i in range(16):
        dy, dz = hole[i]
        out = 1 + 0.45 * crng.uniform(0.6, 1.4)
        cv += [(face.x, face.y + dy, face.z + dz), (face.x, face.y + dy * out, face.z + dz * out)]
    for i in range(16):
        j = (i + 1) % 16
        cf.append((2 * i, 2 * j, 2 * j + 1, 2 * i + 1))
    reb.mesh_object("Crushed glass", cv, cf, reb.mat_plain("Crushed glass", (0.7, 0.73, 0.72), 0.4), smooth=False)
    for i in range(11):
        a = 2 * math.pi * i / 11 + crng.uniform(-0.2, 0.2)
        d = Vector((0, math.cos(a), math.sin(a)))
        start = face + d * 0.12
        end = face + d * crng.uniform(0.22, 0.42)
        bend = Vector((0, -d.z, d.y)) * crng.uniform(-0.03, 0.03)
        kit.rod("Crack", crack_m, start, (start + end) / 2 + bend, 0.0035, 4)
        kit.rod("Crack", crack_m, (start + end) / 2 + bend, end, 0.003, 4)
    for ring_r in (0.15, 0.24):
        for i in range(11):
            if crng.random() < 0.35:
                continue
            a0 = 2 * math.pi * i / 11 + crng.uniform(-0.1, 0.1)
            a1 = a0 + 2 * math.pi / 11 * crng.uniform(0.6, 1.0)
            p0 = face + Vector((0, math.cos(a0), math.sin(a0))) * ring_r * crng.uniform(0.9, 1.1)
            p1 = face + Vector((0, math.cos(a1), math.sin(a1))) * ring_r * crng.uniform(0.9, 1.1)
            kit.rod("Ring crack", crack_m, p0, p1, 0.003, 4)
    kit.shards("Glass on the desk", (X0 + 0.25, 1.9, 0.93), spread=0.4, count=18, seed=4)
    kit.shards("Glass on the floor", (X0 + 0.75, 1.9, 0.0), spread=0.5, count=12, seed=6)
    # Outside the window: the platform's edge and the morning beyond.
    reb.prim("cube", "Outside, platform", mat("concrete"), (X0 - 3.0, 2.3, -0.05), (5.0, 8.0, 0.1))
    reb.prim("cube", "Outside, rail", mat("rust"), (X0 - 3.5, 2.3, 1.0), (0.06, 8.0, 0.06))
    reb.prim("cube", "Outside, gondola", mat("red paint"), (X0 - 4.5, 3.4, 1.6), (2.2, 1.8, 1.8), bevel=0.2)
    car_lamp = reb.prim("cube", "Outside, gondola lit", reb.mat_emit("Car lamp", (1.0, 0.8, 0.5), 6), (X0 - 3.38, 3.4, 1.9), (0.02, 1.4, 0.55))
    # Out of the door: the platform's concrete, its rail, the bullwheel's housing.
    reb.prim("cube", "Outside, platform south", mat("concrete"), (2.0, Y1 + 4.0, -0.05), (12.0, 8.0, 0.1))
    reb.prim("cube", "Outside, rail south", mat("rust"), (2.0, Y1 + 5.5, 1.0), (12.0, 0.06, 0.06))
    reb.prim("cube", "Outside, wheel house", mat("tin"), (1.2, Y1 + 3.5, 1.6), (2.4, 1.6, 3.2))

    # ---- The control desk under the window: dials, levers, the empty key switch, the stop button.
    desk = reb.prim("cube", "Control desk", console, (X0 + 0.32, 2.3, 0.45), (0.6, 2.1, 0.9), bevel=0.01)
    reb.mask(reb.wall(desk))
    reb.prim("cube", "Desk slope", console, (X0 + 0.32, 2.3, 0.94), (0.62, 2.12, 0.06), rot=(0, -0.25, 0))
    for i, y in enumerate((1.6, 1.85, 2.1, 2.35)):
        reb.prim("cyl", f"Gauge {i}", reb.mat_plain("Gauge face", (0.5, 0.48, 0.4), 0.4), (X0 + 0.35, y, 1.02), (0.11, 0.11, 0.02), rot=(0, -0.25 + math.pi / 2, 0), segments=16)
        reb.prim("cube", f"Needle {i}", mat("black"), (X0 + 0.34, y, 1.03), (0.005, 0.045, 0.003), rot=(rng.uniform(-1.2, -0.2), 0, 0))
    for i, y in enumerate((2.75, 2.9, 3.05)):
        reb.prim("cyl", f"Lever {i}", mat("steel"), (X0 + 0.42, y, 1.06), (0.025, 0.025, 0.22), rot=(0, -0.6 if i != 1 else 0.4, 0))
        reb.prim("sphere", f"Lever knob {i}", mat("black"), (X0 + 0.42 + (0.06 if i != 1 else -0.04), y, 1.16), (0.05, 0.05, 0.05))
    reb.prim("cyl", "Stop button", red, (X0 + 0.42, 3.22, 1.0), (0.09, 0.09, 0.05), segments=16)
    reb.prim("cyl", "Stop collar", yellow, (X0 + 0.42, 3.22, 0.98), (0.14, 0.14, 0.02), segments=16)
    reb.prim("cyl", "Key switch", mat("steel"), (X0 + 0.42, 1.35, 1.0), (0.06, 0.06, 0.03), segments=12)
    reb.prim("cube", "Empty keyway", mat("black"), (X0 + 0.42, 1.35, 1.016), (0.012, 0.03, 0.005))
    # Once Hal's key turns: the key in the switch, the drive's lamps lighting
    # along the desk one by one, and out of the window the car's lamp on.
    key = [reb.prim("cube", "Hal's key", mat("steel"), (X0 + 0.42, 1.35, 1.05), (0.012, 0.05, 0.07), rot=(0, -0.25, 0.5)),
           reb.prim("cube", "Hal's key tag", red, (X0 + 0.44, 1.37, 0.98), (0.01, 0.05, 0.08), rot=(0, -0.25, 0.3))]
    lamps = [reb.prim("cyl", f"Drive lamp {i}", reb.mat_emit(f"Drive lamp {i}", rgb, 12), (X0 + 0.5, y, 0.93), (0.07, 0.07, 0.03), rot=(0, -0.25 + math.pi / 2, 0), segments=12)
             for i, (y, rgb) in enumerate(((1.6, (0.2, 1.0, 0.3)), (1.85, (0.2, 1.0, 0.3)), (2.1, (1.0, 0.6, 0.1)), (2.35, (0.2, 1.0, 0.3))))]
    # The radio, a clipboard of run sheets, his coffee over, a photo propped against the glass.
    reb.prim("cube", "Radio", reb.mat_plain("Radio olive", (0.07, 0.08, 0.05), 0.5), (X0 + 0.3, 1.45, 1.06), (0.3, 0.22, 0.16), rot=(0, 0, 0.1), bevel=0.01)
    reb.prim("cyl", "Radio dial", mat("steel"), (X0 + 0.46, 1.45, 1.08), (0.05, 0.05, 0.01), rot=(0, math.pi / 2, 0), segments=12)
    reb.prim("cube", "Clipboard", frame_m, (X0 + 0.28, 2.0, 0.97), (0.25, 0.33, 0.01), rot=(0, -0.25, 0.15))
    reb.prim("cube", "Run sheet", mat("paper"), (X0 + 0.28, 2.0, 0.978), (0.22, 0.29, 0.002), rot=(0, -0.25, 0.15))
    reb.prim("cyl", "Mug", reb.mat_plain("Mug enamel", (0.55, 0.58, 0.6), 0.35), (X0 + 0.28, 2.6, 0.97), (0.09, 0.09, 0.1), rot=(math.pi / 2, 0, 0.8), segments=14)
    kit.splat("Coffee", coffee, (X0 + 0.32, 2.72, 0.965), 0.13, seed=8, stretch=(0.8, 1.6))
    reb.prim("cube", "Photo", reb.mat_plain("Photo", (0.55, 0.5, 0.42), 0.5), (X0 + 0.08, 2.48, 1.05), (0.01, 0.12, 0.09), rot=(0, 0.2, 0))
    reb.prim("cyl", "Thermos", mat("green paint"), (2.1, 2.9, 0.05), (0.1, 0.1, 0.3), rot=(math.pi / 2, 0, 1.2), segments=14)
    kit.papers("Sheets on the floor", (2.0, 2.3, 0.0), spread=0.7, count=6, seed=5)
    kit.chair("Operator's chair", reb.mat_wood("Chair", (0.25, 0.17, 0.1)), (1.95, 1.9, 0.0), rot=math.pi, tipped=True)
    # He dressed his own bite: wrappers, bloody gauze, the drips from the desk to the door.
    for i in range(5):
        reb.cloth(f"Gauze {i}", gauze, (2.25 + rng.uniform(-0.3, 0.3), 2.65 + rng.uniform(-0.2, 0.2), 0.012), (0.14, 0.09), rot=(0, 0, rng.uniform(0, 3)), cuts=8, lumps=0.015, seed=i)
    for i in range(4):
        reb.prim("cube", f"Wrapper {i}", mat("white paint"), (2.5 + rng.uniform(-0.4, 0.4), 2.3 + rng.uniform(-0.3, 0.3), 0.002), (0.08, 0.06, 0.002), rot=(0, 0, rng.uniform(0, 3)))
    # Hours old and soaked into the lino: dark and matte, patchy where it
    # dried, the floor showing through at the edges.
    soaked = reb.mat_surface("Soaked blood", [(0.0, (0.028, 0.006, 0.004)), (0.55, (0.058, 0.012, 0.007)), (1.0, (0.09, 0.02, 0.011))], scale=18, rough=0.95, bump=0.05)
    nodes, links = soaked.node_tree.nodes, soaked.node_tree.links
    coords = nodes.new("ShaderNodeTexCoord")
    patches = nodes.new("ShaderNodeTexNoise")
    patches.inputs["Scale"].default_value = 9
    links.new(coords.outputs["Object"], patches.inputs["Vector"])
    alpha = nodes.new("ShaderNodeMapRange")
    alpha.inputs["From Min"].default_value, alpha.inputs["From Max"].default_value = 0.35, 0.65
    alpha.inputs["To Min"].default_value, alpha.inputs["To Max"].default_value = 0.4, 0.88
    links.new(patches.outputs["Fac"], alpha.inputs["Value"])
    links.new(alpha.outputs["Result"], nodes["Principled BSDF"].inputs["Alpha"])
    for i in range(12):
        t = i / 11
        x = 1.75 + (DOOR[0] + 0.2 - 1.75) * t + rng.uniform(-0.08, 0.08)
        y = 2.3 + (Y1 - 0.15 - 2.3) * t + rng.uniform(-0.08, 0.08)
        kit.splat(f"Drip {i}", soaked, (x, y, 0.0), rng.uniform(0.025, 0.05), seed=40 + i, lumps=0.4)
    kit.splat("Pool by the desk", soaked, (1.8, 2.35, 0.0), 0.22, seed=13, stretch=(1.3, 1.0))

    # ---- North wall: the duty board, chalked through the night.
    reb.prim("cube", "Board frame", frame_m, (3.55, Y0 + 0.012, 1.5), (1.16, 0.02, 0.86))
    reb.prim("cube", "Duty board", chalkboard, (3.55, Y0 + 0.03, 1.5), (1.1, 0.02, 0.8))
    for i, line in enumerate(("POWER OFF 4.50", "DRIVE COG SHEARED", "F3 BLOWN", "HAL HAS KEY")):
        kit.text(f"Chalk {i}", line, chalk, (3.55, Y0 + 0.042, 1.76 - i * 0.16), size=0.1, rot=(math.pi / 2, 0, math.pi))
    kit.rod("Underline", chalk, (3.2, Y0 + 0.043, 1.22), (3.9, Y0 + 0.043, 1.21), 0.006, 4)
    kit.rod("Underline", chalk, (3.22, Y0 + 0.043, 1.19), (3.88, Y0 + 0.043, 1.185), 0.006, 4)
    reb.prim("cube", "Chalk ledge", frame_m, (3.55, Y0 + 0.07, 1.08), (1.1, 0.08, 0.03))
    # Notices pinned up: the timetable, a safety sheet, a curling list of names.
    for i, (x, z) in enumerate(((1.45, 1.65), (1.8, 1.55), (2.25, 1.7))):
        reb.prim("cube", f"Notice {i}", mat("old paper") if i % 2 else mat("paper"), (x, Y0 + 0.025, z), (0.24, 0.006, 0.32), rot=(rng.uniform(-0.05, 0.05), 0, 0))
    # The fuse box on the east wall, open, one fuse black, soot up the wall.
    reb.prim("cube", "Fuse box", mat("steel"), (X1 - 0.06, 1.65, 1.5), (0.1, 0.45, 0.55))
    reb.prim("cube", "Fuse box door", mat("steel"), (X1 - 0.25, 1.45, 1.5), (0.02, 0.45, 0.55), rot=(0, 0, 1.2))
    for i in range(4):
        reb.prim("cyl", f"Fuse {i}", mat("white paint") if i != 2 else mat("black"), (X1 - 0.12, 1.5 + i * 0.1, 1.55), (0.03, 0.03, 0.09), segments=8)
    kit.splat("Soot", mat("black"), (X1 - 0.005, 1.68, 1.85), 0.16, rot=(0, math.pi / 2, 0), seed=12, stretch=(1.5, 0.7))
    # The wall phone, its handset hanging on the cord.
    reb.prim("cube", "Wall phone", mat("black"), (X1 - 0.05, 2.7, 1.45), (0.08, 0.18, 0.25), bevel=0.02)
    pivot = reb.prim("sphere", "Cord pivot", mat("black"), (X1 - 0.1, 2.7, 1.33), (0.02, 0.02, 0.02))
    handset = reb.prim("cube", "Handset", mat("black"), (0, 0, -0.4), (0.05, 0.05, 0.2), bevel=0.015)
    cord = kit.rod("Phone cord", mat("black"), (0, 0, 0), (0, 0, -0.3), 0.006, 6)
    handset.parent = pivot
    cord.parent = pivot
    # The poster: the view he sold, the family with their eyes scratched out.
    reb.prim("cube", "Poster", reb.mat_plain("Poster sky", (0.25, 0.38, 0.5), 0.8), (X1 - 0.02, 3.15, 1.45), (0.01, 0.55, 0.75))
    reb.prim("cube", "Poster mountains", reb.mat_plain("Poster green", (0.12, 0.25, 0.12), 0.8), (X1 - 0.026, 3.15, 1.22), (0.01, 0.55, 0.3))
    kit.text("Poster title", "ARKLAY SKYWAY", mat("white paint"), (X1 - 0.03, 3.15, 1.72), size=0.06, rot=(math.pi / 2, 0, -math.pi / 2))
    for j, y in enumerate((3.02, 3.16, 3.3)):
        reb.prim("sphere", f"Poster face {j}", reb.mat_plain("Poster face", (0.6, 0.45, 0.35), 0.8), (X1 - 0.03, y, 1.4), (0.02, 0.07, 0.08))
        kit.rod(f"Scratched eyes {j}", mat("white paint"), (X1 - 0.04, y - 0.035, 1.425), (X1 - 0.04, y + 0.035, 1.415), 0.005, 4)
    # His hook by the door, empty but for the cap he left.
    reb.prim("cube", "Coat hooks", frame_m, (1.9, Y1 - 0.02, 1.7), (0.6, 0.03, 0.08))
    reb.prim("sphere", "Cap", reb.mat_plain("Cap", (0.3, 0.07, 0.04), 0.9), (1.75, Y1 - 0.08, 1.62), (0.18, 0.15, 0.08))
    # A heater by the desk, still on, the first aid box open and empty.
    heater = reb.prim("cube", "Heater", mat("rust"), (1.55, 3.3, 0.25), (0.35, 0.18, 0.5), bevel=0.02)
    reb.mask(reb.wall(heater))
    coil_m = reb.mat_emit("Heater coil", (1.0, 0.3, 0.05), 6)
    for i in range(3):
        reb.prim("cyl", f"Coil {i}", coil_m, (1.55, 3.2, 0.15 + i * 0.12), (0.02, 0.02, 0.28), rot=(0, math.pi / 2, 0), segments=8)
    reb.prim("cube", "First aid box", mat("white paint"), (X1 - 0.08, 2.15, 1.2), (0.1, 0.3, 0.25))
    reb.prim("cube", "First aid lid", mat("white paint"), (X1 - 0.2, 2.0, 1.2), (0.02, 0.3, 0.25), rot=(0, 0, 0.9))
    kit.text("Cross", "+", mat("red paint"), (X1 - 0.135, 2.15, 1.2), size=0.12, rot=(math.pi / 2, 0, -math.pi / 2))
    for i in range(7):
        x = 3.05 + rng.uniform(-0.1, 0.1)
        y = 3.4 - i * 0.32
        kit.splat(f"Bootprint {i}", mat("mud"), (x + (0.12 if i % 2 else -0.12), y, 0.0), 0.06, seed=20 + i, stretch=(0.6, 1.4), lumps=0.2)
    kit.web("Web", (X1 - 0.02, Y0 + 0.02, H - 0.02), 0.3, (-1, 1))

    # ---- Where she saves. Each camera sees one of them whole and the other
    # not at all, so neither is cut off at a frame's edge: his typewriter on
    # a low stand against the north wall at the desk's end, under camera 1,
    # the day's log half typed; a footlocker item box along the east wall
    # under the phone, in the corner under camera 0.
    stand = kit.table("Typing stand", frame_m, (1.82, Y0 + 0.15, 0.0), size=(0.44, 0.3, 0.62))
    reb.mask(reb.wall(stand))
    reb.mask(kit.typewriter("His typewriter", (1.82, Y0 + 0.17, 0.62)))
    box_lid = kit.item_box("Item box", (X1 - 0.28, 2.85), (-1, 0), scale=0.65)

    # ---- Light: low morning sun through the window and the door, the strip light failing.
    kit.time_light("morning", sun_heading=290, sun_energy=2.5)
    reb.spot("Daylight through the window", (X0 - 2.5, 2.0, 2.2), (2.6, 2.5, 0.0), 650, (1.0, 0.86, 0.66), 50, 0.6, 0.2)
    reb.spot("Daylight through the door", (3.05, Y1 + 2.5, 2.0), (3.05, 2.4, 0.0), 160, (0.8, 0.86, 1.0), 40, 0.8, 0.4)
    # Out of the window and the door: the valley under the overcast, its
    # ranges and their forest, so the glass is looked through, not into.
    kit.overcast_sky(glow=(-1.0, -0.3))
    kit.backdrop((X0, 2.3, 1.6), toward=(-1.0, 0.2), spread=220, below=-60.0, near=20.0, forest_to=1500.0, trees=30000, mist=30.0, rng=random.Random(12))
    tube_m = reb.mat_emit("Strip light", (0.75, 0.95, 0.85), 10)
    reb.prim("cyl", "Strip light", tube_m, (3.0, 2.3, H - 0.16), (0.04, 0.04, 1.2), rot=(0, math.pi / 2, 0), segments=10)
    strip = reb.point("Strip light glow", (3.0, 2.3, H - 0.24), 14, (0.75, 0.95, 0.85), 0.4)
    heat = reb.point("Heater glow", (1.55, 3.1, 0.3), 3.0, (1.0, 0.3, 0.06), 0.1)

    # A 6.4 second loop: the tube holds steady, then sags once for a fifth
    # of a second and comes back. The handset and the beacon keep their 1.6
    # second beat.
    anim = kit.Anim(64)

    def tube(k):
        level = {40: 0.45, 41: 0.8}.get(k, 1.0)
        strip.data.energy = 14 * level
        reb.emit_strength(tube_m, 10 * level)
    anim.custom(tube)
    anim.flicker(heat, coil_m, depth=0.15, dropouts=0)

    def turn(k):
        a = anim.phase(k, 4)
        pivot.rotation_euler = (0.12 * math.sin(a), 0.05 * math.cos(a), 0.6 * math.sin(a))
    anim.custom(turn)

    # The drive's warning beacon, high in the corner over the desk: it
    # flashes while the drive runs, and lights the walls round it, over her
    # head where she stands at the key switch.
    beacon_m = reb.mat_emit("Beacon", (1.0, 0.45, 0.05), 30)
    beacon = [reb.prim("cyl", "Beacon base", mat("black"), (X0 + 0.12, Y0 + 0.12, 2.12), (0.12, 0.12, 0.04), segments=12),
              reb.prim("sphere", "Beacon dome", beacon_m, (X0 + 0.12, Y0 + 0.12, 2.2), (0.11, 0.11, 0.12), segments=12)]
    beacon_glow = reb.point("Beacon glow", (X0 + 0.3, Y0 + 0.3, 2.15), 25, (1.0, 0.45, 0.05), 0.1)

    def key_turned(t):
        """t 0: the switch empty; then the key in, the drive's lamps lighting
        one by one, the beacon from half way, and last the car's lamp out on
        the platform."""
        t = float(t)
        for ob in key:
            ob.hide_render = t <= 0
        for i, ob in enumerate(lamps):
            ob.hide_render = t < (i + 1) / 5
        for ob in beacon + [beacon_glow]:
            ob.hide_render = t < 0.5
        car_lamp.hide_render = t < 1

    def flashing(k):
        """The beacon's turning lamp, twice round a loop."""
        f = 0.5 + 0.5 * math.cos(anim.phase(k, 8))
        beacon_glow.data.energy = 25 * (0.15 + 0.85 * f)
        beacon_m.node_tree.nodes["Emission"].inputs["Strength"].default_value = 30 * (0.2 + 0.8 * f)
    key_turned(0)
    room.state("gondola-runs", key_turned, motion=(6, 4), cameras=[0], loop=flashing)

    # ---- What the game needs.
    room.door("platform", (DOOR[0], Y1 - 0.4, DOOR[1], Y1), arrive=(3.05, 2.9), face=(0, -1))
    room.check((3.0, Y0, 4.1, Y0 + 0.7), "The duty board, in chalk. POWER OFF 4.50. DRIVE COG SHEARED. F3 BLOWN.\nAt the bottom, underlined twice: HAL HAS KEY.")
    room.spot("gondola-runs", (X0, 1.1, X0 + 0.9, 1.6))  # day/events.ts says what she sees and does here
    room.check((X0, 2.4, X0 + 0.9, 2.9), "His coffee went over.\nA photo of a girl with a fish, propped against the glass.")
    room.check((1.9, 2.4, 2.7, 3.0), "Gauze, soaked through. He dressed something in a hurry.\nA bite, by the look of the first aid box. Everything in it is gone.")
    # The phone and the poster hang over the item box: their zones reach out
    # past its front, either side of the box's own, where her action probe lands.
    room.spot("fit-fuse", (X1 - 1.0, 1.3, X1, 1.95))  # day/events.ts says what she sees and does here
    room.check((X1 - 1.0, 1.97, X1, 2.6), "The handset is hanging off the hook. The line's dead.")
    room.check((X1 - 0.7, 3.02, X1, 3.45), "ARKLAY SKYWAY. See the valley the way the eagles do.\nSomeone has scratched out the family's eyes.")
    room.check((DOOR[0] - 0.5, Y1 - 0.6, DOOR[0], Y1), "A handprint in blood on the door frame. It's still tacky.")
    room.save_room(typewriter=(1.92, Y0, 2.4, 1.8), box=(X1 - 1.0, 2.62, X1, 3.0), lid=box_lid)
    room.export(anim)


build()
