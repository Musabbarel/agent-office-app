"""Furniture style "soft rounded": cream and blush lacquer, sage boucle, pill and
pebble shapes, thick round legs, cloud cushions and dome lamps. No sharp corners.

13 pieces, two designs (a, b) each. Blender space, metres, front = -Y, origin at
the floor centre (desk lamps: centre of the underside).
The app recolours the slots primary (cream), secondary (blush), accent (boucle).
Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_industrial_loft import PLAN, SEAT, TOP, desk_anchors, fillet, round_rect, shell, slab, spline, surfaces
from furniture_japanese_minimal import book_stack, books, long_table_anchors, round_table_anchors, sofa_anchors, vase
from furniture_retro_seventies import UPRIGHT, closed_spline, fluted, frame_sweep, hoop, soft_front
from kit import Model, mat
from mathutils import Vector

STYLE = "soft_rounded"
MATS = {
    "primary": mat("#fbecd6", None, rough=0.55),
    "secondary": mat("#efb6a4", None, rough=0.5),
    "accent": mat("#e6f0cf", "fabric", 0.14, nrm=1.5),
    "wood": mat("#ffe3bd", "wood", 1.0),
    "shade": mat("#fff0dc", None, rough=0.4, emit="#ffdcae", emit_strength=1.2),
}
CREAM, BLUSH, BOUCLE, BIRCH = "primary", "secondary", "accent", "wood"
PASTEL = ("#e5ab9b", "#a9b892", "#f1e5d4", "#c9b7d1", "#9db7c4", "#e8c98f", "#d98f7c", "#7f9478", "#faf3e6")


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- soft shapes ----------
def blob(m, size, loc, rot=(0, 0, 0), mat=BOUCLE, ex=0.62, ez=0.6, n=24, rings=8, **kw):
    """Puffy pebble (superellipsoid). ex, ez: 1 = ellipse, smaller = fuller corners
    seen from above and from the side."""
    pw = lambda v, e: math.copysign(abs(v) ** e, v)
    a, b, c = (s / 2 for s in size)
    V = [(0, 0, -c)]
    for i in range(1, rings):
        t = math.pi * (i / rings - 0.5)
        q, z = pw(math.cos(t), ez), pw(math.sin(t), ez)
        V += [(a * q * pw(math.cos(u), ex), b * q * pw(math.sin(u), ex), c * z) for u in (2 * math.pi * k / n for k in range(n))]
    V.append((0, 0, c))
    F, top = [], 1 + (rings - 2) * n
    for k in range(n):
        j = (k + 1) % n
        F += [(0, 1 + j, 1 + k), (top + k, top + j, len(V) - 1)]
        for i in range(rings - 2):
            p = 1 + i * n
            F.append((p + k, p + j, p + n + j, p + n + k))
    with m.at(loc, rot):
        m.add(V, F, mat, kw.pop("col", None), **kw)


def sausage(m, path, r, mat=BOUCLE, n=12, **kw):
    """Fat round roll along a path with half-ball ends."""
    P = [Vector(p) for p in path]
    d0, d1 = (P[0] - P[1]).normalized(), (P[-1] - P[-2]).normalized()
    caps = [math.radians(a) for a in (84, 58, 30)]
    pts = [P[0] + d0 * r * math.sin(a) for a in caps] + P + [P[-1] + d1 * r * math.sin(a) for a in caps[::-1]]
    rad = [r * math.cos(a) for a in caps] + [r] * len(P) + [r * math.cos(a) for a in caps[::-1]]
    first = len(m.uv)
    m.tube([p[:] for p in pts], rad, n=n, mat=mat, **kw)
    around = max(1, round(2 * math.pi * r / (m.mats[mat]["tile"] or 1)))       # keep the weave square
    m.uv[first:] = [(u, v * around) for u, v in m.uv[first:]]


def fat_leg(m, x, y, h, r=0.055, r2=0.07, splay=0.0, mat=BLUSH, n=18):
    """Thick round leg with a ball foot; r at the floor, r2 at the top."""
    p = [(0, 0), (r * 0.55, 0.0), (r * 0.88, r * 0.22), (r, r * 0.6), (r2, h), (0, h)]
    dx, dy = (splay if x > 0 else -splay), (splay if y > 0 else -splay)
    M = [(q * 1.0, z) for q, z in p]
    V, F = [], []
    for q, z in M[1:-1]:
        k = 1 - z / h
        V += [(x + dx * k + q * math.cos(2 * math.pi * i / n), y + dy * k + q * math.sin(2 * math.pi * i / n), z) for i in range(n)]
    for j in range(len(M) - 3):
        F += [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for i in range(n)]
    F.append(tuple(range(n))[::-1])
    m.add(V, F, mat, grain=2)


def pebble(w, d, e=0.7, n=48, lean=0.0):
    """Superellipse outline; lean makes one end fatter."""
    pw = lambda v, q: math.copysign(abs(v) ** q, v)
    out = []
    for k in range(n):
        t = 2 * math.pi * k / n
        x = pw(math.cos(t), e)
        out.append((w / 2 * x, d / 2 * pw(math.sin(t), e) * (1 + lean * x)))
    return out


def soft_slab(m, outline, z, t, mat=CREAM, seg=4, **kw):
    """Top with a fully round edge; z is its upper face."""
    slab(m, outline, z, t, mat, r=t * 0.46, seg=seg, **kw)


def knob(m, loc, r=0.02, mat=BLUSH):
    x, y, z = loc
    m.ball(r, (x, y - r * 0.6, z), n=12, rings=8, mat=mat)


def drawer_pod(m, w, d, h, loc, mat=CREAM, n=1, knobs=BLUSH):
    """Hanging drawer box with very round corners; loc is its centre."""
    x, y, z = loc
    slab(m, [(x + a, y + b) for a, b in round_rect(w, d, 0.09, 5)], z + h / 2, h, mat, r=0.03, seg=3)
    for i in range(n):
        knob(m, (x + (i - (n - 1) / 2) * w * 0.4, y - d / 2, z), 0.021, knobs)


# ---------- desks ----------
def desk_a():
    """Pebble top on four fat splayed legs with one round drawer pod."""
    m = model("desk_a")
    soft_slab(m, pebble(1.92, 0.94, 0.5, 56), TOP, 0.06)
    for sx in (-1, 1):
        for sy in (-1, 1):
            fat_leg(m, sx * 0.71, sy * 0.28, 0.70, 0.045, 0.075, 0.05)
    drawer_pod(m, 0.4, 0.46, 0.12, (0.42, -0.06, 0.64))
    sausage(m, [(-0.62, 0.3, 0.6), (0.62, 0.3, 0.6)], 0.045, BOUCLE)
    desk_anchors(m, -0.47, spots=((-0.7, -0.18), (0.7, -0.18), (-0.7, 0.18), (0.7, 0.18), (-0.44, 0.05), (0.44, 0.05)))
    return m


def desk_b():
    """Bean-shaped birch top on a fluted drum and two round columns."""
    m = model("desk_b")
    bean = closed_spline([(0, -0.40), (0.38, -0.46), (0.72, -0.49), (0.96, -0.32), (0.98, 0.04), (0.76, 0.36), (0.36, 0.44), (-0.05, 0.43), (-0.42, 0.45), (-0.8, 0.39), (-0.99, 0.08), (-0.95, -0.3), (-0.7, -0.48), (-0.36, -0.45)], 4)
    soft_slab(m, bean, TOP, 0.055, BIRCH, grain=0)
    fluted(m, pebble(0.5, 0.66, 0.8, 48), 0.03, 0.70, 18, 0.026, 3, CREAM, loc=(-0.62, -0.02, 0))
    slab(m, [(x - 0.62, y - 0.02) for x, y in pebble(0.46, 0.62, 0.8, 28)], 0.032, 0.032, CREAM, r=0, seg=1)
    for x, y in ((0.7, -0.2), (0.62, 0.2)):
        m.lathe([(0, 0), (0.085, 0), (0.105, 0.012), (0.112, 0.04), (0.112, 0.70), (0, 0.70)], (x, y, 0), n=24, mat=BLUSH)
    desk_anchors(m, -0.40, spots=((-0.72, -0.24), (0.72, -0.24), (-0.68, 0.18), (0.68, 0.18), (-0.42, 0.03), (0.42, 0.03)))
    return m


def desk_lead_a():
    """Large pebble on two doughnut legs, hugged by a boucle screen."""
    m = model("desk_lead_a")
    soft_slab(m, pebble(2.36, 1.12, 0.52, 60), TOP, 0.07)
    for s in (-1, 1):
        hoop(m, 0.78, 0.69, 0.33, 0.15, 0.115, (s * 0.76, 0.0, 0.345), (0, 0, 90), BLUSH, n=6, b=0.045)
        drawer_pod(m, 0.36, 0.44, 0.12, (s * 0.5, -0.08, 0.625))
    arc = [(1.0 * math.sin(a), 0.32 + 0.19 * math.cos(a)) for a in (math.radians(v) for v in range(-100, 101, 10))]
    with m.at(rot=PLAN):
        shell(m, arc, 0.26, 0.07, BOUCLE, e=0.033, cr=0.095, nu=1, shift=lambda s: 0.87)
    desk_anchors(m, -0.56, back=0.2, spots=((-0.85, -0.25), (0.85, -0.25), (-0.8, 0.12), (0.8, 0.12), (-0.55, 0.0), (0.55, 0.0), (-0.5, 0.3), (0.5, 0.3)))
    return m


def desk_lead_b():
    """Pill-shaped top on two towers of stacked pebble drawers."""
    m = model("desk_lead_b")
    soft_slab(m, round_rect(2.4, 1.04, 0.5, 11), TOP, 0.07, BIRCH, grain=0)
    for s in (-1, 1):
        x = s * 0.76
        for i in range(3):
            z = 0.03 + i * 0.218
            o = [(x + a, b) for a, b in pebble(0.56, 0.78, 0.6, 32)]
            slab(m, o, z + 0.22, 0.22, CREAM if i != 1 else BLUSH, r=0.06, seg=2)
            knob(m, (x, -0.39, z + 0.112), 0.024, BLUSH if i != 1 else CREAM)
        m.cyl(0.2, 0.035, (x, 0, 0.0175), n=24, mat=CREAM)
    arc = [(0.56 * (k / 5 - 1), 0.24 + 0.05 * (1 - (k / 5 - 1) ** 2)) for k in range(11)]
    with m.at(rot=PLAN):
        shell(m, arc, 0.38, 0.05, CREAM, e=0.022, cr=0.02, nu=1, shift=lambda s: 0.49)
    desk_anchors(m, -0.52, back=0.2, spots=((-0.85, -0.22), (0.85, -0.22), (-0.85, 0.18), (0.85, 0.18), (-0.55, -0.02), (0.55, -0.02), (-0.5, 0.33), (0.5, 0.33)))
    return m


# ---------- chairs ----------
def pill_star(m, top, arms=5, reach=0.27, mat=BLUSH):
    """Swivel base with plump arms on ball castors."""
    for i in range(arms):
        with m.at(rot=(0, 0, 90 + 360 / arms * i)):
            m.tube([(0, 0, 0.1), (0, -0.06, 0.1), (0, -reach + 0.02, 0.072), (0, -reach - 0.012, 0.066), (0, -reach - 0.028, 0.06)], [0.032, 0.032, 0.024, 0.02, 0.008], n=10, mat=mat)
            m.ball(0.031, (0, -reach + 0.005, 0.031), n=10, rings=6, mat=CREAM)
    m.lathe([(0, 0.07), (0.045, 0.07), (0.058, 0.09), (0.05, 0.13), (0.034, 0.16), (0.032, top), (0, top)], n=16, mat=mat)


def hug(m, r, a0, a1, low, high, z0, t=0.09, e=0.042, mat=BOUCLE, cr=0.09, depth=1.0, y=0.0, step=14, power=1.5):
    """Round upholstered back whose height falls from the middle to the ends."""
    n = round((a1 - a0) / step)
    A = [math.radians(a0 + (a1 - a0) * k / n) for k in range(n + 1)]
    arc = [(r * math.cos(a), y + depth * r * math.sin(a)) for a in A]
    h = lambda s: low + (high - low) * max(0, math.sin(math.pi * s)) ** power
    with m.at(rot=PLAN):
        shell(m, arc, high, t, mat, e=e, cr=cr, nu=2, width=h, shift=lambda s: z0 + h(s) / 2)


def office_chair_a():
    """Pebble seat, hugging oval back and little pill arms."""
    m = model("office_chair_a")
    pill_star(m, 0.36)
    m.cyl(0.13, 0.03, (0, 0, 0.352), n=20, bev=0.012, mat=BLUSH)
    blob(m, (0.55, 0.54, 0.12), (0, -0.01, 0.40), ex=0.72, ez=0.55)
    hug(m, 0.36, 48, 132, 0.40, 0.42, 0.55, t=0.1, e=0.045, cr=0.15, y=-0.07, step=9)
    sausage(m, fillet([(0, 0.1, 0.355), (0, 0.345, 0.37), (0, 0.345, 0.68)], 0.1, 4), 0.026, BLUSH, n=10)
    for s in (-1, 1):
        m.tube(fillet([(s * 0.12, 0.02, 0.35), (s * 0.325, 0.02, 0.36), (s * 0.325, 0.02, 0.64)], 0.08, 4), 0.018, n=10, mat=BLUSH)
        sausage(m, [(s * 0.325, -0.09, 0.652), (s * 0.325, 0.12, 0.652)], 0.029, BLUSH, n=10)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def office_chair_b():
    """Swivelling tub: one round wall rising to the back around a puffy seat."""
    m = model("office_chair_b")
    pill_star(m, 0.31)
    m.lathe([(0, 0.29), (0.16, 0.29), (0.26, 0.315), (0.30, 0.36), (0.30, 0.385), (0, 0.385)], n=28, mat=CREAM)
    m.lathe([(0, 0.37), (0.24, 0.37), (0.285, 0.385), (0.30, 0.41), (0.285, 0.44), (0.22, 0.457), (0, 0.461)], (0, -0.02, 0), n=28, mat=BOUCLE)
    hug(m, 0.315, -22, 202, 0.24, 0.5, 0.33, t=0.075, e=0.035, cr=0.08, step=16)
    m.anchor("seat_anchor", (0, -0.06, SEAT))
    return m


def meeting_chair_a():
    """Four fat legs, pebble seat, floating oval back on two pins."""
    m = model("meeting_chair_a")
    for sx in (-1, 1):
        for sy in (-1, 1):
            fat_leg(m, sx * 0.17, sy * 0.16, 0.385, 0.03, 0.045, 0.045, CREAM, n=14)
        m.tube(spline([(sx * 0.12, 0.17, 0.36), (sx * 0.12, 0.24, 0.42), (sx * 0.12, 0.275, 0.58), (sx * 0.12, 0.285, 0.70)], 3), 0.02, n=10, mat=CREAM)
    slab(m, pebble(0.46, 0.44, 0.75, 28), 0.40, 0.045, CREAM, r=0.018, seg=2)
    blob(m, (0.52, 0.5, 0.1), (0, -0.01, 0.41), ex=0.75, ez=0.55)
    hug(m, 0.42, 55, 125, 0.24, 0.25, 0.60, t=0.075, e=0.034, cr=0.085, y=-0.155, step=9)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Blush bucket with a round rim on a cone foot, boucle seat."""
    m = model("meeting_chair_b")
    m.lathe([(0, 0), (0.2, 0), (0.222, 0.01), (0.225, 0.03), (0.2, 0.055), (0.12, 0.12), (0.075, 0.2), (0.075, 0.27), (0.12, 0.33), (0.22, 0.365), (0.268, 0.395), (0, 0.41)], n=28, mat=CREAM)
    m.lathe([(0, 0.395), (0.2, 0.395), (0.25, 0.405), (0.26, 0.425), (0.24, 0.448), (0.17, 0.459), (0, 0.461)], (0, -0.01, 0), n=26, mat=BOUCLE)
    hug(m, 0.275, 2, 178, 0.13, 0.40, 0.375, t=0.05, e=0.024, mat=BLUSH, cr=0.04, step=11, power=1.2)
    m.anchor("seat_anchor", (0, -0.04, SEAT))
    return m


# ---------- soft seating ----------
def sofa_a():
    """Cloud sofa: big puffs heaped on a low round base."""
    m = model("sofa_a")
    for x in (-0.85, 0, 0.85):
        for y in (-0.24, 0.24):
            m.ball(0.05, (x, y, 0.045), n=12, rings=6, mat=CREAM, scale=(1.3, 1.3, 0.9))
    blob(m, (2.26, 0.92, 0.26), (0, 0, 0.19), ex=0.35, ez=0.5, n=40)
    seats = (-0.66, 0, 0.66)
    for i, x in enumerate(seats):
        blob(m, (0.72, 0.76, 0.24), (x, -0.085, 0.34), ex=0.55, ez=0.52, n=28)
        blob(m, (0.7, 0.36, 0.5), (x, 0.28, (0.58, 0.62, 0.58)[i]), (-8, 0, (4, 0, -4)[i]), ex=0.75, ez=0.72, n=24)
    for s in (-1, 1):
        blob(m, (0.34, 0.78, 0.36), (s * 1.04, -0.03, 0.42), (0, s * 6, 0), ex=0.7, ez=0.72)
        blob(m, (0.4, 0.38, 0.38), (s * 0.95, 0.29, 0.55), ex=0.85, ez=0.8, n=18)
    blob(m, (0.36, 0.17, 0.34), (-0.62, 0.0, 0.60), (-22, 0, 10), BLUSH, ex=0.7, ez=0.7, n=20)
    blob(m, (0.3, 0.17, 0.3), (0.72, 0.0, 0.58), (-24, 0, -14), CREAM, ex=1, ez=0.95, n=20)
    sofa_anchors(m, seats, -0.18)
    return m


def sofa_b():
    """Sausage sofa: one long bent roll as back and arms, seat pads on a pill base."""
    m = model("sofa_b")
    for x in (-0.8, 0, 0.8):
        for y in (-0.22, 0.24):
            fat_leg(m, x, y, 0.13, 0.045, 0.055, mat=BLUSH, n=14)
    slab(m, round_rect(2.16, 0.84, 0.36, 7), 0.29, 0.17, BLUSH, r=0.06, seg=3)
    path = fillet([(-1.0, -0.22, 0), (-1.0, 0.27, 0), (1.0, 0.27, 0), (1.0, -0.22, 0)], 0.34, 7)
    n = len(path) - 1
    lift = lambda k: 0.5 + 0.14 * math.sin(math.pi * k / n) ** 0.6
    sausage(m, [(x, y, lift(k) - 0.09) for k, (x, y, _) in enumerate(path)], 0.165, n=14)
    sausage(m, [(x * 0.985, y - 0.01, lift(k) + 0.1) for k, (x, y, _) in enumerate(path) if 5 <= k <= n - 5], 0.125, n=14)
    seats = (-0.6, 0, 0.6)
    for x in seats:
        blob(m, (0.62, 0.72, 0.22), (x, -0.1, 0.35), ex=0.4, ez=0.45, n=28)
    m.ball(0.12, (0.66, 0.02, 0.57), n=18, rings=10, mat=CREAM)
    sofa_anchors(m, seats, -0.17)
    return m


def armchair_a():
    """Bent roll around a round seat, on ball feet."""
    m = model("armchair_a")
    for k in range(4):
        a = math.radians(45 + 90 * k)
        m.ball(0.055, (0.24 * math.cos(a), 0.24 * math.sin(a), 0.055), n=14, rings=8, mat=BLUSH)
    m.lathe([(0, 0.08), (0.24, 0.08), (0.32, 0.1), (0.36, 0.15), (0.36, 0.22), (0.33, 0.27), (0, 0.28)], n=30, mat=BLUSH)
    blob(m, (0.66, 0.68, 0.22), (0, -0.05, 0.35), ex=0.85, ez=0.5, n=28)
    A = [math.radians(v) for v in range(-28, 209, 14)]
    ring = [(0.335 * math.cos(a), 0.02 + 0.32 * math.sin(a), 0.44 + 0.12 * max(0, math.sin(a))) for a in A]
    sausage(m, ring, 0.125, n=14)
    sausage(m, [(x * 0.97, y, z + 0.17) for x, y, z in ring[4:-4]], 0.1, n=12)
    m.anchor("seat_anchor", (0, -0.12, SEAT))
    return m


def armchair_b():
    """Teddy chair: one big round back, ear arms and stub legs."""
    m = model("armchair_b")
    for sx in (-1, 1):
        for y in (-0.24, 0.24):
            fat_leg(m, sx * 0.23, y, 0.17, 0.045, 0.055, 0.025, CREAM, n=14)
    blob(m, (0.76, 0.74, 0.32), (0, -0.02, 0.30), ex=0.65, ez=0.5, n=28)
    blob(m, (0.6, 0.6, 0.12), (0, -0.06, 0.40), ex=0.75, ez=0.6, n=24)
    blob(m, (0.82, 0.28, 0.62), (0, 0.27, 0.62), (-12, 0, 0), ex=0.75, ez=0.78, n=28, rings=10)
    for s in (-1, 1):
        blob(m, (0.2, 0.6, 0.26), (s * 0.345, -0.05, 0.5), (0, s * 10, -s * 4), ex=0.8, ez=0.8, n=20)
    blob(m, (0.4, 0.15, 0.24), (0, 0.09, 0.57), (-16, 0, 0), BLUSH, ex=0.8, ez=0.75, n=20)
    m.anchor("seat_anchor", (0, -0.13, SEAT))
    return m


# ---------- tables ----------
def meeting_table_a():
    """Long pebble top on two fat hourglass columns."""
    m = model("meeting_table_a")
    soft_slab(m, pebble(2.8, 1.24, 0.55, 64), TOP, 0.07)
    for s in (-1, 1):
        m.lathe([(0, 0), (0.28, 0), (0.315, 0.015), (0.325, 0.05), (0.30, 0.1), (0.22, 0.2), (0.18, 0.32), (0.18, 0.4), (0.22, 0.52), (0.31, 0.63), (0.36, 0.685), (0, 0.69)], (s * 0.7, 0, 0), n=36, mat=BLUSH)
    long_table_anchors(m, 2.8, 1.24, (-0.8, 0, 0.8), inset=0.22)
    return m


def meeting_table_b():
    """Round birch top on a cluster of fat columns."""
    m = model("meeting_table_b")
    soft_slab(m, pebble(1.64, 1.64, 1.0, 52), TOP, 0.065, BIRCH)
    for k in range(4):
        a = math.radians(45 + 90 * k)
        m.lathe([(0, 0), (0.11, 0), (0.135, 0.014), (0.145, 0.045), (0.145, 0.695), (0, 0.695)], (0.235 * math.cos(a), 0.235 * math.sin(a), 0), n=26, mat=BLUSH if k % 2 else CREAM)
    round_table_anchors(m, 0.82)
    return m


def coffee_table_a():
    """Two overlapping pebbles at different heights."""
    m = model("coffee_table_a")
    with m.at((-0.2, 0.06, 0)):
        soft_slab(m, pebble(0.86, 0.66, 0.85, 40, 0.12), 0.40, 0.06)
        for k in range(3):
            a = math.radians(30 + 120 * k)
            fat_leg(m, 0.24 * math.cos(a), 0.18 * math.sin(a), 0.35, 0.05, 0.06, n=16, mat=CREAM)
    with m.at((0.36, -0.12, 0), (0, 0, 25)):
        soft_slab(m, pebble(0.62, 0.5, 0.88, 36, -0.12), 0.30, 0.055, BLUSH)
        for k in range(3):
            a = math.radians(90 + 120 * k)
            fat_leg(m, 0.15 * math.cos(a), 0.12 * math.sin(a), 0.255, 0.045, 0.055, n=16, mat=BLUSH)
    surfaces(m, [(-0.4, 0.0, 0.40), (-0.18, 0.22, 0.40), (-0.16, -0.08, 0.40), (0.42, -0.14, 0.30), (0.42, 0.02, 0.30)])
    return m


def coffee_table_b():
    """Thick birch disc resting on three balls."""
    m = model("coffee_table_b")
    z = 0.36
    soft_slab(m, pebble(0.96, 0.96, 1.0, 44), z, 0.08, BIRCH)
    for k in range(3):
        a = math.radians(-90 + 120 * k)
        m.ball(0.15, (0.23 * math.cos(a), 0.23 * math.sin(a), 0.15), n=22, rings=12, mat=BLUSH)
    surfaces(m, [(-0.22, -0.14, z), (0.22, -0.1, z), (0.0, 0.24, z), (0, 0, z), (-0.26, 0.14, z)])
    return m


def side_table_a():
    """Pebble top on a fat cone."""
    m = model("side_table_a")
    z = 0.54
    soft_slab(m, pebble(0.5, 0.44, 0.9, 36), z, 0.05)
    m.lathe([(0, 0), (0.13, 0), (0.155, 0.012), (0.16, 0.04), (0.14, 0.12), (0.075, 0.4), (0.075, 0.45), (0.1, 0.495), (0, 0.5)], n=26, mat=BLUSH)
    surfaces(m, [(0, 0, z), (-0.1, -0.07, z), (0.11, 0.05, z)])
    return m


def side_table_b():
    """Fluted drum stool-table with a soft lid."""
    m = model("side_table_b")
    z = 0.47
    fluted(m, pebble(0.36, 0.36, 1.0, 48), 0.025, z - 0.045, 14, 0.026, 4, BLUSH)
    m.cyl(0.17, 0.03, (0, 0, 0.015), n=24, bev=0.008, mat=BLUSH)
    soft_slab(m, pebble(0.45, 0.45, 1.0, 32), z, 0.055)
    surfaces(m, [(0, 0, z), (-0.09, -0.07, z), (0.1, 0.05, z)])
    return m


# ---------- storage ----------
def arch(w, h, r=0.09):
    """inset(o) -> outline of an arch with a half-round top and soft lower corners."""
    def inset(o):
        a, q, c = w / 2 - o, max(r - o, 0.01), h - w / 2
        low = [(sx * (a - q) + q * math.cos(t), o + q + q * math.sin(t)) for sx, base in ((-1, 180), (1, 270)) for t in (math.radians(base + 22.5 * k) for k in range(5))]
        return low + [(a * math.cos(math.pi * k / 18), c + a * math.sin(math.pi * k / 18)) for k in range(19)]
    return inset


def bookshelf_a():
    """Arched bookcase filled with books and little objects."""
    m = model("bookshelf_a")
    W, H, D, t, z0 = 1.24, 1.92, 0.36, 0.055, 0.05
    shape = arch(W, H)
    frame_sweep(m, shape, D, t, (0, 0, z0), mat=CREAM, b=0.02)
    m.prism(shape(t * 0.5), 0.014, (0, D / 2 - 0.02, z0), UPRIGHT, mat=BLUSH, r=0)
    for sx in (-1, 1):
        for y in (-0.1, 0.1):
            m.cyl(0.045, z0 + 0.012, (sx * 0.46, y, z0 / 2 + 0.006), n=16, bev=0.014, mat=BLUSH)
    levels = [z0 + t, 0.50, 0.90, 1.29]
    iw = W - 2 * t
    for z in levels[1:]:
        m.box((iw + 0.02, D - 0.05, 0.036), (0, 0, z - 0.018), mat=CREAM, r=0.012, seg=2)
    y, dp, a = -0.13, 0.24, iw / 2 - 0.03
    books(m, -a + 0.05, 0.12, y, levels[0], 0.36, dp, PASTEL, True)
    m.box((0.36, 0.26, 0.2), (0.34, 0, levels[0] + 0.1), mat="paint", col="#d98f7c", r=0.035, seg=2)
    m.box((0.37, 0.27, 0.05), (0.34, 0, levels[0] + 0.215), mat="paint", col="#e8b7a8", r=0.022, seg=2)
    books(m, -a, -0.14, y, levels[1], 0.33, dp, PASTEL)
    vase(m, (0.0, 0, levels[1]), 0.24, "#faf3e6", prof=((0.6, 0), (1.0, 0.2), (1.05, 0.45), (0.4, 0.7), (0.3, 0.85), (0.4, 1.0)))
    books(m, 0.14, a, y, levels[1], 0.31, dp, PASTEL, True)
    top = book_stack(m, -0.38, y, levels[2], 3, 0.24)
    m.ball(0.05, (-0.38, -0.04, top + 0.047), n=14, rings=8, mat="paint", col="#e8c98f")
    books(m, -0.2, 0.28, y, levels[2], 0.32, dp, PASTEL, True)
    vase(m, (0.43, 0, levels[2]), 0.2, "#9db7c4", prof=((0.7, 0), (1.1, 0.25), (1.1, 0.55), (0.6, 0.85), (0.6, 1.0)))
    books(m, -0.3, 0.12, y, levels[3], 0.32, dp, PASTEL, True)
    surfaces(m, [(0.3, -0.02, levels[3])])       # the arch itself carries nothing
    return m


def bookshelf_b():
    """Open stack of pill-shaped rings, mostly free."""
    m = model("bookshelf_b")
    h, D, t = 0.43, 0.34, 0.045
    rows = [(1.5, 0.0, CREAM), (1.3, 0.06, BLUSH), (1.42, -0.03, CREAM), (1.12, 0.05, BLUSH)]
    spots = []
    for i, (w, x, c) in enumerate(rows):
        z = i * (h - 0.004)
        hoop(m, w, h, 0.2, D, t, (x, 0, z + h / 2), mat=c, n=7, b=0.018)
        q = w / 2 - 0.24
        spots.append([(x + k * q, 0, z + t) for k in (-1, 0, 1)])
    top = 4 * h - 0.012
    books(m, -0.52, -0.08, -0.12, spots[0][0][2], 0.32, 0.23, PASTEL, True)
    vase(m, (0.48, 0, spots[1][0][2]), 0.24, "#a9b892", prof=((0.6, 0), (1.0, 0.2), (1.05, 0.45), (0.4, 0.7), (0.3, 0.85), (0.4, 1.0)))
    z = book_stack(m, -0.42, -0.09, spots[2][0][2], 3, 0.24)
    m.ball(0.05, (-0.42, -0.01, z + 0.047), n=14, rings=8, mat="paint", col="#e8c98f")
    free = [spots[0][1], spots[0][2], spots[1][0], spots[1][1], spots[2][1], spots[2][2], *spots[3], (-0.25, 0, top), (0.05, 0, top), (0.35, 0, top)]
    surfaces(m, [(x + (0.12 if k == 0 else 0), y, z) for k, (x, y, z) in enumerate(free)])
    return m


def cabinet_a():
    """Pill-shaped sideboard with round-cornered doors on four stub legs."""
    m = model("cabinet_a")
    W, D, z0, z1 = 1.7, 0.46, 0.17, 0.76
    h, zc = z1 - z0, (z0 + z1) / 2
    m.prism(round_rect(W, h, 0.2, 8), D, (0, D / 2, zc), UPRIGHT, mat=CREAM, r=0.035, seg=3)
    f = -D / 2 + 0.006
    soft_front(m, 0.44, h - 0.11, (0, f, zc), 0.024, 0.09, BLUSH)
    for s in (-1, 1):
        x0, x1, hh, r = 0.235, W / 2 - 0.055, (h - 0.11) / 2, 0.15
        door = fillet([(x0, -hh), (x1, -hh), (x1, hh), (x0, hh)], r, 6, closed=True)
        # inner corners stay tighter than the ones that follow the body
        inner = fillet([(x0, -hh), (x1, -hh), (x1, hh), (x0, hh)], 0.06, 6, closed=True)
        outline = [q if q[0] > (x0 + x1) / 2 else p for p, q in zip(inner, door)]
        m.prism([(s * x, z) for x, z in outline], 0.024, (0, f, zc), UPRIGHT, mat=BLUSH, r=0.008, seg=2)
        knob(m, (s * 0.29, f - 0.024, zc), 0.024, CREAM)
        for y in (-0.13, 0.13):
            fat_leg(m, s * 0.56, y, z0 + 0.02, 0.04, 0.052, 0.02, BLUSH, n=16)
    knob(m, (0.15, f - 0.024, zc), 0.024, CREAM)
    surfaces(m, [(x, 0, z1) for x in (-0.56, -0.28, 0, 0.28, 0.56)])
    return m


def cabinet_b():
    """Tall oval cabinet with a fluted wall and a pillow-soft lid."""
    m = model("cabinet_b")
    W, D, H = 0.98, 0.5, 1.14
    body = round_rect(W - 0.05, D - 0.05, 0.22, 8)
    fluted(m, body, 0.09, H - 0.05, 36, 0.016, 3, CREAM)
    soft_slab(m, round_rect(W + 0.01, D + 0.01, 0.25, 9), H, 0.065, BLUSH)
    slab(m, round_rect(W + 0.0, D + 0.0, 0.245, 8), 0.125, 0.06, BLUSH, r=0.025, seg=2)
    # door seam and long pill grips
    m.box((0.01, 0.02, H - 0.2), (0, -D / 2 + 0.014, 0.6), mat=BLUSH, r=0.004)
    for s in (-1, 1):
        sausage(m, [(s * 0.05, -D / 2 - 0.012, 0.56), (s * 0.05, -D / 2 - 0.012, 0.76)], 0.016, BLUSH, n=10)
        for y in (-0.12, 0.12):
            m.ball(0.05, (s * 0.32, y, 0.05), n=14, rings=8, mat=CREAM)
    surfaces(m, [(-0.3, 0, H), (0, 0, H), (0.3, 0, H)])
    return m


# ---------- lamps ----------
def soft_dome(m, r, h, loc, rot=(0, 0, 0), mat=BLUSH, n=30):
    """Thick round shade, open below; loc is the middle of the opening."""
    out = [(r * math.cos(a), h * math.sin(a)) for a in (math.radians(v) for v in (6, 22, 40, 58, 75))]
    ins = [(x * 0.88, z * 0.86) for x, z in out[::-1]]
    m.lathe([(0, h * 0.86), *ins, (r * 0.89, -0.004), (r * 0.945, -0.012), (r, -0.002), *out, (0, h)], loc, rot, n=n, mat=mat)


def floor_lamp_a():
    """Fat arched tube with a dome shade."""
    m = model("floor_lamp_a")
    x = -0.3
    m.lathe([(0, 0), (0.16, 0), (0.185, 0.012), (0.19, 0.035), (0.175, 0.06), (0.1, 0.075), (0, 0.078)], (x, 0, 0), n=30, mat=CREAM)
    path = fillet([(x, 0, 0.07), (x, 0, 1.62), (0.2, 0, 1.62), (0.2, 0, 1.45)], 0.25, 8)
    m.tube(path, 0.024, n=12, mat=CREAM)
    soft_dome(m, 0.2, 0.19, (0.2, 0, 1.27))
    m.ball(0.036, (0.2, 0, 1.462), n=14, rings=8, mat=CREAM)
    m.ball(0.085, (0.2, 0, 1.31), n=18, rings=10, mat="shade", jitter=0)
    m.anchor("light_anchor", (0.2, 0, 1.26))
    return m


def floor_lamp_b():
    """Totem of pebbles with a glowing globe on top."""
    m = model("floor_lamp_b")
    z = 0.0
    for w, h, c in ((0.36, 0.16, BLUSH), (0.24, 0.24, CREAM), (0.3, 0.14, BLUSH), (0.17, 0.42, CREAM), (0.24, 0.12, BLUSH)):
        blob(m, (w, w, h), (0, 0, z + h / 2), mat=c, ex=1, ez=0.6, n=22, rings=8)
        z += h - 0.006
    m.ball(0.19, (0, 0, z + 0.175), n=26, rings=14, mat="shade", jitter=0)
    m.anchor("light_anchor", (0, 0, z + 0.175))
    return m


def desk_lamp_a():
    """Small dome bowing over a pebble foot."""
    m = model("desk_lamp_a", ("desk",))
    m.lathe([(0, 0), (0.075, 0), (0.09, 0.008), (0.092, 0.022), (0.08, 0.036), (0, 0.042)], (0, 0.04, 0), n=26, mat=CREAM)
    m.tube(spline([(0, 0.05, 0.03), (0, 0.075, 0.16), (0, 0.055, 0.29), (0, -0.01, 0.345), (0, -0.05, 0.325)], 4), 0.014, n=10, mat=CREAM)
    with m.at((0, -0.06, 0.24), (-14, 0, 0)):
        soft_dome(m, 0.11, 0.105, (0, 0, 0), n=26)
        m.ball(0.04, (0, 0, 0.02), n=14, rings=8, mat="shade", jitter=0)
        m.anchor("light_anchor", (0, 0, -0.01))
    return m


def desk_lamp_b():
    """Glowing pebble cradled in a doughnut."""
    m = model("desk_lamp_b", ("desk",))
    ring = [(0.062 * math.cos(2 * math.pi * k / 24), 0.062 * math.sin(2 * math.pi * k / 24), 0.032) for k in range(24)]
    m.tube(ring, 0.032, n=12, mat=BLUSH, closed=True)
    blob(m, (0.21, 0.19, 0.16), (0, 0, 0.125), mat="shade", ex=0.95, ez=0.85, n=26, rings=12, jitter=0)
    m.ball(0.012, (0, -0.094, 0.03), n=10, rings=6, mat=CREAM)
    m.anchor("light_anchor", (0, 0, 0.125))
    return m


PIECES = (desk_a, desk_b, desk_lead_a, desk_lead_b, office_chair_a, office_chair_b, meeting_table_a, meeting_table_b,
          meeting_chair_a, meeting_chair_b, sofa_a, sofa_b, armchair_a, armchair_b, coffee_table_a, coffee_table_b,
          bookshelf_a, bookshelf_b, cabinet_a, cabinet_b, floor_lamp_a, floor_lamp_b, desk_lamp_a, desk_lamp_b,
          side_table_a, side_table_b)


def models():
    return [f() for f in PIECES]


FILES = {"furniture/soft_rounded/soft_rounded.glb": models}
