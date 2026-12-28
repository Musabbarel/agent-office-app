"""Office cat: soft low-poly body from blended shapes, own small skeleton, four clips.
The coat is the slot `primary`; eyes, nose and inner ears are `paint`. Front faces -Y."""
import math

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from skimage import measure

from agents import Poser, Skin, blend, blinks, ease, pulse, wave
from kit import Model, mat, reset

MATS = {"primary": mat("#e08a3c", "plaster", 0.4, rough=1.1), "paint": mat("#ffffff", None, rough=0.35)}
SIZE = [0.17, 0.47, 0.62]

HIPS, CHEST, NECK = (0, 0.12, 0.2), (0, -0.05, 0.205), (0, -0.14, 0.245)
HEAD = (0, -0.2, 0.31)
TAIL = [(0, 0.19, 0.225), (0, 0.27, 0.26), (0, 0.32, 0.33), (0, 0.335, 0.41), (0, 0.31, 0.47)]
LEGS = {"front": (-0.085, 0.165, 0.09), "back": (0.135, 0.175, 0.1)}       # y, hip height, knee height
EYE = (0.036, -0.268, 0.325)
CENTRE = {"spine": HIPS, "chest": CHEST, "head": NECK}


def bones():
    B = {"root": ((0, 0, 0), (0, 0, 0.05), None), "hips": (HIPS, CHEST, "root"), "chest": (CHEST, NECK, "hips"),
         "head": (NECK, (0, -0.2, 0.36), "chest"), "label_anchor": ((0, -0.2, 0.5), (0, -0.2, 0.53), "head")}
    for i in range(4):
        B[f"tail_{i + 1}"] = (TAIL[i], TAIL[i + 1], f"tail_{i}" if i else "hips")
    for s, n in ((1, "l"), (-1, "r")):
        e = Vector((EYE[0] * s, *EYE[1:]))
        B[f"eye_{n}"] = (e, e + Vector((0, 0, 0.02)), "head")
        for k, (y, h, kn) in LEGS.items():
            x, bend = 0.043 * s, 0.022 if k == "front" else -0.03
            B[f"{k}_up_{n}"] = ((x, y, h), (x, y + bend, kn), "chest" if k == "front" else "hips")
            B[f"{k}_low_{n}"] = ((x, y + bend, kn), (x, y, 0.03), f"{k}_up_{n}")
            B[f"{k}_paw_{n}"] = ((x, y, 0.03), (x, y - 0.035, 0.02), f"{k}_low_{n}")
    return B


# ---------- body from blended capsules ----------
def capsules():
    """(bone, a, b, radius a, radius b, blend radius)"""
    C = [("hips", (0, 0.135, 0.2), (0, 0.04, 0.2), 0.08, 0.077, 0.03), ("chest", (0, 0.03, 0.2), (0, -0.085, 0.21), 0.077, 0.074, 0.03),
         ("chest", (0, -0.1, 0.22), (0, -0.16, 0.27), 0.056, 0.05, 0.03), ("head", (-0.022, -0.2, 0.318), (0.022, -0.2, 0.318), 0.076, 0.076, 0.012),
         ("head", (-0.012, -0.262, 0.297), (0.012, -0.262, 0.297), 0.024, 0.024, 0.014)]
    for i in range(4):
        C.append((f"tail_{i + 1}", TAIL[i], TAIL[i + 1], 0.024 - 0.0015 * i, 0.0225 - 0.0015 * i, 0.012))
    B = bones()
    for n, s in (("l", 1), ("r", -1)):
        for k in LEGS:
            a, b, _ = B[f"{k}_up_{n}"]
            c = B[f"{k}_low_{n}"][1]
            fat = 0.034 if k == "front" else 0.05
            C += [(f"{k}_up_{n}", a, b, fat, 0.027, 0.022), (f"{k}_low_{n}", b, c, 0.026, 0.022, 0.01),
                  (f"{k}_paw_{n}", (c[0], c[1] - 0.004, 0.026), (c[0], c[1] - 0.026, 0.024), 0.026, 0.024, 0.008)]
    return C


def dist(P, a, b, ra, rb):
    a, b = np.array(a, float), np.array(b, float)
    d = b - a
    t = np.clip(((P - a) @ d) / max(d @ d, 1e-9), 0, 1)
    return np.linalg.norm(P - (a + t[..., None] * d), axis=-1) - (ra + (rb - ra) * t)


def body(faces=3000, step=0.0058):
    lo, hi = np.array([-0.14, -0.33, -0.02]), np.array([0.14, 0.4, 0.52])
    n = np.ceil((hi - lo) / step).astype(int)
    G = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * step for i in range(3)], indexing="ij"), -1)
    f = np.full(n, 1.0)
    for _, a, b, ra, rb, k in capsules():
        d = dist(G, a, b, ra, rb)
        h = np.clip(0.5 + 0.5 * (f - d) / k, 0, 1)
        f = f * (1 - h) + d * h - k * h * (1 - h)
    for s in (1, -1):                                       # ears: flat cones
        e = G - np.array([0.046 * s, -0.19, 0.372])
        e = e @ np.array(Euler((math.radians(-8), math.radians(14 * s), 0)).to_matrix())
        t = np.clip(e[..., 2] / 0.075, 0, 1)
        r = 0.036 * (1 - t) + 0.004
        d = np.maximum(np.hypot(e[..., 0], e[..., 1] * 2.1) - r, np.maximum(-e[..., 2] - 0.02, e[..., 2] - 0.075)) * 0.7
        h = np.clip(0.5 + 0.5 * (f - d) / 0.01, 0, 1)
        f = f * (1 - h) + d * h - 0.01 * h * (1 - h)
    v, t, _, _ = measure.marching_cubes(f, 0)
    me = bpy.data.meshes.new("tmp")
    me.from_pydata((v * step + lo).tolist(), [], t.tolist())
    ob = bpy.data.objects.new("tmp", me)
    bpy.context.scene.collection.objects.link(ob)
    V = np.array([q.co[:] for q in me.vertices])
    if sum(np.dot(V[a], np.cross(V[b], V[c])) for a, b, c in t[::7]) < 0:
        me.flip_normals()
    sm = ob.modifiers.new("s", "SMOOTH")
    sm.factor, sm.iterations = 0.5, 3
    ob.modifiers.new("d", "DECIMATE").ratio = faces / len(me.polygons)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    V, F = np.array([q.co[:] for q in ev.vertices]), [tuple(p.vertices) for p in ev.polygons]
    bpy.data.objects.remove(ob)
    V[:, 2] = np.maximum(V[:, 2], 0.0)
    return V, F


def weights(V):
    names, D = [], []
    for bone, a, b, ra, rb, _ in capsules():
        names.append(bone)
        D.append(dist(V, a, b, ra, rb))
    D = np.array(D).T
    D[(V[:, 2] > 0.36) & (V[:, 1] < -0.1)] += np.array([0 if n == "head" else 1 for n in names])      # ears
    D[np.linalg.norm(V - np.array([0, -0.21, 0.32]), axis=1) < 0.085] += np.array([0 if n == "head" else 1 for n in names])
    W = np.exp(-(D - D.min(1, keepdims=True)) / 0.011)
    out = []
    for row in W:
        w = {}
        for i in np.argsort(-row)[:5]:
            w[names[i]] = w.get(names[i], 0) + float(row[i])
        w = dict(sorted(w.items(), key=lambda q: -q[1])[:4])
        s = sum(w.values())
        out.append({k: x / s for k, x in w.items() if x / s > 0.02})
    return out


def mesh():
    m = Model("cat", "cat", ["floor"], None, MATS)
    k = Skin(m)
    V, F = body()
    m.add(V, F, "primary", None, None, jitter=0)
    k.bind(weights(V))
    for n, s in (("l", 1), ("r", -1)):
        with m.at((EYE[0] * s, EYE[1], EYE[2]), (0, 0, 14 * s)):
            m.ball(0.0165, n=12, rings=8, mat="paint", col="#b9d65a", scale=(1, 0.5, 1.12), jitter=0)
            m.ball(0.0115, (0, -0.0048, 0), n=10, rings=6, mat="paint", col="#12110f", scale=(0.62, 0.42, 1.15), jitter=0)
            m.ball(0.0034, (0.004, -0.0098, 0.006), n=6, rings=4, mat="paint", col="#ffffff", scale=(1, 0.5, 1), jitter=0)
        k.bind({f"eye_{n}": 1.0})
        a, b, c = (0.03 * s, -0.215, 0.388), (0.062 * s, -0.212, 0.383), (0.053 * s, -0.2055, 0.43)
        m.add([a, b, c], [(0, 1, 2) if s > 0 else (1, 0, 2)], "paint", "#e9a79a", [[(0, 0)] * 3], jitter=0)
        for z, t in ((0.297, 6), (0.29, -6)):
            m.rod((0.028 * s, -0.276, z), (0.095 * s, -0.262, z + 0.0016 * t), 0.0011, n=4, mat="paint", col="#fff6ea", jitter=0)
        k.bind({"head": 1.0})
    m.ball(0.0085, (0, -0.287, 0.3045), n=8, rings=6, mat="paint", col="#d9786c", scale=(1.2, 0.7, 0.75), jitter=0)
    k.bind({"head": 1.0})
    return m, k.W


def make_rig():
    arm = bpy.data.armatures.new("office_cat_a")
    ob = bpy.data.objects.new("office_cat_a", arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for n, (h, t, p) in bones().items():
        b = arm.edit_bones.new(n)
        b.head, b.tail = h, t
        if p:
            b.parent = arm.edit_bones[p]
    bpy.ops.object.mode_set(mode="OBJECT")
    m, W = mesh()
    root = m.build()
    me = next(c for c in root.children)
    me.parent, me.name = ob, "cat"
    bpy.data.objects.remove(root)
    for i, w in enumerate(W):
        for b, x in w.items():
            (me.vertex_groups.get(b) or me.vertex_groups.new(name=b)).add([i], x, "REPLACE")
    me.modifiers.new("rig", "ARMATURE").object = ob
    return ob, m.tris


# ---------- clips ----------
class CatPoser(Poser):
    def key(self, frame, hips=(0, 0, 0), pitch=0, chest=(0, 0, 0), head=(0, 0, 0), tail=((0, 0),) * 4, paws=None, blink=1.0):
        """hips: offset; pitch > 0 lifts the chest; chest / head: turns relative to the body
        (x > 0 looks down, z turns); tail: (curl up, swing sideways) per joint or a direction (x, y, z); paws: 4 targets."""
        rad = lambda e: Euler([math.radians(a) for a in e]).to_matrix().to_4x4()

        def turn(M, pivot, e):
            p = Vector(pivot)
            return M @ Matrix.Translation(p) @ rad(e) @ Matrix.Translation(-p)

        P = {"root": self.rest["root"].copy()}
        H = turn(Matrix.Translation(hips), HIPS, (-pitch, 0, 0))
        C = turn(H, CHEST, chest)
        N = turn(C, NECK, head)
        P["hips"], P["chest"], P["head"] = H @ self.rest["hips"], C @ self.rest["chest"], N @ self.rest["head"]
        T = turn(H, TAIL[0], (pitch * 0.8, 0, 0))
        if len(tail[0]) == 3:                                   # directions: the tail lies on the floor
            q = T @ Vector(TAIL[0])
            for i, d in enumerate(tail):
                P[f"tail_{i + 1}"] = self.aim(f"tail_{i + 1}", q, Vector(d))
                q = q + Vector(d).normalized() * self.ob.data.bones[f"tail_{i + 1}"].length
            tail = []
        for i, (up, sw) in enumerate(tail):
            T = turn(T, TAIL[i], (up, 0, sw))
            P[f"tail_{i + 1}"] = T @ self.rest[f"tail_{i + 1}"]
        B = bones()
        for i, (k, n) in enumerate((k, n) for k in ("front", "back") for n in ("l", "r")):
            a = (C if k == "front" else H) @ Vector(B[f"{k}_up_{n}"][0])
            t = Vector(paws[i]) if paws else Vector(B[f"{k}_low_{n}"][1])
            f = self.two(P, f"{k}_up_{n}", f"{k}_low_{n}", a, t, Vector((0, 1, 0.1) if k == "front" else (0, -1, 0.2)))
            P[f"{k}_paw_{n}"] = Matrix.Translation(f) @ self.rest[f"{k}_paw_{n}"].to_3x3().to_4x4()
        for n, M in P.items():
            p = self.parent[n]
            base = P[p] @ self.rest[p].inverted() @ self.rest[n] if p else self.rest[n]
            self.put(n, base.inverted() @ M, frame, loc=n == "hips")
        for n in ("eye_l", "eye_r"):
            self.put(n, Matrix.Diagonal((1, blink, 1, 1)), frame, scale=True)


FEET = [(0.043, -0.085, 0.03), (-0.043, -0.085, 0.03), (0.043, 0.135, 0.03), (-0.043, 0.135, 0.03)]
STAND = dict(hips=(0, 0, 0), pitch=0, chest=(0, 0, 0), head=(0, 0, 0), tail=[(0, 0)] * 4, paws=FEET, blink=1.0)
SIT = dict(hips=(0, 0.0, -0.105), pitch=46, chest=(8, 0, 0), head=(34, 0, 0), tail=[(-52, 25), (-22, 45), (-8, 50), (0, 45)],
           paws=[(0.032, -0.06, 0.03), (-0.032, -0.06, 0.03), (0.062, 0.02, 0.03), (-0.062, 0.02, 0.03)], blink=1.0)
SLEEP = dict(hips=(0, -0.02, -0.122), pitch=0, chest=(4, 0, 22), head=(26, 14, 40), tail=[(0.55, 0.65, -0.55), (0.95, -0.2, -0.2), (0.45, -0.9, 0), (-0.05, -1, 0)],
             paws=[(0.05, -0.17, 0.028), (-0.02, -0.165, 0.028), (0.085, 0.05, 0.028), (-0.085, 0.05, 0.028)], blink=0.1)


def cat_walk(p):
    """In place; the floor passes at 0.36 m/s."""
    paws = []
    for (x, y, z), ph in zip(FEET, (0.0, 0.5, 0.75, 0.25)):
        q = (p + ph) % 1
        if q < 0.65:
            dy, dz = -0.06 + 0.12 * q / 0.65 * 1.0, 0
        else:
            u = (q - 0.65) / 0.35
            dy, dz = 0.06 - 0.12 * ease(u), 0.034 * math.sin(math.pi * u)
        paws.append((x * 0.85, y + dy, z + dz))
    return dict(STAND, hips=(0.005 * wave(p), 0, -0.008 + 0.004 * wave(p, 2)), pitch=1.5 * wave(p, 2, 0.2), chest=(0, 0, 5 * wave(p, 1, 0.25)),
                head=(-1.5 * wave(p, 2, 0.1), 0, -4 * wave(p, 1, 0.25)), tail=[(4, 6 * wave(p, 1, -0.05 * i)) for i in range(4)], paws=paws, blink=blinks(p, [0.5], 0.06))


def cat_sit(p):
    look = 24 * (pulse(p, 0.15, 0.22, 0.4, 0.47) - pulse(p, 0.55, 0.62, 0.8, 0.87))
    return dict(SIT, hips=(0, 0, -0.105 + 0.002 * wave(p, 3)), head=(34 + 1.5 * wave(p, 3), 0, look),
                tail=[(u, s + 9 * wave(p, 2, -0.08 * i) * (i > 0)) for i, (u, s) in enumerate(SIT["tail"])], blink=blinks(p, [0.18, 0.5, 0.92]))


def cat_sleep(p):
    b = wave(p, 2)
    return dict(SLEEP, hips=(0, -0.02, -0.122 + 0.0035 * b), chest=(4 - 1.5 * b, 0, 22), head=(26 + b, 14, 40))


def cat_stretch(p):
    """Bow with the front legs far out, then lean forward and stand again."""
    bow = pulse(p, 0.0, 0.28, 0.55, 0.75)
    fwd = pulse(p, 0.62, 0.74, 0.8, 1.0)
    low = dict(STAND, hips=(0, 0.045, 0.005), pitch=-27, chest=(-8, 0, 0), head=(-6, 0, 0), tail=[(14, 0), (10, 0), (6, 0), (2, 0)],
               paws=[(0.05, -0.25, 0.03), (-0.05, -0.25, 0.03), FEET[2], FEET[3]], blink=0.15)
    q = blend(STAND, low, bow)
    q["hips"] = (0, q["hips"][1] - 0.03 * fwd, q["hips"][2] + 0.004 * wave(p, 6) * bow * bow)
    q["head"] = (q["head"][0] - 8 * fwd, 0, 0)
    return q


CLIPS = {"cat_walk": (cat_walk, 21, True), "cat_sit": (cat_sit, 180, True), "cat_sleep": (cat_sleep, 150, True), "cat_stretch": (cat_stretch, 90, False)}


def build_cat():
    reset()
    bpy.context.scene.render.fps = 30
    ob, tris = make_rig()
    ob.animation_data_create()
    for name, (fn, n, _) in CLIPS.items():
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        ob.animation_data.action = act
        k = CatPoser(ob)
        for f in range(n + 1):
            k.key(f, **fn(f / n))
    return tris
