"""Furniture style "colourful studio": birch ply with striped edges, painted
blocks, arches and discs, hairpin legs, pegboards, bean bags.

13 pieces, two designs (a, b) each. Blender space, metres, front = -Y, origin at
the floor centre (desk lamps: centre of the underside).
The app recolours primary (birch), secondary (turquoise paint) and accent (coral
cloth). The other colours are vertex tints on the white materials `lacquer`
(hard) and `fabric` (soft), so a palette change keeps them clean. A model uses
at most three of these five.
Every seat surface is 0.46 m high, every desk top 0.75 m.
"""
import math

from furniture_dark_executive import SIDES, ride, round_pad
from furniture_industrial_loft import AXIS, SEAT, TOP, book, bulb, circle, desk_anchors, fillet, pad, piping, round_rect, shell, spline, surfaces
from furniture_rustic_wood import Dyed
from kit import Model, mat
from mathutils import Vector

STYLE = "colourful_studio"
MATS = {
    "primary": mat("#ffd298", "wood", 1.0),
    "secondary": mat("#2cb9b2", "plaster", 1.0, rough=0.6),
    "accent": mat("#ff7354", "fabric", 0.28),
    "lacquer": mat("#ffffff", "plaster", 1.0, rough=0.6),
    "fabric": mat("#ffffff", "fabric", 0.28),
    "bulb": mat("#fff3dc", None, rough=0.4, emit="#ffdca6", emit_strength=3.0),
}
PLY, TEAL, CORAL, PAINT, CLOTH = "primary", "secondary", "accent", "lacquer", "fabric"
YELLOW, RED, BLUE, NAVY, PINK, CREAM, MINT, INK = "#ffbb2b", "#fb6a4e", "#30bab6", "#354678", "#ffb4a8", "#fbf0da", "#a8dcc4", "#23262e"
FRONT, RIGHT = SIDES["front"], SIDES["right"]
SMOKE = "#4a5560"           # dark tint for castors and shadows


def model(name, placement=("floor",)):
    return Model(name, name.rsplit("_", 1)[0], list(placement), STYLE, MATS)


# ---------- plywood ----------
def offset(P, d):
    """Closed counter-clockwise outline moved inwards by d."""
    out = []
    for i, p in enumerate(P):
        a, b, c = Vector(P[i - 1]), Vector(p), Vector(P[(i + 1) % len(P)])
        u, v = (b - a).normalized(), (c - b).normalized()
        n = Vector((-u.y - v.y, u.x + v.x))
        n = n.normalized() if n.length > 1e-6 else Vector((-u.y, u.x))
        out.append((b + n * d / max(0.4, n.dot(Vector((-u.y, u.x)))))[:])
    return out


def ply(m, P, t, loc=(0, 0, 0), rot=(0, 0, 0), face=PLY, col=None, bands=3, r=0.004, **kw):
    """Panel with the glued layers visible on its edge: outline P, t thick along
    local Z. Both faces can be painted (face, col); the edge stays birch."""
    if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(P, P[1:] + P[:1])) < 0:
        P = P[::-1]
    n, Q = len(P), offset(P, r)
    side = lambda i: [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for k in range(n)]
    with m.at(loc, rot):
        V = [(x, y, 0) for x, y in Q] + [(x, y, r) for x, y in P] + [(x, y, t - r) for x, y in P] + [(x, y, t) for x, y in Q]
        m.add(V, [tuple(range(n))[::-1], tuple(range(3 * n, 4 * n))] + side(0) + side(2), face, col, **kw)
        Z = [r + (t - 2 * r) * k / bands for k in range(bands + 1)]
        V = [(x, y, z) for z in Z for x, y in P]
        for i in range(bands):
            m.add(V, side(i), PLY, "#a97b4c" if i % 2 else None, jitter=0.02)


def block(m, size, loc, col=None, mat=PAINT, r=0.03, rot=(0, 0, 0), seg=2):
    """Painted block with generously rounded edges."""
    m.box(size, loc, rot, mat=mat, col=col, r=r, seg=seg, jitter=0.02)


def pill(w, h, n=6):
    """Outline of a stadium."""
    return round_rect(w, h, min(w, h) * 0.479, n)


def arch(w, h, t, n=10):
    """Outline of an arch: w wide, h high, band t; stands on y = 0."""
    R = w / 2
    a = [math.pi * k / n for k in range(n + 1)]
    return [(R, 0)] + [(R * math.cos(q), h - R + R * math.sin(q)) for q in a] + [(-R, 0), (t - R, 0)] + \
           [((R - t) * math.cos(q), h - R + (R - t) * math.sin(q)) for q in a[::-1]] + [(R - t, 0)]


def dots(m, pts, r, z, col=INK, mat=PAINT, n=8):
    """Flat round spots in the local XY plane (pegboard holes, inlays)."""
    for x, y in pts:
        m.add([(x + r * math.cos(2 * math.pi * k / n), y + r * math.sin(2 * math.pi * k / n), z) for k in range(n)], [tuple(range(n))], mat, col, jitter=0)


def hairpin(m, x, y, z, out=(0.06, 0.06), s=0.075, r=0.0075, mat=TEAL, col=None):
    """Hairpin leg of three rods; its foot is `out` further than its plate."""
    f = Vector((x + out[0], y + out[1], r))
    d = Vector((out[0], out[1], 0)).normalized()
    q = Vector((-d.y, d.x, 0))
    c = Vector((x, y, z))
    a, b = c + q * s, c - q * s
    m.tube([a[:], (f + q * 0.012 + Vector((0, 0, 0.02)))[:], f[:], (f - q * 0.012 + Vector((0, 0, 0.02)))[:], b[:]], r, n=6, mat=mat, col=col)
    m.tube([(c - d * s)[:], (f + Vector((0, 0, 0.022)))[:]], r, n=6, mat=mat, col=col)
    m.cyl(s * 1.25, 0.008, (x, y, z - 0.004), n=12, bev=0.002, mat=mat, col=col)


def knob(m, loc, col=YELLOW, r=0.018, mat=PAINT):
    """Wooden ball knob on a front face."""
    x, y, z = loc
    m.ball(r, (x, y - r * 0.75, z), n=10, rings=6, mat=mat, col=col)


def ball_feet(m, pts, r=0.035, cols=(YELLOW, RED), mat=PAINT):
    for i, (x, y) in enumerate(pts):
        m.ball(r, (x, y, r), n=12, rings=6, mat=mat, col=cols[i % len(cols)] if cols else None)


def corners(x, y):
    return [(-x, -y), (x, -y), (x, y), (-x, y)]


# ---------- desks ----------
def desk_a():
    """Birch top on turquoise hairpins with two hung, painted drawer cubes."""
    m = model("desk_a")
    ply(m, round_rect(1.9, 0.92, 0.12, 6), 0.036, (0, 0, TOP - 0.036), bands=5)
    for sx in (-1, 1):
        for sy in (-1, 1):
            hairpin(m, sx * 0.80, sy * 0.32, TOP - 0.036, (sx * 0.06, sy * 0.07), 0.085, 0.009)
    for x, w, col in ((-0.545, 0.30, RED), (0.545, 0.30, YELLOW)):
        block(m, (w, 0.46, 0.15), (x, -0.08, 0.6395), col, r=0.03)
        block(m, (w - 0.05, 0.02, 0.10), (x, -0.31, 0.637), CREAM, r=0.012, seg=1)
        knob(m, (x, -0.32, 0.637), BLUE if x < 0 else RED)
    # pin rail along the back with pots for pens
    ply(m, round_rect(1.2, 0.16, 0.05, 4), 0.02, (0, 0.44, TOP + 0.08), FRONT, PAINT, MINT)
    with m.at((0, 0.42, TOP + 0.08), FRONT):
        dots(m, [(-0.54 + 0.06 * i, 0.035 - 0.035 * j) for i in range(19) for j in range(3)], 0.0065, 0.0008, "#3c6b62", n=6)
    for x, c in ((-0.5, RED), (0.5, YELLOW)):
        m.lathe([(0, 0), (0.032, 0), (0.034, 0.006), (0.034, 0.085), (0.03, 0.085), (0.029, 0.02), (0, 0.02)], (x, 0.384, TOP + 0.035), n=14, mat=PAINT, col=c)
        for k, (dx, dy, t, pc) in enumerate(((0.01, 0.0, 6, NAVY), (-0.012, 0.008, -8, YELLOW if c == RED else BLUE), (0.0, -0.012, 3, PINK))):
            m.cyl(0.0042, 0.13, (x + dx, 0.384 + dy, TOP + 0.118), (4 - 4 * k, t, 0), n=6, bev=0.002, mat=PAINT, col=pc)
    desk_anchors(m, -0.46, spots=((-0.76, -0.2), (0.76, -0.2), (-0.76, 0.2), (0.76, 0.2), (-0.45, 0.02), (0.45, 0.02)))
    return m


def desk_b():
    """Colour-block desk: a stack of three drawers on one side, an arch on the other."""
    m = model("desk_b")
    ply(m, round_rect(1.96, 0.94, 0.3, 9), 0.04, (0, 0, TOP - 0.04), bands=5)
    z = 0.705
    for h, c, k in ((0.17, YELLOW, NAVY), (0.21, RED, YELLOW), (0.27, PINK, RED)):
        block(m, (0.42, 0.70, h), (-0.66, 0, z - h / 2), c, r=0.045)
        knob(m, (-0.66, -0.35, z - h / 2), k, 0.024)
        z -= h + 0.001
    ball_feet(m, [(-0.66 + x, y) for x, y in corners(0.13, 0.26)], 0.031, (NAVY,))
    # double arch as leg
    m.prism(arch(0.78, 0.71, 0.13), 0.07, (0.66, 0, 0), RIGHT, mat=TEAL, r=0.012, seg=2, jitter=0.02)
    m.prism(arch(0.50, 0.565, 0.10), 0.05, (0.67, 0, 0), RIGHT, mat=PAINT, col=CREAM, r=0.01, jitter=0.02)
    ply(m, round_rect(1.02, 0.16, 0.05, 3), 0.024, (0.135, 0.27, 0.615), FRONT, TEAL)
    desk_anchors(m, -0.47, spots=((-0.74, -0.18), (0.74, -0.18), (-0.74, 0.18), (0.74, 0.18), (-0.45, 0.04), (0.45, 0.04)))
    return m


def smooth_blob(P, n=5):
    """Closed smooth outline through control points."""
    N = len(P)
    q = spline([P[(i - 1) % N] for i in range(N + 3)], n)
    return [p[:] for p in q[n:-n - 1]]


def desk_lead_a():
    """Bean-shaped top on three fat painted columns."""
    m = model("desk_lead_a")
    P = smooth_blob([(-1.18, -0.12), (-1.0, -0.50), (-0.5, -0.53), (0, -0.47), (0.5, -0.53), (1.0, -0.50), (1.18, -0.12), (1.08, 0.36), (0.65, 0.56), (0, 0.55), (-0.65, 0.56), (-1.08, 0.36)], 4)
    ply(m, P, 0.045, (0, 0, TOP - 0.045), bands=5)
    for x, y, r, c in ((-0.78, 0.02, 0.21, YELLOW), (0.78, 0.02, 0.21, RED)):
        m.lathe([(0, 0), (r - 0.02, 0), (r, 0.02), (r, 0.33), (r - 0.012, 0.345), (r, 0.36), (r, 0.685), (r - 0.02, 0.706), (0, 0.706)], (x, y, 0), n=30, mat=PAINT, col=c, jitter=0.02)
        m.lathe([(r - 0.03, 0.332), (r + 0.004, 0.338), (r + 0.004, 0.352), (r - 0.03, 0.358)], (x, y, 0), n=30, mat=TEAL)
    # half-round modesty screen in turquoise with a pegboard pattern
    m.box((1.2, 0.03, 0.42), (0, 0.36, 0.495), mat=TEAL, r=0.012, seg=2)
    with m.at((0, 0.375, 0.495), SIDES["back"]):
        dots(m, [(-0.52 + 0.08 * i, -0.14 + 0.07 * j) for i in range(14) for j in range(5)], 0.009, 0.0008, "#1d4a4c", n=6)
    for x in (-0.5, 0.5):
        m.box((0.05, 0.3, 0.04), (x, 0.22, 0.685), mat=TEAL, r=0.01)
    # inlaid colour spot for the mug
    with m.at((0, 0, TOP)):
        dots(m, [(0.86, -0.2)], 0.09, 0.0007, BLUE, n=24)
        dots(m, [(-0.92, 0.14)], 0.06, 0.0007, RED, n=20)
    desk_anchors(m, -0.50, back=0.24, spots=((-0.9, -0.24), (0.86, -0.2), (-0.92, 0.14), (0.9, 0.2), (-0.6, 0.0), (0.6, 0.0), (-0.5, 0.4), (0.5, 0.4)))
    return m


def tri_side(w, h, r=0.1):
    """Rounded triangle for trestle sides, standing on y = 0."""
    return fillet([(-w / 2, 0), (w / 2, 0), (w * 0.2, h), (-w * 0.2, h)], r, 5, closed=True)


def desk_lead_b():
    """Long two-tone top on rounded trestle sides, with a pegboard screen."""
    m = model("desk_lead_b")
    ply(m, round_rect(2.4, 1.08, 0.16, 7), 0.045, (0, 0, TOP - 0.045), bands=5)
    q = round_rect(0.66, 1.06, 0.15, 7)      # painted end field, half a millimetre proud
    m.add([(x - 0.856, y, TOP + 0.0006) for x, y in q], [tuple(range(len(q)))], PAINT, YELLOW, jitter=0)
    for s in (-1, 1):
        x = s * 0.88
        ply(m, tri_side(0.96, 0.706), 0.04, (x - 0.02, 0, 0), RIGHT, TEAL)
        for side in (-1, 1):
            with m.at((x + side * 0.0205, 0, 0), SIDES["right" if side > 0 else "left"]):
                dots(m, [(0, 0.36)], 0.13, 0.0008, CREAM, n=24)
                dots(m, [(0, 0.36)], 0.075, 0.0016, RED, n=20)
    ply(m, round_rect(1.72, 0.06, 0.025, 3), 0.03, (0, 0.30, 0.20), FRONT)
    # screen towards the visitor, pegs and a few hanging things
    ply(m, round_rect(1.70, 0.36, 0.08, 5), 0.02, (0, 0.30, 0.48), FRONT, PAINT, PINK)
    with m.at((0, 0.301, 0.48), SIDES["back"]):
        dots(m, [(-0.78 + 0.075 * i + 0.0075, -0.12 + 0.06 * j) for i in range(21) for j in range(5)], 0.0075, 0.0008, "#8a4a4a", n=6)
    # hung drawer, right of the knees
    block(m, (0.42, 0.5, 0.14), (0.60, -0.16, 0.634), RED, r=0.03)
    knob(m, (0.60, -0.41, 0.634), YELLOW, 0.022)
    desk_anchors(m, -0.54, back=0.22, spots=((-0.92, -0.25), (0.92, -0.25), (-0.92, 0.25), (0.92, 0.25), (-0.6, 0.0), (0.6, 0.0), (-0.5, 0.4), (0.5, 0.4)))
    return m


# ---------- chairs ----------
def petal_base(m, top, R=0.285):
    """Moulded five-arm base with soft round arms."""
    for i in range(5):
        with m.at(rot=(0, 0, 90 + 72 * i)):
            m.tube([(0, -0.02, 0.108), (0, -0.15, 0.1), (0, -R + 0.02, 0.078), (0, -R - 0.012, 0.072)], [0.034, 0.028, 0.023, 0.013], n=8, mat=TEAL)
            m.cyl(0.029, 0.032, (0, -R, 0.029), AXIS["x"], n=12, bev=0.009, mat=TEAL, col=SMOKE)
            m.cyl(0.012, 0.04, (0, -R, 0.05), n=8, mat=TEAL)
    m.lathe([(0.04, 0.085), (0.052, 0.1), (0.045, 0.14), (0.034, 0.16), (0.032, 0.25), (0.02, 0.256), (0.02, top)], n=14, mat=TEAL)
    m.cyl(0.13, 0.024, (0, 0, top), n=16, bev=0.008, mat=TEAL)


def tablet(m, w, h, t, loc, rot, mat=CORAL, col=None, r=None):
    """Upright pill-shaped cushion: w wide, h high, t thick (local Y)."""
    P = round_rect(w, h, r or min(w, h) * 0.479, 6)
    n = len(P)
    rows = [(0.05, -0.5), (0.022, -0.36), (0.004, -0.14), (0.004, 0.14), (0.022, 0.36), (0.05, 0.5)]
    V = [(x, y, z * t) for d, z in rows for x, y in offset(P, d * min(1, t / 0.09))]
    F = [tuple(range(n))[::-1], tuple(range(5 * n, 6 * n))]
    F += [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(5) for k in range(n)]
    with m.at(loc, rot):
        with m.at(rot=FRONT):
            m.add(V, F, mat, col)


def office_chair_a():
    """Soft task chair: pill back, round seat, looped turquoise arms."""
    m = model("office_chair_a")
    petal_base(m, 0.365)
    pad(m, (0.54, 0.52, 0.095), (0, -0.02, 0.4125), r=0.042, crown=0.012, grid=(3, 3))
    piping(m, 0.538, 0.518, (0, -0.02, 0.41), corner=0.08, r=0.006)
    tablet(m, 0.50, 0.40, 0.085, (0, 0.265, 0.79), (-9, 0, 0), CLOTH, YELLOW, r=0.15)
    tablet(m, 0.40, 0.14, 0.09, (0, 0.225, 0.565), (-7, 0, 0), CORAL)
    m.tube(fillet([(0, 0.1, 0.365), (0, 0.315, 0.365), (0, 0.285, 0.55), (0, 0.335, 0.86)], 0.08, 5), 0.018, n=8, mat=TEAL)
    for s in (-1, 1):
        x = s * 0.325
        m.tube(fillet([(s * 0.20, 0.03, 0.362), (x, 0.03, 0.362), (x, 0.03, 0.655)], 0.07, 4), 0.017, n=8, mat=TEAL)
        pad(m, (0.075, 0.27, 0.036), (x, -0.01, 0.67), r=0.017, crown=0.001, grid=(1, 1), mat=TEAL, col="#d8f0ec")
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def office_chair_b():
    """Playful stool-chair: round seat and three coloured rolls as a back."""
    m = model("office_chair_b")
    petal_base(m, 0.36, 0.27)
    round_pad(m, [(0, -0.05), (0.2, -0.05), (0.245, -0.036), (0.265, 0), (0.245, 0.034), (0.18, 0.047), (0, 0.05)], (0, -0.01, 0.41), n=26, mat=CORAL)
    m.tube([(x, y - 0.01, 0.41) for x, y in circle(0.266, 26)], 0.006, n=5, mat=CORAL, closed=True)
    for s in (-1, 1):
        m.tube(fillet([(s * 0.12, 0.05, 0.365), (s * 0.12, 0.285, 0.365), (s * 0.12, 0.315, 0.93)], 0.07, 5), 0.013, n=8, mat=TEAL)
    for z, w, c in ((0.60, 0.40, NAVY), (0.725, 0.46, YELLOW), (0.85, 0.40, PINK)):
        y = 0.292 + (z - 0.365) * 0.053 - 0.04
        r, h = 0.058, w / 2
        m.lathe([(0, -h), (r * 0.6, -h + 0.008), (r * 0.93, -h + 0.03), (r, -h + 0.06), (r, h - 0.06), (r * 0.93, h - 0.03), (r * 0.6, h - 0.008), (0, h)], (0, y, z), (0, 90, 0), n=14, mat=CLOTH, col=c)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_a():
    """Bent ply shell with a painted front on hairpin legs, round seat pad."""
    m = model("meeting_chair_a")
    side = spline([(-0.245, 0.395), (-0.21, 0.415), (-0.05, 0.418), (0.10, 0.418), (0.19, 0.45), (0.235, 0.55), (0.265, 0.72), (0.295, 0.87)], 3)
    w = lambda s: 0.48 - 0.12 * math.exp(-((s - 0.52) / 0.09) ** 2)
    shell(m, side, 0.48, 0.02, PLY, e=0.004, cr=0.13, nu=2, width=w)
    f = ride([(p.x, p.y) for p in side])           # painted face of the back
    P = []
    for i in range(9):
        p, n = f(0.62 + 0.36 * i / 8)
        P.append(p + n * 0.0145)
    shell(Dyed(m, lambda *q: YELLOW), P, 0.40, 0.012, PAINT, e=0.003, cr=0.1, nu=1, width=lambda s: 0.36 + 0.05 * s)
    round_pad(m, [(0, -0.016), (0.17, -0.016), (0.195, -0.002), (0.18, 0.012), (0.1, 0.018), (0, 0.018)], (0, -0.03, 0.442), n=22, mat=CORAL)
    m.box((0.28, 0.28, 0.012), (0, -0.01, 0.402), mat=PAINT, col=NAVY, r=0.003)
    for sx in (-1, 1):
        for sy in (-1, 1):
            hairpin(m, sx * 0.13, sy * 0.12 - 0.01, 0.404, (sx * 0.10, sy * 0.10), 0.05, 0.007, PAINT, NAVY)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


def meeting_chair_b():
    """Geometry chair: half-moon back, round-cornered seat, four fat pegs."""
    m = model("meeting_chair_b")
    ply(m, round_rect(0.48, 0.46, 0.12, 5), 0.03, (0, 0, 0.395))
    pad(m, (0.44, 0.42, 0.045), (0, -0.01, 0.4375), r=0.018, crown=0.008, grid=(3, 3))
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.tube([(sx * 0.17, sy * 0.16, 0.397), (sx * 0.215, sy * 0.21, 0.0)], [0.029, 0.019], n=10, mat=TEAL)
        m.tube([(sx * 0.11, 0.195, 0.40), (sx * 0.11, 0.265, 0.72)], 0.014, n=8, mat=TEAL)
    moon = [(0.26 * math.cos(a), 0.25 * math.sin(a)) for a in (math.pi * k / 14 for k in range(15))]
    moon = fillet([(0.262, -0.03)] + moon[1:-1] + [(-0.262, -0.03)], 0.03, 3, closed=True)
    ply(m, moon, 0.028, (0, 0.268, 0.63), (90 - 12, 0, 0), TEAL)
    m.anchor("seat_anchor", (0, -0.03, SEAT))
    return m


# ---------- soft seating ----------
def sofa_anchors(m, step, y=-0.16):
    for i in (-1, 0, 1):
        m.anchor("seat_anchor" if i == -1 else f"seat_anchor_{i + 2}", (i * step, y, SEAT))


def sofa_a():
    """Colour-block modules: three seat cubes, pill backs, drum arms."""
    m = model("sofa_a")
    ply(m, round_rect(2.0, 0.74, 0.08, 4), 0.036, (0, 0, 0.084))
    for x in (-0.86, 0, 0.86):
        for y in (-0.27, 0.27):
            m.cyl(0.04, 0.086, (x, y, 0.043), n=14, bev=0.008, mat=PLY)
    for i, (seat, back) in enumerate((((CORAL, None), (CLOTH, PINK)), ((CLOTH, YELLOW), (CORAL, None)), ((CLOTH, BLUE), (CLOTH, NAVY)))):
        x = (i - 1) * 0.655
        pad(m, (0.65, 0.80, 0.345), (x, -0.02, 0.2875), r=0.065, crown=0.012, grid=(3, 3), rs=3, mat=seat[0], col=seat[1])
        tablet(m, 0.635, 0.50, 0.19, (x, 0.315, 0.63), (-8, 0, 0), *back, r=0.17)
    for s, c in ((-1, YELLOW), (1, PINK)):          # upright drums as arms
        x = s * 1.07
        round_pad(m, [(0, 0.13), (0.125, 0.13), (0.15, 0.155), (0.155, 0.2), (0.155, 0.585), (0.145, 0.625), (0.11, 0.647), (0, 0.652)], (x, -0.02, 0), n=20, sy=2.35, mat=CLOTH, col=c)
        m.tube([(x + px * 0.148, -0.02 + py * 0.148 * 2.36, 0.62) for px, py in circle(1, 24)], 0.006, n=5, mat=CLOTH, col=c, closed=True)
        for y in (-0.22, 0.2):
            m.cyl(0.035, 0.134, (x, y, 0.067), n=12, bev=0.008, mat=PLY)
    sofa_anchors(m, 0.655)
    return m


def sofa_b():
    """Cloud sofa: scalloped back and arms, one long bench seat, ball feet."""
    m = model("sofa_b")
    ball_feet(m, [(x, y) for x in (-0.9, 0, 0.9) for y in (-0.27, 0.27)], 0.05, None, TEAL)
    pad(m, (2.16, 0.80, 0.16), (0, 0, 0.165), r=0.06, crown=0, grid=(1, 1), rs=3)
    for i in (-1, 0, 1):
        pad(m, (0.632, 0.66, 0.225), (i * 0.627, -0.07, 0.3475), r=0.075, crown=0.014, grid=(3, 3), rs=3)
    # lobes: x, y, radius, top, tint
    for k in range(7):
        x = (k - 3) * 0.292
        top = 0.86 - 0.035 * abs(k - 3) + (0.03 if k % 2 else 0)
        r = 0.158
        round_pad(m, [(0, 0.1), (r * 0.8, 0.1), (r, 0.16), (r, top - 0.13), (r * 0.9, top - 0.055), (r * 0.62, top - 0.012), (0, top)], (x, 0.315, 0), n=16, sy=0.82, mat=CORAL)
    for s in (-1, 1):
        for j, (y, top) in enumerate(((0.13, 0.69), (-0.10, 0.64), (-0.31, 0.60))):
            r = 0.145
            round_pad(m, [(0, 0.1), (r * 0.8, 0.1), (r, 0.16), (r, top - 0.12), (r * 0.9, top - 0.05), (r * 0.62, top - 0.012), (0, top)], (s * 1.03, y, 0), n=16, sy=1.0, mat=CORAL)
    # loose shapes: ball, triangle, disc
    m.ball(0.125, (-0.72, 0.03, 0.575), n=18, rings=10, mat=CLOTH, col=YELLOW)
    tablet(m, 0.34, 0.34, 0.12, (0.70, 0.105, 0.625), (-20, 0, -8), CLOTH, BLUE)
    tablet(m, 0.27, 0.27, 0.11, (0.50, 0.02, 0.59), (-26, 0, 10), CLOTH, PINK, r=0.07)
    sofa_anchors(m, 0.627)
    return m


def armchair_a():
    """Bean bag with a raised back, contrast panels, seams and a grab loop."""
    m = model("armchair_a")
    n = 26
    front = [(0.33, 0.0), (0.45, 0.06), (0.485, 0.17), (0.475, 0.28), (0.44, 0.37), (0.385, 0.43), (0.31, 0.46), (0.24, 0.468), (0.17, 0.465), (0.08, 0.46)]
    back = [(0.33, 0.0), (0.44, 0.06), (0.475, 0.19), (0.47, 0.38), (0.445, 0.58), (0.41, 0.76), (0.34, 0.87), (0.25, 0.83), (0.19, 0.64), (0.10, 0.475)]
    V, rows = [], len(front)

    def lift(a):
        c = (1 + math.sin(a)) / 2           # 1 behind the sitter
        return c * c * (3 - 2 * c)

    for f, b in zip(front, back):
        for k in range(n):
            a = 2 * math.pi * (k + 0.5) / n
            t = lift(a)
            r = f[0] * (1 - t) + b[0] * t
            r *= 1 + 0.012 * math.sin(5 * a + 9 * f[1])            # filling
            V.append((r * math.cos(a), r * math.sin(a) * 0.98 - 0.02, f[1] * (1 - t) + b[1] * t))
    V += [(0, -0.02, 0.458), (0, -0.02, 0)]
    c = len(V) - 2
    quad = lambda i, k: (i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k)
    # sides: panels in turn coral / yellow, seat and inner back coral
    F = {CORAL: [], CLOTH: []}
    for i in range(rows - 1):
        for k in range(n):
            yellow = i < 6 and (3 <= k < 10 or 16 <= k < 23)       # between the seams
            F[CLOTH if yellow else CORAL].append(quad(i, k))
    F[CORAL] += [((rows - 1) * n + k, (rows - 1) * n + (k + 1) % n, c) for k in range(n)]
    F[CORAL] += [((k + 1) % n, k, c + 1) for k in range(n)]
    m.add(V, F[CORAL], CORAL, jitter=0)
    m.add(V, F[CLOTH], CLOTH, YELLOW, jitter=0)
    P = lambda i, k: Vector(V[i * n + k % n]) * 1.004
    m.tube([P(6, k)[:] for k in range(n)], 0.008, n=5, mat=TEAL, closed=True)      # top seam
    for k in (3, 10, 16, 23):
        m.tube([P(i, k)[:] for i in range(7)], 0.006, n=5, mat=TEAL)
    q = P(6, 6)
    m.tube([(-0.06, q.y + 0.01, q.z - 0.01), (-0.05, q.y + 0.05, q.z + 0.045), (0.05, q.y + 0.05, q.z + 0.045), (0.06, q.y + 0.01, q.z - 0.01)], 0.011, n=6, mat=TEAL)
    m.anchor("seat_anchor", (0, -0.12, SEAT))
    return m


def armchair_b():
    """Lollipop chair: big disc back, drum seat, two ball arm rests."""
    m = model("armchair_b")
    for sx in (-1, 1):
        for sy in (-1, 1):
            m.tube([(sx * 0.19, sy * 0.19, 0.2), (sx * 0.27, sy * 0.26, 0.0)], [0.032, 0.018], n=10, mat=PLY)
    ply(m, circle(0.31, 28), 0.03, (0, 0, 0.18))
    round_pad(m, [(0, 0.208), (0.33, 0.208), (0.372, 0.235), (0.385, 0.30), (0.385, 0.375), (0.365, 0.43), (0.3, 0.455), (0.15, 0.46), (0, 0.46)], (0, -0.04, 0), n=28, mat=CORAL)
    for z, r in ((0.245, 0.377), (0.42, 0.372)):
        m.tube([(x, y - 0.04, z) for x, y in circle(r, 28)], 0.0065, n=5, mat=CORAL, closed=True)
    with m.at((0, 0.30, 0.68), (90 - 13, 0, 0)):
        round_pad(m, [(0, -0.085), (0.27, -0.085), (0.335, -0.065), (0.365, 0), (0.335, 0.06), (0.25, 0.08), (0.12, 0.075), (0, 0.068)], n=30, mat=CLOTH, col=YELLOW)
        m.tube([(x, y, 0) for x, y in circle(0.366, 30)], 0.007, n=5, mat=CLOTH, col=YELLOW, closed=True)
        round_pad(m, [(0, 0.05), (0.04, 0.074), (0.032, 0.084), (0, 0.088)], n=12, mat=CORAL)
    for s, c in ((-1, BLUE), (1, PINK)):
        m.tube([(s * 0.36, 0.0, 0.40), (s * 0.40, -0.02, 0.56)], 0.028, n=8, mat=PLY)
        m.ball(0.092, (s * 0.405, -0.03, 0.60), n=16, rings=10, mat=CLOTH, col=c)
    m.anchor("seat_anchor", (0, -0.1, SEAT))
    return m


# ---------- tables ----------
def superellipse(a, b, p=2.8, n=44):
    out = []
    for k in range(n):
        t = 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        out.append((a * math.copysign(abs(c) ** (2 / p), c), b * math.copysign(abs(s) ** (2 / p), s)))
    return out


def meeting_table_a():
    """Large soft-cornered table; every fat leg has its own colour."""
    m = model("meeting_table_a")
    ply(m, superellipse(1.42, 0.62), 0.045, (0, 0, TOP - 0.045), bands=5)
    m.box((2.0, 0.5, 0.03), (0, 0, 0.69), mat=TEAL, r=0.01)
    for (x, y), c in zip(corners(0.95, 0.30), (RED, YELLOW, BLUE, PINK)):
        sx, sy = math.copysign(1, x), math.copysign(1, y)
        m.tube([(x, y, 0.706), (x + sx * 0.07, y + sy * 0.06, 0.02), (x + sx * 0.072, y + sy * 0.062, 0.0)], [0.075, 0.05, 0.043], n=18, mat=PAINT, col=c, jitter=0.02)
        m.cyl(0.095, 0.02, (x, y, 0.697), n=18, bev=0.005, mat=TEAL)
    # inlaid dots and a cable cup in the middle
    with m.at((0, 0, TOP)):
        for x, r, c in ((-0.34, 0.12, YELLOW), (-0.12, 0.075, RED), (0.30, 0.10, BLUE)):
            dots(m, [(x, 0)], r, 0.0008, c, n=26)
    m.lathe([(0.05, 0), (0.05, 0.004), (0.038, 0.005), (0.036, 0.0015), (0, 0.0015)], (0.08, 0, TOP), n=18, mat=TEAL, col=SMOKE)
    chairs = [(x, s * 0.86) for s in (-1, 1) for x in (-0.8, 0, 0.8)] + [(-1.66, 0), (1.66, 0)]
    for i, (x, y) in enumerate(chairs):
        d = (0, -y) if abs(y) > 0.1 else (-x, 0)
        m.anchor(f"chair_{i + 1}", (x, y, 0), yaw=math.degrees(math.atan2(d[0], -d[1])))
    surfaces(m, [(x, y, TOP) for y in (-0.38, 0.38) for x in (-0.8, 0, 0.8)] + [(x, 0, TOP) for x in (-1.15, 1.15, -0.6, 0.6)])
    return m


def flower(R, k=8, amp=0.035, n=64):
    return [(R * (1 + amp * math.cos(k * t)) * math.cos(t), R * (1 + amp * math.cos(k * t)) * math.sin(t)) for t in (2 * math.pi * i / n for i in range(n))]


def meeting_table_b():
    """Flower-shaped table on a stack of cone, ball and disc."""
    m = model("meeting_table_b")
    ply(m, flower(0.82), 0.042, (0, 0, TOP - 0.042), bands=5)
    m.lathe([(0, 0), (0.40, 0), (0.415, 0.012), (0.415, 0.035), (0.40, 0.05), (0, 0.05)], n=36, mat=PAINT, col=YELLOW)
    m.lathe([(0.30, 0.048), (0.305, 0.06), (0.115, 0.345), (0.10, 0.352), (0, 0.352)], n=32, mat=TEAL)
    m.ball(0.125, (0, 0, 0.455), n=24, rings=12, mat=PAINT, col=RED)
    m.lathe([(0, 0.555), (0.08, 0.555), (0.10, 0.565), (0.33, 0.69), (0.33, 0.709), (0, 0.709)], n=32, mat=TEAL)
    with m.at((0, 0, TOP)):
        dots(m, [(0, 0)], 0.17, 0.0008, YELLOW, n=32)
    for k in range(6):
        a = math.radians(-90 + 60 * k)
        m.anchor(f"chair_{k + 1}", (1.08 * math.cos(a), 1.08 * math.sin(a), 0), yaw=180 + 60 * k if k < 3 else 60 * k - 180)
        m.anchor(f"surface_{k + 1}", (0.55 * math.cos(a), 0.55 * math.sin(a), TOP))
    m.anchor("surface_7", (0, 0, TOP))
    return m


def coffee_table_a():
    """Pair of pebbles on hairpins, the small painted one tucked under."""
    m = model("coffee_table_a")
    z = 0.42
    P = smooth_blob([(-0.50, -0.05), (-0.36, -0.30), (0.0, -0.33), (0.30, -0.26), (0.42, 0.02), (0.28, 0.27), (-0.06, 0.32), (-0.38, 0.24)], 5)
    ply(m, [(x - 0.12, y + 0.03) for x, y in P], 0.032, (0, 0, z - 0.032), bands=5)
    for x, y, a, b in ((-0.44, -0.12, -0.06, -0.05), (0.06, -0.14, 0.03, -0.07), (-0.14, 0.24, 0.0, 0.05)):
        hairpin(m, x, y, z - 0.032, (a, b), 0.07, 0.0085)
    q = 0.31
    ply(m, [(x + 0.36, y - 0.10) for x, y in circle(0.27, 30)], 0.028, (0, 0, q - 0.028), (0, 0, 0), PAINT, YELLOW)
    for k in range(3):
        a = math.radians(-30 + 120 * k)
        hairpin(m, 0.36 + 0.15 * math.cos(a), -0.10 + 0.15 * math.sin(a), q - 0.028, (0.06 * math.cos(a), 0.06 * math.sin(a)), 0.045, 0.0075)
    surfaces(m, [(-0.40, -0.05, z), (-0.1, 0.18, z), (-0.05, -0.12, z), (-0.32, 0.16, z), (0.44, -0.12, q)])
    return m


def coffee_table_b():
    """Low bench table on two rainbow arches."""
    m = model("coffee_table_b")
    z = 0.4
    ply(m, round_rect(1.2, 0.62, 0.2, 7), 0.036, (0, 0, z - 0.036), bands=5)
    for s in (-1, 1):
        x = s * 0.36
        m.prism(arch(0.56, 0.365, 0.085, 9), 0.09, (x - 0.045, 0, 0), RIGHT, mat=TEAL, r=0.01, jitter=0.02)
        m.prism(arch(0.385, 0.2785, 0.07, 9), 0.08, (x - 0.04, 0, 0), RIGHT, mat=PAINT, col=YELLOW, r=0.008, jitter=0.02)
        m.prism(arch(0.24, 0.206, 0.055, 9), 0.07, (x - 0.035, 0, 0), RIGHT, mat=PAINT, col=RED, r=0.008, jitter=0.02)
    surfaces(m, [(-0.3, -0.12, z), (0.3, 0.12, z), (0.0, -0.14, z), (-0.05, 0.16, z), (0.42, -0.12, z), (-0.45, 0.1, z)])
    return m


def side_table_a():
    """Round tray on three crossed dowels whose ends show in the top."""
    m = model("side_table_a")
    z = 0.54
    ply(m, circle(0.24, 32), 0.03, (0, 0, z - 0.03), (0, 0, 0), TEAL)
    for k, c in enumerate((RED, YELLOW, NAVY)):
        with m.at(rot=(0, 0, 90 + 120 * k)):
            a, b = Vector((0.17, 0.045, z + 0.004)), Vector((-0.13, 0.045, 0.0))
            m.tube([a[:], b[:]], 0.019, n=12, mat=PAINT, col=c)
    m.cyl(0.075, 0.03, (0, 0, 0.275), n=18, bev=0.008, mat=PLY)
    surfaces(m, [(0, 0, z), (-0.09, -0.08, z), (0.08, 0.05, z)])
    return m


def side_table_b():
    """Rounded cube with a round porthole, magazines inside, on ball feet."""
    m = model("side_table_b")
    z, w, d = 0.52, 0.46, 0.44
    # ring-shaped case: outer rounded square, inner rounded square
    o, i = round_rect(w, w, 0.09, 5), round_rect(w - 0.07, w - 0.07, 0.06, 5)
    n = len(o)
    V = [(x, y, h) for P, h in ((offset(o, 0.008), 0), (o, 0.008), (o, d - 0.008), (offset(o, 0.008), d), (i, d), (i, 0)) for x, y in P]
    F = [(a * n + k, a * n + (k + 1) % n, b * n + (k + 1) % n, b * n + k) for a, b in ((0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0)) for k in range(n)]
    zc = z - w / 2
    with m.at((0, d / 2, zc), FRONT):
        m.add(V, F, TEAL)
        m.prism(i, 0.02, (0, 0, 0.01), mat=PAINT, col=YELLOW, r=0)
    ply(m, round_rect(w - 0.10, d - 0.06, 0.05, 4), 0.014, (0, 0, z - 0.002))      # birch inlay on top
    ball_feet(m, corners(0.15, 0.14), 0.0325, (RED,))
    y0 = zc - w / 2 + 0.035
    for k, c in enumerate((PINK, CREAM, RED, NAVY)):
        m.box((0.30 - 0.02 * k, 0.24, 0.018), (0.01 * (k % 2), -0.04, y0 + 0.009 + 0.0185 * k), (0, 0, 4 - 5 * k), mat=PAINT, col=c, r=0.003)
    s = z + 0.012
    surfaces(m, [(0, 0, s), (-0.11, -0.1, s), (0.11, 0.1, s)])
    return m


# ---------- storage ----------
COVERS = (RED, YELLOW, BLUE, NAVY, PINK, CREAM, MINT, "#7b5ea7", "#e98a2f", "#3f8f5f")


def rainbow_row(m, x0, x1, y, z, hmax, depth, lean=True):
    """Bright standing books from x0 to x1."""
    R, x = m.rng, x0
    end = x1 - (0.09 if lean else 0)
    while True:
        w = R.uniform(0.022, 0.052)
        if x + w > end:
            break
        book(m, w - 0.001, depth * R.uniform(0.75, 0.95), hmax * R.uniform(0.68, 0.96), (x, y + R.uniform(0, 0.012), z), col=R.choice(COVERS))
        x += w
    if lean:
        h = hmax * 0.8
        book(m, 0.028, depth * 0.85, h, (x + h * math.sin(math.radians(11)), y + 0.004, z), (0, -11, 0), col=R.choice(COVERS))


def pile(m, x, y, z, n, w=0.24, d=0.18):
    """Lying books; returns the height."""
    for k in range(n):
        t = m.rng.uniform(0.024, 0.038)
        with m.at((x, y, z), (0, 0, m.rng.uniform(-6, 6))):
            c = COVERS[(k * 3 + n) % len(COVERS)]
            m.box((w, d, t - 0.001), (0, 0, t / 2), mat=PAINT, col=c, r=0.003)
            m.box((w - 0.016, 0.004, t - 0.011), (0.0, d / 2, t / 2), mat=PAINT, col=CREAM, r=0)
        z += t
    return z


def pot(m, loc, h=0.14, col=RED, stripe=CREAM):
    """Round vase with a painted belt."""
    m.lathe([(0, 0), (0.28 * h, 0), (0.42 * h, 0.2 * h), (0.45 * h, 0.45 * h), (0.36 * h, 0.75 * h), (0.2 * h, 0.9 * h), (0.24 * h, h), (0.18 * h, h), (0, 0.85 * h)], loc, n=14, mat=PAINT, col=col)
    m.lathe([(0.44 * h, 0.36 * h), (0.457 * h, 0.4 * h), (0.457 * h, 0.5 * h), (0.43 * h, 0.55 * h)], loc, n=14, mat=PAINT, col=stripe)


def toy(m, loc, kind):
    """Small desk toys: stacked rings, a cube tower, a cactus."""
    with m.at(loc):
        if kind == "rings":
            for k, (r, c) in enumerate(((0.055, NAVY), (0.047, BLUE), (0.039, YELLOW), (0.031, RED))):
                m.lathe([(r * 0.4, 0), (r * 0.85, 0), (r, 0.014), (r * 0.85, 0.028), (r * 0.4, 0.028)], (0, 0, 0.028 * k), n=14, mat=PAINT, col=c)
            m.ball(0.02, (0, 0, 0.126), n=10, rings=6, mat=PAINT, col=PINK)
        elif kind == "cubes":
            for k, (s, c, a) in enumerate(((0.085, YELLOW, 8), (0.07, RED, -14), (0.055, BLUE, 25))):
                m.box((s, s, s), (0, 0, sum((0.085, 0.07, 0.055)[:k]) + s / 2), (0, 0, a), mat=PAINT, col=c, r=0.008)
        else:
            m.lathe([(0, 0), (0.035, 0), (0.046, 0.06), (0.04, 0.06), (0, 0.052)], n=12, mat=PAINT, col=PINK)
            m.lathe([(0.026, 0.05), (0.034, 0.09), (0.03, 0.15), (0.014, 0.172), (0, 0.175)], n=9, mat=PAINT, col="#4f9a5b", flat=True)
            m.tube([(0.02, 0, 0.1), (0.055, 0, 0.105), (0.058, 0, 0.145)], [0.011, 0.012, 0.009], n=7, mat=PAINT, col="#4f9a5b")


def bookshelf_a():
    """Staggered cubbies with painted backs, full of bright books and toys."""
    m = model("bookshelf_a")
    W, D, H, t, z0 = 1.36, 0.34, 1.96, 0.026, 0.07
    ply(m, round_rect(W, D, 0.03, 2), t, (0, 0, z0))
    ply(m, round_rect(W + 0.03, D + 0.02, 0.04, 3), 0.03, (0, 0, H - 0.03), bands=5)
    for s in (-1, 1):
        ply(m, round_rect(D, H - z0 - t - 0.03, 0.01, 1), t, (s * (W / 2 - t / 2) - t / 2, 0, (H - 0.03 + z0 + t) / 2), RIGHT, TEAL)
    ball_feet(m, corners(W / 2 - 0.1, D / 2 - 0.07), 0.0355)
    L = [z0 + t + (H - 0.03 - z0 - t) * k / 5 for k in range(6)]
    split = ((-0.12,), (-0.3, 0.24), (0.14,), (-0.16, 0.34), (-0.04,))
    back = ((YELLOW, PINK), (MINT, CREAM, RED), (PINK, BLUE), (RED, YELLOW, MINT), (BLUE, YELLOW))
    X = W / 2 - t
    cells = {}
    for i in range(5):
        a, b = L[i], L[i + 1] - (t if i < 4 else 0)
        if i:
            ply(m, round_rect(2 * X, D - 0.02, 0.005, 1), t, (0, 0, a - t), r=0.003)
        xs = [-X, *split[i], X]
        for x in split[i]:
            ply(m, round_rect(D - 0.03, b - a, 0.005, 1), 0.022, (x - 0.011, 0.0, (a + b) / 2), RIGHT, r=0.003)
        for j in range(len(xs) - 1):
            l, r = xs[j] + (0.011 if j else 0), xs[j + 1] - (0.011 if j < len(xs) - 2 else 0)
            m.box((r - l, 0.012, b - a), ((l + r) / 2, D / 2 - 0.016, (a + b) / 2), mat=PAINT, col=back[i][j], r=0, jitter=0)
            cells[i, j] = (l + 0.006, r - 0.006, a, b - a)
    y, dp = -0.13, 0.235
    fill = lambda c, u=0.0, v=1.0, lean=True: rainbow_row(m, c[0] + (c[1] - c[0]) * u, c[0] + (c[1] - c[0]) * v, y, c[2], c[3] * 0.95, dp, lean)
    mid = lambda c, u: (c[0] + (c[1] - c[0]) * u, -0.02, c[2])
    fill(cells[0, 0])
    block(m, (0.30, 0.25, 0.21), (cells[0, 1][0] + 0.18, -0.01, cells[0, 1][2] + 0.105), YELLOW, r=0.025)      # toy box
    block(m, (0.31, 0.26, 0.04), (cells[0, 1][0] + 0.18, -0.01, cells[0, 1][2] + 0.225), RED, r=0.015)
    fill(cells[0, 1], 0.50, 1, False)
    pot(m, mid(cells[1, 0], 0.5), 0.24, BLUE)
    fill(cells[1, 1])
    toy(m, mid(cells[1, 2], 0.3), "cactus")
    fill(cells[1, 2], 0.5, 1, False)
    fill(cells[2, 0], 0, 0.62)
    toy(m, mid(cells[2, 0], 0.82), "rings")
    fill(cells[2, 1])
    fill(cells[3, 0], 0, 1, False)
    pile(m, *mid(cells[3, 1], 0.3), 4)
    toy(m, mid(cells[3, 1], 0.76), "cubes")
    fill(cells[3, 2], 0, 1)
    fill(cells[4, 0], 0, 0.7)
    pot(m, mid(cells[4, 0], 0.86), 0.17, YELLOW, RED)
    fill(cells[4, 1], 0.35, 1)
    toy(m, mid(cells[4, 1], 0.16), "cactus")
    surfaces(m, [(x, 0, H) for x in (-0.45, 0, 0.45)])
    return m


def bookshelf_b():
    """Free-standing pegboard with dowels, shelves you could move, mostly free."""
    m = model("bookshelf_b")
    W, H, yb = 1.36, 1.92, 0.13
    ply(m, round_rect(W, H - 0.05, 0.14, 6), 0.024, (0, yb + 0.024, 0.05 + (H - 0.05) / 2), FRONT, TEAL)
    with m.at((0, yb, 0), FRONT):
        dots(m, [(-0.6 + 0.1 * i, 0.32 + 0.105 * j) for i in range(13) for j in range(15)], 0.0125, 0.0008, "#1f4a4c", n=6)
    for s in (-1, 1):           # feet
        o = fillet([(-0.21, 0), (0.24, 0), (0.24, 0.05), (0.185, 0.42), (0.10, 0.42), (0.10, 0.12), (-0.21, 0.07)], 0.035, 3, closed=True)
        ply(m, [(y, z) for y, z in o], 0.036, (s * 0.46 - 0.018, 0.0, 0), RIGHT)
    L = [(0.16, -0.0, 1.26), (0.60, 0.13, 0.98), (1.00, -0.13, 0.98), (1.42, 0.0, 1.2)]
    for z, x, w in L:
        ply(m, round_rect(w, 0.28, 0.05, 4), 0.026, (x, yb - 0.14, z - 0.026))
        for q in (-1, 1) if z > 0.2 else ():
            m.cyl(0.013, 0.25, (x + q * w * 0.36, yb - 0.125, z - 0.04), AXIS["y"], n=10, mat=PAINT, col=YELLOW)
            m.ball(0.019, (x + q * w * 0.36, yb - 0.25, z - 0.04), n=10, rings=6, mat=PAINT, col=YELLOW)
    # loose pegs with things on them
    for x, z, c in ((-0.55, 0.74, RED), (0.55, 1.15, RED), (-0.3, 1.72, YELLOW), (-0.1, 1.72, PINK), (0.4, 1.72, YELLOW)):
        m.cyl(0.012, 0.09, (x, yb - 0.045, z), AXIS["y"], n=8, mat=PAINT, col=c)
        m.ball(0.017, (x, yb - 0.09, z), n=8, rings=6, mat=PAINT, col=c)
    m.tube([(-0.55 + 0.055 * math.sin(a), yb - 0.05, 0.684 + 0.055 * math.cos(a)) for a in (2 * math.pi * k / 16 for k in range(16))], 0.011, n=6, mat=PAINT, col=CREAM, closed=True)   # tape roll
    rainbow_row(m, 0.20, 0.58, yb - 0.24, 0.60, 0.30, 0.22)
    pot(m, (-0.42, yb - 0.13, 1.0), 0.2, RED)
    toy(m, (0.44, yb - 0.13, 1.42), "rings")
    block(m, (0.30, 0.22, 0.17), (-0.36, yb - 0.14, 0.245), YELLOW, r=0.025)
    free = [(0.0, 0), (0.38, 0), (-0.2, 1), (0.05, 1), (-0.15, 2), (0.15, 2), (-0.42, 3), (-0.1, 3), (0.2, 3)]
    surfaces(m, [(x, yb - 0.14, L[i][0]) for x, i in free])
    return m


def cabinet_a():
    """Sideboard with four painted doors: quarter circles that form a pattern."""
    m = model("cabinet_a")
    W, D, z0, H = 1.76, 0.46, 0.2, 0.8
    ply(m, round_rect(W + 0.03, D + 0.02, 0.05, 4), 0.036, (0, 0, H - 0.036), bands=5)
    m.box((W, D - 0.03, H - z0 - 0.036), (0, 0.012, (z0 + H - 0.036) / 2), mat=PLY, r=0.01, seg=2)
    f, h = -D / 2 + 0.027, H - z0 - 0.036
    w = (W - 0.05) / 4
    look = ((YELLOW, RED, 0), (PINK, NAVY, 1), (CREAM, BLUE, 2), (RED, YELLOW, 3))
    for i, (base, shape, turn) in enumerate(look):
        x = -W / 2 + 0.025 + w * (i + 0.5)
        m.box((w - 0.006, 0.022, h - 0.04), (x, f - 0.008, (z0 + H - 0.036) / 2), mat=PAINT, col=base, r=0.006, seg=2, jitter=0)
        with m.at((x, f - 0.019, (z0 + H - 0.036) / 2), FRONT):
            q, R = w / 2 - 0.012, w - 0.03
            sx, sy = ((-1, -1), (1, -1), (-1, 1), (1, 1))[turn]
            hz = h / 2 - 0.032
            arc = [(sx * (-q), sy * (-hz))] + [(sx * (-q + R * math.cos(a)), sy * (-hz + R * math.sin(a))) for a in (math.pi / 2 * k / 12 for k in range(13))]
            if sx * sy < 0:
                arc = arc[::-1]
            m.add([(px, py, 0.0009) for px, py in arc], [tuple(range(len(arc)))], PAINT, shape, jitter=0)
        s = 1 if i % 2 == 0 else -1
        knob(m, (x + s * (w / 2 - 0.045), f - 0.018, 0.50), CREAM if base != CREAM else RED, 0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            hairpin(m, sx * 0.72, sy * 0.13, z0 + 0.002, (sx * 0.05, sy * 0.045), 0.055, 0.0085)
    surfaces(m, [(x, 0, H) for x in (-0.66, -0.33, 0, 0.33, 0.66)])
    return m


def cabinet_b():
    """Wobbly tower: painted drawers stacked slightly off centre."""
    m = model("cabinet_b")
    ply(m, round_rect(0.84, 0.46, 0.08, 4), 0.034, (0, 0, 0.056), bands=3)
    ball_feet(m, corners(0.32, 0.15), 0.0285, None, TEAL)
    z = 0.09
    rows = ((0.27, 0.76, 0.02, (None,)), (0.23, 0.70, -0.045, (YELLOW,)), (0.24, 0.78, 0.03, (RED, PINK)), (0.20, 0.68, -0.02, (NAVY,)), (0.20, 0.74, 0.035, (CREAM, MINT)))
    for i, (h, w, x, cs) in enumerate(rows):
        n = len(cs)
        for j, c in enumerate(cs):
            q = w / n
            cx = x - w / 2 + q * (j + 0.5)
            mt = PAINT if c else TEAL
            block(m, (q - 0.002, 0.42, h - 0.002), (cx, 0.0, z + h / 2), c, mt, r=0.035)
            m.box((q - 0.09, 0.014, h - 0.085), (cx, -0.211, z + h / 2), mat=mt, col=c, r=0.006, jitter=0.0)
            for s in (-1, 1) if q > 0.5 else (0,):
                knob(m, (cx + s * q * 0.24, -0.217, z + h / 2), (YELLOW, RED, CREAM, YELLOW, RED)[i], 0.021)
        z += h
    ply(m, round_rect(0.78, 0.46, 0.09, 5), 0.03, (0.02, 0, z - 0.001), bands=3)
    H = z + 0.029
    surfaces(m, [(-0.24, 0, H), (0.02, 0, H), (0.28, 0, H)])
    return m


# ---------- lamps ----------
def floor_lamp_a():
    """Totem of turned shapes with a glowing globe on top."""
    m = model("floor_lamp_a")
    parts = [("disc", 0.17, 0.045, None), ("cone", 0.10, 0.20, RED), ("ball", 0.075, 0.14, YELLOW), ("drum", 0.06, 0.22, NAVY), ("disc", 0.10, 0.03, None),
             ("ball", 0.065, 0.12, PINK), ("cone", 0.075, 0.18, YELLOW), ("drum", 0.045, 0.16, RED), ("ball", 0.055, 0.10, BLUE), ("disc", 0.085, 0.03, None)]
    z = 0.0
    for kind, r, h, c in parts:
        mt = PAINT if c else PLY
        if kind == "ball":
            m.ball(r, (0, 0, z + h / 2), n=18, rings=10, mat=mt, col=c)
        elif kind == "cone":
            m.lathe([(0, 0), (r - 0.01, 0), (r, 0.01), (r * 0.42, h - 0.006), (r * 0.34, h), (0, h)], (0, 0, z), n=20, mat=mt, col=c)
        else:
            m.cyl(r, h, (0, 0, z + h / 2), n=24 if kind == "disc" else 18, bev=0.009, mat=mt, col=c)
        z += h
    m.ball(0.15, (0, 0, z + 0.142), n=26, rings=14, mat="bulb", jitter=0)
    m.anchor("light_anchor", (0, 0, z + 0.142))
    return m


def floor_lamp_b():
    """One looping tube with a big hanging bell shade."""
    m = model("floor_lamp_b")
    x = -0.22
    m.cyl(0.17, 0.035, (x, 0, 0.0175), n=28, bev=0.012, mat=TEAL)
    # stem with a playful loop half way up
    loop = [(x + 0.09 - 0.09 * math.cos(a), 0.028 * (a / math.pi - 1), 0.88 + 0.09 * math.sin(a)) for a in (2 * math.pi * k / 16 for k in range(17))]
    stem = [(x, -0.028, z) for z in (0.03, 0.4, 0.75)] + loop + [(x, 0.028, 1.02), (x, 0.02, 1.3)]
    stem += [(x + 0.22 - 0.22 * math.cos(a), 0.02 - 0.02 * a / math.pi, 1.46 + 0.22 * math.sin(a)) for a in (math.pi * k / 12 for k in range(13))]
    m.tube(stem, 0.0135, n=10, mat=PAINT, col=RED)
    ex = x + 0.44
    m.tube([(ex, 0, 1.47), (ex, 0, 1.40)], 0.012, n=8, mat=PAINT, col=RED)
    m.ball(0.03, (ex, 0, 1.40), n=12, rings=6, mat=PAINT, col=NAVY)
    out = [(0.205, 0), (0.2, 0.02), (0.165, 0.1), (0.1, 0.17), (0.04, 0.2)]
    m.lathe([(0.02, 0.185), (0.092, 0.16), (0.155, 0.094), (0.19, 0.018), (0.195, 0), *out, (0, 0.205)], (ex, 0, 1.19), n=28, mat=PAINT, col=YELLOW)
    m.lathe([(0.207, 0.006), (0.206, 0.028)], (ex, 0, 1.19), n=28, mat=PAINT, col=CREAM)
    bulb(m, 0.062, (ex, 0, 1.235))
    m.anchor("light_anchor", (ex, 0, 1.2))
    return m


def desk_lamp_a():
    """Mushroom lamp: striped stem, dome cap over a glowing collar."""
    m = model("desk_lamp_a", ("desk",))
    m.cyl(0.07, 0.022, (0, 0, 0.011), n=24, bev=0.007, mat=PAINT, col=YELLOW)
    m.lathe([(0.05, 0.02), (0.038, 0.05), (0.032, 0.11), (0.032, 0.16)], n=18, mat=PAINT, col=CREAM)
    for z in (0.06, 0.1):
        m.lathe([(0.03, z - 0.008), (0.0385, z - 0.006), (0.0365, z + 0.006), (0.03, z + 0.008)], n=18, mat=PAINT, col=NAVY)
    m.lathe([(0, 0.15), (0.05, 0.152), (0.085, 0.17), (0.105, 0.193), (0, 0.194)], n=24, mat="bulb", jitter=0)
    m.lathe([(0.10, 0.185), (0.128, 0.184), (0.132, 0.195), (0.118, 0.24), (0.082, 0.278), (0.04, 0.296), (0, 0.3)], n=28, mat=PAINT, col=RED)
    for k in range(6):          # white spots, slightly proud of the cap
        a = 2 * math.pi * k / 6 + 0.3
        p = Vector((0.104 * math.cos(a), 0.104 * math.sin(a), 0.2595))
        rot = [math.degrees(v) for v in Vector((math.cos(a), math.sin(a), 0.95)).to_track_quat("Z", "Y").to_euler()]
        m.lathe([(0.0165, -0.002), (0.012, 0.0025), (0, 0.004)], p, rot, n=10, mat=PAINT, col=CREAM)
    m.lathe([(0.02, -0.003), (0.014, 0.002), (0, 0.0035)], (0, 0, 0.299), n=10, mat=PAINT, col=CREAM)
    m.anchor("light_anchor", (0, 0, 0.16))
    return m


def desk_lamp_b():
    """Jointed lamp: two sticks, ball joints and a cone head."""
    m = model("desk_lamp_b", ("desk",))
    m.cyl(0.085, 0.024, (0, 0.02, 0.012), n=26, bev=0.007, mat=TEAL)
    A, B, C = Vector((0, 0.04, 0.045)), Vector((0, 0.13, 0.26)), Vector((0, -0.06, 0.40))
    m.tube([A[:], B[:]], 0.0095, n=8, mat=PAINT, col=CREAM)
    m.tube([B[:], C[:]], 0.0095, n=8, mat=PAINT, col=CREAM)
    for p, r, c in ((A, 0.024, YELLOW), (B, 0.022, RED), (C, 0.022, NAVY)):
        m.ball(r, p, n=12, rings=8, mat=PAINT, col=c)
    with m.at(C, (-32, 0, 0)):
        m.lathe([(0.012, -0.03), (0.02, -0.032), (0.062, -0.118), (0.067, -0.122), (0.069, -0.115), (0.03, -0.022), (0.024, -0.012), (0, -0.01)], n=22, mat=PAINT, col=YELLOW)
        m.ball(0.03, (0, 0, -0.095), n=12, rings=8, mat="bulb", jitter=0)
        m.anchor("light_anchor", (0, 0, -0.12))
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


FILES = {"furniture/colourful_studio/colourful_studio.glb": models}
