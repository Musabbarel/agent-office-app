"""Furniture style "rustic wood": chunky honey pine beams, live-edge slabs,
logs and barrels, wrought iron straps, linen and wool plaid cushions.

13 pieces, two designs (a, b) each. Blender space, metres, front = -Y, origin at
the floor centre (desk lamps: centre of the underside).
The app recolours the slots primary (pine), secondary (iron), accent (linen);
bark, plaid and straw are vertex tints on top of them.
Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_industrial_loft import (AXIS, SEAT, TOP, bar, bolt, book_row, book_stack, circle, desk_anchors,
                                       fillet, pad, ring, round_rect, shell, spline, surfaces, turned)
from furniture_dark_executive import round_pad
from kit import Model, lin, mat
from mathutils import Vector

STYLE = "rustic_wood"
MATS = {
    "primary": mat("#cf9355", "wood", 1.0),
    "secondary": mat("#33302e", "metal", 1.0, metal=0.55),
    "accent": mat("#f0dcb6", "fabric", 0.28),
    "shade": mat("#ecd5ac", "fabric", 0.2, emit="#ffbe78", emit_strength=0.85),
}
PINE, IRON, LINEN = "primary", "secondary", "accent"
BARK, OLD, SAP = "#6f5444", "#b89a80", "#d9c0a4"      # tints on pine: bark, aged, shaded
RED, GREEN, STRAW = "#b2483c", "#5f7a5c", "#cfa76a"   # tints on linen
SIDE = turned((0, 1, 0), (0, 0, 1), (1, 0, 0))         # outline (y, z), extruded along +X
FRONT = (90, 0, 0)                                      # outline (x, z), extruded to the front


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- timber ----------
def beam(m, a, b, w=0.08, d=None, r=0.009, **kw):
    """Hand-planed square timber from a to b."""
    bar(m, a, b, w, d, PINE, r=r, jitter=0.12, **kw)


def board(m, size, loc, rot=(0, 0, 0), r=0.007, **kw):
    m.box(size, loc, rot, mat=PINE, r=r, jitter=0.14, **kw)


def boards(m, w, d, z, t, n, ends=0.0, x=0.0, y=0.0):
    """Plank top along X; z = upper face, ends = width of the breadboard ends."""
    b = d / n
    for i in range(n):
        board(m, (w - 2 * ends - (0.004 if ends else 0), b - 0.004, t), (x, y - d / 2 + b * (i + 0.5), z - t / 2), grain=0)
    for s in (-1, 1) if ends else ():
        board(m, (ends, d + 0.012, t + 0.004), (x + s * (w - ends) / 2, y, z - t / 2), grain=1)
        for k in (-1, 0, 1):
            m.cyl(0.009, 0.004, (x + s * (w - ends) / 2, y + k * d * 0.36, z + 0.002), n=8, bev=0.001, mat=PINE, col=BARK)


def log(m, a, b, r, r2=None, n=9, col=SAP, knots=4):
    """Peeled round log with an uneven surface and pale sawn ends."""
    a, b, r2 = Vector(a), Vector(b), r2 or r
    rad = [(r + (r2 - r) * k / knots) * m.rng.uniform(0.94, 1.06) for k in range(knots + 1)]
    m.tube([a.lerp(b, k / knots)[:] for k in range(knots + 1)], rad, n=n, mat=PINE, col=col, cap=False, jitter=0.1)
    d = (b - a).normalized()
    for p, q, s in ((a, rad[0], -1), (b, rad[-1], 1)):
        rot = [math.degrees(v) for v in (d * s).to_track_quat("Z", "Y").to_euler()]
        m.lathe([(q, -0.0005), (q * 0.86, q * 0.12), (0, q * 0.16)], p, rot, n=n, mat=PINE)


def stump(m, r, z0, z1, loc=(0, 0, 0), n=20, flare=1.12, col=BARK, wob=1.0):
    """Upright trunk section: ridged bark and year rings on the cut face."""
    ph = [m.rng.uniform(0, 6.28) for _ in range(3)]
    q = [1 + wob * (0.035 * math.sin(2 * a + ph[0]) + 0.03 * math.sin(3 * a + ph[1]) + (0.018 if k % 2 else -0.018)) for k, a in ((k, 2 * math.pi * k / n) for k in range(n))]
    rows = [(flare, z0), (1.02, z0 + (z1 - z0) * 0.3), (1.0, z1 - 0.012), (0.965, z1)]
    V = [(r * s * q[k] * math.cos(2 * math.pi * k / n), r * s * q[k] * math.sin(2 * math.pi * k / n), z) for s, z in rows for k in range(n)]
    F = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(3) for k in range(n)]
    with m.at(loc):
        m.add(V, F, PINE, col, grain=2)
        steps = [0.965, 0.88, 0.70, 0.67, 0.48, 0.45, 0.25, 0.22]
        for i, s in enumerate(steps):       # year rings: alternating tints
            e = steps[i + 1] if i + 1 < len(steps) else 0
            ring_v = [(r * t * (1 + (q[k] - 1) * t) * math.cos(2 * math.pi * k / n), r * t * (1 + (q[k] - 1) * t) * math.sin(2 * math.pi * k / n), z1) for t in ((s, e) if e else (s,)) for k in range(n)]
            f = [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)] if e else [tuple(range(n))]
            m.add(ring_v, f, PINE, "#b9966f" if i % 2 == 0 and i else ("#a98a6c" if i == 0 else None), jitter=0.02)


def live_slab(m, L, D, z, t, n=14, amp=0.028):
    """Slab along X with natural bark edges in front and behind; z = upper face."""
    ph = [m.rng.uniform(0, 6.28) for _ in range(4)]
    X = [-L / 2 + L * k / n for k in range(n + 1)]
    f = [-D / 2 + amp * (0.6 * math.sin(3.1 * x + ph[0]) + 0.4 * math.sin(7.3 * x + ph[1])) for x in X]
    b = [D / 2 + amp * (0.6 * math.sin(2.7 * x + ph[2]) + 0.4 * math.sin(8.1 * x + ph[3])) for x in X]
    N = 2 * n + 2
    V = []
    for o, h in ((0.05, z - t), (0.014, z - t * 0.62), (0.0, z - t * 0.35), (0.004, z - 0.007), (0.012, z)):
        e = 0.005 if h == z else 0
        V += [(max(min(x, L / 2 - e), e - L / 2), y + o, h) for x, y in zip(X, f)] + [(max(min(x, L / 2 - e), e - L / 2), y - o, h) for x, y in zip(X[::-1], b[::-1])]
    side, cut = [], []
    for i in range(4):
        for k in range(N):
            j = (k + 1) % N
            q = (i * N + k, i * N + j, (i + 1) * N + j, (i + 1) * N + k)
            (cut if k in (n, N - 1) else side).append(q)
    top = [(4 * N + k, 4 * N + k + 1, 5 * N - 2 - k, 5 * N - 1 - k) for k in range(n)]
    bottom = [(k + 1, k, N - 1 - k, N - 2 - k) for k in range(n)]
    s = len(m.col)
    m.add(V, top + bottom + cut + side, PINE, grain=0)
    c = s + 4 * (len(top) + len(bottom) + len(cut))       # bark on the natural edges
    dark = (0.16, 0.11, 0.085, 1.0)
    for i in range(c, len(m.col)):
        m.col[i] = dark


def barrel(m, r0, r1, h, loc=(0, 0, 0), n=20, hoops=(0.08, 0.3, 0.7, 0.92), a0=0, a1=360, cap=True):
    """Coopered barrel (or part of one, a0..a1 degrees) with iron hoops."""
    R = lambda t: r0 + (r1 - r0) * (1 - (2 * t - 1) ** 2)
    T = (0, 0.12, 0.35, 0.65, 0.88, 1)
    full = a1 - a0 >= 360
    ang = [math.radians(a0 + (a1 - a0) * k / n) for k in range(n + 1)]
    g = 0.10 * (ang[1] - ang[0])
    with m.at(loc):
        for k in range(n):         # each stave has its own shade; narrow dark joints
            a, b = ang[k] + g / 2, ang[k + 1] - g / 2
            V = [(R(t) * math.cos(q), R(t) * math.sin(q), t * h) for t in T for q in (a, b)]
            F = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(5)]
            m.add(V, F, PINE, m.rng.choice((SAP, OLD, "#c4a88c")), jitter=0.1, grain=2)
        V = [((R(t) - 0.004) * math.cos(q), (R(t) - 0.004) * math.sin(q), t * h) for t in T for q in ang]
        w = n + 1
        m.add(V, [(i * w + k, i * w + k + 1, i * w + w + k + 1, i * w + w + k) for i in range(5) for k in range(n)], PINE, "#4a3626")
        for t in hoops:
            d = 0.02 / h
            rows = [(R(t - d) - 0.003, t - d), (R(t - d) + 0.005, t - d), (R(t + d) + 0.005, t + d), (R(t + d) - 0.003, t + d)]
            V = [(r * math.cos(q), r * math.sin(q), s * h) for r, s in rows for q in ang]
            m.add(V, [(i * w + k, i * w + k + 1, i * w + w + k + 1, i * w + w + k) for i in range(3) for k in range(n)], IRON)
        if cap and full:
            m.lathe([(0, h - 0.02), (r0 - 0.018, h - 0.02), (r0 - 0.018, h), (r0 + 0.001, h)], n=n, mat=PINE)


# ---------- iron ----------
def strap(m, size, loc, rot=(0, 0, 0), nails=(), axis="z"):
    """Forged flat iron with round nail heads."""
    m.box(size, loc, rot, mat=IRON, r=0.0025)
    for p in nails:
        nail(m, p, axis)


OUT = {"front": (90, 0, 0), "back": (-90, 0, 0), "right": (0, 90, 0), "left": (0, -90, 0), "z": (0, 0, 0)}


def nail(m, loc, side="z", r=0.01):
    m.lathe([(r, -0.001), (r * 0.75, r * 0.45), (0, r * 0.7)], loc, OUT[side], n=7, mat=IRON)


def ring_pull(m, loc, r=0.03):
    """Iron ring on a round plate, front side."""
    x, y, z = loc
    m.lathe([(0.02, -0.001), (0.017, 0.005), (0.007, 0.007), (0.006, 0.014), (0, 0.016)], loc, FRONT, n=9, mat=IRON)
    m.tube([(x + a, y - 0.013, z - r + 0.004 + b) for a, b in circle(r, 12)], 0.0045, n=5, mat=IRON, closed=True)


# ---------- cloth ----------
class Dyed:
    """Stand-in for a model that tints every face by its local centre: dye(x, y, z)."""

    def __init__(self, m, dye):
        self.m, self.dye = m, dye

    def __getattr__(self, name):
        return getattr(self.m, name)

    def add(self, V, F, *a, **kw):
        self.m.add(V, F, *a, **{**kw, "jitter": 0})
        c = len(self.m.col) - sum(len(f) for f in F)
        for f in F:
            p = [sum(V[i][k] for i in f) / len(f) for k in range(3)]
            t = (*lin(self.dye(*p)), 1.0)
            for _ in f:
                self.m.col[c] = t
                c += 1


def mix(a, b):
    A, B = ([int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in (a, b))
    return "#" + "".join(f"{(x + y) // 2:02x}" for x, y in zip(A, B))


WOOL = ("#ffffff", RED, RED, "#ffffff", GREEN)


def plaid(step, warp=WOOL, weft=WOOL):
    """Woven check of two colour sequences, bands `step` metres wide."""
    return lambda x, y, z: mix(warp[math.floor(x / step + 100.5) % len(warp)], weft[math.floor(y / step + 100.5) % len(weft)])


def cushion(m, w, d, h, loc, rot=(0, 0, 0), check=False, col=None, n=3, step=0.062, **kw):
    """Linen cushion, or a wool plaid one."""
    if check:
        nx, ny = max(3, round(w / step)), max(3, round(d / step))
        r = min(h * 0.4, 0.05)
        pad(Dyed(m, plaid((w - 2 * r) / nx)), (w, d, h), loc, rot, r=r, crown=h * 0.09, grid=(nx, ny), mat=LINEN, **kw)
    else:
        pad(m, (w, d, h), loc, rot, r=min(h * 0.42, 0.055), crown=h * 0.1, grid=(n, n), mat=LINEN, col=col, **kw)


def pillow(m, w, loc, rot, col=None, check=False):
    Model.cushion(Dyed(m, plaid(w / 8)) if check else m, (w, w, 0.13), loc, rot, mat=LINEN, col=col, n=8 if check else 6)


# ---------- desks ----------
def desk_a():
    """Plank top with breadboard ends on two timber X-trestles."""
    m = model("desk_a")
    boards(m, 1.92, 0.94, TOP, 0.052, 4, ends=0.11)
    for s in (-1, 1):
        x = s * 0.72
        for t, o in ((-1, -0.0225), (1, 0.0225)):
            beam(m, (x + o, t * 0.36, 0.06), (x + o, -t * 0.31, 0.66), 0.045, 0.09)
        beam(m, (x, -0.42, 0.035), (x, 0.42, 0.035), 0.1, 0.07)
        beam(m, (x, -0.40, 0.668), (x, 0.40, 0.668), 0.09, 0.06)
        m.cyl(0.03, 0.012, (x + s * 0.051, 0.0225, 0.36), AXIS["x"], n=12, mat=IRON)
        bolt(m, (x + s * 0.06, 0.0225, 0.36), "x", 0.014)
    beam(m, (-0.86, 0.19, 0.53), (0.86, 0.19, 0.53), 0.05, 0.09)
    for s in (-1, 1):           # wedges that lock the stretcher
        board(m, (0.026, 0.03, 0.15), (s * 0.815, 0.19, 0.53), (0, s * 4, 0), r=0.004, col=BARK)
    desk_anchors(m, -0.47, spots=((-0.74, -0.24), (0.74, -0.24), (-0.74, 0.24), (0.74, 0.24), (-0.45, 0.02), (0.45, 0.02)))
    return m


def desk_b():
    """Live-edge slab on a log pair and a small boarded drawer chest."""
    m = model("desk_b")
    live_slab(m, 1.96, 0.98, TOP, 0.065)
    x = 0.74
    for y in (-0.27, 0.27):
        log(m, (x, y, 0.004), (x, y, 0.69), 0.062, 0.056, n=11)
        ring(m, 0.069, 0.014, 0.05, 0.085, IRON, n=14, loc=(x, y, 0))
    log(m, (x, -0.22, 0.2), (x, 0.22, 0.2), 0.036, n=8, knots=2)
    # chest: corner posts, three boarded drawers
    x, w, d = -0.66, 0.46, 0.76
    board(m, (w - 0.03, d - 0.03, 0.56), (x, 0.0, 0.385), col=SAP, grain=1)
    for a in (-1, 1):
        for b in (-1, 1):
            beam(m, (x + a * (w / 2 - 0.02), b * (d / 2 - 0.02), 0.0), (x + a * (w / 2 - 0.02), b * (d / 2 - 0.02), 0.688), 0.065)
        for z in (0.13, 0.64):
            beam(m, (x + a * (w / 2 - 0.012), -0.33, z), (x + a * (w / 2 - 0.012), 0.33, z), 0.03, 0.07, r=0.005)
        beam(m, (x + a * (w / 2 - 0.008), -0.32, 0.18), (x + a * (w / 2 - 0.008), 0.32, 0.59), 0.022, 0.06, r=0.004)
    for i in range(3):
        z = 0.575 - 0.178 * i
        board(m, (w - 0.115, 0.03, 0.168), (x, -d / 2 + 0.005, z), grain=0)
        ring_pull(m, (x, -d / 2 - 0.0095, z + 0.02))
    beam(m, (-0.44, 0.27, 0.63), (0.70, 0.27, 0.63), 0.045, 0.09)
    desk_anchors(m, -0.47, spots=((-0.74, -0.22), (0.74, -0.22), (-0.74, 0.22), (0.74, 0.22), (-0.45, 0.04), (0.45, 0.04)))
    return m


def desk_lead_a():
    """Post-and-beam desk: heavy posts, knee braces, boarded front with a cross."""
    m = model("desk_lead_a")
    W, D = 2.4, 1.1
    boards(m, W, D, TOP, 0.065, 5, ends=0.14)
    for s in (-1, 1):
        for t in (-1, 1):
            x, y = s * 1.02, t * 0.42
            beam(m, (x, y, 0), (x, y, 0.688), 0.13, r=0.014)
            strap(m, (0.138, 0.138, 0.035), (x, y, 0.09))
            beam(m, (x - s * 0.05, y, 0.42), (x - s * 0.24, y, 0.62), 0.05, 0.07)       # knee brace
        beam(m, (s * 1.02, -0.36, 0.63), (s * 1.02, 0.36, 0.63), 0.07, 0.11)
        beam(m, (s * 1.02, -0.36, 0.17), (s * 1.02, 0.36, 0.17), 0.06, 0.09)
        for i in range(4):       # boarded sides
            board(m, (0.026, 0.166, 0.37), (s * 1.02, -0.262 + 0.1745 * i, 0.395), r=0.004)
        # drawer boxes under the top
        x = s * 0.72
        board(m, (0.46, 0.62, 0.125), (x, -0.13, 0.622), col=SAP)
        board(m, (0.43, 0.026, 0.115), (x, -0.448, 0.622), grain=0)
        ring_pull(m, (x, -0.461, 0.64))
        for q in (-0.19, 0.19):
            strap(m, (0.022, 0.008, 0.115), (x + q, -0.463, 0.622), nails=[(x + q, -0.467, 0.59), (x + q, -0.467, 0.655)], axis="front")
    for z in (0.63, 0.17):
        beam(m, (-0.96, 0.43, z), (0.96, 0.43, z), 0.08, 0.1)
    for i in range(9):
        board(m, (0.206, 0.024, 0.37), (-0.836 + 0.209 * i, 0.425, 0.40), r=0.004)
    for s in (-1, 1):            # crosses on the visitor side
        for a in (-1, 1):
            beam(m, (s * 0.48 - a * 0.42, 0.449, 0.225), (s * 0.48 + a * 0.42, 0.449, 0.575), 0.028 if a > 0 else 0.024, 0.07, r=0.004)
    beam(m, (0, 0.449, 0.22), (0, 0.449, 0.58), 0.09, 0.034, r=0.004)
    desk_anchors(m, -D / 2, back=0.24, spots=((-0.95, -0.28), (0.95, -0.28), (-0.95, 0.26), (0.95, 0.26), (-0.62, 0.0), (0.62, 0.0), (-0.5, 0.4), (0.5, 0.4)))
    return m


def desk_lead_b():
    """Huge live-edge slab across two iron-hooped barrels."""
    m = model("desk_lead_b")
    live_slab(m, 2.5, 1.12, TOP, 0.08, n=18, amp=0.035)
    for s in (-1, 1):
        barrel(m, 0.255, 0.32, 0.66, (s * 0.83, 0, 0.0))
        beam(m, (s * 0.83, -0.36, 0.662), (s * 0.83, 0.36, 0.662), 0.12, 0.03, r=0.006)
    beam(m, (-0.62, 0.17, 0.62), (0.62, 0.17, 0.62), 0.06, 0.1)
    # butterfly keys across a crack in the slab
    for x, y in ((-0.35, 0.33), (-0.05, 0.345), (0.25, 0.33)):
        m.prism([(-0.03, -0.045), (0.03, -0.045), (0.011, 0), (0.03, 0.045), (-0.03, 0.045), (-0.011, 0)], 0.003, (x, y, TOP - 0.0015), mat=IRON, r=0.0)
    crack = spline([(-0.55, 0.335, 0), (-0.35, 0.328, 0), (-0.05, 0.348, 0), (0.25, 0.328, 0), (0.42, 0.34, 0)], 2)
    m.tube([(p.x, p.y, TOP - 0.0015) for p in crack], [0.001, 0.003, 0.004, 0.003, 0.004, 0.003, 0.004, 0.003, 0.001], n=4, mat=PINE, col="#3a2a20")
    desk_anchors(m, -0.53, back=0.2, spots=((-0.95, -0.25), (0.95, -0.25), (-0.95, 0.25), (0.95, 0.25), (-0.6, 0.0), (0.6, 0.0), (-0.6, 0.4), (0.6, 0.4)))
    return m


# ---------- chairs ----------
def cross_base(m, top, R=0.27):
    """Swivel base: two crossed timbers on iron castors, iron screw above."""
    for a in (0, 90):
        with m.at(rot=(0, 0, 45 + a)):
            m.prism([(-R, 0.065), (R, 0.065), (R, 0.095), (0.07, 0.135), (-0.07, 0.135), (-R, 0.095)], 0.062, (0, 0.031, 0), FRONT, mat=PINE, r=0.008)
            for s in (-1, 1):
                m.cyl(0.026, 0.024, (s * (R - 0.03), 0, 0.026), AXIS["y"], n=10, mat=IRON)
                m.box((0.03, 0.036, 0.03), (s * (R - 0.03), 0, 0.052), mat=IRON, r=0.004)
    m.lathe([(0.055, 0.132), (0.055, 0.145), (0.03, 0.155), (0.028, 0.2), (0.021, 0.205)], n=14, mat=IRON)
    k = 12
    m.tube([(0, 0, 0.2 + (top - 0.2) * i / k) for i in range(k + 1)], [0.017 + 0.004 * (i % 2) for i in range(k + 1)], n=9, mat=IRON)      # thread
    m.box((0.24, 0.24, 0.016), (0, 0, top + 0.006), mat=IRON, r=0.004)


def office_chair_a():
    """Timber swivel armchair: ladder back, plank arms, plaid cushions."""
    m = model("office_chair_a")
    cross_base(m, 0.34)
    for i in range(4):
        board(m, (0.142, 0.52, 0.036), (-0.219 + 0.146 * i, -0.01, 0.373), grain=1)
    cushion(m, 0.55, 0.50, 0.085, (0, -0.02, 0.4175), check=True)
    for s in (-1, 1):
        beam(m, (s * 0.262, 0.255, 0.35), (s * 0.262, 0.355, 1.06), 0.05, 0.045)
        m.lathe([(0.02, 0), (0.026, 0.02), (0.018, 0.04), (0, 0.046)], (s * 0.262, 0.357, 1.055), n=8, mat=PINE, col=OLD)
        beam(m, (s * 0.318, -0.19, 0.36), (s * 0.318, -0.19, 0.655), 0.045)
        beam(m, (s * 0.27, -0.19, 0.375), (s * 0.335, -0.19, 0.375), 0.04, r=0.004)
        board(m, (0.078, 0.58, 0.03), (s * 0.33, 0.005, 0.668), grain=1, r=0.01)
        bolt(m, (s * 0.33, -0.19, 0.685), "z", 0.012)
    for z in (0.57, 0.77, 0.97):
        with m.at((0, 0.255 + (z - 0.35) * 0.14, z)):
            board(m, (0.49, 0.026, 0.085), (0, 0, 0), (-8, 0, 0), grain=0)
    cushion(m, 0.44, 0.40, 0.075, (0, 0.262, 0.735), (82, 0, 0), check=True)
    for x in (-0.13, 0.13):           # straps over the top slat
        shell(Dyed(m, lambda *p: RED), [(0.268, 0.92), (0.29, 1.02), (0.325, 1.024), (0.367, 1.01), (0.362, 0.93)], 0.035, 0.006, LINEN, e=0.002, nu=1, shift=lambda s, x=x: x)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def office_chair_b():
    """Windsor-like swivel chair: carved seat, spindles and a bent hoop."""
    m = model("office_chair_b")
    cross_base(m, 0.36)
    seat = fillet([(-0.27, -0.24), (0.27, -0.24), (0.24, 0.24), (-0.24, 0.24)], 0.13, 4, closed=True)
    m.prism(seat, 0.045, (0, 0, 0.374), mat=PINE, r=0.014, seg=2)
    round_pad(m, [(0, -0.02), (0.18, -0.02), (0.225, -0.012), (0.24, 0.004), (0.225, 0.018), (0.15, 0.026), (0, 0.026)], (0, -0.01, 0.434), n=22, mat=LINEN)
    for r in (0.236, 0.165, 0.09):     # crochet rounds
        m.tube([(x, y - 0.01, 0.438 if r > 0.2 else 0.4575) for x, y in circle(r, 22)], 0.006 if r > 0.2 else 0.0045, n=5, mat=LINEN, col=RED if r != 0.165 else GREEN, closed=True)
    hoop = spline([(-0.215, 0.19, 0.40), (-0.235, 0.235, 0.58), (-0.215, 0.30, 0.78), (-0.12, 0.335, 0.92), (0, 0.345, 0.955), (0.12, 0.335, 0.92), (0.215, 0.30, 0.78), (0.235, 0.235, 0.58), (0.215, 0.19, 0.40)], 3)
    m.tube([p[:] for p in hoop], 0.017, n=8, mat=PINE)
    for k in range(-3, 4):
        x = k * 0.056
        a = Vector((x, 0.205, 0.405))
        zt = 0.95 - 3.6 * x * x - 18 * x ** 4
        b = Vector((x * 1.14, 0.345 - 0.9 * x * x, zt))
        m.tube([a.lerp(b, t)[:] for t in (0, 0.3, 0.6, 1)], [0.008, 0.012, 0.009, 0.007], n=6, mat=PINE, col=SAP)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """Ladder-back chair of turned poles with a woven rush seat."""
    m = model("meeting_chair_a")
    for s in (-1, 1):
        m.tube([(s * 0.235, -0.215, 0.0), (s * 0.235, -0.215, 0.45)], [0.019, 0.023], n=8, mat=PINE)
        m.ball(0.024, (s * 0.235, -0.215, 0.45), n=8, rings=4, mat=PINE)
        m.tube([(s * 0.215, 0.215, 0.0), (s * 0.215, 0.215, 0.44), (s * 0.215, 0.29, 0.97)], [0.019, 0.023, 0.018], n=8, mat=PINE)
        m.ball(0.026, (s * 0.215, 0.294, 0.985), n=8, rings=6, mat=PINE)
        for z in (0.15, 0.28):
            m.tube([(s * 0.234, -0.215, z), (s * 0.216, 0.215, z)], 0.012, n=6, mat=PINE, col=SAP)
    for y, zs in ((-0.215, (0.19, 0.32)), (0.215, (0.21,))):
        for z in zs:
            m.tube([(-0.23, y, z), (0.23, y, z)], 0.012, n=6, mat=PINE, col=SAP)
    # rush seat: four woven triangles that meet in the middle
    hx, hy, zt = 0.235, 0.212, 0.452
    for i in range(6):
        a, b = 1 - i / 6, 1 - (i + 1) / 6
        h0, h1 = zt + 0.004 * (i % 2), zt + 0.004 * ((i + 1) % 2)
        V = [(sx * hx * t, sy * hy * t, h) for t, h in ((a, h0), (b, h1)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        tone = (STRAW, "#b48d54")
        for k in range(4) if b > 0 else ():
            m.add(V, [(k, (k + 1) % 4, 4 + (k + 1) % 4, 4 + k)], LINEN, tone[(i + k) % 2], jitter=0.05)
        if b <= 0:
            m.add(V[:4], [(0, 1, 2, 3)], LINEN, tone[i % 2])
    for a, b in (((-hx, -hy), (hx, -hy)), ((-hx, hy), (hx, hy)), ((-hx, -hy), (-hx, hy)), ((hx, -hy), (hx, hy))):
        m.tube([(*a, zt - 0.014), (*b, zt - 0.014)], 0.021, n=8, mat=LINEN, col="#c29a5e")
    m.box((0.43, 0.39, 0.01), (0, 0, zt - 0.022), mat=LINEN, col="#a07a48", r=0)
    for z, h in ((0.60, 0.07), (0.735, 0.08), (0.875, 0.10)):
        y = 0.215 + (z - 0.44) * 0.1415
        arc = fillet([(-0.21, y), (0, y + 0.045), (0.21, y)], 0.2, 5)
        with m.at(rot=turned((0, 0, 1), (1, 0, 0), (0, 1, 0))):
            shell(m, arc, h, 0.016, PINE, e=0.005, nu=1, width=lambda s, h=h: h * (0.72 + 0.28 * math.sin(math.pi * s)), shift=lambda s, z=z: z)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Alpine board chair: carved back with a round hole, splayed legs."""
    m = model("meeting_chair_b")
    seat = fillet([(-0.24, -0.22), (0.24, -0.22), (0.20, 0.23), (-0.20, 0.23)], 0.05, 3, closed=True)
    m.prism(seat, 0.042, (0, 0, 0.385), mat=PINE, r=0.01, seg=2)
    m.box((0.4, 0.05, 0.03), (0, -0.12, 0.372), mat=PINE, col=OLD, r=0.005)
    m.box((0.36, 0.05, 0.03), (0, 0.13, 0.372), mat=PINE, col=OLD, r=0.005)
    cushion(m, 0.42, 0.38, 0.04, (0, -0.02, 0.44), check=True)
    for sx in (-1, 1):
        for y, q in ((-0.14, -0.225), (0.15, 0.25)):
            m.tube([(sx * 0.15, y, 0.385), (sx * 0.20, (y + q) / 2, 0.2), (sx * 0.245, q, 0.0)], [0.017, 0.024, 0.015], n=8, mat=PINE, col=SAP)
    # back in two book-matched halves, the joint runs through the hole
    c, r = 0.33, 0.045
    half = [(0.075, 0.0), (0.082, 0.1), (0.13, 0.2), (0.175, 0.33), (0.165, 0.43), (0.12, 0.475), (0.07, 0.465), (0.035, 0.505), (0, 0.515)]
    half = [p[:] for p in spline([(x, z) for x, z in half], 2)]
    hole = [(r * math.sin(math.pi * k / 8), c + r * math.cos(math.pi * k / 8)) for k in range(9)]
    with m.at((0, 0.215, 0.405), (-12, 0, 0)):
        for s in (-1, 1):
            o = [(0, 0), *half, *hole]
            m.prism([(s * x, z) for x, z in o], 0.028, (0, 0.014, 0), FRONT, mat=PINE, r=0.005, jitter=0.09, grain=1)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


# ---------- soft seating ----------
def sofa_anchors(m, step, y=-0.16):
    for i in (-1, 0, 1):
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (i * step, y, SEAT))


def blanket(m, x, path, w=0.42, cols=(RED, RED, "#ffffff", GREEN, "#ffffff")):
    """Folded wool throw along a (y, z) path."""
    L = [0]
    P = [Vector(p) for p in path]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)

    def dye(px, py, pz):
        i = min(range(len(P)), key=lambda k: (P[k] - Vector((py, pz))).length)
        return cols[int(L[i] / 0.055) % len(cols)]
    with m.at((x, 0, 0)):
        shell(Dyed(m, dye), path, w, 0.016, LINEN, e=0.006, nu=3)


def sofa_a():
    """Log-frame sofa with wool plaid cushions."""
    m = model("sofa_a")
    X = 1.08
    for s in (-1, 1):
        log(m, (s * X, -0.38, 0.0), (s * X, -0.38, 0.66), 0.055, n=10, knots=3)
        log(m, (s * X, 0.36, 0.0), (s * X, 0.42, 0.86), 0.058, n=10, knots=3)
        log(m, (s * X, -0.46, 0.625), (s * X, 0.47, 0.625), 0.05, 0.046, n=10, knots=3)
        log(m, (s * X, -0.36, 0.23), (s * X, 0.36, 0.23), 0.045, n=8, knots=2)
        for y in (-0.19, 0.0, 0.19):
            log(m, (s * X, y, 0.24), (s * X, y, 0.60), 0.024, n=7, knots=2)
    log(m, (-1.14, -0.36, 0.235), (1.14, -0.36, 0.235), 0.06, 0.055, n=10, knots=6)
    log(m, (-1.12, 0.33, 0.235), (1.12, 0.33, 0.235), 0.05, n=8, knots=5)
    log(m, (-1.15, 0.42, 0.82), (1.15, 0.42, 0.82), 0.052, 0.056, n=10, knots=6)
    log(m, (-1.1, 0.40, 0.54), (1.1, 0.40, 0.54), 0.036, n=8, knots=5)
    for i in range(5):
        board(m, (2.05, 0.115, 0.024), (0, -0.245 + 0.128 * i, 0.292), r=0.004, grain=0)
    for i in (-1, 0, 1):
        x = i * 0.672
        cushion(m, 0.665, 0.70, 0.155, (x, -0.05, 0.3825), check=True, step=0.075)
        cushion(m, 0.655, 0.42, 0.16, (x, 0.29, 0.645), (78, 0, 0))
    pillow(m, 0.40, (-0.80, 0.115, 0.63), (68, 0, 12), RED)
    pillow(m, 0.36, (0.84, 0.125, 0.61), (66, 0, -14), GREEN)
    sofa_anchors(m, 0.672)
    return m


def sofa_b():
    """Boarded settle: thick plank sides with crosses, linen cushions, a throw."""
    m = model("sofa_b")
    for s in (-1, 1):
        x = s * 1.08
        for y in (-0.38, 0.38):
            beam(m, (x, y, 0), (x, y, 0.60), 0.09)
        beam(m, (x, -0.38, 0.12), (x, 0.38, 0.12), 0.07, 0.08)
        board(m, (0.15, 0.92, 0.045), (x, 0, 0.622), grain=1, r=0.01)
        for a in (-1, 1):
            beam(m, (x, a * 0.33, 0.175), (x, -a * 0.33, 0.58), 0.04 if a > 0 else 0.034, 0.065, r=0.005)
        m.cyl(0.024, 0.012, (x + s * 0.024, 0, 0.378), AXIS["x"], n=10, mat=IRON)
        bolt(m, (x + s * 0.03, 0, 0.378), "x", 0.012)
        for y in (-0.38, 0.38):
            bolt(m, (x, y, 0.647), "z", 0.012)
    beam(m, (-1.04, -0.38, 0.2), (1.04, -0.38, 0.2), 0.06, 0.13)
    beam(m, (-1.04, 0.38, 0.2), (1.04, 0.38, 0.2), 0.05, 0.13)
    board(m, (2.06, 0.74, 0.03), (0, 0, 0.279), col=OLD)
    for x in (-0.35, 0.35):
        strap(m, (0.045, 0.008, 0.13), (x, -0.413, 0.2), nails=[(x, -0.417, 0.16), (x, -0.417, 0.24)], axis="front")
    n = 11
    for i in range(n):          # upright back boards, tops cut unevenly
        w = 2.1 / n
        h = 0.62 + 0.012 * ((i * 7) % 3)
        board(m, (w - 0.006, 0.032, h), (-1.05 + w * (i + 0.5), 0.445, 0.27 + h / 2), (-5, 0, 0), r=0.005, grain=2)
    beam(m, (-1.06, 0.485, 0.78), (1.06, 0.485, 0.78), 0.035, 0.08, r=0.005)
    beam(m, (-1.06, 0.448, 0.42), (1.06, 0.448, 0.42), 0.04, 0.08, r=0.005)
    for i in (-1, 0, 1):
        x = i * 0.678
        cushion(m, 0.672, 0.74, 0.17, (x, -0.055, 0.375), n=4)
        cushion(m, 0.66, 0.42, 0.15, (x, 0.32, 0.64), (80, 0, 0))
    blanket(m, 0.68, [p[:] for p in spline([(-0.432, 0.33), (-0.438, 0.42), (-0.39, 0.468), (-0.2, 0.474), (0.05, 0.476), (0.17, 0.485), (0.225, 0.56), (0.25, 0.72), (0.28, 0.82), (0.32, 0.87), (0.375, 0.872), (0.41, 0.84), (0.414, 0.76)], 3)])
    pillow(m, 0.40, (-0.82, 0.13, 0.64), (68, 0, 14), check=True)
    sofa_anchors(m, 0.678)
    return m


def armchair_a():
    """Fan-back porch chair with wide plank arms and a plaid seat."""
    m = model("armchair_a")
    for s in (-1, 1):
        beam(m, (s * 0.33, -0.33, 0), (s * 0.33, -0.33, 0.60), 0.045, 0.095)
        beam(m, (s * 0.33, 0.28, 0), (s * 0.33, 0.28, 0.60), 0.045, 0.095)
        beam(m, (s * 0.285, -0.36, 0.315), (s * 0.285, 0.34, 0.315), 0.035, 0.11, r=0.006)
        arm = [(-0.44, -0.05), (-0.41, -0.09), (-0.2, -0.095), (0.1, -0.055), (0.4, -0.035), (0.4, 0.06), (-0.44, 0.06)]
        with m.at((s * 0.375, 0, 0.60), scale=(s, 1, 1)):
            m.prism([(-b, a) for a, b in arm], 0.032, mat=PINE, r=0.008, seg=2, jitter=0.1)
        for y in (-0.33, 0.28):
            bolt(m, (s * 0.355, y, 0.633), "z", 0.011)
        m.prism([(-0.28, 0.60), (-0.36, 0.60), (-0.29, 0.44)], 0.03, (s * 0.365 - 0.015, 0, 0), SIDE, mat=PINE, r=0.004)      # bracket
    for i in range(5):
        board(m, (0.60, 0.115, 0.024), (0, -0.30 + 0.122 * i, 0.382), r=0.005, grain=0)
    cushion(m, 0.56, 0.56, 0.085, (0, -0.08, 0.4175), check=True)
    with m.at((0, 0.235, 0.36), (-14, 0, 0)):      # fan of seven slats
        for k in range(-3, 4):
            h = 0.80 - 0.018 * k * k
            with m.at(rot=(0, 3.2 * k, 0)):
                w = 0.076
                x = k * 0.079
                top = [(w / 2 * math.cos(a), h - w / 2 + w / 2 * math.sin(a)) for a in (math.pi * j / 6 for j in range(7))]
                m.prism([(x - w * 0.42, 0), (x + w * 0.42, 0), *((x + px, z) for px, z in top)], 0.02, (0, 0.01, 0), FRONT, mat=PINE, r=0.004, jitter=0.14, grain=1)
        for z, w in ((0.24, 0.62), (0.58, 0.64)):
            board(m, (w, 0.028, 0.07), (0, 0.026, z), grain=0, r=0.005)
    pillow(m, 0.38, (0, 0.17, 0.655), (72, 0, 0), RED)
    m.anchor("seat_anchor", (0, -0.09, SEAT))
    return m


def armchair_b():
    """Tub chair cut from a barrel, linen cushions inside."""
    m = model("armchair_b")
    r, h = 0.375, 0.40
    barrel(m, r - 0.02, r + 0.01, 0.34, (0, 0, 0.05), n=22, hoops=(0.16, 0.82), cap=False)
    m.cyl(r - 0.03, 0.045, (0, 0, 0.0225), n=20, mat=PINE, col=BARK)
    m.cyl(r - 0.025, 0.02, (0, 0, 0.375), n=22, mat=PINE)
    # rising back staves
    n = 15
    for k in range(n):
        t = (k + 0.5) / n
        a = math.radians(-22 + 224 * t)
        top = 0.62 + 0.26 * math.sin(math.pi * t) ** 1.5
        c, s = math.cos(a), math.sin(a)
        R0, R1 = r - 0.012, r + 0.03 + 0.08 * (top - 0.6)
        p, q = Vector((R0 * c, R0 * s, 0.34)), Vector((R1 * c, R1 * s, top))
        with m.at((p + q) / 2, (0, 0, math.degrees(a) - 90)):
            board(m, (2 * math.pi * R0 * 224 / 360 / n - 0.004, 0.026, (q - p).length), (0, 0, 0), (-math.degrees(math.atan2(R1 - R0, top - 0.34)), 0, 0), r=0.006, col=m.rng.choice((None, SAP, OLD)), grain=2)
    for z, d in ((0.45, 0.012), (0.585, 0.024)):
        arc = [math.radians(-24 + 228 * k / 24) for k in range(25)]
        o = r - 0.012 + (z - 0.34) * 0.135 + 0.0145
        with m.at(rot=turned((0, 0, 1), (1, 0, 0), (0, 1, 0))):
            shell(m, [(o * math.cos(a), o * math.sin(a)) for a in arc], 0.032, 0.005, IRON, e=0.001, nu=1, shift=lambda s, z=z: z)
    round_pad(m, [(0, -0.045), (0.28, -0.045), (0.325, -0.03), (0.34, 0), (0.325, 0.028), (0.25, 0.04), (0, 0.045)], (0, 0, 0.415), n=24, mat=LINEN)
    m.tube([(x, y, 0.415) for x, y in circle(0.341, 24)], 0.006, n=5, mat=LINEN, col=RED, closed=True)
    with m.at((0, 0.265, 0.635), (76, 0, 0)):
        cushion(m, 0.44, 0.34, 0.12, (0, 0, 0), check=True)
    m.anchor("seat_anchor", (0, -0.06, SEAT))
    return m


# ---------- tables ----------
def meeting_table_a():
    """Refectory table: H-trestles on shaped feet, keyed stretcher, iron straps."""
    m = model("meeting_table_a")
    boards(m, 2.9, 1.16, TOP, 0.062, 5, ends=0.16)
    for s in (-1, 1):
        x = s * 0.95
        foot = [(-0.46, 0), (-0.32, 0), (-0.29, 0.02), (0.29, 0.02), (0.32, 0), (0.46, 0), (0.46, 0.05), (0.36, 0.09), (0.18, 0.115), (-0.18, 0.115), (-0.36, 0.09), (-0.46, 0.05)]
        m.prism(foot, 0.13, (x - 0.065, 0, 0), SIDE, mat=PINE, r=0.012, jitter=0.1)
        m.prism([(y * 1.08, 0.688 - z * 0.8) for y, z in foot][::-1], 0.11, (x - 0.055, 0, 0), SIDE, mat=PINE, r=0.01, jitter=0.1)
        post = [(-0.17, 0.1), (0.17, 0.1), (0.12, 0.22), (0.105, 0.36), (0.12, 0.5), (0.17, 0.62), (-0.17, 0.62), (-0.12, 0.5), (-0.105, 0.36), (-0.12, 0.22)]
        m.prism(post, 0.085, (x - 0.0425, 0, 0), SIDE, mat=PINE, r=0.01, jitter=0.1, grain=1)
        for z in (0.14, 0.585):
            strap(m, (0.01, 0.34, 0.04), (x + s * 0.0465, 0, z), nails=[(x + s * 0.051, y, z) for y in (-0.13, 0, 0.13)], axis="right" if s > 0 else "left")
        board(m, (0.03, 0.035, 0.22), (x + s * 0.075, 0, 0.36), (0, s * 5, 0), col=BARK, r=0.005)
    beam(m, (-1.09, 0, 0.36), (1.09, 0, 0.36), 0.06, 0.12)
    chairs = [(x, s * 0.82) for s in (-1, 1) for x in (-0.85, 0, 0.85)] + [(-1.68, 0), (1.68, 0)]
    for i, (x, y) in enumerate(chairs):
        d = (0, -y) if abs(y) > 0.1 else (-x, 0)
        m.anchor(f"chair_{i + 1}", (x, y, 0), yaw=math.degrees(math.atan2(d[0], -d[1])))
    surfaces(m, [(x, y, TOP) for y in (-0.36, 0.36) for x in (-0.85, 0, 0.85)] + [(x, 0, TOP) for x in (-1.2, 1.2, -0.5, 0.5, 0)])
    return m


def meeting_table_b():
    """Round plank table with an iron tyre on three crossing logs."""
    m = model("meeting_table_b")
    R, n = 0.84, 8
    w = 2 * R / n
    for i in range(n):          # boards cut to the circle
        y0, y1 = -R + w * i + 0.002, -R + w * (i + 1) - 0.002
        q = R - 0.01
        ys = [y0 + (y1 - y0) * k / 4 for k in range(5)]
        e = [(math.sqrt(max(q * q - y * y, 0.0)), y) for y in ys]
        e = [(max(x, 0.01), y) for x, y in e]
        m.prism(e + [(-x, y) for x, y in e[::-1]], 0.05, (0, 0, TOP - 0.05), mat=PINE, r=0.004, jitter=0.14, grain=0)
    ring(m, R, 0.014, TOP - 0.052, TOP - 0.006, IRON, n=48)
    for k in range(12):
        a = math.pi / 6 * k + 0.1
        with m.at((R * math.cos(a), R * math.sin(a), TOP - 0.029), (0, 90, math.degrees(a))):
            m.lathe([(0.009, -0.002), (0.006, 0.004), (0, 0.006)], n=6, mat=IRON)
    for y in (-0.3, 0.3):
        beam(m, (-0.62, y, TOP - 0.078), (0.62, y, TOP - 0.078), 0.09, 0.056)
    for k in range(3):          # tripod of leaning logs
        with m.at(rot=(0, 0, 30 + 120 * k)):
            log(m, (-0.40, 0.085, 0.03), (0.36, 0.085, 0.68), 0.058, 0.05, n=10)
    ring(m, 0.155, 0.02, 0.325, 0.375, IRON, n=18)
    for k in range(6):
        a = math.radians(-90 + 60 * k)
        m.anchor(f"chair_{k + 1}", (1.06 * math.cos(a), 1.06 * math.sin(a), 0), yaw=180 + 60 * k if k < 3 else 60 * k - 180)
        m.anchor(f"surface_{k + 1}", (0.55 * math.cos(a), 0.55 * math.sin(a), TOP))
    m.anchor("surface_7", (0, 0, TOP))
    return m


def coffee_table_a():
    """Old travelling chest with iron bands, rope handles and a flat lid."""
    m = model("coffee_table_a")
    W, D, H = 1.12, 0.62, 0.41
    for i in range(3):
        z = 0.058 + 0.093 * (i + 0.5)
        for s in (-1, 1):
            board(m, (W - 0.02, 0.026, 0.09), (0, s * (D / 2 - 0.013), z), grain=0)
            board(m, (0.026, D - 0.054, 0.09), (s * (W / 2 - 0.013), 0, z), grain=1)
    board(m, (W + 0.02, D + 0.02, 0.05), (0, 0, 0.035), col=OLD)
    m.box((W - 0.05, D - 0.05, 0.28), (0, 0, 0.2), mat=PINE, col=BARK, r=0)
    boards(m, W + 0.03, D + 0.03, H, 0.06, 4)
    for x in (-0.38, 0.38):
        strap(m, (0.055, D + 0.042, 0.008), (x, 0, H + 0.001), nails=[(x, y, H + 0.005) for y in (-0.24, -0.08, 0.08, 0.24)])
        for s, side in ((-1, "front"), (1, "back")):
            strap(m, (0.055, 0.008, 0.07), (x, s * (D / 2 + 0.0185), H - 0.032), nails=[(x, s * (D / 2 + 0.0225), H - 0.035)], axis=side)
            strap(m, (0.055, 0.008, 0.28), (x, s * (D / 2 + 0.003), 0.2), nails=[(x, s * (D / 2 + 0.007), z) for z in (0.1, 0.3)], axis=side)
    m.box((0.12, 0.012, 0.13), (0, -D / 2 - 0.012, 0.32), mat=IRON, r=0.004)       # lock plate
    m.box((0.045, 0.02, 0.09), (0, -D / 2 - 0.026, 0.345), mat=IRON, r=0.005)
    m.cyl(0.011, 0.01, (0, -D / 2 - 0.02, 0.278), AXIS["y"], n=8, mat=PINE)
    for s in (-1, 1):
        x = s * (W / 2 + 0.002)
        for y in (-0.1, 0.1):
            m.cyl(0.02, 0.014, (x, y, 0.27), AXIS["x"], n=9, mat=IRON)
        m.tube(spline([(x, -0.1, 0.27), (x + s * 0.03, -0.085, 0.25), (x + s * 0.034, 0, 0.21), (x + s * 0.03, 0.085, 0.25), (x, 0.1, 0.27)], 3), 0.0105, n=7, mat=PINE, col=OLD)
        for y in (-0.24, 0.24):
            m.box((0.1, 0.1, 0.02), (s * 0.48, y, 0.01), mat=PINE, col=BARK, r=0.004)
    surfaces(m, [(-0.2, -0.13, H), (0.2, 0.12, H), (0.02, -0.15, H), (-0.2, 0.16, H), (0.5, -0.1, H), (-0.5, 0.1, H)])
    return m


def coffee_table_b():
    """Wide trunk slice on four stubby logs."""
    m = model("coffee_table_b")
    z = 0.4
    stump(m, 0.48, z - 0.095, z, n=26, flare=0.97)
    m.cyl(0.42, 0.01, (0, 0, z - 0.093), n=20, mat=PINE)
    for k in range(4):
        a = math.pi / 4 + math.pi / 2 * k
        c, s = math.cos(a), math.sin(a)
        log(m, (0.34 * c, 0.34 * s, 0.006), (0.25 * c, 0.25 * s, z - 0.09), 0.042, 0.05, n=9, knots=3, col=OLD)
    m.box((0.45, 0.05, 0.05), (0, 0, 0.12), (0, 0, 45), mat=PINE, col=SAP, r=0.006)
    m.box((0.45, 0.046, 0.046), (0, 0, 0.12), (0, 0, -45), mat=PINE, col=SAP, r=0.006)
    surfaces(m, [(-0.2, -0.1, z), (0.2, 0.08, z), (0.02, -0.26, z), (-0.05, 0.24, z), (0, 0, z)])
    return m


def side_table_a():
    """Trunk block with bark, an iron band and year rings on top."""
    m = model("side_table_a")
    z = 0.5
    stump(m, 0.2, 0.0, z, n=22, flare=1.04, wob=0.35)
    for h in (0.12, 0.4):
        ring(m, 0.2125 if h < 0.2 else 0.2085, 0.02, h - 0.016, h + 0.016, IRON, n=22)
        bolt(m, (0, -0.2135 if h < 0.2 else -0.2095, h), "y", 0.012)
    surfaces(m, [(0, 0, z), (-0.08, -0.07, z), (0.09, 0.06, z)])
    return m


def basket(m, loc, w=0.3, d=0.24, h=0.2, col=STRAW, mat="paint", handles=True):
    """Woven basket: stacked bulging rows in two straw shades."""
    with m.at(loc):
        rows = 6
        for i in range(rows):
            t = 0.86 + 0.14 * (i + 0.5) / rows
            o = [(x * t, y * t) for x, y in round_rect(w, d, 0.07, 2)]
            n = len(o)
            z = h * i / rows
            q = h / rows
            V = [(x * s, y * s, z + dz) for s, dz in ((0.975, 0), (1.0, q * 0.5), (0.975, q)) for x, y in o]
            m.add(V, [(j * n + k, j * n + (k + 1) % n, j * n + n + (k + 1) % n, j * n + n + k) for j in range(2) for k in range(n)], mat, col if i % 2 else "#a87f48", jitter=0.03)
        o = round_rect(w, d, 0.07, 2)
        m.prism([(x * 0.97, y * 0.97) for x, y in o], 0.01, (0, 0, h - 0.035), mat=mat, col="#6b4d2c", r=0)
        m.tube([(x * 0.99, y * 0.99, h) for x, y in o], 0.009, n=5, mat=mat, col="#a87f48", closed=True)
        for s in (-1, 1) if handles else ():
            m.tube([(s * w * 0.49, -0.045, h), (s * w * 0.5, -0.035, h + 0.04), (s * w * 0.5, 0.035, h + 0.04), (s * w * 0.49, 0.045, h)], 0.007, n=5, mat=mat, col="#a87f48")


def side_table_b():
    """Small sawbuck table with a shelf and a woven basket."""
    m = model("side_table_b")
    z = 0.56
    boards(m, 0.52, 0.46, z, 0.036, 3)
    for y in (-0.17, 0.17):
        for a, o in ((1, 0.012), (-1, -0.012)):
            beam(m, (-a * 0.21, y + o, 0.012), (a * 0.21, y + o, z - 0.055), 0.024, 0.052, r=0.005)
        beam(m, (-0.21, y, z - 0.055), (0.21, y, z - 0.055), 0.05, 0.036, r=0.005)
        bolt(m, (0, y + math.copysign(0.028, y), 0.265), "y", 0.011)
        beam(m, (-0.2, y, 0.085), (0.2, y, 0.085), 0.03, 0.03, r=0.004)
    board(m, (0.34, 0.40, 0.02), (0, 0, 0.11), r=0.004)
    basket(m, (0, 0, 0.12), 0.25, 0.27, 0.10, mat=LINEN, handles=False)
    surfaces(m, [(0, 0, z), (-0.14, -0.1, z), (0.14, 0.1, z)])
    return m


# ---------- storage ----------
def jar(m, loc, h=0.16, col="#8c4a32"):
    p = [(0.3, 0), (0.42, 0.1), (0.46, 0.4), (0.4, 0.7), (0.24, 0.84), (0.28, 0.95), (0.25, 1), (0, 0.97)]
    m.lathe([(0, 0)] + [(r * h, z * h) for r, z in p], loc, n=14, mat="paint", col=col)
    m.lathe([(0.462 * h, 0.36 * h), (0.468 * h, 0.4 * h), (0.462 * h, 0.44 * h)], loc, n=14, mat="paint", col="#e6d8bc")


def crate(m, loc, w=0.36, d=0.24, h=0.17):
    """Slatted fruit crate."""
    with m.at(loc):
        for s in (-1, 1):
            for i in range(2):
                board(m, (w, 0.012, h * 0.42), (0, s * (d / 2 - 0.006), h * (0.24 + 0.5 * i)), r=0.003, col=OLD)
            board(m, (0.016, d - 0.024, h), (s * (w / 2 - 0.02), 0, h / 2), r=0.003, col=SAP)
        board(m, (w - 0.03, d - 0.02, 0.012), (0, 0, 0.008), r=0)


def bookshelf_a():
    """Post-and-beam shelf with a boarded back, books, baskets and jars."""
    m = model("bookshelf_a")
    W, D, H = 1.32, 0.38, 2.02
    for s in (-1, 1):
        x = s * (W / 2 - 0.035)
        for y in (-1, 1):
            beam(m, (x, y * (D / 2 - 0.035), 0), (x, y * (D / 2 - 0.035), H - 0.05), 0.07)
        for a, b in ((0.1, 1.0), (1.02, 1.9)):
            for t in (-1, 1):
                beam(m, (x, -t * 0.13, a), (x, t * 0.13, b), 0.026 if t > 0 else 0.022, 0.045, r=0.004)
        for z in (0.09, 1.01, 1.92):
            beam(m, (x, -0.13, z), (x, 0.13, z), 0.05, 0.055, r=0.005)
        strap(m, (0.076, 0.008, 0.05), (x, -D / 2 - 0.002, H - 0.085), nails=[(x - 0.02, -D / 2 - 0.006, H - 0.085), (x + 0.02, -D / 2 - 0.006, H - 0.085)], axis="front")
        strap(m, (0.076, 0.008, 0.05), (x, -D / 2 - 0.002, 0.09), nails=[(x - 0.02, -D / 2 - 0.006, 0.09), (x + 0.02, -D / 2 - 0.006, 0.09)], axis="front")
    board(m, (W + 0.14, D + 0.08, 0.055), (0, 0, H - 0.0225), r=0.012, grain=0)
    n = 6
    iw = W - 0.14
    for i in range(n):
        board(m, (iw / n - 0.004, 0.018, H - 0.12), (-iw / 2 + iw / n * (i + 0.5), D / 2 - 0.03, 0.06 + (H - 0.12) / 2), r=0.003, col=OLD, grain=2)
    L = [0.11, 0.53, 0.93, 1.30, 1.65]
    for z in L:
        board(m, (W - 0.075 if z > 0.2 else iw, D - 0.05, 0.036), (0, -0.01, z - 0.018), r=0.006, grain=0)
        beam(m, (-iw / 2, -D / 2 + 0.02, z - 0.02), (iw / 2, -D / 2 + 0.02, z - 0.02), 0.03, 0.044, r=0.005)
    y, dp, x0, x1 = -0.15, 0.24, -iw / 2 + 0.006, iw / 2 - 0.006
    basket(m, (-0.40, -0.02, L[0]), 0.34, 0.26, 0.24)
    basket(m, (-0.02, -0.02, L[0]), 0.34, 0.26, 0.24)
    book_row(m, 0.2, x1, y, L[0], 0.35, dp)
    book_row(m, x0, 0.02, y, L[1], 0.33, dp)
    jar(m, (0.13, y + 0.1, L[1]), 0.2)
    book_row(m, 0.25, x1, y, L[1], 0.32, dp, lean=False)
    book_row(m, x0, -0.3, y, L[2], 0.3, dp)
    t = book_stack(m, -0.12, y, L[2], 4)
    jar(m, (-0.12, y + 0.08, t), 0.12, "#5f7a5c")
    book_row(m, 0.05, x1, y, L[2], 0.3, dp)
    book_row(m, x0, -0.05, y, L[3], 0.28, dp, lean=False)
    crate(m, (0.19, -0.02, L[3]))
    book_stack(m, 0.19, -0.1, L[3] + 0.02, 5, 0.25, 0.17)
    jar(m, (0.48, y + 0.1, L[3]), 0.17, "#d9c9a4")
    jar(m, (-0.5, y + 0.1, L[4]), 0.19, "#3f5a5c")
    book_row(m, -0.38, 0.2, y, L[4], 0.27, dp)
    basket(m, (0.42, -0.02, L[4]), 0.28, 0.22, 0.15)
    surfaces(m, [(x, 0, H + 0.005) for x in (-0.45, 0, 0.45)])
    return m


def bookshelf_b():
    """Open orchard-ladder shelf: two ladders lean together, boards between."""
    m = model("bookshelf_b")
    X, H = 0.62, 1.88
    Y = lambda z: 0.30 - 0.21 * z / H             # half depth of the ladders at height z
    for s in (-1, 1):
        for t in (-1, 1):
            beam(m, (s * X, t * Y(0), 0.0), (s * X, t * Y(H), H), 0.045, 0.06, r=0.008)
        strap(m, (0.052, 0.27, 0.03), (s * X, 0, H - 0.06), nails=[(s * (X + 0.026), y, H - 0.06) for y in (-0.08, 0.08)], axis="right" if s > 0 else "left")
        log(m, (s * X, -0.115, H - 0.12), (s * X, 0.115, H - 0.12), 0.017, n=7, knots=2)
    L = [0.24, 0.66, 1.08, 1.48]
    for z in L:
        d = 2 * Y(z) - 0.02
        for s in (-1, 1):
            log(m, (s * X, -Y(z) - 0.05, z - 0.052), (s * X, Y(z) + 0.05, z - 0.052), 0.018, n=7, knots=2)
        k = 3 if d > 0.4 else 2
        for i in range(k):
            board(m, (2 * X - 0.05, d / k - 0.004, 0.032), (0, -d / 2 + d / k * (i + 0.5), z - 0.016), r=0.006, grain=0)
        for s in (-1, 1):            # cleats carry the boards on the rungs
            beam(m, (s * (X - 0.045), -d / 2 + 0.01, z - 0.045), (s * (X - 0.045), d / 2 - 0.01, z - 0.045), 0.045, 0.026, r=0.004)
    for a, b in ((-1, 1), (1, -1)):
        o = 0.006 * a
        m.rod((a * X, Y(0.35) + 0.035 + o, 0.35), (b * X, Y(1.4) + 0.035 + o, 1.4), 0.006, n=6, mat=IRON)
    for s in (-1, 1):
        for z in (0.35, 1.4):
            m.cyl(0.013, 0.03, (s * X, Y(z) + 0.034, z), AXIS["y"], n=8, mat=IRON)
    basket(m, (-0.36, 0, L[0]), 0.36, 0.32, 0.22)
    book_row(m, 0.12, 0.54, -0.14, L[1], 0.31, 0.24)
    book_stack(m, -0.35, -0.1, L[2], 3)
    jar(m, (0.42, 0, L[2]), 0.2)
    free = [(0.05, 0), (0.4, 0), (-0.42, 1), (-0.08, 1), (0.0, 2), (0.2, 2), (-0.4, 3), (0, 3), (0.4, 3)]
    surfaces(m, [(x, 0, L[i]) for x, i in free])
    return m


def z_door(m, x, w, z0, z1, f, flip=1, n=3):
    """Boarded barn door with an iron-nailed Z brace; f = its back plane."""
    h, zc = z1 - z0, (z0 + z1) / 2
    for i in range(n):
        board(m, (w / n - 0.004, 0.02, h), (x - w / 2 + w / n * (i + 0.5), f - 0.01, zc), r=0.004, grain=2, col=SAP)
    for z in (z0 + 0.06, z1 - 0.06):
        board(m, (w - 0.02, 0.02, 0.075), (x, f - 0.03, z), r=0.004, grain=0)
        for q in (-1, 1):
            nail(m, (x + q * w * 0.4, f - 0.04, z), "front", 0.008)
    dx, dz = w - 0.1, h - 0.24
    a = math.degrees(math.atan2(dz, dx))
    board(m, (math.hypot(dx, dz), 0.018, 0.07), (x, f - 0.029, zc), (0, -a * flip, 0), r=0.004, grain=0)


def cabinet_a():
    """Barn sideboard: two sliding Z-doors on an iron rail, open middle shelves."""
    m = model("cabinet_a")
    W, D, H = 1.76, 0.46, 0.88
    boards(m, W + 0.08, D + 0.06, H, 0.05, 3)
    for s in (-1, 1):
        for y in (-1, 1):
            beam(m, (s * (W / 2 - 0.04), y * (D / 2 - 0.04), 0), (s * (W / 2 - 0.04), y * (D / 2 - 0.04), H - 0.05), 0.08)
        board(m, (0.03, D - 0.14, H - 0.2), (s * (W / 2 - 0.04), 0, 0.48), grain=2)
        board(m, (0.026, D - 0.08, H - 0.2), (s * 0.30, 0.02, 0.48), grain=2)
    board(m, (W - 0.12, D - 0.04, 0.05), (0, 0, 0.125), grain=0)
    board(m, (W - 0.12, 0.024, H - 0.18), (0, D / 2 - 0.035, 0.48), col=OLD, grain=0)
    board(m, (0.575, D - 0.08, 0.026), (0, 0.02, 0.47), grain=0)
    f = -D / 2
    beam(m, (-W / 2 + 0.08, f + 0.05, H - 0.085), (W / 2 - 0.08, f + 0.05, H - 0.085), 0.05, 0.07, r=0.005)
    m.box((W - 0.03, 0.01, 0.028), (0, f - 0.047, 0.795), mat=IRON, r=0.002)          # rail
    for x in (-0.8, -0.28, 0.28, 0.8):
        m.cyl(0.009, 0.075, (x, f - 0.012, 0.795), AXIS["y"], n=8, mat=IRON)
    for s in (-1, 1):
        x = s * 0.56
        z_door(m, x, 0.52, 0.135, 0.76, f - 0.005, s)
        for q in (-0.17, 0.17):         # hangers with rollers
            m.box((0.03, 0.007, 0.16), (x + q, f - 0.0565, 0.74), mat=IRON, r=0.002)
            m.cyl(0.026, 0.012, (x + q, f - 0.047, 0.82), AXIS["y"], n=12, mat=IRON)
        m.tube([(x - s * 0.21, f - 0.024, 0.40), (x - s * 0.21, f - 0.055, 0.40), (x - s * 0.21, f - 0.055, 0.54), (x - s * 0.21, f - 0.024, 0.54)], 0.008, n=6, mat=IRON)
    for x, c in ((-0.13, "#a87f48"), (0.13, STRAW)):
        with m.at((x, -0.02, 0.15)):
            basket(m, (0, 0, 0), 0.235, 0.3, 0.2, mat="paint")
    jar(m, (-0.16, 0, 0.483), 0.2)
    book_stack(m, 0.1, -0.11, 0.483, 5, 0.26, 0.19)
    surfaces(m, [(x, 0, H) for x in (-0.66, -0.33, 0, 0.33, 0.66)])
    return m


def cabinet_b():
    """Tall farmhouse cupboard with strap hinges and an arched head board."""
    m = model("cabinet_b")
    W, D, H = 1.0, 0.46, 1.5
    board(m, (W - 0.05, D - 0.03, H - 0.14), (0, 0.01, 0.08 + (H - 0.14) / 2), col=SAP, grain=2)
    for s in (-1, 1):
        for y in (-1, 1):
            beam(m, (s * (W / 2 - 0.03), y * (D / 2 - 0.03), 0), (s * (W / 2 - 0.03), y * (D / 2 - 0.03), H - 0.05), 0.07)
        for z in (0.12, 0.76, H - 0.1):
            beam(m, (s * (W / 2 - 0.02), -0.17, z), (s * (W / 2 - 0.02), 0.17, z), 0.035, 0.07, r=0.005)
    board(m, (W + 0.1, D + 0.1, 0.05), (0, 0, H - 0.025), r=0.012, grain=0)
    f = -D / 2
    arch = [(x, 0.095 - 0.07 * math.sin(math.pi * (x / 0.86 + 0.5))) for x in (0.43 - 0.86 * k / 10 for k in range(11))]
    m.prism([(-0.43, 0.108), *arch[::-1], (0.43, 0.108)], 0.014, (0, f - 0.009, H - 0.158), FRONT, mat=PINE, r=0.003)
    board(m, (0.86, 0.035, 0.08), (0, f + 0.018, 0.11), grain=0)
    for s in (-1, 1):
        x = s * 0.2145
        for i in range(3):
            board(m, (0.139, 0.026, 1.24), (x - 0.143 + 0.143 * i, f + 0.004, 0.775), r=0.004, grain=2)
        for z in (0.32, 1.2):        # forged strap hinges with a pointed end
            m.prism([(0, -0.022), (0.25, -0.014), (0.3, -0.024), (0.345, 0), (0.3, 0.024), (0.25, 0.014), (0, 0.022)] if s < 0 else [(0, -0.022), (0, 0.022), (-0.25, 0.014), (-0.3, 0.024), (-0.345, 0), (-0.3, -0.024), (-0.25, -0.014)], 0.007, (s * 0.43, f - 0.0085, z), FRONT, mat=IRON, r=0.002)
            m.cyl(0.013, 0.07, (s * 0.438, f - 0.012, z), n=8, mat=IRON)
            for q in (0.06, 0.18, 0.3):
                nail(m, (s * (0.43 - q), f - 0.0155, z), "front", 0.009)
        ring_pull(m, (s * 0.04, f - 0.009, 0.80), 0.032)
    surfaces(m, [(-0.33, 0, H), (0, 0, H), (0.33, 0, H)])
    return m


# ---------- lamps ----------
def lantern(m, w, h, loc, glass="shade"):
    """Square iron lantern with glowing panes; loc = centre of its floor."""
    with m.at(loc):
        b = w * 0.1
        m.box((w * 1.12, w * 1.12, b), (0, 0, b / 2), mat=IRON, r=b * 0.3)
        m.box((w * 1.12, w * 1.12, b), (0, 0, h - b / 2), mat=IRON, r=b * 0.3)
        m.box((w * 0.9, w * 0.9, h - 2 * b), (0, 0, h / 2), mat=glass, r=0, jitter=0)
        q = w * 0.47
        for sx in (-1, 1):
            for sy in (-1, 1):
                m.box((b, b, h - 1.4 * b), (sx * q, sy * q, h / 2), mat=IRON, r=b * 0.2)
            y, t = sx * w * 0.465, b * 0.45         # glazing bars
            m.box((w, t, t), (0, y, h / 2), mat=IRON, r=0)
            m.box((t, w, t), (y, 0, h / 2), mat=IRON, r=0)
            m.box((t, t, h - 2 * b), (0, y, h / 2), mat=IRON, r=0)
            m.box((t, t, h - 2 * b), (y, 0, h / 2), mat=IRON, r=0)
        # hipped roof with a vent
        r = w * 0.79
        m.lathe([(0, h), (r, h - 0.001), (r, h + b * 0.4), (w * 0.24, h + w * 0.42), (w * 0.24, h + w * 0.55), (w * 0.32, h + w * 0.57), (w * 0.1, h + w * 0.7), (0, h + w * 0.7)], rot=(0, 0, 45), n=4, mat=IRON, flat=True)


def floor_lamp_a():
    """Crooked-post lamp: a braced timber gallows with a hanging iron lantern."""
    m = model("floor_lamp_a")
    x = -0.25
    for a, w in ((0, 0.07), (90, 0.066)):
        with m.at((x, 0, 0), (0, 0, a)):
            m.prism([(-0.23, 0), (-0.13, 0), (-0.11, 0.012), (0.11, 0.012), (0.13, 0), (0.23, 0), (0.23, 0.035), (0.05, w + 0.01), (-0.05, w + 0.01), (-0.23, 0.035)], 0.07, (0, 0.035, 0), FRONT, mat=PINE, r=0.007)
    beam(m, (x, 0, 0.06), (x, 0, 1.78), 0.065, r=0.01)
    for a in range(4):
        with m.at((x, 0, 0), (0, 0, 90 * a)):
            beam(m, (0.16, 0, 0.06), (0.03, 0, 0.27), 0.036, r=0.005)
    beam(m, (x - 0.07, 0, 1.66), (x + 0.47, 0, 1.66), 0.05, 0.055, r=0.008)
    beam(m, (x + 0.02, 0, 1.36), (x + 0.27, 0, 1.64), 0.036, 0.045, r=0.006)
    m.lathe([(0.046, 0), (0.046, 0.02), (0, 0.05)], (x, 0, 1.775), (0, 0, 45), n=4, mat=PINE, col=BARK, flat=True)
    strap(m, (0.074, 0.074, 0.03), (x, 0, 1.6))
    strap(m, (0.074, 0.074, 0.03), (x, 0, 0.31))
    lx = x + 0.40
    m.tube([(lx, 0, 1.636), (lx, 0, 1.585)], 0.006, n=6, mat=IRON)
    for i in range(3):         # chain
        with m.at((lx, 0, 1.578 - 0.028 * i), (90, 0, 90 * (i % 2))):
            m.tube([(p * 0.6, q, 0) for p, q in circle(0.02, 8)], 0.0035, n=4, mat=IRON, closed=True)
    lantern(m, 0.17, 0.24, (lx, 0, 1.165))
    m.anchor("light_anchor", (lx, 0, 1.29))
    return m


def drum_shade(m, z0, z1, r0, r1, loc=(0, 0, 0), n=26):
    """Burlap shade with stitched leather-brown rims."""
    m.lathe([(r0 - 0.006, z0), (r0, z0), (r1, z1), (r1 - 0.006, z1), (r0 - 0.006, z0)], loc, n=n, mat="shade", jitter=0)
    for r, z in ((r0, z0), (r1, z1)):
        m.lathe([(r - 0.009, z - 0.009), (r + 0.003, z - 0.009), (r + 0.003, z + 0.009), (r - 0.009, z + 0.009), (r - 0.009, z - 0.009)], loc, n=n, mat=PINE, col=BARK)
    for k in range(3):
        a = 2 * math.pi * k / 3 + 0.3
        m.rod((loc[0], loc[1], loc[2] + z1 - 0.02), (loc[0] + (r1 - 0.004) * math.cos(a), loc[1] + (r1 - 0.004) * math.sin(a), loc[2] + z1 - 0.004), 0.0035, n=5, mat=IRON)
    m.ball(min(0.045, r1 * 0.4), (loc[0], loc[1], loc[2] + (z0 + z1) / 2), n=10, rings=6, mat="shade", jitter=0)


def floor_lamp_b():
    """Three entwined branches on a trunk slice, wide burlap shade."""
    m = model("floor_lamp_b")
    stump(m, 0.19, 0, 0.075, n=18, flare=1.02)
    for k in range(3):
        p = 2 * math.pi * k / 3
        R = lambda t: 0.055 - 0.05 * t + 0.022 * math.sin(3 * t)
        pts = [(R(t) * math.cos(p + 5.2 * t), R(t) * math.sin(p + 5.2 * t), 0.06 + 1.17 * t) for t in (i / 14 for i in range(15))]
        m.tube(pts, [0.024 - 0.0008 * i + 0.003 * m.rng.random() for i in range(15)], n=8, mat=PINE, col=(OLD, SAP, "#a5866c")[k], jitter=0.06)
        i = 6 + 2 * k          # cut twig stubs
        d = Vector((math.cos(p + 5.2 * i / 14), math.sin(p + 5.2 * i / 14), 0.8)).normalized()
        q = Vector(pts[i])
        m.tube([q[:], (q + d * 0.06)[:]], [0.012, 0.009], n=6, mat=PINE, col=SAP)
    m.cyl(0.042, 0.035, (0, 0, 1.225), n=14, bev=0.006, mat=IRON)
    m.cyl(0.007, 0.31, (0, 0, 1.38), n=8, mat=IRON)
    drum_shade(m, 1.27, 1.55, 0.27, 0.235)
    m.anchor("light_anchor", (0, 0, 1.4))
    return m


def desk_lamp_a():
    """Storm lantern on a pine foot."""
    m = model("desk_lamp_a", ("desk",))
    m.cyl(0.085, 0.024, (0, 0, 0.012), n=20, bev=0.005, mat=PINE)
    m.lathe([(0.07, 0.022), (0.072, 0.03), (0.07, 0.065), (0.055, 0.078), (0.036, 0.084), (0.036, 0.1), (0, 0.1)], n=20, mat=IRON)
    m.lathe([(0.03, 0.098), (0.05, 0.13), (0.054, 0.155), (0.046, 0.19), (0.032, 0.215)], n=18, mat="shade", jitter=0)
    m.lathe([(0.034, 0.21), (0.05, 0.214), (0.05, 0.222), (0.03, 0.23), (0.03, 0.262), (0.045, 0.264), (0.045, 0.272), (0.018, 0.292), (0, 0.294)], n=18, mat=IRON)
    for s in (-1, 1):
        m.tube(spline([(s * 0.066, 0, 0.06), (s * 0.082, 0, 0.11), (s * 0.08, 0, 0.19), (s * 0.06, 0, 0.245), (s * 0.028, 0, 0.255)], 3), 0.0055, n=6, mat=IRON)
    for z in (0.14, 0.175):    # guard wires
        m.tube([(x, y, z) for x, y in circle(0.059, 16)], 0.002, n=4, mat=IRON, closed=True)
    m.tube([(0.074 * math.cos(a), 0.012, 0.225 + 0.115 * math.sin(a)) for a in (math.pi * k / 12 for k in range(13))], 0.0035, n=5, mat=IRON)
    m.cyl(0.012, 0.05, (0, 0.012, 0.341), AXIS["x"], n=8, mat=PINE)
    m.cyl(0.008, 0.02, (0.078, 0, 0.05), AXIS["x"], n=8, mat=IRON)
    m.anchor("light_anchor", (0, 0, 0.155))
    return m


def desk_lamp_b():
    """Forked branch on a small log slice with a burlap cone shade."""
    m = model("desk_lamp_b", ("desk",))
    stump(m, 0.082, 0, 0.036, n=16, flare=1.0)
    path = spline([(0.02, 0.015, 0.03), (0.032, 0.015, 0.1), (0.008, 0.012, 0.17), (-0.01, 0.004, 0.23), (0, 0, 0.275)], 3)
    m.tube([p[:] for p in path], [0.017, 0.016, 0.0155, 0.0165, 0.015, 0.014, 0.0145, 0.013, 0.012, 0.0125, 0.012, 0.0115, 0.011], n=8, mat=PINE, col=SAP)
    m.tube([(0.024, 0.015, 0.125), (0.06, 0.012, 0.17), (0.066, 0.01, 0.2)], [0.01, 0.008, 0.007], n=6, mat=PINE, col=SAP)
    m.cyl(0.015, 0.03, (0, 0, 0.285), n=10, bev=0.004, mat=IRON)
    m.cyl(0.005, 0.14, (0, 0, 0.36), n=6, mat=IRON)
    drum_shade(m, 0.30, 0.445, 0.125, 0.07, n=22)
    m.anchor("light_anchor", (0, 0, 0.36))
    return m


PIECES = (desk_a, desk_b, desk_lead_a, desk_lead_b, office_chair_a, office_chair_b, meeting_table_a, meeting_table_b,
          meeting_chair_a, meeting_chair_b, sofa_a, sofa_b, armchair_a, armchair_b, coffee_table_a, coffee_table_b,
          bookshelf_a, bookshelf_b, cabinet_a, cabinet_b, floor_lamp_a, floor_lamp_b, desk_lamp_a, desk_lamp_b,
          side_table_a, side_table_b)


def grounded(m):
    """Slanted leg ends would dip a few millimetres into the floor: cut them flat."""
    for v in m.v:
        v[:, 2] = v[:, 2].clip(0)
    return m


def models():
    return [grounded(f()) for f in PIECES]


FILES = {"furniture/rustic_wood/rustic_wood.glb": models}
