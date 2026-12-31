"""Render key art from a day room's own scene, with Rebecca standing in it.

  blender -b --factory-startup --python hero.py -- <shots.json> <out dir>

Runs the scene.py beside it untouched, but swaps reb.export for the shots
listed in shots.json, so nothing the game uses is written. A shot:

  {"name": "ridge-wide", "eye": [x, y, z], "look": [x, y, z], "lens": 24,
   "size": [1920, 1080], "samples": 256,
   "her": {"at": [x, y], "face": [x, y], "pose": "w1:0"}}

Positions are Blender metres in the scene. "camera": N takes the room's own
camera N instead of eye, look and lens. model/ (press/model.ts) is Rebecca.
"""
import json
import math
import os
import runpy
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
import reb  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
with open(args[0]) as f:
    SHOTS = json.load(f)
OUT = args[1]
MODEL = os.path.join(HERE, "model")
# Game (x, y down, z) to Blender (x, z, -y).
AXES = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))
HAND = 14


def skin():
    m = bpy.data.materials.new("Rebecca")
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.85
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.join(MODEL, "texture.png"))
    tex.interpolation = "Linear"
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def stand(her, material):
    """Her model's parts, posed, on the ground at her["at"], facing her["face"]."""
    with open(os.path.join(MODEL, "model.json")) as f:
        model = json.load(f)
    joints = model["poses"][her.get("pose", "w1:0")]
    scale = 1.0 / reb.UNITS
    parts = [o for o in model["objects"] if o["joint"] is not None and o["joint"] != HAND] + model["gun"]
    at = Vector((her["at"][0], her["at"][1], 50.0))
    to = Vector(her["face"]) - Vector(her["at"])
    turn = Matrix.Rotation(math.atan2(to.y, to.x), 4, "Z")
    deps = bpy.context.evaluated_depsgraph_get()
    z = her.get("z")
    if z is None:
        hit, where, *_ = bpy.context.scene.ray_cast(deps, Vector((at.x, at.y, her.get("from", 3.0))), Vector((0, 0, -1)))
        z = where.z if hit else 0.0
    obs, low = [], 1e9
    for i, o in enumerate(parts):
        m, t = joints[o["joint"]]["m"], joints[o["joint"]]["t"]
        rot = Matrix((m[0:3], m[3:6], m[6:9]))
        verts = [turn @ (AXES @ (rot @ Vector(v) + Vector(t)) * scale) for v in o["vertices"]]
        low = min(low, min(v.z for v in verts))
        mesh = bpy.data.meshes.new(f"Rebecca {i}")
        mesh.from_pydata(verts, [], [t["v"] for t in o["triangles"]])
        uv = mesh.uv_layers.new(name="UV")
        for poly, t in zip(mesh.polygons, o["triangles"]):
            poly.use_smooth = True
            for k, loop in enumerate(poly.loop_indices):
                u, v = t["uv"][k]
                uv.data[loop].uv = ((u + 0.5) / 256, 1 - (v + 0.5) / 256)
        mesh.materials.append(material)
        ob = bpy.data.objects.new(f"Rebecca {i}", mesh)
        bpy.context.scene.collection.objects.link(ob)
        obs.append(ob)
    for ob in obs:
        ob.location = (at.x, at.y, z - low + her.get("lift", 0.0))
    return obs


def shoot(cameras, out_dir, samples=256, extra=None, anim=None, states=()):
    scene = bpy.context.scene
    os.makedirs(OUT, exist_ok=True)
    if anim:
        anim["set"](0)
    rooms = [reb.add_camera(i, c) for i, c in enumerate(cameras)]
    reb._cycles(samples, True, 1.5)
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.film_transparent = False
    scene.cycles.seed = 0
    material = skin()
    for shot in SHOTS:
        for st in states:
            st["set"](st["name"] in shot.get("states", ()))
        bpy.context.view_layer.update()
        if "camera" in shot:
            cam = rooms[shot["camera"]]
        else:
            data = bpy.data.cameras.new(shot["name"])
            data.sensor_fit = "HORIZONTAL"
            data.sensor_width = 32.0
            data.lens = shot["lens"]
            data.clip_start = 0.1
            data.clip_end = shot.get("clip_end", 16000)
            cam = bpy.data.objects.new(shot["name"], data)
            scene.collection.objects.link(cam)
            eye = Vector(shot["eye"])
            cam.location = eye
            cam.rotation_euler = (Vector(shot["look"]) - eye).to_track_quat("-Z", "Y").to_euler()
        obs = stand(shot["her"], material) if "her" in shot else []
        lamps = []
        for lamp in shot.get("lamps", ()):
            lamps.append(reb.spot("Hero", tuple(lamp["at"]), tuple(lamp["aim"]), lamp["watts"], tuple(lamp["rgb"]), lamp.get("angle", 40), 1.0, lamp.get("soft", 1.0)))
        scene.camera = cam
        scene.cycles.samples = shot.get("samples", samples)
        scene.render.resolution_x, scene.render.resolution_y = shot["size"]
        scene.render.filepath = os.path.join(OUT, shot["name"] + ".png")
        bpy.ops.render.render(write_still=True)
        print(f"[press] {shot['name']}", flush=True)
        for ob in obs + lamps:
            bpy.data.objects.remove(ob)


reb.export = shoot
runpy.run_path(os.path.join(HERE, "scene.py"), run_name="__main__")
