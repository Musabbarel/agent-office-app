"""Decor for the brick loft: plants, rugs, pictures, machines, desk items, lamps.

One function per model, one .glb per group (see FILES at the bottom). Shared
materials come from kit.LIB; paint, gloss, fabric, hide and leaf take their colour
from `col`. Everything faces the front (-Y); inside `with facing(m)` local x is
right, y is up and z points out of the wall, which suits flat upright things.
"""
import math

from kit import LIB, Model, Vector, mat, xf

MATS = {
    "hide": mat("#ffffff", "leather", 0.4),                        # leather, colour from `col`
    "rug_kilim": mat("#ffffff", "rug_kilim", None, rough=0.95),
    "rug_stripe": mat("#ffffff", "rug_stripe", None, rough=0.95),
    "art_arches": mat("#ffffff", "art_arches", None, rough=0.45, color_only=True),
    "art_shapes": mat("#ffffff", "art_shapes", None, rough=0.45, color_only=True),
    "neon": mat("#3a0d06", None, rough=0.3, emit="#ff3a10", emit_strength=2.6),
    "matte": mat("#ffffff", None, rough=0.75, double=True),        # smooth card, print, powder coat; `col`
    "paper": mat("#f7f3ea", None, rough=0.9, double=True),
    "cork": mat("#c98f55", "plaster", 0.25, nrm=1.6),
    "card": mat("#c1925f", "plaster", 0.6),
    "marquee": mat("#fff0d0", None, rough=0.4, emit="#ffdca0", emit_strength=1.6),
    "opal": mat("#fff4e0", None, rough=0.35, emit="#ffd49a", emit_strength=3.0),
    "spruce": mat("#d39a5a", "wood", 0.8, rough=0.8),
    "bark": mat("#7a5a40", "plaster", 0.2, nrm=2.0),
}
# Files whose `screen` shows the task board instead of code.
BOARD = {"screen": LIB["screen_board"]}

UP = Vector((0, 0, 1))
GREENS = ["#68b244", "#78c04c", "#57a43c", "#8cca58", "#60aa48"]
BLACK, IVORY, RED = "#232326", "#f1ead9", "#c2281f"


# ---------- helpers ----------
def model(name, typ, placement=("floor",), extra=None):
    return Model(name, typ, list(placement), None, {**MATS, **(extra or {})})


def facing(m, loc=(0, 0, 0), lean=0):
    """Local x right, y up, z out to the viewer; lean tilts the top backwards."""
    return m.at(loc, (90 - lean, 0, 0))


def polar(az, r=1.0, z=0.0):
    return Vector((math.cos(az) * r, math.sin(az) * r, z))


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(pts, sub=4, closed=False):
    """Catmull-Rom curve through pts."""
    P, out = [Vector(p) for p in pts], []
    n = len(P)
    for i in range(n if closed else n - 1):
        if closed:
            a, b, c, d = P[i - 1], P[i], P[(i + 1) % n], P[(i + 2) % n]
        else:
            a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, n - 1)]
        for k in range(sub):
            t = k / sub
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return out if closed else out + [P[-1]]


def loft(m, sections, n=20, power=3.0, **kw):
    """Closed soft body from super-ellipse sections [(z, width, depth, y), ...]."""
    V, F = [], []
    for z, w, d, y in sections:
        for i in range(n):
            a = 2 * math.pi * i / n
            c, s = math.cos(a), math.sin(a)
            V.append((math.copysign(abs(c) ** (2 / power), c) * w / 2, y + math.copysign(abs(s) ** (2 / power), s) * d / 2, z))
    for k in range(len(sections) - 1):
        for i in range(n):
            j = (i + 1) % n
            F.append((k * n + i, k * n + j, k * n + n + j, k * n + n + i))
    last = (len(sections) - 1) * n
    F += [tuple(range(n))[::-1], tuple(range(last, last + n))]
    m.add(V, F, kw.pop("mat", "fabric"), kw.pop("col", None), None, **kw)


def gored(m, profile, gores, depth, sub=4, mat="hide", col=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Lathe whose surface bulges between `gores` seams (poufs, folded umbrellas)."""
    n = gores * sub
    V, F, uv = [], [], []
    for r, z in profile:
        for i in range(n):
            a, k = 2 * math.pi * i / n, abs(math.sin(math.pi * i / sub))
            rr = r * (1 - depth * (1 - k**0.6))
            V.append((rr * math.cos(a), rr * math.sin(a), z))
    for k in range(len(profile) - 1):
        for i in range(n):
            j = (i + 1) % n
            F.append((k * n + i, k * n + j, k * n + n + j, k * n + n + i))
            uv.append([(i / sub * 0.6, profile[k][1] * 2 + k), ((i + 1) / sub * 0.6, profile[k][1] * 2 + k),
                       ((i + 1) / sub * 0.6, profile[k + 1][1] * 2 + k), (i / sub * 0.6, profile[k + 1][1] * 2 + k)])
    with m.at(loc, rot):
        m.add(V, F, mat, col, uv)


def patch(m, w, h, loc=(0, 0, 0), rot=(0, 0, 0), mat="paper", col=None, curl=0.0, seg=1, uv01=False):
    """Thin sheet in the local xy-plane facing +z; `curl` lifts its near end."""
    V, F, uv = [], [], []
    for i in range(seg + 1):
        t = i / seg
        V += [(-w / 2, h * (0.5 - t), curl * t * t), (w / 2, h * (0.5 - t), curl * t * t)]
        if i:
            k = 2 * i
            F.append((k, k + 1, k - 1, k - 2))
            a, b = 1 - t, 1 - (i - 1) / seg
            uv.append([(0, a), (1, a), (1, b), (0, b)])
    with m.at(loc, rot):
        m.add(V, F, mat, col, uv if uv01 else None)


def disc(m, r, h, loc, n=12, **kw):
    """Flat round plate standing on loc, without a hidden underside."""
    m.lathe([(r, 0), (r, h), (0, h)], loc, n=n, **kw)


def page(m, w, h, curl, head, col=None, lines=12, gap=0.0165, thick=0.0042):
    """Printed sheet: coloured heading and lines of text that follow the curl."""
    seg = 4
    patch(m, w, h, curl=curl, seg=seg, col=col)

    def line(y, length, t, c):
        f = (0.5 - y / h) * seg                               # height on the bent sheet
        z = lerp((int(f) / seg) ** 2, ((int(f) + 1) / seg) ** 2, f - int(f)) * curl
        patch(m, length, t, (-w * 0.4 + length / 2, y, z + 0.0009), mat="matte", col=c)

    line(h * 0.41, w * 0.45, thick * 2.4, head)
    for k in range(lines):
        if k != lines // 2:
            line(h * 0.32 - gap * k, w * m.rng.uniform(0.5, 0.8), thick, "#7b7f88")


# ---------- plants ----------
def pot(m, r, h, col, z=0.0, taper=0.78, mat="paint", rim=0.014, n=24, saucer=False):
    """Round pot with a thick rim and soil. Returns the height of the soil."""
    b, wall, s = r * taper, max(r * 0.1, 0.0095), z + h - r * 0.2
    p = [(0, 0), (b - 0.006, 0), (b, 0.006), (lerp(b, r, 0.8), h * 0.8)]
    if rim:
        p += [(r, h * 0.82), (r + rim * 0.3, h * 0.84), (r + rim * 0.3, h - 0.006)]
    p += [(r - 0.004, h), (r - wall + 0.004, h), (r - wall, h - 0.008), (r - wall * 1.2, h - r * 0.3)]
    m.lathe(p, (0, 0, z), n=n, mat=mat, col=col)
    m.lathe([(r - wall, 0), (r * 0.5, r * 0.05), (0, r * 0.07)], (0, 0, s), n=max(8, n // 2), mat="soil")
    if saucer:
        m.lathe([(0, 0), (b * 1.1, 0), (b * 1.25, r * 0.12), (b * 1.18, r * 0.12), (b * 1.02, 0.004)], (0, 0, z + 0.001), n=n, mat=mat, col=col)
    return s


def arch(base, az, length, e0, e1, n=8, sway=0.0):
    """Stem that leaves base in direction az and bends from elevation e0 to e1 (degrees)."""
    p, pts = Vector(base), [Vector(base)]
    for i in range(n):
        t = (i + 0.5) / n
        e = math.radians(lerp(e0, e1, t))
        a = az + sway * t
        p = p + Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))) * (length / n)
        pts.append(p)
    return pts


def along(pts, t):
    """Point and direction at t (0..1) on a polyline with even steps."""
    f = min(max(t, 0), 0.9999) * (len(pts) - 1)
    i = int(f)
    return pts[i].lerp(pts[i + 1], f - i), (pts[i + 1] - pts[i]).normalized()


def leaflets(m, items, col, sections=((0, 0), (0.4, 1), (1, 0))):
    """Many slim leaves in one go. items: (base, direction, normal, length, width, droop);
    sections: (place along the leaf, share of the width), 0 makes a point."""
    V, F, uv = [], [], []
    for base, d, nrm, L, w, droop in items:
        d = d.normalized()
        side = d.cross(nrm).normalized() * (w / 2)
        prev = None
        for t, k in sections:
            c = base + d * (L * t) - UP * (droop * L * t * t)
            row = [len(V)] if k == 0 else [len(V), len(V) + 1]
            V += [c[:]] if k == 0 else [(c - side * k)[:], (c + side * k)[:]]
            here = [(0.5, t)] if k == 0 else [(0.5 - k / 2, t), (0.5 + k / 2, t)]
            if prev:
                F.append((*prev[0], *row[::-1]))
                uv.append([*prev[1], *here[::-1]])
            prev = (row, here)
    m.add(V, F, "leaf", col, uv, jitter=0.05)


def frond(m, pts, pairs, length, width, col, start=0.18, sweep=35, lift=0.25, droop=0.5, sections=None, r=0.006):
    """Feather leaf: a rib along pts with pairs of leaflets, longest near the middle."""
    items = []
    for i in range(pairs):
        t = lerp(start, 0.985, i / (pairs - 1))
        p, T = along(pts, t)
        S = T.cross(UP)
        S = S.normalized() if S.length > 0.05 else Vector((1, 0, 0))
        N = S.cross(T)
        u = (t - start) / (1 - start)
        L = length * (0.3 + 0.95 * math.sin(math.pi * min(u * 0.8 + 0.16, 1)) ** 0.8) * (1 - 0.45 * u**4)
        a = math.radians(sweep + 38 * u**2 + m.rng.uniform(-5, 5))
        for s in (-1, 1):
            d = S * (s * math.cos(a)) + T * math.sin(a) + N * (lift + m.rng.uniform(-0.1, 0.1))
            items.append((p, d, N, L * m.rng.uniform(0.9, 1.08), width, droop * m.rng.uniform(0.7, 1.3)))
    leaflets(m, items, col, sections or ((0, 0), (0.4, 1), (1, 0)))
    k = len(pts) - 1
    m.tube(pts, [lerp(r, r * 0.25, i / k) for i in range(k + 1)], n=4, mat="leaf", col="#8fae4e", cap=False)


def split_leaf(m, base, tip, width, col, lobes=6, droop=0.35):
    """Broad heart-shaped leaf whose rim is cut into fingers (monstera)."""
    a, d = Vector(base), Vector(tip) - Vector(base)
    L = d.length
    S = d.cross(UP).normalized()
    N = S.cross(d).normalized()
    reach = [0.8, 1.0, 1.0, 0.88, 0.68, 0.42]
    lag = [-0.2, -0.07, 0.02, 0.08, 0.12, 0.13]
    V, F, uv = [], [], []

    def point(t, s, w):
        c = a + d * t + S * (s * w) + N * (0.3 * abs(s) * w - 0.3 * s * s * w) - UP * (droop * L * max(t, 0) ** 2 * 0.6)
        V.append(c[:])
        return len(V) - 1

    rib = [point(i / lobes, 0, 0) for i in range(lobes + 1)]
    for side in (-1, 1):
        for i in range(lobes):
            w = width / 2 * reach[i] * m.rng.uniform(0.94, 1.05)
            row, ruv = (rib[i], rib[i + 1]), ((0.5, i / lobes), (0.5, (i + 1) / lobes))
            for s, half in ((0.5, 0.56), (0.84, 0.44), (1.0, 0.16)):
                mid = (i + 0.5) / lobes + lag[i] * s
                lo, hi = mid - half / lobes, mid + half / lobes
                new, nuv = (point(lo, side * s, w), point(hi, side * s, w)), ((0.5 + side * s / 2, lo), (0.5 + side * s / 2, hi))
                q, u = [row[0], new[0], new[1], row[1]], [ruv[0], nuv[0], nuv[1], ruv[1]]
                F.append(tuple(q) if side > 0 else tuple(q[::-1]))
                uv.append(u if side > 0 else u[::-1])
                row, ruv = new, nuv
    m.add(V, F, "leaf", col, uv, jitter=0.06)


def fiddle_leaf():
    m = model("fiddle_leaf_a", "plant")
    R = m.rng
    s = pot(m, 0.19, 0.34, "#4b5a5c", mat="gloss", taper=0.8)
    stems = [([(0.01, 0, s), (0.03, 0.02, 0.62), (-0.02, 0.0, 1.0), (0.03, -0.02, 1.32), (0.02, 0.0, 1.5)], 24),
             ([(-0.02, 0.01, s), (-0.07, -0.02, 0.6), (-0.12, -0.05, 0.85), (-0.15, -0.05, 1.08)], 12),
             ([(0.02, -0.02, s), (0.08, 0.05, 0.55), (0.13, 0.09, 0.75), (0.15, 0.1, 0.92)], 9)]
    for pts, count in stems:
        pts = smooth(pts, 3)
        k = len(pts) - 1
        m.tube(pts, [lerp(0.015, 0.006, i / k) for i in range(k + 1)], n=7, mat="bark")
        for i in range(count):
            t = lerp(0.36, 1.0, i / (count - 1))
            p, _ = along(pts, t)
            az = i * 2.4 + R.uniform(-0.3, 0.3)
            e = math.radians(lerp(2, 68, t**2.5) + R.uniform(-10, 10))
            L = lerp(0.36, 0.23, t**3) * R.uniform(0.88, 1.12)
            d = polar(az, math.cos(e), math.sin(e))
            q = p + d * 0.035
            m.rod(p, q, 0.004, n=4, mat="leaf", col="#9bb65a", cap=False)
            m.leaf(q, q + d * L, L * R.uniform(0.66, 0.78), droop=R.uniform(0.12, 0.34), fold=0.22, seg=7, shape=0.56,
                   col=R.choice(GREENS) if t < 0.85 else "#8fc95c", jitter=0.06)
    return m


def palm():
    m = model("palm_a", "plant")
    R = m.rng
    s = pot(m, 0.185, 0.29, "#cf8a32", taper=0.8)
    for i in range(15):
        ring = i / 14
        az = i * 2.4 + R.uniform(-0.2, 0.2)
        e0 = lerp(89, 64, ring) + R.uniform(-3, 3)
        L = lerp(1.38, 0.95, ring) * R.uniform(0.95, 1.05)
        pts = arch(polar(az, 0.03 + 0.05 * ring, s - 0.01), az, L, e0, lerp(34, -48, ring), 9, R.uniform(-0.35, 0.35))
        frond(m, pts, 27, 0.25, 0.026, R.choice(GREENS), start=0.24, droop=0.4, lift=0.3, r=0.009,
              sections=((0, 0.35), (0.3, 1), (0.7, 0.7), (1, 0)))
    for i in range(6):
        m.tube(arch(polar(i, 0.045, s - 0.01), i, 0.2, 86, 80, 2), [0.017, 0.013, 0.006], n=6, mat="leaf", col="#a9a35c")
    return m


def monstera():
    m = model("monstera_a", "plant")
    R = m.rng
    s = pot(m, 0.17, 0.26, "#b8552f", saucer=True)
    n = 17
    for i in range(n):
        ring = i / (n - 1)
        az = i * 2.4 + R.uniform(-0.2, 0.2)
        stem = arch(polar(az, 0.03, s - 0.005), az, lerp(0.5, 0.32, ring) * R.uniform(0.92, 1.1), lerp(86, 60, ring), lerp(62, 6, ring), 5)
        m.tube(stem, [0.008, 0.007, 0.006, 0.006, 0.005, 0.004], n=5, mat="leaf", col="#8db455", cap=False)
        e = math.radians(lerp(34, -14, ring) + R.uniform(-8, 8))
        L = lerp(0.24, 0.36, min(ring * 2, 1)) * R.uniform(0.9, 1.1)
        split_leaf(m, stem[-1], stem[-1] + polar(az + R.uniform(-0.25, 0.25), math.cos(e), math.sin(e)) * L, L * 0.98,
                   "#86c653" if ring < 0.15 else R.choice(GREENS), droop=R.uniform(0.25, 0.55))
    return m


def fern():
    m = model("fern_a", "plant", ("floor", "shelf"))
    R = m.rng
    s = pot(m, 0.12, 0.19, "#c4703f", n=16)
    n = 17
    for i in range(n):
        ring = i / (n - 1)
        az = i * 2.4 + R.uniform(-0.2, 0.2)
        pts = arch(polar(az, 0.02 + 0.04 * ring, s), az, lerp(0.34, 0.4, ring) * R.uniform(0.85, 1.1), lerp(86, 50, ring), lerp(20, -65, ring), 5, R.uniform(-0.3, 0.3))
        frond(m, pts, 14, 0.088, 0.022, R.choice(["#7cc04a", "#8fcf57", "#69b043"]), start=0.14, sweep=12, lift=0.12, droop=0.3, r=0.003)
    return m


def olive_tree():
    m = model("olive_tree_a", "plant")
    R = m.rng
    # wooden stand with four legs that hold the pot
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        m.rod(polar(a, 0.185, 0), polar(a, 0.172, 0.27), 0.013, n=8, mat="wood", col="#ffd9b0")
    for a in (45, 135):
        m.box((0.35, 0.022, 0.026), (0, 0, 0.115 + (0.0005 if a > 90 else 0)), (0, 0, a), mat="wood", col="#ffd9b0", r=0.004)
    s = pot(m, 0.155, 0.24, "#d09a3c", z=0.129, taper=0.84, mat="gloss", rim=0)
    trunk = smooth([(0.0, 0, s), (0.025, 0.01, 0.52), (-0.015, -0.01, 0.68), (0.01, 0.0, 0.84)], 3)
    k = len(trunk) - 1
    m.tube(trunk, [lerp(0.019, 0.012, i / k) for i in range(k + 1)], n=7, mat="bark")
    top, n = trunk[-1], 36
    for i in range(n):
        z = 1 - 1.55 * (i + 0.5) / n                           # points on a cut sphere: the crown
        end = Vector((0, 0, 1.09)) + polar(i * 2.4, math.sqrt(1 - z * z) * 0.31, z * 0.3) * R.uniform(0.8, 1.08)
        mid = top.lerp(end, 0.5) + Vector((R.uniform(-0.03, 0.03), R.uniform(-0.03, 0.03), 0.05))
        pts = smooth([trunk[-1 - i % 3], mid, end], 3)
        m.tube(pts, [0.007, 0.0055, 0.004, 0.003, 0.0022, 0.0016, 0.0012], n=4, mat="bark", cap=False)
        items = []
        for j in range(34):
            p, T = along(pts, lerp(0.3, 1, j / 33))
            S = T.cross(UP).normalized()
            d = T * 0.8 + (S * (1 if j % 2 else -1) * R.uniform(0.5, 1) + S.cross(T) * R.uniform(-0.8, 0.8))
            items.append((p, d, S.cross(T) + S * R.uniform(-0.5, 0.5), R.uniform(0.055, 0.08), 0.022, R.uniform(0, 0.25)))
        leaflets(m, items, R.choice(["#94bf6c", "#a9cd80", "#83b05c", "#bdd89a"]))
        if i % 5 == 2:
            m.ball(0.01, pts[4] - UP * 0.02, n=6, rings=5, mat="gloss", col="#4a3a4a", scale=(1, 1, 1.25))
    return m


def pothos():
    """Stands on a shelf; the vines pass the shelf edge at y = -0.14 and hang down in front."""
    m = model("pothos_a", "plant", ("shelf",))
    R = m.rng
    s = pot(m, 0.08, 0.125, "#e9dfc9", mat="gloss", n=14)

    def heart(p, d, L, col):
        m.leaf(p, p + d.normalized() * L, L * R.uniform(0.74, 0.9), droop=R.uniform(0.1, 0.3), fold=0.2, seg=3, shape=0.36, col=col, jitter=0.07)

    cols = ["#6db347", "#7cc24f", "#5ba03e", "#97cf5e"]
    for i in range(18):                                        # bushy top
        az, e = i * 2.4, math.radians(lerp(75, 5, i / 17))
        b = Vector((0, 0, s)) + polar(az, 0.03)
        p = b + polar(az, math.cos(e), math.sin(e) + 0.35) * R.uniform(0.05, 0.1)
        m.rod(b, p, 0.002, n=3, mat="leaf", col="#a5c062", cap=False)
        heart(p, polar(az + R.uniform(-0.5, 0.5), 1, R.uniform(-0.5, 0.35)), R.uniform(0.08, 0.105), R.choice(cols))
    for i, (x, drop) in enumerate(((-0.2, 0.4), (-0.12, 0.62), (-0.05, 0.36), (0.03, 0.74), (0.1, 0.5), (0.19, 0.3))):
        y = -0.165 - 0.02 * (i % 2)
        pts = smooth([(x * 0.2, -0.03, s), (x * 0.45, -0.085, s + 0.035), (x * 0.85, y + 0.01, 0.06), (x, y - 0.005, -0.06),
                      (x + R.uniform(-0.03, 0.03), y, -0.06 - drop * 0.5), (x + R.uniform(-0.05, 0.05), y - 0.01, -drop)], 2)
        m.tube(pts, 0.0024, n=3, mat="leaf", col="#93b254", cap=False)
        count = 6 + int(drop * 15)
        for j in range(count):
            p, _ = along(pts, lerp(0.22, 1, j / (count - 1)))
            side = 1 if j % 2 else -1
            d = Vector((side * R.uniform(0.35, 0.9), -R.uniform(0.25, 0.7), -R.uniform(0.2, 0.9)))
            heart(p, d, R.uniform(0.065, 0.092) * lerp(1.05, 0.75, j / count), R.choice(cols))
    return m


def succulent():
    m = model("succulent_a", "plant", ("window_sill", "desk", "shelf"))
    R = m.rng
    s = pot(m, 0.045, 0.065, "#c9683f", n=16, rim=0.008)
    for i in range(23):                                        # fat pointed leaves in a rosette
        t = i / 22
        with m.at((0, 0, s + 0.008 + 0.012 * (1 - t)), (0, lerp(12, 78, t**0.8) + R.uniform(-4, 4), i * 137.5)):
            L = lerp(0.03, 0.056, t**0.6)
            m.lathe([(0, 0), (0.0055, L * 0.25), (0.0095, L * 0.62), (0.006, L * 0.88), (0, L)], n=6, mat="leaf",
                    col="#a9d68a" if t < 0.35 else R.choice(["#7fbb72", "#6fae68", "#8cc67c"]), scale=(0.55, 1, 1))
    for i in range(5):
        m.ball(0.005, polar(i * 1.3 + 0.4, 0.034, s + 0.002), n=6, rings=4, col="#d9cbb4", flat=True)
    return m


# ---------- rugs ----------
def rug(name, tex, w, d):
    m = model(name, "rug")
    h, e = 0.012, 0.01
    x, y = w / 2, d / 2
    ring = [(-x, -y), (x, -y), (x, y), (-x, y)]
    V = [(a, b, 0.001) for a, b in ring] + [(a - math.copysign(e, a), b - math.copysign(e, b), h) for a, b in ring]
    F = [(4, 5, 6, 7)] + [(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]
    m.add(V, F, tex, None, [[(V[i][0] / w + 0.5, V[i][1] / d + 0.5) for i in f] for f in F], jitter=0)
    n = int(d / 0.034)
    for s in (-1, 1):                                          # knotted fringe on the short ends
        V, F = [], []
        for i in range(n):
            c = -y + d * (i + 0.5) / n
            L, k = m.rng.uniform(0.06, 0.08), m.rng.uniform(-0.011, 0.011)
            b = len(V)
            V += [(s * (x - 0.004), c - 0.006, 0.004), (s * (x - 0.004), c + 0.006, 0.004), (s * (x - 0.004), c, 0.01),
                  (s * (x + L), c + k - 0.012, 0.001), (s * (x + L), c + k + 0.012, 0.001), (s * (x + L * 0.95), c + k, 0.005)]
            f = [(b, b + 3, b + 5, b + 2), (b + 2, b + 5, b + 4, b + 1), (b + 3, b + 4, b + 5)]
            F += f if s > 0 else [q[::-1] for q in f]
        m.add(V, F, "fabric", "#e6d8bb")
    return m


# ---------- wall art, clock, boards ----------
def frame_bars(m, w, h, bar, depth, mat, col=None):
    """Picture frame in the local xy-plane, back at z = 0."""
    for s in (-1, 1):
        m.box((bar, h, depth), (s * (w - bar) / 2, 0, depth / 2), mat=mat, col=col, r=0.004)
        m.box((w - 2 * bar, bar, depth * 0.96), (0, s * (h - bar) / 2, depth * 0.48), mat=mat, col=col, r=0.004)


def framed(name, tex, mat, col, mount):
    m = model(name, "wall_art", ("wall",))
    w, h = 0.6, 0.8
    with facing(m):
        frame_bars(m, w, h, 0.032, 0.034, mat, col)
        m.box((w - 0.05, h - 0.05, 0.014), (0, 0, 0.0075), mat="matte", col=mount, r=0, jitter=0)
        for s in (-1, 1):                                      # bevelled inner edge of the mount
            m.box((0.006, 0.572, 0.004), (s * 0.213, 0, 0.0163), mat="paper", r=0)
            m.box((0.42, 0.006, 0.004), (0, s * 0.283, 0.0163), mat="paper", r=0)
    m.quad(0.42, 0.56, (0, -0.0165, 0), mat=tex)
    return m


def arc(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(lerp(a0, a1, i / n))), cy + r * math.sin(math.radians(lerp(a0, a1, i / n)))) for i in range(n + 1)]


# Letters as strokes; 1 = height of a small letter. (advance, strokes, x of the holder)
GLYPHS = {
    "i": (0.42, [[(0.12, 0), (0.12, 1)], [(0.12, 1.32), (0.12, 1.42)]], 0.12),
    "a": (1.16, [arc(0.52, 0.5, 0.48, 22, 338, 11), [(1.0, 0), (1.0, 1.0)]], 1.0),
    "c": (1.0, [arc(0.52, 0.5, 0.48, 46, 314, 10)], None),
    "e": (1.12, [[(0.06, 0.5), (0.98, 0.5)] + arc(0.52, 0.5, 0.48, 14, 316, 11)], None),
    "+": (0.98, [[(0.08, 0.55), (0.82, 0.55)], [(0.45, 0.18), (0.45, 0.92)]], 0.45),
    "o": (1.14, [arc(0.52, 0.5, 0.48, 0, 338, 12)], None),
    "d": (1.16, [arc(0.52, 0.5, 0.48, 22, 338, 11), [(1.0, 0), (1.0, 1.66)]], 1.0),
    " ": (0.42, [], None),
}


def neon():
    m = model("neon_idea_code_a", "wall_art", ("wall",))
    text, k, rails = "idea + code", 0.16, (0.26, 0.8)
    total = sum(GLYPHS[c][0] for c in text) * k
    out = 0.05
    with facing(m, (0, 0, -0.8 * k)):
        x = -total / 2
        for c in text:
            adv, strokes, hold = GLYPHS[c]
            for s in strokes:
                closed = c == "o"
                m.tube([(x + a * k, b * k, out) for a, b in s], 0.0085, n=5, mat="neon", closed=closed, jitter=0)
            for r in rails:
                if hold is None and c in "oce":
                    hold = 0.52 - math.sqrt(0.48**2 - 0.25**2)
                if hold is not None:
                    m.cyl(0.004, out - 0.016, (x + hold * k, r * k, out / 2), n=6, mat="metal")
            x += adv * k
        for r in rails:
            m.box((total - 0.03, 0.014, 0.012), (0, r * k, 0.0065), mat="metal", r=0.003)
        m.box((0.13, 0.05, 0.022), (0.01, 0.53 * k, 0.0115), mat="metal", r=0.004)         # transformer
    return m


def wall_clock():
    m = model("wall_clock_a", "clock", ("wall",))
    with facing(m):
        m.lathe([(0, 0), (0.15, 0), (0.16, 0.008), (0.16, 0.036), (0.154, 0.042), (0.146, 0.042), (0.142, 0.026)], n=32, mat="gloss", col=BLACK)
        m.lathe([(0.144, 0), (0, 0.0005)], (0, 0, 0.026), n=32, mat="matte", col="#f7f1e3")
        for i in range(12):
            big = i % 3 == 0
            with m.at(rot=(0, 0, i * 30)):
                m.box((0.007 if big else 0.004, 0.026 if big else 0.015, 0.002), (0, 0.122, 0.0278), mat="paint", col=BLACK, r=0)
        for ang, L, w, z in ((-305, 0.072, 0.009, 0.030), (-50, 0.108, 0.006, 0.033)):
            with m.at(rot=(0, 0, ang)):
                m.box((w, L + 0.02, 0.002), (0, L / 2 - 0.01, z), mat="paint", col=BLACK, r=0)
        with m.at(rot=(0, 0, 160)):
            m.box((0.002, 0.13, 0.0015), (0, 0.045, 0.0355), mat="paint", col=RED, r=0)
        m.cyl(0.007, 0.012, (0, 0, 0.032), n=10, mat="paint", col=RED, bev=0.002)
    return m


def pin_board():
    m = model("pin_board_a", "board", ("wall",))
    R, w, h = m.rng, 1.3, 0.9
    pins = []

    def pin(x, y, z=0.022):
        m.ball(0.0085, (x, y, z), n=8, rings=5, mat="gloss", col=R.choice([RED, "#2f6fb0", "#e8b23a", "#f3efe6"]))
        pins.append((x, y, z))

    with facing(m):
        frame_bars(m, w, h, 0.036, 0.03, "wood", "#ffd8ac")
        m.box((w - 0.06, h - 0.06, 0.012), (0, 0, 0.0065), mat="cork", r=0, jitter=0)
        notes = [(-0.5, 0.27, "#f6d860"), (-0.38, 0.29, "#f3a0a0"), (-0.49, 0.13, "#9fd3e6"), (0.49, 0.28, "#f6d860"), (0.5, 0.13, "#b6dd8a"),
                 (0.09, -0.29, "#f6d860"), (0.22, -0.31, "#f3a0a0"), (-0.52, -0.3, "#b6dd8a")]
        for x, y, c in notes:
            patch(m, 0.09, 0.09, (x, y, 0.0145), (0, 0, R.uniform(-9, 9)), "matte", c, curl=0.012, seg=2)
            pin(x, y + 0.033, 0.02)
        for x, y, a in ((-0.33, -0.05, 3), (0.32, 0.16, -4), (-0.02, 0.24, 2)):     # typed pages
            with m.at((x, y, 0.0145), (0, 0, a)):
                page(m, 0.2, 0.27, 0.014, "#b5532f", lines=9, gap=0.019, thick=0.005)
            pin(x, y + 0.12)
        skies = [("#7fb4d6", "#3f7a52"), ("#e9a15f", "#6b3a4a"), ("#a9c7d8", "#c9a36a"), ("#e2b7a0", "#3b5570")]
        for (x, y, a), (sky, land) in zip(((-0.31, -0.3, -5), (0.36, -0.13, 5), (-0.09, -0.06, -3), (0.43, -0.31, -6)), skies):   # photos
            with m.at((x, y, 0.0145), (0, 0, a)):
                patch(m, 0.14, 0.15)
                m.box((0.12, 0.105, 0.001), (0, 0.012, 0.0012), mat="matte", col=sky, r=0)
                m.prism([(-0.06, -0.04), (0.06, -0.04), (0.06, -0.005), (0.02, 0.02), (-0.015, -0.01), (-0.06, 0.008)], 0.001, (0, 0, 0.0019), mat="matte", col=land, r=0)
                disc(m, 0.011, 0.001, (0.03, 0.045, 0.002), n=10, mat="matte", col="#fbe7b0")
            pin(x, y + 0.063)
        for a, b in ((8, 11), (11, 13), (13, 12), (9, 12)):                         # red thread between pins
            p, q = Vector(pins[a]), Vector(pins[b])
            m.tube([p, p.lerp(q, 0.5) + Vector((0, -0.012, 0.016)), q], 0.0018, n=4, mat="paint", col=RED, cap=False)
    return m


def wall_screen():
    m = model("wall_screen_a", "board", ("wall",), BOARD)
    w, h = 1.9, 1.1
    with facing(m):
        m.box((0.6, 0.4, 0.03), (0, 0, 0.0155), mat="metal")
        m.box((w - 0.14, h - 0.14, 0.03), (0, 0, 0.041), mat="gloss", col="#1c1d21", r=0.012)
        m.box((w, h, 0.024), (0, 0, 0.065), mat="gloss", col="#26272c", r=0.007, seg=2)
        front = 0.077
        for s in (-1, 1):                                      # raised thin bezel
            m.box((0.014, h - 0.004, 0.006), (s * (w / 2 - 0.009), 0, front + 0.002), mat="metal", r=0.002)
            m.box((w - 0.034, 0.014 if s > 0 else 0.03, 0.006), (0, s * (h / 2 - (0.009 if s > 0 else 0.017)), front + 0.002), mat="metal", r=0.002)
        m.box((0.02, 0.004, 0.002), (w / 2 - 0.08, -h / 2 + 0.017, front + 0.0055), mat="led", r=0)
        for x in (-0.55, 0.55):
            m.box((0.24, 0.02, 0.012), (x, -h / 2 + 0.06, 0.03), mat="metal", r=0.003)
    m.quad(w - 0.036, h - 0.052, (0, -0.0785, 0.008))
    return m


# ---------- books, boxes, bags, bin ----------
def book(m, w, d, h, col):
    """Lying book with cloth boards, a rounded page block and a printed spine."""
    t = 0.004
    m.box((w, d, t), (0, 0, t / 2), mat="paint", col=col, r=0.0015)
    m.box((w, d, t), (0, 0, h - t / 2), mat="paint", col=col, r=0.0015)
    m.box((w - 0.005, t, h - 0.002), (0, -d / 2 + t / 2 - 0.0008, h / 2), mat="paint", col=col, r=0.0015)
    m.box((w - 0.014, d - 0.012, h - 2 * t), (0, 0.0005, h / 2), mat="paper", r=0)
    m.box((w * 0.42, 0.001, h * 0.34), (-w * 0.1, -d / 2 - 0.0011, h / 2), mat="paint", col="#f0dcae", r=0)
    m.box((0.01, 0.001, h * 0.7), (w * 0.36, -d / 2 - 0.0011, h / 2), mat="paint", col="#f0dcae", r=0)


def book_stack():
    m = model("book_stack_a", "books", ("floor", "desk"))
    R, z = m.rng, 0.0
    for w, d, h, c in ((0.3, 0.22, 0.036, "#2f4b66"), (0.28, 0.21, 0.028, "#a8392b"), (0.27, 0.2, 0.04, "#d9a441"), (0.255, 0.185, 0.024, "#e6dcc6"),
                       (0.25, 0.18, 0.033, "#3f6b56"), (0.225, 0.16, 0.022, "#c8643a"), (0.2, 0.14, 0.026, "#3a3340")):
        with m.at((R.uniform(-0.012, 0.012), R.uniform(-0.01, 0.01), z), (0, 0, R.uniform(-13, 13))):
            book(m, w, d, h, c)
        z += h + 0.0004
    return m


def carton(m, w, d, h, tape="#d9b98a"):
    """Closed cardboard box with seams, tape and a printed label."""
    m.box((w, d, h), (0, 0, h / 2), mat="card", r=0.004)
    m.box((w - 0.01, 0.004, 0.002), (0, 0, h + 0.0002), mat="card", col="#8a6a4a", r=0)
    m.box((w + 0.003, 0.05, 0.0022), (0, 0, h + 0.0012), mat="gloss", col=tape, r=0)
    for s in (-1, 1):
        m.box((0.002, 0.049, 0.07), (s * (w / 2 + 0.0001), 0, h - 0.034), mat="gloss", col=tape, r=0)
    m.box((w * 0.3, 0.002, h * 0.3), (w * 0.24, -d / 2 - 0.0006, h * 0.6), mat="paper", r=0)
    for i in range(3):
        m.box((w * (0.22 - 0.04 * i), 0.001, 0.006), (w * 0.24 - 0.02 * w * i, -d / 2 - 0.0018, h * (0.68 - 0.07 * i)), mat="paint", col="#4c4a4a", r=0)


def cardboard_boxes():
    m = model("cardboard_boxes_a", "boxes")
    with m.at(rot=(0, 0, 4)):
        carton(m, 0.52, 0.42, 0.34)
    with m.at((-0.02, 0.01, 0.3425), (0, 0, -11)):
        carton(m, 0.42, 0.34, 0.27)
    w, d, h, t = 0.32, 0.27, 0.2, 0.006
    with m.at((0.02, 0.0, 0.615), (0, 0, 15)):                  # open box
        m.box((w, d, t), (0, 0, t / 2), mat="card", r=0)
        for s in (-1, 1):
            m.box((t, d, h), (s * (w - t) / 2, 0, h / 2 + 0.0005), mat="card", r=0.0015)
            m.box((w - 2 * t, t, h - 0.001), (0, s * (d - t) / 2, h / 2 + 0.0005), mat="card", r=0.0015)
            with m.at((s * (w / 2 - 0.002), 0, h), (0, s * (18 if s > 0 else 38), 0)):
                m.box((0.125, d - 0.006, 0.004), (s * 0.0635, 0, 0), mat="card", r=0.0012)
            with m.at((0, s * (d / 2 - 0.002), h), (-s * (30 if s > 0 else 55), 0, 0)):
                m.box((w - 0.006, 0.125, 0.004), (0, s * 0.0635, 0), mat="card", r=0.0012)
        for i, (x, y, c) in enumerate(((-0.08, 0.04, "#f3eee2"), (-0.02, -0.04, "#d9e3ea"), (0.05, 0.05, "#f0d9b8"))):
            m.cyl(0.024, 0.24 + 0.03 * i, (x, y, 0.135 + 0.015 * i), (5 - 4 * i, 6 - 5 * i, 0), n=10, mat="paint", col=c)
        m.box((0.07, 0.16, 0.13), (0.1, -0.03, 0.09), (0, 0, 6), mat="paint", col="#a8392b", r=0.003)
    return m


def backpack():
    m = model("backpack_a", "bag")
    c, dark = "#cf4a3a", "#7d2a26"
    loft(m, [(0, 0.24, 0.12, 0), (0.012, 0.29, 0.165, 0), (0.09, 0.31, 0.19, 0), (0.24, 0.3, 0.18, 0.004), (0.34, 0.27, 0.15, 0.012), (0.4, 0.215, 0.11, 0.02), (0.425, 0.14, 0.055, 0.026)], 24, 3.2, col=c)
    loft(m, [(0.035, 0.2, 0.05, -0.095), (0.045, 0.225, 0.075, -0.097), (0.13, 0.23, 0.08, -0.095), (0.19, 0.22, 0.065, -0.09), (0.21, 0.19, 0.035, -0.082)], 20, 3.6, col="#d85a45")
    m.box((0.18, 0.006, 0.008), (0, -0.1275, 0.182), (-14, 0, 0), mat="fabric", col=dark, r=0.002)
    m.box((0.01, 0.006, 0.032), (0.075, -0.133, 0.168), (-10, 0, 0), mat="brass", r=0.002)
    zipper = [(-0.146, -0.02, 0.2), (-0.142, -0.034, 0.29), (-0.118, -0.04, 0.365), (-0.07, -0.028, 0.408), (0, -0.016, 0.421), (0.07, -0.028, 0.408), (0.118, -0.04, 0.365), (0.142, -0.034, 0.29), (0.146, -0.02, 0.2)]
    m.tube(smooth(zipper, 2), 0.0055, n=5, mat="fabric", col=dark)
    m.tube(smooth([(-0.045, 0.03, 0.415), (-0.035, 0.03, 0.46), (0.035, 0.03, 0.46), (0.045, 0.03, 0.415)], 3), 0.009, n=6, mat="hide", col="#8a5230")
    m.box((0.07, 0.004, 0.045), (0, -0.082, 0.285), (-5, 0, 0), mat="hide", col="#8a5230", r=0.0015)
    for s in (-1, 1):
        m.tube(smooth([(s * 0.05, 0.05, 0.405), (s * 0.085, 0.115, 0.36), (s * 0.1, 0.14, 0.24), (s * 0.115, 0.115, 0.1), (s * 0.12, 0.07, 0.05)], 2), 0.013, n=6, mat="fabric", col=dark)
        loft(m, [(0.03, 0.03, 0.09, 0), (0.04, 0.046, 0.115, 0), (0.15, 0.05, 0.12, 0), (0.158, 0.036, 0.1, 0)], 12, 3, col="#b63f33", M=xf((s * 0.147, 0, 0)))
    m.lathe([(0, 0), (0.026, 0), (0.028, 0.004), (0.028, 0.15), (0.014, 0.172), (0.014, 0.18)], (0.158, 0, 0.055), n=12, mat="gloss", col="#dfe6e4")
    m.cyl(0.018, 0.026, (0.158, 0, 0.247), n=12, mat="gloss", col=BLACK)
    return m


def crumpled(m, r, loc):
    """Ball of paper: a coarse sphere with random dents."""
    rng, V, F, n, rings = m.rng, [(0, 0, -r)], [], 8, 5
    for i in range(1, rings):
        a = math.pi * i / rings
        V += [tuple(polar(2 * math.pi * (j + 0.5 * (i % 2)) / n, math.sin(a), -math.cos(a)) * (r * rng.uniform(0.76, 1.12))) for j in range(n)]
    V.append((0, 0, r))
    for j in range(n):
        k = (j + 1) % n
        F += [(0, 1 + k, 1 + j), (len(V) - 1, len(V) - 1 - n + j, len(V) - 1 - n + k)]
        for i in range(rings - 2):
            a, b = 1 + i * n, 1 + (i + 1) * n
            F += [(a + j, a + k, b + j), (a + k, b + k, b + j)]
    with m.at(loc, (rng.uniform(0, 360), 0, rng.uniform(0, 360))):
        m.add(V, F, "paper", rng.choice(["#ffffff", "#fbf4e6", "#eef4ff"]), None, flat=True)


def paper_bin():
    m = model("paper_bin_a", "bin")
    c = "#35565c"
    m.lathe([(0, 0), (0.1, 0), (0.105, 0.005), (0.137, 0.29), (0.143, 0.292), (0.145, 0.3), (0.141, 0.306), (0.133, 0.304), (0.13, 0.29), (0.102, 0.012), (0, 0.012)], n=28, col=c)
    for z in (0.055, 0.235):
        r = lerp(0.105, 0.137, (z - 0.005) / 0.285)
        m.lathe([(r - 0.002, -0.006), (r + 0.0035, -0.003), (r + 0.0035, 0.003), (r - 0.001, 0.006)], (0, 0, z), n=28, col="#2a464b")
    for x, y, z, r in ((0.045, 0.03, 0.27, 0.055), (-0.05, 0.035, 0.26, 0.055), (0.0, -0.055, 0.265, 0.056), (0.01, 0.01, 0.325, 0.05), (0.07, -0.03, 0.235, 0.045), (-0.065, -0.035, 0.235, 0.045)):
        crumpled(m, r, (x, y, z))
    return m


# ---------- machines ----------
def panel(m, a, b, width, thick, mat, col=None, inset=0.012, r=0.003):
    """Board across the cabinet between side-view points a -> b (y, z), sunk by inset."""
    dy, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dy, dz)
    off = thick / 2 + inset
    m.box((width, L, thick), (0, (a[0] + b[0]) / 2 + dz / L * off, (a[1] + b[1]) / 2 - dy / L * off), (math.degrees(math.atan2(dz, dy)), 0, 0), mat=mat, col=col, r=r)


def on_panel(m, a, b, inset=0.012):
    """Local frame on such a board: x right, y along a -> b, z out; origin in its middle."""
    dy, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dy, dz)
    return m.at((0, (a[0] + b[0]) / 2 + dz / L * inset, (a[1] + b[1]) / 2 - dy / L * inset), (math.degrees(math.atan2(dz, dy)), 0, 0))


ROCKET = ["...X...", "..XXX..", "..XOX..", "..XXX..", ".XXXXX.", ".X.X.X.", "...O..."]


def arcade():
    m = model("arcade_a", "machine", extra=BOARD)
    W, t = 0.68, 0.024
    kick, belly, lip, desk = (-0.3, 0.06), (-0.3, 0.74), (-0.42, 0.83), (-0.42, 0.9)
    s0, s1, m0, m1 = (-0.2, 0.985), (-0.07, 1.42), (-0.28, 1.5), (-0.24, 1.73)
    side = [(0.36, 0), (0.36, 1.62), (0.3, 1.75), m1, m0, s1, s0, desk, lip, belly, (-0.3, 0)]
    for x in (-W / 2, W / 2 - t):
        with m.at((x, 0, 0), (90, 0, 90)):                     # local x -> depth, y -> up, z -> right
            m.prism(side[::-1], t, mat="gloss", col=RED, r=0.005)
    for s in (-1, 1):                                          # black flash on the sides
        with m.at((s * (W / 2 + 0.0015) - 0.0015, 0, 0), (90, 0, 90)):
            m.prism([(-0.27, 0.16), (-0.27, 0.3), (0.33, 0.95), (0.33, 0.81)], 0.003, mat="gloss", col="#f0c04a", r=0)
            m.prism([(-0.27, 0.34), (-0.27, 0.62), (0.33, 1.27), (0.33, 0.99)], 0.003, mat="gloss", col=BLACK, r=0)
    inner = W - 2 * t
    for a, b, c in ((kick, belly, BLACK), (belly, lip, BLACK), (lip, desk, "#2d2d31"), (desk, s0, "#1b1c20"), (s0, s1, "#151619"), (s1, m0, "#2d2d31")):
        panel(m, a, b, inner, 0.02, "gloss", c)
    panel(m, m0, m1, inner, 0.02, "gloss", BLACK, inset=0.014)
    m.box((inner, 0.55, 0.02), (0, 0.03, 1.732), mat="gloss", col="#8e1c17")
    m.box((inner, 0.02, 1.56), (0, 0.34, 0.825), mat="paint", col=BLACK)
    panel(m, (0.3, 1.74), (0.352, 1.6), inner, 0.02, "gloss", BLACK, inset=0.006)
    m.box((inner - 0.02, 0.5, 0.05), (0, 0.04, 0.035), mat="paint", col="#101012")
    with on_panel(m, m0, m1):                                  # glowing marquee with a pixel rocket
        m.box((inner - 0.03, 0.19, 0.008), (0, 0, 0.0025), mat="marquee", r=0.002)
        px = 0.021
        for j, row in enumerate(ROCKET):
            for i, ch in enumerate(row):
                if ch != ".":
                    m.box((px, px, 0.004), ((i - 3) * px, (3 - j) * px, 0.0085), mat="gloss", col=RED if ch == "X" else "#f0a030", r=0, jitter=0)
        for i in range(4):
            for s in (-1, 1):
                m.box((0.15 - 0.03 * i, 0.018, 0.004), (s * (0.19 - 0.004 * i), 0.054 - 0.036 * i, 0.0085), mat="gloss", col=["#23304e", "#3f7f86", "#f0a030", RED][i], r=0)
    with on_panel(m, s0, s1):
        frame = 0.03
        for s in (-1, 1):
            m.box((frame, 0.39, 0.016), (s * 0.275, 0, 0.007), mat="gloss", col="#26272c")
            m.box((0.52, frame, 0.0155), (0, s * 0.18, 0.007), mat="gloss", col="#26272c")
        with m.at((0, 0, 0.004), (-90, 0, 0)):
            m.quad(0.52, 0.33)
    with on_panel(m, desk, s0):
        for s in (-1, 1):                                      # joystick and three buttons for each player
            x = s * 0.17 - 0.09
            m.cyl(0.03, 0.006, (x, 0, 0.003), n=14, mat="metal")
            m.rod((x, 0, 0), (x + 0.004, 0.006, 0.07), 0.006, n=6, mat="chrome")
            m.ball(0.02, (x + 0.004, 0.007, 0.08), n=12, rings=7, mat="gloss", col=RED if s < 0 else "#2f7fd0")
            for i, c in enumerate(("#f0c04a", "#36b08a", "#e8e4da")):
                q = (x + 0.075 + i * 0.044, -0.012 + 0.014 * i)
                m.cyl(0.0185, 0.006, (*q, 0.003), n=12, mat="gloss", col="#0f0f12")
                m.cyl(0.013, 0.014, (*q, 0.007), n=12, mat="gloss", col=c)
        for x in (-0.03, 0.03):
            m.cyl(0.009, 0.012, (x, 0.075, 0.004), n=10, mat="gloss", col="#e8e4da")
    with on_panel(m, kick, belly):                             # coin door
        m.box((0.27, 0.3, 0.014), (0, 0.06, 0.006), mat="metal")
        for x in (-0.062, 0.062):
            m.box((0.085, 0.11, 0.01), (x, 0.13, 0.016), mat="gloss", col="#17181b")
            m.box((0.05, 0.05, 0.006), (x, 0.142, 0.022), mat="marquee", r=0.002)
            m.box((0.007, 0.03, 0.004), (x, 0.142, 0.026), mat="gloss", col=BLACK, r=0)
        m.box((0.18, 0.07, 0.008), (0, -0.02, 0.014), mat="gloss", col="#17181b")
        m.cyl(0.012, 0.012, (0.1, 0.06, 0.016), n=10, mat="chrome")
    with on_panel(m, s1, m0):
        for s in (-1, 1):
            for i in range(5):
                m.box((0.09, 0.008, 0.003), (s * 0.18, -0.032 + 0.016 * i, 0.001), mat="gloss", col="#08080a", r=0)
    return m


def server_rack():
    m = model("server_rack_a", "machine", extra=BOARD)
    R, w, d, h = m.rng, 0.62, 0.86, 1.92
    y0, steel = -d / 2, "#24262c"
    for x in (-1, 1):
        m.box((0.045, 0.05, h - 0.12), (x * (w / 2 - 0.0225), y0 + 0.025, h / 2), mat="matte", col=steel, r=0.005)
        m.box((0.02, d - 0.05, h - 0.12), (x * (w / 2 - 0.012), 0.025, h / 2), mat="matte", col=steel, r=0.003)
        for i in range(3):
            m.box((0.004, d - 0.2, 0.012), (x * (w / 2 - 0.001), 0.03, 0.6 + 0.35 * i), mat="matte", col="#0c0d10", r=0)
        for y in (-0.34, 0.34):
            m.cyl(0.024, 0.036, (x * 0.24, y, 0.018), n=10, mat="metal", col="#777777")
    m.box((w + 0.008, d + 0.008, 0.045), (0, 0, h - 0.0375), mat="matte", col=steel, r=0.008)
    m.box((w + 0.008, d + 0.008, 0.05), (0, 0, 0.06), mat="matte", col=steel, r=0.008)
    m.box((w - 0.05, 0.02, h - 0.12), (0, d / 2 - 0.012, h / 2), mat="matte", col=steel, r=0)
    for i in range(7):                                         # top grille
        m.box((0.36, 0.02, 0.008), (0, -0.21 + 0.07 * i, h - 0.0135), mat="matte", col="#0c0d10", r=0)
    inner, z, top = w - 0.09, 0.092, h - 0.066
    kinds = ["server", "server", "disks", "server", "switch", "blank", "disks"]
    i = 0
    while z < top - 0.03:
        kind = kinds[i % len(kinds)] if i else "ups"
        u = {"server": 0.044, "switch": 0.044, "blank": 0.03, "disks": 0.09, "ups": 0.15}[kind]
        u = min(u, top - z)
        out = y0 + R.uniform(0.018, 0.026)
        m.box((inner, 0.5, u - 0.005), (0, out + 0.25, z + u / 2), mat="metal", col=R.choice(["#ffffff", "#c9cede", "#aeb3c4"]), r=0)
        with facing(m, (0, out, z + u / 2)):
            detail(m, kind, inner, u, R)
        z += u
        i += 1
    m.rod((w / 2 - 0.06, y0 - 0.014, 0.85), (w / 2 - 0.06, y0 - 0.014, 1.1), 0.007, n=6, mat="chrome")
    for zz in (0.86, 1.09):
        m.rod((w / 2 - 0.045, y0 + 0.006, zz), (w / 2 - 0.06, y0 - 0.014, zz), 0.005, n=5, mat="chrome")
    return m


def dash(m, w, h, x, y, mat="led", col=None, z=0.0012):
    """Flat rectangle just in front of a unit: a light, a socket or a slot."""
    with m.at((x, y, z), (-90, 0, 0)):
        m.quad(w, h, mat=mat, col=col)


def detail(m, kind, w, u, R):
    """Front of one rack unit in local coordinates (x right, y up, z out)."""
    left, hollow = -w / 2 + 0.03, "#08080a"
    if kind in ("server", "switch"):
        for y in (-0.009, 0.007):                              # rows of lights of random length
            for k in range(R.randint(3, 13)):
                if R.random() < 0.9:
                    dash(m, 0.014, 0.006, left + 0.012 + k * 0.02, y)
        for k in range(4):
            dash(m, 0.024, 0.02, w / 2 - 0.16 + k * 0.03, 0, "gloss", hollow)
    elif kind == "disks":
        for k in range(7):
            x = left + 0.03 + k * (w - 0.06) / 7
            m.box((0.056, u - 0.022, 0.012), (x, 0, 0.005), mat="gloss", col="#2c2f36", r=0)
            dash(m, 0.034, 0.008, x, -0.018, "gloss", hollow, 0.0122)
            if R.random() < 0.85:
                dash(m, 0.022, 0.006, x, 0.022, z=0.0122)
    elif kind == "ups":
        m.box((0.13, 0.05, 0.006), (0, 0.02, 0.002), mat="gloss", col="#0b0b0d", r=0.002)
        for k in range(5):
            dash(m, 0.012, 0.006 + 0.005 * k, -0.036 + k * 0.018, 0.008 + 0.0025 * k, z=0.0062)
            for s in (-1, 1):
                dash(m, 0.13, 0.006, s * 0.17, -0.044 + 0.02 * k, "gloss", hollow)
    if kind != "blank":
        for s in (-1, 1):
            m.box((0.008, u * 0.55, 0.014), (s * (w / 2 - 0.012), 0, 0.006), mat="chrome", col="#777a84", r=0)


def printer():
    m = model("printer_a", "machine", extra=BOARD)
    white, grey, dark = "#ece8df", "#c9c6be", "#33353b"
    for x in (-0.25, 0.25):
        for y in (-0.24, 0.24):
            m.cyl(0.022, 0.03, (x, y, 0.015), n=10, mat="gloss", col=BLACK)
    m.box((0.6, 0.58, 0.05), (0, 0, 0.05), mat="gloss", col=dark, r=0.01)
    m.box((0.6, 0.56, 0.5), (0, 0.01, 0.325), mat="gloss", col=white, r=0.012, seg=2)
    for i, (z, h) in enumerate(((0.17, 0.165), (0.342, 0.155), (0.5, 0.135))):      # paper drawers
        m.box((0.565, 0.03, h), (0, -0.278, z), mat="gloss", col=white if i else grey, r=0.008)
        m.box((0.2, 0.012, 0.026), (0, -0.289, z + h * 0.27), mat="gloss", col=dark, r=0.004)
        m.box((0.034, 0.002, 0.016), (0.24, -0.2935, z + h * 0.25), mat="paint", col="#2f7f86", r=0)
    m.box((0.6, 0.56, 0.02), (0, 0.01, 0.584), mat="gloss", col=dark, r=0.004)
    # output bay: back and side blocks around an open slot
    m.box((0.6, 0.3, 0.16), (0, 0.14, 0.672), mat="gloss", col=white, r=0.01)
    m.box((0.13, 0.262, 0.16), (0.235, -0.14, 0.672), mat="gloss", col=white, r=0.01)
    m.box((0.44, 0.24, 0.012), (-0.07, -0.135, 0.612), (4, 0, 0), mat="gloss", col=grey, r=0.004)
    for i in range(3):
        m.box((0.3, 0.215, 0.003), (-0.08 + 0.004 * i, -0.15 - 0.008 * i, 0.6225 + 0.0035 * i), (4, 0, 3 - 3 * i), mat="paper", r=0)
    m.box((0.62, 0.58, 0.07), (0, 0.0, 0.787), mat="gloss", col=white, r=0.014, seg=2)
    m.box((0.6, 0.52, 0.055), (0, 0.025, 0.852), mat="gloss", col=dark, r=0.014, seg=2)          # scanner lid
    m.box((0.34, 0.3, 0.05), (-0.1, 0.07, 0.902), mat="gloss", col=white, r=0.014, seg=2)         # sheet feeder
    m.box((0.27, 0.26, 0.008), (-0.1, 0.03, 0.944), (12, 0, 0), mat="gloss", col=grey, r=0.003)
    m.box((0.21, 0.29, 0.006), (-0.1, 0.01, 0.95), (12, 0, 0), mat="paper", r=0)
    with m.at((0.15, -0.325, 0.822), (32, 0, 0)):               # control panel
        m.box((0.27, 0.13, 0.022), mat="gloss", col=dark, r=0.006)
        with m.at((-0.035, 0, 0.0125), (-90, 0, 0)):
            m.quad(0.15, 0.095)
        for i in range(6):
            m.cyl(0.008, 0.006, (0.066 + 0.024 * (i % 2), 0.032 - 0.028 * (i // 2), 0.012), n=8, mat="gloss", col="#36b08a" if i == 5 else white, bev=0.002)
    m.box((0.02, 0.3, 0.16), (-0.35, 0.03, 0.46), (0, -28, 0), mat="gloss", col=grey, r=0.006)    # side tray
    return m


def robot_vacuum():
    m = model("robot_vacuum_a", "machine", extra=BOARD)
    white = "#efece4"
    m.lathe([(0, 0.012), (0.15, 0.012), (0.163, 0.022), (0.166, 0.05), (0.163, 0.052), (0.163, 0.056)], n=36, mat="gloss", col=BLACK)
    m.lathe([(0.163, 0.056), (0.166, 0.058), (0.166, 0.076), (0.16, 0.084), (0.12, 0.087), (0, 0.088)], n=36, mat="gloss", col=white)
    m.lathe([(0.128, 0), (0.128, 0.0016), (0.124, 0.0016), (0.124, 0)], (0, 0, 0.0862), n=36, mat="gloss", col="#a9a69e")
    m.lathe([(0.05, 0), (0.05, 0.016), (0.0485, 0.017)], (0, 0.035, 0.086), n=24, mat="gloss", col=BLACK)
    m.lathe([(0.053, 0), (0.053, 0.009), (0.049, 0.012), (0, 0.013)], (0, 0.035, 0.103), n=24, mat="gloss", col=white)
    m.cyl(0.02, 0.006, (0, 0.035, 0.117), n=16, mat="gloss", col="#d3563a")
    m.cyl(0.016, 0.005, (0, -0.075, 0.0892), n=16, mat="gloss", col="#b9b6ae")
    m.box((0.03, 0.006, 0.002), (0, -0.105, 0.0885), mat="led", r=0)
    m.box((0.12, 0.012, 0.018), (0, -0.161, 0.036), mat="gloss", col="#0b0b0d", r=0.004)
    for s in (-1, 1):
        m.cyl(0.03, 0.016, (s * 0.1, 0.02, 0.03), (0, 90, 0), n=12, mat="gloss", col="#3a3b40")
    m.cyl(0.012, 0.012, (0.115, -0.1, 0.0125), n=10, mat="gloss", col="#3a3b40")
    for i in range(3):
        with m.at((0.115, -0.1, 0.008), (0, 0, 20 + i * 120)):
            m.box((0.07, 0.008, 0.003), (0.04, 0, 0), mat="paint", col="#4a4b50", r=0)
    return m


# ---------- desk items ----------
def keycaps(m, x0, y0, rows, pitch, z, col, accents=(), h=0.0045):
    """Rows of tapered keys. rows: lists of key widths in pitches, from the back row on."""
    V, F = {}, {}
    for r, row in enumerate(rows):
        x = x0
        for i, k in enumerate(row):
            c = accents[(r, i)] if (r, i) in accents else col
            a, b = x + 0.0012, x + k * pitch - 0.0012
            p, q, e = y0 - r * pitch - pitch + 0.0012, y0 - r * pitch - 0.0012, 0.0016
            vs, fs = V.setdefault(c, []), F.setdefault(c, [])
            n = len(vs)
            vs += [(a, p, z), (b, p, z), (b, q, z), (a, q, z), (a + e, p + e, z + h), (b - e, p + e, z + h), (b - e, q - e, z + h), (a + e, q - e, z + h)]
            fs += [(n + 4, n + 5, n + 6, n + 7)] + [(n + j, n + (j + 1) % 4, n + 4 + (j + 1) % 4, n + 4 + j) for j in range(4)]
            x += k * pitch
    for c in V:
        m.add(V[c], F[c], "gloss", c, None, jitter=0)


ROWS = [[1] * 13 + [2], [1.5] + [1] * 12 + [1.5], [1.75] + [1] * 11 + [2.25], [2.25] + [1] * 10 + [2.75], [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25]]


def monitor():
    m = model("monitor_a", "desk_item", ("desk",))
    m.box((0.25, 0.2, 0.012), (0, 0.02, 0.006), mat="matte", col="#3d4047", r=0.004, seg=2)
    m.box((0.055, 0.016, 0.36), (0, 0.075, 0.185), (-4, 0, 0), mat="matte", col="#3d4047", r=0.006)
    m.cyl(0.03, 0.05, (0, 0.066, 0.33), (90, 0, 0), n=14, mat="metal")
    with facing(m, (0, 0.03, 0.335), 4):
        m.box((0.615, 0.365, 0.02), (0, 0, 0), mat="gloss", col="#25262b", r=0.006, seg=2)
        m.box((0.36, 0.2, 0.024), (0, -0.01, -0.018), mat="gloss", col="#2f3036", r=0.01)
        m.box((0.6, 0.014, 0.004), (0, -0.172, 0.0105), mat="metal", r=0.001)
        m.box((0.01, 0.003, 0.002), (0.27, -0.172, 0.0132), mat="led", r=0)
        for i in range(6):
            m.box((0.2, 0.004, 0.003), (0, 0.05 - 0.018 * i, -0.0305), mat="gloss", col="#101114", r=0)
        with m.at((0, 0.007, 0.0108), (-90, 0, 0)):
            m.quad(0.597, 0.336)
    m.tube(smooth([(0.03, 0.055, 0.29), (0.035, 0.13, 0.2), (0.04, 0.14, 0.06), (0.06, 0.16, 0.004)], 3), 0.0035, n=5, mat="gloss", col=BLACK)
    return m


def laptop():
    m = model("laptop_a", "desk_item", ("desk",))
    c = "#ffffff"
    w, d = 0.33, 0.23
    m.box((w, d, 0.013), (0, 0, 0.0085), mat="chrome", col=c, r=0.005, seg=2)
    m.box((0.285, 0.105, 0.0008), (0, 0.035, 0.0153), mat="gloss", col="#17181b", r=0)
    keycaps(m, -0.139, 0.086, [[1] * 13 + [1.9], [1.45] + [1] * 12 + [1.45], [1.7] + [1] * 11 + [2.2], [2.2] + [1] * 10 + [2.7], [1.2, 1.2, 1.2, 6.2, 1.2, 1.2, 1.2, 1.5]], 0.0186, 0.0156, "#33353b", h=0.0018)
    m.box((0.11, 0.068, 0.0008), (0, -0.066, 0.0153), mat="gloss", col="#8e9198", r=0)
    m.cyl(0.006, 0.26, (0, 0.113, 0.0165), (0, 90, 0), n=8, mat="gloss", col=BLACK)
    with facing(m, (0, 0.115, 0.0175), 18):
        m.box((w, 0.222, 0.007), (0, 0.113, 0), mat="chrome", col=c, r=0.003, seg=2)
        m.box((w - 0.008, 0.212, 0.001), (0, 0.113, 0.0036), mat="gloss", col="#0c0d10", r=0)
        with m.at((0, 0.116, 0.0048), (-90, 0, 0)):
            m.quad(w - 0.024, 0.192)
        m.lathe([(0.012, 0), (0, 0.0005)], (0, 0.12, -0.0043), (180, 0, 0), n=12, mat="gloss", col="#e06a42")
    for x in (-0.13, 0.13):
        m.box((0.03, 0.17, 0.003), (x, 0, 0.0016), mat="gloss", col=BLACK, r=0)
    return m


def keyboard():
    m = model("keyboard_a", "desk_item", ("desk",))
    p = 0.0205
    w = p * 15
    x0 = -0.21
    with m.at((0, 0, 0.004), (3, 0, 0)):
        m.box((w + 0.016, 5 * p + 0.016, 0.012), (x0 + w / 2, 0, 0.0065), mat="gloss", col="#e9e4d8", r=0.004, seg=2)
        acc = {(0, 0): "#d3563a", (2, 13 - 1): "#d3563a", (4, 3): "#8f989b"}
        acc |= {(r, 0): "#8f989b" for r in (1, 2, 3, 4)} | {(0, 13): "#8f989b", (1, 13): "#8f989b", (3, 11): "#8f989b"}
        acc |= {(4, i): "#8f989b" for i in (1, 2, 4, 5, 6, 7)}
        keycaps(m, x0, 2.5 * p, ROWS, p, 0.0124, "#f7f3ea", acc, h=0.0075)
    m.tube(smooth([(x0 + 0.1, 0.055, 0.008), (x0 + 0.1, 0.085, 0.004), (x0 + 0.13, 0.11, 0.004), (x0 + 0.2, 0.12, 0.004)], 3), 0.0025, n=5, mat="gloss", col=BLACK)
    # mouse on a small pad
    m.box((0.13, 0.16, 0.003), (0.185, 0, 0.0016), mat="fabric", col="#3d4650", r=0.001)
    with m.at((0.185, -0.005, 0.0035), (0, 0, -8)):
        loft(m, [(0, 0.054, 0.1, 0), (0.012, 0.06, 0.106, 0), (0.024, 0.053, 0.09, 0.004), (0.031, 0.036, 0.062, 0.008), (0.034, 0.012, 0.028, 0.01)], 18, 2.4, mat="gloss", col="#f1eee6")
        m.box((0.0015, 0.04, 0.002), (0, -0.024, 0.0265), (24, 0, 0), mat="gloss", col="#77787c", r=0)
        m.cyl(0.007, 0.006, (0, -0.024, 0.024), (0, 90, 0), n=10, mat="gloss", col=BLACK)
    return m


def mug():
    m = model("mug_a", "desk_item", ("desk", "shelf"))
    c = "#d9683f"
    m.lathe([(0, 0.002), (0.032, 0.002), (0.034, 0), (0.038, 0.004), (0.041, 0.02), (0.041, 0.09), (0.0395, 0.093), (0.038, 0.092), (0.037, 0.086), (0.0365, 0.072)], n=24, mat="gloss", col=c)
    m.lathe([(0.0412, 0.024), (0.0418, 0.025), (0.0418, 0.04), (0.0412, 0.041)], n=24, mat="gloss", col=IVORY)
    m.lathe([(0.037, 0), (0.03, 0.0008), (0, 0.0008)], (0, 0, 0.079), n=20, mat="gloss", col="#4a2a18")
    m.tube(smooth([(0.038, 0, 0.076), (0.062, 0, 0.076), (0.071, 0, 0.052), (0.06, 0, 0.026), (0.038, 0, 0.022)], 3), 0.0058, n=8, mat="gloss", col=c)
    return m


def papers():
    m = model("papers_a", "desk_item", ("desk",))
    R = m.rng
    for i, (x, y, a) in enumerate(((-0.05, 0.02, 14), (0.07, 0.03, -9), (0.01, -0.03, 4), (0.05, -0.05, -24))):
        z = 0.001 + 0.0045 * i
        with m.at((x, y, z), (0, 0, a)):
            page(m, 0.21, 0.297, [0.002, 0.003, 0.003, 0.016][i], ["#b5532f", "#2f6fb0", "#3f7f56", "#b5532f"][i], ["#fff1d2", "#ffffff", "#eef5ff", "#ffffff"][i])
    with m.at((0.06, -0.02, 0.0228), (0, 0, 40)):              # pen on top
        m.cyl(0.0045, 0.125, rot=(90, 0, 0), n=8, mat="gloss", col="#23304e")
        m.cyl(0.0048, 0.006, (0, 0.02, 0), (90, 0, 0), n=8, mat="brass")
        m.lathe([(0.0042, 0), (0.0008, 0.013), (0, 0.014)], (0, -0.0622, 0), (90, 0, 0), n=8, mat="brass")
        m.box((0.003, 0.035, 0.0015), (0, 0.045, 0.0055), mat="brass", r=0)
    return m


def headphones():
    """Lying on the desk: ear cups on their rims, the band leaning back."""
    m = model("headphones_a", "desk_item", ("desk", "shelf"))
    for s in (-1, 1):
        with m.at((s * 0.078, -0.055, 0.042), (0, 90 * s, 0)):  # local z points away from the ear
            m.lathe([(0, 0.0), (0.033, 0.0), (0.041, 0.006), (0.042, 0.02), (0.035, 0.028), (0.02, 0.031), (0, 0.031)], n=22, mat="gloss", col="#33353b")
            m.lathe([(0.018, -0.002), (0.024, -0.016), (0.034, -0.018), (0.0405, -0.01), (0.039, 0.002)], n=22, mat="hide", col="#8a5230")
            m.lathe([(0.02, 0), (0, 0.0005)], (0, 0, -0.003), n=16, col="#1b1c20")
            m.lathe([(0.02, 0.0302), (0.02, 0.0325), (0.012, 0.0332), (0, 0.0332)], n=18, mat="brass")
        m.tube(smooth([(s * 0.094, -0.055, 0.077), (s * 0.094, -0.03, 0.07), (s * 0.093, 0.01, 0.052)], 3), 0.0042, n=6, mat="chrome")
    band = smooth([(-0.093, 0.0, 0.056), (-0.09, 0.05, 0.036), (-0.062, 0.102, 0.018), (0, 0.124, 0.0125), (0.062, 0.102, 0.018), (0.09, 0.05, 0.036), (0.093, 0.0, 0.056)], 3)
    m.tube(band, 0.0075, n=8, mat="gloss", col="#33353b")
    m.tube(band[5:-5], 0.0118, n=8, mat="hide", col="#8a5230")
    m.tube(smooth([(-0.09, -0.09, 0.02), (-0.09, -0.115, 0.004), (-0.03, -0.12, 0.003), (0.0, -0.085, 0.003), (0.04, -0.1, 0.003)], 3), 0.002, n=5, mat="gloss", col=BLACK)
    return m


def pencil_cup():
    m = model("pencil_cup_a", "desk_item", ("desk", "shelf"))
    R = m.rng
    m.lathe([(0, 0), (0.036, 0), (0.038, 0.002), (0.038, 0.098), (0.0365, 0.1), (0.0345, 0.099), (0.034, 0.01), (0, 0.01)], n=22, mat="gloss", col="#3f7f86")
    m.lathe([(0.0382, 0.07), (0.0388, 0.071), (0.0388, 0.083), (0.0382, 0.084)], n=22, mat="brass")
    for i, c in enumerate(("#f0b030", "#c2281f", "#2f6fb0", "#3f9a5c", "#e8e2d2", "#e07a3a", "#2a2b30")):
        a = i * 0.9
        L = R.uniform(0.135, 0.165)
        foot, d = polar(a + 2.6, 0.018, 0.012), (polar(a, 0.026, 0.1) - polar(a + 2.6, 0.018, 0.012)).normalized()
        tip = foot + d * L
        m.rod(foot, tip, 0.0036, n=6, mat="gloss", col=c, flat=True)
        m.tube([tip, tip + d * 0.012], [0.0036, 0.0012], n=6, mat="paint", col="#e8c79a", cap=False)
        m.tube([tip + d * 0.0115, tip + d * 0.016], [0.0013, 0.0003], n=5, mat="paint", col=c)
    m.box((0.024, 0.0025, 0.17), (-0.004, 0.014, 0.1), (-5, 6, 20), mat="wood", col="#ffdca8", r=0.0008)      # ruler
    for s in (-1, 1):                                          # scissors
        with m.at((0.008 + s * 0.008, -0.018, 0.137), (90, 0, 0)):
            m.tube(arc3(0.0095, 12), 0.0028, n=5, mat="gloss", col="#d3563a", closed=True)
        m.rod((0.008 + s * 0.005, -0.018, 0.128), (0.008 - s * 0.003, -0.016, 0.05), 0.0026, n=5, mat="chrome")
    return m


def arc3(r, n):
    return [(r * math.cos(2 * math.pi * i / n), 1.3 * r * math.sin(2 * math.pi * i / n), 0) for i in range(n)]


# ---------- lights ----------
def pendant():
    m = model("pendant_a", "light", ("ceiling",))
    z = -1.02                                                  # rim of the shade
    m.lathe([(0, -0.03), (0.045, -0.03), (0.055, -0.022), (0.055, 0)], n=20, mat="metal")
    m.rod((0, 0, -0.03), (0, 0, z + 0.27), 0.0045, n=6, mat="fabric", col="#5a2a20")
    m.lathe([(0.02, 0.17), (0.024, 0.175), (0.024, 0.235), (0.012, 0.25), (0.006, 0.275), (0, 0.275)], (0, 0, z), n=16, mat="brass")
    outer = [(0.2, 0), (0.203, 0.004), (0.196, 0.04), (0.165, 0.1), (0.105, 0.148), (0.045, 0.172), (0.02, 0.178)]
    m.lathe(outer, (0, 0, z), n=32, mat="gloss", col="#2b3a3d")
    m.lathe([(max(r - 0.005, 0.012), h - 0.003) for r, h in outer[::-1]] + [(0.2, 0)], (0, 0, z), n=32, mat="gloss", col="#f2dcae")
    m.cyl(0.018, 0.04, (0, 0, z + 0.15), n=12, mat="brass")
    m.lathe([(0, 0), (0.022, 0.006), (0.034, 0.026), (0.034, 0.042), (0.02, 0.07), (0.014, 0.088)], (0, 0, z + 0.045), n=16, mat="bulb")
    m.anchor("light_anchor", (0, 0, z + 0.07))
    return m


def wall_lamp():
    m = model("wall_lamp_a", "light", ("wall",))
    with facing(m):
        m.lathe([(0, 0), (0.052, 0), (0.055, 0.004), (0.055, 0.012), (0.049, 0.018), (0, 0.02)], n=22, mat="brass")
    y = -0.115
    m.tube(smooth([(0, -0.015, 0), (0, -0.07, -0.002), (0, y + 0.01, -0.025), (0, y, -0.065)], 3), 0.0085, n=8, mat="brass")
    m.lathe([(0, 0), (0.03, 0), (0.056, 0.008), (0.058, 0.02), (0.053, 0.022), (0, 0.02)], (0, y, -0.085), n=22, mat="brass")
    m.lathe([(0.048, 0), (0.05, 0.004), (0.05, 0.176), (0.046, 0.18), (0.042, 0.178), (0.042, 0.012), (0, 0.012)], (0, y, -0.064), n=22, mat="opal", jitter=0)
    m.anchor("light_anchor", (0, y, 0.03))
    return m


# ---------- shelf, soft, leisure ----------
def wall_shelf():
    m = model("wall_shelf_a", "shelf", ("wall",))
    w, d, t = 0.95, 0.25, 0.036
    m.box((w, d, t), (0, -d / 2, 0), mat="wood", col="#ffe0c0", r=0.005, seg=2, grain=0)
    for x in (-0.34, 0.34):
        z = -t / 2
        m.box((0.03, d - 0.03, 0.006), (x, -d / 2 + 0.015, z - 0.0031), mat="metal", r=0.0015)
        m.box((0.03, 0.006, 0.19), (x, -0.0032, z - 0.101), mat="metal", r=0.0015)
        m.tube(smooth([(x, -0.006, z - 0.17), (x, -0.075, z - 0.135), (x, -0.15, z - 0.07), (x, -0.185, z - 0.006)], 3), 0.006, n=6, mat="metal")
        for zz in (0.045, 0.165):
            m.cyl(0.0065, 0.005, (x, -0.008, z - zz), (90, 0, 0), n=8, mat="brass")
    for i, x in enumerate((-0.3, 0, 0.3)):
        m.anchor(f"surface_{i + 1}", (x, -d / 2, t / 2))
    return m


def pouf():
    m = model("pouf_a", "pouf")
    c, g = "#d99a55", 12
    prof = [(0.2, 0.0), (0.245, 0.025), (0.283, 0.09), (0.3, 0.17), (0.302, 0.26), (0.285, 0.35), (0.245, 0.412), (0.18, 0.448), (0.1, 0.463), (0.028, 0.458)]
    gored(m, prof, g, 0.045, sub=4, col=c)
    for i in range(g):                                         # raised stitching in the seams
        a = 2 * math.pi * i / g
        m.tube([polar(a, r * 0.957 + 0.0005, z + (0.0015 if r < 0.2 else 0)) for r, z in prof[1:]], 0.0035, n=4, mat="hide", col="#e6c596", cap=False)
    m.lathe([(0.034, 0), (0.033, 0.006), (0.02, 0.011), (0, 0.012)], (0, 0, 0.456), n=16, mat="hide", col="#a8683a")
    m.anchor("seat_anchor", (0, 0, 0.46))
    return m


def cushion():
    """Stands on its edge and leans back a little, ready for a sofa."""
    m = model("cushion_a", "cushion")
    w = 0.44
    with facing(m, (0, -0.02, 0.219), 14):
        m.cushion((w, w, 0.17), mat="fabric", col="#e0a03c", n=9, soft=0.5)
        edge = [math.sin((i / 6 - 0.5) * math.pi) for i in range(6)]
        rim = [(b * 0.93, -1 + 0.07 * b * b) for b in edge]            # one side of the kit's cushion outline
        rim = [(a * cs - b * sn, a * sn + b * cs) for cs, sn in ((1, 0), (0, 1), (-1, 0), (0, -1)) for a, b in rim]
        rim = [(x * w / 2, y * w / 2, 0) for x, y in rim]
        m.tube(rim, 0.006, n=5, mat="fabric", col="#9c5a20", closed=True)
        for k, c in ((-0.09, "#f4e6c8"), (0.0, "#a8392b"), (0.09, "#f4e6c8")):       # woven bands on the front
            V, F = [], []
            for i in range(13):
                a = -0.93 + 1.86 * i / 12
                for y in (k - 0.011, k + 0.011):
                    b = y * 2 / w
                    V.append((a * w / 2 * (1 - 0.07 * b * b), y, ((1 - a**4) * (1 - b**4)) ** 0.5 * 0.085 + 0.0035))
                if i:
                    F.append((2 * i - 2, 2 * i, 2 * i + 1, 2 * i - 1))
            m.add(V, F, "fabric", c)
    return m


def guitar():
    m = model("guitar_a", "guitar")
    half = [(0.0, 0.0), (0.1, 0.008), (0.17, 0.055), (0.192, 0.135), (0.168, 0.215), (0.128, 0.275), (0.13, 0.335), (0.146, 0.385), (0.128, 0.445), (0.07, 0.476), (0.0, 0.482)]
    pts = smooth([(x, y, 0) for x, y in half] + [(-x, y, 0) for x, y in half[-2:0:-1]], 2, closed=True)
    pts = [(p.x, p.y) for p in pts]
    with facing(m, (0, -0.015, 0.075), 11):
        m.prism(pts, 0.094, (0, 0, -0.05), mat="wood", col="#d98e62", r=0.004)
        m.prism([(x * 0.982, 0.241 + (y - 0.241) * 0.985) for x, y in pts], 0.004, (0, 0, 0.0435), mat="spruce", r=0.0015, grain=1)
        hole = (0, 0.315, 0.0472)
        disc(m, 0.05, 0.0008, hole, n=20, mat="gloss", col="#140c08")
        m.lathe([(0.05, 0), (0.05, 0.0014), (0.062, 0.0014), (0.062, 0)], hole, n=20, mat="gloss", col="#5a2f1a")
        m.prism([(0.045, 0.27), (0.11, 0.2), (0.115, 0.16), (0.08, 0.17), (0.05, 0.215)], 0.0014, (0, 0, 0.0472), mat="gloss", col="#4a2415", r=0)
        m.box((0.15, 0.026, 0.009), (0, 0.13, 0.0515), mat="wood", col="#7a4a34", r=0.003)
        m.box((0.075, 0.003, 0.004), (0, 0.134, 0.057), mat="paint", col=IVORY, r=0)
        m.box((0.05, 0.36, 0.022), (0, 0.655, 0.037), mat="wood", col="#c98a5c", r=0.007)
        m.box((0.054, 0.452, 0.007), (0, 0.61, 0.0515), mat="wood", col="#6a3f2c", r=0.002)
        for i in range(14):
            m.box((0.054, 0.002, 0.0016), (0, 0.835 - 0.452 * (1 - 0.944 ** (i + 1)) * 1.6, 0.0555), mat="chrome", r=0)
        for i in (2, 4, 6, 8):
            disc(m, 0.004, 0.0008, (0, 0.846 - 0.452 * (1 - 0.944 ** (i + 1)) * 1.6, 0.0549), n=8, mat="paint", col=IVORY)
        m.box((0.054, 0.005, 0.0095), (0, 0.8385, 0.0525), mat="paint", col=IVORY, r=0)
        with m.at((0, 0.84, 0.045), (-12, 0, 0)):              # head with tuners
            m.prism([(-0.026, 0), (0.026, 0), (0.037, 0.035), (0.034, 0.155), (0.012, 0.165), (0, 0.158), (-0.012, 0.165), (-0.034, 0.155), (-0.037, 0.035)], 0.015, (0, 0, -0.012), mat="wood", col="#8a5236", r=0.002)
            for s in (-1, 1):
                for i in range(3):
                    y = 0.045 + 0.038 * i
                    disc(m, 0.004, 0.012, (s * 0.02, y, 0.002), n=6, mat="chrome")
                    m.rod((s * 0.03, y, -0.004), (s * 0.05, y, -0.004), 0.0022, n=4, mat="chrome", cap=False)
                    m.ball(0.0085, (s * 0.052, y, -0.004), n=6, rings=3, mat="paint", col=IVORY, scale=(0.6, 1, 0.6))
        for i in range(6):
            x = -0.0175 + 0.007 * i
            m.rod((x * 1.4, 0.134, 0.0592), (x, 0.8385, 0.0578), 0.0008, n=3, mat="chrome", cap=False)
    # stand: a yoke under the body, a back strut and a padded neck rest
    for s in (-1, 1):
        m.tube(smooth([(s * 0.09, -0.125, 0.06), (s * 0.09, -0.115, 0.055), (s * 0.095, 0.02, 0.055), (s * 0.13, 0.09, 0.03), (s * 0.17, -0.12, 0.008)][:3], 2), 0.008, n=5, mat="fabric", col="#3a3b40")
        m.rod((s * 0.095, 0.02, 0.055), (s * 0.17, -0.14, 0.009), 0.0075, n=6, mat="metal")
        m.ball(0.0115, (s * 0.17, -0.14, 0.0115), n=6, rings=4, mat="gloss", col=BLACK)
    m.rod((-0.1, 0.02, 0.055), (0.1, 0.02, 0.055), 0.0075, n=6, mat="metal")
    m.rod((0, 0.02, 0.055), (0, 0.2, 0.009), 0.0075, n=6, mat="metal")
    m.ball(0.0115, (0, 0.2, 0.0115), n=6, rings=4, mat="gloss", col=BLACK)
    m.rod((0, 0.075, 0.041), (0, 0.105, 0.42), 0.0075, n=6, mat="metal")
    m.tube([(-0.06, 0.09, 0.42), (0.06, 0.09, 0.42)], 0.011, n=8, mat="fabric", col="#3a3b40")
    return m


def umbrella(m, foot, top, col, wood):
    """Folded umbrella, tip down at foot, hooked handle at the top."""
    a, b = Vector(foot), Vector(top)
    d = b - a
    rot = d.to_track_quat("Z", "Y").to_euler()
    L = d.length
    with m.at(a, [math.degrees(x) for x in rot]):
        m.rod((0, 0, 0), (0, 0, L), 0.0055, n=6, mat="metal")
        gored(m, [(0.007, 0.05), (0.018, 0.16), (0.029, 0.4), (0.036, 0.52), (0.033, 0.55), (0.007, 0.545)], 6, 0.3, sub=2, mat="fabric", col=col)
        m.lathe([(0.0275, -0.01), (0.0315, -0.008), (0.0335, 0.008), (0.0295, 0.01)], (0, 0, 0.42), n=9, mat="hide", col="#3a2a20")
        m.tube([(0, 0, L - 0.06), (0, 0, L)] + [(0.035 - 0.035 * math.cos(math.radians(t)), 0, L + 0.035 * math.sin(math.radians(t))) for t in range(35, 211, 35)],
               0.0105, n=6, mat=wood[0], col=wood[1])


def umbrella_stand():
    m = model("umbrella_stand_a", "umbrella_stand")
    r, h = 0.115, 0.46
    m.lathe([(0, 0), (r + 0.008, 0), (r + 0.01, 0.004), (r + 0.01, 0.026), (r, 0.032), (r, h - 0.02), (r + 0.007, h - 0.016), (r + 0.009, h - 0.006), (r + 0.005, h), (r - 0.006, h), (r - 0.009, h - 0.01), (r - 0.009, 0.02), (0, 0.02)], n=26, mat="brass")
    for z in (0.12, 0.34):
        m.lathe([(r - 0.001, -0.007), (r + 0.005, -0.004), (r + 0.005, 0.004), (r - 0.001, 0.007)], (0, 0, z), n=26, mat="brass", col="#d9b27a")
    for s in (-1, 1):
        m.tube(smooth([(s * (r - 0.002), 0, 0.37), (s * (r + 0.03), 0, 0.37), (s * (r + 0.03), 0, 0.29), (s * (r - 0.002), 0, 0.29)], 3), 0.006, n=6, mat="brass")
    umbrella(m, (0.03, 0.045, 0.024), (-0.05, -0.045, 0.79), "#2f4b66", ("wood", "#ffd0a0"))
    umbrella(m, (-0.05, -0.02, 0.024), (0.066, -0.01, 0.74), "#a8392b", ("wood", "#a86a48"))
    umbrella(m, (0.045, -0.05, 0.024), (0.0, 0.066, 0.82), "#34363c", ("gloss", BLACK))
    return m


FILES = {
    "decor/plants/plants.glb": lambda: [fiddle_leaf(), palm(), monstera(), fern(), olive_tree(), pothos(), succulent()],
    "decor/rugs/rugs.glb": lambda: [rug("kilim_a", "rug_kilim", 3.4, 2.3), rug("stripe_a", "rug_stripe", 3.0, 2.0)],
    "decor/wall_art/wall_art.glb": lambda: [framed("framed_arches_a", "art_arches", "wood", "#ffd8ac", "#f6f1e6"),
                                            framed("framed_shapes_a", "art_shapes", "metal", None, "#ece6d8"), neon()],
    "decor/clocks/clocks.glb": lambda: [wall_clock()],
    "decor/boards/boards.glb": lambda: [pin_board(), wall_screen()],
    "decor/books/books.glb": lambda: [book_stack()],
    "decor/boxes_bags/boxes_bags.glb": lambda: [cardboard_boxes(), backpack()],
    "decor/bins/bins.glb": lambda: [paper_bin()],
    "decor/machines/machines.glb": lambda: [arcade(), server_rack(), printer(), robot_vacuum()],
    "decor/desk_items/desk_items.glb": lambda: [monitor(), laptop(), keyboard(), mug(), papers(), headphones(), pencil_cup()],
    "decor/lights/lights.glb": lambda: [pendant(), wall_lamp()],
    "decor/shelves/shelves.glb": lambda: [wall_shelf()],
    "decor/soft/soft.glb": lambda: [pouf(), cushion()],
    "decor/leisure/leisure.glb": lambda: [guitar(), umbrella_stand()],
}


def models():
    return [m for f in FILES.values() for m in f()]
