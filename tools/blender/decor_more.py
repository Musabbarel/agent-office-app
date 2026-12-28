"""More decor, second pool: 67 pieces next to the first set in decor.py.

One function per model, one .glb per group (FILES at the bottom, *_2.glb so that
nothing clashes with decor.py). Helpers, materials and conventions come from
decor.py: everything faces the front (-Y); inside `with facing(m)` local x is right,
y is up and z points out of the wall. Printed pictures and lettering are flat
vertex-coloured shapes, so no model needs a texture of its own.
"""
import math

from decor import (BLACK, BOARD, GREENS, IVORY, MATS as BASE, RED, UP, along, arc, arch, book, carton, disc,
                   facing, frame_bars, frond, gored, leaflets, lerp, loft, model as base_model, patch, polar, pot, rug,
                   smooth, split_leaf)
from kit import Vector, lathe_blob, mat

MATS = {
    **BASE,
    "accent": mat("#d9a441", "metal", 1.0, rough=0.6, metal=1.0),      # trophies: the app recolours this slot
    "neon_amber": mat("#3a2606", None, rough=0.3, emit="#ffa51c", emit_strength=2.6),
    "daylight": mat("#ffffff", None, rough=0.4, emit="#fff0dc", emit_strength=2.4),
    "water": mat("#7fc0e6", None, rough=0.06, alpha=0.45, double=True),
}

CLAY, OCHRE, TEAL, NAVY, SAGE, SAND, ROSE = "#c4633c", "#dba03c", "#3f7f86", "#2b3f5c", "#7f9a72", "#e3cfa8", "#dd9a8c"
INK, STEEL, OAK, WALNUT = "#33353b", "#b9bcc4", "#d9a26a", "#8a5236"


# ---------- helpers ----------
def model(name, typ, placement=("floor",), extra=None):
    return base_model(name, typ, placement, {**MATS, **(extra or {})})


def flat(m, pts, z=0.0, col=None, mat="paint"):
    """Flat coloured outline in the local xy-plane, facing +z."""
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))
    pts = pts if area > 0 else pts[::-1]
    m.add([(x, y, z) for x, y in pts], [tuple(range(len(pts)))], mat, col, None, jitter=0.02)


def rect(m, x, y, w, h, z=0.0, col=None, mat="paint"):
    flat(m, [(x - w / 2, y - h / 2), (x + w / 2, y - h / 2), (x + w / 2, y + h / 2), (x - w / 2, y + h / 2)], z, col, mat)


def dot(m, x, y, r, z=0.0, col=None, mat="paint", n=20):
    flat(m, arc(x, y, r, 0, 360 - 360 / n, n - 1), z, col, mat)


def ring(m, r0, r1, z, col, mat="paint", n=40, a0=0.0, a1=360.0):
    """Flat ring, or a piece of it, around the origin, facing +z."""
    V, F = [], []
    for i in range(n + 1):
        a = math.radians(lerp(a0, a1, i / n))
        V += [polar(a, r0, z)[:], polar(a, r1, z)[:]]
        if i:
            k = 2 * i
            F.append((k - 2, k - 1, k + 1, k))
    m.add(V, F, mat, col, None, jitter=0.02)


def ribbon(m, pts, w, z=0.0, col=INK, mat="paint"):
    """Flat drawn line of width w through 2D points."""
    P = [Vector((*p[:2], 0)) for p in pts]
    V, F = [], []
    for i, p in enumerate(P):
        a = (p - P[i - 1]).normalized() if i else (P[1] - p).normalized()
        b = (P[i + 1] - p).normalized() if i < len(P) - 1 else a
        t = (a + b).normalized() if (a + b).length > 0.1 else b
        k = min(1 / max(t.dot(b), 0.5), 1.6)                   # wider at corners
        s = Vector((-t.y, t.x, 0)) * (w / 2 * k)
        V += [(p.x - s.x, p.y - s.y, z), (p.x + s.x, p.y + s.y, z)]
        if i:
            j = 2 * i
            F.append((j - 2, j, j + 1, j - 1))
    m.add(V, F, mat, col, None, jitter=0)


# Capital letters and digits as strokes on a grid 4 wide and 6 high: "xyxy xyxy".
FONT = {"A": "002640 1232", "B": "000636453303 3342413000", "C": "4130100105163645", "D": "00062645412000", "E": "46060040 0333",
        "G": "45361605011030414323", "H": "0006 4046 0343", "I": "2026", "K": "0006 460340", "L": "060040",
        "N": "00064046", "O": "103041453616050110", "P": "00063645443303", "R": "00063645443303 2340", "S": "011030414233130405163645",
        "T": "0646 2620", "U": "060110304146", "V": "062046", "W": "0610243046", "Y": "062346 2320", "M": "0006234640",
        "0": "103041453616050110", "1": "152620", "2": "05163645440040", "3": "0516364534233241301001", "4": "30360242", "5": "460603334241301001",
        "6": "4516050110304132230302", "7": "064620", "8": "133405163645443342413010011304", "9": "0110304145361605041343"}


def text(m, s, x, y, h, z=0.0, col=INK, w=None, mat="paint"):
    """Hand-lettered capitals centred on (x, y), h high."""
    u = h / 6
    adv = [0 if c == " " else (0 if c in "I1" else 4) for c in s]
    gap = 1.9
    total = sum(a + gap for a in adv) - gap
    cx = -total / 2
    for c, a in zip(s, adv):
        for k, stroke in enumerate(FONT.get(c, "").split()):
            p = [(int(stroke[i]), int(stroke[i + 1])) for i in range(0, len(stroke), 2)]
            off = -2 if a == 0 else 0
            ribbon(m, [(x + (cx + off + px) * u, y + (py - 3) * u) for px, py in p], w or h * 0.13, z + 0.0003 * k, col, mat)
        cx += a + gap


def potted(m, r, h, col, **kw):
    """Matt pot whose soil shares the pot's material (one draw call less)."""
    s = pot(m, r, h, col, **kw)
    m.merge("soil", "paint")
    return s


def ground(m):
    """Let a soft or leaning piece rest exactly on z = 0."""
    low = m.size()[0][2]
    m.v = [v - (0, 0, low) for v in m.v]
    return m


def ribbed(m, pts, radii, ribs, depth, col, mat="paint"):
    """Tube with lengthwise ribs (cactus). Returns [(point on a rib, outward)]."""
    P = [Vector(p) for p in pts]
    n, V, F, tips = ribs * 2, [], [], []
    x = Vector((1, 0, 0))
    for i, p in enumerate(P):
        T = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        x = (x - T * x.dot(T)).normalized()
        y = T.cross(x)
        for k in range(n):
            a = 2 * math.pi * k / n
            d = x * math.cos(a) + y * math.sin(a)
            V.append((p + d * radii[i] * (1 - depth * (k % 2)))[:])
            if k % 2 == 0 and 0 < i < len(P) - 1:
                tips.append((p + d * radii[i], d))
        if i:
            b = (i - 1) * n
            F += [(b + k, b + (k + 1) % n, b + n + (k + 1) % n, b + n + k) for k in range(n)]
    F.append(tuple(range((len(P) - 1) * n, len(P) * n)))
    m.add(V, F, mat, col, None, jitter=0.05)
    return tips


def spines(m, tips, L, col="#f3e6bd", every=1):
    """Two pale needles on each cactus rib point."""
    V, F = [], []
    for p, d in tips[::every]:
        side = d.cross(UP) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        for s in (-1, 1):
            e = p + (d + side * 0.6 * s + UP * m.rng.uniform(-0.3, 0.6)).normalized() * L
            k = len(V)
            V += [(p - UP * L * 0.09)[:], (p + UP * L * 0.09)[:], e[:]]
            F.append((k, k + 1, k + 2))
    m.add(V, F, "leaf", col, [[(0.5, 0.5)] * 3 for _ in F], jitter=0)


def blossom(m, loc, r, col, petals=8, rot=(0, 0, 0), heart="#f2c84a", up=0.6):
    with m.at(loc, rot):
        for k in range(2):
            for i in range(petals):
                a = 2 * math.pi * (i + k / 2) / petals
                m.leaf((0, 0, 0), polar(a, r * (1 - 0.25 * k), r * (up + 0.35 * k)), r * 0.5, droop=0.1, fold=0.1, seg=2, shape=0.6, col=col)
        m.ball(r * 0.24, (0, 0, r * 0.22), n=6, rings=4, mat="leaf", col=heart)


# ---------- plants ----------
def sword(m, base, az, lean, L, w, twist):
    """Stiff upright leaf with light edges and cross bands (snake plant)."""
    seg, across = 9, (-1, -0.7, 0, 0.7, 1)
    d = polar(az, math.sin(lean), math.cos(lean))
    V, parts = [], {"#e2d483": [], "#6f9c58": [], "#4f7f4a": []}
    for i in range(seg + 1):
        t = i / seg
        c = Vector(base) + d * L * t + polar(az, 0.05 * L * t * t)
        a = az + math.pi / 2 + twist * t
        s, f = polar(a), polar(a + math.pi / 2)
        k = w / 2 * (0.62 + 0.75 * t - 0.4 * t * t if t < 0.7 else 0.95 * max(1 - ((t - 0.7) / 0.3) ** 2, 0) ** 0.7 + 0.02)
        V += [(c + s * q * k + f * (0.35 * q * q * k))[:] for q in across]
        if i:
            for j in range(4):
                b = (i - 1) * 5 + j
                key = "#e2d483" if j in (0, 3) else ("#6f9c58" if i % 2 else "#4f7f4a")
                parts[key].append(((b, b + 1, b + 6, b + 5), [(j / 4, t - 1 / seg), ((j + 1) / 4, t - 1 / seg), ((j + 1) / 4, t), (j / 4, t)]))
    for col, q in parts.items():
        m.add(V, [f for f, _ in q], "leaf", col, [u for _, u in q], jitter=0.05)


def snake_plant():
    m = model("snake_plant_a", "plant")
    R = m.rng
    s = potted(m, 0.15, 0.25, "#d8cdb9", taper=0.86)
    for i in range(17):
        k = i / 16
        sword(m, polar(i * 2.4, 0.015 + 0.085 * k**0.6, s - 0.01), i * 2.4 + R.uniform(-0.3, 0.3), math.radians(lerp(2, 17, k) + R.uniform(-2, 3)),
              lerp(0.74, 0.36, k) * R.uniform(0.86, 1.1), R.uniform(0.062, 0.078), R.uniform(-0.9, 0.9))
    return m


def rubber_plant():
    m = model("rubber_plant_a", "plant")
    R = m.rng
    s = pot(m, 0.175, 0.3, "#efe9dc", mat="gloss", taper=0.72, rim=0)
    for pts, count, top in (([(0, 0, s), (0.02, 0.01, 0.6), (-0.01, 0, 1.0), (0.02, 0, 1.36)], 17, 1), ([(-0.03, 0.02, s), (-0.1, 0.05, 0.6), (-0.15, 0.08, 1.02)], 11, 0.8),
                            ([(0.03, -0.03, s), (0.11, -0.06, 0.5), (0.15, -0.09, 0.8)], 9, 0.8)):
        pts = smooth(pts, 3)
        k = len(pts) - 1
        m.tube(pts, [lerp(0.014, 0.006, i / k) for i in range(k + 1)], n=6, mat="bark")
        for i in range(count):
            t = lerp(0.24, 1, i / (count - 1))
            p, _ = along(pts, t)
            e = math.radians(lerp(8, 62, t**2) + R.uniform(-9, 9))
            d = polar(i * 2.4 + R.uniform(-0.3, 0.3), math.cos(e), math.sin(e))
            q = p + d * 0.045
            m.rod(p, q, 0.0035, n=4, mat="leaf", col="#a3543c", cap=False)
            L = lerp(0.27, 0.19, t) * R.uniform(0.9, 1.1) * top
            m.leaf(q, q + d * L, L * R.uniform(0.5, 0.58), droop=R.uniform(0.08, 0.22), fold=0.24, seg=6, shape=0.5,
                   col=R.choice(["#3f7a4c", "#357044", "#4a8a52", "#5b5f48"]) if t < 0.9 else "#79a65a", jitter=0.06)
        m.tube([pts[-1], pts[-1] + Vector((0.006, 0, 0.09))], [0.007, 0.001], n=5, mat="leaf", col="#c2523c")      # new leaf in its sheath
    return m


def cactus():
    m = model("cactus_a", "plant")
    s = potted(m, 0.16, 0.24, CLAY, saucer=True)
    trunk = [(0, 0, s - 0.01 + z) for z in (0, 0.06, 0.2, 0.36, 0.52, 0.68, 0.8, 0.88, 0.92, 0.935)]
    tips = ribbed(m, trunk, [0.07, 0.082, 0.088, 0.09, 0.088, 0.083, 0.072, 0.052, 0.028, 0.008], 11, 0.2, "#5d9150")
    for a, z, up, r in ((0.35, 0.5, 0.3, 0.05), (3.6, 0.62, 0.2, 0.044)):
        b, c = polar(a, 0.06, z), polar(a, 0.185, z + 0.035)
        arm = smooth([b, polar(a, 0.14, z), c, c + UP * up * 0.5, c + UP * up], 3)
        arm += [c + UP * (up + 0.022), c + UP * (up + 0.032)]
        k = len(arm)
        tips += ribbed(m, arm, [r * 0.86] * 3 + [r] * (k - 6) + [r * 0.88, r * 0.55, r * 0.12], 8, 0.2, "#669c58")
    spines(m, tips, 0.017)
    blossom(m, (0.012, 0, s + 0.92), 0.04, "#ea6f8e")
    blossom(m, polar(0.35, 0.185, 0.865), 0.03, "#ea6f8e")
    return m


def cactus_small():
    """Round cactus with a flower and a small column in one pot."""
    m = model("cactus_small_a", "plant", ("window_sill", "desk", "shelf"))
    s = potted(m, 0.05, 0.07, "#e8dcc6", n=16, rim=0.007)
    m.lathe([(0.0515, 0), (0.0525, 0.001), (0.0525, 0.007), (0.0515, 0.008)], (0, 0, 0.044), n=16, col=TEAL)
    prof = [(0.4, -0.75), (0.82, -0.45), (1.0, 0.05), (0.85, 0.5), (0.5, 0.82), (0.12, 0.93)]
    tips = ribbed(m, [(-0.011, -0.006, s + 0.026 + 0.032 * z) for _, z in prof], [0.032 * r for r, _ in prof], 10, 0.17, "#5f9f62")
    tips += ribbed(m, [(0.027, 0.012, s - 0.004 + z) for z in (0, 0.03, 0.06, 0.075, 0.082)], [0.012, 0.0135, 0.013, 0.008, 0.002], 7, 0.18, "#86b45c")
    spines(m, tips, 0.0065, every=2)
    blossom(m, (-0.011, -0.006, s + 0.055), 0.017, "#f07a5a", petals=6)
    for i in range(4):
        m.ball(0.005, polar(i * 1.5 + 0.9, 0.037, s + 0.002), n=5, rings=4, col="#cfc3ae", flat=True)
    return m


def hanging_fern():
    m = model("hanging_fern_a", "plant", ("ceiling",))
    R = m.rng
    z = -1.05
    m.lathe([(0, -0.02), (0.018, -0.02), (0.026, -0.012), (0.026, 0)], n=12, col="#8a6a3a")
    m.tube([(0, 0, -0.018), (0, 0, -0.4)], 0.004, n=5, mat="paint", col="#e6d6b4")
    m.ball(0.017, (0, 0, -0.4), n=8, rings=6, col="#b98a54")
    s = potted(m, 0.115, 0.15, "#e6dfd0", z=z, taper=0.6, n=18, rim=0.008)
    for i in range(3):
        a = 0.5 + 2 * math.pi * i / 3
        m.tube([(0, 0, -0.41), polar(a, 0.127, z + 0.145), polar(a, 0.112, z + 0.09), polar(a, 0.076, z - 0.004), (0, 0, z - 0.03)], 0.0035, n=4, mat="paint", col="#e6d6b4", cap=False)
        m.ball(0.0085, polar(a, 0.129, z + 0.143), n=6, rings=4, col="#e6d6b4")
    m.ball(0.013, (0, 0, z - 0.032), n=7, rings=5, col="#e6d6b4")
    m.lathe([(0.004, -0.13), (0.013, -0.125), (0.009, -0.05), (0.011, -0.035)], (0, 0, z), n=7, col="#e6d6b4")          # tassel
    n = 21
    for i in range(n):
        k = i / (n - 1)
        a = i * 2.4 + R.uniform(-0.2, 0.2)
        pts = arch(polar(a, 0.02 + 0.05 * k, s), a, lerp(0.34, 0.5, k) * R.uniform(0.85, 1.1), lerp(84, 46, k), lerp(5, -86, k), 6, R.uniform(-0.3, 0.3))
        frond(m, pts, 14, 0.085, 0.022, R.choice(["#7cc04a", "#8fcf57", "#69b043"]), start=0.12, sweep=12, lift=0.12, droop=0.3, r=0.003)
    return m


def bonsai():
    m = model("bonsai_a", "plant", ("desk", "shelf"))
    R = m.rng
    loft(m, [(0.008, 0.2, 0.13, 0), (0.012, 0.21, 0.14, 0), (0.044, 0.232, 0.162, 0), (0.05, 0.246, 0.176, 0), (0.058, 0.246, 0.176, 0)], 24, 5, mat="paint", col="#3f5d72")
    for x in (-0.07, 0.07):
        m.box((0.035, 0.1, 0.01), (x, 0, 0.005), mat="paint", col="#34506a", r=0)
    loft(m, [(0.05, 0.226, 0.156, 0), (0.0595, 0.222, 0.152, 0), (0.067, 0.12, 0.08, 0)], 16, 4, mat="paint", col="#5f7d3e")
    trunk = smooth([(-0.03, 0, 0.055), (-0.008, 0.004, 0.1), (0.03, 0, 0.14), (0.012, -0.004, 0.185), (-0.025, 0, 0.225), (-0.008, 0, 0.275)], 3)
    k = len(trunk) - 1
    m.tube(trunk, [lerp(0.0175, 0.005, (i / k) ** 0.8) for i in range(k + 1)], n=8, mat="bark")
    for a in range(4):
        m.tube([(-0.027, 0, 0.074), Vector((-0.03, 0, 0.061)) + polar(a * 1.6 + 0.4, 0.034)], [0.01, 0.003], n=5, mat="bark", cap=False)
    pads = [(0.105, 0.0, 0.175, 0.056, 6), (-0.1, -0.01, 0.222, 0.052, 11), (0.055, 0.03, 0.25, 0.046, 13), (-0.01, -0.005, 0.3, 0.06, 15), (0.035, -0.045, 0.2, 0.038, 8)]
    for x, y, z, r, at in pads:
        c = Vector((x, y, z))
        m.tube(smooth([trunk[at], trunk[at].lerp(c, 0.55) + UP * 0.008, c - UP * r * 0.2], 2), [0.0065, 0.0055, 0.0045, 0.0035, 0.003], n=5, mat="bark", cap=False)
        lathe_blob(m, R, (x, y, z), r * 0.82, "#6f9f48", n=8, flat=0.42, mat="leaf")
        items = []
        for i in range(58):
            q = 1 - 1.25 * (i + 0.5) / 58
            d = polar(i * 2.4, math.sqrt(1 - q * q), q * 0.6)
            p = c + Vector((d.x, d.y, d.z * 0.75)) * r * R.uniform(0.72, 0.95)
            items.append((p, d + UP * 0.35 + polar(R.uniform(0, 6.3), 0.5), d, R.uniform(0.014, 0.02), 0.011, 0.2))
        leaflets(m, items, R.choice(["#7fae4c", "#8fbd58", "#73a346"]), ((0, 0.3), (0.5, 1), (1, 0)))
    for i, x in enumerate((0.075, 0.09, -0.085)):
        m.ball(0.009 - 0.001 * i, (x, -0.03 + 0.03 * i, 0.062), n=6, rings=4, col="#a9a59c", scale=(1.3, 1, 0.8), flat=True)
    return m


def bamboo():
    m = model("bamboo_a", "plant")
    R = m.rng
    s = 0.33
    loft(m, [(0, 0.3, 0.3, 0), (0.008, 0.316, 0.316, 0), (0.34, 0.38, 0.38, 0), (0.352, 0.38, 0.38, 0), (0.358, 0.366, 0.366, 0)], 28, 8, mat="paint", col="#4a4d50")
    loft(m, [(0.35, 0.35, 0.35, 0), (0.3585, 0.345, 0.345, 0), (0.364, 0.1, 0.1, 0)], 16, 8, mat="paint", col="#3a271c")
    leaves = {c: [] for c in ("#8ec24e", "#76b043", "#a4cf62")}
    for i in range(9):
        a, k = i * 2.4, (i / 8) ** 0.6
        foot, H = polar(a, 0.025 + 0.095 * k, s), lerp(1.62, 0.95, i / 8) * R.uniform(0.94, 1.06)
        top = foot + polar(a, 0.05 + 0.13 * k, H)
        r, joints = R.uniform(0.009, 0.0125), 7
        p, radii = [], []
        for j in range(joints):                                # swollen joints
            for t, q in ((0.03, 0.95), (0.97, 1.25)):
                p.append(foot.lerp(top, (j + t) / joints)), radii.append(r * q * (1 - 0.5 * (j + t) / joints))
        m.tube(p + [top], radii + [r * 0.3], n=5, mat="paint", col=R.choice(["#a3b553", "#8fa948", "#b9bd62"]))
        for j in range(2, joints + 1):
            for side in range(2):
                b = foot.lerp(top, j / joints)
                az = a + j * 1.9 + side * math.pi + R.uniform(-0.5, 0.5)
                twig = arch(b, az, R.uniform(0.1, 0.17), 52, 12, 3)
                m.tube(twig, 0.0018, n=3, mat="paint", col="#9aae50", cap=False)
                for q in range(6):
                    u, _ = along(twig, lerp(0.35, 1, q / 5))
                    d = polar(az + (q % 2 * 2 - 1) * R.uniform(0.3, 0.9), 1, R.uniform(-0.55, 0.25))
                    leaves[R.choice(list(leaves))].append((u, d, UP + polar(R.uniform(0, 6.3), 0.4), R.uniform(0.1, 0.16), 0.021, R.uniform(0.2, 0.5)))
    for c, items in leaves.items():
        leaflets(m, items, c, ((0, 0.2), (0.3, 1), (1, 0)))
    return m


def monstera_tall():
    """Climbing monstera on a moss pole, twice as tall as monstera_a."""
    m = model("monstera_b", "plant")
    R = m.rng
    s = pot(m, 0.2, 0.33, "#e9e3d6", mat="gloss", taper=0.88, rim=0)
    m.tube([(0, 0.02, s - 0.01), (0, 0.02, 0.8), (0, 0.02, 1.28)], [0.026, 0.025, 0.023], n=8, mat="bark", col="#c9a884")
    vine = [polar(0.9 * i, 0.034, lerp(s, 1.26, i / 14)) + Vector((0, 0.02, 0)) for i in range(15)]
    m.tube(vine, 0.0095, n=5, mat="leaf", col="#7fa650", cap=False)
    n = 21
    for i in range(n):
        t = i / (n - 1)
        p, _ = along(vine, lerp(0.03, 1, t))
        az = -math.pi / 2 + (i * 2.4 + 0.6) % (2 * math.pi) - math.pi + R.uniform(-0.2, 0.2)
        stem = arch(p, az, lerp(0.34, 0.17, t) * R.uniform(0.9, 1.1), lerp(55, 72, t), lerp(-4, 30, t), 4)
        m.tube(stem, [0.0075, 0.0065, 0.006, 0.005, 0.0045], n=4, mat="leaf", col="#8db455", cap=False)
        e = math.radians(lerp(-22, 25, t) + R.uniform(-8, 8))
        L = lerp(0.39, 0.2, t) * R.uniform(0.92, 1.08)
        split_leaf(m, stem[-1], stem[-1] + polar(az + R.uniform(-0.25, 0.25), math.cos(e), math.sin(e)) * L, L,
                   "#8fcb58" if t > 0.9 else R.choice(["#4f9a40", "#5aa845", "#478c3e", "#66b04a"]), droop=R.uniform(0.25, 0.5))
    return m


def fan_palm():
    m = model("palm_b", "plant")
    R = m.rng
    rows = 9                                                   # woven basket: bands that bulge a little
    for i in range(rows):
        z0, z1 = 0.3 * i / rows, 0.3 * (i + 1) / rows
        r = 0.165 + 0.035 * math.sin(math.pi * (i + 0.5) / rows * 0.8 + 0.2)
        p = [(r - 0.008, z0), (r + 0.003, lerp(z0, z1, 0.25)), (r + 0.003, lerp(z0, z1, 0.75)), (r - 0.008, z1)]
        m.lathe(([(0, 0)] if i == 0 else []) + p + ([(r - 0.03, z1), (r - 0.035, z1 - 0.04)] if i == rows - 1 else []), n=22, mat="paint", col=IVORY if i in (5, 6) else ("#c79a5e" if i % 2 else "#b98a4e"))
    m.lathe([(0.17, 0), (0, 0.012)], (0, 0, 0.27), n=14, col="#3a271c")
    for s in (-1, 1):
        m.tube(smooth([(s * 0.18, -0.045, 0.27), (s * 0.215, -0.04, 0.32), (s * 0.215, 0.04, 0.32), (s * 0.18, 0.045, 0.27)], 3), 0.008, n=5, mat="paint", col="#a87a42")
    sections = ((0, 0.25), (0.55, 1), (1, 0))
    for i in range(15):
        k = i / 14
        az = i * 2.4 + R.uniform(-0.2, 0.2)
        stem = arch(polar(az, 0.02 + 0.04 * k, 0.27), az, lerp(0.92, 0.5, k) * R.uniform(0.93, 1.07), lerp(88, 62, k), lerp(72, 18, k), 6)
        m.tube(stem, [0.007, 0.0065, 0.006, 0.0055, 0.005, 0.0045, 0.004], n=5, mat="leaf", col="#8fae4e", cap=False)
        T = (stem[-1] - stem[-2]).normalized()
        T = (T + polar(az, 0.5, -0.15)).normalized()
        S = T.cross(UP).normalized()
        N = S.cross(T)
        L = lerp(0.34, 0.3, k) * R.uniform(0.9, 1.08)
        items = []
        for j in range(21):                                    # pleated fan
            f = lerp(-1, 1, j / 20)
            a = f * math.radians(128)
            d = T * math.cos(a) + S * math.sin(a) + N * (0.18 + 0.12 * (j % 2))
            items.append((stem[-1], d, N + S * (0.5 if j % 2 else -0.5), L * (1 - 0.3 * abs(f) ** 2.5), 0.044, R.uniform(0.18, 0.4)))
        leaflets(m, items, R.choice(GREENS), sections)
    return m


def rosette(m, loc, n, length, width, cols, spread=(10, 72)):
    """Fat pointed leaves around a centre."""
    with m.at(loc):
        for i in range(n):
            t = i / (n - 1)
            with m.at(rot=(0, lerp(*spread, t**0.8) + m.rng.uniform(-4, 4), i * 137.5)):
                L = length * lerp(0.6, 1, t**0.6)
                m.lathe([(0, 0), (width * 0.6, L * 0.2), (width, L * 0.5), (width * 0.55, L * 0.82), (0, L)], n=5, mat="leaf", col=m.rng.choice(cols), scale=(0.5, 1, 1))


def succulent_bowl():
    """Shallow bowl with three different succulents and gravel."""
    m = model("succulent_b", "plant", ("window_sill", "desk", "shelf"))
    m.lathe([(0, 0), (0.05, 0), (0.054, 0.004), (0.084, 0.035), (0.09, 0.054), (0.087, 0.058), (0.083, 0.054), (0.08, 0.046)], n=22, col="#7f8c8d")
    m.lathe([(0.081, 0), (0, 0.007)], (0, 0, 0.047), n=14, col="#d9cbb4")
    rosette(m, (-0.03, 0.012, 0.05), 17, 0.06, 0.011, ["#8fbfae", "#9ccab6", "#82b3a4"])
    rosette(m, (0.036, 0.022, 0.05), 13, 0.07, 0.007, ["#6fae58", "#7fbb62"], (4, 46))
    rosette(m, (0.018, -0.04, 0.05), 13, 0.042, 0.01, ["#c98a86", "#d59a8c", "#b97a80"])
    for i in range(8):
        m.ball(m.rng.uniform(0.004, 0.0065), polar(i * 0.8 + 0.3, m.rng.uniform(0.055, 0.07), 0.052), n=5, rings=3, col=m.rng.choice(["#efe6d4", "#b5a894", "#ded0b8"]), flat=True)
    return m


def flower_vase():
    m = model("flower_vase_a", "plant", ("desk", "shelf", "window_sill"))
    R = m.rng
    m.lathe([(0, 0), (0.028, 0), (0.032, 0.004), (0.052, 0.045), (0.056, 0.075), (0.046, 0.11), (0.026, 0.138), (0.022, 0.155), (0.028, 0.172), (0.026, 0.175), (0.019, 0.158), (0.018, 0.14)], n=24, mat="gloss", col="#4f7f8c")
    m.lathe([(0.0535, 0.048), (0.0572, 0.062), (0.0575, 0.075), (0.0558, 0.086)], n=24, mat="gloss", col="#e9e2d2")
    m.lathe([(0.02, 0), (0, 0.001)], (0, 0, 0.142), n=10, mat="gloss", col="#1d2a2e")
    for i, c in enumerate(("#f0b23e", "#e2604a", "#f4ddc8", "#e2604a", "#f0b23e", "#e88f7c", "#f4ddc8")):
        a, k = i * 2.4, i / 6
        stem = arch(polar(a, 0.004, 0.145), a, lerp(0.225, 0.15, k), lerp(86, 72, k), lerp(74, 36, k), 5)
        m.tube(stem, 0.0024, n=4, mat="leaf", col="#8fb45c", cap=False)
        d = (stem[-1] - stem[-2]).normalized()
        rot = [math.degrees(x) for x in d.to_track_quat("Z", "Y").to_euler()]
        with m.at(stem[-1], rot):                              # tulip: two rings of cupped petals
            m.lathe([(0, -0.003), (0.011, 0.003), (0.0165, 0.016), (0.014, 0.032), (0.008, 0.04)], n=9, mat="matte", col=c)
            for j in range(6):
                b, r = j * math.pi / 3, 0.0165 if j % 2 else 0.0185
                q = polar(b, r * 0.4, 0.0)
                m.leaf(q, polar(b, r * 0.95, 0.05 if j % 2 else 0.045), 0.026, droop=-0.35, fold=0.1, seg=3, shape=0.45, mat="matte", col=c, jitter=0.08)
    for i in range(6):
        a = i * 2.4 + 1
        e = math.radians(R.uniform(48, 74))
        m.leaf(polar(a, 0.008, 0.15), polar(a, 0.13 * math.cos(e), 0.15 + 0.15 * math.sin(e)), 0.024, droop=0.25, fold=0.35, seg=4, shape=0.4, col=R.choice(["#7fae58", "#8fbb66"]))
    return m


# ---------- rugs ----------
def round_rug():
    m = model("round_a", "rug")
    z, n = 0.012, 48
    m.lathe([(1.0, 0.001), (0.996, 0.009), (0.985, z)], n=n, mat="fabric", col="#8f3f2c")
    bands = [(0.985, 0.93, "#8f3f2c"), (0.93, 0.9, SAND), (0.9, 0.7, NAVY), (0.7, 0.67, SAND), (0.67, 0.5, CLAY), (0.5, 0.47, SAND), (0.47, 0.3, "#8f3f2c"), (0.3, 0.27, SAND), (0.27, 0.0, NAVY)]
    for a, b, c in bands:
        if b:
            ring(m, b, a, z, c, "fabric", n)
        else:
            dot(m, 0, 0, a, z, c, "fabric", n)
    for count, r0, r1, half, c in ((24, 0.73, 0.87, 0.075, OCHRE), (16, 0.53, 0.64, 0.075, SAND), (12, 0.32, 0.44, 0.06, OCHRE)):
        for i in range(count):                                 # woven triangles and diamonds
            with m.at(rot=(0, 0, 360 * i / count)):
                mid = (r0 + r1) / 2
                flat(m, [(r0, -half), (r1, 0), (r0, half)] if count == 24 else [(r0, 0), (mid, -half * 0.7), (r1, 0), (mid, half * 0.7)], z + 0.0008, c, "fabric")
    for i in range(8):
        with m.at(rot=(0, 0, 45 * i)):
            flat(m, [(0.02, 0), (0.12, -0.035), (0.22, 0), (0.12, 0.035)], z + 0.0008, SAND if i % 2 else CLAY, "fabric")
    return m


def jute_rug():
    """Oval of braided jute coils."""
    m = model("jute_a", "rug")
    coils, n, w = 11, 40, 0.06
    core = 0.4                                                 # half length of the straight middle

    def outline(r):
        return [(math.copysign(core, math.cos(a)) + r * math.cos(a), r * math.sin(a)) for a in (2 * math.pi * (i + 0.5) / n for i in range(n))]

    for k in range(coils):
        r1, r0 = (k + 1) * w, k * w
        rows = [(r1, 0.002 if k == coils - 1 else 0.009), (r1 - w / 2, 0.019), (max(r0, 0.0005), 0.009)]
        V = [(x, y, z) for r, z in rows for x, y in outline(r)]
        F = [(q * n + i, q * n + (i + 1) % n, q * n + n + (i + 1) % n, q * n + n + i) for q in range(2) for i in range(n)]
        c = "#8a5a34" if k in (7, 9) else m.rng.choice(["#c9a266", "#bf965a", "#d1ac72"])
        # every other stretch is a shade darker: strands of the braid
        for odd in (0, 1):
            m.add(V, [f for i, f in enumerate(F) if (i + i // n) % 2 == odd], "fabric", c, None, jitter=0.07)
    return ground(m)


def shag_rug():
    """Deep woollen pile with a lattice of dark diamonds."""
    m = model("shag_a", "rug")
    R, w, d, nx, ny = m.rng, 2.0, 1.4, 30, 21

    def at(i, j):
        rim = min(i, nx - i, j, ny - j)
        k = 0.4 if rim else 0.7
        x, y = ((i + R.uniform(-k, k) * 0.35) / nx - 0.5) * w, ((j + R.uniform(-k, k) * 0.35) / ny - 0.5) * d
        return (x, y, 0.003 if rim == 0 else R.uniform(0.018, 0.026) if rim == 1 else R.uniform(0.018, 0.04))

    q = ny + 1
    V = [at(i, j) for i in range(nx + 1) for j in range(q)]
    cells = {}
    for i in range(nx):
        for j in range(ny):
            line = (i + j) % 10 == 5 or (i - j) % 10 == 5
            c = "#5a463c" if line and 0 < j < ny - 1 and 0 < i < nx - 1 else R.choice(["#f1e7d4", "#e9dcc4", "#f7f0e1"])
            cells.setdefault(c, []).append((i * q + j, (i + 1) * q + j, (i + 1) * q + j + 1, i * q + j + 1))
    for c, F in cells.items():
        m.add(V, F, "fabric", c, None)
    for c in ("#f1e7d4", "#e9dcc4"):                           # loose strands along the edge
        V, F = [], []
        for _ in range(75):
            t, side = R.uniform(-0.49, 0.49), R.randrange(4)
            p, o = [(Vector((t * w, -d / 2, 0)), -UP.cross(Vector((1, 0, 0)))), (Vector((t * w, d / 2, 0)), Vector((0, 1, 0))),
                    (Vector((-w / 2, t * d, 0)), Vector((-1, 0, 0))), (Vector((w / 2, t * d, 0)), Vector((1, 0, 0)))][side]
            u, k = UP.cross(o), len(V)
            tip = p + o * R.uniform(0.02, 0.045) + u * R.uniform(-0.02, 0.02) + UP * 0.003
            V += [(p - o * 0.03 - u * 0.016 + UP * 0.008)[:], (p - o * 0.03 + u * 0.016 + UP * 0.008)[:], (p - o * 0.02 + UP * 0.02)[:], tip[:]]
            F += [(k, k + 3, k + 2), (k + 3, k + 1, k + 2)]
        m.add(V, F, "fabric", c, None)
    return m


def runner():
    m = rug("runner_a", "rug_stripe", 2.8, 0.8)
    top = sum(len(f) for f, k in zip(m.f, m.mi) if m.slots[k] == "rug_stripe")
    m.uv[:top] = [(u, 0.06 + v * 0.42) for u, v in m.uv[:top]]     # a strip of the pattern, not a squeezed one
    return m


# ---------- wall art ----------
def picture(m, w, h, bar, frame, col, ground, mount=None, edge=0.0):
    """Frame, mount and coloured ground. Draw on top from z = 0.018 on."""
    frame_bars(m, w, h, bar, 0.032, frame, col)
    m.box((w - bar, h - bar, 0.012), (0, 0, 0.0075), mat="paint", col=mount or ground, r=0, jitter=0)
    if mount:
        rect(m, 0, 0, w - 2 * bar - 2 * edge, h - 2 * bar - 2 * edge, 0.0155, ground)


def framed_lines():
    """Hills of flowing lines under a sun."""
    m = model("framed_lines_a", "wall_art", ("wall",))
    with facing(m):
        picture(m, 0.52, 0.72, 0.026, "wood", "#ffdcae", "#f0dfc2", "#f7f2e8", 0.05)
        W, H, z = 0.368, 0.568, 0.017
        dot(m, 0.07, 0.15, 0.062, z, "#d9603a", n=28)
        cols = ["#e0a24a", CLAY, "#8f3f2c", TEAL, NAVY]
        for k, c in enumerate(cols):
            top = [(lerp(-W / 2, W / 2, i / 16), 0.07 - 0.075 * k + 0.035 * math.sin(i / 16 * 5.2 + 1.25 * k) + 0.012 * math.sin(i * 0.9 + k)) for i in range(17)]
            low = -H / 2
            V = [(x, y, z + 0.0012 * (k + 1)) for x, y in top] + [(x, low, z + 0.0012 * (k + 1)) for x, _ in top]
            m.add(V, [(i + 17, i + 18, i + 1, i) for i in range(16)], "paint", c, None, jitter=0)
            for q in (0.012, 0.024):
                ribbon(m, [(x, y - q) for x, y in top], 0.0028, z + 0.0012 * (k + 1) + 0.0006, "#f3e4c6")
    m.merge("paint", "matte")                                  # smooth paper, no plaster grain
    return m


def framed_moons():
    """Phases of the moon above a calm horizon."""
    m = model("framed_moons_a", "wall_art", ("wall",))
    R = m.rng
    with facing(m):
        picture(m, 1.0, 0.46, 0.022, "metalwork", "#34363c", "#22324a")
        z, r = 0.0155, 0.062
        for i, phase in enumerate((0.22, 0.6, 1.0, 0.6, 0.22)):
            x, y, s = -0.34 + 0.17 * i, 0.045 + 0.035 * math.sin(math.pi * i / 4), 1.18 if i == 2 else 1
            q = r * s
            dot(m, x, y, q, z, "#33465f", n=24)
            side = 1 if i < 2 else -1
            if i == 2:
                dot(m, x, y, q * 0.985, z + 0.0008, "#f3dfae", n=24)
                for cx, cy, cr in ((-0.02, 0.015, 0.013), (0.022, -0.012, 0.018), (0.006, 0.036, 0.008), (-0.018, -0.03, 0.009)):
                    dot(m, x + cx, y + cy, cr, z + 0.0016, "#dcc48c", n=10)
            else:
                rim = arc(x, y, q * 0.985, -90, 90, 14)
                inner = [(x + (px - x) * (1 - 2 * phase), py) for px, py in rim][::-1]
                V = [(x + side * (px - x), py, z + 0.0008) for px, py in rim] + [(x + side * (px - x), py, z + 0.0008) for px, py in inner[::-1]]
                F = [(j, j + 1, j + 16, j + 15) for j in range(14)]
                m.add(V, F if side < 0 else [f[::-1] for f in F], "paint", "#f3dfae", None, jitter=0)
        for k, (y, c) in enumerate(((-0.095, "#3f6276"), (-0.135, "#c4704a"), (-0.168, "#e0a24a"))):
            pts = [(lerp(-0.477, 0.477, i / 18), y + 0.012 * math.sin(i * 0.7 + 2 * k)) for i in range(19)]
            V = [(a, b, z + 0.0008 * (k + 1)) for a, b in pts] + [(a, -0.207, z + 0.0008 * (k + 1)) for a, _ in pts]
            m.add(V, [(i + 19, i + 20, i + 1, i) for i in range(18)], "paint", c, None, jitter=0)
        for _ in range(26):
            x, y = R.uniform(-0.45, 0.45), R.uniform(-0.05, 0.19)
            if all(math.hypot(x + 0.34 - 0.17 * i, y - 0.06) > 0.09 for i in range(5)):
                dot(m, x, y, R.uniform(0.0022, 0.0045), z, "#f3dfae", n=4)
    m.merge("paint", "matte")                                  # smooth paper, no plaster grain
    return m


def framed_blocks():
    """Quarter circles, arches and bars on a grid of colour blocks."""
    m = model("framed_blocks_a", "wall_art", ("wall",))
    s = 0.205
    tiles = ["qmnt", "bsoc", "hcnr", "dtsn", "qotc", "hnrs", "bcso", "qrnt", "dsco"]
    key = dict(zip("mntsocr", (NAVY, "#22324a", TEAL, SAND, OCHRE, CLAY, ROSE)))
    with facing(m):
        picture(m, 0.72, 0.72, 0.03, "paint", "#f5f1e8", "#efe6d3", "#fbf8f1", 0.02)
        for i, (kind, a, b, c) in enumerate(tiles):
            x, y, z, h = (i % 3 - 1) * s, (1 - i // 3) * s, 0.0165, s / 2 - 0.003
            rect(m, x, y, 2 * h, 2 * h, z, key[a])
            with m.at((x, y, z), (0, 0, 90 * (i * 5 % 4))):
                if kind == "q":
                    for k, (r, q) in enumerate(((2 * h, b), (1.3 * h, c), (0.62 * h, a))):
                        flat(m, [(-h, -h)] + arc(-h, -h, r, 0, 90, 12), 0.0007 * (k + 1), key[q])
                elif kind == "h":
                    flat(m, arc(0, -h, h, 0, 180, 16), 0.0007, key[b])
                    flat(m, arc(0, 0, h, 0, 180, 16), 0.0007, key[c])
                elif kind == "b":
                    for k in range(4):
                        rect(m, -h + h * 0.25 + k * h * 0.5, 0, h * 0.25, 2 * h, 0.0007, key[b if k % 2 else c])
                else:
                    dot(m, 0, 0, h * 0.8, 0.0007, key[b], n=24)
                    flat(m, arc(0, 0, h * 0.8, 0, 180, 14), 0.0014, key[c])
    m.merge("paint", "matte")                                  # smooth paper, no plaster grain
    return m


BOLT = [(0.055, 0.27), (-0.115, -0.03), (-0.012, -0.03), (-0.055, -0.27), (0.125, 0.06), (0.018, 0.06), (0.095, 0.27)]


def neon_bolt():
    m = model("neon_bolt_a", "wall_art", ("wall",))
    with facing(m):
        cx, cy = 0.005, 0.0
        plate = [(cx + (x - cx) * 1.42 + math.copysign(0.012, x), cy + (y - cy) * 1.15) for x, y in BOLT]
        m.prism(plate[::-1], 0.012, (0, 0, 0.018), mat="gloss", col="#23252b", r=0.003)
        for x, y in ((0.07, 0.24), (-0.055, -0.235), (0.05, 0.02), (-0.05, 0.02)):
            m.cyl(0.011, 0.018, (x, y, 0.0092), n=8, mat="gloss", col="#8d9096", bev=0.0008)
        rounded = []                                           # soft corners for the glass tube
        for i, p in enumerate(BOLT):
            for q, t in ((BOLT[i - 1], 0.02), (BOLT[(i + 1) % len(BOLT)], 0.02)):
                L = math.dist(p, q)
                t = min(t, L * 0.35)
                rounded.append((lerp(p[0], q[0], t / L), lerp(p[1], q[1], t / L), 0.05))
        m.tube(rounded, 0.0095, n=6, mat="neon_amber", closed=True, jitter=0)
        for i in (0, 2, 6, 8, 10):
            x, y, z = rounded[i]
            m.cyl(0.005, 0.024, (x, y, 0.039), n=6, mat="gloss", col="#8d9096", bev=0.0008)
        m.tube(smooth([(-0.06, -0.255, 0.02), (-0.066, -0.31, 0.014), (-0.05, -0.37, 0.01)], 3), 0.0028, n=5, mat="gloss", col=BLACK)
    return m


def tapestry():
    """Woven hanging: a grid of coloured cells on softly waving cloth."""
    m = model("wall_tapestry_a", "wall_art", ("wall",))
    nx, ny, w, h = 22, 30, 0.76, 1.02
    cs, rs = w / nx, h / ny

    def colour(i, j):
        x, y = abs(i - (nx - 1) / 2), j                        # j counts from the bottom
        if j in (0, 1, ny - 1, ny - 2):
            return CLAY if (i // 2 + j) % 2 else IVORY
        if j in (2, ny - 3):
            return NAVY
        if (x / 1.0) ** 2 + (y - 21) ** 2 < 17:
            return OCHRE
        for peak, slope, c in ((9, 1.0, NAVY), (14, 1.15, TEAL), (19, 1.3, CLAY)):
            top = peak - x * slope
            if y <= top:
                return SAND if abs(y - top) < 1 or (c == NAVY and y < 6 and (i + j) % 4 == 0) else c
        if y < 6:
            return CLAY if (i + j) % 3 else SAND
        return "#efe4cc"

    def out(x, y):
        return 0.024 + 0.009 * math.sin(x * 13) * (0.35 + 0.65 * (0.5 - y / h)) + 0.004 * math.sin(x * 29 + 1)

    with facing(m, (0, 0, -0.03)):
        cells = {}
        for i in range(nx):
            for j in range(ny):
                cells.setdefault(colour(i, j), []).append((i, j))
        V = [(-w / 2 + i * cs, -h / 2 + j * rs, out(-w / 2 + i * cs, -h / 2 + j * rs)) for i in range(nx + 1) for j in range(ny + 1)]
        q = ny + 1
        for c, items in cells.items():
            m.add(V, [(i * q + j, (i + 1) * q + j, (i + 1) * q + j + 1, i * q + j + 1) for i, j in items], "fabric", c, None, jitter=0)
        top = h / 2 + 0.012
        m.tube([(-0.44, top, 0.022), (0.44, top, 0.022)], 0.0125, n=8, mat="woodwork", col=OAK)
        for s in (-1, 1):
            m.ball(0.02, (s * 0.445, top, 0.0225), n=8, rings=6, mat="woodwork", col=WALNUT)
        m.tube([(-0.38, top + 0.012, 0.022), (0, top + 0.17, 0.01), (0.38, top + 0.012, 0.022)], 0.003, n=4, mat="fabric", col=SAND)
        m.cyl(0.006, 0.014, (0, top + 0.172, 0.0075), n=8, mat="woodwork", col="#6a5a4a")
        for i in range(nx):                                    # knotted fringe
            x = -w / 2 + (i + 0.5) * cs
            z = out(x, -h / 2)
            m.lathe([(0.0105, -m.rng.uniform(0.09, 0.115)), (0.007, -0.025), (0.006, 0.004)], (x, -h / 2, z), (-90, 0, 0), n=4, mat="fabric", col=IVORY if i % 3 else CLAY)
    return m


# ---------- clocks ----------
def hand(m, angle, L, w, z, col, mat="gloss", back=0.012):
    with m.at(rot=(0, 0, angle)):
        m.box((w, L + back, 0.002), (0, (L - back) / 2, z), mat=mat, col=col, r=0)


def sunburst_clock():
    m = model("wall_clock_b", "clock", ("wall",))
    with facing(m):
        for i in range(24):
            long = i % 2 == 0
            L = 0.265 if long else 0.205
            with m.at((0, 0, 0.017), (0, 0, 15 * i)):
                m.tube([(0, 0.09, 0), (0, L, 0)], [0.0042, 0.0028], n=4, mat="metalwork", col="#c9964a")
                if long:
                    m.ball(0.0125, (0, L + 0.004, 0), n=7, rings=5, mat="woodwork", col=WALNUT)
                else:
                    m.ball(0.0065, (0, L, 0), n=5, rings=4, mat="metalwork", col="#c9964a")
        m.lathe([(0, 0), (0.105, 0), (0.115, 0.006), (0.115, 0.03), (0.108, 0.036), (0.098, 0.036), (0.094, 0.03)], n=28, mat="woodwork", col=WALNUT)
        m.lathe([(0.096, 0), (0, 0.0005)], (0, 0, 0.03), n=28, mat="metalwork", col="#ead9b0")
        for i in range(12):
            with m.at(rot=(0, 0, 30 * i)):
                m.box((0.005 if i % 3 else 0.008, 0.016 if i % 3 else 0.024, 0.0015), (0, 0.079, 0.0315), mat="woodwork", col="#3a2418", r=0)
        hand(m, 60, 0.05, 0.007, 0.034, "#3a2418", "woodwork")
        hand(m, -54, 0.078, 0.005, 0.037, "#3a2418", "woodwork")
        m.cyl(0.0065, 0.012, (0, 0, 0.0355), n=10, mat="metalwork", col="#c9964a", bev=0.002)
    return m


def alarm_clock():
    m = model("desk_clock_a", "clock", ("desk", "shelf"))
    brass = "#d0a050"
    with facing(m, (0, 0.02, 0.062)):
        m.lathe([(0, -0.006), (0.036, -0.006), (0.044, 0), (0.048, 0.008), (0.048, 0.034), (0.046, 0.04)], n=26, mat="gloss", col=TEAL)
        m.lathe([(0.046, 0.034), (0.05, 0.036), (0.05, 0.043), (0.045, 0.045), (0.042, 0.04)], n=26, mat="metalwork", col=brass)
        m.lathe([(0.043, 0), (0, 0.0003)], (0, 0, 0.0395), n=24, mat="gloss", col="#f7f1e3")
        for i in range(12):
            with m.at(rot=(0, 0, 30 * i)):
                m.box((0.0028 if i % 3 == 0 else 0.0016, 0.007, 0.001), (0, 0.0345, 0.0403), mat="gloss", col=BLACK, r=0)
        hand(m, 50, 0.02, 0.0035, 0.0415, BLACK, back=0.004)
        hand(m, -62, 0.031, 0.0025, 0.0428, BLACK, back=0.005)
        hand(m, 170, 0.018, 0.0012, 0.044, RED, back=0.003)
        m.cyl(0.0032, 0.007, (0, 0, 0.0425), n=8, mat="metalwork", col=brass, bev=0.001)
        for s in (-1, 1):
            with m.at((s * 0.026, 0.05, 0.018), (-90, 0, 0)), m.at(rot=(0, s * 28, 0)):         # bells, feet
                m.cyl(0.0022, 0.02, (0, 0, 0), n=6, mat="metalwork", col=brass)
                m.lathe([(0.02, 0.004), (0.021, 0.0055), (0.0185, 0.013), (0.011, 0.019), (0, 0.021)], n=16, mat="metalwork", col=brass)
                m.ball(0.003, (0, 0, 0.022), n=6, rings=4, mat="metalwork", col=brass)
            m.tube([(s * 0.026, -0.036, 0.018), (s * 0.036, -0.06, 0.018)], [0.0052, 0.0038], n=6, mat="metalwork", col=brass)
        m.rod((0, 0.045, 0.018), (0, 0.068, 0.018), 0.0018, n=5, mat="metalwork", col=brass)
        m.box((0.012, 0.005, 0.005), (0, 0.068, 0.018), mat="metalwork", col=brass, r=0.001)
        m.tube(smooth([(-0.021, 0.07, 0.018), (-0.014, 0.088, 0.018), (0.014, 0.088, 0.018), (0.021, 0.07, 0.018)], 3), 0.002, n=5, mat="metalwork", col=brass)
    return m


# ---------- boards ----------
def sticky(m, x, y, z, col, s=0.085, mat="matte"):
    """Sticky note with two lines of writing and a lifted lower edge."""
    with m.at((x, y, z), (0, 0, m.rng.uniform(-6, 6))):
        patch(m, s, s, mat=mat, col=col, curl=s * 0.12, seg=2)
        for k in range(2):
            rect(m, -s * 0.06 * k, s * (0.26 - 0.2 * k), s * (0.62 - 0.14 * k), s * 0.055, 0.0027 + 0.0012 * k, INK, mat)


def arrow(m, a, b, z, col, w=0.007, head=0.022, mat="matte"):
    a, b = Vector((*a, 0)), Vector((*b, 0))
    d = (b - a).normalized()
    s = Vector((-d.y, d.x, 0))
    ribbon(m, [a, b - d * head * 0.8], w, z, col, mat)
    flat(m, [(b - d * head + s * head * 0.55)[:2], (b - d * head - s * head * 0.55)[:2], b[:2]], z, col, mat)


def loop(m, pts, w, z, col, mat="matte"):
    ribbon(m, pts + pts[:1], w, z, col, mat)


def box_outline(m, x, y, w, h, z, col, t=0.006):
    loop(m, [(x - w / 2, y - h / 2), (x + w / 2, y - h / 2), (x + w / 2, y + h / 2), (x - w / 2, y + h / 2)], t, z, col)


def sketches(m, z, variant):
    """Marker drawings and notes on a board of about 1.5 x 0.9 m."""
    blue, red, green = "#2f62b0", "#c8402f", "#2f8a58"
    if variant == 0:
        text(m, "IDEAS", -0.5, 0.35, 0.075, z, INK, 0.011, "matte")
        ribbon(m, [(-0.66, 0.293), (-0.5, 0.287), (-0.34, 0.295)], 0.006, z, red, "matte")
        for (x, y), c in zip(((-0.55, 0.15), (-0.2, 0.15), (-0.2, -0.09)), (blue, blue, green)):   # flow chart
            box_outline(m, x, y, 0.2, 0.12, z, c)
            for k in range(2):
                rect(m, x - 0.01 * k, y + 0.02 - 0.036 * k, 0.12 - 0.04 * k, 0.007, z, INK, "matte")
        arrow(m, (-0.44, 0.15), (-0.315, 0.15), z, INK)
        arrow(m, (-0.2, 0.08), (-0.2, -0.02), z, INK)
        loop(m, arc(-0.55, -0.09, 0.07, 0, 340, 17), 0.006, z, red)
        arrow(m, (-0.315, -0.09), (-0.47, -0.09), z, INK)
        ribbon(m, [(-0.585, -0.09), (-0.56, -0.118), (-0.512, -0.055)], 0.01, z, red, "matte")
        with m.at((0.2, -0.33, 0)):                            # bar chart with a rising line
            ribbon(m, [(-0.16, 0.36), (-0.16, 0), (0.24, 0)], 0.007, z, INK, "matte")
            for i, h in enumerate((0.08, 0.13, 0.11, 0.2, 0.26)):
                rect(m, -0.115 + 0.075 * i, 0.007 + h / 2, 0.045, h, z, blue if i % 2 else "#7fa8d8", "matte")
            arrow(m, (-0.13, 0.14), (0.22, 0.345), z + 0.001, red)
        text(m, "PLAN", 0.21, 0.35, 0.06, z, blue, 0.009, "matte")
        for i in range(3):
            box_outline(m, 0.06, 0.265 - 0.06 * i, 0.03, 0.03, z, INK, 0.004)
            rect(m, 0.2 - 0.015 * (i % 2), 0.265 - 0.06 * i, 0.2 - 0.03 * (i % 2), 0.008, z, INK, "matte")
        ribbon(m, [(0.048, 0.265), (0.058, 0.252), (0.083, 0.285)], 0.006, z + 0.0005, green, "matte")
        notes = ((0.55, 0.32), (0.66, 0.31), (0.55, 0.2), (0.66, 0.2), (0.55, 0.08), (-0.6, -0.31), (-0.48, -0.32))
    else:
        text(m, "SPRINT 7", -0.42, 0.33, 0.07, z, blue, 0.011, "matte")
        for i in range(3):                                     # users - api - store
            loop(m, arc(-0.55 + 0.27 * i, 0.12, 0.062, 0, 340, 17), 0.006, z, (red, blue, green)[i])
            if i:
                arrow(m, (-0.745 + 0.27 * i, 0.12), (-0.625 + 0.27 * i, 0.12), z, INK)
        text(m, "API", -0.28, 0.12, 0.034, z, INK, 0.006, "matte")
        ribbon(m, [(-0.58, 0.11), (-0.55, 0.095), (-0.52, 0.11)], 0.005, z, INK, "matte")
        for x in (-0.57, -0.53):
            dot(m, x, 0.137, 0.007, z, INK, "matte", 8)
        for k in range(3):
            rect(m, -0.01, 0.144 - 0.024 * k, 0.06, 0.007, z, INK, "matte")
        ribbon(m, [(-0.64, -0.35), (-0.55, -0.24), (-0.47, -0.28), (-0.36, -0.13), (-0.27, -0.17), (-0.12, -0.04)], 0.009, z, red, "matte")
        ribbon(m, [(-0.66, -0.02), (-0.66, -0.37), (-0.08, -0.37)], 0.007, z, INK, "matte")
        text(m, "GOALS", 0.25, 0.33, 0.05, z, INK, 0.008, "matte")
        for i in range(4):
            dot(m, 0.1, 0.245 - 0.055 * i, 0.009, z, (red, blue, green, INK)[i], "matte", 10)
            rect(m, 0.235 - 0.02 * (i % 2), 0.245 - 0.055 * i, 0.22 - 0.04 * (i % 2), 0.008, z, INK, "matte")
        with m.at((0.24, -0.2, 0)):                            # rocket
            ribbon(m, [(-0.035, -0.09), (-0.045, 0.02), (0, 0.12), (0.045, 0.02), (0.035, -0.09), (-0.035, -0.09)], 0.006, z, blue, "matte")
            for s in (-1, 1):
                ribbon(m, [(s * 0.042, -0.02), (s * 0.085, -0.095), (s * 0.036, -0.075)], 0.006, z, blue, "matte")
            loop(m, arc(0, 0.025, 0.017, 0, 320, 10), 0.005, z, red)
            ribbon(m, [(-0.02, -0.1), (-0.012, -0.135), (0, -0.112), (0.012, -0.14), (0.02, -0.1)], 0.006, z, red, "matte")
        notes = ((0.5, 0.3), (0.61, 0.29), (0.5, 0.18), (0.6, -0.02), (0.49, -0.03), (0.6, -0.14))
    for i, (x, y) in enumerate(notes):
        sticky(m, x, y, z + 0.0006, ("#f6d860", "#f3a0a0", "#9fd3e6", "#b6dd8a", "#f3b872")[i % 5])


def marker_tray(m, w, y, z=0.024):
    """Aluminium tray under a board with markers and a sponge."""
    m.box((w, 0.012, 0.065), (0, y, z + 0.03), mat="metalwork", col=STEEL, r=0.003)
    m.box((w, 0.02, 0.005), (0, y + 0.008, z + 0.061), mat="metalwork", col=STEEL, r=0.0015)
    for i, c in enumerate(("#2f62b0", "#c8402f", "#2f8a58", INK)):
        with m.at((-w * 0.3 + 0.16 * i * w, y + 0.0145, z + 0.032), (0, 90, 0)):
            m.cyl(0.0085, 0.085, n=8, mat="matte", col="#f1eee6", bev=0.002)
            m.cyl(0.0092, 0.04, (0, 0, 0.055), n=8, mat="matte", col=c, bev=0.002)
    m.box((0.11, 0.026, 0.045), (w * 0.38, y + 0.0195, z + 0.031), mat="matte", col=NAVY, r=0.004)
    m.box((0.108, 0.01, 0.043), (w * 0.38, y + 0.037, z + 0.031), mat="matte", col="#e6e2d8", r=0.003)


def board_panel(m, w, h, variant, depth=0.022):
    m.box((w - 0.02, h - 0.02, depth - 0.008), (0, 0, (depth - 0.004) / 2), mat="gloss", col="#f6f6f2", r=0, jitter=0)
    frame_bars(m, w, h, 0.022, depth, "metalwork", STEEL)
    for x in (-1, 1):
        for y in (-1, 1):
            m.box((0.034, 0.034, depth + 0.003), (x * (w / 2 - 0.014), y * (h / 2 - 0.014), depth / 2 + 0.0025), mat="matte", col="#4a4d55", r=0.004)
    sketches(m, depth - 0.0045, variant)


def whiteboard():
    m = model("whiteboard_a", "board", ("wall",))
    with facing(m):
        board_panel(m, 1.56, 0.94, 0)
        marker_tray(m, 0.7, -0.478, 0.003)
    return m


def whiteboard_stand():
    m = model("whiteboard_stand_a", "board")
    with facing(m, (0, 0.012, 1.28)):
        board_panel(m, 1.5, 0.9, 1)
        marker_tray(m, 0.7, -0.458, 0.0045)
        m.box((1.46, 0.86, 0.004), (0, 0, -0.0015), mat="matte", col="#c9ccd2", r=0)
    for s in (-1, 1):
        x = s * 0.79
        m.tube([(x, 0, 0.09), (x, 0, 1.76)], 0.017, n=10, mat="metalwork", col=STEEL)
        m.ball(0.019, (x, 0, 1.76), n=10, rings=6, mat="matte", col=INK)
        m.cyl(0.026, 0.05, (s * 0.768, 0, 1.28), (0, 90, 0), n=10, mat="matte", col=INK)
        m.tube(smooth([(x, -0.3, 0.085), (x, -0.24, 0.1), (x, 0.24, 0.1), (x, 0.3, 0.085)], 2), 0.018, n=8, mat="metalwork", col=STEEL)
        for y in (-0.285, 0.285):
            m.cyl(0.013, 0.03, (x, y, 0.076), n=8, mat="matte", col=INK)
            m.cyl(0.032, 0.022, (x, y + 0.01, 0.032), (0, 90, 0), n=12, mat="matte", col="#26272b", bev=0.004)
            m.box((0.034, 0.05, 0.022), (x, y + 0.005, 0.06), mat="matte", col="#6b6e76", r=0.003)
    m.tube([(-0.79, 0, 0.42), (0.79, 0, 0.42)], 0.013, n=8, mat="metalwork", col=STEEL)
    return m


def kanban():
    m = model("kanban_board_a", "board", ("wall",))
    R, w, h, z = m.rng, 1.3, 0.92, 0.0165
    with facing(m):
        frame_bars(m, w, h, 0.032, 0.028, "wood", "#ffdcae")
        m.box((w - 0.05, h - 0.05, 0.012), (0, 0, 0.0075), mat="matte", col="#3a4a52", r=0, jitter=0)
        cards = (["#f6d860", "#f3a0a0", "#9fd3e6", "#f6d860", "#f3b872"], ["#9fd3e6", "#f3b872", "#b6dd8a"], ["#b6dd8a", "#f6d860", "#9fd3e6", "#f3a0a0"])
        for i, (name, c) in enumerate((("TO DO", "#e06a42"), ("DOING", "#e8b23a"), ("DONE", "#4fa06a"))):
            x = (i - 1) * 0.405
            rect(m, x, -0.055, 0.375, 0.73, z - 0.0021, "#4a5c65", "matte")
            m.box((0.375, 0.085, 0.004), (x, 0.37, z - 0.001), mat="matte", col=c, r=0.0015)
            text(m, name, x, 0.37, 0.045, z + 0.0016, "#fffaf0", 0.0085, "matte")
            for k, cc in enumerate(cards[i]):
                cx, cy = x - 0.09 + 0.18 * (k % 2) + R.uniform(-0.006, 0.006), 0.22 - 0.2 * (k // 2) + R.uniform(-0.008, 0.008)
                with m.at((cx, cy, z), (0, 0, R.uniform(-3, 3))):
                    patch(m, 0.15, 0.165, mat="matte", col="#fbf8f0", curl=0.009, seg=2)
                    rect(m, 0, 0.066, 0.15, 0.03, 0.0012, cc, "matte")
                    for q in range(3):
                        rect(m, -0.02 - 0.008 * q, 0.026 - 0.024 * q, 0.09 - 0.016 * q, 0.007, 0.0028 + 0.0018 * q, "#8a8d94", "matte")
                    dot(m, 0.05, -0.052, 0.013, 0.0092, R.choice([CLAY, TEAL, NAVY, OCHRE]), "matte", 12)
                    m.ball(0.0085, (0, 0.074, 0.005), n=7, rings=4, mat="matte", col="#e4e2dc")
    return m


# ---------- books ----------
def open_book(m, w=0.27, d=0.19):
    """Lying open: covers, two swelling page blocks and printed lines."""
    m.box((w, d, 0.004), (0, 0, 0.002), mat="paint", col=TEAL, r=0.0015)
    seg = 6
    for s in (-1, 1):
        prof = [(s * (w / 2 - 0.006) * i / seg, 0.0045 + 0.017 * math.sin(math.pi * min(i / seg * 1.15 + 0.12, 1)) ** 0.7) for i in range(seg + 1)]
        q = d / 2 - 0.006
        V = [(x, y, z) for x, z in prof for y in (-q, q)] + [(x, y, 0.004) for x, _ in prof for y in (-q, q)]
        k = 2 * seg + 2
        F = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(seg)] + [(k + 2 * i, k + 2 * i + 2, 2 * i + 2, 2 * i) for i in range(seg)]
        F += [(2 * i + 1, 2 * i + 3, k + 2 * i + 3, k + 2 * i + 1) for i in range(seg)] + [(2 * seg, 2 * seg + k, 2 * seg + k + 1, 2 * seg + 1)]
        m.add(V, F if s > 0 else [f[::-1] for f in F], "paint", "#f6f0e2", None, jitter=0)
        for r in range(8):                                     # lines follow the page
            if s > 0 and r < 3:
                continue
            y = q - 0.022 - 0.019 * r
            i0, i1 = 1, 5 if r % 4 else 4
            V = [(prof[i][0], y + e, prof[i][1] + 0.0008) for i in range(i0, i1 + 1) for e in (-0.0022, 0.0022)]
            F = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(i1 - i0)]
            m.add(V, F if s > 0 else [f[::-1] for f in F], "paint", "#7b7f88", None, jitter=0)
        if s > 0:                                              # small picture
            V = [(prof[i][0], y, prof[i][1] + 0.0008) for i in range(1, 6) for y in (q - 0.066, q - 0.014)]
            m.add(V, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(4)], "paint", OCHRE, None, jitter=0)
    m.box((0.008, 0.05, 0.001), (0.012, -d / 2 - 0.015, 0.0045), mat="paint", col=RED, r=0)


def book_stack_open():
    m = model("book_stack_b", "books", ("floor", "desk", "shelf"))
    z = 0.0
    for w, d, h, c, a, x in ((0.3, 0.215, 0.034, NAVY, 3, 0), (0.285, 0.205, 0.026, "#e6dcc6", -8, 0.006), (0.27, 0.2, 0.03, CLAY, 6, -0.004)):
        with m.at((x, 0, z), (0, 0, a)):
            book(m, w, d, h, c)
        z += h + 0.0004
    with m.at((0, 0, z), (0, 0, -11)):
        open_book(m)
    m.merge("paint", "matte")                                  # smooth paper, no plaster grain
    return m


def book_row():
    m = model("book_row_a", "books", ("shelf", "desk"))
    R = m.rng
    m.box((0.004, 0.13, 0.15), (-0.219, 0, 0.075), mat="metalwork", col="#3a3b40", r=0.0015)          # bookend
    m.box((0.11, 0.13, 0.003), (-0.165, 0, 0.0016), mat="metalwork", col="#3a3b40", r=0.001)
    x = -0.216
    for hgt, d, t, c in ((0.24, 0.17, 0.034, NAVY), (0.225, 0.165, 0.026, CLAY), (0.25, 0.18, 0.04, "#e6dcc6"), (0.21, 0.15, 0.022, OCHRE), (0.235, 0.17, 0.03, "#3f6b56"),
                         (0.22, 0.16, 0.036, "#7a3340"), (0.24, 0.17, 0.024, TEAL), (0.2, 0.15, 0.028, "#d8a59a"), (0.23, 0.165, 0.033, "#3a3340")):
        with m.at((x, R.uniform(-0.004, 0.004), hgt / 2 + (0.0032 if x < -0.12 else 0)), (0, 90, 0)):
            book(m, hgt, d, t, c)
        x += t + 0.0006
    lean = 17                                                  # the last one leans on the row
    a = math.radians(lean)
    hgt, t = 0.225, 0.027
    with m.at((x + hgt * math.sin(a) + 0.0005, 0, 0), (0, -lean, 0)), m.at((0, 0, hgt / 2), (0, 90, 0)):
        book(m, hgt, 0.16, t, RED)
    return m


# ---------- boxes and bags ----------
def cardboard_box():
    m = model("cardboard_box_a", "boxes")
    w, d, h = 0.46, 0.36, 0.32
    carton(m, w, d, h)
    with facing(m, (-0.13, -d / 2 - 0.0008, 0.1)):             # "this side up"
        for x in (-0.028, 0.028):
            flat(m, [(x - 0.007, -0.03), (x + 0.007, -0.03), (x + 0.007, 0.01), (x + 0.02, 0.01), (x, 0.038), (x - 0.02, 0.01), (x - 0.007, 0.01)], 0, "#5a4332")
        rect(m, 0, -0.042, 0.09, 0.006, 0, "#5a4332")
    for s in (-1, 1):                                          # hand holes
        with m.at((s * (w / 2 + 0.0008), 0, h * 0.66), (90, 0, 90 * s)):
            flat(m, arc(0.035, 0, 0.013, -90, 90, 6) + arc(-0.035, 0, 0.013, 90, 270, 6), 0, "#4a3626")
    return m


def crate():
    m = model("wooden_crate_a", "boxes")
    R, w, d, h, t = m.rng, 0.5, 0.36, 0.29, 0.014
    tint = lambda: R.choice(["#d9a873", "#cf9b64", "#e0b27e", "#c79058"])
    for i in range(4):
        m.box((w - 0.03, 0.082, 0.012), (0, -0.129 + 0.086 * i, 0.012), mat="woodwork", col=tint(), r=0.002)
    for x in (-1, 1):
        for y in (-1, 1):
            m.box((0.03, 0.03, h), (x * (w / 2 - 0.03), y * (d / 2 - 0.03), h / 2), mat="woodwork", col="#b98450", r=0.003)
    for k in range(3):
        z = 0.052 + 0.095 * k
        for s in (-1, 1):
            m.box((w, t, 0.08), (0, s * (d / 2 - t / 2), z), mat="woodwork", col=tint(), r=0.003)
            if k < 2:
                m.box((t, d - 2 * t, 0.08), (s * (w / 2 - t / 2), 0, z), mat="woodwork", col=tint(), r=0.003)
            else:                                              # grip hole in the top slat
                m.box((t, d - 2 * t, 0.026), (s * (w / 2 - t / 2), 0, z + 0.027), mat="woodwork", col=tint(), r=0.003)
                for y in (-1, 1):
                    m.box((t, 0.1, 0.053), (s * (w / 2 - t / 2), y * (d / 2 - t - 0.05), z - 0.0135), mat="woodwork", col=tint(), r=0.003)
            for x in (-1, 1):
                with m.at((x * (w / 2 - 0.03), s * d / 2, z), (90 * s, 0, 0)):
                    disc(m, 0.004, 0.0015, (0, 0, 0), n=6, mat="paint", col="#5a5a5e")
    x = -0.18                                                  # records and folders inside
    for i, c in enumerate((NAVY, SAND, CLAY, TEAL, OCHRE, "#7a3340", "#efe6d3", SAGE, INK, ROSE, SAND, TEAL)):
        with m.at((x, 0, 0.02), (0, 4 + (6 if i > 7 else 0), 0)):
            m.box((0.009 + 0.004 * (i % 3), 0.29, 0.29 + 0.008 * (i % 4)), (0, 0.004 * (i % 2), 0.147), mat="paint", col=c, r=0.001)
        x += 0.028
    return m


def tote_bag():
    m = model("tote_bag_a", "bag")
    c, dark = "#eadfc6", "#c9b48c"
    loft(m, [(0, 0.27, 0.085, 0), (0.008, 0.3, 0.11, 0), (0.1, 0.335, 0.12, 0), (0.22, 0.345, 0.1, 0), (0.33, 0.35, 0.07, 0)], 28, 4.5, col=c)
    loft(m, [(0.3, 0.354, 0.079, 0), (0.334, 0.356, 0.074, 0)], 28, 4.5, col=dark)
    loft(m, [(0.325, 0.33, 0.05, 0), (0.3345, 0.334, 0.054, 0)], 20, 4.5, col="#5a4a38")
    for x, tilt, col in ((-0.07, 0, "#f3efe6"), (0.05, 0, TEAL)):        # paper and a folder look out
        m.box((0.13, 0.008, 0.1), (x, 0.004 * (1 if x > 0 else -1), 0.34), (0, 4 if x > 0 else -5, 0), mat="paint", col=col, r=0.001)
    for s in (-1, 1):
        y = s * 0.036
        pts = smooth([(-0.085, y * 1.18, 0.25), (-0.083, y * 1.1, 0.33), (-0.06, y * 1.2, 0.47), (0, y * (1.5 if s < 0 else 1.2), 0.52), (0.06, y * 1.2, 0.47), (0.083, y * 1.1, 0.33), (0.085, y * 1.18, 0.25)], 3)
        V, F = [], []                                          # flat woven strap with thickness
        for i, p in enumerate(pts):
            T = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            side = T.cross(Vector((0, 1, 0))).normalized() * 0.013
            for q, e in ((-1, -0.0025), (1, -0.0025), (1, 0.0025), (-1, 0.0025)):
                V.append((p.x + side.x * q, p.y + e, p.z + side.z * q))
            if i:
                b = 4 * i
                F += [(b - 4 + j, b + j, b + (j + 1) % 4, b - 4 + (j + 1) % 4) for j in range(4)]
        m.add(V, F, "fabric", dark, None)
    with facing(m, (0, -0.0615, 0.145), -1.5):                  # printed sun over waves
        flat(m, arc(0, 0.02, 0.058, 0, 180, 14), 0.0016, CLAY, "fabric")
        for k, q in enumerate((CLAY, OCHRE, TEAL)):
            ribbon(m, [(lerp(-0.08, 0.08, i / 12), -0.002 - 0.021 * k + 0.0045 * math.sin(i * 1.05)) for i in range(13)], 0.009, 0.0016 - 0.0004 * k, q, "fabric")
    return m


def suitcase():
    m = model("suitcase_a", "bag")
    c, dark, z0 = "#3f7f86", "#2f6067", 0.05
    w, d, h = 0.37, 0.115, 0.52
    for s in (-1, 1):
        m.box((w, d - 0.006, h), (0, s * d / 2, z0 + h / 2), mat="gloss", col=c, r=0.032, seg=3)
        for i in range(6):                                     # ribs of the hard shell
            m.box((0.022, 0.012, h - 0.11), (-0.1375 + 0.055 * i, s * (d - 0.004), z0 + h / 2), mat="gloss", col=c, r=0.005)
    m.box((w - 0.012, 0.012, h - 0.012), (0, 0, z0 + h / 2), mat="gloss", col="#26272b", r=0.0055, seg=1)
    for z in (0.17, 0.44):                                     # side feet
        m.box((0.012, 0.05, 0.02), (w / 2 + 0.002, 0.0, z), mat="gloss", col=dark, r=0.004)
    for x in (-1, 1):
        for y in (-1, 1):
            m.box((0.04, 0.045, 0.02), (x * 0.14, y * 0.075, 0.055), mat="gloss", col="#26272b", r=0.006)
            for q in (-1, 1):
                m.cyl(0.021, 0.01, (x * 0.14 + q * 0.009, y * 0.075, 0.021), (0, 90, 0), n=12, mat="gloss", col="#3a3b40", bev=0.003)
        m.tube([(x * 0.085, 0.07, z0 + h - 0.01), (x * 0.085, 0.07, 0.9)], 0.007, n=6, mat="metalwork", col=STEEL)
    m.box((0.205, 0.028, 0.026), (0, 0.07, 0.905), mat="gloss", col="#26272b", r=0.009, seg=2)
    m.tube(smooth([(-0.065, -0.03, z0 + h - 0.004), (-0.055, -0.03, z0 + h + 0.026), (0.055, -0.03, z0 + h + 0.026), (0.065, -0.03, z0 + h - 0.004)], 3), 0.008, n=6, mat="gloss", col="#26272b")
    m.box((0.05, 0.004, 0.032), (0.0, -d - 0.0005, z0 + h - 0.075), mat="metalwork", col=STEEL, r=0.0015)
    with m.at((0.1, -0.045, z0 + h + 0.006), (70, 0, 12)):     # luggage tag
        m.box((0.045, 0.075, 0.004), (0, -0.01, 0), mat="gloss", col=OCHRE, r=0.0015)
    return m


# ---------- bins ----------
def recycling():
    m = model("recycling_bins_a", "bin")
    for i, (word, c, dark) in enumerate((("PAPER", "#3f78b0", "#2f5c8a"), ("PLASTIC", "#e0b040", "#b98a26"), ("GLASS", "#4f9a62", "#3a784a"))):
        with m.at(((i - 1) * 0.335, 0, 0)):
            loft(m, [(0, 0.26, 0.29, 0), (0.008, 0.272, 0.302, 0), (0.5, 0.31, 0.34, 0)], 18, 9, mat="gloss", col=c)
            loft(m, [(0.488, 0.322, 0.352, 0), (0.492, 0.326, 0.356, 0), (0.515, 0.326, 0.356, 0), (0.52, 0.32, 0.35, 0)], 18, 9, mat="gloss", col=dark)
            loft(m, [(0.52, 0.31, 0.34, 0), (0.545, 0.3, 0.33, 0), (0.556, 0.27, 0.3, 0)], 18, 7, mat="gloss", col=dark)
            hole = [arc(0.075, 0, 0.018, -90, 90, 6) + arc(-0.075, 0, 0.018, 90, 270, 6), arc(0, 0, 0.062, 0, 345, 23), arc(0, 0, 0.05, 0, 345, 23)][i]
            m.prism(hole, 0.004, (0, 0, 0.555), mat="gloss", col="#17181b", r=0.0015)
            with facing(m, (0, -0.1625, 0.27), -2.3):
                text(m, word, 0, -0.055, 0.036, 0.0015, "#fffaf0", 0.0068, "gloss")
                for k in range(3):                             # three arrows chasing each other
                    with m.at((0, 0.055, 0), (0, 0, 120 * k)):
                        pts = arc(0, 0, 0.044, 100, 188, 5)
                        ribbon(m, pts, 0.015, 0.0015, "#fffaf0", "gloss")
                        (x, y), (px, py) = pts[-1], pts[-2]
                        u = Vector((x - px, y - py, 0)).normalized()
                        v = Vector((-u.y, u.x, 0))
                        flat(m, [(x + v.x * 0.018, y + v.y * 0.018), (x - v.x * 0.018, y - v.y * 0.018), (x + u.x * 0.024, y + u.y * 0.024)], 0.0015, "#fffaf0", "gloss")
    for x in (-0.1675, 0.1675):
        m.box((0.03, 0.2, 0.02), (x, 0.03, 0.504), mat="gloss", col="#4a4d55", r=0.004)
    return m


def pedal_bin():
    m = model("bin_round_b", "bin")
    m.lathe([(0, 0), (0.122, 0), (0.127, 0.005), (0.127, 0.04), (0.121, 0.045)], n=28, mat="gloss", col="#2b2c30")
    m.lathe([(0.121, 0.042), (0.121, 0.36)], n=28, mat="metalwork", col="#c9ccd2")
    m.lathe([(0.12, 0.356), (0.127, 0.358), (0.127, 0.374), (0.12, 0.377)], n=28, mat="gloss", col="#2b2c30")
    m.lathe([(0.123, 0.377), (0.124, 0.383), (0.112, 0.402), (0.07, 0.418), (0, 0.424)], n=28, mat="metalwork", col="#d3d6dc")
    m.box((0.075, 0.05, 0.03), (0, 0.128, 0.366), mat="gloss", col="#2b2c30", r=0.006)
    m.box((0.075, 0.075, 0.01), (0, -0.148, 0.022), (8, 0, 0), mat="gloss", col="#2b2c30", r=0.004)
    for i in range(3):
        m.box((0.06, 0.005, 0.003), (0, -0.138 - 0.014 * i, 0.0285 - 0.002 * i), (8, 0, 0), mat="gloss", col="#5a5c63", r=0)
    m.tube(smooth([(-0.12, 0.02, 0.33), (-0.15, 0.02, 0.32), (-0.15, 0.02, 0.24), (-0.12, 0.02, 0.23)], 3), 0.0045, n=5, mat="gloss", col="#2b2c30")
    return m


# ---------- machines ----------
def cup(m, x, y, z, s=1.0, col=IVORY, coffee=False):
    m.lathe([(0.02 * s, 0), (0.0225 * s, 0.003 * s), (0.032 * s, 0.045 * s), (0.032 * s, 0.05 * s), (0.029 * s, 0.05 * s), (0.026 * s, 0.03 * s)], (x, y, z), n=14, mat="gloss", col=col)
    m.lathe([(0.0275 * s, 0), (0, 0.0006)], (x, y, z + 0.036 * s), n=12, mat="gloss", col="#4a2a18" if coffee else col)
    m.tube([(x + 0.029 * s, y, z + 0.041 * s), (x + 0.044 * s, y, z + 0.036 * s), (x + 0.042 * s, y, z + 0.02 * s), (x + 0.026 * s, y, z + 0.014 * s)], 0.0035 * s, n=5, mat="gloss", col=col, cap=False)


def coffee_machine():
    m = model("coffee_machine_a", "machine", ("desk",))
    c, steel, dark = "#b8412f", "#d3d6dc", "#26272b"
    for x in (-0.13, 0.13):
        for y in (-0.13, 0.14):
            m.cyl(0.016, 0.016, (x, y, 0.008), n=8, mat="gloss", col=dark, bev=0.002)
    m.box((0.33, 0.36, 0.06), (0, 0, 0.044), mat="gloss", col=c, r=0.012, seg=2)
    m.box((0.324, 0.166, 0.3), (0, 0.094, 0.2), mat="gloss", col=c, r=0.012, seg=2)
    m.box((0.33, 0.33, 0.095), (0, 0.015, 0.345), mat="gloss", col=c, r=0.016, seg=2)
    m.box((0.27, 0.008, 0.2), (0, 0.009, 0.185), mat="metalwork", col=steel, r=0.003)          # steel back
    m.box((0.28, 0.17, 0.006), (0, -0.088, 0.0745), mat="gloss", col=dark, r=0)
    for i in range(9):
        m.box((0.27, 0.007, 0.006), (0, -0.16 + 0.018 * i, 0.0795), mat="metalwork", col=steel, r=0)
    m.lathe([(0.032, -0.05), (0.036, -0.045), (0.036, -0.012), (0.044, -0.006), (0.044, 0.004)], (-0.03, -0.075, 0.3), n=18, mat="metalwork", col=steel)       # brew group
    m.lathe([(0, 0.0), (0.03, 0.0), (0.038, 0.006), (0.038, 0.026), (0.03, 0.03)], (-0.03, -0.075, 0.226), n=18, mat="metalwork", col=steel)
    m.tube([(-0.03, -0.11, 0.24), (-0.03, -0.14, 0.236)], 0.007, n=6, mat="metalwork", col=steel)
    m.tube([(-0.03, -0.135, 0.2365), (-0.03, -0.165, 0.233), (-0.03, -0.24, 0.226)], [0.009, 0.0125, 0.0115], n=8, mat="woodwork", col=WALNUT)
    for s in (-1, 1):
        m.tube([(-0.03, -0.075, 0.228), (-0.03 + s * 0.013, -0.075, 0.208)], 0.0045, n=5, mat="metalwork", col=steel)
    cup(m, -0.03, -0.075, 0.0828, 1.25, IVORY, True)
    m.tube(smooth([(0.115, -0.13, 0.315), (0.118, -0.16, 0.27), (0.125, -0.15, 0.2), (0.135, -0.13, 0.13)], 3), 0.0045, n=6, mat="metalwork", col=steel)  # steam pipe
    m.ball(0.0062, (0.135, -0.13, 0.13), n=6, rings=4, mat="metalwork", col=steel)
    with facing(m, (0, -0.1495, 0.345)):                       # gauge, knobs and lamps
        m.lathe([(0.0, 0), (0.029, 0), (0.029, 0.007), (0.026, 0.009), (0.024, 0.006), (0, 0.006)], (-0.03, 0, 0), n=20, mat="metalwork", col=steel)
        dot(m, -0.03, 0, 0.0245, 0.0072, "#f7f1e3", "gloss", 18)
        for a in range(5):
            with m.at((-0.03, 0, 0), (0, 0, 90 - 45 * a)):
                rect(m, 0, 0.0195, 0.0022, 0.005, 0.008, BLACK, "gloss")
        with m.at((-0.03, 0, 0), (0, 0, 35)):
            rect(m, 0, 0.006, 0.003, 0.022, 0.0086, RED, "gloss")
        m.cyl(0.021, 0.022, (0.115, 0, 0.011), n=12, mat="woodwork", col=WALNUT)
        for x, k in ((-0.125, "#f0c04a"), (-0.095, "#e8e4da")):
            m.cyl(0.0095, 0.008, (x, 0, 0.004), n=10, mat="gloss", col=k, bev=0.002)
    z = 0.3925
    for a, b in (((-0.145, -0.13), (0.145, -0.13)), ((-0.145, -0.13), (-0.145, 0.16)), ((0.145, -0.13), (0.145, 0.16))):
        m.rod((*a, z + 0.03), (*b, z + 0.03), 0.0038, n=5, mat="metalwork", col=steel)
    for x in (-0.145, 0.145):
        for y in (-0.13, 0.16):
            m.rod((x, y, z - 0.003), (x, y, z + 0.0335), 0.0038, n=5, mat="metalwork", col=steel)
    for x, y, k in ((-0.085, -0.06, IVORY), (0.0, -0.055, "#d9a441"), (0.085, -0.065, IVORY), (-0.045, 0.045, TEAL), (0.05, 0.04, IVORY)):
        cup(m, x, y, z, 1.1, k)
    return m


def water_cooler():
    m = model("water_cooler_a", "machine")
    white, grey = "#eeebe3", "#c9c7c0"
    m.box((0.3, 0.3, 0.03), (0, 0, 0.015), mat="gloss", col="#4a4d55", r=0.006)
    m.box((0.32, 0.32, 0.62), (0, 0, 0.34), mat="gloss", col=white, r=0.018, seg=2)
    m.box((0.314, 0.196, 0.3), (0, 0.059, 0.775), mat="gloss", col=white, r=0.018, seg=2)
    m.box((0.32, 0.32, 0.09), (0, 0, 0.94), mat="gloss", col=white, r=0.018, seg=2)
    for x in (-0.145, 0.145):
        m.box((0.028, 0.14, 0.29), (x * 0.985, -0.085, 0.77), mat="gloss", col=white, r=0.006)
    m.box((0.23, 0.004, 0.2), (0, -0.041, 0.78), mat="gloss", col="#5b6a74", r=0)
    m.box((0.22, 0.1, 0.012), (0, -0.1, 0.654), mat="gloss", col="#4a4d55", r=0.003)
    for i in range(6):
        m.box((0.2, 0.006, 0.004), (0, -0.138 + 0.015 * i, 0.661), mat="gloss", col=grey, r=0)
    for x, c in ((-0.055, "#3f78b0"), (0.055, "#c8402f")):
        m.box((0.032, 0.05, 0.03), (x, -0.062, 0.835), mat="gloss", col=grey, r=0.006)
        m.cyl(0.0085, 0.035, (x, -0.075, 0.808), n=8, mat="gloss", col=grey, bev=0.002)
        m.box((0.036, 0.034, 0.012), (x, -0.095, 0.853), (14, 0, 0), mat="gloss", col=c, r=0.004)
        m.cyl(0.006, 0.004, (x, -0.1605, 0.94), (90, 0, 0), n=8, mat="gloss", col=c, bev=0.001)
    m.box((0.25, 0.004, 0.42), (0, -0.161, 0.3), mat="gloss", col="#e2dfd6", r=0.0015)            # door below
    m.box((0.012, 0.012, 0.09), (0.1, -0.167, 0.42), mat="gloss", col=grey, r=0.004)
    m.lathe([(0.075, 0), (0.09, 0.004), (0.09, 0.016), (0.07, 0.02)], (0, 0, 0.983), n=24, mat="gloss", col="#4a4d55")
    m.lathe([(0.045, 0.0), (0.05, 0.03), (0.11, 0.075), (0.13, 0.1), (0.13, 0.15), (0.125, 0.157), (0.125, 0.165), (0.13, 0.172), (0.13, 0.25), (0.125, 0.257), (0.125, 0.265), (0.13, 0.272),
             (0.13, 0.33), (0.115, 0.352), (0, 0.356)], (0, 0, 0.99), n=24, mat="water")
    m.lathe([(0.04, 0.005), (0.047, 0.034), (0.105, 0.078), (0.123, 0.102), (0.123, 0.24), (0, 0.241)], (0, 0, 0.99), n=20, mat="gloss", col="#8fc6e2")
    m.cyl(0.036, 0.2, (0.2, 0.03, 0.8), n=14, mat="gloss", col="#dfe6ea")                           # paper cups
    m.lathe([(0.026, -0.05), (0.036, 0)], (0.2, 0.03, 0.7), n=14, mat="gloss", col="#f7f4ec")
    m.lathe([(0.026, -0.05), (0, -0.0495)], (0.2, 0.03, 0.7), (0, 0, 0), n=14, mat="gloss", col="#c9d2d6")
    m.box((0.05, 0.03, 0.02), (0.165, 0.03, 0.83), mat="gloss", col=grey, r=0.004)
    return m


def desk_fan():
    m = model("desk_fan_a", "machine", ("desk", "shelf"))
    c, brass = "#7fa89a", "#c9a05a"
    m.lathe([(0, 0), (0.078, 0), (0.082, 0.004), (0.08, 0.014), (0.055, 0.024), (0.02, 0.03), (0.014, 0.05), (0.012, 0.1)], n=24, mat="gloss", col=c)
    for i, k in enumerate((IVORY, IVORY, CLAY)):
        m.cyl(0.007, 0.007, (-0.02 + 0.02 * i, -0.056, 0.026), (14, 0, 0), n=8, mat="gloss", col=k, bev=0.002)
    m.cyl(0.015, 0.04, (0, 0.012, 0.112), (0, 90, 0), n=10, mat="gloss", col=c)
    r = 0.13
    with facing(m, (0, -0.012, 0.235), 8):
        m.tube([(0, -0.118, -0.032), (0, -0.05, -0.05), (0, 0, -0.05)], 0.01, n=6, mat="gloss", col=c)
        m.lathe([(0, -0.105), (0.02, -0.103), (0.036, -0.085), (0.04, -0.045), (0.034, -0.03)], n=16, mat="gloss", col=c)
        m.cyl(0.018, 0.04, (0, 0, -0.005), n=12, mat="gloss", col=c)
        for i in range(4):                                     # pitched blades, thick enough to be seen from both sides
            with m.at(rot=(0, 0, 90 * i + 12)):
                shape = [(0.012, -0.012), (0.05, -0.034), (0.09, -0.044), (0.11, -0.03), (0.113, 0.004), (0.1, 0.034), (0.06, 0.036), (0.012, 0.012)]
                m.prism(shape, 0.003, (0, 0, 0.0), (24, 0, 0), mat="gloss", col=TEAL, r=0.001)
        for depth, pts in ((1, [(0.024, 0.052), (0.075, 0.05), (0.112, 0.036), (r, 0.004)]), (-1, [(0.036, -0.04), (0.09, -0.036), (r, -0.004)])):
            for i in range(24 if depth > 0 else 16):
                a = 2 * math.pi * i / (24 if depth > 0 else 16)
                m.tube([polar(a, q, z) for q, z in pts], 0.0013, n=3, mat="metalwork", col=brass, cap=False)
        m.tube([polar(2 * math.pi * i / 28, r) for i in range(28)], 0.0048, n=5, mat="metalwork", col=brass, closed=True)
        m.tube([polar(2 * math.pi * i / 20, 0.076, 0.05) for i in range(20)], 0.0015, n=3, mat="metalwork", col=brass, closed=True)
        m.lathe([(0, 0.048), (0.026, 0.049), (0.026, 0.054), (0.018, 0.058), (0, 0.059)], n=16, mat="metalwork", col=brass)
    return m


def record_player():
    m = model("record_player_a", "machine", ("desk", "shelf"))
    w, d, h, x0 = 0.42, 0.34, 0.075, -0.045
    for x in (-0.17, 0.17):
        for y in (-0.13, 0.13):
            m.cyl(0.018, 0.018, (x, y, 0.009), n=10, mat="gloss", col=BLACK, bev=0.002)
    m.box((w, d, h), (0, 0, 0.017 + h / 2), mat="woodwork", col="#a9683e", r=0.006, seg=2, grain=0)
    z = 0.017 + h
    m.box((w - 0.024, d - 0.024, 0.004), (0, 0, z + 0.001), mat="gloss", col="#2b2c30", r=0.0015)
    z += 0.003
    m.lathe([(0.148, 0), (0.152, 0.003), (0.152, 0.013), (0.148, 0.016), (0, 0.016)], (x0, 0, z), n=36, mat="metalwork", col="#d3d6dc")
    rz = z + 0.0162
    m.lathe([(0.145, 0), (0.146, 0.0015), (0.143, 0.003), (0.052, 0.003)], (x0, 0, rz), n=36, mat="gloss", col="#141416")
    for r in (0.128, 0.108, 0.086, 0.068):                     # grooves between the songs
        with m.at((x0, 0, rz + 0.0034)):
            ring(m, r, r + 0.0022, 0, "#34353a", "gloss", 32)
    m.lathe([(0.052, 0.003), (0.05, 0.0036), (0, 0.0038)], (x0, 0, rz), n=24, mat="gloss", col="#e06a42")
    with m.at((x0, 0, rz + 0.0042)):
        ring(m, 0.018, 0.022, 0, IVORY, "gloss", 18)
        rect(m, 0, 0.034, 0.045, 0.006, 0, IVORY, "gloss")
        rect(m, 0, -0.034, 0.03, 0.004, 0, IVORY, "gloss")
    m.cyl(0.0035, 0.012, (x0, 0, rz + 0.007), n=8, mat="metalwork", col="#d3d6dc", bev=0.001)
    px, py = 0.16, 0.105                                       # tone arm
    m.lathe([(0.028, 0), (0.028, 0.008), (0.018, 0.012), (0.016, 0.034), (0, 0.036)], (px, py, z), n=16, mat="metalwork", col="#b9bcc4")
    m.tube(smooth([(px + 0.012, py + 0.045, z + 0.036), (px, py, z + 0.038), (px - 0.012, py - 0.1, z + 0.034), (px - 0.05, py - 0.165, z + 0.027)], 3), 0.0042, n=6, mat="metalwork", col="#e4e6ea")
    m.cyl(0.012, 0.022, (px + 0.0125, py + 0.047, z + 0.036), (90, 0, -15), n=10, mat="metalwork", col="#8d9096")
    m.box((0.014, 0.034, 0.009), (px - 0.058, py - 0.18, z + 0.0245), (0, 0, -29), mat="gloss", col=IVORY, r=0.002)
    m.cyl(0.015, 0.014, (0.165, -0.13, z + 0.006), n=14, mat="metalwork", col="#d3d6dc", bev=0.003)
    m.box((0.012, 0.05, 0.004), (0.178, -0.06, z + 0.002), mat="metalwork", col="#8d9096", r=0.001)
    m.box((0.016, 0.009, 0.008), (0.178, -0.052, z + 0.006), mat="gloss", col=IVORY, r=0.002)
    return m


def printer_3d():
    m = model("printer_3d_a", "machine", ("desk",), BOARD)
    dark, steel, hot = "#2b2c30", "#b9bcc4", "#ee7a30"
    for x in (-0.16, 0.16):
        for y in (-0.15, 0.15):
            m.cyl(0.018, 0.014, (x, y, 0.007), n=8, mat="gloss", col=BLACK, bev=0.002)
    m.box((0.4, 0.38, 0.065), (0, 0, 0.046), mat="gloss", col=dark, r=0.009, seg=2)
    m.box((0.402, 0.2, 0.012), (0, 0, 0.05), mat="gloss", col=hot, r=0)
    for x in (-1, 1):
        m.box((0.034, 0.034, 0.36), (x * 0.18, 0.05, 0.255), mat="metalwork", col=steel, r=0.003)
        m.box((0.006, 0.001, 0.35), (x * 0.18, 0.0326, 0.255), mat="gloss", col=dark, r=0)
        m.rod((x * 0.145, 0.05, 0.078), (x * 0.145, 0.05, 0.42), 0.004, n=6, mat="metalwork", col=steel)
        m.box((0.052, 0.052, 0.042), (x * 0.178, 0.045, 0.25), mat="gloss", col=dark, r=0.005)
    m.box((0.394, 0.034, 0.034), (0, 0.05, 0.451), mat="metalwork", col=steel, r=0.003)
    m.box((0.33, 0.022, 0.03), (0, 0.045, 0.25), mat="metalwork", col=steel, r=0.002)
    with m.at((0.018, 0.013, 0.25)):                           # print head
        m.box((0.066, 0.046, 0.072), (0, 0, 0.004), mat="gloss", col=dark, r=0.006)
        with facing(m, (0, -0.0232, 0.008)):
            m.cyl(0.024, 0.005, (0, 0, 0.002), n=16, mat="gloss", col="#4a4d55", bev=0.001)
            for i in range(5):
                with m.at((0, 0, 0.0052), (0, 0, 72 * i)):
                    flat(m, [(0.004, -0.003), (0.02, -0.007), (0.02, 0.006)], 0, "#15161a", "gloss")
        m.lathe([(0.002, -0.052), (0.0085, -0.044), (0.0085, -0.03)], n=8, mat="metalwork", col="#d0a050")
    m.box((0.24, 0.24, 0.008), (0, -0.005, 0.105), mat="metalwork", col=steel, r=0.002)
    m.box((0.225, 0.225, 0.003), (0, -0.005, 0.1105), mat="gloss", col="#3a4550", r=0)
    m.box((0.05, 0.2, 0.022), (0, -0.005, 0.09), mat="gloss", col=dark, r=0)
    layers = 11                                                # a twisted vase, printed two thirds
    for i in range(layers):
        z = 0.1125 + 0.0078 * i
        r = 0.034 + 0.011 * math.sin(i / layers * 3.0)
        with m.at((0.012, 0.01, z), (0, 0, 7 * i)):
            m.prism([polar(k * math.pi / 6, r * (1 if k % 2 else 0.86))[:2] for k in range(12)], 0.0078, mat="gloss", col=hot if i % 2 else "#e36f28", r=0)
    m.rod((0, 0.05, 0.47), (0, 0.05, 0.535), 0.008, n=6, mat="metalwork", col=steel)                 # spool on top
    m.box((0.024, 0.024, 0.06), (0, 0.083, 0.495), mat="metalwork", col=steel, r=0.002)
    with m.at((0, 0.045, 0.545), (90, 0, 0)):
        for z in (-0.032, 0.028):
            m.lathe([(0, 0), (0.074, 0), (0.076, 0.002), (0.074, 0.004), (0, 0.004)], (0, 0, z), n=24, mat="gloss", col="#3a3b40")
        m.cyl(0.062, 0.056, n=24, mat="gloss", col=hot, bev=0.0008)
        m.cyl(0.018, 0.07, (0, 0, 0), n=12, mat="metalwork", col=steel, bev=0.002)
    m.tube(smooth([(0.062, 0.045, 0.545), (0.075, 0.03, 0.45), (0.05, 0.012, 0.36), (0.018, 0.013, 0.285)], 4), 0.0028, n=5, mat="gloss", col="#e8e4da")
    with facing(m, (0, -0.1895, 0.046)):
        m.box((0.1, 0.05, 0.005), (-0.075, 0, 0.002), mat="gloss", col="#4a4d55", r=0.0015)
        m.cyl(0.015, 0.014, (0.02, 0, 0.007), n=14, mat="metalwork", col=steel, bev=0.003)
        rect(m, 0.12, 0, 0.06, 0.008, 0.0012, hot, "gloss")
    m.quad(0.084, 0.038, (-0.075, -0.1945, 0.046))
    return m


def floor_speaker():
    m = model("floor_speaker_a", "machine")
    w, d, h = 0.23, 0.3, 0.94
    m.box((w + 0.05, d + 0.04, 0.022), (0, 0, 0.027), mat="gloss", col=BLACK, r=0.005)
    for x in (-1, 1):
        for y in (-1, 1):
            m.lathe([(0.003, 0), (0.012, 0.014), (0.012, 0.018)], (x * 0.12, y * 0.145, 0), n=8, mat="metalwork", col="#c9a05a")
    m.box((w, d, h), (0, 0, 0.038 + h / 2), mat="woodwork", col="#a9683e", r=0.01, seg=2, grain=2)
    m.box((w - 0.016, 0.012, h - 0.016), (0, -d / 2 - 0.0035, 0.038 + h / 2), mat="gloss", col="#26272b", r=0.004)
    with facing(m, (0, -d / 2 - 0.0095, 0)):
        for y, r, c in ((0.86, 0.03, "#c9a05a"), (0.72, 0.078, "#e8b23a"), (0.535, 0.088, "#e8b23a"), (0.33, 0.088, "#e8b23a")):
            m.lathe([(r + 0.012, 0), (r + 0.011, 0.005), (r + 0.002, 0.006), (r, 0.003)], (0, y, 0), n=26, mat="metalwork", col="#c9ccd2")
            m.lathe([(r, 0.003), (r * 0.93, 0.008), (r * 0.84, 0.003)], (0, y, 0), n=26, mat="gloss", col="#17181b")
            m.lathe([(r * 0.86, 0.004), (r * 0.36, 0.0008)], (0, y, 0), n=26, mat="gloss", col=c if r > 0.05 else "#3a3b40")
            m.lathe([(r * 0.36, 0.0008), (r * 0.28, r * 0.1), (0, r * 0.14)], (0, y, 0), n=16, mat="gloss", col="#2b2c30" if r > 0.05 else "#d0a050")
        for a in range(4):
            q = polar(math.radians(45 + 90 * a), 0.094)
            m.cyl(0.004, 0.003, (q.x, 0.535 + q.y, 0.0065), n=6, mat="metalwork", col="#8d9096", bev=0.0008)
        m.lathe([(0.036, 0), (0.034, 0.003), (0.028, 0.002), (0.024, 0.0006), (0, 0.0006)], (0, 0.16, 0), n=20, mat="gloss", col="#0c0d10")
        m.box((0.05, 0.012, 0.003), (0, 0.085, 0.001), mat="metalwork", col="#c9a05a", r=0.001)
    return m


# ---------- desk items ----------
def display(m, w, h):
    """Flat screen in the local xy-plane, picture side +z."""
    m.box((w, h, 0.018), mat="gloss", col="#25262b", r=0.005, seg=2)
    m.box((w * 0.5, h * 0.5, 0.022), (0, -0.01, -0.014), mat="gloss", col="#2f3036", r=0.008)
    m.box((w - 0.02, 0.01, 0.003), (0, -h / 2 + 0.009, 0.0095), mat="metalwork", col="#4a4d55", r=0.001)
    with m.at((0, 0.005, 0.0098), (-90, 0, 0)):
        m.quad(w - 0.016, h - 0.026)


def monitor_dual():
    m = model("monitor_dual_a", "desk_item", ("desk",))
    steel = "#4a4d55"
    m.box((0.32, 0.21, 0.012), (0, 0.06, 0.006), mat="metalwork", col=steel, r=0.004, seg=2)
    m.cyl(0.018, 0.4, (0, 0.11, 0.21), n=12, mat="metalwork", col=steel)
    m.cyl(0.03, 0.045, (0, 0.11, 0.335), n=12, mat="gloss", col="#26272b")
    m.cyl(0.026, 0.01, (0, 0.11, 0.015), n=12, mat="gloss", col="#26272b")
    for s in (-1, 1):
        m.tube([(0, 0.11, 0.335), (s * 0.15, 0.125, 0.335), (s * 0.285, 0.055, 0.335)], 0.0125, n=8, mat="metalwork", col=steel)
        with m.at((s * 0.29, 0.02, 0.335), (0, 0, -s * 14)):
            m.box((0.09, 0.012, 0.09), (0, 0.026, 0), mat="gloss", col="#26272b", r=0.004)
            m.cyl(0.018, 0.03, (0, 0.038, 0), (90, 0, 0), n=10, mat="metalwork", col=steel)
            with facing(m, lean=3):
                display(m, 0.56, 0.335)
        m.tube(smooth([(s * 0.24, 0.07, 0.29), (s * 0.12, 0.13, 0.21), (s * 0.03, 0.135, 0.2), (s * 0.02, 0.132, 0.02)], 3), 0.0032, n=4, mat="gloss", col=BLACK)
    return m


def tablet():
    """Leaning on a small wooden stand, with a pen."""
    m = model("tablet_a", "desk_item", ("desk",))
    m.box((0.14, 0.1, 0.014), (0, 0.03, 0.007), mat="woodwork", col=OAK, r=0.004)
    m.box((0.14, 0.012, 0.022), (0, -0.026, 0.011), mat="woodwork", col=OAK, r=0.004)
    with m.at((0, 0.045, 0.012), (-26, 0, 0)):
        m.box((0.09, 0.011, 0.13), (0, 0, 0.062), mat="woodwork", col=OAK, r=0.004)
    with facing(m, (0, -0.0075, 0.0155), 26):
        m.box((0.25, 0.178, 0.0075), (0, 0.089, 0.004), mat="gloss", col="#8d9096", r=0.003, seg=2)
        m.box((0.244, 0.172, 0.001), (0, 0.089, 0.0076), mat="gloss", col="#0c0d10", r=0)
        with m.at((0, 0.089, 0.0087), (-90, 0, 0)):
            m.quad(0.224, 0.152)
    with m.at((0.165, -0.01, 0.0045), (0, 0, 14)):
        m.cyl(0.0045, 0.13, rot=(90, 0, 0), n=8, mat="gloss", col="#f1eee6", bev=0.001)
        m.lathe([(0.0044, 0), (0.001, 0.012), (0, 0.0125)], (0, -0.065, 0), (90, 0, 0), n=8, mat="gloss", col="#8d9096")
    return m


def phone():
    """On a charging stand; app tiles are coloured shapes."""
    m = model("phone_a", "desk_item", ("desk", "shelf"))
    m.lathe([(0, 0), (0.042, 0), (0.044, 0.003), (0.043, 0.01), (0.039, 0.013), (0, 0.013)], n=22, mat="gloss", col="#e8e4da")
    with m.at((0, 0.018, 0.01), (-20, 0, 0)):
        m.box((0.05, 0.009, 0.1), (0, 0.0, 0.048), mat="gloss", col="#e8e4da", r=0.004)
    m.box((0.05, 0.016, 0.012), (0, -0.018, 0.016), mat="gloss", col="#e8e4da", r=0.004)
    with facing(m, (0, -0.0085, 0.0225), 20):
        m.box((0.074, 0.152, 0.008), (0, 0.076, 0.0), mat="gloss", col="#3a3f4a", r=0.0038, seg=2)
        rect(m, 0, 0.076, 0.068, 0.146, 0.0046, "#1b2d4a", "gloss")
        text(m, "10 24", 0, 0.128, 0.014, 0.0052, "#ffffff", 0.002, "gloss")
        for y in (0.1245, 0.1305):
            dot(m, 0, y, 0.0011, 0.0052, "#ffffff", "gloss", 6)
        rect(m, 0, 0.1, 0.056, 0.02, 0.0052, "#35507a", "gloss")
        rect(m, -0.006, 0.103, 0.034, 0.0028, 0.0057, "#dfe8f4", "gloss"), rect(m, -0.011, 0.097, 0.024, 0.0024, 0.0057, "#9fb4d0", "gloss")
        cols = [CLAY, OCHRE, "#4fa06a", "#7fa8d8", "#d06a86", TEAL, "#e8e4da", "#8a6fc0", "#e06a42", "#4fa06a", OCHRE, "#7fa8d8"]
        for i, c in enumerate(cols):
            rect(m, -0.0225 + 0.015 * (i % 4), 0.075 - 0.0165 * (i // 4) - (0.012 if i > 7 else 0), 0.0112, 0.0112, 0.0052, c, "gloss")
        rect(m, 0, 0.0075, 0.024, 0.0014, 0.0052, "#ffffff", "gloss")
    m.tube(smooth([(0, 0.04, 0.006), (0.004, 0.07, 0.003), (0.03, 0.09, 0.003), (0.06, 0.085, 0.003)], 3), 0.002, n=5, mat="gloss", col="#d8d4ca")
    return m


def notebook():
    """Open ring notebook with a small sketch, notes and a pencil."""
    m = model("notebook_a", "desk_item", ("desk",))
    w, d = 0.15, 0.21
    for s in (-1, 1):
        with m.at((s * (w / 2 + 0.004), 0, 0), (0, 0, 0)):
            m.box((w + 0.006, d + 0.008, 0.003), (0, 0, 0.0015), mat="paint", col=CLAY, r=0.001)
            m.box((w, d, 0.007 if s < 0 else 0.005), (0, 0, 0.0065 if s < 0 else 0.0055), mat="paint", col="#f7f2e6", r=0.001)
            z = 0.0106 if s < 0 else 0.0086
            for k in range(9):
                if s > 0 or k < 4:
                    y = 0.075 - 0.0185 * k
                    L = w * m.rng.uniform(0.5, 0.78)
                    ribbon(m, [(-w * 0.4 + L * i / 5, y + m.rng.uniform(-0.0012, 0.0012)) for i in range(6)], 0.0026, z, "#4a5a78")
    with m.at((-w / 2 - 0.004, -0.05, 0.0106)):                # light bulb sketch
        ribbon(m, arc(0, 0.012, 0.024, -55, 235, 12), 0.003, 0, CLAY)
        ribbon(m, [(-0.012, -0.012), (-0.011, -0.022), (0.011, -0.022), (0.012, -0.012)], 0.003, 0, CLAY)
        for a in range(5):
            p = [polar(math.radians(20 + 35 * a), r) for r in (0.032, 0.042)]
            ribbon(m, [(q.x, q.y + 0.012) for q in p], 0.003, 0, OCHRE)
    for i in range(12):                                        # wire rings
        y = -0.092 + 0.0167 * i
        m.tube([(0.013 * math.cos(math.radians(a)), y, 0.0065 + 0.0095 * math.sin(math.radians(a))) for a in (0, 45, 90, 135, 180)], 0.0013, n=4, mat="metalwork", col="#8d9096", cap=False)
    with m.at((0.1, -0.02, 0.0125), (0, 0, -24)):
        m.tube([(0, -0.06, 0), (0, 0.075, 0)], 0.0038, n=6, mat="paint", col=OCHRE, flat=True)
        m.tube([(0, -0.06, 0), (0, -0.0725, 0)], [0.0038, 0.0012], n=6, mat="paint", col="#e8c79a", cap=False)
        m.tube([(0, -0.072, 0), (0, -0.077, 0)], [0.0013, 0.0003], n=5, mat="paint", col=BLACK)
        m.tube([(0, 0.075, 0), (0, 0.082, 0)], 0.004, n=6, mat="metalwork", col=STEEL)
        m.tube([(0, 0.082, 0), (0, 0.09, 0)], 0.0038, n=6, mat="paint", col=ROSE)
    m.merge("paint", "matte")                                  # smooth paper, no plaster grain
    return m


def mug_tall():
    """Two-tone stoneware mug with a tea bag, on a cork coaster."""
    m = model("mug_b", "desk_item", ("desk", "shelf"))
    m.cyl(0.052, 0.006, (0, 0, 0.003), n=22, mat="paint", col="#c49a66", bev=0.0015)
    with m.at((0, 0, 0.006)):
        prof = [(0, 0.001), (0.028, 0.001), (0.031, 0), (0.036, 0.005), (0.0385, 0.03), (0.0385, 0.05)]
        m.lathe(prof, n=24, mat="gloss", col="#d9cbb0")
        m.lathe([(0.0385, 0.05), (0.0395, 0.052), (0.038, 0.09), (0.0355, 0.108), (0.034, 0.109), (0.0328, 0.106), (0.0335, 0.085)], n=24, mat="gloss", col=NAVY)
        m.lathe([(0.0345, 0), (0, 0.0006)], (0, 0, 0.092), n=18, mat="gloss", col="#a8622a")
        m.tube([(-0.034, 0, 0.099), (-0.052, 0, 0.099), (-0.063, 0, 0.09), (-0.063, 0, 0.05), (-0.054, 0, 0.039), (-0.036, 0, 0.037)], 0.0055, n=8, mat="gloss", col=NAVY, cap=False)
        a = -0.9
        p = polar(a, 0.0385)
        m.tube([polar(a, 0.03, 0.094), polar(a, 0.0352, 0.1102), polar(a, 0.0392, 0.1), polar(a, 0.0412, 0.062)], 0.0009, n=3, mat="paint", col=IVORY, cap=False)
        with m.at((p.x * 1.06, p.y * 1.06, 0.05), (0, 0, math.degrees(a) + 90)):
            m.box((0.02, 0.0012, 0.024), mat="paint", col="#f7f1e3", r=0)
            m.box((0.012, 0.001, 0.012), (0, -0.0007, 0), mat="paint", col="#4fa06a", r=0)
    return m


def water_bottle():
    m = model("water_bottle_a", "desk_item", ("desk", "shelf"))
    m.lathe([(0, 0.001), (0.031, 0.001), (0.034, 0.004), (0.034, 0.012)], n=22, mat="metalwork", col="#c9ccd2")
    m.lathe([(0.034, 0.012), (0.0352, 0.014), (0.0352, 0.15), (0.033, 0.168), (0.024, 0.182), (0.0225, 0.187)], n=22, mat="gloss", col=SAGE)
    m.lathe([(0.0353, 0.048), (0.0357, 0.049), (0.0357, 0.062), (0.0353, 0.063)], n=22, mat="gloss", col=IVORY)
    m.lathe([(0.0225, 0.186), (0.0225, 0.193)], n=20, mat="metalwork", col="#c9ccd2")
    m.lathe([(0.0225, 0.193), (0.0255, 0.194), (0.0255, 0.216), (0.0235, 0.219), (0, 0.22)], n=20, mat="woodwork", col=OAK)
    m.tube(smooth([(-0.018, 0, 0.216), (-0.018, 0, 0.236), (0, 0, 0.245), (0.018, 0, 0.236), (0.018, 0, 0.216)], 3), 0.0032, n=6, mat="gloss", col=INK)
    return m


def power_strip():
    """Power strip with three plugs, a coiled lead and a cable tie."""
    m = model("cable_box_a", "desk_item", ("floor", "desk"))
    white, top = "#eeebe3", 0.032
    m.box((0.3, 0.056, 0.03), (0, 0.05, 0.017), mat="gloss", col=white, r=0.006, seg=2)
    for i in range(4):
        x = -0.085 + 0.056 * i
        with m.at((x, 0.05, top)):
            m.lathe([(0.0225, 0), (0.0225, 0.0015), (0.0195, 0.0016)], n=16, mat="gloss", col="#d4d1c8")
            m.lathe([(0.0195, 0), (0, 0.0002)], (0, 0, 0.0012), n=14, mat="gloss", col="#8d8b85")
            if i == 2:
                for s in (-1, 1):
                    dot(m, s * 0.007, 0, 0.0028, 0.0018, BLACK, "gloss", 8)
    m.box((0.022, 0.03, 0.008), (0.13, 0.05, 0.034), (0, 7, 0), mat="gloss", col="#d3402f", r=0.0015)
    ends = [(-0.085, INK, [(-0.12, -0.02, 0.05), (-0.17, -0.06, 0.005), (-0.13, -0.11, 0.0045)]), (-0.029, IVORY, [(-0.03, -0.01, 0.055), (-0.045, -0.06, 0.006), (-0.09, -0.1, 0.011)]),
            (0.083, CLAY, [(0.09, -0.01, 0.055), (0.1, -0.05, 0.005), (0.06, -0.1, 0.0045), (0.0, -0.115, 0.0045)])]
    for x, c, way in ends:
        with m.at((x, 0.05, top + 0.0015)):
            m.lathe([(0.0175, 0), (0.0175, 0.012), (0.013, 0.02), (0.007, 0.026), (0, 0.027)], n=12, mat="gloss", col=c)
        m.tube(smooth([(x, 0.05, top + 0.026), (x * 1.04, 0.035, 0.066)] + way, 4), 0.0032, n=5, mat="gloss", col=c)
        a, b = (Vector(q) for q in way[-2:])                   # small connector at the far end
        turn = math.degrees(math.atan2(b.y - a.y, b.x - a.x))
        m.box((0.024, 0.012, 0.0085), (b.x, b.y, b.z), (0, 0, turn), mat="gloss", col=c, r=0.002)
        m.box((0.01, 0.0085, 0.004), Vector(b) + polar(math.radians(turn), 0.015), (0, 0, turn), mat="gloss", col=STEEL, r=0)
    coil = []                                                  # the lead, wound up
    for i in range(43):
        a, r = 2 * math.pi * i / 14, 0.045 + 0.0035 * math.sin(i * 0.9)
        coil.append((0.075 + r * 1.35 * math.cos(a), -0.08 + r * math.sin(a), 0.0045 + 0.0062 * i / 14))
    m.tube([(0.15, 0.05, 0.016), (0.175, 0.045, 0.012), (0.19, 0.0, 0.0045), (0.165, -0.05, 0.0045)] + coil, 0.004, n=5, mat="gloss", col=white)
    m.box((0.014, 0.034, 0.03), (0.075, -0.125, 0.0155), mat="gloss", col=TEAL, r=0.005)
    return m


def rubber_duck():
    m = model("rubber_duck_a", "desk_item", ("desk", "shelf", "window_sill"))
    y = "#f4c22e"
    loft(m, [(0, 0.036, 0.05, 0), (0.004, 0.046, 0.064, 0), (0.018, 0.056, 0.077, 0.0), (0.03, 0.053, 0.074, 0.002), (0.04, 0.038, 0.056, 0.003), (0.045, 0.02, 0.034, 0.0)], 20, 2.2, mat="gloss", col=y)
    m.tube([(0, 0.024, 0.029), (0, 0.037, 0.034), (0, 0.0445, 0.0425)], [0.016, 0.0095, 0.002], n=8, mat="gloss", col=y)
    m.ball(0.0215, (0, -0.015, 0.06), n=16, rings=10, mat="gloss", col=y)
    for s in (-1, 1):
        m.ball(0.017, (s * 0.0245, 0.006, 0.027), (0, 0, s * 8), n=10, rings=6, mat="gloss", col="#eab51f", scale=(0.38, 1.2, 0.72))
        m.ball(0.0042, (s * 0.0085, -0.0325, 0.0655), n=8, rings=5, mat="gloss", col="#fffaf0", scale=(1, 0.6, 1.2))
        m.ball(0.0026, (s * 0.0087, -0.0348, 0.0657), n=7, rings=4, mat="gloss", col=BLACK, scale=(1, 0.6, 1.2))
    m.ball(0.0085, (0, -0.0365, 0.0575), n=10, rings=5, mat="gloss", col="#e8702a", scale=(1.15, 1.2, 0.36))
    m.ball(0.0075, (0, -0.0355, 0.0535), n=10, rings=5, mat="gloss", col="#d9601f", scale=(1.0, 1.0, 0.3))
    return m


def organizer():
    """Beech tray: letters at the back, pens, notes and clips in front."""
    m = model("desk_organizer_a", "desk_item", ("desk", "shelf"))
    R, w, d, t = m.rng, 0.27, 0.16, 0.008

    def wall(size, loc):
        m.box(size, loc, mat="woodwork", col=OAK, r=0.0018)

    wall((w - 0.004, d - 0.004, t), (0, 0, t / 2))
    for y, h in ((0.0755, 0.13), (0.042, 0.105), (0.008, 0.075)):
        wall((w - 2 * t + 0.004, t, h), (0, y, h / 2 + 0.001))
    wall((w - 2 * t + 0.004, t, 0.042), (0, -0.076, 0.022))
    for x in (-w / 2 + t / 2, w / 2 - t / 2):
        m.prism([(-0.08, 0.0005), (0.08, 0.0005), (0.08, 0.125), (0.05, 0.125), (0.0, 0.06), (-0.08, 0.042)], t, (x - t / 2, 0, 0), (90, 0, 90), mat="woodwork", col=OAK, r=0.0018)
    wall((t, 0.078, 0.048), (-0.035, -0.034, 0.025))
    for i, (y, c, h) in enumerate(((0.066, "#f3eee2", 0.15), (0.06, "#e3cfa8", 0.14), (0.053, TEAL, 0.155), (0.031, "#f3eee2", 0.125), (0.025, ROSE, 0.118), (0.019, "#f7f3ea", 0.13))):
        m.box((0.2 + 0.006 * (i % 3), 0.0025, h - 0.012), (0.012 * (i % 3 - 1), y, h / 2 + 0.004), mat="paint", col=c, r=0)
    for i, c in enumerate((NAVY, RED, OCHRE, "#3f9a5c")):
        x = -0.115 + 0.018 * i
        a = Vector((x, -0.055 + 0.01 * (i % 2), 0.012))
        b = a + Vector((0.006 * (i % 3 - 1), 0.035, 0.115 + 0.01 * (i % 2)))
        m.rod(a, b, 0.0038, n=6, mat="paint", col=c)
        m.tube([b, b + (b - a).normalized() * 0.012], [0.0038, 0.0012], n=6, mat="paint", col="#e8c79a" if i % 2 else c, cap=False)
    for k, c in enumerate(("#f6d860", "#f3a0a0", "#9fd3e6")):  # pad of notes
        m.box((0.072, 0.066, 0.0085), (0.018 + 0.001 * k, -0.034, 0.0125 + 0.0087 * k), (0, 0, 2 * k - 2), mat="paint", col=c, r=0)
    m.lathe([(0, 0), (0.022, 0), (0.0235, 0.003), (0.0235, 0.03), (0.0215, 0.03), (0.0205, 0.02), (0, 0.019)], (0.095, -0.034, 0.0082), n=14, mat="paint", col=CLAY)
    for i in range(6):
        with m.at((0.095 + R.uniform(-0.01, 0.01), -0.034 + R.uniform(-0.01, 0.01), 0.031 + 0.0016 * i), (R.uniform(-25, 25), R.uniform(-25, 25), 60 * i)):
            m.tube([(-0.009, -0.003, 0), (0.007, -0.003, 0), (0.009, 0, 0), (0.007, 0.003, 0), (-0.006, 0.003, 0)], 0.0008, n=3, mat="metalwork", col="#c9ccd2")
    m.merge("paint", "matte")                                  # smooth paper, no plaster grain
    return m


# ---------- lights ----------
def globe_pendant():
    m = model("pendant_b", "light", ("ceiling",))
    z, r = -0.95, 0.135
    m.lathe([(0, -0.028), (0.045, -0.028), (0.055, -0.02), (0.055, 0)], n=20, mat="metalwork", col="#c9964a")
    m.rod((0, 0, -0.028), (0, 0, z + r + 0.05), 0.0045, n=6, mat="metalwork", col="#c9964a")
    m.lathe([(0.052, -0.012), (0.056, -0.008), (0.056, 0.012), (0.03, 0.03), (0.014, 0.05), (0, 0.052)], (0, 0, z + r), n=20, mat="metalwork", col="#c9964a")
    m.ball(r, (0, 0, z), n=26, rings=14, mat="opal", jitter=0)
    q = [polar(2 * math.pi * i / 36, r + 0.017) for i in range(36)]
    with m.at((0, 0, z), (0, 18, 25)):                          # slim ring around the globe, held by two pins
        m.tube(q, 0.0042, n=6, mat="metalwork", col="#c9964a", closed=True)
        for s in (-1, 1):
            m.rod((s * (r - 0.004), 0, 0), (s * (r + 0.017), 0, 0), 0.0035, n=5, mat="metalwork", col="#c9964a")
    m.anchor("light_anchor", (0, 0, z))
    return m


def rattan_pendant():
    m = model("pendant_c", "light", ("ceiling",))
    z, cane = -1.12, ["#d3a566", "#c79555", "#ddb27a"]
    m.lathe([(0, -0.028), (0.045, -0.028), (0.055, -0.02), (0.055, 0)], n=18, mat="paint", col="#3a2a20")
    m.rod((0, 0, -0.028), (0, 0, z + 0.33), 0.0045, n=6, mat="paint", col="#3a2a20")
    m.lathe([(0.02, 0.2), (0.022, 0.21), (0.022, 0.3), (0.01, 0.315), (0, 0.315)], (0, 0, z), n=12, mat="paint", col="#3a2a20")
    prof = [(0.26, 0.0), (0.268, 0.045), (0.25, 0.115), (0.2, 0.19), (0.125, 0.25), (0.035, 0.29)]
    n = 34
    for i in range(n):
        a = 2 * math.pi * i / n                                # canes lean, alternately left and right
        lean = 0.24 if i % 2 else -0.24
        m.tube([polar(a + lean * k / 5, r - 0.0025 * (i % 2), z + h) for k, (r, h) in enumerate(prof)], 0.0038, n=3, mat="paint", col=cane[i % 3], cap=False)
    for r, h, t in ((0.26, 0.0, 0.0095), (0.268, 0.045, 0.0045), (0.229, 0.15, 0.0045), (0.166, 0.222, 0.0045), (0.04, 0.29, 0.009)):
        k = 30 if r > 0.1 else 12
        m.tube([polar(2 * math.pi * i / k, r, z + h) for i in range(k)], t, n=4 if t > 0.005 else 3, mat="paint", col=cane[1], closed=True)
    m.ball(0.042, (0, 0, z + 0.155), n=14, rings=9, mat="bulb", scale=(1, 1, 1.15), jitter=0)
    m.anchor("light_anchor", (0, 0, z + 0.1))
    return m


def ceiling_panel():
    m = model("ceiling_panel_a", "light", ("ceiling",))
    w, d, z = 1.2, 0.3, -0.24
    for x in (-0.45, 0.45):
        m.lathe([(0, -0.014), (0.024, -0.014), (0.028, -0.01), (0.028, 0)], (x, 0, 0), n=12, mat="metalwork", col="#4a4d55")
        for y in (-1, 1):
            m.rod((x, 0, -0.012), (x, y * 0.11, z + 0.022), 0.0016, n=4, mat="metalwork", col="#8d9096")
            m.cyl(0.007, 0.012, (x, y * 0.11, z + 0.025), n=8, mat="metalwork", col="#8d9096", bev=0.001)
    m.tube(smooth([(0.45, 0.0, -0.012), (0.42, 0.0, -0.1), (0.36, 0, z + 0.03)], 4), 0.003, n=5, mat="metalwork", col="#dddddd")
    m.box((w, d, 0.02), (0, 0, z + 0.01), mat="metalwork", col="#4a4d55", r=0.004)
    m.box((0.3, 0.09, 0.022), (0.25, 0, z + 0.028), mat="metalwork", col="#4a4d55", r=0.004)
    for s in (-1, 1):
        m.box((w, 0.012, 0.014), (0, s * (d / 2 - 0.006), z - 0.004), mat="metalwork", col="#4a4d55", r=0.002)
        m.box((0.012, d - 0.024, 0.014), (s * (w / 2 - 0.006), 0, z - 0.004), mat="metalwork", col="#4a4d55", r=0.002)
    m.box((w - 0.024, d - 0.024, 0.006), (0, 0, z - 0.003), mat="daylight", r=0, jitter=0)
    # soft light on the ceiling: a slim strip on the upper side
    for y in (-0.105, 0.105):
        m.box((w - 0.12, 0.02, 0.003), (0, y * 0.55, z + 0.0212), mat="daylight", r=0, jitter=0)
    m.anchor("light_anchor", (0, 0, z - 0.03))
    return m


def swing_lamp():
    """Black wall lamp on a jointed arm with a tilted shade."""
    m = model("wall_lamp_b", "light", ("wall",))
    c, brass = "#34363c", "#c9964a"
    with facing(m):
        m.box((0.075, 0.17, 0.016), (0, 0, 0.0085), mat="metalwork", col=c, r=0.006, seg=2)
        m.cyl(0.0085, 0.01, (0, -0.055, 0.02), n=10, mat="metalwork", col=brass, bev=0.002)
    a, b, e = Vector((0, -0.035, 0.03)), Vector((0.0, -0.17, 0.13)), Vector((0, -0.29, 0.07))
    m.rod((0, -0.012, 0.03), a, 0.009, n=8, mat="metalwork", col=brass)
    m.rod(a, b, 0.0062, n=7, mat="metalwork", col=c)
    m.rod(b, e, 0.0062, n=7, mat="metalwork", col=c)
    for p in (a, b, e):
        m.cyl(0.0125, 0.024, p, (0, 90, 0), n=10, mat="metalwork", col=brass, bev=0.002)
    with m.at(e, (-24, 0, 0)):                                  # local z is the axis of the shade
        m.lathe([(0.085, -0.125), (0.0865, -0.122), (0.075, -0.085), (0.045, -0.042), (0.024, -0.026), (0.022, 0.002), (0.012, 0.01), (0, 0.011)], n=24, mat="metalwork", col=c)
        m.lathe([(0.02, -0.03), (0.042, -0.046), (0.072, -0.088), (0.083, -0.122), (0.085, -0.125)], n=24, mat="gloss", col="#f0dcae")
        m.ball(0.03, (0, 0, -0.088), n=12, rings=8, mat="bulb", jitter=0)
        m.anchor("light_anchor", (0, 0, -0.13))
    return m


def string_lights():
    m = model("string_lights_a", "light", ("wall",))
    W, spans = 2.0, 3
    y = -0.02
    pts = []
    for i in range(spans * 6 + 1):
        t = i / 6
        u = t - int(t)
        pts.append((W * (t / spans - 0.5), y, -0.17 * 4 * u * (1 - u)))
    m.tube(pts, 0.0034, n=4, mat="paint", col="#2a2b2f")
    for i in range(spans + 1):
        x = W * (i / spans - 0.5)
        with facing(m, (x, 0, 0.004)):
            m.cyl(0.011, 0.006, (0, 0, 0.003), n=10, mat="paint", col="#c9964a", bev=0.001)
            m.cyl(0.0045, 0.024, (0, 0, 0.014), n=6, mat="paint", col="#c9964a", bev=0.001)
    for i in range(12):
        p, _ = along([Vector(q) for q in pts], (i + 0.5) / 12)
        m.cyl(0.0105, 0.03, p - UP * 0.017, n=6, mat="paint", col="#2a2b2f", bev=0.002)
        m.lathe([(0, -0.092), (0.013, -0.088), (0.0205, -0.072), (0.0195, -0.056), (0.01, -0.03)], p, n=9, mat="bulb", jitter=0)
    m.anchor("light_anchor", (0, -0.08, -0.17))
    return m


# ---------- shelves ----------
def ladder_shelf():
    """Two boards in a black steel frame."""
    m = model("wall_shelf_b", "shelf", ("wall",))
    w, d, t, steel = 0.8, 0.2, 0.026, "#34363c"
    levels = (-0.22, 0.14)                                     # middle of the boards
    for x in (-0.36, 0.36):
        for y in (-0.008, -d + 0.006):
            m.box((0.014, 0.014, 0.66 if y > -0.1 else 0.42), (x, y, 0.0 if y > -0.1 else -0.03), mat="metalwork", col=steel, r=0.002)
        for z in levels:
            m.box((0.014, d - 0.028, 0.014), (x, -d / 2 + 0.001, z - t / 2 - 0.0072), mat="metalwork", col=steel, r=0.002)
        m.box((0.014, d - 0.028, 0.012), (x, -d / 2 + 0.001, 0.174), mat="metalwork", col=steel, r=0.002)
        for z in (-0.3, 0.3):
            m.cyl(0.0055, 0.004, (x, -0.0165, z), (90, 0, 0), n=8, mat="metalwork", col="#c9964a", bev=0.001)
    for z in levels:
        m.box((w, d - 0.03, t), (0, -d / 2 + 0.001, z), mat="woodwork", col=OAK, r=0.004, seg=2, grain=0)
        m.rod((-0.36, -d + 0.006, z + 0.045), (0.36, -d + 0.006, z + 0.045), 0.0035, n=6, mat="metalwork", col=steel)
    for i, (x, z) in enumerate(((-0.2, levels[0]), (0.2, levels[0]), (-0.2, levels[1]), (0.2, levels[1]))):
        m.anchor(f"surface_{i + 1}", (x, -d / 2, z + t / 2))
    return m


def trophy_shelf():
    """Display case for ten trophies: two rows of five lit places with name plates."""
    m = model("trophy_shelf_a", "shelf", ("wall",))
    pitch, free, t, d = 0.25, 0.3, 0.024, 0.22
    W = 5 * pitch + 2 * t
    H = 2 * free + 3 * t
    c = "#a9683e"
    m.box((W - 0.01, 0.012, H - 0.01), (0, -0.0065, 0), mat="paint", col="#587580", r=0)
    for s in (-1, 1):
        m.box((t, d, H), (s * (W - t) / 2, -d / 2, 0), mat="woodwork", col=c, r=0.004, seg=2, grain=2)
    floors = (-H / 2 + t / 2, 0.0, H / 2 - t / 2)
    for z in floors:
        m.box((W - 2 * t, d - 0.004 if z else d - 0.012, t), (0, -d / 2, z), mat="woodwork", col=c, r=0.004, seg=2, grain=0)
    m.box((W + 0.03, d + 0.014, 0.014), (0, -d / 2 - 0.007, H / 2 + 0.007), mat="woodwork", col=c, r=0.004, seg=2, grain=0)
    for z in floors[1:]:                                       # warm strip under the shelf above
        m.box((W - 2 * t - 0.04, 0.012, 0.005), (0, -0.05, z - t / 2 - 0.0025), mat="opal", r=0, jitter=0)
    for row in range(2):
        z = floors[1 - row] + t / 2
        for k in range(5):
            x = (k - 2) * pitch
            disc(m, 0.082, 0.0028, (x, -d / 2 - 0.004, z), n=22, mat="paint", col="#7d9aa3")
            m.box((0.07, 0.002, 0.012), (x, -d + (0.0015 if row else 0.0055), z - t / 2), mat="paint", col="#e0b45c", r=0)
            m.anchor(f"trophy_{row * 5 + k + 1}", (x, -d / 2 - 0.004, z + 0.003))
    return m


# ---------- soft ----------
def drum_pouf():
    m = model("pouf_b", "pouf")
    c = "#5f7f72"
    for i in range(4):
        q = polar(math.pi / 4 + i * math.pi / 2, 0.19)
        m.lathe([(0, 0), (0.014, 0), (0.021, 0.05), (0.021, 0.06)], (q.x, q.y, 0), n=10, mat="woodwork", col=OAK)
    prof = [(0.2, 0.052), (0.246, 0.056), (0.256, 0.075), (0.262, 0.2), (0.256, 0.34)]
    gored(m, prof, 26, 0.035, sub=2, mat="fabric", col=c)
    m.lathe([(0, 0), (0.2, 0)][::-1], (0, 0, 0.054), (180, 0, 0), n=16, mat="fabric", col=c)
    m.lathe([(0.25, 0.338), (0.262, 0.345), (0.262, 0.372), (0.245, 0.394), (0.19, 0.412), (0.1, 0.42), (0.022, 0.415)], n=32, mat="fabric", col="#6f9283")
    for z in (0.342, 0.063):
        m.tube([polar(2 * math.pi * i / 32, 0.262 if z > 0.2 else 0.254, z) for i in range(32)], 0.006, n=5, mat="fabric", col="#d9b56a", closed=True)
    m.lathe([(0.026, 0), (0.024, 0.006), (0, 0.01)], (0, 0, 0.414), n=12, mat="fabric", col="#d9b56a")
    m.anchor("seat_anchor", (0, 0, 0.42))
    return m


def piping(m, w, h, r, col):
    """Cord along the outline of kit's cushion shape."""
    edge = [math.sin((i / 6 - 0.5) * math.pi) for i in range(6)]
    rim = [(b * 0.93, -1 + 0.07 * b * b) for b in edge]
    pts = []
    for cs, sn in ((1, 0), (0, 1), (-1, 0), (0, -1)):
        for a, b in rim:
            x, y = a * cs - b * sn, a * sn + b * cs
            pts.append((x * w / 2, y * h / 2, 0))
    m.tube(pts, r, n=5, mat="fabric", col=col, closed=True)


def lumbar_cushion():
    """Long cushion with a woven zigzag and tassels; leans back a little."""
    m = model("cushion_b", "cushion")
    w, h, t = 0.56, 0.34, 0.15
    with facing(m, (0, -0.02, 0.17), 14):
        m.cushion((w, h, t), mat="fabric", col=TEAL, n=9, soft=0.5)

        def on(x, y):
            a, b = 2 * x / w, 2 * y / h
            return Vector((x * (1 - 0.07 * b * b), y * (1 - 0.07 * a * a), max((1 - a**4) * (1 - b**4), 0) ** 0.5 * t / 2 + 0.0035))

        for y0, amp, c in ((0.07, 0.018, SAND), (0.0, 0.026, OCHRE), (-0.07, 0.018, SAND)):
            V, F, n = [], [], 28
            for i in range(n + 1):
                x = lerp(-0.94, 0.94, i / n) * w / 2
                y = y0 + (amp if i % 4 == 1 else -amp if i % 4 == 3 else 0)
                V += [on(x, y - 0.008)[:], on(x, y + 0.008)[:]]
                if i:
                    k = 2 * i
                    F.append((k - 2, k, k + 1, k - 1))
            m.add(V, F, "fabric", c, None, jitter=0)
        for x in (-1, 1):
            for y in (-1, 1):
                p = Vector((x * w / 2 * 0.93, y * h / 2 * 0.93, 0))
                a = math.degrees(math.atan2(y, x)) if y > 0 else (-14 if x > 0 else -166)
                with m.at(p, (0, 0, a - 90)), m.at(rot=(-90, 0, 0)):
                    m.lathe([(0.004, -0.004), (0.009, 0.004), (0.006, 0.012), (0.013, 0.045), (0, 0.044)], n=6, mat="fabric", col=SAND)
    return ground(m)


def round_cushion():
    """Pleated round velvet cushion with a button."""
    m = model("cushion_c", "cushion")
    r = 0.2
    with facing(m, (0, -0.025, 0.199), 15):
        half = [(0.2, 0.0), (0.196, 0.022), (0.17, 0.05), (0.12, 0.066), (0.06, 0.062), (0.018, 0.046)]
        prof = [(a, -b) for a, b in half[:0:-1]] + half
        gored(m, prof, 20, 0.035, sub=2, mat="fabric", col="#c8705c")
        V = m.v[-1]                                            # cloth pattern straight across instead of round
        m.uv = [(float(V[i][0] * 4), float(V[i][2] * 4)) for f in m.f for i in f]
        for s in (-1, 1):
            m.lathe([(0.021, 0), (0.019, 0.007), (0, 0.011)], (0, 0, s * 0.045), (0 if s > 0 else 180, 0, 0), n=12, mat="fabric", col="#8f3f2c")
        m.tube([polar(2 * math.pi * i / 30, r - 0.001) for i in range(30)], 0.0055, n=5, mat="fabric", col="#8f3f2c", closed=True)
    return ground(m)


def bean_bag():
    """Dome pushed in at the seat, with a raised back."""
    m = model("bean_bag_a", "pouf")
    n = 28
    prof = [(0.33, 0.0), (0.42, 0.02), (0.475, 0.1), (0.49, 0.2), (0.462, 0.3), (0.39, 0.385), (0.28, 0.432), (0.15, 0.45), (0.05, 0.455)]

    def shape(r, z, a):
        p = polar(a, r, z)
        k = p.y / 0.49                                         # -1 front .. 1 back
        up = z / 0.455
        lift = 0.44 * max(k, 0) ** 1.2 * up**1.5 - 0.13 * max(-k, 0) * up
        wrinkle = 0.007 * math.sin(a * 5 + z * 9) * (1 - abs(2 * up - 1))
        q = 1 + wrinkle / max(r, 0.1) - 0.3 * max(k, 0) * up * (r / 0.49)
        return Vector((p.x * q, p.y * q + 0.02, z + lift))

    cols = ("#c98a3a", "#d29646")
    V = [shape(r, z, 2 * math.pi * i / n)[:] for r, z in prof for i in range(n)]
    for g in range(2):                                         # panels in two close shades
        F = [(k * n + i, k * n + (i + 1) % n, k * n + n + (i + 1) % n, k * n + n + i) for k in range(len(prof) - 1) for i in range(n) if (i // 4 + (i // 14)) % 2 == g]
        m.add(V, F, "fabric", cols[0], None, jitter=0.03)
    m.add(V, [tuple(range((len(prof) - 1) * n, len(prof) * n))], "fabric", cols[1], None)
    for i in range(0, n, 4):
        a = 2 * math.pi * i / n
        m.tube([shape(r + 0.002, z + (0.002 if z > 0.4 else 0), a) for r, z in prof[1:]], 0.004, n=4, mat="fabric", col="#8a5a22", cap=False)
    m.lathe([(0.052, 0), (0.045, 0.007), (0, 0.01)], shape(0, 0.455, 0), n=14, mat="fabric", col="#8a5a22")
    a, b = shape(0.43, 0.35, math.pi / 2), shape(0.33, 0.415, math.pi / 2)
    m.tube(smooth([a, a.lerp(b, 0.15) + Vector((0, 0.035, 0.02)), a.lerp(b, 0.85) + Vector((0, 0.03, 0.04)), b], 3), 0.009, n=6, mat="fabric", col="#8a5a22")
    m.anchor("seat_anchor", (0, -0.03, 0.46))
    return m


def floor_cushion():
    """Two flat square cushions, one on the other."""
    m = model("floor_cushion_a", "cushion")
    for z, h, a, c, p in ((0.07, 0.15, 0, NAVY, SAND), (0.19, 0.135, 9, "#c9563e", SAND)):
        with m.at((0, 0, z), (0, 0, a)):
            m.cushion((0.64, 0.64, h), mat="fabric", col=c, n=8, soft=0.3)
            piping(m, 0.64, 0.64, 0.007, p)
            for x in (-0.13, 0.13):
                for y in (-0.13, 0.13):
                    m.lathe([(0.017, -0.004), (0.015, 0.004), (0, 0.007)], (x, y, h / 2 - 0.002), n=10, mat="fabric", col=p)
    with m.at((0.27, -0.33, 0.19), (0, 0, 9)):                  # carrying loop
        m.tube(smooth([(-0.06, 0.03, 0), (-0.05, -0.02, -0.01), (0.03, -0.02, -0.01), (0.04, 0.03, 0)], 3), 0.007, n=5, mat="fabric", col=SAND)
    m.anchor("seat_anchor", (0, 0, 0.255))
    return ground(m)


# ---------- leisure ----------
def plinth(m, w=0.085, h=0.045):
    """Dark wooden foot with a name plate; returns its top."""
    m.box((w, w, h * 0.45), (0, 0, h * 0.225), mat="woodwork", col="#5a3424", r=0.003, seg=2)
    m.box((w * 0.8, w * 0.8, h * 0.6), (0, 0, h * 0.7), mat="woodwork", col="#5a3424", r=0.003, seg=2)
    m.box((w * 0.5, 0.0016, h * 0.3), (0, -w * 0.4 - 0.0007, h * 0.68), mat="accent", r=0)
    return h


def trophy_cup():
    m = model("trophy_cup_a", "trophy", ("shelf", "desk"))
    z = plinth(m)
    m.lathe([(0.026, 0), (0.026, 0.004), (0.011, 0.012), (0.0075, 0.026), (0.013, 0.031), (0.0075, 0.036), (0.012, 0.044), (0.032, 0.058), (0.043, 0.082), (0.047, 0.115), (0.0495, 0.15), (0.052, 0.153),
             (0.051, 0.157), (0.047, 0.155), (0.044, 0.115), (0.036, 0.085), (0, 0.068)], (0, 0, z), n=24, mat="accent")
    for s in (-1, 1):
        m.tube(smooth([(s * 0.048, 0, z + 0.138), (s * 0.072, 0, z + 0.143), (s * 0.076, 0, z + 0.115), (s * 0.058, 0, z + 0.092), (s * 0.041, 0, z + 0.082)], 3), 0.0042, n=6, mat="accent")
    star = [polar(math.pi / 2 + i * math.pi / 5, 0.0145 if i % 2 == 0 else 0.0065)[:2] for i in range(10)]
    with facing(m, (0, -0.0462, z + 0.112), -3):
        m.prism(star, 0.0045, mat="accent", r=0)
    return m


def trophy_star():
    m = model("trophy_star_a", "trophy", ("shelf", "desk"))
    z = plinth(m)
    m.lathe([(0.024, 0), (0.024, 0.004), (0.01, 0.012), (0.006, 0.03), (0.0055, 0.062), (0.0095, 0.07), (0.0075, 0.078), (0, 0.079)], (0, 0, z), n=16, mat="accent")
    outline = [polar(math.pi / 2 + i * math.pi / 5, 0.062 if i % 2 == 0 else 0.0275) for i in range(10)]
    V = [(p.x, p.y, 0) for p in outline] + [(0, 0, 0.02), (0, 0, -0.02)]                      # star with facets on both sides
    F = [(i, (i + 1) % 10, 10) for i in range(10)] + [((i + 1) % 10, i, 11) for i in range(10)]
    with facing(m, (0, 0, z + 0.102)):
        m.add(V, F, "accent", None, None, jitter=0, flat=True)
        for s in (-1, 1):                                       # laurel twigs
            pts = [polar(math.radians(-90 + s * a), 0.074) for a in (12, 40, 68, 96, 122)]
            m.tube([(p.x, p.y, 0) for p in pts], 0.0022, n=4, mat="accent")
            for i, a in enumerate((26, 48, 70, 92, 112)):
                for q in (-1, 1):
                    p = polar(math.radians(-90 + s * a), 0.074)
                    b = math.radians(-90 + s * (a + 62)) + q * 0.55
                    with m.at(p, (0, 0, math.degrees(b))):
                        m.ball(0.0085, (0.007, 0, 0), n=5, rings=4, mat="accent", scale=(1, 0.42, 0.3))
        m.tube([(-0.0154, -0.0724, 0), (0, -0.055, 0), (0.0154, -0.0724, 0)], 0.0022, n=4, mat="accent")
    return m


def trophy_rocket():
    m = model("trophy_rocket_a", "trophy", ("shelf", "desk"))
    z = plinth(m)
    for i in range(3):                                         # trail of smoke that carries the rocket
        a = i * 2.1 + 0.4
        m.tube(smooth([polar(a, 0.022, z + 0.001), polar(a, 0.012, z + 0.014), polar(a, 0.004, z + 0.034)], 2), [0.0075, 0.0065, 0.0055, 0.0045, 0.004], n=6, mat="accent")
    with m.at((0, 0, z + 0.028), (0, 7, 0)):
        m.lathe([(0, 0), (0.0095, 0), (0.0125, 0.004), (0.0085, 0.013), (0.0165, 0.017), (0.0225, 0.045), (0.0235, 0.066), (0.0205, 0.092)], n=20, mat="accent")
        m.lathe([(0.0205, 0.092), (0.0215, 0.093), (0.0215, 0.097), (0.02, 0.098), (0.013, 0.12), (0.004, 0.137), (0, 0.141)], n=20, mat="accent")
        for i in range(3):
            with m.at(rot=(90, 0, 120 * i - 90)):
                m.prism([(0.013, 0.02), (0.019, 0.055), (0.031, 0.036), (0.038, 0.004), (0.034, 0.0), (0.024, 0.014)], 0.005, (0, 0, -0.0025), mat="accent", r=0.0012)
        with facing(m, (0, -0.0222, 0.07)):
            m.lathe([(0.0115, 0), (0.0115, 0.0035), (0.009, 0.0045), (0.0078, 0.0028)], n=16, mat="accent")
            m.lathe([(0.008, 0), (0, 0.001)], (0, 0, 0.0026), n=12, mat="woodwork", col="#3a2418")
    return m


PIECES = {
    "pawn": (0.034, [(0.0105, 0), (0.0105, 0.004), (0.005, 0.01), (0.004, 0.019), (0.0072, 0.024), (0.0062, 0.031), (0, 0.034)]),
    "rook": (0.04, [(0.012, 0), (0.012, 0.005), (0.007, 0.011), (0.0068, 0.028), (0.0105, 0.031), (0.0105, 0.04), (0, 0.0385)]),
    "bishop": (0.05, [(0.012, 0), (0.012, 0.005), (0.006, 0.012), (0.0045, 0.03), (0.0085, 0.035), (0.0065, 0.045), (0, 0.052)]),
    "queen": (0.058, [(0.0135, 0), (0.0135, 0.005), (0.007, 0.013), (0.005, 0.038), (0.0105, 0.053), (0.006, 0.055), (0, 0.062)]),
    "king": (0.064, [(0.0135, 0), (0.0135, 0.005), (0.0075, 0.013), (0.0055, 0.042), (0.0105, 0.055), (0.007, 0.06), (0, 0.061)]),
    "knight": (0.044, [(0.012, 0), (0.012, 0.005), (0.0075, 0.01), (0.0065, 0.016), (0, 0.017)]),
}


def chess_set():
    """A game in progress on a walnut and maple board."""
    m = model("chess_set_a", "chess", ("desk",))
    s, h = 0.042, 0.02
    m.box((8 * s + 0.04, 8 * s + 0.04, h), (0, 0, h / 2), mat="woodwork", col=WALNUT, r=0.004)
    m.box((8 * s + 0.004, 8 * s + 0.004, 0.001), (0, 0, h + 0.0003), mat="woodwork", col="#e8c592", r=0)
    V, F = [], []
    for i in range(8):
        for j in range(8):
            if (i + j) % 2 == 0:
                x, y, k = (i - 4) * s, (j - 4) * s, len(V)
                V += [(x, y, h + 0.0014), (x + s, y, h + 0.0014), (x + s, y + s, h + 0.0014), (x, y + s, h + 0.0014)]
                F.append((k, k + 1, k + 2, k + 3))
    m.add(V, F, "woodwork", "#7a4830", None)
    top = h + 0.0014

    def piece(kind, sq, col):
        x, y = ("abcdefgh".index(sq[0]) - 3.5) * s, (int(sq[1]) - 4.5) * s
        n = 6 if kind == "pawn" else 8
        dark = col != IVORY
        with m.at((x, y, top)):
            m.lathe(PIECES[kind][1], n=n, mat="gloss", col=col)
            if kind == "king":
                m.box((0.0025, 0.0025, 0.012), (0, 0, 0.066), mat="gloss", col=col, r=0)
                m.box((0.008, 0.0025, 0.0025), (0, 0, 0.068), mat="gloss", col=col, r=0)
            if kind == "knight":
                head = [(-0.008, 0.014), (0.007, 0.014), (0.0085, 0.028), (0.004, 0.042), (0.0, 0.045), (-0.004, 0.04), (-0.0125, 0.032), (-0.011, 0.027), (-0.003, 0.028)]
                with m.at(rot=(90, 0, 60 if not dark else -120)):
                    m.prism(head, 0.009, (0, 0, -0.0045), mat="gloss", col=col, r=0)

    white = {"king": ["g1"], "queen": ["d3"], "rook": ["f1", "a1"], "bishop": ["c4"], "knight": ["f3"], "pawn": ["a2", "b2", "e4", "f2", "g2", "h3"]}
    black = {"king": ["g8"], "queen": ["e7"], "rook": ["f8", "c8"], "bishop": ["b7"], "knight": ["f6"], "pawn": ["a6", "b5", "e5", "f7", "g7"]}
    for side, col in ((white, IVORY), (black, "#3a2a26")):
        for kind, squares in side.items():
            for sq in squares:
                piece(kind, sq, col)
    return m


def dartboard():
    m = model("dartboard_a", "dartboard", ("wall",))
    black, cream, red, green = "#26262a", "#e9ddbd", "#c0382b", "#2f7f4f"
    order = (20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5)
    with facing(m):
        m.lathe([(0, 0), (0.262, 0), (0.27, 0.006), (0.27, 0.03), (0.262, 0.038), (0.228, 0.038)], n=40, mat="paint", col=black)
        z = 0.0382
        for i in range(20):
            a = 90 - 18 * i
            dark = i % 2 == 0
            for r0, r1, c in ((0.016, 0.098, black if dark else cream), (0.098, 0.11, red if dark else green), (0.11, 0.172, black if dark else cream), (0.172, 0.186, red if dark else green)):
                ring(m, r0, r1, z, c, "paint", 2, a - 9, a + 9)
            with m.at(rot=(0, 0, -18 * i)):                    # number, turned with its field
                text(m, str(order[i]), 0, 0.212, 0.024, z + 0.0006, cream, 0.0038)
        ring(m, 0.186, 0.23, z, black, "paint", 40)
        ring(m, 0.007, 0.016, z, green, "paint", 16)
        dot(m, 0, 0, 0.007, z, red, n=12)
        for r in (0.016, 0.098, 0.11, 0.172, 0.186):
            ring(m, r - 0.0007, r + 0.0007, z + 0.0008, "#b9bcc4", "metalwork", 40)
        for i in range(20):
            with m.at(rot=(0, 0, 9 + 18 * i)):
                rect(m, 0, 0.101, 0.0014, 0.17, z + 0.0008, "#b9bcc4", "metalwork")
        for x, y, c, tx, ty in ((0.006, 0.103, OCHRE, 8, -10), (-0.045, 0.02, "#3f78b0", -6, -14), (0.06, -0.075, OCHRE, 5, -7)):
            with m.at((x, y, z), (ty, tx, 0)):
                m.tube([(0, 0, -0.004), (0, 0, 0.03)], 0.0012, n=4, mat="metalwork", col="#d3d6dc")
                m.tube([(0, 0, 0.03), (0, 0, 0.034), (0, 0, 0.068), (0, 0, 0.074)], [0.002, 0.0038, 0.0038, 0.0025], n=7, mat="metalwork", col="#c9a05a")
                m.tube([(0, 0, 0.074), (0, 0, 0.112)], 0.002, n=5, mat="paint", col=INK)
                for k in range(2):
                    m.box((0.026, 0.0012, 0.03), (0, 0, 0.115), (0, 0, 45 + 90 * k), mat="paint", col=c, r=0)
    return m


def table_football():
    m = model("table_football_a", "table_football")
    L, D, wood, steel = 1.4, 0.68, "#a9683e", "#d3d6dc"
    zf, top = 0.715, 0.885
    for s in (-1, 1):
        m.box((L, 0.03, 0.24), (0, s * (D / 2 - 0.015), 0.765), mat="woodwork", col=wood, r=0.005, grain=0)
        m.box((L + 0.02, 0.05, 0.016), (0, s * (D / 2 - 0.018), top + 0.007), mat="woodwork", col="#5a3424", r=0.005, grain=0)
        m.box((0.03, D - 0.06, 0.24), (s * (L / 2 - 0.015), 0, 0.765), mat="woodwork", col=wood, r=0.004, grain=1)
        m.box((0.05, D - 0.086, 0.016), (s * (L / 2 - 0.018), 0, top + 0.007), mat="woodwork", col="#5a3424", r=0.004, grain=1)
        for y in (-1, 1):                                      # splayed legs with levelling feet
            m.tube([(s * 0.6, y * 0.27, 0.68), (s * 0.63, y * 0.285, 0.03)], [0.046, 0.03], n=4, mat="woodwork", col="#5a3424", flat=True)
            m.cyl(0.026, 0.03, (s * 0.631, y * 0.2855, 0.015), n=10, mat="gloss", col=BLACK, bev=0.004)
        m.box((0.035, 0.5, 0.05), (s * 0.618, 0, 0.3), mat="woodwork", col="#5a3424", r=0.004)
        with m.at((s * (L / 2 - 0.0305), 0, zf), (90, 0, -90 * s)):        # goal
            rect(m, 0, 0.045, 0.2, 0.085, 0.001, "#17181b", "gloss")
            ribbon(m, [(-0.1, 0), (-0.1, 0.09), (0.1, 0.09), (0.1, 0)], 0.01, 0.002, "#f4f0e6", "gloss")
    m.box((L - 0.05, D - 0.05, 0.02), (0, 0, zf - 0.01), mat="gloss", col="#2f7f56", r=0, jitter=0)
    with m.at((0, 0, zf + 0.0012)):
        white = "#eef3e8"
        rect(m, 0, 0, 0.006, D - 0.062, 0, white, "gloss")
        ring(m, 0.092, 0.098, 0, white, "gloss", 28)
        dot(m, 0, 0, 0.011, 0.0004, white, "gloss", 10)
        for s in (-1, 1):
            ribbon(m, [(s * 0.668, -0.19), (s * 0.5, -0.19), (s * 0.5, 0.19), (s * 0.668, 0.19)], 0.006, 0, white, "gloss")
    m.ball(0.017, (0.07, -0.11, zf + 0.0175), n=10, rings=6, mat="gloss", col="#f6f1e4")
    red, blue, zr = "#c8402f", "#2f62a8", 0.815
    rows = [(1, red), (2, red), (3, blue), (5, red), (5, blue), (3, red), (2, blue), (1, blue)]
    for i, (count, c) in enumerate(rows):
        x, side = -0.567 + 0.162 * i, -1 if c == red else 1
        m.rod((x, -side * 0.375, zr), (x, side * 0.41, zr), 0.0075, n=6, mat="metalwork", col=steel)
        m.tube([(x, side * 0.4, zr), (x, side * 0.41, zr), (x, side * 0.49, zr), (x, side * 0.5, zr)], [0.012, 0.0175, 0.0175, 0.012], n=7, mat="gloss", col=BLACK)
        for s in (-1, 1):
            with m.at((x, s * D / 2, zr), (-90 * s, 0, 0)):
                disc(m, 0.018, 0.008, (0, 0, 0), n=8, mat="gloss", col=BLACK)
        for k in range(count):                                 # players
            y = (k - (count - 1) / 2) * (0.53 / max(count, 2.4))
            with m.at((x, y, zr), (0, m.rng.uniform(-14, 14), 0)):
                m.box((0.024, 0.044, 0.052), (0, 0, 0), mat="gloss", col=c, r=0)
                m.box((0.02, 0.034, 0.04), (0, 0, -0.045), mat="gloss", col="#f1ead9", r=0)
                m.box((0.036, 0.037, 0.018), (0, 0, -0.072), mat="gloss", col="#26272b", r=0)
                m.ball(0.0145, (0, 0, 0.038), n=6, rings=4, mat="gloss", col=("#e8b48c", "#8a5a3c", "#c98a60")[(i + k) % 3])
    for s in (-1, 1):                                          # score beads
        m.rod((s * (L / 2 - 0.018), -0.13, top + 0.037), (s * (L / 2 - 0.018), 0.13, top + 0.037), 0.003, n=4, mat="metalwork", col=steel)
        for y in (-0.13, 0.13):
            m.rod((s * (L / 2 - 0.018), y, top + 0.01), (s * (L / 2 - 0.018), y, top + 0.04), 0.004, n=4, mat="metalwork", col=steel)
        for k in range(7):
            m.ball(0.0115, (s * (L / 2 - 0.018), -0.11 + 0.018 * k + (0.07 if k > 3 else 0), top + 0.037), n=6, rings=3, mat="gloss", col=red if s < 0 else blue)
    return m


def skateboard():
    m = model("skateboard_a", "skateboard")
    L, W, nx, ny, z0, t = 0.8, 0.205, 20, 6, 0.095, 0.011

    def deck(i, j, low):
        u, v = i / nx * 2 - 1, j / ny * 2 - 1
        u = lerp(u, math.sin(u * math.pi / 2), 0.7)            # more points near the round ends
        e = max(abs(u) - 0.74, 0) / 0.26                       # round ends that turn up
        half = W / 2 * math.sqrt(max(1 - e**2.4, 0.0)) if e < 1 else 0
        half = max(half, 0.012)
        lift = 0.052 * max((abs(u) - 0.62) / 0.38, 0) ** 1.5
        return (u * L / 2, v * half, z0 + lift + 0.007 * v * v * (1 - e) - (t if low else 0))

    V = [deck(i, j, low) for low in (0, 1) for i in range(nx + 1) for j in range(ny + 1)]
    q, N = ny + 1, (nx + 1) * (ny + 1)
    top = [(i * q + j, (i + 1) * q + j, (i + 1) * q + j + 1, i * q + j + 1) for i in range(nx) for j in range(ny)]
    stripe = {6: OCHRE, 7: CLAY, 8: TEAL}                      # cut-out bands in the grip tape
    for c in (None, *stripe):
        m.add(V, [f for k, f in enumerate(top) if (k // ny if k // ny in stripe else None) == c], "paint", stripe.get(c, "#2f3036"), None, jitter=0)
    m.add(V, [tuple(N + a for a in f[::-1]) for f in top], "paint", "#d9603a", None)
    rim = [(i, 0) for i in range(nx)] + [(nx, j) for j in range(ny)] + [(i, ny) for i in range(nx, 0, -1)] + [(0, j) for j in range(ny, 0, -1)]
    ids = [i * q + j for i, j in rim]
    m.add(V, [(N + a, N + b, b, a) for a, b in zip(ids, ids[1:] + ids[:1])], "paint", "#e0b27e", None)
    for s in (-1, 1):
        x = s * 0.225
        m.box((0.09, 0.055, 0.012), (x, 0, z0 - t - 0.005), mat="metalwork", col="#b9bcc4", r=0.002)
        m.tube([(x, 0, z0 - t - 0.008), (x - s * 0.012, 0, 0.04)], [0.02, 0.013], n=8, mat="metalwork", col="#b9bcc4")
        m.tube([(x - s * 0.012, -0.095, 0.0275), (x - s * 0.012, -0.05, 0.036), (x - s * 0.012, 0.05, 0.036), (x - s * 0.012, 0.095, 0.0275)], [0.006, 0.01, 0.01, 0.006], n=7, mat="metalwork", col="#b9bcc4")
        for y in (-1, 1):
            m.lathe([(0.012, -0.018), (0.024, -0.018), (0.0275, -0.012), (0.0275, 0.012), (0.024, 0.018), (0.012, 0.018), (0.01, 0.012), (0, 0.012)], (x - s * 0.012, y * 0.085, 0.0275), (-90 * y, 0, 0), n=14, mat="paint", col="#f1ead9")
            m.lathe([(0.0095, 0.012), (0.007, 0.0165), (0, 0.017)], (x - s * 0.012, y * 0.085, 0.0275), (-90 * y, 0, 0), n=8, mat="metalwork", col="#8d9096")
        for dx in (-0.025, 0.025):
            for y in (-0.018, 0.018):
                disc(m, 0.0042, 0.0018, (x + dx, y, z0), n=6, mat="metalwork", col="#d3d6dc")
    return m


FILES = {
    "decor/plants/plants_2.glb": lambda: [snake_plant(), rubber_plant(), cactus(), cactus_small(), hanging_fern(), bonsai(), bamboo(), monstera_tall(), fan_palm(),
                                          succulent_bowl(), flower_vase()],
    "decor/rugs/rugs_2.glb": lambda: [round_rug(), jute_rug(), shag_rug(), runner()],
    "decor/wall_art/wall_art_2.glb": lambda: [framed_lines(), framed_moons(), framed_blocks(), neon_bolt(), tapestry()],
    "decor/clocks/clocks_2.glb": lambda: [sunburst_clock(), alarm_clock()],
    "decor/boards/boards_2.glb": lambda: [whiteboard(), whiteboard_stand(), kanban()],
    "decor/books/books_2.glb": lambda: [book_stack_open(), book_row()],
    "decor/boxes_bags/boxes_bags_2.glb": lambda: [cardboard_box(), crate(), tote_bag(), suitcase()],
    "decor/bins/bins_2.glb": lambda: [recycling(), pedal_bin()],
    "decor/machines/machines_2.glb": lambda: [coffee_machine(), water_cooler(), desk_fan(), record_player(), printer_3d(), floor_speaker()],
    "decor/desk_items/desk_items_2.glb": lambda: [monitor_dual(), tablet(), phone(), notebook(), mug_tall(), water_bottle(), power_strip(), rubber_duck(), organizer()],
    "decor/lights/lights_2.glb": lambda: [globe_pendant(), rattan_pendant(), ceiling_panel(), swing_lamp(), string_lights()],
    "decor/shelves/shelves_2.glb": lambda: [ladder_shelf(), trophy_shelf()],
    "decor/soft/soft_2.glb": lambda: [drum_pouf(), lumbar_cushion(), round_cushion(), bean_bag(), floor_cushion()],
    "decor/leisure/leisure_2.glb": lambda: [trophy_cup(), trophy_star(), trophy_rocket(), chess_set(), dartboard(), table_football(), skateboard()],
}


def models():
    return [m for f in FILES.values() for m in f()]
