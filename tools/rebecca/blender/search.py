"""Look for camera views that show her where a day room's cameras do not.

Runs in Blender after the room's scene.py has built the room in records mode
(RE1_RECORDS=1 writes room.json and renders nothing):

  blender -b --python scene.py --python search.py

RE1_SEARCH names a JSON file that day/camera-search.ts writes:
  targets  [[x, z], ...]  floor no camera shows her on, game units
  aims     [[x, z], ...]  points a view may look at: the targets' clusters
  bounds   the room's floor, game units
  picks    how many views to choose
  heights  eye heights to try, metres (optional: a room under a low ceiling)
RE1_SEARCH_OUT is written with the views chosen, one after another: each is
the view that shows her well on the most targets the views before it left.

A view is scored as floors.ts badness scores a camera, but the depth in front
of her comes from a ray cast at five points up her body into every solid
surface and every leaf and needle card above the grass (reb._probe_tree), not
from a render. A card hides her wholly here where a render sees through its
gaps, so the search keeps away from looking through trees. A render of the
chosen views (render.ts --preview) is the real test.
"""
import json
import math
import os
import sys

import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import reb  # noqa: E402

U = reb.UNITS
HEIGHT = 2700.0
GOOD = 1.2
MARGIN = 12.0
BODY = ((1, 0.2), (2, 0.3), (3, 0.6), (4, 1.5), (5, 2.5))
# An eye stands this far from every surface, and looks down this much.
CLEAR = 0.35
PITCH = (0.12, 0.92)
EYE_HEIGHTS = (2.6, 3.2, 3.8, 4.6, 5.4)
LOWEST_EYE = 2.4
EYE_STEP = 1.0
EYE_REACH = 2.0
# Cards lower than this are grass: they hide her feet at most.
GRASS = 0.6
AIM_Z = 0.3
FOV = 200.0
REFINE_TOP = 8


def basis(eye, look):
    """Forward, right and up of a view in game space (Y down), as floors.ts project."""
    fwd = look - eye
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, [0.0, -1.0, 0.0])
    right /= np.linalg.norm(right)
    return fwd, right, np.cross(right, fwd)


def project(view, pts):
    eye, fov, (fwd, right, up) = view["eye"], view["fov"], view["basis"]
    d = pts - eye
    z = d @ fwd
    safe = np.where(z > 1, z, 1)
    return 160 + (d @ right) * fov / safe, 120 - (d @ up) * fov / safe, z


def offscreen(x, y):
    return np.maximum(0, MARGIN - x) + np.maximum(0, x - (320 - MARGIN)) + np.maximum(0, MARGIN / 2 - y) + np.maximum(0, y - (240 - MARGIN / 2))


def at_height(targets, y):
    return np.stack([targets[:, 0], np.full(len(targets), y), targets[:, 1]], axis=1)


def framing(view, targets):
    """Badness without what stands in front of her: off screen, off centre, too small."""
    fx, fy, fz = project(view, at_height(targets, 0.0))
    hx, hy, hz = project(view, at_height(targets, -HEIGHT))
    mx, my, _ = project(view, at_height(targets, -HEIGHT / 2))
    s = (offscreen(fx, fy) + offscreen(hx, hy)) * 0.5
    s += np.abs(mx - 160) / 160 + np.abs(my - 120) / 120 * 0.5
    tall = fy - hy
    s += np.where(tall < 50, (50 - tall) / 25, 0)
    s[(fz <= 1) | (hz <= 1)] = 1e9
    return s


def blocked(trees, view, target, k):
    """Does a solid surface stand more than 400 units in front of her body at k sixths of her height?"""
    p = np.array([target[0], -HEIGHT * k / 6, target[1]])
    x, y, z = (v[0] for v in project(view, p[None, :]))
    if not (0 <= round(x) < 320 and 0 <= round(y) < 240):
        return False
    eye = view["blender"]
    to = Vector((p[0] / U, p[2] / U, -p[1] / U))
    ray = to - eye
    dist = ray.length
    near = dist * (1 - 400 / z)
    for tree in trees:
        hit = tree.ray_cast(eye, ray.normalized(), near)
        if hit[0] is not None and (tree is trees[0] or hit[0].z > GRASS):
            return True
    return False


def shown_well(trees, view, targets):
    """Which targets the view shows her well on (badness up to GOOD)."""
    s = framing(view, targets)
    well = np.zeros(len(targets), dtype=bool)
    for i in np.nonzero(s <= GOOD)[0]:
        score = s[i]
        for k, w in BODY:
            if blocked(trees, view, targets[i], k):
                score += w
                if score > GOOD:
                    break
        well[i] = score <= GOOD
    return well


def make_view(eye_m, look_m, fov):
    eye = np.array([eye_m[0] * U, -eye_m[2] * U, eye_m[1] * U])
    look = np.array([look_m[0] * U, -look_m[2] * U, look_m[1] * U])
    b = basis(eye, look)
    if not PITCH[0] <= b[0][1] <= PITCH[1]:
        return None
    return {"eye": eye, "look": look, "fov": fov, "basis": b, "blender": Vector(eye_m), "look_m": tuple(look_m)}


def clear_eye(trees, eye):
    """Out in the open: nothing within CLEAR, and not inside a solid (most rays out meet a back face)."""
    if any(t.find_nearest(eye, CLEAR)[0] is not None for t in trees):
        return False
    tree = trees[0]
    backs = 0
    for d in (Vector((1, 0, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0)), Vector((0, -1, 0)), Vector((0, 0, 1)), Vector((0, 0, -1))):
        hit = tree.ray_cast(eye, d, 30.0)
        if hit[0] is not None and hit[1].dot(d) > 0:
            backs += 1
    return backs < 4


def eyes(trees, bounds, heights):
    x0, z0, x1, z1 = (bounds[k] / U for k in ("x0", "z0", "x1", "z1"))
    out = []
    for h in heights:
        for x in np.arange(x0 - EYE_REACH, x1 + EYE_REACH + 1e-6, EYE_STEP):
            for y in np.arange(z0 - EYE_REACH, z1 + EYE_REACH + 1e-6, EYE_STEP):
                e = Vector((float(x), float(y), h))
                if clear_eye(trees, e):
                    out.append(e)
    return out


def best_views(trees, views, targets, keep):
    scored = []
    for v in views:
        well = shown_well(trees, v, targets)
        scored.append((int(well.sum()), v, well))
    scored.sort(key=lambda t: -t[0])
    return scored[:keep]


def jitter(trees, view, lowest):
    e, a = view["blender"], view["look_m"]
    for dx in (-0.5, 0, 0.5):
        for dy in (-0.5, 0, 0.5):
            for dz in (-0.4, 0, 0.4):
                eye = Vector((e.x + dx, e.y + dy, max(lowest, e.z + dz)))
                if not clear_eye(trees, eye):
                    continue
                for ax in (-1.0, 0, 1.0):
                    for ay in (-1.0, 0, 1.0):
                        for fov in (170.0, 200.0, 230.0):
                            v = make_view(eye, (a[0] + ax, a[1] + ay, a[2]), fov)
                            if v is not None:
                                yield v


def shift():
    root = bpy.data.objects.get("Scene shift")
    return (root.location.x, root.location.y) if root else (0.0, 0.0)


def described(view, covers, total, dx, dy):
    eye, look = view["blender"], view["look_m"]
    return {
        "from": [round(float(v)) for v in view["eye"]],
        "to": [round(float(v)) for v in view["look"]],
        "fov": round(view["fov"]),
        "eye": [round(eye.x - dx, 2), round(eye.y - dy, 2), round(eye.z, 2)],
        "look": [round(look[0] - dx, 2), round(look[1] - dy, 2), round(look[2], 2)],
        "covers": covers,
        "of": total,
    }


def search(job):
    targets = np.array(job["targets"], dtype=np.float64)
    b = job["bounds"]
    area = (b["x0"] / U - EYE_REACH - 1, b["z0"] / U - EYE_REACH - 1, b["x1"] / U + EYE_REACH + 1, b["z1"] / U + EYE_REACH + 1)
    heights = tuple(job.get("heights") or EYE_HEIGHTS)
    lowest = min(LOWEST_EYE, min(heights) - 0.2)
    solid, _owners = reb._probe_tree(area, over=max(heights) + 2.0)
    if solid is None:
        raise RuntimeError("no solid surface in the room")
    cards, _owners = reb._probe_tree(area, over=max(heights) + 2.0, cards=True)
    trees = (solid, cards) if cards is not None else (solid,)
    candidates = eyes(trees, b, heights)
    print(f"[search] {len(candidates)} clear eyes, {len(targets)} targets", flush=True)
    aims = [(x / U, z / U, AIM_Z) for x, z in job["aims"]]
    dx, dy = shift()
    picks = []
    left = np.ones(len(targets), dtype=bool)
    for _ in range(job.get("picks", 3)):
        rest = targets[left]
        if not len(rest):
            break
        coarse = [v for e in candidates for a in aims if (v := make_view(e, a, FOV)) is not None]
        top = best_views(trees, coarse, rest, REFINE_TOP)
        fine = [v for _n, t, _w in top for v in jitter(trees, t, lowest)] + [t for _n, t, _w in top]
        ranked = best_views(trees, fine, rest, 40)
        if not ranked or ranked[0][0] == 0:
            break
        n, view, well = ranked[0]
        others = []
        for m, v, _w in ranked[1:]:
            if len(others) < 3 and all((v["blender"] - o["blender"]).length > 2.0 for o in [view, *others]):
                others.append(v)
        print(f"[search] pick {len(picks)}: shows {n} of {len(rest)}", flush=True)
        picks.append({
            **described(view, n, len(rest), dx, dy),
            "others": [described(o, int(shown_well(trees, o, rest).sum()), len(rest), dx, dy) for o in others],
        })
        idx = np.nonzero(left)[0]
        left[idx[well]] = False
    return {"targets": len(targets), "picks": picks, "unshown": int(left.sum())}


def main():
    with open(os.environ["RE1_SEARCH"]) as f:
        job = json.load(f)
    result = search(job)
    with open(os.environ["RE1_SEARCH_OUT"], "w") as f:
        json.dump(result, f, indent=1)
    print(f"[search] {len(result['picks'])} views, {result['unshown']} of {result['targets']} targets left", flush=True)


main()
