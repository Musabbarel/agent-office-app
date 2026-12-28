"""Agent characters: five logo bodies, one shared rig with eyes and limbs, clips.

Rest pose: standing, facing the front (-Y in Blender, +Z in glTF), 1.1 m tall.
Bodies are plain meshes with their origin on the floor. In the app:
    rig.getObjectByName('body').attach(bodyMesh)   // at rest pose, keeps the offset
Seated clips are made for a seat 0.46 m high: agent origin = seat_anchor - 0.46 m.
"""
import math
import os

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.geometry import delaunay_2d_cdt, tessellate_polygon
from PIL import Image, ImageChops, ImageDraw
from scipy import ndimage
from skimage import measure
from svgelements import SVG, Path

from glb import ROOT, TEXTURES
from kit import Model, mat, reset

R, CZ = 0.39, 0.71          # body radius, height of the body centre
EYE = (0.088, -0.178, 0.02)  # relative to the body centre
SEAT = 0.46

BODY_MATS = {
    # one clear material per provider; the small glow keeps them brighter than the office
    "anthropic": mat("#ff5a1a", None, rough=0.28, coat=0.6, emit="#ff3c00", emit_strength=0.16, nmap="body_anthropic_normal"),       # glazed ceramic
    "openai": mat("#00c496", None, rough=0.28, metal=0.35, coat=0.5, emit="#00a87c", emit_strength=0.2, nmap="body_openai_normal"),  # anodised metal
    "google": mat("#4488ff", None, rough=0.1, metal=0.05, coat=1.0, emit="#1c5cff", emit_strength=0.3),   # cut gem
    "opencode": mat("#bdb8b0", None, rough=0.32, metal=0.4, coat=0.4, emit="#a39e96", emit_strength=0.1, nmap="body_opencode_normal"),  # anodised metal
    "cursor": mat("#a3a7b0", None, rough=0.24, coat=0.8, emit="#70747e", emit_strength=0.12, nmap="body_cursor_normal"),       # glaze
}
RIM = {"anthropic": "#ffb27a", "openai": "#8dffe0", "google": "#b4d2ff", "opencode": "#fffaf0", "cursor": "#ccd4e2"}
RIM_R = 0.016
RIG_MATS = {      # two draw calls; the colours below are stored in the vertices
    "limb": mat("#ffffff", None, rough=0.42),
    "eye": mat("#ffffff", None, rough=0.12, coat=1.0),
}
LIMB, HAND, SHOE, PUPIL = "#24262c", "#fbf7ef", "#ffffff", "#0b0c10"


# ---------- logo outline -> signed distance ----------
N, SPAN = 480, 0.96  # raster of the logo plane, metres


def logo_masks(name):
    subs = []
    for e in SVG.parse(os.path.join(ROOT, "assets/logos", name + ".svg")).elements():
        if isinstance(e, Path):
            for s in e.as_subpaths():
                s = Path(s)
                subs.append(np.array([[*s.point(t / 360)] for t in range(360)]))
    P = np.concatenate(subs)
    lo, hi = P.min(0), P.max(0)
    k = 2 * R / max(hi - lo)
    im, full = Image.new("1", (N, N)), Image.new("1", (N, N))
    for s in subs:
        q = ((s - (lo + hi) / 2) * k / SPAN + 0.5) * N
        t = Image.new("1", (N, N))
        ImageDraw.Draw(t).polygon([tuple(p) for p in q], fill=1)
        im, full = ImageChops.logical_xor(im, t), ImageChops.logical_or(full, t)
    return np.asarray(im), ndimage.binary_fill_holes(np.asarray(full))


def sdf(mask):
    """Inside positive, metres; row 0 = top."""
    d = ndimage.distance_transform_edt(mask) - ndimage.distance_transform_edt(~mask)
    return ndimage.gaussian_filter(d * SPAN / N, 1.2)


def smin(a, b, k):
    t = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - t) + a * t - k * t * (1 - t)


# ---------- low-poly bodies ----------
# Front and back are height fields over the logo plane (metres from the middle plane), so the dense
# shape is known at every pixel. The mesh gets points on the outline and where the height bends most;
# vertex normals and a 512 px normal map carry the rest of the dense surface.
PX = SPAN / N


def rounded(d, h, r):
    """Height of a slab of half thickness h with edges rounded by r, d metres inside its outline."""
    e = np.clip(d, 0, r)
    return h - r + np.sqrt(np.maximum(r * r - (r - e) ** 2, 0))


def soften(H, d, sigma, edge):
    """Round off the creases in the middle, keep the outline."""
    w = (d > 0).astype(float)
    b = ndimage.gaussian_filter(H * w, sigma) / np.maximum(ndimage.gaussian_filter(w, sigma), 1e-6)
    t = np.clip(d / edge, 0, 1)
    t = t * t * (3 - 2 * t)
    return H * (1 - t) + b * t


def plane(p):
    """Pixel (row, column) -> x, z in metres."""
    p = np.asarray(p, float)
    return np.stack([(p[:, 1] + 0.5) * PX - SPAN / 2, SPAN / 2 - (p[:, 0] + 0.5) * PX], -1)


def sample(A, q):
    """Bilinear value of a raster at points x, z."""
    q = np.asarray(q, float)
    return ndimage.map_coordinates(A, [(SPAN / 2 - q[:, 1]) / PX - 0.5, (q[:, 0] + SPAN / 2) / PX - 0.5], order=1, mode="nearest")


def loops(d, level, tol, min_len=0.05):
    """Closed contour lines with as few points as the tolerance (metres) allows."""
    out = []
    for c in measure.find_contours(d, level):
        c = measure.approximate_polygon(c, tol / PX)
        if len(c) > 3 and np.linalg.norm(np.diff(c, axis=0), axis=1).sum() * PX > min_len:
            out.append(plane(c[:-1]))
    return out


def cdt(rings, extra, edges):
    """Triangles inside the closed loops `edges` (even-odd), with all rings as mesh edges."""
    P, E = [], []
    for r in rings:
        E += [(len(P) + i, len(P) + (i + 1) % len(r)) for i in range(len(r))]
        P += [tuple(p) for p in r]
    P += [tuple(p) for p in extra]
    v, _, f, *_ = delaunay_2d_cdt([Vector(p) for p in P], E, [], 0, 1e-6)
    V = np.array([p[:] for p in v])
    F = np.array([t for t in f if len(t) == 3])
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    turn = (b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]
    F[turn < 0] = F[turn < 0][:, ::-1]
    odd = sum(measure.points_in_poly((a + b + c) / 3, r).astype(int) for r in edges) % 2
    keep = (odd == 1) & (np.abs(turn) > 1e-9)
    return V, F[keep]


def cover(V, F):
    """Pixels of every triangle: (triangle, row, column, barycentric weights)."""
    for k, t in enumerate(F):
        p = np.stack([(V[t, 0] + SPAN / 2) / PX - 0.5, (SPAN / 2 - V[t, 1]) / PX - 0.5], -1)
        lo, hi = np.floor(p.min(0)).astype(int), np.ceil(p.max(0)).astype(int) + 1
        gx, gy = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
        q = np.stack([gx.ravel(), gy.ravel()], -1).astype(float)
        M = np.linalg.pinv(np.array([p[1] - p[0], p[2] - p[0]]).T)
        w = (q - p[0]) @ M.T
        w = np.stack([1 - w.sum(1), w[:, 0], w[:, 1]], -1)
        k_in = w.min(1) >= -0.02
        yield k, gy.ravel()[k_in], gx.ravel()[k_in], w[k_in]


def refine(rings, H, height, edges, faces):
    """Add the point with the largest height error of each bad triangle until `faces` is reached."""
    extra = []
    while True:
        V, F = cdt(rings, extra, edges)
        if len(F) >= faces:
            return V, F
        y, bad = height(V), []
        for k, r, c, w in cover(V, F):
            m = w.min(1) > 0.12 if len(w) else []
            if not len(w) or not m.any():
                continue
            e = np.abs(w[m] @ y[F[k]] - H[r[m], c[m]])
            i = int(e.argmax())
            bad.append((e[i] * math.sqrt(m.sum()), r[m][i], c[m][i]))
        bad.sort(reverse=True)
        if not bad:
            return V, F
        extra += list(plane([b[1:] for b in bad[:max(1, min(10, (faces - len(F)) // 2))]]))


def bake(name, V, F, Nv, Nd):
    """Normal map = dense normals as seen from the light mesh; u, v are x, z in the logo plane."""
    im = np.zeros((N, N, 3))
    im[..., 2] = 1
    hit = np.zeros((N, N), bool)
    for k, r, c, w in cover(V, F):
        n = w @ Nv[F[k]]
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        x = np.array([1.0, 0, 0]) - n * n[:, :1]
        x /= np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-6)
        z = np.cross(x, n)                       # front side: x right, z up, n towards -y
        z *= np.sign(z[:, 2:] + 1e-9)
        D = Nd[r, c]
        t = np.stack([(D * x).sum(1), (D * z).sum(1), np.maximum((D * n).sum(1), 0.25)], -1)
        im[r, c] = t / np.linalg.norm(t, axis=1, keepdims=True)
        hit[r, c] = True
    i = ndimage.distance_transform_edt(~hit, return_distances=False, return_indices=True)
    far = ndimage.distance_transform_edt(~hit) > 8
    im = im[i[0], i[1]]
    im[far] = (0, 0, 1)
    im = ndimage.gaussian_filter(im, (0.8, 0.8, 0))
    out = Image.fromarray(np.uint8(np.clip(im * 0.5 + 0.5, 0, 1) * 255 + 0.5)).resize((512, 512), Image.LANCZOS)
    out.save(os.path.join(TEXTURES, name + ".webp"), quality=92, method=6)


def shell(m, name, rings, H, d, outer, faces, floor=None, tint=None):
    """Front, back, side wall and rim of a logo body. `outer` = the outline loop inside `rings`."""
    gz, gx = np.gradient(H, PX)
    Nd = np.stack([-gx, -np.ones_like(H), gz], -1)           # rows run downwards
    Nd /= np.linalg.norm(Nd, axis=-1, keepdims=True)
    dz, dx = np.gradient(ndimage.gaussian_filter(d, 1.5), PX)
    edges = [outer] + [r for r, _ in floor or []]
    on_edge = np.concatenate(edges)
    is_edge = lambda q: np.linalg.norm(q[:, None] - on_edge[None], axis=-1).min(1) < 1e-5

    def height(q):
        y = sample(H, q)
        e = is_edge(q)
        o = np.linalg.norm(q[:, None] - outer[None], axis=-1).min(1) < 1e-5
        return np.where(e, np.where(o, y, m.floor_y), y)

    def normals(q):
        n = np.stack([sample(Nd[..., i], q) for i in range(3)], -1)
        s = np.stack([-sample(dx, q), np.full(len(q), -0.12), sample(dz, q)], -1)
        n = np.where(is_edge(q)[:, None], s, n)
        return n / np.linalg.norm(n, axis=1, keepdims=True)

    V, F = refine(rings, H, height, edges, faces)
    y, Nv = height(V), normals(V)
    bake(f"body_{name}_normal", V, F, Nv, Nd)
    uv = V / SPAN + 0.5
    sheets = [(V, y, F, Nv, uv, tint)]
    if floor:
        for ring, shade in floor:
            f = np.array(tessellate_polygon([[Vector((*p, 0)) for p in ring]]))
            a, b, c = (ring[f[:, i]] for i in range(3))
            f[((b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]) < 0] = f[((b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]) < 0][:, ::-1]
            sheets.append((ring, np.full(len(ring), m.floor_y), f, np.tile([0.0, -1, 0], (len(ring), 1)), np.full((len(ring), 2), 0.004) + ring * 0.004, shade))
    for q, h, f, n, t, shade in sheets:
        for s in (-1, 1):                                       # front, back
            G = f if s < 0 else f[:, ::-1]
            nn = n * (1, -s, 1)
            m.add(np.stack([q[:, 0], s * h, q[:, 1]], -1), G.tolist(), "body", shade, [t[g] for g in G], jitter=0, nrm=[nn[g] for g in G])
    # side wall and rim
    if (outer[:, 0] * np.roll(outer[:, 1], -1) - np.roll(outer[:, 0], -1) * outer[:, 1]).sum() < 0:
        outer = outer[::-1]
    out = normals(outer) * (1, 0, 1)
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    n = len(outer)
    P = np.stack([outer[:, 0], np.zeros(n), outer[:, 1]], -1)
    base = sample(H, outer)[:, None] * (0, 1, 0)

    def band(rows, mat, col=None):
        """rows: (offset outwards, y, normal y) from front to back."""
        W = np.concatenate([P + out * o + yy for o, yy, _ in rows])
        Q = np.concatenate([out + (0, ny, 0) for _, _, ny in rows])
        Q /= np.linalg.norm(Q, axis=1, keepdims=True)
        G = [(k * n + i, (k + 1) * n + i, (k + 1) * n + (i + 1) % n, k * n + (i + 1) % n) for k in range(len(rows) - 1) for i in range(n)]
        m.add(W, G, mat, col, [[(0.004 + 0.004 * (j % 2), 0.004 + 0.004 * (j // 2)) for j in range(4)]] * len(G), jitter=0, nrm=[Q[list(g)] for g in G])

    band([(0, -base, 0), (0, base, 0)], "body", tint)
    band([(-0.002, (0, -RIM_R, 0), -1), (RIM_R, (0, 0, 0), 0), (-0.002, (0, RIM_R, 0), 1)], "rim")


def body(name):
    mats = {"body": BODY_MATS[name], "rim": mat(RIM[name], None, rough=0.25, emit=RIM[name], emit_strength=1.3)}
    m = Model(f"body_{name}", "agent_body", ["floor"], None, mats)
    logo, full = logo_masks(name)
    c = (np.arange(N) + 0.5) * PX - SPAN / 2
    rho = np.hypot(c[None], c[:, None])
    with m.at((0, 0, CZ)):
        if name == "anthropic":
            d = sdf(logo) + 0.012
            m.floor_y = 0
            H = rounded(d, 0.13 + 0.05 * np.exp(-((rho / 0.2) ** 2)), 0.075)
            dome = 0.185 * np.sqrt(np.maximum(1 - (rho / 0.2) ** 2, 0))
            H = -smin(-H, -dome, 0.05)
            H = soften(H, d, 4, 0.02)
            outline = max(loops(d, 0, 0.0022), key=len)
            shell(m, name, [outline] + loops(d, 0.017, 0.003), H, d, outline, 640)
        elif name == "openai":
            d, g = sdf(logo) + 0.003, sdf(full)
            m.floor_y = 0.138
            H = np.maximum(rounded(d, 0.178, 0.026), 0.138)
            H = soften(H, d, 1.5, 0.01)
            outline = max(loops(g, 0, 0.0022), key=len)
            holes = [r for r in loops(d, 0, 0.002) if np.hypot(*r.T).max() < 0.36]
            shell(m, name, [outline] + holes + loops(d, 0.02, 0.0025), H, np.where(g > 0, np.minimum(d, g), g), outline, 640, [(r, "#4f6a66") for r in holes])
        elif name in ("opencode", "cursor"):
            tray(m, name, logo, full)
        else:
            gem(m, sdf(logo) + 0.062)
    return m


def tray(m, name, logo, full):
    """Solid outline with the opening of the logo closed by a recessed flat face."""
    c = dict(
        # the frame is a little slimmer than in the logo, so that both eyes fit on the panel
        opencode=dict(corner=0.045, grow=0.026, h=0.185, r=0.034, floor=0.152, body=None, face="#34343c"),
        # step of 26 mm around the pointer, both faces flat: calm behind the eyes
        cursor=dict(corner=0.03, grow=0.0, h=0.18, r=0.03, floor=0.154, body="#74767c", face=None))[name]
    g = sdf(sdf(full) > c["corner"]) + c["corner"]          # rounded corners
    hole = sdf(full & ~logo) + c["grow"]
    k = min(0.012, c["corner"])
    hole = sdf(sdf(hole > 0) > k) + k
    d = np.minimum(g, -hole)
    m.floor_y = c["floor"]
    H = soften(np.maximum(rounded(d, c["h"], c["r"]), m.floor_y), d, 1.5, 0.01)
    outline = max(loops(g, 0, 0.0012), key=len)
    ring = max(loops(-hole, 0, 0.0012), key=len)
    shell(m, name, [outline, ring] + loops(d, c["r"] * 0.3, 0.0015) + loops(d, c["r"], 0.0015), H, d, outline, 560, [(ring, c["face"])], c["body"])


def gem(m, d):
    """Cut stone: a flat table and two bands of large facets, mirrored on every arm."""
    ang = [-9, 9, 27, 45, 63]
    A = [math.radians(q * 90 + a) for q in range(4) for a in ang]
    n, s = len(A), np.linspace(0, 0.47, 1500)

    def ring(level):
        out = []
        for a in A:
            c = np.clip(((s * math.cos(a)) / SPAN + 0.5) * N, 0, N - 1).astype(int)
            r = np.clip((0.5 - (s * math.sin(a)) / SPAN) * N, 0, N - 1).astype(int)
            out.append(s[int(np.argmax(d[r, c] < level)) or len(s) - 1])
        o = np.array(out).reshape(4, -1).mean(0)
        o = np.array([(o[0] + o[1]) / 2, (o[0] + o[1]) / 2, (o[2] + o[4]) / 2, o[3], (o[2] + o[4]) / 2])
        return np.tile(o, 4)

    k = R / (ring(0) * np.abs(np.cos(A))).max()
    rows = [(ring(l) * k, y) for l, y in ((0.0, 0.06), (0.045, 0.15), (0.088, 0.2))]
    prof = rows[::-1] + [(r, -y) for r, y in rows]
    V = np.array([(r[i] * math.cos(A[i]), y, r[i] * math.sin(A[i])) for r, y in prof for i in range(n)])
    F = []       # (triangle, tone)
    tones = ["#ffffff", "#dfeaff", "#c3d8ff", "#eef4ff"]
    for j in range(len(prof) - 1):
        for i in range(n):
            q, seg = (i + 1) % n, i % 5
            a, b, c, e = j * n + i, j * n + q, (j + 1) * n + q, (j + 1) * n + i
            t = 3 if seg == 0 else (1 if seg in (1, 4) else 2) - (j % 2)
            first = seg in (1, 2)                          # diagonals mirror at every arm
            F += [((a, b, c), t), ((a, c, e), t)] if first else [((a, b, e), t), ((b, c, e), t)]
    e = (len(prof) - 1) * n
    V = np.concatenate([V, [(0, 0.2, 0), (0, -0.2, 0)]])
    F += [((2 * n * 3, (i + 1) % n, i), 0) for i in range(n)] + [((2 * n * 3 + 1, e + i, e + (i + 1) % n), 0) for i in range(n)]
    if sum(np.dot(V[a], np.cross(V[b], V[c])) for (a, b, c), _ in F) < 0:
        F = [(t[::-1], g) for t, g in F]
    for g in range(4):
        G = [t for t, h in F if h == g]
        m.add(V, G, "body", tones[g], [[(0, 0)] * 3] * len(G), jitter=0, flat=True)
    r = rows[0][0]
    m.tube([(r[i] * math.cos(A[i]), 0, r[i] * math.sin(A[i])) for i in range(n)], RIM_R, n=6, mat="rim", closed=True, jitter=0)


# ---------- rig ----------
SH, EL, WR = (0.33, 0, 0.68), (0.43, 0.02, 0.495), (0.47, -0.05, 0.31)
HIP, KN, AN = (0.085, 0, 0.56), (0.085, -0.012, 0.31), (0.085, 0, 0.058)


def side(p, s):
    return Vector((p[0] * s, p[1], p[2]))


def bones():
    """name: (head, tail, parent). _l is the agent's own left = +X."""
    e = Vector((0, 0, CZ)) + Vector(EYE)
    B = {"root": ((0, 0, 0), (0, 0, 0.15), None), "ring_anchor": ((0, 0, 0), (0, 0, 0.05), "root"),
         "body": ((0, 0, CZ), (0, 0, CZ + 0.2), "root"), "label_anchor": ((0, 0, 1.24), (0, 0, 1.29), "body")}
    for n, s in (("l", 1), ("r", -1)):
        c = side(e, s)
        B[f"eye_{n}"] = (c, c + Vector((0, 0, 0.06)), "body")
        B[f"pupil_{n}"] = (c, c + Vector((0, 0, 0.03)), f"eye_{n}")
        B[f"upper_arm_{n}"] = (side(SH, s), side(EL, s), "body")
        B[f"lower_arm_{n}"] = (side(EL, s), side(WR, s), f"upper_arm_{n}")
        w = side(WR, s)
        B[f"hand_{n}"] = (w, w + (w - side(EL, s)).normalized() * 0.07, f"lower_arm_{n}")
        B[f"upper_leg_{n}"] = (side(HIP, s), side(KN, s), "body")
        B[f"lower_leg_{n}"] = (side(KN, s), side(AN, s), f"upper_leg_{n}")
        B[f"foot_{n}"] = (side(AN, s), side(AN, s) + Vector((0, -0.11, -0.02)), f"lower_leg_{n}")
    return B


def make_rig():
    arm = bpy.data.armatures.new("agent_rig")
    ob = bpy.data.objects.new("agent_rig", arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for n, (h, t, p) in bones().items():
        b = arm.edit_bones.new(n)
        b.head, b.tail, b.use_connect = h, t, False
        if p:
            b.parent = arm.edit_bones[p]
    bpy.ops.object.mode_set(mode="OBJECT")
    for name, (m, W) in {"eyes": eyes(), "limbs": limbs()}.items():
        root = m.build()
        me = next(c for c in root.children)
        me.parent, me.name = ob, name
        bpy.data.objects.remove(root)
        for i, w in enumerate(W):
            for b, x in w.items():
                g = me.vertex_groups.get(b) or me.vertex_groups.new(name=b)
                g.add([i], x, "REPLACE")
        mod = me.modifiers.new("rig", "ARMATURE")
        mod.object = ob
    return ob


class Skin:
    """Records which bones the vertices added inside `with` belong to."""

    def __init__(self, m):
        self.m, self.W = m, []

    def count(self):
        return sum(len(v) for v in self.m.v)

    def bind(self, weights):
        n = self.count() - len(self.W)
        self.W += weights if isinstance(weights, list) else [weights] * n
        assert len(self.W) == self.count()


def cap(m, r, loc, scale, angles, n, col):
    """Front part of a ball, pole towards the viewer (-Y); `angles` from the pole in degrees."""
    p = [(r * math.sin(math.radians(a)), r * math.cos(math.radians(a))) for a in angles[::-1]]
    m.lathe(p, loc, (90, 0, 0), n, "eye", col, (scale[0], scale[2], scale[1]), jitter=0)


def eyes():
    m = Model("eyes", "agent_part", ["floor"], None, RIG_MATS)
    k = Skin(m)
    for n, s in (("l", 1), ("r", -1)):
        x, y, z = EYE[0] * s, EYE[1], EYE[2] + CZ
        cap(m, 0.075, (x, y, z), (1, 0.72, 1.06), [0, 30, 60, 90, 125], 14, None)
        k.bind({f"eye_{n}": 1.0})
        cap(m, 0.041, (x - 0.012 * s, y - 0.0365, z - 0.004), (1, 0.52, 1.1), [0, 50, 90], 12, PUPIL)
        cap(m, 0.013, (x - 0.012 * s + 0.013, y - 0.0545, z + 0.016), (1, 0.5, 1), [0, 80], 6, None)
        k.bind({f"pupil_{n}": 1.0})
    return m, k.W


def limb(m, k, a, b, c, r, up, lo):
    """Bendy stick through three joints with a soft middle joint."""
    a, b, c = Vector(a), Vector(b), Vector(c)
    T = [0, 0.8, 0.94, 1.06, 1.2, 2.0]
    pts = [a.lerp(b, t) if t <= 1 else b.lerp(c, t - 1) for t in T]
    m.tube(pts, r, n=6, mat="limb", col=LIMB, jitter=0, cap=False)
    w = []
    for t in T:
        x = min(max((t - 0.85) / 0.3, 0), 1)
        w += [{up: 1 - x, lo: x}] * 6
    k.bind([{b: v for b, v in d.items() if v > 0} for d in w])


def loft(m, rows, col, n=10):
    """Rounded shape from rows (centre, half width, half length): stacked ovals along Z."""
    V = [(c[0] + w * math.cos(2 * math.pi * i / n), c[1] + l * math.sin(2 * math.pi * i / n), c[2]) for c, w, l in rows for i in range(n)]
    F = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(len(rows) - 1) for i in range(n)]
    F += [tuple(range((len(rows) - 1) * n, len(rows) * n))]
    m.add(V, F, "limb", col, None, jitter=0)


def limbs():
    m = Model("limbs", "agent_part", ["floor"], None, RIG_MATS)
    k = Skin(m)
    for n, s in (("l", 1), ("r", -1)):
        limb(m, k, side(SH, s), side(EL, s), side(WR, s), 0.0165, f"upper_arm_{n}", f"lower_arm_{n}")
        w, d = side(WR, s), (side(WR, s) - side(EL, s)).normalized()
        turn = Vector((0, 0, 1)).rotation_difference(d).to_euler()       # mitten: one soft paddle and a thumb
        p = [(0, -0.004), (0.022, 0.002), (0.035, 0.03), (0.032, 0.066), (0.016, 0.092), (0, 0.097)]
        m.lathe(p, w, [math.degrees(q) for q in turn], 8, "limb", HAND, (0.72, 1.08, 1), jitter=0)
        a = w + d * 0.022 + Vector((-0.004 * s, -0.024, 0))
        m.tube([a, a + d * 0.018 + Vector((-0.008 * s, -0.024, 0)), a + d * 0.038 + Vector((-0.01 * s, -0.03, 0))], [0.014, 0.0145, 0.007], n=5, mat="limb", col=HAND, jitter=0)
        k.bind({f"hand_{n}": 1.0})
        limb(m, k, side(HIP, s), side(KN, s), side(AN, s), 0.0185, f"upper_leg_{n}", f"lower_leg_{n}")
        x, y, z = side(AN, s)
        c = y - 0.035
        loft(m, [((x, c, 0.001), 0.041, 0.075), ((x, c, 0.017), 0.043, 0.078)], LIMB)
        loft(m, [((x, c, 0.0165), 0.0445, 0.08), ((x, c, 0.036), 0.043, 0.076), ((x, c + 0.012, 0.056), 0.031, 0.052), ((x, y, 0.072), 0.026, 0.028), ((x, y, 0.086), 0.026, 0.026)], SHOE)
        k.bind({f"foot_{n}": 1.0})
    return m, k.W


# ---------- posing ----------
class Poser:
    """Poses are given as targets for hands and feet; the joints are solved here."""

    def __init__(self, ob):
        self.ob = ob
        self.rest = {b.name: b.matrix_local.copy() for b in ob.data.bones}
        self.parent = {b.name: b.parent.name if b.parent else None for b in ob.data.bones}
        self.last = {}
        for p in ob.pose.bones:
            p.rotation_mode = "QUATERNION"

    def key(self, frame, loc=(0, 0, 0), rot=(0, 0, 0), feet=None, hands=None, toe=(0, 0), hips=None,
            knee=(0, -1, 0.15), elbow=(0.5, 0.8, -0.3), palm=None, look=(0, 0), blink=1.0):
        """loc / rot: body offset and lean (degrees: x < 0 leans back, z turns).
        feet / hands: [left, right] targets in metres, in agent space."""
        P = {"root": self.rest["root"].copy()}
        piv = Vector((0, 0, CZ))
        B = Matrix.Translation(Vector(loc) + piv) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4() @ Matrix.Translation(-piv)
        P["body"] = B @ self.rest["body"]
        feet = feet or [side(AN, 1), side(AN, -1)]
        hands = hands or [B @ side(WR, 1), B @ side(WR, -1)]
        extra = {}
        for i, (n, s) in enumerate((("l", 1), ("r", -1))):
            hip = Vector(hips[i]) if hips else B @ side(HIP, s)
            f = self.two(P, f"upper_leg_{n}", f"lower_leg_{n}", hip, Vector(feet[i]), Vector((knee[0] * s, *knee[1:])))
            tr = Matrix.Rotation(math.radians(toe[i]), 4, "X")
            P[f"foot_{n}"] = Matrix.Translation(f) @ tr @ self.rest[f"foot_{n}"].to_3x3().to_4x4()
            w = self.two(P, f"upper_arm_{n}", f"lower_arm_{n}", B @ side(SH, s), Vector(hands[i]), Vector((elbow[0] * s, *elbow[1:])))
            d = Vector(palm) if palm else (w - P[f"lower_arm_{n}"].translation)
            P[f"hand_{n}"] = self.aim(f"hand_{n}", w, d)
            extra[f"eye_{n}"] = Matrix.Diagonal((1, blink, 1, 1))
            extra[f"pupil_{n}"] = Matrix.Translation((look[0], look[1], 0))
        for n, M in P.items():
            p = self.parent[n]
            base = P[p] @ self.rest[p].inverted() @ self.rest[n] if p else self.rest[n]
            self.put(n, base.inverted() @ M, frame, loc=n in ("body", "upper_leg_l", "upper_leg_r"))
        for n, M in extra.items():
            self.put(n, M, frame, loc="pupil" in n, scale="eye" in n)

    def put(self, n, M, frame, loc=False, scale=False):
        pb = self.ob.pose.bones[n]
        l, q, s = M.decompose()
        if n in self.last and self.last[n].dot(q) < 0:
            q = -q
        self.last[n] = q.copy()
        pb.location, pb.rotation_quaternion, pb.scale = l, q, s
        pb.keyframe_insert("rotation_quaternion", frame=frame)
        if loc:
            pb.keyframe_insert("location", frame=frame)
        if scale:
            pb.keyframe_insert("scale", frame=frame)

    def aim(self, bone, head, d):
        r = self.rest[bone].to_3x3()
        y = r.col[1]
        return Matrix.Translation(head) @ (y.rotation_difference(d).to_matrix() @ r).to_4x4()

    def two(self, P, up, lo, a, t, pole):
        b = self.ob.data.bones
        l1, l2 = b[up].length, b[lo].length
        d = t - a
        L = min(max(d.length, abs(l1 - l2) + 1e-3), (l1 + l2) * 0.999)
        u = d.normalized()
        t = a + u * L
        k = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
        h = math.sqrt(max(l1 * l1 - k * k, 0))
        v = (pole - u * pole.dot(u)).normalized()
        j = a + u * k + v * h
        P[up], P[lo] = self.aim(up, a, j - a), self.aim(lo, j, t - j)
        return t


def wave(p, k=1, ph=0.0):
    return math.sin(2 * math.pi * (p * k + ph))


def blinks(p, at, w=0.03):
    """Eye height for a blink centred on each phase in `at`."""
    return min(1 - 0.92 * max(0, 1 - abs((p - a + 0.5) % 1 - 0.5) / w) for a in at)


def ease(x):
    x = min(max(x, 0), 1)
    return x * x * (3 - 2 * x)


def pulse(p, a, b, c, d):
    """0 before a, 1 between b and c, 0 after d."""
    return ease((p - a) / (b - a)) * (1 - ease((p - c) / (d - c)))


def blend(a, b, t):
    """Mix two poses key by key."""
    def mix(x, y):
        if isinstance(x, (int, float)):
            return x + (y - x) * t
        return type(x)(mix(i, j) for i, j in zip(x, y)) if isinstance(x, (tuple, list)) else x
    return {k: mix(a[k], b[k]) for k in a}


SEAT_Z = SEAT - (CZ - R)
STAND = dict(loc=(0, 0, 0), rot=(0, 0, 0), feet=[(0.085, 0, 0.058), (-0.085, 0, 0.058)], toe=(0, 0),
             hands=[(0.47, -0.05, 0.31), (-0.47, -0.05, 0.31)], knee=(0, -1, 0.15), elbow=(0.5, 0.8, -0.3), look=(0, 0), blink=1.0)
SEATED = dict(loc=(0, 0, SEAT_Z), rot=(-4, 0, 0), feet=[(0.1, -0.33, 0.33), (-0.1, -0.33, 0.33)], toe=(-8, -8),
              hands=[(0.27, -0.24, 0.575), (-0.27, -0.24, 0.575)], knee=(0, -1, 1), elbow=(1, 0.5, -0.1), look=(0, 0), blink=1.0)
AT_DESK = dict(SEATED, loc=(0, -0.045, SEAT_Z), rot=(6, 0, 0), toe=(-6, -6), elbow=(1, 0.3, -0.5),
               hands=[(0.13, -0.35, 0.8), (-0.13, -0.35, 0.8)])


def pose(base, **kw):
    return {**base, **kw}


# Every clip: function(phase 0..1) -> pose. Looped clips return the same pose for 0 and 1.
def walk(p):
    """In place; the floor passes at 0.53 m/s."""
    feet, toe, hands = [], [], []
    for s, ph in ((1, 0.0), (-1, 0.5)):
        q = (p + ph) % 1
        if q < 0.6:
            y, t = -0.16 + 0.32 * q / 0.6, max(0, (q - 0.42) / 0.18) * 26 - max(0, (0.1 - q) / 0.1) * 16
            z = 0.045 * max(0, (q - 0.42) / 0.18)
        else:
            u = (q - 0.6) / 0.4
            y, z, t = 0.16 - 0.32 * ease(u), 0.045 * (1 - u) + 0.085 * math.sin(math.pi * u), 26 - 42 * ease(u)
        feet.append((0.085 * s, y, AN[2] + z))
        toe.append(t)
        w = wave(p, 1, ph + 0.3)
        hands.append((0.455 * s, 0.17 * w - 0.05, 0.36 + 0.05 * abs(w) - 0.03 * w))
    return pose(STAND, loc=(0.012 * wave(p, 1, 0.05), 0, -0.022 + 0.016 * wave(p, 2, -0.1)), rot=(4, 3.5 * wave(p, 1, 0.05), 5 * wave(p, 1, 0.25)),
                feet=feet, toe=toe, hands=hands, blink=blinks(p, [0.85], 0.07))


def sit_idle(p):
    sw = [0.02 * wave(p, 3), 0.02 * wave(p, 3, 0.4)]
    return pose(SEATED, loc=(0, 0, SEAT_Z + 0.006 * wave(p, 4)), rot=(-4 + 1.2 * wave(p, 4), 3 * (wave(p, 1, 0.3) - wave(0, 1, 0.3)), 13 * wave(p) + 5 * (wave(p, 2, 0.1) - wave(0, 2, 0.1))),
                feet=[(0.1, -0.33 + sw[0], 0.33), (-0.1, -0.33 + sw[1], 0.33)],
                look=(0.011 * wave(p, 1, -0.06), 0.004 * wave(p, 2)), blink=blinks(p, [0.2, 0.55, 0.6]))


def sit_down(p):
    """Starts standing 0.45 m in front of the seat origin, hops back onto it."""
    front = pose(STAND, loc=(0, -0.45, 0), feet=[(0.085, -0.45, 0.058), (-0.085, -0.45, 0.058)], hands=[(0.47, -0.5, 0.31), (-0.47, -0.5, 0.31)])
    dip, t = pulse(p, 0, 0.22, 0.22, 0.4), ease((p - 0.25) / 0.45)
    q = blend(front, SEATED, t)
    x, y, z = q["loc"]
    settle = pulse(p, 0.66, 0.76, 0.76, 1.0)
    q["loc"] = (x, y, z - 0.07 * dip + 0.09 * math.sin(math.pi * t) - 0.02 * settle)
    q["rot"] = (q["rot"][0] + 9 * dip - 6 * settle, 0, 0)
    lift = 0.05 * math.sin(math.pi * ease((p - 0.3) / 0.45))
    q["feet"] = [(a, b, c + lift) for a, b, c in q["feet"]]
    flare = math.sin(math.pi * t)
    q["hands"] = [(a + (0.1 if a > 0 else -0.1) * flare, b, c + 0.14 * flare) for a, b, c in q["hands"]]
    q["look"] = (0, -0.008 * dip)
    return q


def stand_up(p):
    return sit_down(1 - p)


def think(p):
    turn = 22 * wave(p)
    tap = 0.012 * max(0, wave(p, 6))
    a = math.radians(turn)
    chin = lambda x, y: (x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a))
    return pose(STAND, loc=(0, 0, 0.006 * wave(p, 2)), rot=(-4, 4 * wave(p, 1, 0.12) - 4 * wave(0, 1, 0.12), turn),
                hands=[(*chin(0.17, -0.27), 0.5), (*chin(-0.09, -0.265), 0.57 + tap)], elbow=(0.8, 0.1, -1),
                look=(0.01 * wave(p, 1, 0.2), 0.012), blink=blinks(p, [0.3, 0.8]))


def read(p):
    """Eyes run along the lines of the screen."""
    line = (p * 5) % 1
    scan = line / 0.8 if line < 0.8 else 1 - (line - 0.8) / 0.2
    return pose(AT_DESK, loc=(0, -0.07, SEAT_Z + 0.004 * wave(p, 2)), rot=(10 + 1.2 * wave(p, 2), 0, 2.5 * wave(p)),
                hands=[(0.2, -0.34, 0.785), (-0.2, -0.34, 0.785)], look=(-0.012 + 0.024 * scan, 0.004 - 0.008 * p if p < 0.96 else 0.004 - 0.2 * (1 - p)), blink=blinks(p, [0.42, 0.9]))


def write(p):
    """Steady typing at a 0.75 m desk."""
    t = [max(0, wave(p, 7)), max(0, wave(p, 7, 0.5))]
    x = [0.012 * wave(p, 3), 0.012 * wave(p, 2)]
    return pose(AT_DESK, loc=(0, -0.045, SEAT_Z + 0.004 * wave(p, 7)), rot=(6 + 0.8 * wave(p, 2), 0, 3 * wave(p)),
                hands=[(0.12 + x[0], -0.35, 0.8 + 0.022 * t[0]), (-0.12 + x[1], -0.35, 0.8 + 0.022 * t[1])],
                look=(0.009 * wave(p), -0.006), blink=blinks(p, [0.7], 0.05))


def code(p):
    """Fast typing, leaning in, short glances up."""
    t = [max(0, wave(p, 13)), max(0, wave(p, 13, 0.5))]
    x = [0.035 * wave(p, 4), 0.035 * wave(p, 5)]
    up = pulse(p, 0.55, 0.6, 0.72, 0.78)
    return pose(AT_DESK, loc=(0, -0.06, SEAT_Z + 0.008 * abs(wave(p, 13))), rot=(10 - 4 * up, 2 * wave(p, 2), 4 * wave(p)),
                hands=[(0.13 + x[0], -0.36, 0.795 + 0.035 * t[0]), (-0.13 + x[1], -0.36, 0.795 + 0.035 * t[1])],
                look=(0.008 * wave(p, 2), -0.008 + 0.014 * up), blink=blinks(p, [0.56]))


def run_wait(p):
    """Chin on one hand, the other hand drums on the desk."""
    burst = pulse(p, 0.05, 0.1, 0.4, 0.45) + pulse(p, 0.55, 0.6, 0.85, 0.9)
    d = abs(math.sin(2 * math.pi * p * 9)) * burst
    return pose(AT_DESK, loc=(0.02, -0.05, SEAT_Z + 0.005 * wave(p)), rot=(5, 5 + 1.5 * wave(p), 5 * wave(p)),
                hands=[(0.12, -0.3, 0.73), (-0.23, -0.35, 0.79 + 0.028 * d)], elbow=(1, 0, -0.8),
                look=(0.012 * wave(p), 0.006), blink=blinks(p, [0.48, 0.52, 0.95]))


def meeting_listen(p):
    nod = pulse(p, 0.2, 0.25, 0.25, 0.31) + pulse(p, 0.31, 0.36, 0.36, 0.43) + 0.8 * pulse(p, 0.7, 0.76, 0.76, 0.83)
    return pose(AT_DESK, loc=(0, -0.02, SEAT_Z + 0.004 * wave(p, 3) - 0.008 * nod), rot=(1 + 8 * nod, 3 * wave(p), 5 * wave(p)),
                hands=[(0.075, -0.35, 0.79), (-0.075, -0.35, 0.79)], look=(0.004 * wave(p, 2), 0.004 - 0.004 * nod), blink=blinks(p, [0.12, 0.6]))


def assign_talk(p):
    """Right arm points at a screen behind the agent's right side, left hand explains."""
    pt = pulse(p, 0.06, 0.16, 0.44, 0.54) + pulse(p, 0.6, 0.68, 0.84, 0.94)
    talk = wave(p, 6)
    q = blend(pose(STAND, hands=[(0.36, -0.27, 0.6), (-0.36, -0.26, 0.58)]),
              pose(STAND, rot=(-3, 6, -14), hands=[(0.42, -0.22, 0.56), (-0.66, 0.0, 0.93)], look=(-0.012, 0.006)), pt)
    l, r = q["hands"]
    q["hands"] = [(l[0] + 0.03 * wave(p, 3), l[1], l[2] + 0.05 * talk), (r[0], r[1], r[2] + 0.025 * wave(p, 5) + 0.02 * talk * (1 - pt))]
    q["loc"] = (0, 0, 0.01 * abs(wave(p, 6)) - 0.004)
    q["blink"] = blinks(p, [0.56, 0.97])
    return q


SHEET = (-0.2, -0.3, 0.62)     # right hand holding a sheet of paper in front


def report_walk(p):
    q = walk(p)
    q["hands"] = [q["hands"][0], (SHEET[0], SHEET[1], SHEET[2] + 0.012 * wave(p, 2))]
    q["elbow"] = (1, 0.5, -0.6)
    return q


def report_talk(p):
    b = abs(wave(p, 3))
    return pose(STAND, loc=(0, 0, 0.022 * b - 0.012), rot=(2 + 2 * wave(p, 3), 3 * wave(p), 6 * wave(p)),
                hands=[(0.36 + 0.05 * wave(p, 2), -0.28, 0.62 + 0.08 * wave(p, 3)), (SHEET[0], SHEET[1], SHEET[2] + 0.02 * b)],
                elbow=(1, 0.5, -0.6), look=(0.006 * wave(p), 0.003 - 0.01 * pulse(p, 0.4, 0.46, 0.56, 0.62)), blink=blinks(p, [0.42, 0.9]))


def wait_user(p):
    b = abs(wave(p, 1))
    return pose(STAND, loc=(0, 0, 0.03 * b - 0.015), rot=(-4, -4 + 2 * wave(p, 2), 0),
                hands=[(0.47 + 0.05 * wave(p, 2), -0.06, 1.06 + 0.015 * b), (-0.47, -0.05, 0.32 + 0.02 * b)],
                elbow=(1, 0.2, 0.1), look=(0, 0.008), blink=blinks(p, [0.25], 0.05))


def wave_bye(p):
    up = pulse(p, 0.0, 0.2, 0.8, 1.0)
    q = blend(STAND, pose(STAND, rot=(-3, 5, 0), hands=[(0.47, -0.05, 0.31), (-0.47, -0.08, 1.05)], look=(0, 0.004), elbow=(1, 0.2, 0.0)), up)
    x, y, z = q["hands"][1]
    q["hands"][1] = (x + 0.13 * wave(p, 4) * up * up, y, z)
    q["loc"] = (0, 0, 0.012 * abs(wave(p, 4)) * up)
    q["blink"] = blinks(p, [0.9], 0.05)
    return q


def drink_tea(p):
    """Right hand holds a tulip glass; one sip per loop."""
    sip = pulse(p, 0.3, 0.42, 0.56, 0.68)
    hold = pose(STAND, rot=(0, 2, 0), hands=[(0.47, -0.05, 0.31), (-0.22, -0.32, 0.56)], elbow=(1, 0.3, -0.8))
    q = blend(hold, pose(hold, rot=(-9, 0, 0), hands=[(0.46, -0.03, 0.31), (-0.07, -0.29, 0.62)], look=(0, -0.006)), sip)
    q["loc"] = (0, 0, 0.005 * wave(p, 2))
    q["rot"] = (q["rot"][0], q["rot"][1], 7 * wave(p) * (1 - sip))
    q["blink"] = min(1 - 0.75 * pulse(p, 0.4, 0.45, 0.55, 0.6), blinks(p, [0.85]))
    return q


def done_jump(p):
    crouch = pulse(p, 0, 0.2, 0.2, 0.34) + 0.8 * pulse(p, 0.68, 0.76, 0.76, 1.0)
    air = min(max((p - 0.28) / 0.42, 0), 1)
    h = 0.24 * 4 * air * (1 - air)
    up = pulse(p, 0.2, 0.36, 0.6, 0.85)
    q = blend(STAND, pose(STAND, hands=[(0.5, -0.06, 1.02), (-0.5, -0.06, 1.02)], elbow=(1, 0.3, 0.0), look=(0, 0.01)), up)
    q["loc"] = (0, 0, h - 0.1 * crouch)
    q["rot"] = (7 * crouch - 5 * up, 0, 0)
    q["hands"] = [(x, y + 0.1 * crouch, z + h - 0.03 * crouch) for x, y, z in q["hands"]]
    tuck = 0.07 * 4 * air * (1 - air)
    q["feet"] = [(0.085 + 0.4 * tuck, 0.3 * tuck, 0.058 + h + tuck * 0.6), (-0.085 - 0.4 * tuck, 0.3 * tuck, 0.058 + h + tuck * 0.6)]
    q["toe"] = (300 * tuck, 300 * tuck)
    q["blink"] = 1 - 0.7 * pulse(p, 0.35, 0.42, 0.6, 0.68)
    return q


def error_slump(p):
    sigh = pulse(p, 0.3, 0.45, 0.5, 0.75)
    return pose(STAND, loc=(0, -0.03, -0.085 + 0.018 * sigh), rot=(19 - 5 * sigh, 3, 3 * wave(p)),
                feet=[(0.12, 0.02, 0.058), (-0.12, 0.02, 0.058)], hands=[(0.36 + 0.012 * wave(p), -0.22, 0.215), (-0.36 + 0.012 * wave(p), -0.22, 0.215)],
                elbow=(0.6, 0.6, 0), look=(0.003 * wave(p), -0.016), blink=min(0.58, blinks(p, [0.2, 0.6], 0.05)))


# name: (function, frames at 30 fps, looped)
CLIPS = {
    "walk": (walk, 30, True), "sit_down": (sit_down, 33, False), "stand_up": (stand_up, 33, False),
    "sit_idle": (sit_idle, 180, True), "think": (think, 150, True), "read": (read, 180, True), "write": (write, 60, True),
    "code": (code, 60, True), "run_wait": (run_wait, 120, True), "meeting_listen": (meeting_listen, 150, True),
    "assign_talk": (assign_talk, 150, True), "report_walk": (report_walk, 30, True), "report_talk": (report_talk, 90, True),
    "wait_user": (wait_user, 60, True), "wave_bye": (wave_bye, 60, False), "drink_tea": (drink_tea, 150, True),
    "done_jump": (done_jump, 39, False), "error_slump": (error_slump, 120, True),
}


def make_clips(ob, names=None):
    ob.animation_data_create()
    for name, (fn, n, _) in CLIPS.items():
        if names and name not in names:
            continue
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        ob.animation_data.action = act
        k = Poser(ob)
        for f in range(n + 1):
            k.key(f, **fn(f / n))
    return ob


def build_rig():
    reset()
    bpy.context.scene.render.fps = 30
    return make_clips(make_rig())


FILES = {f"agents/body_{n}.glb": (lambda n=n: [body(n)]) for n in BODY_MATS}


def models():
    return [body(n) for n in BODY_MATS]
